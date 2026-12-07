#!/usr/bin/env python3
"""Run the shipped Core authorization functions in an OpenWrt ucode image."""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--docker-image", required=True)
    parser.add_argument("--contract-dir", type=Path,
                        help="mount the shipped contracts directory when the test image lacks the PM package")
    parser.add_argument("--omit-rtnl-import", action="store_true",
                        help="for isolated authorization tests on a rootfs without ucode-mod-rtnl")
    parser.add_argument("--out", type=Path, help="write a machine-readable runtime evidence record")
    args = parser.parse_args()

    with tempfile.TemporaryDirectory(prefix="pm-authorization-runtime-") as tmp:
        harness = Path(tmp) / "authorization-runtime.uc"
        subprocess.run([
            "python3", str(ROOT / "tools/docker-validate/harness/build-harness.py"),
            str(harness), str(ROOT / "tests/authorization_runtime.uc.frag"),
        ], check=True, cwd=ROOT)
        if args.omit_rtnl_import:
            source = harness.read_text()
            source = source.replace("import * as rtnl from 'rtnl';\n", "")
            harness.write_text(source)

        cmd = ["docker", "run", "--rm", "--entrypoint", "/usr/bin/ucode",
               "--volume", f"{harness}:/tmp/authorization-runtime.uc:ro"]
        if args.contract_dir:
            cmd += ["--volume", f"{args.contract_dir.resolve()}:/usr/share/performance-manager:ro"]
        cmd += [args.docker_image, "/tmp/authorization-runtime.uc"]
        result = subprocess.run(cmd, text=True, capture_output=True, cwd=ROOT)
        print(result.stdout, end="")
        if result.stderr:
            print(result.stderr, end="", file=sys.stderr)
        if result.returncode:
            return result.returncode
        if "AUTHORIZATION_RUNTIME_EVIDENCE" not in result.stdout or '"verdict": "PASS"' not in result.stdout:
            raise SystemExit("authorization runtime harness exited without a PASS evidence record")
        if args.out:
            release = subprocess.run(
                ["docker", "run", "--rm", "--entrypoint", "/bin/sh", args.docker_image,
                 "-c", "cat /etc/openwrt_release"],
                text=True, capture_output=True, check=True, cwd=ROOT,
            ).stdout
            source_sha = subprocess.run(
                ["git", "rev-parse", "HEAD"], text=True, capture_output=True, check=True, cwd=ROOT,
            ).stdout.strip()
            dirty = bool(subprocess.run(
                ["git", "status", "--porcelain"], text=True, capture_output=True, check=True, cwd=ROOT,
            ).stdout.strip())
            source_hash = hashlib.sha256()
            source_hash.update(subprocess.run(
                ["git", "diff", "HEAD", "--binary"], capture_output=True, check=True, cwd=ROOT,
            ).stdout)
            untracked = subprocess.run(
                ["git", "ls-files", "--others", "--exclude-standard", "-z"],
                capture_output=True, check=True, cwd=ROOT,
            ).stdout.split(b"\0")
            for raw_path in sorted(path for path in untracked if path):
                path = ROOT / raw_path.decode()
                if path.is_file():
                    source_hash.update(raw_path)
                    source_hash.update(b"\0")
                    source_hash.update(path.read_bytes())
            args.out.parent.mkdir(parents=True, exist_ok=True)
            args.out.write_text(json.dumps({
                "schemaVersion": 1,
                "contract": "pm-authorization-runtime",
                "verdict": "PASS",
                "scope": "production-Core authorization functions in OpenWrt ucode userspace; daemon entrypoint and unrelated providers are not exercised",
                "sourceCommitSha": source_sha,
                "sourceWorktreeDirty": dirty,
                "sourceWorktreeSha256": source_hash.hexdigest(),
                "dockerImage": args.docker_image,
                "openwrtRelease": release.strip(),
                "harnessSha256": hashlib.sha256(harness.read_bytes()).hexdigest(),
                "outputSha256": hashlib.sha256(result.stdout.encode()).hexdigest(),
                "output": result.stdout,
            }, indent=2) + "\n")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
