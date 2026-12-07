# PM 2.0 Autonomy — DoD 映射与剩余风险（2026-12-08）

执行契约：[PM-2.0-Autonomy-LuCI-Goal-32def8f.md](/Users/yunshu/Downloads/PM-2.0-Autonomy-LuCI-Goal-32def8f.md)。
本文按契约第 15 节门禁与第 16 节要求，把原始问题映射到改动位置、测试/实机证据与剩余风险。**结论：Goal 未完成**；仍有阻断项，未发布 Stable、未打 tag、未合并 main。

## 0. 源码与环境身份

| 项 | 值 |
|---|---|
| HEAD | `9d3e95978281033a2ee74cf60fc21eec5d251ca4`（分支 `verify/bfc5a272-2026-12-07`） |
| 工作树 | dirty（本轮 4 处源码/测试改动尚未提交） |
| 最终指纹 | `da1562c0d992601e8f37fffbc5a0cd1157adcafe14dbcc87511f9644b0ffecb9` |
| 最终包（25.12.6 x86_64 APK） | AIO `31fab76c…`、core `c180ab98…`、endpoint `91010d33…`、split UI `eb46516d…`、glue `495b37a9…`、runtime `896f876c…`、manager `3c756e14…` |
| 实机 | pm32：OpenWrt 25.12.6 x86_64，QEMU TCG，2 vCPU；pm31/pm33/pm35 保留 |
| 证据根 | `docs/evidence/pm2-current-da1562c0-2026-12-08/`、`docs/evidence/pm2-ci-9d3e959-2026-12-08/`、`docs/evidence/pm2-current-e5c2cd2-2026-12-07/` |

## 1. Definition of Done 门禁

| # | 门禁 | 状态 | 证据 / 缺口 |
|---|---|---|---|
| 1 | B01–B07 逐项核实 | **PARTIAL** | 见第 2 节。B03/B05 最终提交 `e66dfe9` 的 12 目标矩阵、50 包本地 hash 复核、独立聚合 PASS 与 8 类负例拒绝已归档；B07 已用官方归档 RC SDK 元数据验证；B01 仍需真实 feed/源码归档的最终产物对账，B02 三 staging 变体、B04/B06 剩余项仍开。 |
| 2 | 初装即只读分析、未授权不产生副作用 | **PASS（当前包）** | 25.12 初装后 Core/procd 启动并生成只读 profile；无授权时 UI/RPC 拒绝且无 session/worker/transaction/lock（`pm2-current-e5c2cd2-2026-12-07/m7/m7-ui-matrix.json`）。 |
| 3 | 双智能模式共享后端，Core 强制授权且可撤销 | **PASS（功能）** | `authorization_grant` 精准 action/target 绑定、CAS/revision、pause/resume/revoke、过期/重启；本轮 autopilot 以精确目标启动；证据 `m4m6/summary.json`。 |
| 4 | 自动准备→检测→测试→证据→决策→方案→正式应用→持续验证 | **PASS（loopback 当前包，跨一个 core 构建边界）** | `bench-097be446-66619810`：Rill `obs-66607130` → endpoint claim/control → candidate apply `tx-…66693229-1` → rollback → plan `plan-67b6c1f0…` → autopilot approve → apply `tx-…66792509-2` → 包移除 restore（verified）→ live `212992` 读回。最终构建补充验证 idempotent create 与 restore 读回。 |
| 5 | 非 Hyper-V 动作在真实/隔离 OpenWrt 完成合法自动测试到正式策略闭环 | **PASS（隔离 VM，loopback）** | 同上；`network.buffers` 在 25.12.6 隔离 VM 上完成。**未覆盖**：LAN→WAN、物理 NIC；能力矩阵逐动作限制见第 2/3 节。 |
| 6 | 无端点/无收益/证据不足/Rill 不可用/健康失败/计划变化/撤权/重启/并发安全降级 | **PARTIAL** | 无端点、无收益、证据不足、健康失败、rollback 失败、撤权/重启在既有与本轮证据中有覆盖；最终构建上的并发/计划变化/Rill 不可用组合未逐一重跑。 |
| 7 | 普通用户无需 SSH/对比 Core-Rill/手贴 JSON/逐动作批准 | **PARTIAL** | LuCI 授权之旅 + autopilot 自动应用已实测；本轮 M4 操作由 ubus 驱动，未重新走完整浏览器授权旅程；最终构建无新 UI 证据。 |
| 8 | 概览为主入口、IA 简化、专家功能完整、状态一致 | **PARTIAL** | `menu.d` 四一级入口 + expert 子项；e5c2cd2 包 18 张截图 PASS。最终构建 Run 47887226479 的 zh_cn 2460 行 PASS，en 在 320/568 宽度 Settings 因主题单行 CBI 标题截断失败；已在 `ui.css` 增加窄屏换行规则与回归断言，待新构建重跑。 |
| 9 | 安全不变量/所有权/事务/共享 Runtime/主题/既有测试无退化 | **PASS（主机）** | host suite `327 tests OK`；Runtime/manager 在每轮 PM 安装/卸载中保留；事务 rollback 读回；原生主题 bootstrap 覆盖（其他主题未安装）。 |
| 10 | IPK/APK 正式包安装及关键任务有当前 SHA 证据 | **PARTIAL** | IPK/APK x86 实装与生命周期、aarch64 armsr 实装完成；最终提交 `e66dfe9` 的 12 目标包与 x86 设备 AIO 逐字节一致并已归档；非 x86 实机安装、最终构建升级/降级与故障注入仍缺。 |
| 11 | 全部必须门禁达到最新契约；未覆盖项显式标注；不发布 Stable | **PASS（未发布）** | 本文件显式列出未覆盖项；未打 tag/未发布/未合并 main。 |

