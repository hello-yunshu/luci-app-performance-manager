#!/usr/bin/env python3
"""Run real Companion/Core local-path budget and reversible A/B checks.

Requires an isolated, booted OpenWrt container with the built package,
iperf3, ping, and Python 3. Loopback output is local-path evidence only; it is
never LAN-to-WAN forwarding acceptance.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
AGENT_SOURCE = ROOT / "companion" / "pm_companion_agent.py"
CONTAINER_AGENT = "/tmp/pm-companion-test/companion/pm_companion_agent.py"
def package_version_from_checkout() -> str:
    version_path = ROOT / "package" / "luci-app-performance-manager-all" / "VERSION"
    makefile_path = ROOT / "package" / "luci-app-performance-manager-all" / "Makefile"
    version_lines = version_path.read_text(encoding="utf-8").splitlines()
    makefile = makefile_path.read_text(encoding="utf-8")
    release = re.search(r"(?m)^PKG_RELEASE:=(\d+)\s*$", makefile)
    if len(version_lines) != 1 or not release:
        raise RuntimeError("unable-to-resolve-current-all-in-one-package-version")
    return f"{version_lines[0]}-r{release.group(1)}"


EXPECTED_PACKAGE_VERSION = os.environ.get(
    "PM_EXPECTED_PACKAGE_VERSION", package_version_from_checkout())


def docker_exec(container: str, *argv: str, input_text: str | None = None,
                timeout: int = 30) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["docker", "exec", *(["-i"] if input_text is not None else []), container, *argv],
        input=input_text,
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
    )


def ubus(container: str, method: str, args: dict[str, Any] | None = None) -> dict[str, Any]:
    cp = docker_exec(container, "ubus", "call", "performance-manager", method,
                     json.dumps(args or {}, separators=(",", ":")))
    if cp.returncode:
        raise RuntimeError(f"{method}-rpc-failed:{cp.stderr[-1000:]}")
    return json.loads(cp.stdout)


def digest(container: str, path: str) -> str:
    cp = docker_exec(container, "sha256sum", path)
    if cp.returncode:
        raise RuntimeError(f"hash-failed:{path}")
    return cp.stdout.split()[0]


def current_cc(container: str) -> str:
    cp = docker_exec(container, "cat", "/proc/sys/net/ipv4/tcp_congestion_control")
    if cp.returncode:
        raise RuntimeError("tcp-cc-read-failed")
    return cp.stdout.strip()


def installed_package(output: str, version: str = EXPECTED_PACKAGE_VERSION) -> bool:
    """Match the exact APK version line; `apk info -v` prints descriptions."""
    expected = f"luci-app-performance-manager-all-{version}"
    return any(line.split() and line.split()[0] == expected
               for line in output.splitlines())


def grant_local_scope(container: str, suffix: str) -> dict[str, Any]:
    current = ubus(container, "authorization_status")
    if current.get("status") == "active":
        raise RuntimeError("preexisting-authorization-active")
    result = ubus(container, "authorization_grant", {
        "mode": "smart_approval",
        "scopes": ["temporary_experiments"],
        "durationSeconds": 300,
        "expectedRevision": int(current.get("revision", 0)),
        "requestId": f"r20-local-ab-grant-{suffix}",
    })
    if result.get("ok") is not True:
        raise RuntimeError(f"local-grant-refused:{result.get('error')}")
    return result.get("authorization") or {}


def revoke_local_scope(container: str, grant: dict[str, Any], suffix: str) -> dict[str, Any]:
    current = ubus(container, "authorization_status")
    if current.get("grantId") != grant.get("grantId") or current.get("status") != "active":
        return current
    result = ubus(container, "authorization_change", {
        "operation": "revoke",
        "expectedRevision": int(current.get("revision", 0)),
        "requestId": f"r20-local-ab-revoke-{suffix}",
    })
    if result.get("ok") is not True:
        raise RuntimeError(f"local-grant-revoke-failed:{result.get('error')}")
    return result.get("authorization") or current


def start_session(container: str, suffix: str) -> dict[str, Any]:
    result = ubus(container, "benchmark_start", {
        "phase": "begin",
        "actionId": "tcp.cc",
        "pathId": "path:local-endpoint",
        "measurementClass": "controlled_ab",
        "executionSource": "manual",
    })
    session = result.get("session") if result.get("ok") else None
    if not session:
        raise RuntimeError(f"local-benchmark-start-refused:{result.get('error')}")
    return session


def run_leg(container: str, session: dict[str, Any], phase: str, port: int) -> dict[str, Any]:
    server = subprocess.Popen(
        ["docker", "exec", container, "iperf3", "-s", "-1", "-J", "-p", str(port)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        time.sleep(0.3)
        meta = session["companion"]["metadata"]
        cmd = [
            "python3", CONTAINER_AGENT, "client",
            "--host", "127.0.0.1",
            "--role", "router-local-client",
            "--session-id", session["sessionId"],
            "--phase", phase,
            "--action-id", session["actionId"],
            "--path-id", session["evaluationPath"],
            "--topology-generation", str(session["topologyGeneration"]),
            "--route-identity", str(session["routeIdentity"]),
            "--capability-hash", str(session["capabilityHash"]),
            "--port", str(port),
            "--seconds", "10",
            "--latency-samples", "50",
            "--latency-interval-ms", "200",
            "--max-bandwidth-mbps", "10",
        ]
        client = docker_exec(container, *cmd, timeout=45)
        if client.returncode:
            raise RuntimeError(f"companion-{phase}-failed:{client.stderr[-1500:]}")
        evidence = json.loads(client.stdout)
        if evidence.get("sessionId") != meta.get("sessionId"):
            raise RuntimeError("companion-session-binding-mismatch")
        return evidence
    finally:
        if server.poll() is None:
            try:
                server.wait(timeout=12)
            except subprocess.TimeoutExpired:
                server.terminate()
                try:
                    server.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(timeout=3)


def submit_leg(container: str, session: dict[str, Any], phase: str,
               evidence: dict[str, Any]) -> dict[str, Any]:
    return ubus(container, "benchmark_start", {
        "phase": phase,
        "sessionId": session["sessionId"],
        "evidence": evidence,
    })


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--container", default="pm-openwrt-m4-router")
    parser.add_argument("--output")
    parser.add_argument("--package-version", default=EXPECTED_PACKAGE_VERSION,
                        help="require this installed all-in-one package version")
    parser.add_argument("--invalid-budget-check", action="store_true",
                        help="also verify that an over-limit control claim is rejected before mutation")
    args = parser.parse_args()
    container = args.container
    suffix = str(time.time_ns())
    before_config = digest(container, "/etc/config/performance-manager")
    before_cc = current_cc(container)
    install = docker_exec(container, "apk", "list", "--installed")
    expected_package_version = args.package_version
    if install.returncode or not installed_package(install.stdout, expected_package_version):
        raise RuntimeError(f"installed-{expected_package_version}-package-required")

    invalid_budget_result = None
    if args.invalid_budget_check:
        invalid_grant = grant_local_scope(container, suffix + "-invalid")
        invalid_session = None
        try:
            invalid_session = start_session(container, suffix + "-invalid")
            too_much = 21_000_000
            invalid_evidence = {
                "contract": "pm-companion/v2", "role": "router-local-client", "ok": True,
                "bitsPerSecond": 1_000_000, "sessionId": invalid_session["sessionId"], "phase": "control",
                "actionId": invalid_session["actionId"], "pathId": invalid_session["evaluationPath"],
                "topologyGeneration": invalid_session["topologyGeneration"],
                "routeIdentity": invalid_session["routeIdentity"], "capabilityHash": invalid_session["capabilityHash"],
                "latencyMedianMs": 1, "latencyP95Ms": 2,
                "methodology": {"host": "127.0.0.1", "port": 5201, "reverse": False, "parallel": 1,
                                "duration": 10, "maxAggregateBitrateBps": too_much, "streamBitrateBps": too_much,
                                "protocol": "iperf3-tcp", "tool": "iperf3", "toolVersion": "negative-check",
                                "latencyProbe": "icmp-echo", "latencySamples": 8, "latencyIntervalMs": 1000},
                "trafficBudget": {"maxAggregateBitrateBps": too_much, "streamBitrateBps": too_much,
                                  "maxPayloadBytes": too_much * 10 // 8},
            }
            invalid_budget_result = submit_leg(container, invalid_session, "control", invalid_evidence)
        finally:
            final_invalid = revoke_local_scope(container, invalid_grant, suffix + "-invalid")
        if invalid_session is None:
            raise RuntimeError("invalid-budget-session-not-created")
        invalid_status = ubus(container, "benchmark_status", {"sessionId": invalid_session["sessionId"]})
        if (invalid_budget_result.get("error") != "invalid-companion-traffic-budget"
                or (invalid_status.get("session") or {}).get("transactionId") is not None
                or (invalid_status.get("session") or {}).get("controlEvidence") is not None
                or final_invalid.get("status") != "revoked"):
            raise RuntimeError("core-budget-negative-check-failed")

    grant = grant_local_scope(container, suffix + "-ab")
    session = None
    final_auth = None
    try:
        session = start_session(container, suffix + "-ab")
        control_evidence = run_leg(container, session, "control", 55201)
        control_result = submit_leg(container, session, "control", control_evidence)
        if control_result.get("ok") is not True or control_result.get("stage") != "candidate":
            raise RuntimeError(f"control-leg-refused:{control_result.get('error')}")
        candidate_session = control_result.get("session") or {}
        if not candidate_session.get("transactionId"):
            raise RuntimeError("candidate-transaction-not-created")
        candidate_evidence = run_leg(container, session, "candidate", 55201)
        candidate_result = submit_leg(container, session, "candidate", candidate_evidence)
    finally:
        final_auth = revoke_local_scope(container, grant, suffix + "-ab")

    if session is None:
        raise RuntimeError("local-benchmark-session-not-created")

    final_status = ubus(container, "benchmark_status", {"sessionId": session["sessionId"]})
    final_session = final_status.get("session") or {}
    result_payload = final_session.get("result") or {}
    after_config = digest(container, "/etc/config/performance-manager")
    after_cc = current_cc(container)
    outcome_pass = (
        candidate_result.get("ok") is True
        and candidate_result.get("stage") == "result"
        and result_payload.get("rolledBack") is True
        and after_cc == before_cc
        and after_config == before_config
        and final_auth.get("status") == "revoked"
    )
    validated = result_payload.get("validated") is True
    output = {
        "verdict": "PASS" if outcome_pass else "FAIL",
        "acceptanceClass": "portable-openwrt-local-path-runtime",
        "container": container,
        "installedPackage": f"luci-app-performance-manager-all {expected_package_version}",
        "path": "127.0.0.1 loopback / path:local-endpoint",
        "forwardingPathEvidence": False,
        "sessionId": session["sessionId"],
        "actionId": session["actionId"],
        "controlBitsPerSecond": control_evidence.get("bitsPerSecond"),
        "candidateBitsPerSecond": candidate_evidence.get("bitsPerSecond"),
        "methodologyFingerprintMatched": (final_session.get("companion") or {}).get("methodology") is not None,
        "transactionId": candidate_session.get("transactionId"),
        "rolledBack": result_payload.get("rolledBack"),
        "resultValidated": validated,
        "userConfigUnchanged": before_config == after_config,
        "tcpCongestionControlRestored": before_cc == after_cc,
        "authorizationFinalStatus": final_auth.get("status"),
        "invalidBudgetCheck": None if invalid_budget_result is None else invalid_budget_result.get("error"),
        "candidateResult": candidate_result,
        "limits": [
            "Loopback L2 evidence only; it does not validate LAN-to-WAN forwarding.",
            "A resultValidated=false outcome remains diagnostic and cannot count as validated performance gain.",
            "The OpenWrt rootfs runs on an OrbStack host kernel, not a matching physical router kernel."
        ],
    }
    if args.output:
        Path(args.output).write_text(json.dumps(output, indent=2) + "\n")
    print(json.dumps(output, indent=2))
    return 0 if outcome_pass else 1


if __name__ == "__main__":
    raise SystemExit(main())
