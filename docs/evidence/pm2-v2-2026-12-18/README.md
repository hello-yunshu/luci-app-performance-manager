# PM 2.0 closure evidence — 2026-12-18

This directory replaces the uncommitted `evidence-local/...` references used by
`docs/plans/2026-12-18-pm2-closure-dod.md`. It is bound to a source fingerprint:

- audited source commit: `d3783789cd51025b09024d1b36c3f5f97a559a1e`
- source tree digest: `37eb8e40e87c0a5b78800f231b6f7abe0092ee5e`
  (`git rev-parse HEAD^{tree}`)
- first committed in snapshot commit: `783ee32ef97892f66c88223399c84d2e8c054c0c`
  (a child that changes only generated/evidence paths; it does not change the
  audited source tree)
- worktree fingerprint: `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`
  (same algorithm as `scripts/source_identity.py`; a commit that only changes
  generated audit files or `docs/evidence/**` is a snapshot child)

## What is verified here

Source-level facts that can be recomputed from a clean checkout:

- endpoint worker and companion use the fixed `50 × 200 ms` caliber with a
  `2000 ms` warm-up and at least `30` valid samples;
- the contract schema pins `requestedLatencySamples` / `latencyIntervalMs` with
  `const`;
- Core ingest rejects non-caliber evidence with
  `loaded-latency-caliber-mismatch` and insufficient samples with
  `insufficient-loaded-latency-samples`;
- `make test` reports 393 tests with 0 failures (3 skipped), and the static
  gates pass;
- the 24.10.8/25.12.6 SDK matrix built the endpoint IPK/APK on all 12 targets;
  see `artifacts.json` for the artifact names and SHA256 values.

File digests and gate results are recorded in `manifest.json`.

## What is **not** verified here

- `m7/v2-four-run.json` is a **summary copied from the rebuilt DoD**, not a new
  measurement. The original `evidence-local/run-1d29fb3` directory does not
  exist in the repository, git objects or GitHub trees, and that commit predates
  the caliber-v2 code. The 1.121 ratio and the 82–84 ms tail are therefore
  historical/unverified and must not be read as a fresh PASS for this commit.
- `m9/device-final-state.json` records the sysupgrade/migration hashes quoted by
  the DoD. The raw captures are missing and no device was available to re-run
  them.

## How to re-run

1. On a booted OpenWrt device (24.10.8 or 25.12.6) install the CI artifacts for
   the commit under test.
2. Run four controlled A/B rounds with the companion at its defaults
   (`--latency-samples 50 --latency-interval-ms 200`), preserving the raw
   companion envelopes and Core session JSON per round.
3. Recompute the source fingerprint at the built commit and write it into a new
   `manifest.json`; do not overwrite the historical summaries above without
   keeping their provenance.
