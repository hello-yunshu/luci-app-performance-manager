# PM 2.0 Autonomy LuCI — 最终完成报告（2026-12-09；2026-12-12 更新）

> **2026-12-12 最新状态（r59 / `70c92a6`，Goal 未完成）：** canonical 产品树 clean，空 diff fingerprint `e3b0c442…`；Core/AIO `1.1.2-r59`、split LuCI `r22`、endpoint `r9`。r59 Build run `48965208272` 12/12 + final evidence PASS，12 个 pm-packages 独立重算 **50/50 hash PASS**；UI run `48965208304` en/zh_cn 均 success。pm32 APK r58→r59、pm35 aarch64 IPK r58→r59 正常包管理升级并核对 Core/payload/footer。r59 已实测：授权 CAS/幂等/撤权矩阵、并发域锁与停止清理、plan stale revision/digest/state 拒绝、Rill unavailable→recover、只读 LuCI 账号读取成功且写 grant `Access denied`、历史详情展开与旧路由别名、设置 goal round-trip。r58 真实 LAN 断连 22.04s PASS、主动 stop/revoke PASS、WAN attestation-timeout 恢复 PASS（79.31s，不是 45s endpoint-silence 路径）；r58 正向 plan 概览审批/apply/restore 与 committed-plan Core SIGKILL 后显式恢复成功，但 r59 多次 A/B 均未过吞吐/奖励门禁，尚未自然生成 r59 正向 plan。r59 的 plan-card 局部更新仅有源码/CI 矩阵，真实浏览器正向回归未完成；浏览器 fixture 驱动失败不得冒充证据。**仍未闭合：** r59 正向 plan 真实旅程、最终 12h soak 与活动/故障资源采样、M4/M6 完整超时/context drift/健康失败/cold-warm-duplicate 矩阵、J03–J20 全旅程/键盘/读屏/人工逐图/六主题实机、booted 独立 consumer 真实决策、pm33 x86 IPK r59 与跨版本降级、B06 全部散文逐句审计、物理 NIC/驱动/外部源。pm33 的 r52 soak 仅作 r52 历史，不计 r59。**不得宣称 Goal 完成。**

> **2026-12-12 历史状态（r45 worktree，尚未提交）：** HEAD `cd5c04bab33154842686be1127e45aad88534f3c` + 未提交产品 diff，canonical fingerprint `1e1579d366bca4910bac7d25a734fec73f18c5f513dfb6301c9f79df0e3bb88a`；Core/AIO `1.1.2-r45`、split LuCI `r18`、endpoint `r9`。x86_64 APK 构建与 exact verify 7/7 PASS，host suite 340 OK、82 syntax、合同/版本/PO PASS。r43 已实测真实 LAN→WAN 自动双签名 control/candidate/validated/rollback 与 Rill feedback accepted（reward 负，不晋升），并有非 Hyper-V busy-poll loopback plan 正向生命周期及优化页真实浏览器 approve/apply/restore。r44 增加概览计划卡和完整变更审阅，完成真实 reboot 恢复；r45 修复 sysctl 目标与回滚文案本地化。pm33 的 r42 IPK postinst 失败注入/恢复已通过；af966d9 历史 12 目录/50 包实物 SHA 已独立复算全部一致，B01 四 recipe 五上下文与 B02 三 staging 已在当前 r45 快照重跑 PASS。**仍未闭合：** r45 最终提交与 12 目标矩阵/50 包当前 provenance、三机 r45 IPK/aarch64、r44/r45 概览真实审批（r44 A/B 均被门禁拒绝，未伪造 awaiting plan）、forwarding 完整故障/撤权矩阵、committed plan lease 崩溃、12h soak 与活动负载、完整 J03–J20/键盘/读屏/人工视觉/六主题、独立 consumer、物理 NIC/驱动及逐句 B06。证据见 `docs/evidence/pm2-current-r43wip-2026-12-11/`、`pm2-current-r44wip-2026-12-12/`、`pm2-current-r45wip-2026-12-12/` 和执行台账第 13–14 节。下文为各历史时点原始报告，不把旧 SHA PASS 当作 r45 当前验收。

