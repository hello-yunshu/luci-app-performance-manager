# PM 分支 `work/pm-2.0-autonomy` 第五轮只读全量审计报告

- 审计对象：`2cf295b7a67680263abc62c4429d9456ca08e655`（`work/pm-2.0-autonomy` 新 HEAD）
- 审计时间：2026-12-19 05:52–06:11 CST（2026-12-18 21:52–22:11 UTC）；CI 状态最终快照 06:10:49 CST
- 审计方式：独立只读 worktree `/tmp/pm-audit-wt`（detached 于 `2cf295b`）；本地测试/幂等验证另用独立 worktree `/tmp/pm-run-wt`（同一 HEAD）。未改代码、未 push、未合并；主工作区保持 `trae/agent-22c391956ff75815` @ `a11941b`，`git status` 干净；远端 `work/pm-2.0-autonomy` 仍为 `2cf295b`，`main` 仍为 `a11941b`。
- 关联提交：`dfbf6cb`（源码修复）→ `1f3a399`（证据/审计快照）→ `2cf295b`（当前源构建归档）。

## 总结论：**NO-GO（最终 HEAD 门禁未闭环）**

- 源码级审计、P3、F2 当前源归档（源提交 `dfbf6cb` / 运行头 `1f3a399`）与本地 `make test` / `make audit` 全部 **PASS**。
- 但最终 HEAD `2cf295b` 的 Build OpenWrt 与 Real LuCI UI Gate **尚未完成且已有失败 job**（06:10:49 CST 快照）：`50392106324`（push Build，8 success / 2 failure / 2 in_progress）、`50392116335`（PR Build，9 success / 1 failure / 2 in_progress）、`50392116431`（PR UI，en success / zh_cn in_progress）。3 个失败 job 均为外部 `git clone https://github.com/hello-yunshu/rill-openwrt-packages.git` 300 秒连接超时（基础设施/网络原因，非代码断言失败），但**不能计为通过**；最终 HEAD 不能 GO，须待这些运行闭环/重跑全绿。
- 若评审口径只要求“已完成的当前源归档 + 源码级审计”，则除最终 HEAD 待闭环 CI 外无阻断项；本报告按最终 HEAD 发布门禁给出 **NO-GO**。

---

## 1) PR static checkout 与 `pmCommitSha` 绑定

**结论：PASS**

- `.github/workflows/ci.yml` static job 已显式绑定 PR head：
  - `ref: ${{ github.event.pull_request.head.sha || github.sha }}`
  - `fetch-depth: 0`
  - `tests/test_local_validation.py::test_pr_static_checkout_uses_head_sha_not_synthetic_merge_commit` 断言该配置。
- `scripts/final_audit.py` 的 `source_commit()` 跳过只改生成证据/`docs/evidence/` 的快照子提交：`2cf295b`（仅 evidence/docs）→ `1f3a399`（仅 evidence/docs）→ `dfbf6cb`（源码提交），因此 `pmCommitSha=dfbf6cbe7f1122563f3c38f3b02eff256a326e20`。

原始日志（PR run `50381302664`，job `155434482426` static）：
```text
[command]/usr/bin/git checkout --progress --force 1f3a3997479e36afdf6c629c9405646916e25a88
HEAD is now at 1f3a399 docs(evidence): refresh audit snapshot and label 613b48f CI archive historical
...
"pmCommitSha": "dfbf6cbe7f1122563f3c38f3b02eff256a326e20",
"sourceCandidateVerdict": "PASS",
"testCount": 403
```

原始日志（最终 HEAD PR run `50392116365`，job `155472570151` static）：
```text
ref: 2cf295b7a67680263abc62c4429d9456ca08e655
fetch-depth: 0
...
HEAD is now at 2cf295b docs(evidence): refresh archive for current-source build run 50381289166
...
"pmCommitSha": "dfbf6cbe7f1122563f3c38f3b02eff256a326e20",
"testCount": 403
```

PR #37 当前合成 merge commit 为 `93aed0b8d73d5b0e5eb4fd2c26ea48b8785c5d00`（head `2cf295b`）；static 实际 checkout 的是 `2cf295b`/`1f3a399`，不是 `93aed0b8`，也不是上一轮 PR 的合成 merge `5860df9`。`pmCommitSha` 为 `dfbf6cb`（审计源提交），非合成 merge commit。

## 2) GitHub Actions 运行真实结论

**已完成的运行：全部 success；最终 HEAD 的三个运行：pending/in_progress，且已有失败 job。**

