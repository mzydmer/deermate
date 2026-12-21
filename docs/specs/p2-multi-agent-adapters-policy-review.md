# P2 规格设计：开放多 Agent 适配接入与 Go 独立策略审校层

- **Status:** Implemented（切片 1–5 均已实现并通过本地离线测试与契约验证；真机在线 Claude Code / Gemini CLI / Qoder CLI 实跑收据与托管实例部署仍待单独授权验收）
- **Phase:** P2（对应 [技术架构与演进路线](../product/technical/architecture.md)、[编排与执行](../product/technical/orchestration.md)、[定时任务提醒与主动提醒演进](../product/technical/proactive-scheduling.md)；roadmap M3 / M5 的相关验收项）
- **Requirement IDs:** 已在 [SPEC.md](../SPEC.md) 登记 `FR-P2-01` ~ `FR-P2-10` 与 `AC-P2-01` ~ `AC-P2-11`；沿用 `NFR-003`（提示词之外的权限与执行边界）、`NFR-004`（离线测试，真实模型测试单独标识）、`NFR-005`（可复核记录）、`NFR-008`（前端规范）、`NFR-009`（可观测）
- **Updated:** 2026-12-21
- **Base:** `main` @ `519cf8e`
- **Scope Summary:** 本文档覆盖 P2 的**技术改造**（Agent 适配契约 v1、Worker 适配器注册表、Go 能力准入、Go 策略审校层与凭据代理、审批流接入 P1 收件箱）、**产品与交互设计**（执行 Agent 管理、对话内执行方选择、审批卡片、自动化等级 L0–L3）与**前端架构**。全部 9 项关键决策与交互稿评审结论已确认（见第 9 节）。

---

## 1. 目标、范围与核心原则

### 1.1 要解决的问题

1. **执行面事实上只绑定一个 Agent**：Worker 的 `self.adapters: dict[str, CodexAdapter]`（`src/deermate/worker.py`）与 Router 工具 `continue_codex`（`src/deermate/deerflow_tools.py`）把执行器类型写死在代码与提示词里。产品定位是「多 Agent 秘书」，但新接入任何执行器都要改 Worker 主循环、Router 工具、部署断言和前端文案。
2. **缺少统一的外发动作审校**：当前安全依赖设备授权（`deermate_agent_grants`）、worktree 边界和人工确认，没有一个独立于执行 Agent、由 Go 统一裁决的「推分支 / 开 PR / 发消息 / 外部写请求」审校点。P1 因此把触发器自动化上限锁在 L0/L1。
3. **凭据随执行环境暴露**：执行 Agent 需要的 GitHub 等令牌目前由设备本地环境提供，DeerMate 无法按单次操作限定范围、到期回收和审计。

### 1.2 P2 范围与边界

| 维度 | P2 包含（In Scope） | P2 不包含（留待 P3 或之后） |
| --- | --- | --- |
| 适配契约 | Agent Adapter Contract v1：能力声明、原生会话根、事件流、中断/停止确认语义、产物与证据边界、独立验证钩子 | 契约的跨语言 SDK 发布、第三方市场 |
| 已接入 Agent | Codex 迁移为首个契约适配器（行为不变）；新增 **Claude Code**（原生流式接入）、**Gemini CLI** 与 **Qoder CLI**（共用一个通用 ACP 适配器，按配置区分）、**只读调研 Agent**（无写权限）——决策 1 已确认 | DSH 等其他 ACP Agent 的正式验收（通用 ACP 适配器可直接复用，但不在 P2 承诺）、浏览器执行器、macOS 桌面执行器、Hermesh 桥 |
| 路由与准入 | Go 侧按「能力 × 设备 × 授权 × 白名单」确定性准入；Router 用通用工具选择执行方 | Supervisor 多 Agent 有界扇出 DAG（P3） |
| 策略审校 | Go 独立 Policy Gate：外发动作分类、确定性规则、可选无工具审校模型、`allow / require_approval / deny`、审计表 | 组织级多人审批、外部策略引擎（OPA 等） |
| 凭据 | Go 凭据代理：按操作租约注入，不进提示词、不落 worktree；首个提供方 GitHub | 云厂商 KMS、多提供方统一 Vault |
| 自动化等级 | P1 触发器从 L0/L1 扩展到 **L2 草稿待批准**；L3 代码路径先实现但界面隐藏（已确认，见第 9 节决策 3） | 无人值守批量外发 |
| 审批入口 | 审批请求进入 P1 收件箱（新类型 `approval_request`）+ 对话内审批卡 | 站外推送审批（P3 多渠道） |
| 设备 | 设备上报适配器能力与健康状态；租约到期提醒进收件箱 | NAT 穿透、通用设备注册产品化（见决策 6） |

