# DeerMate 基础规格

文档版本：0.6（P3 前置「交给 Mate + 事项」切片 1–4 本地离线实现完成，待推送、CI 与真机多步验收）。更新：2026-12-24。本文记录产品行为与验收基线；当前交付状态以 [STATUS.md](STATUS.md) 为准，历史变化见 [EVOLUTION.md](EVOLUTION.md)。

需求编号在后续版本保持稳定。编号被替代时保留替代关系，不将旧编号重新分配给另一种功能。状态中的“已实现”只描述实现范围，不意味着已合并、发布或通过生产安全审计。

2026-12-21 登记 P2 `FR-P2-01` ~ `FR-P2-10` 与 `AC-P2-01` ~ `AC-P2-11`（[P2 规格](specs/p2-multi-agent-adapters-policy-review.md)）：切片 1–5 已完成契约 v1、`codex`/`claude-code`/`gemini-cli`/`qoder-cli`/`research` 适配器、Go 独立 Policy Gate 与 GitHub 凭据代理、审批/执行 Agent/对外规则受管界面、L2 触发器及 24 小时授权到期提醒的本地离线验证；物理机器在线 Claude/Gemini/Qoder CLI 实跑与云端部署仍待独立验收。

2026-11-04 新增 FR-033 [默认秘书与记忆设置](specs/default-secretary-memory-settings.md)：交互与手动工作默认可用，覆盖 FR-030–FR-032 的交互默认关闭；来源和自动执行仍独立接纳。

2026-11-03 新增 M4.5 [持续任务 spec](specs/m4-continuous-agent.md)与[实施 plan](specs/m4-continuous-agent-plan.md)：FR-030–FR-032 已获用户批准并有默认关闭 Alpha 实现；本地/实机/发布状态分别追踪，不改变历史云端交付事实。

2026-11-05 形成待审核的 [Workspace v2 PRD](prd/workspace-assistant-v2.md)：拟将工作台改为助手主导的连续体验，并将正常对话记忆改为默认能力，关联 FR-001、FR-018、FR-022–FR-028、FR-030–FR-033。本轮只有方案与样式图，不代表已实现或已迁移；通过评审后再定稿技术规格和需求编号。

2026-11-09 用户批准 [工作台 v2 实施规格](specs/workspace-assistant-v2.md)与[计划](specs/workspace-assistant-v2-plan.md)。FR-034 追踪默认记忆、来源/范围/临时模式及统一助手界面；S0–S7 已完成；应用与文档已发布，具体边界见[上线收据](verification/workspace-v2-cloud-2026-11-09.json)。

## 产品目标

用户通过一个私人秘书交代目标，由秘书选择获授权的专职 Agent，在用户自己的本地或云端机器完成工作，并通过统一工作台返回进展、产物与可检查的证据。

默认技术方向：Go 主服务、管理服务、用户登录及前端 API；DeerFlow 为内部 Agent 运行时，现有 Python Worker/MCP/SSH 及会话适配层继续复用。用户本轮要求取代原 Python 控制端限定，见 [ADR 0007](decisions/0007-go-control-plane.md)。Hermesh 保持可选生态桥接。

## 角色与边界

| 角色 | 职责 |
| --- | --- |
| 用户/管理员 | 注册项目和设备、配置权限和验证命令、检查异常或结果 |
| 私人秘书 | 理解目标、规划和路由、跟踪任务、整理结果；不能通过提示词自行扩权 |
| 控制服务 | 接纳任务、检查策略、保存任务身份与状态、暴露受限工具接口 |
| Worker | 在获授权项目中启动执行者，维护原生会话，收集事件与产物 |
| 专职 Agent | 在被授予的能力范围内完成设计、实现、审核或调研 |
| 外部服务/模型 | 按其接口处理数据，保留自己的费用、权限和隐私边界 |

当前不承诺：无条件无人值守、任意网页可自动登录、默认访问所有私人数据、生产级多租户隔离、云模型无法读取提示词，或所有外部助手都能被反向唤醒。

## 功能需求