## 2. B01–B07

| ID | 原始问题 | 解决方式 / 落点 | 证据 | 状态与剩余风险 |
|---|---|---|---|---|
| B01 | 版本解析仅主机片段，四 recipe 相对链接未在真实产物核对 | `package-version.mk`、四 recipe；`tests/test_package_version_rule.py` 覆盖 repo/feed symlink/SDK staging/tar 四上下文 | `pm2-final-e66dfe9-2026-12-08/b01/summary.json`：对当前提交的真实 `git archive` 解包后，四个 recipe 的 `VERSION`/`package-version.mk` 真实相对链接在归档目录与真实 feed 符号链接下均解析为 `1.1.2`；run 47887226626 是官方 SDK + 真实 feed 的 12 目标构建结果 | **PASS（链接/解析）**；fixture 与真实构建分栏记录。 |
| B02 | Runtime/manager staging 可能误用 PM 解析器；manager 食谱来自错误树 | 工作流 `git archive manager_commit` + fail-closed release 比较；`audit_rill_sdk_staging.py` | `rill-sdk-staging` PASS：runtime `9ef47d6…`、manager `6a0ba13…`，`usesPmResolver=false`，qualification run `45174192577` | **PARTIAL**：契约要求的三 staging 变体（literal legacy、root VERSION legacy、adjacent helper）仍需逐项产物化；二进制/包 hash 已在 manifest 记录。 |
| B03 | 矩阵 split 省略规则与负例 | `verify_apks.py`、`build_evidence.py`、aggregate | run 47887226626（head `e66dfe9`）：12/12 success；`docs/evidence/pm2-final-e66dfe9-2026-12-08/` 归档 12 行 raw metadata/verification、50 包本地重算 hash 全一致、独立聚合 PASS；`matrix-negatives/summary.json`：stale/cross-SHA/duplicate/missing-target/wrong-arch/missing-package/wrong-hash/dirty 全部拒绝；x86_64 split composition 规则保留 | **PASS（构建/聚合门禁）**；非 x86 实机运行仍属 M8/M9 缺口。 |
| B04 | 仅非 booted/合成 consumer 验证 | 真实 apk/opkg + 包脚本 | APK 生命周期（split→unified 文档化迁移、卸载/重装、截断拒绝、Runtime/manager 保留、UCI/history 保留）；IPK 安装/移除/重装/conffile 保留/截断拒绝；aarch64 armsr 实装 | **PARTIAL**：最终指纹未重跑；升级/降级、独立 Runtime/manager consumer 共存、注入 postinst/prerm 故障恢复仍缺。 |
| B05 | 证据跨 SHA/同 HEAD 不同 fingerprint | `scripts/source_identity.py`、aggregate 拒绝规则 | `pm2-final-e66dfe9-2026-12-08/ci-package-provenance.json`：run 47887226626、head `e66dfe9`、12 目标 50 包逐文件重算全部匹配；`build-matrix-aggregate.json` verdict PASS；负例证明 stale/跨 SHA/dirty/重复/缺失/错架构/错 hash 均被拒绝 | **PASS（最终提交绑定）**；任何新源码改动会使本矩阵降级，需重建。 |
| B06 | README 菜单归属、版本/footer/契约/翻译不一致 | README 中英、menu.d、contracts/schema、release checklist | M7 实测页面 footer `v1.1.2-r38`；menu 与源码一致；README 不再声称顶层 Network | **PARTIAL**：最终构建的翻译缓存、发布检查表与全部文档逐项对账未完成。 |
| B07 | resolver 接受任意非空字符串 | 单行 `MAJOR.MINOR.PATCH[-rc.N]` + RC 映射；缺失/空/非法/多行/CRLF 负例 | `tests/test_package_version_rule.py` 通过；`pm2-final-e66dfe9-2026-12-08/b07/summary.json`：archive.openwrt.org 真实 RC SDK `openwrt-sdk-23.05.0-rc4-x86-64_gcc-12.3.0_musl.Linux-x86_64.tar.xz` 及其官方 SHA256 被 CI 规则解析；PM RC `2.0.0-rc.3`→`2.0.0_rc3`→公开名 `-rc.3`；缺失 VERSION/断链/归档断链全部拒绝且不产生版本 | **PASS（真元数据 + 失败负例）**；剩余仅为后续版本复核。 |

