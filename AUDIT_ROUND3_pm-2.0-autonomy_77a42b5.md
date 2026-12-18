# 第三轮全量审计报告 — luci-app-performance-manager `work/pm-2.0-autonomy`

- 审计对象：`77a42b539908f173b6158b97655ac2be5c9078b5`（父提交/源提交 `613b48f3e412d1fa02cc1a9c33085640baa2f60e`，源 tree `f286f2d58b22ab8e72456299d3906dc9ccfb4dd3`）
- 审计方式：只读。`git fetch origin refs/heads/work/pm-2.0-autonomy` 后在独立 worktree `/tmp/pm2-audit-wt` 检出 `77a42b5`；未修改、未提交、未 push 目标仓库。主工作区 `/workspace/luci-app-performance-manager-pneppozr` 保持在原分支 `trae/agent-0e989da710e61d3c`。
- 审计快照时间：`2026-12-18T19:35:38Z`；收尾复查 `2026-12-18T19:37:10Z`（2026-12-19 03:37 Asia/Shanghai）
- 审计环境限制：本机无 `iperf3` / `ping`，无法本地复跑 `companion_rate_limit_runtime_test.py`；该脚本由 push CI run `50369491085` 的 `static` job 真实执行并上传了 artifact（见 §D）。

## 0. 总结论（先给结论）

**可作为「稳定基础版源码候选（stable base source candidate, non-promotable）」的源码候选，但不能作为 Stable / PM 2.0 发布候选，且当前还不能签认“全部门禁通过的发布候选”。**

- 源码级事实成立：`make test` 393 tests / 0 failures / 3 skipped（skipped 为 macOS 专用 harness）；`make audit` 在 HEAD `77a42b5` 上两次复跑 7 个生成文件逐字节一致；6 个源文件哈希、`SHA256SUMS` 10 个条目全部匹配；push CI run `50369491085` 3/3 job 全部 success 且无 skipped；Rate-limit 在静态契约/Core/脚本/CI 四处主口径一致，CI artifact 真实 PASS（39 个窗口内样本）。
- 发布文档整体口径诚实：`non-promotable`、PM 2.0 `NOT_COMPLETE`、尾延迟比值 1.121 > 1.10、Plan 链 BLOCKED、1.10 门限未改，与代码 `performance-manager.uc:7459` 一致，未发现把该候选包装成 Stable/PM 2.0 完成或调低门限的表述。
- **阻断/待办**：
  1. **[高 F1]** push CI `static` 上传的权威审计 artifact 将 `pmCommitSha` 写成了 `77a42b5…`（证据提交），而不是 manifest/README 宣称的源提交 `613b48f…`；原因是 CI shallow checkout 导致 `final_audit.py` 的 snapshot-child 回溯失效。与 `docs/FINAL_AUDIT.json:17` 的“current same-SHA CI artifacts are authoritative”及 manifest 绑定声明相矛盾。
  2. **[中 F2 / 审计时 pending]** Build OpenWrt push run `50369490927` 在审计收尾（19:37:10Z）仍 `in_progress`：12 个目标 11 success / 1 in_progress（25.12.6 x86 apk）；**必须标 pending，不得算通过**。`docs/apk-verification.json` 来自 run `50356257974`（HEAD `855fbff`，tree `4b3a6c4…`），不是源提交 `613b48f`（tree `f286f2d…`）的同 commit 构建；包 payload 在 `d378378..613b48f` 未变、字节哈希可对上，但严格同 commit APK 验证仍缺，需等本次 Build 完成后再归档。
  3. **[中 F3]** 证据链 worktree 指纹弱且不一致：`worktreeFingerprintSha256 = e3b0c442…b855` 是空字符串 SHA-256，任何干净 checkout 都相同；CI `authorization-runtime.json` 又记录了 `sourceWorktreeDirty=true` / `sourceWorktreeSha256=a26cc…`，与同 job `rill-core-integration.json` 的 clean/`e3b0…` 冲突（authorization 脚本未复用 `source_identity.py` 的排除集）。
  4. **[中 F4]** Core ingest 的 caliber 校验以 `method.latencyProbe == 'icmp-echo-during-iperf'` 为条件（`performance-manager.uc:3036`）；缺失或其它 `latencyProbe` 的 envelope 可绕过 `loaded-latency-caliber-mismatch` / `insufficient-loaded-latency-samples`，与 schema `const`（`companion-measurement.schema.json:85-103`）和文档“缺少预热字段按无效处理”不完全一致；Verified Plan 门（`:7448-7450`）另外漏了 `requestedLatencySamples==50` / `latencyIntervalMs==200` 精确校验（仅依赖 ingest）。
  5. **[低 F5]** `companion_rate_limit_runtime_test.py` 的 `--seconds` 允许 `1..10`（`:40`），并未硬性要求 ≥10；manifest/README 说“shorter windows fail closed”不严谨（9 s 窗口理论上仍有约 35 个窗口内样本，可满足 ≥30）。
  6. **[低 F6]** manifest 的 `auditIdempotent` 写“at source commit 613b48f reproduces tracked audit files byte-identically”（`manifest.json:33`），但在源提交 `613b48f` 自身 checkout 上运行 `make audit` 会改写 4 个已跟踪文件；幂等复跑成立的是 HEAD `77a42b5` 快照提交，不是源提交本身。

---

## 1. 证据与提交/代码树绑定核对

### 1.1 提交与 tree

```text
$ git show -s --format='commit=%H%ntree=%T%nparents=%P' 77a42b539908f173b6158b97655ac2be5c9078b5
commit=77a42b539908f173b6158b97655ac2be5c9078b5
tree=89dd780b620083411c89b1ef88b7a2498de44ce8
parents=613b48f3e412d1fa02cc1a9c33085640baa2f60e

$ git show -s --format='commit=%H%ntree=%T' 613b48f3e412d1fa02cc1a9c33085640baa2f60e
commit=613b48f3e412d1fa02cc1a9c33085640baa2f60e
tree=f286f2d58b22ab8e72456299d3906dc9ccfb4dd3
```