| Run | 事件/工作流 | HEAD | 状态 | 结论 | 细节 |
|---|---|---|---|---|---|
| `50392106254` | push CI | `2cf295b` | completed | **success** | 3 jobs 全 success：`static`、`rill-runtime-v3`、`production-core-rill-integration`；static 中 `make audit`、JS/LuCI smoke、Companion rate-limit（`--seconds 10 --cap-mbps 2`，PASS）全部 success，产出 `source-audit-evidence` / `companion-rate-limit-evidence` |
| `50381289166` | push Build OpenWrt | `1f3a399` | completed | **success** | 14 jobs 全 success：12 个 `openwrt-sdk-build` 矩阵 + `final-release-evidence` + `Release assembly dry-run`；`final-release-evidence-build/final-release-evidence.json`：`expectedCommitSha=1f3a399…`、fingerprint `4a8f7af2…`、`overallVerdict=PASS`、`evidenceChainVerdict=PASS`、`apkExactVerificationVerdict=PASS` |
| `50381289296` | push Real LuCI UI Gate | `1f3a399` | completed | **success** | 2 jobs（en/zh_cn）success；en 日志：`OVERVIEW_BREAKPOINT_MATRIX {"total":36,"expected":36,"pass":36,"fail":0}`、`BENCHMARK_RESULT_MATRIX {"total":492,"expected":492,"pass":492,"fail":0}`，真实 OpenWrt+LuCI 容器步骤全 success |
| `50381302650` | PR Real LuCI UI Gate | `1f3a399` | completed | **success** | 2 jobs（en/zh_cn）success（注意：该 PR UI run 日志 checkout 为合成 merge `5860df9 Merge 1f3a399… into a11941b…`，见非阻断项） |
| `50381302664` / `50392116365` | PR CI | `1f3a399` / `2cf295b` | completed | **success** | 3 jobs 各全 success（附加证据） |
| `50392106324` | push Build OpenWrt | `2cf295b` | **in_progress** | **null（pending）** | 12 jobs：8 success、**2 failure**（24.10.8 armsr / 25.12.6 ipq40xx）、2 in_progress（25.12.6 armsr / 25.12.6 mediatek） |
| `50392116335` | PR Build OpenWrt | `2cf295b` | **in_progress** | **null（pending）** | 12 jobs（06:10:49 CST 快照）：9 success、**1 failure**（24.10.8 bcm2712）、2 in_progress |
| `50392116431` | PR Real LuCI UI Gate | `2cf295b` | **in_progress** | **null（pending）** | en success，zh_cn in_progress |

说明：审计开始查询时（约 05:52 CST）这三个 run 的 run-level 字段为 `queued`；截至 06:10 CST 已转为 `in_progress`，仍无 conclusion，按 **pending** 记录，**不得算通过**。

失败 job 原始错误（全部为同一原因，均为外部仓库 clone 超时）：
```text
job 155472535842 (push 50392106324, 24.10.8 armsr):
fatal: unable to access 'https://github.com/hello-yunshu/rill-openwrt-packages.git/': Connection timed out after 300008 milliseconds
fatal: could not fetch d2b3e186a96eac2402159b3e54fb93051ee10670 from promisor remote

job 155472709002 (PR 50392116335, 24.10.8 bcm2712):
fatal: unable to access 'https://github.com/hello-yunshu/rill-openwrt-packages.git/': Connection timed out after 300014 milliseconds
##[error]Process completed with exit code 128.

job 155472535998 (push 50392106324, 25.12.6 ipq40xx):
fatal: unable to access 'https://github.com/hello-yunshu/rill-openwrt-packages.git/': Connection timed out after 300005 milliseconds
##[error]Process completed with exit code 128.
```

put CI `50392106254` static 日志关键原文：
```text
HEAD is now at 2cf295b docs(evidence): refresh archive for current-source build run 50381289166
PASS: all GitHub Actions refs are readable and non-dynamic
{
  "version": "1.1.2",
  "pmCommitSha": "dfbf6cbe7f1122563f3c38f3b02eff256a326e20",
  "sourceCandidateVerdict": "PASS",
  "functionalIntegrationVerdict": "NOT_EVALUATED",
  "stableReleaseVerdict": "NOT_EVALUATED",
  "testCount": 403
}
```

CI 产出的 `source-audit-evidence` 与仓库文件比对：`FINAL_AUDIT.md` / `RESOURCE_BUDGET.json` / `HOST_SYNTAX_REPORT.json` / `SOURCE_GATES.json` / `rill-integration-status.json` 字节一致；`FINAL_AUDIT.json` / `source-audit.json` 仅 `toolchainAvailability.cargo/rustc` 因 CI runner 具备 Rust 工具链为 `true`（本地为 `false`），`pmCommitSha` 与 `testCount` 一致。

