#!/usr/bin/env python3
"""Read-only/benchmark endpoint companion for OpenWrt Performance Manager.

The companion never mutates router configuration. Benchmark traffic only runs
when a human explicitly invokes `server` or `client`; subprocesses use argv
arrays and no shell.
"""
from __future__ import annotations
import argparse
import concurrent.futures
import tempfile
import secrets
import ipaddress
import hashlib
import base64
import json
import os
import platform
import re
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

CONTRACT = "pm-companion/v2"
MAX_RESULT_BYTES = 2 * 1024 * 1024
DEFAULT_CLIENT_BANDWIDTH_CAP_MBPS = 10
MAX_CLIENT_BANDWIDTH_CAP_MBPS = 20
# Measurement caliber v2 (sampling only; the 1.10x p95 gate is unchanged).
DEFAULT_LATENCY_SAMPLES = 50
DEFAULT_LATENCY_INTERVAL_MS = 200
LATENCY_WARMUP_DISCARD_MS = 2000
MIN_LOADED_LATENCY_SAMPLES = 30


def emit(obj: Any) -> None:
    print(json.dumps(obj, ensure_ascii=False, sort_keys=True))


def capabilities(role: str) -> dict[str, Any]:
    return {
        "contract": CONTRACT,
        "role": role,
        "hostname": socket.gethostname(),
        "platform": platform.platform(),
        "architecture": platform.machine(),
        "iperf3": shutil.which("iperf3"),
        "python": platform.python_version(),
        "authority": "endpoint-benchmark-only",
        "routerMutation": False,
    }


def endpoint_identity_key(identity_dir: Path | None = None) -> Path:
    if not shutil.which("openssl"):
        raise ValueError("openssl-required-for-secure-pairing")
    directory = identity_dir or (Path.home() / ".config" / "performance-manager")
    directory.mkdir(parents=True, exist_ok=True)
    if os.name == "posix":
        directory.chmod(0o700)
    key_path = directory / "endpoint-ed25519.pem"
    if not key_path.exists():
        temporary = directory / f".endpoint-ed25519-{secrets.token_hex(8)}.tmp"
        old_umask = os.umask(0o077) if os.name == "posix" else None
        try:
            cp = subprocess.run(["openssl", "genpkey", "-algorithm", "ED25519", "-out", str(temporary)],
                                text=True, capture_output=True, timeout=10, shell=False)
        finally:
            if old_umask is not None:
                os.umask(old_umask)
        if cp.returncode != 0 or not temporary.exists():
            temporary.unlink(missing_ok=True)
            raise ValueError("endpoint-key-generation-failed")
        os.replace(temporary, key_path)
        if os.name == "posix":
            key_path.chmod(0o600)
    return key_path


def endpoint_public_der(key_path: Path) -> bytes:
    with tempfile.TemporaryDirectory(prefix="pm-pair-proof-") as work:
        pub_path = Path(work) / "endpoint.der"
        cp = subprocess.run(["openssl", "pkey", "-in", str(key_path), "-pubout", "-outform", "DER", "-out", str(pub_path)],
                            text=True, capture_output=True, timeout=10, shell=False)
        if cp.returncode != 0:
            raise ValueError("endpoint-public-key-export-failed")
        return pub_path.read_bytes()


def endpoint_sign_bytes(message: bytes, identity_dir: Path | None = None) -> tuple[str, str]:
    key_path = endpoint_identity_key(identity_dir)
    public_der = endpoint_public_der(key_path)
    with tempfile.TemporaryDirectory(prefix="pm-pair-sign-") as work:
        message_path = Path(work) / "message.bin"
        signature_path = Path(work) / "signature.bin"
        message_path.write_bytes(message)
        cp = subprocess.run(["openssl", "pkeyutl", "-sign", "-inkey", str(key_path), "-rawin",
                             "-in", str(message_path), "-out", str(signature_path)],
                            text=True, capture_output=True, timeout=10, shell=False)
        if cp.returncode != 0:
            raise ValueError("endpoint-signature-failed")
        signature = base64.b64encode(signature_path.read_bytes()).decode("ascii")
    return signature, hashlib.sha256(public_der).hexdigest()


def endpoint_sign_payload(domain: str, payload: dict[str, Any], identity_dir: Path | None = None) -> tuple[str, str]:
    if not re.fullmatch(r"pm-[a-z0-9-]{1,64}/v1", domain):
        raise ValueError("invalid-signature-domain")
    # Core canonicalizes object keys before verifying both agent and evidence
    # signatures.  Python must sign the same bytes regardless of dict order.
    wire = json.dumps(payload, ensure_ascii=False, sort_keys=True,
                      separators=(",", ":"), allow_nan=False)
    return endpoint_sign_bytes((domain + "\n" + wire).encode("utf-8"), identity_dir)


