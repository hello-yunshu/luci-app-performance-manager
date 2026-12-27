## 1.1.8-r1

- Split overlong Core functions and LuCI render paths into scoped helpers without changing authorization, transaction, benchmark or Verified Plan behavior; share status labels and onboarding dismissal, add Core source-region test helpers, remove a dead benchmark helper and add the Core section index.
- Guard the embedded loopback Companion copy against drift in CI, restore the optimization page wording, and fix the post-refactor audit findings.
- Consolidate the former five packages into the single `luci-app-performance-manager-all` recipe: Core, LuCI, Rill glue and the loopback endpoint are shipped together, the loopback Python/iperf3/ping dependencies are declared by the main package, and all legacy package names are declared as conflicts (including APK negative dependencies).
- Bump `VERSION` to 1.1.8, align the unified package release to `1.1.8-r1`, and update release metadata, UI cache-busting, schemas, contracts and tests.

## 1.1.7-r1

- Unify technical-details cards and one-click copy for diagnostic JSON, benchmark command output, locks and event records across Advanced, Benchmark and History, and add the missing English and Simplified Chinese strings.
- Bump `VERSION` to 1.1.7, reset all five package releases to `1.1.7-r1`, and update release metadata, UI cache-busting, schemas, contracts and tests.

## 1.1.6-r2

- Align page-level guide dismissal with the shared LuCI pattern: dismissing on Authorization and endpoints or Settings only hides that page's guide, while Overview dismissal remains global; replay state stays active for other pages until dismissed there.
- Keep the Settings guide reset entry whenever any current guide is dismissed, clear global and known page-specific guide IDs, and preserve unknown future guide IDs; read-only users see the Authorization guide dismiss button disabled.
- Update render-smoke and UI recovery tests for page-local guide IDs and global reset behaviour.

## 1.1.6-r1

- Restore native route-tab wrapping at narrow viewports so the active LuCI page tab is never clipped or hidden, and update the Real UI visual matrix to the five-tab navigation introduced with the Authorization and endpoints page (5 regular / 6 Smart optimization / 10 Expert tools).
- Let the Settings component status button wrap instead of truncating "Refresh component status" on narrow Aurora layouts.
- Carry forward the 1.1.5-r1 beginner onboarding guide, persisted `seen` / `replay` state, shared hide/show behavior and the Settings re-display description.

## 1.1.5-r1

- Add a beginner onboarding guide across Overview, Access and Settings. It walks through checking the service, granting authorization and handling the first task; Overview tracks real task states, including blocked, running and service-status-error retry paths.
- Persist guide state in UCI `performance-manager.onboarding.seen` with versioned guide IDs, so sysupgrade with configuration keeps dismissal, future feature guides can reappear independently, and all three pages hide or re-show together.
- Put the re-display entry under Settings → System components, keep LuCI native Save / Save & apply, and avoid custom footer save buttons. Add “收起引导” on every guide page with read-only protection.

## 1.1.4-r1

- Version-aligned source candidate for the 1.1.4 line. Carries the r2 navigation and Overview consolidation unchanged: authorization and endpoint pairing live on their own page, the Overview footer pair is folded into the background optimization card, and Settings sits second in the menu.
- Reset all five package revisions to r1 so Core, unified, split LuCI, Rill glue and the optional loopback endpoint share one build identity.
- Repository and build hygiene: dropped the intermediate UI preview snapshots and tarballs left over from the Overview work; no runtime, contract or promotion semantics changed.

## 1.1.3-r2

- Move authorization and endpoint pairing to a dedicated page. Show task and authorization status together on Overview and place Settings second in the menu.
- Keep Expert tools visible within Smart optimization. Load each tab on demand and preserve test selections when switching tabs.
- Show WAN address and port fields when pairing a server, hide empty commands and align component status and update controls.
- Bump Core, unified and split LuCI package revisions together. The optional endpoint remains at 1.1.3-r1.

## 1.1.3-r1

- Core and the unified package accept RillML 1.10.0 and 1.9.0 alongside 1.5.6. The runtime manager receives an explicit version list. Integration reports record the version returned by the runtime.
- Stabilized the stable-release validation chain: the portable matrix now downloads only the exact OpenWrt 25.12.6 x86_64 packages-and-evidence artifact (never an ambiguous 24.10.8 IPK tree), and the package-composition gate fails closed if build metadata release/target/architecture does not match the requested contract. This preserves the required legacy split `luci-app-performance-manager` and `performance-manager-rill` checks without weakening assertions.
- Hardened the hosted Stable evidence chain end to end: qualified Runtime fetches retry with bounded backoff, the pristine 25.12 gate prepares volatile runtime directories before install, post-mutation Rill status probes bypass the 15 s cache, chained `workflow_run` events on `main` are accepted by the downstream gates, and full 12-target matrix aggregation is bound to the exact Build OpenWrt run ID/attempt while treating generated-audit snapshot children as the same audited source commit. No Rill promotion threshold or PM 2.0 `NOT_COMPLETE` status changed.

## 1.1.2-r112

