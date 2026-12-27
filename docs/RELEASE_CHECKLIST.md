# 1.0 Stable Release Checklist

## Historical public v1.0.3

The public `v1.0.3` release is a historical `portable-docker`-verified release.
It requires the same-commit CI/Rill chain, official SDK/APK identity, hosted
Action tests, and the real Core ucode harness executed inside Docker. It is not
Hardware Stable under the current policy and must disclose that
Hyper-V, KVM hotplug, real-router A/B, firmware sysupgrade reboot, and 12-hour
hardware soak are **NOT_EVALUATED**. The checklist below remains the separate
`hardware` profile and must not be represented as passed by portable evidence.

## Current Stable policy for v1.0.7 and later

As of 2026-11-22 the repository owner removed the hardware-evidence
precondition. Either profile may authorize a Stable release:

- `portable-docker`: hosted-runner proof (same-commit CI/Build, real Core ucode
  harness in Docker, package-composition gate, repository tests). It authorizes
  Stable but always records `hardwareCoverage=NOT_EVALUATED`, and release notes
  must disclose that Hyper-V, KVM hotplug, real-router A/B, firmware sysupgrade
  reboot and the 12-hour hardware soak were **not executed**.
- `hardware`: additionally proves every external hardware gate below; only this
  profile may report `hardwareCoverage=PASS`.

## Build / package

The `37750177…` snapshot and earlier r34/r37 package records are historical predecessor evidence only. They do not qualify the current source candidate; see the exact identity and candidate-only matrix evidence recorded below after current-source builds.

