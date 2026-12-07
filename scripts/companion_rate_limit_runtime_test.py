#!/usr/bin/env python3
"""Exercise the Companion traffic ceiling against a real local iperf3 server.

This validates the helper's rate limiter only. Loopback is not a forwarding
path and this script must never be used as LAN-to-WAN A/B acceptance evidence.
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


def free_local_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output")
    parser.add_argument("--cap-mbps", type=int, default=2, choices=range(1, 21))
    parser.add_argument("--seconds", type=int, default=3, choices=range(1, 11))
    args = parser.parse_args()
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
                "--latency-samples", "8",
                "--latency-interval-ms", "1000",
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
        # Allow 10% for iperf reporting/interval boundary variance. This check
        # remains local traffic-policy evidence, not a router-path benchmark.
        passed = (
            client.returncode == 0
            and isinstance(envelope, dict)
            and envelope.get("trafficBudget", {}).get("maxPayloadBytes") == expected_budget
            and 0 < actual_bytes <= expected_budget * 1.10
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
