# PM 2.0 Autonomy｜TRAE Goal 执行提示词

/goal 请在 TRAE 主工作区启动持续 Goal，直接执行开发、正式包构建、安装、实测、修复和回归。以下内容是 Goal 输入，请持续推进直到附件的完整验收条件满足。

## 项目与契约

- 项目目录：`/Users/yunshu/Documents/GitHub/luci-app-performance-manager`
- 完整执行契约和最终 Definition of Done：`/Users/yunshu/Downloads/PM-2.0-Autonomy-LuCI-Goal-32def8f.md`
- 跨上下文计划、进度台账和历史证据索引：`docs/plans/2026-11-27-pm-2.0-autonomy-execution.md`
- 能力与页面迁移盘点：`docs/plans/2026-11-27-pm-2.0-inventory.md`

附件中的完整契约是本次开发的最终范围和验收标准。完成前不得删减范围、降低门槛、隐藏失败或以阶段性报告替代实现和实测。

## 目标

持续完成 M0–M9 及附件 Definition of Done，包括 B01–B07、A01–A07、U01–U07、T01。重点完成高度自主、普通用户易用、专家功能完整、轻量、安全和稳定的 Core、Rill、版本化授权、后台任务、性能验证、Verified Policy 和 LuCI 重构。

保留已完成且经过验证的 1.1.2 基线改进：统一版本解析、统一包、共享 Rill Runtime/Manager 所有权、构建和发布一致性。不要重做这些功能；当源码变化影响它们时，只做必要的增量回归。

## 当前基线（2026-12-07，开工前重新核对）

- 本地 HEAD `a11941b0af7c22fe004d297ffce5dc6a60552081`，工作树有未提交开发内容。当前源码指纹 `878a9d65275297a615d466065aa78cb352c8c7300d289c7fb4eb6a777d92f2cb`。保留已有改动和未跟踪证据，禁止 reset/clean。用 `scripts/source_identity.py` 的 `source_identity()` 核实。
- PM 1.1.2，Core/AIO r38、LuCI split r16、endpoint r6、Runtime 1.5.6-r8、Manager 1.0.0-r4。最终审计在 `docs/FINAL_AUDIT.json`，当前证据根是 `docs/evidence/pm2-m9-878a9d65-2026-12-04/`。
- 当前指纹有 x86_64 APK 7 项精确校验、313 项测试、Core 事务回滚读回及 12 小时隔离 OpenWrt 空闲稳定性证据。稳定性报告在 `soak/final.json`（43,201 秒、710 样本、21 项检查通过）。已有实测报告生成时的 HEAD 与今日 HEAD 有差异，保留原始身份，检查新增提交内容及包 payload 哈希后说明证据适用范围，不能重写原报告。
- 旧 f646 指纹有 12/12 官方 SDK 构建与精确校验、24.10.8 IPK 和 25.12.6 APK 的 x86 实装、LuCI 未授权拦截。当前指纹的 12 目标矩阵及 IPK 实装仍须补齐。旧指纹的回环 A/B 没有 Rill 决策和反馈；当前 Verified Plan 实测因吞吐门禁未通过而拒绝生成。M8/M9 仍在推进。
- 优先用 .223 跑当前正式包的自主 A/B、Rill 反馈和 Verified Plan 正向闭环，并行用 GitHub Actions 补正式矩阵；随后完成 LAN→WAN 配对转发、完整 LuCI、包生命周期及最终对账。保留所有旧证据。

## 必须完成的剩余工作

以附件原文逐项审计，以下为当前优先缺口摘要，不是对完整契约的替代。

### M0 / B01–B07：增量审计与构建契约

- **B01**：当前版本测试用 GNU Make 子进程覆盖 repo、feed symlink、SDK staging、提取 tar 目录，四个 recipe 和缺失/空/非法/多行/CRLF 等值有测试；旧 f646 官方 12 目标构建通过。仍需用实际 feed、官方 SDK 和真实源码归档的结果核对 recipe/helper/VERSION 相对链接，并将 fixture 与真实构建证据严格分开。
- **B02**：Runtime 与 Manager 分别锁定在经审查的 immutable commits：Runtime `9ef47d6e372677a256afbde534bc1964bfd8990f`，Manager `6a0ba13ec8e8f216aa75510b16bbc59397b24401`。当前 Runtime/Manager 安装握手通过；仍需按契约验证 literal legacy recipe、root VERSION legacy、adjacent shared helper 三种 staging 变体，PM、Runtime、Manager 版本解析不能混用，并核对 qualification 和二进制哈希。
- **B03**：旧 f646 的 12 行构建与校验已通过，当前指纹须重建；仍需执行/记录完整 stale、duplicate、wrong-architecture、missing-package、wrong-hash、cross-SHA 负例，并独立从当前 12 行 provenance 重新聚合。保留 x86_64 APK split composition 规则。
- **B04**：旧 f646 的 IPK/APK x86 安装和基础运行通过；仍需做 AIO/split 升级迁移、正常 postinst/prerm/uci-defaults、独立 Runtime/Manager consumer 共存、共享文件/用户 UCI/历史保留、升级/卸载/恢复及失败注入。禁止 `--force-overwrite`、`--force-depends`、`--no-scripts` 作为正常安装证据。
- **B05**：旧矩阵绑定 f646，最新 x86 APK 与 soak 绑定 878a9d65；后续任何源码变化都要重新生成受影响包和验收报告。最终聚合必须拒绝缺失、旧 SHA、同 HEAD 不同 fingerprint、重复或跨 SHA 拼接证据。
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

