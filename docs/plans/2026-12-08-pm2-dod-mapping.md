# PM 2.0 Autonomy — DoD 映射与剩余风险（2026-12-08）

执行契约：[PM-2.0-Autonomy-LuCI-Goal-32def8f.md](/Users/yunshu/Downloads/PM-2.0-Autonomy-LuCI-Goal-32def8f.md)。
本文按契约第 15 节门禁与第 16 节要求，把原始问题映射到改动位置、测试/实机证据与剩余风险。**结论：Goal 未完成**；仍有阻断项，未发布 Stable、未打 tag、未合并 main。

## 0. 源码与环境身份

| 项 | 值 |
|---|---|
| HEAD | `8f5e65a`（M7 窄屏 section tab 换行修复；产品源码前进）；此前 `0322e3f` 仅工作流重试、`d361b29` 为其产品基线（历史证据） |
| 工作树 | 产品 tracked tree clean；本轮仅更新 docs/evidence 与计划记录（fingerprint 排除路径） |
| 最终指纹 | 以 commit `8f5e65a` 为准；clean-tree `worktreeFingerprintSha256` 为 `e3b0c442…`（空 diff） |
| 最终包（25.12.6 x86_64 APK） | 由新 run `48123294881`（head `8f5e65a`）重建；`d361b29` 的 `07ca314ce6f1…` 等按规则降级为历史 |
| 实机 | pm32：OpenWrt 25.12.6 x86_64，QEMU TCG，2 vCPU；pm31/pm33/pm35 保留 |
| 证据根 | 待建 `docs/evidence/pm2-final-8f5e65a-2026-12-09/`；`docs/evidence/pm2-final-d361b29-2026-12-08/` 为历史 |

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
| 10 | IPK/APK 正式包安装及关键任务有当前 SHA 证据 | **PASS（现有设备/格式范围）** | `pm2-final-d361b29-2026-12-08/device/install-lifecycle.json`：25.12.6 x86 APK 升级、24.10.8 x86 IPK 全新安装/升级/降级/注入 prerm 失败恢复、24.10.8 aarch64 IPK 全新安装；core/UI 实装 hash 与矩阵 metadata 一致；x86_64 AIO APK `07ca314ce6f1…` 与 run `47900263559` 产物一致。仍缺：非 x86 实机、本提交 split→unified APK 重跑、注入 postinst 失败。 |
| 11 | 全部必须门禁达到最新契约；未覆盖项显式标注；不发布 Stable | **PASS（未发布）** | 本文件显式列出未覆盖项；未打 tag/未发布/未合并 main。 |

## 2. B01–B07

| ID | 原始问题 | 解决方式 / 落点 | 证据 | 状态与剩余风险 |
|---|---|---|---|---|
| B01 | 版本解析仅主机片段，四 recipe 相对链接未在真实产物核对 | `package-version.mk`、四 recipe；`tests/test_package_version_rule.py` 覆盖 repo/feed symlink/SDK staging/tar 四上下文 | `pm2-final-e66dfe9-2026-12-08/b01/summary.json`：对当前提交的真实 `git archive` 解包后，四个 recipe 的 `VERSION`/`package-version.mk` 真实相对链接在归档目录与真实 feed 符号链接下均解析为 `1.1.2`；run 47887226626 是官方 SDK + 真实 feed 的 12 目标构建结果 | **PASS（链接/解析）**；fixture 与真实构建分栏记录。 |
| B02 | Runtime/manager staging 可能误用 PM 解析器；manager 食谱来自错误树 | 工作流 `git archive manager_commit` + fail-closed release 比较；`audit_rill_sdk_staging.py` | `rill-sdk-staging` PASS：runtime `9ef47d6…`、manager `6a0ba13…`，`usesPmResolver=false`，qualification run `45174192577` | **PARTIAL**：契约要求的三 staging 变体（literal legacy、root VERSION legacy、adjacent helper）仍需逐项产物化；二进制/包 hash 已在 manifest 记录。 |
| B03 | 矩阵 split 省略规则与负例 | `verify_apks.py`、`build_evidence.py`、aggregate | run 47887226626（head `e66dfe9`）：12/12 success；`docs/evidence/pm2-final-e66dfe9-2026-12-08/` 归档 12 行 raw metadata/verification、50 包本地重算 hash 全一致、独立聚合 PASS；`matrix-negatives/summary.json`：stale/cross-SHA/duplicate/missing-target/wrong-arch/missing-package/wrong-hash/dirty 全部拒绝；x86_64 split composition 规则保留 | **PASS（构建/聚合门禁）**；非 x86 实机运行仍属 M8/M9 缺口。 |
| B04 | 仅非 booted/合成 consumer 验证 | 真实 apk/opkg + 包脚本 | APK 生命周期（split→unified 文档化迁移、卸载/重装、截断拒绝、Runtime/manager 保留、UCI/history 保留）；IPK 安装/移除/重装/conffile 保留/截断拒绝；aarch64 armsr 实装；`pm2-final-d361b29-2026-12-08/device/install-lifecycle.json` 新增 pm33 r38→r31 降级→r38 升级与注入 prerm 失败恢复 | **PASS（现有设备范围）**：最终提交的跨版本升级/降级与 prerm 失败恢复已实测；仍缺本提交 split→unified APK 重跑、注入 postinst 失败、独立真实 consumer 共存 |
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

## 9. 2026-12-09 更新：最终源码 d361b29 的状态

| 项 | 状态 | 证据 / 缺口 |
|---|---|---|
| 源码身份 | HEAD `d361b29a0a23fa8747cfbb412270084213b43632`，tracked clean | `final-release-evidence.json`（PASS）、host suite 327 OK、source gates PASS |
| B01 | PASS | `pm2-final-d361b29-2026-12-08/b01/summary.json`（真实 git archive + feed symlink，四 recipe 解析 1.1.2） |
| B02 | PASS | `b02/rill-sdk-staging.json`：literal legacy（pinned）、root VERSION legacy、adjacent shared helper 三种 staging 均与 PM 版本隔离；runtime/manager 锁与 qualification 保持 |
| B03 / B05 | PASS（构建/聚合） | run `47900263559` 12/12；独立聚合 12 targets PASS；`ci-package-provenance.json` 50 包本地重算全部一致；`matrix-negatives/summary.json` 8 类负例全部拒绝 |
| B07 | PASS | `b07/summary.json`（官方归档 RC SDK 元数据 + 失败链接负例） |
| B04 / M8 实装 | PASS（现有设备范围，含升级/降级与故障注入） | `device/install-lifecycle.json`：pm32 apk 升级；pm33 24.10 x86 全新安装 + 缺失依赖/截断拒绝 + **r38→r31 降级 → r31→r38 正常升级**（UCI `31fe98b5…` 保留，core `41cba772…`、UI CSS `9cd518eb…` 恢复）+ **注入 prerm 失败**（daemon 停止 + init 脚本不可执行 → opkg 拒绝移除、包与 UCI 保留；恢复后正常移除保留 runtime/manager）→ 重新安装；pm35 aarch64 全新安装。均跑正式包脚本；仅跨版本降级使用 opkg `--force-downgrade`，未用 force-overwrite/depends/no-scripts。仍缺：本提交 split→unified 重跑、注入式 postinst 失败 |
| M4 | PARTIAL（沿用 + 最终实装复核） | 最终实装自主任务按 Rill 决策创建 `network.busy_poll` 任务/端点会话，未取得正向收益后 blocked，取消/撤权后无 lock/worker；Core/Runtime/manager/endpoint 包与 `da1562c0` 正向证据逐字节一致（`m4m6/binary-identity.json`），正向链路沿用该证据 |
| M5 | PASS（负向门禁）+ 沿用正向 | 最终实装手动 A/B：session validated、`tx-…-5`、reward `0.00074`、throughput improved、p95 在 10% 内，但低于 `0.03`，`verified_plan_create` 如实拒绝；正向 apply/restore 沿用 `da1562c0` 证据（包二进制一致） |
| M7 | PARTIAL | zh_cn Gate 运行中；en 因 `downloads.openwrt.org` 的 `libopenssl3` 下载 wget 4 瞬时失败（非产品），待重跑；最终构建的中英文截图矩阵尚未归档 |
| 资源/长稳 | PARTIAL | `device/activity-5min.json` 有界活动（334 s）稳定；12 h idle soak 属 878a9d65，最终源码活动负载/故障 soak 未重跑 |
| LAN→WAN | **PARTIAL（配对/测量 PASS，自主晋升未实现）** | `m4-lanwan/pairing-forwarding.json`：隔离拓扑（client 192.168.77.2 → router 192.168.77.1 → host 192.168.3.223）真实转发可达；PM 检测 `path:lan-to-wan`、route identity `route-v3:7fa903c9`；LAN client 与 WAN server 两个 pair 均 `active`，显式 companion 测量 `19.74 Mbps`、p95 `2.9 ms`、0 retransmit；随后两个 pair 同时 `revoked`（rev 4）。**缺口**：`benchmark_endpoint_capability` 对 forwarding 仍 fail-closed，自主 forwarding 会话无法创建（源码门禁有意保持），本测量未创建 Verified Plan；转发 WAN 为 QEMU user-mode，非物理 NIC |
| 物理/主题/人工 | 未覆盖 | 无物理 NIC/驱动/offload；仅 bootstrap 主题；未做人工可访问性复核 |

结论：构建门禁与包生命周期证据已绑定最终源码；M7 中英文矩阵与 LAN→WAN 自主配对仍未闭合，Goal 不能标记完成。

## 10. 2026-12-09 最终状态：8f5e65a（替代第 9 节）

| 项 | 状态 | 证据 / 缺口 |
|---|---|---|
| 源码身份 | **PASS**：HEAD/产品源码 `8f5e65a3520dabf7560fc347166057d9d3b198aa`，tracked clean | `pm2-final-8f5e65a-2026-12-09/final-release-evidence.json`（PASS，`expectedCommitSha=8f5e65a…`，`missingEvidence=[]`）；host suite 327 OK、host syntax 82 PASS、source gates PASS |
| B01 | **PASS** | `b01/summary.json`（`gitArchiveHead=8f5e65a…`，真实 git archive + feed symlink，四 recipe 解析 1.1.2，`allPassed=true`） |
| B02 | **PASS** | `b02/rill-sdk-staging.json`：三种 staging 变体 PASS，PM 1.1.2 与 Rill 1.5.6 隔离 |
| B03 / B05 | **PASS（构建/聚合）** | 矩阵 run `48123294881` 12/12 success、独立聚合 PASS 12 targets；`ci-package-provenance.json` 12 artifacts / 50 包本地 SHA256 全部匹配；`matrix-negatives/summary.json` baseline PASS、8 类负例全部拒绝 |
| B07 | **PASS** | `b07/summary.json`（官方 RC SDK 索引/sha256、版本映射、公开文件名回转、失败模式全部拒绝） |
| B04 / M8 实装 | **PASS（现有设备范围，含升级/降级与故障注入）** | `device/install-lifecycle.json`：pm32 apk 删除+安装新 AIO（UCI 保留，旧配置 `.apk-new`）；pm33 新 r38→r31 降级→新 r38 正常升级（UCI `31fe98b5…`、core `41cba772…`、UI `5d3aa821…`）+ 注入 prerm 失败（opkg exit 255 拒绝移除，恢复后正常移除/重装）；pm35 aarch64 新 AIO。仅跨版本降级用 `--force-downgrade`，未用 force-overwrite/depends/no-scripts。仍缺：本提交 split→unified APK 重跑、注入 postinst 失败 |
| M4 | **PASS（自主闭环/无收益拒绝）+ 部分故障路径** | `m4/autonomy-validated-no-gain.json`：8f5e65a 实装、显式 autopilot 授权、Rill decision `obs-85237270`（`network.busy_poll`）、包内 endpoint worker claim、control/candidate 受控测量、Core validated、单变量应用、`tx-f8869cac-85385140-1` 由 Core `rolled_back`、读回 `net.core.busy_poll=0`、Rill feedback accepted；reward `-0.000374` 时 `verified_plan_creation_blocked` 如实拒绝。仍缺：worker 断开/超时/Rill 不可用/健康失败/并发恢复的完整故障矩阵、正向自主晋升 |
| M5 | **PASS（负向门禁）+ 沿用正向** | `m5/constrained-buffers-no-gain.json`：8f5e65a 低 `rmem_max=65536` 场景 network.buffers A/B，control/candidate 均约 10.12 Mbps（endpoint 10 Mbps 上限）、reward `0.00027`，gates 中 throughput/p95 通过但 `minimumReward=0.03` 未达，`verified_plan_create` 如实拒绝；此前 d361b29 reward `0.00074` 同样拒绝。正向 apply/restore 沿用 `da1562c0` 证据（测量二进制一致） |
| M6 | **PARTIAL（NO_OP/decision/feedback 已实测）** | `m6/no-op-decision.json`：Rill 选择 NO_OP 时 Core 未创建会话/事务、未改系统值；`m4/autonomy-validated-no-gain.json` 记录真实 observation/decision 与 Rill feedback accepted。仍缺 cold/warm/outage/drift/重复/长期 stable-idle 的完整矩阵 |
| M7 | **PASS（en + zh_cn）** | UI Gate run `48123294923` 两个 job 全部 success；en 2460 行、zh_cn 2460 行，覆盖 6 主题/多种宽度/Settings 320 等；产物归档于 `m7/`。修复：`ui.css` 对 `.pm-settings-page` 的 section tab 在 ≤600px 允许换行 |
| M8/M9 | **PARTIAL（实装/故障注入/空闲崩溃恢复）** | 三机正式包装卸与升级/降级、pm33 prerm 失败注入、pm32 `kill -9` Core 后 procd 7 s 重启且历史/授权/锁恢复（`m9/core-crash-recovery.json`）；12 h soak 运行中未完成。仍缺：非 x86 实机、本提交 split→unified APK、postinst 注入、应用态崩溃与完整故障 soak |
| 资源/长稳 | **IN PROGRESS（不声称 PASS）** | `device/activity-5min.json` 为 d361b29 有界活动 334 s 稳定；8f5e65a 的 12 h idle soak 已于 pm33 启动（`device/install-lifecycle.json.soak`），本会话内无法完成，结果待收集 |
| LAN→WAN | **PARTIAL（配对/真实测量 PASS，自主晋升未实现）** | `pm2-final-d361b29-2026-12-08/m4-lanwan/`（本轮源码未改网络路径）：真实 signed pairing、两个 pair active/revoked、真实转发 `19.74 Mbps`、p95 `2.9 ms`、0 retransmit。缺口：`benchmark_endpoint_capability` 对 forwarding fail-closed，源码门禁有意保持，自主 forwarding 会话无法创建；未创建 Verified Plan；WAN 为 QEMU user-mode，非物理 NIC |
| 物理/主题/人工 | **未覆盖** | 无物理 NIC/驱动/offload；仅 bootstrap 主题；未做人工可访问性复核 |
| 最终结论 | **未完成（不可宣称 Goal 完成）** | 12 目标构建、聚合、B01/B02/B07、正式包安装与生命周期、M7 双语矩阵、M4 自主无收益闭环、M6 NO_OP 已 PASS/有实测；但 M5 正向未自然达到门禁、M4/M6 完整故障矩阵未完成、12 h soak 未完成、LAN→WAN 自主晋升未实现、物理 NIC/主题/人工未覆盖。按 DoD 不得标记完成。 |

## 11. 2026-12-10 更新：diagnostics 崩溃修复（源码 b5fc43b）

**当前产品源码：** `b5fc43badf41e6b12f5c329e40fd7431844406c5`（分支 `verify/bfc5a272-2026-12-07`），tracked clean，canonical identity `worktreeDirty=false`、`worktreeFingerprintSha256=e3b0c442…`。8f5e65a 的矩阵/实装/UI/M5/M9 证据按规则降级为历史，待新包重装后重跑。

| 项 | 状态 | 说明 |
|---|---|---|
| diagnostics 崩溃 | **FIXED + 新包实测 PASS** | 旧包 `diagnostics` 返回原始 `benchmark_list()`（每个会话带冻结 `nftSnapshot`），28 会话时回包数 MB，Core 在 20–30 s 内退出并触发 procd crash loop；移开会话后同一 RPC 169341 B/37.5 s 正常。修复为 `map(benchmark_list(), benchmark_session_response)`，新增回归测试；b5fc43b 正式 APK/IPK 安装后 pm32 `diagnostics` rc=0、528483 B、49.71 s、pid 21537 不变，pm33 rc=0、49578 B、pid 29383 不变。证据 `pm2-final-b5fc43b-2026-12-10/device/install-lifecycle.json` |
| 12 h soak | **已在 b5 新包重新启动** | 旧 soak 因 diagnostics 崩溃写 `BLOCKED`。b5 安装后先跑 204 s smoke：Core 未重启、runtime 46/46 成功，但 CPU 采样 10.95% > 5% 预算导致 `FAIL`；核对发现 `getconf` 不存在，脚本回退 CLK_TCK=100，而目标实际 tick 率需另行核实，且 diagnostics 本身在 TCG 上耗 CPU。完整 43200 s soak 已于 2026-12-09T18:36Z 在 pm33 启动（`/tmp/performance-manager-resource-soak-b5fc43b.json`），结果未出，不声称 PASS |
| M4 并发 | **PASS（b5 新包）** | `m4/concurrency-lock-conflict.json`：第一个手动 `network.buffers` 会话 active 时，第二个 `network.busy_poll` begin 返回 `ok=false`、`benchmark-domain-lock-conflict`，无第二会话；停止/撤销后 locks `[]` |
| M6 Rill 不可用 | **PASS（b5 新包）** | `m6/rill-unavailable-fail-closed.json`：`chmod 000 /usr/bin/rill-runtime` 后 `rill_status=not-provisioned`；smart_autopilot 精确授权后 task blockers=`rill_decision_unavailable/state=not-provisioned`，会话数 29→29、无事务、`busy_poll=0`、locks `[]`；恢复二进制后 Rill 回 available |
| M4 worker 断开 | **未完成** | 两次尝试均因 Rill 返回/缓存 `pm.noop`，autonomy 未启动 endpoint，未能注入 worker kill；不是产品失败证据，需在获得非 NO_OP 决策的合法上下文后重跑 |
| CI / 矩阵 | **PASS（b5）** | run `48156193903` 12/12 success（armsr 24.10 首次因 GitHub 5xx 克隆失败，删除空 artifact 后 rerun --failed 成功）；独立聚合 metadata/verification 均 PASS 12 targets；`ci-package-provenance.json` 12 artifacts / 50 包 hash 全匹配；负例 baseline PASS + 8 类全部拒绝。UI Gate `48156193918`、UI package `48156193930`、CI `48156193970` success |
| M5 正向 | **PASS（生命周期）+ 噪声 caveat** | `m5/positive-balanced-network-buffers.json`：balanced goal 下 `network.buffers` 真实 A/B reward `0.11218`，plan create/approve/apply（`rmem_max 212992→4194304` 读回）/restore（`212992` 读回）全部成功；吞吐仅 +0.024%，奖励主要来自 CPU busy 与 p95 噪声，不证明真实吞吐收益 |
| M5 负向 | **PASS（如实拒绝）** | `m5/tcpcc-impairment-no-gain.json`：tcp.cc 1%/10% loss 两次 reward `0.000197`/`0.005497`，`verified_plan_create` 拒绝；事务均 `rolled_back`。lo 上 netem 不可靠，镜像无 veth/dummy/tun 模块 |
| M9 应用态崩溃 | **PASS** | `m9/applied-crash-recovery.json`：candidate 已应用（`rmem_max=4194304`、tx `awaiting_confirm`）时 `kill -9` pid 5347，procd 6.3 s 重启 pid 11467，session `failed/core-restart-orphaned-benchmark`、tx `rolled_back`、29.8 s 后读回 `212992`、locks `[]`；仍为同一 boot_id |
| M5 / M9 历史证据 | **8f5e65a 实测，b5 待重跑** | 正向 Verified Plan、tcp.cc 负向、应用态崩溃恢复的 raw 证据在 `pm2-final-8f5e65a-2026-12-09/m5|m9`；b5 与该提交的产品代码差异仅 diagnostics 投影，但按“当前源码权威证据”规则，最终完成前仍需在 b5 包上重跑关键正向 apply/restore 与应用态崩溃 |
| 待办 | — | b5 包重跑 M5 正向/负向与 M9 应用态崩溃；M4 worker 断开；pm35 新 aarch64 安装；split→unified APK、postinst 注入；等待并收集 12 h soak；B06 文档对账；更新最终报告 |
| 最终结论 | **仍未完成** | b5 矩阵/provenance/负例、diagnostics 修复实测、并发与 Rill 不可用已闭合；但 b5 的 M5/M9 重跑、worker 故障、12 h soak、LAN→WAN 自主、物理 NIC/主题/人工仍未覆盖 |

## 12. 2026-12-10 最新状态：af966d9 / bb26ab8（替代第 11 节作为当前审计）

**身份：** 产品 Core `af966d9d95374ee778937e16884e2be63c6c8d70`；测试/CI-only tip `bb26ab86cde346de1b825099c94c9fca0c892d35`；canonical tree clean，空 diff SHA `e3b0c442…`。证据根 `docs/evidence/pm2-final-af966d9-2026-12-10/`。bb26ab8 不改变包 payload，x86 AIO/core 与 af966d9 构建逐字节一致。

| 项 | 当前状态 | 证据 / 剩余缺口 |
|---|---|---|
| B01/B02/B07 | **PASS（沿用同版本/同构建契约）** | b01 真实 archive/feed 四 recipe、b02 三 staging 变体、b07 官方 RC SDK 元数据；本轮未改这些脚本/VERSION，仅增量核对 release consistency |
| B03/B05 | **PASS（当前 tip）** | run `48411719403` 12/12；`build-matrix-aggregate-{metadata,verification}.json` PASS 12 targets；`ci-package-provenance.json` 12 artifacts/50 包本地 SHA256 全匹配；`matrix-negatives/summary.json` baseline + stale/cross-SHA/duplicate/missing/wrong-arch/missing-package/wrong-hash/dirty 全部拒绝 |
| B04/M8 生命周期 | **PASS（现有设备/rootfs 范围）** | pm32 APK、pm33 IPK、pm35 aarch64 IPK 正常安装；pm33 stopped+init 不可执行时 prerm 失败 rc=255 且拒绝删除，恢复后正常 remove/reinstall，UCI 保留；APK 独立 consumer rootfs 共享 Runtime 安装/移除后 Runtime+consumer 保留。**缺**：booted 第二 consumer/Manager RPC、完整同 SHA 升降级与 split→unified 重跑 |
| B06 | **PASS（机器对账）/ PARTIAL（全部散文）** | `b06/docs-consistency.json`：1.1.2、r38/r16、menu、README、release checklist、footer、zh PO 一致；`check_release_consistency.py` PASS。未逐句审计全部历史/专家文档 |
| M1/A04 | **PASS（核心生命周期）** | `m1/authorization-lifecycle.json`：grant/CAS/idempotency/pause/resume/revoke/精确 target/错误 target 拒绝。重启/过期/并发撤权竞态仍以历史证据为主，当前提交未全部重跑 |
| M4 | **PARTIAL** | 真实自主 decision→worker→control/candidate、feedback；worker SIGKILL 后 confirm-timeout 回滚/readback PASS。**缺口**：worker-exit 恢复未在 confirm deadline 前完成（即时断连恢复未证实）；超时、context drift、撤权中途、取消中途、端点失联的完整矩阵未闭；LAN→WAN 自主未实现 |
| M5/A03 | **PASS（loopback 生命周期，非性能普证）** | `m5/positive-balanced-network-buffers.json`：reward 0.04828、create/approve/apply/readback/restore、tx rolled_back/readback pass；多个负向 A/B 均如实拒绝。plan expiry/drift/monitor/rollback failure/并发未在本轮全部重跑 |
| M6/A05 | **PARTIAL** | 真实 decision `obs-176667850`、feedback accepted、NO_OP、Runtime chmod 000 fail-closed。cold/warm/drift/重复反馈/长期 idle 未完整 |
| M7/U01–U07 | **PASS（CI 视觉矩阵）+ PARTIAL（用户旅程）** | run `48411719439` en/zh_cn：visual 2460、benchmark-result 492、breakpoint 36，均 0 error；真实 pm32 浏览器 overview/授权/history/settings 保存/benchmark/capabilities/rill/advanced 深链与 diagnostics disclosure 可用。**缺**：浏览器内完整 plan approve/apply/restore、J03–J20 全旅程、键盘/屏幕阅读器系统验收、人工逐图复核、legacy benchmark 长等待复测 |
| M9/资源 | **PARTIAL** | 应用态 Core SIGKILL 后安全回滚；12h idle soak 正在 pm33 运行（2026-12-09T23:04Z 起），先前 1994s 因生命周期测试中止并明确不计 PASS；活动负载/故障资源/日志增长未完成 |
| LAN→WAN | **PARTIAL（配对+真实手动测量）/ BLOCKED（自主晋升）** | 既有 signed pairing + 19.74 Mbps 真实转发证据仍有效；当前 `benchmark_endpoint_capability` 不提供 paired-forwarding，缺少自动 endpoint broker/worker，故不能宣称自主 LAN→WAN A/B/Verified Plan |
| 硬件/主题/人工 | **未覆盖** | 无物理 NIC/驱动/offload；pm32 仅 bootstrap，Aurora 在 CI 容器覆盖；未做人工全矩阵/无障碍复核 |
| 最终结论 | **Goal 未完成** | 构建/包身份/负例/双语视觉/授权/主要事务链已显著推进，但上述 P0 故障矩阵、LAN→WAN 自主、完整用户旅程、soak 与硬件/人工缺口仍阻止 DoD |

## 13. 2026-12-12 增量：r43/r44 worktree（尚未提交，不能替代最终 SHA）

**身份边界：** 基线 HEAD `cd5c04bab33154842686be1127e45aad88534f3c`。r43 worktree fingerprint `ef55c2e1…`；r44 当前 fingerprint `0670b17436ca946eb4f99de17df5b6489ed12922e30db727f291482054ddfaee`。两者均包含未提交产品/测试 diff；证据目录和台账按 `source_identity.py` 排除，不改变产品指纹。r43 包/设备证据对 r44 只作历史，最终矩阵与关键旅程必须在最终提交/fingerprint 上重跑。

| 项 | 新证据 | 不能据此声称的内容 |
|---|---|---|
| M4 LAN→WAN 自动协作 | **r43 真实闭环 PASS（单条，无收益）**：`bench-7a7393d0-1889020` 由 autonomy 创建，单组 LAN/WAN agent 完成 control/candidate，`validated=true`、reward `-0.0023197`、Rill `outcome.accepted`，tx `tx-7a7393d0-1930220-1` rolled_back/readback pass；正式 r43 Core/CGI/r9 agent，pairing harness PASS。r42 首跑暴露 canonical 数字字符串被 `smart_num` 当缺失，已由 `smart_evidence_num()` 修复 | 不等于 forwarding 有 ≥3% 收益或 Verified Plan 正向；不等于撤权/超时/断网/进程中断/重启/拓扑漂移全矩阵通过；不等于物理 NIC/硬件转发验收 |
| M5 非 Hyper-V 正向 | **r43 loopback 生命周期 PASS（有噪声 caveat）**：`network.busy_poll` latency 目标，第一次 8 样本 reward 0.14677，plan `plan-c1e7c115…` create/approve/apply/restore；20×500ms 样本 reward 0.2698055，plan `plan-660720e9…`。`0→50→0` 读回、tx rolled_back/readback pass、locks `[]`。另有 buffers 与 busy-poll 负向尝试均保留 | 不是稳定性能改善或普适晋升证明；loopback/QEMU TCG 的延迟易受调度噪声影响；r44 需重跑当前包关键路径 |
| M7 真实浏览器 | **r43 优化页 approve/apply/restore PASS**：Playwright + 真实 LuCI/rpcd/ubus，plan `plan-5e752770…`，tx `tx-7a7393d0-5716970-7` rolled_back/readback pass，busy_poll 恢复 0。修复测试驱动的登录时序后成功；截图/RPC 存 `pm2-current-r43wip-2026-12-11/m7-plan/` | 不是概览审批（当时尚无该卡），不是 J03–J20 全旅程、键盘/读屏/人工逐图或六主题矩阵；r44 的概览计划卡尚需实包复测 |
| r44 UI 合同 | **host PASS**：340 tests OK、82 syntax、contracts/release/version、render smoke；新增 `test_verified_plan_ui.py`。概览加载并渲染 actionable plans，共享卡展示 before→after/path/reward/p95/rollback，approved 可单独 apply；Core plan status 增加有界 review 字段。Core/AIO r44、split LuCI r17 | r44 APK/IPK 尚在构建/安装；真实浏览器概览审批尚未执行；完整专家功能迁移仍需逐项复核 |
| B03/B04 | r43 正式 x86 APK 构建、r42→r43 正常升级 rc=0、payload hash match；`verify_apks.py` 仍因 3 个 split LuCI minifier 变体 **FAIL**。B04 旧 `--rdepends` 误判已由 simulate 更正 | r43/r44 都不是 12 目标矩阵通过；未完成 postinst 失败注入、pm33 IPK/pm35 aarch64 当前源码安装、独立 consumer booted 共存、50 包 provenance 重算 |
| M9/资源/其余 | 无当前 SHA 新增闭合；.223 非计划重启后 QEMU 已按原参数恢复，未重置磁盘；r43 授权已撤销（rev 266）、goal 恢复 throughput、busy_poll/backlog/rmem 恢复、locks `[]` | 真实 reboot、committed plan lease 崩溃、完整故障矩阵、12h soak、活动/故障资源采样仍未完成；Goal 仍不可完成 |

**下一步优先级：** 完成 r44 包构建与 pm32 安装 → 概览真实审批/恢复与窄屏检查 → forwarding 故障/撤权/恢复及收益候选矩阵 → 最终提交后的 12 目标矩阵、三机生命周期、provenance、soak 和完整 UI/人工审计。

## 14. r62 重复证据/预算增量（待提交，非当前设备 PASS）

