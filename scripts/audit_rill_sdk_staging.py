#!/usr/bin/env python3
"""Verify PM SDK VERSION staging cannot rewrite pinned Rill package versions."""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

from source_identity import source_identity

ROOT = Path(__file__).resolve().parents[1]
PM_RECIPES = ("performance-manager", "luci-app-performance-manager",
              "performance-manager-rill", "luci-app-performance-manager-all")


def bind_source_tree(report: dict) -> dict:
    """Bind locally produced staging evidence to the exact PM source snapshot."""
    report["sourceTree"] = source_identity(ROOT)
    return report


def git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], check=True,
                          capture_output=True, text=True).stdout.strip()


def recipe_version(stage: Path, relative: Path) -> str:
    recipe = stage / relative
    makefile = recipe / ".pm-version-probe.mk"
    makefile.write_text(
        "PKG_MAKEFILE_DIR:=$(dir $(abspath $(lastword $(MAKEFILE_LIST))))\n"
        "include $(PKG_MAKEFILE_DIR)package-version.mk\n"
        "all:\n\t@printf '%s\\n' '$(PKG_VERSION)'\n",
        encoding="utf-8")
    result = subprocess.run(["make", "-s", "-f", str(makefile)],
                            check=True, capture_output=True, text=True)
    return result.stdout.strip()


def parse_literal(makefile: Path) -> tuple[str, int]:
    text = makefile.read_text(encoding="utf-8")
    version = re.findall(r"^PKG_VERSION:=([^\n]+)$", text, re.M)
    release = re.findall(r"^PKG_RELEASE:=([0-9]+)$", text, re.M)
    if len(version) != 1 or len(release) != 1:
        raise ValueError(f"expected one literal version/release in {makefile}")
    if "include $(PKG_MAKEFILE_DIR)package-version.mk" in text or "PKG_VERSION_FILE" in text:
        raise ValueError(f"pinned legacy recipe unexpectedly uses PM shared resolver: {makefile}")
    return version[0], int(release[0])


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--package-dir", type=Path, required=True,
                        help="the exact checked-out rill-openwrt-packages source")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    external = args.package_dir.resolve()
    contract = json.loads((ROOT / "contracts/rill-runtime.json").read_text())
    expected_commit = contract["openwrtPackage"]["commit"]
    manager_lock = contract.get("managerPackage", {})
    manager_commit = manager_lock.get("commit")
    if not manager_commit:
        raise SystemExit("consumer lock has no independently pinned Runtime manager package")
    checkout_head = git(external, "rev-parse", "HEAD")
    pinned_commit = git(external, "rev-parse", f"{expected_commit}^{{commit}}")
    if pinned_commit != expected_commit:
        raise SystemExit(f"external Rill pinned commit is unavailable: {expected_commit}")

    manager_pinned_commit = git(external, "rev-parse", f"{manager_commit}^{{commit}}")
    if manager_pinned_commit != manager_commit:
        raise SystemExit(f"external Rill manager commit is unavailable: {manager_commit}")

    with tempfile.TemporaryDirectory(prefix="pm-rill-sdk-staging-") as tmp:
        stage = Path(tmp) / "sdk"
        pm_overlay = stage / "package/openwrt-performance-manager"
        pm_overlay.parent.mkdir(parents=True)
        shutil.copytree(ROOT / "package", pm_overlay, symlinks=True)
        shutil.copyfile(ROOT / "VERSION", stage / "package/VERSION")
        shutil.copyfile(ROOT / "package-version.mk", stage / "package/package-version.mk")
        shutil.copyfile(ROOT / "package-version.mk", stage / "package-version.mk")

        snapshot = Path(tmp) / "rill-source"
        snapshot.mkdir()
        import io
        archives = (
            (pinned_commit, "package/rill-runtime"),
            (manager_pinned_commit, "package/rill-runtime-manager"),
        )
        for index, (commit, recipe) in enumerate(archives):
            archive = subprocess.run(["git", "-C", str(external), "archive", commit, recipe],
                                     check=True, capture_output=True).stdout
            snapshot_root = snapshot / str(index)
            snapshot_root.mkdir()
            with tarfile.open(fileobj=io.BytesIO(archive), mode="r:") as tar:
                tar.extractall(snapshot_root, filter="data")
            package_name = Path(recipe).name
            shutil.copytree(snapshot_root / "package" / package_name,
                            stage / "package" / package_name, symlinks=True)

        pm_versions = {}
        for name in PM_RECIPES:
            recipe = pm_overlay / name
            if (recipe / "VERSION").resolve() != (stage / "package/VERSION").resolve():
                raise ValueError(f"staged PM VERSION link is broken or points at another source: {name}")
            if (recipe / "package-version.mk").resolve() != (stage / "package/package-version.mk").resolve():
                raise ValueError(f"staged PM resolver link is broken or points at another source: {name}")
            pm_versions[name] = recipe_version(stage, Path("package/openwrt-performance-manager") / name)
            if pm_versions[name] != ROOT.joinpath("VERSION").read_text().strip():
                raise ValueError(f"staged PM recipe resolved the wrong version: {name}={pm_versions[name]}")

        runtime_make = stage / "package/rill-runtime/Makefile"
        manager_make = stage / "package/rill-runtime-manager/Makefile"
        runtime_version, runtime_release = parse_literal(runtime_make)
        manager_version, manager_release = parse_literal(manager_make)
        if (runtime_version, runtime_release) != (contract["openwrtPackage"]["packageVersion"],
                                                   contract["openwrtPackage"]["packageRelease"]):
            raise ValueError("staged pinned Runtime recipe differs from the consumer lock")
        if (manager_version, manager_release) != (manager_lock.get("packageVersion"),
                                                   manager_lock.get("packageRelease")):
            raise ValueError("staged pinned Runtime manager recipe differs from its consumer lock")

    workflow = (ROOT / ".github/workflows/build-openwrt.yml").read_text()
    qualified = ("package_file_content(Path(sys.argv[1]), '/usr/bin/rill-runtime')" in workflow and
                 "test \"$runtime_sha\" = \"$RILL_QUALIFIED_BINARY_SHA256\"" in workflow and
                 "cp \"$runtime_package\" \"$runtime_dir/$(basename \"$runtime_package\")\"" in workflow)
    if not qualified:
        raise SystemExit("SDK workflow no longer stages the immutable Runtime after payload hash verification")

    report = bind_source_tree({
        "schemaVersion": 1,
        "verdict": "PASS",
        "contract": "B02 pinned Rill SDK staging",
        "pmVersion": (ROOT / "VERSION").read_text().strip(),
        "stagedPmVersions": pm_versions,
        "externalRepository": contract["openwrtPackage"]["repository"],
        "externalCommit": pinned_commit,
        "managerExternalCommit": manager_pinned_commit,
        "externalCheckoutHead": checkout_head,
        "runtimeRecipe": {"version": runtime_version, "release": runtime_release, "usesPmResolver": False},
        "managerRecipe": {"version": manager_version, "release": manager_release, "usesPmResolver": False},
        "qualifiedRuntimeArtifactIsHashCheckedBeforeStaging": True,
        "runtimeBinaryPath": contract["openwrtPackage"]["binary"],
        "qualification": contract["qualification"],
    })
    if args.output:
        out = args.output.resolve()
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
