# PM 2.0 收口 DoD（重建版）

> **原契约缺失。** `goal/PM-2.0-Autonomy-LuCI-Goal-32def8f.md` 在本环境与仓库中均不存在，
> 也未找到可追溯副本。以下不是对原契约的还原或补写，而是本轮重建的验收口径；
> 原 J01–J20 因缺少契约文本**无法逐条判定**，本文件不以任何替代条目宣称其“已满足”。

定位：**稳定基础版交付**。Plan 自主链不晋升，Runtime 保持 `pm.noop` 默认，
`flow_offloading` 自动能力关闭。候选尾延迟（整形队列上沿 82–84 ms、预热边界后易触发）
列为已知限制，不包装为测量问题。

## A. 离线门禁

| # | 条目 | 判定 | 证据 |
|---|---|---|---|
| A1 | 主机单测（含 companion v2 采样、p95 最近秩、<30 无效） | 以 `make test` 输出为准 | 本仓 `tests/` |
| A2 | 契约校验（schema/示例/ubus 方法） | 以 `make lint` 输出为准 | `contracts/`、`schemas/` |
| A3 | 宿主语法与源码门禁 | 以 `make syntax`、`make source-gates`、`make audit` 为准 | `docs/HOST_SYNTAX_REPORT.json`、`docs/SOURCE_GATES.json`、`docs/FINAL_AUDIT.md` |
| A4 | GitHub Actions（static + 包构建/矩阵） | 以 PR 的 CI run 结论为准；未跑完前记 PENDING，不记 PASS | PR 链接与 run ID |
| A5 | v2 采样契约字段 | `requestedLatencySamples=50`、`latencyIntervalMs=200`、`latencyWarmupDiscardMs=2000`、有效样本 ≥30、跨指纹 fail-closed | 代码/契约/单测 |

## B. 包生命周期

| # | 条目 | 判定 | 证据 |
|---|---|---|---|
| B1 | IPK 安装/升级/卸载/重装（24.10.x） | 历史候选 scoped PASS；**r112 包本身未在本环境重跑** | 既有 lab 证据与 CI 构建产物 |
| B2 | APK 安装/升级/卸载/重装（25.12.x） | 历史候选 scoped PASS；**r112 包本身未在本环境重跑** | 同上 |
| B3 | split → all-in-one 迁移 | PASS（实验环境，见 C3） | `evidence-local/offline-2026-12-18/aio-apk/` |
| B4 | endpoint 包 r17 重建与签名 | **未执行**：本环境无 OpenWrt SDK 与签名私钥，只能由 feed/CI 流水线完成 | 见 F 未验证项 |

## C. 设备与升级

| # | 条目 | 判定 | 证据 |
|---|---|---|---|
| C1 | 24.10.2 → 24.10.8 跨版本 sysupgrade | PASS：配置哈希 `214a8ad8…`、policy `8d24bf6f…` 前后全等，core running、无锁、无 pending | `evidence-local/offline-2026-12-18/xversion-sysupgrade/` |
| C2 | 同版本 sysupgrade（历史） | PASS（历史候选），仅作旁证 | 既有 lab 记录 |
| C3 | AIO APK 双向迁移 | PASS：split → all-in-one → split，包集合与版本一致 | `evidence-local/offline-2026-12-18/aio-apk/` |

## D. M7 对照与门禁

| # | 条目 | 判定 | 证据 |
|---|---|---|---|
| D1 | v1 四连击（10×1000 ms，无预热） | 比值 0.812 / 1.248 / 1.008 / 1.283；2 次超 1.10× | `evidence-local/run-1d29fb3/m7/online-2026-12-18/` |
| D2 | v2 四连击（50×200 ms、预热 2 s、有效 40） | 比值 0.953 / 0.935 / 1.008 / **1.121**；1 次超 1.10× | `evidence-local/run-1d29fb3/m7/v2-2026-12-18/` |
| D3 | 尾延迟归因 | 真实尾部（81.7/83.7/84.3 ms，2/3 在预热边界后 1 s 内），非单点尖峰、非收尾、非丢包重传 | `…/v2-2026-12-18/TAIL-ATTRIBUTION.md` |
| D4 | 采样口径 | v2 仅采样修正；`候选 p95 / 控制 p95 ≤ 1.10` 阈值未变 | 本文件与 `docs/BENCHMARK_PROTOCOL.md` |
| D5 | 结论 | 该候选**不能稳定满足** 1.10× 延迟门；属产品结论 | D1–D3 |

## E. Plan 链状态

| # | 条目 | 判定 |
|---|---|---|
| E1 | `verified_plan_create` | **BLOCKED**：`verified-plan-evidence-attempt-invalid`，唯一失败门 `p95LatencyWithinTenPercent`（1.121 > 1.10） |
| E2 | approve / apply / read-back / monitor / restore | **未执行**（无 Plan 可进入），不记 PASS、不记 skipped |
| E3 | 自主能力 | 不晋升；Runtime 维持 `pm.noop` 默认；`flow_offloading` 自动能力关闭 |
| E4 | 后续条件 | 需要新候选或明确的延迟优化；不允许调低门限或追加运行凑通过 |

## F. 未验证项（明确不记 PASS）

1. r112/r17 包在真实设备上的安装、升级、回滚与消费者兼容（需 CI/设备重跑）。
2. endpoint 包重建与签名（需 SDK 与私钥，本环境不具备）。
3. 12-target SDK 构建矩阵与运行时矩阵（需 CI）。
4. 物理硬件转发 A/B、12 小时硬件 soak、Hyper-V/KVM 热插拔。
5. 真实浏览器 LuCI 计划卡旅程（因 Plan 链 BLOCKED 无法进入）。
6. 跨 boot lease 恢复（因 Plan 链 BLOCKED 无法进入）。
7. M4 第四轮（依赖 autonomy 候选，Runtime 当前 `pm.noop`）。

## G. 原契约与 J01–J20

- 原 `goal/PM-2.0-Autonomy-LuCI-Goal-32def8f.md` 缺失，J01–J20 **无法逐条判定**。
- 本 DoD 的 A–F 是可实际判定的替代口径，**不声称覆盖或满足原 J01–J20**。
- 总体 verdict：`NOT_COMPLETE`。
