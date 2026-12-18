# PM 第四轮全量审计报告（只读）

- 仓库：`hello-yunshu/luci-app-performance-manager`
- 分支：`work/pm-2.0-autonomy`
- HEAD：`86fa1b1ab1192f969b713c4eaff76fc6742c66ae`
- 源提交：`2e90450a5325912354667259c05f1183d8ae18ef`
- 审计方式：独立克隆 + detached worktree（`/tmp/pm-audit/wt`），未修改代码、未 push、未打 tag。
- 审计快照时间：2026-12-19 04:16 CST（2026-12-18 20:16 UTC）
- 本机工具：Python 3.13.5、git 2.47.3、node v22.23.4；**本机无 ucode / docker / iperf3**，ucode 运行时只认 CI 产物。
- 本地套件：`make test` → `Ran 401 tests in 18.471s` / `OK (skipped=3)`（3 个跳过项为 macOS 专用 local-macos harness，按规则不计通过）。

## 总体结论

**代码层 F1–F6 的实际修复均可复现并通过（含 F4 ucode 真实运行时与 F3 CI `authorization-runtime.json`）。但按当前 HEAD 作为「稳定基础版源码候选（non-promotable）」收口，暂不建议直接收口，仍需修复/复验：**

1. **最新 push CI 未通过 / 未完成**：`CI` push run `50376665504` 失败（`static` 在 actions/checkout 访问 github.com:443 失败；`rill-runtime-v3`、`production-core-rill-integration` 均 `skipped`，按规则不算通过）；`Build OpenWrt` push run `50376665524` 仍有 1 个网络失败 job + 4 in_progress + 7 queued；`Real LuCI UI Gate` push run `50376665506` 仍 in_progress/queued。属于 GitHub runner 网络故障而非代码逻辑，但发布门禁尚未全绿。
2. **F2 的 12 个产物确实绑定 `77a42b5` / run `50369490927`，但其源是 `613b48f`，早于当前 HEAD 的源提交 `2e90450`**（`10e693a` 改过 `performance-manager.uc` 等）。当前 HEAD 的 Core 源码 `bb70d68f…` 与归档报告/manifest 中 `c30e3dcb…` 不一致；若需要“当前源同源构建”证据，必须重跑 Build OpenWrt 并刷新归档，或明确声明该组证据仅为 `613b48f` 历史证据。
3. **PR CI 的 `static` 将 `pmCommitSha` 绑定为合成 merge commit `42444368…` 而不是 `2e90450` / `86fa1b1`**（`ci.yml` static 缺少 `ref: github.event.pull_request.head.sha`）。

---

## 逐项复验

### F1 — `final_audit.py` 浅克隆 fail-closed / 全历史 `2e90450` / fetch-depth

**PASS（含 1 个 PR 场景缺陷）**

浅克隆（本地 `file://` clone 自目标分支，深度 1/2/3）实际执行 `python3 scripts/final_audit.py`：

```text
=== shallow1 === rc=1
ERROR: shallow git history cannot resolve the snapshot parent for 86fa1b1ab1192f969b713c4eaff76fc6742c66ae; refusing to write an audit snapshot with an ambiguous source commit. Fetch full history (actions/checkout fetch-depth: 0 or git fetch --unshallow) and rerun make audit.
=== shallow2 === rc=1
ERROR: shallow git history cannot resolve the snapshot parent for 1fede4fa410a2fadb1250f5e4caf905a507e4653; ...
=== shallow3 === rc=1
ERROR: shallow git history cannot resolve the snapshot parent for 2e90450a5325912354667259c05f1183d8ae18ef; ...
```

三个浅克隆执行后 `git status --porcelain` 均为空（未写出错误 SHA / 未改任何文件）。对应代码：`scripts/final_audit.py:87-135`、`:152-163`。

全历史 worktree（HEAD `86fa1b1`）执行：

```text
rc=0
{
  "version": "1.1.2",
  "pmCommitSha": "2e90450a5325912354667259c05f1183d8ae18ef",
  "sourceCandidateVerdict": "PASS",
  "functionalIntegrationVerdict": "NOT_EVALUATED",
  "stableReleaseVerdict": "NOT_EVALUATED",
  "testCount": 401
}
```