- `613b48f^{tree}` = `f286f2d…`，与 `docs/evidence/pm2-v2-2026-12-18/manifest.json:14` 的 `sourceTreeSha` 及 README:7 一致。
- HEAD `77a42b5` 的 tree 是 `89dd780…`；相对 `613b48f` 只改动 13 个生成审计/证据路径（`docs/FINAL_AUDIT.*`、`docs/source-audit.json`、`docs/HOST_SYNTAX_REPORT.json`、`docs/apk-verification.json`、`docs/evidence/pm2-v2-2026-12-18/**`），全部属于 `final_audit.py:28-49` 定义的 `GENERATED_EVIDENCE_PATHS` 或 `docs/evidence/`，**按仓库策略属于 snapshot child，不改变源 tree**。核验命令：

```text
$ git diff --name-only 613b48f… 77a42b5
docs/FINAL_AUDIT.json
docs/FINAL_AUDIT.md
docs/HOST_SYNTAX_REPORT.json
docs/apk-verification.json
docs/evidence/pm2-v2-2026-12-18/README.md
docs/evidence/pm2-v2-2026-12-18/SHA256SUMS
...（共 13 个路径，全部为生成审计或 docs/evidence/**）
```

### 1.2 `evidenceFirstCommittedIn` 与首次提交

```text
$ git log --diff-filter=A --format='%H %s' -- docs/evidence/pm2-v2-2026-12-18/README.md
1f8569f9908a91da23467b74495ea42d0e3b6757 docs(audit): refresh snapshot and commit closure evidence for c185543

$ git show --stat 1f8569f
docs/FINAL_AUDIT.json, FINAL_AUDIT.md, RESOURCE_BUDGET.json,
docs/evidence/pm2-v2-2026-12-18/{README.md,manifest.json,m7/v2-four-run.json,m9/device-final-state.json},
docs/source-audit.json
```

`1f8569f` 确实首次引入该证据目录的 README/manifest/m7/m9；该提交只改生成审计文件与 `docs/evidence/**`，未改源代码，与 `manifest.json:12-13` 的描述一致。

### 1.3 证据目录 `SHA256SUMS`

```text
$ (cd docs/evidence/pm2-v2-2026-12-18 && sha256sum -c SHA256SUMS)
apk-verification-r37-historical.json: OK
apk-verification-run50336484477.json: OK
apk-verification-run50356257974.json: OK
apk-verification-runs.json: OK
artifacts.json: OK
m7/v2-four-run.json: OK
m9/device-final-state.json: OK
manifest.json: OK
rate-limit-runtime-local.json: OK
README.md: OK
```

10 个条目全部 OK；`SHA256SUMS` 自身不在清单内（常规做法）。目录内 `git ls-files` 恰为上述 10 个文件 + `SHA256SUMS`，无遗漏。

### 1.4 manifest 中 6 个源文件哈希

全部逐条复算一致：

```text
e82534cccc5b11fa45fd06a3f586fb9a126bd6576e09d10594b55df0214fc6f2  package/performance-manager-loopback-endpoint/files/usr/sbin/performance-manager-loopback-endpoint
ee419c1880477ad75690a16ad74a57156a0cec64118b496c866472f95b575852  companion/pm_companion_agent.py
c30e3dcb9f4c434026897de2b3e5434a2e589017d39f8b4e7cdf753dd80a4933  package/performance-manager/files/usr/sbin/performance-manager.uc
5cb616403981884ab69c7f047c333cf73b033e83891b77e3be6f718db858d78c  contracts/companion-measurement.schema.json
ccd25a99d47f3ab39195406c3eea6e1525ca60cb52db89e887ece3f94405e2f2  scripts/companion_rate_limit_runtime_test.py
49bf364e89f66e30a1f059e2a6982ffd85d7dc95b76f8e9331b9df658398c98f  .github/workflows/ci.yml
```

另外确认镜像文件逐字节一致：
- `companion/pm_companion_agent.py` == `package/performance-manager-loopback-endpoint/files/usr/libexec/performance-manager-loopback/pm_companion_agent.py`（`cmp` 返回 0）。
- `contracts/companion-measurement.schema.json` == `package/performance-manager/files/usr/share/performance-manager/schemas/companion-measurement.schema.json`（`cmp` 返回 0）。

### 1.5 worktree 指纹问题（F3）

```text
$ python3 - <<'PY'  # source_identity(Path('.'))
{"head": "77a42b539908f173b6158b97655ac2be5c9078b5",
 "worktreeDirty": false,
 "worktreeFingerprintSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"}
```

- `e3b0c442…b855` 正是 `sha256("")`。`scripts/source_identity.py:69-83` 只哈希 `git diff` 与未跟踪文件；干净工作区 diff 为空、无未跟踪文件，所以**任意干净的源码 tree 都得到同一个 e3b0 指纹**。manifest:8 / README:12 把它当作“identifies the audited source tree”的指纹并不成立；真正绑定树的是 manifest:14 的 `sourceTreeSha`，但该字段没有进入 `rill-runtime.json` / `rill-provenance.json` / `rill-core-integration.json` 等运行时证据（它们只有 `sourceTree.head` 与 `e3b0` 指纹）。
- 同一份证据链里 `authorization-runtime.json`（见 §B artifact 内容）写：
  ```json
  "sourceCommitSha": "77a42b539908f173b6158b97655ac2be5c9078b5",
  "sourceWorktreeDirty": true,
  "sourceWorktreeSha256": "a26cc675213aa577cc8d624e01757a40d504829257d7322fdba15fd422105164"
  ```
  与同 job 的 `rill-core-integration.json` 的 `worktreeDirty:false` / `e3b0…` 冲突。原因是 `scripts/authorization_runtime_test.py:58-78` 自行计算指纹：不带 `source_identity.py` 的排除集，把 `rill-runtime-input/`、`production-evidence/` 等 job 产物算作未跟踪文件；而 `rill-core-integration.json` 使用 `source_identity.py`（排除 `rill-runtime-input/**`、`production-evidence/**` 等）。`authorization-runtime.json` 只被上传在 artifact 中，未再进入 `aggregate_final_evidence.py` 的 required 列表，因此没有让证据聚合 FAIL，但证据链内部已不自洽。

