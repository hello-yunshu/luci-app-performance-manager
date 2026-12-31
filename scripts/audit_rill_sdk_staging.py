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
# PM converges into one package recipe; the old per-component directories
# carry payload files only and no longer have VERSION/package-version.mk.
PM_RECIPES = ("luci-app-performance-manager-all",)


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


def run_version_probe(directory: Path, body: str, topdir: Path) -> str:
    """Resolve PKG_VERSION through one recipe form inside a staged tree."""
    makefile = directory / ".pm-variant-probe.mk"
    makefile.write_text(
        f"TOPDIR:={topdir}\n"
        "PKG_MAKEFILE_DIR:=$(dir $(abspath $(lastword $(MAKEFILE_LIST))))\n"
        f"{body}"
        "all:\n\t@printf '%s\\n' '$(PKG_VERSION)'\n",
        encoding="utf-8")
    result = subprocess.run(["make", "-s", "-f", str(makefile)],
                            check=True, capture_output=True, text=True)
    return result.stdout.strip()


def staged_recipe_variants(tmp: Path, pm_version: str,
                           rill_version: str) -> dict:
    """Exercise all three recipe version sources the SDK staging must respect.

    * literal legacy: the pinned Rill recipes carry PKG_VERSION literals.
    * root VERSION legacy: older Rill recipes read the repository root
      VERSION, which the build workflow copies to package/<name>/VERSION.
    * adjacent shared helper: PM recipes resolve the shared resolver and the
      VERSION file beside it.

    The pinned Rill tree is literal-only, so the root-VERSION form is verified
    with a fixture that keeps the lookup semantics of the historical Rill
    recipe (root VERSION copied next to the recipe) while PM's canonical
    VERSION/helper are staged beside it. That proves the staged PM identity
    cannot rewrite a Rill-style recipe's version.
    """
    root_stage = tmp / "variant-root-version"
    (root_stage / "package").mkdir(parents=True)
    (root_stage / "package/VERSION").write_text(pm_version + "\n", encoding="utf-8")
    shutil.copyfile(ROOT / "package-version.mk",
                    root_stage / "package/package-version.mk")
    root_recipe = root_stage / "package/legacy-rill"
    root_recipe.mkdir()
    (root_recipe / "VERSION").write_text(rill_version + "\n", encoding="utf-8")
    root_version = run_version_probe(
        root_recipe,
        "RILL_SDK_VERSION_FILE:=$(TOPDIR)/package/legacy-rill/VERSION\n"
        "PKG_VERSION:=$(strip $(shell cat \"$(RILL_SDK_VERSION_FILE)\"))\n",
        root_stage)
    if root_version != rill_version or root_version == pm_version:
        raise ValueError(f"root VERSION legacy staging resolved {root_version!r}")
    (root_recipe / ".pm-variant-probe.mk").unlink()

    adjacent_stage = tmp / "variant-adjacent-helper"
    (adjacent_stage / "package").mkdir(parents=True)
    (adjacent_stage / "package/VERSION").write_text(pm_version + "\n", encoding="utf-8")
    shutil.copyfile(ROOT / "package-version.mk",
                    adjacent_stage / "package/package-version.mk")
    adjacent_recipe = adjacent_stage / "package/legacy-rill"
    adjacent_recipe.mkdir()
    shutil.copyfile(ROOT / "package-version.mk",
                    adjacent_recipe / "package-version.mk")
    (adjacent_recipe / "VERSION").write_text(rill_version + "\n", encoding="utf-8")
    adjacent_version = run_version_probe(
        adjacent_recipe,
        "include $(PKG_MAKEFILE_DIR)package-version.mk\n",
        adjacent_stage)
    if adjacent_version != rill_version or adjacent_version == pm_version:
        raise ValueError(f"adjacent helper staging resolved {adjacent_version!r}")
    (adjacent_recipe / ".pm-variant-probe.mk").unlink()

    return {
        "rootVersionLegacy": {
            "form": "root VERSION",
            "source": "fixture matching the historical Rill root-VERSION lookup",
            "resolvedVersion": root_version,
            "pmVersion": pm_version,
            "isolatedFromPmVersion": root_version != pm_version,
        },
        "adjacentSharedHelper": {
            "form": "adjacent shared helper",
            "source": "shared package-version.mk beside a Rill-style recipe",
            "resolvedVersion": adjacent_version,
            "pmVersion": pm_version,
            "isolatedFromPmVersion": adjacent_version != pm_version,
        },
    }


