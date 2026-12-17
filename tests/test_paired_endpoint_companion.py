from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from companion.pm_companion_agent import endpoint_pair_proof


class PairedEndpointCompanionTests(unittest.TestCase):
    def test_pair_proof_is_role_and_ticket_bound_and_key_is_private(self):
        if not shutil_which("openssl"):
            self.skipTest("OpenSSL is required for Ed25519 pairing")
        with tempfile.TemporaryDirectory() as directory:
            identity = Path(directory)
            ticket = "01234567-89ab-cdef-0123-456789abcdef." + "a" * 64
            proof, endpoint_id = endpoint_pair_proof(ticket, "lan-client", identity_dir=identity)
            self.assertTrue(proof.startswith("PMEP1:"))
            self.assertEqual(len(endpoint_id), 64)
            key = identity / "endpoint-ed25519.pem"
            self.assertTrue(key.is_file())
            self.assertEqual(key.stat().st_mode & 0o777, 0o600)
            self.assertEqual(identity.stat().st_mode & 0o777, 0o700)

            # The same identity signs a different ticket into a different proof.
            another, _ = endpoint_pair_proof(
                ticket[:-1] + "b", "lan-client", identity_dir=identity
            )
            self.assertNotEqual(proof, another)

    def test_wan_pair_proof_pins_address_and_port(self):
        if not shutil_which("openssl"):
            self.skipTest("OpenSSL is required for Ed25519 pairing")
        ticket = "01234567-89ab-cdef-0123-456789abcdef." + "b" * 64
        with tempfile.TemporaryDirectory() as directory:
            proof, _ = endpoint_pair_proof(
                ticket, "wan-server", identity_dir=Path(directory), address="198.51.100.8", port=5201
            )
            self.assertTrue(proof.startswith("PMEP1:"))
            with self.assertRaisesRegex(ValueError, "wan-server-address-must-be-ipv4"):
                endpoint_pair_proof(ticket, "wan-server", identity_dir=Path(directory), address="example.com", port=5201)
            with self.assertRaisesRegex(ValueError, "port-out-of-range"):
                endpoint_pair_proof(ticket, "wan-server", identity_dir=Path(directory), address="198.51.100.8", port=0)
            with self.assertRaisesRegex(ValueError, "does-not-advertise"):
                endpoint_pair_proof(ticket, "lan-client", identity_dir=Path(directory), address="198.51.100.8", port=5201)

    def test_pair_cli_does_not_invoke_shell(self):
        source = (Path(__file__).resolve().parents[1] / "companion/pm_companion_agent.py").read_text()
        self.assertIn('sub.add_parser("pair"', source)
        self.assertIn('sub.add_parser("agent"', source)
        self.assertNotIn("shell=True", source)
        self.assertIn("""proof = \"PMEP1:\" + base64.b64encode(public_der).decode(\"ascii\") + \":\" + signature""", source)

    def test_payload_signature_uses_canonical_sorted_object_keys(self):
        if not shutil_which("openssl"):
            self.skipTest("OpenSSL is required for Ed25519 signing")
        from companion.pm_companion_agent import endpoint_sign_payload
        with tempfile.TemporaryDirectory() as directory:
            identity = Path(directory)
            first, _ = endpoint_sign_payload("pm-paired-agent/v1",
                                             {"op": "lan-poll", "pairId": "p", "challenge": "c"}, identity)
            second, _ = endpoint_sign_payload("pm-paired-agent/v1",
                                              {"challenge": "c", "pairId": "p", "op": "lan-poll"}, identity)
            self.assertEqual(first, second)

    def test_agent_transport_signs_every_operation_and_uses_fixed_cgi(self):
        source = (Path(__file__).resolve().parents[1] / "companion/pm_companion_agent.py").read_text()
        self.assertIn('endpoint_sign_payload("pm-paired-agent/v1", message', source)
        self.assertIn('"/cgi-bin/performance-manager-endpoint"', source)
        self.assertIn('json.dumps(wire_message, sort_keys=True, separators=(",", ":"))', source)
        self.assertIn('lease["targetHost"]', source)
        self.assertIn('lease["targetPort"]', source)
        self.assertIn('"duration": 10', source)
        self.assertIn('latencyProbe": latency.get("probe", "icmp-echo-during-iperf")', source)
        self.assertIn('"maxAggregateBitrateBps": 10_000_000', source)
        self.assertNotIn("args.command", source)
        cgi = (Path(__file__).resolve().parents[1] /
               "package/performance-manager/files/www/cgi-bin/performance-manager-endpoint").read_text()
        self.assertIn("'performance-manager', 'benchmark_endpoint_pair_agent'", cgi)
        self.assertIn("content_length = int(getenv('CONTENT_LENGTH'", cgi)
        self.assertNotIn("let length =", cgi)
        self.assertNotIn("getenv('HTTP_UBUS", cgi)
        self.assertNotIn("args[0]", cgi)


    def test_lan_agent_does_not_rearm_a_phase_it_already_submitted(self):
        """A poll between control evidence and candidate apply must not re-arm.

        Core keeps the completed control lease claimable to recover a lost
        response.  Re-entering agent_wait_server for that lease waits forever on
        the one-shot server that is already measuring, so the candidate gap
        sweep fails the session with paired-lan-endpoint-disconnected.
        """
        if not shutil_which("openssl"):
            self.skipTest("OpenSSL is required for Ed25519 signing")
        import argparse
        from unittest import mock
        from companion import pm_companion_agent as agent

        lease = {
            "leaseId": "lease-1", "sessionId": "bench-1", "phase": "control",
            "targetHost": "10.0.2.2", "targetPort": 5201, "actionId": "fastpath.software_flow_offload",
            "pathId": "path:lan-to-wan", "topologyGeneration": 2, "routeIdentity": "route-v4:x",
            "capabilityHash": "fnv1a32:x",
        }
        calls: list[str] = []
        polls = {"count": 0}

        def fake_rpc(base_url, pair_id, role, op, fields, identity_dir):
            calls.append(op)
            if op == "lan-poll":
                polls["count"] += 1
                status = "pending" if polls["count"] == 1 else "measuring"
                return {"ok": True, "lease": dict(lease), "serverStatus": status}
            if op == "lan-server-arm":
                return {"ok": True, "armed": True}
            if op == "lan-evidence":
                return {"ok": True, "payload": {"proof": "p"}}
            if op == "lan-signature":
                return {"ok": True, "accepted": True}
            raise AssertionError(f"unexpected agent op {op}")

        args = argparse.Namespace(
            router="http://router", pair_id="pair", role="lan-client", once=False, verbose=False,
            poll_interval=0.0,
        )
        with tempfile.TemporaryDirectory() as directory, \
                mock.patch.object(agent, "agent_rpc", side_effect=fake_rpc), \
                mock.patch.object(agent, "run_iperf_with_latency",
                                  return_value=({"ok": True, "bitsPerSecond": 10_000_000.0},
                                                {"ok": True, "probe": "icmp-echo", "samplesInTrafficWindow": 10})):
            agent.AGENT_SUBMITTED_PHASES.clear()
            identity = Path(directory)
            args.identity_dir = identity
            self.assertTrue(agent.agent_lan_once(args))
            self.assertIn("bench-1|control", agent.AGENT_SUBMITTED_PHASES)
            first = list(calls)
            self.assertIn("lan-server-arm", first)

            calls.clear()
            self.assertFalse(agent.agent_lan_once(args))
            self.assertEqual(calls, ["lan-poll"])
            agent.AGENT_SUBMITTED_PHASES.clear()


def shutil_which(name: str) -> str | None:
    import shutil
    return shutil.which(name)


if __name__ == "__main__":
    unittest.main()