### 1.3 必须守住的六条架构红线

1. **Go 控制面唯一权威**：适配器登记、能力准入、策略裁决、审批状态、凭据租约全部由 Go + SQLite 持有；Python Router、Worker 和执行 Agent 只能提交「意图」，不能自行判定放行。
2. **外部文本不提权**：Issue、网页、邮件、其他 Agent 的输出只作为数据进入审校；不得改变授权、白名单或自动化等级。`assessor` 通道继续无工具。
3. **凭据不进提示词、不进 worktree**：执行 Agent 只拿到短时、单操作范围的代理句柄；令牌明文只存在于 Go 进程内存与出站请求中。
4. **不绑定单一执行器**：产品文案、工具名、数据模型使用 `agent` / `adapter` 通用词；具体 Agent 名称只出现在适配器清单和展示名里。
5. **身份与幂等不变**：一个对话仍对应一个原生会话根；切换执行方需新建子会话并显式标注，不伪造替代会话；不确定的中断要求显式恢复，审批通过后的外发动作按 `operation_id` 幂等，绝不盲目重放。
6. **声明不等于证据**：Agent 的「已完成 / 已推送」声明不能代替回执；外发动作的完成状态以 Go 代理实际收到的上游响应为准。取消请求不等于取消确认。

---

## 2. 技术改造 A：Agent Adapter Contract v1

### 2.1 能力清单（Manifest）

每个适配器随 Worker 安装，启动时向 Go 上报一份只读清单，Go 校验后入库：

```yaml
id: claude-code            # 稳定标识，小写
display_name: Claude Code
contract_version: 1
kind: coding               # coding | research | browser | desktop
capabilities:              # 能力标签，准入按标签匹配
  - code.read
  - code.write.worktree
  - shell.worktree
  - session.resume
write_scope: worktree      # none | worktree
session_model: native_root # native_root | stateless
interrupt: confirmed       # confirmed | best_effort | none
outbound_actions: []       # Agent 自身不直接外发；外发统一走 Go 代理
evidence:
  diff: true
  transcript: bounded
  validation_hook: true
runtime:
  binary: claude           # 设备本地探测项，仅用于健康检查
  min_version: "x.y"
```

- `write_scope=none` 的适配器（只读调研）在 Worker 侧不分配可写 worktree，Go 侧准入也拒绝任何写类意图。
- 清单是**能力上限**，不是授权：实际可用能力 = 清单 ∩ 设备授权（`deermate_agent_grants`）∩ 用户启用状态。

### 2.2 Python 侧：适配器协议与注册表

新增 `src/deermate/adapters/`：

| 文件 | 职责 |
| --- | --- |
| `base.py` | `AgentAdapter` 协议：`start / run / answer / interrupt / validate / close`，与现有 `CodexAdapter` 方法一一对应，保证迁移零行为变化 |
| `registry.py` | 按 `id` 注册与发现；启动时探测本机二进制与版本，生成健康状态 |
| `codex.py` | 由现 `src/deermate/codex.py` 平移，保留旧模块导入别名一个版本周期 |
| `claude_code.py` | 新适配器，使用其官方非交互流式输出模式；权限请求映射到既有「原生权限/表单请求」通道，不自动应答 |
| `acp.py` | **通用 ACP 客户端适配器**（JSON-RPC 2.0 over stdio）：`initialize → session/new → session/prompt`，消费 `session/update` 事件流，处理 `session/request_permission`、`fs/read_text_file`、`fs/write_text_file`；同一份代码服务 Gemini CLI 与 Qoder CLI |
| `profiles/gemini.yaml`、`profiles/qoder.yaml` | ACP 启动配置：命令与参数（`gemini --acp`、`qoder --acp`，以设备上 `--help` 实测为准）、版本探测、能力映射、登录状态检测方式 |
| `research.py` | 只读调研：仅允许受控网页读取与只读仓库访问，无 shell、无写盘 |

