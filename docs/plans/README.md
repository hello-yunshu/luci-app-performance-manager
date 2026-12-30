# 计划与跨仓规范索引

本目录只放**仍在指导开发**的计划与规范；已完成或已被取代的文档已清理，需要追溯时从 Git 历史查看。

## 四仓 LuCI 界面（PM / CFI / UPNP / NGINX）

| 文件 | 状态 | 说明 |
|---|---|---|
| [four-repo-ui/luci-four-repo-ui-spec-2026-11-24.md](four-repo-ui/luci-four-repo-ui-spec-2026-11-24.md) | **现行规范** | 四仓界面设计规范的共享原件；四仓各自的 `docs/UI_DESIGN_SPEC.md` 是落地副本 |
| [four-repo-ui/luci-four-repo-ui-spec-2026-11-24-verification.md](four-repo-ui/luci-four-repo-ui-spec-2026-11-24-verification.md) | 现行核对报告 | 规范落地的 10 项机检 × 4 仓核对结果 |
| [four-repo-ui/luci-native-first-plan-2026-11-12.md](four-repo-ui/luci-native-first-plan-2026-11-12.md) | **现行方案** | 「原生为主 + 响应式回原生」主方案 |
| [four-repo-ui/luci-four-repo-ui-goal-2026-11-15.md](four-repo-ui/luci-four-repo-ui-goal-2026-11-15.md) | 执行依据 | 三阶段目标与逐条实机证据（现行规范与方案的来源） |
| [four-repo-ui/luci-native-style-audit-2026-11-10.md](four-repo-ui/luci-native-style-audit-2026-11-10.md) | 参考数据 | 变量 / class 契约与去主题化审计 |
| [four-repo-ui/luci-responsive-breakpoint-audit-2026-11-11.md](four-repo-ui/luci-responsive-breakpoint-audit-2026-11-11.md) | 参考数据 | 1088 次断点测量；第 7 节优先级映射已作废 |
| [four-repo-ui/luci-responsive-refactor-plan-2026-11-11.md](four-repo-ui/luci-responsive-refactor-plan-2026-11-11.md) | 已被取代 | 仅在追溯旧 P0–P7 批次时参考，不得按其手法实施 |

## 四仓发布

| 文件 | 状态 | 说明 |
|---|---|---|
| [four-repo-release/goal-2026-11-21.md](four-repo-release/goal-2026-11-21.md) | 现行执行目标 | PM / CFI / rill-openwrt / yun-openwrt 统一分发、安装与更新 |