- `ci.yml:19-23` `static` 已设 `fetch-depth: 0`；PR static 实际日志（job `155417354589`）显示 `fetch-depth: 0`，且 git fetch 命令为全量 `fetch --no-tags --prune ... origin +refs/heads/*:refs/remotes/origin/* +refs/tags/*:refs/tags/*`（无 `--depth`）。
- `build-openwrt.yml:128-135` `openwrt-sdk-build` 已设 `fetch-depth: 0`；push 实际日志（job `155417326783`）显示 `fetch-depth: 0`、全量 fetch、`HEAD is now at 86fa1b1`。
- **缺陷（P2）**：PR CI 的 `static`（`ci.yml`）未指定 `ref`，GitHub 默认检出 `refs/remotes/pull/37/merge`（`42444368f9e427833316d62757806e9552376b1a`，parents `a11941b` + `86fa1b1`）。PR static 日志及 artifact `source-audit-evidence/FINAL_AUDIT.json` 均为：
  `{"pmCommitSha":"42444368f9e427833316d62757806e9552376b1a","sourceCandidateVerdict":"PASS","testCount":401}`。
  这不是 `2e90450`。修复：`ci.yml` static checkout 与其它 job 一致加入 `ref: ${{ github.event.pull_request.head.sha || github.sha }}`。

### F2 — Build run `50369490927` 的 12 个目标产物

**绑定与字节核验 PASS；相对 HEAD 存在“历史源”时效性缺口（见下）**

实际下载 run `50369490927` 的全部 12 个 `openwrt-*-pm-packages` 与 12 个 `openwrt-*-packages-and-evidence`（API artifact id 对应 `17259317965` 等，合计约 3 GB），逐项校验结果：

- 12/12 `pm-packages/SHA256SUMS` 全部重新计算通过（5 行 × 11 个目标 + 7 行 × 25.12.6 x86_64，共 62 条哈希均 OK）。
- 6 个 IPK endpoint 字节一致：`496ddb14a614fb8124da195fb6902f8e96e63dd5aca849e746a278b9493fe9fd`（17942 bytes）。
- 6 个 APK endpoint 字节一致：`c37092150ab747bc2ee1024945478ab0045692511679f5e269d57ae57884d127`（17661 bytes）。
- 12/12 `build-metadata.json`：
  - `repositoryCommitSha` = `77a42b539908f173b6158b97655ac2be5c9078b5`
  - `workflowRunId` = `50369490927`，`workflowRunAttempt` = `1`
  - `sourceTree.head` = `77a42b5…`，`worktreeDirty` = false
  - `verdict` = `PASS`（`pmPackagesBuildVerdict`/`apkExactVerificationVerdict`/`packageExactVerificationVerdict` PASS；`rillArtifactProvenanceVerdict`/`rcVerdict` 等在该 workflow 为 BLOCKED，符合 build-only 范围）
  - 元数据中包哈希与 `pm-packages` 实际字节全部一致；`checksums.txt` 中 PM 包哈希全部一致。
- 12/12 `docs/apk-verification.json`：`pmCommitSha` = `77a42b5…`、`workflowRunId` = `50369490927`/`1`、`sourceTree.head` = `77a42b5…`、`verdict` = `PASS`、`failures` = `[]`。
- 归档 `docs/apk-verification.json` 与 `apk-verification-run50369490927.json` sha256 同为 `e5297482…`，并与 x86_64 25.12.6 产物内 `docs/apk-verification.json` 完全一致。
- 12 份归档中 `sourceSha256` 记录共 841 条：829 条仓库源文件哈希与 `613b48f` 逐条一致（`performance-manager` 36 + endpoint 24 + all-in-one 63×12=756 + split LuCI 13），另 12 条为构建期生成的 zh-cn 翻译默认文件（与 `TRANSLATION_DEFAULT` 一致）；lmo 与外部 `rill-runtime` 无 `sourceSha256`。**0 mismatch**。manifest 文字称 817 条 source-derived，按逐条复算实际为 829 条仓库源 payload（817 与 829 差 12，属文档计数口径/笔误，不影响哈希一致性）。
- `artifacts.json` 中 12 个 endpoint 条目 sha256/size 与实际字节全部一致；`apk-verification-runs.json` 与三个归档报告逐包哈希一致（仅 split LuCI r52 跨 run 字节不同，符合文档声明）。

**时效性缺口（P2）**：`77a42b5` 的父提交是 `613b48f`，而当前 HEAD 的源提交是 `2e90450`；`git diff --name-only 613b48f 2e90450` 显示已改动：

