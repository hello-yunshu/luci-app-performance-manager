#!/usr/bin/env python3
"""Exercise a freshly-installed PM APK on a booted OpenWrt container."""
import argparse
import datetime as dt
import json
import subprocess
import sys
import time
from pathlib import Path

from source_identity import source_identity


PACKAGE_NAME = "luci-app-performance-manager-all"
CORE_PATH = "/usr/sbin/performance-manager.uc"


def load_package_manifest(path, repo):
    """Load either exact APK verification or build-metadata evidence.

    The manifest is authoritative for the selected artifact. A caller supplied
    path is accepted only when its basename and bytes match this record.
    """
    manifest = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(manifest, dict):
        raise RuntimeError("build-manifest-must-be-a-json-object")
    source = manifest.get("sourceTree")
    if not isinstance(source, dict):
        raise RuntimeError("build-manifest-source-tree-missing")
    current = source_identity(Path(repo))
    for key in ("head", "worktreeDirty", "worktreeFingerprintSha256"):
        if source.get(key) != current.get(key):
            raise RuntimeError(f"build-manifest-source-mismatch:{key}")
    manifest_head = manifest.get("pmCommitSha") or manifest.get("repositoryCommitSha")
    if manifest_head != source.get("head"):
        raise RuntimeError("build-manifest-commit-source-tree-mismatch")

    if manifest.get("contract") == "apk-exact-verification":
        if manifest.get("verdict") != "PASS":
            raise RuntimeError("build-manifest-exact-verification-not-pass")
        record = (manifest.get("packages") or {}).get(PACKAGE_NAME) or {}
        filename = record.get("filename")
        digest = record.get("sha256")
        version = record.get("pkgver")
        if record.get("status") != "ok":
            raise RuntimeError("build-manifest-package-not-verified")
    else:
        if manifest.get("verdict") != "PASS":
            raise RuntimeError("build-manifest-build-verdict-not-pass")
        verdicts = manifest.get("verdicts") or {}
        if verdicts.get("pmPackagesBuildVerdict") != "PASS" or \
                verdicts.get("apkExactVerificationVerdict") != "PASS":
            raise RuntimeError("build-manifest-exact-apk-gates-not-pass")
        full = manifest.get("fullPackage") or {}
        record = (manifest.get("packages") or {}).get(PACKAGE_NAME) or {}
        if full.get("package") != PACKAGE_NAME:
            raise RuntimeError("build-manifest-full-package-identity-mismatch")
        filename = full.get("filename")
        digest = full.get("sha256")
        version = record.get("pkgver")
        if filename != record.get("packageFilename") or digest != record.get("packageSha256"):
            raise RuntimeError("build-manifest-full-package-record-mismatch")

    if not isinstance(filename, str) or not filename or Path(filename).name != filename:
        raise RuntimeError("build-manifest-package-filename-invalid")
    if not isinstance(digest, str) or len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
        raise RuntimeError("build-manifest-package-sha256-invalid")
    if not isinstance(version, str) or not version or "\n" in version:
        raise RuntimeError("build-manifest-package-version-invalid")
    payload = record.get("installedPayload") or {}
    core = payload.get(CORE_PATH)
    if isinstance(core, dict):
        core = core.get("expectedPostInstallSha256") or core.get("apkSha256") or core.get("sha256")
    if not core:
        core_record = record.get("core") or {}
        core = core_record.get("apkSha256") or core_record.get("sha256")
    if not isinstance(core, str) or len(core) != 64 or any(c not in "0123456789abcdef" for c in core):
        raise RuntimeError("build-manifest-installed-core-sha256-missing")
    return {
        "filename": filename,
        "sha256": digest,
        "version": version,
        "coreSha256": core,
        "packageName": PACKAGE_NAME,
        "sourceTree": source,
    }


