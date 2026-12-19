#!/usr/bin/env python3
"""Generate build-metadata.json for the remote OpenWrt SDK build gate.

This is the auditable evidence record required by the RC gate: it captures the
 repository commit, OpenWrt version/architecture, SDK identity/digest, feed
 commits, the packages that were built, the package manager format, the exact
 external Runtime dependency and the overall
PASS/FAIL verdict. It is emitted by the remote GitHub Actions build job; the
script is kept runnable on the host so the schema and field population can be
reused and tested without a toolchain.

Package verification is NOT re-derived here from weak filename prefixes.
The authoritative source is the exact APK report written by
scripts/verify_apks.py (docs/apk-verification.json), which matches every
expected package on pkgname/pkgver/arch/depends and asserts the Core daemon
inside the built APK is byte-identical (SHA256) to the shipped source.  The
metadata also separates the build verdicts so an "APK build PASS" can never be
misread as a full RC PASS: pmPackagesBuildVerdict / apkExactVerificationVerdict
/ rillArtifactProvenanceVerdict / rillRuntimeCompatibilityVerdict /
rillFunctionalIntegrationVerdict are recorded independently and combined only
into the explicit rcVerdict.
"""
from __future__ import annotations
import hashlib, json, os, subprocess, sys
import re
from datetime import datetime, timezone
from pathlib import Path
from verify_apks import OPTIONAL_PM_PACKAGES, SHARED_DEPENDENCIES, expected_packages
from source_identity import source_identity
ROOT = Path(__file__).resolve().parents[1]


def env(key, default=None):
    return os.environ.get(key) or default


