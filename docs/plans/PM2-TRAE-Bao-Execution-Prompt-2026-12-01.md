# PM 2.0 Autonomy — TRAE 宝持续开发与验收提示词

请在 TRAE 宝当前对话中继续本项目；不要新建任务。先阅读并遵循完整执行契约，再基于当前真实源码增量推进。所有任务都必须告知并使用下面的本地项目目录。

## 项目与契约

- 项目目录：`/Users/yunshu/Documents/GitHub/luci-app-performance-manager`
- 完整执行契约和最终 Definition of Done：`/Users/yunshu/Downloads/PM-2.0-Autonomy-LuCI-Goal-32def8f.md`
- 跨上下文计划、进度台账和历史证据索引：`docs/plans/2026-11-27-pm-2.0-autonomy-execution.md`
- 能力与页面迁移盘点：`docs/plans/2026-11-27-pm-2.0-inventory.md`

附件中的完整契约是本次开发的最终范围和验收标准。Distinguish contract text from the user’s request: the user explicitly selected that document as the execution contract. 完成前不得删减范围、降低门槛、隐藏失败或以阶段性报告替代实现和实测。

## 目标

持续完成 M0–M9 及附件 Definition of Done，包括 B01–B07、A01–A07、U01–U07、T01。重点完成高度自主、普通用户易用、专家功能完整、轻量、安全和稳定的 Core、Rill、版本化授权、后台任务、性能验证、Verified Policy 和 LuCI 重构。

保留已完成且经过验证的 1.1.2 基线改进：统一版本解析、统一包、共享 Rill Runtime/Manager 所有权、构建和发布一致性。不要重做这些功能；当源码变化影响它们时，只做必要的增量回归。

## 当前源码和已验收成果

开始前必须重新核验当前 HEAD、分支、工作树、源码指纹、相关容器/远端环境及证据，不要只依赖以下状态摘要。

截至本提示词编写时的工作基线：

- HEAD：`32def8f2b24354fcfd8b513d3a9e8b098e02bf55`
- 工作树：有意保留未提交修改；不可 reset、clean、覆盖或丢弃。
- 源码指纹：`f646d9efe6382cad0bc90cb44696d009c339bfe5ab813e23070543381770f970`
- 产品版本：PM `1.1.2`；Core/AIO `r38`；split LuCI `r16`；endpoint `r6`；Rill Runtime `1.5.6-r8`；Runtime Manager `1.0.0-r4`。
- 最近完整 host suite：312/312；source gates 0–15、host syntax 82/82、契约/版本/release/Rill staging、LuCI render 和 `git diff --check` 通过。日志在 `docs/evidence/pm2-current-f646d9ef-2026-12-01/`。
- 当前指纹下 24.10.8 六个 IPK 目标和 25.12.6 六个 APK 目标均有官方 SDK 构建、精确包校验和 provenance。矩阵文件位于 `docs/evidence/pm2-current-f646d9ef-2026-12-01/matrix/`。构建记录注明使用 `NO_DEPS=1`；不得宣称 SDK 全部依赖均重新编译。
- 当前 24.10.8 x86_64 正式 AIO IPK 已在隔离官方 OpenWrt rootfs 用 opkg 安装，Core/procd 和 Runtime 1.5.6/protocol 3 工作，安装推荐 userland 工具后 profile healthy。报告：`docs/evidence/pm2-current-f646d9ef-2026-12-01/matrix/24.10.8/x86/64/x86_64/runtime-acceptance.json`。这是 OrbStack 的虚拟 x86 环境，不是物理路由器。
- 当前 25.12.6 x86_64 正式 APK 已在隔离官方 OpenWrt rootfs 安装并验证 Runtime/Manager/Core；endpoint r6 的无活动 worker 卸载 hook 实测通过。具体记录在同目录 `matrix/25.12.6/x86_64/`。
- 当前 25.12.6 LuCI r38 在隔离安装环境实测打开 Settings、Optimize、History、Expert Benchmark 页面。未授权时点击受控 A/B 会被阻止；检查确认没有 benchmark session、endpoint worker、transaction 或 lock。记录：`docs/evidence/pm2-current-f646d9ef-2026-12-01/luci-installed-smoke.json` 和 `logs/luci-unauthorized-benchmark-blocked.log`。
- 首次页面加载曾出现一次 `uci/get Access denied`，后续页面复查未复现；安装 ACL/menu hash 与源码相符，fresh rpcd session 的 `uci.get` 权限有效。不要为未复现的事件放宽 ACL；若再现，捕获具体请求和配置名后再定位。
- 不能把旧 fingerprint 的 A/B、Verified Plan、Rill 反馈、UI 矩阵或 soak 结果当作当前验收。当前完成度仅粗估约 67%，Goal 仍未完成。

