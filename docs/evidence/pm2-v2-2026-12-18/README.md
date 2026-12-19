# PM 2.0 closure evidence — 2026-12-18 (refreshed 2026-12-19)

This directory replaces the uncommitted `evidence-local/...` references used by
`docs/plans/2026-12-18-pm2-closure-dod.md`. It is bound to a source fingerprint:

- current audited source commit: `b39aa8b2ad012beefe8993f9d0e0317dfcadca36`
- source tree digest: `9e72f6a0a0b3ee56eb01c035e2e97068f7c7b55d`
  (`git rev-parse HEAD^{tree}`)
- first committed in: `1f8569f9908a91da23467b74495ea42d0e3b6757`
  (the commit that introduced `docs/evidence/pm2-v2-2026-12-18/`; it does not
  change the audited source tree)
- worktree fingerprint: `d504e994289b94e5f5f288f505210cd3a8a5e97dc8e5e65e7d9edbf465478316`
  (computed for source tree `9e72f6a0a0b3ee56eb01c035e2e97068f7c7b55d` with
  the corrected `scripts/source_identity.py`: sha256 of the filtered committed
  `ls-tree` source entries + NUL + the filtered diff/untracked bytes; the
  former empty-diff hash was the SHA-256 of an empty string and therefore not
  a fingerprint; a commit that only changes generated audit files or
  `docs/evidence/**` is a snapshot child)

## Release scope

- **stable base source candidate (稳定基础版源码候选), non-promotable**.
- PM 2.0 autonomous planning is **`NOT_COMPLETE`**: the v2 tail-latency ratio is
  **1.121 > 1.10**, so the Plan chain is **BLOCKED**.
- `flow_offloading` automatic capability stays disabled; the Rill Runtime keeps
  the `pm.noop` default; tail latency (82–84 ms near the shaping queue ceiling)
  is a known limitation; the `candidate p95 / control p95 <= 1.10` gate is
  unchanged.
- CI builds the endpoint, Rill glue and unified package with `NO_DEPS=1`, which
  skips rebuilding the dependency closure in that step: Core and dependencies
  are built separately earlier, and the artifact payload and dependency
  declarations remain complete and are verified by `verify_apks.py`.

## What is verified here

Source-level facts that can be recomputed from a clean checkout:

- endpoint worker and companion use the fixed `50 × 200 ms` caliber with a
  `2000 ms` warm-up and at least `30` valid samples;
- the contract schema pins `requestedLatencySamples` / `latencyIntervalMs` with
  `const`;
- Core ingest rejects non-caliber evidence with
  `loaded-latency-caliber-mismatch` and insufficient samples with
  `insufficient-loaded-latency-samples`;
- `scripts/companion_rate_limit_runtime_test.py` runs at `50 × 200 ms` with a
  10 s window (≥30 loaded in-window samples) and is wired into the static CI
  job; the local run recorded in `rate-limit-runtime-local.json` passed with
  40 in-window samples and `agentReturnCode = 0`;
- `make test` reports 405 tests with 0 failures (3 skipped), and the static
  gates pass;
- `make audit` is idempotent on a clean checkout of the committed snapshot
  state (`77a42b5` and `2e90450`/`1fede4f`, verified 2026-12-19: no tracked
  files change). It is **not** idempotent directly at source commit `613b48f`:
  running `make audit` on a clean checkout of `613b48f` rewrites four tracked
  files (`docs/FINAL_AUDIT.json`, `docs/FINAL_AUDIT.md`,
  `docs/source-audit.json`, `docs/HOST_SYNTAX_REPORT.json`).
  `HOST_SYNTAX_REPORT.json` uses repository-relative paths and `outputTail`
  normalizes temporary paths, elapsed time and commit SHA;
- **Current-source CI artifact archive (`dfbf6cb`, run `50381289166`):**
  the 24.10.8/25.12.6 SDK matrix built every target on HEAD `1f3a399`
  (snapshot child of source `dfbf6cb`); all 12 target artifacts were downloaded
  and verified: every `pm-packages/SHA256SUMS.txt` re-hashed OK, all 12
  `build-metadata.json` and `docs/apk-verification.json` reports bind to
  `1f3a399` / run `50381289166` attempt `1` with corrected source fingerprint
  `4a8f7af2…`, the endpoint artifacts are the same six IPK / six APK bytes
  (`496ddb14…` / `c3709215…`), and 829 source-derived payload `sourceSha256`
  records match source commit `dfbf6cb` (the remaining records are generated
  zh-cn translation/lmo outputs and the external `rill-runtime` binary). The
  refreshed report records Core sha256 `01f8f1e2…`, matching current source.
  The build run source `dfbf6cb` and current source `b39aa8b` differ only in
  non-package workflow/test metadata (PR UI checkout ref binding and Build
  clone retry/backoff + tests); all package payload input hashes are unchanged.
  Runs `50336484477` (`d378378`) and `50356257974` (`855fbff`, snapshot child
  of `d378378`) remain archived in `apk-verification-runs.json` as historical
  evidence for source `d378378` only; run `50369490927` (`77a42b5`, snapshot
  child of `613b48f`) remains historical evidence for source `613b48f` only.
  None of those historical runs cover current source `dfbf6cb`.

File digests and gate results are recorded in `manifest.json`; `SHA256SUMS`
covers the files in this directory.

## What is **not** verified here

- `m7/v2-four-run.json` is a **summary copied from the rebuilt DoD**, not a new
  measurement. The original `evidence-local/run-1d29fb3` directory does not
  exist in the repository, git objects or GitHub trees, and that commit predates
  the caliber-v2 code. The 1.121 ratio and the 82–84 ms tail are therefore
  historical/unverified and must not be read as a fresh PASS for this commit.
- `m9/device-final-state.json` records the sysupgrade/migration hashes quoted by
  the DoD. The raw captures are missing and no device was available to re-run
  them.
- Historical runs for source `d378378` (runs `50336484477`/`50356257974`) and
  source `613b48f` (run `50369490927`) remain in the archive for traceability
  only and must not be cited as covering current source `dfbf6cb`.
- `apk-verification-r37-historical.json` is the former r37/r16/r4 report with
  `pmCommitSha: "unknown"`; it is retained for traceability only and is not a
  PASS for r112/r17.

## How to re-run

1. On a booted OpenWrt device (24.10.8 or 25.12.6) install the CI artifacts for
   the commit under test.
2. Run four controlled A/B rounds with the companion at its defaults
   (`--latency-samples 50 --latency-interval-ms 200`), preserving the raw
   companion envelopes and Core session JSON per round.
3. Recompute the source fingerprint at the built commit and write it into a new
   `manifest.json`; do not overwrite the historical summaries above without
   keeping their provenance.
