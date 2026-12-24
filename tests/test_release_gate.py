import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import aggregate_stable_evidence as stable_evidence  # noqa: E402
class ReleaseGateSourceTests(unittest.TestCase):
    def test_resolve_jobs_get_repository_without_checkout(self):
        for name in ("stable-target-matrix", "stable-aggregate", "stable-release"):
            text = (ROOT / ".github/workflows" / f"{name}.yml").read_text()
            match = re.search(r"(?ms)^  resolve:\n(.*?)(?=^  \S|\Z)", text)
            self.assertIsNotNone(match, name)
            resolve = match.group(1)
            self.assertIn("gh run list", resolve, name)
            self.assertIn("GH_REPO: ${{ github.repository }}", resolve, name)

    def test_release_chain_accepts_chained_workflow_run_events(self):
        for name in ("stable-aggregate", "stable-release"):
            text = (ROOT / ".github/workflows" / f"{name}.yml").read_text()
            self.assertIn("github.event.workflow_run.event == 'workflow_run'", text, name)
            self.assertIn("github.event.workflow_run.event == 'push'", text, name)
            self.assertIn("github.event.workflow_run.head_branch == 'main'", text, name)

    def test_stable_aggregate_passes_exact_build_run_identity_to_matrix_aggregation(self):
        aggregate = (ROOT / ".github/workflows/stable-aggregate.yml").read_text()
        self.assertIn("build_run_attempt: ${{ steps.identity.outputs.build_run_attempt }}", aggregate)
        self.assertIn("printf 'build_run_attempt=%s\\n' \"$build_run_attempt\"", aggregate)
        self.assertIn("fetch-depth: 0", aggregate)
        self.assertIn('--expected-run-id "${{ needs.resolve.outputs.build_run_id }}"', aggregate)
        self.assertIn('--expected-run-attempt "${{ needs.resolve.outputs.build_run_attempt }}"', aggregate)
        collect = (ROOT / "scripts/collect_stable_evidence.py").read_text()
        self.assertIn('parser.add_argument("--expected-run-id", required=True', collect)
        self.assertIn('parser.add_argument("--expected-run-attempt", required=True', collect)
        self.assertIn('"--expected-run-id", args.expected_run_id', collect)
        self.assertIn('"--expected-run-attempt", args.expected_run_attempt', collect)

    def test_source_gate_accepts_only_snapshot_only_child_commits(self):
        import aggregate_stable_evidence as stable
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            subprocess.run(["git", "init", "-q"], cwd=repo, check=True)

            def commit(files, message):
                for relative, content in files.items():
                    path = repo / relative
                    path.parent.mkdir(parents=True, exist_ok=True)
                    path.write_text(content)
                subprocess.run(["git", "-C", str(repo), "add", "-A"], check=True)
                subprocess.run([
                    "git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@t",
                    "commit", "-qm", message,
                ], check=True)
                return subprocess.check_output(
                    ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True
                ).strip()

            source = commit({"src.txt": "a"}, "source")
            snapshot = commit({"docs/FINAL_AUDIT.json": "{}"}, "snapshot")
            self.assertTrue(stable.source_snapshot_commit_allowed(snapshot, source, repo))
            self.assertFalse(stable.source_snapshot_commit_allowed(snapshot, "0" * 40, repo))
            real = commit({"src.txt": "b"}, "real change")
            self.assertFalse(stable.source_snapshot_commit_allowed(real, source, repo))

    def test_four_packages_include_real_all_in_one(self):
        for p in ['performance-manager','luci-app-performance-manager','performance-manager-rill',
                  'luci-app-performance-manager-all']:
            self.assertTrue((ROOT/'package'/p/'Makefile').exists(),p)
        bundle=(ROOT/'package/luci-app-performance-manager-all/Makefile').read_text()
        self.assertIn('po2lmo',bundle)
        self.assertIn('/usr/sbin/performance-manager.uc',bundle)
        self.assertIn('/usr/lib/lua/luci/i18n/performance-manager.zh-cn.lmo',bundle)
        self.assertIn('luci-app-performance-manager/htdocs',bundle)
        self.assertIn('performance-manager-rill/files',bundle)
        self.assertIn('+rill-runtime', bundle)
        self.assertNotIn('+rill-runtime-preview', bundle)
        core = (ROOT/'package/performance-manager/Makefile').read_text()
        self.assertRegex(bundle, r'(?m)^PKG_RELEASE:=[1-9][0-9]*$')
        self.assertEqual(
            re.search(r'(?m)^PKG_RELEASE:=(\d+)$', bundle).group(1),
            re.search(r'(?m)^PKG_RELEASE:=(\d+)$', core).group(1),
        )
        split_glue = (ROOT/'package/performance-manager-rill/Makefile').read_text()
        self.assertEqual(
            re.search(r'(?m)^PKG_RELEASE:=(\d+)$', split_glue).group(1),
            re.search(r'(?m)^PKG_RELEASE:=(\d+)$', core).group(1),
        )
        self.assertNotIn('RILL_RUNTIME_BINARY', bundle)
        self.assertNotIn('PKGARCH:=all', bundle)
        self.assertNotIn('+performance-manager ',bundle)
        self.assertNotIn('+luci-app-performance-manager',bundle)
    def test_core_independent(self):
        m=(ROOT/'package/performance-manager/Makefile').read_text()
        self.assertNotIn('+rpcd',m); self.assertNotIn('+luci-base',m); self.assertNotIn('+performance-manager-rill',m)
    def test_native_packet_steering_respected(self):
        s=(ROOT/'package/performance-manager/files/usr/sbin/performance-manager.uc').read_text()
        self.assertIn("policy: 'observe-respect'",s)
        self.assertIn('/usr/libexec/network/packet-steering.uc',s)
    def test_safe_direct_apply_is_ring_only(self):
        s=(ROOT/'package/performance-manager/files/usr/share/performance-manager/contracts.uc').read_text()
        self.assertIn("SAFE_ACTIONS = [ 'nic.ring.floor' ]",s)

    def test_package_matcher_does_not_confuse_manager_with_runtime(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        from package_composition_gate import package_name
        self.assertEqual(package_name(Path('rill-runtime-v25.12.6-x86_64.apk')), 'rill-runtime')
        self.assertEqual(package_name(Path('rill-runtime-manager-1.0.0-r2.apk')), 'rill-runtime-manager')
        self.assertEqual(
            package_name(Path('luci-app-performance-manager-all-v1.0.7-openwrt-25.12.6-x86_64.apk')),
            'luci-app-performance-manager-all')

    def test_portable_and_hardware_workflows_pin_exact_build_artifact(self):
        for name in ("stable-target-matrix", "hardware-validation"):
            text = (ROOT / ".github/workflows" / f"{name}.yml").read_text()
            self.assertIn(
                '--name "openwrt-${OPENWRT_VERSION}-x86-64-x86_64-packages-and-evidence"',
                text,
                name,
            )
            self.assertNotIn(
                "-path '*x86-64-x86_64-packages-and-evidence/build-metadata.json'",
                text,
                name,
            )
        hardware = (ROOT / ".github/workflows/hardware-validation.yml").read_text()
        self.assertIn(
            '--name "openwrt-${env:OPENWRT_VERSION}-x86-64-x86_64-packages-and-evidence"',
            hardware,
        )

    def test_package_composition_gate_prepares_volatile_dirs_before_install(self):
        gate = (ROOT / "scripts/package_composition_gate.py").read_text()
        prepare = gate.index('"mkdir -p /var/run/ubus /run /var/lock /tmp/performance-manager /etc/performance-manager; "')
        install = gate.index('retry_shell("apk add --allow-untrusted "')
        self.assertLess(prepare, install)
        self.assertIn('"rm -f /var/run/ubus/ubus.sock; "', gate)

    def test_package_composition_gate_forces_fresh_runtime_status_probes(self):
        gate = (ROOT / "scripts/package_composition_gate.py").read_text()
        self.assertIn(r'''fault_status=$(ubus call performance-manager rill_status '{\"refresh\":1}');''', gate)
        self.assertIn(r'''rill_after=$(ubus call performance-manager rill_status '{\"refresh\":1}');''', gate)

    def test_package_composition_gate_rejects_wrong_openwrt_release_metadata(self):
        import package_composition_gate as composition
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "build"
            root.mkdir()
            (root / "build-metadata.json").write_text(json.dumps({
                "repositoryCommitSha": "a" * 40,
                "openwrtVersion": "24.10.8",
                "target": "x86/64",
                "architecture": "x86_64",
            }))
            with self.assertRaisesRegex(SystemExit, "openwrtVersion '24.10.8' does not match expected '25.12.6'"):
                composition.main([
                    "--rootfs", str(Path(temp) / "rootfs"),
                    "--packages", str(root),
                    "--expected-commit", "a" * 40,
                    "--openwrt-version", "25.12.6",
                    "--target", "x86/64",
                    "--package-arch", "x86_64",
                    "--out", str(Path(temp) / "out.json"),
                ])

    def test_build_workflow_retries_qualified_runtime_fetch_and_fails_closed(self):
        build = (ROOT / ".github/workflows/build-openwrt.yml").read_text()
        start = build.index("      - name: Download exact qualified shared Stable Runtime package")
        end = build.index("      - name: Build legacy split Rill fixture", start)
        step = build[start:end]
        self.assertIn("local max_attempts=3", step)
        self.assertIn("RILL_RUNTIME_FETCH_ATTEMPT=", step)
        self.assertIn("RILL_RUNTIME_FETCH_RESULT attempt=", step)
        self.assertIn("RILL_RUNTIME_FETCH_BACKOFF", step)
        self.assertIn('sleep "$delay"', step)
        self.assertIn('return "$status"', step)
        self.assertNotIn("|| true", step)

    def test_portable_pass_authorizes_stable_without_claiming_hardware(self):
        gates = {name: {"status": "PASS"} for name in stable_evidence.PORTABLE_REQUIRED}
        self.assertTrue(stable_evidence.stable_authorization("portable-docker", "PASS", gates))
        gates["portableDocker"]["status"] = "BLOCKED"
        self.assertFalse(stable_evidence.stable_authorization("portable-docker", "PASS", gates))
        hardware = {name: {"status": "PASS"} for name in stable_evidence.EXTERNAL_GATES}
        self.assertFalse(stable_evidence.stable_authorization("hardware", "BLOCKED", hardware))

    def test_hardware_authorization_requires_every_gate(self):
        gates = {name: {"status": "PASS"} for name in stable_evidence.EXTERNAL_GATES}
        self.assertTrue(stable_evidence.stable_authorization("hardware", "PASS", gates))
        gates["hyperV"]["status"] = "BLOCKED"
        self.assertFalse(stable_evidence.stable_authorization("hardware", "PASS", gates))
        gates["hyperV"]["status"] = "PASS"
        gates["resourceSoak12h"]["status"] = "FAIL"
        self.assertFalse(stable_evidence.stable_authorization("hardware", "PASS", gates))

    def test_portable_all_pass_authorizes_stable_with_hardware_not_evaluated(self):
        commit = "a" * 40
        runtime_sha = "b" * 64
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fixtures = {
                "source-audit.json": {"sourceCandidateVerdict": "PASS", "pmCommitSha": commit},
                "rill-provenance.json": {"provenanceVerdict": "PASS", "pmCommitSha": commit,
                                         "runtimeSha256": runtime_sha},
                "rill-runtime.json": {"overallVerdict": "PASS", "pmCommitSha": commit,
                                       "runtimeSha256": runtime_sha},
                "rill-core-integration.json": {"overallVerdict": "PASS", "pmCommitSha": commit,
                                                "runtimeSha256": runtime_sha},
                "build-metadata.json": {"verdicts": {"pmPackagesBuildVerdict": "PASS"},
                                         "repositoryCommitSha": commit},
                "apk-verification.json": {"verdict": "PASS", "pmCommitSha": commit},
                "portable-docker.json": {"verdict": "PASS", "pmCommitSha": commit},
                "package-composition.json": {"verdict": "PASS", "pmCommitSha": commit},
            }
            for filename, payload in fixtures.items():
                (root / filename).write_text(json.dumps(payload))
            output = root / "final-stable-evidence.json"
            result = stable_evidence.main([
                "--evidence-dir", str(root), "--expected-commit", commit,
                "--profile", "portable-docker", "--out", str(output),
            ])
            report = json.loads(output.read_text())
        self.assertEqual(result, 0)
        self.assertEqual(report["portableVerdict"], "PASS")
        self.assertEqual(report["stableReleaseVerdict"], "PASS")
        self.assertEqual(report["hardwareCoverage"], "NOT_EVALUATED")
        self.assertTrue(report["stableReleaseAuthorized"])

    def test_stable_profile_routing_accepts_only_matching_target_workflow(self):
        aggregate = (ROOT / ".github/workflows/stable-aggregate.yml").read_text()
        self.assertIn('inputs.profile', aggregate)
        self.assertIn('portable-docker', aggregate)
        self.assertIn("target_workflow='Portable validation matrix'", aggregate)
        self.assertIn('hardware', aggregate)
        self.assertIn("target_workflow='Hardware validation matrix'", aggregate)
        self.assertIn("unsupported evidence profile", aggregate)
        self.assertIn("target_workflow_path='.github/workflows/stable-target-matrix.yml'", aggregate)
        self.assertIn("target_workflow_path='.github/workflows/hardware-validation.yml'", aggregate)

    def test_public_release_is_immutable_and_new_version_is_selected_from_source(self):
        release = (ROOT / ".github/workflows/stable-release.yml").read_text()
        self.assertIn("remote_tag=", release)
        self.assertIn("exists and is public; refusing mutation", release)
        self.assertIn("gh release upload \"$tag\" release-public/* --clobber", release)
        self.assertIn("release-notes.md", release)
        self.assertNotIn("Hardware-validated", release)
        self.assertEqual((ROOT / "VERSION").read_text().strip(), "1.1.6")