Worker 改动：`self.adapters: dict[str, AgentAdapter]`；任务记录新增 `adapter_id`，旧记录默认 `codex`。

### 2.2.1 ACP 适配器的安全约束（Gemini CLI / Qoder CLI）

ACP 让客户端（这里是 DeerMate Worker）代理 Agent 的文件读写与权限请求，这正好落在 DeerMate 的执行边界上：

1. **文件代理只放行工作目录**：`fs/read_text_file` / `fs/write_text_file` 的路径先规范化（解析符号链接），越出授权 worktree 一律返回错误，不弹窗询问；`write_scope=none` 时写请求全部拒绝。
2. **权限请求不自动应答**：`session/request_permission` 转成对话内的权限卡（见交互稿 4），只有用户能点「允许」；超时视为拒绝。Worker 不使用任何「跳过权限 / bypass / yolo」会话模式，启动参数里出现此类模式时健康检查直接判为 `error`。
3. **终端能力**：P2 不向 ACP Agent 声明客户端 `terminal/*` 能力；Agent 自带的命令执行仍受其权限请求约束，并只在 worktree 内运行。
4. **回合边界**：一个 `session/prompt` 的最终响应（stop reason）才算回合结束；中断走 `session/cancel`，只有收到最终响应才标记「已停止」，否则显示「停止请求已发出，等待确认」。
5. **会话连续性**：`session/new` 返回的 sessionId 作为原生会话根保存；Agent 不支持恢复会话时，清单 `session_model=stateless`，追问会新开会话并在界面明确标注，不伪装成同一会话。
6. **登录凭据**：Gemini、Qoder 的登录态留在设备上由各自 CLI 管理，DeerMate 不读取、不复制；状态页只显示「已登录 / 需要登录」。

### 2.2.2 三个新编码 Agent 的接入方式对比

| | Claude Code | Gemini CLI | Qoder CLI |
| --- | --- | --- | --- |
| 接入方式 | 原生非交互流式输出 | 通用 ACP 适配器 | 通用 ACP 适配器 |
| 会话续接 | 支持（按会话 ID 续接） | 以设备实测为准 | 以设备实测为准 |
| 权限请求 | 映射到对话权限卡 | `session/request_permission` → 权限卡 | 同左 |
| 文件读写 | Agent 自身执行，限定在 worktree 工作目录 | 经 ACP 文件代理，Worker 校验路径 | 同左 |
| 登录 | 设备本地 | 设备本地 | 设备本地 |
| live 验收 | 需单独授权、消耗额度 | 同左 | 同左 |

Claude Code 也可通过社区 ACP 桥接入；P2 采用官方原生非交互流式模式，避免多一层第三方依赖（已确认，见第 9 节决策 8）。

### 2.3 Router 工具：通用化与兼容

- 新工具 `continue_agent(message, task?)`：在同一对话、同一原生会话根上追问，执行方由任务记录决定，Router 不需要知道具体 Agent。
- 新工具 `dispatch_agent(goal, capabilities[], prefer?)`：提交新的执行意图；`prefer` 只是偏好，最终执行方由 Go 准入决定并回显。
- `continue_codex` 保留为兼容别名一个版本周期（内部转发到 `continue_agent`），见决策 5。
- `runtime_config()` 的工具组 `deermate` 增加上述工具；`tests/test_ack_deploy.py` 与 Helm 断言须同步更新。

### 2.4 Go 侧：登记与确定性准入

新增两张表（短写事务、WAL，与现有 `deermate_*` 一致）：