```text
.github/workflows/build-openwrt.yml
.github/workflows/ci.yml
package/performance-manager/files/usr/sbin/performance-manager.uc
scripts/aggregate_final_evidence.py
scripts/authorization_runtime_test.py
scripts/companion_rate_limit_runtime_test.py
scripts/final_audit.py
scripts/source_identity.py
```

当前 HEAD 的 Core：

```text
HEAD  package/.../performance-manager.uc  bb70d68f11c5aec417463abeae7ed2001ee95f833c7dd8277c9b923a964de813
613b48f / 77a42b5 同文件                c30e3dcb9f4c434026897de2b3e5434a2e589017d39f8b4e7cdf753dd80a4933
```

因此：F2 断言“12 产物绑定 77a42b5 / run 50369490927、6 IPK/6 APK 字节一致”**实测成立**；但该构建证据不覆盖当前 HEAD 的 F4 Core 源码，且 `docs/apk-verification.json` 中 Core `sourceSha256` 仍为旧值 `c30e…`。若收口要求 current-source 构建证据，需在 `2e90450`/`86fa1b1` 重跑 Build OpenWrt 并重新归档；否则需把该组证据明确限定为 `613b48f` 历史构建。

### F3 — 指纹非空 / clean 与 snapshot-only 稳定 / CI authorization dirty

**PASS**

- `scripts/source_identity.py:98-119` 使用过滤后的 `git ls-tree -r -z --full-tree HEAD`（排除 `is_generated_path`）+ `b"\0"` + `git diff --binary --full-index HEAD` + 排序后的 untracked 内容；空串 SHA-256 在 `:118-119` 被 `RuntimeError` 拒绝。
- 实测各提交指纹（当前脚本）：

```text
613b48f  dirty=False  e7ded1a4d22bbd98f992002299bec71603c00213c62c61ca9f28b25ddc2933c5
77a42b5  dirty=False  e7ded1a4d22bbd98f992002299bec71603c00213c62c61ca9f28b25ddc2933c5
2e90450  dirty=False  dcc98d64a156a82c07f66fda5f61c68b9d49e3f9bb95d6018bd2ba2541839f6e
1fede4f  dirty=False  dcc98d64a156a82c07f66fda5f61c68b9d49e3f9bb95d6018bd2ba2541839f6e
86fa1b1  dirty=False  dcc98d64a156a82c07f66fda5f61c68b9d49e3f9bb95d6018bd2ba2541839f6e
```

  - 非空、clean tree 稳定；snapshot-only 子提交 `1fede4f`（只改 `docs/FINAL_AUDIT*` 等）与 `86fa1b1`（只改 `docs/evidence/**`、`docs/apk-verification.json`）指纹均与 `2e90450` 相同，符合预期。
  - `613b48f`/`77a42b5` 指纹 `e7ded1a4…` 与 manifest/README 声明一致；`git diff 613b48f 77a42b5` 仅 docs。
- 实际 CI 产物：
  - `authorization-runtime.json`（PR CI run `50376673278`，job `155420977603`，artifact `17261664037`）：
    `verdict=PASS, sourceCommitSha=86fa1b1…, sourceWorktreeDirty=false, sourceWorktreeSha256=dcc98d64…`，官方 OpenWrt 25.12.6 ucode 容器，`AUTHORIZATION_RUNTIME_EVIDENCE {"verdict":"PASS"}`。**不再误判 dirty**。
  - PR CI `rill-runtime-v3-evidence/rill-runtime.json`：`sourceTree.head=86fa1b1…, worktreeDirty=false, worktreeFingerprintSha256=dcc98d64…`（非空）。
  - 在含 `production-evidence/`、`rill-runtime-input/`、`.portable-rootfs/`、`.portable-core-rootfs/`、`rill-openwrt-packages/` 的 CI 式工作区实测 `source_tree_record()`：`sourceWorktreeDirty=false`，指纹仍为 `dcc98d64…`。
- `scripts/aggregate_final_evidence.py:160-163, 281-282` 同时拒绝 `--expected-source-fingerprint` 为 `EMPTY_SHA256` 以及链路中任一空指纹；`tests/test_final_evidence_aggregation.py` 覆盖通过。
- 说明：归档的 `docs/apk-verification.json`、`m7/v2-four-run.json`、`m9/device-final-state.json` 仍保留旧 `e3b0c442…` 空指纹；它们已在 `apk-verification-runs.json` note 与 manifest 中声明为历史记录，但当前 tree 中仍可直接看到该空串（P3，见下）。