## 3) F2 归档绑定当前源

**结论：PASS（归档绑定、结构、指纹、哈希、Core 源哈希、testCount 全部核验通过）**

### 3.1 提交/指纹绑定
- `docs/apk-verification.json`：`pmCommitSha=1f3a399…`、`sourceTree.head=1f3a399…`、`worktreeFingerprintSha256=4a8f7af2…`、`workflowRunId=50381289166`、`workflowRunAttempt=1`、`verdict=PASS`、`failures=[]`。
- `docs/evidence/pm2-v2-2026-12-18/manifest.json`：`sourceFingerprint.commitSha=dfbf6cb…`、`sourceTreeSha=12e6025e…`、`runHeadCommitSha=1f3a399…`、`runHeadTreeSha=1d860ff5…`、`worktreeFingerprintSha256=4a8f7af2…`。
- 本地复算：
  - `dfbf6cb^{tree}=12e6025e459777db176c4d232c2e025227cccabd`（与 archive 一致）
  - `1f3a399^{tree}=1d860ff5c1a82f832d00d4b56076058af2d38576`（与 archive 一致）
  - 使用仓库 `scripts/source_identity.py` 计算 `dfbf6cb`、`1f3a399`、`2cf295b` 的过滤源指纹均为 `4a8f7af20ddf6812a431757b1bb79aae45785e89dead888b4d9f4123c60c8636`。
- `docs/evidence/pm2-v2-2026-12-18/SHA256SUMS`（12 项）在归档目录内 `sha256sum -c`：`12/12 OK`。
- `docs/apk-verification.json` 与归档 `apk-verification-run50381289166.json` 字节一致：`cc10003158a164597bf4a508d59315ff49855a50cadd92de154524aaf4df0a6f`；且与 run `50381289166` 的 `openwrt-25.12.6-x86-64-x86_64-packages-and-evidence/docs/apk-verification.json` 下载件字节一致。

### 3.2 12 个 `pm-packages/SHA256SUMS.txt`
下载 run `50381289166` 的全部 12 个 `openwrt-*-pm-packages` 产物逐个复算：
```text
12/12 sums_ok（24.10.8 六目标各 5 个文件；25.12.6 非 x86_64 各 5 个；25.12.6 x86_64 7 个）
x86_64 25.12.6 包哈希与 docs/apk-verification.json 的 7 个 package sha256 逐一相符
```

### 3.3 12 个 `build-metadata.json` 与 12 个 `apk-verification.json`
下载 run `50381289166` 的全部 12 个 `openwrt-*-packages-and-evidence` 产物：
- 12/12 `build-metadata.json`：`repositoryCommitSha=1f3a399…`、`sourceTree.head=1f3a399…`、`worktreeFingerprintSha256=4a8f7af2…`、`workflowRunId=50381289166`、`workflowRunAttempt=1`、`verdict=PASS`、`pmPackagesBuildVerdict/apkExactVerificationVerdict/packageExactVerificationVerdict=PASS`；包哈希与对应 `apk-verification.json` 及 `pm-packages` 产物逐一相符。
- 12/12 `docs/apk-verification.json`：`pmCommitSha=1f3a399…`、`sourceTree.head=1f3a399…`、`worktreeFingerprintSha256=4a8f7af2…`、run/attempt 同上、`verdict=PASS`、`failures=[]`。
- 12/12 报告 Core `sourceSha256=01f8f1e22229b1a4b481a122f6102014b00d5d5b5e5b167cdb38a0845bbdaa77`，等于当前源码 `package/performance-manager/files/usr/sbin/performance-manager.uc` 的 sha256，且与其 `apkSha256`、`acceptedPackageSha256` 一致。
- `installedPayload.sourceSha256` 记录共 841 条，其中 829 条与 `dfbf6cb` 源文件哈希匹配；其余 12 条为每目标 1 条生成的 zh-cn 翻译默认脚本（`/etc/uci-defaults/luci-i18n-performance-manager-zh-cn`），与归档“829 source-derived payload records + 生成翻译/lmo 输出”的声明一致。

### 3.4 testCount 403
- `docs/FINAL_AUDIT.json` / `docs/source-audit.json`：`localEvidence.unitAndContractTests.count=403`（`pmCommitSha=dfbf6cb…`）。
- 归档 `manifest.json` `verifiedAtThisCommit.gates.unittest="403 tests, 0 failures, 3 skipped"`。
- CI static 日志与本地 `make test` 均为 `Ran 403 tests`、`OK (skipped=3)`。

