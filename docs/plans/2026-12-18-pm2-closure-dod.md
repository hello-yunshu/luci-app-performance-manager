# PM 2.0 收口 DoD（重建版）

> **原契约缺失。** `goal/PM-2.0-Autonomy-LuCI-Goal-32def8f.md` 在本环境与仓库中均不存在，
> 也未找到可追溯副本。以下不是对原契约的还原或补写，而是本轮重建的验收口径；
> 原 J01–J20 因缺少契约文本**无法逐条判定**，本文件不以任何替代条目宣称其“已满足”。

定位：**稳定基础版源码候选（stable base source candidate），non-promotable**。
**PM 2.0 自主规划：`NOT_COMPLETE`** —— v2 四连击尾延迟比值 **1.121 > 1.10**，
唯一失败门 `p95LatencyWithinTenPercent`，Plan 链 **BLOCKED**。本次发布范围仅为
稳定基础版源码候选，**不宣称 PM 2.0 完成或 Stable**。

Plan 自主链不晋升，Runtime 保持 `pm.noop` 默认，`flow_offloading` 自动能力关闭。
候选尾延迟（整形队列上沿 82–84 ms、预热边界后易触发）列为已知限制，不包装为测量问题；
`候选 p95 / 控制 p95 ≤ 1.10` 门限未改。

证据目录：`docs/evidence/pm2-v2-2026-12-18/`。该目录的 manifest 绑定 audited source
commit 与 `worktreeFingerprintSha256`；运行时原始抓包未随仓库保存，无法复核的条目在文件内
逐条标为 `unverified`，不冒充当前提交的新测量。

## A. 离线门禁

| # | 条目 | 判定 | 证据 |
|---|---|---|---|
| A1 | 主机单测（含 companion v2 采样、p95 最近秩、<30 无效、endpoint worker 50×200 ms） | 以 `make test` 输出为准 | 本仓 `tests/` |
| A2 | 契约校验（schema/示例/ubus 方法；`requestedLatencySamples`/`latencyIntervalMs` 为 `const`） | 以 `make lint` 输出为准 | `contracts/`、`schemas/` |
| A3 | 宿主语法与源码门禁 | 以 `make syntax`、`make source-gates`、`make audit` 为准 | `docs/HOST_SYNTAX_REPORT.json`、`docs/SOURCE_GATES.json`、`docs/FINAL_AUDIT.md` |
| A4 | GitHub Actions（static + 包构建/矩阵） | 以 PR head 的 **push run** 与 **PR run** 分别计；两者作业数不同，GitHub 合并同一 SHA 的 check-run 总数不是“单个 workflow 36/36” | PR #37 的 run ID 与作业结论 |
| A5 | v2 采样契约字段 | `requestedLatencySamples=50`、`latencyIntervalMs=200`、`latencyWarmupDiscardMs=2000`、有效样本 ≥30；非 50×200 由 Core ingest 报 `loaded-latency-caliber-mismatch`，样本不足报 `insufficient-loaded-latency-samples` | 代码/契约/单测 + `tests/benchmark_ingest_runtime.uc.frag` |

## B. 包生命周期

| # | 条目 | 判定 | 证据 |
|---|---|---|---|
| B1 | IPK 安装/升级/卸载/重装（24.10.x） | 历史候选 scoped PASS；**r112 包本身未在本环境重跑** | 既有 lab 证据与 CI 构建产物 |
| B2 | APK 安装/升级/卸载/重装（25.12.x） | 历史候选 scoped PASS；**r112 包本身未在本环境重跑** | 同上 |
| B3 | split → all-in-one 迁移 | **UNVERIFIED**：原 DoD 引用的 `evidence-local/...` 不在仓库、git 对象或 GitHub tree 中，本轮无设备可重跑 | 无（不得据此记 PASS） |
| B4 | endpoint 包 r17 重建 | **CI 构建已落地**：24.10.8 IPK 与 25.12.6 APK 全目标产出并列于 PR artifact/sha256；feed 签名仍由发布流水线完成，本环境无私钥。构建使用 `NO_DEPS=1` 跳过同一步的依赖闭包构建：Core 与依赖已在矩阵前序步骤单独构建，产物 payload 与依赖声明完整并由 `verify_apks.py` 校验 | CI artifact + `docs/apk-verification.json` + `docs/evidence/pm2-v2-2026-12-18/artifacts.json` |