### F4 — Core ingest / Verified Plan fail-closed 与 50×200 精确常量

**PASS（代码 + 真实 ucode 运行时均通过）**

- 代码：`package/performance-manager/files/usr/sbin/performance-manager.uc:3036-3041`（ingest）：
  - `if (method.latencyProbe != 'icmp-echo-during-iperf') return loaded-latency-caliber-mismatch`
  - `if (method.requestedLatencySamples != 50 || method.latencyIntervalMs != 200) return loaded-latency-caliber-mismatch`
  - `if (method.latencySamples < 30 || method.latencyWarmupDiscardMs < 2000) return insufficient-loaded-latency-samples`
- `:7449-7453`（Verified Plan）：`cm`/`nm` 双方的 `latencyProbe == 'icmp-echo-during-iperf'`、`requestedLatencySamples == 50`、`latencyIntervalMs == 200`，并保留 `latencySamples >= 30`、`duration >= 8`、`latencyWarmupDiscardMs >= 2000`。
- 分支测试：`tests/benchmark_ingest_runtime.uc.frag:75-101` 新增 missing probe、unknown probe、requested=40、interval=100 用例；`tests/verified_plan_evidence_runtime.uc.frag:79-96` 新增 requested=40、interval=100、missing probe 用例。
- **真实 ucode 运行时（非静态替代）**：PR CI run `50376673278` 的 `production-core-rill-integration`（job `155420977603`，2026-12-19 04:13:48–04:14:15 CST）成功，artifact `production-core-rill-integration-evidence`：
  - `benchmark-ingest-runtime.log` 末行：`BENCHMARK_INGEST_RUNTIME PASS failures=0`（含 9 项 PASS，逐项覆盖 50×200、<30、warmup<2000、v1 10×1000、missing/unknown probe、requested 40、interval 100）。
  - `verified-plan-evidence-runtime.log` 末行：`VERIFIED_PLAN_EVIDENCE_RUNTIME PASS failures=0`（含新增 “Verified Plan requires exactly 50 requested latency samples on both legs”“exactly a 200 ms latency interval on both legs”“rejects a missing latency probe”均 PASS）。
  - `authorization-runtime.log`：`AUTHORIZATION_RUNTIME_EVIDENCE {..., "verdict": "PASS"}`。
  - `rill-core-integration.json`：`verdict=PASS`，`realRuntimeVerdict`/`productionCoreVerdict`/`transactionCandidateTraceVerdict`/`candidateHistoryIsolationVerdict`/`explorationVerdict`/`learnedRankingVerdict` 全 PASS。
- **低级别观察（P3）**：`measurement_methodology()`（`:2992`）与 `benchmark_endpoint_pair_evidence_normalize()`（`:5029`）对 `requestedLatencySamples` 使用 `?? latencySamples` 回退。若原始证据缺失 `requestedLatencySamples` 但 `latencySamples=50`、interval=200、probe 正确、warmup>=2000，归一化后仍为 50 并通过；新增运行时用例未覆盖“缺失 requestedLatencySamples”。若要求字段缺失也 fail-closed，应去掉回退并在 `benchmark_ingest_runtime.uc.frag` 增加缺失用例。
- **1.10 尾延迟门限未改**：`:7462` `l1>l0*1.10`、`:7467` `l1<=l0*1.10`、`:7489` `worst_p95<=1.10` 与 `:3022` traffic 1.10 均未改动；`git diff 77a42b5..HEAD -- ...performance-manager.uc` 不含任何 1.10 相关变更；文档 `docs/BENCHMARK_PROTOCOL.md:20` 仍为 `candidate p95 / control p95 <= 1.10`。

### F5 — rate-limit 最小窗口 10s、CLI 拒绝 9s、CI 调用与真实 iperf3 证据

**PASS（有作用域说明）**

- `scripts/companion_rate_limit_runtime_test.py:28` `MIN_WINDOW_SECONDS = 10`；`:41-42` `--seconds` `choices=range(10, 11)`。
- 实测：

