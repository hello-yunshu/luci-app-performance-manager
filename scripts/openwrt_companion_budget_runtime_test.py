#!/usr/bin/env python3
"""Exercise production Core Companion budget rejection on an isolated router.

The test requests a local controlled session, submits deliberately over-limit
metadata before any measurement or mutation, and verifies denial, revocation,
and unchanged user configuration. It does not run iperf or a candidate.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import time
from pathlib import Path
from typing import Any


def call(container: str, method: str, args: dict[str, Any] | None = None) -> dict[str, Any]:
    cp = subprocess.run(
        ["docker", "exec", container, "ubus", "call", "performance-manager", method,
         json.dumps(args or {}, separators=(",", ":"))],
        text=True,
        capture_output=True,
        timeout=20,
        check=False,
    )
    if cp.returncode:
        raise RuntimeError(f"ubus-{method}-failed:{cp.stderr[-1000:]}")
    try:
        return json.loads(cp.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"ubus-{method}-invalid-json") from exc


def config_sha256(container: str) -> str:
    cp = subprocess.run(
        ["docker", "exec", container, "sha256sum", "/etc/config/performance-manager"],
        text=True,
        capture_output=True,
        timeout=10,
        check=True,
    )
    return cp.stdout.split()[0]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--container", default="pm-openwrt-m4-router")
    parser.add_argument("--output")
    args = parser.parse_args()

    before_config = config_sha256(args.container)
    status_before = call(args.container, "authorization_status")
    auth_before = status_before.get("authorization") or status_before
    initial_revision = int(auth_before.get("revision", 0))
    grant = None
    request_suffix = str(time.time_ns())
    session = None
    control_result = None
    final_auth = None
    try:
        grant_result = call(args.container, "authorization_grant", {
            "mode": "smart_approval",
            "scopes": ["temporary_experiments"],
            "durationSeconds": 300,
            "expectedRevision": initial_revision,
            "requestId": f"r20-budget-grant-{request_suffix}",
        })
        if grant_result.get("ok") is not True:
            raise RuntimeError(f"temporary-grant-refused:{grant_result.get('error')}")
        grant = grant_result.get("authorization") or {}
        start = call(args.container, "benchmark_start", {
            "phase": "begin",
            "actionId": "tcp.cc",
            "pathId": "path:local-endpoint",
            "measurementClass": "controlled_ab",
            "executionSource": "manual",
        })
        session = start.get("session") if start.get("ok") else None
        if not session:
            raise RuntimeError(f"local-controlled-session-unavailable:{start.get('error')}")

        # This payload is intentionally inconsistent with the Core's 20 Mbps
        # maximum. The production control transition must reject it before
        # recording a control leg or applying the candidate.
        duration = 10
        over_limit = 21_000_000
        evidence = {
            "contract": "pm-companion/v2",
            "role": "router-local-client",
            "ok": True,
            "bitsPerSecond": 1_000_000,
            "sessionId": session["sessionId"],
            "phase": "control",
            "actionId": session["actionId"],
            "pathId": session["evaluationPath"],
            "topologyGeneration": session["topologyGeneration"],
            "routeIdentity": session["routeIdentity"],
            "capabilityHash": session["capabilityHash"],
            "latencyMedianMs": 1,
            "latencyP95Ms": 2,
            "methodology": {
                "host": "127.0.0.1",
                "port": 5201,
                "reverse": False,
                "parallel": 1,
                "duration": duration,
                "maxAggregateBitrateBps": over_limit,
                "streamBitrateBps": over_limit,
                "protocol": "iperf3-tcp",
                "tool": "iperf3",
                "toolVersion": "runtime-budget-negative-check",
                "latencyProbe": "icmp-echo",
                "latencySamples": 8,
                "latencyIntervalMs": 1000,
            },
            "trafficBudget": {
                "maxAggregateBitrateBps": over_limit,
                "streamBitrateBps": over_limit,
                "maxPayloadBytes": over_limit * duration // 8,
            },
        }
        control_result = call(args.container, "benchmark_start", {
            "phase": "control",
            "sessionId": session["sessionId"],
            "evidence": evidence,
        })
    finally:
        current = call(args.container, "authorization_status")
        final_auth = current.get("authorization") or current
        if (grant and final_auth.get("status") == "active"
                and final_auth.get("grantId") == grant.get("grantId")):
            revoke = call(args.container, "authorization_change", {
                "operation": "revoke",
                "expectedRevision": int(final_auth.get("revision", 0)),
                "requestId": f"r20-budget-revoke-{request_suffix}",
            })
            final_auth = revoke.get("authorization") or final_auth

    final_session = None
    if session:
        final_session = call(args.container, "benchmark_status", {"sessionId": session["sessionId"]}).get("session")

    after_config = config_sha256(args.container)
    passed = (
        isinstance(control_result, dict)
        and control_result.get("error") == "invalid-companion-traffic-budget"
        and after_config == before_config
        and final_auth is not None
        and final_auth.get("status") == "revoked"
        and final_session is not None
        and final_session.get("transactionId") is None
        and final_session.get("controlEvidence") is None
    )
    result = {
        "verdict": "PASS" if passed else "FAIL",
        "acceptanceClass": "installed-openwrt-core-negative-safety-runtime",
        "container": args.container,
        "overLimitAggregateBps": 21_000_000,
        "expectedCoreError": "invalid-companion-traffic-budget",
        "observedCoreError": (control_result or {}).get("error"),
        "sessionId": (session or {}).get("sessionId"),
        "benchmarkCandidateApplied": bool((final_session or {}).get("transactionId")),
        "sessionStateAfterTest": (final_session or {}).get("state"),
        "authorizationFinalStatus": (final_auth or {}).get("status"),
        "configSha256Before": before_config,
        "configSha256After": after_config,
        "configUnchanged": before_config == after_config,
        "controlResult": control_result,
    }
    if args.output:
        Path(args.output).write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    return 0 if passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
