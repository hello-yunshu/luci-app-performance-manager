#!/usr/bin/env python3
"""Identify the checked-out PM source snapshot separately from generated evidence."""
from __future__ import annotations

import hashlib
import subprocess
from pathlib import Path


# Build/runtime jobs create these untracked directories while producing
# evidence. They are not PM source; including them would give parallel jobs
# different fingerprints even though they checked out identical PM trees.
GENERATED_PATHSPEC_EXCLUDES = (
    # The execution ledger and machine-generated evidence do not define the
    # source snapshot. Keep human product documentation and contracts in the
    # fingerprint. The release checklist is a mutable candidate/status output;
    # B06 check_release_consistency.py gates it independently, and it is not a
    # package input, so status updates must not force a package rebuild.
    ":(exclude)docs/evidence/**",
    ":(exclude)docs/plans/**",
    ":(exclude)docs/FINAL_AUDIT.json",
    ":(exclude)docs/FINAL_AUDIT.md",
    ":(exclude)docs/HOST_SYNTAX_REPORT.json",
    ":(exclude)docs/RESOURCE_BUDGET.json",
    ":(exclude)docs/RELEASE_CHECKLIST.md",
    ":(exclude)docs/SOURCE_GATES.json",
    ":(exclude)docs/apk-verification.json",
    ":(exclude)docs/final-release-evidence.json",
    ":(exclude)docs/final-stable-evidence.json",
    ":(exclude)docs/rill-core-integration.json",
    ":(exclude)docs/rill-integration-status.json",
    ":(exclude)docs/rill-provenance.json",
    ":(exclude)docs/rill-runtime.json",
    ":(exclude)docs/rill-sdk-staging.json",
    ":(exclude)docs/runtime-ownership.json",
    ":(exclude)docs/source-audit.json",
    ":(exclude)rill-openwrt-packages/**",
    ":(exclude)rill-evidence/**",
    ":(exclude)rill-runtime-bin/**",
    ":(exclude)rill-runtime-input/**",
    ":(exclude)production-evidence/**",
    ":(exclude).portable-core-rootfs/**",
    ":(exclude)evidence/**",
    ":(exclude)release-evidence/**",
    ":(exclude)release-public/**",
    # IDE/agent workspace metadata (uploaded attachments and lazily written MCP
    # tool schemas). These are never PM source and change while a session is
    # running, which previously made the fingerprint drift mid-task and broke
    # evidence-to-source binding.
    ":(exclude).trae/**",
)


def source_identity(repo: Path) -> dict:
    repo = repo.resolve()

    def git(*args: str) -> bytes:
        return subprocess.run(
            ["git", "-C", str(repo), *args], check=True,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        ).stdout

    head = git("rev-parse", "HEAD").decode().strip()
    # Excluding generated evidence/output paths keeps parallel jobs on the
    # same source identity while reports and downloaded Runtime inputs differ.
    pathspecs = (".", *GENERATED_PATHSPEC_EXCLUDES)
    # Full object IDs keep the diff bytes stable across Git versions, whose
    # default abbreviation lengths can differ.
    diff = git("diff", "--binary", "--full-index", "HEAD", "--", *pathspecs)
    digest = hashlib.sha256(diff)
    untracked = git("ls-files", "--others", "--exclude-standard", "-z", "--", *pathspecs).split(b"\0")
    for raw in sorted(path for path in untracked if path):
        path = repo / raw.decode()
        digest.update(raw + b"\0")
        if path.is_symlink():
            digest.update(b"symlink\0" + str(path.readlink()).encode())
        elif path.is_file():
            digest.update(path.read_bytes())
    status = git("status", "--porcelain", "--", *pathspecs).strip()
    return {
        "head": head,
        "worktreeDirty": bool(status),
        "worktreeFingerprintSha256": digest.hexdigest(),
    }