M4/M5/M6 的“预热、重复、方差、预算、冷却、维护窗/低流量”新增真实 Core 实现与 ucode 正反向 fixture；当前只覆盖源码和 harness。尚缺同一正式包上连续四轮真实 A/B、plan digest 重算、预算到期/恢复与真实任务 UI。不得据此把 M4/M5/M6、J20 或资源预算判为完成；r62 之前所有正向 plan 均为旧单轮策略，不能作为 r62 当前证据。

## 15. 2026-12-13 r75 当前审计（替代此前“当前”判断，不重写历史）

**身份：** HEAD `90f0693776d8c573bea49da44a02f529bed5fc98`，clean fingerprint `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`；Core/AIO r75、split LuCI r33。证据根：`docs/evidence/pm2-current-90f0693-2026-12-13/`，r74 设备证据仅在明确标注 Core payload 相同的范围内适用。**总 verdict：NOT_COMPLETE。** 本节状态是当前审计，不推翻前述历史时点的 PASS。

| 项 | 当前状态 | 证据 / 未关闭条件 |
|---|---|---|
| M0 | PARTIAL | 当前 source identity、369 tests、84 syntax、contracts/release/render、12-target build/full aggregate PASS；完整能力晋升矩阵、最终 DoD 逐项证据和硬件边界仍未收口。 |
| M1 / A04 | PARTIAL | 当前授权 grant/revoke/pause/resume、CAS、deferred retry、跨进程重启和撤销 replay 有证据；完整并发撤权、过期/重启迁移、只读用户/旧 grant 重放的当前包矩阵仍未逐项完成。 |
| M2 | PARTIAL | 持久 task、revision/CAS、独立 task RPC、Core restart/orphan benchmark 恢复 PASS；worker 即时断连/超时、context drift、取消中途和长期恢复矩阵不全。 |
| M3 / A06 | PARTIAL | 独立 dependency scope、正常 apk/opkg、read-back、deferred 重试、未授权拒绝和真实 ss 安装 PASS；缺包/源错误/磁盘/架构/冲突的完整负例与普通用户组件修复旅程未闭环。 |
| M4 / A02 | PARTIAL | 多次真实自主/手动 A/B、endpoint claim、单变量 apply、health、Core rollback/readback、Rill decision/feedback、锁恢复 PASS；真实 forwarding 未完成，worker 断开/超时、拓扑变化、健康失败和端点失联全矩阵未闭环。 |
| M5 / A03 | **BLOCKED（正向）/ PARTIAL（负向）** | 当前多组四轮证据均未达收益/稳定性/吞吐门，plan create 全部拒绝，因此没有当前可批准 Plan。历史单轮 Plan approve/apply/restore 不适用于 r62+ 四轮证据规则。drift/CAS/digest/expiry 与 monitor 分支 harness PASS，但 monitor rollback 为桩，真实 apply/health/restore/lease/并发仍缺。 |
| M6 / A05 | PARTIAL | 真实 Rill available/compatible、outage/throttled、NO_OP、outcome timeout/unknown/duplicate fault harness、Core restart recovery PASS；真实 Runtime duplicate、cold/warm/drift 全矩阵、长期 stable-idle 和资源状态未闭环。 |
| M7 / U01–U07 / T01 | PARTIAL | r75 中英文 visual `2460/2460`、breakpoint `36/36`、benchmark fixture `492/492`、0 errors、六主题；pm42 授权/暂停/恢复/新旧路由和 r75 专家停止/health 真实操作 PASS。J01–J20 审计为 0 完整 PASS、16 PARTIAL、J04 FAIL、J11/J12/J15 NOT_RUN（J16 单点复测后仍不能整体 PASS）。缺真实 Plan 审批、完整 evidence 导入、多浏览器幂等、只读/非法 RPC、键盘/读屏、人工逐图和无错误登录竞态。 |
| M8 / B04 | PARTIAL | r74 容器主生命周期 PASS；r75 CI IPK 正常 opkg 安装、pm32/pm42 正常 apk 升级。缺 pm33 r75 安装、r75 降级/再升级与失败注入、独立 booted consumer、完整 reboot/硬件架构运行。 |
| M9 | PARTIAL | r72/r74 12h soak 仍运行、无 final；资源预算不能提前判 PASS。当前 drift/monitor harness、restart/orphan、Rill outage 和容器故障恢复已记录；活动负载、日志/磁盘、真实健康/写入失败与最终 SHA soak 未完成。 |
| B01 | PASS（构建上下文） | r74 真实 archive/feed 四 recipe 4/4；r75 12-target SDK matrix 再次验证。 |
| B02 | PASS（staging/锁定） | 三种 staging、Runtime/Manager pin 与 hash 有证据；booted 第二 consumer 仍属 B04/M8 缺口。 |
| B03 | PASS（r75 构建/负例沿用） | run `49097954635/1` 12 target、12 evidence、50 hash；历史真实母本 23/23 matrix + 2/2 identity 负例拒绝。非 x86 运行不等同构建。 |
| B04 | PARTIAL | 见 M8；辅助 endpoint r1 prerm 与 CFI 0777 失败已披露，不得写成所有场景 PASS。 |
| B05 | **PASS（r75 full）** | rill/build/full 聚合均 PASS，run `49097954695/1` + `49097954635/1`，commit/fingerprint 匹配。r74 dirty Core 报告导致 full FAIL 的旧证据保留；fc2d93d 修复已由真实 CI 验证。 |
| B06 | PASS（机器对账）/ PARTIAL（全部散文人工审计） | release/contracts、三语 catalog 零缺、README/菜单/footer/缓存键和包内文件一致；完整历史散文逐句复核与人工 GUI 审阅仍未完成。 |
| B07 | PASS（真实 RC 编译/元数据，有限定） | 官方 RC4 SDK 产出五个 `2.0.0_rc3` IPK；`NO_DEPS=1` 非完整干净依赖闭包、未安装运行、输入为 r74/r32 配方，不是 r75/发布 RC。 |
| A01 | PARTIAL | 多动作 provider/授权/事务/回滚路径存在并实测部分 sysctl/tcp.cc；逐动作×逐平台能力矩阵、真实 NIC/ring/coalescing/offload 未验收。 |
| A02 | PARTIAL | loopback 自动 worker 完整；forwarding 自治会话已创建但因 WAN 控制面不可达失败，冷却阻止重试；无端点/断网/超时恢复不全。 |
| A03 | BLOCKED（当前正向） | 同 M5。 |
| A04 | PARTIAL | 同 M1。 |
| A05 | PARTIAL | Rill advisory、NO_OP、outage fail-closed 有证据；学习置信度/漂移/长期稳定策略未完整。 |
| A06 | PARTIAL | 同 M3。 |
| A07 | PARTIAL | nobatch、Rill status cache、预算扫描复用、只读 RPC 隔离和 369 tests PASS；长期 idle Observe/写入/资源门需 soak final。 |
| U01 | PARTIAL | 四一级 IA、expert 路由与旧深链真实可达；完整功能迁移和专家逐控件操作未全部验收。 |
| U02 | PARTIAL | 独立加载与局部错误有实现和测试；登录 403、慢任务/旧文案时间线及真实断连局部错误仍需复测。 |
| U03 | BLOCKED（当前 Plan 旅程） | 优化页/卡片存在，负向 plan create 原因可见；无当前可批准 Plan，无法完成真实 approve/apply/restore 与实时一致性。 |
| U04 | PARTIAL | r75 启动/非法 evidence/停止/刷新/health PASS，终态展示已修复；有效 evidence 导入、取消/超时/会话恢复与多浏览器并发未完整。 |
| U05 | PARTIAL | 组件管理/Rill 专家页与路由可达；真实安装/修复/错误恢复的普通用户闭环未完成。 |
| U06 | PARTIAL | 历史/事务/恢复入口和原始 JSON 保留；当前方案恢复、外部漂移、stale rollback 和实时刷新未做完整真实旅程。 |
| U07 | PARTIAL | 基础/高级设置、预算控件真实保存 PASS；全部旧配置字段、迁移映射和不安全组合的浏览器+RPC 对账未完成。 |
| T01 | PARTIAL | r75 正式包安装、真实 RPC 和专家 UI 已有当前证据；Real LuCI CI 主要是 source-provisioned/视觉 fixture，不能替代正式包上的 J01–J20 全链路。 |

**最终未覆盖必须随报告披露：** 物理 NIC/驱动/真实硬件转发、人工逐图与读屏/键盘系统验收、真实人类可用性研究、外部签名软件源/公开发布、12 架构全部 booted、宿主机/内核 reboot、完整 RC 依赖闭包与安装、稳定收益及当前四轮 Verified Policy 正向闭环。未合并 main、未打 tag、未发布 Stable。

## 16. 2026-12-13 r76/687f986 当前增量审计

**身份：** HEAD `687f986d23916d4b512788aaefd031c88c83b468`，clean fingerprint `e3b0c442…`；Core/AIO r76、split r34。证据根：`docs/evidence/pm2-current-687f986-2026-12-13/`。本节只更新有新证据的项目，不把 r75 或更早历史自动提升为当前全项 PASS。**总 verdict：NOT_COMPLETE。**

| 项 | r76 当前状态 | 新证据 / 仍未关闭条件 |
|---|---|---|
| M0 / B03 / B05 | PASS（r76 构建与证据链） | 369 tests、84 syntax、contracts/release/render PASS；Build `49110159066/1` 12 targets/50 hashes，CI/Rill `49110159015/1`，rill/build/full aggregate PASS，commit/fingerprint/run 绑定正确。负例本身仍沿用历史真实母本，不是 r76 新变异执行。 |
| M7 / U01 / U02 | PARTIAL（实时任务卡缺陷已关闭一个） | pm42 正式 AIO r76 上授权/撤权终态一致；外部 pause/resume 在同一文档、auth rev 不变时约 5.2s/1.5s 完成 task 卡替换，timeOrigin 不变。匿名登录前 `uci/get -32002` 已定位，登录后 18s 无 page error/ACL；首次匿名 console error 仍未修复。 |
| U04 / T01 | PARTIAL | r76 仅改 Overview/测试，Benchmark 沿用 r75 修复与 pm42 真实安装；有效 evidence 导入、超时/取消/多浏览器仍未完整。 |
| M8 / B04 | PARTIAL（r76 限定容器生命周期 PASS） | r74→r76、故障 postinst/prerm 与恢复、重装、docker/procd 重启、r76→r74→r76、UCI/历史/enable、共享 Runtime 和独立 CFI consumer 均有当前证据。物理机/宿主机 reboot、sysupgrade、完整 LuCI 容器和全架构运行仍缺；CFI 正例需临时 enabled=1 且 mode 0700。 |
| M4 / M5 / A02 / A03 | **BLOCKED（正向）/ PARTIAL（安全拒绝）** | 新预声明 busy_poll 4 轮全部真实完成并回滚，reward `+0.27896/+0.25210/-0.19630/+0.09268`，因 p95/逐轮资格失败，plan create 拒绝且无 Plan。不得挑轮或无界重试；LAN→WAN 仍无当前正向闭环。 |
| M9 / A07 | PARTIAL（soak 未决） | pm33 r72 与 pm35 r74 soak 仍运行、无 final；不能提前 PASS，也不能在 pm33 到期前升级。最终候选若继续晚于 r72/r74，仍需按影响重跑最终 SHA soak。 |
| B06 | PASS（机器对账）/ PARTIAL（散文逐句） | README 中英文均写 Services/服务，实际 menu.d 一致；版本、缓存键和 release 检查一致。子代理未给出高置信具体矛盾，但这不是完整逐句人工审计；发布 checklist/外部验证边界仍需逐项签核。 |
| Real LuCI CI | PASS（仅自动矩阵） | run `49110581419/1` 中英文各 visual `2460/2460`、breakpoint `36/36`、benchmark `492/492`，合计 `4920/72/984`，0 failure/browser error、六主题；不是人工逐图、真实事务或 installed-router 验收。 |
| 其余 M1–M6、A01/A04–A06、U03/U05–U07、J01–J20 | 维持第 15 节 PARTIAL/BLOCKED | r76 未产生足以关闭这些全场景矩阵的新证据；尤其 U03/J04/J09 因无当前可批准 Plan 仍 BLOCKED，J11/J12/J15 不得写成已覆盖。 |

**当前设备终态：** pm42 r76、授权 revoked、locks `[]`、维护窗 03:00–05:00；pm32 仍为 r75 安装但 Core payload 与 r76 相同，授权 rev541 revoked、task resumed waiting_permission、busy_poll=0、locks `[]`；pm33 r72、pm35 r74 soak 未受干扰。未合并 main、未打 tag、未发布 Stable。

## 17. 2026-12-13 r78/6a72282 当前候选

**身份：** HEAD `6a722827ba56d906ef8789e637987c09ffee5176`，clean fingerprint `e3b0c442…`；Core/AIO r78、split r35。证据根：`docs/evidence/pm2-current-6a72282-2026-12-13/`。**总 verdict：NOT_COMPLETE。**

| 项 | r78 状态 | 当前证据与边界 |
|---|---|---|
| M0 / B03 / B05 | PASS（r78 构建与证据链） | 370 tests、84 syntax、contracts/release/render/declaration PASS；Build `49122463776/1` 12 targets/50 hashes，CI/Rill `49122463769/1`，rill/build/full aggregate PASS，绑定 6a72282 与 clean fingerprint。 |
| M5 / A03 / J12 / J15 | PARTIAL（真实回滚与失败标记）/ 正向 BLOCKED | 发现并修复 r77 `rc=0 + readback fail` 被误记 rollback pass 的缺陷；r78 真实 sysctl 恢复失败负例正确 `failed/readback=fail`，正常健康恢复、用户 restore、幂等、stale drift 9/9 PASS。计划/事务为隔离合成，不是自然晋升 Plan 的完整 apply/health 旅程，也未覆盖写失败后的重启恢复和所有 provider。 |
| M1 / A04 / J06 / J18 | PARTIAL，新增并发/reboot/只读证据 | 相同 grant/revoke 并发与旧 request/CAS 重放 5/5 PASS；pm42 真实 VM reboot 后新 bootId、授权 expired、无 session/locks/transactions、r78/UCI/历史保留。只读账号读允许、写 RPC 拒绝；r77 已修按钮可见性。J18 仍需把这些整理成最终逐项审计，不等于所有越权/并发场景完成。 |
| M7 / U01 / U02 / U07 | PARTIAL | r78 双语自动矩阵 PASS：visual 4920、breakpoint 72、benchmark fixture 984、0 errors、六主题。r77 只读 Overview 9/9 与 root 可写对照 PASS；r78 路由审计中 10 个有效页面只剩刷新按钮/零输入，Overview/Benchmark 因会话过期未计入该轮。人工逐图、读屏/键盘、完整真实 Plan 旅程仍缺。 |
| M4 / A02 / J05 | PARTIAL（forwarding 前进但未闭环） | forward5 创建真实自治 forwarding session，LAN 取得 lease，WAN control iperf 两次成功（约 9.98/7.84 Mbps），最终 `paired-wan-attestation-timeout`，无事务/回滚、revoked、locks `[]`。尚未完成 dual-signature、candidate 和 verified reward；不能称 LAN→WAN 正向 PASS。 |
| M8 / B04 | PARTIAL（新增真实 VM reboot） | pm42 reboot 项目通过；原驱动因旧历史 sentinel 断言 FAIL，已保留并用重启前后相同的 18141B/前缀哈希出具更正范围。无活动事务的 reboot，不覆盖 in-flight orphan recovery、物理机/宿主机 reboot、sysupgrade。r76 容器故障生命周期不自动等于 r78 全量重跑，但 r78 仅 Core 回滚返回值变化。 |
| M9 / A07 | PARTIAL（soak 未决） | pm33 r72、pm35 r74 至 15:15 UTC 仍存活、无 final；不得提前 PASS 或升级。最终候选如晚于这些包，仍需按 Core 影响评估/重跑 soak。 |
| B06 / B07 | PARTIAL | README `assisted_auto` 矛盾已在 r77 修正，版本/菜单/release 一致；完整散文审计未签核。RC4 真实编译仍是 r74/r32 输入且 `NO_DEPS=1`，不是 r78 或完整干净依赖闭包/安装运行。 |
| U03 / J04 / J09 | BLOCKED（当前 Plan 正向） | 仍无自然达到四轮证据门槛并可批准的 Plan；r76 busy_poll 组被 p95/逐轮资格拒绝，未挑轮、未降门槛。 |

**当前设备：** pm32/pm42 均为 r78、Core payload `c8247d97…`；pm42 已经真实 reboot，授权 expired、locks `[]`、UCI 03:00–05:00；pm32 forward5 后授权 revoked/rev547、locks `[]`、窗口 03:00–05:00。pm33 r72、pm35 r74 soak 未受干扰。未合并 main、未打 tag、未发布 Stable。

## 18. 2026-12-13 r79/045248e 与 r80/acd9755 增量审计

**身份：** r79 HEAD `045248e560c90f44fb6bc8d55e54254d65e90fa1`、Core/AIO r79、split r36；r80 HEAD `acd9755910794c03eb23e4c558db1c9a81a139c3`、Core/AIO r80、split r37。两者 clean fingerprint 均为 `e3b0c442…`。证据根分别为 `docs/evidence/pm2-current-045248e-2026-12-13/` 与后续 r80 目录。**总 verdict：NOT_COMPLETE；本节只更新增量，不把 r78 或更早全项自动提升。**

| 项 | 当前状态 | 新证据 / 未关闭条件 |
|---|---|---|
| M1 / A04 / J18 | PARTIAL（只读启动缺陷已修复并实测） | r79 PM read ACL 增加最小 `luci/getFeatures`、`session/access`。pm42 正式 r79 APK 上 Overview + 新旧 Benchmark 三路由完整渲染，写控件/输入全禁用、刷新可用、登录后 pageerrors=0、无 session expired；无 network UCI 或写授权。首次快速 12 路由仍有短 body，只保留为等待/采集不足，不写成 12/12 PASS。 |
| M9 / A07 / 安全不变量 | PARTIAL（新 failsafe 缺陷已修，待 r80 包实测） | r78 实测 `failsafe=0` 不阻断 benchmark；r80 改由 `system_guard()` 返回 `failsafe-required`，覆盖 apply/benchmark/plan，并单独拦截 dependency prepare；rollback/restore 不受阻。372 tests + 真实 Core harness 4/4 PASS；正式 r80 包安装、真实 RPC 负例和恢复路径仍待执行。 |
| M0 / B03 / B05 | r79 PASS（构建）；r80 等待 | r79 Build `49133650511/1` 12/12 success，CI `49133650452/1` success；x86 IPK/APK 已按 artifact SHA 下载并正常安装。r80 CI `49137829262` success，Build `49137829281` 运行中；不得用 r79 包或证据代替 r80。 |
| M7 / U01 / U02 / U07 | PARTIAL | r79 只读三路由闭环；r79 UI run `49133650545/1` 总体 cancelled，仅英文 job 完整 success，中文被 r80 推送取消。U07 静态盘点确认 44 个默认 UCI 键中 23 个有当前控件；多个健康/部署/benchmark 键在 32def8f2 基线也无控件，需在最终迁移清单分类，而非伪称全部原有控件无回归。 |
| B04 | PARTIAL（新增 r79 升级点） | r78 容器故障注入、r78→r74→r78、重启、CFI consumer 已归档；r79 IPK 容器升级和 pm42 APK 升级成功。r80 生命周期、APK 故障注入、pm33 IPK 最终安装仍缺。 |
| B07 | PARTIAL（RC 真实编译推进） | 官方 RC4 SDK 已编译 r79 Core `2.0.0_rc3-r79`、split `2.0.0_rc3-r36` 与本地 Runtime；r78 unified 曾 rc=0。r79 Rill/unified、五包 exact metadata/hash、依赖闭包安装运行未完成。本地 Rust 1.96 与 crates mirror 是构建环境事实，不等同 canonical qualified Runtime。 |
| M4 / M5 / A02 / A03 / U03 / J04 / J09 | 维持 BLOCKED/PARTIAL | 无新的自然四轮正收益 Plan；forward5 仍止步于 WAN attestation timeout。failsafe 修复不构成性能收益或 forwarding 闭环。 |
| M6 / soak | PARTIAL（未到期） | pm33 r72、pm35 r74 至 17:02 UTC 无 final；必须按实际 duration/counters 判定。r80 Core 变更后，旧 soak 不能自动覆盖最终候选。 |

**当前设备：** pm42 已安装 r79、Core payload `c8247d97…`、failsafe=1、locks `[]`；pm32 上次核实 r78、auth revoked/rev547、locks `[]`。pm33/pm35 soak 未受干扰。未合并 main、未打 tag、未发布 Stable。

## 19. 2026-12-13 r81/r82/r83 审计

**身份：** r81 `6964296b…`（Core/AIO r81、split r38）；r82 `8cb360d02ac8afec607e2dd2fed7494ac9859529`（r82/r39）；r83 `f33abdcf510f132a71f4c56547ff9d5b15307ed7`（r83/r40）。clean fingerprint 均为 `e3b0c442…`。**总 verdict：NOT_COMPLETE。** 每次 Core 变化均使前一 SHA 的运行/矩阵证据降级为该 SHA 的历史证据，不自动继承。

| 项 | 当前证据 | 未关闭条件 |
|---|---|---|
| M9 / A07 / soak | pm35 r74 `0a705cce…` 43246s PASS、693 samples、0 restart/failure/timeout/malformed/nonzero、0 idle observe/persist/history、RSS3856KiB、CPU2.935%、writes/day0；pm33 r80 soak 仍运行。pm32 r82 因 diagnostics 超 240s 未启动，smoke 明确 BLOCKED/0s。 | r74/r80 不能冒充 r83；r83 修复后须在当前包重新执行 12h 空闲 soak，并补活跃/正式应用/稳定期资源场景。 |
| M2 / M4 / A02 / J12 | r82 真实 Core candidate-gap LAN 断连 harness：`candidate_applied` 21s 无 lease → fail session、真实 rollback、busy_poll 17→0 readback=pass、锁释放。r80 control-phase LAN/WAN/attestation 超时另有证据。 | 仅故障注入，不是物理断网/真实 WAN 双签/candidate evidence；forwarding 正向闭环仍缺。 |
| J18 / M1 | r82 正式 pm42 APK：6 个 traversal/empty/unknown/semantics 负例全部拒绝，numeric path 被 ubus schema rc254 拒绝；task/auth revision、locks/tx 不变。3 个合法 observe（local health/passive、WAN health）completed、changedSystemState=false、无锁/tx。 | 旧 grant 并发重放、完整非法 RPC 矩阵和所有 provider 仍需最终整理；r83 仅诊断响应变化，需安装回归。 |
| M0 / B03 / B05（r82） | Build `49160534590/1` 12 target、CI `49160534627/1`；独立收集 12+12 artifacts、50 hashes PASS；full aggregate PASS，Rill `49160534627/1`、Build `49160534590/1` 与 clean fingerprint 绑定。9/9 B03 负例拒绝。 | 这是 r82 证据；r83 必须重跑矩阵/聚合/负例，不得跨 SHA 拼接。 |
| M7 / U01/U02/U07（r82） | UI `49160534674/1` 双语完整成功：visual 2460/语言、breakpoint36/语言、benchmark fixture492/语言，合计4920/72/984、0 errors。pm42 正式 r82 12 路由只读 PASS、0 page errors/bad waits。 | r83 需重跑受影响 UI 证据；仍缺真实 Plan 审批/apply/restore、有效 evidence 导入、键盘/焦点/读屏、人工逐图和六主题人工复核。 |
| B04 / B07（r82） | RC4 SDK 生成 `2.0.0_rc3-r82` Core/AIO 与 `r39` LuCI，正常 opkg 升级成功；canonical r82 在 procd clone 完成 postinst/prerm 故障恢复、重装、UCI/history/sentinel 保留、qualified Runtime。pm42/pm32 正常 APK 升级 r82。 | r83 包生命周期/APK 故障注入、pristine 新安装、独立 CFI consumer、kernel reboot/sysupgrade、12 架构 booted 未完成；RC 本地 Runtime 非 CI qualified。 |
| M5 / A03 / U03 / J04/J09 | 无自然达到四轮门槛的可批准 Plan；未伪造正收益。 | 正向 plan create→digest/CAS approve→apply→monitor→restore 与真实 UI 全旅程仍 BLOCKED。 |
| B06 | README/README.en/IMPLEMENTATION_STATUS/RELEASE_CHECKLIST/CHANGELOG 与 r83 版本经 release consistency PASS；子代理未发现新的高置信事实矛盾。 | 完整历史散文逐句审计、发布清单逐项签核、人工 GUI 审阅未完成。 |

**新发现并修复的产品缺陷：** pm32 累积 169 个 benchmark session（约14MB）后，r82 `diagnostics()` 仍对全部 session 调 `benchmark_session_response`，保留 `before/after/controlEvidence/candidateEvidence`；轻量 resources/status/analyze/benchmark_status 均可响应，完整 diagnostics 两次 240s 超时。r83 改为 `benchmark_status_list(50)`，与列表 API 相同地限制数量并剥离大证据字段。该问题直接阻断 soak 首尾 diagnostics，属于真实可扩展性缺陷；r83 必须以当前正式包在同一 pm32 状态上验证耗时和响应大小。

**当前设备：** pm42 r85、Core `53de4427…`、locks/tx=[]；pm32 r85 正在执行12h soak；pm35 r74 soak 已完成且不得再被测试干扰；pm33 r80 soak 继续。未合并 main、未打 tag、未发布 Stable。

### r85 后续增量（同日23:18 UTC）

- r85 UI `49170029614/1` 中英双语完整 success，报告逐行核验 visual `2460/2460`/语言、breakpoint `36/36`、benchmark fixture `492/492`，0 errors；pm42 正式 r85 12 路由只读 PASS。仍不是人工逐图、读屏或真实业务全旅程。
- 真实 Core r85 harness：candidate-gap 断连回滚、health/user/stale rollback、同 boot orphan transaction recovery、plan context/provider/CAS/digest/expiry 5/5、budget/window 13/13 全 PASS。crash recovery 首次在无 busy_poll 的容器如实 FAIL，改 pm42 后 PASS；未伪装环境失败。
- J01 fresh procd 无浏览器：task revision1、discovery paths2/candidates2、auth not-granted，3m32s 内0 session/lock/tx/new observe/persistent write/dependency op、sysctl hash不变；最小 rootfs 缺完整 ip JSON/DNS，故只覆盖降级发现。
- 真实浏览器：grant→active、pause→paused、resume→active、revoke→revoked 均到 Core；UI 等待实测 grant 22.8s、revoke12.2s 文本切换成功。原始驱动一次因重命名后的旧断言 FAIL，已保留并另出 corrected summary；每次有同一个 `uci/get -32002` 登录竞态 page error，不得写零错误。
- Settings 一个高级项 6→7→reload7→恢复6真实保存；外部 UCI 字段因驱动嵌套引号为空，原始 FAIL 保留并以独立 UCI readback 出更正摘要。History 页对合成 active tx 的真实 Rollback 成功，tx=rolled_back/readback=pass、busy_poll0、locks[]，有1个登录竞态 error；不是自然晋升 Plan。
- 独立 Cloudflare/Rill consumer 在 PM removal 前后均 healthy；临时 enabled=1，随后恢复0，不是 stock CFI。
- **B04 APK 限制：** 全新安装/procd/正常 del+reinstall PASS；postinst 故障后 Core 可响应但 `apk fix`=1；pre-deinstall failure 被 apk-tools3.0.5 忽略并继续 purge/返回0，已归档上游 v3.0.5 源码证据。B04 不能判全 PASS。

## 20. 2026-12-14 r86/98c7a87 当前候选

**身份：** HEAD `98c7a8790bb2029729ee60ed58a2309752ae4c9e`，Core/AIO r86、split r43；clean fingerprint `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`。r85 的 B03/B05/UI/B04/设备/harness 证据在 r86 Core 变化后全部只属于 `b8d934d…` 历史，不能跨 SHA 拼接。**总 verdict：NOT_COMPLETE。**

| 项 | 当前证据 | 未关闭条件 |
|---|---|---|
| J20 / M2 / 维护窗 | 真实 Core r86 + 真实 `busy_poll`/事务 harness：窗内不停止、窗外停止并回滚、任务 `waiting_low_traffic`；手动会话跳过；loopback 异步 worker 停止后 finalize；外部 drift 回滚失败进入 `intervention_required`，live=29 不被覆盖。首次驱动误用 `.length`/并发锁，第二次发现 ucode `index()==0` 被布尔取反的真实误判，均保留；修正后全 PASS。 | 还需正式 r86 包安装、真实 daemon 定时触发与 UI 状态验证；预算耗尽、窗口结束时的 paired forwarding 远端 worker 撤销、跨日重置与下一窗口自动恢复仍需真实场景。 |
| J18 / M1 | pm42 正式 r86 已重跑：25 个非法 RPC/参数/plan/dependency/endpoint 负例全部安全拒绝，auth/task revision、locks/tx 不变；真实 pmviewer HTTP/rpcd 会话的 status/autonomy_task/benchmark_status 成功，4 个写方法均 `-32002`；同 request grant/revoke 并发各只有一次非幂等变更，旧 request 重放和旧 CAS 拒绝。r86 12 路由只读浏览器审计 12/12、0 page errors/bad waits。 | 完整多浏览器重复点击、所有 provider/参数组合和跨重启幂等仍未全部覆盖；一次登录竞态噪声不能写成全站零错误。 |
| B04/B07 | r86 CI x86 IPK 正常 r85→r86 升级、postinst 失败→configure、prerm 失败阻止删除→恢复删除/重装、UCI/sentinel/Runtime/Core/locks 均读回 PASS；r86 本地 APK 25.12 容器与 pm42 正常升级。r85 的全新 IPK 依赖解析、RC4 `2.0.0_rc3-r85/r42`、IPK/APK split→AIO 手动 remove 后迁移仍为同机制历史证据。 | r86 全新 pristine 与 APK 故障序列未逐项重跑；APK prerm 上游忽略失败与 postinst `apk fix`=1 仍未闭合；kernel/host reboot、sysupgrade、12 架构 booted、preview/i18n 冲突迁移、独立真实 consumer 的 r86 复测仍缺。RC 本地 Runtime 非 CI qualified，完整干净 RC 依赖闭包未证明。 |
| B01/B02/B03/B05/B06 | r86 真实 git archive+feed 4/4 版本解析、B02 staging PASS；Build `49184501260/1` 12 target + final evidence + release dry-run success，12 pm/12 evidence/50 hashes 独立收集 PASS，matrix 与 full 聚合 PASS（Rill `49184501261/1`，clean SHA 精确绑定）；9/9 B03 负例拒绝。r86 375 host tests、84 syntax、contracts/release/declaration/render PASS；task schema 补齐 pendingStop 字段与 blocker detail。UI `49184501175/1` 双语完整 success：visual 2460/语言、breakpoint36/语言、benchmark fixture492/语言，合计4920/72/984，0失败行/errors，SHA 正确。 | B06 完整历史散文与发布清单签核、人工 GUI 逐图/读屏/人类可用性仍未完成；自动 UI 矩阵不覆盖真实 Plan 生命周期或 installed-router 全部业务。 |
| M5/A03/U03/J04/J09 | 无自然达到四轮门槛的可批准 Plan；r85 的 context/provider/CAS/digest/expiry、health/user/stale rollback harness 只证明局部安全路径。 | 正向 create→digest/CAS approve→apply→readback/health→monitor→restore 与真实 UI 旅程仍 BLOCKED；不得用合成事务或历史正向 Plan 替代。 |
| M9/A07/soak | pm35 r74 12h PASS；pm33 r80 与 pm32 r85 soak 至 r86 提交时仍运行/未 final。 | 两项旧 soak 只属于各自 SHA；r86 Core 调度改动后必须重跑当前候选 12h 空闲 soak，并补活跃/正式应用/稳定期资源、日志与 journal 增长。 |
| M2/M4/M6/M7 其余 | r85 已有 candidate-gap 回滚、同 boot orphan tx recovery、diagnostics 修复、12 路由只读、授权/设置/History 局部真实浏览器证据。 | 真实 forwarding 双签/candidate/positive reward、J02–J20 全旅程、有效 evidence 导入、多浏览器/多状态恢复、Rill cold/warm/outage/drift/duplicate、六主题人工逐图/读屏与真实人类可用性研究仍未完整关闭。 |

