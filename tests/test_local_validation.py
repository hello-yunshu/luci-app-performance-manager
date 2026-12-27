import json
import hashlib
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path

import jsonschema


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tools/docker-validate/run-local-macos.sh"
SCHEMA = ROOT / "contracts/evidence/portable-macos-docker.schema.json"


class LocalValidationTests(unittest.TestCase):
    def test_luci_navigation_has_five_primary_destinations_and_nested_expert_tools(self):
        menu = json.loads((ROOT / "package/luci-app-performance-manager/root/usr/share/luci/menu.d/luci-app-performance-manager.json").read_text())
        root = "admin/services/performance-manager/"
        primary = {key.removeprefix(root) for key, node in menu.items() if key.startswith(root) and "/" not in key[len(root):] and node.get("title")}
        self.assertEqual(primary, {"overview", "optimize", "history", "settings", "access"})
        self.assertEqual(sorted(primary, key=lambda key: menu[root + key]["order"]),
                         ["overview", "settings", "access", "optimize", "history"])
        for old_path in ("benchmark", "capabilities", "rill", "advanced"):
            node = menu[root + old_path]
            self.assertNotIn("title", node)
            self.assertEqual(node["action"], {
                "type": "alias",
                "path": root + "optimize/expert/" + old_path,
            })
        expert = [key for key in menu if key.startswith(root + "optimize/expert/")]
        self.assertEqual({key.rsplit("/", 1)[-1] for key in expert}, {"benchmark", "capabilities", "rill", "advanced"})
        self.assertEqual(menu[root + "optimize/expert"]["title"], "Expert tools")

    def test_mac_validation_script_exists_and_checks_docker(self):
        text = SCRIPT.read_text()
        self.assertTrue(SCRIPT.is_file())
        self.assertIn("docker version", text)
        self.assertIn("docker info", text)
        self.assertIn("docker-unavailable", text)

    def test_mac_validation_uses_amd64_and_verifies_rootfs_checksum(self):
        text = SCRIPT.read_text()
        self.assertIn("DOCKER_PLATFORM=linux/amd64", text)
        self.assertIn("sha256sums", text)
        self.assertIn("sha256sum -c", text)
        self.assertIn('grep -Eq "^[0-9a-f]{64}$"', text)
        self.assertIn("openwrt-25.12.6-x86-64-rootfs.tar.gz", text)
        self.assertIn(r"r'Ran (\d+) tests?'", text)

    def test_source_audit_normalizes_nondeterministic_temp_paths(self):
        text = (ROOT / "scripts/final_audit.py").read_text()
        self.assertIn("stable_output_tail", text)
        self.assertIn("<temporary-path>", text)

    def test_pr_static_checkout_uses_head_sha_not_synthetic_merge_commit(self):
        ci = (ROOT / ".github/workflows/ci.yml").read_text()
        static = ci[ci.index("  static:"):ci.index("  rill-runtime-v3:")]
        checkout = static[:static.index("uses: actions/setup-python@v7")]
        self.assertIn("actions/checkout@v7", checkout)
        self.assertIn("ref: ${{ github.event.pull_request.head.sha || github.sha }}", checkout)
        self.assertIn("fetch-depth: 0", checkout)
        self.assertIn("make audit", static)

    def test_build_workflow_retries_rill_clone_with_bounded_fail_closed_backoff(self):
        build = (ROOT / ".github/workflows/build-openwrt.yml").read_text()
        self.assertIn("ref: ${{ github.event.pull_request.head.sha || github.sha }}", build)
        start = build.index("      - name: Checkout canonical Runtime packages at explicit immutable commit")
        end = build.index("      - name: Install SDK host dependencies", start)
        step = build[start:end]
        self.assertIn("git clone --filter=blob:none https://github.com/hello-yunshu/rill-openwrt-packages.git rill-openwrt-packages", step)
        self.assertIn("local max_attempts=3", step)
        self.assertIn("RILL_CLONE_ATTEMPT=", step)
        self.assertIn("RILL_CLONE_RESULT attempt=", step)
        self.assertIn("RILL_CLONE_BACKOFF", step)
        self.assertIn("sleep \"$delay\"", step)
        self.assertIn("return \"$status\"", step)
        self.assertIn("clone_rill_packages", step)
        self.assertNotIn("|| true", step)
        self.assertIn("|| status=$?", step)

    def test_pr_ui_caller_delegates_to_shared_reusable_workflow(self):
        workflow = (ROOT / ".github/workflows/real-luci-ui.yml").read_text()
        self.assertIn("hello-yunshu/openwrt-release-automation/.github/workflows/reusable-real-luci-ui.yml@real-luci-ui-gate-v1", workflow)
        self.assertIn("suite: pm", workflow)
        self.assertIn("name: real-luci-ui", workflow)
        self.assertIn("types: [opened, synchronize, reopened, labeled]", workflow)
        self.assertNotIn("actions/checkout@", workflow)

    def test_audit_workflows_checkout_full_history(self):
        ci = (ROOT / ".github/workflows/ci.yml").read_text()
        static = ci[ci.index("  static:"):ci.index("  rill-runtime-v3:")]
        self.assertIn("actions/checkout@v7", static)
        self.assertIn("fetch-depth: 0", static)
        build = (ROOT / ".github/workflows/build-openwrt.yml").read_text()
        start = build.index("  openwrt-sdk-build:")
        import re
        next_job = re.search(r"\n  [a-zA-Z][a-zA-Z0-9_-]*:\n", build[start + 1:])
        sdk_job = build[start:start + 1 + next_job.start()] if next_job else build[start:]
        self.assertIn("fetch-depth: 0", sdk_job)

    def _synthetic_audit_repo(self, repo: Path) -> str:
        """Create a minimal git repo whose audit snapshot is a child commit."""
        for script in (
            "validate_contracts.py", "host_syntax_check.py", "source_gates.py",
            "rill_contract_check.py", "resource_budget.py",
        ):
            (repo / "scripts").mkdir(exist_ok=True)
            (repo / "scripts" / script).write_text("print('PASS')\n")
        shutil.copy2(ROOT / "scripts/final_audit.py", repo / "scripts/final_audit.py")
        (repo / "VERSION").write_text("1.1.2\n")
        (repo / "docs").mkdir(exist_ok=True)
        (repo / "docs/HOST_SYNTAX_REPORT.json").write_text(
            json.dumps({"errorCount": 0, "checks": []}) + "\n")
        (repo / "docs/SOURCE_GATES.json").write_text(
            json.dumps({"allPassed": True, "phases": {}}) + "\n")
        (repo / "docs/RESOURCE_BUDGET.json").write_text("{}\n")
        (repo / "docs/rill-integration-status.json").write_text(
            json.dumps({"staticContractVerdict": "PASS",
                        "releasePinStructureVerdict": "PASS"}) + "\n")
        for name in ("performance-manager", "luci-app-performance-manager",
                     "performance-manager-rill", "luci-app-performance-manager-all"):
            (repo / "package" / name).mkdir(parents=True, exist_ok=True)
            (repo / "package" / name / "Makefile").write_text("all:\n")
        (repo / "tests").mkdir(exist_ok=True)
        (repo / "tests/test_ok.py").write_text(
            "import unittest\nclass Ok(unittest.TestCase):\n"
            "    def test_ok(self): self.assertTrue(True)\n")
        git = ["git", "-C", str(repo),
               "-c", "user.name=Audit Test", "-c", "user.email=audit@example.invalid"]
        subprocess.run(git + ["init", "-q"], check=True, capture_output=True)
        subprocess.run(git + ["add", "--all"], check=True, capture_output=True)
        subprocess.run(git + ["commit", "-qm", "source"], check=True, capture_output=True)
        source_sha = subprocess.check_output(
            ["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
        # A commit that changes only generated audit evidence is a snapshot
        # child and must not become pmCommitSha.
        (repo / "docs/FINAL_AUDIT.json").write_text('{"snapshot": "original"}\n')
        subprocess.run(git + ["add", "docs/FINAL_AUDIT.json"], check=True, capture_output=True)
        subprocess.run(git + ["commit", "-qm", "snapshot"], check=True, capture_output=True)
        return source_sha

    def test_source_audit_skips_snapshot_child_in_full_history(self):
        with tempfile.TemporaryDirectory() as directory:
            origin = Path(directory) / "origin"
            origin.mkdir()
            source_sha = self._synthetic_audit_repo(origin)
            clone = Path(directory) / "clone"
            subprocess.run(["git", "clone", "--no-local", str(origin), str(clone)],
                           check=True, capture_output=True, text=True)
            completed = subprocess.run(
                [sys.executable, "scripts/final_audit.py"], cwd=clone,
                capture_output=True, text=True,
            )
            self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)
            report = json.loads((clone / "docs/FINAL_AUDIT.json").read_text())
            self.assertEqual(report["pmCommitSha"], source_sha)

    def test_source_audit_fails_closed_in_shallow_clone_with_snapshot_child(self):
        with tempfile.TemporaryDirectory() as directory:
            origin = Path(directory) / "origin"
            origin.mkdir()
            self._synthetic_audit_repo(origin)
            shallow = Path(directory) / "shallow"
            subprocess.run(
                ["git", "clone", "--depth", "1", "--no-local", origin.as_uri(), str(shallow)],
                check=True, capture_output=True, text=True,
            )
            self.assertEqual(
                subprocess.check_output(
                    ["git", "-C", str(shallow), "rev-parse", "--is-shallow-repository"],
                    text=True).strip(),
                "true",
            )
            snapshot_before = (shallow / "docs/FINAL_AUDIT.json").read_text()
            completed = subprocess.run(
                [sys.executable, "scripts/final_audit.py"], cwd=shallow,
                capture_output=True, text=True,
            )
            self.assertNotEqual(completed.returncode, 0)
            self.assertIn("shallow git history", completed.stderr)
            self.assertEqual(snapshot_before,
                             (shallow / "docs/FINAL_AUDIT.json").read_text())

    def test_mac_validation_reuses_existing_gates_and_exact_artifact_identity(self):
        text = SCRIPT.read_text()
        for token in (
            "build-harness.py",
            "scripts/package_composition_gate.py",
            "scripts/portable_docker_gate.py",
            "scripts/verify_action_run_identity.py",
            "from artifact_identity import resolve_artifact",
            "repositoryCommitSha",
            "pmCommitSha",
        ):
            self.assertIn(token, text)

    def test_portable_evidence_cannot_authorize_stable_or_hardware(self):
        schema = json.loads(SCHEMA.read_text())
        self.assertEqual(schema["properties"]["profile"]["const"], "portable-macos-docker")
        self.assertEqual(schema["properties"]["hardwareCoverage"]["const"], "NOT_EVALUATED")
        self.assertIs(schema["properties"]["stableReleaseAuthorized"]["const"], False)
        sample = {
            "schemaVersion": 1,
            "profile": "portable-macos-docker",
            "pmCommitSha": "a" * 40,
            "host": {"os": "macOS", "architecture": "arm64"},
            "docker": {"platform": "linux/amd64", "version": "29"},
            "openwrt": {"version": "25.12.6", "target": "x86/64", "rootfsSha256": None},
            "sourceTests": "PASS", "coreRuntime": "BLOCKED", "runtimeV3": "BLOCKED",
            "packageComposition": "BLOCKED", "serviceSmoke": "BLOCKED", "ubusSmoke": "BLOCKED",
            "rillRemovalSmoke": "BLOCKED", "portableVerdict": "BLOCKED",
            "fullUpgrade": "BLOCKED", "pristineRootfs": "BLOCKED",
            "repositoryTransport": "NOT_EVALUATED", "transportVerdict": "BLOCKED",
            "hardwareCoverage": "NOT_EVALUATED", "stableReleaseAuthorized": False,
            "reason": "docker-unavailable", "artifact": {"identityVerdict": "NOT_EVALUATED"},
        }
        jsonschema.Draft202012Validator(schema).validate(sample)

    def test_hardware_aggregator_does_not_accept_mac_profile(self):
        text = (ROOT / "scripts/aggregate_stable_evidence.py").read_text()
        self.assertIn('choices=("hardware", "portable-docker")', text)
        self.assertNotIn("portable-macos-docker", text)

    def test_package_smoke_consumes_booleans_and_all_matrix_requirements(self):
        text = SCRIPT.read_text()
        self.assertIn("item.get(field) is True", text)
        self.assertIn('item.get("status") == "PASS"', text)
        self.assertIn('"installedPayloadExact"', text)

    def test_report_rejects_invalid_pass_invariants(self):
        common = [
            sys.executable, str(ROOT / "scripts/build_local_validation_report.py"),
            "--commit", "a" * 40, "--host-arch", "arm64", "--docker-version", "mock",
            "--source", "PASS", "--core", "PASS", "--runtime", "PASS",
            "--package", "PASS", "--service", "PASS", "--ubus", "PASS",
            "--removal", "PASS", "--portable", "PASS", "--artifact-identity", "PASS",
        ]
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "portable.json"
            null_sha = subprocess.run(
                common + ["--rootfs-sha", "", "--out", str(out)],
                cwd=ROOT, capture_output=True, text=True,
            )
            self.assertNotEqual(null_sha.returncode, 0)
            failed_service = subprocess.run(
                common + ["--rootfs-sha", "b" * 64, "--service", "FAIL", "--out", str(out)],
                cwd=ROOT, capture_output=True, text=True,
            )
            self.assertNotEqual(failed_service.returncode, 0)

    def _mock_repo(self, directory: Path) -> tuple[Path, Path]:
        repo = directory / "repo"
        subprocess.run(["git", "clone", "--local", "--no-hardlinks", str(ROOT), str(repo)],
                       check=True, capture_output=True, text=True)
        for relative in (
            ".gitignore",
            "tools/docker-validate/run-local-macos.sh",
            "scripts/build_local_validation_report.py",
            "contracts/evidence/portable-macos-docker.schema.json",
            "package/performance-manager/files/usr/share/performance-manager/schemas/portable-macos-docker.schema.json",
            "tests/test_all_in_one_package.py",
            "tests/test_release_gate.py",
            "tests/test_behavior_regressions.py",
            "tests/test_contracts.py",
            "tests/test_sync_rill.py",
            "package/luci-app-performance-manager-all/Makefile",
            "contracts/rill-runtime.json",
            "docs/rill-integration-status.json",
            "package/luci-app-performance-manager-all/files/usr/share/performance-manager/rill-runtime-compat.json",
            "package/luci-app-performance-manager/root/usr/share/rpcd/acl.d/luci-app-performance-manager.json",
            "package/performance-manager/files/usr/sbin/performance-manager.uc",
            "package/performance-manager/files/etc/config/performance-manager",
            "package/performance-manager/files/usr/share/performance-manager/schemas/authorization.schema.json",
            "contracts/authorization.schema.json",
            "schemas/authorization.example.json",
            "scripts/authorization_runtime_test.py",
            "scripts/check_package_version_rule.py",
            "package-version.mk",
            "scripts/validate_contracts.py",
            "scripts/check_rill_dependency.py",
            "scripts/rill_contract_check.py",
            "scripts/source_gates.py",
            "scripts/verify_apks.py",
            "scripts/artifact_identity.py",
            "scripts/assemble_public_release.py",
            "scripts/assemble_prerelease.py",
            "scripts/verify_public_release_assets.py",
            "scripts/build_release_manifest.py",
            "scripts/stage_all_in_one_release.py",
            "scripts/aggregate_build_matrix_evidence.py",
            "contracts/openwrt-native-targets.json",
            ".github/workflows/build-openwrt.yml",
            ".github/workflows/real-luci-ui.yml",
            ".github/workflows/ci.yml",
            ".github/workflows/prerelease.yml",
            ".github/workflows/stable-release.yml",
            "tests/fixtures/apk-negative-dependency.apk",
            "tests/test_local_validation.py",
            "tests/test_autonomy_authorization.py",
            "tests/test_package_version_rule.py",
            "tests/test_phase7_12.py",
            "tests/authorization_runtime.uc.frag",
            "tests/test_pm_runtime_compat.py",
            "scripts/luci_render_smoke.js",
            "tests/real-luci-ui-provision.sh",
            "package/luci-app-performance-manager/po/zh_Hans/performance-manager.po",
            "package/luci-app-performance-manager/po/en/performance-manager.po",
            "package/luci-app-performance-manager/htdocs/luci-static/resources/view/performance-manager/rill.js",
            "package/luci-app-performance-manager/htdocs/luci-static/resources/performance-manager/api.js",
            "package/luci-app-performance-manager/root/usr/share/rpcd/acl.d/luci-app-performance-manager.json",
            "package/performance-manager/files/usr/sbin/performance-manager.uc",
            "package/performance-manager/files/etc/config/performance-manager",
            "package/performance-manager/files/usr/share/performance-manager/schemas/authorization.schema.json",
            "contracts/authorization.schema.json",
            "schemas/authorization.example.json",
            "scripts/authorization_runtime_test.py",
            "scripts/check_package_version_rule.py",
            "package-version.mk",
            "tests/test_full_upgrade_gate.py",
            "tests/test_autonomy_authorization.py",
            "tests/test_package_version_rule.py",
            "tests/test_phase7_12.py",
            "tests/authorization_runtime.uc.frag",
            ".github/workflows/stable-target-matrix.yml",
            ".github/workflows/hardware-validation.yml",
            "scripts/package_composition_gate.py",
            "scripts/full_upgrade_gate.py",
            "scripts/portable_docker_gate.py",
            "scripts/build_synthetic_prior_fixture.py",
            "scripts/ucode_declaration_order.py",
            "tests/test_ucode_declaration_order.py",
            "tests/test_current_ui_recovery.py",
        ):
            destination = repo / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / relative, destination)
        # Include the complete live source delta. The explicit list above is
        # retained for files that this fixture historically exercised; this
        # second pass keeps the local-validation harness honest as new source,
        # tests, translations, and contracts are added to a development run.
        changed = subprocess.check_output(
            ["git", "ls-files", "--modified", "--others", "--exclude-standard", "-z"],
            cwd=ROOT,
        ).decode().split("\0")
        changed = [relative for relative in changed if relative]
        # Files deleted from the working tree or index must also disappear from
        # the synthetic clone; otherwise files still present at the parent
        # checkout's HEAD would silently survive into the closure.
        deleted = subprocess.check_output(
            ["git", "diff", "--name-only", "--diff-filter=D", "HEAD", "-z"],
            cwd=ROOT,
        ).decode().split("\0")
        for relative in (relative for relative in deleted if relative):
            destination = repo / relative
            if destination.exists():
                destination.unlink()
        # docs/plans/ holds the operator's execution prompt and progress ledger.
        # They are intentionally uncommitted and are not shippable source, so
        # they must not be committed into this synthetic source-closure clone;
        # doing so makes contract validation reject the operator prompt artifact.
        # docs/evidence/ holds run output, not shippable source; it can contain
        # concatenated command dumps that are not single JSON documents.  The
        # real host-syntax gate scans only git-tracked files, so staging
        # untracked evidence as tracked would fail this clone on predecessor
        # output rather than on the source delta being tested.  Evidence that
        # is already tracked at HEAD remains in the clone and is still scanned.
        # .trae/ is the editor's per-workspace agent metadata; it is not
        # shippable source and must not be staged into the synthetic clone.
        changed = [relative for relative in changed
                   if not relative.startswith("docs/plans/")
                   and not relative.startswith("docs/evidence/")
                   and not relative.startswith(".trae/")]
        for relative in changed:
            source = ROOT / relative
            destination = repo / relative
            if source.is_file():
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, destination)
        # This fixture copies the entire live source delta. A path-per-argument
        # `git add` can exceed ARG_MAX on macOS as the delta grows; the temporary
        # clone contains no user data, so stage its complete copied tree in one
        # bounded command.
        subprocess.run(["git", "add", "--all"], cwd=repo, check=True,
                       capture_output=True, text=True)
        subprocess.run(["git", "add", "--"] + [
            ".gitignore",
            "tools/docker-validate/run-local-macos.sh",
            "scripts/build_local_validation_report.py",
            "contracts/evidence/portable-macos-docker.schema.json",
            "package/performance-manager/files/usr/share/performance-manager/schemas/portable-macos-docker.schema.json",
            "tests/test_all_in_one_package.py",
            "tests/test_release_gate.py",
            "tests/test_behavior_regressions.py",
            "tests/test_contracts.py",
            "tests/test_sync_rill.py",
            "package/luci-app-performance-manager-all/Makefile",
            "contracts/rill-runtime.json",
            "docs/rill-integration-status.json",
            "package/luci-app-performance-manager-all/files/usr/share/performance-manager/rill-runtime-compat.json",
            "package/luci-app-performance-manager/root/usr/share/rpcd/acl.d/luci-app-performance-manager.json",
            "scripts/validate_contracts.py",
            "scripts/check_rill_dependency.py",
            "scripts/rill_contract_check.py",
            "scripts/source_gates.py",
            "scripts/verify_apks.py",
            "scripts/artifact_identity.py",
            "scripts/assemble_public_release.py",
            "scripts/assemble_prerelease.py",
            "scripts/verify_public_release_assets.py",
            "scripts/build_release_manifest.py",
            "scripts/stage_all_in_one_release.py",
            "scripts/aggregate_build_matrix_evidence.py",
            "contracts/openwrt-native-targets.json",
            ".github/workflows/build-openwrt.yml",
            ".github/workflows/real-luci-ui.yml",
            ".github/workflows/ci.yml",
            ".github/workflows/prerelease.yml",
            ".github/workflows/stable-release.yml",
            "tests/fixtures/apk-negative-dependency.apk",
            "tests/test_local_validation.py",
            "package-version.mk",
            "package/performance-manager/files/usr/sbin/performance-manager.uc",
            "package/performance-manager/files/etc/config/performance-manager",
            "package/performance-manager/files/usr/share/performance-manager/schemas/authorization.schema.json",
            "contracts/authorization.schema.json",
            "schemas/authorization.example.json",
            "scripts/authorization_runtime_test.py",
            "scripts/check_package_version_rule.py",
            "tests/test_autonomy_authorization.py",
            "tests/test_package_version_rule.py",
            "tests/test_phase7_12.py",
            "tests/authorization_runtime.uc.frag",
            "tests/test_pm_runtime_compat.py",
            "scripts/luci_render_smoke.js",
            "tests/real-luci-ui-provision.sh",
            "package/luci-app-performance-manager/po/zh_Hans/performance-manager.po",
            "package/luci-app-performance-manager/po/en/performance-manager.po",
            "package/luci-app-performance-manager/htdocs/luci-static/resources/view/performance-manager/rill.js",
            "package/luci-app-performance-manager/htdocs/luci-static/resources/performance-manager/api.js",
            "package/luci-app-performance-manager/root/usr/share/rpcd/acl.d/luci-app-performance-manager.json",
            "tests/test_full_upgrade_gate.py",
            ".github/workflows/stable-target-matrix.yml",
            ".github/workflows/hardware-validation.yml",
            "scripts/package_composition_gate.py",
            "scripts/full_upgrade_gate.py",
            "scripts/portable_docker_gate.py",
            "scripts/build_synthetic_prior_fixture.py",
            "scripts/ucode_declaration_order.py",
            "tests/test_ucode_declaration_order.py",
        ], cwd=repo, check=True, capture_output=True, text=True)
        # Source-identified docs reports are run outputs in this fixture. Keep
        # their contents available to the audit, but do not bake parent-checkout
        # identities into the synthetic source commit. They will be rebound to
        # its final HEAD below and ignored via this clone's private exclude file.
        synthetic_evidence = []
        for relative in (
            "docs/rill-provenance.json",
            "docs/rill-runtime.json",
            "docs/rill-core-integration.json",
            "docs/apk-verification.json",
            "docs/build-metadata.json",
        ):
            evidence_path = repo / relative
            if not evidence_path.is_file():
                continue
            try:
                evidence = json.loads(evidence_path.read_text())
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(evidence, dict):
                continue
            if evidence.get("historicalOnly") or evidence.get("evidenceStatus") == "historical-only":
                continue
            if not isinstance(evidence.get("sourceTree"), dict):
                continue
            synthetic_evidence.append(relative)
        if synthetic_evidence:
            subprocess.run(["git", "rm", "--cached", "--", *synthetic_evidence], cwd=repo,
                           check=True, capture_output=True, text=True)
            exclude_file = repo / ".git/info/exclude"
            with exclude_file.open("a") as stream:
                stream.write("\n# Synthetic current-run evidence for local-validation tests\n")
                stream.writelines(f"/{relative}\n" for relative in synthetic_evidence)
        subprocess.run(["git", "-c", "user.name=portable-test", "-c",
                        "user.email=portable-test@example.invalid", "commit", "-m",
                        "test: mock portable closure", "--allow-empty"], cwd=repo, check=True,
                       capture_output=True, text=True)
        # The temporary repository has a new HEAD after committing the copied
        # source delta. Rebind only current, source-identified docs evidence in
        # this synthetic clone so its evidence identity describes that exact
        # snapshot. Historical snapshots intentionally keep their original
        # provenance and must remain ineligible as current evidence.
        from scripts.source_identity import source_identity

        clone_identity = source_identity(repo)
        for relative in synthetic_evidence:
            evidence_path = repo / relative
            if not evidence_path.is_file():
                continue
            try:
                evidence = json.loads(evidence_path.read_text())
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(evidence, dict):
                continue
            evidence["sourceTree"] = clone_identity
            if "pmCommitSha" in evidence:
                evidence["pmCommitSha"] = clone_identity["head"]
            if "repositoryCommitSha" in evidence:
                evidence["repositoryCommitSha"] = clone_identity["head"]
            evidence_path.write_text(json.dumps(evidence, indent=2) + "\n")
        bin_dir = directory / "bin"
        bin_dir.mkdir()
        rootfs_sha = hashlib.sha256(b"mock-rootfs\n").hexdigest()
        package_report = {
            "schemaVersion": 1,
            "gate": "package-composition",
            "pmCommitSha": "PLACEHOLDER",
            "verdict": "PASS",
            "matrices": {
                label: {
                    "status": "PASS",
                    "serviceSmoke": True,
                    "ubusStatusSmoke": True,
                    "rillStatusSmoke": True,
                    "rillRemovalSmoke": True,
                    "fullRuntimeFaultSmoke": True,
                    "fullUninstallSmoke": True,
                    "fullRuntimeIdentity": True,
                                        "installedPayloadExact": True,
                    "dependencyClosure": {
                        "timeoutPresentBeforeInstall": False,
                        "timeoutPresentAfterInstall": True,
                        "coreutilsTimeoutInstalled": True,
                        "resolvedByPackageManager": True,
                    },
                }
                for label in ("all-in-one",)
            },
            "pristineRootfs": {"pristineBeforeInstall": True},
            "repositoryTransport": "https",
            "fullUpgrade": {"verdict": "PASS", "transportVerdict": "PASS"},
        }
        docker = textwrap.dedent(f"""\
            #!/bin/sh
            set -eu
            args="$*"
            if [ "${{MOCK_DOCKER_UNAVAILABLE:-0}}" = 1 ]; then
              exit 1
            fi
            if echo "$args" | grep -q 'rootfs=openwrt-25.12.6-x86-64-rootfs.tar.gz'; then
              curl -o sha256sums https://downloads.openwrt.org/releases/25.12.6/targets/x86/64/sha256sums
              if [ ! -f openwrt-25.12.6-x86-64-rootfs.tar.gz ]; then
                curl -o openwrt-25.12.6-x86-64-rootfs.tar.gz https://downloads.openwrt.org/releases/25.12.6/targets/x86/64/openwrt-25.12.6-x86-64-rootfs.tar.gz
              fi
              if [ "${{MOCK_ROOTFS_MISMATCH:-0}}" = 1 ]; then
                echo 'FAIL: OpenWrt rootfs checksum mismatch'
                exit 1
              fi
              mkdir -p .portable-rootfs local-evidence/docker
              printf '{{"url":"mock","sha256":"{rootfs_sha}","verified":true}}\n' > local-evidence/docker/openwrt-rootfs-sha256.json
              exit 0
            fi
            if echo "$args" | grep -q -- '--entrypoint /bin/uname'; then
              echo x86_64
              exit 0
            fi
            if echo "$args" | grep -q -- 'alpine uname -m'; then
              if [ "${{MOCK_AMD64_UNAVAILABLE:-0}}" = 1 ]; then exit 1; fi
              echo x86_64
              exit 0
            fi
            if echo "$args" | grep -q -- 'package_composition_gate.py'; then
              mkdir -p local-evidence/package
              if [ "${{MOCK_PACKAGE_FALSE:-0}}" = 1 ]; then
                report='{json.dumps({**package_report, "matrices": {"all-in-one": {**package_report["matrices"]["all-in-one"], "serviceSmoke": False}}}).replace("PLACEHOLDER", "PLACEHOLDER")}'
              else
                report='{json.dumps(package_report)}'
              fi
              printf '%s\\n' "$report" | sed "s/PLACEHOLDER/$(git rev-parse HEAD)/g" > local-evidence/package/package-composition.json
              exit 0
            fi
            if echo "$args" | grep -q -- 'rill_runtime_v3_integration.py'; then
              echo 'RUNTIME_V3_PASS'
              exit 0
            fi
            if echo "$args" | grep -q -- '/usr/bin/ucode'; then
              echo 'UCODE_HARNESS_PASS'
              exit 0
            fi
            if [ "$1" = version ] || [ "$1" = info ]; then
              echo 'mock docker'
              exit 0
            fi
            if [ "$1" = build ]; then
              exit 0
            fi
            echo "unexpected docker invocation: $args" >&2
            exit 1
        """)
        curl = textwrap.dedent(f"""\
            #!/bin/sh
            set -eu
            out=''
            while [ "$#" -gt 0 ]; do
              if [ "$1" = -o ]; then out="$2"; shift 2; continue; fi
              shift
            done
            test -n "$out"
            printf '%s\\n' "$out" >> "${{MOCK_CURL_LOG:-curl-calls.log}}"
            case "$out" in
              *sha256sums) printf '%s  *openwrt-25.12.6-x86-64-rootfs.tar.gz\\n' '{rootfs_sha}' > "$out" ;;
              *) printf 'mock-rootfs\\n' > "$out" ;;
            esac
        """)
        gh = textwrap.dedent("""\
            #!/bin/sh
            set -eu
            sha=$(git rev-parse HEAD)
            if [ "${MOCK_GH_UNAVAILABLE:-0}" = 1 ]; then
              [ "$1" = run ] && [ "$2" = list ] && printf '[]\\n' && exit 0
            fi
            if [ "$1" = run ] && [ "$2" = list ]; then
              case "$*" in
                *build-openwrt.yml*) printf '[{"databaseId":100,"status":"completed","conclusion":"success","headSha":"%s"}]\\n' "$sha" ;;
                *) printf '[{"databaseId":200,"status":"completed","conclusion":"success","headSha":"%s"}]\\n' "$sha" ;;
              esac
              exit 0
            fi
            if [ "$1" = api ]; then
              case "$2" in
                */100) name='Build OpenWrt (remote SDK)'; path='.github/workflows/build-openwrt.yml'; id=11 ;;
                *) name='CI'; path='.github/workflows/ci.yml'; id=22 ;;
              esac
              printf '{"conclusion":"success","head_sha":"%s","name":"%s","path":"%s","workflow_id":%s,"run_attempt":1,"event":"push","head_branch":"yunshu/openwrt-reaudit","repository":{"full_name":"hello-yunshu/luci-app-performance-manager"}}\\n' "$sha" "$name" "$path" "$id"
              exit 0
            fi
            if [ "$1" = run ] && [ "$2" = download ]; then
              run_id="$3"
              shift 3
              out=''
              while [ "$#" -gt 0 ]; do
                if [ "$1" = --dir ]; then out="$2"; shift 2; continue; fi
                shift
              done
              mkdir -p "$out"
              if [ "$run_id" = 100 ]; then
                python3 - "$out" "$sha" <<'PY'
            import hashlib, json, sys
            from pathlib import Path
            out, commit = Path(sys.argv[1]), sys.argv[2]
            root = out / 'x86-64-x86_64-packages-and-evidence'
            (root / 'docs').mkdir(parents=True)
            names = ('performance-manager', 'luci-app-performance-manager', 'performance-manager-rill', 'rill-runtime', 'luci-app-performance-manager-all')
            packages = {}
            for name in names:
                path = root / ('nested-sdk/base' if name == 'rill-runtime' else '') / f'{name}-mock.apk'
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(name.encode())
                digest = hashlib.sha256(path.read_bytes()).hexdigest()
                packages[name] = {'status': 'ok', 'apkFilename': path.name, 'apkSha256': digest, 'pkgver': '1', 'installedPayload': {}}
            packages['luci-app-performance-manager-all'].update({'arch': 'x86_64'})
            packages['luci-app-performance-manager-all']['runtimeBinary'] = {'status': 'shared-dependency', 'package': 'rill-runtime', 'sha256': 'a' * 64}
            build = {'verdict': 'PASS', 'repositoryCommitSha': commit, 'architecture': 'x86_64',
                     'target': 'x86/64', 'rillConsumedVersion': '1.5.6',
                     'externalRuntime': {'commit': 'b' * 40}, 'fullPackage': {'runtimeBundled': False, 'runtimeSharedDependency': True},
                     'packages': packages}
            (root / 'build-metadata.json').write_text(json.dumps(build))
            verified = {name: {'status': 'ok', 'sha256': item['apkSha256'], 'arch': 'x86_64' if name == 'luci-app-performance-manager-all' else 'noarch'} for name, item in packages.items()}
            verified['luci-app-performance-manager-all']['runtimeBinary'] = packages['luci-app-performance-manager-all']['runtimeBinary']
            (root / 'docs/apk-verification.json').write_text(json.dumps({'verdict': 'PASS', 'pmCommitSha': commit, 'arch': 'x86_64', 'packages': verified}))
            PY
              else
                printf '{"expectedCommitSha":"%s","overallVerdict":"PASS"}\\n' "$sha" > "$out/final-release-evidence.json"
              fi
              exit 0
            fi
            echo "unexpected gh invocation: $*" >&2
            exit 1
        """)
        for name, content in (("docker", docker), ("curl", curl), ("gh", gh)):
            path = bin_dir / name
            path.write_text(content)
            path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
        return repo, bin_dir

    def _restore_audit_outputs(self, repo: Path) -> None:
        for relative in (
            "docs/FINAL_AUDIT.json", "docs/FINAL_AUDIT.md", "docs/HOST_SYNTAX_REPORT.json",
            "docs/RESOURCE_BUDGET.json", "docs/source-audit.json", "docs/SOURCE_GATES.json",
            "docs/rill-integration-status.json",
        ):
            original = subprocess.check_output(["git", "show", f"HEAD:{relative}"], cwd=repo)
            (repo / relative).write_bytes(original)

    @unittest.skipUnless(sys.platform == "darwin", "the local-macos evidence harness is exercised on macOS hosts")
    def test_mock_full_success_and_cache_then_boolean_failure(self):
        if os.environ.get("PM_ORCHESTRATOR_TEST"):
            return
        with tempfile.TemporaryDirectory() as directory:
            repo, bin_dir = self._mock_repo(Path(directory))
            env = os.environ.copy()
            for key in ("PM_BUILD_RUN_ID", "PM_CI_RUN_ID", "PM_EXPECTED_SHA"):
                env.pop(key, None)
            env.update({
                "PATH": f"{bin_dir}:{env['PATH']}",
                "PM_VALIDATION_PYTHON": sys.executable,
                "PM_ORCHESTRATOR_TEST": "1",
                "MOCK_CURL_LOG": str(Path(directory) / "curl-calls.log"),
            })
            first = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                   cwd=repo, env=env, capture_output=True, text=True)
            self.assertEqual(first.returncode, 0, first.stdout + first.stderr)
            report = json.loads((repo / "local-evidence/portable/portable-macos-docker.json").read_text())
            self.assertEqual(report["portableVerdict"], "PASS")
            self.assertEqual(report["hardwareCoverage"], "NOT_EVALUATED")
            self.assertFalse(report["stableReleaseAuthorized"])
            self.assertRegex(report["openwrt"]["rootfsSha256"], r"^[0-9a-f]{64}$")
            self.assertIn("--entrypoint /bin/uname", (repo / "tools/docker-validate/run-local-macos.sh").read_text())
            self.assertEqual((Path(directory) / "curl-calls.log").read_text().splitlines(), ["sha256sums", "openwrt-25.12.6-x86-64-rootfs.tar.gz"])
            self._restore_audit_outputs(repo)

            second = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                    cwd=repo, env={**env, "MOCK_PACKAGE_FALSE": "1"},
                                    capture_output=True, text=True)
            self.assertEqual(second.returncode, 1, second.stdout + second.stderr)
            failed = json.loads((repo / "local-evidence/portable/portable-macos-docker.json").read_text())
            self.assertEqual(failed["packageComposition"], "FAIL")
            self.assertEqual(failed["portableVerdict"], "FAIL")
            self.assertEqual((Path(directory) / "curl-calls.log").read_text().splitlines(), [
                "sha256sums", "openwrt-25.12.6-x86-64-rootfs.tar.gz", "sha256sums"
            ])

    @unittest.skipUnless(sys.platform == "darwin", "the local-macos evidence harness is exercised on macOS hosts")
    def test_mock_checksum_mismatch_is_fail_and_missing_same_sha_is_blocked(self):
        if os.environ.get("PM_ORCHESTRATOR_TEST"):
            return
        with tempfile.TemporaryDirectory() as directory:
            repo, bin_dir = self._mock_repo(Path(directory))
            env = os.environ.copy()
            for key in ("PM_BUILD_RUN_ID", "PM_CI_RUN_ID", "PM_EXPECTED_SHA"):
                env.pop(key, None)
            env.update({
                "PATH": f"{bin_dir}:{env['PATH']}",
                "PM_VALIDATION_PYTHON": sys.executable,
                "PM_ORCHESTRATOR_TEST": "1",
                "MOCK_CURL_LOG": str(Path(directory) / "curl-calls.log"),
                "MOCK_ROOTFS_MISMATCH": "1",
            })
            mismatch = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                      cwd=repo, env=env, capture_output=True, text=True)
            self.assertEqual(mismatch.returncode, 1, mismatch.stdout + mismatch.stderr)
            self.assertIn("FAIL:", mismatch.stdout)
            self._restore_audit_outputs(repo)

            env.pop("MOCK_ROOTFS_MISMATCH")
            env["MOCK_GH_UNAVAILABLE"] = "1"
            blocked = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                     cwd=repo, env=env, capture_output=True, text=True)
            self.assertEqual(blocked.returncode, 2, blocked.stdout + blocked.stderr)
            self.assertIn("BLOCKED:", blocked.stdout)

            self._restore_audit_outputs(repo)
            env.pop("MOCK_GH_UNAVAILABLE")
            env["MOCK_DOCKER_UNAVAILABLE"] = "1"
            docker_blocked = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                            cwd=repo, env=env, capture_output=True, text=True)
            self.assertEqual(docker_blocked.returncode, 2, docker_blocked.stdout + docker_blocked.stderr)
            self.assertIn("docker-unavailable", docker_blocked.stdout)

            self._restore_audit_outputs(repo)
            env.pop("MOCK_DOCKER_UNAVAILABLE")
            env["MOCK_AMD64_UNAVAILABLE"] = "1"
            amd64_blocked = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                           cwd=repo, env=env, capture_output=True, text=True)
            self.assertEqual(amd64_blocked.returncode, 2, amd64_blocked.stdout + amd64_blocked.stderr)
            self.assertIn("BLOCKED:", amd64_blocked.stdout)

    @unittest.skipUnless(sys.platform == "darwin", "the local-macos evidence harness is exercised on macOS hosts")
    def test_dirty_worktree_states_fail_but_ignored_evidence_does_not(self):
        if os.environ.get("PM_ORCHESTRATOR_TEST"):
            return
        with tempfile.TemporaryDirectory() as directory:
            repo, bin_dir = self._mock_repo(Path(directory))
            env = os.environ.copy()
            for key in ("PM_BUILD_RUN_ID", "PM_CI_RUN_ID", "PM_EXPECTED_SHA"):
                env.pop(key, None)
            env.update({"PATH": f"{bin_dir}:{env['PATH']}", "PM_VALIDATION_PYTHON": sys.executable,
                        "PM_ORCHESTRATOR_TEST": "1"})
            mismatch = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                      cwd=repo, env={**env, "PM_EXPECTED_SHA": "a" * 40},
                                      capture_output=True, text=True)
            self.assertEqual(mismatch.returncode, 1)
            self.assertIn("HEAD mismatch", mismatch.stdout)
            (repo / "tracked-dirty.txt").write_text("dirty\n")
            subprocess.run(["git", "add", "tracked-dirty.txt"], cwd=repo, check=True)
            staged = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                    cwd=repo, env=env, capture_output=True, text=True)
            self.assertEqual(staged.returncode, 1)
            self.assertIn("dirty-worktree", staged.stdout)

            subprocess.run(["git", "reset", "--quiet", "HEAD", "--", "tracked-dirty.txt"], cwd=repo, check=True)
            (repo / "tracked-dirty.txt").unlink()
            (repo / "source-untracked.txt").write_text("source\n")
            untracked = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                       cwd=repo, env=env, capture_output=True, text=True)
            self.assertEqual(untracked.returncode, 1)
            self.assertIn("dirty-worktree", untracked.stdout)

            (repo / "source-untracked.txt").unlink()
            (repo / "local-evidence").mkdir(exist_ok=True)
            (repo / "local-evidence/ignored.json").write_text("{}\n")
            ignored = subprocess.run([str(repo / "tools/docker-validate/run-local-macos.sh")],
                                     cwd=repo, env={**env, "MOCK_GH_UNAVAILABLE": "1"},
                                     capture_output=True, text=True)
            self.assertNotEqual(ignored.returncode, 1)
            self.assertNotIn("dirty-worktree", ignored.stdout)
