import importlib.util
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
SPEC = importlib.util.spec_from_file_location(
    "aggregate_build_matrix_evidence", ROOT / "scripts/aggregate_build_matrix_evidence.py"
)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)
VERIFY_SPEC = importlib.util.spec_from_file_location(
    "verify_apks", ROOT / "scripts/verify_apks.py"
)
VERIFY = importlib.util.module_from_spec(VERIFY_SPEC)
VERIFY_SPEC.loader.exec_module(VERIFY)


class BuildMatrixEvidenceTests(unittest.TestCase):
    def test_build_evidence_accepts_only_matching_commit_and_source_fingerprint(self):
        from build_evidence import evidence_matches_source

        source = {"head": "a" * 40, "worktreeFingerprintSha256": "b" * 64}
        evidence = {"pmCommitSha": "a" * 40, "sourceTree": source}
        self.assertTrue(evidence_matches_source(evidence, "a" * 40, source))
        self.assertFalse(evidence_matches_source(
            {**evidence, "sourceTree": {**source, "worktreeFingerprintSha256": "c" * 64}},
            "a" * 40, source))
        self.assertFalse(evidence_matches_source(
            {"pmCommitSha": "a" * 40}, "a" * 40, source))

    def test_split_composition_requirement_comes_from_native_target_contract(self):
        self.assertIn("luci-app-performance-manager",
                      VERIFY.expected_packages("x86_64", "apk", "25.12.6"))
        self.assertNotIn("performance-manager-rill",
                         VERIFY.expected_packages("aarch64_generic", "apk", "25.12.6"))
        self.assertNotIn("luci-app-performance-manager",
                         VERIFY.expected_packages("x86_64", "ipk", "24.10.8"))
        with self.assertRaises(ValueError):
            VERIFY.expected_packages("x86_64", "apk", "24.10.8")

    def test_aggregates_distinct_native_targets_and_rejects_no_target_shortcut(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            commit = "a" * 40
            for arch, target, fmt in (("x86_64", "x86/64", "apk"), ("aarch64_generic", "armsr/armv8", "apk")):
                target_dir = root / f"openwrt-{arch}"
                target_dir.mkdir()
                runtime_sha = ("1" if arch == "x86_64" else "2") * 64
                common = {
                    "status": "ok", "apkFilename": f"rill-runtime-{arch}.apk",
                    "apkSha256": runtime_sha, "releaseFilename": f"rill-runtime-{arch}.apk",
                }
                build = {
                    "repository": "hello-yunshu/luci-app-performance-manager",
                    "repositoryCommitSha": commit, "openwrtVersion": "25.12.5",
                    "target": target, "architecture": arch, "packageManagerFormat": fmt,
                    "sdkIdentity": f"sdk-{arch}", "sdkArchiveSha256": "3" * 64,
                    "expectedApkPackages": ["rill-runtime"],
                    "packages": {
                        "rill-runtime": common,
                    }, "verdict": "PASS",
                }
                report = {
                    "schemaVersion": 1, "pmCommitSha": commit, "expectedVersion": "1.0.3",
                    "arch": arch, "packages": {
                        "rill-runtime": {
                            "status": "ok", "filename": common["apkFilename"], "sha256": runtime_sha,
                            "releaseFilename": common["releaseFilename"],
                        },
                    }, "verdict": "PASS",
                }
                (target_dir / "build-metadata.json").write_text(json.dumps(build))
                (target_dir / "apk-verification.json").write_text(json.dumps(report))
            out = root / "out"
            self.assertEqual(MODULE.main([
                "--input", str(root), "--out", str(out), "--expected-commit", "a" * 40,
                "--expected-arch", "x86_64", "--expected-arch", "aarch64_generic",
            ]), 0)
            metadata = json.loads((out / "build-metadata.json").read_text())
            self.assertEqual(metadata["matrixCoverage"]["targetCount"], 2)
            self.assertEqual(
                len(metadata["packages"]["rill-runtime"]["targets"]), 2
            )
            self.assertEqual(json.loads((out / "apk-verification.json").read_text())["verdict"], "PASS")

    def test_split_package_absence_is_explicit_contract_na(self):
        original_policy = MODULE.PM_TARGETS
        try:
            MODULE.PM_TARGETS = [
                {"openwrtVersion": "25.12.6", "target": "x86/64", "sdkPrefix": "x86-64",
                 "packageArch": "x86_64", "packageManagerFormat": "apk",
                 "legacySplitComposition": "required"},
                {"openwrtVersion": "25.12.6", "target": "armsr/armv8", "sdkPrefix": "armsr-armv8",
                 "packageArch": "aarch64_generic", "packageManagerFormat": "apk",
                 "legacySplitComposition": "not-required-by-target-contract"},
            ]
            with tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                commit = "b" * 40
                targets = [MODULE.PM_TARGETS[0], MODULE.PM_TARGETS[1]]
                for row in targets:
                    arch = row["packageArch"]
                    folder = root / arch
                    folder.mkdir()
                    source_tree = {"head": commit, "worktreeDirty": False,
                                   "worktreeFingerprintSha256": "c" * 64}
                    packages = {"performance-manager": {"status": "ok", "apkSha256": "1" * 64,
                                                          "apkFilename": f"core-{arch}.apk"}}
                    expected = ["performance-manager"]
                    if row["legacySplitComposition"] == "required":
                        packages["luci-app-performance-manager"] = {
                            "status": "ok", "apkSha256": "2" * 64, "apkFilename": f"split-{arch}.apk"}
                        expected.append("luci-app-performance-manager")
                    metadata = {
                        "repositoryCommitSha": commit, "openwrtVersion": row["openwrtVersion"],
                        "target": row["target"], "architecture": arch,
                        "packageManagerFormat": row["packageManagerFormat"],
                        "sourceTree": source_tree,
                        "sdkIdentity": f"openwrt-sdk-{row['openwrtVersion']}-{row['sdkPrefix']}_test",
                        "sdkArchiveSha256": "3" * 64, "expectedApkPackages": expected,
                        "packages": packages, "verdict": "PASS",
                    }
                    verification_packages = {
                        name: {"status": "ok", "sha256": data["apkSha256"], "arch": arch,
                               "filename": data["apkFilename"]}
                        for name, data in packages.items()
                    }
                    verification = {"pmCommitSha": commit, "openwrtVersion": row["openwrtVersion"],
                                    "pkgtype": "apk", "arch": arch,
                                    "sourceTree": source_tree,
                                    "packages": verification_packages, "verdict": "PASS"}
                    (folder / "build-metadata.json").write_text(json.dumps(metadata))
                    (folder / "apk-verification.json").write_text(json.dumps(verification))
                target_ids = [f"25.12.6:{row['packageArch']}:apk" for row in targets]
                out = root / "out"
                self.assertEqual(MODULE.main([
                    "--input", str(root), "--out", str(out), "--expected-commit", commit,
                    *sum((["--expected-target", target] for target in target_ids), []),
                ]), 0)
                report = json.loads((out / "build-metadata.json").read_text())
                split_rows = report["packages"]["luci-app-performance-manager"]["targets"]
                self.assertEqual(len(split_rows), 2)
                na_row = next(row for row in split_rows if row.get("status") == "not-applicable")
                self.assertEqual(na_row["reason"],
                                 "legacy-split-composition-not-required-by-target-contract")
                for row in targets:
                    folder = root / row["packageArch"]
                    for filename in ("build-metadata.json", "apk-verification.json"):
                        evidence_path = folder / filename
                        evidence = json.loads(evidence_path.read_text())
                        evidence["sourceTree"]["worktreeDirty"] = True
                        evidence_path.write_text(json.dumps(evidence))
                shutil.rmtree(out)
                with self.assertRaisesRegex(RuntimeError, "dirty source tree"):
                    MODULE.main([
                        "--input", str(root), "--out", str(root.parent / f"{root.name}-bad-out"),
                        "--expected-commit", commit,
                        *sum((["--expected-target", target] for target in target_ids), []),
                    ])
                candidate_out = root.parent / f"{root.name}-candidate-out"
                self.assertEqual(MODULE.main([
                    "--input", str(root), "--out", str(candidate_out),
                    "--expected-commit", commit, "--allow-dirty-candidate",
                    *sum((["--expected-target", target] for target in target_ids), []),
                ]), 0)
                candidate = json.loads((candidate_out / "build-metadata.json").read_text())
                self.assertTrue(candidate["candidateOnly"])
                self.assertFalse(candidate["releaseEligible"])
                self.assertTrue(candidate["sourceTree"]["worktreeDirty"])
        finally:
            MODULE.PM_TARGETS = original_policy

    def test_optional_endpoint_is_n_a_only_on_unselected_target_and_hash_bound_when_present(self):
        from build_evidence import optional_package_record

        original_policy = MODULE.PM_TARGETS
        try:
            MODULE.PM_TARGETS = [
                {"openwrtVersion": "25.12.6", "target": "x86/64", "sdkPrefix": "x86-64",
                 "packageArch": "x86_64", "packageManagerFormat": "apk",
                 "legacySplitComposition": "not-required-by-target-contract"},
                {"openwrtVersion": "25.12.6", "target": "armsr/armv8", "sdkPrefix": "armsr-armv8",
                 "packageArch": "aarch64_generic", "packageManagerFormat": "apk",
                 "legacySplitComposition": "not-required-by-target-contract"},
            ]
            optional_name = "performance-manager-loopback-endpoint"
            optional_sha = "d" * 64
            optional_filename = f"{optional_name}-1.1.2-r1.apk"
            absent_record = optional_package_record(
                optional_name, {"status": "optional-not-built", "optional": True}, "m" * 64)
            present_record = optional_package_record(optional_name, {
                "status": "ok", "optional": True, "filename": optional_filename,
                "sha256": optional_sha, "pkgver": "1.1.2-r1", "arch": "noarch",
                "depends": ["performance-manager-core", "python3-light", "python3-ctypes",
                            "iperf3", "iputils-ping"],
                "requiredDepends": ["performance-manager-core", "python3-light", "python3-ctypes",
                                    "iperf3", "iputils-ping"], "missingDepends": [],
            }, "n" * 64)
            self.assertEqual(absent_record["status"], "optional-not-built")
            self.assertTrue(absent_record["optional"])
            self.assertEqual(optional_package_record(optional_name, None, "m" * 64)["status"],
                             "unreported")
            self.assertEqual(present_record["apkFilename"], optional_filename)
            self.assertEqual(present_record["apkSha256"], optional_sha)
            self.assertEqual(present_record["pkgver"], "1.1.2-r1")

            with tempfile.TemporaryDirectory() as temp:
                root = Path(temp)
                commit = "a" * 40
                source_tree = {"head": commit, "worktreeDirty": False,
                               "worktreeFingerprintSha256": "c" * 64}
                for row in MODULE.PM_TARGETS:
                    arch = row["packageArch"]
                    target_dir = root / arch
                    target_dir.mkdir()
                    core_sha = "1" * 64
                    is_x86 = arch == "x86_64"
                    optional_build = present_record if is_x86 else absent_record
                    optional_verification = ({
                        "status": "ok", "optional": True, "filename": optional_filename,
                        "sha256": optional_sha, "pkgname": optional_name,
                        "pkgver": "1.1.2-r1", "arch": "noarch",
                    } if is_x86 else {"status": "optional-not-built", "optional": True})
                    metadata = {
                        "repositoryCommitSha": commit, "openwrtVersion": row["openwrtVersion"],
                        "sourceTree": source_tree, "target": row["target"], "architecture": arch,
                        "packageManagerFormat": "apk", "sdkIdentity":
                            f"openwrt-sdk-25.12.6-{row['sdkPrefix']}_test",
                        "sdkArchiveSha256": "b" * 64, "verdict": "PASS",
                        "expectedApkPackages": ["performance-manager"],
                        "packages": {
                            "performance-manager": {"status": "ok", "apkFilename": f"core-{arch}.apk",
                                                     "apkSha256": core_sha, "arch": "noarch"},
                            optional_name: optional_build,
                        },
                    }
                    verification = {
                        "pmCommitSha": commit, "sourceTree": source_tree,
                        "openwrtVersion": row["openwrtVersion"], "pkgtype": "apk", "arch": arch,
                        "verdict": "PASS", "expectedVersion": "1.1.2",
                        "packages": {
                            "performance-manager": {"status": "ok", "filename": f"core-{arch}.apk",
                                                     "sha256": core_sha, "arch": "noarch"},
                            optional_name: optional_verification,
                        },
                    }
                    (target_dir / "build-metadata.json").write_text(json.dumps(metadata))
                    (target_dir / "apk-verification.json").write_text(json.dumps(verification))

                out = root / "out"
                target_ids = ["25.12.6:x86_64:apk", "25.12.6:aarch64_generic:apk"]
                self.assertEqual(MODULE.main([
                    "--input", str(root), "--out", str(out), "--expected-commit", commit,
                    "--expected-target", target_ids[0], "--expected-target", target_ids[1],
                ]), 0)
                aggregate = json.loads((out / "build-metadata.json").read_text())
                self.assertNotIn(optional_name, aggregate["expectedApkPackages"])
                self.assertIn(optional_name, aggregate["producedApkPackages"])
                optional = aggregate["packages"][optional_name]
                self.assertTrue(optional["optional"])
                by_arch = {target["targetArch"]: target for target in optional["targets"]}
                self.assertEqual(by_arch["x86_64"]["status"], "ok")
                self.assertEqual(by_arch["x86_64"]["apkSha256"], optional_sha)
                self.assertEqual(by_arch["x86_64"]["sdkArchiveSha256"], "b" * 64)
                self.assertEqual(by_arch["aarch64_generic"]["status"], "optional-not-built")
                self.assertIn("optional-package-not-selected", by_arch["aarch64_generic"]["reason"])
        finally:
            MODULE.PM_TARGETS = original_policy


if __name__ == "__main__":
    unittest.main()