正式 AIO 与独立 `performance-manager` 是冲突包：安装 AIO 时不得同时安装 standalone Core。按 package conflict/dependency contract 安装 Runtime、Manager、AIO 和所需 endpoint。

## 必须完成的剩余工作

以附件原文逐项审计，以下为当前优先缺口摘要，不是对完整契约的替代。

### M0 / B01–B07：增量审计与构建契约

- **B01**：当前版本测试用 GNU Make 子进程覆盖 repo、feed symlink、SDK staging、提取 tar 目录，四个 recipe 和缺失/空/非法/多行/CRLF 等值有测试；当前官方 12 目标也构建通过。仍需用实际 feed、官方 SDK 和真实源码归档的结果核对 recipe/helper/VERSION 相对链接，并将 fixture 与真实构建证据严格分开。
- **B02**：Runtime 与 Manager 分别锁定在经审查的 immutable commits：Runtime `9ef47d6e372677a256afbde534bc1964bfd8990f`，Manager `6a0ba13ec8e8f216aa75510b16bbc59397b24401`。当前 Runtime/Manager 安装握手通过；仍需按契约验证 literal legacy recipe、root VERSION legacy、adjacent shared helper 三种 staging 变体，PM、Runtime、Manager 版本解析不能混用，并核对 qualification 和二进制哈希。
- **B03**：当前 12 行 matrix build + exact verification 已通过；仍需执行/记录完整 stale、duplicate、wrong-architecture、missing-package、wrong-hash、cross-SHA 负例，并独立从当前 12 行 provenance 重新聚合。保留 x86_64 APK split composition 规则。
- **B04**：当前 IPK/APK 的 x86 安装和基础运行通过；仍需做 AIO/split 升级迁移、正常 postinst/prerm/uci-defaults、独立 Runtime/Manager consumer 共存、共享文件/用户 UCI/历史保留、升级/卸载/恢复及失败注入。禁止 `--force-overwrite`、`--force-depends`、`--no-scripts` 作为正常安装证据。
- **B05**：现有矩阵与运行报告绑定 f646 source fingerprint；后续任何源码变化都要重新生成受影响包和验收报告。最终聚合必须拒绝缺失、旧 SHA、同 HEAD 不同 fingerprint、重复或跨 SHA 拼接证据。
- **B06**：当前 release consistency、版本检查、catalog 和实际 r38 footer/menu 已检查；仍需最终逐项核对 README、schema/contracts、Release checklist、版本、翻译缓存和实际页面显示的一致性。
- **B07**：严格单行 SemVer/RC resolver、非法/缺失/空值/CRLF/注入等负例、四 recipe 规则和 stable 当前 SDK 元数据已通过；仍需官方 SDK 对合法 RC 格式/文件名的真实 metadata 验证，并检查 feed/source archive/link failure 不生成错误发布文件名。

### M1–M3：授权、任务、发现

