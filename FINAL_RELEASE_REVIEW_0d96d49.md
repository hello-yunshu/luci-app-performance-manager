# PM `work/pm-2.0-autonomy` 最终 HEAD `0d96d49` 只读发布终审报告

- 评审对象：`work/pm-2.0-autonomy` @ `0d96d49a5ae29f38ffc1f3b9dbf72849aa5ad087`（源码提交 `b39aa8b2ad012beefe8993f9d0e0317dfcadca36`）
- 评审方式：独立 worktree（`/tmp/pm-review` @ `0d96d49`，detached），只读，不改代码、不 push、不合并 main、不打 tag
- 评审时间：2026-12-19（Asia/Shanghai）

## 结论（Verdict）

- **GO（仅限「稳定基础版源码候选 stable base source candidate（non-promotable）」）**。
- **阻断项（Blocker）：无**。源码候选门禁、最终同 HEAD CI/Build/UI、405 测试、audit 幂等、12 目标构建、release assembly dry-run、final evidence 均通过。
- **非阻断项（Non-blocking，需在对外发布/打 tag/合并 main 前修正）**：归档文档仍有 stale “current source / current audited source = dfbf6cb” 口径，且归档证据仍绑定旧运行 `50381289166`（源码 `dfbf6cb`），未刷新到最终 HEAD 同 SHA 的 `50409928297`/`50409935317`。技术结论不受影响（最终运行证据已在 Actions 中同 SHA PASS，且源码 delta 仅 docs/.github/tests，package payload 未变），但证据链文字自相矛盾。
- **不得作为**：Stable 发布、PM 2.0 完成、promotable 候选（`stableReleaseVerdict=NOT_EVALUATED`、`functionalIntegrationVerdict=NOT_EVALUATED`、PM 2.0 `NOT_COMPLETE`，尾延迟 1.121 > 1.10，Plan 链 BLOCKED）。

## 1. clone 重试：有界、退避、fail-closed

代码位置：`0d96d49` 独立 worktree 中 `.github/workflows/build-openwrt.yml` 第 136–220 行（函数 `clone_rill_packages` 第 164–215 行）。

核验结论：
- 最多 **3 次**（`local max_attempts=3`，`while [ "$attempt" -le "$max_attempts" ]`）。
- 退避 **20/40s**（`delay=$((attempt * 20))`：attempt 1→20，attempt 2→40，attempt 3 直接失败不 sleep）。
- 每轮尝试开始先 `rm -rf rill-openwrt-packages`，不会复用半成品；`git clone/fetch/checkout/test/archive` 均 `|| status=$?` 捕获，任一失败进入下一轮。
- 全部失败：`return "$status"`（非零），函数单独调用，step 声明 `shell: bash` 且脚本 `set -euo pipefail`，step 立即失败；**无 `|| true`**、**无空目录继续**（函数后还有 `test -f .../Makefile` 双保险）。
- 下游曾出现 lazy promisor fetch 超时的 `git archive "$manager_commit" package/rill-runtime-manager` 已移入重试预算内，并额外物化 `package_commit` 的 `package/rill-runtime`、`package/rill-runtime-manager` blobs。
- 矩阵未放宽/未跳目标：`build-openwrt.yml` 仍为 12 个 `include` 条目，与 `contracts/openwrt-native-targets.json` 的 12 个目标一致；`b39aa8b` 仅修改 workflow retry 与单测（+58/-6 与 +17 行）。

本地按 workflow 原函数抽取执行的原始输出摘要（fake `git`/`sleep`，不访问网络）：

