#!/usr/bin/env python3
"""Fail-closed consistency checks for PM package/version/schema metadata."""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

VERSION_RE = re.compile(r"[0-9]+\.[0-9]+\.[0-9]+(?:-rc\.[0-9]+)?\Z")
PACKAGES = {
    "performance-manager": "core",
    "luci-app-performance-manager-all": "unified",
    "luci-app-performance-manager": "split_luci",
    "performance-manager-rill": "independent",
    "performance-manager-loopback-endpoint": "independent",
}
SCHEMA_CONSTANTS = {
    "AUTHORIZATION_SCHEMA_VERSION": "authorization.schema.json",
    "AUTONOMY_TASK_SCHEMA_VERSION": "autonomy-task.schema.json",
    "VERIFIED_PLAN_SCHEMA_VERSION": "verified-plan.schema.json",
    "RILL_EXECUTION_SCHEMA_VERSION": "rill-execution.schema.json",
    "SMART_FEATURE_SCHEMA_VERSION": "rill-feature-schema.json",
}


def _read(path: Path, errors: list[str]) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        errors.append(f"cannot read {path}: {exc}")
        return ""


def _single_match(pattern: str, text: str, label: str, errors: list[str]) -> str | None:
    matches = re.findall(pattern, text, re.M)
    if len(matches) != 1:
        errors.append(f"{label}: expected exactly one match, found {len(matches)}")
        return None
    return matches[0]