- Release scope: **stable base source candidate, non-promotable**. PM 2.0 autonomous planning is **NOT_COMPLETE** (v2 tail-latency ratio 1.121 > 1.10, Plan chain BLOCKED); `flow_offloading` automatic capability remains disabled, the Rill Runtime keeps the `pm.noop` default, and tail latency (82–84 ms) is a known limitation; the `candidate p95 / control p95 <= 1.10` gate is unchanged. CI builds the endpoint, Rill glue and unified package with `NO_DEPS=1` (dependency closure skipped in that step; Core and dependencies are built separately earlier; artifact payload and dependency declarations remain complete and are verified by `verify_apks.py`).
- Current PM 1.1.8 source candidate is r1 (in validation); Package `1.1.8-r1` (single `luci-app-performance-manager-all` containing Core, LuCI, Rill glue and the loopback endpoint; the former five package recipes are removed). 1.1.8-r1 splits overlong Core and LuCI render functions into scoped helpers without changing authorization, transaction, benchmark or Verified Plan behavior, deduplicates shared status and guide UI, adds a CI guard for the embedded loopback Companion copy, removes a dead benchmark helper, adds Core section banners and records the post-refactor audit fixes; it carries forward the 1.1.7-r1 technical-details cards and one-click copy for diagnostic JSON, benchmark command output, locks and event records, and the 1.1.6-r2 page-level onboarding dismissal alignment, 1.1.6-r1 narrow-screen tab wrapping and component-status button fixes, and the 1.1.5 beginner guide across Overview, Access and Settings with versioned UCI persistence, replay support and a re-display entry under System components. 1.1.3 adds RillML 1.10.0 support. 1.1.2-r112 implements measurement caliber v2 (sampling only): 50 ICMP requests at 200 ms, 2000 ms warm-up discard, >=30 valid in-window samples, and a `latencyWarmupDiscardMs` field in the methodology fingerprint; the `candidate p95 / control p95 <= 1.10` gate and all promotion thresholds are **unchanged**; r111 and earlier package/browser evidence is historical for its own payload. r111 fixes the paired-endpoint companion re-claiming a forwarding phase whose signed evidence it already submitted: the poll between control evidence and candidate apply re-armed an already-`measuring` one-shot server, exceeded the 20 s candidate gap sweep, and failed every LAN→WAN experiment with `paired-lan-endpoint-disconnected` after a correct `candidate_applied`. Evidence schema, budgets, leases, rewards and promotion gates are unchanged. r110 is historical for its payload and synchronizes the packaged Rill IPC schema with the root contract after r109 omitted that mirror; r109 corrects Rill feedback outcome timestamps to Unix epoch milliseconds without changing deadlines, leases, rewards or promotion gates; r108 fixes fractional/duplicate telemetry sampling that blocked autonomous traffic readiness. r107 added the missing `python3-logging` endpoint dependency after a minimal-rootfs import failure. r106 added signed-feed/disk/native-solver preflight and settings-checkbox/footer accessibility fixes; its package and browser evidence is historical for r107. r105 prevented duplicate paired-WAN iperf dispatch and bounded WAN attestation from LAN signature acceptance, and its build/device evidence remains historical for r106. r104 closed the revoke/pause fail-open path found during r103 ENOSPC testing after r103 added actual JSON/JSONL write-completeness verification, but its forwarding evidence is historical after the r105 endpoint fix. r103 was superseded after its real ENOSPC revoke probe left the previous grant active; r102 kept expired/invalidated Verified Plans visible on Overview and passed CI/12-target/bilingual UI, but its Core is historical after the r103 persistence fix. r101 corrected authorization-aware Plan projection and passed scoped package/fault evidence, but is likewise historical for final acceptance. r100 locked Manager `1.0.0-r6` for correct opkg comparison and installed-consumer status parsing while retaining the r99 Companion fix and passed its build/CI/automated UI and scoped install evidence, but its Core is historical after the r101 projection change. r99 included both Companion copies and passed CI but its Manager r5 still failed IPK consumer compatibility. r98's commit omitted the canonical Companion file and failed CI, so it is historical and must not be used as a same-release replacement. r97 introduced during-iperf latency measurement and excluded post-test ICMP from Verified Plan promotion but is historical after the label fix. r96 prevented unsupported virtio-net coalescing from entering experiments after a read-only GET and locked Manager r5; its package/CI evidence is historical for later candidates. r95 reconciled Verified Plan status after History/direct rollback while preserving failed-request idempotency, and its package/CI/device evidence is historical for later candidates. r94 fixed History's asynchronous refresh redraw and passed real pm42 History/Plan retry interaction, but r94 package/CI/soak evidence is historical for later candidates. r93 preserves plan ownership on failed rollback and permits CAS-checked retry of failed benchmark recovery after external drift is cleared. r92 fixed grant/task hash identity and passed its CI/matrix/package/device checks, but those artifacts are historical for later candidates and must not be spliced into r101 acceptance. r91 applied projected terminal mtimes to both failure accounting and latest-terminal cooldown start and passed its package/device regressions, but its CI/matrix/UI evidence belongs to r91. r90 added the projection but its first device probe showed the budget still read raw `updatedEpochMs` for `latestTerminalEpoch`, so r90 is not a complete cooldown closure. r89 persisted new/recovered task bindings before reconciliation and passed its Core harness plus package/UI regression, but the first real forwarding attempt remained in failure cooldown and is not a positive closure. r88 re-applied read-only disabling after asynchronous control updates and passed the real 12-route pmviewer audit, but its first real forwarding attempt exposed the launch/reconcile ordering defect; r88 package and browser evidence remains scoped to r88. r87 `2f2f4c39` fixed delayed terminal benchmark reconciliation after stop/defer, but its real pmviewer route audit found the Benchmark start control and one control still enabled on two routes. r87 CI/build/UI reports and packages are historical for later candidates and must not be spliced into r104 acceptance. r86 `98c7a8790bb2029729ee60ed58a2309752ae4c9e` Build `49184501260/1`, Rill `49184501261/1` and UI `49184501175/1` passed all 12 targets, 50 package hashes, matrix/full aggregation and bilingual automated UI; those reports are historical for r86 and must not be spliced into later acceptance. r86 x86 IPK lifecycle, SIGKILL recovery, J13/J18 and short active-load evidence remain under `docs/evidence/pm2-current-98c7a87-2026-12-14/`. Paired LAN→WAN positive autonomous A/B and the predeclared r86 four-round `network.buffers` promotion were rejected honestly; no current Plan is available. r105 passed 384/384 host tests, contract/static gates, four official workflows, the 12-target matrix and negative evidence cases, bilingual automated UI and real IPK/APK install/upgrade/remove/reinstall/consumer checks. Current-r105 supplements also pass scoped split→AIO controlled migration, pm33 settings round-trip, arm64/armv7 portable installation, IPK postinst/prerm recovery and APK postinst recovery; APK pre-deinstall fail-closed removal remains an apk-tools 3.0.5 upstream limitation. r108 and endpoint r15 have now passed the official same-SHA `6822570173be6dae0f56e9b6f7c414d66aefcc90` CI, 12-target SDK/build matrix, evidence-chain aggregation and bilingual automated UI gates; this is still **not approval for Stable release**, because natural Verified Plan promotion/apply/restore, full autopilot execution, the r108 12-hour soak, complete fault/runtime coverage, manual UX review and hardware disclosure remain open. Earlier r106/r107 package and browser evidence remains historical for their own payloads. Natural verified promotion/apply/restore, full autopilot execution, complete fault coverage, automatic owut/cross-version sysupgrade package preservation, the remaining target runtime matrix, physical hardware, manual visual/accessibility review and complete prose sign-off remain open. A real autonomous LAN→WAN validated A/B and candidate-phase revoke/disconnect rollback are scoped PASS, but they do not prove a beneficial Plan or physical forwarding hardware. This is **not** a Stable or PM 2.0 release and no r107, r106, r105, r104, r103, r102, r101 or r100 report may be relabelled as r108. Earlier soak runs are historical for their own candidates. The older `32def8f2…` paragraph is historical only. Checked-in `docs/apk-verification.json` must describe artifacts produced by the current source candidate (unified `1.1.8-r1`) and carry their real SHA256; the former `r37`/`r16`/`r4` report with `pmCommitSha: "unknown"` is historical and must never be read as an r113 PASS. The loopback endpoint is included in the unified package built by the 24.10.8/25.12.6 matrix on every target, and build evidence binds the checked-out PR head rather than the synthetic merge commit.
- LuCI menu root is `admin/services/performance-manager` (Services → Performance Manager); README, menu metadata, translations and installed navigation must retain this route.
- [ ] README package version and menu path match the built package metadata and installed LuCI footer; Core `contracts.uc`, schemas, release notes and target manifests match the source candidate.
- [ ] The official SDK builds the single unified `luci-app-performance-manager-all` package for every supported target; no legacy split packages are built.
- [ ] The unified package contains Core, LuCI, zh-cn, Rill integration, the loopback endpoint, and upgrade keep rules. The separate qualified `rill-runtime` package owns the Runtime binary.
- [ ] Exact verification checks the shared Runtime dependency and legacy package conflicts. Every APK target verifies that the unified package and a separate consumer share one Runtime.
- [ ] Public assembly includes one unified IPK or APK per target in `contracts/openwrt-native-targets.json`, plus `SHA256SUMS.txt`. Core, legacy fixtures, and Runtime remain private build inputs.
- [ ] Official OpenWrt rootfs compiles Core ucode with all declared modules.

