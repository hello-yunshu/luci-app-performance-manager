import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import openwrt_targets


class OpenWrtTargetsTemplateTests(unittest.TestCase):
    def test_local_copy_carries_shared_template_marker(self):
        self.assertEqual(openwrt_targets.TEMPLATE_VERSION, "1.0.1")
        self.assertEqual(openwrt_targets.TEMPLATE_PROFILE, "native-matrix")

    def test_matrix_and_cli_helpers_match_metadata(self):
        rows = openwrt_targets.load()
        self.assertEqual(len(openwrt_targets.workflow_matrix(rows)["include"]), len(rows))
        self.assertEqual(len(openwrt_targets.expected_target_args(rows)), len(rows) * 2)
        self.assertTrue(openwrt_targets.latest_version(rows, "apk"))


if __name__ == "__main__":
    unittest.main(verbosity=2)