### 3.5 旧 run 历史标注
- 叙述性标注存在：`README.md` 明确将 `50336484477`/`50356257974`/`50369490927` 及 r37 报告列为历史；`manifest.json` 有 `B4-runs`、`B4-r37`（`status: historical`）；`apk-verification-runs.json` 的 `note` 声明历史；`apk-verification-r37-historical.json` 带 `"historical": true`。
- 旧报告保留原始 `pmCommitSha`（`d378378` / `855fbff` / `77a42b5`）；按修正算法本地复算旧指纹为 `684818…`（d378378/855fbff）、`e7ded1a4…`（613b48f/77a42b5），与归档一致。
- 非阻断精度问题（见下）：`artifacts.json` 的 `verifiedRuns` 中旧条目无结构化 `historical` 字段，且 `50369490927` 仍带旧文案 `"latest run"`；README/runs-note 把 `d378378`/`855fbff` 两次 run 也写成 “for source 613b48f only”，与其实际 `pmCommitSha` 不完全对应。

## 4) P3 三项

**结论：PASS（均为静态/测试验证；运行时执行见 NOT VERIFIED）**

1. **归档无 `e3b0c442` 空串指纹**
   - 当前 closure archive `docs/evidence/pm2-v2-2026-12-18/`、`docs/apk-verification.json`、`docs/FINAL_AUDIT.json`、`docs/FINAL_AUDIT.md`、`docs/source-audit.json`：`grep -rn "e3b0c442" ...` 无命中（exit 1）。
   - 说明：更早的历史证据目录（`docs/evidence/pm2-current-e5c2cd2-2026-12-07/`、`pm2-final-*-2026-12-09/10/`、`pm2-ci-*` 等）仍保留 `e3b0c442` 字样；不在本次 active closure archive 范围内（非阻断，见下）。
2. **`requestedLatencySamples` 回退删除**
   - `package/performance-manager/files/usr/sbin/performance-manager.uc:2992`：`requestedLatencySamples: max(0, +((m.requestedLatencySamples) ?? 0))`
   - 同文件 `:5029`：`requestedLatencySamples:int(method.requestedLatencySamples ?? 0)`
   - 全仓 grep：`(m.requestedLatencySamples) ?? (m.latencySamples)` 与 `method.requestedLatencySamples ?? method.latencySamples` 仅在测试的 `assertNotIn` 中出现；新增缺失字段拒绝用例位于 `tests/benchmark_ingest_runtime.uc.frag`、`tests/verified_plan_evidence_runtime.uc.frag`、`tests/test_autonomy_authorization.py`。
   - CI 真实 ucode 日志（job `155478328539`，push CI `50392106254`）：
     ```text
     PASS Verified Plan rejects missing requestedLatencySamples instead of falling back to observed samples
     PASS Core ingest rejects missing requestedLatencySamples instead of falling back to observed samples
     ```
3. **`openwrt_local_benchmark_runtime_test.py --seconds 10`**
   - `scripts/openwrt_local_benchmark_runtime_test.py:144`：`"--seconds", "10"`；不存在 `"--seconds", "3"`。
   - `tests/test_openwrt_local_benchmark_runtime.py::test_companion_leg_uses_caliber_v2_minimum_ten_second_window` 随 `make test` 通过。
   - 该脚本依赖已启动的 OpenWrt 容器（docker/ucode/iperf3），本审计环境无 `docker`/`ucode`/`iperf3`，未做真实容器运行（NOT VERIFIED）。

## 5) 幂等与门限/分支约束

**结论：PASS**

- `/tmp/pm-run-wt`（干净 checkout `2cf295b`）：
  - `make test`：exit 0，`Ran 403 tests in 17.496s`，`OK (skipped=3)`；运行后 `git status --porcelain` 为空。
  - `make audit` 连续运行两次：均 exit 0，两次 `git status --porcelain` 均为空（无 tracked 文件改动），两次输出日志 `diff` 完全一致；输出：
    ```json
    {
      "version": "1.1.2",
      "pmCommitSha": "dfbf6cbe7f1122563f3c38f3b02eff256a326e20",
      "sourceCandidateVerdict": "PASS",
      "functionalIntegrationVerdict": "NOT_EVALUATED",
      "stableReleaseVerdict": "NOT_EVALUATED",
      "testCount": 403
    }
    ```