| 编号 | 需求与关键行为 | 实现阶段 |
| --- | --- | --- |
| FR-001 | 单一私人秘书入口，保留偏好和任务上下文 | 正式 HTTP run 已验证云端真实模型选 MCP 工具、家庭原生执行与通知 delivered；浏览器输入和完整秘书体验待验收 |
| FR-002 | 只接受管理员注册的项目；请求不能任意指定主机路径、执行命令或扩展权限 | M1 已实现本地接纳 |
| FR-003 | 相同幂等键与相同请求返回已有任务；不同内容复用键返回冲突；继续操作也有独立幂等键 | M1 已实现 |
| FR-004 | 保存任务、原生会话、轮次与事件游标；支持查询、中断和继续同一会话 | Worker 原生继续与按轮子任务已实现；秘书侧 scoped provider、MCP/SSH/Gateway 与实际云到家庭三轮已通过，见 [规格](specs/m2-codex-conversation.md) |
| FR-005 | 从项目已提交 HEAD 创建独立 worktree；保留原工作区；收集 tracked 与普通 untracked 文件的补丁 | M1 已实现 |
| FR-006 | Agent 原生轮次完成后独立运行管理员配置的验证命令，保存退出码与输出；缺少验证时不能宣称验证通过 | M1 已实现 |
| FR-007 | 服务重启保留任务与会话身份；先前运行中的任务进入显式恢复状态，不能自动重放副作用 | M1 已实现本地恢复 |
| FR-008 | 支持可识别的原生表单问题与回答；不支持的能力明确拒绝，不自动代替用户授权 | M1 已实现处理路径；表单路径仅离线验证 |
| FR-009 | 本地 API 具有 bearer 鉴权、Host/Origin 检查、请求体大小限制和受限查询分页 | M1 已实现 |
| FR-010 | 任务时限、并发限制、取消确认与异常输出处理；结果不确定时不能误报成功或停止 | M1 本地范围；进程退出/异步回收竞态需核对实际退出，无法确认清理时保留原身份并要求显式恢复 |
| FR-011 | 根据职责、项目权限、设备能力和在线状态筛选执行者，再进行专职路由 | M2 已实现只读连接/身份/协议预检；项目授权、容量及自动路由仍规划 |
| FR-012 | 通过 Python MCP 工具接入 DeerFlow 后台任务跟踪，映射 submit/status/cancel 与结构化结果 | M2.1 已实现；M2.3 fixture 与 M2.5 容器/真实 Codex 链路通过；后续正式云端 HTTP run 的真实模型选工具、家庭独立结果与通知通过 |
| FR-013 | 使用校验主机身份的 SSH 连接远程 Python Worker；定义密钥生命周期与断线恢复 | M2.2 已实现；同机 fixture 验证断线/撤权/取消；另已验证受限云端 OpenSSH→Mac 出站反向链路、真实派单和断线恢复，通用配对与实际到期另验 |
| FR-014 | GitHub 事件验签、去重、issue 修复和独立 PR 审核；创建 PR、评论、合并、发布分别授权 | M3 规划 |
| FR-015 | 竞品/资料 watchlist、历史快照对比、引用来源和有实质变化才通知 | M4 规划 |
| FR-016 | 按需浏览器和独立桌面会话；同一桌面会话不能被多个任务同时操作 | M4–M5 规划 |
| FR-017 | 邮件从单独授权的只读能力开始，发送权限独立控制 | M4 规划 |
| FR-018 | 工作台展示任务、执行者、设备、阶段、事件、产物与异常决策，并提供停止/继续入口 | M4.1 首个只读工作台：近期真实任务、状态筛选、摘要/独立验证与原记录；完整事件/设备探测和停止/继续入口待完成，见 [规格](specs/m4-workspace-refresh.md) |
| FR-019 | 外部助手作为客户端调用工具，与系统反向唤醒外部助手分别验证；不能由一种接入推断另一种已支持 | M5 规划 |
| FR-020 | 可选 Hermesh CLI 桥接，不要求 Go 后端，不承诺其底层协议兼容 | M5 规划 |
| FR-021 | 提供公开搜索/网页读取，展示实际加载状态；对已保存的平台/本人 MCP 连接执行受限工具发现，配置、发现和执行结果分别呈现 | 已部署并验证云端真实模型调用、页面连接检查；私人数据账号未配置，见[规格](specs/m2-tools-and-connections.md) |
| FR-022 | 一个对话 incarnation 固定关联一个注册执行器原生会话；首条消息自动命名且可改名；并发、重启及不确定提交不能新开替代会话 | 已部署；离线策略/固定图/Gateway local/SSH 通过，真实云端两轮 Codex 共用一个原生会话、自动命名/页面改名和关联检查通过；Claude 未实现，见[规格](specs/m2-chat-session-binding.md) |
| FR-023 | 个人资料与长期记忆可查看、纠正、关闭和遗忘；事实包含用户/项目范围、来源、时间与版本 | M4.4a 个人范围的显式事实基础已本地验收，M4.4b 已接入明确记忆指令及原对话来源；项目/语义提取待完成，见[指南](personal-memory.md)与[规格](specs/m4-personal-memory-briefing.md) |
| FR-024 | 跨历史对话维护明确关注的目标、主题和未决事项；区分显式关注与候选推断，支持暂停/取消/反馈 | 本人显式关注及今日关注/动作已接入；共享项目、语义归并等完整目标待完成，见[首页指南](personal-home.md) |
| FR-025 | 首页按本人称呼和时区提供今日简报，基于可核对证据描述变化、来源时间与待办，不把历史记忆当成当前进展 | 已接入本人称呼/时区、最多三条确定性证据简报；外部同步与语义整理待完成 |
| FR-026 | 首页提供一键进度跟进、范围明确的历史任务续接及已预览的新话题；保持原生会话关联、既有权限、状态重检及动作幂等 | 已接入持久 intent、原对话只读跟进、新话题和原 Codex 单轮续接；真实供应方/Native 新入口验收独立记录 |
| FR-027 | 简报按相关事件增量整理、复用有版本的快照并控制模型预算；空、过期、部分失败和额度不足时可用降级 | 已接入零整理模型的确定性读模型/语义版本/显式快照和降级；模型作业预算仍待实现 |
| FR-028 | 个人记忆和简报在采集、检索、注入、展示、删除和缓存各环节服从本人策略与权限，旧任务不能复活已遗忘内容 | 显式个人事实的策略/投递/屏障/召回已实现并本地验收；明确指令采集已接入来源/版本门禁；首页来源/动作重检及目标建议失效已接入；语义采集与共享项目权限待完成 |
| FR-029 | 用户明确选择 Agent 授权范围、截止时间与到期任务策略；可查看授权、连接观测和执行就绪的独立状态，支持本机确认、续期、取消申请与撤销 | 单 owner Go 页面/API、逐版本本机确认、出站 HTTPS 传输与 Worker 二次接纳已本地验收；交付状态见 STATUS 与[指南](agent-authorizations.md) |
| FR-030 | 统一秘书入口持续接收来源事件，将有明确依据的工作关联固定执行对话；事件去重、订阅、投递和不确定结果可恢复核对 | M4.5 Alpha；首批[离线36+6](research/router-offline-v1/README.md)保留33完成/3未完整通过，不能代替完整功能或真实模型验收；[spec](specs/m4-continuous-agent.md) |
| FR-031 | 工作、事件、执行轮次与证据可按本人权限有界追溯；轻量引用、关键词入口及失效来源遵守现有记忆/遗忘策略 | M4.5 Alpha，有界引用/本人 FTS 已实现；不等于自动语义记忆提取 |
| FR-032 | 自动处理区分关闭/观察/执行模式；按版本、项目、操作与预算接纳，背压与程序监测不能扩大授权或重放未知操作 | M4.5 Alpha，范围/预算接纳已实现；默认关闭，auto 需本人启用 |
| FR-033 | 登录后直接使用秘书与手动工作，沿用对话模型；设置展示本人记忆管理，保留原采集选择、背景暂停和未知操作身份 | 已实现、本地验收并部署既有云端，见[专项规格](specs/default-secretary-memory-settings.md)；范围见 STATUS |
| FR-033 | 产品页面提供文档入口，独立文档中心按客户使用指南、技术方案、变更日志组织；暂不提供接口与部署指南；后续变更必须检查文档影响 | 已本地实现，发布与验证见[专项规格](specs/product-documentation.md)；[文档约束](DOCUMENTATION_POLICY.md) |
| FR-034 | 私人助手工作台以统一输入、自动记忆、本人来源与范围、可纠正/遗忘/暂停及话题级临时模式提供连续体验，保留原执行会话和授权 | 工作台 v2 已实现并发布；WS2-01–21 的本地/真实模型/Native/云端各自验收范围见[计划](specs/workspace-assistant-v2-plan.md) |
| FR-P2-01 | Agent Adapter Contract v1：统一清单（`id`/`capabilities`/`write_scope`/`session_model`/`interrupt`/`outbound_actions`/`evidence`/`runtime`）、健康探测与 `AdapterRegistry` 注册发现 | P2 切片 1 已实现并离线验收（`codex` 平移保留兼容别名） |
| FR-P2-02 | Go 控制面唯一准入：按「能力 × 设备 × 授权 × 启用状态 × 健康度」纯函数确定性调度，`not_admitted` 不静默降级；Router 工具使用通用 `continue_agent` / `dispatch_agent`（保留 `continue_codex` 1 周期别名） | P2 切片 1 已实现并离线验收 |
| FR-P2-03 | 原生官方 Claude Code 流式适配器：使用官方 `stream-json` 双向协议，三重硬拒绝绕过权限标记，支持只读 `plan` 拒写、任务级精确命令审批、`AskUserQuestion`、`--resume` 连续会话与独立验证 | P2 切片 4 已实现并离线 fixture 验证（真机在线 CLI 待授权实跑） |
| FR-P2-04 | 通用 ACP JSON-RPC 2.0 适配器与配置驱动的 Gemini CLI / Qoder CLI 接入：文件代理严格限制在任务 worktree 内、禁用 `terminal/*`、拒绝 bypass/yolo 模式与启动参数、凭据只探测存在性不读取明文 | P2 切片 5 已实现并离线 fixture 验证（真机在线 CLI 待授权实跑） |
| FR-P2-05 | 只读调研适配器（`write_scope=none`）：零 `subprocess`/Shell、不分配可写 worktree、跳过测试验证；逐段 `O_NOFOLLOW` 拒绝越界/符号链接/`.git`/敏感文件，防 SSRF 公开网页读取并隔离于 `untrusted_reference` 标签 | P2 切片 4 已实现并离线验收 |
| FR-P2-06 | Go 独立策略审校层（Policy Gate）：外发意图规范化与稳定 `operation_id`，硬拒绝默认分支/合并/越界写，可选无工具审校模型只能收紧不能放宽，全流程审计落盘 | P2 切片 2 已实现并离线对抗验收 |
| FR-P2-07 | Go 托管 GitHub 写凭据与单次作用域租约代理：AES-256-GCM 独立加密存储，代理校验仓库/分支/草稿 PR 且令牌不进提示词或 worktree，`outcome_unknown` 禁止自动重放 | P2 切片 2 已实现并离线验收 |
| FR-P2-08 | 统一审批流与受管 UI：收件箱置顶 `approval_request`（安静时段不折叠不静默延期）+ 对话/详情审批卡，按设备分页签「执行 Agent」、「对外规则」（仅开放 L0–L2，隐藏 L3）与输入框「执行方」切换菜单 | P2 切片 3 已实现并完成单测、设计门禁与合成浏览器合同验证 |
| FR-P2-09 | 定时触发器支持 L2「准备好草稿并通知批准」，继续拒绝 L3；`RestoreQuarantine` 冷备隔离期冻结变更与外发但保留撤销租约与清除凭据出口 | P2 切片 2–3 已实现并离线验收 |
| FR-P2-10 | 设备连接器主动同步本地 `/adapters` 能力与健康状态至 Go 控制面；授权进入 24 小时到期窗口时向收件箱推送去重 `lease_expiring` 提醒 | P2 切片 4 已实现并离线验收 |
| FR-DL-01 | 首页交代事项后先生成可编辑交办单草稿（含目标、交付形式、顺序步骤、权限、预计时长/调用与假设）；确认前不创建任何执行；临时对话禁止创建事项 | Mate 切片 1 已本地实现并离线验收 |
| FR-DL-02 | 追问最多一轮、最多 3 题，每题带默认答案并支持一键按默认，与交办单同处一卡 | Mate 切片 1–2 已本地实现并离线验收 |
| FR-DL-03 | 交办单确认（`confirm`）走 Go `AdmitAgentDispatch` 确定性准入与 `operation_id` 幂等；拒绝时回到草稿并写明原因；默认分工为外部调研 + 本机编码执行环境 | Mate 切片 1–2 已本地实现并离线验收 |
| FR-DL-04 | 事项聚合交办单、N 个**顺序执行**步骤与交付物；每步保留独立执行方/会话/证据（P3 并行扇出未实现，界面不出现「同时进行」） | Mate 切片 1–2 已本地实现并离线验收 |
| FR-DL-05 | 用户可见状态严格收敛为 5 个（准备中/进行中/等你处理/已交付/已结束）；工程状态仅作 `needs_you` 下原因并附带操作按钮；停止请求为单次发出，确认前不显示已结束 | Mate 切片 1–2 已本地实现并离线验收 |
| FR-DL-06 | 单一 `GET /api/me/attention-queue` 聚合 6 类待处理项（拍板/批准/待答/结果未知/失败或停止中/授权快到期），首页「需要你」、事项抽屉与顶栏铃铛同源同步且按截止时间优先排序 | Mate 切片 2 已本地实现并离线验收 |
| FR-DL-07 | 默认继续仅限 Go 确定性判定合格的决策卡（`choice` + 后续全只读 + 无外发 + 未超预算 + 未点「等我」）；免打扰期间暂停，结束后从头重新计时；默认继续结果标注「未经你确认」且绝不自动采纳 | Mate 切片 3 已本地实现并离线验收 |
| FR-DL-08 | 技术决策交付模板包含结论、把握程度（高/中/低）、理由、分级来源（`external` 强制标 `untrusted_reference` 与「仅供参考」）、分歧/未知与下一步（含下周提醒、已采纳、再改改） | Mate 切片 3 已本地实现并离线验收 |
| FR-DL-09 | 代码改动交付模板包含变更摘要/文件列表/可折叠 diff、DeerMate 独立验证（不采信执行方自述）及待批准外发入口；「再改改」新建带 `parent_item_id` 的草稿且保留原事项 | Mate 切片 3 已本地实现并离线验收 |
| FR-DL-10 | 失败步骤仅列出 Go 准入允许的恢复选项（等设备上线、只读步骤改用云端调研、跳过）；`outcome_unknown` 仅提供核对原结果，绝不自动重放 | Mate 切片 1–2 已本地实现并离线验收 |
| FR-DL-11 | 默认只显示事项与步骤；仅在 5 种情况露出执行方/设备（授权或需用户选、失败或停止/未知、结果冲突、打开「查看过程」审计视图、用户点名执行方） | Mate 切片 1–2 已本地实现并离线验收 |
| FR-DL-12 | 人设统一为 **Mate**；首页/导航改为「首页 / 事项 / 对话 / 提醒 / 关于你」，设置中「执行 Agent」改标「执行环境」；外发批准不设单键快捷键并经 5 秒撤销窗口后再发出请求 | Mate 切片 2–4 已本地实现并本地验收 |