def endpoint_pair_proof(ticket_code: str, role: str, identity_dir: Path | None = None,
                        address: str | None = None, port: int | None = None) -> tuple[str, str]:
    """Generate a compact, endpoint-key-signed enrollment token for Core.

    This does not enroll or trust an endpoint by itself. A user must submit the
    proof in LuCI and confirm the displayed fingerprint. OpenSSL is required;
    no Python cryptography dependency or hand-written signature code is used.
    """
    match = re.fullmatch(r"([0-9a-f-]{36})\.([0-9a-f]{64})", ticket_code or "")
    if not match or role not in {"lan-client", "wan-server"}:
        raise ValueError("invalid-pairing-ticket-or-role")
    pairing_id, ticket = match.groups()
    if role == "wan-server":
        try:
            address = str(ipaddress.IPv4Address(address or ""))
        except ValueError as exc:
            raise ValueError("wan-server-address-must-be-ipv4") from exc
        if type(port) is not int or not 1 <= port <= 65535:
            raise ValueError("wan-server-port-out-of-range")
    elif address is not None or port not in (None, 0):
        raise ValueError("lan-client-does-not-advertise-wan-server-target")
    address = address or ""
    port = port or 0
    key_path = endpoint_identity_key(identity_dir)
    public_der = endpoint_public_der(key_path)
    endpoint_id = hashlib.sha256(public_der).hexdigest()
    ticket_hash = hashlib.sha256(ticket.encode("ascii")).hexdigest()
    message = (f"PM paired endpoint proof v1\n{pairing_id}\n{ticket_hash}\n"
               f"{role}\npath:lan-to-wan\n{address}\n{port}\n").encode("ascii")
    signature, _ = endpoint_sign_bytes(message, identity_dir)
    proof = "PMEP1:" + base64.b64encode(public_der).decode("ascii") + ":" + signature
    return proof, endpoint_id


def cmd_pair(args: argparse.Namespace) -> int:
    try:
        proof, endpoint_id = endpoint_pair_proof(args.ticket, args.role, address=args.address, port=args.port)
    except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
        emit({"contract": CONTRACT, "ok": False, "error": str(exc)})
        return 2
    print("Endpoint key fingerprint: " + endpoint_id, file=sys.stderr)
    print("Paste this proof token into Performance Manager LuCI, then confirm the matching fingerprint:", file=sys.stderr)
    print(proof)
    return 0


