import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUNDLE = ROOT / "package/luci-app-performance-manager-all/Makefile"


class AllInOnePackageTests(unittest.TestCase):
    def test_bundle_is_target_specific_and_uses_shared_runtime_glue(self):
        makefile = BUNDLE.read_text()
        for token in (
            "po2lmo", "/usr/sbin/performance-manager.uc",
            "luci-app-performance-manager/htdocs",
            "luci-app-performance-manager/root/usr/share/rpcd",
            "performance-manager-rill/files/lib/upgrade/keep.d/performance-manager-rill",
            "+rill-runtime", "/usr/bin/rill-runtime",
        ):
            self.assertIn(token, makefile)
        self.assertNotIn("PKGARCH:=all", makefile)
        self.assertNotIn("$(INSTALL_BIN) $(RILL_RUNTIME_BINARY)", makefile)
        self.assertNotIn("+rill-runtime ", makefile)

    def test_single_package_declares_timeout_and_loopback_dependencies(self):
        text = BUNDLE.read_text()
        for token in ("+coreutils-timeout", "+python3-light", "+python3-ctypes",
                      "+python3-logging", "+python3-urllib", "+iperf3", "+iputils-ping"):
            self.assertIn(token, text)
        self.assertIn("performance-manager-loopback-endpoint/files/usr/sbin/performance-manager-loopback-endpoint", text)
        self.assertIn("performance-manager-loopback-endpoint/files/usr/libexec/performance-manager-loopback/pm_companion_agent.py", text)

    def test_verifier_requires_timeout_for_single_package(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        import verify_apks

        for name in (verify_apks.ALL_IN_ONE,):
            self.assertIn("coreutils-timeout", verify_apks.REQUIRED_DEPENDS[name])

    def test_iproute2_is_a_runtime_capability_not_a_hard_dependency(self):
        # ip-tiny and ip-full cannot coexist (they conflict on /sbin/ip) while
        # both provide the JSON output the route evidence needs, so a hard
        # dependency on either variant would break the other one.  The package
        # therefore probes the capability at runtime and stays fail-closed when
        # it is absent; it must not silently degrade to text parsing.
        text = BUNDLE.read_text()
        self.assertNotIn("+ip-full", text)
        self.assertNotIn("+ip-tiny", text)
        sys.path.insert(0, str(ROOT / "scripts"))
        import verify_apks

        for name in (verify_apks.ALL_IN_ONE,):
            self.assertNotIn("ip-full", verify_apks.REQUIRED_DEPENDS[name])
            self.assertNotIn("ip-tiny", verify_apks.REQUIRED_DEPENDS[name])
        daemon = (ROOT / "package/performance-manager/files/usr/sbin/performance-manager.uc").read_text()
        self.assertIn("function ip_json_support()", daemon)
        for reason in ("iproute2-missing", "ip-json-unsupported"):
            self.assertIn(reason, daemon)

    def test_missing_timeout_metadata_fails_real_verifier_dependency_gate(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        import verify_apks

        for name in (verify_apks.ALL_IN_ONE,):
            dependencies = set(verify_apks.REQUIRED_DEPENDS[name])
            dependencies.remove("coreutils-timeout")
            ok, missing = verify_apks.dependency_check(name, dependencies)
            self.assertFalse(ok)
            self.assertEqual(missing, ["coreutils-timeout"])

    def test_build_evidence_preserves_runtime_sha_in_installed_payload(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        from build_evidence import feeds_commits, payload_digest

        runtime_sha = "a" * 64
        self.assertEqual(payload_digest({"sha256": runtime_sha}), runtime_sha)
        self.assertEqual(payload_digest({"apkSha256": runtime_sha}), runtime_sha)
        # ui.js is rewritten by the package postinst; the recorded digest must
        # be the post-install bytes or a correct install looks like drift.
        installed_sha = "c" * 64
        self.assertEqual(payload_digest({"apkSha256": runtime_sha,
                                         "expectedPostInstallSha256": installed_sha}),
                         installed_sha)

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            feed = root / "feeds" / "packages"
            feed.mkdir(parents=True)
            subprocess.run(["git", "init", "-q", str(feed)], check=True)
            subprocess.run(["git", "-C", str(feed), "config", "user.email", "test@example.invalid"], check=True)
            subprocess.run(["git", "-C", str(feed), "config", "user.name", "Package evidence test"], check=True)
            (feed / "marker").write_text("feed commit\n")
            subprocess.run(["git", "-C", str(feed), "add", "marker"], check=True)
            subprocess.run(["git", "-C", str(feed), "commit", "-qm", "feed"], check=True)
            expected_commit = subprocess.check_output(
                ["git", "-C", str(feed), "rev-parse", "HEAD"], text=True
            ).strip()
            (root / "feeds" / "packages.tmp").mkdir()
            (root / "feeds" / "unversioned").mkdir()
            self.assertEqual(feeds_commits(root), {"packages": expected_commit})

    def test_bundle_conflicts_with_every_split_owner(self):
        makefile = BUNDLE.read_text()
        conflicts = next(line.split(":=", 1)[1].split() for line in makefile.splitlines()
                         if line.strip().startswith("PM_ALL_CONFLICTS:=") )
        self.assertEqual(set(conflicts), {
            "performance-manager", "luci-app-performance-manager",
            "performance-manager-rill", "performance-manager-loopback-endpoint",
            "rill-runtime-preview", "luci-i18n-performance-manager-zh-cn",
        })
        self.assertIn('CONFLICTS:=$(PM_ALL_CONFLICTS)', makefile)
        self.assertIn('EXTRA_DEPENDS:=$(if $(CONFIG_USE_APK),$(foreach conflict,$(PM_ALL_CONFLICTS),!$(conflict) (>=0)$(comma)))', makefile)

    def test_actual_sdk_negative_dependency_is_not_a_positive_dependency(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        from verify_apks import apk_pkginfo, dependency_check
        # Real unsigned metadata fixture built with official SDK apk mkpkg;
        # it contains no Runtime payload and is not qualification evidence.
        metadata = apk_pkginfo(ROOT / 'tests/fixtures/apk-negative-dependency.apk')
        self.assertEqual(metadata['depend'], ['!rill-runtime>=0'])
        ok, missing = dependency_check('rill-runtime', ['!libc>=0'])
        self.assertFalse(ok)
        self.assertEqual(missing, ['libc'])

    def test_full_verifier_requires_each_declared_negative_dependency(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        from verify_apks import dependency_check, REQUIRED_DEPENDS, ALL_IN_ONE
        required = REQUIRED_DEPENDS[ALL_IN_ONE]
        self.assertEqual(len([item for item in required if item.startswith('!')]), 6)
        for conflict in [item for item in required if item.startswith('!')]:
            with self.subTest(conflict=conflict):
                ok, missing = dependency_check(ALL_IN_ONE, required - {conflict})
                self.assertFalse(ok)
                self.assertEqual(missing, [conflict])

    def test_single_package_still_consumes_external_runtime(self):
        bundle = BUNDLE.read_text()
        self.assertIn("+rill-runtime", bundle)
        self.assertNotIn("cargo", bundle.lower())

    def test_full_payload_map_includes_glue_keep_rule(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        import verify_apks
        payloads = verify_apks.bundle_source_payloads()
        self.assertIn("/lib/upgrade/keep.d/performance-manager-rill", payloads)
        self.assertIn("/usr/sbin/performance-manager.uc", payloads)
        self.assertIn("/usr/share/rpcd/acl.d/luci-app-performance-manager.json", payloads)
        self.assertIn("/usr/sbin/performance-manager-loopback-endpoint", payloads)
        self.assertIn("/usr/libexec/performance-manager-loopback/pm_companion_agent.py", payloads)

    def test_public_release_stager_emits_all_supported_ipk_and_apk_targets(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        from assemble_public_release import TARGETS, assemble_public_apk
        from verify_public_release_assets import verify_public_assets
        commit = "c" * 40
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "input"
            root.mkdir()
            for target_key, target_spec in TARGETS.items():
                release, arch, pkgtype = target_key
                target = root / f"openwrt-{release}-{arch}-{pkgtype}"
                target.mkdir()
                source_name = f"luci-app-performance-manager-all-1.0.4-r1_{arch}.{pkgtype}"
                apk = target / source_name
                apk.write_bytes(f"full-{arch}".encode())
                digest = hashlib.sha256(apk.read_bytes()).hexdigest()
                build = {
                    "repositoryCommitSha": commit, "architecture": arch,
                    "openwrtVersion": release, "packageManagerFormat": pkgtype,
                    "target": target_spec["target"], "verdict": "PASS",
                    "packages": {"luci-app-performance-manager-all": {
                        "status": "ok", "apkFilename": source_name, "apkSha256": digest,
                    }},
                    "fullPackage": {"runtimeBundled": False},
                }
                report = {
                    "pmCommitSha": commit, "arch": arch, "openwrtVersion": release,
                    "pkgtype": pkgtype, "verdict": "PASS",
                    "packages": {"luci-app-performance-manager-all": {
                        "status": "ok", "filename": source_name, "sha256": digest,
                        "arch": arch, "runtimeBinary": {
                            "status": "shared-dependency", "package": "rill-runtime",
                        },
                    }},
                }
                (target / "build-metadata.json").write_text(json.dumps(build))
                (target / "apk-verification.json").write_text(json.dumps(report))
            out = Path(directory) / "public"
            assemble_public_apk(input_root=root, output_root=out,
                                expected_commit=commit, version="1.0.4")
            files = verify_public_assets(out, "1.0.4")
            self.assertEqual(len(files), 13)
            self.assertEqual(files[0], "SHA256SUMS.txt")
            self.assertEqual(sum(name.endswith(".apk") for name in files), 6)
            self.assertEqual(sum(name.endswith(".ipk") for name in files), 6)
            policy = json.loads((ROOT / "contracts/openwrt-native-targets.json").read_text())["targets"]
            ipk_x64 = next(row["openwrtVersion"] for row in policy
                           if row["packageArch"] == "x86_64" and row["packageManagerFormat"] == "ipk")
            apk_x64 = next(row["openwrtVersion"] for row in policy
                           if row["packageArch"] == "x86_64" and row["packageManagerFormat"] == "apk")
            self.assertIn(f"performance-manager-all-v1.0.4-openwrt-{ipk_x64}-x86_64.ipk", files)
            self.assertIn(f"performance-manager-all-v1.0.4-openwrt-{apk_x64}-x86_64.apk", files)

    def test_public_release_rejects_evidence_leaks(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        from verify_public_release_assets import verify_public_assets
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for arch in ("x86_64", "aarch64_generic", "aarch64_cortex-a53"):
                (root / f"performance-manager-all-v1.0.4-{arch}.apk").write_bytes(arch.encode())
            (root / "SHA256SUMS.txt").write_text("\n".join(
                f"{hashlib.sha256((root / f'performance-manager-all-v1.0.4-{arch}.apk').read_bytes()).hexdigest()}  performance-manager-all-v1.0.4-{arch}.apk"
                for arch in ("x86_64", "aarch64_generic", "aarch64_cortex-a53")
            ) + "\n")
            (root / "evidence.json").write_text("{}")
            with self.assertRaises(RuntimeError):
                verify_public_assets(root, "1.0.4")

    def test_full_package_declares_upgrade_safe_conffile_and_prerm(self):
        makefile = BUNDLE.read_text()
        self.assertIn("define Package/luci-app-performance-manager-all/conffiles", makefile)
        self.assertIn("/etc/config/performance-manager", makefile)
        self.assertIn('[ "$${PKG_UPGRADE:-0}" = "1" ] && exit 0', makefile)
        self.assertIn("upgradeSemantics", (ROOT / "scripts/package_composition_gate.py").read_text())

    def test_workflows_use_private_evidence_and_public_whitelist(self):
        build = (ROOT / ".github/workflows/build-openwrt.yml").read_text()
        stable = (ROOT / ".github/workflows/stable-release.yml").read_text()
        prerelease = (ROOT / ".github/workflows/prerelease.yml").read_text()
        for workflow in (build, stable, prerelease):
            self.assertIn("release-public", workflow)
            self.assertIn("verify_public_release_assets.py", workflow)
            self.assertNotIn("release-assets/*", workflow)
        self.assertIn("--evidence-dir release-evidence", build)
        self.assertIn('gh release create "$tag" release-public/*', stable)
        self.assertIn("Hardware Stable not yet qualified", prerelease)

    def test_full_composition_gate_has_one_file_fault_and_uninstall_paths(self):
        gate = (ROOT / "scripts/package_composition_gate.py").read_text()
        for token in (
            'ALL_IN_ONE = ("luci-app-performance-manager-all",)',
            "command -v timeout",
            "apk info -e coreutils-timeout",
            "PM_DEPENDENCY_CLOSURE=PASS",
            "PM_FULL_RILL_FAULT_SMOKE=PASS", "PM_FULL_UNINSTALL_SMOKE=PASS",
            "PM_FULL_RUNTIME_IDENTITY=PASS",
            "apk del luci-app-performance-manager-all", "test -x /usr/bin/rill-runtime",
            "PM_APK_REPOSITORY_TRANSPORT=https", "full_upgrade_gate",
        ):
            self.assertIn(token, gate)
        self.assertIn('opkg install ', gate)
        self.assertNotIn("http://downloads.openwrt.org", gate)

    def test_prerelease_title_does_not_duplicate_rc_suffix(self):
        workflow = (ROOT / ".github/workflows/prerelease.yml").read_text()
        self.assertIn('--title "OpenWrt Performance Manager $version"', workflow)
        self.assertNotIn('--title "OpenWrt Performance Manager $version-rc"', workflow)

    def test_portable_mac_installs_full_apk_once(self):
        script = (ROOT / "tools/docker-validate/run-local-macos.sh").read_text()
        self.assertIn("PM_FULL_APK", script)
        self.assertIn("one-file-installed shared Rill Runtime v3 integration", script)
        self.assertNotIn("PM_RILL_APK", script)
        self.assertNotIn("apk add --no-check-certificate ucode ucode-mod-fs ucode-mod-ubus ucode-mod-uci ucode-mod-rtnl ucode-mod-uloop ucode-mod-socket ucode-mod-log coreutils-timeout", script)

    def test_ui_provision_reads_release_from_single_package_recipe(self):
        provision = (ROOT / "tests/real-luci-ui-provision.sh").read_text()
        self.assertIn('RECIPE="$ROOT/package/luci-app-performance-manager-all"', provision)
        self.assertIn('"$RECIPE/Makefile"', provision)
        self.assertNotIn('"$UI/Makefile"', provision)


if __name__ == "__main__":
    unittest.main()
