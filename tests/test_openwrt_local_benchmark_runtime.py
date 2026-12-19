import unittest
from pathlib import Path

from scripts.openwrt_local_benchmark_runtime_test import (
    EXPECTED_PACKAGE_VERSION,
    installed_package,
    package_version_from_checkout,
)


class OpenWrtLocalBenchmarkRuntimeTests(unittest.TestCase):
    def test_installed_version_probe_matches_exact_apk_list_entry(self):
        current = package_version_from_checkout()
        previous = "1.1.2-r30"
        output = f"""luci-app-performance-manager-all-1.1.2-r29 x86_64 {{feeds/base/openwrt-performance-manager/luci-app-performance-manager-all}} (GPL-3.0-only) [installed]
luci-app-performance-manager-all-{current} x86_64 {{feeds/base/openwrt-performance-manager/luci-app-performance-manager-all}} (GPL-3.0-only) [installed]
luci-app-performance-manager-all-docs-{current} x86_64 [installed]
"""
        self.assertTrue(installed_package(output))
        self.assertFalse(installed_package(
            "luci-app-performance-manager-all-1.1.2-r29 x86_64 [installed]\n"))
        self.assertFalse(installed_package(
            f"luci-app-performance-manager-all-docs-{current} x86_64 [installed]\n"))

    def test_companion_leg_uses_caliber_v2_minimum_ten_second_window(self):
        source = (Path(__file__).resolve().parents[1] / "scripts/openwrt_local_benchmark_runtime_test.py").read_text()
        self.assertIn('"--seconds", "10"', source)
        self.assertNotIn('"--seconds", "3"', source)

    def test_expected_package_version_tracks_current_release_metadata(self):
        self.assertEqual(EXPECTED_PACKAGE_VERSION, package_version_from_checkout())
        self.assertTrue(installed_package(
            "luci-app-performance-manager-all-1.1.2-r26 x86_64 [installed]\n",
            version="1.1.2-r26"))


if __name__ == "__main__":
    unittest.main()