```sql
CREATE TABLE IF NOT EXISTS deermate_agent_adapters(
  device TEXT NOT NULL, adapter TEXT NOT NULL, owner TEXT NOT NULL,
  manifest TEXT NOT NULL,          -- 校验后的 JSON
  health TEXT NOT NULL,            -- ready | missing_binary | version_low | error
  enabled INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL,
  PRIMARY KEY(device, adapter));
CREATE TABLE IF NOT EXISTS deermate_dispatch_decisions(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, thread_id TEXT NOT NULL,
  request TEXT NOT NULL, chosen TEXT, reason TEXT NOT NULL, created INTEGER NOT NULL);
```

准入算法（纯函数，可单测）：

1. 过滤：`enabled=1`、`health=ready`、设备在线且授权有效、清单能力 ⊇ 请求能力。
2. 排序：用户偏好 > 当前对话已有执行方（保持会话连续） > 用户默认 > 清单 `id` 字典序（保证确定性）。
3. 无候选时返回 `not_admitted` 和白话原因（如「没有在线设备安装了能写代码的 Agent」），绝不降级成其他能力。
4. 决策写入 `deermate_dispatch_decisions`，并复用现有 `native` 通道与预算（`native_budget`）。

---

## 3. 技术改造 B：Go 独立策略审校层（Policy Gate）

### 3.1 外发动作模型

执行 Agent 不直接持有外发能力。所有外发动作以「意图」形式提交给 Go：

| 动作类型 `action_kind` | 示例 | 默认风险 |
| --- | --- | --- |
| `vcs.push_branch` | 推送 `deermate/*` 前缀分支 | 中 |
| `vcs.open_pr` | 在白名单仓库开 PR（草稿） | 中 |
| `vcs.comment` | 在 Issue/PR 下评论 | 中 |
| `vcs.merge` / `vcs.push_default` | 合并或推送默认分支 | 高（P2 一律 `deny`） |
| `http.write` | 对外 POST/PUT/DELETE | 高 |
| `message.send` | 发邮件/IM | 高（P2 无提供方，保留类型） |
| `fs.write_outside_worktree` | worktree 外写文件 | 高（一律 `deny`） |

### 3.2 裁决流程

```mermaid
flowchart LR
  A["执行 Agent 提交外发意图"] --> B["Go 规范化与签名 operation_id"]
  B --> C{"确定性规则"}
  C -- "deny" --> X["拒绝并记录"]
  C -- "allow (L3 白名单内)" --> E["凭据代理执行"]
  C -- "需要审校" --> D["无工具审校模型(可选)"]
  D --> F{"自动化等级"}
  F -- "L2 或审校存疑" --> G["收件箱/对话审批卡"]
  G -- "批准" --> E
  G -- "拒绝/过期" --> X
  E --> H["上游回执 → 证据 → 审计"]
```

1. **规范化**：Go 把意图规范成稳定结构（仓库、分支、目标、diff 摘要哈希），计算 `operation_id = hash(owner, thread, action_kind, target, payload_digest)`，相同 `operation_id` 只执行一次。
2. **确定性规则（总是先跑）**：硬拒绝清单（3.1 中「一律 deny」项）、仓库白名单、分支前缀、单日次数上限、`RestoreQuarantine` 期间全部冻结。
3. **审校模型（可选，见决策 2）**：新开无工具、全新上下文的审校调用，输入只有规范化意图与 diff 摘要，外部文本以引用块标注为不可信。输出受限枚举 `allow / require_approval / deny` + 一句理由。审校模型**只能收紧，不能放宽**确定性规则的结论。
4. **自动化等级**：L0 只记录；L1 提醒；L2 生成草稿并等待批准；L3 仅在「用户显式白名单 + 确定性规则 allow + 审校 allow」三者同时成立时自动执行。
5. **审批**：生成收件箱项 `approval_request`，带过期时间（默认 24 小时），过期视为拒绝；批准/拒绝记录操作者与时间。
6. **执行**：凭据代理按单次租约执行，回执写入证据；网络中断等不确定结果标记 `outcome_unknown`，需要用户显式「查看并重试」，不自动重放。

### 3.3 数据模型