### r86 预声明 network.buffers 四轮组（2026-12-14 01:43–01:48 UTC）

- 使用 pm42 正式 r86 APK、正式 r9 loopback companion、真实 iperf3/ICMP evidence 和 Core RPC；`goal=balanced`、20Mbps 上限、3s/leg、24×500ms latency、port55486、同一 grant `58/rev58`，四轮后只调用一次 `verified_plan_create`。范围是 QEMU router-local loopback，不是 LAN→WAN。
- 四轮均 completed/validated/health/rolledBack/oneVariable/readback pass；reward 依次 `+0.3206034333 / -0.0020451148 / +0.0271640750 / -0.1990825969`。第4轮 p95 `0.342→0.505ms`，超过10%，plan create 返回 `verified-plan-evidence-attempt-invalid`，`p95LatencyWithinTenPercent=false`，**没有生成 Plan**。未追加第五轮、未挑选轮次、未降低门槛。
- 最终 rmem=212992、goal 已恢复 latency、授权 revoked/rev59、task rev65 waiting_permission、locks=[]、维护窗03:00–05:00。首次驱动因把 VM 字符串当 CompletedProcess 报 `'str' object has no attribute stdout`，未授权/未启动；保留该失败，修正后执行完整组。证据：`m4/r86-buffers-group-result.json`、同名 log、final-readback。
- 因此 J04/J05/J09/U03 的自然晋升、一次批准、正式 apply/monitor/restore 仍 BLOCKED；本次手动组也不冒充无人值守自治闭环。

**当前设备与旧任务：** pm42 已正常 APK 升级 r86，Core `f9fd3048877eb3090700036652697937c723eef9662bfc71295d1060440f78a8`、footer r86，最终 revoked/rev59、locks=[]、goal=latency、UCI 03:00–05:00/failsafe1。pm32 r85 与 pm33 r80 soak 继续，不得为升级中断；pm35 保持完成状态。独立 `pm-r86-soak`（24.10.8 x86 procd）于 2026-12-14T00:46Z 启动43200s，helper PID2063，输出 `/root/r86-soak/`，预计约12:47Z，未 final 前不得判 PASS。r86 IPK postinst/prerm 故障序列 PASS；APK postinst 故障日志混合一次 libcrypto 下载中断，不能算干净单因 PASS，prerm 仍复现上游忽略失败。J13 两个全新浏览器会话刷新/重开 task/auth 一致；首次直接 fetch 因错误 session 得到假绿，已保留无效结果并改用 `pm.autonomyTask()` 后 PASS，每 context 仍有1个登录竞态 page error。RC4 r86 Core/AIO `2.0.0_rc3-r86`、split `r43` 已生成且 metadata/Core hash 正确，AIO 经正常 opkg 从 `1.1.2-r86` 升级成功；首次 cargo PATH 失败与补 `/opt/cargo/bin` 后成功的日志均保留，本地重建 Runtime 非 CI canonical qualified。未合并 main、未打 tag、未发布 Stable。

## 21. 2026-12-14 r88 未提交只读修复快照

**身份：** HEAD 仍为 r87 `2f2f4c398eeff3c538c90903560d475a652d9a5a`；r88 工作树 canonical fingerprint `7d6266eb0a0e4384b219e466aff6d1967b7bdbb08c11b8dcc352e61e22617543`（含 r88 产品/测试/版本改动，排除 evidence/plans/release checklist）。Core/AIO r88、split LuCI r45、endpoint r9；Core payload 仍为 `4dc3890731ac2dd79bd02a3b976caec760c594775132180eab59c4702dc11ec9`。**总 verdict：NOT_COMPLETE；这是 exact dirty-worktree 证据，不是 clean commit/CI canonical 证据。**

- **缺陷与修复。** r87 真实 pmviewer 审计在 `optimize/expert/benchmark` 与旧 `benchmark` 路由发现“开始测试”和一个 select 在异步状态刷新后重新启用；服务端写 RPC 仍拒绝。r88 在 `benchmark.updateStartAvailability()` 末尾重新 `applyReadOnly(root)`，`ui.setBusy()` 恢复后重放只读锁；新增 disabled-attribute MutationObserver（不只监听新增节点），并覆盖 Overview Autopilot 可用性刷新、pair 按钮和 Settings 保存恢复。`tests/test_current_ui_recovery.py` 旧 observer 字符串断言更新为新的 attributes 契约；这是断言随实现增强更新，不是放松安全检查。
- **源码门禁。** 首轮 375 tests 有 1 个旧 observer 断言失败和 3 个 local-validation 对脏工作树/source closure 的连带失败；保留 `checks/host-suite-attempt1-observer-assertion.log`。修正后最终 **375/375 OK（128.469s）**、84 syntax、contracts、release consistency、declaration order、render smoke PASS，`git diff --check` PASS。render smoke 新增 observer relock、setBusy、Benchmark、Autopilot、Settings 只读回归。
- **x86 APK 实装与 exact payload。** .223 官方 25.12.6 SDK 实际编译 r88 成功：AIO `b29628fa291fce34ee8265ea74055f8e7e77f4dab9d2d222c22ac401152d3545`、Core `9373bd4fe7da7a1ea3638a247fd1cc1f7b500069dc81ce4ca16a37c59ece294f`、split r45 `df8ef3889155dbe4890f6fd6ef77e1f861938f660b2de2c4520b4a1599e0ed55`。以完整 SDK 的 jsmin/csstidy 变体执行 `verify_apks.py`：**7/7 PASS、failures=[]**，sourceTree fingerprint 精确为 `7d6266…`。仅对输出目录执行时因缺少 SDK host minifier，split payload 被误报 mismatch；该 FAIL 原样保留为 `apk-exact-verification-outdir-FAIL.log`，不能伪装成通过。
- **pm42 真实升级与 J18。** 首次把 Core、split、AIO 三个互斥包一起交给 apk，依赖求解 rc=4，未改变安装；随后只安装正常 AIO，r87→r88 rc=0。安装文件与源 hash 一致，UCI window 03:00–05:00 保留、locks=[]。25 个非法 RPC 全部安全拒绝且 auth/task/locks/tx 不变；同 request grant/revoke 并发各只有一次非幂等变更，旧 request replay 与旧 CAS 拒绝，5/5 PASS，最终 revoked/rev63、locks=[]。
- **真实只读浏览器。** pm42 r88 上全新 pmviewer 会话 12 路由 **12/12 PASS**：两个 Benchmark 入口均无启用写按钮、启用控件为 0，刷新白名单保留；0 登录后 page errors、0 bad waits、无会话过期 modal；临时账号已删除。证据 `m7/readonly-routes/`（result/log/12 screenshots）。这只关闭 r87 的客户端禁用回归，不代表人工逐图、读屏或写用户全旅程完成。
- **旧 soak 完成（历史 SHA）。** pm33 r80 `acd9755…` 43242s、713 samples、PASS：0 restart/runtime failure/timeout/malformed/nonzero、0 idle observe/persist/history growth、RSS3388KiB、CPU1.002%、writes/day2.0。pm32 r85 `b8d934d…` 43242s、710 samples、PASS：同类零增量/零失败，RSS13480KiB、CPU1.207%、writes/day2.0、37 retired journals/66249B。报告分别归档到 `pm2-current-acd9755-2026-12-13/m9/pm33-soak/` 与 `pm2-current-b8d934d-2026-12-13/m9/pm32-soak/`。它们不是 r87/r88 的 12h 证据。
- **仍未关闭。** r88 未提交/未推送，因此没有同 SHA GitHub CI、12 target、双语 UI matrix 或 canonical final aggregate；r88 12h soak 尚未开始。自然 Verified Plan 正向、J04/J05/J09、LAN→WAN 双签正向、完整 J01–J20、Rill outage/drift/duplicate、APK 干净 postinst 故障与 prerm 上游限制、独立 consumer、sysupgrade/host reboot、物理 NIC/PPPoE/多WAN/Hyper-V、人工 GUI/读屏/可用性仍未完成。不得把 r88 的局部实装和只读 PASS 外推为 Goal 完成。

## 22. 2026-12-14 r89–r91：launch 顺序、包故障与冷却时间戳

**总 verdict：NOT_COMPLETE。** r89/r90/r91 均为未提交 dirty-worktree 候选；没有同 SHA CI、12 target 或双语 UI matrix。r89 canonical fingerprint `c74220c4…`、Core `2f652fe3…`；r91 fingerprint `c9d1f9b1…`、Core `8278cf12…`（后续以最终身份文件为准）。

| 项 | 当前证据 | 未关闭/限制 |
|---|---|---|
| M2 / paired endpoint launch | r89 修复 launch/recovery 在 reconcile 前未持久化 task binding 的真实顺序缺陷。真实 Core harness 修复前 FAIL（stage=plan_exploration、job=null），修复后 baseline/control job PASS。r89 pm32/pm42 正常 APK 升级；pm42 25 非法 RPC、5 授权并发/replay、12 路由只读、7 项 rpcd ACL、J13 两 context 刷新/重开均 PASS；Settings 6→7→reload→恢复6 真实保存 PASS（各有已知登录竞态/403 噪声）。 | 真实 forwarding 尚未出现 control/candidate 双签、正向 reward 或 Plan。r88 第一次 `paired-wan-endpoint-disconnected`，r89 后一直被历史失败冷却推迟；不能把 harness 的 lease 门 PASS 当成真实端点闭环。 |
| B04 | r89 APK 在 procd 容器 r86→r89 正常升级；干净单因 init restart 故障：apk rc=1，恢复后 `apk fix`=1（unavailable），Core/payload 保留；pre-deinstall cleanup 故障被 apk-tools 忽略并 rc=0 删除，再次确认上游限制。r89 IPK r87→r89 正常升级；rc.common postinst 故障手动探针 rc=1、opkg rc=255，恢复后 `opkg configure`=0；prerm 故障 rc=255、包/payload 保留；恢复后正常 remove/reinstall，UCI/sentinel 保留、locks=[]。 | 不是 r91 重跑；APK `apk fix` 与 prerm 上游限制仍未闭合。全新 pristine、独立 consumer、kernel/host reboot、sysupgrade 未在 r89/r91 覆盖。 |
| B03/B05/B07 | r89 APK 7/7、IPK 5/5 exact verification PASS，source fingerprint `c74220c4…`；x86 APK AIO `53f78985…`、IPK AIO `a6d51a40…`。24.10 SDK 首次归档截断，重新下载官方校验后，补官方 v24.10.8 `package/utils/lua` 解决 lua.h；`luci-base` 目标全编译仍缺其它 target deps，但 PM-only `NO_DEPS=1` 实际构建成功。 | 本地 SDK 修复不是 CI canonical；r90/r91 需重新 exact verify。12 target、负例矩阵、final aggregate、RC4 与完整干净依赖闭包仍未对当前候选重跑。 |
| M6 / Rill | pm42 r89：binary 指向缺失路径后 `binary-invalid`、Core running、locks=[]；恢复空 binary 后 `available/compatible`、protocol3/Rill1.5.6。另一次真实 retry 返回 `no_op`，20s 后 `rill_decision_unavailable/throttled`，无 session/lock；最终 revoked、window03:00–05:00、rmem212992。 | outage 时维护窗先于 Observe，未证明“Rill 不可用下的 decision fail-closed”完整矩阵；cold/warm/drift/duplicate/outcome retry 仍不全。 |
| M9 / soak | pm33 r80、pm32 r85 12h 均已 PASS 并归档。pm33 正常升级 r89 后于 2026-12-14T11:44Z 启动43200s soak（driver9719，脚本 `21ecd2ac…`，输出 `/tmp/r89-soak/`）；首次 nohup 不存在未启动，仅保留诊断基线，不计时长。 | pm33 r89 soak 尚未 final；r91 Core 变化后不能自动把 r89 结果算作 r91。pm32 不用于该 soak；pm35 r74 保持不动。 |
| 冷却时间戳 | pm32 权威 budget probe：`consecutiveFailures=31`、6h cap，latestTerminal 仍取创建时间。r90 在共享投影补 terminal mtime，真实 harness 从 FAIL→PASS；但 r90 设备 probe 发现 `latestTerminalEpoch` 仍读 raw row，因此 r90 不完整。r91 改为 `response.updatedEpochMs`，新增顺序/字段断言。 | r91 包/设备 budget readback 与真实到期行为待验证；连续失败历史策略本身不改。不能通过删 session、改阈值或系统时钟提前重试。 |
| 其余 DoD | 自然 Verified Plan 正向、J04/J05/J09/U03、LAN→WAN 正向、完整 J01–J20、多浏览器真实 Plan 操作、人工逐图/读屏、物理 NIC/PPPoE/多WAN/Hyper-V、preview/i18n、sysupgrade/host reboot 仍未完成。 | 任何局部 PASS 都不能关闭整体 Goal。 |

## 23. 2026-12-14 r91 commit/CI 与真实 paired candidate 增量

**总 verdict 仍 NOT_COMPLETE。** 当前产品源为 `daf4938feb48b9c007355911e42ea4ced79462ed`（r91，clean fingerprint `e3b0c442…`）；`c30f82c…` 是产品提交，daf 仅 release checklist 子提交。下表只更新本轮实际增量，不把旧 PASS 自动提升到当前 SHA。

| 项 | 当前证据 | 状态/未关闭 |
|---|---|---|
| B01/B02/B07 | daf 真实 git archive 4/4 + feed 4/4、archive symlink 校验 PASS；B02 三 staging 变体与 immutable Runtime/Manager PASS；B07 当前 4 resolver tests 与官方 RC4 metadata `25b0ffa6…` PASS。证据在 c30 evidence 的 `b01/`、`b02-rill-sdk-staging.*`、`b07/`。 | B01/B02/B07 的本轮范围 PASS；B07 不含新 r91 RC SDK 编译/安装，完整干净 RC 依赖闭包仍未证明。 |
| B03/B05 | daf CI `49311867506/1`、Build `49311867561/1` success；独立收集 12 targets、12+12 artifacts、50/50 包 hash（30 个不同摘要）、12/12 负例拒绝；matrix PASS、Rill+Build scope full PASS（`b05/collection-summary.json`）。c30 首次 CI 因 checklist 提交遗漏 FAIL，原始日志保留。 | 该 full 不含 UI/所有 Goal gate；大型 evidence ZIP 仅 Range 保存报告，wire harness BLOCKED 单独保留。UI 到位后另做包含 UI 的最终聚合。 |
| B04 | r91 portable summary `overallStatus=PARTIAL`；IPK/APK fresh/core-only/upgrade/persistence/RPC PASS，IPK postinst configure 与 prerm semantics PASS；APK `apk fix`=1、pre-deinstall failure ignored rc=0。 | APK 故障恢复与上游 fail-closed 限制未闭合；独立真实 consumer、sysupgrade、host reboot、真实设备安装仍缺。 |
| M1/J18 | pm42 r91 AIO 正常升级；25 非法 RPC、5 CAS/replay/concurrency、12 路由真实 pmviewer 只读全 PASS，auth/task/locks/tx 不变。 | 多浏览器完整写旅程、跨重启与所有 provider 组合仍未全覆盖。 |
| M2/M4/A02/J20 | pm32 冷却按 terminal mtime 到期；真实 autonomous paired session 自动进入 waiting_endpoint/baseline，WAN control 签名/测量成功，candidate apply 到 `nic.coalescing`；QEMU virtio_net `rx-usecs16` rc81，Core 回滚/原值读回 pass、tx rolled_back、locks=[]、revoked。 | **不是正向 A/B**：candidate evidence/dual signature/reward/Plan 未产生。需在支持精确可逆 provider 的隔离路径继续；不得删除历史或改时钟绕过预算。窗口结束/预算耗尽真实 paired 远端撤销仍未覆盖。 |
| M5/J04/J05/J09 | 本轮无 Plan；r91 paired apply-failed 在 mutation 前安全终止，pm42 本地自治真实 NO_OP。 | 自然证据→repeated group→plan create/digest/CAS approve→apply/readback/monitor/restore 与 UI 一次批准仍 BLOCKED。 |
| M6/J10 | pm42 首次 throttled，随后后台重试 NO_OP，无 session/lock；Rill status available/compatible、protocol3/1.5.6。 | cold/warm/outage/drift/duplicate/outcome retry 全矩阵仍未在当前 SHA 完成。 |
| M7/T01 | r91 pm42 12 路由只读、截图和驱动已归档；daf 全主题双语 CI UI run `49312816213/1` en success、zh 运行中；另有真实授权/双 context 旅程子任务。 | 自动视觉矩阵不等于人工逐图/读屏；真实 Plan 页面、J03–J05/J09/J11–J15 全旅程未闭合。 |
| M9/soak | r86 容器 final=`BLOCKED/core-process-exited-during-soak/duration0`；pm33 r89 soak 运行中；r91 IPK/APK 12h 于14:41Z启动，早期正常。 | 没有 r91 12h final；r86 启动早期 blocked 不得写成 12h FAIL/PASS。active/正式应用/稳定期资源与物理硬件仍缺。 |

**设备最终安全状态（本轮操作后）：** pm32 revoked555、task68 blocked、locks=[]、tx rolled_back、窗口03:00–05:00、Core `8278cf12…`；pm42 revoked75、no_op、locks=[]、窗口03:00–05:00、goal=latency、Core 同 hash。pm33/pm35 未被打扰。任何后续重试必须遵守真实预算和授权，不得为了“正向”而伪造或挑选测量。

## 24. 2026-12-14 r92：ID 身份缺陷与“有效测量≠可晋升”

- **新增问题（r92 修复中）**：`authorization_grant` 与 `autonomy_inspect` 把已为8位hex的 `fnv1a32()` 字符串再次交给 `sprintf('%08x')`，真实设备/ucode 均出现固定 `7fffffffffffffff`。改为直接模板插值，新增 `test_grant_and_task_ids_use_hash_string_without_integer_reformatting` 与 `authorization_runtime.uc.frag` 的 grant/task regex 断言。r92 Core/AIO、split r45；最终身份/测试/包以提交后的记录为准。
- **M5 证据门槛**：r91 `network.busy_poll` 四轮 loopback 均为有效受控 A/B 且安全回滚，但 p95 至少一轮 `0.365→0.434ms`（>10%），plan create 在 attempt-invalid gate 拒绝；这不是 Plan 正向，也不是测量失败。证据：c30 `m4/busypoll-group/`。
- **B04 所有权**：合成独立 APK consumer 正常安装、PM AIO 正常删除后 Runtime/Manager/consumer 保留，仅关闭包依赖/所有权子项；真实第二消费者与 IPK 对等场景仍未覆盖。
- **DoD 不变**：自然 Plan 正向、LAN→WAN 完整 candidate/dual-signature/positive reward、J01–J20、Rill 全矩阵、r92 同 SHA CI/包/soak、sysupgrade/host reboot、硬件与人工 GUI 仍未完成，总 verdict NOT_COMPLETE。

## 25. 2026-12-14 r92 当前设备结论

| 项 | 状态 | 当前证据/边界 |
|---|---|---|
| M1/J18 授权与非法 RPC | PASS_SCOPED | r92 pm42：新 grant/task hex ID、5/5 CAS/并发/replay、25/25 非法 RPC 且状态不变；首轮并行测试干扰 FAIL 保留。真实 UI approval/pause/resume/revoke 与两 context 一致。 |
| U01–U07/J02/J06/J13/J16/J17 | PARTIAL | r92 12 路由只读 PASS、基础授权/双 context PASS；旧路由/专家页可打开，但完整设置/History/Rill/组件/证据导入/取消/多浏览器 Plan 旅程未全部在 r92 操作。 |
| T01/M7 自动视觉 | r92 PASS_AUTOMATED_MATRIX_ONLY | run `49331966064/1` 实际报告：每语言 visual 2460、breakpoint36、benchmark fixture492，双语合计5976，全部 PASS、failure/row/report errors=0，SHA=`2639b23a`。Range 提取六份 report 并 CRC 校验；整包/截图完整性待补充。source provisioning 非正式包，人工视觉/读屏、真实 Plan lifecycle 未覆盖。 |
| M4/M5/J04/J05/J09 | BLOCKED_FOR_POSITIVE | r91 paired 到 candidate apply 因 virtio rc81 安全回滚；busy_poll 四轮有效但 p95 gate 拒绝。无当前 Plan，无自然一次批准/自动晋升/正式 apply/monitor/restore。 |
| B03/B05 | r92 PASS（限定范围） | r92 `2639b23a` CI `49331965918/1`、Build `49331965975/1`：12 targets、12/12 PM ZIP CRC/digest、50/50 hash、12/12 负例；matrix、build、Rill+Build full PASS。12 个大 evidence ZIP 仅 Range 提取两份报告，未做整包 SHA；wire harness BLOCKED，UI/硬件/soak 不含。 |
| B04 | PARTIAL | r92 APK 正常升级/保留、IPK postinst→configure、IPK prerm rc255 阻断→恢复均 PASS；APK postinst 后 `apk fix`=1、del→add 才恢复，pre-deinstall 失败仍 rc0 删除。合成独立 consumer 所有权 PASS_SCOPED。RC4 复用容器造成的版本元数据干扰已查明并保留，决定性 prerm 由全新离线 sibling 通过。 |
| M9 soak | NOT_CURRENT | r91 IPK/APK 与 pm33 r89 仍在跑；r92 Core 已变化，最终只能作为历史/上一候选，当前 r92 12h 证据尚缺。 |
| 硬件/外部源/人工 | NOT_EVALUATED/BLOCKED | 物理 NIC/驱动、PPPoE、多WAN/PBR、Hyper-V、sysupgrade/host reboot、真实第二 Rill 消费者、人工逐图/读屏/人类可用性未覆盖。 |

### r92 补充：真实 candidate-applied 撤权与专家停止（2026-12-14 16:35 UTC）

- **J06 进行中实验撤权 PASS_SCOPED。** pm42 r92，session `bench-26ac41b7-91586470`、tx `tx-26ac41b7-91611410-1`：control evidence 后真实应用 `busy_poll=50`，随后 revoke rev86→87。Core 返回 abortedExperiments `cancelled/restored`；session result `authorization-revoked/rollback=restored`，tx `rolled_back`、readBack/rollbackReadBack=pass，live busy_poll=0、locks=[]。证据 `pm2-current-2639b23-2026-12-14/m1/revoke-candidate/`。
- **J16 真实 UI 停止 PASS_SCOPED。** session `bench-26ac41b7-91738950`、tx `tx-26ac41b7-91761770-2`，candidate applied 后在真实 LuCI Benchmark 页点击“停止测试并恢复设置”。页面观察终态，Core session=`stopped`、`stopped-by-user`、rollback=restored，busy_poll=0、locks=[]；有1个已知登录竞态 page error。证据 `m7/ui-stop/`（before/after PNG、browser/holder JSON、驱动）。
- 两项都是 router-local loopback、单一 `network.busy_poll` sysctl，**不是** LAN→WAN、candidate evidence 提交、正向 reward、Verified Plan 或正式策略 restore；不覆盖远端 paired worker 断连、回滚失败、stale drift 或所有 provider。

### 2026-12-14 17:12 r92 长稳检查点

r92 APK 12h soak 已在 `pm-r92-b04-apk-upgrade` 启动（17:11Z，43200s，`PM_COMMIT_SHA=2639b23a…`，输出 `/root/r92-soak/`）；尚未 final，不能计入 M9 PASS。r91 两容器与 pm33 r89 继续独立运行，不跨 SHA 复用。r92 B04/B07/RC4 与 CI matrix 结论见第25节；整体仍 NOT_COMPLETE。

### 2026-12-14 17:35 UTC：r92 迁移/依赖/路由补充

- **B04 split→AIO（APK）**：直接用 AIO 替换已安装 Core/split/Rill glue 被 apk 以 rc4 拒绝，旧安装不变；按正常 `apk del performance-manager-rill luci-app-performance-manager performance-manager`（rc0）后 `apk add` AIO（rc0）成功，Core hash/running/goal/locks 正常，UCI、sentinel、history seed 保留；history 追加 `ownership.cleanup`，不是字节不变。判 `PASS_MANUAL_REMOVE_THEN_INSTALL_NOT_AUTOMATIC_APK_SWITCH`。IPK 当前 r92 split 按契约未构建，未用 r86/RC 包冒充，保留 NOT_RUN。
- **J07 依赖**：未授权安装拒绝；授权后真实 apk 安装 ethtool、operation completed/exit0/readback pass、撤权/锁清理 PASS_SCOPED。源/磁盘/冲突/并发/opkg/自治自动准备仍缺。
- **J17 旧路由**：root 真实浏览器 `benchmark/rill/capabilities/advanced/history/settings/optimize` 7/7 渲染、无 bad wait；Benchmark 与 Settings 可写控件存在，未点击保存/执行。唯一 page error 为已知登录竞态。只关闭路由/控件可达性子集。
- **M6**：binary-invalid outage 下显式 retry fail-closed、无 session/lock，恢复 available/compatible PASS_SCOPED；window defer PASS_SCOPED。NO_OP 未证明，cold/warm/drift/duplicate/outcome 全矩阵仍开。

### 2026-12-14 18:36 UTC：J14 真实 SIGKILL 与 J15 缺陷→r93 修复

- **J14 同 boot 已应用值 SIGKILL PASS_SCOPED（r92）**：pm42 Core PID 5674 在存活时完成真实 `rmem_max 212992→4194304`、pending tx/session/两类锁注入，随后 SIGKILL；procd 拉起 PID 6603，启动恢复将值读回 212992。`tx-r92-j14-sigkill2=rolled_back`、`rollbackReadBack=pass`、reason=`core-restart-orphaned-benchmark`，pending/provider/benchmark locks=[]。证据 `pm2-current-2639b23-2026-12-14/m14/r92-j14-sigkill2-*`。先前“先 stop 再 seed/start”和 Docker 不可写 rmem 均不冒充 SIGKILL；跨 boot、committed Plan lease、写失败后重启与完整幂等副作用计数仍未覆盖。
- **J15 r92 实测暴露恢复缺口**：两次真实 `busy_poll` third-party drift 均被 Core 拒绝覆盖，实时值保持 29/31，tx=`failed`、readback=`fail`；把冲突解除为 candidate 后第二次 `rollback` 成功恢复 0、锁释放。驱动误找顶层 `error`（实际在 `transaction.result.error`），原始 FAIL 保留，corrected summary 只认定直接 Core 回滚局部通过。更重要的是：失败时 `tx.result={error,...}` 丢失 `verifiedPlanId`，且 r92 plan restore 只接受 `applied`、History 隐藏 failed Rollback，冲突解除后无法从 Plan/History 安全重试。
- **r93 `41a34873f2881927cf152b189427bec29ff0061f`（Core `1f13d372…`、AIO r93、split r46）**：失败/成功终态保留 result 元数据；新增共享 `verified_plan_restore_retryable(row)`，只允许 owner 匹配、同 boot、committed 或 benchmark readback-fail 的 failed tx；plan restore 接受可恢复 failed 状态，新 requestId + 当前 digest/revision 才能重试，失败 request 仍幂等失败。History 仅对 `failed + rollbackReadBack=fail + benchmark snapshot` 显示 Retry rollback；Plan 仅在 `restoreRetryable=true` 显示重试，失败响应返回最新 plan 并刷新 revision。
- **r93 已过门禁**：380/380 host tests（160.173s）、84 syntax、contracts、declaration、release consistency、78/78 render smoke、`git diff --check`；真实 ucode 隔离目录 plan-restore runtime 13/13（CAS、owner、cross-boot、stale、失败幂等、冲突解除后新请求重试、成功幂等、非 benchmark 不开放）。B01 r93 HEAD archive 4/4 + feed 4/4，B02 三 staging PASS，B07 resolver 4/4。CI static/rill/production PASS，LuCI build run `49358631178/1` success；Build `49358631212` 与 UI `49358631280` 进行中。
- **r93 IPK 局部安装**：CI x86 IPK AIO `2fe8e0c9…`，正常 opkg r92→r93 rc0、Core hash 匹配；新容器 ubus 未就绪时 postinst 报两次 `Failed to connect to ubus`，初始化完成后显式 restart 正常，故不记为干净 postinst PASS。证据 `pm2-current-41a3487-2026-12-14/b04/r93-ipk/`。
- **尚未完成**：r93 APK/pm42 正式包 J15 与真实 UI 重试、r93 同 SHA matrix/UI 聚合/soak；自然 Plan 正向、LAN→WAN、Rill 全矩阵、硬件/人工 GUI、sysupgrade/host reboot 等仍按前文 NOT_COMPLETE。r92/r91/r89 soak 只属于各自历史候选，不能作为 r93 当前 12h PASS。