```text
########## SCENARIO fail_first=1 ##########
RILL_CLONE_ATTEMPT=1/3
fatal: unable to access 'https://github.com/hello-yunshu/rill-openwrt-packages.git/': Connection timed out after 300000 milliseconds
RILL_CLONE_RESULT attempt=1/3 status=failure exit=128
RILL_CLONE_BACKOFF attempt=1/3 wait_seconds=20
RILL_CLONE_ATTEMPT=2/3
Cloning into 'rill-openwrt-packages'...
RILL_CLONE_RESULT attempt=2/3 status=success
AFTER_FUNCTION
DRIVER_RC=0
--- sleep events ---
SLEEP 20
final_dir_exists=yes final_marker=absent

########## SCENARIO fail_first=3 ##########
RILL_CLONE_ATTEMPT=1/3
RILL_CLONE_RESULT attempt=1/3 status=failure exit=128
RILL_CLONE_BACKOFF attempt=1/3 wait_seconds=20
RILL_CLONE_ATTEMPT=2/3
RILL_CLONE_RESULT attempt=2/3 status=failure exit=128
RILL_CLONE_BACKOFF attempt=2/3 wait_seconds=40
RILL_CLONE_ATTEMPT=3/3
RILL_CLONE_RESULT attempt=3/3 status=failure exit=128
ERROR: rill-openwrt-packages clone/checkout failed after 3 attempts; refusing to continue.
DRIVER_RC=128
--- sleep events ---
SLEEP 20
SLEEP 40
final_dir_exists=yes final_marker=present
```

说明：第 3 次最终失败后函数直接 `return 128`，不会执行后续 `AFTER_FUNCTION`；此时半成品目录仍在 workspace，但没有任何后续步骤消费它（后续 only `if: always()` 上传路径不含 `rill-openwrt-packages`，且 runner 为一次性环境）。重试前清理已满足“不复用半成品”；若要求最终失败也清目录，可加 trap/return 前 `rm -rf`（非阻断小改进）。

CI 真实重试证据（PR Build `50409935317`，job `155533516750`，25.12.6 x86_64 apk）：

```text
2026-12-18T23:24:20.2709093Z RILL_CLONE_ATTEMPT=1/3
2026-12-18T23:24:20.2721659Z Cloning into 'rill-openwrt-packages'...
2026-12-18T23:29:21.0352583Z fatal: unable to access 'https://github.com/hello-yunshu/rill-openwrt-packages.git/': Connection timed out after 300010 milliseconds
2026-12-18T23:29:21.0371094Z RILL_CLONE_RESULT attempt=1/3 status=failure exit=128
2026-12-18T23:29:21.0371552Z RILL_CLONE_BACKOFF attempt=1/3 wait_seconds=20
2026-12-18T23:29:41.0684252Z RILL_CLONE_ATTEMPT=2/3
2026-12-18T23:29:41.0698462Z Cloning into 'rill-openwrt-packages'...
2026-12-18T23:29:42.3747145Z HEAD is now at 9ef47d6 Merge pull request #13 from hello-yunshu/chore/release-rill-runtime-manager-r3
2026-12-18T23:29:42.9043672Z RILL_CLONE_RESULT attempt=2/3 status=success
```

其余 23 个最终矩阵 job 全部 `RILL_CLONE_ATTEMPT=1/3` → `status=success`；24 个矩阵 job 无 `fatal`/非零退出（除上述已恢复的 attempt 1）。

## 2. 最终 HEAD 的 CI / Build / PR UI（逐 job）

全部 5 个 run 的 `head_sha` 均为 `0d96d49a5ae29f38ffc1f3b9dbf72849aa5ad087`；GitHub API 逐 job 结果 **job-level 非 success 数 = 0**（无 skipped job 冒充通过）。

| Run | 类型 | 结论 | Job 逐项（全部 success） |
|---|---|---|---|
| CI `50409928296` | push | success | `static` `155533492782`；`rill-runtime-v3` `155533987545`；`production-core-rill-integration` `155539541883`（3/3，无 skipped step） |
| CI `50409935341` | pull_request | success | `static` `155533515490`；`rill-runtime-v3` `155534069489`；`production-core-rill-integration` `155539934537`（3/3，无 skipped step） |
| Build `50409928297` | push | success | 12/12 `openwrt-sdk-build` 矩阵 + `Release assembly dry-run` `155541925543` + `final-release-evidence` `155541925588`（14/14） |
| Build `50409935317` | pull_request | success | 12/12 `openwrt-sdk-build` 矩阵 + `Release assembly dry-run` `155546547408` + `final-release-evidence` `155546547363`（14/14） |
| Real LuCI UI `50409935358` | pull_request | success | `real-luci-ui (en)` `155533515663`；`real-luci-ui (zh_cn)` `155533516000`（2/2） |