def cmd_sign_payload(args: argparse.Namespace) -> int:
    try:
        payload = json.loads(Path(args.payload_file).read_text(encoding="utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("signed-payload-must-be-an-object")
        signature, endpoint_id = endpoint_sign_payload(args.domain, payload)
    except (OSError, ValueError, json.JSONDecodeError, subprocess.TimeoutExpired) as exc:
        emit({"contract": CONTRACT, "ok": False, "error": str(exc)})
        return 2
    print(endpoint_id, file=sys.stderr)
    print(signature)
    return 0


def run_iperf(argv: list[str], timeout: int) -> dict[str, Any]:
    if not shutil.which("iperf3"):
        return {"ok": False, "error": "iperf3-not-installed", "argv": argv[:1]}
    try:
        cp = subprocess.run(argv, text=True, capture_output=True, timeout=timeout, shell=False)
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "iperf3-timeout"}
    raw = cp.stdout[-MAX_RESULT_BYTES:]
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return {"ok": False, "error": "iperf3-invalid-json", "returncode": cp.returncode,
                "stderr": cp.stderr[-4096:]}
    end = data.get("end", {})
    summary = end.get("sum_received") or end.get("sum") or end.get("sum_sent") or {}
    bits = float(summary.get("bits_per_second") or 0.0)
    seconds = float(summary.get("seconds") or 0.0)
    # A complete receiver summary is usable even when the client exits
    # nonzero while tearing down its control connection.  A connection
    # failure has no end summary and remains a hard failure.
    usable = bits > 0 and seconds > 0 and isinstance(end, dict) and bool(end)
    if cp.returncode != 0 and not usable:
        return {"ok": False, "error": "iperf3-failed", "returncode": cp.returncode,
                "stderr": cp.stderr[-4096:], "iperf3Error": data.get("error")}
    return {
        "ok": usable,
        "bitsPerSecond": bits,
        "seconds": seconds,
        "retransmits": int((end.get("sum_sent") or {}).get("retransmits") or 0),
        "iperf3": data,
        "clientReturnCode": cp.returncode,
        "clientWarning": cp.stderr[-512:] if cp.returncode else None,
    }


def parse_ping_latencies(output: str) -> list[float]:
    """Extract per-packet ICMP RTTs from iputils/BusyBox ping output."""
    return [float(value) for value in re.findall(r"\btime[=<]([0-9]+(?:\.[0-9]+)?)\s*ms\b", output)]


def summarize_latency(samples: list[float]) -> dict[str, float | int]:
    """Return median and nearest-rank p95, requiring a usable sample set."""
    values = sorted(float(value) for value in samples if value >= 0)
    if len(values) < 8:
        raise ValueError("insufficient-latency-samples")
    middle = len(values) // 2
    median = values[middle] if len(values) % 2 else (values[middle - 1] + values[middle]) / 2
    p95 = values[max(0, int(0.95 * len(values) + 0.999999) - 1)]
    return {"latencyMedianMs": median, "latencyP95Ms": p95, "latencySamples": len(values)}


def run_latency_probe(host: str, count: int, interval_ms: int,
                      started_at: float | None = None,
                      until_at: float | None = None) -> dict[str, Any]:
    """Run ICMP probes, optionally concurrent with the iperf window.

    ``started_at``/``until_at`` use ``time.monotonic()``.  When supplied, the
    returned sample count is the number of replies actually observed inside
    that traffic window, not merely the number printed by ping after it ends.
    BusyBox and iputils both accept ``-D`` and print a Unix timestamp.
    """
    if not shutil.which("ping"):
        return {"ok": False, "error": "ping-not-installed"}
    intervals = [interval_ms] + ([1000] if interval_ms < 1000 else [])
    cp = None
    actual_interval_ms = interval_ms
    for actual_interval_ms in intervals:
        interval = str(actual_interval_ms // 1000) if actual_interval_ms >= 1000 else f"{actual_interval_ms / 1000:.3f}"
        argv = ["ping", "-n", "-D", "-c", str(count), "-i", interval, "-W", "2", host]
        try:
            cp = subprocess.run(argv, text=True, capture_output=True, timeout=min(count * 2 + 5, 30), shell=False)
        except subprocess.TimeoutExpired:
            return {"ok": False, "error": "ping-timeout"}
        if cp.returncode == 0 or actual_interval_ms == 1000:
            break
        if "invalid number" not in (cp.stdout + cp.stderr).lower():
            break
    if cp is None:
        return {"ok": False, "error": "ping-not-run"}
    raw = (cp.stdout + "\n" + cp.stderr)[-4096:]
    samples = parse_ping_latencies(raw)
    window_samples = None
    if started_at is not None and until_at is not None:
        wall_start = time.time() - (time.monotonic() - started_at)
        wall_end = time.time() - (time.monotonic() - until_at)
        timed = []
        for line in raw.splitlines():
            match = re.search(r"^\[([0-9]+(?:\.[0-9]+)?)\].*?\btime[=<]([0-9]+(?:\.[0-9]+)?)\s*ms\b", line)
            if not match:
                continue
            timestamp, value = float(match.group(1)), float(match.group(2))
            if wall_start <= timestamp <= wall_end:
                timed.append(value)
        window_samples = timed
        samples = timed
    summary = {}
    try:
        summary = summarize_latency(samples)
    except ValueError:
        # A short window can still provide valid throughput evidence.  Missing
        # median/p95 fields make latency-bearing goals fail closed; callers
        # must not invent zero values or promote these samples.
        pass
    return {
        "ok": cp.returncode == 0,
        "probe": "icmp-echo-during-iperf" if window_samples is not None else "icmp-echo",
        "latencyIntervalMs": actual_interval_ms,
        "requestedSamples": count,
        "samplesInTrafficWindow": len(samples) if window_samples is not None else None,
        **summary,
        "raw": raw,
    }


def run_iperf_with_latency(args: argparse.Namespace, argv: list[str]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Start latency probing with iperf and join both bounded subprocesses."""
    wall_start = time.time()
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        latency_future = pool.submit(
            run_latency_probe, args.host, int(args.latency_samples), int(args.latency_interval_ms))
        result = run_iperf(argv, int(args.seconds) + int(args.timeout_slack))
        # The wall clock is only used to correlate ping -D timestamps with the
        # actual iperf window; monotonic durations are not needed here.
        wall_end = time.time()
        latency = latency_future.result(timeout=min(int(args.latency_samples) * 2 + 8, 35))
    if wall_start and wall_end:
        # Filter using the actual iperf duration, not the ping process lifetime.
        # Caliber v2 discards the first LATENCY_WARMUP_DISCARD_MS of the traffic
        # window so slow-start/burst queue build-up cannot decide p95, and
        # requires at least MIN_LOADED_LATENCY_SAMPLES valid samples.
        # Re-run parsing from retained raw output without another network probe.
        warmup = LATENCY_WARMUP_DISCARD_MS / 1000.0
        timed = []
        for line in str(latency.get("raw", "")).splitlines():
            match = re.search(r"^\[([0-9]+(?:\.[0-9]+)?)\].*?\btime[=<]([0-9]+(?:\.[0-9]+)?)\s*ms\b", line)
            if match and wall_start + warmup <= float(match.group(1)) <= wall_end:
                timed.append(float(match.group(2)))
        latency = {**latency, "probe": "icmp-echo-during-iperf", "samplesInTrafficWindow": len(timed),
                   "latencyWarmupDiscardMs": LATENCY_WARMUP_DISCARD_MS}
        if len(timed) >= MIN_LOADED_LATENCY_SAMPLES:
            latency = {**latency, **summarize_latency(timed)}
        else:
            for key in ("latencyMedianMs", "latencyP95Ms", "latencySamples"):
                latency.pop(key, None)
            latency["latencyEvidenceError"] = "insufficient-latency-samples-in-traffic-window"
    return result, latency


def cmd_server(args: argparse.Namespace) -> int:
    # One-shot server: explicit invocation, bounded by process timeout.
    argv = ["iperf3", "-s", "-1", "-J", "-p", str(args.port)]
    if args.bind:
        argv += ["-B", args.bind]
    result = run_iperf(argv, args.timeout)
    emit({"contract": CONTRACT, "role": "wan-server", "capturedEpoch": int(time.time()), **result})
    return 0 if result.get("ok") else 2


def latency_evidence_valid(latency: dict[str, Any]) -> bool:
    """Return whether the latency leg carries a promotable caliber-v2 summary.

    ``run_latency_probe`` keeps ``ok`` true when ping itself succeeded even if
    the post-warm-up window yielded fewer than ``MIN_LOADED_LATENCY_SAMPLES``;
    in that case it records ``latencyEvidenceError`` and drops median/p95.  Such
    evidence is rejected by the Core, so callers must not exit 0 as if the
    measurement succeeded.
    """
    return latency.get("ok") is True and not latency.get("latencyEvidenceError")


def cmd_client(args: argparse.Namespace) -> int:
    try:
        argv, stream_bitrate_bps = build_client_argv(args)
    except ValueError as exc:
        emit({"contract": CONTRACT, "ok": False, "error": str(exc)})
        return 2
    result, latency = run_iperf_with_latency(args, argv)
    # Canonical measurement methodology (Blocker 3).  Control and candidate
    # legs of a controlled A/B must reproduce this exact fingerprint so the
    # Core can reject a mismatched experiment instead of rewarding it.
    tool_version = (result.get("iperf3") or {}).get("start", {}).get("version")
    methodology = {
        "host": args.host,
        "port": args.port,
        "reverse": bool(args.reverse),
        "parallel": int(args.parallel),
        "duration": int(args.seconds),
        "maxAggregateBitrateBps": int(args.max_bandwidth_mbps) * 1_000_000,
        "streamBitrateBps": stream_bitrate_bps,
        "protocol": "iperf3-tcp",
        "tool": "iperf3",
        "toolVersion": tool_version,
        "latencyProbe": latency.get("probe", "icmp-echo-during-iperf"),
        "latencySamples": int(latency.get("samplesInTrafficWindow") or 0),
        "requestedLatencySamples": int(args.latency_samples),
        "latencyIntervalMs": int(latency.get("latencyIntervalMs", args.latency_interval_ms)),
        "latencyWarmupDiscardMs": int(latency.get("latencyWarmupDiscardMs", LATENCY_WARMUP_DISCARD_MS)),
    }
    envelope = {
        "contract": CONTRACT,
        "role": args.role,
        "capturedEpoch": int(time.time()),
        "sessionId": args.session_id,
        "phase": args.phase,
        "actionId": args.action_id,
        "pathId": args.path_id,
        "topologyGeneration": args.topology_generation,
        "routeIdentity": args.route_identity,
        "capabilityHash": args.capability_hash,
        "endpoint": {"host": args.host, "port": args.port, "reverse": args.reverse, "parallel": args.parallel, "tool": "iperf3"},
        "methodology": methodology,
        "trafficBudget": {
            "maxAggregateBitrateBps": methodology["maxAggregateBitrateBps"],
            "streamBitrateBps": stream_bitrate_bps,
            "maxPayloadBytes": methodology["maxAggregateBitrateBps"] * methodology["duration"] // 8,
        },
        **{k: v for k, v in latency.items() if k.startswith("latency")},
        "latencyEvidence": latency,
        **result,
    }
    if args.output:
        Path(args.output).write_text(json.dumps(envelope, ensure_ascii=False, indent=2) + "\n")
    emit(envelope)
    # Throughput-only goals may complete a short controlled A/B even when the
    # latency summary is unavailable; Core still requires latency fields for
    # latency/balanced goals and always applies the Verified Plan sample gate.
    # Throughput-only goals still cannot promote caliber-v2 evidence when the
    # post-warm-up latency window is insufficient: the Core rejects it, so a
    # zero exit here would falsely report a usable A/B leg.
    return 0 if result.get("ok") is True and latency_evidence_valid(latency) else 2


def build_client_argv(args: argparse.Namespace) -> tuple[list[str], int]:
    """Build a rate-limited iperf3 client command with a total traffic ceiling.

    iperf3 applies --bitrate independently to each parallel stream, so divide
    the configured aggregate ceiling across streams instead of multiplying
    the user's traffic budget by --parallel.
    """
    cap_mbps = int(args.max_bandwidth_mbps)
    parallel = int(args.parallel)
    seconds = int(args.seconds)
    if not 1 <= cap_mbps <= MAX_CLIENT_BANDWIDTH_CAP_MBPS:
        raise ValueError("bandwidth-cap-out-of-range")
    if not 1 <= parallel <= 16:
        raise ValueError("parallel-stream-count-out-of-range")
    if not 1 <= seconds <= 60:
        raise ValueError("duration-out-of-range")
    stream_bitrate_bps = (cap_mbps * 1_000_000 + parallel - 1) // parallel
    argv = ["iperf3", "-c", args.host, "-J", "-p", str(args.port), "-t", str(seconds), "-b", str(stream_bitrate_bps)]
    if args.reverse:
        argv.append("-R")
    if parallel > 1:
        argv += ["-P", str(parallel)]
    return argv, stream_bitrate_bps


def load_result(path: str) -> dict[str, Any]:
    p = Path(path)
    if p.stat().st_size > MAX_RESULT_BYTES:
        raise ValueError("result-too-large")
    obj = json.loads(p.read_text())
    if obj.get("contract") != CONTRACT or obj.get("ok") is not True:
        raise ValueError("invalid-companion-result")
    bps = float(obj.get("bitsPerSecond") or 0.0)
    if bps <= 0:
        raise ValueError("non-positive-throughput")
    return obj


def compare_results(control: dict[str, Any], candidate: dict[str, Any], action_id: str, path_id: str,
                    topology_generation: int | None, route_identity: str | None) -> dict[str, Any]:
    c0 = float(control["bitsPerSecond"])
    c1 = float(candidate["bitsPerSecond"])
    reward = (c1 - c0) / c0
    return {
        "contract": CONTRACT,
        "measurementClass": "controlled_ab",
        "validated": True,
        "validationScope": "endpoint-measurement-only",
        "actionId": action_id,
        "pathId": path_id,
        "topologyGeneration": topology_generation,
        "routeIdentity": route_identity,
        "oneVariable": True,
        "control": {"bitsPerSecond": c0, "retransmits": control.get("retransmits", 0)},
        "candidate": {"bitsPerSecond": c1, "retransmits": candidate.get("retransmits", 0)},
        "reward": reward,
        "note": "This envelope validates endpoint measurements only. Core must still validate topology, route identity, action transaction and rollback before treating it as a learning outcome.",
    }


def cmd_compare(args: argparse.Namespace) -> int:
    try:
        control = load_result(args.control)
        candidate = load_result(args.candidate)
        out = compare_results(control, candidate, args.action_id, args.path_id, args.topology_generation, args.route_identity)
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        emit({"contract": CONTRACT, "ok": False, "error": str(exc)})
        return 2
    if args.output:
        Path(args.output).write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
    emit({"ok": True, **out})
    return 0


AGENT_STOP = False
# Phases whose signed evidence this process already submitted.  Core keeps the
# same control lease claimable until the WAN attestation advances the session,
# so the poll that lands in that window must not re-arm a one-shot server that
# is already measuring.
AGENT_SUBMITTED_PHASES: set[str] = set()


def agent_stop(_signum: int, _frame: object) -> None:
    global AGENT_STOP
    AGENT_STOP = True


def agent_call(base_url: str, message: dict[str, Any], identity_dir: Path | None) -> dict[str, Any]:
    """Sign and POST one bounded message. The router verifies the pinned key."""
    signature, _ = endpoint_sign_payload("pm-paired-agent/v1", message, identity_dir)
    wire_message = {**message, "signature": signature}
    request = urllib.request.Request(
        base_url.rstrip("/") + "/cgi-bin/performance-manager-endpoint",
        data=json.dumps(wire_message, sort_keys=True, separators=(",", ":")).encode("utf-8"),
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=35) as response:
            raw = response.read(MAX_RESULT_BYTES)
            value = json.loads(raw)
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError) as exc:
        return {"ok": False, "error": f"agent-transport:{type(exc).__name__}:{exc}"}
    if not isinstance(value, dict):
        return {"ok": False, "error": "agent-response-invalid"}
    return value


def agent_challenge(base_url: str, pair_id: str, role: str, identity_dir: Path | None) -> str | None:
    result = agent_call(base_url, {"op": "challenge", "pairId": pair_id, "role": role}, identity_dir)
    if result.get("ok") is True and re.fullmatch(r"[0-9a-f-]{36}", str(result.get("challenge", ""))):
        return result["challenge"]
    return None


def agent_rpc(base_url: str, pair_id: str, role: str, op: str,
              fields: dict[str, Any], identity_dir: Path | None) -> dict[str, Any]:
    challenge = agent_challenge(base_url, pair_id, role, identity_dir)
    if not challenge:
        return {"ok": False, "error": "agent-challenge-unavailable", "op": op}
    return agent_call(base_url, {"op": op, "pairId": pair_id, "role": role,
                                 "challenge": challenge, **fields}, identity_dir)


def agent_wait_server(base_url: str, pair_id: str, lease_id: str,
                      identity_dir: Path | None, timeout: float = 45) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline and not AGENT_STOP:
        reply = agent_rpc(base_url, pair_id, "lan-client", "lan-server-arm",
                          {"leaseId": lease_id}, identity_dir)
        # A lost arm response leaves the one-shot server in "measuring"; the
        # listener is live, so resuming the bounded measurement is safe.
        if reply.get("armed") is True or (reply.get("ok") is True and reply.get("serverStatus") == "measuring"):
            return True
        time.sleep(1.0)
    return False


def agent_evidence_envelope(evidence: dict[str, Any]) -> dict[str, Any]:
    """Project measurement evidence to the bounded fields Core normalizes.

    The raw iperf JSON can contain hundreds of floating-point interval rows.
    It is not needed for promotion and makes the signed agent message large
    and sensitive to JSON number formatting across ucode/Python.
    """
    keys = (
        "contract", "role", "ok", "bitsPerSecond", "sessionId", "phase",
        "actionId", "pathId", "topologyGeneration", "routeIdentity",
        "capabilityHash", "endpoint", "methodology", "trafficBudget",
        "latencyMedianMs", "latencyP95Ms", "latencySamples", "samplesInTrafficWindow",
    )
    bounded = {key: evidence[key] for key in keys if key in evidence}
    if "bitsPerSecond" in bounded:
        bounded["bitsPerSecond"] = f"{float(bounded['bitsPerSecond']):.0f}"
    for key in ("latencyMedianMs", "latencyP95Ms"):
        if key in bounded:
            bounded[key] = f"{float(bounded[key]):.3f}"
    return bounded


def agent_lan_once(args: argparse.Namespace) -> bool:
    poll = agent_rpc(args.router, args.pair_id, "lan-client", "lan-poll", {}, args.identity_dir)
    if poll.get("ok") is not True or not poll.get("lease"):
        if getattr(args, "verbose", False) or args.once:
            emit({"ok": False, "stage": "lan-poll", "response": poll})
        return False
    lease = poll["lease"]
    lease_id = lease["leaseId"]
    session_id = lease["sessionId"]
    phase = lease["phase"]
    if f"{session_id}|{phase}" in AGENT_SUBMITTED_PHASES:
        # Evidence for this phase is already submitted; Core is still advancing
        # the session to the next phase.  Re-arming here would wait on a server
        # that already measured and would trip the candidate-gap silence sweep.
        return False
    if not agent_wait_server(args.router, args.pair_id, lease_id, args.identity_dir):
        agent_rpc(args.router, args.pair_id, "lan-client", "lan-measurement-failed",
                  {"leaseId": lease_id, "reason": "wan-listener-not-ready"}, args.identity_dir)
        return False
    if AGENT_STOP:
        return False
    parsed = argparse.Namespace(
        host=lease["targetHost"], port=int(lease["targetPort"]), role="lan-client",
        session_id=session_id, phase=phase, action_id=lease["actionId"], path_id=lease["pathId"],
        topology_generation=lease["topologyGeneration"], route_identity=lease["routeIdentity"],
        capability_hash=lease["capabilityHash"], seconds=10, latency_samples=DEFAULT_LATENCY_SAMPLES,
        latency_interval_ms=DEFAULT_LATENCY_INTERVAL_MS, parallel=1, max_bandwidth_mbps=10, reverse=False,
        timeout_slack=10, output=None,
    )
    argv, _ = build_client_argv(parsed)
    result, latency = run_iperf_with_latency(parsed, argv)
    tool_version = (result.get("iperf3") or {}).get("start", {}).get("version")
    methodology = {
        "host": lease["targetHost"], "port": int(lease["targetPort"]), "reverse": False,
        "parallel": 1, "duration": 10, "maxAggregateBitrateBps": 10_000_000,
        "streamBitrateBps": 10_000_000, "protocol": "iperf3-tcp", "tool": "iperf3",
        "toolVersion": tool_version, "latencyProbe": latency.get("probe", "icmp-echo-during-iperf"),
        "latencySamples": int(latency.get("samplesInTrafficWindow") or 0),
        "requestedLatencySamples": DEFAULT_LATENCY_SAMPLES,
        "latencyIntervalMs": int(latency.get("latencyIntervalMs", DEFAULT_LATENCY_INTERVAL_MS)),
        "latencyWarmupDiscardMs": int(latency.get("latencyWarmupDiscardMs", LATENCY_WARMUP_DISCARD_MS)),
    }
    evidence = {
        "contract": CONTRACT, "role": "lan-client", "ok": result.get("ok") is True and latency_evidence_valid(latency),
        "capturedEpoch": int(time.time()), "sessionId": session_id, "phase": phase,
        "actionId": lease["actionId"], "pathId": lease["pathId"],
        "topologyGeneration": lease["topologyGeneration"], "routeIdentity": lease["routeIdentity"],
        "capabilityHash": lease["capabilityHash"],
        "endpoint": {"host": lease["targetHost"], "port": int(lease["targetPort"]),
                      "reverse": False, "parallel": 1, "tool": "iperf3"},
        "methodology": methodology,
        "trafficBudget": {"maxAggregateBitrateBps": 10_000_000,
                           "streamBitrateBps": 10_000_000, "maxPayloadBytes": 12_500_000},
        **{k: v for k, v in latency.items() if k.startswith("latency")},
        "latencyEvidence": latency, **result,
    }
    if evidence["ok"] is not True:
        emit({"ok": False, "error": "agent-measurement-failed", "result": result, "latency": latency})
        agent_rpc(args.router, args.pair_id, "lan-client", "lan-measurement-failed",
                  {"leaseId": lease_id, "reason": "measurement-failed"}, args.identity_dir)
        return True
    bounded_evidence = agent_evidence_envelope(evidence)
    prepared = agent_rpc(args.router, args.pair_id, "lan-client", "lan-evidence",
                         {"leaseId": lease_id, "evidence": bounded_evidence}, args.identity_dir)
    if prepared.get("ok") is not True:
        emit({"stage": "lan-evidence", **prepared})
        return True
    Path("/tmp/pm-last-prepared-payload.json").write_text(
        json.dumps(prepared["payload"], sort_keys=True, indent=2) + "\n")
    signature, _ = endpoint_sign_payload("pm-paired-evidence/v1", prepared["payload"], args.identity_dir)
    signed = agent_rpc(args.router, args.pair_id, "lan-client", "lan-signature",
                       {"leaseId": lease_id, "signatureForEvidence": signature}, args.identity_dir)
    if signed.get("ok") is True:
        AGENT_SUBMITTED_PHASES.add(f"{session_id}|{phase}")
    emit({"ok": signed.get("ok") is True, "stage": "lan-signature",
          "sessionId": session_id, "phase": phase, "relay": signed})
    return True


def agent_wan_once(args: argparse.Namespace) -> bool:
    poll = agent_rpc(args.router, args.pair_id, "wan-server", "wan-poll", {}, args.identity_dir)
    if poll.get("ok") is not True:
        return False
    if poll.get("server"):
        job = poll["server"]
        argv = ["iperf3", "-s", "-1", "-J", "-p", str(job["port"])]
        try:
            server = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                      text=True, shell=False)
        except OSError as exc:
            emit({"ok": False, "error": f"wan-server-spawn:{exc}"})
            return True
        time.sleep(0.4)
        if server.poll() is not None:
            stdout, stderr = server.communicate(timeout=2)
            emit({"ok": False, "error": "wan-server-listen-failed", "stderr": stderr[-512:]})
            return True
        ready = agent_rpc(args.router, args.pair_id, "wan-server", "wan-ready",
                          {"leaseId": job["leaseId"]}, args.identity_dir)
        if ready.get("ok") is not True:
            server.terminate()
            server.wait(timeout=3)
            return True
        try:
            stdout, stderr = server.communicate(timeout=45)
            raw = stdout[-MAX_RESULT_BYTES:]
            data = json.loads(raw)
            end = data.get("end", {})
            summary = end.get("sum_received") or end.get("sum") or end.get("sum_sent") or {}
            result = {"ok": True, "bitsPerSecond": float(summary.get("bits_per_second") or 0.0),
                      "iperf3": data, "returncode": server.returncode}
        except (subprocess.TimeoutExpired, json.JSONDecodeError, OSError) as exc:
            server.kill()
            server.wait()
            result = {"ok": False, "error": f"wan-server-result:{type(exc).__name__}"}
        emit({"ok": result.get("ok") is True, "phase": job["phase"], "sessionId": job["sessionId"],
              "result": result})
        return True
    if args.once and not poll.get("server") and not poll.get("attest"):
        emit({"ok": False, "stage": "wan-poll", "response": poll})
    attest = poll.get("attest")
    if attest:
        signature, _ = endpoint_sign_payload("pm-paired-evidence/v1", attest["payload"], args.identity_dir)
        submitted = agent_rpc(args.router, args.pair_id, "wan-server", "wan-signature",
                              {"leaseId": attest["leaseId"], "signatureForEvidence": signature},
                              args.identity_dir)
        emit(submitted)
        return True
    return False


def cmd_agent(args: argparse.Namespace) -> int:
    global AGENT_STOP
    signal.signal(signal.SIGTERM, agent_stop)
    signal.signal(signal.SIGINT, agent_stop)
    identity_dir = args.identity_dir
    deadline = time.monotonic() + args.max_runtime_seconds if args.max_runtime_seconds else None
    while not AGENT_STOP and (deadline is None or time.monotonic() < deadline):
        try:
            worked = agent_lan_once(args) if args.role == "lan-client" else agent_wan_once(args)
        except (OSError, ValueError, subprocess.SubprocessError) as exc:
            emit({"ok": False, "error": f"agent-local:{type(exc).__name__}:{exc}"})
            worked = False
        if args.once:
            return 0 if worked else 3
        time.sleep(1.0 if worked else args.poll_interval)
    return 0


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Performance Manager explicit benchmark endpoint companion")
    sub = p.add_subparsers(dest="cmd", required=True)
    pair = sub.add_parser("pair", help="Create an endpoint identity proof for explicit LuCI pairing")
    pair.add_argument("--ticket", required=True, help="one-time pairing ticket shown by Performance Manager LuCI")
    pair.add_argument("--role", choices=["lan-client", "wan-server"], required=True)
    pair.add_argument("--address", help="IPv4 address advertised by a WAN server")
    pair.add_argument("--port", type=int, help="iperf3 server port for the WAN-server role")
    pair.set_defaults(func=cmd_pair)

    sign = sub.add_parser("sign-payload", help=argparse.SUPPRESS)
    sign.add_argument("--domain", required=True)
    sign.add_argument("--payload-file", required=True)
    sign.set_defaults(func=cmd_sign_payload)

    c = sub.add_parser("capabilities")
    c.add_argument("--role", choices=["lan-client", "router-local-client", "wan-server", "observer"], default="observer")
    c.set_defaults(func=lambda a: (emit(capabilities(a.role)) or 0))

    s = sub.add_parser("server")
    s.add_argument("--bind")
    s.add_argument("--port", type=int, default=5201, choices=range(1, 65536), metavar="PORT")
    s.add_argument("--timeout", type=int, default=90, choices=range(1, 91), metavar="1-90")
    s.set_defaults(func=cmd_server)

    c = sub.add_parser("client")
    c.add_argument("--host", required=True)
    c.add_argument("--role", choices=["lan-client", "router-local-client"], default="lan-client")
    c.add_argument("--session-id")
    c.add_argument("--phase", choices=["control", "candidate"])
    c.add_argument("--action-id")
    c.add_argument("--path-id", default="path:lan-to-wan")
    c.add_argument("--topology-generation", type=int)
    c.add_argument("--route-identity")
    c.add_argument("--capability-hash")
    c.add_argument("--port", type=int, default=5201, choices=range(1, 65536), metavar="PORT")
    c.add_argument("--seconds", type=int, default=10, choices=range(1, 61), metavar="SECONDS")
    c.add_argument("--latency-samples", type=int, default=DEFAULT_LATENCY_SAMPLES, choices=range(8, 101))
    c.add_argument("--latency-interval-ms", type=int, default=DEFAULT_LATENCY_INTERVAL_MS, choices=range(100, 1001, 100))
    c.add_argument("--parallel", type=int, default=1, choices=range(1, 17), metavar="N")
    c.add_argument("--max-bandwidth-mbps", type=int, default=DEFAULT_CLIENT_BANDWIDTH_CAP_MBPS,
                   choices=range(1, MAX_CLIENT_BANDWIDTH_CAP_MBPS + 1), metavar="1-20",
                   help="Aggregate TCP traffic ceiling across all streams; defaults to 10 Mbps and cannot exceed 20 Mbps")
    c.add_argument("--reverse", action="store_true")
    c.add_argument("--timeout-slack", type=int, default=15, choices=range(0, 16), metavar="0-15")
    c.add_argument("--output")
    c.set_defaults(func=cmd_client)

    c = sub.add_parser("compare")
    c.add_argument("--control", required=True)
    c.add_argument("--candidate", required=True)
    c.add_argument("--action-id", required=True)
    c.add_argument("--path-id", default="path:lan-to-wan")
    c.add_argument("--topology-generation", type=int)
    c.add_argument("--route-identity")
    c.add_argument("--output")
    c.set_defaults(func=cmd_compare)

    a = sub.add_parser("agent", help="poll Core for paired measurement work; no shell or router mutation")
    a.add_argument("--router", required=True, help="router base URL, for example http://192.168.77.1")
    a.add_argument("--pair-id", required=True)
    a.add_argument("--role", choices=["lan-client", "wan-server"], required=True)
    a.add_argument("--identity-dir", type=Path)
    a.add_argument("--poll-interval", type=float, default=2.0)
    a.add_argument("--max-runtime-seconds", type=int, default=0)
    a.add_argument("--once", action="store_true", help="handle at most one available job and exit")
    a.set_defaults(func=cmd_agent)
    return p



if __name__ == "__main__":
    # Parse exactly once; kept separate from the helpers so tests can import safely.
    parser = build_parser()
    args = parser.parse_args()
    raise SystemExit(args.func(args))
