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
        self.assertNotIn("shell=True", source)
        self.assertIn("""proof = \"PMEP1:\" + base64.b64encode(public_der).decode(\"ascii\") + \":\" + signature""", source)


def shutil_which(name: str) -> str | None:
    import shutil
    return shutil.which(name)


if __name__ == "__main__":
    unittest.main()