## M1 接口与任务契约

当前接口以 [api.py](../src/deermate/api.py)、[models.py](../src/deermate/models.py) 和 [CLI](../src/deermate/cli.py) 为实现依据。详细运行方法见 [local-worker.md](local-worker.md)。

| 操作 | 当前接口 | 关键约束 |
| --- | --- | --- |
| 存活检查 | `GET /health` | 不含任务内容，不要求 token |
| 能力查询 | `GET /capabilities` | 版本 1；持久 `instance_id`；`remote: false` 描述 Worker 自身的 loopback API |
| 提交/列表/查询 | `POST /tasks`、`GET /tasks`、`GET /tasks/{id}` | 已注册 project ID；幂等键必填；新任务 201，重复任务 200 |
| 事件 | `GET /tasks/{id}/events` | 按游标前进，分页返回；默认与上限均为 100 |
| 补丁 | `GET /tasks/{id}/diff` | 只提供已收集的结果；尚无证据时返回 409 |
| 取消 | `POST /tasks/{id}/cancel` | 请求与确认分离；排队任务可直接取消 |
| 继续 | `POST /tasks/{id}/resume` | 保留 native session；独立幂等键；不确定恢复需要显式确认 |
| 新一轮追问 | `POST /tasks/{id}/continue` | 最新终态父任务；独立幂等键；新子任务共享原生会话/工作区并保留父结果，拒绝输入/审核/恢复状态 |
| 回答问题 | `POST /tasks/{id}/input` | 仅对应存活的受支持表单请求 |

