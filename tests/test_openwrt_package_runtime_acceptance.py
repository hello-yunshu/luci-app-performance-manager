import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS))
spec = importlib.util.spec_from_file_location(
    "openwrt_package_runtime_acceptance", SCRIPTS / "openwrt_package_runtime_acceptance.py")
acceptance = importlib.util.module_from_spec(spec)
spec.loader.exec_module(acceptance)


SOURCE = {
    "head": "a" * 40,
    "worktreeDirty": True,
    "worktreeFingerprintSha256": "b" * 64,
}
PACKAGE_SHA = "c" * 64
CORE_SHA = "d" * 64
FILENAME = "luci-app-performance-manager-all-1.1.2-r9.apk"
VERSION = "1.1.2-r9"


def exact_manifest():
    return {
        "contract": "apk-exact-verification",
        "verdict": "PASS",
        "pmCommitSha": SOURCE["head"],
        "sourceTree": SOURCE,
        "packages": {
            "luci-app-performance-manager-all": {
                "status": "ok", "filename": FILENAME, "sha256": PACKAGE_SHA,
                "pkgver": VERSION,
                "installedPayload": {"/usr/sbin/performance-manager.uc": CORE_SHA},
            }
        },
    }


class PackageRuntimeAcceptanceManifestTests(unittest.TestCase):
    def setUp(self):
        self.identity_patch = patch.object(acceptance, "source_identity", return_value=SOURCE)
        self.identity_patch.start()
        self.addCleanup(self.identity_patch.stop)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.manifest_path = Path(self.tmp.name) / "manifest.json"

    def load(self, manifest=None):
        self.manifest_path.write_text(json.dumps(manifest or exact_manifest()))
        return acceptance.load_package_manifest(self.manifest_path, ROOT)

    def test_reads_exact_apk_verification_artifact_and_core_hash(self):
        record = self.load()
        self.assertEqual(record["filename"], FILENAME)
        self.assertEqual(record["sha256"], PACKAGE_SHA)
        self.assertEqual(record["version"], VERSION)
        self.assertEqual(record["coreSha256"], CORE_SHA)

    def test_rejects_head_dirty_and_fingerprint_mismatch(self):
        for key, wrong in (("head", "e" * 40), ("worktreeDirty", False),
                           ("worktreeFingerprintSha256", "f" * 64)):
            with self.subTest(key=key):
                manifest = exact_manifest()
                manifest["sourceTree"] = {**SOURCE, key: wrong}
                with self.assertRaisesRegex(RuntimeError, "build-manifest-source-mismatch"):
                    self.load(manifest)
        manifest = exact_manifest()
        manifest["pmCommitSha"] = "e" * 40
        with self.assertRaisesRegex(RuntimeError, "commit-source-tree-mismatch"):
            self.load(manifest)

    def test_rejects_nonpassing_or_incomplete_manifest(self):
        manifest = exact_manifest()
        manifest["verdict"] = "FAIL"
        with self.assertRaisesRegex(RuntimeError, "not-pass"):
            self.load(manifest)
        manifest = exact_manifest()
        manifest["packages"]["luci-app-performance-manager-all"]["sha256"] = "bad"
        with self.assertRaisesRegex(RuntimeError, "sha256-invalid"):
            self.load(manifest)

    def test_accepts_build_metadata_only_when_full_package_and_exact_gates_agree(self):
        manifest = {
            "verdict": "PASS",
            "repositoryCommitSha": SOURCE["head"],
            "verdicts": {"pmPackagesBuildVerdict": "PASS", "apkExactVerificationVerdict": "PASS"},
            "sourceTree": SOURCE,
            "fullPackage": {"package": "luci-app-performance-manager-all",
                            "filename": FILENAME, "sha256": PACKAGE_SHA},
            "packages": {"luci-app-performance-manager-all": {
                "packageFilename": FILENAME, "packageSha256": PACKAGE_SHA,
                "pkgver": VERSION,
                "installedPayload": {"/usr/sbin/performance-manager.uc": CORE_SHA},
            }},
        }
        self.assertEqual(self.load(manifest)["sha256"], PACKAGE_SHA)
        manifest["verdicts"]["apkExactVerificationVerdict"] = "BLOCKED"
        with self.assertRaisesRegex(RuntimeError, "exact-apk-gates-not-pass"):
            self.load(manifest)

    def test_requires_exact_artifact_filename_sha_version_and_installed_core(self):
        record = self.load()
        acceptance.validate_package_binding(record, "/tmp/" + FILENAME, PACKAGE_SHA,
                                            FILENAME.removesuffix(".apk") +
                                            " x86_64 {feeds/base/pm} (GPL-3.0-only) [installed]\n",
                                            CORE_SHA)
        failures = [
            ("package-path-filename", "/tmp/other.apk", PACKAGE_SHA, FILENAME + "\n", CORE_SHA),
            ("package-path-sha256", "/tmp/" + FILENAME, "e" * 64, FILENAME + "\n", CORE_SHA),
            ("installed-package-version", "/tmp/" + FILENAME, PACKAGE_SHA,
             FILENAME.removesuffix(".apk") + "\nextra\n", CORE_SHA),
            ("installed-package-version", "/tmp/" + FILENAME, PACKAGE_SHA,
             "performance-manager " + VERSION + "\n", CORE_SHA),
            ("installed-core-sha256", "/tmp/" + FILENAME, PACKAGE_SHA,
             FILENAME.removesuffix(".apk") + " x86_64 [installed]\n", "e" * 64),
        ]
        for expected, path, sha, listing, core in failures:
            with self.subTest(expected=expected, listing=listing):
                with self.assertRaisesRegex(RuntimeError, expected):
                    acceptance.validate_package_binding(record, path, sha, listing, core)


if __name__ == "__main__":
    unittest.main()
