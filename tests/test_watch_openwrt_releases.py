import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import openwrt_targets
import watch_openwrt_releases as watch


class OpenWrtWatcherTests(unittest.TestCase):
    def test_plan_inherits_targets_for_patch_releases(self):
        rows = openwrt_targets.load()
        index = {"stable_version": "25.12.7", "oldstable_version": "24.10.8"}
        change = watch.plan(index, rows)
        self.assertEqual(change.versions, ["25.12.7"])
        self.assertEqual(len(change.additions), 6)
        self.assertEqual({row["packageManager"] for row in change.additions}, {"apk"})
        self.assertEqual({row["openwrtVersion"] for row in change.additions}, {"25.12.7"})
        self.assertFalse(change.manual)

    def test_plan_handles_oldstable_patch_with_ipk(self):
        rows = openwrt_targets.load()
        index = {"stable_version": "25.12.6", "oldstable_version": "24.10.9"}
        change = watch.plan(index, rows)
        self.assertEqual(change.versions, ["24.10.9"])
        self.assertEqual({row["packageManager"] for row in change.additions}, {"ipk"})
        self.assertEqual(len(change.additions), 6)

    def test_plan_leaves_new_series_for_manual_review(self):
        rows = openwrt_targets.load()
        index = {"stable_version": "26.03.0", "oldstable_version": "25.12.6"}
        change = watch.plan(index, rows)
        self.assertEqual(change.versions, [])
        self.assertEqual(change.manual, ["26.03.0"])

    def test_apply_updates_registry_and_apk_baselines(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for rel in (
                "metadata/openwrt-targets.json",
                ".github/workflows/build-luci-ui.yml",
                ".github/workflows/stable-target-matrix.yml",
                ".github/workflows/hardware-validation.yml",
                "scripts/full_upgrade_gate.py",
                "scripts/build_evidence.py",
                "README.md",
                "README.en.md",
            ):
                dst = root / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(ROOT / rel, dst)
            rows = openwrt_targets.load(root)
            index = {"stable_version": "25.12.7", "oldstable_version": "24.10.9"}
            change = watch.plan(index, rows)
            updated = watch.apply(root, rows, change)
            self.assertEqual(len(updated), len(rows) + 12)
            self.assertEqual(openwrt_targets.latest_version(updated, "apk"), "25.12.7")
            self.assertIn("25.12.7", (root / "metadata/openwrt-targets.json").read_text())
            self.assertIn("25.12.7", (root / ".github/workflows/stable-target-matrix.yml").read_text())
            self.assertIn("25.12.7", (root / "scripts/full_upgrade_gate.py").read_text())
            self.assertIn("24.10.9 / 25.12.7", (root / "README.md").read_text())

    def test_workflow_matrix_matches_registry(self):
        rows = openwrt_targets.load()
        matrix = openwrt_targets.workflow_matrix(rows)
        self.assertEqual(len(matrix["include"]), len(rows))
        self.assertEqual({item["openwrt_version"] for item in matrix["include"]},
                         {"24.10.8", "25.12.6"})
        args = openwrt_targets.expected_target_args(rows)
        self.assertEqual(len(args), len(rows) * 2)
        self.assertEqual(args[0], "--expected-target")


if __name__ == "__main__":
    unittest.main(verbosity=2)