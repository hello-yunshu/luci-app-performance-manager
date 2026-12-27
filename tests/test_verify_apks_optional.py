import importlib.util
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS))
spec = importlib.util.spec_from_file_location("verify_apks_single", SCRIPTS / "verify_apks.py")
verify = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verify)


class SinglePackageVerifierTests(unittest.TestCase):
    def test_expected_packages_are_single_pm_package_and_runtime(self):
        for row in verify.NATIVE_TARGET_POLICY:
            expected = verify.expected_packages(
                row["packageArch"], row["packageManagerFormat"], row["openwrtVersion"])
            self.assertEqual(expected, (verify.ALL_IN_ONE, "rill-runtime"))

    def test_required_pm_pkgver_includes_recipe_release_suffix(self):
        self.assertEqual(verify.expected_pm_pkgver(verify.ALL_IN_ONE, "1.1.8"), "1.1.8-r1")
        for legacy in ("performance-manager", "luci-app-performance-manager",
                       "performance-manager-rill", "performance-manager-loopback-endpoint",
                       "rill-runtime"):
            with self.subTest(name=legacy):
                with self.assertRaisesRegex(ValueError, "no repository-owned PM package recipe"):
                    verify.expected_pm_pkgver(legacy, "1.1.8")

    def test_single_package_payloads_include_core_luci_rill_and_loopback(self):
        payloads = verify.bundle_source_payloads()
        for path in (
            "/usr/sbin/performance-manager.uc",
            "/www/luci-static/resources/view/performance-manager/overview.js",
            "/usr/share/rpcd/acl.d/luci-app-performance-manager.json",
            "/lib/upgrade/keep.d/performance-manager-rill",
            "/usr/sbin/performance-manager-loopback-endpoint",
            "/usr/libexec/performance-manager-loopback/pm_companion_agent.py",
        ):
            with self.subTest(path=path):
                self.assertIn(path, payloads)
                self.assertTrue(payloads[path].is_file())

    def test_single_package_requires_loopback_dependencies_and_all_legacy_conflicts(self):
        required = verify.REQUIRED_DEPENDS[verify.ALL_IN_ONE]
        for dependency in ("python3-light", "python3-ctypes", "python3-logging",
                           "python3-urllib", "iperf3", "iputils-ping"):
            self.assertIn(dependency, required)
        negative = sorted(item for item in required if item.startswith("!"))
        self.assertEqual(negative, [
            "!luci-app-performance-manager>=0",
            "!luci-i18n-performance-manager-zh-cn>=0",
            "!performance-manager-loopback-endpoint>=0",
            "!performance-manager-rill>=0",
            "!performance-manager>=0",
            "!rill-runtime-preview>=0",
        ])
        for conflict in negative:
            with self.subTest(conflict=conflict):
                ok, missing = verify.dependency_check(verify.ALL_IN_ONE, required - {conflict})
                self.assertFalse(ok)
                self.assertEqual(missing, [conflict])

    def test_legacy_or_unknown_pm_artifacts_are_rejected_as_prefix_collisions(self):
        unknown = Path("/tmp/performance-manager-rill-1.1.8-r1.apk")
        expected = verify.expected_packages("x86_64", "apk", "25.12.7")
        self.assertEqual(
            verify.unexpected_prefix_packages(
                {"performance-manager-rill": [(unknown, {"pkgname": "performance-manager-rill"})]},
                expected),
            [unknown.name])
        self.assertTrue(verify.has_pm_artifact_prefix(unknown.name, expected))
        self.assertEqual(verify.OPTIONAL_PM_PACKAGES, {})
        self.assertEqual(verify.LEGACY_SPLIT_PACKAGES, ())


if __name__ == "__main__":
    unittest.main()