```text
$ python3 scripts/companion_rate_limit_runtime_test.py --seconds 9
... error: argument --seconds: invalid choice: '9' (choose from 10)
rc=2
$ python3 scripts/companion_rate_limit_runtime_test.py --seconds 1
... invalid choice: '1' (choose from 10)  rc=2
--seconds 10 parser -> Namespace(output=None, cap_mbps=2, seconds=10)
```

- CI 一致：`ci.yml:52-53` 调用 `sudo python3 scripts/companion_rate_limit_runtime_test.py --seconds 10 --cap-mbps 2 --output rate-limit-runtime.json`；PR static run `50376673278` 真实执行成功，上传 artifact `companion-rate-limit-evidence`（id `17261662597`）：
  `verdict=PASS, durationSeconds=10, latencyCaliber 50/200/2000 min30, latencySamplesInTrafficWindow=39, latencyEvidenceValid=true, agentReturnCode=0`。
- 归档 `docs/evidence/pm2-v2-2026-12-18/rate-limit-runtime-local.json`：`verdict=PASS, durationSeconds=10, observedPayloadBytes=2621440 <= 2500000*1.10, latencySamplesInTrafficWindow=40, agentReturnCode=0`，SHA256SUMS 校验 OK。
- **作用域说明（P3）**：
  - `companion/pm_companion_agent.py:759` 的通用 client CLI 仍为 `choices=range(1, 61)`（实测 `--seconds 9` 解析成功），`tests/test_companion.py` 也显式接受 `--seconds 8`；10s 下限只由 rate-limit evidence CLI 与 Core ingest（>=30 样本）执行，不是 companion client CLI 全局限制。
  - `scripts/openwrt_local_benchmark_runtime_test.py:144` 仍向 companion client 传 `--seconds 3`；按当前 v2（2000ms warm-up、50×200ms）该窗口只留下约 5 个样本，companion `cmd_client` 会返回 2（`latency_evidence_valid=false`），导致该脚本 `run_leg` 抛 `companion-control-failed`。该脚本未接入任何 workflow（仅单测 import 辅助函数），属陈旧/不可用脚本；建议改为 `--seconds 10` 或移除。

### F6 — manifest/README 幂等声明与 SHA256SUMS

**PASS（声明与实测一致；但 manifest 相对 HEAD 为历史绑定）**

- `docs/evidence/pm2-v2-2026-12-18/SHA256SUMS`：11 个文件全部 `sha256sum -c` OK。
- 实测 `make audit`：
  - 在 `613b48f` 上执行：改写 4 个文件（`docs/FINAL_AUDIT.json`、`docs/FINAL_AUDIT.md`、`docs/source-audit.json`、`docs/HOST_SYNTAX_REPORT.json`），与 README/manifest“NOT directly at source commit 613b48f”声明一致。
  - 在 `77a42b5` 上执行：`git status --porcelain` 为空，零 tracked 改动，与声明一致。
  - 在 HEAD `86fa1b1` 上连续执行两次 `make audit`：两次 rc=0，7 个生成文件哈希全部 `OK`，`git status --porcelain` 为空；输出 `pmCommitSha=2e90450…, testCount=401, PASS`。`docs/FINAL_AUDIT.json` 与 `docs/source-audit.json` 字节一致。
- `manifest.json` 在声明绑定的 `613b48f` 上，`verifiedAtThisCommit.files` 6 个文件哈希全部 MATCH；但对当前 HEAD `86fa1b1` 复算有 3 个不匹配（`performance-manager.uc`、`companion_rate_limit_runtime_test.py`、`.github/workflows/ci.yml`），且测试数 393 vs 当前 401。属于“manifest 绑定 613b48f、当前 HEAD 已前进到 2e90450”的时效性缺口（见总体结论/F2）。

---

## 最新 CI 结论（HEAD `86fa1b1`，快照 2026-12-19 04:16 CST）

### push 事件（用户要求的“最新 push CI”）

| Workflow / run | run 级 | job 级 |
|---|---|---|
| `CI` run `50376665504` | **completed / failure** | `static` failure（job `155417326365`，actions/checkout 三次 `Failed to connect to github.com port 443`，exit 128，非代码逻辑）；`rill-runtime-v3` **skipped**；`production-core-rill-integration` **skipped** |
| `Build OpenWrt (remote SDK)` run `50376665524` | **queued**（未完成） | `25.12.6 mediatek filogic` failure（job `155417326783`，step 3 `git clone ... rill-openwrt-packages` 连接 github.com:443 失败）；其余 4 in_progress + 7 queued，无成功结论 |
| `Real LuCI UI Gate` run `50376665506` | **queued**（未完成） | `real-luci-ui (en)` in_progress（19:57:18 起）；`real-luci-ui (zh_cn)` queued |
| `Build LuCI UI package` run `50376665509` | completed / success | `build-luci-ui` success |

