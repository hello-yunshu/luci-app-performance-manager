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