```sql
CREATE TABLE IF NOT EXISTS deermate_policy_rules(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL,
  action_kind TEXT NOT NULL, target_pattern TEXT NOT NULL,
  level TEXT NOT NULL CHECK(level IN ('L0','L1','L2','L3')),
  daily_limit INTEGER NOT NULL DEFAULT 5,
  enabled INTEGER NOT NULL DEFAULT 1, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS deermate_policy_decisions(
  operation_id TEXT PRIMARY KEY, owner TEXT NOT NULL,
  thread_id TEXT, work_id TEXT, adapter TEXT,
  action_kind TEXT NOT NULL, intent TEXT NOT NULL,
  rule_verdict TEXT NOT NULL, review_verdict TEXT, review_reason TEXT,
  state TEXT NOT NULL,   -- pending_approval | approved | denied | expired | executing | done | outcome_unknown
  decided_by TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS deermate_credential_leases(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, provider TEXT NOT NULL,
  operation_id TEXT NOT NULL, scope TEXT NOT NULL,
  expires INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
```

- 凭据本体沿用 Go 现有密钥存储方式加密保存，不新增明文列；`deermate_credential_leases` 只记录租约元数据。
- 状态转换只能前进；`done` 必须有上游回执，`outcome_unknown` 只能由用户操作离开。

### 3.4 凭据代理

- 首个提供方：GitHub（用户通过受支持的授权流程保存令牌，不在对话里粘贴）。
- 执行 Agent 侧只看到 `deermate-proxy` 句柄（例如受控 git credential helper 或代理端点），句柄绑定 `operation_id`，单次使用、默认 10 分钟过期。
- 代理只放行与已批准意图完全匹配的请求（仓库、分支、方法、路径）；不匹配即拒绝并记审计。

### 3.5 独立复核（fresh-context review）

- 编码类任务完成后，可选由另一个适配器（或同一适配器的新会话）在**只读**模式下复核 diff，输出结论附在工作卡上。
- 复核方没有合并、推送权限；复核结论只作为审批卡的参考信息，不自动放行。

### 3.6 与 P1 的衔接

- 收件箱 `source_kind` 新增 `approval_request`、`lease_expiring`；沿用 P1 的安静时段与每日上限，但 **审批请求不计入折叠**（否则会静默过期），安静时段内只显示不打扰。
- 触发器 `AutonomyLevel` 从 `L0 | L1` 扩展为 `L0 | L1 | L2`（L3 代码路径先实现但在界面隐藏，见第 9 节决策 3）；P1 的 `reminder_only` 等模式不变。

---

## 4. 技术改造 C：设备能力上报与租约可观测（轻量）

- 复用现有配对与授权表（`deermate_agent_devices / pairs / grants / requests`），连接守护进程在心跳中附带适配器清单与健康状态，写入 `deermate_agent_adapters`。
- 授权租约到期前 24 小时生成 `lease_expiring` 收件箱项；设备离线超过阈值在「执行 Agent」页显示为「离线」，准入自动排除。
- 不在 P2 引入 NAT 穿透或新的注册流程（见决策 6）。

---

## 5. 产品与交互设计

### 5.1 信息架构

| 位置 | 变化 |
| --- | --- |
| 设置 → **执行 Agent**（新页） | 列出每台设备上可用的 Agent：名称、能做什么（白话能力）、状态（可用 / 未安装 / 版本过低 / 离线）、启用开关、设为默认 |
| 设置 → **外发规则**（新页） | 按动作类型配置自动化等级与每日上限；默认全部为 L2 |
| 对话 | 执行开始时显示一行「由 Claude Code 在 MacBook 上处理」；**仅**在输入框「执行方」菜单里切换（切换会新建子会话并提示），任务卡头部不放切换入口 |
| 收件箱 | 新增「待你批准」分组，置顶 |
| 工作卡 | 增加「执行方」「复核结论」「外发记录」三个字段 |

### 5.2 审批卡（收件箱与对话共用组件）

- 标题用结果描述：「推送分支 `deermate/fix-login` 到 mzydmer/deermate」。
- 正文三行：谁发起（执行 Agent + 对话链接）、改了什么（文件数 / 行数 + 展开 diff 摘要）、审校意见（一句话，若有）。
- 操作：**批准** / **拒绝** / **在对话中查看**；过期时间以相对时间显示。
- 批准后卡片变为「执行中」→「已完成（附链接）」或「结果未确认，去查看」，不显示「成功」直到收到回执。