关键原始输出：
- 两个 CI static job：
```text
HEAD is now at 0d96d49 docs(audit): refresh snapshot for b39aa8b
"pmCommitSha": "b39aa8b2ad012beefe8993f9d0e0317dfcadca36"
"sourceCandidateVerdict": "PASS"
"testCount": 405
```
- 两个 Build final-release-evidence job 生成并上传的 `final-release-evidence.json`（已下载核对）：
```json
"expectedCommitSha": "0d96d49a5ae29f38ffc1f3b9dbf72849aa5ad087",
"expectedSourceFingerprintSha256": "d504e994289b94e5f5f288f505210cd3a8a5e97dc8e5e65e7d9edbf465478316",
"expectedWorkflowRuns": {"build": {"runId": "50409928297", "runAttempt": "1"}}  // PR run 为 50409935317/1
"overallVerdict": "PASS", "rcVerdict": "PASS", "evidenceChainVerdict": "PASS",
"apkPackagesBuildVerdict": "PASS", "apkExactVerificationVerdict": "PASS"
```
- Build 矩阵 step 级 skipped 仅为条件步骤（预期）：`Build legacy split LuCI/Rill fixture` 仅在 `25.12.6 x86_64 apk` 运行；`Verify PM ... share Runtime`、`Preserve Runtime ownership evidence`、`Build private synthetic prior Full APK fixture` 仅在 `apk` 目标运行；`24.10.8 ipk` 目标跳过这些 apk/legacy 步骤。所有目标必需的 build/verify/metadata/stage/upload 步骤均 success。
- Release assembly dry-run 两次均：12 个公开包（6 IPK + 6 APK）+ `SHA256SUMS.txt`，`release-manifest.json` `commit=0d96d49...`、`releaseAssemblyDryRun=true`、`stableReleaseAuthorized=false`、`hardwareCoverage=NOT_EVALUATED`；push/PR 产物 13 个文件逐字节一致，`sha256sum -c SHA256SUMS.txt` 12/12 OK。
- PR UI 两个 job 均：
```text
ref: 0d96d49a5ae29f38ffc1f3b9dbf72849aa5ad087
HEAD is now at 0d96d49 docs(audit): refresh snapshot for b39aa8b
```
  - `en` job 仅 `Compile Simplified Chinese LuCI catalog`（step 6）按 `if: matrix.language == 'zh_cn'` 跳过，属预期；`zh_cn` job step 6 success 且日志 env 含 `PM_UI_LMO=.../performance-manager.zh-cn.lmo`。两 job 均完整跑完 visual/breakpoint/benchmark-result 矩阵并成功上传 artifact（en 282,679,138 bytes；zh_cn 295,057,554 bytes）。

## 3. 旧运行 `50392106324` / `50392116335` 失败归因

两个旧 run 的 head 为 `2cf295b`（早于最终 HEAD），均为 **failure**，但失败全部为网络连接超时，无未解释代码/断言失败：

- `50392106324`（push）：12 矩阵中 2 个失败，`Release assembly dry-run`/`final-release-evidence` 因 needs 失败被 skipped。
  - job `155472535998`（25.12.6 ipq40xx apk）：
    ```text
    Cloning into 'rill-openwrt-packages'...
    fatal: unable to access 'https://github.com/hello-yunshu/rill-openwrt-packages.git/': Connection timed out after 300005 milliseconds
    ##[error]Process completed with exit code 128.
    ```
  - job `155472535842`（24.10.8 armsr）：
    ```text
    fatal: unable to access 'https://github.com/hello-yunshu/rill-openwrt-packages.git/': Connection timed out after 300008 milliseconds
    fatal: could not fetch d2b3e186a96eac2402159b3e54fb93051ee10670 from promisor remote
    tar: This does not look like a tar archive
    ##[error]Process completed with exit code 2.
    ```
    该 lazy promisor blob `d2b3e186...` 经 GitHub tree API 核对正是 manager commit `14925ff...` 下的 `package/rill-runtime-manager/Makefile`，已被新重试函数中的 `git archive "$manager_commit" package/rill-runtime-manager` 覆盖。该 job 的 `actions/checkout` step 也曾出现一次 300021 ms 超时，但 actions/checkout 内置 20s 重试后成功（step conclusion success）。