---

## 2. push CI run `50369491085` 逐 job 核对

### 2.1 run 级

```text
$ gh api repos/hello-yunshu/luci-app-performance-manager/actions/runs/50369491085 \
  --jq '{id,head_sha,head_branch,event,status,conclusion,run_attempt,created_at,updated_at}'
{"id":50369491085,"head_sha":"77a42b539908f173b6158b97655ac2be5c9078b5",
 "head_branch":"work/pm-2.0-autonomy","event":"push","status":"completed",
 "conclusion":"success","run_attempt":1,
 "created_at":"2026-12-18T19:16:19Z","updated_at":"2026-12-18T19:27:07Z"}
```

- 结论：**run 级 completed / success**，event=push，attempt=1，head SHA 正确。
- 3 个 job，全部 `completed success`；无 failed / cancelled / skipped job。

### 2.2 job 级（3/3 success）

| job | job id | 状态/结论 | 起止时间 (UTC) | 步骤核对 |
|---|---|---|---|---|
| `static` | 155392329818 | completed / success | 19:16:26 – 19:17:18 | 14 个步骤全部 completed success（含 `Run make audit`、`LuCI JavaScript syntax and render smoke`、`Companion rate-limit runtime check`、两个 upload artifact 步骤）；无 skipped |
| `rill-runtime-v3` | 155392943454 | completed / success | 19:19:05 – 19:19:14 | 8 个步骤全部 completed success；无 skipped |
| `production-core-rill-integration` | 155394181560 | completed / success | 19:26:43 – 19:27:06 | 10 个步骤全部 completed success（含 raw Core/Runtime、authorization runtime、Verified Plan/autonomy/budget/telemetry/provider/benchmark ingest/rill status/rill outcome 等 real-ucode 运行与上传）；无 skipped |

关键步骤/原始输出：
- `static` 第 8 步 `Companion rate-limit runtime check`：`success`，19:16:54 – 19:17:14；命令正是
  `sudo python3 scripts/companion_rate_limit_runtime_test.py --seconds 10 --cap-mbps 2 --output rate-limit-runtime.json`；
  日志 / artifact `companion-rate-limit-evidence` (id 17260380025) 输出：
  ```json
  {"verdict":"PASS","scope":"local-loopback-rate-limiter-only","forwardingPathEvidence":false,
   "capMbps":2,"durationSeconds":10,"maxPayloadBytes":2500000,"observedPayloadBytes":2621440,
   "latencyCaliber":{"requestedLatencySamples":50,"latencyIntervalMs":200,
                     "latencyWarmupDiscardMs":2000,"minimumValidSamples":30},
   "latencySamplesInTrafficWindow":39,"latencyEvidenceValid":true,"agentReturnCode":0,"agentStderr":""}
  ```
- `static` 日志第 191 行 `PASS: all GitHub Actions refs are readable and non-dynamic`；第 414–429 行即上述 rate-limit PASS；第 454–460 行成功上传 artifact。
- `production-core-rill-integration` 日志尾部可见 `BENCHMARK_INGEST_RUNTIME PASS failures=0`、`PROVIDER_ELIGIBILITY_RUNTIME PASS failures=0`、`RILL_STATUS_CACHE_RUNTIME PASS failures=0`、`RILL_OUTCOME_TIME_RUNTIME PASS failures=0`、`TELEMETRY_RUNTIME 5 passed 0 failed` 等。
- 产物核对：
  - `rill-runtime-v3-evidence` (17258829515)：`rill-runtime.json` verdict PASS、`rill-provenance.json` provenanceVerdict PASS、`final-release-evidence.json` scope=rill-runtime、rcVerdict/overallVerdict=PASS；`pmCommitSha=77a42b5`，`runtimeSha256=e576d3…`，runtime 版本 1.5.6，upstream `1e962a8…`。
  - `production-core-rill-integration-evidence` (17260550879)：`rill-core-integration.json` PASS（`runtimeVersion 1.5.6`、`runtimeSha256 e576d3…`、`pmCommitSha 77a42b5`、`sourceTree.head 77a42b5`、`worktreeDirty false`、run 50369491085/1）；`authorization-runtime.json` PASS 但出现 F3 的 dirty 指纹不一致；所有 `.log` 均 PASS/0 failed。
  - `source-audit-evidence` (17260045063)：包含 `FINAL_AUDIT.json/md`、`source-audit.json`、`SOURCE_GATES.json`、`HOST_SYNTAX_REPORT.json`、`RESOURCE_BUDGET.json`、`rill-integration-status.json`；内容与 tracked snapshot 的差异见 F1。

### 2.3 run 级 vs check 级

- **run 级**：push CI run `50369491085` success；另外同 SHA 的 PR CI run `50369500940` 也 completed/success（非本次要求的 push run，但会合并进 check-runs）。
- **check 级**（`GET /commits/77a42b5/check-runs`，审计快照 19:35:38Z）：
  - 共 32 个 check-runs：`completed/success` 18、`in_progress` 13、`queued` 1；来源是 5 个 suite / 5 个 run：
    - CI push run 50369491085（suite 136125478062）：`static`、`rill-runtime-v3`、`production-core-rill-integration` 3 个 success；
    - CI PR run 50369500940（suite 136125507340）：同名 3 个 check-run 也 success（与 push run 重名，不能把 6 个都算作 push run 的 job）；
    - Build OpenWrt push run 50369490927（suite 136125477614）：12 个 `openwrt-sdk-build` check-runs，快照时 10 success、2 in_progress（收尾 19:37:10Z 为 11 success、1 in_progress）；
    - Build OpenWrt PR run 50369500754（suite 136125506831）：12 个 check-runs 未完成（queued/in_progress）；
    - Real LuCI UI PR run 50369500774（suite 136125506909）：`real-luci-ui (en)` in_progress、`real-luci-ui (zh_cn)` queued。
  - `GET /commits/77a42b5/status` 返回 `{"state":"pending","total_count":0}`：仓库未使用 legacy commit status，只有 check-runs；不能把它读成失败，但也不能宣称整 SHA 的 check 级全绿。
