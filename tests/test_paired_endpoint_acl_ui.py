import json
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
ACL = json.loads((ROOT / "package/luci-app-performance-manager/root/usr/share/rpcd/acl.d/luci-app-performance-manager.json").read_text())
API = (ROOT / "package/luci-app-performance-manager/htdocs/luci-static/resources/performance-manager/api.js").read_text()
UI = (ROOT / "package/luci-app-performance-manager/htdocs/luci-static/resources/view/performance-manager/overview.js").read_text()
CORE = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()


class PairedEndpointAclUiTests(unittest.TestCase):
    def test_readonly_luci_bootstrap_has_only_nonmutating_feature_probes(self):
        acl = ACL["luci-app-performance-manager"]
        self.assertIn("getFeatures", acl["read"]["ubus"]["luci"])
        self.assertEqual(acl["read"]["ubus"]["session"], ["access"])
        self.assertNotIn("login", acl["read"]["ubus"]["session"])
        self.assertNotIn("network", acl["read"]["uci"])
        self.assertNotIn("network", acl["read"]["ubus"])
        self.assertNotIn("session", acl["write"]["ubus"])

    def test_pair_management_is_available_to_ui_but_worker_claims_are_not(self):
        acl = ACL["luci-app-performance-manager"]
        readable = acl["read"]["ubus"]["performance-manager"]
        writable = acl["write"]["ubus"]["performance-manager"]
        self.assertIn("benchmark_endpoint_pair_status", readable)
        for method in ("benchmark_endpoint_pair_begin", "benchmark_endpoint_pair_enroll",
                       "benchmark_endpoint_pair_confirm", "benchmark_endpoint_pair_revoke"):
            self.assertIn(method, writable)
        self.assertNotIn("benchmark_endpoint_claim", writable)
        self.assertNotIn("benchmark_endpoint_submit", writable)

    def test_ui_uses_compact_pair_proof_and_requires_fingerprint_confirmation(self):
        self.assertIn("endpointPairBegin", API)
        self.assertIn("endpointPairEnroll", API)
        self.assertIn("endpointPairConfirm", API)
        self.assertIn("endpointPairRevoke", API)
        self.assertIn("Companion proof token", UI)
        self.assertIn("Confirm this endpoint identity", UI)
        self.assertIn("Revoke pairing", UI)
        self.assertNotIn("JSON proof", UI)

    def test_pair_registration_alone_does_not_enable_forwarding_capability(self):
        start = CORE.index("function benchmark_endpoint_capability(")
        end = CORE.index("\nfunction benchmark_endpoint_pair_dir(", start)
        capability = CORE[start:end]
        self.assertIn("length(lan)==1 && length(wan)==1", capability)
        self.assertIn("row.status!='active'", capability)
        acl = json.loads((ROOT / "package/luci-app-performance-manager/root/usr/share/rpcd/acl.d/luci-app-performance-manager.json").read_text())
        self.assertNotIn("benchmark_endpoint_pair_agent", acl["luci-app-performance-manager"]["write"]["ubus"]["performance-manager"])
        self.assertNotIn("benchmark_endpoint_pair_agent", acl["luci-app-performance-manager"]["read"]["ubus"]["performance-manager"])


if __name__ == "__main__":
    unittest.main()