除 `/health` 外，上述业务接口均要求本地 bearer token。当前服务只监听 loopback，不是远程安全网关。

提交内容包含 `project_id`、`prompt` 和 `idempotency_key`。管理员配置的 root、Agent 命令、验证命令与权限来自配置文件，而非模型生成的请求。任务接纳时记录策略快照；运行前策略发生变化则拒绝静默执行。

### 状态语义

完整状态集合见 [State](../src/deermate/models.py)。

| 状态 | 必须表达的含义 |
| --- | --- |
| `queued` / `starting` / `running` | 排队、准备或正在执行；不能据此声明完成 |
| `input_required` | 原生会话中有可处理的待答问题 |
| `cancelling` | 已发出取消请求，尚未确认停止 |
| `cancelled` | 排队任务取消，或执行中断/自有进程停止已确认 |
| `completed` | 原生执行完成、证据收集成功且配置的验证命令返回零 |
| `needs_review` | 没有验证命令、发生权限拒绝或存在需检查的晚到取消 |
| `failed` | 执行、验证、配置、证据收集或时限失败 |
| `recovery_required` | 重启/中断留下不确定结果，未自动重放 |

验证命令返回零只是一条执行记录，不保证测试数量、测试独立性或语义正确性。Agent 可能修改项目中的测试；更强的验收与独立审核属于后续工作。