## 3. A01–A07（原始问题 → 解决 → 证据）

| ID | 解决方式 / 落点 | 证据 | 状态与风险 |
|---|---|---|---|
| A01 | `candidate_actions()`/`apply_action()` 统一为能力→候选→合法实验→证据→策略；能力矩阵见 inventory | loopback `network.buffers` 全链路；`nic.ring.floor` 仍仅 Hyper-V 安全直改 | **PARTIAL**：逐动作/逐平台晋升矩阵未全部实测；Hyper-V 未覆盖。 |
| A02 | 无 LuCI 参与的任务调度、自动证据、endpoint 协作；无端点降级 | Core 自动启动 `bench-…66619810` 并 spawn endpoint；无端点路径既有证据 | **PARTIAL**：最终构建无端点降级未重跑。 |
| A03 | 独立 Verified Plan + 事务 apply/read-back/health/restore | `plan-67b6c1f0…` create→approve→apply→restore；`tx-…66792509-2` rollback verified | **PASS（loopback）**。 |
| A04 | 双模式、版本化授权、安全迁移；无授权不启动副作用 | grant/revision/CAS/expiry/revoke；本轮 autopilot 精确绑定 | **PARTIAL**：最终构建的迁移/并发撤权未重跑。 |
| A05 | Rill 仅 advisory；失败/不确定主动 NO_OP | 决策 `advisory=true`；最终构建 Rill 返回 NO_OP 且未启动实验；feedback accepted | **PASS（行为）**。 |
| A06 | 依赖解析/冲突审查/组件管理归属 | 既有 M3/M6 证据与 catalog blockers | **PARTIAL**：最终构建未重跑缺包/冲突 UX。 |
| A07 | 遥测/决策/调度解耦，只读 RPC 无副作用 | `schedule_telemetry`/`resources`/`recommendations` 路径与测试 | **PARTIAL**：最终构建的资源/长稳测量未重跑。 |