- Release scope: **stable base source candidate, non-promotable**. PM 2.0 autonomous planning is **NOT_COMPLETE**: the v2 tail-latency ratio is 1.121 > 1.10 and the Plan chain is BLOCKED. The `flow_offloading` automatic capability remains disabled, the Rill Runtime keeps the `pm.noop` default, and tail latency (82–84 ms near the shaping queue ceiling) is a known limitation; the `candidate p95 / control p95 <= 1.10` gate is unchanged. CI builds the endpoint, Rill glue and unified package with `NO_DEPS=1`, which skips rebuilding the dependency closure in the same step; Core and dependencies are built separately earlier, and the artifact payload and dependency declarations remain complete and are verified by `verify_apks.py`.
- The companion rate-limiter runtime smoke (`scripts/companion_rate_limit_runtime_test.py`) now runs in CI at the fixed caliber-v2 `50 × 200 ms` sampling with a 10 s window (≥30 loaded in-window samples); it previously passed the v1 `8 × 1000 ms` arguments and asserted exit 0, which fails closed under caliber v2. The closure evidence manifest records `1f8569f` as the commit that first introduced `docs/evidence/pm2-v2-2026-12-18/`.
- Measurement caliber v2 (sampling only): the companion now samples ICMP at 200 ms for 50 requests, discards the first 2000 ms after iperf starts, requires at least 30 valid in-window samples, and records `latencyWarmupDiscardMs` in the methodology fingerprint. `p95` still uses nearest rank and the `candidate p95 / control p95 <= 1.10` promotion gate is unchanged. Evidence with fewer than 30 samples, no warm-up field, or a v1 fingerprint fails closed and cannot be mixed into a v2 evidence group. Endpoint package release is `1.1.2-r17`; Core/unified is `1.1.2-r112`; split LuCI stays `1.1.2-r52`.
- Fixed the loopback endpoint worker still using the v1 `10×1000 ms` sampling and overriding the companion defaults: only ~8 post-warm-up samples reached Core, so `balanced` had no p95 and `throughput` was rejected for `<30` samples. The worker now sends 50×200 ms, enforces the 2000 ms warm-up and ≥30 valid samples, and fails the worker instead of submitting evidence whose companion recorded `latencyEvidenceError`. `50`/`200 ms` are fixed in the contract schema (`const`), and Core ingest rejects other pairs with `loaded-latency-caliber-mismatch`; a real-ucode ingest test covers the rejection path.
- The optional loopback endpoint package is now built and uploaded by the 24.10.8/25.12.6 SDK matrix on every target instead of being absent from CI artifacts. Build evidence binds the checked-out PR head (not GitHub's synthetic merge commit), and the in-repo audit snapshot is refreshed to the audited source commit.

# Changelog

## 1.1.2-r111

- Fixed the paired-endpoint companion re-claiming a forwarding phase whose signed evidence it had already submitted. Core keeps the completed `control` lease claimable until the WAN attestation advances the session, so the poll that lands in that window re-entered `agent_wait_server` and waited on an already-`measuring` one-shot server; the wait exceeded the 20 s candidate-gap sweep and every `path:lan-to-wan` experiment failed with `paired-lan-endpoint-disconnected` after a correct `candidate_applied`. The companion now records `sessionId|phase` after a successful `lan-signature`, skips that phase on re-poll, and treats a live `measuring` server as armed so a lost arm response resumes instead of stalling. Endpoint package release is `1.1.2-r16`; evidence schema, budgets, leases, rewards and promotion gates are unchanged.
- r110 package/device/CI evidence is historical for the r110 payload and cannot be relabelled as r111.

## 1.1.2-r110

- Synchronized the packaged runtime copy of `schemas/rill-ipc.schema.json` with the root contract after the r109 outcome-time description change. The r109 package omitted this mirrored payload update and failed `test_runtime_package_has_every_formal_schema`; r110 restores exact contract/package equality and requires a clean rebuild. No runtime behavior changes beyond r109.
- r109 package/device evidence is historical for the r109 payload and cannot be relabelled as r110.

## 1.1.2-r109

- Core/AIO feedback now sends `outcomeTimeMs` from Unix epoch milliseconds instead of the local monotonic clock. Rill persists this value as `outcome_time_unix_ms` in completed decision ledgers; monotonic time remains unchanged for deadlines, leases and cache expiry. Added a real-Core ucode regression with deliberately distinct epoch/monotonic values and a CI production-runtime step. No reward, authorization, promotion, transaction or evidence-threshold semantics changed.
- r108 build/device/soak evidence applies to the previous Core payload and is historical for r109 until the affected packages and gates are rebuilt and rerun.

## 1.1.2-r108

- Optional benchmark endpoint `1.1.2-r15` drains Companion stdout/stderr to bounded temporary files while polling the child. The previous pipe stayed unread until process exit and could block a valid evidence document larger than the pipe buffer, causing `endpoint-measurement-timeout-or-stop` before candidate application. Evidence schema, context checks, fixed budgets and the 2 MiB result limit are unchanged; Core/AIO payload remains r108.
- Optional benchmark endpoint `1.1.2-r14` declares `python3-urllib`, required by the companion's unconditional urllib imports for local evidence submission; this does not change Core/AIO payload or release `r108`.
- Preserve a usable WAN traffic interval during rapid autonomy/telemetry samples and use fractional elapsed seconds. Real ucode showed integer division turned a 240 ms window into zero, erasing the previous baseline and leaving autonomous experiments stuck at `autonomy-experiment-traffic-unavailable`; zero-elapsed duplicates now reuse the prior measured interval without double-counting counters, while missing or generation-incompatible baselines still fail closed. Split LuCI is `1.1.2-r52`; endpoint is `1.1.2-r14` after the urllib dependency correction.

## 1.1.2-r107

- Declare `python3-logging` for the optional benchmark endpoint. A clean OpenWrt 25.12 rootfs exposed the missing runtime module when the companion imported `concurrent.futures` before measuring; exact APK dependency verification now requires it. Endpoint package is `1.1.2-r13`, split LuCI is `1.1.2-r51`, and Core behavior is unchanged from r106.

## 1.1.2-r106

- Preflight authorized diagnostic dependency installation with root-free-space and signed-feed/key checks, then run the native APK/IPK solver in simulation/no-action mode. Solver failures, lock errors, missing/conflicting packages, removals, upgrades, downgrades and replacements stop before the real install; successful preflight rechecks authorization and disk immediately before installation and retains package/command read-back.
- Give every settings checkbox an explicit accessible name and make PM footer text use theme foreground tokens that meet contrast requirements in light and dark themes. Split LuCI packaging is `1.1.2-r50`.

## 1.1.2-r105

- Prevent paired LAN→WAN endpoint jobs from launching duplicate WAN iperf servers after a ready/measuring timestamp ages past the old polling intervals. Only unready or potentially lost dispatch offers are re-offered, and an existing LAN attestation takes priority over another WAN job.
- Start the bounded WAN attestation deadline when the LAN signature is accepted instead of when LAN evidence is created, and extend that lease through the WAN signature handoff. This prevents a slow but valid LAN measurement/signing RPC from consuming the WAN attestation window. Evidence, signature, task/grant/decision binding and rollback checks remain unchanged.

## 1.1.2-r104

- Fail closed when pause/revoke cannot replace persistent authorization state: quarantine the old active file, retain the complete higher-revision de-escalated row in a root-only boot-bound tmpfs record so CAS/idempotency and daemon restart behavior remain consistent, and still invoke experiment cleanup even if the emergency write also fails. r103's byte-verified JSON writes prevent zero-byte replacement, but real ENOSPC testing showed that a failed revoke otherwise left the old grant active.
- r103 write-integrity fix: verify the actual temporary-file bytes before atomically replacing JSON state and verify JSONL size growth after append. The supported ucode `fs.writefile`/`f.write` result can equal the requested byte count on ENOSPC while leaving a zero-byte file; previously this could overwrite authorization or other durable state and report success. Failed JSON writes now preserve the previous record and callers return their existing persist-failure error. Add deterministic real-ucode ENOSPC-result regression coverage.

## 1.1.2-r103

- Superseded validation candidate: introduced the write-integrity checks above; its failed-revoke behavior was exposed by real ENOSPC testing and is fixed in r104.

## 1.1.2-r102

- Keep expired and invalidated Verified Plans visible on the Overview with their authoritative reason instead of dropping them from the main task surface. These terminal review states expose no approve/apply action; the full Plan list remains available in Optimization. Split LuCI packaging is `1.1.2-r49`.

## 1.1.2-r101

- Project expired, paused, revoked or replaced authorization into the authoritative Verified Plan review state even when its revision did not change. Previously an approved plan could remain visually `approved` after natural grant expiry; apply already rejected it. Add real ucode coverage for expired, paused, revoked and replacement grants while preserving active matching reviews.

## 1.1.2-r100

- Lock Manager `1.0.0-r6`, which uses valid opkg `>=` / `<<` version operators and recognizes only an actually installed IPK consumer status. This fixes false `compatible=false` results for normal 24.10 consumers and prevents `deinstall ... installed` residue from being treated as installed. Runtime remains `1.5.6-r8`.

## 1.1.2-r99

- Include both the canonical and packaged Companion copies in the r98 probe-label correction. The r98 commit accidentally omitted the canonical file, causing CI to reject the mismatch; no same-release package replacement is used.

## 1.1.2-r98

- Mark filtered concurrent ICMP evidence explicitly as `icmp-echo-during-iperf`; the first real BusyBox run exposed that sample filtering worked while the returned probe label remained generic. Add a regression using the generic probe label from the subprocess seam.

## 1.1.2-r97

- Measure ICMP latency concurrently with the iperf traffic window instead of after throughput has stopped. Local and paired agents use bounded 10-second windows; methodology records in-window sample counts. Verified Plan evidence now requires both legs to use the during-iperf probe, at least eight in-window samples and a duration of at least eight seconds, so post-test ICMP cannot promote a policy. Preserve existing manual client options and signed evidence fields.

## 1.1.2-r96

- Do not advertise or launch `nic.coalescing` experiments from a successful read-only `ethtool -c` alone. On virtio-net, require the negotiated `VIRTIO_NET_F_NOTF_COAL` feature; a missing/invalid feature bitmap fails closed as unknown, and unsupported `rx-usecs` is reported as read-only/unavailable. Other drivers retain the existing bounded apply-failure guard. This prevents the observed QEMU `rx-usecs 0→16` candidate from failing only after mutation while preserving eligible devices.

## 1.1.2-r95

- Reconcile Verified Plan status when History or another Core rollback restores its owned transaction directly. A matching applied/failed plan now projects `restored / transaction-rollback-verified` only with the same plan owner and verified rollback read-back; a new restore request is idempotent, while an earlier failed request keeps its original failure record. No plan revision or fake request-history entry is invented by the projection.

## 1.1.2-r94

- Split LuCI packaging is `1.1.2-r47`.
- Fix History refresh and rollback-completion redraw after asynchronous RPC: the Promise callback now uses the owning view instead of an undefined strict-mode `this`. Successful refreshes replace the stale page, while the regression smoke mounts the page and verifies actual node replacement rather than only repeated RPC calls.

## 1.1.2-r93

- Split LuCI packaging is `1.1.2-r46`.
- Preserve verified-plan ownership and session metadata when transaction rollback fails, and allow a new request with current plan CAS to retry a failed benchmark rollback after external drift is cleared. The provider candidate/snapshot ownership checks remain unchanged; failed requests retain their idempotent failure record.
- Show retry actions only for retryable failed benchmark recoveries in History and failed plans, refresh the authoritative plan revision after a failed restore, and keep ordinary failed transactions without a blind rollback action. Add real Core recovery runtime and LuCI interaction coverage.

## 1.1.2-r92

- Build grant and autonomy task IDs by interpolating the existing eight-character FNV-1a hexadecimal digest directly. Re-formatting that string with ucode `%08x` produced the constant `7fffffffffffffff`; revision/CAS authorization remained enforced, but the intended stable per-request identity was lost. Add source and real Core format regressions.

## 1.1.2-r91

- Use the projected terminal timestamp in experiment-budget history as well, completing the r90 cooldown fix: legacy terminal sessions now derive both failure ordering/accounting and the latest-terminal cooldown start from final state-file mtime.

## 1.1.2-r90

- Recover `updatedEpochMs` for historical terminal benchmark sessions from the final state-file mtime in the shared projection, so failure cooldown accounting no longer treats session creation as the terminal time. Active sessions do not receive a synthetic terminal timestamp.

## 1.1.2-r89

- Persist a newly launched or recovered benchmark task binding before running reconciliation, so the endpoint lease gate immediately sees `waiting_endpoint/baseline` or `candidate_measure` instead of rejecting the Core's own active session and leaving the task at `plan_exploration`. Persistence or reconcile failure now fails closed.

## 1.1.2-r88

- Reapply read-only permissions after asynchronous control-state refreshes and `setBusy()` restoration, and make the read-only MutationObserver relock disabled-state attribute changes. This closes a client-side regression that enabled the Benchmark start control and could affect Autopilot or settings refresh paths for read-only viewers; rpcd still rejected the corresponding writes.

## 1.1.2-r45

- Carry read-only reapplication for refreshed control state, busy-button restoration and disabled-attribute mutations, with regression coverage for Benchmark, Autopilot and settings.

## 1.1.2-r87

- Ignore a terminal benchmark session's delayed reconciliation after an explicit stop or maintenance-window defer has already detached it from the task, preventing the queued rollback callback from re-adopting stale state and overwriting `waiting_low_traffic`, paused or cancelled status. Active-session ownership mismatches still fail closed.

## 1.1.2-r44

- Carry the delayed-terminal-reconcile regression contract; no LuCI runtime behavior change.

## 1.1.2-r86

- Stop an active Core-owned autonomous experiment when the configured maintenance window ends, using the existing endpoint cancellation and transaction rollback path. Verified restoration defers the task to `waiting_low_traffic`; asynchronous local workers finalize only after verified stop; failed or stale rollback enters `intervention_required`. Manual expert benchmarks are not cancelled by this scheduler guard.

## 1.1.2-r43

- Carry the active-experiment maintenance-window regression contract; no LuCI runtime behavior change.

## 1.1.2-r85

- Make benchmark-list evidence-availability projection idempotent so the RPC response wrapper cannot clear `controlEvidenceAvailable`, `candidateEvidenceAvailable`, `beforeAvailable`, or `afterAvailable` after the shared list builder has removed the raw evidence.

## 1.1.2-r42

- Carry the idempotent benchmark-list projection regression contract; no LuCI runtime behavior change.

## 1.1.2-r84

- Apply evidence stripping inside the shared benchmark-list projection used by both `benchmark_status` and embedded diagnostics, so diagnostics no longer serializes full control/candidate telemetry after selecting the latest 50 sessions.

## 1.1.2-r41

- Carry the shared bounded-list regression contract; no LuCI runtime behavior change.

## 1.1.2-r83

- Bound the full diagnostics benchmark section through the same limited, evidence-stripped list projection as `benchmark_status`, preventing accumulated sessions from turning a liveness/resource diagnostic into a multi-megabyte serialization operation.

## 1.1.2-r40

- Carry the bounded diagnostics regression contract; no LuCI runtime behavior change.

## 1.1.2-r82

- Keep strict evaluation-path validation for every measurement class while allowing non-mutating `observe` health/passive runs to inspect either valid topology path; concrete benchmark actions remain bound to their local or forwarding semantics.

## 1.1.2-r39

- Carry the observe-path regression contract; no LuCI runtime behavior change.

## 1.1.2-r81

- Validate every benchmark evaluation path against the authoritative topology before context construction, including health-only and passive runs, so path-traversal or semantics-mismatched identifiers cannot be persisted as measurement attribution.

## 1.1.2-r38

- Carry the benchmark path-validation regression contract and current UI matrix documentation; no LuCI runtime behavior change.

## 1.1.2-r80

- Treat a legacy `failsafe=0` setting as an explicit health-guard blocker for every new guarded mutation and dependency installation; stop, rollback and restore remain available instead of leaving a cosmetic switch that appeared to disable protection without enforcing it.
- Explain the mandatory failsafe behavior in the Chinese and English settings/guard labels.

## 1.1.2-r37

- Show the enforced failsafe semantics and localized guard reason; no mutation-control ACL or stylesheet cache change is required.

## 1.1.2-r79

- Grant authenticated read-only LuCI sessions the non-mutating `luci/getFeatures` and `session/access` probes so a limited PM role does not trigger a false “session expired” modal; no network UCI or PM write permission is added.

## 1.1.2-r36

- Include the minimal LuCI feature/session-access reads in the PM ACL while retaining server-side rejection of all mutation methods for read-only users.

## 1.1.2-r78

- Treat a zero provider write status with failed rollback read-back as a failed restoration instead of allowing the transaction to be recorded as rolled back and verified.

## 1.1.2-r77

- Recognize LuCI read-only view permission, disable PM mutation controls and settings while retaining explicit refresh actions, and apply the same state to dynamically replaced task/plan cards.
- Clarify that legacy `assisted_auto` is migration preference rather than authorization in the Chinese and English README.

## 1.1.2-r35

- Add the shared read-only control state, refresh-action allowlist, settings readonly binding and `pm-readonly-v14` cache key.

## 1.1.2-r76

- Keep Overview task polling in a stable host so an authoritative task revision arriving before the view is mounted replaces the stale permission card instead of leaving contradictory next steps visible.

## 1.1.2-r34

- Fix the pre-mount Overview task-card replacement race and invalidate the plugin stylesheet/resource cache key.

## 1.1.2-r75

- Show stopped, failed, expired and intervention-required benchmark sessions with visible reason, restoration state, session and transaction identity instead of leaving only pending stage rows and collapsed raw JSON.

## 1.1.2-r33

- Add the terminal benchmark explanation and identity panel, invalidate the LuCI stylesheet cache key, and synchronize bilingual/template catalogs including the r73 dependency-preparation strings.

## 1.1.2-r74

- Allow a deferred dependency-preparation request to be retried after a competing experiment releases the global lock; deferred records mean no package command ran, while terminal install outcomes remain idempotent.

## 1.1.2-r73

- Add a separately authorized, allowlisted diagnostic-dependency preparation path with normal signed package-manager resolution, bounded detached execution, persisted idempotency, lock exclusion from A/B transactions and package/command read-back. PM/Rill upgrades and kernel/conflicting packages remain outside this path.
- Refresh Overview task state in place from the authoritative task RPC and reload only when authorization revision changes, preventing stale permission/blocker text after background progress.

## 1.1.2-r32

- Add the explicit dependency-install consent control and authorized recommended-tools action; live task revisions update the task card without a full-page polling reload.
- Invalidate the plugin stylesheet cache key for the r72 contrast correction and synchronize bilingual/template text.

## 1.1.2-r72

- Keep alert heading and body text on the active theme's alert color, fixing dark headings on green Bootstrap success surfaces without replacing theme backgrounds.

## 1.1.2-r31

- Apply the same theme-native contrast inheritance to PM status banners and inline notes.

## 1.1.2-r71

- Explain when multiple active LAN/WAN pairings prevent autonomous forwarding and point users to the obsolete pairings that must be revoked; keep the one-pair lease and signature binding unchanged.
- Include the evaluated path in task blocker messages and deduplicate identical blocker reasons; fold revoked/expired endpoint history out of the primary Overview flow.

## 1.1.2-r30

- Improve Overview task blockers with path context and deduplication, make multiple-active-pair remediation actionable, and collapse revoked/expired endpoint history.

## 1.1.2-r70

- Build the autonomous experiment-day and failure-cooldown journal summary once per inspection instead of once per candidate/path, eliminating repeated parsing of all full benchmark evidence blobs that blocked the Core event loop for tens of seconds during Overview retry/status reads; all budget, cooldown, maintenance and traffic gates remain unchanged.

## 1.1.2-r69

- Cache the complete Rill health/status probe for 15 seconds, including unavailable results, so Overview status cannot repeatedly spawn competing Runtime calls during active autonomy work; Rill diagnostics explicitly requests a fresh probe.

## 1.1.2-r29

- Request an explicit fresh Runtime status when opening Rill Intelligence while Overview benefits from the bounded Core status cache.

## 1.1.2-r68

- Keep Core/AIO release metadata aligned; Core executable payload is unchanged from r67.
- Ship the r28 LuCI overview transport fix while retaining Core r67: slow recommendations, status, transactions, task and plan reads no longer share one 20-second batched RPC that can fail every panel together.

## 1.1.2-r28

- Use independent non-batched requests for slow/critical overview reads so a recommendation timeout cannot take down the authorization/task/status panels; retain per-panel error isolation.

## 1.1.2-r67

- Add a separate per-path daily autonomous experiment budget, deduplicate path blockers in the task projection, and expose the new control and wait-state guidance in LuCI.

## 1.1.2-r27

- Show distinct device-wide and per-path budget wait states and provide the per-path experiment budget control with Chinese and English catalogs.

## 1.1.2-r66

- Include workflow run ID and attempt in the aggregated matrix verification report, fixing final evidence rejection after all 12 targets and package verification passed.

## 1.1.2-r65

- Persist the exact Core payload SHA in newly created benchmark sessions, completing the r64 evidence binding; r64 sessions lacking that field fail closed and cannot be reused for promotion.
- Require numeric workflow run/attempt identity in final aggregated evidence and validate separate Rill/CI and Build run bindings, rejecting cross-run splices while exposing the actual provenance in `final-release-evidence.json`.

## 1.1.2-r64

- Bind every controlled benchmark and Verified Plan context to the exact installed Core payload SHA-256; repeated evidence and plan revalidation fail closed across a Core upgrade instead of mixing measurements from different implementations.

## 1.1.2-r63

- Check trusted endpoint availability before autonomous experiment budget/maintenance deferrals, so a missing loopback or paired runner remains the primary actionable blocker; preserve the pre-Rill budget gate for usable endpoints.
- Keep the r62 repeated-evidence and daily/failure/traffic budget requirements, with distinct waiting states and schema-valid blocker details. LuCI split package r26 includes the corresponding task status and guidance.

## 1.1.2-r62

- Require a bound group of four consecutive same-candidate A/B attempts, one warm-up and three evaluated runs, with per-run rollback/p95/reward checks and aggregate throughput/variance gates before Verified Plan creation or revalidation at apply time.
- Enforce autonomous experiment daily budget, failure cooldown, maintenance window and live path-traffic gates in the Core launch path; manual authorized benchmarks remain separate.
- Expose the autonomous experiment budget controls in Advanced settings and validate the new evidence schema and real-ucode runtime fixtures in CI.

## 1.1.2-r61

- Declare the LuCI `ui` dependency explicitly in the shared plan card so approve/apply notifications cannot abort authoritative card replacement with `ui is not defined`; add an asynchronous interaction smoke regression for the applied/restore transition.

## 1.1.2-r60

- Do not offer manual confirmation for benchmark transactions whose Core policy forbids it; open the actual package-manager route for missing dependencies; restore legacy automation preference fields without treating them as grants; announce and focus authoritative plan-card status changes.
- Return a failed/unverified Verified Plan restore result when its original request is replayed instead of reporting idempotent success.
- Classify a Runtime `pm.noop` decision as stable `no_op` rather than an endpoint failure while retaining environment/authorization-triggered re-evaluation.
- Require an explicit expected GitHub Actions run ID and attempt for full 12-target evidence aggregation.

## 1.1.2-r59

- Replace a verified-plan card from the authoritative Core response after approve/apply/restore instead of relying on a full page reload that could leave stale actions visible; preserve the existing refresh fallback for unsuccessful or incomplete responses.

## 1.1.2-r58

- Keep candidate-gap disconnect monitoring alive during the task reconciliation window and record bounded LAN/WAN silence ages and server state. When both endpoints are stale, prefer the WAN-specific reason once the longer WAN threshold has elapsed.

## 1.1.2-r57

- Apply the 45-second WAN silence bound to pending jobs as well as ready/measuring/dispatched jobs, using the job creation time until WAN polling or readiness proves progress. A WAN disappearance before dispatch can no longer surface only as a later LAN timeout.

## 1.1.2-r56

- Detect LAN endpoint loss in the gap after control evidence is consumed and before the candidate lease is issued; previously that window waited for the full confirm timeout instead of the 20-second paired-endpoint silence bound.
- Reload the transaction journal after failure-path rollback so verified restoration cannot be misreported as `intervention-required`.

## 1.1.2-r55

- Fix two ucode declaration-order runtime defects found by booted fault injection: provider apply-failure catalog invalidation and paired-endpoint cryptographic helpers could call functions that were not initialized yet.
- Add a whole-Core forward-function-call audit with positive/negative fixtures; wire it into host syntax validation so `ucode -c`-only misses fail before packaging.

## 1.1.2-r54

- Reconnect an orphaned benchmark session to its durable transaction by session/decision ownership when a Core restart lands before `session.transactionId` is persisted.
- Make Rill no-outcome finalization monotonic: duplicate recovery cannot replace verified restoration with `intervention-required`, silently clear an intervention, or downgrade an in-flight outcome state.

## 1.1.2-r53

- Abandon `reserved` Rill decisions after any Core process restart, including the same OpenWrt boot, because mutation has not started and the old in-memory owner cannot resume.
- Keep `executing`/uncertain mutation recovery fail-closed; this does not automatically clear intervention-required journals.

## 1.1.2-r52

- Move provider failure-runtime state ahead of its first possible ucode execution to fix an undeclared-variable crash loop found by the r51 booted-package smoke test.
- Add a source-order regression assertion; host syntax alone remains insufficient for ucode declaration-order behavior.

## 1.1.2-r51

- Isolate a provider resource for the remainder of the current Core runtime after a rejected apply, invalidating the benchmark/Rill catalog so the same unsupported device is not selected repeatedly.
- Keep the failure non-persistent across Core restart: a later restart may probe once, while stale environment and transaction ownership checks remain enforced.

## 1.1.2-r50

- Reconcile an intervention-required Rill execution only after a later exact transaction rollback read-back, and only when outcome transport is provably unsent; unknown peer delivery remains blocked for intervention.
- Make repeated verified rollback requests idempotent for reconciliation without rewriting provider state or treating a stale transaction as newly applied.

## 1.1.2-r49

- Make benchmark restoration idempotent after rejected or partial provider applies: verify the exact snapshot before rewriting it, while preserving stale-state refusal and final read-back failure semantics.
- Treat an unchanged failed apply as restored only when the live value independently matches the snapshot; unsupported or drifted devices remain explicitly failed instead of reporting a false rollback success.

## 1.1.2-r48

- Detect silent paired LAN/WAN agents during autonomous forwarding experiments and fail closed through the existing session/transaction rollback path instead of waiting only for confirm timeout.
- Revoke paired rendezvous state immediately when an autonomous session is stopped or cancelled, while preserving exact transaction read-back and lock release.

## 1.1.2-r47

- Exclude transient WAN discovery labels from resolved route identity so an empty netifd cache during Core restart cannot look like a forwarding-path change.
- Give Verified Plan monitoring a bounded 30-second topology-provider warmup for missing interface/device evidence; lease, authorization, transaction, ownership and health checks remain active, and persistent drift still rolls back.
- Report the exact mismatching plan context fields when environment revalidation rejects a plan.

## 1.1.2-r46

- Read Rill state sizes with base BusyBox `wc -c` in the resource-soak helper when the target lacks `stat`; unavailable sizes still fail closed.
- Sample idle soak liveness through bounded `resources` RPC instead of repeatedly rebuilding full diagnostics; keep diagnostics at both endpoints and preserve all CPU/RSS/write/runtime gates.

## 1.1.2-r45

- Show readable kernel/UCI targets and localized rollback conditions in Verified Plan review cards while retaining raw identifiers in technical details.

## 1.1.2-r44

- Show actionable Verified Plans on the Overview and share the same review card with Optimization, including exact before/after values, path, reward, p95 evidence, risk and rollback conditions.
- Add an explicit apply action for an already-approved plan and expose bounded plan review metadata through the status projection.

## 1.1.2-r43

- Parse canonical decimal-string throughput and latency evidence in reward and Verified Plan gates, fixing validated forwarding measurements being reported as missing throughput.
- Skip expired WAN rendezvous jobs so one stale lease cannot block a newer valid server job.

## 1.1.2-r42

- Flush the endpoint CGI response through normal ucode teardown and bound signed evidence to the normalized measurement fields with stable numeric types.

## 1.1.2-r41

- Canonicalize endpoint agent/evidence signatures and add signed LAN/WAN polling, one-shot WAN listener arming, lease recovery and bounded job re-dispatch for autonomous forwarding A/B.

## 1.1.2-r40

- Fix the paired endpoint CGI request-length variable shadowing the ucode length builtin.

## 1.1.2-r39

- Add signed Companion polling for paired LAN-client/WAN-server autonomous forwarding measurements while retaining one-use leases, dual endpoint signatures, frozen route/context binding and Core-owned transaction rollback.
- Add the restricted endpoint CGI transport and include it in exact Core/AIO package payload verification.
- Bound benchmark session list responses and restore interrupted benchmark transactions immediately after a Core restart.

## 1.1.2-r38

- Fix Verified Plan monitor execution under OpenWrt ucode and use native array append semantics.
- Complete Smart Autopilot's scoped controlled-experiment and Verified Plan approve/apply flow with revoke-race protection.
- Let users select an exact supported benchmark action/provider grant; keep forwarding-test permission separate and off by default.
- Keep dirty-source target-matrix aggregation candidate-only and explicitly ineligible for Stable release.

## 1.1.2-r37

- Pass the frozen provider state into verified-plan environment validation so eligible positive A/B evidence can create a plan when the live provider still matches the rolled-back snapshot.

## 1.1.2-r36

- Align the optional loopback endpoint package to the canonical Companion client, including current endpoint pairing proof support; bump the optional endpoint package to r4. The endpoint remains local-only and does not provide LAN-to-WAN forwarding acceptance.
- Show a clear localized explanation when benchmark evidence fails the verified-plan promotion gates.

## 1.1.2-r35

- Fix Core benchmark endpoint callback dispatch so autonomous local endpoint measurements can complete.
- Fix loopback endpoint worker lookup of the OpenWrt ubus executable and bound result submission timeouts.

## 1.1.2-r34

- Add explicit endpoint identity pairing for LAN clients and WAN servers, with short-lived one-use tickets, Ed25519 proof verification, fingerprint confirmation and revoke controls.
- Keep pairing separate from test authorization; endpoint identity registration alone never enables forwarding benchmarks.
- Fix component status loading so Settings waits for both manager and Rill RPC results.
- Require OpenSSL utilities for Core-owned endpoint proof verification.

## 1.1.2-r33

- Fix the installed Settings view module constructor so LuCI loads the component manager on OpenWrt 25.12.
- Keep background task summaries localized in LuCI instead of displaying raw English Core messages in Chinese sessions.
- Increment package releases for the current-source runtime-fix candidate; this is not a Stable or v2.0 release.

## 1.1.2-r32

- Retry the bounded startup package-readiness check while the package manager commits installed state, so a fresh install can recover without waiting for the periodic autonomy cycle.

## 1.1.2-r31

- Guard autonomous benchmark path selection against malformed or missing evaluation paths so the Core reports a safe endpoint blocker instead of restarting.

## 1.1.2-r30

- Keep Core responsive when netifd interface or device snapshots are slow by refreshing them asynchronously and serving the last bounded snapshot.
- Show the installed Rill handshake version when package metadata parsing fails, and explain when the signed Runtime feed is not configured.

## 1.1.2-r29

- Render the shipped Smart Approval and Smart Autopilot modes with their translated names in Overview.

## 1.1.2-r28

- Skip the retrying `logread` probe when OpenWrt has no `log` ubus service, keeping health and Overview status responsive on minimal systems.
- Explain missing temporary experiment and active network test grants directly in the benchmark UI.

## 1.1.2-r27

- Bind Core-to-Rill qualification to the current task, benchmark session, and authorization revision; reject stale goal/context evidence before accepting outcomes and hide advisories invalidated by selector-mode drift.
- Synchronize Core and all-in-one package releases at r27, and increment the changed split LuCI payload to r10 so package managers install the updated files.

## 1.1.2-r26

- Re-evaluate no-op tasks as capabilities and workloads change; scope missing optional tools to candidate preparation.
- Align autonomy blocker payloads with the shipped task schema.
- Use deterministic NO_OP when Rill lacks a validated recommendation, except for the explicitly defined Hyper-V ring repair.

## 1.1.2-r25

- Keep intervention-required autonomy tasks locked until an explicit retry or recovery action.

## 1.1.2-r24

- Re-probe waiting/blocked autonomy tasks on the bounded worker interval and keep revisions stable when no material state changes.
- Prioritize task and verified-plan recovery in Optimize; place legacy direct actions under Expert tools.

## 1.1.2-r23

- Put the Core task and verified plans first on Smart optimization; keep legacy direct actions and Rill advisories under Expert tools.
- Show transaction confirmation state accurately and refresh the page after direct action updates.
- Keep task and plan status visible when recommendation loading fails.
- Validate r22 on an isolated real LAN-to-WAN forwarding path; the negative result was not promoted to a policy.

## 1.1.2-r22

- Roll back an applied benchmark transaction when candidate Companion evidence is rejected, and report intervention-required when rollback cannot be verified.
- Use the same local iperf3 port for control and candidate legs so the real A/B methodology remains identical.

## 1.1.2-r21

- Use ucode's `int()` conversion when validating non-negative Companion byte budgets; the invalid `Math.floor` reference caused runtime failure on control evidence.
- Verify the exact installed APK package version with `apk list --installed` in the isolated OpenWrt runtime gate.

## 1.1.2-r20

- Cap Companion TCP benchmark traffic at 10 Mbps by default and 20 Mbps maximum across all parallel streams.
- Include aggregate and per-stream rate limits in endpoint evidence and the Core measurement fingerprint so mismatched A/B legs are rejected.

## 1.1.2-r19

- Include endpoint-backed service-scope benchmark candidates in the autonomy task planner even when the host has no tunable physical NIC target; report the correct permission or endpoint wait state without observing or applying a policy.

## 1.1.2-r18

- Limit new Smart Approval grants to 30 minutes and state the expiry in the Overview UI. Keep the separate Smart Autopilot grant at its documented 30-day maximum.
- Reject longer Smart Approval durations in Core so direct RPC calls cannot bypass the shorter UI default.

## 1.1.2-r17

- Synchronize the Core and all-in-one package release at r17.
- Grant the PM LuCI page read-only access to the `luci` UCI package required by LuCI's updated session access check; keep all PM configuration write access unchanged.

## 1.1.2-r16

- Restart the Core daemon after package installation and upgrade so the running service immediately loads the installed version.
- Keep the health and passive benchmark session recovery fix from r15.

## 1.1.2-r15

- Recover the latest saved health-only and passive benchmark sessions after reload, including across device restarts, by persisting epoch and monotonic creation timestamps and deriving display order for older saved sessions without rewriting them.
- Describe timestamp fields in the benchmark-session schema and example while keeping older saved sessions valid.

## 1.1.2-r14

- Restore the saved benchmark session after page reload or return, with a Core-backed refresh action.
- Add a cancel action that routes through Core and verifies the session's rollback result.
- Keep health-only and passive measurements available when the device has no active benchmark candidate.

## 1.1.2-r13

- Keep the four primary LuCI destinations while restoring bookmark-compatible aliases for the four nested expert routes.
- Keep aliases out of visible navigation and direct legacy URLs to the matching expert views.

## 1.1.2-r12

- Reshape the LuCI menu into four primary destinations and nest benchmark, capability, Rill, and advanced views under Optimize → Expert tools.
- Keep all expert views and their RPCs available while reducing first-level navigation.

## 1.1.2-r11

- Add a render-level regression for Verified Plan approval CAS revision handoff and distinct idempotency keys.
- Rebuild and re-verify the signed official APKs against the updated source identity.

## 1.1.2-r10

- Add a LuCI path to prepare a Verified Plan from completed controlled A/B evidence, review and explicitly approve it, reject it, and restore an active plan.
- Implement Core-owned transactional plan application, read-back and health verification, a bounded runtime lease, user restore, and periodic drift/health monitoring. Real positive-promotion and apply qualification remains open.

## 1.1.2-r8

- Keep integration fingerprints stable when benchmark-masked UCI options move from absent to present, while preserving detection of all other config changes.
- Record real r7 proof that this masked-row absence caused the remaining fastpath context rollback.

## 1.1.2-r7

- Include exact per-field context drift diagnostics in safely rolled back benchmark failures.

## 1.1.2-r6

- Normalize only the dynamic firewall fastpath capability availability in the benchmark context hash, while preserving exact nftables drift validation.
- Record the r5 real device rollback caused by the candidate's own UCI value changing that capability from unknown to available.

## 1.1.2-r5

- Accept the exact firewall4 fastpath rule when nftables emits its protocol match before the flow add expression.
- Record a real candidate rollback caused by the previous expression-order mismatch and verify the repaired OpenWrt 25.12.6 runtime.

## 1.1.2-r4

- Recognize the exact OpenWrt firewall4 flow-offload rule structure during fastpath A/B attribution; unrelated or modified nftables rules still fail closed.
- Keep the unified package version, README and installed LuCI footer aligned at `1.1.2-r4`.

## 1.1.2-r3

- Fix controlled fastpath attribution so the control leg must match the frozen nftables baseline and only the candidate leg accepts the expected flowtable/rule delta.
- Add real ICMP median/P95 endpoint measurements for balanced and latency goals, and bind the probe/sample methodology across both experiment legs.
- Keep the unified package version, README and installed LuCI footer aligned at `1.1.2-r3`.

## 1.1.2-r2

- Make package removal tolerate valid whitespace in ubus JSON responses, retry cleanup if APK has stopped the service, and report cleanup failure when the daemon cannot restore its owned runtime state.
- Keep the package release, README package information, and the installed LuCI footer aligned at `1.1.2-r2`; document the actual Services menu location.

## 1.1.2-r1

- Clarify the complete Core/LuCI dependency list and optional profile tools, and make the target gate compatible with BusyBox sleep.
- Simplify LuCI copy and refresh the English and Simplified Chinese catalogs.
- Align Core's reported version and package metadata with the 1.1.2 source candidate.

## 1.1.1-r1

- Distinguish missing recommended tools from incomplete setup, show missing commands, and allow retrying recommendation requests.

## Unreleased — unified feed and shared Runtime (package release 1.1.0-r2)

- "Check for updates" now announces `Package index refreshed` instead of reusing `Package updated`. The action only refreshes the trusted feed index; it does not install or upgrade a package, so the notice now names the outcome it actually produced. English and Simplified Chinese catalogs carry the new wording, and the static contract distinguishes a refresh from a real package update.

- Package actions no longer leave a stale "update available" verdict on the page. Installing, repairing or updating now rewrites the stored last-check record from the manager status read after the action; if that status cannot be read, the old claim is dropped. Page load also reconciles a stored "update available" against the current manager status. Slow `opkg`/`apk` work no longer turns into a false "Package operation failed: XHR request timed out": package RPCs get a 120-second client deadline and a timeout is verified by polling manager state before the buttons unlock.
- Smart decision no longer queries the Rill Runtime twice. `recommendations` already reads `rill_status()` for the page payload and then handed `select_smart_action` to a second full Runtime round trip, so opening Smart Optimization paid the external subprocess twice for the same answer; the selector now takes the already-computed status as an optional fourth argument (defaulting to a fresh read for every other caller), and the verdict, confidence, block reasons and ranking are unchanged.

- 中文口径把 `Rill Runtime` 的译法由「运行时」改为「运行环境」。`运行时`在中文里首先读作「正在运行的时候」，放在「Rill 运行时状态」「运行时通道」这类词组里会被当成时间状语，而它其实是一个要安装、要修复、要更新版本的外部软件包；「运行环境」读起来是一个东西。Cloudflare IP 对同一个共享组件采用同一译法，`docs/I18N_TERMINOLOGY.md` 同步改口径，「运行时间」「运行时租约」这类真正的时间/运行期含义不受影响。

- Performance Manager moves from `Network` to `Services`. LuCI menus are fixed top-level buckets and `Network` is read as native networking (interfaces, firewall, DHCP, SQM), so a management app sitting there looked like part of the stock network panel and was the only one of the four repos outside `Services`. The menu keys are now `admin/services/performance-manager/*`; view paths, ACL id, and page contents are unchanged, so only old bookmarks and URLs in saved evidence go stale. Operators upgrading in place keep a working install — the menu entry just appears under `Services` after the LuCI cache refresh.

- The Runtime card separates what it knows from what it offers. Facts are one block of native `cbi-value` rows — release, architecture, Runtime package, version, channel, compatibility, and when the feed was last checked with what it answered — and each action below is its own row with a title that names what it acts on: `Package index`, `Rill Runtime`, `Performance Manager`. A bare button bar left "Check for updates" ambiguous, because nothing on the page said it refreshes the feed index instead of upgrading something; every row now carries a one-line description of what it does and what it will not touch. The row title names the object and never repeats the button label, which is why the three Runtime actions share one title. This is the shape the Cloudflare IP Runtime block already has.
- "Check for updates" keeps its answer on screen. The page still reloads, but the verdict survives the reload as the `Last update check` row (`Up to date` / `Update available` plus the time), or "not checked in this session" before the first run. Install, repair, and update still announce themselves with a notification, and their effect is visible in the card afterwards.
- `run_key()` is declared before `run()`. ucode has no function hoisting and, worse, a body that names a function declared later in the file binds a global that is never created: `run()` referenced a `run_key()` that sits forty lines below it, so the daemon died at startup with `Reference error: access to undeclared variable run_key` and procd turned it into a crash loop — the ubus object disappeared and the LuCI pages stayed blank. The command-failure dedupe itself is unchanged.

- History rows are bounded on both sides. Three 833 KiB `benchmark.observed` rows were enough to kill Core inside the startup compaction pass, which procd turned into a crash loop: `diagnostics` and `history` hung and then the ubus object disappeared. Writers now replace an over-large row with a scalar summary plus a `truncated` marker, and the reader skips any legacy row above 64 KiB instead of handing it to the JSON parser.
- The command failure report is keyed by the exact command instead of `argv[0]`: a successful `ethtool -k` used to clear the failure streak of `ethtool -g`, so the same stderr came back on every telemetry tick.
- Package-manager failures now surface the shared manager's error code: its twenty codes (`feed-refresh-failed`, `package-manager-busy`, legacy Preview migration, feed trust key, and so on) are translated, and the manager's own sentence stays visible as the detail line instead of collapsing into "unknown error".
- The Rill page no longer renders a literal `null` under the package-management actions: LuCI stringifies a `null` member of a children array, so empty conditional blocks are filtered out (the Overview path card had the same latent leak).
- The Rill page no longer turns a failed `rill-runtime-manager` version parse into a package conflict: when the shared manager reports the Runtime as incompatible while the Runtime answers PM's own version handshake, the handshake verdict wins, so a healthy install keeps its Runtime update/repair actions instead of showing "an incompatible Rill Runtime is installed". Legacy Preview and unknown ownership stay real conflicts, and an unparsed manager version is no longer printed into the details table.
- Keep `luci-app-performance-manager-all` as the single user-facing PM package; it depends on the shared `rill-runtime-preview` and `rill-runtime-manager` packages.
- Add guarded Runtime status, install, repair, and update actions to the Rill page. Runtime repair is exposed only when the manager confirms a safe same-version recovery.
- Align portable/hardware package-composition and full-upgrade validation with the supported OpenWrt 25.12.6 APK target.
- Package build, signed feed publication, clean install, and device upgrade qualification remain pending; this entry does not claim a release.
- Sub-command stderr is captured per call instead of being inherited by the daemon: procd mirrors the daemon's stderr into syslog, so a failing `ethtool`/`iw` probe used to dump its raw output every telemetry tick. The result now carries the bounded stderr, and each failure streak is reported once as a single clamped line (`...` is ASCII: OpenWrt has no UTF-8 locale). The same applies to the external Runtime call.

## 1.0.6 — i18n catalog in the main package and shared UI rhythm (2026-11-13)

- Ships the zh-cn catalog from the main package, fails the build when po2lmo is missing, and strips msgid padding so `_()` matches after trimws.
- Buttons follow the theme spacing scale; tables share one first-column rule (`min-width: 9rem`, left-aligned); the footer is a `div` without `border-top`, so the bootstrap bare `footer` rule cannot draw a line again.

## 1.0.5 — Unified version footer and native page contracts (2026-11-13)

- Restores the shared `.ys-tool-footer` version bar (same markup/CSS as the other three plugins; project name, repo link and version are per-repo) and hides its title/text labels below 600px.
- Moves tables back to the native `.tr/.th/.td` + `data-title` contract so narrow screens stack inside the theme, and adds a load-failure fallback instead of blank pages.

## 1.0.4 — True architecture-specific All-in-One release closure (2026-09-04)

- Builds one full architecture-specific APK containing Core, LuCI, Simplified Chinese, Rill glue and the exact qualified Rill Runtime.
- Keeps split packages for developer and CI validation while preventing split/full mixed ownership.
- Reduces public release assets to three architecture APKs plus `SHA256SUMS.txt`; build evidence remains in Actions artifacts.

## 1.0.3 — Rill 1.5.3 release identity repair (2026-08-27)

- Rebuilds the PM-owned adapter and package set as `1.0.3` from one final main commit.
- Publishes the x86_64 target-specific adapter APK together with the all-in-one APK and a consistent Rill 1.5.3 consumption manifest.
- Keeps the immutable v1.0.2 release unchanged; its mixed historical Rill identity is not reused.

## 1.0.2 — RillML 1.5.3 and public adapter APK (2026-08-27)

- Updates the PM-owned adapter and exact crates.io dependency to `rill-ml = 1.5.3`; the retained upstream v1.5.1 adapter remains historical-only.
- Publishes the target-specific `performance-manager-rill-adapter` APK alongside the arch-independent all-in-one APK, with same-commit SDK metadata and checksum verification.
- Keeps the all-in-one/split installation boundary explicit and preserves the advisory-only `pm-rill-shadow` v1 contract.

## 1.0.1 — PM-owned Rill adapter migration (2026-08-25)

- Moves the consumer-specific `pm-rill-shadow` v1 adapter into `integrations/performance-manager-rill-adapter/`, preserving the immutable v1.5.1 source behavior and MIT attribution.
- Pins exact crates.io `rill-ml = 1.5.1`, commits `Cargo.lock`, builds `performance-manager-rill-adapter` as a target-specific OpenWrt package, and removes the active dependency on the RillML PM adapter Release artifact.
- Keeps `/etc/performance-manager/rill/adapter-state.json` schema 1 compatible with PM v1.0.0 adapter state and fails closed on corrupt or incompatible state instead of silently resetting it.
- Publishes PM v1.0.1 metadata and a machine-readable ownership handoff; real x86_64 OpenWrt roundtrip, sysupgrade, Actions and public Release status remain evidence gates.

## 1.0.0 — Final Stable candidate (2026-08-22)

- Defines the portable-docker release profile for hosted Actions plus Docker verification when hardware testbeds are unavailable; hardware coverage remains explicitly NOT_EVALUATED.
- Closes fail-closed Stable evidence semantics for resource metrics, firmware sysupgrade proof, lifecycle phase facts, action-specific mutation/A/B evidence, and cross-boot journal retention.
- Keeps publication gated by one exact Final SHA and the real same-commit CI, official SDK, target matrix, and 24-hour soak aggregate.

## 1.0.0-rc.14 — Final Stable evidence closure (2026-08-22)

- Share one exact artifact resolver across controller, prerelease, Stable assembly and APK staging; identical all-in-one copies pass and conflicting identities fail closed.
- Separate build inventory from installed identity; non-core Stable targets require all-in-one only, while Core-only requires Core only.
- Make `rawFacts` the sole transport input, derive A/B/sysupgrade semantics from nested facts, add controller→validator→aggregate E2E coverage, and bound retired execution journals.

## 1.0.0-rc.13 — Stable evidence evaluator hardening (2026-08-22)

- Terminalize post-mutation journal failures and invalid benchmark candidate exits.
- Derive every Stable testbed subcheck from raw transport observations and reject forged verdict maps.

## 1.0.0-rc.12 — All-in-one release candidate (2026-08-22)

- Keep the official OpenWrt SDK build compiling and verifying every split package plus the physical `luci-app-performance-manager-all` package.
- Promote `luci-app-performance-manager-all` to the sole public install asset for prerelease and Stable release downloads; this is a release convenience rule, not a build restriction.
- Fix the controlled benchmark success path so rollback remains eligible for the validated Rill Outcome.

## 1.0.0-rc.11 — Stable closure candidate (2026-08-22)

- Terminalize every post-mutation Rill execution failure without fabricating feedback; unresolved restore state is durable `intervention-required` and blocks further Rill actuation.
- Persist a crash-consistent terminal proof before arming an Outcome, so router reboot recovery does not depend on `/tmp` owner journals.
- Make Stable testbed transport raw-facts-only, require the all-in-one APK as the primary non-core artifact, and bind Actions/run evidence to immutable identities.

## 1.0.0-rc.10 — Verified all-in-one OpenWrt APK (2026-08-20)

- Adds `luci-app-performance-manager-all`, a physical single APK containing Core, LuCI, rpcd ACL/menu, configuration, profiles/schemas, compiled Simplified Chinese translation and repository-owned Rill integration glue.
- Keeps the existing split packages for advanced deployments while declaring conflicts to prevent duplicate ownership of installed paths; it deliberately avoids cross-package `PROVIDES` aliases under OpenWrt APK semantics.
- Extends the official OpenWrt 25.12 SDK workflow, exact APK verifier and build metadata to require the all-in-one artifact and byte-compare every repository-owned installed file against source.
- Keeps the upstream Rill runtime external and fail-closed; the bundle includes no Rill source, Rust toolchain or native binary.
- Moves GitHub Actions to current stable major tags and retains digest-bound SDK/feed caches.
- Remains a prerelease; full target, hypervisor, sysupgrade and soak evidence is still required for Stable.

## 1.0.0-rc.9 — Exact Rill Outcome + semantic Stable evidence (2026-08-20)

- Reserves each exact Rill decision to one transaction or benchmark owner before mutation and blocks duplicate execution.
- Persists immutable execution/Outcome intent under `/etc/performance-manager/rill-executions`, recovering delivery across Core restart and router reboot without replaying mutation.
- Distinguishes connect/send/full-send/response states and reconciles `duplicateFeedback` only for the exact durable owner and fingerprint.
- Runs bounded Outcome retry independently from telemetry and never performs periodic Observe.
- Replaces top-level external `PASS` envelopes with versioned gate-specific schemas, semantic subchecks, contradiction tests, and build/APK/installed-payload cross-checks.
- Verifies Action run conclusion, head SHA, and workflow identity before artifact download; Stable controller verdict logic is checked into `tools/stable-testbed`.
- Remains a release candidate; real self-hosted target matrix and 24-hour soak evidence are still required for Stable.

## 1.0.0-rc.8 — Exact Rill decision lifecycle + Stable evidence closure (2026-08-20)

- binds every Rill-assisted execution to the exact `decisionId`/action/context/goal/generation and freezes it into the production transaction or benchmark journal;
- validates every adapter response envelope and payload fail-closed, keeps retryable Outcome bindings, and reconciles `duplicateFeedback` only after a recorded same-attempt response loss;
- removes telemetry-driven Observe/persistence amplification, keeps unexecuted advisories in runtime memory, and exposes audited logical persistence counters;
- extends the real production Core↔exact-adapter gate through Observe, decision freeze, Core/adapter restart, controlled A/B, exact rollback, and accepted Outcome;
- replaces source-report promotion with non-promotable source/static verdicts and a same-commit Stable aggregator covering SDK/APK, targets, hypervisors, A/B, sysupgrade, lifecycle, and 24-hour Rill-present soak;
- replaces the unsupported socket inode-mode assertion with the implemented `0750` directory/dedicated-service-user access-control boundary.

## 1.0.0-rc.7 — Rill v1.2.0 real wire contract + decision ledger + evidence false-PASS closure (2026-08-19)

- **Request schema rewritten to the real adapter contract.** `contracts/rill-ipc.schema.json` replaces the old root-level `allOf`/permissive shape with per-operation `oneOf` branches (`$defs/statusRequest|observeRequest|outcomeRequest`), each with `additionalProperties:false` mirroring upstream's `deny_unknown_fields`: extra fields are now **rejected**, not ignored. `observeRequest` gains `goal` in `required` and changes `integrations` to a bounded `array` of `{id,present}` objects; `outcomeRequest` is reduced to the exact upstream-accepted field set (`decisionId/contextKey/actionId/sessionId/goal/modelGeneration/validated/reward`), removing the previously sent topology/measurement/device/context fields. Package schema copy (`usr/share/performance-manager/schemas/`) is kept in sync.
- **New response contract.** `contracts/rill-ipc-response.schema.json` validates `statusResponse` (`rillVersion`+`adapterVersion`), `observeResponse` (`decisionId`+`recommendation`), `outcomeResponse` (`accepted`) and `errorResponse`, plus the shared `contract`/`protocolVersion`/`requestId` echo/`ok` envelope. `rill_contract_check.py` and `test_contracts.py`/`test_rill_context.py` now read constants and per-op required fields from `$defs` (oneOf) instead of the removed root `properties`/`allOf`.
- **Core observe builds and parses the real protocol.** `rill_integrations_payload()` converts the internal `integration_state()` map to a deterministic bounded array; `rill_observe()` sends `goal` and validates the success response (contract, protocolVersion==1, requestId echo, `ok==true`, valid hex `decisionId`, `recommendation.actionId` ∈ `availableActions`, `advisory==true`, finite confidence). An error response can no longer pass as a successful observe.
- **Decision ledger binding.** On a successful observe Core persists a bounded, TTL-limited binding (schemaVersion, `decisionId`/`actionId`/`contextKey`/`goal`/`modelGeneration` frozen from the observe, monotonic timestamp, cleanup/prune, persisted under `/etc/performance-manager/rill`). The fabricated `pm-managed-apply` decisionId is gone: no real Rill decision ⇒ no Rill outcome.
- **Advisory only from observe, drift/TTL invalidated.** `learnedAdvisory` now comes solely from a successful observe (`rill_advisory_update`), never from `status` (real status carries no recommendations). `rill_advisory_get()` invalidates on topology-generation / route-identity / integration-fingerprint / goal drift, action disappearance, or TTL expiry.
- **Outcome rewrite with hard gates.** `rill_report_outcome()` consumes the live binding and sends only the frozen decision's exact field set; it skips (`rill.outcome.skipped`) when there is no bound decision, mismatched action, or stale/generation-mismatched binding, and validates the adapter's real `accepted` (no longer the fabricated `acknowledged`). Duplicate outcomes are prevented by one-shot binding consumption. Benchmark sessions keep the bound `rillDecisionId`/`rillActionId`/`rillContextKey`/`rillGoal`/`rillModelGeneration`; ordinary apply/rollback without a real Rill decision no longer emits outcomes.
- **Status reads real wire fields.** `rill_status()` drops `releaseVersion` as a wire claim, validates `ok`/requestId echo/contract/protocol/required capabilities/modelHealth, and reports `releaseVersion` from pinned dependency/provenance metadata only, alongside `adapterVersion`/`protocolVersion`.
- **Real adapter runtime test rewritten (false positives removed).** `scripts/rill_adapter_runtime.py` drives the exact released v1.2.0 adapter with real `status`/`observe`→real `decisionId`→`outcome` roundtrips and a 15-case negative suite (wrong contract, protocol 2, missing `goal`, `integrations` object, outcome unknown field, unknown decision, action/context/generation mismatch, `validated=false`, duplicate outcome, oversized/malformed/timeout/peer-close fail-closed). Any runtime BLOCKED now fails the release-critical job (non-zero exit).
- **Evidence false-PASS paths closed.** `build_evidence.py` adopts `combine_required` (`ANY FAIL→FAIL`, `ALL PASS→PASS`, else `BLOCKED`) across provenance/runtime/functional/Core-integration/rc verdicts; CI jobs emit separate per-job evidence (`rill-provenance.json`, `rill-runtime.json`, `rill-core-integration.json`) and the new `aggregate_final_evidence.py` combines only same-commit evidence into `final-release-evidence.json`; the consumed-release manifest is generated by one shared script (`generate_rill_consumed_manifest.py`), and `verify_rill_release.py` is contract-driven from `contracts/rill-dependency.json` (single source of truth for repository/tag/commit/index/adapter metadata).
- **Security/correctness hardening.** `shell_quote` removes `|` from the unquoted-safe character set (no pipe/command-injection); Core `rill_binary_path()` now rejects non-absolute or non-present explicit binaries (`binary-invalid`, no silent fallback); `RILL_MODEL.md` corrects the false `SO_PEERCRED` claim to the actual PM-created socket-directory ownership/permission model. Unit tests were upgraded from token `assertIn` checks to behavior tests of the real builder/parser/binding/combiner paths, with `tests/fixtures/` based on pinned v1.2.0 response semantics.

## 1.0.0-rc.6 — Rill v1.2.0 Stable real integration + provenance/runtime/roundtrip closure (2026-08-18)

- **Rill dependency moves rc.1 candidate → v1.2.0 Stable.** `contracts/rill-dependency.json` upgrades to schema `3` and pins the immutable Stable release `v1.2.0` (tag `v1.2.0` → commit `dc96fdb3bf55eacdd1c093f1be08d1c9daed4400`) with its Ed25519-signed `stable` release index (schema v3, publisher `rillml-examples-2026-001`) and the exact `x86_64-musl` `pm-adapter` artifact (never `latest`/`main`/`candidate-index`). Version semantics are kept distinct and unambiguous: **release bundle `1.2.0` ≠ adapter crate/binary `0.15.0` ≠ pm-rill-shadow protocol `v1`**. The old ambiguous `minimumRillVersion` is replaced by `minimumReleaseVersion` + `minimumAdapterVersion` (legacy alias explicitly marked deprecated).
- **Authoritative release verifier.** New `scripts/verify_rill_release.py` resolves the `v1.2.0` tag to its commit, checks the release is stable/non-draft, downloads and verifies the Ed25519 signature on the `stable`-index (schema 3, channel `stable`), selects the unique `pm-adapter`/`linux`/`x86_64`/`musl`/protocol-1 artifact, and verifies actual size+SHA256 against the signed index (`docs/rill-provenance.json`, `docs/rill-integration-evidence.json`). Provenance/schema/channel have dedicated negative tests (unknown schemaVersion or `candidate` channel fail-closed).
- **Static contract no longer over-claims.** `scripts/rill_contract_check.py` is scoped to the PM-side static dependency/protocol contract only; it never emits a `functionalIntegration=PASS`. Real upstream/runtime/roundtrip status comes solely from the verifier + integration tests.
- **Real adapter execution + protocol roundtrip.** `pm-rill-provenance` verifies the pin and uploads the exact verified adapter; `pm-rill-runtime` bootstraps the official 25.12.5 x86/64 musl rootfs, executes the released adapter (`--version` → `0.15.0`, never `1.2.0`), and drives real `status`/`observe`/`outcome` roundtrips plus fail-closed negatives over the UDS; `pm-core-rill-roundtrip` installs the raw shipped Core + the verified adapter and asserts `ubus call performance-manager rill_status` actually negotiates the real adapter (state, release `1.2.0`, adapter `0.15.0`, protocol `1`, binary `/usr/bin/rill-pm-adapter`).
- **Core/init binary resolver unified (fail-closed).** `rill_binary_path()` (Core) and `resolve_binary()` (init) implement the same contract: explicit `shadow.binary` must be absolute + executable with **no silent fallback**; an empty value probes `/usr/bin/rill-pm-adapter` then `/usr/sbin/rill-pm-adapter` and otherwise reports not-provisioned. Resolver matrix (default present/missing, custom present/missing) is fixed by tests.
- **Honest Rill status semantics.** `rill_status()` distinguishes `disabled`/`not-provisioned`/`binary-invalid`/`starting`/`socket-unavailable`/`protocol-incompatible`/`capability-incompatible`/`available` and reports release/adapter/protocol/binary (configured+effective+source) without over-strong "has binary ⇒ available" inference.
- **`build_evidence.py` / `final_audit.py` consume real evidence.** They read `docs/rill-integration-evidence.json` and only grant Rill provenance PASS when tag identity + Ed25519 index signature + artifact integrity are all PASS, and functional integration additionally requires adapter runtime + PM Core roundtrip PASS; a hand-written SHA alone is never accepted. CI jobs are pinned to commit SHA and the old "no upstream release provisioned" comments are removed.

# Changelog

## 1.0.0-rc.5 — single-repo remediation + real Core runtime harness (2026-08-16)

- **Real Core ucode runtime harness (Layer 2).** `tools/docker-validate/harness` now executes the *actual* `performance-manager.uc` (after the same ucode-hoist the service uses) on a real OpenWrt 25.12.5 ucode, with the data-provider seam (conn/run/read/interface_dump/device_dump) re-seated to runtime-shaped fixtures. It asserts (not substring): Multi-WAN/PBR discovery from route/rule evidence (custom `isp-b`/`fiber`), underlay resolution (PPPoE→VLAN→NIC), path-specific workload class (global WireGuard does not leak into a plain WAN), nft candidate-only fingerprint masking, measurement-methodology mismatch, Conservative auto-tick gating, and Rill fail-closed on an unavailable socket. Wired into `openwrt-ucode` CI as the blocking behavioral regression.
- **`run()` portability fix.** Replaced the argv-ARRAY form (which `fs.popen` rejects on the supported OpenWrt ucode runtime, silently failing every command) with a shell-joined string where each argument is POSIX-quoted via `shell_quote()`. The secure-execution regression test was updated to assert this safe shell-quoting instead of the broken array form.
- **`rill_send()` framing fix.** Proper newline framing, partial-read/oversized/timeout/peer-closed handling (`rill_recv_frame`), validated by the Rill fail-closed harness section against a real socket.
- **WAN candidates from evidence, not naming.** `wan_candidates_evidence()` derives WANs from `ip -j` default-route/rule evidence and netifd l3/device mapping, so custom-named WANs (`isp-b`, `fiber`) are detected without `wan[0-9]+` guessing.
- **NFT ruleset fingerprint masking.** `nft_ruleset_fingerprint()` normalizes the JSON ruleset, strips volatile counters, and masks PM-owned flowtable/flow rules when `fastpath-mask-nft` is set, so only genuinely external flow-offload changes invalidate a benchmark.
- **Conservative auto-tick.** `conservative_auto_tick()` auto-applies ONLY the v0.1 safe allowlist through the full transactional safety chain (`apply_ring`), gated by health guard, benchmark-lock exclusion (`benchmark_active()`) and backoff; it never seizes preexisting values.
- **Honest Rill integration status.** `scripts/rill_contract_check.py` writes `docs/rill-integration-status.json` with three distinct fields (`pmFailClosedContract`, `upstreamIntegration`, `overallFeatureStatus`); source gates and the final audit now report the upstream integration as **blocked** (never PASS) because no upstream Rill release is provisioned this cycle.
- **Source gates = structural evidence only.** `scripts/source_gates.py` no longer claims complex behavior from substrings; it asserts authoritative forbidden-API/repo-structure guards (no Cargo/Rust reintroduced) and reports structural evidence, deferring behavioral truth to the real Core harness.
- **Exact APK verification.** `scripts/verify_apks.py` reads `.PKGINFO` (pkgname/pkgver/arch) so `performance-manager` vs `performance-manager-rill` can never be confused and a stale rc.3 artifact can never pass.
- **CI hardening.** All GitHub Actions pinned to commit SHAs; `make audit` failures no longer swallowed by `|| true`; CA bundle seeded so apk verifies TLS (no `--no-check-certificate`).
- **Goal UI honesty.** `settings.js` labels which goals are measurable for controlled A/B (`balanced`/`throughput`) versus valid-but-not-measurable (`latency`/`cpu_efficiency`), matching the Core's fail-closed `goal-unsupported-for-controlled-ab`.
- **rc.3 → rc.4 migration.** `uci-defaults/90-performance-manager` makes the new `main.conservative_auto` explicit on the preserved conffile during upgrade.

## 1.0.0-rc.3 — Rill externalization + rc.3 remedial hardening (2026-08-15)

- **Rill externalized as an external runtime dependency.** Performance Manager now only *consumes* the Rill release produced by the Rill upstream repository; it no longer vendors, compiles, cross-compiles or natively tests Rill's Rust implementation. Deleted `package/performance-manager-rill/src/` (Cargo.toml/lock, src/main.rs) and all CI jobs that installed Rust to build Rill.
- **`performance-manager-rill` is now integration glue** (make/meta package, no Rust build path): fail-closed capability gate + PM-specific service/config glue + `lib/upgrade/keep.d`. It depends on the upstream Rill runtime/path and starts nothing when the external binary is absent (`external Rill runtime not installed; integration blocked (fail-closed)`).
- **New PM↔Rill dependency contract** `contracts/rill-dependency.json` plus `scripts/rill_contract_check.py`: pins protocol API/ops, `ctx-v1:` ContextKey bounds, required capabilities, minimum Rill version and upstream release provenance (never `latest`, non-empty SHA-256); a misprovisioned/blocked upstream fails closed.
- **Core capability/protocol gate** (`external-runtime-missing`, `protocol-major-mismatch`, bounded ContextKey, shadow-only ops `status`/`observe`/`outcome`): Rill missing/unreachable/protocol-major-mismatch is reported as unavailable/incompatible and can never auto-apply or fake a recommendation.
- **Blocker 1 — Benchmark LuCI `render()` crash fixed.** Reordered the `pathSelect`/`refreshPaths()` initialization to remove the temporal-dead-zone crash; added `scripts/luci_render_smoke.js` runtime render harness (action switch + path selector rebuild) so JS `--check` no longer stands in for UI runtime PASS.
- **Blocker 2 — Goal is first-class.** `balanced`/`throughput`/`latency`/`cpu_efficiency` now enter Context, Action ranking, benchmark measurement selection, reward, recommendation, Rill request and ContextKey/evidence partition. Goals without a supported measurement (`latency`, `cpu_efficiency`) fail closed instead of silently degrading to throughput.
- **Blocker 3 — controlled A/B freezes measurement methodology.** Canonical fingerprint (host/port/direction/parallel streams/duration/protocol/tool version) recorded by the Companion (`pm_companion_agent.py`) and validated by the Core; any control/candidate mismatch ⇒ `validated=false`, no reward, no Rill outcome.
- **Blocker 4 — policy replay cedes on live drift.** If the value PM owns has changed since its lease, ownership is relinquished (`ceded-live-drift`) and the user/external value is never overwritten on replay.
- **High 9.1–9.6 整改:** runtime Topology conforms to the formal schema (`lanInterface` string, empty for the local-endpoint path); real recursive underlay chain (logical→L3→VLAN→bridge→PPPoE→tunnel→NIC/radio); Multi-WAN/PBR Path inventory built from runtime route/rule evidence (not `wan[0-9]+` naming guesses) with consistent selector; Workload Class derived from affected/evaluation paths (all seven frozen classes, never hard-coded `plain_forwarding`); Conservative automation carries real safety semantics (safe-allowlist-only, never seizes preexisting, observe/respect packet steering, transactional ownership-backed writes, Rill advisory-only); Benchmark context adds a live nft ruleset fingerprint + route/rule identity so live-only drift invalidates the experiment.
- **Audit gates upgraded from token checks to behavioral checks:** 12 classes of behavioral regression tests (`tests/test_behavior_regressions.py`) covering LuCI render smoke, runtime topology→schema, Goal semantic differentiation, methodology rejection, replay cede-on-drift, underlay fixtures, Multi-WAN/PBR fixtures, workload derivation, live firewall/route drift invalidation, Rill capability handshake, Rill missing/incompatible fail-closed, and upstream artifact provenance gate.
- **CI restructured:** `.github/workflows/ci.yml` now has `static` (incl. LuCI render smoke), `rill-contract` (contract + pinned upstream provenance, no Rust, emits `rill-consumed-manifest.json`), `openwrt-ucode` (official 25.12.5 rootfs compile of Core); the remote official SDK build moved to `.github/workflows/build-openwrt.yml` → `openwrt-sdk-build`, which builds only the packages this repository owns and uploads auditable evidence (`build-metadata.json` via `scripts/build_evidence.py`, `checksums.txt`, audit artifacts, Rill consumed manifest). Removed `rill-native` and `openwrt-sdk-build-rill`.
- Local source suite: 84 Python tests pass; contract validation, host syntax (21 checks), source gates (Phase 0–12) and resource budget all pass.

## 1.0.0-rc.2 — independent re-audit hardening (2026-08-14)

- Closed the independent re-audit blockers (Blocker/High/Medium) against the same frozen v0.3.2 contract:
- **Benchmark exclusivity (Blocker):** experiments are globally exclusive under a single `benchmark:global` tuning-domain lock, acquired before the session write, released on every terminal path, with idle-expiry (`benchmark.session_idle_seconds`) and stale-lock recovery at daemon start/cleanup.
- **Context fingerprint (Blocker):** benchmark sessions and Rill payloads now carry a full context fingerprint (per-service running state, UCI config digests, `ip -j rule` digest); any capability/topology/route/integration/workload drift fails the session closed (`benchmark-context-drift`). Candidate-mutated UCI keys are masked so the candidate cannot self-trigger drift.
- **Strict evaluation path (High):** invalid evaluation paths are rejected (`evaluation-path-not-found`) instead of silently falling back to primary; forwarding benchmarks require a resolved route (`routeResolved===true`, rtnl-provided) with `evaluation-route-unresolved`.
- **Path-specific health (Medium-High):** baseline/regression health is now computed for the evaluated path's own WAN interface, not just the primary WAN.
- **Rill contextual bandit (High 3+4):** Core computes a canonical bounded `ctx-v1:` ContextKey shared by observe and outcome payloads; Rill validates every operation against a formal per-op schema, ingests full Action/Observe metadata, partitions its model per context, and invalidates stale recommendations on drift.
- **Rill strict protocol (High 5 + Medium):** `contracts/rill-ipc.schema.json` is now a formal per-op v2 protocol (envelope + observe/outcome required sets, `ctx-v1:` pattern, outcome `validated:const true`); Rill uses a hand-written strict JSON parser (duplicate-key rejection, nesting bound, strict numbers/escapes) with per-operation validation and rejections for missing metadata.
- **Assisted Auto target gate (Medium-High):** low-traffic gate is bound to the selected action's own target runtime (`assisted-previous-<runtime>.json` baseline), after the action is chosen.
- **Uninstall fail-closed (Medium):** `prerm` now aborts removal unless the daemon confirms `ok:true` from ownership-safe cleanup; only inert replays (binary already gone), staged roots and upgrades bypass cleanup.
- **Reproducible CI (Medium):** native Rust tests pin `dtolnay/rust-toolchain@1.88.0`; SDK feed sources are pinned to the official release `feeds.buildinfo` commits via `scripts/pin_feeds.py` with HEAD verification.
- **Source gates (Medium):** `scripts/source_gates.py` upgraded from token-presence to behavioral constructs (lock exclusivity, drift fingerprint, route gate, contextual Rill model, target-bound Assisted Auto, fail-closed prerm).
- **Self-contained audit (Medium):** `scripts/final_audit.py` is now the single orchestrator that reruns contract validation, host syntax, source gates, resource budget, the unittest suite and Rill native tests, consuming only freshly generated reports; `make audit` is exactly this.
- Benchmark Session schema extended with `integrationFingerprint`, `deviceProfile`, `benchmarkLock` and `createdMonotonicMs`; Rill outcome validation now enforces `integrationFingerprint` like the schema.
- Local suite grew to 69 Python tests and 15 Rust tests, all passing; Rill suite is green including the previously failing unvalidated-outcome boundary.

## 1.0.0-rc.2 — 2026-08-13

- Closed the strict rc.1 audit blockers against planning pack v0.3.2 rather than extending optimizer scope.
- Aligned formal Transaction/Action contracts with the runtime and added Persistence, Lock, Health, Benchmark Session and Companion Measurement schemas.
- Added durable pending markers, real monotonic commit-confirm arming, same-boot crash rollback and cross-boot stale-snapshot refusal.
- Added baseline-relative DNS/proxy/VPN/route/CPU steal/thermal/storage health and structured Analyzer evidence/confidence.
- Reworked multi-WAN/PBR route identity around WAN-specific `ip -j route/rule` evidence plus rtnetlink route/link invalidation.
- Replaced fake capability hash with a stable capability contract hash.
- Implemented the controlled-A/B state machine with `pm-companion/v2` context binding, one-variable provider locks, read-back, health verification, verified rollback before reward and persistence-before-Rill ordering.
- Made benchmark/session write failures fail closed; providers without an exact reversible contract remain explicitly blocked.
- Moved Rill learning state to bounded persistent storage, hardened UTF-8/JSON parsing and exposed logical persistent-write accounting for soak evidence.
- Added per-boot PM-owned runtime leases and ownership-safe package-removal cleanup; package upgrades bypass uninstall cleanup.
- Expanded Profile Contract checking across packages, commands, capabilities, conditional packages and target constraints.
- Rebuilt LuCI Benchmark flow and added Advanced diagnostics with complete current zh_Hans literal coverage.
- Replaced hard-coded final-audit claims with executable tests/source gates; local suite now also covers benchmark persistence and uninstall/sysupgrade ownership semantics.
- Added booted-target, two-stage sysupgrade, and 24h resource/write evidence scripts; shortened soak runs cannot claim Stable pass; CI is pinned to current OpenWrt 25.12.5 x86/64.

## 1.0.0-rc.1 — 2026-08-13

- Completed frozen Phase 0–12 source implementation while preserving v0.3.2 planning contracts.
- Added stable underlay-aware TargetRef resolution for PPPoE/VPN topologies.
- Hardened ring transactions: rollback read-back, persistence-failure rollback, same-boot committed rollback and policy-intent removal.
- Bounded persistent history and moved ordinary topology/event telemetry to tmpfs.
- Expanded capability discovery for native Packet Steering queue topology, local-port/conntrack capacity, wireless observe, fast path and benchmark-class kernel/NIC features.
- Added complete Phase-7 benchmark catalog and removed false validation: no explicit forwarding endpoints means no controlled A/B result.
- Added Rill context drift, weighted validated-outcome Shadow bandit, Decision Ledger and model-health reporting; advisory remains non-actuating.
- Added deterministic + Rill-separated recommendation output.
- Added explicit opt-in Assisted Auto with maintenance-window, low-traffic, health and safe-allowlist gates.
- Added Generic/Hyper-V/KVM platform model with Proxmox-compatible guest guidance.
- Added Phase-12 explicit iperf3 Companion Agent and evidence schema with no router mutation authority.
- Added LuCI confirm/committed rollback controls, persistent/runtime history separation and learned-advisory rendering.
- Added release documentation, official OpenWrt rootfs ucode CI, native Cargo check and official SDK three-package build CI.

## 0.1.0-rc.1 — development baseline

- Phase 0–6 bootstrap and initial Rill Shadow collector.