### 2026-12-14 19:04 UTC：r93 正式包恢复 PASS 与 History 重绘缺陷→r94

- **r93 正式 APK 已装到 pm42**：CI x86 AIO `ae068488…`，首次因未签名被 apk 拒绝且未安装；随后按本地测试包既有流程 `apk add --allow-untrusted` 正常 r92→r93 rc0，无 force/depends/no-scripts。Core `1f13d372…`、PID10591 running、goal latency、窗口03:00–05:00、locks=[]。r93 x86 IPK/APK Build `49358631212/1` 全目标最终 success。
- **r93 真实 ubus plan restore 两组 PASS_SCOPED**：`tx-r93-j15-a/b` + owner-bound synthetic plan，首次 third-party drift 保持29/31，`verified_plan_restore` 返回 ok=false、plan revision+1、`restoreRetryable=true`，tx failed/readback fail 且保留 `verifiedPlanId`；失败 request 重放仍 idempotent failure。冲突解除为 candidate17 后，新 request + 当前 revision 均成功，live0、tx rolled_back/readback pass、owner保留、pending/locks清空。证据 `pm2-current-41a3487-2026-12-14/m15/plan-device-result-PASS.json`。
- **真实 Chromium 发现 r93 History 既有异步重绘缺陷**：初次 committed 事务的普通 Rollback 能发 RPC 并安全失败为 stale，但随后 `refreshState()` 的 Promise 回调 `this.render(results)` 在严格模式下 this=undefined，两条 transactions/locks RPC 均 HTTP200 后仍进入“无法刷新历史记录”，旧节点不替换、Retry 按钮不出现。通过测试浏览器注入仅用于取堆栈的 console 捕获确认 `TypeError: Cannot read properties of undefined (reading 'render')`；未改设备包。fresh page 能显示 Retry，证明按钮条件本身正确。原始三次驱动 FAIL、RPC200、错误堆栈和截图保存在 r93 `m7/history-refresh-bug/`。
- **r94 `a2546a8aabb61298c797681bc2c58898cb6f0a01`（AIO/Core r94、split r47，Core 仍 `1f13d372…`）**：History `const view=this`，异步回调 `view.render(results)`；smoke fake DOM 补 `parentNode`，并把页面挂到 host，强制验证成功刷新和回滚后真实替换节点，而非只验证重新请求。负对照临时还原 `this.render` 后测试按预期 FAIL。r94 380/380、84 syntax、contracts、declaration、release consistency、78/78 render smoke PASS；首次 4 FAIL 同为 CHANGELOG 复合标题导致 release parser 取旧版本，修正后完整重跑通过，原始日志保留。
- **r93 UI run `49358631280/1` 整体 cancelled**：en job success、zh_cn cancelled；只能以后按 Range 保存英文报告并标历史，不得写成 r93 双语矩阵 PASS。r94 CI static/rill 已过，Build/UI 进行中；pm42 当前仍 r93，需 r94 AIO 安装后重跑真实 History/Plan 旅程。整体仍 NOT_COMPLETE。

### 2026-12-14 19:53 UTC：r94 真实 UI 闭环、B03/B05 与 r95 跨视图状态修正

- **r94 `a2546a8a…`**：History 异步回调改为 `view.render`，smoke 挂载 host 并验证节点替换，负对照还原 `this.render` 后按预期 FAIL。r94 380 host tests、84 syntax、contracts/declaration/release、78 render smoke PASS；CI `49367346263/1` success，Build `49367346272/1` 12/12 success。APK AIO `ff13a83b…`、IPK AIO `282b8240…`。
- **r94 pm42 真实 Chromium 恢复旅程 PASS_UI_HISTORY_AND_PLAN_RETRY（有保留）**：h4/u4 两个独立 owned synthetic plan/transaction，首次第三方 drift=33/35 导致 stale failed；History 与 Plan 的异步重绘、Retry、冲突解除后新请求均成功，最终 tx rolled_back/readback=pass、owner 保留、live0、locks[]，u4 plan=restored。1 个已知 `uci/get -32002` 登录竞态 page error、1 个 403 console resource error。第一次错误通知仍留在通知区，不宣称“无错误提示”。
- **新发现跨视图不一致**：History 直接 rollback 成功后，h4 的持久 plan row 仍 `failed`，因为 History RPC 不经过 `verified_plan_restore`；因此 Optimize 仍显示失败且 `restoreRetryable=false`。这不是回滚失败，但会让用户误以为 Plan 未恢复。
- **r95 `d0551152059967a4ae0142b2af0ee748d34a8292`（Core `8c295932…`、AIO/Core r95、split r48）**：新增 `verified_plan_transaction_already_restored(row)`，仅当 row 为 applied/failed、同 boot/appliedBootId、tx.owner=planId、tx=rolled_back 且 rollbackReadBack=pass 时，把**状态投影**显示为 `restored / transaction-rollback-verified`；不重写持久 row/revision，不伪造 requestHistory。新 request 得到 `ok=true/idempotent/alreadyRestored`；旧失败 request 仍保持原失败幂等。真实 ucode runtime 19/19 PASS（含 owner 不匹配、History projection、新旧 request 区分），381/381 host tests、84 syntax、contracts/declaration/release、78 render PASS。r95 CI/Build/UI 已启动，正式 APK/pm42 复验与同 SHA matrix 尚待完成。
- **r94 B03/B05 子任务 PASS（仅 r94 历史）**：12 个 pm ZIP CRC/API digest、50 hash、24 Core/AIO payload、matrix/build/full 聚合 rc0、12/12 负例拒绝；大 evidence ZIP 仅 Range 提取两报告，wire=BLOCKED。证据在 `pm2-current-a2546a8…/b03|b05/`。r95 Core 改变后不得把这些数字拼到 r95。
- **r94 自动 UI**：英文 2988 行（visual2460/breakpoint36/benchmark492）SHA=a2546a8、0 errors/rowErrors/browserErrors；中文 run 再次因新提交 cancelled，故 r94 不是双语完整 PASS。r94 12h portable soak 于19:39Z启动（脚本 `21ecd2ac…`，真实 sysconf helper SHA `0a92eb63…`），只能属 r94；r95 需新 soak。r92/r91/r89 soak 继续独立运行，整体仍 NOT_COMPLETE。

### 2026-12-14 20:33 UTC：r95 B01/B02/B07、IPK 正常升级、UI 英文与 soak 中断边界

- **B01/B02/B07 当前 r95 证据已生成**：`pm2-current-d055115-2026-12-14/b01/b01-real-contexts.json` 从 exact HEAD 的真实 `git archive`/解包验证四个 recipe 的 archive 与 feed symlink 上下文各4/4 PASS；`b02/rill-sdk-staging.json` PASS，literal legacy、root VERSION legacy、adjacent shared helper 三变体与 PM 1.1.2 隔离，Runtime `9ef47d6…`/1.5.6-r8、Manager `6a0ba13…`/1.0.0-r4；B07 当前4个版本测试与5 recipe rule PASS，非法/空/CRLF/多行/注入负例由当前测试执行。RC 官方 `23.05.0-rc4` 元数据本轮只复用既有原始归档，未重新下载；20:27Z 尝试从 `archive.openwrt.org/releases/23.05.0-rc4/sha256sums` 新取返回 HTTP404，已保留在终端记录，不宣称新鲜下载或 RC 编译。
- **r95 x86_64 IPK 正常 AIO 升级 PASS_SCOPED**：artifact `16803274107`，AIO SHA `deefe73a09d09327a4f6e3bc708a3b3e8e82284749ec13f33c205b4612be4cb7`；在全新 `pm-r95-b04-ipk-upgrade`（由 r92 镜像）仅执行 `opkg install luci-app-performance-manager-all_1.1.2-r95_x86_64.ipk`，rc0，r92→r95，postinst/configure 完成，Core running、goal latency、window03:00–05:00、locks=[]；安装后的 Core 与仓库 r95 字节一致 `8c295932…`。UCI 保留，原容器无 history 文件，因此该项不能声称 history 保留。原始日志在 `b04/r95-ipk/fresh-*`。
- **驱动错误原样保留**：先在 `pm-r93-j15-ipk` 同时把独立 `performance-manager` 与 AIO 交给 opkg，二者冲突且文件重叠，rc255；随后单装 AIO 仍因首次留下的 `performance-manager` “install prefer,user not-installed” 未完成状态被冲突拒绝。旧 r93 服务继续运行、配置未变。两次日志分别命名 `upgrade-core-plus-aio-INVALID-DUAL-PACKAGE.*` 与 `upgrade.log`，不作为产品安装失败结论；决定性证据改用全新兄弟容器和正确单 AIO 命令。
- **OrbStack 中断**：20:19:39Z 发现本机 OrbStack Stopped，20:19:49Z 重启；r91/r92/r94 等容器以255退出，随后重启并确认 Core running。其原12h soak 驱动已中断，**不得作为连续12h PASS**；最终是否保留 BLOCKED/INTERRUPTED 由各自原始输出认定。pm33/pm35/pm42 不受本机 Docker 影响。
- **r95 新空闲 portable soak 已启动但远未完成**：专用 `pm-r95-b04-ipk-upgrade`，20:28:48Z 开始43200s/60s，预计约2026-12-15T08:28Z，输出 `/root/r95-soak/final.json`，脚本 SHA `21ecd2ac…`，真实 sysconf helper SHA `0a92eb63…`。授权 not-granted、locks=[]。前两次启动准备因 fallback/getconf 目录问题在完成前中止并分别保留 `/root/r95-soak-attempt1-getconf-fallback`、`attempt2-no-getconf`，第三次才进入运行；不把准备尝试算作 soak。证据 `m9/r95-soak-started.json`。该容器之后禁止故障注入、升级和授权实验。
- **r95 英文 UI 自动矩阵 PASS（自动断言范围）**：artifact `16805820566`，Range 提取并 CRC/size 验证 `visual/en/report.json` 2460/2460、breakpoint36/36、benchmark492/492，SHA 均 `d0551152…`、顶层 errors=0、坏行=0；benchmark 状态图仍为 fixture，visual 明确不覆盖人工逐图/真实事务/安装路由。中文仍在运行，不能宣称双语完整 PASS。完整 artifact ZIP 未下载，仅中央目录与选定报告 Range 读取。
- **r95 Build/UI 最终状态**：Build `49377363937/1` 14/14 jobs success（12 SDK + final）；Real UI `49377363781/1` en/zh_cn 均 success。两份 summary 绑定 r95：每语言 visual2460、breakpoint36、benchmark fixture492，双语合计5976，SHA 全匹配、报告 errors/坏行=0；仍不覆盖人工逐图、真实事务或完整 artifact ZIP。
- **r95 pm42 正式 APK 正常升级 PASS**：AIO `7232de323ca7a6c42603828b27c3a00d8c0708d4231123c9036f6f287118bb33`，`apk add --allow-untrusted` r94→r95 rc0，无 force/depends/no-scripts；Core `8c295932…`、footer r95、UCI 与 history 保留、Rill available/compatible、Manager ubus status ok、revoked93→95、locks=[]、busy_poll0、rmem212992。
- **r95 跨视图恢复真实 Chromium PASS_SCOPED**：h5 专用 owned synthetic plan/tx 从 committed 直接经 History Rollback 成功，live17→0、tx rolled_back/readback pass；Optimize 显示“已恢复”、无 Retry，projection reason=`transaction-rollback-verified`、restoreRetryable=false、revision3 不变。新 restore request `ok=true/idempotent/alreadyRestored`，未写 requestHistory；磁盘 h4 原始 row 仍 `status=failed/revision3/requestHistory=[]`，证明仅投影 reconciliation。h4 新 request 同样 alreadyRestored。旧失败 request 重放负例由真实 ucode runtime 19/19 覆盖，不伪造 h4 已丢失的 request ID。证据 `m15/cross-view-ui/`、`h4-projection-result.json`、`h4-persisted-raw-plan.json.txt`；1 个已知 uci/get -32002 page error 和 1 个403 console resource error，不写零错误。
- **r95 J18/授权/只读 PASS**：串行第三轮非法 RPC 25/25 `ok=false`/安全 found=false、25/25 前后状态不变，使用180s ubus 超时。首轮 stale CAS、第二轮 invalid `apply` 40s 超时均保留为 FAIL；单独180s复测12.5s正确拒绝且无副作用，第三轮通过。并发同 grant/revoke、旧 grant replay、旧 CAS、最终 revoked/no locks 5/5 PASS（grant `ad2ba7ea-94`、rev95）。pmviewer 12路由只读审计 PASS：12/12渲染、0 page errors、0 bad waits、无启用写按钮/控件，临时账号已删除。
- **r95 B03/B05 PASS（限定范围）**：Build `49377363937/1`、Rill CI `49377363674/1`；12 PM ZIP 全下载并 CRC/API digest 匹配，50 hash、24 Core/AIO payload 全匹配，split r48；matrix/build/full 聚合 rc0，12/12负例拒绝 + baseline/dirty-candidate 控制通过。12个大 evidence ZIP 只 Range 取24报告，未整包 SHA/CRC；wire=BLOCKED。详见 `b05/collection-summary.json`、`b03/negative-results.json`。
- **r95 IPK postinst/prerm 故障恢复 PASS（portable）**：`b04/r95-ipk-faults/summary.json`，prerm 故障 remove255且包/UCI/history前缀保留，恢复后正常 remove0；postinst 故障 install255/unpacked，恢复 rc.common 后 configure0/installed；54项关键 rc 断言、330证据文件 hash 通过。非物理机、非 sysupgrade，Runtime installed payload 未重算。
- **B06 实装对账**：pm42 menu/ACL/contracts 与源码 byte match，Core hash/footer/zh LMO 存在；Rill Runtime1.5.6-r8 available/compatible、Manager1.0.0-r4 RPC supported/compatible。签名 feed 明确 `feed-not-configured/feedReady=false`，不得写成已配置；完整散文/人工翻译/发布签核未完成。
- **r95 APK 生命周期与 aarch64**：x86 正常 AIO 升级、UCI/history/sentinel 保留、del→add 恢复 PASS；postinst 故障 add=1、修复后 `apk fix` 仍1/unavailable，普通 del→add=0；pre-deinstall 注入失败仍 `apk del` rc0 并删除包/Core（上游忽略，**fail-closed 不成立**）；split r48→AIO 直接替换 rc4，手动 del 三旧包→add AIO rc0，只能记 `PASS_MANUAL_REMOVE_THEN_INSTALL_NOT_AUTOMATIC`。aarch64 armsr/armv8 rootfs（`uname -m=aarch64`、ARCH=aarch64_generic）正常安装 r95 AIO/runtime/manager rc0，Core `8c295932…`、running、footer r95、locks=[]；这是 portable Docker，不是物理 ARM/路由器/sysupgrade。证据 `b04/r95-apk-lifecycle/summary.json`、`b04/r95-apk-arm64/summary.json`。
- **共享包所有权 PASS_SCOPED**：`pm-r95-apk-consumer` 正常脚本安装/删除/重装，AIO 删除后唯一 runtime、manager 和 synthetic consumer 保留，runtime binary/manager 文件、UCI/state 保留，history 原前缀保留并追加 cleanup；不是第二真实业务 daemon，也不是 IPK/物理机证明。证据 `b04/r95-apk-consumer/summary.json`。
- **Manager APK3 缺陷（新阻断）**：上述 clean container 中固定 Manager `1.0.0-r4`/helper `ca90b014…` 因 `package_version()` 使用 `apk info -v`，把 description 当版本，`compatible=false`；PM 自身 Rill 握手 available/compatible。上游 `d9d0aca` 已含 `apk list -I` 修复，但不在固定 commit `6a0ba13`（rpcd activation 分支）中，且两者均为 `9ef47d6` 的直接后继；需要维护者选择同时保留 activation+parser fix 的新不可变 commit、升 r5、更新锁、重建并验证 APK/IPK 正常升级。pm42 手工旧 helper `5166490d…` 的 compatible=true 被判定污染，不作为 canonical manager PASS。详见 `b02/manager-apk3-version-parser-DEFECT.json`、`b06/installed-consistency.json`。未擅自提交/推送外部仓或移动锁。
- **J14 真实 SIGKILL PASS（同 boot 范围）**：pm42 Core PID20278 存活、rmem=4194304、pending/provider/benchmark lock 和 session 已注入后 `kill -9`，procd 拉起 PID4226；`tx-r95-j14-sigkill=rolled_back`、rollbackReadBack=pass、session failed/core-restart-orphaned-benchmark、rmem 读回212992、pending/active/locks=0、busy_poll0、revoked@101、goal/window不变；非跨 boot、非 committed Plan lease、非完整幂等计数。证据 `m14/summary.json`。
- **A/B 与自然 Plan**：pm42 两组和 pm32 一组真实四轮均 validated 且 Core 回滚读回 pass，但 Plan create 全部拒绝。组1评估奖励 -0.049/0.061/0.114，mean0.0419但 rewardStable=false、逐轮最小值失败；组2后两轮 -0.436/-0.170 且 p95 超10%，`verified-plan-evidence-attempt-invalid`；pm32组3亦 p95 失败/负奖励。没有生成自然 Plan，未挑有利子集或改门禁。组1/2最初因驱动端口仍指向 pm42，与 J14 预检相遇，已停止、撤权、保留干扰记录并把文件改名为 pm42；pm32组3使用12244。证据 `m5/r95-*group*.json` 和 routing-correction。正向自然 promotion/apply/restore 仍未完成。
- **M6/J20/J19**：pm32 Rill 空/无效 binary 实测 `binary-invalid`、Core running、无锁；恢复后 available/compatible。首次重启后 ubus 长启动导致驱动 Not found，配置 finally 未恢复窗口，已保留失败日志并独立恢复03:00–05:00；随后 live-config 驱动成功。J20 在真实窗口外、临时实验+active_network_tests grant 下显式 retry，local/lan 两路径均 `autonomy-experiment-outside-maintenance-window`，tx164→164、无锁，最终 revoked、窗口恢复。只读 recommendations 的 Observe/decision/persistence 增量0，但未返回真实 NO_OP，**J19 NO_OP 未闭合**，window defer 不冒充 NO_OP。
- **能力矩阵**：`m3/capability-evidence-matrix.json` 覆盖15个 action、11平台维度、165行动作×平台；r95新设备执行仅 busy_poll 多组 A/B（均未过 Plan 门）和 buffers SIGKILL 恢复，其余动作/平台仅有历史或无实测；Hyper-V、物理 NIC、PPPoE、多WAN/PBR、LAN→WAN 正向、qdisc/SFE provider、持久化范围等限制逐项列出。
- **J19 单次真实 NO_OP PASS_SCOPED**：pm32 显式 `rill_refresh` 返回 `obs-270201490` / `pm.noop` / advisory / executionAuthority=none；recommendations 不创建 Observe，决策后 advisory 可见，tx 保持164、locks=[]、授权 revoked、窗口03:00–05:00。只证明一次稳定 NO_OP 安全行为，不证明长期不重复实验/不震荡或12h零 Observe。证据 `m6/noop-summary.json`、`explicit-rill-refresh.json`。
- **sysupgrade PASS_SCOPED（同版本+升级后重装）**：一次性 pm42 clone 上两次刷写官方 `25.12.6 x86_64 generic-ext4-combined.img.gz`，SHA `f8538784…` 与官方一致、`-T` rc0。第二次 marker=`r95-sysupgrade-transaction-0001`，boot `31847a88…→b9e6a4da…`；配置/策略/Rill sentinel 保留，重装同 SHA r95 AIO/Runtime/Manager 后 Core running、pending/locks=0，gate verify rc0，独立 `evaluate_raw_facts('sysupgrade')` 10/10 true。**固件没有自动保留手工 APK**，每次升级后均正常 `apk add --allow-untrusted` 同版本包；不是跨版本、物理机、自动包保留或 in-flight Plan lease 证明。首次无 marker、/root gate 被清除、/tmp 镜像丢失等驱动失败均保留。证据 `m8/sysupgrade-summary.json`、final-envelope、independent-checks。原 pm42 仅干净关机复制后按原盘/LAN socket 重启，未刷写，最终 revoked@101、无锁、rmem212992/busy_poll0、窗口正确。
- **LAN→WAN 配对/领取真实，但 A/B 未成立**：pm32 新建并确认一对 signed pair（LAN `8d115941…`、WAN `99a16f17…`），各一个 agent；autonomy 创建 forwarding `bench-1543aeda-272795420` / decision `obs-272766070` / tx `tx-1543aeda-272906030-1`，从 waiting_endpoint/control 进入应用。候选 `nic.coalescing` on eth0/virtio_net `rx-usecs 0→16` 应用失败，`validated=false`、无 control/candidate evidence；tx rolled_back/readback pass、already-at-snapshot、locks=[]、revoked563、窗口恢复，pair 已 revoked。直接只读 `ethtool -c` 成功，但 `ethtool -C eth0 rx-usecs 16` rc81 `Not supported`，证明能力探测把“可读 coalesce”误当“可写”。未改源码，列为下一批能力资格修复；不是 forwarding 正向、性能收益或缺包结论。证据 `m4/forward-attempt-summary.json`、pair-setup/forward-attempt raw。
- **r95 真实设置与授权 UI**：pm32 Settings 高级页 `autonomy_max_experiments_per_path_day` 6→保存7→reload7→恢复6，PASS；1个已知 `uci/get -32002` page error。Overview approval→active rev564、pause565、resume566、两个新 context 均见 revoke 且 task revision86一致、revoke567，最终 revoked/no locks；另有2个 XHR timeout 和每 context 1个登录竞态，共5 page errors，不写零错误。七个旧路由 root 可写渲染 PASS，Benchmark/Settings 控件仍在，未执行保存/测试；同样保留1个登录竞态。证据 `m7/settings-save-*`、`m7/auth-journey/`、`m7/routes-writable-*`。
- **pm42 干净 reboot 持久化 PASS_SCOPED**：为 clone 正常 poweroff 后按原盘/LAN socket 重启，boot `26ac41b7…→516b02f2…`，Core r95、config/history、9个 Plan、revoked@101、pending/active tx/locks=0、rmem212992/busy_poll0/window 正常。不是跨 boot 在途事务恢复或 sysupgrade；证据 `m9/pm42-clean-reboot-persistence.json`。
- **辅助 ACL 直调 NOT_RUN**：多次嵌套 SSH/quoting 错误导致直接 rpcd `/ubus` 写调用未执行；临时 pmviewer 已手动删除并确认，goal 仍 latency、auth revoked、revision572。原始失败 result 标 NOT_RUN_DRIVER_TRANSPORT_ERRORS，不把12路由只读 UI PASS 扩大成直接 RPC 拒绝 PASS。
- **ARM IPK portable PASS**：`b04/r95-ipk-arm/summary.json` 记录 aarch64_generic（armsr/armv8 rootfs）和 arm_cortex-a7_neon-vfpv4（官方 ipq40xx initramfs 提取 rootfs）正常 opkg install AIO/runtime/manager rc0，实际 `uname -m=aarch64/armv7l`，Core hash、running、footer r95、locks=[]；非物理硬件/非内核引导/非 sysupgrade。两台 `opkg list-installed` 均只有 AIO，无独立 Core；summary 中两个 `standalonePerformanceManagerCoreInstalled=true` 布尔字段经直接读回确认误报，已写 `CORRECTION-package-identity.md`。Manager IPK 也 `compatible=false/feed-not-configured`，不得写成兼容通过。
- **M3 依赖故障 PASS_SCOPED**：`m3/dependency-faults/summary.json` 最终为10个场景 PASS（未授权、非法/不存在包、坏源、幂等、架构、产品并发、两类安装后读回故障、签名），20次 grant/revoke CAS 全通过且仅授予 dependency_install，最终 revoked20、无事务/benchmark 锁及运行中依赖操作、Core running；磁盘不足、受控冲突替换、opkg、两个直接 apk 进程并发 NOT_RUN。自治准备曾与 `apk update` 发生非计划锁竞争 exit99，原样保留。不是完整包管理器故障矩阵。
- **新鲜回归**：r95 当前工作树重跑381/381 host tests（162.359s）、84 syntax、render smoke、`git diff --check` 全 PASS；日志 `checks/host-suite-final.log`、`host-syntax-final.log`、`render-smoke-final.log`。产品路径无改动；`docs/RELEASE_CHECKLIST.md` 仅更新当前候选事实，release consistency 再次 PASS。
- **仍未完成**：Manager 修复与同 SHA 重建、coalescing 可写资格修复、自然合格 Plan 正向、LAN→WAN 有效 A/B/晋升、J19长期稳定、完整故障/活动资源矩阵、r95 12h soak（约2026-12-15T08:28Z才到期）、其余架构实机、物理 NIC/驱动、六主题中的人工逐图/读屏/可用性、完整散文/发布签核与最终同 SHA 对账。Plan fault harness 尚无可核验 summary，不计 PASS；ARM IPK 与依赖负例已按上述范围归档。整体 Goal 仍 NOT_COMPLETE。

## 26. 2026-12-14 23:16 UTC：r95 单项状态汇总（历史章节不被替代）

本表只概括 r95 `d0551152` 的当前证据；`PASS_SCOPED` 不得扩大为整个里程碑或 Stable 通过。

| 项 | 当前状态 | 决定性证据 / 未关闭条件 |
|---|---|---|
| DoD 1 B01–B07 | **NOT_COMPLETE** | B01/B03/B05/B07 限定 PASS；B02 发现 canonical Manager 实际兼容缺陷；B04 仍有 APK 上游限制和自动迁移缺口；B06 未完成全部散文/人工签核。 |
| DoD 2 初装只读、未授权无副作用 | **PASS_SCOPED** | 多台干净 rootfs 正常安装后 Core running；依赖/benchmark/plan/授权负例无状态变化。不是所有首装环境/全部 RPC 的形式化证明。 |
| DoD 3 双模式共享后端、Core 强制/可撤销 | **PASS_FUNCTION_SCOPED** | Smart Approval UI 生命周期、精确 autopilot grant、CAS/idempotency、并发 grant/revoke、旧 replay、只读 UI/非法 RPC 已测；完整过期/重启/撤权竞态矩阵未逐项闭合。 |
| DoD 4 自动准备→决策→实验→方案→应用→守护全链 | **PARTIAL** | loopback 多轮真实 A/B、Rill decision、Core apply/rollback/readback、NO_OP/outage 有证据；当前无合格自然 Plan，forwarding 无有效测量，依赖/端点/健康/撤权等故障矩阵不全。 |
| DoD 5 非 Hyper-V 合法自动测试→正式策略闭环 | **NOT_COMPLETE_CURRENT** | 历史 loopback 正向 Plan 不适用于 r62+ 四轮门槛；r95 三组真实四轮均被拒，未生成 Plan。coalescing forwarding apply 失败，tx_queue_len 被冷却阻止。 |
| DoD 6 无端点/无收益/证据不足/Rill/健康/变化/撤权/重启/并发 | **PARTIAL** | 无收益/证据不足拒绝、Rill outage、window defer、SIGKILL、并发授权/依赖、plan restore CAS/owner 有证据；worker 断连/超时、健康回归、context drift、rollback 写失败、跨 boot Plan lease 等未全部当前实测。 |
| DoD 7 普通用户无 SSH/JSON/逐动作批准、托管全程 | **PARTIAL** | 真实 root UI 授权、设置、History/Plan 恢复卡片可用；自然 Plan approve/apply 的当前 UI 闭环未完成，autopilot 正向全程未证明，部分测试驱动仍依赖 SSH/ubus。 |
| DoD 8 概览主入口、IA、专家完整与状态一致 | **PASS_SCOPED** | 12 路由只读审计、7 旧路由 root 渲染、设置保存、授权双 context、History→Optimize 投影一致；完整 J01–J20、键盘/读屏/人工视觉和全部异常旅程未完成。 |
| DoD 9 安全/所有权/事务/Runtime/主题无退化 | **PARTIAL** | host/contracts/render、事务 owner/CAS、SIGKILL、共享 Runtime 包保留、双语自动矩阵通过；Manager 兼容缺陷、coalescing 资格误判和部分 schema/正式 Stable 清单仍是缺口。 |
| DoD 10 IPK/APK 与关键任务同 SHA | **PARTIAL** | x86 APK/IPK、pm42/pm32、aarch64/armv7 portable 安装和关键 UI/恢复有 r95 证据；12 架构并未全部运行，物理设备、sysupgrade 自动包保留和完整当前任务矩阵未覆盖。 |
| DoD 11 全部门禁/未覆盖显式化/不发布 | **NOT_COMPLETE** | 未合并 main、未打 tag、未发布 Stable；硬件、人工、外部 feed、soak、完整故障和发布签核均明确未完成。 |
| B01 | **PASS** | exact HEAD git archive + feed symlink，4 recipes × archive/feed 解析；12-target 官方 SDK build 另证。 |
| B02 | **FAIL / LOCK_UPDATE_REQUIRED** | 三种 staging 变体 PASS，但固定 Manager r4 在 apk3 把 description 当版本，clean container `compatible=false`；上游修复 `d9d0aca` 不在固定 `6a0ba13`，且需保留 activation、升 r5 和新 immutable commit。 |
| B03/B05 | **PASS_SCOPED** | 12 PM ZIP、50 hash、24 Core/AIO payload、matrix/build/full rc0、12/12 负例；大 evidence ZIP 仅 Range 两报告，wire BLOCKED，非整包 SHA。 |
| B04 | **PARTIAL** | IPK postinst/prerm 故障恢复、APK del→add、手动 split→AIO、共享 runtime/manager/consumer 保留、aarch64/armv7 安装 PASS；APK `apk fix`=1、pre-deinstall 失败被忽略、直接 split→AIO rc4、磁盘/冲突/opkg/直接 apk 并发 NOT_RUN。 |
| B06 | **PARTIAL** | release consistency、menu/ACL/contracts byte match、footer/zh LMO、真实双语渲染 PASS；完整散文、人工翻译/视觉、签名 feed 和发布签核未完成。 |
| B07 | **PASS** | 当前4版本测试、9类非法输入+缺失、5 recipe rule；新鲜官方 `23.05.0-rc4/targets/x86/64/sha256sums` 取回并匹配 SDK SHA。未做 RC 包重编译。 |
| A01–A07 | **全部 PARTIAL（A03 正向当前未闭合）** | 能力矩阵15动作×11平台已建；A02/A04/A05/A06 有局部真实通过，A01 逐动作/平台、A03 自然正向、A07 长期资源/零 Observe 仍缺。详见 `m3/capability-evidence-matrix.json`。 |
| U01/U02/U05/U07 | **PASS_SCOPED / PARTIAL** | 四导航、独立卡片、组件/专家归属、设置保存与只读/旧路由已测；完整异常、人工可访问性和所有设置项未逐项签核。 |
| U03/U04/U06 | **PARTIAL** | U06 r95 跨视图 restored 投影与 request 语义通过；U03/U04 缺当前自然 Plan approve/apply/restore 和有效 forwarding/取消/断连全旅程。 |
| T01 | **PARTIAL** | 同 SHA 正式 APK/IPK、真实 RPC/事务、真实 Chromium 授权/设置/恢复已绑定 r95；视觉 fixture 与合成恢复夹具已分开标注，完整端到端用户任务和人工验收未完成。 |
| M0 | **PARTIAL** | source identity、能力/迁移/DoD 台账和矩阵较完整；最终逐项证据索引、发布清单和剩余风险仍需收口。 |
| M1/M2/M3 | **PARTIAL** | 授权/并发/CAS、持久 task、SIGKILL、依赖负例有证据；过期/跨 boot、worker 即时断连、完整拓扑/冲突/磁盘和真实用户修复旅程不全。 |
| M4 | **PARTIAL** | loopback 自主 decision→claim→apply→rollback、真实 forwarding pair/claim 和失败安全回滚；无当前正向 forwarding/完整故障矩阵。 |
| M5 | **NOT_COMPLETE** | 负向证据门槛与恢复投影有实测；自然 Plan create/approve/apply/monitor/restore 正向、rollback failure、committed lease、跨 boot/并发未全部当前覆盖。 |
| M6 | **PARTIAL** | available/compatible、单次 NO_OP、outage、window defer、只读无 Observe、feedback 历史；真实 duplicate/outcome retry/drift/cold-warm/长期 idle 未完整。 |
| M7 | **PARTIAL** | 双语5976自动行、真实授权/设置/History/Optimize、只读/旧路由；人工逐图/读屏/键盘、完整 Plan/evidence/组件旅程和零错误未达成。 |
| M8 | **PARTIAL** | x86/arm64/armv7 portable 与 pm42/pm32 QEMU、同版本 sysupgrade+重装；物理设备、其余 target、自动包保留、跨版本/host reboot 未覆盖。 |
| M9 | **PARTIAL** | 同 boot SIGKILL、干净 reboot、短活动/故障、依赖恢复、sysupgrade 有证据；12h soak 未到期，活动/故障资源、日志/磁盘增长和最终同 SHA 全量审计未完成。 |