## 非功能约束

| 编号 | 约束 | 当前边界 |
| --- | --- | --- |
| NFR-001 | 主后端、管理后端、用户登录及前端 API 使用 Go；Python 运行时与 Worker 为明确集成边界 | 迁移见 [专项规格](specs/go-control-plane.md)；原 Python-only 控制端约束已被用户取代 |
| NFR-002 | 不自创加密协议；明确加密端点与中继是否能读明文 | 直接 AsyncSSH 已实现，SSH 两端可读明文；Hermesh MCP 网关可读取其会话；无审计或中继部署声明 |
| NFR-003 | 在模型提示词之外接纳权限，使用明确执行边界 | M1 仅可信本地项目；无多租户/生产隔离承诺 |
| NFR-004 | 正常测试不需要模型凭据；真实模型测试明确标识并限定范围 | 离线协议 fixture、临时 Git 仓库和 opt-in live smoke 已具备 |
| NFR-005 | 保存可复核的状态、事件、补丁和验证记录 | Worker 本地 SQLite；本地 Docker 命名卷与 Gateway 重启保留结果已验证；ACK 云盘实际部署待验收；无总容量配额或通用脱敏保证 |
| NFR-006 | 区分实现、验证、合并和发布，维护可接续文档 | 以 STATUS/EVOLUTION 与 Git/CI 管理；[公开Alpha规格](specs/public-alpha-release.md)已完成v0.1.0-alpha.1实际tag、全SHA、成功CI、校验和与UTC同日发布验收，见[发布收据](verification/public-alpha-release-2026-11-17.json)；托管实例升级独立记录 |
| NFR-007 | 明确平台范围与运行限制 | Worker 支持 macOS/Linux、Python 3.11+；ACK 脚本 Python 3.12+ / Helm 3.18+（3.x），快速配置面向普通 ECS 节点；本地 Compose 实测 Intel Docker Desktop；可选[单机包](specs/single-host-minimal.md)面向预构建 amd64 Linux 镜像，2 核 2 GiB 轻量云主机基础页面/API 和受控整机重启已验收，单次低并发云端模型/家庭 Codex 另有通过证据，不代表容量；暂不支持 Windows |
| NFR-008 | 所有前端遵循统一 Vercel/Geist 风格规范与可访问性基线，React/Go 共用视觉 token | [design.md](../design.md) 为规范；YAML 唯一来源；基础组件/布局/功能分层，禁止功能层原生交互控件与视觉样式；CSS 预算、反例测试、CI/构建门禁和合成浏览器合同，见[组件化规格](specs/frontend-overhaul.md) |
| NFR-009 | 可观测核心使用标准 OTel、默认关闭、无云厂商依赖；正文不采集，异步关联持久化，遥测故障不改变授权与执行 | [可观测规格](specs/vendor-neutral-observability.md)；ARMS 是独立部署后端，验收与发布范围另行记录 |
| NFR-010 | 构建、渲染和验证读取同一 DeerFlow 完整提交锁；缺失/非法锁和不匹配 checkout 在构建或启动前失败，产物记录实际 SHA | [版本锁规范](deerflow-version.md)；历史 ADR/收据保留当时版本，具体交付见 STATUS |
| NFR-011 | 单机备份建立停写后的共同恢复点，离原卷保存并完整验证；只向新隔离空卷恢复，原身份保留，重开前可在冻结派发时补施遗忘/撤权 | [冷备恢复规格](specs/single-host-cold-restore.md)；实现与实际演练分别追踪，不替代外部设备恢复 |