def parse_literal(makefile: Path) -> tuple[str, int]:
    text = makefile.read_text(encoding="utf-8")
    version = re.findall(r"^PKG_VERSION:=([^\n]+)$", text, re.M)
    release = re.findall(r"^PKG_RELEASE:=([0-9]+)$", text, re.M)
    if len(version) != 1 or len(release) != 1:
        raise ValueError(f"expected one literal version/release in {makefile}")
    if "include $(PKG_MAKEFILE_DIR)package-version.mk" in text or "PKG_VERSION_FILE" in text:
        raise ValueError(f"pinned legacy recipe unexpectedly uses PM shared resolver: {makefile}")
    return version[0], int(release[0])


def pinned_recipe(stage: Path, makefile: Path) -> tuple[str, int]:
    text = makefile.read_text()
    if "include $(PKG_MAKEFILE_DIR)package-version.mk" not in text.splitlines():
        return parse_literal(makefile)
    releases = re.findall(r"^PKG_RELEASE:=([0-9]+)$", text, re.M)
    if len(releases) != 1 or re.search(r"^PKG_VERSION:=", text, re.M):
        raise ValueError(f"ambiguous shared version recipe: {makefile}")
    return recipe_version(stage, makefile.parent.relative_to(stage)), int(releases[0])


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

        # Match the SDK workflow: the Runtime VERSION symlink would otherwise
        # resolve relative to the SDK root. The manager carries its own VERSION.
        if (stage / "package/rill-runtime/VERSION").is_symlink():
            runtime_file = stage / "package/rill-runtime/VERSION"
            if runtime_file.readlink() != Path("../../VERSION"):
                raise ValueError("unexpected Runtime VERSION symlink")
            runtime_file.unlink()
            runtime_file.write_text(git(external, "show", f"{pinned_commit}:VERSION") + "\n")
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
        runtime_version, runtime_release = pinned_recipe(stage, runtime_make)
        manager_version, manager_release = pinned_recipe(stage, manager_make)
        if (runtime_version, runtime_release) != (contract["openwrtPackage"]["packageVersion"],
                                                   contract["openwrtPackage"]["packageRelease"]):
            raise ValueError("staged pinned Runtime recipe differs from the consumer lock")
        if (manager_version, manager_release) != (manager_lock.get("packageVersion"),
                                                   manager_lock.get("packageRelease")):
            raise ValueError("staged pinned Runtime manager recipe differs from its consumer lock")
        pm_version = ROOT.joinpath("VERSION").read_text().strip()
        if pm_version in (runtime_version, manager_version):
            raise ValueError("staged PM version collides with a pinned Rill version")
        variants = staged_recipe_variants(Path(tmp), pm_version, runtime_version)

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
        "pmVersion": pm_version,
        "stagedPmVersions": pm_versions,
        "stagingVariants": {
            "pinnedRecipes": {
                "form": "independently resolved package versions",
                "source": "pinned Rill runtime and manager recipes",
                "runtime": {"version": runtime_version, "release": runtime_release},
                "manager": {"version": manager_version, "release": manager_release},
                "usesPmResolver": (runtime_make.parent / "package-version.mk").is_symlink(),
                "isolatedFromPmVersion": pm_version not in (runtime_version, manager_version),
            },
            **variants,
        },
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