### pull_request 事件（补充，不属于 push CI）

| Workflow / run | run 级 | job 级 |
|---|---|---|
| `CI` run `50376673278` | **completed / success** | `static` success（但 pmCommitSha=`42444368` merge commit）；`rill-runtime-v3` success；`production-core-rill-integration` success（F4/F3 真实运行时证据来源） |
| `Build OpenWrt` run `50376673263` | queued（未完成） | 2 个失败（job `155417363127` 24.10.8 mediatek、`155417363514` 24.10.8 x86，均为 step 3 访问 github.com:443 失败）；3 in_progress + 7 queued |
| `Real LuCI UI Gate` run `50376673282` | queued（未完成） | en in_progress；zh_cn queued |

### check 级

- 提交 `86fa1b1` 的 check-runs 总数 35（push 与 PR 两套同名 check 混在同一 commit 上）：
  - `static`：push `155417326365` failure；PR `155417354589` success。
  - `rill-runtime-v3`：push `155418001278` **skipped**；PR `155418404214` success。
  - `production-core-rill-integration`：push `155418001549` **skipped**；PR `155420977603` success。
  - `build-luci-ui`：push `155417325529` success。
  - `real-luci-ui (en)`：push/PR 均 in_progress；`(zh_cn)`：push/PR 均 queued。
  - 24 个 `openwrt-sdk-build (...)` matrix check：queued/in_progress／部分 failure（网络），无全量成功。
- 源提交 `2e90450` 没有任何 workflow run / check-run（`total_count=0`）。
- 规则确认：**skipped 未计入通过**；push CI 整体并非绿色。

---

## 其他确认项

- **未合并 main**：远端 `refs/heads/main` = `a11941b0af7c22fe004d297ffce5dc6a60552081`；`HEAD` 不在 main 上（`git merge-base --is-ancestor HEAD main` 返回 1）；PR #37 状态 `OPEN`，`mergeCommit=null`，`mergedAt=null`。main 是分支祖先（正常基于 main 开发）。
- **未打 tag**：`git tag --contains 86fa1b1` / `git tag --contains 2e90450` 均为空；远端 tags 仅历史 `v1.0.0…v1.1.0`，无指向本分支提交的 tag。
- **1.10 门限**：见 F4，未改。
- **审计 worktree 状态**：`/tmp/pm-audit/wt` HEAD `86fa1b1`，`git status --porcelain` 为空；未对目标仓库 push 或修改。

---

## 发现清单（严重级 / 证据 / 最小修复建议）