- **skipped 计数**：push CI run `50369491085` 的 3 个 job 及其所有步骤中 **没有任何 skipped**；3 个 job 全部实际执行成功。PR run / Build / UI 的未完成项不计为通过。

---

## 3. Build OpenWrt run `50369490927` — 12 目标矩阵（单独列示，pending 不计通过）

- 审计对象 run：`50369490927`，event=push，head `77a42b539908f173b6158b97655ac2be5c9078b5`，run_attempt=1。
- **审计收尾状态（19:37:10Z）：`status=in_progress`, `conclusion=null`, `updated_at=2026-12-18T19:16:42Z`。**
- 12 个 `openwrt-sdk-build` job：**11 completed/success，0 failed，1 仍 in_progress**（19:35:38Z 快照时为 10 success / 2 in_progress）；未结束前不计通过：

| 目标 (OpenWrt/target/subtarget/arch/pkg) | 状态 | 结论 | 完成时间 (UTC) |
|---|---|---|---|
| 24.10.8 armsr armv8 aarch64_generic ipk | completed | success | 19:27:30 |
| 24.10.8 bcm27xx bcm2711 aarch64_cortex-a72 ipk | completed | success | 19:26:54 |
| 24.10.8 bcm27xx bcm2712 aarch64_cortex-a76 ipk | completed | success | 19:29:45 |
| 24.10.8 ipq40xx generic arm_cortex-a7_neon-vfpv4 ipk | completed | success | 19:26:36 |
| 24.10.8 mediatek filogic aarch64_cortex-a53 ipk | completed | success | 19:31:44 |
| 24.10.8 x86 64 x86_64 ipk | completed | success | 19:29:30 |
| 25.12.6 armsr armv8 aarch64_generic apk | completed | success | 19:32:23 |
| 25.12.6 bcm27xx bcm2711 aarch64_cortex-a72 apk | completed | success | 在 19:33:59Z–19:35:38Z 之间完成 |
| 25.12.6 bcm27xx bcm2712 aarch64_cortex-a76 apk | completed | success | 19:28:36 |
| 25.12.6 ipq40xx generic arm_cortex-a7_neon-vfpv4 apk | completed | success | 19:33:29 |
| 25.12.6 mediatek filogic aarch64_cortex-a53 apk | completed | success | 在 19:35:38Z–19:37:10Z 之间完成 |
| 25.12.6 x86 64 x86_64 apk | **in_progress** | — | — |

- 最初快照（19:29Z 左右）只有 4/12 success；19:33:59Z 为 9/12 success；19:35:38Z 为 10/12 success（`bcm2711 apk` 在两次快照间完成）；19:37:10Z 为 11/12 success（`mediatek apk` 完成）。**由于 run 尚未结束且尚余 1 个目标（25.12.6 x86 apk）未完成，本轮审计明确标为 pending，不计为通过**；只有在 run 结束后对 12 个 job 及其 `final-release-evidence` / `apk-verification` 产物逐项核对，才能将 12-target 矩阵记为 PASS。
- 同 SHA 的 PR Build run `50369500754` 亦未完成（queued/部分 queued），同样不计通过。
- 另：run `50369490927` 的 `final-release-evidence` job 依赖 12 个矩阵 job，尚未出现；因此当前 HEAD `77a42b5` 尚无同 run 的 APK 验证归档。

---

## 4. Rate-limit 口径：契约 / Core / 脚本 / CI 四处一致性

| 位置 | 取值/行为 | 证据 |
|---|---|---|
| 契约 schema | `latencyProbe const icmp-echo-during-iperf`；`requestedLatencySamples const 50`；`latencyIntervalMs const 200`；`latencySamples minimum 30`；`latencyWarmupDiscardMs minimum 2000` | `contracts/companion-measurement.schema.json:75-117`；包内镜像逐字节一致 |
| Companion/Endpoint worker | 常量 50 / 200 / 2000 / 30；endpoint worker `assert_latency_evidence_sufficient()` 校验 50/200、warmup≥2000、samples≥30、`latencyEvidenceError` 拒绝；companion 默认值 50/200/2000/30 | `companion/pm_companion_agent.py:36-39`；`package/.../performance-manager-loopback-endpoint:25-29,298-310`；`tests/test_loopback_endpoint_worker.py:37-69` |
| Core ingest | 对 `latencyProbe == 'icmp-echo-during-iperf'` 的 envelope：`requestedLatencySamples != 50 || latencyIntervalMs != 200` → `loaded-latency-caliber-mismatch`；`latencySamples < 30 || latencyWarmupDiscardMs < 2000` → `insufficient-loaded-latency-samples` | `performance-manager.uc:3032-3041` |
| Core Verified Plan 门 | 要求 control/candidate probe 均为 `icmp-echo-during-iperf`、samples≥30、duration≥8、warmup≥2000；**未检查 requested=50/interval=200** | `performance-manager.uc:7448-7450` |
| 脚本 | 默认 `--seconds 10`、`--cap-mbps 2`；调用 companion `--latency-samples 50 --latency-interval-ms 200`；校验 `latency_samples >= 30`、methodology 50/200/2000、budget、`agentReturnCode == 0`；**`--seconds` choices=1..10** | `scripts/companion_rate_limit_runtime_test.py:36-40,64-74,96-116` |
| CI | `static` job 安装 iperf3/iputils-ping，执行 `sudo python3 ... --seconds 10 --cap-mbps 2 --output rate-limit-runtime.json`，上传 artifact | `.github/workflows/ci.yml:37-56`；run 50369491085 `static` step 8 success；artifact 17260380025 PASS，39 样本 |

一致性结论与缺口：

