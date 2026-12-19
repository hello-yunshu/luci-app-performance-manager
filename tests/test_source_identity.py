import hashlib
import subprocess
import tempfile
import unittest
from pathlib import Path

from scripts.authorization_runtime_test import source_tree_record
from scripts.source_identity import EMPTY_SHA256, is_generated_path, source_identity


class SourceIdentityTests(unittest.TestCase):
    def _new_repo(self, repo):
        def git(*args):
            subprocess.run(["git", "-C", str(repo), *args], check=True,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        git("init", "-q")
        git("config", "user.name", "Source Identity Test")
        git("config", "user.email", "source-identity@example.invalid")
        (repo / "app.uc").write_text("source v1\n")
        (repo / "docs").mkdir()
        (repo / "docs" / "UI_DESIGN_SPEC.md").write_text("human-maintained spec v1\n")
        (repo / "docs" / "RELEASE_CHECKLIST.md").write_text("candidate: pending\n")
        git("add", "app.uc", "docs/UI_DESIGN_SPEC.md", "docs/RELEASE_CHECKLIST.md")
        git("commit", "-qm", "initial")
        return git

    def test_clean_tree_fingerprint_binds_real_tree_and_is_not_empty_hash(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            git = self._new_repo(repo)
            identity = source_identity(repo)
            entries = subprocess.check_output(
                ["git", "-C", str(repo), "ls-tree", "-r", "-z", "--full-tree", "HEAD"])
            kept = []
            for entry in entries.split(b"\0"):
                if not entry:
                    continue
                _meta, raw_path = entry.split(b"\t", 1)
                if not is_generated_path(raw_path.decode()):
                    kept.append(entry + b"\0")
            self.assertNotEqual(identity["worktreeFingerprintSha256"], EMPTY_SHA256)
            self.assertEqual(
                identity["worktreeFingerprintSha256"],
                hashlib.sha256(b"".join(kept) + b"\0").hexdigest(),
            )
            git("add", "docs")
            (repo / "docs/FINAL_AUDIT.json").write_text("generated snapshot\n")
            git("add", "docs/FINAL_AUDIT.json")
            git("commit", "-qm", "snapshot child")
            committed_snapshot = source_identity(repo)
            self.assertFalse(committed_snapshot["worktreeDirty"])
            self.assertEqual(committed_snapshot["worktreeFingerprintSha256"],
                             identity["worktreeFingerprintSha256"])

    def test_fingerprint_is_independent_of_git_object_id_abbreviation(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)

            def git(*args):
                subprocess.run(["git", "-C", str(repo), *args], check=True,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE)

            git("init", "-q")
            git("config", "user.name", "Source Identity Test")
            git("config", "user.email", "source-identity@example.invalid")
            (repo / "app.uc").write_text("source v1\n")
            git("add", "app.uc")
            git("commit", "-qm", "initial")
            baseline = source_identity(repo)

            (repo / "app.uc").write_text("source v2\n")
            git("config", "core.abbrev", "7")
            abbrev_7 = source_identity(repo)
            self.assertTrue(abbrev_7["worktreeDirty"])
            self.assertNotEqual(abbrev_7["worktreeFingerprintSha256"],
                                baseline["worktreeFingerprintSha256"])

            git("config", "core.abbrev", "40")
            abbrev_40 = source_identity(repo)
            self.assertEqual(abbrev_40["worktreeFingerprintSha256"],
                             abbrev_7["worktreeFingerprintSha256"])

    def test_generated_docs_do_not_change_source_identity_but_source_edits_do(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            git = self._new_repo(repo)
            baseline = source_identity(repo)
            self.assertFalse(baseline["worktreeDirty"])

            generated = {
                "evidence": ("docs/evidence/matrix/row.json", "generated evidence\n"),
                "ledger": ("docs/plans/goal-ledger.md", "progress entry\n"),
                "source gates": ("docs/SOURCE_GATES.json", "generated gates\n"),
                "final audit": ("docs/FINAL_AUDIT.md", "generated audit\n"),
                "apk report": ("docs/apk-verification.json", "generated packages\n"),
                "Rill runtime job": ("docs/rill-runtime.json", "generated runtime\n"),
                "portable test log": ("stable-output/unit-tests.log", "running tests\n"),
                "portable input": ("stable-input/build/meta.json", "{}\n"),
            }
            for _label, (relative, contents) in generated.items():
                path = repo / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(contents)
                snapshot = source_identity(repo)
                self.assertFalse(snapshot["worktreeDirty"], relative)
                self.assertEqual(snapshot["worktreeFingerprintSha256"],
                                 baseline["worktreeFingerprintSha256"], relative)

            (repo / "rill-evidence").mkdir()
            (repo / "rill-evidence" / "runtime.json").write_text("generated runtime evidence\n")
            generated_runtime = source_identity(repo)
            self.assertFalse(generated_runtime["worktreeDirty"])
            self.assertEqual(generated_runtime["worktreeFingerprintSha256"],
                             baseline["worktreeFingerprintSha256"])

            # IDE/agent workspace metadata must never affect the source identity.
            (repo / ".trae" / "attachments").mkdir(parents=True)
            (repo / ".trae" / "attachments" / "prompt.md").write_text("user upload\n")
            (repo / ".trae" / "mcp-schema.json").write_text("{}\n")
            ide_metadata = source_identity(repo)
            self.assertFalse(ide_metadata["worktreeDirty"])
            self.assertEqual(ide_metadata["worktreeFingerprintSha256"],
                             baseline["worktreeFingerprintSha256"])

            (repo / "new-schema.json").write_text("{}\n")
            source_edit = source_identity(repo)
            self.assertTrue(source_edit["worktreeDirty"])
            self.assertNotEqual(source_edit["worktreeFingerprintSha256"],
                                baseline["worktreeFingerprintSha256"])

    def test_ci_build_workspace_directories_do_not_dirty_source_identity(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            git = self._new_repo(repo)
            (repo / ".gitignore").write_text(
                (Path(__file__).resolve().parents[1] / ".gitignore").read_text())
            git("add", ".gitignore")
            git("commit", "-qm", "ignore CI build workspace")
            baseline = source_identity(repo)

            # The remote SDK workflow extracts/caches these inside the checkout.
            # They differ per target, so treating them as source made every
            # matrix row report its own dirty fingerprint.
            for relative in (
                ".cache/openwrt-sdk/openwrt-sdk.tar.zst",
                "openwrt-sdk-25.12.6-x86-64_gcc-14.3.0_musl.Linux-x86_64/Makefile",
                "rill-openwrt-packages/package/rill-runtime/Makefile",
                ".portable-core-rootfs/bin/busybox",
                ".portable-core-rootfs/usr/bin/rill-runtime",
                "production-evidence/rill-core-integration.json",
                "rill-runtime-input/rill-runtime",
                "evidence/openwrt-24.10.8-x86-64-packages-and-evidence/build-metadata.json",
                "all-in-one-release/package.apk",
                "full-upgrade-prior/synthetic-prior/package.apk",
            ):
                path = repo / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("ci workspace\n")

            snapshot = source_identity(repo)
            self.assertFalse(snapshot["worktreeDirty"])
            self.assertEqual(snapshot["worktreeFingerprintSha256"],
                             baseline["worktreeFingerprintSha256"])

    def test_authorization_runtime_record_ignores_ci_workspace_artifacts(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            git = self._new_repo(repo)
            baseline = source_identity(repo)
            for relative in (
                "production-evidence/authorization-runtime.json",
                "rill-runtime-input/rill-runtime",
                "rill-evidence/runtime-v3.json",
                ".portable-rootfs/etc/os-release",
                ".portable-core-rootfs/usr/bin/rill-runtime",
            ):
                path = repo / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("generated ci output\n")
            record = source_tree_record(repo)
            self.assertFalse(record["sourceWorktreeDirty"])
            self.assertEqual(record["sourceWorktreeSha256"],
                             baseline["worktreeFingerprintSha256"])
            self.assertNotEqual(record["sourceWorktreeSha256"], EMPTY_SHA256)
            (repo / "app.uc").write_text("source v2\n")
            changed = source_tree_record(repo)
            self.assertTrue(changed["sourceWorktreeDirty"])
            self.assertNotEqual(changed["sourceWorktreeSha256"],
                                baseline["worktreeFingerprintSha256"])

    def test_human_maintained_docs_change_source_identity(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            self._new_repo(repo)
            baseline = source_identity(repo)

            (repo / "docs" / "UI_DESIGN_SPEC.md").write_text(
                "human-maintained spec v2\n")
            edited = source_identity(repo)
            self.assertTrue(edited["worktreeDirty"])
            self.assertNotEqual(edited["worktreeFingerprintSha256"],
                                baseline["worktreeFingerprintSha256"])

    def test_release_checklist_status_change_does_not_change_source_identity(self):
        with tempfile.TemporaryDirectory() as temp:
            repo = Path(temp)
            self._new_repo(repo)
            baseline = source_identity(repo)

            (repo / "docs" / "RELEASE_CHECKLIST.md").write_text(
                "candidate: built; verification pending\n")
            changed = source_identity(repo)
            self.assertFalse(changed["worktreeDirty"])
            self.assertEqual(changed["worktreeFingerprintSha256"],
                             baseline["worktreeFingerprintSha256"])


if __name__ == "__main__":
    unittest.main()