def sh(args, cwd=None):
    try:
        cp = subprocess.run(args, cwd=cwd, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        return cp.stdout.strip()
    except Exception:
        return None


def sdk_digest(sdk_dir):
    sdk_dir = Path(sdk_dir)
    # The SDK root Makefile is a stable, small identity anchor for the SDK tree.
    p = sdk_dir / 'Makefile'
    if p.exists():
        try:
            return hashlib.sha256(p.read_bytes()).hexdigest()
        except Exception:
            return None
    return None


def payload_digest(payload):
    """Normalize payload records to the exact on-device SHA.

    Files rewritten by a package postinst (ui.js version tokens) must be
    recorded with the post-install digest; recording the packaged bytes would
    report a false payload mismatch for a correct installation.
    """
    return (payload.get('expectedPostInstallSha256')
            or payload.get('apkSha256') or payload.get('sha256'))


def optional_package_record(name, report_record, makefile_sha256):
    """Preserve target-level optional package evidence without requiring it."""
    if report_record is None:
        return {'optional': True, 'status': 'unreported',
                'makefileSha256': makefile_sha256}
    rec = report_record
    if rec.get('status') == 'optional-not-built':
        return {'optional': True, 'status': 'optional-not-built',
                'makefileSha256': makefile_sha256}
    entry = {'optional': True, 'status': rec.get('status'),
             'makefileSha256': makefile_sha256}
    for source, target in (('filename', 'apkFilename'), ('filename', 'packageFilename'),
                           ('sha256', 'apkSha256'), ('sha256', 'packageSha256'),
                           ('pkgver', 'pkgver'), ('arch', 'arch'), ('depends', 'depends'),
                           ('requiredDepends', 'requiredDepends'), ('missingDepends', 'missingDepends')):
        if rec.get(source) is not None:
            entry[target] = rec[source]
    return entry


def feeds_commits(sdk_dir):
    """Record the pinned feed commit from each feed directory's .git origin, if
    the SDK retains feed metadata (fresh SDKs do)."""
    result = {}
    feeds = Path(sdk_dir) / 'feeds'
    if not feeds.exists():
        return result
    for f in sorted(feeds.iterdir()):
        if not f.is_dir() or f.name.endswith('.tmp') or not (f / '.git').exists():
            continue
        rev = sh(['git', '-C', str(f), 'rev-parse', '--verify', 'HEAD'])
        if rev and re.fullmatch(r'[0-9a-f]{40}', rev):
            result[f.name] = rev
    return result


def evidence_matches_source(data, expected_commit, expected_source_tree):
    """Accept per-job evidence only for this exact PM commit and worktree."""
    if not isinstance(data, dict):
        return False
    actual_commit = data.get('pmCommitSha') or ((data.get('pm') or {}).get('commitSha'))
    source = data.get('sourceTree')
    return (
        actual_commit == expected_commit
        and isinstance(source, dict)
        and source.get('head') == expected_commit
        and source.get('worktreeFingerprintSha256')
        == expected_source_tree.get('worktreeFingerprintSha256')
    )


def main(argv):
    repo = env('GITHUB_REPOSITORY', 'luci-app-performance-manager')
    # The checked-out commit is authoritative.  On pull_request GITHUB_SHA is
    # GitHub's synthetic merge commit, which is not the tree this job built and
    # would make the evidence unverifiable against the reviewed head.
    commit = sh(['git', '-C', str(ROOT), 'rev-parse', 'HEAD']) or env('GITHUB_SHA', 'unknown')
    run_id = env('GITHUB_RUN_ID', 'local')
    workflow = env('GITHUB_WORKFLOW', 'build-openwrt')
    openwrt_version = env('OPENWRT_VERSION', argv[1] if len(argv) > 1 else '25.12.6')
    target = env('OPENWRT_TARGET', 'x86') + '/' + env('OPENWRT_SUBTARGET', '64')
    sdk_dir = env('SDKDIR', argv[2] if len(argv) > 2 else '')
    sdk_identity = Path(sdk_dir).name if sdk_dir else 'not-built-local'
    arch = env('PACKAGE_ARCH', 'x86_64')
    pkg_manager = env('PACKAGE_MANAGER', 'apk')

    dep_file = ROOT / 'contracts' / 'rill-runtime.json'
    dep = json.loads(dep_file.read_text()) if dep_file.exists() else {}
    rill_contract = dep.get('resolved') or {}
    rill_repo = 'hello-yunshu/rill-ml'
    rill_version = rill_contract.get('version') or None
    rill_checksum = None
    rill_status = 'external-qualified'

    # Evidence is consumed from the per-job evidence files (prompt section 27),
    # so a job can never read a JSON another parallel job overwrote.  Each job
    # writes ONE file it owns:
    #   pm-rill-provenance   -> docs/rill-provenance.json
    #   pm-rill-runtime      -> docs/rill-runtime.json
    #   pm-core-rill-roundtrip -> docs/rill-core-integration.json
    #   openwrt-sdk-build    -> build-metadata.json (this script)
    # A per-job file present in the checkout wins; otherwise we fall back to the
    # legacy shared docs/rill-integration-evidence.json seed.  Any missing or
    # unknown verdict is BLOCKED (never fabricated PASS).
    def _read_json(path):
        p = ROOT / 'docs' / path
        if p.exists():
            try:
                return json.loads(p.read_text())
            except Exception:
                return {}
        return {}

    _prov_job = _read_json('rill-provenance.json')
    _rt_job = _read_json('rill-runtime.json')
    _core_job = _read_json('rill-core-integration.json')
    _ev = _read_json('rill-integration-evidence.json')
    current_source_tree = source_identity(ROOT)

    # Tracked reports are documentation snapshots, not current-run evidence.
    # Consume them only when their embedded PM commit matches this exact SDK
    # build commit; otherwise the corresponding runtime/provenance verdict is
    # BLOCKED and must be supplied by the CI run's per-job artifacts.
    def _evidence_commit(data):
        if not isinstance(data, dict):
            return None
        return data.get('pmCommitSha') or ((data.get('pm') or {}).get('commitSha'))

    _prov_job = _prov_job if _evidence_commit(_prov_job) == commit and evidence_matches_source(_prov_job, commit, current_source_tree) else {}
    _rt_job = _rt_job if _evidence_commit(_rt_job) == commit and evidence_matches_source(_rt_job, commit, current_source_tree) else {}
    _core_job = _core_job if _evidence_commit(_core_job) == commit and evidence_matches_source(_core_job, commit, current_source_tree) else {}
    _ev = _ev if _evidence_commit(_ev) == commit and evidence_matches_source(_ev, commit, current_source_tree) else {}
    _ril = (_ev.get('rill', {}) or {}) if isinstance(_ev, dict) else {}
    _relidx = (_ev.get('releaseIndex', {}) or {}) if isinstance(_ev, dict) else {}
    _art = (_ev.get('artifact', {}) or {}) if isinstance(_ev, dict) else {}
    _rt = (_ev.get('runtime', {}) or {}) if isinstance(_ev, dict) else {}

    def _norm(v):
        v = str(v or 'BLOCKED').upper()
        return v if v in ('PASS', 'FAIL', 'BLOCKED') else 'BLOCKED'

    def combine_required(values):
        """Evidence aggregation rule (prompt section 25): ANY FAIL -> FAIL,
        ALL PASS -> PASS, otherwise BLOCKED.  A PASS + BLOCKED mix is BLOCKED,
        never silently upgraded to PASS."""
        vals = [_norm(v) for v in values]
        if any(v == 'FAIL' for v in vals):
            return 'FAIL'
        if all(v == 'PASS' for v in vals):
            return 'PASS'
        return 'BLOCKED'

    def _prov_verdicts():
        if _prov_job:
            return [_prov_job.get('provenanceVerdict')]
        return [
            _ril.get('tagIdentityVerdict'),
            _relidx.get('indexSignatureVerdict'),
            _art.get('artifactIntegrityVerdict'),
        ]

    def _rt_verdicts(fields):
        # Real runtime verdicts live in the per-job rill-runtime.json under
        # `verdicts.*`; the legacy shared evidence keeps them under `runtime.*`.
        if _rt_job:
            v = _rt_job.get('verdicts') or {}
            return [v.get(f) for f in fields]
        return [_rt.get(f) for f in fields]

    def _core_roundtrip_verdict():
        # Core<->Runtime roundtrip is a separate parallel job; its own per-job
        # file is authoritative when present (never the shared seed, which the
        # roundtrip job must not clobber).
        if _core_job:
            return _core_job.get('verdict')
        return _rt.get('pmCoreRoundtripVerdict')

    packages = [*expected_packages(arch, pkg_manager), *sorted(SHARED_DEPENDENCIES)]
    optional_packages = sorted(OPTIONAL_PM_PACKAGES)
    package_shas = {}
    for name in [*packages, *optional_packages]:
        mk = ROOT / 'package' / name / 'Makefile'
        if mk.exists():
            package_shas[name] = hashlib.sha256(mk.read_bytes()).hexdigest()

    # Authoritative package verification: consume the exact APK report produced
    # by scripts/verify_apks.py (exact pkgname/pkgver/arch/depends match + the
    # Core daemon and shared contracts SHA256 inside the APK vs the shipped
    # sources).  build_evidence
    # never re-does weak filename-prefix inference, because `performance-manager-*`
    # also matches the integration package and could mask a missing Core.
    apk_report = None
    apk_report_path = ROOT / 'docs' / 'apk-verification.json'
    if apk_report_path.exists():
        try:
            candidate_report = json.loads(apk_report_path.read_text())
            # A stale or cross-SHA verification file must never become this
            # build's exact-package truth merely because its verdict is PASS.
            if not evidence_matches_source(candidate_report, commit, current_source_tree):
                print(f"FAIL: apk verification source/commit mismatch under {apk_report_path}", file=sys.stderr)
                apk_report = {
                    'verdict': 'FAIL', 'pmCommitSha': candidate_report.get('pmCommitSha'),
                    'failures': ['apk-verification-source-commit-mismatch'], 'packages': {},
                }
            else:
                apk_report = candidate_report
        except Exception:
            apk_report = None

    report_packages = (apk_report or {}).get('packages', {})
    produced = {}
    for name in packages:
        rec = report_packages.get(name) or {}
        produced[name] = rec.get('filename') if rec.get('status') not in ('missing', 'duplicate') else None

    pm_build_verdict = 'PASS' if (apk_report is not None and all(produced[n] for n in packages)) else 'FAIL'
    apk_exact_verdict = 'PASS' if (apk_report or {}).get('verdict') == 'PASS' else 'FAIL'

    # The generic Runtime source/package is qualified in its canonical feed;
    # the PM package consumes the shared provider and does not publish or own
    # a duplicate Runtime binary.
    if _prov_job:
        rill_checksum = _prov_job.get('runtimeSha256')
    rill_provenance = combine_required(_prov_verdicts())
    rill_provenance_reason = None if rill_provenance == 'PASS' else 'same-commit generic Runtime provenance not resolved'

    # Rill Gates 2 (Runtime Compatibility) and 3 (Functional Integration) require
    # executing the real external Runtime and are recorded by the gate jobs. The verdicts
    # come from the per-job evidence files (rill-runtime.json / rill-core-integration.json);
    # any missing/unknown verdict is BLOCKED (never fabricated PASS).
    rill_runtime_verdict = combine_required(_rt_verdicts(
        ['executableVerdict', 'versionVerdict', 'startupVerdict', 'statusVerdict']))
    _core_v = _core_roundtrip_verdict()
    rill_functional_verdict = combine_required(
        _rt_verdicts(['observeVerdict', 'outcomeVerdict', 'failClosedVerdict']) + [_core_v])

    verdicts = {
        'pmPackagesBuildVerdict': pm_build_verdict,
        'apkExactVerificationVerdict': apk_exact_verdict,
        'packageExactVerificationVerdict': apk_exact_verdict,
        'rillArtifactProvenanceVerdict': rill_provenance,
        'rillRuntimeCompatibilityVerdict': rill_runtime_verdict,
        'rillFunctionalIntegrationVerdict': rill_functional_verdict,
    }
    if all(v == 'PASS' for v in verdicts.values()):
        rc_verdict = 'PASS'
    elif any(v == 'FAIL' for v in verdicts.values()):
        rc_verdict = 'FAIL'
    else:
        rc_verdict = 'BLOCKED'

    # The SDK build job itself gates on: all expected packages built + the exact
    # APK verification passing + a valid Rill pin (a blocked upstream does not
    # fail the build; a provisioned-but-broken pin does).  The combined rcVerdict
    # is recorded separately so an APK build PASS is never read as a full RC PASS.
    build_pass = (pm_build_verdict == 'PASS' and apk_exact_verdict == 'PASS'
                  and rill_provenance in ('PASS', 'BLOCKED'))

    packages_meta = {}
    for name in packages:
        entry = {'makefileSha256': package_shas.get(name)}
        rec = report_packages.get(name) or {}
        if rec:
            entry['status'] = rec.get('status')
            if rec.get('filename'):
                entry['apkFilename'] = rec['filename']
                entry['packageFilename'] = rec['filename']
            if rec.get('releaseFilename'):
                entry['releaseFilename'] = rec['releaseFilename']
            if rec.get('sha256'):
                entry['apkSha256'] = rec['sha256']
                entry['packageSha256'] = rec['sha256']
            if rec.get('pkgver'):
                entry['pkgver'] = rec['pkgver']
            if rec.get('arch'):
                entry['arch'] = rec['arch']
            if name in ('performance-manager', 'luci-app-performance-manager-all') and 'core' in rec:
                entry['core'] = rec['core']
            if name in ('performance-manager', 'luci-app-performance-manager-all') and 'installedPayload' in rec:
                entry['installedPayload'] = {
                    path: payload_digest(payload)
                    for path, payload in rec['installedPayload'].items()
                    if payload.get('status') in ('match', 'compiled')
                }
            if name in ('rill-runtime', 'luci-app-performance-manager-all') and rec.get('runtimeBinary'):
                entry['runtimeBinary'] = rec['runtimeBinary']
            if rec.get('depends'):
                entry['depends'] = rec['depends']
        packages_meta[name] = entry

    for name in optional_packages:
        packages_meta[name] = optional_package_record(
            name, report_packages.get(name), package_shas.get(name))

    produced_packages = [produced[n] for n in packages if produced[n]]
    produced_packages.extend(
        (report_packages.get(name) or {}).get('filename')
        for name in optional_packages
        if (report_packages.get(name) or {}).get('status') == 'ok'
    )

    metadata = {
        'schemaVersion': 1,
        'repository': repo,
        'repositoryCommitSha': commit,
        'workflowRunId': env('GITHUB_RUN_ID', 'local'),
        'workflowRunAttempt': env('GITHUB_RUN_ATTEMPT', 'local'),
        'sourceTree': current_source_tree,
        'openwrtVersion': openwrt_version,
        'architecture': arch,
        'target': target,
        'rustTarget': env('RUST_TARGET'),
        'sdkIdentity': sdk_identity,
        'sdkDir': sdk_dir or None,
        # sdkTreeAnchorSha256 is the digest of the SDK root Makefile (a stable
        # identity anchor for the SDK tree).  sdkArchiveSha256 is the REAL digest
        # of the official SDK archive, captured from downloads.openwrt.org
        # sha256sums and exported as SDK_ARCHIVE_SHA256 by the build job.
        'sdkTreeAnchorSha256': sdk_digest(sdk_dir) if sdk_dir else None,
        'sdkArchiveSha256': env('SDK_ARCHIVE_SHA256') or None,
        'feedsCommits': feeds_commits(sdk_dir) if sdk_dir else {},
        'packageManagerFormat': pkg_manager,
        'packages': packages_meta,
        'expectedApkPackages': list(packages),
        'producedApkPackages': produced_packages,
        'apkExactVerificationVerdict': apk_exact_verdict,
        'apkVerificationReport': str(apk_report_path) if apk_report is not None else None,
        'rillUpstreamRepository': rill_repo,
        'rillConsumedVersion': rill_version,
        'rillConsumedArtifactSha256': rill_checksum,
        'rillUpstreamStatus': rill_status,
        'externalRuntime': {
            'package': 'rill-runtime',
            'repository': 'hello-yunshu/rill-openwrt-packages',
            'commit': env('RILL_OPENWRT_PACKAGE_COMMIT'),
            'qualificationArtifact': 'qualification-evidence',
            'qualificationRequired': True,
            'publicReleaseIncluded': False,
            'bundledInFullAllInOne': False,
            'sharedDependency': True,
        },
        'fullPackage': {
            'package': 'luci-app-performance-manager-all',
            'filename': (packages_meta.get('luci-app-performance-manager-all') or {}).get('apkFilename'),
            'sha256': (packages_meta.get('luci-app-performance-manager-all') or {}).get('apkSha256'),
            'packageArch': arch,
            'target': target,
            'runtimeVersion': rill_version,
            'runtimeSourceRepository': 'hello-yunshu/rill-openwrt-packages',
            'runtimeSourceCommit': env('RILL_OPENWRT_PACKAGE_COMMIT'),
            'runtimeSha256': ((packages_meta.get('rill-runtime') or {}).get('runtimeBinary') or {}).get('sha256'),
            'runtimeBundled': False,
            'runtimeSharedDependency': 'rill-runtime' in (packages_meta.get('luci-app-performance-manager-all') or {}).get('depends', []),
        },
        'rillArtifactProvenanceReason': rill_provenance_reason,
        'evidenceSources': {
            'provenance': str(ROOT / 'docs' / 'rill-provenance.json') if _prov_job else str(ROOT / 'docs' / 'rill-integration-evidence.json'),
            'runtime': str(ROOT / 'docs' / 'rill-runtime.json') if _rt_job else str(ROOT / 'docs' / 'rill-integration-evidence.json'),
            'coreRoundtrip': str(ROOT / 'docs' / 'rill-core-integration.json') if _core_job else str(ROOT / 'docs' / 'rill-integration-evidence.json'),
        },
        'verdictAggregationRule': 'ANY FAIL -> FAIL; ALL PASS -> PASS; otherwise BLOCKED (combine_required)',
        'workflow': workflow,
        'workflowRunId': run_id,
        'buildTimestamp': datetime.now(timezone.utc).isoformat(),
        'verdicts': {**verdicts, 'rcVerdict': rc_verdict},
        'verdict': 'PASS' if build_pass else 'FAIL',
    }
    out = ROOT / 'build-metadata.json' if not env('BUILD_EVIDENCE_OUT') else Path(env('BUILD_EVIDENCE_OUT'))
    out.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({
        'verdict': metadata['verdict'],
        'pmPackagesBuildVerdict': pm_build_verdict,
        'apkExactVerificationVerdict': apk_exact_verdict,
        'rillArtifactProvenanceVerdict': rill_provenance,
        'rcVerdict': rc_verdict,
        'producedApks': [produced[n] for n in packages if produced[n]],
        'output': str(out),
    }, ensure_ascii=False, indent=2))
    sys.exit(0 if build_pass else 1)


if __name__ == '__main__':
    main(sys.argv)
