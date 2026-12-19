#!/usr/bin/env python3
"""Identify the checked-out PM source snapshot separately from generated evidence."""
from __future__ import annotations

import hashlib
import re
import subprocess
from pathlib import Path

EMPTY_SHA256 = hashlib.sha256(b"").hexdigest()


# Build/runtime jobs create these untracked directories while producing
# evidence. They are not PM source; including them would give parallel jobs
# different fingerprints even though they checked out identical PM trees.
GENERATED_EXCLUDE_PATTERNS = (
    # The execution ledger and machine-generated evidence do not define the
    # source snapshot. Keep human product documentation and contracts in the
    # fingerprint. The release checklist is a mutable candidate/status output;
    # B06 check_release_consistency.py gates it independently, and it is not a
    # package input, so status updates must not force a package rebuild.
    "docs/evidence/**",
    "docs/plans/**",
    "docs/FINAL_AUDIT.json",
    "docs/FINAL_AUDIT.md",
    "docs/HOST_SYNTAX_REPORT.json",
    "docs/RESOURCE_BUDGET.json",
    "docs/RELEASE_CHECKLIST.md",
    "docs/SOURCE_GATES.json",
    "docs/apk-verification.json",
    "docs/final-release-evidence.json",
    "docs/final-stable-evidence.json",
    "docs/rill-core-integration.json",
    "docs/rill-integration-status.json",
    "docs/rill-provenance.json",
    "docs/rill-runtime.json",
    "docs/rill-sdk-staging.json",
    "docs/runtime-ownership.json",
    "docs/source-audit.json",
    "rill-openwrt-packages/**",
    "rill-evidence/**",
    # Portable validation writes its unittest log while identity is checked.
    "stable-output/**",
    "stable-input/**",
    "rill-runtime-bin/**",
    "rill-runtime-input/**",
    "production-evidence/**",
    ".portable-rootfs/**",
    ".portable-core-rootfs/**",
    "evidence/**",
    "release-evidence/**",
    "release-public/**",
    # IDE/agent workspace metadata (uploaded attachments and lazily written MCP
    # tool schemas). These are never PM source and change while a session is
    # running, which previously made the fingerprint drift mid-task and broke
    # evidence-to-source binding.
    ".trae/**",
)
GENERATED_PATHSPEC_EXCLUDES = tuple(
    f":(exclude){pattern}" for pattern in GENERATED_EXCLUDE_PATTERNS
)


def is_generated_path(path: str) -> bool:
    for pattern in GENERATED_EXCLUDE_PATTERNS:
        if pattern.endswith("/**"):
            prefix = pattern[:-3]
            if path == prefix or path.startswith(prefix + "/"):
                return True
        elif path == pattern:
            return True
    return False


def source_identity(repo: Path) -> dict:
    repo = repo.resolve()

    def git(*args: str) -> bytes:
        return subprocess.run(
            ["git", "-C", str(repo), *args], check=True,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        ).stdout

    head = git("rev-parse", "HEAD").decode().strip()
    tree = git("rev-parse", "HEAD^{tree}").decode().strip()
    if not re.fullmatch(r"[0-9a-f]{40}", head) or not re.fullmatch(r"[0-9a-f]{40}", tree):
        raise RuntimeError("unable to resolve a real HEAD commit and tree identity")
    # Excluding generated evidence/output paths keeps parallel jobs on the
    # same source identity while reports and downloaded Runtime inputs differ.
    pathspecs = (".", *GENERATED_PATHSPEC_EXCLUDES)
    # Full object IDs keep the diff bytes stable across Git versions, whose
    # default abbreviation lengths can differ.
    diff = git("diff", "--binary", "--full-index", "HEAD", "--", *pathspecs)
    # Hash the committed source tree entries (blob object IDs, modes and
    # paths) after filtering generated paths, then append the dirty diff and
    # untracked source bytes.  Hashing only the current diff produced the
    # SHA-256 of an empty string on a clean checkout; using the unfiltered
    # HEAD^{tree} changed the fingerprint whenever a snapshot-only commit
    # refreshed docs/evidence.  This binds the real source content and stays
    # stable across snapshot children.
    entries = []
    for entry in git("ls-tree", "-r", "-z", "--full-tree", "HEAD").split(b"\0"):
        if not entry or b"\t" not in entry:
            continue
        _meta, raw_path = entry.split(b"\t", 1)
        if not is_generated_path(raw_path.decode()):
            entries.append(entry + b"\0")
    digest = hashlib.sha256()
    digest.update(b"".join(entries))
    digest.update(b"\0")
    digest.update(diff)
    untracked = git("ls-files", "--others", "--exclude-standard", "-z", "--", *pathspecs).split(b"\0")
    for raw in sorted(path for path in untracked if path):
        path = repo / raw.decode()
        digest.update(raw + b"\0")
        if path.is_symlink():
            digest.update(b"symlink\0" + str(path.readlink()).encode())
        elif path.is_file():
            digest.update(path.read_bytes())
    fingerprint = digest.hexdigest()
    if fingerprint == EMPTY_SHA256:
        raise RuntimeError("source worktree fingerprint must not equal the empty-string SHA-256")
    status = git("status", "--porcelain", "--", *pathspecs).strip()
    return {
        "head": head,
        "worktreeDirty": bool(status),
        "worktreeFingerprintSha256": fingerprint,
    }
