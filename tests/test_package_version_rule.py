import shutil
import subprocess
import tarfile
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
HELPER = ROOT / "package-version.mk"


class PackageVersionRuleTests(unittest.TestCase):
    def resolve(self, version_bytes):
        with tempfile.TemporaryDirectory() as directory:
            package = Path(directory) / "package"
            package.mkdir()
            shutil.copyfile(HELPER, package / "package-version.mk")
            if version_bytes is not None:
                (package / "VERSION").write_bytes(version_bytes)
            makefile = package / "Makefile"
            makefile.write_text(
                "include $(dir $(abspath $(lastword $(MAKEFILE_LIST))))package-version.mk\n"
                "all:\n\t@printf '%s\\n' '$(PKG_VERSION)'\n",
                encoding="utf-8",
            )
            return subprocess.run(
                ["make", "-s", "-f", str(makefile)],
                text=True,
                capture_output=True,
                check=False,
            )

    def test_accepts_release_and_maps_rc(self):
        self.assertEqual(self.resolve(b"1.1.2\n").stdout.strip(), "1.1.2")
        self.assertEqual(self.resolve(b"2.0.0-rc.3\n").stdout.strip(), "2.0.0_rc3")

    def test_rejects_malformed_or_multiline_versions(self):
        invalid = (
            b"",
            b"not-a-version\n",
            b"1.1.2 trailing\n",
            b" 1.1.2\n",
            b"1.1.2 \n",
            b"1.1.2\n2.0.0\n",
            b"1.1.2\r\n",
            b"1.1.2-rc.x\n",
            b"1.1.2;touch /tmp/pm-version-injection\n",
        )
        for content in invalid:
            with self.subTest(content=content):
                result = self.resolve(content)
                self.assertNotEqual(result.returncode, 0)

    def test_rejects_missing_version(self):
        result = self.resolve(None)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Missing VERSION", result.stderr)

    def run_adjacent_resolver(self, package):
        (package / "Makefile").write_text(
            "PKG_MAKEFILE_DIR:=$(dir $(abspath $(lastword $(MAKEFILE_LIST))))\n"
            "include $(PKG_MAKEFILE_DIR)package-version.mk\n"
            "all:\n\t@printf '%s\\n' '$(PKG_VERSION)'\n",
            encoding="utf-8",
        )
        return subprocess.run(["make", "-s", "-f", str(package / "Makefile")],
                              capture_output=True, text=True)

    def test_feed_symlink_sdk_staging_and_source_archive_contexts(self):
        recipes = ["performance-manager", "luci-app-performance-manager",
                   "performance-manager-rill", "luci-app-performance-manager-all"]
        for recipe in recipes:
            with self.subTest(recipe=recipe), tempfile.TemporaryDirectory() as directory:
                temp = Path(directory)

                # Source tree as delivered to a feed, followed by a feed link.
                feed_root = temp / "feed-source"
                (feed_root / "package").mkdir(parents=True)
                (feed_root / "VERSION").write_text("1.1.2\n", encoding="utf-8")
                shutil.copyfile(HELPER, feed_root / "package-version.mk")
                feed_pkg = feed_root / "package" / recipe
                feed_pkg.mkdir()
                (feed_pkg / "VERSION").symlink_to("../../VERSION")
                (feed_pkg / "package-version.mk").symlink_to("../../package-version.mk")
                link = temp / "feeds/packages" / recipe
                link.parent.mkdir(parents=True)
                link.symlink_to(feed_pkg, target_is_directory=True)
                result = self.run_adjacent_resolver(link)
                self.assertEqual((result.returncode, result.stdout.strip()), (0, "1.1.2"), result.stderr)

                # Official SDK staging copies feeds below an overlay and puts
                # canonical VERSION/helper files in the SDK package directory.
                sdk = temp / "sdk"
                sdk_pkg = sdk / "package/openwrt-performance-manager" / recipe
                sdk_pkg.mkdir(parents=True)
                (sdk / "package/VERSION").write_text("2.0.0-rc.3\n", encoding="utf-8")
                shutil.copyfile(HELPER, sdk / "package/package-version.mk")
                (sdk_pkg / "VERSION").symlink_to("../../VERSION")
                (sdk_pkg / "package-version.mk").symlink_to("../../package-version.mk")
                result = self.run_adjacent_resolver(sdk_pkg)
                self.assertEqual((result.returncode, result.stdout.strip()), (0, "2.0.0_rc3"), result.stderr)

                # Source archives preserve the relative links after extraction.
                source = temp / "archive-source"
                (source / "package" / recipe).mkdir(parents=True)
                (source / "VERSION").write_text("1.1.2\n", encoding="utf-8")
                shutil.copyfile(HELPER, source / "package-version.mk")
                archived_pkg = source / "package" / recipe
                (archived_pkg / "VERSION").symlink_to("../../VERSION")
                (archived_pkg / "package-version.mk").symlink_to("../../package-version.mk")
                archive = temp / "source.tar"
                with tarfile.open(archive, "w") as tar:
                    tar.add(source, arcname="source")
                extracted = temp / "extracted"
                extracted.mkdir()
                with tarfile.open(archive) as tar:
                    tar.extractall(extracted, filter="data")
                result = self.run_adjacent_resolver(extracted / "source/package" / recipe)
                self.assertEqual((result.returncode, result.stdout.strip()), (0, "1.1.2"), result.stderr)


if __name__ == "__main__":
    unittest.main()