## 4. U01–U07 与 T01

| ID | 解决方式 | 证据 | 状态与风险 |
|---|---|---|---|
| U01 | 四一级入口（Overview / Smart optimization / History / Settings）+ expert 子项；旧视图保留深链 | `menu.d`；M7 截图 | **PASS（e5c2cd2 包）**；最终构建未重跑浏览器。 |
| U02 | 状态独立加载、局部失败可区分 | M7 overview 各卡片 + 0 console error/0 failed response | **PASS（e5c2cd2）**。 |
| U03 | 单一后端方案、严格事务状态映射、实时刷新 | M7 plan rev1→3→4、history 35 卡片 | **PASS（e5c2cd2）**。 |
| U04 | 可恢复/可取消、绑定准确候选与路径 | M7 journey + 本轮 autonomy 会话 | **PASS（功能）**；最终构建浏览器未重跑。 |
| U05 | 组件管理/普通学习/专家决策分区 | menu + settings 页 + M7 截图 | **PASS（e5c2cd2）**。 |
| U06 | 活动记录/恢复/原始事务展开/实时一致 | history 行与事件展开证据 | **PASS（e5c2cd2）**。 |
| U07 | 基础设置简化、专家保留、后端强制不变量 | settings 保存（goal round trip）、expert 页 | **PASS（e5c2cd2）**。 |
| T01 | 同 SHA 正式包安装 + 真实 RPC/事务/端到端门禁 | `pm2-current-e5c2cd2-2026-12-07/m7/`；da1562c0 实装 + autonomy；最终矩阵 run 47887226626 | **PARTIAL**：最终提交的 Core/AIO 包已在 pm32 实装并完成 autonomy/Verified Plan 证据；最终构建浏览器矩阵 zh_cn PASS、en 截断失败已修复待重跑。 |

## 5. 本轮发现并修复的问题（原始问题 → 文件/符号 → 测试/实机证据）

1. **worker 启动竞态（ubus-status-timeout / ubus-autonomy_task-timeout）**
   - 落点：`performance-manager.uc::loopback_endpoint_worker_start`（pending + 50 ms `uloop.timer`）、`::resources`（`coreInstanceId`/`running`）、`::boot_id`（缓存）；endpoint `await_core`、`assert_binding_live`、claim `timeout=60`、submit `timeout=75`、`RUN_TIMEOUT_SECONDS=240`。
   - 测试：`tests/test_loopback_endpoint_worker.py`（deferred spawn、light binding、timeout 断言）。
   - 实机：失败会话 `65830229`/`66116700` → 完成会话 `66619810`。
2. **Verified Plan 幂等顺序（plan-provider-state-drift）**
   - 落点：`verified_plan_create` 既有 plan 扫描（含 `restored`）前置；`autonomy_reconcile_benchmark_task` 的 restored 分支。
   - 测试：`tests/test_autonomy_authorization.py`（扫描先于环境比较、restored 分支）。
   - 实机：最终构建 `verified_plan_create` 返回 `ok=true idempotent=true status=restored revision=4`。

## 6. 未完成 / 阻断项（按对 Goal 的影响排序）

1. **最终矩阵回归**：`e66dfe9` 的矩阵已 PASS 并归档；M7 en 截断修复使源码前进，必须重建 UI/AIO 包、重跑 12 目标矩阵和 LuCI Gate，旧矩阵降级为历史证据。
2. **M4/M5/M6 单构建闭环**：正向测量 + plan create/apply/restore 跨一个 core 构建边界；最终构建只补验 restore 读回与幂等 create。Rill 在最终构建返回 NO_OP，未强制重跑（清空学习状态会改变证据含义）。
3. **M7 最终构建浏览器矩阵**：zh_cn 2460 行 PASS；en 的 Settings 320/568 截断已由 `.pm-settings-page` 换行规则修复，需新构建重跑中英文全矩阵。
4. **真实网络与硬件**：LAN→WAN 隔离拓扑、真实 forwarding route identity、物理 NIC/驱动/offload 未覆盖；loopback 证据严格标注。
5. **包生命周期剩余**：最终构建的升级/降级、独立 Runtime/manager consumer、注入 postinst/prerm 故障恢复；非 x86 实机安装。
6. **活动负载 soak 与资源**：有 878a9d65 的 12 h 空闲 soak；最终源码的活动负载/故障/CPU/内存/disk/日志增长未重跑。
7. **B01/B07**：两项均已用真实归档/官方元数据闭合；后续版本发布前复核即可。
8. **主题/人工可访问性**：仅 bootstrap 主题；其他主题与人工复核未覆盖。
9. **文档/翻译/发布检查表**：最终逐项对账未完成；未发布 Stable、未打 tag。