### 5.3 自动化等级的白话文案

| 等级 | 用户看到的说法 |
| --- | --- |
| L0 | 只记下来，不提醒 |
| L1 | 提醒我，我自己处理 |
| L2 | 先准备好，等我点头再发 |
| L3 | 在我允许的范围内直接做，事后告诉我 |

文案统一收口到 `i18n/copy.ts`，遵循 `shuorenhua` 风格；不出现「策略引擎」「沙箱」「凭据代理」等内部词，必要时在帮助气泡里解释。

### 5.4 六态

执行 Agent 页、外发规则页、审批卡均覆盖：加载、空（「还没有可用的执行 Agent，先在设备上安装并连接」+ 跳转指引）、正常、部分可用（有设备离线）、错误（可重试）、只读（冷备审核期，操作禁用并说明原因）。

---

## 6. 前端架构与工程约束

- 目录：`components/deermate/agents/`（执行 Agent 页）、`components/deermate/policy/`（外发规则页、审批卡）；审批卡放 `patterns/approval-card.tsx` 供收件箱与对话复用。严格遵守 `ui/` → `patterns/` → 业务层单向依赖，业务层不写原生交互控件与视觉样式。
- 复用现有 token 与组件；如需新状态色仅使用 design.md 已有语义 token。CSS 预算维持 ≤ 1100（当前 1025），预计新增 ≤ 40。
- 新页面走现有 SSR/水合约束，首屏不拉 diff 全文；diff 摘要按需展开加载。
- 必跑：`python scripts/design_gate.py`、`python scripts/sync_design_tokens.py --check`、overlay 单测、五宽 × 双主题截图。

---

## 7. 威胁模型与对抗测试

| 威胁 | 缓解 | 测试 |
| --- | --- | --- |
| 恶意 Issue 诱导 Agent 推送到默认分支 | 默认分支一律 deny；审校只能收紧 | 注入样例 Issue，断言 `deny` 与审计记录 |
| Agent 输出伪造「已批准」或「已推送」 | 状态只认 Go 表与上游回执 | 构造伪造输出，断言工作卡不显示完成 |
| 提示词中套取令牌 | 令牌不进提示词/worktree，句柄单次有效 | 扫描 worktree 与转录无令牌；过期句柄调用被拒 |
| 重复提交同一外发 | `operation_id` 幂等 | 并发提交同意图，仅一次上游调用 |
| 审批后网络中断 | `outcome_unknown`，不自动重放 | 模拟超时，断言无二次调用 |
| 冷备审核期外发 | `RestoreQuarantine` 冻结 | 断言全部动作 `deny` 且说明原因 |
| 只读 Agent 越权写入 | `write_scope=none` 双端拒绝 | 只读适配器提交写意图被拒 |

---

## 8. 验收标准与实施切片

### 8.1 验收标准

| ID | 标准 |
| --- | --- |
| AC-P2-01 | Codex 迁移为契约适配器后，现有离线测试与 Go cutover 验证全部通过，行为与 `519cf8e` 一致 |
| AC-P2-02 | 适配器清单校验：缺字段、未知能力、`contract_version` 不符时拒绝入库并给出原因 |
| AC-P2-03 | 准入纯函数在相同输入下结果确定；无候选时返回 `not_admitted`，不降级 |
| AC-P2-04 | Claude Code、Gemini CLI、Qoder CLI 三个适配器各自在本地设备完成「改代码 → 生成 diff → 独立验证」一轮，证据可追溯；ACP 协议层另有离线 fixture 覆盖握手、事件流、权限请求、文件代理越界拒绝和取消确认（真实运行需单独授权的 live 收据，分 Agent 记录，不互相替代） |
| AC-P2-05 | 只读调研适配器无法获得可写 worktree 或 shell |
| AC-P2-06 | 所有外发动作经过 Policy Gate；硬拒绝项无法通过任何等级或审校放行 |
| AC-P2-07 | L2 审批流：收件箱与对话卡状态一致，过期视为拒绝，批准后幂等执行 |
| AC-P2-08 | 令牌不出现在提示词、worktree、转录、日志；租约到期即失效 |
| AC-P2-09 | 第 7 节全部对抗测试离线通过 |
| AC-P2-10 | 新页面通过 design gate、CSS 预算、六态与五宽双主题检查；文案无单一 Agent 绑定表述 |
| AC-P2-11 | ACP 会话中出现 bypass/yolo 类权限模式时适配器拒绝启动；Agent 发起的 worktree 外文件读写全部被拒并记审计 |