- `50392116335`（pull_request）：12 矩阵中 1 个失败（job `155472709002`，24.10.8 bcm27xx bcm2712）：
  ```text
  Cloning into 'rill-openwrt-packages'...
  fatal: unable to access 'https://github.com/hello-yunshu/rill-openwrt-packages.git/': Connection timed out after 300014 milliseconds
  ##[error]Process completed with exit code 128.
  ```
  依赖 job skipped。

结论：旧失败 = clone 超时 + lazy promisor fetch 超时（纯网络），新重试/物化逻辑已覆盖；最终 PR Build 中实际发生 clone 超时并 20s 后第 2 次成功。

## 4. 本地门禁、归档历史归属、空指纹、SHA256SUMS

- `make test`（独立 worktree 干净检出 `0d96d49`）：
```text
Ran 405 tests in 18.406s
OK (skipped=3)
```
  3 个 skip 均为 `the local-macos evidence harness is exercised on macOS hosts`（平台限制，非掩盖失败）。新增单测通过：
  `test_build_workflow_retries_rill_clone_with_bounded_fail_closed_backoff ... ok`
  `test_pr_ui_checkout_uses_head_sha_not_synthetic_merge_commit ... ok`
- `make audit` 连续执行 2 次：RC 均为 0、两次日志完全相同、`git diff --stat` 为空、`git status --porcelain` 为空（幂等）。输出：
```json
{"version":"1.1.2","pmCommitSha":"b39aa8b2ad012beefe8993f9d0e0317dfcadca36","sourceCandidateVerdict":"PASS","functionalIntegrationVerdict":"NOT_EVALUATED","stableReleaseVerdict":"NOT_EVALUATED","testCount":405}
```
  `docs/FINAL_AUDIT.json` 与 `docs/source-audit.json` byte-identical；`testCount=405`、`pm20AutonomyVerdict=NOT_COMPLETE`、`pm20AutonomyBlocker=tail-latency-ratio-1.121-exceeds-1.10; Plan chain BLOCKED`。
- `make lint` / `make syntax` / `make source-gates` / `make action-refs` 均 PASS（contract 5 profiles/16 examples/30 ubus；host syntax 84 checks；Phase 0–15 + Forbidden-API guards；Actions refs readable/non-dynamic）。
- 归档 historical 归属（`docs/evidence/pm2-v2-2026-12-18/apk-verification-runs.json` / `artifacts.json`）：
  - `50336484477`（head `d378378`）→ source `d378378`，`historical:true`
  - `50356257974`（head `855fbff`，d378378 snapshot child）→ source `d378378`，`historical:true`
  - `50369490927`（head `77a42b5`，613b48f snapshot child）→ source `613b48f`，`historical:true`
  - `50381289166`（head `1f3a399`，dfbf6cb snapshot child）→ source `dfbf6cb`，`historical:false`（当前归档）
  - `apk-verification-r37-historical.json` 带 `historical:true` / `notEvidenceFor`，不再作为当前 PASS。
- `e3b0c442` 清零：当前归档目录 `docs/evidence/pm2-v2-2026-12-18/` 与 `docs/apk-verification.json`、`docs/FINAL_AUDIT.*`、`docs/source-audit.json` 中匹配数为 0；4 个归档 run report 的 fingerprint 均为真实 64 位值。注：更早的历史证据目录（如 `docs/evidence/pm2-final-af966d9-2026-12-10/`）仍保留 `e3b0c442...` 历史记录，不在当前 closure archive 范围内。
- `SHA256SUMS`：`docs/evidence/pm2-v2-2026-12-18/` 12/12 OK；manifest `verifiedAtThisCommit.files` 8/8 哈希与 `0d96d49` 实际文件一致；`source_identity` 结果 `head=0d96d49`、`worktreeDirty=false`、`worktreeFingerprintSha256=d504e994...`，与 manifest/README/CI artifact 一致。

## 5. 发布口径 / 证据链不一致（非阻断，发布前应修正）

发现的非阻断不一致（均不改变技术构建/测试结论，但属于“当前源码/当前审计源码”口径错误）：

1. `docs/evidence/pm2-v2-2026-12-18/manifest.json`
   - `sourceFingerprint.commitSha` 正确为 `b39aa8b`，但 items D1/D2/D3/C1/C3 的 `reason` 仍写 `...current audited source commit dfbf6cb`（第 47/55/63/71/79 行），与自身 `sourceFingerprint` 矛盾。
   - `gates.ciApkVerification` / `conclusion` 仍以 `current-source Build OpenWrt run 50381289166`（源码 `dfbf6cb`）描述当前归档；未记录最终同 SHA 的 `50409928297`/`50409935317`。