**当前总 verdict：NOT_COMPLETE。** 任何后续源码修复都会产生新 canonical identity；r95 的构建/UI/包证据不得直接拼接到新候选，必须按受影响范围重建和重跑。

## 27. 2026-12-15 00:15 UTC：r96 能力资格与 Manager apk3 修复（构建中）

**身份：** 产品提交 `820823e1cdf25a5174e6055f03a716a62efd78ba`（r96）因遗漏已提交的 release checklist 修正，CI static 正确失败；补充仅发布元数据提交 `3fd9fe9c4fe4b7c4a7d8850763a72a09c93fd179` 后作为当前候选。Core/AIO `1.1.2-r96`、split LuCI 保持 `1.1.2-r48`。证据根 `docs/evidence/pm2-current-3fd9fe9-2026-12-14/`；r95 的所有构建/设备/UI/soak 证据在 Core 改变后仅属历史。

- **coalescing 实质缺陷已修。** r95 的 signed pair autonomy 已真实领取 forwarding session，但 QEMU virtio_net `rx-usecs 0→16` 在 apply 时 rc81 `Not supported`。两台设备 `/sys/class/net/eth0/device/features` 均未置 bit53；Linux v6.12 `virtnet_set_coalesce` 在无 NOTF_COAL 时拒绝非零 usecs。r96 新增 `virtio_feature_bit()`、`ethtool_coalescing_probe()`：GET 成功不再等同可写；缺失/非法 bitmap fail-closed 为 unknown，未协商 NOTF_COAL 报 `provider-unavailable:coalescing-usecs-unsupported`，capability 显示 unavailable/read-only 且 `experimentAllowed=false`；其他驱动保留 apply guard。真实 ucode 10/10 PASS（QEMU bitmap、短/长 bitmap、缺失证据、无 SET 探测、eligible virtio、非 virtio、capability 投影），已进入最终 CI `49424504103/1` 的 `provider-eligibility-runtime.log`。host suite 382/382 OK（126.065s；该次在最终元数据提交前，产品代码相同），84 syntax、contracts、declaration、release、render、diff check PASS。
- **Manager r5 最小修复。** 外部提交 `85dcb9a77a92ef726e6a688b93adf872498f33cd`（父 `6a0ba13`）保留 `+rpcd` 与 postinst reload，合入 d9d0aca 的 `apk list -I` parser/fallback 和测试，PKG_RELEASE=5；helper SHA256 `f6ec135b1287af8bf8859fb1567e4f9a2ee701f633478b01becacbb0060f4764`。外部 Manager 17/17、全 Python 85/85、shell syntax、`git diff --check` 通过；ShellCheck 仅与基线相同的6条既有告警。分支已推 `verify/manager-apk3-rpcd-2026-12-14`，未推 main/tag/feed。PM `contracts/rill-runtime.json` 已锁该 commit/r5；B02 staging 本地三变体 PASS，Runtime 仍 `9ef47d6…`/1.5.6-r8、qualification run `45174192577` 不变。正式 r5 包构建、r4→r5 APK/IPK 升级、helper SHA、rpcd activation、clean consumer compatible 尚未执行，不能提前记 B02 PASS。
- **CI。** 820823e1 CI `49424159231/1` static FAIL（checklist r95≠r96），原始 source-audit 已保留；3fd9fe9c CI `49424504103/1` static/rill-runtime-v3/production-core-rill-integration 全 success，Rill core integration、authorization、Plan evidence、budget、status cache、provider eligibility 证据已下载归档。Build `49424504122` 与最终 UI 尚未完成；820823e1 Build `49424159247` 与 UI `49424159260` 属前一提交，不拼接到 3fd9fe9c。
- **自然 Plan 仍未闭合。** 在 pm32 以 `cubic` 为显式对照基线、产品选择 `bbr`，隔离 lo netem 10mbit/25ms/1% 下两轮真实 Core/Companion A/B 均 validated+rollback，但 reward -0.01173/-0.01313，未进入四轮，也未尝试 Plan create。BBR 已恢复、netem 删除、授权 revoked、locks=[]。证据 `m5/tcpcc-cubic-bbr-explore.{json,log}`。此前 r95 三组 busy_poll 仍全部被真实门禁拒绝；没有挑选子集或修改阈值。
- **新发现的方法学限制（未改）。** Companion 在 iperf 结束后才执行 ICMP（`cmd_client` → `run_iperf` 后 `run_latency_probe`），因此现有 latency 数字不是负载下 RTT，不能证明 busy_poll 等延迟型优化在吞吐压力下的收益/退化。该限制适用于既有 loopback/forwarding 证据；不得把这些 reward 扩展解释为 loaded-latency 或 bufferbloat 结论。后续需以同一会话、同一流量窗口内的安全测量修正，并保持 control/candidate methodology 绑定。
- **当前总 verdict 仍 NOT_COMPLETE。** 待 r96 同 SHA 包与 CI/UI、Manager r5 实装、自然合格 Plan 正向、有效 forwarding A/B、完整故障/活动资源/soak、人工视觉与最终同 SHA 对账。

## 28. 2026-12-15 01:08 UTC：r97–r100 测量方法学与 Manager IPK 修复

**当前候选：r100 `c71c69e0a235476fb8e206ba96894d5847ab077d`**，Core/AIO r100、split r48、optional endpoint r12。r96 `3fd9fe9c` 的12目标构建成功、CI 通过；r99 `f5136c12` CI 通过，但 Manager r5 在 IPK 暴露额外缺陷，故均不是最终候选。证据根 `docs/evidence/pm2-current-c71c69e-2026-12-15/`。

- **方法学修正。** 旧 Companion 在 iperf 停止后才 ping，不能证明 loaded latency。r97 起并发执行 iperf 与 ICMP，按实际流量墙钟窗口过滤样本；local/paired 自动路径改为10秒、10个1秒样本，预算12.5MB，手动参数保留。Core methodology 保留 probe/requested samples；Plan evidence 要求两腿 `icmp-echo-during-iperf`、各≥8个窗口样本、duration≥8秒。短窗口/缺延迟字段不再伪造0值，吞吐 A/B 与 latency/Plan 资格分离。真实 ucode Plan evidence 9/9 PASS，包括 post-iperf 和少样本负例。
- **真实设备发现 r97/r98 问题。** 第一次 pm32 BusyBox 运行虽过滤出10样本，probe 标签仍为 `icmp-echo`；r98 修标签但提交漏 add canonical 文件，CI static 两测试失败。r99 `f5136c12` 同时提交 canonical+packaged 副本，383 host tests、CI static/rill/integration 全绿。r98 的真实复测在临时脚本上得到10.062Mbps、median0.358ms/p950.628ms、10/10 during-iperf，SHA `ad0a6a5a…`；该运行只证明 Companion 方法学，不是正式 Core/Plan 证据。
- **Manager r5→r6。** APK3 parser 修复 `85dcb9a`/r5 在独立 APK r95→r96 容器正常：r4→r5、AIO r95→r96 rc0，helper `f6ec135b…`，Manager `1.5.6-r8 compatible=true`、PM Rill available/compatible。IPK r5 却暴露 `opkg compare-versions ge/lt` 不支持；且 `package_installed` 把 `deinstall user installed` 残留误判为 consumer。r6 `14925ff100247780cc58eee937b3efb1906ee364` 使用 `>=`/`<<` 与精确 `Status: install ... installed`，helper `fea65e6f…`，保留 APK3 parser 和 rpcd activation。外部20/20 Manager、88/88 Python、12项必需检查通过；真实24.10 SDK host opkg 四正两负和 busybox awk 状态验证通过。r100 已锁 r6，B02 staging 三变体 PASS。r6 正式包 APK/IPK 升级与兼容读回仍待执行，不能记 B02 全 PASS。
- **r99 构建/UI 边界。** r99 CI `49430597124/1` 全 success；UI dispatch `49432732007` 被 r100 新运行取消，不记双语通过。r100 CI `49434607145` success，Build `49434607108` 与 UI `49434916579` 进行中。r96 Build `49424504122` 14/14 success，仅作历史。可选 endpoint 不在12目标工作流；已用 r99 精确源码和缓存25.12.6 SDK `NO_DEPS=1` 构建 `performance-manager-loopback-endpoint-1.1.2-r12.apk`，SHA `6436b947ae7ca9c39f92bec9416af932ffec61d24f52e7ae0787f8641f46b261`，这是本地 SDK optional 构建，不冒充 GitHub matrix 产物或完整依赖闭包。
- **自然收益仍未取得。** pm32 另测 `reno→bbr`（10mbit/25ms/1%，8秒）两轮 reward -0.0333/+0.0002，未进入四轮；`cubic→bbr` 两轮亦负。已恢复 goal=latency、BBR、noqueue、revoked、locks=[]。自然 Plan 正向和有效 LAN→WAN A/B 仍 NOT_COMPLETE。
- **历史长稳。** pm33 r89 连续43,224秒/711样本 PASS：0 restart/timeout/malformed/nonzero、RSS3984KiB、CPU1.434%、约2 writes/day、idle Observe/persistence delta0；证据已存 `pm2-current-2f2f4c3-2026-12-14/m9/pm33-r89-soak/`，只属 r89。r95 soak 仍在本机容器运行，不得干扰。

## 29. 2026-12-15 02:22 UTC：r100 构建/UI/安装与真实测量进展

**当前候选 r100 `c71c69e0a235476fb8e206ba96894d5847ab077d`**，Core/AIO r100、split r48、endpoint r12、Manager r6。证据根 `docs/evidence/pm2-current-c71c69e-2026-12-15/`。**总 verdict 仍 NOT_COMPLETE。**

- **B02 实机闭合到 scoped PASS。** 干净24.10 IPK 与 pm33 r89→r100、pm32/pm42 r95→r100 正常包管理升级均 rc0；Manager r6 helper `fea65e6f…`，`1.5.6-r8 compatible=true`，PM Rill available/compatible。干净 IPK Core `883fe6ea…`、running、locks=[]。pm33 UCI goal 和 /root marker 保留；opkg 对新 conffile 存 `-opkg` 并保留现有配置。签名 feed 仍 `feed-not-configured/feedReady=false`。
- **B03/B05 构建证据聚合 PASS（限定）。** Build `49434607108/1` 14/14 success、12目标；12 PM ZIP CRC/API digest、50 hash、12选定 metadata/verification 报告通过；matrix/build/full rc0，12/12负例拒绝，baseline/dirty-candidate 控制正确。大 evidence ZIP 仍只 Range 提取报告，未做整包 SHA/CRC。Rill CI `49434607145/1` success。
- **r100 双语自动 UI PASS。** dispatch run `49434916579/1` en/zh_cn success；六份 report 合计5976行（visual2460×2、breakpoint36×2、benchmark492×2），SHA 全为 c71c69e0、0 top errors/坏行；Range CRC 提取并另存 report SHA。不是人工逐图/读屏或真实 Plan 生命周期。
- **真实 UI/RPC。** pm42 12路由只读 PASS（无启用写按钮/控件，仅允许的刷新；0 post-login page errors，1个已知登录竞态），pmviewer 已删。Settings 6→7→reload7→restore6 PASS（1个登录竞态）。7旧路由 root 渲染/预期控件 PASS。pm32 授权 approval/pause/resume/revoke 两 context PASS、最终 revoked/no locks，3 page errors 保留。pm42 非法 RPC 25/25安全拒绝且 auth/task/locks/transactions 不变。
- **新 loaded-latency 方法学首次真实四轮。** pm32 r100 + endpoint r12，每腿10秒/10个 during-iperf ICMP，10/10样本。busy_poll 四轮均 validated、Core rollback readback pass，`loadedLatencyMethodology=true`；reward +0.0223/-0.1181/+0.1782/+0.0767。Plan create 因第2轮 p95 0.427→0.496ms（>10%）返回 `verified-plan-evidence-attempt-invalid`，无 Plan。最终 busy_poll0、revoked、locks=[]、goal=latency。证据 `m5/r100-busypoll-loaded-group1.json`。
- **coalescing 资格修复在 pm42 生效。** 两条 forwarding path 均 blocked `coalescing-usecs-unsupported`，capability unavailable/experimentAllowed=false，不再进入 apply。当前 topology 有 path:lan-to-wan（eth0）和 path:lan-to-lan（eth1），不得混用。
- **forwarding 尚未执行。** 新签名 pair LAN `f2852e5f…`/WAN `22318590…` 已 active，各一个 r100 Companion agent。首次真实 autonomy driver 被 failure cooldown 推迟（约2779s），无 session/lock，撤权并恢复03:00–05:00；不是端点/转发收益结论。驱动早期在 Mac 误连127.0.0.1失败两次，原始记录保留，真实执行以 .223 结果为准。
- **仍未完成。** 自然 Plan create/approve/apply/monitor/restore 正向、有效 LAN→WAN A/B 与晋升、autopilot 全程、完整故障/活动资源矩阵、r100 12h soak、其余架构实机、split→AIO 自动迁移/APK prerm 上游限制、物理硬件、人工视觉/读屏与最终同 SHA 对账。不得因上述构建/UI/局部设备 PASS 宣告 Goal 完成。

## 30. 2026-12-15 05:26 UTC：r100 迁移复核、长跑中断与 r101 授权状态修复

**总 verdict 仍 NOT_COMPLETE。** 本段把 r100 已闭合的局部事实与 r101 进行中的验证分开；不得把 r100 构建/UI/设备报告拼到 r101。

- **r100 APK split→AIO：文档规定的手动迁移 PASS，直接替换仍不支持。** 干净25.12.6 x86_64 rootfs 正常安装 r100 Core、r48 split LuCI、r1 glue、r8 Runtime、Manager r6；直接 `apk add AIO r100` rc4，旧 split 保持。随后按 README 正常 `apk del performance-manager-rill luci-app-performance-manager performance-manager`，再 `apk add AIO r100` rc0。最终仅 AIO、Runtime、Manager r6，Core `883fe6ea…`、Manager `fea65e6f…`、running=true、goal=latency、Rill available/compatible、locks=[]、footer r100；UCI marker、history 原始前缀和 sentinel 保留。首次状态读取驱动给 `status` 传了未声明的 `limit`，rc1 原始日志保留；合法 `status={}` 和完整 rill JSON 补充读回成功，`compatibility=compatible`（不是 `compatible` 字段）。证据 `pm2-current-c71c69e…/b04/r100-apk-split-migration/`。
- **r100 IPK 旧 split→AIO：同类手动迁移 PASS，直接替换被拒。** 因 split LuCI r48 只在 x86_64 APK 工作流构建，IPK 基线使用真实历史 r16 LuCI（`pm2-current-25e515bb…`）+ r1 glue + r100 Core/AIO，不伪称 r48。直接 `opkg install AIO r100` 返回255，但 stderr 明确为 conflict 且未安装；正常 remove 三件旧 split 后安装 AIO rc0。最终 Core/Manager SHA、running/goal、Rill available/compatible、locks、UCI/history/sentinel、history 前缀 cmp0、footer r100 全部通过。证据 `…/b04/r100-ipk-split-migration/` 与 `split-input-sha256.txt`。
- **Docker 停止导致旧 soak 中断。** 本机 OrbStack/Docker 在03:36Z停止，r95/r94/r92/r91/r86等运行中容器均 exit137；这些只能保留为中断历史，不能按12h PASS。r100 `pm-r100-ipk-clean` 初次尚未启动 soak；04:44Z 首次后台启动因 shell 引号把换行写入 JSON 时间，04:48Z 修正并重新记录正式起点。r100 soak attempt2 于04:48:03Z开始，43200s/60s、commit c71c69e、未授权、Core PID837；预计16:48Z。05:24Z 约3264s 时同 PID、RSS约5.3MiB、80次 Runtime 调用全成功、0 failure/timeout/malformed/nonzero、0 persistent writes。证据 `…/m9/r100-ipk-clean-soak/`。r101 Core 改变后该 soak **不是** r101 证据。
- **r101 修复真实复现的 Plan 状态投影缺陷。** r95 fault harness 曾观察但未修：授权自然过期且 revision/grantId 不变时，approved Plan 仍投影 approved，awaiting 也不检查授权。r100 真实 ucode 最小复现 `m5/plan-status-projection/r100-before.log` 两项 FAIL。修复 `verified_plan_status_projection()`：approved 核对 approval grant/revision，awaiting 核对 evidence authorization grant/revision；`auth.status=expired` 显示 expired/`authorization-expired`，paused/revoked/换绑显示 invalidated 及对应原因。apply/monitor 原有执行层校验未放宽。新增6项真实 ucode 断言，连同原 evidence group 共15项 PASS。
- **r101 身份与主机检查。** Base HEAD `c71c69e0…`，产品/元数据 dirty canonical fingerprint `a7bef135f26bd71e7ba7a51c2c39c8f82fcd79cd9b71de2b766b029a3335ba3d`（在后续只新增证据/台账时不变）；Core payload `b9cb35194cb178769389749729e744e21a3d6e3ee78c5521bcd8c7481f14ca90`。Core/AIO `1.1.2-r101`、split r48、endpoint r12、Manager r6。383 host tests OK（154.444s）、84 syntax、release consistency、contracts、declaration order、render smoke、diff check PASS。证据根 `docs/evidence/pm2-current-a7bef13-2026-12-15/`。**尚未提交/推送 r101，不得称 GitHub CI 或12目标已通过。**
- **r101 本地正式 APK 构建与升级。** .223 预热25.12.6 SDK 初次全依赖 make 因旧 `.config` 触发583MB linux-firmware 等无关下载，已终止新构建进程组并保留日志；未清理旧证据。改用 `NO_DEPS=1` 后 Core/AIO 编译成功。APK SHA：Core `72f304ea0f82e1135dd38479fc55d7961e8dec6c94fed28804073473870fe946`、AIO `3d8e7e60d106caf58d109eda5a56ce3c0fd0c0e01a946fa136d853dde2dc897c`。这是本地 SDK 增量构建，不是 GitHub 12目标矩阵。r100→r101 AIO 正常 `apk add --allow-untrusted` rc0，Core SHA 正确、footer r101、running/goal、Rill available/compatible、locks=[]、UCI/history 保留。
- **r101 真实 RPC 审核夹具（非自然 Plan）。** 在上述安装包授予真实300s grant，并用真实 context/provider 快照创建两个明确 `fixtureOnly` 的 awaiting/approved Plan；授权有效时 RPC 分别返回 awaiting_approval/approved。首版空 context 导致 environment-drift 的记录保留，不作为授权分支证据。自然到期后的 RPC 结果待补；不得把这些夹具计入自然 Plan create→approve→apply→restore 正向闭环。
- **仍未关闭。** r101 IPK/12目标/CI/双语UI/同 SHA 设备矩阵、自然合格 Plan 正向、真实 forwarding A/B、autopilot 全程、完整故障与活动资源矩阵、r101 长稳、其余架构实机、人工视觉/读屏、签名 feed、大 evidence ZIP 整包与最终对账。APK pre-deinstall 上游忽略错误、`apk fix` unavailable 仍不能记 PASS。

## 31. 2026-12-15 08:40 UTC：r101 提交后 CI/矩阵/UI/实装与 J13 进展

**当前候选 r101 `531841a346103871764cde1ba5dba6a900812759`**，clean canonical fingerprint `e3b0c442…`；Core/AIO r101、split r48、endpoint r12、Manager r6。证据根 `docs/evidence/pm2-current-531841a-2026-12-15/`。**总 verdict 仍 NOT_COMPLETE。**

- **已提交并推送验证分支。** 提交 `531841a3`（`fix(plan): project expired authorization in review state`），仅9个产品/测试/发布文件；未合并 main、未打 tag、未发布 Stable。提交前 dirty fingerprint 为 `a7bef135…`，本地增量 APK 与提交 Core payload 一致；提交后 clean SHA 重新绑定所有 CI 证据。
- **CI/B03/B05 PASS（限定）。** CI run `49471209702/1` static、rill-runtime-v3、production-core-rill-integration 全 success；artifact 绑定 r101 clean SHA，真实 ucode Plan evidence/authorization 全 PASS。Build `49471209701/1` 14/14 success、12目标；12 PM ZIP CRC/API digest、50 hash、12选定 metadata/verification PASS。matrix/build/full 聚合 rc0、overall PASS；12/12负例拒绝，baseline/dirty-candidate 控制正确。大 evidence ZIP 仍只 Range 提取报告，`wireHarness=BLOCKED`，未宣称整包 SHA/CRC。
- **双语自动 UI PASS。** run `49471209776/1` en/zh_cn success；六份 report 共5976/5976行（visual2460×2、breakpoint36×2、benchmark492×2），SHA 全 r101，failed/bad/top errors=0。证据 `m7-ci/summary.json`。不是人工逐图/读屏或真实 Plan lifecycle。
- **正式 CI 包实装。** x86_64 IPK AIO `a32a453f…`、Core `8e0aeb3e…`；APK AIO `cca9a9b9…`、Core `72f304ea…`；armsr APK AIO `cc8451cf…`。三者 Core payload 均 `b9cb3519…`，与提交一致。全新24.10 IPK 正常 opkg 安装 rc0：running、not-granted、locks=[]、Rill available/compatible、footer r101。pm32/pm42 r100→r101 APK 正常升级，Core/footer/running/Rill/goal/locks 与 UCI 保留；pm42 初次 ubus 启动窗口后恢复。armsr 容器 r100→r101 正常升级同样 PASS。
- **真实 RPC 授权过期夹具完成。** 正式 r101 包上真实300s grant + 真实 context/provider 快照的 awaiting/approved 两个 synthetic Plan：有效时原状态，自然过期后均 `expired/authorization-expired`，随后 revoke cleanup、locks=[]。仅状态投影证据，不是自然 Plan 正向。
- **Rill outcome 状态机（seam）PASS。** 真实 `rill_report_outcome`/retry/recovery + 持久 journal 11项通过：timeout retry、sent-unknown 后同 fingerprint duplicate reconciliation、重复/篡改拒绝、same-boot/cross-boot recovery、缺终态证明 intervention、passive/unvalidated 不发送。`rill_send` 为传输 seam，**不是真实 Runtime IPC**；首轮驱动重复调用和未隔离负例导致2 FAIL，原始日志与修正后 PASS 均保留。
- **J13 部分 PASS + 浏览器错误未清零。** 真实 Chromium 两上下文刷新/重开显示同一 taskId/revision/status；暂停后为 paused，resume 后回到 waiting_permission。两个独立并行 ubus CAS 请求：一个成功、一个 `stale-autonomy-task-revision`，winner 重放 `idempotent=true` 且 revision 不再增长，最终无 benchmark/锁。浏览器驱动中一个上下文点击前加载失败，未形成两个浏览器同时点击；因此并发结论只来自真实并行 RPC。多份浏览器记录有登录期 `uci/get Access denied` 和 XHR timeout，不能记零页面错误。resume 曾产生新 taskId，但操作前 topologySignature 未采集，不能判定是否缺陷。
- **forwarding 仍无正向。** 冷却结束后真实创建 `bench-1543aeda-306300900`（network.backlog、path:lan-to-wan、waiting_endpoint/baseline）。首次 LAN agent 错连 pm42 自身 `127.0.0.1`，10分钟后仍 `awaiting_control`；WAN poll 正常。修正为 pm32 LAN `http://192.168.77.1` 后一次性签名 poll 返回 `no-active-phase`，但超时终态已产生新的失败冷却（约12741s），第三次 driver 未启动 session 并撤权。未清空/改写冷却。无有效 forwarding A/B、validated outcome 或晋升。
- **长稳。** r100 soak 04:48Z 启动，至08:40Z约3h52m 同 Core PID837、RSS约5.6MiB、470+ Runtime 调用0失败、0 observe；尚未12h，且不属 r101。r101 IPK soak 于07:43:23Z启动，43200s、未授权、Core PID2439；host/container 时钟一致。两者均不得干扰。
- **仍未关闭。** 自然合格 Plan 正向与 approve/apply/monitor/restore、有效 forwarding A/B、autopilot 全程、完整故障/活动资源矩阵与卸载重装结果、r100/r101 12h soak、其余架构实机、人工视觉/读屏、签名 feed、大 ZIP 整包、完整 J01–J20 与最终同 SHA 对账。APK prerm/fix 上游限制继续保留。

## 32. 2026-12-15 14:10 UTC：r103 写完整性与 r104 撤权 fail-closed

**当前候选 r104 `8a4d354af6973f3022447b93e32ff18c36549a8c`**，clean canonical fingerprint `e3b0c442…`；Core payload `d196349dc89e00e566cf7b791c2310cb464e0d2eea0df5cd31a8e108b0789105`，Core/AIO r104、split LuCI r49、endpoint r12、Manager r6。证据根 `docs/evidence/pm2-current-8a4d354-2026-12-15/`；r103 仅为被 r104 取代的验证候选。**总 verdict 仍 NOT_COMPLETE。**

