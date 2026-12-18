#!/usr/bin/env python3
"""Exercise the Companion traffic ceiling against a real local iperf3 server.

This validates the helper's rate limiter only. Loopback is not a forwarding
path and this script must never be used as LAN-to-WAN A/B acceptance evidence.

The client runs at the fixed caliber-v2 sampling defaults (50 ICMP requests at
200 ms with a 2000 ms warm-up discard).  A 10 s iperf window leaves 8 s of
loaded traffic after warm-up, which yields at least 30 valid in-window latency
samples.  Shorter windows are rejected by the CLI instead of being silently
accepted as a PASS.
"""
from __future__ import annotations

import argparse
import json
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AGENT = ROOT / "companion" / "pm_companion_agent.py"
# 10 s is the shortest supported window: 2 s warm-up discard leaves 8 s at
# 200 ms intervals (~40 samples), above the 30-sample caliber-v2 minimum.
MIN_WINDOW_SECONDS = 10


def free_local_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output")
    parser.add_argument("--cap-mbps", type=int, default=2, choices=range(1, 21))
    parser.add_argument("--seconds", type=int, default=MIN_WINDOW_SECONDS,
                        choices=range(MIN_WINDOW_SECONDS, 11))
    return parser


def main() -> int:
    args = build_parser().parse_args()
    if not shutil.which("iperf3") or not shutil.which("ping"):
        print(json.dumps({"verdict": "BLOCKED", "reason": "iperf3-and-ping-required"}))
        return 2

    port = free_local_port()
    server = subprocess.Popen(
        ["iperf3", "-s", "-1", "-J", "-p", str(port)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    try:
        # The server has no readiness API; a short startup grace is bounded,
        # and connection readiness is verified by the actual client run.
        time.sleep(0.25)
        client = subprocess.run(
            [
                sys.executable,
                str(AGENT),
                "client",
                "--host", "127.0.0.1",
                "--role", "router-local-client",
                "--session-id", "rate-limit-runtime-check",
                "--phase", "control",
                "--action-id", "network.backlog",
                "--path-id", "path:local-endpoint",
                "--topology-generation", "1",
                "--route-identity", "local-rate-limit-check",
                "--capability-hash", "local-rate-limit-check",
                "--port", str(port),
                "--seconds", str(args.seconds),
                "--latency-samples", "50",
                "--latency-interval-ms", "200",
                "--max-bandwidth-mbps", str(args.cap_mbps),
            ],
            capture_output=True,
            text=True,
            timeout=args.seconds + 30,
            check=False,
        )
        try:
            envelope = json.loads(client.stdout)
        except json.JSONDecodeError:
            envelope = None
        end = ((envelope or {}).get("iperf3") or {}).get("end") or {}
        received = end.get("sum_received") or {}
        sent = end.get("sum_sent") or {}
        actual_bytes = int(received.get("bytes") or sent.get("bytes") or 0)
        expected_budget = args.cap_mbps * 1_000_000 * args.seconds // 8
        methodology = (envelope or {}).get("methodology") or {}
        latency_evidence = (envelope or {}).get("latencyEvidence") or {}
        latency_samples = latency_evidence.get("latencySamples")
        if latency_samples is None:
            latency_samples = latency_evidence.get("samplesInTrafficWindow")
        latency_valid = (
            isinstance(latency_evidence, dict)
            and latency_evidence.get("ok") is True
            and not latency_evidence.get("latencyEvidenceError")
            and isinstance(latency_samples, int)
            and latency_samples >= 30
            and methodology.get("requestedLatencySamples") == 50
            and methodology.get("latencyIntervalMs") == 200
            and methodology.get("latencyWarmupDiscardMs") == 2000
        )
        # Allow 10% for iperf reporting/interval boundary variance. This check
        # remains local traffic-policy evidence, not a router-path benchmark.
        # The latency leg must also carry a valid caliber-v2 summary; a short
        # window or v1 arguments make the Companion exit non-zero and fail here.
        passed = (
            client.returncode == 0
            and isinstance(envelope, dict)
            and envelope.get("trafficBudget", {}).get("maxPayloadBytes") == expected_budget
            and 0 < actual_bytes <= expected_budget * 1.10
            and latency_valid
        )
        result = {
            "verdict": "PASS" if passed else "FAIL",
            "scope": "local-loopback-rate-limiter-only",
            "forwardingPathEvidence": False,
            "server": "real iperf3 -s -1 process bound to 127.0.0.1",
            "client": "real Companion CLI process",
            "capMbps": args.cap_mbps,
            "durationSeconds": args.seconds,
            "maxPayloadBytes": expected_budget,
            "observedPayloadBytes": actual_bytes,
            "latencyCaliber": {
                "requestedLatencySamples": 50,
                "latencyIntervalMs": 200,
                "latencyWarmupDiscardMs": 2000,
                "minimumValidSamples": 30,
            },
            "latencySamplesInTrafficWindow": latency_samples,
            "latencyEvidenceValid": latency_valid,
            "agentReturnCode": client.returncode,
            "agentStderr": client.stderr[-2000:],
        }
        if args.output:
            Path(args.output).write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result, indent=2))
        return 0 if passed else 1
    finally:
        if server.poll() is None:
            server.terminate()
            try:
                server.wait(timeout=3)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait(timeout=3)


if __name__ == "__main__":
    raise SystemExit(main())