## 7. 复现命令（本轮关键项）

```bash
# 主机测试（需要 jsonschema/pyyaml）
python3 -m venv /tmp/pmvenv && /tmp/pmvenv/bin/pip install jsonschema pyyaml
/tmp/pmvenv/bin/python -m unittest discover -s tests        # 327 tests OK

# 源码身份
python3 -c 'from pathlib import Path; from scripts.source_identity import source_identity; print(source_identity(Path(".")))'

# 设备（经 .223 端口转发）
ssh windows-ubuntu 'ssh -p 12244 root@127.0.0.1 "ubus call performance-manager autonomy_task"'
ssh windows-ubuntu 'ssh -p 12244 root@127.0.0.1 "ubus call performance-manager verified_plan_status"'
ssh windows-ubuntu 'ssh -p 12244 root@127.0.0.1 "cat /proc/sys/net/core/rmem_max"'
```

## 8. 2026-12-08 更新：最终矩阵归档、负例、B07 与 M7 截断修复

- 最终矩阵 run `47887226626`（head `e66dfe9970bca62e95f647faf9d5fda7cc6711dd`）12/12 success。`docs/evidence/pm2-final-e66dfe9-2026-12-08/` 归档：`build-matrix-aggregate.json`（verdict PASS）、12 行 `build-metadata.json`/`apk-verification.json`、`ci-package-provenance.json`（50 包本地重算全部匹配）、x86_64 AIO APK 与设备包逐字节一致（`31fab76c…`）。
- 独立重跑 `scripts/aggregate_build_matrix_evidence.py`：PASS、12 targets、7 packages、`releaseEligible=true`。
- 负例（`matrix-negatives/summary.json`）：baseline PASS；stale expected commit、cross-SHA splice、duplicate target、missing target、wrong architecture、missing package、wrong hash、dirty source 全部 exit≠0 并记录真实错误行。
- B02 manager 权威性修正：M4/M6 运行时曾使用本地未提交 manager `3c756e14…`（脚本 `5166490d…`），不在测量写路径；设备已改装 CI pinned manager `9bba100f…`（脚本 `ca90b014…`，commit `6a0ba13…`），`rill-runtime-manager status` 与 Core `rill_status` 握手通过。修正写入 `pm2-current-da1562c0-2026-12-08/manifest.json` 的 `managerQualification`。
- B07：`b07/summary.json` 使用 `archive.openwrt.org` 的真实 RC SDK 索引与 `sha256sums`（`downloads` 对已退役 RC 返回 503，已记录），CI 规则解析出 `openwrt-sdk-23.05.0-rc4-…tar.xz` 与官方 SHA256；PM RC 映射、公开文件名回转、缺失 VERSION/断链/归档断链拒绝全部记录。
- M7：Run `47887226479` 的 `zh_cn` 成功（2460 行），`en` 在 320×900/320×568 的 Settings 页因主题 `white-space: nowrap` 的 CBI 标题截断失败。修复：`ui.css` 在 `≤600px` 对 `.pm-settings-page` 的 `.cbi-value-title/.cbi-section-descr/.cbi-value-description` 允许换行；`tests/test_contracts.py` 增加断言。源码因此前进，需重建包并重跑矩阵与 LuCI Gate。