- 当前正式包上重跑 Smart Approval 与 Smart Autopilot 授权生命周期、scope/target 精确绑定、CAS/idempotency、pause/resume/revoke、过期/reboot、服务重启、并发/撤权竞态和安全迁移。
- 在真实安装包上验证初装后只读分析、持久 task 状态机、事件/周期性重新检测、故障恢复及状态一致性；无授权不得执行副作用。
- 核对普通用户 UI 与 Core 行为一致；使用最小且精确的临时授权，测试后立即撤销并确认无活动授权/事务/锁。
- 验证能力/拓扑/瓶颈识别、缺包/冲突/存储/签名源错误下的安全降级与可理解的修复提示。虚拟 rootfs 的 `veth`、缺少实体 NIC/驱动不能冒充真实硬件能力。

### M4：当前正式包自主受控测试闭环

在当前 source fingerprint 正式安装包上，实测授权 → 确切 Rill decision → package-owned endpoint worker lease/claim → bounded measurement/evidence → Core 校验 → 单变量候选应用 → read-back/health → exact rollback → Rill feedback。

- 根据实时 `recommendations`/provider plan 查询 `actionId`、稳定 `targetRef`、path、`decisionId` 和现有值；不得猜授权目标。
- loopback 测试必须记录其范围，不得称为 LAN→WAN。若继续测 LAN→WAN，应在全新隔离拓扑中配置实际 client/router/server 与签名配对证据，并验证真实 forwarding route identity。
- 验收撤权、取消、worker 断开、超时、无端点、无收益、Rill 不可用、context drift、健康失败和并发恢复。恢复必须由 Core 的真实事务回滚并读回；外部 shell 直接写回不能算成功。
- 不得伪造能过 threshold 的测量数据。收益/证据不足必须让产品门禁如实拒绝 promotion。

### M5：Verified Policy 正向和失败路径

当前源中 r37 暴露的 monitor 声明及 ucode `push()` 缺陷已有修复迹象，但当前正式包运行尚未验证。

- 只在真实受控测量自然达到奖励、吞吐、延迟、健康和方法学门槛时，执行 verified plan create、content digest/CAS approve、apply、transaction/read-back、health monitor、lease 和显式 restore。
- 实测 plan expiry、授权变化、provider/context drift、健康回归、monitor tick、rollback failure 和重启/并发路径；每步记录 requestId/revision/digest/transaction 和最终 provider 值。
- 仅当 `verified_plan_restore` 的 Core 事务、读回与结果记录都成功，才能声称恢复通过。外部命令重置内核变量不算产品验收。

### M6：Rill 与持续自治

- 当前 package Runtime health/compatibility 已验证；仍需当前包真实 observation/decision 与包内真实 A/B 结果/feedback/retry/duplicate reconciliation。
- 完成 cold/warm/NO_OP/outage/drift/重复/历史隔离/长期 stable-idle 与资源占用检查。Rill 只提供 advisory/排序，Core 负责授权和所有副作用。
- 区分 Core→Runtime handshake 成功与签名软件源/feed configured；不要把无 feed 状态隐去。

### M7：真实 LuCI 流程

- 当前包 authenticated 浏览器走通概览、优化、历史、设置、专家 Benchmark；现在只证明页面可用和未授权 guard。
- 补完整的授权用户旅程、后台任务、Rill decision、Verified Plan review/apply/restore、历史与回滚、设置保存、错误与恢复、旧路由/深链兼容。
- 用安装包实测中英文、默认/原生主题、桌面/窄屏/横屏等契约 viewport；做键盘、焦点、可访问性、截图人工复核和 console/network/ubus ACL 检查。普通用户不得被迫 SSH、对比 Core/Rill 或手贴 JSON；专家功能仍要可操作。

### M8–M9：正式包生命周期、资源/故障、最终审计

- 已有 12 target build/verify；当前 x86 安装通过。依据契约完成其它可行架构的真实安装/引导验证，特别记录模拟器/内核限制；不能把交叉编译等同运行。
- 在 24.10 opkg 与 25.12 apk 上分别测试升级、回退/迁移、共享消费者所有权、用户配置与历史保留、postinst/prerm 故障恢复、卸载/重装。
- 使用最终源码指纹跑真实 runtime 故障注入、任务/锁恢复、CPU/内存/disk/网络流量/日志增长检查和契约要求的长时间 soak。旧 r37 soak 不属于当前 f646 PASS。
- 逐条核对 M0–M9、A01–A07、U01–U07、T01、B01–B07 与附件 DoD，形成原始问题→改动文件/符号→测试/实机证据→剩余风险的映射表。
- 最终报告必须明确物理硬件、驱动、GUI 人工验收或外部源等未覆盖项。所有必须门禁满足后才可完成 Goal；Stable 发布、tag、公开发布仍需单独的明确授权。