def audit(repo: Path) -> list[str]:
    """Return consistency violations. An empty list means all checks passed."""
    repo = repo.resolve()
    errors: list[str] = []
    root_version_text = _read(repo / "VERSION", errors)
    if not root_version_text.endswith("\n") or root_version_text.count("\n") != 1:
        errors.append("VERSION: expected exactly one newline-terminated line")
    version = root_version_text[:-1] if root_version_text.endswith("\n") else root_version_text
    if not VERSION_RE.fullmatch(version):
        errors.append("VERSION: invalid strict MAJOR.MINOR.PATCH[-rc.N] value")
        version = ""

    contracts_path = repo / "package/performance-manager/files/usr/share/performance-manager/contracts.uc"
    contracts = _read(contracts_path, errors)
    core_version = _single_match(r"^export const VERSION = '([^']+)';$", contracts,
                                 "Core contracts VERSION", errors)
    if version and core_version != version:
        errors.append(f"Core contracts VERSION {core_version!r} differs from root VERSION {version!r}")
    schema_version_text = _single_match(r"^export const SCHEMA_VERSION = ([0-9]+);$", contracts,
                                        "Core contracts SCHEMA_VERSION", errors)
    schema_version = int(schema_version_text) if schema_version_text is not None else None
    if schema_version is not None and schema_version < 1:
        errors.append("Core contracts SCHEMA_VERSION must be positive")

    core_path = repo / "package/performance-manager/files/usr/sbin/performance-manager.uc"
    core = _read(core_path, errors)
    for constant, schema_name in SCHEMA_CONSTANTS.items():
        number_text = _single_match(rf"^const {re.escape(constant)} = ([0-9]+);$", core,
                                    f"Core {constant}", errors)
        if number_text is None:
            continue
        schema_path = repo / "contracts" / schema_name
        try:
            schema = json.loads(_read(schema_path, errors))
            expected = schema["properties"]["schemaVersion"].get("const")
        except (json.JSONDecodeError, KeyError, TypeError):
            errors.append(f"{schema_path}: missing numeric schemaVersion.const")
            continue
        if type(expected) is not int:
            errors.append(f"{schema_path}: schemaVersion.const must be an integer")
            continue
        if int(number_text) != expected:
            errors.append(f"Core {constant}={number_text} differs from {schema_name} schemaVersion.const={expected}")
        packaged = repo / "package/performance-manager/files/usr/share/performance-manager/schemas" / schema_name
        try:
            packaged_schema = json.loads(_read(packaged, errors))
            if packaged_schema != schema:
                errors.append(f"packaged schema differs from canonical contracts/{schema_name}")
        except (json.JSONDecodeError, TypeError):
            errors.append(f"{packaged}: invalid JSON")

    capability_path = repo / "contracts/capability.schema.json"
    try:
        capability = json.loads(_read(capability_path, errors))
        bounds = capability["properties"]["schemaVersion"]
        if schema_version is not None and (
                schema_version < bounds.get("minimum", schema_version)
                or schema_version > bounds.get("maximum", schema_version)):
            errors.append("Core contracts SCHEMA_VERSION is outside capability.schema.json bounds")
    except (json.JSONDecodeError, KeyError, TypeError):
        errors.append("capability.schema.json: missing schemaVersion bounds")

    releases: dict[str, int] = {}
    for package, role in PACKAGES.items():
        makefile = _read(repo / "package" / package / "Makefile", errors)
        name = _single_match(r"^PKG_NAME:=([^\s]+)$", makefile, f"{package} PKG_NAME", errors)
        if name != package:
            errors.append(f"{package}: PKG_NAME does not match its recipe directory")
        if "include $(PKG_MAKEFILE_DIR)package-version.mk" not in makefile:
            errors.append(f"{package}: does not use the shared VERSION resolver")
        release_text = _single_match(r"^PKG_RELEASE:=([0-9]+)$", makefile,
                                     f"{package} PKG_RELEASE", errors)
        if release_text is not None:
            releases[package] = int(release_text)
        if version and "PKG_VERSION:=" in makefile:
            errors.append(f"{package}: bypasses the root VERSION resolver")

    if releases.get("performance-manager") != releases.get("luci-app-performance-manager-all"):
        errors.append("Core and unified package PKG_RELEASE values must match")

    expected_unified = f"{version}-r{releases['luci-app-performance-manager-all']}" if version and "luci-app-performance-manager-all" in releases else None
    expected_split = f"{version}-r{releases['luci-app-performance-manager']}" if version and "luci-app-performance-manager" in releases else None
    readme_specs = (
        ("README.md", r"\| 当前源码候选 \| `([^`]+)` \|", version, "current source candidate"),
        ("README.md", r"\| 统一 PM 包版本（当前源码构建候选） \| `([^`]+)` \|", expected_unified, "unified PM package version"),
        ("README.md", r"\| 拆分 LuCI 包版本（当前源码构建候选） \| `([^`]+)` \|", expected_split, "split LuCI package version"),
        ("README.en.md", r"\| Current source candidate \| `([^`]+)` \|", version, "current source candidate"),
        ("README.en.md", r"\| Unified PM package version \(current source build candidate\) \| `([^`]+)` \|", expected_unified, "unified PM package version"),
        ("README.en.md", r"\| Split LuCI package version \(current source build candidate\) \| `([^`]+)` \|", expected_split, "split LuCI package version"),
    )
    for filename, pattern, expected, label in readme_specs:
        text = _read(repo / filename, errors)
        found = _single_match(rf"^{pattern}$", text, f"{filename} {label}", errors)
        if expected is not None and found != expected:
            errors.append(f"{filename} {label} {found!r} differs from expected {expected!r}")

    changelog = _read(repo / "CHANGELOG.md", errors)
    headings = re.findall(r"^## ([^\s]+)$", changelog, re.M)
    if not headings:
        errors.append("CHANGELOG.md: no release heading found")
        top_heading = None
    else:
        top_heading = headings[0]
    if expected_unified is not None and top_heading != expected_unified:
        errors.append(f"top CHANGELOG release {top_heading!r} differs from unified package {expected_unified!r}")

    release_checklist = _read(repo / "docs/RELEASE_CHECKLIST.md", errors)
    candidate_line = _single_match(
        r"^- Current PM ([^ ]+) source candidate .*?Core and unified package `([^`]+)`, split LuCI `([^`]+)`;",
        release_checklist, "current release-checklist package metadata", errors)
    if candidate_line:
        current_version, checklist_unified, checklist_split = candidate_line
        if current_version != version:
            errors.append(f"release checklist source version {current_version!r} differs from root VERSION {version!r}")
        if checklist_unified != expected_unified:
            errors.append(f"release checklist unified version {checklist_unified!r} differs from {expected_unified!r}")
        if checklist_split != expected_split:
            errors.append(f"release checklist split version {checklist_split!r} differs from {expected_split!r}")

    ui_path = repo / "package/luci-app-performance-manager/htdocs/luci-static/resources/performance-manager/ui.js"
    ui = _read(ui_path, errors)
    _single_match(r"^var FOOTER_VERSION = '@PKG_FULL_VERSION@';$", ui,
                  "LuCI footer package-version placeholder", errors)
    for package in ("luci-app-performance-manager", "luci-app-performance-manager-all"):
        makefile = _read(repo / "package" / package / "Makefile", errors)
        if not re.search(r"sed -i .*@PKG_FULL_VERSION@.*\$\(PKG_VERSION\)-r\$\(PKG_RELEASE\).*@PKG_VERSION@.*\$\(PKG_VERSION\)", makefile):
            errors.append(f"{package}: postinst does not substitute both footer version placeholders")

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    errors = audit(args.repo)
    if errors:
        for error in errors:
            print(f"FAIL: {error}")
        return 1
    print("PASS: source, Core schemas, package releases, README, changelog, release checklist, and LuCI footer metadata agree")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