- 旧矩阵有 12 个目标的构建与校验；当前只确认 x86_64 APK。依据契约完成其它可行架构的真实安装/引导验证，特别记录模拟器/内核限制；不能把交叉编译等同运行。
- 在 24.10 opkg 与 25.12 apk 上分别测试升级、回退/迁移、共享消费者所有权、用户配置与历史保留、postinst/prerm 故障恢复、卸载/重装。
- 使用最终源码指纹跑真实 runtime 故障注入、任务/锁恢复、CPU/内存/disk/网络流量/日志增长检查和契约要求的长时间 soak。已有 878a9d65 的 12 小时空闲 soak；只在最终源码改动影响该证据时重跑，并补齐活动负载和故障场景。
- 逐条核对 M0–M9、A01–A07、U01–U07、T01、B01–B07 与附件 DoD，形成原始问题→改动文件/符号→测试/实机证据→剩余风险的映射表。
- 最终报告必须明确物理硬件、驱动、GUI 人工验收或外部源等未覆盖项。所有必须门禁满足后才可完成 Goal；Stable 发布、tag、公开发布仍需单独的明确授权。

## 验证环境与分工

1. **首选 Ubuntu .223**。Mac SSH 配置别名 `windows-ubuntu`，地址 `192.168.3.223`，用户 `ubuntu`，使用 `ssh windows-ubuntu` 或 `ssh ubuntu@192.168.3.223`。上次记录是 4 vCPU、约 3.8 GiB RAM、Docker 29.10.1、Linux `7.0.0-44-generic`，清理后约 26 GiB 可用。开工先查 `uname -m`、`docker version`、`df -h /`、`docker ps -a`，这些历史值不能当成当前状态。
2. **尽量把 Linux 构建和运行留在 .223**。远端历史工作根为 `/home/ubuntu/pm-build`。保留旧容器、卷和 `soak-878a9d65` 证据。每轮新建按任务和指纹命名的目录、容器和网络。正式 SDK 可使用已缓存且哈希验证过的归档。优先在这里完成 IPK/APK 实装、Core/Rill、LuCI、包生命周期、受限性能和故障恢复。浏览器需要访问测试 LuCI 时优先用 SSH 本地端口转发。普通包生命周期使用无特权容器，测需要写内核参数的真实路径时优先用独立 OpenWrt VM；.223 若缺 VM 能力，再评估隔离网络命名空间支持的参数。历史上 `net.core.rmem_max` 在非初始命名空间不可写，不要为通过测试改 Ubuntu 宿主参数。LAN→WAN 使用隔离 client/router/server 拓扑，记录真实路由；历史单网口环境尚未覆盖该场景。
3. **GitHub Actions 并行承担 SDK 矩阵和 CI**。使用项目工作流，绑定实际构建提交、源树及包 SHA，保留 run ID、日志和 artifacts。若待测工作树有未提交内容，先准备范围明确的独立验证分支或快照，检查提交内容及远端可见性，不能把未审核的本地文件或凭据一并上传。禁止合并 main、打 tag 或发布 Stable。CI 构建与真实包运行分别出具证据。
4. **Windows .87 作为补充**。SSH 别名 `hello`，`hello@192.168.3.87`，可用于补充 x86 验证或 .223 不可用时接替。先查 Windows Docker Desktop Linux Engine，SSH 可连不代表 Docker 可用，历史上 Linux Engine 命名管道曾缺失。
5. **Mac Docker 最后备用**。记录 .223、Actions 或 .87 对该项的具体限制，再选择可用环境。保持现用 OpenWrt 路由器和其他项目服务正常，所有故障注入与变更在一次性隔离环境执行。禁止清理共享 Docker 数据、重置 WSL 或改宿主网络；压力和性能流量仅在隔离拓扑内运行。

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