> **2026-12-10 状态更新（历史，替代此前 b5 摘要）：** 产品 Core 已前进到 `af966d9d95374ee778937e16884e2be63c6c8d70`（request-id 线性校验，LuCI task RPC 5.4s→0.11s），其上有测试/CI-only 提交至 `bb26ab86cde346de1b825099c94c9fca0c892d35`。新证据根：`docs/evidence/pm2-final-af966d9-2026-12-10/`。12 目标 run `48411719403` 12/12 + 独立聚合 PASS + 8 类负例；UI run `48411719439` 双语全矩阵 0 error；pm32/pm33/pm35 正式包安装与 diagnostics PASS；M1 授权生命周期、M4 worker SIGKILL 后事务回滚、M5 正向 plan create/approve/apply/restore、M6 decision/feedback/outage、M9 应用态 Core SIGKILL、prerm 失败注入均已实测。**仍未完成：** 50 包全量本地 provenance 重算、12h soak（运行中）、完整浏览器 plan 批准/恢复、LAN→WAN 自主 broker/worker、活动负载资源测试、booted 第二 consumer、物理 NIC/人工全截图复核。Goal 仍未完成。下文第 1–7 节保留 8f5e65a 时点的原始记录，第 11 节保留 b5 历史。

## 1. 结论（8f5e65a 时点）

**Goal 未完成，不得宣称完成。** 当前最终产品源码为 `8f5e65a3520dabf7560fc347166057d9d3b198aa`（分支 `verify/bfc5a272-2026-12-07`），tracked tree clean。已完成的最终提交门禁包括：12 目标构建矩阵、独立聚合与负例、B01/B02/B07、正式 APK/IPK 安装与生命周期（含跨版本升级/降级、注入 prerm 失败恢复）、M7 中英文真实 LuCI 视觉矩阵。未完成项见第 6 节。

## 2. 环境与源码身份

| 项 | 值 |
|---|---|
| 产品源码 | `8f5e65a`（`ui.css` 窄屏 section tab 换行 + 契约断言） |
| 工作树 | 产品 tracked clean；`worktreeFingerprintSha256=e3b0c442…`（空 diff） |
| 构建矩阵 | run `48123294881`，12/12 success |
| LuCI UI Gate | run `48123294923`，en/zh_cn 均 success（各 2460 行） |
| CI / UI 包 | run `48123295142` success；run `48123294954` success |
| 设备 | pm32 OpenWrt 25.12.6 x86_64（apk）；pm33 24.10.8 x86_64（opkg）；pm35 24.10.8 aarch64_generic（opkg）；pm31 LAN client |
| 证据根 | `docs/evidence/pm2-final-8f5e65a-2026-12-09/`；`pm2-final-d361b29-2026-12-08/` 已按规则降级为历史 |

## 3. 最终包（run 48123294881）

- 25.12.6 x86_64 APK：AIO `25611e204a22…`、split UI `5fe010d6ad82…`、core `c180ab98f6c3…`、glue `495b37a9…`、runtime `896f876c…`、manager `9bba100f…`；loopback endpoint `91010d33…` 为源未变的 da1562c0 构建，未在本 run 重建。
- 24.10.8 x86_64 IPK AIO `d04727f7ad42…`；24.10.8 aarch64_generic IPK AIO `4baf2b4b703b…`；core IPK `34aee2f8…`。
- 12 目标 / 50 包本地 SHA256 与 CI `SHA256SUMS.txt` 全部匹配（`ci-package-provenance.json`，verdict PASS，mismatches `[]`）。
- 聚合 `build-matrix-aggregate.json` PASS（12 targets，`repositoryCommitSha=8f5e65a…`）；负例 baseline PASS，stale/cross-SHA/duplicate/missing-target/wrong-arch/missing-package/wrong-hash/dirty-source 全部拒绝。

## 4. 编号状态