- 门限/main/tag 检查：
  - `git diff 86fa1b1..HEAD` 仅涉及 `dfbf6cb` 的 8 个源码/测试文件 + `1f3a399`/`2cf295b` 的 evidence/docs 文件；`.github/workflows/stable-release.yml`、`stable-target-matrix.yml`、`stable-aggregate.yml`、`prerelease.yml`、`hardware-validation.yml` 均未被本轮提交改动。
  - `performance-manager.uc` 相对 `86fa1b1` 仅两处 `requestedLatencySamples` 回退删除；1.10 门限相关行（`:3022`、`:7445`、`:7462`、`:7467`、`:7489`）未改；`manifest.json` `promotionGate="candidate p95 / control p95 <= 1.10 (unchanged)"`。
  - 相对 `origin/main` merge-base，`stable-*.yml` 的既有差异仅为 shell 分组/引号整理（非门限/main/tag 逻辑改动，且早于本轮提交）。
  - 主分支本地/远端 `main` 仍为 `a11941b0af7c22fe004d297ffce5dc6a60552081`；未 push、未合并、未改 tag。

---

## 阻断项 / 非阻断项 / 未闭环 / NOT VERIFIED

### 阻断（导致最终 HEAD NO-GO）
1. 最终 HEAD `2cf295b` 的 Build OpenWrt 未通过/未完成：
   - push `50392106324`：`in_progress`，2 failure（24.10.8 armsr、25.12.6 ipq40xx）+ 2 in_progress；
   - PR `50392116335`：`in_progress`，1 failure（24.10.8 bcm2712）+ 2 in_progress（06:10:49 CST 快照为 9 success）；
   - 3 个失败原因均为 `git clone rill-openwrt-packages` 300s 超时（外部网络/基础设施），需重跑并全绿后复验。
2. 最终 HEAD 的 PR Real LuCI UI Gate `50392116431`：`in_progress`（en success，zh_cn in_progress），pending 不能算通过。

### 非阻断（建议后续清理，不影响本轮源码级结论）
1. 旧 run 历史标注不够结构化/精确：`artifacts.json` `verifiedRuns` 旧条目无 `historical` 字段且 `50369490927` 仍写 `"latest run"`；README/runs-note 将 `50336484477`(source `d378378`)、`50356257974`(source `855fbff`) 也归入 “for source 613b48f only”；实际只有 `50369490927` 的源是 `613b48f`（其归档 run 文件 `pmCommitSha=77a42b5`、fingerprint `e7ded1a4…`）。
2. `docs/evidence/` 下更早的历史目录（2026-12-07～12-10 等）仍含 `e3b0c442` 空串指纹；当前 closure archive `pm2-v2-2026-12-18` 已清零。
3. PR Real LuCI UI Gate（`real-luci-ui.yml`）未设置 `ref: github.event.pull_request.head.sha`，PR 事件实际 checkout 合成 merge commit（`50381302650` 为 `5860df9`）；其结果 success 有效，但证据绑定的是 PR merge 快照而非 head SHA。`static`/`ci.yml` 其余 job/`build-openwrt.yml` 已绑定 head SHA。
4. `build-metadata.json` 的 `rcVerdict` 为 `BLOCKED`（`rillArtifactProvenanceVerdict` 等由独立 Runtime/生产集成门禁负责，本 build scope 的 `verdict=PASS` 与 `final-release-evidence` 的 `OUT_OF_SCOPE` 口径自洽），属已知职责划分。

### 未闭环
- 最终 HEAD `2cf295b` 的 3 个 pending 运行（`50392106324`、`50392116335`、`50392116431`）尚未出 conclusion；且已有上述失败 job 需修复/重跑。
- 设备/四轮测量类历史项（D1–D3、C1、C3；`m7/v2-four-run.json`、`m9/device-final-state.json`）在归档中自述为 recorded-summary-unverified/未重跑，本轮未获得新设备证据。

### NOT VERIFIED
- `scripts/openwrt_local_benchmark_runtime_test.py` 的真实 OpenWrt 容器执行（环境无 `docker`、`ucode`、`iperf3`；仅验证源码 `--seconds 10` 与单测断言）。
- 最终 HEAD `2cf295b` 的 12 矩阵 Build 最终结论与 Real LuCI UI Gate 最终结论（pending；以 06:10 CST 快照为准）。
- 真实 Release/签名链路（本轮只读审计未执行签名/发布；run `50381289166` 的 `Release assembly dry-run` 已通过白名单校验，但非正式发布）。
- PR UI run `50381302650` 的源码绑定精确性（其 checkout 为合成 merge commit，见非阻断项 3）。
