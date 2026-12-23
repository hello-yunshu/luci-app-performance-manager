import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS))
spec = importlib.util.spec_from_file_location("verify_apks_optional", SCRIPTS / "verify_apks.py")
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)


APK_POLICY_VERSION = next(
    row["openwrtVersion"] for row in verify.NATIVE_TARGET_POLICY
    if row["packageArch"] == "x86_64" and row["packageManagerFormat"] == "apk"
    and row["legacySplitComposition"] == "required"
)
OPTIONAL = "performance-manager-loopback-endpoint"
REQUIRED = {
    "performance-manager-core", "python3-light", "python3-ctypes", "python3-logging", "python3-urllib", "iperf3", "iputils-ping",
}


class OptionalPackageVerifierTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.package = Path(self.tmp.name) / f"{OPTIONAL}-1.1.5-r4.apk"
        self.package.write_bytes(b"verified optional package bytes")

    def metadata(self, **overrides):
        record = {
            "pkgname": OPTIONAL,
            "pkgver": verify.expected_optional_pkgver(OPTIONAL, "1.1.5"),
            "arch": "noarch",
            "depend": sorted(REQUIRED),
        }
        record.update(overrides)
        return record

    def test_missing_optional_artifact_is_recorded_without_becoming_required(self):
        records, failures = verify.verify_optional_pm_artifacts({}, "apk", "1.1.5")
        self.assertEqual(failures, [])
        self.assertEqual(records[OPTIONAL]["status"], "optional-not-built")
        self.assertTrue(records[OPTIONAL]["optional"])
        self.assertNotIn(OPTIONAL, verify.expected_packages("x86_64", "apk", APK_POLICY_VERSION))

    def test_required_pm_pkgver_includes_recipe_release_suffix(self):
        self.assertEqual(verify.expected_pm_pkgver("performance-manager", "1.1.5"), "1.1.5-r1")
        self.assertEqual(verify.expected_pm_pkgver("luci-app-performance-manager", "1.1.5"), "1.1.5-r1")
        with self.assertRaisesRegex(ValueError, "no repository-owned PM package recipe"):
            verify.expected_pm_pkgver("rill-runtime", "1.5.6")

    def test_present_optional_artifact_has_exact_identity_dependencies_and_hash(self):
        with patch.object(verify, "package_file_content", side_effect=lambda _package, path:
                          verify.OPTIONAL_PM_PACKAGES[OPTIONAL]["payloads"][path].read_bytes()):
            records, failures = verify.verify_optional_pm_artifacts(
                {OPTIONAL: [(self.package, self.metadata())]}, "apk", "1.1.5")
        self.assertEqual(failures, [])
        record = records[OPTIONAL]
        self.assertEqual(record["status"], "ok")
        self.assertEqual(record["pkgname"], OPTIONAL)
        self.assertEqual(record["pkgver"], verify.expected_optional_pkgver(OPTIONAL, "1.1.5"))
        self.assertEqual(record["arch"], "noarch")
        self.assertEqual(set(record["requiredDepends"]), REQUIRED)
        self.assertEqual(record["missingDepends"], [])
        self.assertTrue(all(item["status"] == "match" for item in record["installedPayload"].values()))
        self.assertEqual(record["sha256"], verify.sha256(self.package))
        self.assertEqual(len(record["sha256"]), 64)

    def test_mismatched_optional_payload_fails_exact_verification(self):
        with patch.object(verify, "package_file_content", return_value=b"stale payload"):
            records, failures = verify.verify_optional_pm_artifacts(
                {OPTIONAL: [(self.package, self.metadata())]}, "apk", "1.1.5")
        self.assertEqual(records[OPTIONAL]["status"], "mismatch")
        self.assertTrue(any("does not match current repository payload" in failure for failure in failures))

    def test_wrong_name_version_arch_dependencies_and_uncomputable_hash_fail(self):
        bad_cases = [
            ({"pkgname": "performance-manager-other"}, "pkgname"),
            ({"pkgver": "1.1.1-r1"}, "pkgver"),
            ({"pkgver": "1.1.5-r2"}, "pkgver"),
            ({"arch": "x86_64"}, "arch"),
            ({"depend": ["performance-manager-core"]}, "required dependencies missing"),
        ]
        for overrides, expected_error in bad_cases:
            with self.subTest(overrides=overrides):
                records, failures = verify.verify_optional_pm_artifacts(
                    {OPTIONAL: [(self.package, self.metadata(**overrides))]}, "apk", "1.1.5")
                self.assertEqual(records[OPTIONAL]["status"], "mismatch")
                self.assertTrue(any(expected_error in failure for failure in failures), failures)

        with patch.object(verify, "sha256", return_value="not-a-sha256"):
            records, failures = verify.verify_optional_pm_artifacts(
                {OPTIONAL: [(self.package, self.metadata())]}, "apk", "1.1.5")
        self.assertEqual(records[OPTIONAL]["status"], "mismatch")
        self.assertTrue(any("artifact SHA256" in failure for failure in failures))

    def test_duplicate_optional_artifacts_fail(self):
        other = Path(self.tmp.name) / f"{OPTIONAL}-1.1.5-r4-copy.apk"
        other.write_bytes(b"duplicate")
        records, failures = verify.verify_optional_pm_artifacts(
            {OPTIONAL: [(self.package, self.metadata()), (other, self.metadata())]}, "apk", "1.1.5")
        self.assertEqual(records[OPTIONAL]["status"], "duplicate")
        self.assertTrue(any("multiple APKs" in failure for failure in failures))

    def test_unknown_prefix_package_and_unreadable_pm_artifact_fail(self):
        unknown = Path(self.tmp.name) / "performance-manager-unapproved-1.1.5-r1.apk"
        unknown.write_bytes(b"unknown")
        collisions = verify.unexpected_prefix_packages(
            {"performance-manager-unapproved": [(unknown, {"pkgname": "performance-manager-unapproved"})]},
            verify.expected_packages("x86_64", "apk", APK_POLICY_VERSION))
        self.assertEqual(collisions, [unknown.name])
        self.assertTrue(verify.has_pm_artifact_prefix(unknown.name,
                                                      verify.expected_packages("x86_64", "apk", APK_POLICY_VERSION)))


if __name__ == "__main__":
    unittest.main()