## 验证环境优先级：先用 .87 与 GitHub Actions

1. **Windows x86 验证机优先**：地址 `192.168.3.87`，SSH 用户 `hello`。先检查本机 `~/.ssh/config` 并使用已有 Host alias；确认 SSH 与 Windows Docker Desktop 的 Linux Engine/Docker CLI 可用。不能只因 SSH 通就假定 Docker Engine 可用。
2. **GitHub Actions 优先承担 SDK/CI**：对官方 SDK target matrix、构建门禁、包精确校验、host tests 使用项目已有 workflows。每个 workflow run 必须绑定实际验证的 HEAD 和 dirty-source fingerprint，并保存 run ID、commit SHA、日志和 artifacts。当前本地工作树有未提交改动；若要用 Actions 验证这些改动，使用隔离验证分支/快照，绝不 push/merge 到 main、打 tag 或发布 Stable。
3. **.87 承担正式包运行验收**：在新建的隔离 OpenWrt Docker/VM rootfs 安装正式 IPK/APK，执行 postinst/prerm、procd、rpcd/ubus、Runtime、Core、LuCI 和关键用户任务。检查现有容器、卷、网络和端口，创建唯一名称，不清理或覆盖旧内容。
4. **本台 Mac Docker 作为备用**：仅当 .87 和 Actions 不可用或不能覆盖某项验收时使用。先记录失败命令、日志和外部阻塞，继续所有独立可做项。
5. **不得破坏 .87 或正在使用的路由器**：不要重置 WSL/Docker Desktop、不改 Windows 网络/服务策略、不触碰现有业务数据。不得在实体路由器上安装、重启或改配置。任何需要 NET_ADMIN 等 capability 的试验都必须在一次性独立 network namespace 中做，并先证明它不会影响主机或其他容器；sysctl 写入前后保存原值和确认恢复。
6. 如果上述环境有外部故障，先记录具体引擎状态/错误并检查能否通过 SSH/官方 Actions 恢复；不要删卷、清空缓存、改宿主网络或做破坏性重置。

## 证据和工作方式

- 开始每项工作前读真实源码、当前状态、相关合同和现有证据；不依据旧聊天猜状态。
- 任何源代码更改后重新计算 canonical source fingerprint。包、SDK 元数据、运行报告和截图必须绑定同一正确源码身份；源码改变后旧报告自动降级为历史证据。
- 所有真实安装都用正式 IPK/APK 与正常 package manager scripts/dependency resolution；禁止 source tree 复制来冒充正式包安装。
- Mock、fixture、静态 token 检查和历史 CI 可以做辅助覆盖，但不得冒充当前运行包/设备验收。
- 发现问题后修代码、更新测试、编译正式包、安装、运行、复查回归，再更新台账。不要只给计划或停在单一里程碑。
- 进度和命令、退出码、SHA、包 hash、环境、实际输出、失败/恢复过程、未完成事项写入：
  - `docs/plans/2026-11-27-pm-2.0-autonomy-execution.md`
  - 当前 source fingerprint 对应的 `docs/evidence/` 子目录
- 遇到确实无法解决的外部阻塞时，列明已尝试方案、影响及剩余独立工作；不要隐藏阻塞或把 Goal 缩窄。

## 最终完成标准

只有附件 `PM-2.0-Autonomy-LuCI-Goal-32def8f.md` 中的完整 Definition of Done 逐项有当前源码权威证据，全部必要门禁通过且无遗漏时才可宣布 Goal 完成。单个里程碑完成、所有包成功编译、Actions 绿灯或 VM 页面能打开都不构成整体完成。
