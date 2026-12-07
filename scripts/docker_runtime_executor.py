#!/usr/bin/env python3
"""Execute the installed OpenWrt Runtime in a running isolated container.

The host Runtime path is retained by callers for byte-for-byte provenance. The
container executable performs the actual protocol operation. State files are
copied in and out so ordinary host-side integration harnesses can exercise a
Linux/musl artifact from macOS without changing its bytes or using a mock.
"""
from __future__ import annotations

import argparse
import hashlib
import subprocess
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--container", required=True)
    parser.add_argument("--installed-runtime", required=True)
    parser.add_argument("--host-runtime", required=True, type=Path)
    parser.add_argument("args", nargs=argparse.REMAINDER)
    opts = parser.parse_args()
    if not opts.host_runtime.is_file():
        raise SystemExit(f"missing host Runtime artifact: {opts.host_runtime}")
    args = opts.args[1:] if opts.args[:1] == ["--"] else opts.args
    rewritten = list(args)
    state_path = None
    for index, value in enumerate(rewritten[:-1]):
        if value == "--state":
            state_path = Path(rewritten[index + 1]).resolve()
            digest = hashlib.sha256(str(state_path).encode()).hexdigest()[:24]
            container_state = f"/tmp/pm-rill-runtime-test/{digest}.json"
            rewritten[index + 1] = container_state
            break
    if state_path is not None:
        subprocess.run(["docker", "exec", opts.container, "mkdir", "-p", "/tmp/pm-rill-runtime-test"], check=True)
        if state_path.is_file():
            state_path.parent.mkdir(parents=True, exist_ok=True)
            with state_path.open("rb") as source:
                subprocess.run(["docker", "exec", "-i", opts.container, "sh", "-c",
                                f"cat > {container_state}"], stdin=source, check=True)
        else:
            subprocess.run(["docker", "exec", opts.container, "rm", "-f", container_state,
                            container_state + ".lock"], check=True)
    command = ["docker", "exec", "-i", opts.container, opts.installed_runtime, *rewritten]
    result = subprocess.run(command, text=True, capture_output=True, check=False)
    if state_path is not None:
        copy_back = subprocess.run(["docker", "exec", opts.container, "cat", container_state],
                                   capture_output=True, check=False)
        if copy_back.returncode == 0:
            state_path.parent.mkdir(parents=True, exist_ok=True)
            state_path.write_bytes(copy_back.stdout)
    sys.stdout.write(result.stdout)
    sys.stderr.write(result.stderr)
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