1. **主路径一致**：50×200 ms、2000 ms 预热、≥30 样本、`candidate p95 / control p95 <= 1.10`（`performance-manager.uc:7459`）在契约、Companion/Endpoint、Core ingest、脚本、CI 五处主路径一致；CI 实测 39 个窗口内样本 PASS。
2. **F4a（中）**：`companion_evidence_valid()` 的 caliber 校验被 `if (method.latencyProbe == 'icmp-echo-during-iperf')` 包裹（`:3036`）。如果 envelope 的 `methodology.latencyProbe` 缺失或为其它字符串，该 `if` 直接跳过：
   - `requestedLatencySamples=10, latencyIntervalMs=1000, latencyWarmupDiscardMs=0, latencySamples=8` 这类 v1 字段不会被报 `loaded-latency-caliber-mismatch`/`insufficient-loaded-latency-samples`；
   - `balanced`/`latency` goal 仍有 `latencyMedianMs/P95Ms > 0` 检查（`:3030`），但该检查不校验来源口径；
   - `throughput` goal 连 median/p95 都不要求（`:3030` 只覆盖 latency/balanced）。
   因此 Core 并没有像 schema `const` 那样对所有 companion envelope 强制固定口径；与 README:50（“样本不足 30 或缺少预热字段的证据按无效处理”）、`docs/BENCHMARK_PROTOCOL.md:22-23`、closure DoD A5 的表述不完全相符。好的一面是 Verified Plan 晋升门 `loaded_latency` 仍强制要求 probe 为 `icmp-echo-during-iperf`（`:7448`），非该 probe 的会话不能进入 Verified Plan 晋升；但 benchmark 结算/奖励路径仍可能接受非口径 envelope。最小修复：在 `companion_evidence_valid()` 无条件要求 `method.latencyProbe == 'icmp-echo-during-iperf'`、`requestedLatencySamples == 50`、`latencyIntervalMs == 200`、`latencySamples >= 30`、`latencyWarmupDiscardMs >= 2000`（或按 schema 校验），并在 `tests/benchmark_ingest_runtime.uc.frag` 增加“缺失/错误 latencyProbe”反例。
3. **F4b（低）**：Verified Plan 门 `performance-manager.uc:7448-7450` 只校验 probe/samples/duration/warmup，不校验 `requestedLatencySamples==50`、`latencyIntervalMs==200`；正常会话受 ingest 约束，但手工迁移/旧状态会话/测试直接构造会话时可绕过。最小修复：在 `loaded_latency` 条件中追加 `cm.requestedLatencySamples==50 && nm.requestedLatencySamples==50 && cm.latencyIntervalMs==200 && nm.latencyIntervalMs==200`。
4. **F5（低）**：脚本 `--seconds` 允许 1..10（`:40`），仅靠样本数 ≥30 间接拒绝过短窗口；9 s 窗口（2 s 预热后 7 s）在 200 ms 间隔下约有 35 个样本，理论上会 PASS，与脚本 docstring:10、manifest:108、README:41 的“shorter windows fail closed”不完全一致。最小修复：把 `choices` 收紧为 `(10,)` 或显式要求 `args.seconds >= 10`；若保留可调窗口，则改文档为“fails closed when fewer than 30 in-window samples”。
5. **本地复跑限制**：审计沙箱无 `iperf3`/`ping`（`command not found`），无法本地重放 `rate-limit-runtime-local.json` 的 40 样本运行；但同一脚本同一参数已在 CI push run 真实执行并 PASS（39 样本），且 `rate-limit-runtime-local.json` 记录的值与脚本输出结构一致。本地该项标为“未独立复跑（环境缺 iperf3/ping）”，不把本地证据文件本身当作独立复核。

---

## 5. `make test` / `make audit` 幂等性复跑

### 5.1 `make test`（HEAD `77a42b5` 独立 worktree）

```text
$ make test > /tmp/make_test.log 2>&1; echo rc=$?
rc=0
Ran 393 tests in 16.706s
OK (skipped=3)
```

- 393 tests，0 failures，3 skipped；3 个 skipped 均为 `test_local_validation` 的 `'the local-macos evidence harness is exercised on macOS hosts'`（`tests/test_local_validation.py`），与 manifest:30“393 tests, 0 failures, 3 skipped”一致。skipped 不折抵通过，但这里是 macOS-only harness，Linux 上不适用；已在报告中明示。
- `make audit` 内部也会执行同一 `unittest discover`；两次 `make audit` + 一次显式 `make test` 合计 3 次执行，均为 393 / 0 fail / 3 skipped。

### 5.2 `make audit` 在 HEAD `77a42b5`

```text
$ sha256sum docs/FINAL_AUDIT.json docs/FINAL_AUDIT.md docs/source-audit.json docs/SOURCE_GATES.json docs/HOST_SYNTAX_REPORT.json docs/RESOURCE_BUDGET.json docs/rill-integration-status.json > before.sha
$ make audit >/tmp/audit_run1.log 2>&1; echo rc=$?
rc=0
$ sha256sum ... > after1.sha; diff -u before.sha after1.sha && echo IDENTICAL1
IDENTICAL1
$ make audit >/tmp/audit_run2.log 2>&1; echo rc=$?
rc=0
$ sha256sum ... > after2.sha; diff -u after1.sha after2.sha && echo IDENTICAL2
IDENTICAL2
$ git status --porcelain
（空）
```

- HEAD `77a42b5` 上 `make audit` 两次均 rc=0，7 个生成文件逐字节不变，工作区保持干净；`FINAL_AUDIT.json` 中 `pmCommitSha=613b48f…`、`releaseScope=stable-base-source-candidate-non-promotable`、`pm20AutonomyVerdict=NOT_COMPLETE`、`sourceCandidateVerdict=PASS`、`functionalIntegrationVerdict=NOT_EVALUATED`、`stableReleaseVerdict=NOT_EVALUATED`。
- 单项门禁输出：`CONTRACT VALIDATION PASSED: 5 profiles, 16 schema examples, 30 ubus methods, full zh_Hans literal coverage`；`HOST_SYNTAX_REPORT` 84 checks / errorCount 0；`SOURCE_GATES` allPassed true（16 phases）；`scripts/check_release_consistency.py` 输出 `PASS: source, Core schemas, package releases, README, changelog, release checklist, and LuCI footer metadata agree`。

