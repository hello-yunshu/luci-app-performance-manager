#!/usr/bin/env python3
"""Keep the loopback endpoint payload identical to the canonical Companion.

The OpenWrt SDK build only receives the repository's ``package/`` directory
(see .github/workflows/build-openwrt.yml), so the loopback package cannot
reference ``companion/pm_companion_agent.py`` outside that staging tree.
Instead the package carries an embedded copy, and this script is the single
source-of-truth guard: CI runs ``--check`` and fails when the copy drifts;
developers run it without ``--check`` after editing the canonical file.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
CANONICAL = ROOT / "companion" / "pm_companion_agent.py"
PACKAGED = (ROOT / "package/performance-manager-loopback-endpoint/files/usr/libexec"
            "/performance-manager-loopback/pm_companion_agent.py")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true",
                        help="exit non-zero if the packaged copy differs from the canonical Companion")
    args = parser.parse_args()

    canonical = CANONICAL.read_bytes()
    if args.check:
        if not PACKAGED.exists():
            print(f"missing packaged companion: {PACKAGED.relative_to(ROOT)}", file=sys.stderr)
            return 1
        if PACKAGED.read_bytes() != canonical:
            print(
                "packaged companion drifted from companion/pm_companion_agent.py; "
                "run python3 scripts/sync_companion.py",
                file=sys.stderr,
            )
            return 1
        print("companion payload check: OK")
        return 0

    PACKAGED.parent.mkdir(parents=True, exist_ok=True)
    PACKAGED.write_bytes(canonical)
    os.chmod(PACKAGED, 0o755)
    print(f"synced {PACKAGED.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())