## Runtime / topology / ownership

- [ ] Core boots and publishes the frozen ubus API with LuCI absent.
- [ ] Core remains functional with Rill absent/stopped.
- [ ] Native Packet Steering state is discovered and never seized by default.
- [ ] PPPoE WAN resolves tuning to underlay, not the logical PPP device.
- [ ] Multi-WAN/PBR paths resolve WAN-specific route identity and invalidate on drift.
- [ ] Hyper-V ring floor applies only under the frozen threshold condition.
- [ ] Ring read-back, baseline-relative health, manual rollback and policy-intent removal pass.
- [ ] Uninstall cleanup restores only a current PM-owned runtime lease and preserves external live drift.
- [ ] Reboot/device-up/topology-change policy replay re-resolves TargetRef and refreshes the runtime lease.
- [ ] Lock conflict tests prevent stale rollback overwrite.

## Rill / security

- [ ] One exact Rill decision can be reserved by only one transaction/session and disappears from fresh advisory UI immediately.
- [ ] A validated execution has a persistent immutable Outcome intent before the terminal transaction/session is reported.
- [ ] Core restart and router reboot recover pending Outcome delivery without re-observing or re-executing the decision.
- [ ] Connect/partial-send failures never set `mayHaveReachedPeer`; full-send response loss does, and only exact owner/fingerprint duplicates reconcile.
- [ ] Outcome retry remains active with telemetry disabled and emits no Observe traffic.
- [ ] Upstream Rill release is consumed; `scripts/rill_contract_check.py` and the `rill-contract` CI gate pass against pinned upstream release provenance.
- [ ] Core stays fail-closed (no auto-apply, no fake recommendation) when the external Rill runtime is absent, unreachable or protocol-incompatible.
- [ ] Rill wrong peer, oversized message, flood, timeout, malformed UTF-8/JSON, bad schema and crash tests pass.
- [ ] Rill ordinary observations cause no persistent write amplification.
- [ ] Rill state remains bounded and survives intended sysupgrade preservation.

## Benchmark / testbed

- [ ] Controlled A/B uses explicit Companion evidence, a frozen context and exactly one reversible variable.
- [ ] Forwarding classes use LAN client → Router → WAN server.
- [ ] Local classes use router-local endpoint semantics where applicable.
- [ ] Candidate is restored/read-back verified before reward is persisted/sent to Rill.
- [ ] Fast-path tests hard-fail on functional regression.

## Upgrade / resource / release

- [ ] `scripts/openwrt-sysupgrade-gate.sh prepare` → real sysupgrade/reboot → `verify` proves boot change and preservation of config/PM/Rill persistent roots with no stale lock/pending marker.
- [ ] `scripts/openwrt-target-gate.sh` evidence passes on required target matrices.
- [ ] `scripts/openwrt-resource-soak.sh` runs 12h+ and resource/flash-write budget is accepted.
- [ ] SHA-256 release artifact, manifest, source audit and target evidence are attached.
- [ ] Every external gate passes its versioned semantic evidence schema; a minimal top-level `PASS` envelope fails.
- [ ] Target-installed Core/contracts hashes and exact APK hashes match the selected same-commit build metadata and APK verifier.
- [ ] CI/build/target input runs pass conclusion, head SHA and workflow-identity checks before artifact download.
- [ ] Testbed verdict logic comes from `tools/stable-testbed`; runner-local code is transport/infrastructure only.