## 验收与证据映射

| 验收编号 | 可观察结果 | 当前证据 |
| --- | --- | --- |
| AC-M1-01 | 幂等键跨服务/存储重启仍返回同一任务；冲突不会创建第二份工作 | [test_store.py](../tests/test_store.py)、[test_api.py](../tests/test_api.py) |
| AC-M1-02 | 修复任务返回 native session、diff 和独立验证输出，原 checkout 保持不变 | [test_worker.py](../tests/test_worker.py)、[live_smoke.py](../scripts/live_smoke.py) |
| AC-M1-03 | 中断与继续复用同一 native session | worker 离线测试及 `live_smoke.py --live --lifecycle` 的既有本地验证记录 |
| AC-M1-04 | 重启后的运行中任务要求显式恢复，不自动创建新原生会话 | store/worker 恢复测试；硬崩溃与跨机器恢复尚未实测 |
| AC-M1-05 | 验证失败、无验证、权限拒绝、超时、异常协议不能伪装成验证成功；进程退出竞态与清理拒绝不能误报停止，未知保留原任务/会话且不自动重放 | [test_worker.py](../tests/test_worker.py)、[test_rpc.py](../tests/test_rpc.py) |
| AC-M1-06 | 无 token、非本地主机、浏览器来源、超大请求或任意执行命令被拒绝 | [test_api.py](../tests/test_api.py) |
| AC-M2-01 | DeerFlow 提交后返回稳定任务 ID，后台查询与取消不依赖模型记忆 | 本地及 SSH 两种实际 Gateway 路径通过：SQL/进程重启、原始查询/取消、Worker 失联恢复；模型选工具由测试入口代替，见[M2.3](specs/m2-gateway-ssh-demo.md) |
| AC-M2-02 | 远程断线、重连、撤权和取消状态真实可见，未知副作用不重放 | SSH 协议及完整 Gateway 链路的同机 fixture 范围通过；撤权后不假称已取消、恢复授权后确认先前取消，且无新原生会话/轮次；另有实际云端受限账号/家庭反向链路断线恢复与只读核对，见[家庭链路](specs/m2-home-reverse-link.md)；实际到期仍待观察。基础 fixture 见[M2.2](specs/m2-ssh-worker.md)与[M2.3](specs/m2-gateway-ssh-demo.md) |
| AC-M2-03 | 本地容器服务可登录，经 SSH 调用真实 Codex 并返回独立验证；重启保留结果，重复请求不重复执行 | [M2.5 规格](specs/m2-local-docker.md)、[本地 Docker 指南](local-docker.md)、[真实验收收据](verification/local-docker-2026-10-26.json)；模型选工具由本地管理员/key 入口替代 |
| AC-M2-04 | 同一聊天连续追问使用同一个原生 session/workspace，每轮独立跟踪与验证，保留父结果且不重放 | [多轮规格](specs/m2-codex-conversation.md)、[真实三轮收据](verification/codex-conversation-live-2026-10-29.json) |
| AC-P2-01 | Codex 平移为契约 v1 适配器后保持既有行为与兼容别名 | [test_adapters.py](../tests/test_adapters.py)、[test_worker.py](../tests/test_worker.py)（离线通过） |
| AC-P2-02 | 清单缺失字段、未知能力或版本不符均被 Go 与 Python 校验拒绝 | [test_adapters.py](../tests/test_adapters.py)、[agent_adapters_test.go](../backend/internal/controlplane/agent_adapters_test.go)（离线通过） |
| AC-P2-03 | Go 准入纯函数结果确定，未知能力拒绝为 `invalid_request`，不满足能力返回 `capability_mismatch` 且绝不降级 | [agent_adapters_test.go](../backend/internal/controlplane/agent_adapters_test.go)（离线通过） |
| AC-P2-04 | Claude Code、Gemini CLI、Qoder CLI 各自完成「改代码 → diff → 独立验证」一轮并支持会话续接 | 离线 fixture 已通过：[test_claude_and_research.py](../tests/test_claude_and_research.py)、[test_acp_adapters.py](../tests/test_acp_adapters.py)；真实在线物理 CLI 收据待单独授权分别补采 |
| AC-P2-05 | 只读调研适配器零 `subprocess`/Shell、不分配可写 worktree、直接 `validate()` 抛 `PermissionError`，拒绝越界/符号链接/`.git`/`.env` 与非公网 SSRF | [test_claude_and_research.py](../tests/test_claude_and_research.py)（AST + 运行时离线通过） |
| AC-P2-06 | 所有外发动作经 Policy Gate 规范化，硬拒绝项无法被任何等级或审校模型放宽 | [policy_gate_test.go](../backend/internal/controlplane/policy_gate_test.go)、[test_policy_review.py](../tests/test_policy_review.py)（离线通过） |
| AC-P2-07 | L2 审批流：收件箱与对话卡同源状态、过期视为拒绝、批准后按 `operation_id` 幂等执行 | [policy_gate_test.go](../backend/internal/controlplane/policy_gate_test.go)、[p2-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/p2-surfaces.dom.test.tsx)（离线与合成浏览器通过） |
| AC-P2-08 | 令牌不进提示词、worktree、转录或日志；单次作用域租约到期或范围不符即失效 | [policy_gate_test.go](../backend/internal/controlplane/policy_gate_test.go)（离线通过） |
| AC-P2-09 | 恶意 Issue 注入、伪造回执、重复外发、中断 `outcome_unknown`、冷备冻结与只读越权等对抗场景均离线拦截 | [policy_gate_test.go](../backend/internal/controlplane/policy_gate_test.go)（离线通过） |
| AC-P2-10 | 受管新页面通过设计门禁、CSS 预算（`1025/1100`）、六态与五宽双主题浏览器合同 | `design_gate.py`、`verify_frontend_contracts.cjs` 144 项（切片 3 已记录通过） |
| AC-P2-11 | ACP/Claude 出现 bypass/yolo 参数或运行期切换即拒绝；ACP worktree 外文件读写、`.git` 写入与 `terminal/*` 均被拒并审计；`allow_session` 不向对端回传 `allow_always` | [test_acp_adapters.py](../tests/test_acp_adapters.py)、[test_claude_and_research.py](../tests/test_claude_and_research.py)（离线通过） |
| AC-DL-01 | 首页交代事项先出交办单草稿；确认前不创建执行；临时对话拒绝创建 | [delegation_test.go](../backend/internal/controlplane/delegation_test.go) `TestDelegationDraftAndBriefRules`（离线通过） |
| AC-DL-02 | 追问最多一轮、最多 3 题，每题含默认答案并支持一键按默认 | [delegation_test.go](../backend/internal/controlplane/delegation_test.go)、[mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)（离线通过） |
| AC-DL-03 | 重复点击「就这么办」（同一 `operation_id`）只产生一个事项并走 Go 确定性准入 | [delegation_test.go](../backend/internal/controlplane/delegation_test.go) `TestDelegationConfirmIdempotencyAndAdmission`（离线通过） |
| AC-DL-04 | 步骤按顺序执行，界面不出现「同时进行」（并行扇出仍属 P3 规划） | [mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)、[p3-mate-delegation-items.md](specs/p3-mate-delegation-items.md)（离线通过） |
| AC-DL-05 | 用户可见状态仅 5 个；工程状态仅作 `needs_you` 下原因并带操作按钮；单次停止无重发 | [delegation_test.go](../backend/internal/controlplane/delegation_test.go) `TestDelegationFiveStatesAndStopSemantics`、[mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)（离线通过） |
| AC-DL-06 | 首页「需要你」、事项抽屉与顶栏铃铛共用 `GET /api/me/attention-queue`，结束项自动移出 | [delegation_test.go](../backend/internal/controlplane/delegation_test.go) `TestAttentionQueueUnifiedAndSorting`、`TestDefaultContinueAndSwitchToBPreservesOldResult`（离线通过） |
| AC-DL-07 | 合格决策卡展示截止时间（分钟级非秒表）；免打扰暂停并在结束后重计；不合格或「等我」隐藏倒计时 | [delegation_test.go](../backend/internal/controlplane/delegation_test.go) `TestQuietHoursPauseAndFullRestart`、[mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)（离线通过） |
| AC-DL-08 | Go `EvaluateDefaultContinue` 拒绝写入、外发、超预算、「等我」与非决策卡默认继续 | [delegation_test.go](../backend/internal/controlplane/delegation_test.go) `TestDefaultContinueGateAdversarial`（离线通过） |
| AC-DL-09 | 默认继续交付显式标注「未经你确认」且绝不自动采纳；改选保留旧结果快照 | [delegation_test.go](../backend/internal/controlplane/delegation_test.go) `TestDefaultContinueAndSwitchToBPreservesOldResult`、[mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)（离线通过） |
| AC-DL-10 | 技术决策交付含结论、把握度、理由、来源（外部来源强制 `untrusted_reference` 与「仅供参考」） | [delegation_test.go](../backend/internal/controlplane/delegation_test.go) `TestDeliverableTrustAndIndependentVerification`、[mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)（离线通过） |
| AC-DL-11 | 代码改动交付的验证仅采信 DeerMate 独立重跑，不采信执行方自述 | [delegation_test.go](../backend/internal/controlplane/delegation_test.go) `TestDeliverableTrustAndIndependentVerification`、[mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)（离线通过） |
| AC-DL-12 | 失败卡仅列出 Go 准入可用恢复选项（等上线、只读调研回退、跳过） | [delegation_test.go](../backend/internal/controlplane/delegation_test.go)、[mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)（离线通过） |
| AC-DL-13 | `outcome_unknown` 仅提供「核对原结果」，绝不自动重试；批准外发无单键快捷键且经 5 秒撤销窗口 | [mate-model.test.ts](../frontend/overlay/tests/unit/deermate/mate-model.test.ts)、[mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)（离线通过） |
| AC-DL-14 | 默认视图隐藏执行方名称，仅 5 种规定场景露出；界面通过设计门禁与 5 宽双主题合成浏览器合同 | [mate-model.test.ts](../frontend/overlay/tests/unit/deermate/mate-model.test.ts)、[mate-surfaces.dom.test.tsx](../frontend/overlay/tests/unit/deermate/mate-surfaces.dom.test.tsx)、[design_gate.py](../scripts/design_gate.py)、[verify_frontend_contracts.cjs](../scripts/verify_frontend_contracts.cjs)（本地待本轮复核汇总；真实模型多步未跑） |