- **r103 根因与写修复。** 真实1MiB tmpfs ENOSPC 复现：ucode `fs.writefile` 返回请求字节数但文件为0，旧 `json_write` 误判成功并 `mv` 覆盖旧授权。r103 对 `json_write`、`sha256_json`、JSONL append、compaction 增加实际 size/readback 校验，compaction 改临时文件+mv。真实64KiB tmpfs 探针在强制新分配后三项 PASS，旧 JSON/JSONL/compact 文件 SHA 不变；前两次“append 成功”日志明确保留为 page-slack 无效探针，不是产品失败。383 host tests、84 syntax、contracts、release、version、declaration、render PASS。
- **r103 真实 ENOSPC 又发现 fail-open。** 满盘时 revoke 返回 `authorization-persist-failed`，但旧 active grant 仍被 `authorization_record()` 读取，状态 active，且 abort hooks 未执行。r104 修复：持久 de-escalation 写失败后先把旧文件 quarantine 出 trusted path；完整高 revision paused/revoked 行写入 `/run/performance-manager` 的 root-only boot-bound tmpfs（目录0700/文件0600），并保留进程内 override；即使 emergency 写也失败，仍执行既有 abort/reconcile hooks。active resume/grant 写失败仍返回 persist-failed，不假装成功。
- **r104 验证。** 真实 ucode authorization suite PASS，含 emergency revoke、fresh-read CAS/idempotency、quarantine、both-write-failure last resort；最终 revision14 是 harness 内部状态，不是设备 revision。383/383 host tests OK（139.318s 最终轮），84 syntax、contracts、release、version、declaration、render、diff check PASS。真实24.10容器满盘 revoke：rc0/ok=true、persisted=false、emergency=true、quarantined=true、revision3 revoked、旧文件改名、0600 emergency；Core restart 后仍 revoked，重复 request idempotent，旧 grant replay stale revision。满盘 pause 同样 revision5 paused；满盘 resume 被拒绝；释放空间后 resume revision6 active、最终 revoke revision7。测试授权已撤销。
- **Git/CI。** 用户明确授权本分支 commit/push 后，r104 提交仅9个产品/测试/发布文件并推送 `verify/bfc5a272-2026-12-07`；未合并 main、未打 tag、未发布 Stable。CI run `49554379255/1` static/rill-v3/production integration success；UI package run `49554379199/1` success；Build `49554379221/1` 14/14 success（12 SDK + final 等），完整 artifacts 正在下载/聚合。Real UI run `49554379376/1` en/zh_cn 尚未完成。
- **r103 Overview 实包浏览器 PASS（r104 UI 未变但不冒充 r104 全矩阵）。** r103 AIO APK `29ce1e89…` 正常 r101→r103 升级 rc0，Core `8de468c3…`、UCI/authorization SHA 保留、4 Plans、Rill compatible。真实 Chromium 登录后 Overview 4张 expired 卡、4个 planId、reason `plan-expired-or-rebooted`、0 plan action buttons、footer r103、post-login page errors=0；登录前 `uci/get Access denied` 单独保留。r104 复用同一 LuCI r49，正式 r104 浏览器矩阵仍须按 SHA 完成。
- **r104 split→AIO 手动迁移 PASS，自动一步替换仍不支持。** 全新25.12.6 rootfs 正常安装真实 r95 Core/r48 UI/r1 glue/r8 Runtime/r4 Manager；直接 `apk add AIO r104` rc4 conflict、系统不变。随后正常 `apk del performance-manager-rill luci-app-performance-manager performance-manager` rc0，再正常 `apk add --allow-untrusted AIO r104` rc0；Core `d196349d…`、running、UCI byte-identical、history 原始前缀 cmp0（仅追加 cleanup）、Runtime 保留。r4 Manager 的已知 APK parser incompatible 经正常升级 r6 后 compatible=true；locks=[]。直接自动迁移不能记 PASS。
- **forwarding（r101 历史，不是 r104 正向）。** 在 pm32 尚未升级时创建 `bench-1543aeda-328494530` / `tx-1543aeda-328627310-1`，首次走到 control+candidate iperf 和 candidate lock；最终 `failed:paired-wan-attestation-timeout`，Core rollback `restored`、transaction `rolled_back`、readBack/rollbackReadBack=pass，最终 revoked600、locks=[]、维护窗03:00–05:00恢复。LAN/WAN 均有 throughput，随后 LAN evidence 出现 `paired-endpoint-evidence-already-submitted`、candidate `paired-endpoint-lease-invalid-or-expired`；需进一步分析 attestation/lease 时序。pm32 随后已正常 r101→r104，Core 正确、revoked、locks=[]；旧 attempt 不得拼为 r104 结果或 validated outcome。
- **长稳。** r103 soak 启动后因发现 revoke fail-open 主动终止并标记 superseded，不计12h。新 `pm-r104-soak-final` 从 r101 正常升级 r104 后于约13:46Z启动43200s/60s、未授权、commit 8a4d354；不得升级/重启/故障注入。r100/r101 旧 soak 即使完成也只属各自历史。
- **r104 官方 CI/B03/B05 已完成（限定）。** CI `49554379255/1`、UI package `49554379199/1`、Build `49554379221/1` 14/14、Real UI `49554379376/1` en/zh_cn 全 success。12 PM ZIP 完整 CRC/API digest、50 hash、12 selected metadata/verification reports；24 Core/AIO payload 全为 `d196349d…`。matrix build/verdict 均 PASS、12 targets、failures=[]；12/12负例拒绝，baseline/dirty-candidate 控制正确。final full evidence `overallVerdict=PASS`、chain PASS、missing/errors=[]。大 evidence ZIP 仅 Range 取报告，整包 SHA/CRC 与 wire 仍不宣称。
- **r104 双语自动 UI PASS。** 六份 report 共5976/5976（visual2460×2、breakpoint36×2、benchmark492×2），SHA 全 `8a4d354…`、badRows=0/topErrors=0；`m7-ci/summary.json`。benchmark completion response 仍是 fixture，不覆盖真实 Plan 生命周期或人工逐图/读屏。
- **r104 正式 CI 包实装。** 全新24.10 IPK + Runtime/Manager 正常 opkg 依赖安装 rc0；全新25.12.6 APK + Runtime/Manager 正常 `apk add --allow-untrusted` rc0；两者 Core `d196349d…`、running=true、not-granted rev0、Rill available/compatible、locks=[]、footer r104、zh LMO。armsr r101→r104 正常 APK 升级 rc0、同 Core、running/compatible/locks=[]。pm32 已从本地包换成 CI AIO `9ffcd305…`（设备文件 hash 与 CI payload 一致），不得把本地 AIO hash 当 CI hash。
- **r104 IPK remove→reinstall PASS。** `pm-r104-ipk-fresh` 正常 remove rc0（Core/UI 删除、Runtime/Manager 保留、modified conffile 保留），再正常 install rc0；UCI byte-identical、history 原始前缀 cmp0、sentinel 保留、Core/running/Rill/locks 全部恢复。APK prerm/fix 上游限制不因此消失。
- **r104 四轮真实 tcp.cc 仍被 Plan 门禁拒绝。** pm32 换成 CI AIO 后，在干净无 netem 的 loopback 上执行4轮 control/candidate，全部 validated、rolledBack=true、Core readback pass；reward `+0.24797/+0.19208/+0.22955/-0.05464`，吞吐约10.06Mbit/s且无显著提升。`verified_plan_create` 返回 `verified-plan-repeated-evidence-gates-failed`：mean0.1223、median0.1921，但 evaluated each≥0.03=false、rewardStable=false、medianThroughputImproved=false、promotion=false；p95≤10%与无严重吞吐退化=true。未创建 Plan，最终 revoked604、locks=[]、tcp cubic→bbr 恢复、lo noqueue。先前5Mbit/loss throughput-goal 探索单轮 reward+0.0508 但 RTT 大幅退化，Plan create 以 context mismatch 拒绝；netem 已删除，不能作为正向。
- **r104 短活动只读/advisory 负载 PASS_SCOPED。** `pm-r104-apk-fresh` 上12轮 recommendations/benchmark_status/rill_status +4次 rill_refresh 全部 rc0；12s 内同一 Core PID2210、RSS5560→5788KiB、Runtime10→16成功、0 failure/timeout/malformed/nonzero、0 PM persistent writes、locks=[]、running、rmem不变。只覆盖短时只读/advisory，不是网络流量活动负载或12h soak。
- **r104 独立消费者与 APK 卸载恢复 PASS。** 新建25.12.6容器，正常安装 CI AIO、Runtime/Manager 和只依赖 `rill-runtime` 的 neutral consumer；正常 `apk del AIO` rc0后 consumer、Runtime1.5.6-r8、Manager r6、Runtime binary SHA、`rill-runtime 1.5.6` 与 consumer state 均保留，Core/UI 删除。另在 `pm-r104-apk-fresh` 正常 remove→reinstall rc0，UCI byte-identical、history 原始前缀 cmp0、sentinel 保留、Core/running/Rill/locks 恢复。IPK 同类结果亦 PASS。APK pre-deinstall 失败被上游忽略和 `apk fix` unavailable 的限制仍是独立负例，不得由本次成功 remove 覆盖。
- **r104 只读 UI、依赖与故障补充。** pm42 正常 r101→r104 CI APK 升级，Core `d196349d…`、running、locks=[]；12路由（含 legacy benchmark/rill/capabilities/advanced）真实 Chromium 只读审计 PASS：每路由 hasPmPage、0 enabled write buttons、0 enabled controls、readOnlyNotice、badWaits=[]、post-login pageErrors=0；1个已知 pre-login access-denied 单独保留，pmviewer 已删除并复查不存在，最终 revoked101/locks=[]。Overview 合成 expired Plan 夹具在 r104 再测：4卡/4 planId/4 reason/0按钮/footer r104/post-login errors0。最小 APK 容器准确报告缺 ethtool/tc/ss/nstat/conntrack/iperf3；无 requestId 先被参数校验拒绝，正确 requestId 未授权返回 `dependency-install-authorization-required`。先前自动依赖操作在有效 grant 下正常安装 ethtool/ss/nstat/conntrack/iperf3，exit0/command readback；手动重叠请求被 `benchmark-domain-lock-conflict` 安全 deferred，随后锁释放。ip-full 预检无 ip-tiny 已安装、APK simulate 无冲突，**不能记冲突替换实测**。真实 Runtime1.5.6 重复 feedback：accepted=true 后第二次 `duplicateFeedback`、stateGeneration2→2。r104 IPK 容器真实 SIGKILL：PID4386→6712、running、locks=[]、Rill compatible；首次 stale PID 未注入成功的日志保留，不计那次为故障。
- **forwarding 第二次 r104 driver 被冷却阻止。** 返回 `autonomy-experiment-failure-cooldown`、retryAfterSeconds=10145，LAN/WAN 同受影响，attempts=3，未创建 session/锁；driver 最终 revoked606、locks=[]、维护窗恢复。未清空/改写冷却。按15:11Z观测估计约18:00Z后才可再次尝试；Companion 双端 SHA `ad0a6a5a…`，已准备仅记录 op/phase/lease/error 元数据的测试 wrapper，尚未用于有效 forwarding 正向。
### 32. 2026-12-15 17:31 UTC：r104 基线、迁移、故障、Rill 与手动 forwarding 补充

**总 verdict 仍 NOT_COMPLETE。** 以下只关闭明确标注的局部范围，不把手动链、seam harness 或便携容器扩大为自治/硬件/完整学习验收。