| 编号 | 状态 | 说明 |
|---|---|---|
| A01 | PARTIAL | loopback 全链路可用；逐动作/逐平台晋升矩阵与 Hyper-V 未全部实测 |
| A02 | PARTIAL | Core 自动调度与 endpoint 协作有证据；最终构建无端点降级未重跑 |
| A03 | PASS（loopback） | Verified Plan create→approve→apply→restore 与 rollback 证据沿用 |
| A04 | PARTIAL | 双模式/版本化授权/CAS/撤权已有证据；最终构建迁移/并发撤权未重跑 |
| A05 | PASS（行为） | Rill 仅 advisory；NO_OP 不启动实验；feedback accepted |
| A06 | PARTIAL | 依赖/冲突/组件归属有既有证据；最终构建缺包/冲突 UX 未重跑 |
| A07 | PARTIAL | 遥测/决策/调度解耦只读路径有测试；最终资源/长稳未完成 |
| U01–U07 | PASS（视觉/交互矩阵）；人工可访问性未覆盖 | M7 `8f5e65a` en+zh_cn 各 2460 行、8 路由、6 主题、39 宽度、短视口，errors `[]`；含 Overview/Settings/History/Expert 分区与 zh 翻译 |
| T01 | PARTIAL | 同 SHA 正式包已在 pm32/pm33/pm35 实装；M7 真实浏览器矩阵 PASS；正向事务链沿用二进制一致的 da1562c0 证据，未在本提交重跑正向 apply/restore |
| B01 | PASS | 真实 git archive + feed symlink，四 recipe 解析 1.1.2（`b01/summary.json`） |
| B02 | PASS | 三种 Rill staging 变体 PASS，与 PM 版本隔离（`b02/rill-sdk-staging.json`） |
| B03 | PASS | 12/12 矩阵、独立聚合、50 包复核 |
| B04 | PASS（现有设备范围） | 见第 5 节；缺本提交 split→unified APK 重跑与注入 postinst 失败 |
| B05 | PASS | 跨 SHA/同 HEAD 不同 fingerprint、dirty/重复/缺失/错架构/错 hash 负例全部拒绝 |
| B06 | PARTIAL | 菜单/footer/zh 翻译经 M7 验证；发布检查表与全部文档逐项对账未完成 |
| B07 | PASS | 官方 RC SDK 索引/sha256、版本映射、公开文件名回转、失败模式拒绝 |
| M4 | PASS（自主闭环/无收益拒绝）+ 部分故障路径 | `m4/autonomy-validated-no-gain.json`：8f5e65a 实装、Rill decision `obs-85237270`/`network.busy_poll`、endpoint worker claim、受控 A/B、validated、Core 事务 `rolled_back`、读回 `busy_poll=0`、Rill feedback accepted；reward `-0.000374` 时 promotion 如实拒绝。仍缺完整故障矩阵与正向自主晋升 |
| M5 | PASS（负向）+ 沿用正向 | 8f5e65a 低 `rmem_max=65536` 的 network.buffers A/B reward `0.00027`（10 Mbps endpoint 上限），gates 仅 reward 未达；此前 reward `0.00074` 同样拒绝；正向 apply/restore 沿用 |
| M6 | PARTIAL（NO_OP/decision/feedback 已实测） | `m6/no-op-decision.json`：NO_OP 时无会话/事务/系统改动；真实 decision + feedback accepted；cold/warm/outage/重复矩阵未完成 |
| M7 | PASS | run `48123294923` en/zh_cn 全部 success；修复窄屏 section tab 截断 |
| M8/M9 | PARTIAL | 三机正式包装卸/升级/降级、prerm 注入、pm32 Core `kill -9` 后 7 s 恢复（`m9/core-crash-recovery.json`）；soak 运行中；物理 NIC/驱动/主题/人工未覆盖 |

## 5. 实装与生命周期（8f5e65a）