def validate_package_binding(manifest_record, package_path, package_sha256,
                             installed_listing, installed_core_sha256):
    """Require exact artifact filename/hash/version and installed Core bytes."""
    if Path(package_path).name != manifest_record["filename"]:
        raise RuntimeError("package-path-filename-does-not-match-build-manifest")
    if package_sha256 != manifest_record["sha256"]:
        raise RuntimeError("package-path-sha256-does-not-match-build-manifest")
    expected_installed_line = f"{manifest_record['packageName']}-{manifest_record['version']}"
    installed_lines = [line.split() for line in installed_listing.splitlines() if line.split()]
    if len(installed_lines) != 1 or installed_lines[0][0] != expected_installed_line:
        raise RuntimeError("installed-package-version-does-not-exactly-match-build-manifest")
    if installed_core_sha256 != manifest_record["coreSha256"]:
        raise RuntimeError("installed-core-sha256-does-not-match-build-manifest")


def run(args, *, check=True):
    p = subprocess.run(args, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if check and p.returncode:
        raise RuntimeError(f"command failed ({p.returncode}): {' '.join(args)}\n{p.stderr}\n{p.stdout}")
    return p


def docker(container, *args, check=True):
    return run(["docker", "exec", container, *args], check=check)


def rpc(container, method, payload=None, session=None):
    arguments = dict(payload or {})
    if session:
        arguments["ubus_rpc_session"] = session
    p = docker(container, "ubus", "call", "performance-manager", method,
               json.dumps(arguments, separators=(",", ":")))
    return json.loads(p.stdout)


def login_session(container):
    p = docker(container, "ubus", "call", "session", "login",
               json.dumps({"username": "root", "password": "", "timeout": 3600},
                          separators=(",", ":")))
    session = json.loads(p.stdout).get("ubus_rpc_session")
    if not isinstance(session, str) or not session:
        raise RuntimeError("OpenWrt test session login did not return a session token")
    return session


def source_fingerprint(repo):
    identity = source_identity(repo)
    return identity["head"], identity["worktreeDirty"], identity["worktreeFingerprintSha256"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--container", required=True)
    ap.add_argument("--package-path", required=True, help="Installed artifact path inside the container")
    ap.add_argument("--build-manifest", required=True,
                    help="Current-source build-metadata.json or exact apk-verification.json")
    ap.add_argument("--output", required=True)
    ap.add_argument("--repo", default=".")
    args = ap.parse_args()
    repo = Path(args.repo).resolve()
    pkg = args.package_path
    manifest_record = load_package_manifest(args.build_manifest, repo)
    package_hash = docker(args.container, "sha256sum", pkg).stdout.split()[0]
    installed = docker(args.container, "apk", "list", "--installed", PACKAGE_NAME).stdout.strip()
    core_hash = docker(args.container, "sha256sum", CORE_PATH).stdout.split()[0]
    validate_package_binding(manifest_record, pkg, package_hash, installed, core_hash)
    session = login_session(args.container)

    release = {}
    for line in docker(args.container, "cat", "/etc/openwrt_release").stdout.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            release[k] = v.strip("'\"")
    boot = docker(args.container, "sh", "-c", "test \"$(/bin/cat /proc/1/comm)\" = procd && echo procd-pid1").stdout.strip()
    enabled = docker(args.container, "sh", "-c", "test -L /etc/rc.d/S28performance-manager && echo enabled").stdout.strip()
    active = docker(args.container, "ps").stdout
    if "ucode /usr/sbin/performance-manager.uc" not in active:
        raise RuntimeError("installed package daemon is not running")
    if not enabled:
        raise RuntimeError("package service link missing")

    before = rpc(args.container, "authorization_status", session=session)
    if before.get("status") != "not-granted" or before.get("revision") != 0:
        raise RuntimeError(f"acceptance requires a fresh no-grant state; found {before}")

    request_id = "booted-apk-" + dt.datetime.now().strftime("%Y%m%d%H%M%S")
    grant = rpc(args.container, "authorization_grant", {
        "mode": "smart_approval", "scopes": ["temporary_experiments"],
        "actionIds": [], "targetRefs": [], "durationSeconds": 600,
        "expectedRevision": 0, "requestId": request_id + "-grant"}, session)
    assert grant.get("ok") is True and grant["authorization"]["revision"] == 1
    pause = rpc(args.container, "authorization_change", {
        "operation": "pause", "expectedRevision": 1, "requestId": request_id + "-pause"}, session)
    assert pause.get("ok") is True and pause["authorization"]["status"] == "paused"
    resume = rpc(args.container, "authorization_change", {
        "operation": "resume", "expectedRevision": 2, "requestId": request_id + "-resume"}, session)
    assert resume.get("ok") is True and resume["authorization"]["revision"] == 3
    run(["docker", "exec", args.container, "/etc/init.d/performance-manager", "restart"])
    time.sleep(2)
    after_restart = rpc(args.container, "authorization_status", session=session)
    if after_restart.get("status") != "active" or after_restart.get("revision") != 3:
        raise RuntimeError(f"grant did not persist across service restart: {after_restart}")
    revoke = rpc(args.container, "authorization_change", {
        "operation": "revoke", "expectedRevision": 3, "requestId": request_id + "-revoke"}, session)
    assert revoke.get("ok") is True and revoke["authorization"]["status"] == "revoked"
    task_snapshot = {"found": False}
    for _ in range(15):
        task_snapshot = rpc(args.container, "autonomy_task", session=session)
        if task_snapshot.get("found") and task_snapshot.get("task"):
            break
        time.sleep(1)
    if not task_snapshot.get("found") or not task_snapshot.get("task"):
        raise RuntimeError("Core-owned task was not created after authorization change")
    task = task_snapshot["task"]
    stale = rpc(args.container, "autonomy_control", {
        "operation": "cancel", "taskId": task["taskId"],
        "expectedRevision": max(0, task["revision"] - 1), "requestId": request_id + "-stale"}, session)
    if stale.get("error") != "stale-autonomy-task-revision":
        raise RuntimeError(f"task compare-and-swap accepted a stale revision: {stale}")
    cancel_id = request_id + "-taskcancel"
    cancel_attempts = []
    cancel_task = None
    cancelled = None
    for _ in range(5):
        refreshed = rpc(args.container, "autonomy_task", session=session)
        cancel_task = refreshed.get("task") if refreshed.get("found") else None
        if not isinstance(cancel_task, dict) or cancel_task.get("taskId") != task["taskId"]:
            raise RuntimeError(f"task changed identity while refreshing after CAS probe: {refreshed}")
        cancelled = rpc(args.container, "autonomy_control", {
            "operation": "cancel", "taskId": cancel_task["taskId"],
            "expectedRevision": cancel_task["revision"], "requestId": cancel_id}, session)
        cancel_attempts.append({"expectedRevision": cancel_task["revision"], "response": cancelled})
        if cancelled.get("ok") is True and cancelled.get("task", {}).get("status") == "cancelled":
            break
        if cancelled.get("error") != "stale-autonomy-task-revision":
            raise RuntimeError(f"task cancellation failed: {cancelled}")
    else:
        raise RuntimeError(f"task kept changing during bounded cancellation retries: {cancel_attempts}")
    duplicate_cancel = rpc(args.container, "autonomy_control", {
        "operation": "cancel", "taskId": task["taskId"],
        "expectedRevision": cancel_task["revision"], "requestId": cancel_id}, session)
    assert duplicate_cancel.get("ok") is True and duplicate_cancel.get("idempotent") is True
    retry_id = request_id + "-taskretry"
    retried = rpc(args.container, "autonomy_control", {
        "operation": "retry", "taskId": cancelled["task"]["taskId"],
        "expectedRevision": cancelled["task"]["revision"], "requestId": retry_id}, session)
    assert retried.get("ok") is True and retried["task"]["status"] not in ("cancelled", "paused")
    duplicate_retry = rpc(args.container, "autonomy_control", {
        "operation": "retry", "taskId": cancelled["task"]["taskId"],
        "expectedRevision": cancelled["task"]["revision"], "requestId": retry_id}, session)
    assert duplicate_retry.get("ok") is True and duplicate_retry.get("idempotent") is True
    task_after_retry = retried["task"]
    pause_id = request_id + "-taskpause"
    task_pause = rpc(args.container, "autonomy_control", {
        "operation": "pause", "taskId": task_after_retry["taskId"],
        "expectedRevision": task_after_retry["revision"], "requestId": pause_id}, session)
    assert task_pause.get("ok") is True and task_pause["task"]["status"] == "paused"
    resume_id = request_id + "-taskresume"
    task_resume = rpc(args.container, "autonomy_control", {
        "operation": "resume", "taskId": task_pause["task"]["taskId"],
        "expectedRevision": task_pause["task"]["revision"], "requestId": resume_id}, session)
    assert task_resume.get("ok") is True and task_resume["task"]["status"] != "paused"
    duplicate_resume = rpc(args.container, "autonomy_control", {
        "operation": "resume", "taskId": task_pause["task"]["taskId"],
        "expectedRevision": task_pause["task"]["revision"], "requestId": resume_id}, session)
    assert duplicate_resume.get("ok") is True and duplicate_resume.get("idempotent") is True
    run(["docker", "exec", args.container, "/etc/init.d/performance-manager", "restart"])
    time.sleep(2)
    task_after_restart = rpc(args.container, "autonomy_task", session=session)
    if task_after_restart.get("task", {}).get("taskId") != task_resume["task"]["taskId"] or \
       task_after_restart.get("task", {}).get("revision") != task_resume["task"]["revision"]:
        raise RuntimeError(f"task did not persist across service restart: {task_after_restart}")
    methods = docker(args.container, "ubus", "-v", "list", "performance-manager").stdout
    status = rpc(args.container, "status", session=session)
    head, dirty, fingerprint = source_fingerprint(repo)

    report = {
        "verdict": "PASS",
        "testType": "package-artifact-install-source-binding-runtime",
        "scope": "Exact manifest/source/artifact/install binding plus Core service, authorization, and task persistence smoke; does not cover ACL, Rill, A/B, Verified Plan, or LuCI interaction.",
        "timestampLocal": dt.datetime.now().astimezone().isoformat(),
        "container": args.container,
        "openwrt": release,
        "init": boot,
        "package": installed,
        "packageFilename": manifest_record["filename"],
        "packageSha256": package_hash,
        "installedCoreSha256": core_hash,
        "artifactBinding": {
            "verdict": "PASS",
            "packageName": manifest_record["packageName"],
            "packageVersion": manifest_record["version"],
            "packageFilename": manifest_record["filename"],
            "packageSha256": package_hash,
            "installedPackageVersionExact": True,
            "installedCoreSha256Matched": True,
            "manifestSourceTree": manifest_record["sourceTree"],
        },
        "serviceEnabled": bool(enabled),
        "daemonRunning": True,
        "authorization": {"before": before, "grant": grant, "pause": pause,
                           "resume": resume, "afterServiceRestart": after_restart, "revoke": revoke},
        "autonomyTask": {"initial": task_snapshot, "staleRevision": stale,
                         "cancelAttempts": cancel_attempts, "cancel": cancelled,
                         "duplicateCancel": duplicate_cancel, "retry": retried,
                         "duplicateRetry": duplicate_retry, "pause": task_pause,
                         "resume": task_resume, "duplicateResume": duplicate_resume,
                         "afterServiceRestart": task_after_restart},
        "ubusMethodCount": sum(1 for line in methods.splitlines() if line.startswith("\t\"")),
        "reportedVersion": status.get("version"),
        "reportedRunning": status.get("running"),
        "source": {"head": head, "worktreeDirty": dirty, "worktreeFingerprintSha256": fingerprint},
        "buildManifest": str(Path(args.build_manifest).resolve()),
        "limitations": ["Docker booted OpenWrt x86/64 rootfs; no physical router or NIC driver qualification"],
    }
    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n")
    print(json.dumps({"verdict": "PASS", "testType": report["testType"], "packageSha256": package_hash,
                      "installedCoreSha256": core_hash, "authorizationRevision": revoke["authorization"]["revision"],
                      "evidence": str(out)}, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        sys.exit(1)