- **r104 基线复跑 PASS。** 383/383 host tests OK（131.849s），contracts 5 profiles/16 schema examples/30 ubus methods/zh_Hans PASS，release consistency、5 recipe version rule、ucode declaration order、78项 render smoke、`git diff --check` PASS。日志在 `pm2-current-8a4d354-2026-12-15/{host-suite.log,m0-contracts-final.log,m0-static-checks-partial.log}`；`check_release_consistency.py` 在发布清单状态更新后再次 PASS。
- **pm32 实验环境恢复。** lossy 四轮 throughput group 原始 JSON 已保存为 `m5-r104-tcpcc-lossy-group1.json`：reward +0.000115/+0.00000129/−0.00530/−0.00524，mean−0.00351、median−0.00524，`eachEvaluatedRewardAtLeastMinimum=false`、`rewardStable=false`、`medianThroughputImproved=false`、promotion=false，未创建 Plan。随后恢复 `latency`、BBR、删除 lo netem，读回 noqueue；revoked610、locks=[]、running。
- **B04 split→AIO 语义精确化。** APK 与 IPK 的直接统一包安装均因显式旧包冲突被正常包管理器拒绝（APK rc4、IPK rc255），系统与数据不变。按 README 的受控迁移流程，IPK 在 `pm-r104-ipk-split-migration` 正常 `opkg remove luci-app-performance-manager performance-manager-rill performance-manager` rc0，再正常安装 r104 AIO rc0；Core `d196349d…`、running、Rill compatible、footer r104、UCI sentinel 和 history 原前缀保留、Runtime r8/Manager r6 保留、rev0/not-granted、locks=[]。证据 `b04/ipk-split-migration/`。APK 同类结果见前述 `r104-split-*`。最小 apk-tools 3.0.5 探针证明 `replaces` 只允许文件接管，不会移除旧包/world；保留 `!old` 时仍拒绝，故未以添加 `REPLACES` 或强制参数冒充一步自动迁移。契约原文为“冲突与受控迁移”，当前结论是**受控手动迁移 PASS、单命令自动替换 NOT_SUPPORTED**，不得写成后者 PASS。
- **r104 IPK postinst/prerm 故障恢复 PASS（第二轮有效基线）。** 首轮误用无 PM 的裸 rootfs，UCI/init 备份失败，数据断言无效；完整保留在 `b04/r104-ipk-faults-attempt1-harness-bug/`。第二轮先正常安装 r101 AIO，再正常升级 r104。prerm：Core 停止且 init 0644 时普通 remove=255、`No packages removed`、包与 Core/UCI/history 保留；恢复 init mode/byte cmp0、启动 Core 后普通 remove=0，UCI byte cmp0、history 原前缀 cmp0。postinst：r101→r104 正常，正常 del 后注入仅 PM restart 失败，普通 add=255、postinst status1；恢复 rc.common byte cmp0 后普通 `opkg configure`=0、installed、Core hash match、running、locks=[]。证据 `b04/r104-ipk-faults/`。
- **r104 APK postinst 与上游 prerm 限制分别记录。** 在全新25.12.6容器正常安装 r104 后 del，再注入 PM-only restart 故障：普通 `apk add`=1、post-install error；恢复 rc.common 后 `apk fix --allow-untrusted` 仍=1（unavailable/skipped），正常 `apk del`→`apk add --allow-untrusted`=0，Core hash match、running、UCI/history 前缀保留、locks=[]。证据 `b04/apk-postinst-fault/`。另在 `pm-r104-apk-postinst-fault` 注入 prerm 失败：`apk del`=0，日志明确 pre-deinstall exit1 但 apk 继续 purge，Core 删除，UCI/history 与 Runtime/Manager 保留。这是 **apk-tools 3.0.5 上游 fail-open 限制的当前复现，不能记 prerm 阻断 PASS**，证据 `b04/apk-prerm-upstream-limit/`。
- **M6 outcome seam 与真实 Runtime 补充。** 用当前 r104 Core 重建真实 ucode harness，11/11 PASS：timeout retry、sent-unknown fingerprint duplicate、删除/篡改拒绝、same/cross-boot recovery、缺 terminal proof intervention、unvalidated 不发送；`transportSeam=true realRuntimeIPC=false`，证据 `m6/outcome-runtime.log`。另一全新 r104 容器真实 Runtime 1.5.6：cold observe `obs-46782260`、warm `obs-46784910` 均为 NO_OP，stateGeneration1→2；缺 binary 时 `binary-invalid`/refresh false，恢复后 available/compatible，各阶段 locks=[]。旧 NO_OP decision 改为 throughput+tcp.cc 后在已授权 begin 返回 `rill-decision-context-mismatch`（binding/candidate/goal/contextKey 等不匹配），未创建 session/lock，最终 revoked4。证据 `m6/rill-matrix/`。首轮 MOTD 污染 JSON 解析的 harness 错误保留为 `attempt1-motd-parse-bug.json`；完整 learned drift/warming/长期 stable-idle 仍不能宣称关闭。
- **手动 LAN→WAN A/B PASS_SCOPED。** `bench-1543aeda-340808250` / `tx-1543aeda-340834670-11`：真实 pm42 Companion/iperf LAN→pm32 转发→.223 iperf，control/candidate 各10个 ICMP during-iperf 样本；`network.backlog` 单变量1000→2000，Core apply/readback/health/rollback 完成，validated=true、rolledBack=true、oneVariable=true、health pass、reward +0.00949（未达 Plan 门限），最终 backlog1000、revoked614、locks=[]。证据 `m4/r104-manual-forward-backlog.json` 与双端 iperf JSON。首次仅申请 temporary scope 被 `temporary-experiment-authorization-required` 拒绝，补 `active_network_tests` 后成功；该负例保留。**这是 MANUAL，不是 autonomous、不是 paired 双签 attestation、不是 positive Plan。** 新 pair LAN `598908d8-7642-40e6-bf3b-9b26f1f59814`、WAN `d8d10172-8e0c-4c07-a32d-3739f2a45ad9` 已 active，双端 traced agent 正常 poll；自治正向仍待冷却结束。
- **r104 SFO 四轮仍被真实门禁拒绝。** 预声明后连续4轮真实 LAN→WAN `fastpath.software_flow_offload`，全部 validated/rolledBack/readback pass；reward +0.293085/+0.147779/+0.317576/−0.485345。第4轮 P95 45.7→65.3ms，`verified_plan_create` 返回 `verified-plan-evidence-attempt-invalid`，`p95LatencyWithinTenPercent=false`，未创建 Plan。最终 revoked618、locks=[]、SFO 未设置、goal=latency。证据 `m5/r104-sfo-group1.json`、`m5/r104-sfo-group-predeclaration.json`；pilot `bench-1543aeda-342438710` 单独保留，未删除或用于替换失败轮次。
- **r104 自治 forwarding 仍失败，定位到慢 RPC 下的重复 WAN 派发/attestation 计时。** `bench-1543aeda-343785400` 中 LAN control evidence/signature 被接受，WAN 实际完成两次 iperf（18:11:47、18:13:09Z），最终 `paired-wan-attestation-timeout`、无候选事务、revoked620、locks=[]。trace 显示旧逻辑在 ready/measuring 超过30/25秒后重派发，且45秒从 evidence 创建而非 LAN signature 起算。证据 `m4/r104-pm32-forward-attempt3.json`、`r104-wan-trace.jsonl`、`r104-lan-trace.jsonl`、`r104-forward-attempt3-agent-events.txt`。这不是正向 forwarding，也不把手动 A/B 当作双签自治通过。
- **r105 修复与验证进行中。** 提交 `bfbb10e21e7ee58572d987fa1fae113e924d2d4c` `fix(core): stabilize paired wan attestation handoff`：ready/measuring 不再重复启动 WAN server，attestation 优先于新 server 派发；120秒窗口从 LAN signature 接受起算并延长 lease150秒。新增 source gate 和真实 pairing runtime 回归，32/32 PASS；384/384 host tests、release/version/contracts/declaration/render/diff PASS。官方 CI `49615648862/1` success，Build/UI 运行中。r104 的所有当前源码验收自该 Core 变更起降级为历史；r105 包构建、实装、soak、UI/矩阵与 forwarding 正向必须重跑。
- **r105 官方构建与证据链 PASS。** Build `49615648776/1` 14/14 success；CI `49615648862/1` success；UI package `49615648871/1` success。12 PM ZIP 完整下载/CRC/API digest、50 package hashes、12 selected evidence reports PASS；matrix 12/12、releaseEligible=true/candidateOnly=false；12/12 负例拒绝，baseline/dirty-candidate 控制正确。final full aggregate `overallVerdict=PASS`、evidenceChain PASS、missing/errors=[]，Rill run 与 build 均绑定 `bfbb10e2…`/clean fingerprint。证据 `pm2-current-bfbb10e-2026-12-15/{b03,b05,ci}`。大 evidence ZIP 仍只 Range 取报告，整包 SHA/CRC 与 wire 不宣称。
- **r105 真实 IPK/APK 安装与恢复 PASS_SCOPED。** 官方 x86 APK AIO `7cf8b02f…`、IPK AIO `22e3a658…`，Core 均 `4dcb82dcce3cb20355a54bcb706a4167dfbe7bb50aeaeed1d8320e6ef4c0228d`。pm32 从 r104 正常升级本地 NO_DEPS r105 APK `3e0dbe20…`，pm42 从 r104 正常升级官方 r105 APK `7cf8b02f…`，均 running/Rill compatible/revoked/no locks；pm32 保持 latency/BBR/noqueue、SFO 未设置。全新24.10 IPK 与25.12 APK 正常安装，remove→reinstall 均 rc0，UCI byte cmp0、history 原前缀 cmp0、sentinel 与 Runtime r8/Manager r6 保留、footer r105。`pm-r105-ipk-fresh` 真实 SIGKILL PID2980→3697，procd 恢复 running、Rill compatible、locks=[]。r105 outcome seam 11/11 PASS（transportSeam）。
- **r105/r104 12h soak 最终 PASS（各自 SHA，不混入 r106）。** `pm-r105-soak-final` 从全新24.10 rootfs 正常安装官方 r105 IPK，43,248s、717 samples、Core restart0、RSS 6,172KiB、mean CPU0.074%、逻辑持久写0、history 增长0、Runtime1,464/1,464成功且 failure/timeout/malformed/nonzero增量0；`m9/r105-soak-final/raw/final.json` 与 `collection-summary.json`。r104 `pm-r104-soak-final` 独立完成43,250s/717 samples、restart0、RSS6,148KiB、CPU0.079%、同类 Runtime/写入门限全过，存 `pm2-current-8a4d354-2026-12-15/m9/r104-soak-final/`；r104 结果只属 r104 历史。两者均为隔离容器空闲/未授权 soak，不是物理硬件、物理闪存耐久或 r106 证据。
- **r105 自治 forwarding 被真实冷却阻止。** 首次 driver 返回 `autonomy-experiment-failure-cooldown`、attempts=4、retryAfterSeconds=12064，无 session/lock，最终 revoked622；未清空/改写冷却。新 pair/traced agent 已验证可用，随后为减少测量噪声停止空闲 agent。r105 pm42 Autopilot 精确 busy_poll grant 下后台 task 从 waiting_permission→no_op（新 task `task-121a228f-75992400` rev142），无 session/lock，最终 revoked105/busy_poll0；只证明 NO_OP，不证明自动实验/正式策略应用。
- **r105 UI 状态。** zh_cn job success；en 首次在 apt 安装字体阶段因 packages.microsoft.com 403 失败，尚未进入浏览器测试，原始日志保留。workflow 结束后用具备 workflow scope 的凭据 rerun failed jobs，en 已进入真实 Chromium 矩阵；最终报告待完成，不能预先记 PASS。
- **r105 UI 最终 PASS。** 四个官方 workflow 全 success；Real LuCI UI run `49615648911` en rerun attempt2、zh_cn attempt1。六份 report 共5976/5976（visual2460×2、breakpoint36×2、benchmark492×2），SHA 全 `bfbb10e2…`、badRows=0、topErrors=0；`m7-ci/summary.json` PASS。首次 en apt 403 日志单独保留，不计浏览器失败也不删除。benchmark completion 仍为 fixture，自动矩阵不等于人工验收或真实 Plan 旅程。
- **r105 补充安装/架构/故障/活动证据。** 独立 consumer 正常安装 r105 AIO 与只依赖 `rill-runtime` 的 neutral probe，删除 AIO 后 consumer、Runtime r8/Manager r6、binary SHA 和 consumer state 保留。arm64 25.12 armsr 与 armv7 24.10 ipq40xx 均在 QEMU 用户态模拟 rootfs 正常安装运行，Core hash/Rill compatible/locks=[]；不是实机。r105 IPK postinst/prerm 第三轮有效：r101→r105 正常升级，prerm 故障 remove255且包/数据保留、恢复后0，postinst 故障255、恢复 rc.common 后 configure0、Core running；前两次驱动文件名/前提适配错误完整保留在 `b04/r105-ipk-faults-attempt1-filename-bug/`，不计 PASS。短只读/advisory 负载 48 RPC+4 refresh 全成功，同一 PID3224、RSS5716→5664KiB、PM persistent writes0、history 不增长、Rill counters10/10成功、locks=[]；`m9/active-load/summary.json` PASS_SCOPED，不是流量负载或12h soak。
- **r105 Plan 故障矩阵 PASS（合成边界）。** 真实 r105 Core 函数 + 真实 transaction/rollback 编排，14/14 cases、51/51 assertions PASS，覆盖 CAS/digest/expiry/auth、idempotency、status、boot/context/external provider/health/lease、transaction lost、rollback failure、restore owner/boot；`m5/plan-fault-runtime/summary.json`。A/B evidence 与 provider 为合成/in-memory，不冒充自然 Plan、真实 sysctl 或设备重启。
- **r105 自然候选仍未达 Promotion。** pm42 busy_poll 预声明组 attempt2 四轮全部 validated/rolledBack，reward +0.04441/+0.10597/+0.13175/+0.23574，mean0.15782、median0.13175、CV/每轮最小值/p95/回滚均通过，但 `medianThroughputImproved=false`，Core 返回 `verified-plan-repeated-evidence-gates-failed`，无 Plan。首次组在第2轮因 guest SSH 失联中断，单独保留；QEMU 硬重启后 busy_poll0、auth expired/rebooted、locks=[]、transactions=[]，但 `/tmp` session 状态丢失，不能声称读到该轮终态。pm32 SFO 新预声明组四轮 reward −0.03715/+0.07266/−0.56330/+0.22108；第1轮 P95 49.8→54.9ms（+10.24%），`verified-plan-create` 返回 `verified-plan-evidence-attempt-invalid`、`p95LatencyWithinTenPercent=false`，无 Plan；四轮均回滚，最终 revoked、locks=[]、SFO 未设置。未改阈值、未删轮次、未拼接 r104 数据。
- **B01/B02/B06 当前复核。** 真实 `git archive bfbb10e2…` 解包后四 recipe 均解析1.1.2；feed symlink/SDK staging/source archive 测试 PASS。B02 从 canonical `hello-yunshu/rill-openwrt-packages` immutable `9ef47d6e…` 重跑，literal legacy/root VERSION/adjacent helper 三变体 PASS，Runtime1.5.6-r8/Manager r6 与 PM 版本隔离，qualification PASS。release consistency、5 recipe version rule、contracts、render、diff check PASS；发布清单已更新到 r105，但最终逐项 prose sign-off 未完成。
- **r105 pm33 真实设置往返 PASS。** 经 SSH 端口转发在真实 Chromium 登录24.10 pm33，高级设置 `autonomy_max_experiments_per_path_day` 6→7、保存通知成功、reload 后为7、恢复6并再次保存；`postLoginErrors=[]`、失败 ubus HTTP responses=[]。首轮外部 UCI 读取引号错误与登录前403保留，不计为产品保存失败。证据 `m7/pm33-settings-verify/`；临时 root 密码已从 `/tmp/shadow.pre-r105-ui` 恢复。
- **r105 split→AIO 受控迁移 PASS（IPK+APK）。** 全新24.10/25.12 rootfs 正常安装真实历史 split（IPK Core r95/UI r16/glue r1，APK Core r95/UI r48/glue r1）及 Runtime/Manager，再安装当前 r105 AIO。直接安装均被冲突正常拒绝（IPK255、APK4）且系统/数据不变；按 README 正常 remove 三件旧包后 install 均 rc0。非默认 UCI `goal=throughput`、maintenance03:17、telemetry47 与完整 UCI 文件 byte cmp0，history 原始首行一致，sentinel、Runtime r8/Manager r6、Core `4dcb82dc…`、running/compatible、locks=[]、footer r105 均通过。证据 `b04/{ipk-split-migration2,apk-split-migration,r105-split-migration-summary.json}`。这是文档化受控 remove→install，**不是**单命令自动替换；未使用 force/no-scripts。
- **r105 APK 故障恢复与上游限制再次精确记录。** `pm-r105d-apk-postinst-fault`：普通 `apk add` postinst 故障 rc1、`installed broken-script`；恢复 rc.common byte-exact 后 `apk fix` 仍 rc1（unavailable/skipped），不能记 fix PASS；另走正常 `apk del` rc0→`apk add` rc0 才恢复 Core/running。`pm-r105d-apk-prerm-upstream`：pre-deinstall rc126/exit1 被 apk-tools 3.0.5 忽略，普通 `apk del` 仍 rc0 并 purge Core；fail-closed removal **FAIL/UPSTREAM_LIMIT**，UCI/history 保留。35/35 证据一致性检查通过；证据 `b04/{apk-postinst-fault-r105d,apk-prerm-upstream-limit-r105d,r105d-evidence-validation.json}`。
- **r105 shaped busy_poll 仍无 Promotion。** pm32 QEMU lo 上新增独立 TBF 8mbit/burst512k/50ms 拓扑，先一个不计入 pilot，再连续4轮 `network.busy_poll=50`/latency/manual controlled_ab；四轮均 completed、validated、rolledBack、loaded-latency 通过。reward −0.098790/−0.171611/+0.233276/−0.142912，P95 control→candidate 为386→456、374→503、739→407、375→421ms。`verified_plan_create` 在逐 attempt 校验返回 `verified-plan-evidence-attempt-invalid`、`p95LatencyWithinTenPercent=false`，未生成 Plan，因此未进入 aggregate promotion。测试后 qdisc noqueue、busy_poll/read0、BBR、撤销授权、locks=[]；nft 规则在归一化计数器后 cmp0。证据 `m5/pm32-busypoll-shaped/run2/`。首次32KiB burst 与2400s 授权驱动错误分别保留为 attempt0/run1 历史，不计测量轮次。
- **r105 forwarding 第二次仍被真实冷却推迟。** pm42 第二次 guest 失联后保留串口/QEMU/SSH 证据并再次硬重启；新 boot `7a26290a…`、r105 Core running、revoked110、busy_poll0、locks=[]、无旧 `/tmp` session，LAN 192.168.77.2 恢复。新建并确认 active 的 LAN `272cb32a-482d-425a-a315-01268aafc393`、WAN `8d25642c-0bfd-406a-88b4-c23bd05084b1`，双端签名 poll 正常。autonomy driver 获有效 grant 后 task rev177 `waiting_budget`，`autonomy-experiment-failure-cooldown` retryAfterSeconds3777，无 session/lock；最终 revoked630、locks=[]、维护窗03:00–05:00恢复。未清空/改写冷却，无 forwarding A/B。证据 `m4/r105-forward-attempt2/`、`m9/pm42-second-unresponsive/`、`m9/r105-pm42-second-recovery-readback.txt`。
- **r105 真实 UDP 流量活动负载 PASS_SCOPED。** 新容器 `pm-r105d-traffic-router/peer` 上4阶段35秒、4/8 Mbps、合计140.03s/105,023,440B，0 UDP loss；Core PID2190不变、峰值RSS5552KiB、平均CPU0.121%、0 restart、0逻辑持久写/history增长、Observe/persistence delta0/0、Runtime 2/2成功且 failure/timeout/malformed/nonzero增量0、locks=[]。不是12h soak、物理WAN或物理闪存耐久。证据 `m9/traffic-load-r105d/summary.json`。
- **r105 Rill 矩阵 PASS（严格 scope）。** 新容器 `pm-r105d-rill-matrix`：cold `obs-59790100`、warm `obs-59791610` 均真实 Observe/NO_OP；read-only recommendations/diagnostics 不新增 Observe；binary missing/nonexec/default-absent fail-closed，恢复 compatible；真实 Runtime IPC + synthetic decide/injected0.01 reward 的 duplicate feedback accepted→duplicateFeedback、generation不增。合成 outcome 不是自然 A/B、learned drift 或 Core sent-unknown recovery。证据 `m6/rill-matrix-r105d/summary.json`。
- **r105 forwarding attempt3 到达 candidate，但仍非正向。** 冷却结束、有效 grant 后 task rev182 `waiting_endpoint`，真实 Rill decision `obs-360691110`、session `bench-1543aeda-360727220`、`network.backlog` LAN→WAN；control lease issued，candidate 实际1000→2000并生成 tx `tx-1543aeda-360856250-10`。随后 candidate-gap watchdog 在无 LAN candidate lease 20s 后报 `paired-lan-endpoint-disconnected`，session failed、validated=false；Core rollback `restored`、tx rolled_back、readBack/rollbackReadBack=pass、live backlog1000、locks=[]、revoked632。pm42/agent 事后仍 alive、LAN可ping，故不是再次 guest crash；不能把 candidate apply 或 rollback 当作 control→candidate→validated evidence 正向。证据 `m4/r105-forward-attempt3/`。
- **r106 WIP：M3 依赖 preflight 与 M7 可访问性修复。** 新候选基于 `bfbb10e2…`，Core/AIO `1.1.2-r106`、split LuCI `1.1.2-r50`、endpoint仍r12。最终 dirty canonical fingerprint `a93ba0d63f4ff4325ec72cb6a04dc509154a741ccd43ff5fc068924684128c02`（仅源码/产品/测试；证据与 plans 排除）。Core payload `205927deeac32e9eab08b0d14e171a0b86b77b538c17af8983966fbc5b679a86`。387/387 host tests OK、84 syntax、contracts、release/version、declaration、render、diff PASS。
- **r106 真实 IPK/APK 依赖安装闭环 PASS。** 本地 SDK clean rebuild 的 AIO IPK SHA `47165072…`、APK `c0389ebb…`，payload 与当前源码一致；全新24.10/25.12 rootfs 正常安装 Runtime r8/Manager r6/AIO rc0。授权仅 `dependency_install` 后，真实 RPC 完成 disk/trust checks→native solver simulate/noaction→真实 signed `ethtool` install→package+command read-back，exit0、preflightExit0、locks=[]、最终 revoke。IPK trust repos7/key1，APK repos8/key1。另在 r106c IPK 容器注释 `/etc/opkg.conf` 的 `check_signature` 后，真实 RPC 返回 `dependency-feed-trust-unavailable`，未启动 solver/install，包列表 cmp0、locks=[]，恢复配置。低磁盘仅由真实 ucode + mocked df 覆盖1MiB threshold，容器不允许 mount tmpfs，未声称真实 ENOSPC RPC。
- **r106 修复的实测缺陷与无效前置轮次。** 初版 `opkg status <unknown>` rc0/空输出导致 `package_installed` 假阳性；已改为精确 `Package:` + `Status: install … installed` stanza，并在 already-present command 缺失时返回 read-back incomplete。`/etc/opkg.conf` 最初未纳入 trust scan，已与 `/etc/opkg/*.conf` 一起读取。真实 ucode helper 12/12 PASS（APK+IPK），覆盖 solver missing/conflict/removal/upgrade/downgrade/lock、disk、opkg status 与实际 rootfs trust。SDK 曾因时间戳复用旧 build stamp，同 release 包字节不变且 opkg 拒绝同版升级；该 stale-core RPC、以及两次登录失败导致 axe 实际扫描登录页的结果均保留并明确不计 PASS，最终结果来自 clean rebuild + 新容器 + 强制 PM 可见。
- **r106 真实包浏览器 PASS_SCOPED。** .223 新 `pm-r106-ui-final` 正常安装最终 IPK，Chromium 登录后 Overview/Optimize/History/Settings 四路由均确认 `.pm-page/.cbi-map` 可见；axe WCAG2A/AA（含21）0 violations，post-login console errors=[]、failed ubus HTTP responses=[]，30个 Tab stops 记录。7个 PM flags 均有 aria-label；PM brand 与 generic footer 改为 active-theme `color:inherit`。Settings 6→7、保存、reload7、恢复6成功，postLoginErrors=[]、responses=[]。每路由仍有1个 axe incomplete，且未做读屏/人工逐图/完整 Plan 旅程，不能宣称人工可访问性全签。证据 `r106wip-2026-12-16/ui/`。
- **r106 原生冲突输出与解析器 PASS（scoped）。** 在已安装 ethtool 的 r106 IPK/APK 环境分别运行原生 `--noaction`/`--simulate ethtool-full`：IPK 文件冲突 rc255，APK 却以 rc0 计划 `Purging ethtool`→安装 ethtool-full。两段真实输出嵌入生产 `dependency_preflight_plan_safe` 的真实 ucode harness，分别返回 `dependency-preflight-failed/solver-nonzero` 与 `dependency-unsafe-package-plan/Purging`，加原12项 helper 回归全过。证据 `r106wip-2026-12-16/dependency-preflight/conflict-native/`。`ethtool-full` 不在自动安装 allowlist，因此没有伪称通过公开 RPC 请求该包的冲突负例；也未实际执行 APK 替换。
- **r106 隔离真实 forwarding 拓扑已建立，首次配对脚本失败已保留。** .223 上新建 `pm-r106-fwd-router/lan/wan` 三个一次性 OpenWrt 25.12 容器，专用 veth：LAN192.168.196.0/24、WAN192.168.197.0/24，router `lan1`/`wan1` 由 netifd 管理，默认路由经 WAN，LAN→WAN ping 成功且 TTL63；Core `205927de…` 与 r106 源码一致、Runtime r8 compatible，topology `route-v4:411db80a`/`wan1`/resolved。容器 sysfs 无 stable device target，故 netdev/coalescing/backlog/budget 不可用；`fastpath.software_flow_offload` 与 `cpu.governor` 是真实 endpoint-ready forwarding provider。首次 driver 因 LAN helper 尚未复制而在 enrollment 前失败，grant 已 revoke、locks=[]，证据 `m4-forward-container/attempt1-helper-missing/`；随后双端 helper SHA `ad0a6a5a…` 校验一致并重试。该拓扑不是物理 NIC/硬件转发，也尚未取得 validated A/B。
- **r107 endpoint 依赖缺陷已修复并验证。** 隔离 forwarding 拓扑中真实 r12 Companion 在最小25.12 rootfs 因缺少 Python `logging`，于 `import concurrent.futures` 时失败，三个本地 session 均 stopped/validated=false；这不是有效 A/B。r107/r13 在 Makefile 与 exact APK verifier 增加 `python3-logging`，全新 rootfs 正常安装 r13 时自动拉取该依赖，`import concurrent.futures,logging` PASS，正常 `apk del` rc0。r107 AIO `5c40b6ce…`、r13 `1e42c2ec…`；完整 host 387/387 OK。证据 `r107wip-2026-12-16/`。r106 的浏览器/依赖证据对 r107 仅历史。
- **r108 修复真实 telemetry 采样除法缺陷。** r107 隔离路由器在 all-day window、有效 grant、唯一 active LAN/WAN pair 下反复 `autonomy-experiment-traffic-unavailable`。保存的 baseline 与失败 trace 显示 `interval=null`/`interfaces=[]`，但 path mapping 存在且 previous boot/gen 相同。真实 ucode 证明 `240/1000=0`、`240/1000.0=0.24`：亚秒窗口被整数除法截断为0，随后 null interval 覆盖可用 baseline。新增 `tests/telemetry_snapshot_runtime.uc.frag` 直接运行生产函数：修复前 same-instant 与240ms positive elapsed 均 FAIL；修复后5/5 PASS（首样本 unavailable、10s WAN delta、重复样本保留且不双计、0.24s idle available），并接入 CI production-ucode step。Core/AIO r108、split r52、endpoint r13；Core payload `5e64c3c55d73d3f41ef032f67f2e8f688bc96d27dc44cd9ffce1e7345cad388c`，canonical fingerprint `868cc47eeb5b40f33df08259329f5becca991d2353f73a42d764b0486c2a1842`。一次性设备插桩只改 `/usr/sbin` 临时副本，已恢复 SHA `205927de…` 的 r107 原文件并撤销 grant/locks；插桩自身一次越界引用导致 worker error，已明确保留为 harness 错误，不计产品结论。r108 尚需正式包实装与自治 forwarding 验证。
- **r108 真实自治 LAN→WAN control→candidate→rollback→validated evidence 首次 PASS（非 Plan 晋升）。** 全新/隔离 Docker veth LAN192.168.196.2→router lan1/wan1→WAN192.168.197.2，真实 signed LAN/WAN agents、唯一 active pair、r108 正常 APK 包与 Core `5e64c3c5…`。session `bench-e50643dc-419098570`、tx `tx-e50643dc-419114980-2`、decision `obs-419097940`，`fastpath.software_flow_offload`、autonomy/userInitiated=false、route `route-v4:411db80a`；state completed、validated=true、changedSystemState=true、rolledBack=true、oneVariable=true、health pass，tx readBack=pass、rollbackReadBack=pass、state rolled_back，最终 SFO 未设置、revoked、locks=[]。control/candidate 各10,064,025/10,064,703 bit/s，balanced reward −0.0168957，P95 latency 退化，仅1/4 repeated evidence，因此 `verified-plan-more-evidence-required`，未生成 Plan、未 promotion、未自然正式策略闭环。证据 `r108wip-2026-12-16/m4-forward-container/attempt2-sfo-validated/`（含 session/tx/driver/evidence hashes）。第一次 `cpu.governor` 在 control 后因容器 cpufreq read-only `sysctl-open-failed`，rollback already-at-snapshot/readBack pass，不能记 A/B；其 apply-failure guard 已阻止重复选择，证据 `attempt1-cpu-governor/`。随后一次真实 Rill decision 为 NO_OP，未创建 session，不计数为 validated attempt，证据 `m5-repeated-evidence/noop-attempt2/`。
- **r108 全新24.10 IPK 实装 PASS。** 初次未提供 Runtime/Manager 的依赖拒绝完整保留；补 canonical Runtime1.5.6-r8 SHA `b23b182e…`、Manager1.0.0-r6 SHA `d101b22a…` 后正常 `opkg install` rc0，无 force/no-scripts。readback AIO1.1.2-r108、Core `5e64c3c5…`、Runtime compatible、init enabled、not-granted、locks=[]。AIO IPK SHA `63c47d5e…`、APK `b805c41f…`，两者 Core/UI/CSS payload 均与当前源码 byte-match；host 387/387、static gates PASS。证据 `r108wip-2026-12-16/{packages,b04-ipk-fresh}`。
- **r108 真实转发 UDP 活动负载 PASS_SCOPED。** 流量从 `pm-r106-fwd-lan` 经 r108 router 到 `pm-r106-fwd-wan`，4阶段35秒、4/8 Mbps、合计140.0195s/105,017,648B、0 UDP loss；同一 Core PID149262、RSS峰值4,716KiB、20个相邻采样平均CPU3.928% of one core（单点8.514%未隐藏；driver全程3.869%），PM逻辑持久写75→75、history bytes不变、Observe/Outcome/expected persistence delta0、Runtime调用31→35且全成功，failure/timeout/malformed/nonzero delta0、locks全空、无 intervention。持久目录仅 `rill/runtime-state.lock` holder metadata 改变，tmpfs telemetry 改变；未测物理闪存/写放大。首次汇总因分析器误把 ISO 时间相减得到 null 而 FAIL，修正为 monotonic+ticks 后 PASS_SCOPED，原始数据未改，见 `m9-traffic-forward/{summary.json,analysis-corrections.json}`。不是12h soak、物理WAN/NIC或稳定晋升证据。
- **r108 完整 authorization/dependency 真实 ucode PASS。** 支持的 `scripts/authorization_runtime_test.py` 挂载当前 contracts 并在25.12 rootfs 运行，omit 仅缺失的 rtnl import；52 PASS、`AUTHORIZATION_RUNTIME_EVIDENCE revision16 verdictPASS`，见 `r108wip-2026-12-16/authorization-runtime.json`。报告内 runner worktree hash 含未跟踪证据，不作为 canonical；canonical 仍 `868cc47e…`。
- **r108 Plan 故障矩阵 PASS（合成边界）。** 用当前 r108 Core 库前缀和保留的 r95/r105 case driver 重建真实 ucode harness，14/14 cases、51/51 assertions PASS，覆盖 CAS/digest/expiry/auth、idempotency、evidence-group、control/apply、status、boot/context/external-provider/health/lease/transaction-lost/rollback-failure、restore owner/boot。结果 `r108wip-2026-12-16/m5-plan-fault-runtime/summary.json`。首次两次执行因 driver 截取边界不完整及结果目录理解错误产生 COLLECTION_ERROR，完整保留且不计产品失败；最终从实际 `case-result.json` 汇总。A/B evidence/provider 仍为合成，不冒充自然 Plan、真实 sysctl、设备重启或 monitor 正向。
- **r108 真实包浏览器与设置 PASS_SCOPED。** 新 `pm-r108-ui-final` 正常安装 r108 IPK，Chromium 登录后 Overview/Optimize/History/Settings 四路由 `.pm-page/.cbi-map` 可见；axe WCAG2A/AA含21均0 violations、post-login console errors=[]、failed ubus responses=[]、30 Tab stops。每路由仍1个 axe incomplete，未做读屏/人工逐图。Advanced `autonomy_max_experiments_per_path_day` 6→7保存、reload7、恢复6，postLoginErrors=[]、responses=[]；footer/Core 分别 `1.1.2-r108`/`5e64c3c5…`。证据 `r108wip-2026-12-16/ui/`。
- **r108 IPK remove/reinstall + SIGKILL PASS_SCOPED。** 正常 remove/reinstall rc0，UCI byte cmp0、sentinel SHA preserved、Runtime r8/Manager r6 preserved、Core running/no locks。全新容器原本无 history，故只验证空 baseline；首次 history `head -c` 比较因空文件长度差异的 harness FAIL 已保留，不声称非空 history 迁移。真实 Core PID4461→SIGKILL→5072，procd 恢复 running、same boot、Rill compatible、not-granted、locks=[]。证据 `r108wip-2026-12-16/b04-lifecycle/`。
- **r108 撤权与负向 RPC。** 两次手动 paired session 均在 awaiting_control 时 revoke，Core `cancelled`、`rollback=restored`、`no-candidate-mutation`、locks=[]；这不是 candidate_applied 后撤销。paired transport 源码和实测均只接受 autonomy/task/decision 绑定，manual session 无法获得 paired lease，故 candidate-phase revoke 必须留给真实自治 session。非法 scope、Smart Approval policy apply、过短 autopilot、未知 benchmark action、path semantics mismatch、非法 requestId 全部拒绝，authorization revision不变且无锁；证据 `m4-cancel-revoke/`、`m1-negative-rpc.json`。精确 SFO autopilot grant（单 action/target + experiment/network/policy scopes）首次返回真实 NO_OP，未启动 session，随后主动 revoke、locks=[]；不证明 autopilot 全程或自动 Plan apply。
- **r108 12h soak 已启动。** `pm-r108-soak-final` 于2026-12-16T12:30:08Z正常安装 r108 APK/Runtime r8/Manager r6 后启动43200s/60s、未授权，Core `5e64c3c5…`；预计2026-12-17T00:30Z，未完成前不得记 PASS，不得升级/重启/授权/故障注入。
- **r108/r14 已形成提交 `dd23aff0…` 并推送现有验证分支（用户明确授权）。** 该 SHA clean fingerprint `e3b0c442…`；CI 3 jobs success、LuCI 包构建 success、Build OpenWrt 12/12 targets success、Real LuCI UI en/zh_cn success。r108 x86 本地包及此前实测仍绑定 Core `5e64c3c5…`；dd23aff0 的官方 artifact 收集、负例与最终聚合尚待完成，不能用 r105 聚合替代。
- **历史 soak 收尾。** r105 `pm-r105-soak-final` final.json：PASS、43248s、717 samples、0 restart、RSS 6172KiB、mean CPU0.074%、persistent writes0、Runtime1464/1464成功、failure/timeout/malformed/nonzero=0；属于 bfbb10e2/r105 历史。r104 final：PASS、43250s、commit `8a4d354…`，只属 r104。报告已分别复制到 r105/r104 证据目录。
- **r15 修复真实自治 loopback worker stdout 管道死锁。** r14 在干净容器连续出现 `endpoint-measurement-timeout-or-stop`，仅 awaiting_control、无 tx；RPC 每次约0.02s，faulthandler 显示 Companion 已完成测量却卡在 `emit()`。根因是 worker 用 stdout=PIPE 但直到 client 退出后才 communicate，完整 iperf evidence >64KiB 后填满管道。新增300KiB真实子进程回归：旧代码在10s预算复现同一 timeout（`m4-cancel-revoke/worker-debug-clean3/regression-red3.log`），文件排空后16/16 PASS；r15 host 388/388 OK。r15 APK SHA `672a482c…`（本地首次构建），正常 r14→r15 upgrade rc0。首次 CI 在 Linux 因测试把300KiB嵌入 `-c` 参数报 E2BIG，已改为临时文件并提交 `7e15ecb9…`；该失败是测试驱动问题，原失败 artifact 保留。
- **r15 candidate_applied 后撤权 PASS_SCOPED。** 全新 `pm-r108-revoke-r15`、真实自治 decision `obs-122987490`、session `bench-00e553ac-122988650`、tx `tx-00e553ac-123000860-1`；control 后候选 rmem `7500000→15000000`，watcher 在 candidate_applied 检测并 revoke，rc0、初次 stop-pending。最终 session stopped/result rollback=restored，tx rolled_back、readBack=pass、rollbackReadBack=pass，rmem 恢复7500000，worker=[]、revoked revision2、locks=[]。这是 loopback + ubus 撤权，不是 LAN→WAN 或浏览器点击。摘要 `r108wip-2026-12-16/m4-cancel-revoke/r15-candidate-phase/summary.json`。
- **r15 Smart Autopilot 仅完成一轮真实 A/B，随后 NO_OP。** 精确授权 network.buffers + sysctl:net.core.rmem_max + temporary_experiments/policy_auto_apply；session `bench-00e553ac-125095850` 自动 completed/validated、reward +0.02398、c0/c1=10064340.886/10064486.792、P95 0.048→0.040、tx readback/rollback pass；Core 要求更多连续证据。后续三次正常 refresh 均真实 NO_OP，未创建会话或 Plan，不能声称 autopilot approve/apply/monitor/restore 全程。证据 `m7-autopilot/r15/`。
- **network.buffers 高 BDP 预声明组被 Core 拒绝。** 固定 lo HTB20mbit+netem400ms，BDP约1.25MB；4轮均真实 completed/validated/rollback pass。reward 依次 +1.25395、+0.03649、−0.00332、−0.35103；Core `verified-plan-create` 返回 `verified-plan-repeated-evidence-gates-failed`，后3轮 mean −0.10595、median −0.00332、medianThroughputImproved=false、noSevereThroughputRegression=false、eachReward=false、stable=false；P95与rollback pass。qdisc dropped0，最终 rmem212992、locks=[]。此前低BDP组与20ms探索均未改标为本组。证据 `m5-buffers-bdp400-group/`。
- **r108/r15 当前包真实 QEMU sysupgrade PASS_SCOPED。** 从保留的 r95 克隆盘再复制独立磁盘，在 .223 端口12253启动，不触碰 pm32/pm42 原盘。先正常升级 r108 AIO/r15 endpoint/Manager r6，UCI `477160e9…`、143行历史；使用官方 SHA `f8538784…` 的25.12.6 x86 ext4 镜像两次真实 sysupgrade。最终 boot `2a406acb…→08f29ec6…`，9项 gate PASS：boot-changed、persistent root、config、policy、Rill root、Core running after normal reinstall、no stale locks/pending、firmware transaction proof。手装 PM/Rill 包不会自动保留，每次升级后均以正常 `apk add --allow-untrusted` 重装 r108/r15/Runtime r8/Manager r6；不证明 owut/自动包保留、跨版本、物理设备或在途 Plan lease。第一次因 Runtime 文件名笔误导致重装 rc4、verify 的 core/firmware 两项 FAIL；第二次曾因 /tmp 镜像未重传被 image check 拒绝，均完整保留，未改判 PASS。证据 `b04-sysupgrade-{run,first-readback,post-reinstall*,second-*,verify,final.json,summary.json}`。
- **r15 同 SHA 官方构建与证据链 PASS。** 最终测试修正提交 `7e15ecb9482a8a1fe17189e1781bfc065e27a1ff`（clean fingerprint `e3b0c442…`）。CI run `49831993808/1` 全 success（static、Rill runtime、Core integration）；Build OpenWrt `49831993768/1` 12/12 success；LuCI 包构建 `49838627206/1` success；手动 Real LuCI UI `49838616532/1` en/zh_cn success。12 PM ZIP 完整 CRC/SHA256SUMS/API digest 全过，50 package hashes、12/12 evidence reports、matrix 12 targets PASS；12/12 负例拒绝，dirty-candidate rc0 且 releaseEligible=false/candidateOnly=true。Rill+build full aggregate PASS、missingEvidence=[]、errors=[]，见 `b05/`、`b03/`、`ci-final/`。大型 evidence ZIP 仅 Range 提取两报告，不声称整包 SHA/CRC。
- **r15 双语真实浏览器矩阵 PASS（自动）。** 六报告共5976/5976：每语言 visual2460、breakpoint36、benchmark-result492；SHA 全为 `7e15ecb9…`、badRows=0、errors=0、browserErrors=0。benchmark-result 是视觉 fixture，不是真实 Plan 生命周期；未做人工逐图/读屏，截图本体留在 CI artifact。证据 `m7-ci/summary.json` 与六份 report。
- **当前 r108 ARM 便携运行 PASS。** 官方同 SHA arm64 25.12 armsr 与 armv7 24.10 ipq40xx AIO 从 r105 正常升级到 r108，Core `5e64c3c5…`、Runtime r8/Manager r6、running、locks=[]。仍是 QEMU 用户态/rootfs，不是实机；证据 `b04-arm-current/`。
- **真实根盘低空间 preflight PASS。** 一次性 QEMU VM 的 ext4 `/` 写入30MB后 available=12968KiB，`nstat` 请求在 solver/install 前返回 `dependency-insufficient-disk-space`、required=16384KiB、phase=preflight、locks=[]；清理后恢复43688KiB并 revoke。不是实际 ENOSPC 写失败；`/tmp` tmpfs 填充与 already-present iperf3 两次无效前置均保留。证据 `m3-disk-full-vm/summary.json`。
- **自然 Plan 正向仍 BLOCKED。** 多组有机制依据的 buffers/tcp.cc 实验均未稳定通过。4Mbit/s/400ms/rmem64k 一组后3轮 reward +0.110/+0.133/+0.116且吞吐/P95/回滚通过，但每轮后撤权导致 `authorization-changed-before-plan-creation`；保留同一 grant 的后续组、20s 组、20Mbit/s/400ms 组、tcp.cc 丢包组均未重现稳定合格证据，Core 拒绝创建。P4 首次失败后驱动未清理导致后续 lock conflict，已安全 stop、恢复 rmem、locks=[]，不计 A/B。没有自然 Plan approve/apply/monitor/restore，也没有 autopilot 全程；合成 Plan fault matrix 不能替代。详见 `m5-natural-plan-blocked-summary.json`。
- **原生 x86 补充实验受 /proc/sys 限制。** .223 原生 Docker 可正常安装 r108/r15 并设置 tc，但 `/proc/sys/net/core/rmem_max` read-only；未改宿主参数，未把该环境结果拼入 Mac 组。证据 `m5-native-environment-limit.txt`。
- **证据契约修复提交 `68225701…`。** 独立 sysupgrade evaluator 暴露 schema 仍要求旧 `exactAdapterAfterUpgrade`，而 evaluator 要求 `exactRuntimeAfterUpgrade`；同时 controller schema 只允许 `tools/stable-testbed/`，与实际执行的 `scripts/openwrt-sysupgrade-gate.sh` 不符。已改 schema/evaluator，新增 schema/evaluator drift 回归，host 389/389 PASS。sysupgrade envelope 使用官方 `016d9658…` AIO、完整 payload/build metadata，独立 `validate_external_evidence.py` RC0、9/9 subchecks true。新 SHA CI `49863174651` success；12目标 run `49863174747`、UI `49865782349`、LuCI包构建 `49865791687`（success）为最终对账来源。产品 Core/AIO payload 未因该提交改变，但旧 `7e15ecb9` 报告不得直接改标新 SHA。
- **r108 Rill 矩阵 6/6 PASS_SCOPED。** 新容器 `pm-r108-rill-matrix-attempt2`：provisioning、cold/warm Observe/NO_OP、只读不新增 Observe、binary missing/nonexecutable/default-absent fail-closed 与恢复、真实 Runtime IPC 重复 feedback 均通过；首次 provisioning 仍断言 r105 的驱动错误与 duplicate harness 的 decisionId/state-dir 初始化错误完整保留。重复 feedback 首次 accepted=true、第二次 duplicateFeedback、generation 2→2；合成 outcome 不是自然 A/B。证据 `m6-rill-matrix/summary.json`、`duplicate-standalone.json`。
- **非空历史卸载/重装 PASS（前缀保留）。** 从 sysupgrade VM 取145行历史 `550beaef…` 种入 `pm-r108-ipk-fresh`；endpoint 依赖 AIO，首次直接 remove AIO 被 opkg rc255 正确拒绝，未用 force。先正常 remove endpoint rc0，再 remove AIO rc0、同时 reinstall AIO r108/endpoint r15 rc0。UCI `5cd7a318…` 与 sentinel 保留；历史变为146行，原始145行逐字节相同，新增仅 ownership.cleanup，不能声称整文件 hash 不变；locks=[]。证据 `b04-lifecycle-nonempty/summary.json`。
- **真实设备增量升级。** pm42 正常 APK r105→官方 r108 + endpoint r12→r15 rc0，Core `5e64c3c5…`、worker `5912eedc…`、UCI goal=latency/03:00–05:00 保留、revoked、locks=[]。pm33 正常 IPK r105→官方 r108 成功，Core/UCI `7b2fbe3e…`/20行历史 `23fb8d1e…` 不变、revoked、locks=[]；可选 endpoint r15 因缺少 iperf3/iputils-ping 源索引未安装，未 force，不计 endpoint 成功。
- **r108 pm42 busy_poll 四轮仍拒绝。** 同一 grant 保留到 create，4轮 completed/validated/rolledBack；reward +0.30133/+0.10863/−0.09081/+0.01091，后3 mean0.00958、median0.01091、variance0.00663；medianThroughputImproved/noSevere/P95/rollback=true，但 eachReward=false、stable=false，Core 拒绝。随后 revoke、locks=[]。证据 `m5-pm42-busypoll-r108-group1.json`。BBR 在独立 VM 的20mbit/20ms/1%探索 reward −0.00584，未继续。
- **KVM 替代环境不可用。** .223 `/dev/kvm` 可读写，但一次性 QEMU `-cpu host` 与 `-cpu max` 均在 `clk: Disabling unused clocks` 后停止，SSH banner 超时；实例已终止，串口保存为 `m5-kvm-*-hang.log`，未影响 pm32/pm42。Windows .87 SSH 可用但无 Docker CLI，未作为替代。
- **`68225701…` 最终同 SHA CI/构建/视觉证据链 PASS（自动部分）。** CI `49863174651/1`、Build OpenWrt `49863174747/1`、LuCI 包构建 `49865791687`、Real LuCI UI `49865782349/1` 全 success。12 PM ZIP 完整 CRC/SHA256SUMS/API digest、50 package hashes、12/12 evidence reports；matrix 12/12 PASS、`releaseEligible=true/candidateOnly=false`。12/12 负例拒绝，dirty-candidate rc0 且 `releaseEligible=false/candidateOnly=true`。Rill+build full aggregate PASS、`missingEvidence=[]/errors=[]`，五必需报告均为 `68225701…` 与 clean fingerprint `e3b0c442…`。双语六报告 5976/5976、badRows=0/errors=0/browserErrors=0，SHA 全 `68225701…`；benchmark-result 仍为 fixture，不是自然 Plan lifecycle。证据 `r108wip-2026-12-16/b05-final/`、`ci-final-682/`、`m7-ci-682/`。大型 evidence ZIP 仅 Range 提取两报告，不声称整包 SHA/CRC。
- **`68225701…` 主机与静态复核 PASS。** 389/389 unittest OK；release consistency、5 recipe version rule、contracts（5 profiles/16 schema examples/30 ubus methods/zh_Hans）、declaration order、render smoke、host syntax 84 checks、`git diff --check` 全 PASS。证据 `final-static-682/`。
- **历史 soak 归档。** r105 `43248s/717 samples` PASS、Core 0 restart、RSS6172KiB、mean CPU0.074%、persistent writes0、Runtime1464/1464成功；r104 `43250s/717 samples` PASS。分别只绑定 `bfbb10e2…` 与 `8a4d354a…`，已复制到对应历史证据目录，不作为 `68225701…` 当前 soak。
- **r108 pm32 正常升级与 busy_poll 四轮拒绝。** pm32 从 r105 正常 APK 升级到官方同 SHA r108 AIO `016d9658…` 与 endpoint r15 `672a482c…`，INSTALL_RC=0、Core `5e64c3c5…`、goal=latency/03:00–05:00 保留、revoked、locks=[]；升级后首次状态请求处于 procd 启动窗口，随后 running。四轮均 completed/validated/rolledBack，reward +0.06237/−0.04092/−0.01955/−0.02839；`verified_plan_create` 返回 `verified-plan-evidence-attempt-invalid`，P95 gate=false（首轮 +15.3%、第三轮 +11.0%），未生成 Plan。最终 revoked、locks=[]。证据 `b04-pm32-r108-final-upgrade.log`、`m5-pm32-busypoll-r108-group1.json`。
- **新增 buffers 预声明组仍无自然 Plan。** 50mbit/50ms/20s/goal=throughput 四轮真实 completed/validated/rollback pass，reward −0.00331/−0.00282/−0.00244/−0.00020；create 因第四轮 P95 +21.2% 返回 attempt-invalid，未生成 Plan。证据 `m5-buffers-bdp50-20s-group1/`。停止继续在无接收窗口瓶颈证据的 loopback 上堆轮次。
- **真实浏览器授权旅程 PASS_SCOPED。** `pm-r108-ui-final` 正式 r108 IPK + Chromium：一键 Smart Approval→active、pause→paused、resume→active，两个新登录上下文均看到同一 grant revision5/task revision6 与 revoke 控件，UI revoke→revoked；最终 locks=[]。全程 pageErrors 含登录页阶段的 `uci/get Access denied`；本驱动未按登录前后分段，不能直接记为登录后缺陷，此前 settings 驱动的 postLoginErrors=[]，后续需分段核实。首轮因 harness 多传 shell 引号导致 RPC 解析失败而误判，实际 grant 已生效；修正参数并撤销残留后重跑，首轮完整保留。证据 `ui/r108-auth-journey/`。
- **LAN→WAN 早期失败轮次（非 PASS）。** pair revoke RPC 仅接受 `{pairId}`，旧 pair 已全部正常撤销。随后多次尝试分别遇到：Rill throttled→NO_OP；Smart Approval 选择本地 `network.buffers` 且容器 `/proc/sys` read-only；旧 active pairs 导致 `multiple-lan-client-pairs-require-revocation`；清理后 `cpu.governor` cpufreq read-only apply-failed。均无 candidate_applied、无锁残留；这些轮次不计入 candidate-phase PASS。后续成功见下方独立条目。证据 `m4-cancel-revoke/lan-wan-candidate-phase/`。
- **B04 split→AIO 口径澄清。** 合同 §13.2 要求“旧 split/preview 冲突与受控迁移”，r105 已有 IPK/APK 直接替换被冲突拒绝、正常 remove split→install AIO、UCI/历史保留的 PASS_CONTROLLED_MIGRATION；并未要求一条命令自动替换。当前不为此引入新的包元数据或改变已验证产品身份。APK prerm 上游不阻止 purge 的限制仍单列，不能记 fail-closed PASS。
- **LAN→WAN candidate_applied 后撤权 PASS_SCOPED。** 新干净持久上下文、唯一 signed LAN/WAN pair、精确 SFO autopilot 候选集，真实 decision `obs-444627280`、session `bench-e50643dc-444627890`、tx `tx-e50643dc-444642090-1`；在 `candidate_applied` 后由驱动经 ubus revoke。最终 session cancelled/result rollback=restored，tx rolled_back、readBack=pass、rollbackReadBack=pass，SFO 读回 unset，pairs revoked、workers 停止、locks=[]，未使用 benchmark_stop。是 isolated Docker veth + ubus，不是物理 WAN 或浏览器点击，也未创建 Plan。初次汇总在最终 pair revoke 前取 pairs 快照导致 allPairsRevoked=false，已保留失败汇总并以后续原始 RPC 修正，未改测量。证据 `m4-cancel-revoke/lan-wan-candidate-phase/attempt5-sfo-pass/`。
- **WAN endpoint candidate-phase 失联恢复 PASS_SCOPED。** 同一真实 forwarding 路径，session `bench-e50643dc-447003770`、decision `obs-447002900`、tx `tx-e50643dc-447018480-2`；`candidate_applied` 后 SIGKILL WAN agent，Core 约46s 后自行判定 `paired-wan-endpoint-disconnected`、session failed、rollback=restored，tx rolled_back、两项 readBack pass、locks=[]；未手动 stop，最终清理时才 revoke。不是网线/断电/LAN 断连。证据 `m4-endpoint-faults/wan-disconnect-candidate/`。
- **arm64 HVF 完整内核运行与崩溃恢复 PASS_SCOPED。** Apple Silicon HVF 启动官方25.12.6 armsr ext4（kernel SHA `2b9ce48d…`），正常安装同 SHA arm64 r108 AIO `3c65ed83…`、endpoint r15、Runtime r8/Manager r6，Core `5e64c3c5…`、Rill compatible。真实 `network.buffers` candidate applied（rmem212992→4194304）后 SIGKILL Core，PID2125→9457、same boot，tx `tx-827f2ca7-716360-6` rolled_back/readBack/rollbackReadBack pass，session `core-restart-orphaned-benchmark` 终止，rmem212992、revoked、locks=[]。Rill chmod000 后 not-provisioned，恢复后 available/compatible。全局并发第二 action 被 `benchmark-domain-lock-conflict` 拒绝且未建 session，正常 stop 后 values restored/locks=[]。首次取 PID 用 `pidof` 不匹配导致驱动未发 kill，另两次 harness 参数错误均保留，不计产品失败。证据 `b04-arm64-hvf/`、`m9-arm64-hvf-sigkill/`、`m6-arm64-rill-outage-recovery.log`、`m4-arm64-concurrency/`。
- **arm64 拓扑与外部源限制。** VM 只有 BusyBox `ip`、未安装 `ip-full`，paths 明确 `routeResolved=false/routeCapability=ip-json-unsupported`，故仅作 loopback/崩溃证据，不声称 forwarding route identity。后续 `tc/netem/veth/BBR` 因官方 feed 部分下载失败、包不可得而未安装；未强制或改签名策略，该瓶颈方向未覆盖。
- **B01/B02/B07 当前 SHA 复核。** 真实 git archive 四 recipe 均解析1.1.2；`audit_rill_sdk_staging.py` 在 `68225701…` 重跑三种 staging 变体 PASS，Runtime1.5.6-r8/Manager1.0.0-r6 与 PM 隔离，qualification run45174192577；source gates phases0–14 PASS。版本解析缺失/空/多行/CRLF 等负例包含在389 host tests；官方12目标真实 SDK 编译另证。证据 `b01-b02-b07/`、`final-static-682/source-gates.log`。
- **组件/依赖与只读 ACL 实测。** r108 IPK 容器正常安装 `ip-full` 后 route 从 `unresolved/ip-json-unsupported` 恢复为 `route-v4:69543cab/routeResolved=true`。未授权 `dependency_prepare(nstat)` 返回 `dependency-install-authorization-required`；仅授予 dependency_install 后，Core 经签名源/磁盘/solver preflight 正常安装 `ethtool/ss/nstat/conntrack`，四项 package/command read-back 通过；`ip-full` 不在自动 allowlist，即使授权也被 `dependency-package-not-preauthorized-or-not-automatic` 拒绝。授权随后 revoked。临时 `pmviewer` 经真实 uhttpd/rpcd：4 个 read RPC 成功，5 个 write RPC（auth/task/benchmark/plan restore/dependency）全部 `-32002` 且未到 Core；账号已删除。证据 `m3-ipfull-*`、`m3-dependency-*`、`m1-j18-readonly-acl/`。
- **真实 ENOSPC 授权负例。** 1MiB tmpfs 持久目录填至 available=0 后，`authorization_grant` 返回 `authorization-persist-failed`，读回仍 revision4/revoked、locks=[]；此前仅12KiB时小 JSON 可写并成功，未计为 ENOSPC。删除测试填充文件后恢复232KiB，未删除 PM 状态。只覆盖 authorization 持久化，不覆盖事务/历史写失败或物理闪存。证据 `m3-enospc-auth/`。
- **维护窗与健康 UI。** 有可用 loopback endpoint 时，窗口03:00–05:00（当前20:xx UTC）使任务 `waiting_low_traffic`、`autonomy-experiment-outside-maintenance-window`，无 session/lock，恢复00:00–23:59并 revoke；第一次在 forwarding 容器因无 pair 而提前止步的无效前置保留。真实 r108 LuCI 选择 Health only→Start，Core `bench-e50643dc-448028440` completed、changedSystemState=false，登录后新增 pageerror/ubus error=0；登录前403/uci-get Access denied 保留。证据 `m2-window-deferral-local.json`、`m2-window-deferral-invalid-no-endpoint.json`、`ui/r108-health-journey/`。
- **SFO cpu_efficiency 单轮正向但连续组被 NO_OP 终止。** goal 改为真实支持的 cpu_efficiency 后，session `bench-e50643dc-449110320`、decision `obs-449109700` 完成 validated A/B：reward+0.08464，CPU busy0.29653→0.27336，P95改善12.95%，throughput−0.0092%，health/rollback pass。第2轮在新 pair/授权后真实 `pm.noop`、无 session/lock；按预声明停止，不反复刷新凑样本，未生成 Plan。证据 `m5-sfo-cpu-efficiency-group/`。
- **历史 soak 全部收尾（各自版本，不是 r109）。** r108 `pm-r108-soak-final` final.json：PASS、43216s、719 samples、0 restart、RSS3840KiB、meanCPU0.139%、logical persistent writes1/day、Runtime1462/1462成功、failure/timeout/malformed/nonzero=0。实际安装 AIO/Core 已补采为 `1.1.2-r108`/`5e64c3c5…`；报告的 `pmCommitSha=bfbb10e2…` 是启动参数，不能作为包版本身份。r105 PASS 43248s/717 samples、r104 PASS 43250s/717 samples 已分别归档。证据 `r108wip-2026-12-16/m9-soak-final/`、`pm2-current-bfbb10e-2026-12-15/m9/soak-r105/`、`pm2-current-8a4d354-2026-12-15/m9/soak-r104/`。
- **r109 修复与身份。** 发现 Rill completed decision 的 `outcomeTimeUnixMs` 原由 monotonic clock 写入（实测449140930），而字段语义是 Unix epoch。`rill_send(outcome)` 改为 `epoch_ms()`，新增真实 ucode 回归并接入 CI；r109 Core/AIO、split LuCI r52、endpoint r15。最终 canonical dirty fingerprint `219b63a1694adf1e1b7699921665029ba29cd77da1a93524c3c924e2dae08f29`（HEAD `68225701…`），host 390/390、contracts/release/version/render/syntax/diff PASS。
- **r109 正式本地包与安装。** 两个 SDK 均执行 clean+compile；IPK `593013075268d2fa341b51538fcff510236effc0110c671418b087566be6d16b`、APK `ac4f3d6842aa9fe75986efde31f91af9d9f916deb2e1a8310d7604d361a665e6`；Core 均为 `16de0760…`（519762B），settings.js/ui.css byte-match。全新25.12 APK与24.10 IPK正常安装、Core running、Rill r8 compatible、Manager r6、not-granted、locks=[]。IPK初次因新容器无默认路由及后续 opkg 下载失败，补隔离网桥静态地址/网关后成功；原始失败保留。证据 `r109wip-2026-12-17/{packages,b04-apk-fresh,b04-ipk-fresh}`。
- **r109 真实 outcome epoch 闭环 PASS_SCOPED。** `pm-r109-plan-lab` 精确 network.buffers Smart Autopilot 授权，真实 decision `obs-173983110`、session `bench-00e553ac-173984220` 完成受控 loopback A/B，Core→Runtime feedback 后 `runtime-state.json` 的 `completedDecisions.obs-173983110.outcomeTimeUnixMs=1797482951498`（2026-12-17T04:49:11.498Z）；最终 revoked、locks=[]。reward −0.06116，只证明时间修复与真实反馈，不是正向收益/Plan。另有4/4 ucode 回归和52项 authorization runtime PASS（revision16）。证据 `m4-rill-outcome-epoch/`、`m6-rill-outcome-time-final.log`、`authorization-runtime-runner.log`。
- **r109 生命周期/故障/依赖/ACL 增量。** IPK remove endpoint+AIO、正常 reinstall r109/r15 rc0，UCI与sentinel byte-identical、Runtime/Manager保留；Core PID4233→SIGKILL→4661，same boot、running、Rill compatible、locks=[]。APK同样正常 del/reinstall，UCI/sentinel保留；首次重装引用不存在的 `/tmp/r15-endpoint.apk` 导致 AIO 暂时缺失，修正路径后成功，失败不隐藏。1MiB tmpfs ENOSPC 下 grant 返回 `authorization-persist-failed`、状态不变/locks=[]，清理后 grant/revoke 成功。未授权 dependency prepare 拒绝；授权后真实 nstat 安装及自动 ethtool/ss/conntrack 补齐、read-back通过、撤权。真实 rpcd 只读用户4 read成功、5 write全 `-32002`，前三次账号/UCI配置失败保留。Plan fault harness 15例/52断言 PASS（合成证据/in-memory provider，不是自然Plan）。证据 `r109wip-2026-12-17/{b04-lifecycle,b04-apk-lifecycle,m3-enospc-auth,m3-dependency,m1-readonly-acl,m5-plan-fault-runtime}`。
- **r109 UI 自动增量。** r108 UI 容器正常 opkg 升级 r109；Chromium 四路由 axe WCAG2A/AA 0 violations、post-login console/ubus errors=[]、30 Tab stops；Advanced 每路径日实验上限6→7保存/reload7/恢复6，postLogin errors=[]。真实 Health only→Start 完成 `bench-e50643dc-480093480`、changedSystemState=false、revoked/locks=[]，登录后新增 pageerror/ubus error=0；登录前403/uci-get Access denied 仍保留。不是人工逐图/读屏或 Plan 审批旅程。证据 `r109wip-2026-12-17/m7-ui/`。
- **r109 自然 Plan 仍未通过。** 新固定4mbit/400ms、rmem65536→4194304、同一授权的四轮真实 loopback A/B 均 completed/validated/rollback；reward −0.01897/−0.00532/+0.02567/−0.07689，第2轮P95 `814→1275ms`（1.566）首先使 `verified_plan_create` 返回 `verified-plan-evidence-attempt-invalid`，未生成Plan；最终revoked、rmem恢复、qdisc删除、locks=[]。先前 checkpoint 误写第4轮首先失败，已由原始数据更正，原始测量未改。.223 原生 x86 即使 unconfined/SYS_ADMIN 仍不能写 rmem，宿主保持15000000，不能作为替代正向环境。证据 `m5-plan-lab/`、`m5-native-environment-limit/`。
- **r110 schema 遗漏修复与重建。** r109 首次完整 host 390 出现4个失败：`test_runtime_package_has_every_formal_schema` 发现根 `contracts/rill-ipc.schema.json` 已改而包内 `schemas/rill-ipc.schema.json` 未同步；另3个 local-validation mock 因同一 source closure 失败而连带失败。同步后4个 focused tests 143.5s 全 OK，r110 完整 **390/390 OK**、84 syntax、contracts/release/5 recipe/render/declaration/diff PASS。Core 仍 `16de0760…`，包内 schema `8a2f824f…`。r110 canonical dirty fingerprint `80fa10cbcd7b9b97ab0687c0814fd7e4a79417be758967a4dcbd11afe57792d9`（HEAD `68225701…`）。clean IPK `64128043dac23c66ca95584dd154cd1e6146c9d86e551e522607e95a726e15d8`、APK `e6df23489aee74be65c62800863b8cacaff04828b1856898fc0d8276b2fd29da`，四项 payload byte-match。证据 `r110wip-2026-12-17/`。
- **r110 包级运行增量。** r109→r110 IPK/APK 正常升级 rc0，Core/schema readback 正确、Rill compatible、locks=[]；r109 UI 容器正常 opkg 升 r110。authorization runtime 52 PASS（rev16）；Plan fault 15例/52断言 PASS（首次 monitor-health-auth-lease rc137，单例重跑4/4，killer未证实且失败保留）；真实 rpcd 4 read/5 write ACL PASS；1MiB ENOSPC 下按当前 revision 返回 `authorization-persist-failed`、状态不变，清理后 grant/revoke PASS；neutral consumer 与 Runtime/Manager 在 AIO 删除后保留，r110重装后 UCI/sentinel保留、Core running；IPK Core SIGKILL 后 procd 恢复。UI 四路由 axe 0 violations、console/ubus errors=[]、30 tabs。Runtime duplicate feedback accepted→duplicateFeedback、generation不变。证据 `r110wip-2026-12-17/{authorization-runtime,m5-plan-fault-runtime,m1-readonly-acl,m3-enospc,b04-consumer,b04-lifecycle,ui,m6-rill-matrix}`。
- **r110 sysupgrade 严格字节门禁出现一次 FAIL，正在分阶段定位。** 第一次 r110 verify：boot/policy/rill/core/locks/pending/firmware proof 8项 PASS，`config-preserved` FAIL（prepare `bd227cab…`→after `eb3c235c…`），history 149→153行。第三次在持久目录保存升级前 UCI 原文，确认重启后、重装前逐字节相同；此前第二次已观察到重装后 hash 才变化。首次 r110 image check 因 `/tmp/sysupgrade.img.gz` 已随上次重启消失而拒绝，重传后成功；EFI 镜像还需把旧 QEMU `-append root=PARTUUID=…` 改为 `root=/dev/vda2`。这些都是测试环境/驱动事实，不能把严格 config byte gate 改判 PASS；最终已查明：重启后、重装前 UCI 逐字节相同；首次差异来自操作者在 prepare 前将 `goal throughput` 改为 `balanced`，保留的 diff 只有这一行。第三轮以稳定的 `eb3c235c…` 为基线，verify **9/9 PASS_SCOPED**；首次严格字节 FAIL 仍保留，不改写成产品丢配置。
- **r110 环境限制与无效前置。** arm64 HVF 首次 scp 因 sftp-server 缺失改 stdin；随后误传 x86_64 r110 APK，被正确拒绝 `uninstallable arch: x86_64`，原 r108 未改变，不能记 arm64 正向。r110 第二次 autonomous epoch 复测停在 waiting_permission/waiting_telemetry，无新 A/B；真实 epoch 闭环仍是相同 Core 字节的 r109 `obs-173983110`/`1797482951498`，不得改标为 r110 新会话。QEMU BDP 探测第一次因 sysupgrade 竞争和 tc 缺失未启动，重装 tc/netem 后又遇第二次 sysupgrade；随后重启后包未保留，需重装后才能继续。
- **当前仍未完成。** 自然 Plan 正向与 autopilot 全程、r110 新的转发撤权/断连/活动负载/Rill完整矩阵、arm64 同源码正确架构构建与正向运行、sysupgrade 跨版本/自动包保留/在途 lease、完整故障矩阵、其余 target 实机、物理硬件/NIC/PPPoE/多WAN、人工 GUI/读屏、r110 官方同 SHA CI/12目标与最终总报告仍未关闭。Goal 不可完成。