2. `docs/evidence/pm2-v2-2026-12-18/README.md`
   - 第 6 行声明 current audited source `b39aa8b`，但第 59 行仍称 `Current-source CI artifact archive (dfbf6cb, run 50381289166)`，第 77/94 行仍写 `current source dfbf6cb`；与第 70 行“build run source `dfbf6cb` and current source `b39aa8b`”自相矛盾。
   - 未列出最终运行 `50409928297`/`50409935317`；`make audit` 幂等示例还停在 `77a42b5`/`2e90450`/`1fede4f`（我们已实测 `0d96d49` 幂等）。
3. `docs/evidence/pm2-v2-2026-12-18/artifacts.json` 与 `apk-verification-runs.json`
   - 同时保留 `scope: "current-source"`、`currentSourceCommitSha: "dfbf6cb..."` 与 `currentAuditedSourceCommitSha: "b39aa8b..."`，且 note 仍写 `None of those historical runs cover current source dfbf6cb`；语义上把旧构建源称作“current source”。
   - `verifiedRuns`/`runs` 未包含最终运行 `50409928297`/`50409935317`（最终运行的 `final-release-evidence.json` 与 `release-manifest.json` 已分别下载核对，均正确绑定 `0d96d49` / fingerprint `d504e994...` / `overallVerdict=PASS`）。
4. `docs/apk-verification.json`
   - 仍绑定 `workflowRunId=50381289166`、`workflowRunAttempt=1`、`pmCommitSha=1f3a399...`、fingerprint `4a8f7af2...`（源码 `dfbf6cb`），不是最终 HEAD `0d96d49`/源码 `b39aa8b` 的运行报告。归档已明确说明 `dfbf6cb..b39aa8b` 差异仅 docs/.github/tests、package payload 不变，且最终 `0d96d49` 的 release assembly 中 x86_64 APK 哈希 `e44183c7...` 与归档中 `luci-app-performance-manager-all` 哈希一致；但在“当前源码构建候选”口径下仍属陈旧绑定。
5. 1.10 门限：**未改**。`package/performance-manager/files/usr/sbin/performance-manager.uc` 仍为 `l1<=l0*1.10` / `worst_p95<=1.10`（7445/7462/7467/7489 行），`README*.md`、`docs/BENCHMARK_PROTOCOL.md`、`docs/FINAL_AUDIT.md`、evidence 均声明 `candidate p95 / control p95 <= 1.10` 未变、1.121 导致 `NOT_COMPLETE`；版本 `VERSION=1.1.2`、Makefile `PKG_RELEASE` 112/52/112/17 与 README 一致。

## NOT VERIFIED

- 未在真实 GitHub runner 上实际触发“3 次全部失败”的最终路径与 40s 退避（仅本地按原函数模拟 + 静态单测验证；真实 CI 仅观测到 1 次失败→20s→第 2 次成功）。
- 未下载并逐字节独立重算最终 Build `50409928297`/`50409935317` 的全部 12 个 `packages-and-evidence` 远端大 artifact（约 220–270MB/个）；仅核对全部 job/step 状态、下载并校验 `final-release-evidence-build` 与 `release-assembly-dry-run`、校验公开资产 `SHA256SUMS` 并比对 push/PR 字节一致。逐目标 payload 深度重算不在本次证据中。
- 未重新下载独立复核归档 run `50381289166` 的 12 个远端原始 artifact（依赖仓库既有归档声明；本次只校验归档本地文件 `SHA256SUMS` 与文件哈希）。
- 未在真实设备/QEMU/浏览器逐图重跑 B1/B2 包生命周期、C1/C3 sysupgrade 迁移、D1–D3 延迟矩阵与尾延迟原始 trace、feed 签名、12h soak、Hyper-V/KVM/hardware A/B；这些按仓库口径为 `NOT_EVALUATED` / `unverified` / `recorded-summary-unverified`。
- 未逐张审阅 UI artifact 截图（en/zh 共约 578MB）；仅确认两 job 全部步骤成功、截图矩阵输出 PASS 行、artifact 上传成功。
