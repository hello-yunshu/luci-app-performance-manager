#!/usr/bin/env python3
"""Load and expose the PM OpenWrt target registry."""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REGISTRY = ROOT / "metadata" / "openwrt-targets.json"
REQUIRED = (
    "openwrtVersion",
    "target",
    "subtarget",
    "sdkPrefix",
    "packageArch",
    "rustTarget",
    "packageManager",
)


def version_key(value: str) -> tuple[int, ...]:
    if not re.fullmatch(r"\d+(?:\.\d+)+", value):
        raise ValueError(f"invalid OpenWrt version: {value!r}")
    return tuple(int(part) for part in value.split("."))


def load(root: Path = ROOT) -> list[dict]:
    data = json.loads((root / "metadata" / "openwrt-targets.json").read_text(encoding="utf-8"))
    if data.get("schemaVersion") != 1:
        raise ValueError("unsupported metadata/openwrt-targets.json schemaVersion")
    rows = data.get("targets")
    if not isinstance(rows, list) or not rows:
        raise ValueError("metadata/openwrt-targets.json has no targets")
    seen = set()
    for row in rows:
        missing = [key for key in REQUIRED if key not in row]
        if missing:
            raise ValueError(f"OpenWrt target row missing keys: {missing}")
        version_key(row["openwrtVersion"])
        if row["packageManager"] not in ("apk", "ipk"):
            raise ValueError(f"unsupported packageManager: {row['packageManager']!r}")
        key = (row["openwrtVersion"], row["packageArch"], row["packageManager"])
        if key in seen:
            raise ValueError(f"duplicate OpenWrt target row: {key}")
        seen.add(key)
    return rows


def latest_version(rows: list[dict], package_manager: str) -> str:
    versions = [row["openwrtVersion"] for row in rows if row["packageManager"] == package_manager]
    if not versions:
        raise ValueError(f"no OpenWrt targets registered for {package_manager}")
    return max(versions, key=version_key)


def workflow_matrix(rows: list[dict]) -> dict:
    ordered = sorted(rows, key=lambda row: (version_key(row["openwrtVersion"]),
                                            row["packageManager"], row["packageArch"]))
    include = []
    for row in ordered:
        include.append({
            "openwrt_version": row["openwrtVersion"],
            "openwrt_target": row["target"],
            "openwrt_subtarget": row["subtarget"],
            "sdk_prefix": row["sdkPrefix"],
            "package_arch": row["packageArch"],
            "rust_target": row["rustTarget"],
            "package_manager": row["packageManager"],
        })
    return {"include": include}


def expected_target_args(rows: list[dict]) -> list[str]:
    ordered = sorted(rows, key=lambda row: (version_key(row["openwrtVersion"]),
                                            row["packageManager"], row["packageArch"]))
    args: list[str] = []
    for row in ordered:
        args.extend(["--expected-target",
                     f"{row['openwrtVersion']}:{row['packageArch']}:{row['packageManager']}"])
    return args


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--matrix", action="store_true")
    parser.add_argument("--expected-target-args", action="store_true")
    parser.add_argument("--latest-apk", action="store_true")
    args = parser.parse_args()
    rows = load()
    if args.matrix:
        print(json.dumps(workflow_matrix(rows), separators=(",", ":")))
    elif args.expected_target_args:
        print("\n".join(expected_target_args(rows)))
    elif args.latest_apk:
        print(latest_version(rows, "apk"))
    else:
        parser.error("choose an output mode")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())