- pm32：`apk del` + `apk add --allow-untrusted` 新 AIO；修改过的 `/etc/config/performance-manager` 保留，新默认落在 `.apk-new`；core `41cba772…`、UI CSS `5d3aa821…`，服务 running。
- pm33：新 r38 → r31（`opkg install --force-downgrade`，仅版本选择）→ 新 r38 正常升级；UCI `31fe98b5…` 保留，core/UI 恢复。注入 prerm 失败：停止 daemon + `chmod 000 /etc/init.d/performance-manager` → `pkg_run_script returned status 1`、opkg exit 255 拒绝移除，包与 UCI 保留；恢复后正常移除（保留 runtime/manager）并重装。
- pm35：移除旧 AIO，安装新 aarch64 AIO；UCI `90b7614a…` 保留，core/UI 一致，服务 running。
- 未使用 `--force-overwrite`、`--force-depends`、`--no-scripts`。

## 6. 未覆盖项（明确）

1. **自主 LAN→WAN forwarding 晋升未实现。** `benchmark_endpoint_capability` 对 forwarding 保持 fail-closed，源码门禁 `tests/test_paired_endpoint_source_gates.py` 有意禁止返回 `paired-forwarding`。已完成的是真实 signed pairing + 真实转发测量（19.74 Mbps、p95 2.9 ms、0 retransmit、随后撤销），未创建 Verified Plan，WAN 为 QEMU user-mode，非物理 NIC。
2. **12 h soak 未完成。** pm33 已于 `2026-12-09T02:59:58+08:00` 用最终包启动 12 h idle soak（epoch `1796756411`），本会话无法等待完成，不声称 PASS；结果需后续收集 `/tmp/performance-manager-resource-soak-final-8f5e65a.json`。
3. **M5 正向 Verified Plan 未在最终实装自然达成。** 8f5e65a 在低 `rmem_max=65536` 场景仍只得到 reward `0.00027`（endpoint 固定 10 Mbps 上限），低于 `0.03`；产品门禁如实拒绝。正向 apply/restore 只能沿用 da1562c0 证据。
4. **M4/M6 故障矩阵未完整覆盖。** 已完成 no-gain、NO_OP、context drift、取消/撤权和 Core 空闲崩溃恢复；未完成 worker 断开、超时、Rill 不可用、健康失败、并发恢复、cold/warm/outage/重复的完整矩阵。
5. **物理 NIC/驱动/offload 未覆盖；仅 bootstrap 主题；未做人工可访问性/人工视觉复核。**
6. **本提交 split→unified APK 迁移未重跑；注入式 postinst 失败未覆盖；独立真实 Runtime/manager consumer 共存未重跑。**
7. **非 x86 实机运行未覆盖。**
8. **B06 发布检查表与全部文档逐项对账未完成。**

## 7. 复现命令（关键）

```bash
cd /Users/yunshu/Documents/GitHub/luci-app-performance-manager
/tmp/pmvenv/bin/python -m unittest discover -s tests          # 327 OK
/tmp/pmvenv/bin/python scripts/host_syntax_check.py            # 82 PASS
/tmp/pmvenv/bin/python scripts/aggregate_build_matrix_evidence.py \
  --input docs/evidence/pm2-final-8f5e65a-2026-12-09 \
  --out /tmp/aggregate \
  --expected-commit 8f5e65a3520dabf7560fc347166057d9d3b198aa \
  $(for t in 24.10.8:x86_64:ipk 24.10.8:aarch64_generic:ipk \
      24.10.8:aarch64_cortex-a53:ipk 24.10.8:aarch64_cortex-a72:ipk \
      24.10.8:aarch64_cortex-a76:ipk 24.10.8:arm_cortex-a7_neon-vfpv4:ipk \
      25.12.6:x86_64:apk 25.12.6:aarch64_generic:apk \
      25.12.6:aarch64_cortex-a53:apk 25.12.6:aarch64_cortex-a72:apk \
      25.12.6:aarch64_cortex-a76:apk 25.12.6:arm_cortex-a7_neon-vfpv4:apk; do \
      printf -- '--expected-target %s ' "$t"; done)
```