| # | 严重级 | 发现 | 证据（文件:行 / 命令 / 原始输出） | 最小修复建议 |
|---|---|---|---|---|
| 1 | **高（发布门禁，非代码逻辑）** | 最新 push CI 未通过且多项 skipped/queued，skipped 不算通过 | run `50376665504` failure：job `155417326365` log `actions/checkout@v7 ... fatal: unable to access 'https://github.com/hello-yunshu/luci-app-performance-manager/': Failed to connect to github.com port 443 after 4 ms`；`rill-runtime-v3`/`production-core` skipped；Build OpenWrt push run `50376665524` 1 failure（`git clone ... rill-openwrt-packages` 443 失败）+ 4 in_progress + 7 queued | 网络恢复后重跑 push CI，等待 push `CI` 全部 job 与 Build/Real LuCI UI 全绿；无需改代码，但在全绿前不能以 CI PASS 收口 |
| 2 | **中（P2，范围/时效性）** | F2 产物绑定 `77a42b5`/run `50369490927` 正确，但源为 `613b48f`，不含当前 HEAD `2e90450` 的 F4 Core 等改动；manifest 文件哈希与当前 HEAD 3 项不匹配 | 当前 Core `sha256=bb70d68f…`；manifest / 归档报告 `c30e3dcb…`；`manifest.verifiedAtThisCommit.files` 对 HEAD mismatch: `performance-manager.uc`, `companion_rate_limit_runtime_test.py`, `.github/workflows/ci.yml`；manifest 393 tests vs HEAD `make test` 401 tests；README:6 `audited source commit: 613b48f` | 在 `2e90450`/`86fa1b1` 重跑 Build OpenWrt 并刷新 manifest/apk-verification；若维持历史证据，则在 README/manifest/审计结论中明确“只覆盖 613b48f，不覆盖当前 HEAD 的 Core 构建”并禁止用于 current-source build 结论 |
| 3 | **中（P2）** | PR CI 的 static 将 `pmCommitSha` 绑到合成 merge commit `42444368…`，不是 `2e90450`/`86fa1b1` | `ci.yml:19-23` 无 `ref`；PR static job `155417354589` log `HEAD is now at 4244436 Merge 86fa1b1... into a11941b...`，`make audit` 输出 `"pmCommitSha": "42444368f9e427833316d62757806e9552376b1a"`；artifact `source-audit-evidence/FINAL_AUDIT.json` 同值 | `ci.yml` static checkout 增加 `ref: ${{ github.event.pull_request.head.sha || github.sha }}`（与 `build-openwrt.yml:132`、`ci.yml:85/182` 一致），或让 `final_audit.source_commit` 识别并拒绝/跳过 PR merge commit |
| 4 | **低（P3）** | 归档 `docs/apk-verification.json`、`m7/v2-four-run.json`、`m9/device-final-state.json` 仍包含空串 SHA-256 指纹 `e3b0c442…`；F3 新逻辑已拒绝空串，但这些当前 tree 文件未被刷新 | `docs/apk-verification.json:8` `worktreeFingerprintSha256: e3b0c442…`；`docs/evidence/.../m7/v2-four-run.json` 同；`apk-verification-runs.json` note 与 manifest 已声明为 legacy | 若重新归档/重建，写入修正指纹；若保留历史，建议在报告字段增加 `historicalLegacyFingerprint: true` 并在任何聚合入口显式排除历史记录，避免被 `aggregate_final_evidence.py:281-282` 空串拒绝 |
| 5 | **低（P3）** | F4 归一化对 `requestedLatencySamples` 仍 `?? latencySamples` 回退，缺失该字段且 `latencySamples=50` 时会通过；运行时 fragment 未覆盖“缺失 requestedLatencySamples” | `performance-manager.uc:2992`、`:5029`；`tests/benchmark_ingest_runtime.uc.frag:75-101` 仅覆盖 missing probe/unknown probe/requested=40/interval=100 | 去掉 `?? m.latencySamples` 回退（或仅限明确 legacy 证据开关），在 `benchmark_ingest_runtime.uc.frag` 增加 `delete methodology.requestedLatencySamples` 用例并重跑 CI |
| 6 | **低（P3）** | 10s 下限仅限 rate-limit evidence CLI；companion 通用 CLI 仍接受 1–60s；且 `openwrt_local_benchmark_runtime_test.py` 仍用 `--seconds 3`，按 v2 会失败 | `companion/pm_companion_agent.py:759` `choices=range(1,61)`；实测 parser 接受 `--seconds 9`；`scripts/openwrt_local_benchmark_runtime_test.py:144` `"--seconds", "3"`；`companion/pm_companion_agent.py:cmd_client` 在 `latency_evidence_valid=false` 时返回 2 | 若期望全局下限，调整 companion client 的 choices/校验或注明仅限 rate-limit CLI；将 local benchmark 脚本改为 `--seconds 10`（或标记 legacy/移除），避免其声称可运行却必然失败 |

### 结论建议

- F1–F6 的**代码修复与测试（含 F4 真实 ucode 运行时、F3 CI dirty 修复、F5 真实 iperf3、F2 12 目标绑定与字节、F6 幂等声明）均已核验通过**。
- **但不能按当前 HEAD 直接作为「稳定基础版源码候选（non-promotable）」收口**：至少先完成 #1（push CI 重跑全绿）、#3（PR static 绑定源提交）与 #2（当前源构建证据刷新或明确历史范围限定）；#4–#6 可随下一轮清理但不单独阻断 non-promotable 源码候选。完成 #1–#3 后，可收口为 non-promotable stable-base source candidate（仍保留 PM 2.0 `NOT_COMPLETE`、tail ratio 1.121 > 1.10、1.10 门限未改等既有声明）。