### 5.3 `make audit` 在源提交 `613b48f`（F6）

在独立 worktree 检出 `613b48f` 后运行：

```text
$ git worktree add --detach /tmp/pm2-613 613b48f…
$ cd /tmp/pm2-613 && make audit; echo rc=$?
rc=0
$ git status --porcelain
 M docs/FINAL_AUDIT.json
 M docs/FINAL_AUDIT.md
 M docs/HOST_SYNTAX_REPORT.json
 M docs/source-audit.json
```

- 源提交 `613b48f` 自身 tree 上的已提交审计快照仍是 `d378378` 时代（`docs/FINAL_AUDIT.json` 的 `pmCommitSha=d378378…`，缺少 `releaseScope/pm20AutonomyVerdict` 字段）；`613b48f` 修改了 `scripts/final_audit.py` 与 `scripts/ucode_declaration_order.py`，但快照刷新实际落在子提交 `77a42b5`。因此在 `613b48f` 上 `make audit` **不是逐字节幂等**（改写 4 个已跟踪文件）；在 HEAD `77a42b5` 上才是。manifest:33 的 `auditIdempotent` 表述“make audit at source commit 613b48f reproduces tracked audit files byte-identically”不准确，建议改为“at HEAD snapshot commit 77a42b5 reproduces tracked snapshot byte-identically; source commit 613b48f does not contain the refreshed snapshot”。

---

## 6. `docs/apk-verification.json` 归档映射核对

### 6.1 归档关系

- `docs/apk-verification.json` 与 `docs/evidence/pm2-v2-2026-12-18/apk-verification-run50356257974.json` 逐字段完全相等（`a == b` 为 True）：
  - `pmCommitSha=855fbff3184acedaf359d192627f141abadd8b3f`，`sourceTree.head=855fbff…`，`workflowRunId=50356257974`，`verdict=PASS`，`failures=[]`。
  - 包记录：Core `1.1.2-r112` `1f81ebd…`、unified `1.1.2-r112` `11e8d61…`、endpoint `1.1.2-r17` `c370921…`、Rill glue `1.1.2-r1` `495b37a…`、Runtime `1.5.6-r8` `896f876…`、Manager `1.0.0-r6` `e4d93fa…`、split LuCI `1.1.2-r52` `86c6fcc…`。
- 两个被引用 run 的 GitHub API 核对：

```text
50336484477: event=push, head_sha=d3783789cd51025b09024d1b36c3f5f97a559a1e, status=completed, conclusion=success
  作业：12 个 openwrt-sdk-build 全部 success；final-release-evidence success；Release assembly dry-run success
50356257974: event=push, head_sha=855fbff3184acedaf359d192627f141abadd8b3f, status=completed, conclusion=success
  作业：12 个 openwrt-sdk-build 全部 success；final-release-evidence success；Release assembly dry-run success
```

- 两份归档报告逐包比较：
  - `performance-manager`、`luci-app-performance-manager-all`、`performance-manager-loopback-endpoint`、`performance-manager-rill`、`rill-runtime`、`rill-runtime-manager` 所有字段完全一致；
  - `luci-app-performance-manager` 仅 `sha256` 不同（`b2d5446…` vs `86c6fcc…`），`pkgver=1.1.2-r52`、`depends`、`status`、`verdict` 等其余字段完全一致。`apk-verification-runs.json` 的描述“Core r112, unified r112, endpoint r17, Rill glue r1 and Runtime 1.5.6-r8 byte-identical; split LuCI differs byte-wise with same pkgver/dependencies and PASS verdict”与实际相符。
- `artifacts.json` 声称 12 目标 endpoint IPK/APK 各自字节一致；从 run `50356257974` 实际下载 12 个 `pm-packages` artifact 并校验 endpoint 文件：
  - 6 个 24.10.8 IPK 全部 `496ddb14a614fb8124da195fb6902f8e96e63dd5aca849e746a278b9493fe9fd`（与 artifacts.json 每条一致）；
  - 6 个 25.12.6 APK 全部 `c37092150ab747bc2ee1024945478ab0045692511679f5e269d57ae57884d127`（与 artifacts.json 每条一致）。