## 33. 2026-12-17 云端 Goal 交接：起点、环境重建与剩余工作包

本节是云端接续的工作分解，不替代附件 Goal 和第15节 DoD。历史证据用于定位问题；最终验收必须绑定最终候选 commit、canonical fingerprint、真实包和实际 run/attempt。

### 33.1 云端起点与不可继承的本机状态

- 仓库：`https://github.com/hello-yunshu/luci-app-performance-manager.git`；验证分支 `verify/bfc5a272-2026-12-07`；产品基线 `63f39424a3850abe367620d04f8ddf7f906df8ba`。
- `63f39424…` 的 canonical 身份：`worktreeDirty=false`、`worktreeFingerprintSha256=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`。AIO `1.1.2-r110`、split LuCI r52、endpoint r15、Core `16de07600c0251286e295eecb8210b344e3fb019f57c0f383edc1499f0660a94`、包内 Rill IPC schema `8a2f824fa6db33f0c67ce53618c796a2b8f4f104ad3fcd0e461c9db00a22756e`。
- 本地 r110 包构建时的 dirty fingerprint `80fa10cb…` 只属于当时工作树；本地 IPK `64128043…`、APK `e6df2348…` 不代表 `63f39424` 官方 artifact。最终应优先使用该 commit 的官方 SDK 产物并重新核对 hash/payload。
- 推送后 checkpoint（2026-12-17T06:33Z）：CI `49992214121/1` success；LuCI package `49992214194/1` success；Build `49992214061/1` 与 Real UI `49992214343/1` 仍运行/排队。云端必须重新查询最终结论、attempt、artifact 和 source identity，不能把 checkpoint 写成最终 PASS。
- **云端不得假设存在本机的 `.223`、Mac、Windows、SSH 别名/隧道、GitHub 登录态、Docker 容器/网络/卷、QEMU 进程/磁盘、`/tmp` 脚本、Python venv、SDK 缓存或已下载的 Runtime 包。** 台账中的地址、容器名、PID、端口和脚本路径均是历史 provenance，不是可调用环境。先自行安装和搭建；无法重建的外部条件明确记 BLOCKED/NOT_EVALUATED。
- 交接 ZIP 不含产品源码或 Git bundle；从 GitHub 取源码。ZIP 也不包含凭据。需要 GitHub API/artifact 权限时，由云端环境自行提供已授权身份，不在启动词、文档或日志中记录 token。

### 33.2 先完成环境与同 SHA 基线（P0）

1. 在干净 Linux x86_64 环境克隆并 checkout `63f39424…`；确认 `git status` 与 `source_identity()`。把交接的三份 plans 快照覆盖到 `docs/plans/`，原始 Goal 放到仓库外或仅作输入；这些路径被 canonical source identity 排除，但不要误提交其他文件。
2. 自建 Python venv（jsonschema、pyyaml）、Node、make/C 构建工具、git/curl/jq/zstd/unzip；需要实机 rootfs 时安装 Docker/OpenWrt rootfs，需要跨架构或 sysupgrade 时安装 QEMU/binfmt，需要真实浏览器时安装 Playwright/Chromium。不要复用不存在的 `/tmp/pmvenv`。
3. 跑 baseline：`python -m unittest discover -s tests`（r110 为390/390）、`host_syntax_check.py`、`validate_contracts.py`、`check_release_consistency.py`、`check_package_version_rule.py`、`ucode_declaration_order.py`、`node scripts/luci_render_smoke.js`、`git diff --check`。保留实际版本、命令、退出码和日志；任何失败先区分环境依赖与产品回归。
4. 按 `contracts/rill-runtime.json` 获取 immutable Runtime `9ef47d6e…` 1.5.6-r8 与 Manager `14925ff1…` 1.0.0-r6 的合格包/ provenance。不要自行重编译一个未认证 Runtime 后称为 qualified；获取或验证失败时，Rill 集成与真实学习闭环记 BLOCKED，Core-only 工作继续。
5. 收集 `63f39424` 官方 CI/Rill、Build 12 targets、LuCI package、Real UI 的最终结果。下载12个 PM ZIP、metadata/verification 和必需报告，核对 run/attempt、head SHA、clean fingerprint、包 hash、架构、重复/缺失/跨 SHA 负例；只用12个 `--expected-target` 做全矩阵聚合，不与 `--expected-arch` 混用。大 evidence ZIP 若只做 Range 提取，不得声称整包 SHA/CRC。
6. 启动最终候选的 x86 IPK/APK 全新安装与升级基线、真实 Core/Rill/rpcd/LuCI readback。官方包不可得时可用干净 SDK 构建的未签名测试包，APK 仅按既有 `--allow-untrusted` 流程；禁止 `--force-overwrite`、`--force-depends`、`--no-scripts` 冒充实装。

### 33.3 首要产品阻断：自然 Plan 与 autopilot 全程（P0）

这是当前最大的未闭合功能链。r108/r109/r110 的 buffers、busy_poll、tcp.cc、SFO 等真实 A/B 多次被奖励、方差、每轮收益、吞吐或 P95 门禁拒绝；当前没有自然合格的新 Plan。r110 仅有一次 QEMU BDP 单轮探测，reward −0.0184，`verified-plan-insufficient-repeated-evidence`，不是四轮组。

云端需要：

1. 先读 `autonomy_experiment_budget`、evidence-group 和 `verified_plan_create/apply/monitor` 的真实实现及现有原始组数据，再选择有真实瓶颈和可测 offered load 的隔离环境。不要在无接收窗口/队列瓶颈证据的 loopback 上无限堆轮次，也不要用 `iperf3 -b 10M` 的客户端上限掩盖候选差异。
2. 预声明 action、target、path、goal、负载、时长、轮次、停止条件和授权范围；保留 pilot、无效前置、每一轮和所有负收益，不挑选/删除失败轮次，不改阈值、方差、P95、奖励或样本规则。
3. 自然取得当前代码要求的连续有效证据，使 Core 真正创建 Plan。随后实测 create→content digest/CAS approve（或 autopilot 自动批准）→apply→read-back→health monitor→稳定观察→用户/合法恢复→Core restore 事务与 read-back；保存 planId/revision/digest/grant/task/session/tx/decision/requestId 和最终 provider 值。
4. Smart Autopilot 必须在一次明确授权后由后台继续：发现/准备/测试/证据/Plan/自动 apply/monitor/restore，不依靠浏览器轮询、人工逐动作批准或外部脚本代替 Core 状态机。驱动可以发起和观察，不能伪造 RPC 结果或自行恢复 sysctl 来冒充 Core。
5. 在同一真实 Plan 上完成正式包 LuCI 旅程：概览理解待批准方案并一次批准，查看应用/验证/监控状态，历史展开证据/事务，必要时恢复；另一浏览器与刷新后状态一致。保存真实 RPC、DOM、截图和 console/network/ubus 错误。合成 Plan fault matrix、历史单轮 Plan、fixture benchmark-result 不能替代以上任一项。
6. 若确认是产品缺陷，做最小修复、真实 ucode/host 回归、升 r111（及受影响 split/endpoint release）、clean 重建 IPK/APK、重跑受影响门禁；任何产品源码变化都产生新 fingerprint，r110 及更早结果降级为历史。新的 push/发布操作需另行获得用户明确授权。

### 33.4 r110 遗留运行与故障覆盖（P0/P1）

- **转发撤权/断连：** 在 Rill 可产生真实 decision 且唯一 signed LAN/WAN pair 可用时，重跑 LAN→WAN `candidate_applied` 后 revoke 与 WAN agent disconnect；必须由 Core 取消/失败并回滚、read-back pass、locks=[]。r108 的同类 PASS_SCOPED 只属 r108，不能改标 r110。
- **活动资源与完整 Rill：** 在最终候选上重跑真实转发/活动负载的 CPU、RSS、逻辑持久写、history、Runtime 成功/超时/畸形/非零退出、observe/outcome 和锁；完成 cold/warm/NO_OP/outage/drift/recovery/duplicate/feedback retry/read-only no-Observe。r110 目前只有 duplicate feedback 和空闲转发基线，不能写成完整矩阵。
- **故障矩阵缺口：** 实际 worker timeout/malformed response、health regression、context drift、rollback write failure、concurrent package operations、真实 transaction/history ENOSPC、跨 boot committed Plan lease。已有 authorization ENOSPC、Plan 合成故障、SIGKILL、并发锁等只覆盖各自边界；失败原文和未知 killer 不得删除。
- **长稳：** r108 12h 已完成 PASS（43,216s/719 samples/0 restart/RSS 3,840KiB/mean CPU0.139%/1,462 Runtime 成功），r105/r104 也已完成，但都不是 r110/最终 SHA。若 `63f39424` 保持为最终产品候选，应在正常安装的隔离容器启动 r110/final 43,200s 空闲未授权 soak，并补齐活动/正式应用/稳定期资源；若产品再变，最终长稳需重新绑定。

### 33.5 包、架构、sysupgrade 与外部覆盖（P1）

- **ARM：** 先用官方12目标中的 25.12.6 armsr/armv8 **aarch64_generic APK**（或24.10 armsr IPK）在 QEMU/ARM 环境正常安装，核对 Core/schema/Rill/running/locks。x86_64 包在 arm64 被 `uninstallable arch` 正确拒绝的记录只是错误架构负例。没有 `ip-full`/tc/netem 时明确 route/拓扑和实验能力受限。
- **其余 target：** 12/12 构建只证明交叉编译和包元数据，不等于运行。x86_64、armsr/armv8、armv7 ipq40xx 之外的 target 分别记录可运行证据或 NOT_EVALUATED；物理设备需另行授权，不擅自动用户路由器。
- **split→AIO：** 合同要求“冲突与受控迁移”，r105 已有正常 remove 旧 split→install AIO、UCI/history/Runtime/Manager 保留的 PASS_CONTROLLED_MIGRATION。除非发现真实缺陷，不必为单命令自动替换引入新的 `REPLACES/PROVIDES` 元数据；直接冲突被拒不是产品失败。
- **APK prerm：** apk-tools 3.0.5 存在 pre-deinstall 失败仍继续 purge 且返回0的上游 fail-open 限制；`apk fix` 对 unavailable/broken 包返回1。保留 FAIL/UPSTREAM_LIMIT，不写成 PM 已实现撤权阻断。IPK prerm/postinst 故障恢复按最终版本重跑受影响项。
- **sysupgrade：** r110 x86 同版本25.12.6 ext4 第三轮9/9 PASS_SCOPED；首次严格 config byte FAIL 已查明是操作者在 prepare 前改了 `goal throughput→balanced`，唯一 diff 一行，失败仍保留。重启后/重装前 UCI 字节相同；手装包不会自动保留，需重启后正常重装。继续覆盖跨版本、owut/自动包保留、在途 Plan/pending mutation、物理 bootloader；不得把同版本结果扩大。
- **硬件与外部源：** 物理 NIC/驱动/offload、Hyper-V、PPPoE underlay、多 WAN/PBR、vendor SFE、真实物理闪存写放大、签名公开 feed、外部独立消费者认证仍需对应设备/授权/凭据。没有条件就明确未覆盖，不用 Docker veth、QEMU loopback 或逻辑写入计数替代。

### 33.6 LuCI、文档与最终对账（P0/P1）

- 官方完整双语六报告需重新核对实际行数与 SHA；r108 的5,976/5,976只属 `68225701`。自动 axe 0 violations、console/ubus 无新增错误和键盘 Tab 检查不等于人工验收；每路由一个 axe incomplete、登录前403/uci-get 记录和 benchmark fixture 必须保留说明。
- 在正式包上补真实 Plan 审批/监控/恢复、组件/依赖错误、历史/深链/旧路由、窄屏/长文/错误恢复和多浏览器旅程。人工逐图、读屏、焦点/可用性研究由人类完成；云端只能提交自动证据和待人工复核清单，不能代签。
- B01/B02/B03/B05/B06/B07 在最终候选上做增量复核；B01/B02/B07 已有真实 archive/三 staging/RC metadata 历史 PASS，不必无变化重做所有历史实验，但最终报告必须区分“历史合格 + 当前 host/官方矩阵复核”和“最终 SHA 新实测”。
- 最终逐条更新 M0–M9、A01–A07、U01–U07、T01、B01–B07 和 J01–J20，给出原始问题→文件/符号→测试/实机证据→限制。只有完整 DoD 必需项均有当前权威证据、所有 FAIL/BLOCKED/N/A 均如实裁决后才能宣称 Goal 完成；任何未完成的硬件、人工或外部项不得隐去。未授权时不得合并 main、打 tag、发布 Stable 或触发正式发布。
