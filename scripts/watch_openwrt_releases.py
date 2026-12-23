#!/usr/bin/env python3
"""Repository adapter for luci-app-performance-manager OpenWrt updates.

Same-series patch releases inherit the registered target rows for the series.
A new series is never guessed: it is reported for manual target confirmation.
The repository-specific baseline files, gate scripts, native target policy and
README version markers are advanced with the registry.
"""
from __future__ import annotations

import json
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import openwrt_targets as targets  # noqa: E402

BASELINE_FILES = (
    ".github/workflows/build-luci-ui.yml",
    ".github/workflows/stable-target-matrix.yml",
    ".github/workflows/hardware-validation.yml",
)
TOUCHED_FILES = (
    "metadata/openwrt-targets.json",
    "contracts/openwrt-native-targets.json",
    ".github/workflows/build-luci-ui.yml",
    ".github/workflows/stable-target-matrix.yml",
    ".github/workflows/hardware-validation.yml",
    "scripts/full_upgrade_gate.py",
    "scripts/build_evidence.py",
    "README.md",
    "README.en.md",
)


@dataclass
class Plan:
    versions: list[str]
    additions: list[dict]
    manual: list[str]


def series(version: str) -> str:
    return ".".join(version.split(".")[:2])


def stable_versions(index: dict) -> list[str]:
    versions = []
    for key in ("stable_version", "oldstable_version"):
        value = index.get(key)
        if not isinstance(value, str) or not os_semver(value):
            continue
        if value not in versions:
            versions.append(value)
    if not versions:
        raise ValueError("versions index contains no stable_version/oldstable_version")
    return versions


def os_semver(value: str) -> bool:
    parts = value.split(".")
    return len(parts) == 3 and all(part.isdigit() for part in parts)


def plan(index: dict, rows: list[dict]) -> Plan:
    known = {row["openwrtVersion"] for row in rows}
    additions: list[dict] = []
    manual: list[str] = []
    for version in stable_versions(index):
        if version in known:
            continue
        same_series = [row for row in rows if series(row["openwrtVersion"]) == series(version)]
        if not same_series:
            manual.append(version)
            continue
        template_version = max((row["openwrtVersion"] for row in same_series),
                               key=targets.version_key)
        template = [row for row in rows if row["openwrtVersion"] == template_version]
        for row in template:
            addition = dict(row)
            addition["openwrtVersion"] = version
            additions.append(addition)
        known.add(version)
    versions = sorted({row["openwrtVersion"] for row in additions}, key=targets.version_key)
    return Plan(versions=versions, additions=additions, manual=manual)


def apply(root: Path, rows: list[dict], change: Plan) -> list[dict]:
    if not change.additions:
        return rows
    replaced_series = {series(row["openwrtVersion"]) for row in change.additions}
    updated = [row for row in rows if series(row["openwrtVersion"]) not in replaced_series]
    updated += change.additions
    updated.sort(key=lambda row: (targets.version_key(row["openwrtVersion"]),
                                  row["packageManager"], row["packageArch"]))
    registry_path = root / "metadata" / "openwrt-targets.json"
    registry_path.write_text(json.dumps({"schemaVersion": 1, "targets": updated}, indent=2) + "\n",
                             encoding="utf-8")

    old_apk = targets.latest_version(rows, "apk")
    new_apk = targets.latest_version(updated, "apk")
    if new_apk != old_apk:
        for rel in BASELINE_FILES:
            path = root / rel
            text = path.read_text(encoding="utf-8")
            updated_text = text.replace(old_apk, new_apk)
            path.write_text(updated_text, encoding="utf-8")
        gate = root / "scripts" / "full_upgrade_gate.py"
        gate.write_text(gate.read_text(encoding="utf-8").replace(old_apk, new_apk), encoding="utf-8")
        evidence = root / "scripts" / "build_evidence.py"
        evidence.write_text(evidence.read_text(encoding="utf-8").replace(old_apk, new_apk), encoding="utf-8")
        old_ipk = targets.latest_version(rows, "ipk")
        new_ipk = targets.latest_version(updated, "ipk")
        policy_path = root / "contracts" / "openwrt-native-targets.json"
        if policy_path.exists():
            policy = json.loads(policy_path.read_text(encoding="utf-8"))
            version_map = {old_ipk: new_ipk, old_apk: new_apk}
            for target in policy.get("targets", []):
                target["openwrtVersion"] = version_map.get(target["openwrtVersion"], target["openwrtVersion"])
            policy["targets"].sort(key=lambda row: (targets.version_key(row["openwrtVersion"]),
                                                    row["packageManagerFormat"], row["packageArch"]))
            policy_path.write_text(json.dumps(policy, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        for rel in ("README.md", "README.en.md"):
            path = root / rel
            text = path.read_text(encoding="utf-8")
            text = text.replace(f"{old_ipk} / {old_apk} 目标", f"{new_ipk} / {new_apk} 目标")
            text = text.replace(f"{old_ipk} / {old_apk} target", f"{new_ipk} / {new_apk} target")
            text = text.replace(f"OpenWrt {old_ipk} IPK / {old_apk} APK",
                                f"OpenWrt {new_ipk} IPK / {new_apk} APK")
            path.write_text(text, encoding="utf-8")
    return updated


def detect(root: Path, index: dict) -> dict:
    rows = targets.load(root)
    change = plan(index, rows)
    messages: list[str] = []
    for version in change.versions:
        inherited = sorted({row["packageArch"] for row in change.additions
                            if row["openwrtVersion"] == version})
        messages.append(f"  {version}: {len(inherited)} targets inherited from same series")
    messages.extend(f"  {version}: new release series needs manual target review"
                    for version in change.manual)
    return {
        "changed": bool(change.versions),
        "versions": list(change.versions),
        "manual": list(change.manual),
        "messages": messages,
        "state": change,
    }


def write(root: Path, detection: dict) -> list[str]:
    change = detection["state"]
    if not change.additions:
        return []
    rows = targets.load(root)
    apply(root, rows, change)
    return [rel for rel in TOUCHED_FILES if (root / rel).exists()]