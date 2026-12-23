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


def bump(version):
    major, minor, patch = (int(part) for part in version.split("."))
    return f"{major}.{minor}.{patch + 1}"


class OpenWrtWatcherTests(unittest.TestCase):
    def next_versions(self):
        rows = openwrt_targets.load()
        return rows, bump(openwrt_targets.latest_version(rows, "ipk")), bump(openwrt_targets.latest_version(rows, "apk"))

    def test_plan_inherits_targets_for_patch_releases(self):
        rows, _, next_apk = self.next_versions()
        current_apk = openwrt_targets.latest_version(rows, "apk")
        expected_rows = [row for row in rows if row["openwrtVersion"] == current_apk]
        index = {"stable_version": next_apk, "oldstable_version": openwrt_targets.latest_version(rows, "ipk")}
        change = watch.plan(index, rows)
        self.assertEqual(change.versions, [next_apk])
        self.assertEqual(len(change.additions), len(expected_rows))
        self.assertEqual({row["packageManager"] for row in change.additions}, {"apk"})
        self.assertEqual({row["openwrtVersion"] for row in change.additions}, {next_apk})
        self.assertFalse(change.manual)

    def test_plan_handles_oldstable_patch_with_ipk(self):
        rows, next_ipk, _ = self.next_versions()
        current_ipk = openwrt_targets.latest_version(rows, "ipk")
        expected_rows = [row for row in rows if row["openwrtVersion"] == current_ipk]
        index = {"stable_version": openwrt_targets.latest_version(rows, "apk"), "oldstable_version": next_ipk}
        change = watch.plan(index, rows)
        self.assertEqual(change.versions, [next_ipk])
        self.assertEqual({row["packageManager"] for row in change.additions}, {"ipk"})
        self.assertEqual(len(change.additions), len(expected_rows))

    def test_plan_leaves_new_series_for_manual_review(self):
        rows, _, _ = self.next_versions()
        index = {"stable_version": "26.03.0", "oldstable_version": openwrt_targets.latest_version(rows, "apk")}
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
                "contracts/openwrt-native-targets.json",
            ):
                dst = root / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy(ROOT / rel, dst)
            rows = openwrt_targets.load(root)
            next_ipk = bump(openwrt_targets.latest_version(rows, "ipk"))
            next_apk = bump(openwrt_targets.latest_version(rows, "apk"))
            index = {"stable_version": next_apk, "oldstable_version": next_ipk}
            change = watch.plan(index, rows)
            updated = watch.apply(root, rows, change)
            current_apk = openwrt_targets.latest_version(rows, "apk")
            self.assertEqual(len(updated), len(rows))
            self.assertEqual(openwrt_targets.latest_version(updated, "apk"), next_apk)
            metadata_text = (root / "metadata/openwrt-targets.json").read_text()
            self.assertIn(next_apk, metadata_text)
            self.assertNotIn(f'"openwrtVersion": "{current_apk}"', metadata_text)
            self.assertIn(next_apk, (root / ".github/workflows/stable-target-matrix.yml").read_text())
            self.assertIn(next_apk, (root / "scripts/full_upgrade_gate.py").read_text())
            self.assertIn(f"{next_ipk} / {next_apk}", (root / "README.md").read_text())
            policy = json.loads((root / "contracts/openwrt-native-targets.json").read_text())
            self.assertEqual({row["openwrtVersion"] for row in policy["targets"]}, {next_ipk, next_apk})

    def test_workflow_matrix_matches_registry(self):
        rows = openwrt_targets.load()
        matrix = openwrt_targets.workflow_matrix(rows)
        self.assertEqual(len(matrix["include"]), len(rows))
        self.assertEqual({item["openwrt_version"] for item in matrix["include"]},
                         {row["openwrtVersion"] for row in rows})
        args = openwrt_targets.expected_target_args(rows)
        self.assertEqual(len(args), len(rows) * 2)
        self.assertEqual(args[0], "--expected-target")


if __name__ == "__main__":
    unittest.main(verbosity=2)