上述文件是证据入口，不表示每项已覆盖所有边界。当前跑过哪些命令、对应哪个代码版本，以 [STATUS.md](STATUS.md) 为准。

M2.1 的具体映射、取消确认预算、错误与结果边界见[功能规格](specs/m2-deerflow-task-bridge.md)；配置步骤见 [DeerFlow 接入指南](deerflow.md)。桥接暴露三个后台任务工具 `submit_task`、`get_task_status`、`cancel_task` 及只读 `check_worker_connection`，不直接读取数据库或持有执行进程。表单、review 和 recovery 映射为需要处理的状态，继续使用既有本地 CLI 完成决策。

连接预检 `deermate ... doctor` / `check_worker_connection` 使用既有凭据和注册权限验证连接、身份与协议，不创建任务。时间点上的 `reachable` 不代表原生执行准备完成或授权派单；受阻不表示任务已停止。契约、错误码、期限和验收标准见 [M2 预检规格](specs/m2-worker-preflight.md)。

真实模型验收通过正式 HTTP run 触发，不用 submit shim；云端聊天、本地派单和实际云到家庭模型派单/真实 Codex/独立测试/通知的证据分开保存。验收器在发送前保存稳定身份，超时后只读核对，不自动重放；图步骤不等于成本配额。见[真实模型规格](specs/m2-secretary-live-dispatch.md)与[验收指南](secretary-acceptance.md)。

M2.2 将同一 API 通过管理员注册的 SSH 连接使用；远程 MCP 句柄为 `instance_id:task_id`，本地 ID 不变。所有操作先检查注册权限与 Worker 身份，撤权不代表已接纳任务停止。配置、轮换和撤权窗口见 [SSH 指南](ssh-worker.md)与 [ADR 0004](decisions/0004-ssh-loopback-transport.md)。

## 变更管理

行为变化先更新相关需求/验收；跨服务功能使用[变更规格模板](specs/TEMPLATE.md)。重要架构选择写 ADR，完成阶段更新 STATUS 和 roadmap，重要结果追加到 EVOLUTION。不要用新增文档替代实际验证，也不要把模型输出当作合并或发布凭证。