- 历史 r37 报告：`apk-verification-r37-historical.json` 是 `{historical:true, historicalReason:"...unknown commit (pmCommitSha='unknown')...", sourceReport:{...pmCommitSha:"unknown", verdict:"PASS"}}` 包装，明确不用于 r112/r17；符合 `manifest.items[B4-r37]` 的 `historical` 标记。
- `artifacts.json` 的 sourceFingerprint 是 `d378378…`（tree `37eb8e4…`），run `50336484477`；`855fbff…` 相对 `d378378…` 的 diff 仅涉及 `docs/**`（`git diff --stat d378378 855fbff` 全部为 docs/FINAL_AUDIT、docs/apk-verification、docs/evidence/**），按 snapshot-child 策略确实与 d378378 同源树，故 artifacts.json 注记“same source tree; snapshot child differs only in generated/evidence paths”成立。

### 6.2 F2：与当前源提交的绑定缺口

- 源提交 `613b48f`（tree `f286f2d…`）相对 `d378378/855fbff` 改变了 `scripts/final_audit.py`、`scripts/ucode_declaration_order.py`、`scripts/companion_rate_limit_runtime_test.py`、`.github/workflows/ci.yml`、docs；因此 `855fbff` 的 tree 不是当前 `f286f2d…`。
- 有利事实：`git diff --name-only d378378 613b48f -- package contracts companion` 为空，包 payload 未变；`docs/apk-verification.json` 中 Core 源哈希 `c30e3dcb…` 与 manifest 6 文件哈希中的 Core 哈希一致，端点/统一包等字节哈希也与当前 package 文件一致。
- 但严格按“同 commit 构建 + APK 验证”口径，当前 HEAD `77a42b5` 的 `docs/apk-verification.json` 仍是父快照 `855fbff` 的归档；当前 HEAD 的 Build OpenWrt run `50369490927` 尚在运行（§3）。因此这属于 **pending / 同 commit 验证未闭合**，不能把 `855fbff` 的报告表述成当前 HEAD 的 12-target 构建已通过。最小动作：等 `50369490927` 完成后，把它产生的 `apk-verification.json` 与 `final-release-evidence.json` 归档进 `docs/evidence/...` 并更新 `SHA256SUMS`、`apk-verification-runs.json`（映射到 `77a42b5`/`613b48f`）。

---

## 7. 发布文档夸大 / 与实现不符表述核对

### 7.1 与实现一致的声明（通过项）

- 发布范围：README:55-63、README.en.md:56-66、CHANGELOG:3、RELEASE_CHECKLIST:30、closure DoD:7-11、FINAL_AUDIT.md:10-16、manifest:111 均明确 **stable base source candidate / non-promotable**，PM 2.0 **NOT_COMPLETE**（1.121 > 1.10，Plan 链 BLOCKED），未宣称 Stable 或 PM 2.0 完成。
- 1.10 门限未改：`performance-manager.uc:7459` `l1>l0*1.10`，`:7486` `worst_p95<=1.10`，与 `BENCHMARK_PROTOCOL.md:20`、README:49、manifest:releaseScope.promotionGate 一致；`613b48f` diff 未改该门限或阈值。
- `flow_offloading` 自动能力关闭、Runtime 保持 `pm.noop` 默认：Core 中 `pm.noop` 为默认/回退候选（`performance-manager.uc:5808,5826,6508,6551`），docs 声称“automatic capability disabled”未发现代码与之冲突；本项为源代码/文档 spot-check，未在真实设备上运行验证。
- 文档声明的 `NO_DEPS=1` 构建路径与 `verify_apks.py` 校验：`build-openwrt.yml:336-343,373-378,406-431` 与 README:62-63 / RELEASE_CHECKLIST:30 相符；但该 workflow 对当前 HEAD 的运行仍在进行（§3）。
- 未验证历史项（m7/m9 原始抓包缺失、C1/C3/D1/D2/D3）在 manifest 中均如实标 `recorded-summary-unverified`/`unverified`，README:60-72 与 closure DoD C/D/F 同样声明未验证，没有把它们冒充当前提交的新 PASS。

### 7.2 发现的不一致/夸大（汇总，均给出上文证据）

| ID | 严重级 | 位置 | 问题 | 最小修复 |
|---|---|---|---|---|
| F1 | **高** | `.github/workflows/ci.yml:19`（默认 shallow checkout）+ `.github/workflows/ci.yml:44`（`make audit`）+ `scripts/final_audit.py:87-106` | CI `static` 在 shallow checkout 中无法 `rev-parse HEAD^`，`source_commit()` 直接返回 HEAD `77a42b5`；上传的 `source-audit-evidence` 中 `FINAL_AUDIT.json`/`source-audit.json` 的 `pmCommitSha` = `77a42b5…`，而 tracked snapshot / manifest / README 宣称源提交 `613b48f…`（本地 `make audit` 输出 `613b48f`）。且 `FINAL_AUDIT.json:17` 称“current same-SHA CI artifacts are authoritative”，权威 CI artifact 反而归因到证据提交。 | 在 `static` job 的 checkout 设置 `fetch-depth: 0`（至少 `fetch-depth: 2`/足够回溯 snapshot children），并让 `source_commit()` 在父提交不可达且检测到 HEAD 为证据提交时 fail-closed；增加 shallow clone 回归测试。 |
| F2 | **中 / pending** | `docs/apk-verification.json`（`pmCommitSha=855fbff…`）、`docs/RELEASE_CHECKLIST.md:31`、`manifest.items[B4]`、Build run 50369490927 | 当前 HEAD 的同 commit Build/APK 验证未完成；已归档 APK 报告来自 `855fbff`（tree `4b3a6c4…`），不是源提交 `613b48f`（tree `f286f2d…`）。包 payload 未变、哈希可对上，`apk-verification-runs.json` 映射诚实，但严格同 commit 证据链仍缺。审计收尾 run `50369490927` 仍 in_progress（11/12 success，1 in_progress），不得算通过。 | 等 `50369490927` 完成后核对 12 job + `final-release-evidence` + 新 `apk-verification.json`，归档并更新 `SHA256SUMS`/映射；在完成前文档明确标注“current-HEAD Build pending”。 |
| F3 | **中** | `scripts/source_identity.py:54-83`、`docs/evidence/.../manifest.json:8`、`README.md:12`、`scripts/authorization_runtime_test.py:58-84`、CI artifact `production-core-rill-integration-evidence/authorization-runtime.json` | `worktreeFingerprintSha256=e3b0…` 是空串 SHA-256，对任何干净 tree 都相同，不能“identify the audited source tree”；同时 authorization 证据自定义指纹包含未排除的 `rill-runtime-input/`、`production-evidence/`，记录 `sourceWorktreeDirty=true` / `a26cc…`，与同 job `rill-core-integration.json` 的 false/`e3b0…` 矛盾。 | 让 `authorization_runtime_test.py` 复用 `source_identity.source_identity()`（同一排除集）；指纹算法纳入 `HEAD^{tree}`（或跟踪文件/排除后 tree 内容哈希）并写入所有证据；同步修正 README/manifest 对指纹含义的描述。 |
| F4a | **中** | `package/performance-manager/files/usr/sbin/performance-manager.uc:3036-3040` vs `contracts/companion-measurement.schema.json:85-103`、README.md:50、BENCHMARK_PROTOCOL.md:22-23 | Core ingest 的 caliber 校验仅在 `latencyProbe == 'icmp-echo-during-iperf'` 时执行；缺失/其它 probe 的 envelope 可绕过 50/200 精确校验及 ≥30/≥2000 校验，与 schema `const` 和文档“缺少预热字段按无效处理”不一致（Verified Plan 晋升门虽有 probe 检查，但 benchmark 结算/奖励路径仍可能接收）。 | 在 `companion_evidence_valid()` 无条件强制 `latencyProbe == 'icmp-echo-during-iperf'` + 50/200 + ≥30 + warmup≥2000，或按 schema 校验 envelope；在 `tests/benchmark_ingest_runtime.uc.frag` 增加缺失/错误 probe 反例。 |
| F4b | **低** | `performance-manager.uc:7448-7450` | Verified Plan 的 `loaded_latency` 只检查 probe/samples≥30/duration≥8/warmup≥2000，未检查 `requestedLatencySamples==50`、`latencyIntervalMs==200`；正常会话靠 ingest 拦截，直接构造/遗留会话可绕。 | 在 `loaded_latency` 中追加 control/candidate 的 50/200 精确匹配，并加 ucode 测试。 |
| F5 | **低** | `scripts/companion_rate_limit_runtime_test.py:10,40`、`manifest.json:108`、`README.md:41` | 脚本接受 `--seconds` 1..10，未强制 ≥10；“shorter windows fail closed”只靠样本数≥30 间接成立，9 s 窗口约 35 个样本理论上可通过。 | 收紧 `choices` 为 `(10,)` 或校验 `args.seconds >= 10`；或把文档改为“窗口内有效样本 <30 时 fail closed”。 |
| F6 | **低** | `docs/evidence/.../manifest.json:33` | “make audit at source commit 613b48f reproduces tracked audit files byte-identically”与事实不符：在 `613b48f` checkout 运行 `make audit` 会改写 4 个已跟踪文件（FINAL_AUDIT.json/md、HOST_SYNTAX_REPORT.json、source-audit.json）；只有 HEAD `77a42b5` 上幂等。 | 修正 manifest 措辞为“at HEAD 77a42b5 snapshot commit reproduces tracked files byte-identically；613b48f tree 自身不含刷新后快照”，或按流程在源提交重生成快照。 |

> 说明：F1/F2/F3 属于证据链/归因/同 commit 构建闭合问题，不改变 package 运行时字节，但会影响“可发布的发布候选”签认；F4/F5/F6 属于代码边界/文档精度问题，已给出最小修复。未发现私改 1.10 门限、伪造 PASS、跳过 CI（push CI run 无 skipped）或把历史未验证项写成当前 PASS 的行为；反向地，manifest 对 D1/D2/D3/C1/C3 的 unverified 标注是诚实且与仓库事实一致的。

---

## 8. 对“能否作为发布候选”的明确结论

1. **Stable / PM 2.0 发布候选：不可以。** 文档与代码一致确认 PM 2.0 `NOT_COMPLETE`（v2 尾延迟 1.121 > 1.10，Plan 链 BLOCKED），Stable 为 `NOT_EVALUATED`；没有任何理由把它当 Stable 或 PM 2.0 完成发布。
2. **稳定基础版源码候选（non-promotable）：源码层面可以接受为候选，但需附带未闭合项。** 支持证据：`make test` 393/0 fail/3 skipped、`make audit` 在 HEAD 逐字节幂等、6 源文件哈希与 `SHA256SUMS` 全部匹配、push CI run `50369491085` 3/3 job 全绿且无 skipped、Rate-limit 主口径四处一致且 CI 实测 PASS（39 样本）。
3. **若以“全部门禁通过、证据链自洽的发布候选”为标准：当前不能签认。** 必须先完成/修复：
   - **必须**：等 Build OpenWrt run `50369490927` 完成并核对 12 目标 + `final-release-evidence`/新 `apk-verification.json`（审计收尾 19:37:10Z 仍 pending，11/12 success，1 in_progress；不计通过）；
   - **必须**：修复 F1（CI shallow checkout 导致权威审计 artifact 归因到 `77a42b5` 而非源提交 `613b48f`，并同步重跑/归档 CI 证据）；
   - **建议发布前**：修复 F3（指纹算法/authorization 证据 dirty 不一致）、F4a/F4b（Core caliber 边界与 Verified Plan 精确口径）、F5/F6（脚本/文档表述），并复核 Build 完成后的同 commit APK 归档映射（F2）。
   
在以上关闭前，可交付的是“源码级证据充分、但 Build/同 commit APK 与 CI 归因仍带明确 pending/修复项的 non-promotable 稳定基础版源码候选”，不是“全绿发布候选”。

---

### 附：本轮复现命令索引（审计时独立 worktree `/tmp/pm2-audit-wt`，HEAD `77a42b5`；审计后已移除临时 worktree）

```bash
git show -s --format='%H %T %P %s' 77a42b539908f173b6158b97655ac2be5c9078b5
git diff --name-only 613b48f 77a42b5
sha256sum package/performance-manager-loopback-endpoint/files/usr/sbin/performance-manager-loopback-endpoint \
          companion/pm_companion_agent.py \
          package/performance-manager/files/usr/sbin/performance-manager.uc \
          contracts/companion-measurement.schema.json \
          scripts/companion_rate_limit_runtime_test.py \
          .github/workflows/ci.yml
(cd docs/evidence/pm2-v2-2026-12-18 && sha256sum -c SHA256SUMS)
make test
make audit   # 连续两次并 diff 7 个生成文件
python3 - <<'PY'
import sys, json; from pathlib import Path
sys.path.insert(0, 'scripts'); from source_identity import source_identity
print(json.dumps(source_identity(Path('.')), indent=2))
PY
gh api repos/hello-yunshu/luci-app-performance-manager/actions/runs/50369491085
gh api --paginate repos/hello-yunshu/luci-app-performance-manager/actions/runs/50369491085/jobs
gh api repos/hello-yunshu/luci-app-performance-manager/actions/runs/50369490927
gh api --paginate repos/hello-yunshu/luci-app-performance-manager/actions/runs/50369490927/jobs
gh api --paginate repos/hello-yunshu/luci-app-performance-manager/commits/77a42b539908f173b6158b97655ac2be5c9078b5/check-runs
gh api repos/hello-yunshu/luci-app-performance-manager/commits/77a42b539908f173b6158b97655ac2be5c9078b5/status
```