## C. 设备与升级

| # | 条目 | 判定 | 证据 |
|---|---|---|---|
| C1 | 24.10.2 → 24.10.8 跨版本 sysupgrade | **UNVERIFIED**：配置哈希 `214a8ad8…`、policy `8d24bf6f…` 的原始抓取未随仓库提交，无法复核 | `docs/evidence/pm2-v2-2026-12-18/m9/device-final-state.json`（标注 unverified） |
| C2 | 同版本 sysupgrade（历史） | 历史候选，仅作旁证 | 既有 lab 记录 |
| C3 | AIO APK 双向迁移 | **UNVERIFIED**：原引用目录缺失，本轮未重跑 | 无（不得据此记 PASS） |

## D. M7 对照与门禁

| # | 条目 | 判定 | 证据 |
|---|---|---|---|
| D1 | v1 四连击（10×1000 ms，无预热） | **RECORDED SUMMARY ONLY**：比值 0.812 / 1.248 / 1.008 / 1.283，原始产物缺失；`run-1d29fb3` 的提交不含 v2 代码，不能绑定 source fingerprint | `docs/evidence/pm2-v2-2026-12-18/m7/v2-four-run.json`（historical/unverified） |
| D2 | v2 四连击（50×200 ms、预热 2 s、有效 40） | **RECORDED SUMMARY ONLY**：比值 0.953 / 0.935 / 1.008 / **1.121**，原始产物缺失，本轮未重跑；不得当作当前提交的新证据 | 同上 |
| D3 | 尾延迟归因 | **UNVERIFIED**：81.7/83.7/84.3 ms 的原始 trace 不在仓库 | 同上 |
| D4 | 采样口径 | v2 仅采样修正；`候选 p95 / 控制 p95 ≤ 1.10` 阈值未变；50×200 ms 为固定约束 | 本文件与 `docs/BENCHMARK_PROTOCOL.md` |
| D5 | 结论 | 该候选**不能稳定满足** 1.10× 延迟门；属产品结论 | D1–D3（历史数据，未重跑） |

## E. Plan 链状态

| # | 条目 | 判定 |
|---|---|---|
| E1 | `verified_plan_create` | **BLOCKED**：`verified-plan-evidence-attempt-invalid`，唯一失败门 `p95LatencyWithinTenPercent`（1.121 > 1.10） |
| E2 | approve / apply / read-back / monitor / restore | **未执行**（无 Plan 可进入），不记 PASS、不记 skipped |
| E3 | 自主能力 | 不晋升；Runtime 维持 `pm.noop` 默认；`flow_offloading` 自动能力关闭 |
| E4 | 后续条件 | 需要新候选或明确的延迟优化；不允许调低门限或追加运行凑通过 |

## F. 未验证项（明确不记 PASS）

1. r112/r17 包在真实设备上的安装、升级、回滚与消费者兼容（需设备重跑）。
2. endpoint 包的 feed 签名（CI 只产出未签名构建产物；发布签名需私钥）。
3. 12-target SDK 构建矩阵之外的运行时矩阵（需 CI/设备）。
4. 物理硬件转发 A/B、12 小时硬件 soak、Hyper-V/KVM 热插拔。
5. 真实浏览器 LuCI 计划卡旅程（因 Plan 链 BLOCKED 无法进入）。
6. 跨 boot lease 恢复（因 Plan 链 BLOCKED 无法进入）。
7. M4 第四轮（依赖 autonomy 候选，Runtime 当前 `pm.noop`）。
8. v2 四连击与设备末态的原始抓包（本轮只有摘要，原始产物未随仓库保存）。

## G. 原契约与 J01–J20

- 原 `goal/PM-2.0-Autonomy-LuCI-Goal-32def8f.md` 缺失，J01–J20 **无法逐条判定**。
- 本 DoD 的 A–F 是可实际判定的替代口径，**不声称覆盖或满足原 J01–J20**。
- 总体 verdict：`NOT_COMPLETE`。发布范围仅为**稳定基础版源码候选（non-promotable）**，
  不宣称 PM 2.0 完成或 Stable；`flow_offloading` 自动能力保持关闭，Runtime 保持
  `pm.noop` 默认，尾延迟 1.121 > 1.10 为已知限制，门限未改。