### 8.2 分步实施（5 个可独立验证的切片）

1. **切片 1：契约与 Codex 迁移**（无用户可见变化）— `adapters/` 协议、注册表、Codex 平移、`continue_agent` + 兼容别名、Go `deermate_agent_adapters` 与准入纯函数；更新 `tests/test_ack_deploy.py` 与 Helm 断言。
2. **切片 2：Policy Gate 与凭据代理**（后端）— 三张策略表、规则引擎、审校模型开关、GitHub 代理、对抗测试。
3. **切片 3：审批与界面**— 收件箱 `approval_request`、审批卡、执行 Agent 页、外发规则页、对话权限卡与执行方切换、触发器 L2。
4. **切片 4：Claude Code 与只读调研**— 原生流式适配器、只读适配器；设备能力上报与租约提醒。
5. **切片 5：通用 ACP 适配器 + Gemini CLI + Qoder CLI**— ACP 客户端、文件代理、权限映射、两份配置；离线 fixture 先行，live 收据分别授权；文档与 SPEC 登记。

每个切片单独提交、单独跑对应验证（Go 四件套、Python ruff/pytest/wheel、前端 gate），并按文档政策更新 STATUS / EVOLUTION / 产品文档。

---

## 9. 已确认的关键设计决策（全部拍板）

1. ~~首批新增 Agent~~ **已确认（2026-12-15）**：Claude Code、Gemini CLI、Qoder CLI 都纳入 P2，外加只读调研 Agent。Gemini 与 Qoder 共用通用 ACP 适配器。
2. ~~审校器形态~~ **已确认（2026-12-15）**：确定性规则为主 + 可选无工具审校模型（默认关闭，只能收紧不能放宽）。
3. ~~L3 是否在 P2 开放~~ **已确认（2026-12-15）**：P2 最高开放到 L2；L3 代码路径先实现但界面隐藏、默认不可选，跑满一个版本审计数据后再开放。
4. ~~审批入口~~ **已确认（2026-12-15）**：收件箱 + 对话内审批卡两处（共用组件、同一状态源）。
5. ~~`continue_codex` 兼容策略~~ **已确认（2026-12-15）**：新增 `continue_agent`，`continue_codex` 作为兼容别名保留一个版本后移除，并在 `EVOLUTION.md` 记录。
6. ~~设备注册产品化是否纳入 P2~~ **已确认（2026-12-15）**：设备侧只做能力上报与租约到期提醒，NAT 穿透与通用设备注册流程不进 P2。
7. ~~凭据首个提供方~~ **已确认（2026-12-15）**：凭据代理首个提供方只做 GitHub（推分支、草稿 PR、评论），其他提供方留给 P3。
8. ~~Claude Code 接入方式~~ **已确认（2026-12-15）**：Claude Code 采用官方原生非交互流式模式，不经社区 ACP 桥。
9. ~~ACP Agent 的命令权限选项~~ **已确认（2026-12-15）**：保留「允许这一次 / 本任务内都允许这条命令 / 拒绝」；「本任务内都允许」仅精确匹配同一条命令、任务结束即失效，不提供「永久允许」。

**交互稿评审结论（2026-12-15）**：① 执行 Agent 页按设备分页签；② 对话中只在输入框的「执行方」里切换 Agent，任务卡头部不放切换按钮（任务卡只保留「停止」）；③ 权限卡三个按钮保持不变。

> 本文档已定稿（Accepted）：尚未修改任何代码，尚未登记 SPEC 编号或加入产品文档目录；交互稿截图见对话交付的 P2 交互稿文档（设计评审材料，不入库）；待用户明确下达实施指令后按第 8.2 节 5 个切片顺序推进。

