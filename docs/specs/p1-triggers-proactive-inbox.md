# P1 规格设计：用户级定时任务提醒与站内主动收件箱

- **Status:** Accepted（用户已确认 4 项决策，进入实施）
- **Phase:** P1（对应 [技术架构与演进路线](../product/technical/architecture.md) 与 [定时任务提醒与主动提醒演进](../product/technical/proactive-scheduling.md)）
- **Requirement IDs:** 扩展既有 `FR-*` / `NFR-*`（审定后在 [SPEC.md](../SPEC.md) 登记稳定编号 `FR-P1-01` ~ `FR-P1-08`）
- **Updated:** 2026-12-14
- **Scope Summary:** 本文档涵盖 P1 阶段的**技术改造（Go 控制面 + SQLite + Python Router 工具）**、**产品与交互设计改造**以及**前端架构与界面设计**。已确认决策：① 侧栏将「定时与提醒」提升至主导航；② P1 触发器支持**直接调用已配置模型**执行定时任务与跟进（同时保留零模型纯提醒选项）；③ Go 控制面内置零依赖标准 5 段确定性 Cron 解析器；④ 对话内由 Router 直接创建生效并返回结构化确认卡。

---

## 1. 目标、范围与核心原则

### 1.1 要解决的问题

DeerMate 当前在「主动秘书」闭环上存在三处明显断层：

1. **缺少用户级定时提醒**：上游 DeerFlow 的定时任务骨架默认关闭（`scheduler.enabled=false`），未接入 Go 控制面的身份、时区、预算、冷备恢复与防重放屏障，用户无法在对话或工作台中设定「明天上午 9 点提醒我复查发布清单」或「每周五 17:00 汇总本周工作」。
2. **主动信号分散且偏被动**：现有 `briefing.go` 近期关注进展、工作卡点/独立验证回执与长期目标话题建议（零模型查看）各自独立，缺少统一的站内主动收件箱（Proactive Inbox）承接到期提醒与重要变化。
3. **缺少防打扰治理**：尚未支持用户配置安静时段、每日主动提醒上限与非紧急项折叠汇总，难以在「及时提醒」与「不打扰」之间建立长期信任。

### 1.2 P1 范围与明确边界

| 维度 | P1 包含（In Scope） | P1 不包含（Out of Scope，留待 P2/P3） |
| --- | --- | --- |
| 定时触发器 | Go 统一持久触发器账本：`one_off` 一次性提醒 + `cron` 周期任务、用户 Profile 时区对齐、防重放屏障、停机错过窗口策略、硬配额与熔断 | 分布式多实例抢锁调度、秒级高频定时（最小间隔强制 `>= 15 分钟`） |
| 触发执行模式 | 支持**直接调用用户已配置模型**（`new_chat_check` 新开对话执行模型轮次、`resume_thread` 在原非临时对话续接模型轮次，受既有账号模型配置、每日配额、超时与既有设备授权约束），同时保留 `reminder_only`（纯提醒，零模型消耗） | 绕过现有设备授权或无审校自动外部发布（高风险外发独立审校留待 P2） |
| 主动收件箱与打扰治理 | 统一站内主动收件箱（到期提醒 + 巡检摘要 + 任务卡点/验证回执）、安静时段、每日上限、一键暂缓/完成/静音，与首页 `briefing` 近期关注和长期目标话题建议清晰分工 | Web Push、邮件早晚报、飞书/钉钉/Slack/Telegram 站外推送（P3） |
| 双向入口 | 持久 Router 类型化对话工具（自然语言建/查/改/停/删）+ 工作台「定时与提醒」受管页面 + 助手首页收件箱联动 | 多连接器只读巡检（日历/邮箱/多仓库观察清单，P2/P3） |
| 多 Agent 兼容 | 触发器与收件箱按通用 `thread_id / work_id / agent_adapter` 协议建模，**不绑定 Codex 或单一执行器** | 具体新增 Claude Code / ACP / 浏览器 / 桌面执行器适配（P2） |

### 1.3 必须守住的四条架构红线

1. **Go 控制面唯一权威**：所有触发器元数据、时区换算、配额扣减、防重放屏障与收件箱状态均由 Go 控制面与本地 SQLite 独占管理；Python 运行时与前端不得绕过 Go 直接写库或自建平行定时器。
2. **闲置零模型消耗**：无触发到期或执行 `reminder_only` 提醒时零模型调用；有模型参与的周期巡检受每日硬配额、超时与 `max_retries=0` 约束。
3. **外部不可信文本绝不建触发器**：GitHub Issue、网页正文等来源触发的 `assessor` 通道严禁持有触发器写工具，防止提示词注入偷偷种下持久化定时任务。
4. **严格隐私与冷备冻结隔离**：临时对话不可创建或绑定触发器；`RestoreQuarantine` 冷备审核期强制暂停触发调度，仅允许只读查看、暂停或删除。

---

## 2. 技术改造方案（Go 控制面 + SQLite + Python 运行时）

### 2.1 SQLite 数据模型（Go 控制面新增 4 张表）

沿用现有 `backend/internal/controlplane/` 单库 WAL 模式与 `deermate_*` 命名规范，在 `Store.initializeTriggers()` 与 `Store.initializeProactiveInbox()` 中幂等建表：

#### 表 1：`deermate_triggers`（触发器定义账本）

```sql
CREATE TABLE IF NOT EXISTS deermate_triggers (
  id                  TEXT PRIMARY KEY,
  owner               TEXT NOT NULL REFERENCES users(id),
  title               TEXT NOT NULL,
  prompt              TEXT NOT NULL DEFAULT '',
  kind                TEXT NOT NULL, -- 'reminder_only' | 'resume_thread' | 'new_chat_check'
  schedule_type       TEXT NOT NULL, -- 'one_off' | 'cron'
  fire_at             INTEGER NOT NULL DEFAULT 0,   -- Unix seconds (one_off 必填)
  cron_expr           TEXT NOT NULL DEFAULT '',     -- 标准 5 段 cron (cron 必填，禁止 '?')
  timezone            TEXT NOT NULL,                -- IANA 时区，默认取用户 Profile timezone
  min_interval_sec    INTEGER NOT NULL DEFAULT 900, -- 强制 >= 900 (15 分钟)
  start_at            INTEGER NOT NULL DEFAULT 0,   -- 可选生效起始时间
  end_at              INTEGER NOT NULL DEFAULT 0,   -- 可选失效时间
  misfire_policy      TEXT NOT NULL DEFAULT 'skip', -- 'skip' | 'catch_up_once'
  skip_if_running     INTEGER NOT NULL DEFAULT 1,   -- 1=上一轮未结束则跳过
  autonomy_level      TEXT NOT NULL DEFAULT 'L1',   -- P1 允许 'L0' | 'L1'
  origin              TEXT NOT NULL DEFAULT 'user_ui', -- 'user_ui' | 'router_tool'
  target_thread_id    TEXT NOT NULL DEFAULT '',     -- resume_thread 绑定的原话题
  target_incarnation  TEXT NOT NULL DEFAULT '',     -- 防止话题重建后串话
  target_work_id      TEXT NOT NULL DEFAULT '',     -- 可选关联工作 ID
  state               TEXT NOT NULL DEFAULT 'active', -- 'active'|'paused'|'completed'|'expired'|'error'|'deleted'
  policy_revision     INTEGER NOT NULL DEFAULT 0,   -- 创建时快照，用于检测策略漂移
  next_fire_at        INTEGER NOT NULL DEFAULT 0,   -- 下次待触发 Unix seconds (0 表示不再触发)
  last_fired_at       INTEGER NOT NULL DEFAULT 0,
  consecutive_errors  INTEGER NOT NULL DEFAULT 0,
  last_error_code     TEXT NOT NULL DEFAULT '',
  last_error_message  TEXT NOT NULL DEFAULT '',
  revision            INTEGER NOT NULL DEFAULT 1,
  request_hash        TEXT NOT NULL DEFAULT '',     -- 创建幂等指纹
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deermate_triggers_due
  ON deermate_triggers(state, next_fire_at) WHERE state = 'active' AND next_fire_at > 0;
CREATE INDEX IF NOT EXISTS idx_deermate_triggers_owner
  ON deermate_triggers(owner, state, next_fire_at);
```

#### 表 2：`deermate_trigger_runs`（触发防重放屏障与执行回执）

```sql
CREATE TABLE IF NOT EXISTS deermate_trigger_runs (
  id               TEXT PRIMARY KEY,
  trigger_id       TEXT NOT NULL REFERENCES deermate_triggers(id),
  owner            TEXT NOT NULL REFERENCES users(id),
  scheduled_slot   TEXT NOT NULL, -- 如 '2026-12-15T09:00:00+08:00' 或 'manual:<uuid>'
  state            TEXT NOT NULL, -- 'admitted'|'running'|'uncertain'|'succeeded'|'skipped_misfire'|'skipped_running'|'skipped_quiet'|'skipped_budget'|'failed'
  operation_id     TEXT NOT NULL DEFAULT '',
  inbox_item_id    TEXT NOT NULL DEFAULT '',
  thread_id        TEXT NOT NULL DEFAULT '',
  runtime_run_id   TEXT NOT NULL DEFAULT '',
  summary          TEXT NOT NULL DEFAULT '',
  error_code       TEXT NOT NULL DEFAULT '',
  error_message    TEXT NOT NULL DEFAULT '',
  started_at       INTEGER NOT NULL,
  finished_at      INTEGER NOT NULL DEFAULT 0,
  UNIQUE(trigger_id, scheduled_slot)
);
CREATE INDEX IF NOT EXISTS idx_deermate_trigger_runs_lookup
  ON deermate_trigger_runs(owner, trigger_id, started_at DESC);
```

#### 表 3：`deermate_proactive_inbox`（站内主动收件箱统一投影）

```sql
CREATE TABLE IF NOT EXISTS deermate_proactive_inbox (
  id                   TEXT PRIMARY KEY,
  owner                TEXT NOT NULL REFERENCES users(id),
  source_kind          TEXT NOT NULL, -- 'trigger_reminder'|'trigger_run'|'task_attention'|'verification_result'|'source_change'
  source_ref_id        TEXT NOT NULL, -- trigger_run_id / work_id / topic_id
  dedupe_fingerprint   TEXT NOT NULL, -- 幂等防重复刷屏键
  priority             TEXT NOT NULL DEFAULT 'normal', -- 'urgent' | 'normal' | 'low'
  title                TEXT NOT NULL,
  summary              TEXT NOT NULL DEFAULT '',
  evidence_json        TEXT NOT NULL DEFAULT '{}', -- 来源、时间、关联线程/工作与只读验证态
  suggested_action_json TEXT NOT NULL DEFAULT '{}', -- 如预填草稿、跳转路径、关联触发器 ID
  state                TEXT NOT NULL DEFAULT 'unread', -- 'unread'|'read'|'snoozed'|'done'|'dismissed'|'deferred_quiet'
  snoozed_until        INTEGER NOT NULL DEFAULT 0,
  deliver_after        INTEGER NOT NULL DEFAULT 0, -- 安静时段推迟释放时间戳
  occurred_at          INTEGER NOT NULL,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  UNIQUE(owner, dedupe_fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_deermate_inbox_owner_state
  ON deermate_proactive_inbox(owner, state, deliver_after, occurred_at DESC);
```

#### 表 4：`deermate_notification_prefs`（安静时段与防打扰偏好）

```sql
CREATE TABLE IF NOT EXISTS deermate_notification_prefs (
  owner                     TEXT PRIMARY KEY REFERENCES users(id),
  quiet_hours_enabled       INTEGER NOT NULL DEFAULT 0,
  quiet_start_local         TEXT NOT NULL DEFAULT '22:30', -- HH:MM
  quiet_end_local           TEXT NOT NULL DEFAULT '08:00', -- HH:MM
  allow_urgent_during_quiet INTEGER NOT NULL DEFAULT 1,
  daily_proactive_cap       INTEGER NOT NULL DEFAULT 12,   -- 1..50
  digest_enabled            INTEGER NOT NULL DEFAULT 0,
  digest_hour_local         INTEGER NOT NULL DEFAULT 9,    -- 0..23
  revision                  INTEGER NOT NULL DEFAULT 1,
  updated_at                INTEGER NOT NULL
);
```

> **配额计数复用**：每日触发模型调用配额沿用 `deermate_memory_consolidation_budget` 的轻量按日计数模式，新增 `deermate_trigger_daily_budget(owner, utc_date, model_runs, reminder_runs)`，在接纳短事务内原子扣减。

### 2.2 Go 后台调度器与并发可靠性设计

在 `backend/internal/controlplane/` 新增两个高内聚模块：
- `triggers.go`（含 `cron.go` 轻量零外部依赖 5 段 cron 解析器，或引入经审计的纯 Go `robfig/cron/v3` parser —— **建议自研约 180 行标准 5 段确定性解析器以保持零新增供应链依赖**，并写满边界单测覆盖夏令时/闰年/跨月/最小间隔检查）
- `proactive_inbox.go`（收件箱投影、打扰治理器 Notification Governor、安静时段释放扫描与任务终态事件桥接）

#### 调度循环与锁纪律（`RunTriggerQueue(ctx)`）

1. **启动挂载**：在 [main.go](file:///home/antigravity/mzydmer/deermate/backend/cmd/deermate/main.go) 与现有 `RunMemoryConsolidationQueue`、`RunContinuousQueue` 并行启动 `go handler.RunTriggerQueue(ctx)`；`Server` 新增容量为 `1` 的 `triggerDelivery chan struct{}` 互斥信号量，确保单机单轮有序推进。
2. **轻量轮询与零闲置成本**：每 `15s` 执行一次只读索引查询（`idx_deermate_triggers_due`）以及一次到期 `deferred_quiet / snoozed` 释放检查；无到期记录直接返回，**零 SQLite 写锁、零模型调用**。
3. **冷备冻结尊重**：当 `cfg.RestoreQuarantine == true` 时，`RunTriggerQueue` 直接空转等待而不触发任何运行；HTTP 层仍允许用户查看列表、暂停或删除触发器，阻止新建或 `run-now`。
4. **短写事务先取写意图（遵循既有 SQLite 写竞争修复）**：
   - **Phase A（事务内接纳与屏障）**：开启 `BEGIN IMMEDIATE` 写事务 → 复核用户未禁用、触发器仍为 `active`、检查 `skip_if_running`（查询是否已有 `admitted/running` 运行记录）、检查 `misfire_policy`（若 `now - next_fire_at > 120s`，`skip` 直接记 `skipped_misfire` 并推进至下一未来槽位；`catch_up_once` 仅补跑最近 1 槽位）、扣减每日预算、插入 `deermate_trigger_runs(UNIQUE(trigger_id, scheduled_slot))` 屏障、推进 `next_fire_at`（`one_off` 置 `completed` 与 `next_fire_at = 0`）→ 提交事务释放写锁。
   - **Phase B（事务外执行）**：
     - 若 `kind == "reminder_only"`：不调用任何模型，直接经 **Notification Governor** 写入 `deermate_proactive_inbox`，回写 `deermate_trigger_runs.state = 'succeeded'`。
     - 若 `kind` 为 `resume_thread` 或 `new_chat_check`：先在事务外通过 Go 短期内部 JWT 调用 Python 运行时受控内部端点（单次超时 `90s`，`max_retries=0`，只读工具白名单、禁止写代码/发外部消息/改触发器）。超时或网络中断时，运行记录置为 `uncertain` 并保留原 `operation_id`，**严禁重放**，同时写入一条明确标示「状态待核对」的收件箱提示。
   - **Phase C（熔断保护）**：单触发器连续失败 `>= 3` 次时，自动将 `deermate_triggers.state` 置为 `error`，写入一条 `urgent` 收件箱通知引导用户检查模型或重试，彻底避免坏配置反复空耗。

### 2.3 站内主动收件箱与打扰治理器（Notification Governor）

所有进入 `deermate_proactive_inbox` 的条目统一经由 `Governor.Deliver(ctx, candidate)` 裁决：

```mermaid
flowchart LR
    S1["定时纯提醒<br/>(reminder_only)"] --> G["Notification Governor<br/>去重 · 安静时段 · 日上限"]
    S2["周期只读巡检<br/>(trigger_run)"] --> G
    S3["任务卡点 / 验证回执<br/>(work & briefing)"] --> G
    G -->|安静时段 & 非紧急| Q["deferred_quiet<br/>推迟到安静结束释放"]
    G -->|超每日上限 & 非紧急| D["L0 折叠摘要<br/>不增加未读红点"]
    G -->|正常放行| U["unread<br/>站内主动收件箱"]
    Q -->|到点自动释放| U
```

- **去重策略**：以 `dedupe_fingerprint`（如 `trigger_run:{run_id}`、`work_attention:{work_id}:{revision}`）做 `INSERT OR IGNORE`，确保页面刷新、重启或重复轮询绝不产生重复卡片。
- **安静时段规则**：按用户 Profile `timezone` 换算当前本地 `HH:MM`（正确处理跨午夜区间，例如 `22:30` → `08:00`）。安静时段内：
  - `priority == "urgent"`（如原生执行失败、需要显式恢复、触发器连续失败熔断）且 `allow_urgent_during_quiet == true` 时仍立即进入 `unread`；
  - 其余 `normal / low` 条目写入 `state = 'deferred_quiet'` 与 `deliver_after = next_quiet_end_unix`，安静时段结束后由 15 秒扫描批量释放为 `unread`。
- **任务卡点桥接**：在 `continuous_runtime.go` 工作进入 `input_required / failed / recovery_required / completed(verified)` 时，确定性向 `Governor.Deliver` 投递一条带证据摘要的收件箱条目，零模型调用，与现有 `briefing.go` 保持数据同源。

### 2.4 REST API 契约（Go 控制面，Cookie Session + CSRF 保护）

全部挂在现有 `s.protected(false, ...)` 鉴权链下，普通成员仅可读写本人（`owner == session.User.ID`）数据，严禁跨用户访问：

| 方法与路径 | 用途 | 关键校验与返回语义 |
| --- | --- | --- |
| `GET /api/me/triggers` | 查询本人触发器列表 | 支持 `?state=active\|paused\|completed\|error\|all`、`?kind=...`；返回 `items`、`active_count`、`max_active`（30）、`daily_model_used`、`daily_model_limit`（20）、`timezone`、`quarantined` |
| `POST /api/me/triggers` | 新建触发器 | `DisallowUnknownFields`；校验 `title`（1–120 字符）、`prompt`（0–2000 字符）、`cron` 合法性及间隔 `>= 15 分钟`、`fire_at > now + 30s`（且 `<= 365 天`）、`target_thread_id` 归属本人且非临时话题、活跃总数 `< 30`；返回 `201` + 完整对象（含计算好的 `next_fire_at`） |
| `GET /api/me/triggers/{id}` | 触发器详情与运行记录 | 返回触发器详情 + 最近 `20` 条 `deermate_trigger_runs` |
| `PATCH /api/me/triggers/{id}` | 修改或暂停/恢复 | 支持 `expected_revision` 乐观锁（冲突返 `409`）；允许修改 `title / prompt / fire_at / cron_expr / timezone / misfire_policy / skip_if_running / autonomy_level / state(active\|paused)`；恢复时重新计算未来 `next_fire_at` 并清零 `consecutive_errors` |
| `DELETE /api/me/triggers/{id}` | 删除触发器 | 置 `state='deleted'`、`next_fire_at=0`；若已有运行中的任务则保留原运行审计不强杀 |
| `POST /api/me/triggers/{id}/run-now` | 立即试跑一次 | `RestoreQuarantine` 拒绝（`503`）；受每日配额与 `skip_if_running` 保护；写入 `scheduled_slot = "manual:<uuid>"` |
| `GET /api/me/inbox` | 查询站内主动收件箱 | 支持 `?tab=actionable\|all\|snoozed\|done`、`?limit=30`；返回 `items`、`unread_count`、`deferred_quiet_count`、`quiet_mode_active`、`next_quiet_release_at` |
| `POST /api/me/inbox/{id}/action` | 处理单条收件箱卡片 | `action`: `read \| snooze_2h \| snooze_tomorrow \| done \| dismiss`；幂等更新并返回最新计数 |
| `POST /api/me/inbox/mark-all-read` | 全部标为已读 | 仅更新当前 `unread` 项，不改变 `snoozed` 或 `deferred_quiet` |
| `GET / PATCH /api/me/notification-preferences` | 读写安静时段与上限 | 校验 `HH:MM` 格式、`daily_proactive_cap` 范围 `1..50`；`PATCH` 递增 `revision` |
| `GET /api/me/home`（向后兼容扩展） | 首页聚合快照 | 在不破坏现有字段前提下增量附带 `inbox_summary`（`unread_count`, `quiet_mode_active`, `top_urgent_items[<=3]`）与 `upcoming_triggers[<=3]`，避免首页增加额外请求瀑布 |

### 2.5 Python 持久 Router 工具契约（对话内自然语言创建/管理）

在固定 DeerFlow 运行时的 DeerMate 受控工具层（`src/deermate/continuous.py` 及对应 Router 工具注册）新增 4 个类型化工具，仅暴露给**本人交互式持久 Router**，**不暴露给无工具 `assessor` 与外部来源通道**：

| 工具名 | 参数 Schema | 安全与执行约束 |
| --- | --- | --- |
| `create_trigger` | `title`, `schedule_type` (`one_off\|cron`), `fire_time_iso` 或 `cron_expression`, `kind` (`reminder_only\|resume_thread\|new_chat_check`), `prompt`, `autonomy_level` (`L0\|L1`) | 经内部受控通道调用 Go 创建接口；自动注入当前 `owner` 与 Profile 时区；若当前会话为临时对话，Go 强制拒绝并返回明确提示；若自然语言时间模糊（如仅说「下周」），提示 Router 先追问或默认给清晰回执让用户一键修改 |
| `list_triggers` | `state` (可选) | 仅返回本人触发器摘要（最多 30 条） |
| `update_trigger` | `trigger_id`, `state` (`active\|paused`), `fire_time_iso` / `cron_expression` / `title` | 校验归属与版本，不可将 `one_off` 强转为 `cron` |
| `delete_trigger` | `trigger_id` | 仅删除本人指定触发器，并返回确认回执供前端卡片展示 |

> **关键设计决定**：Router 工具返回的结构化结果附带稳定字段 `deermate_trigger_card`（含 `trigger_id`, `title`, `schedule_label`, `next_fire_at`, `timezone`, `kind`, `state`），前端对话消息流可据此直接渲染结构化「提醒确认卡」，用户无需离开对话即可点击「暂停 / 编辑 / 查看全部提醒」。

### 2.6 配额、硬上限与可观测性

- **硬配额默认值**：每 owner 最多 `30` 条活跃触发器；`cron` 最小间隔 `15 分钟`；每日 `reminder_only` 上限 `100` 次；每日含模型巡检上限 `20` 次；收件箱列表单页上限 `50` 条，自动保留最近 `90 天` 历史记录。
- **OpenTelemetry 埋点**：复用 `backend/internal/observability/telemetry.go`（默认关闭），为 `trigger.admit`、`trigger.execute` 与 `inbox.deliver` 增加轻量 Span 属性（仅含 `trigger_id`、`schedule_type`、`kind`、`outcome`，绝不采集 `title` 或 `prompt` 正文）。

---

## 3. 产品与交互设计改造

### 3.1 信息架构与侧栏导航调整

当前侧栏将 `/workspace/scheduled-tasks` 折叠在「更多」中，且指向已禁用的上游 DeerFlow 调度器占位页。P1 改造如下：

1. **接管既有路径 `/workspace/scheduled-tasks`**，将其改造为 DeerMate 原生 Go 驱动的 **「定时与提醒」**（英文：`Reminders & Schedules`）受管页面，彻底消除失效的上游骨架页。
2. **主导航提升**：建议将「定时与提醒」提升至侧栏一级导航（紧跟「我的工作」之后），形成清晰的五项主干心智模型：
   - **助手**（`/workspace`）— 交代目标、看到期提醒与此刻推荐
   - **我的工作**（`/workspace/work`）— 跟进长时任务与独立验证证据
   - **定时与提醒**（`/workspace/scheduled-tasks`）— 管理一次性提醒、周期巡检与安静时段
   - **关于你**（`/workspace/memory`）— 管理偏好、避坑教训、历史情景与整理记录
   - **全部对话**（`/workspace/chats`）— 检索与管理历史话题

### 3.2 助手首页（`/workspace`）与 `briefing` 建议的职责边界

为避免首页信息过载，P1 严格区分两种主动信息，做到**「硬承诺进待办/收件箱，软建议留既有 `briefing` 关注与目标讨论」**：

| 信息类型 | 来源 | 展示位置 | 是否产生未读计数 |
| --- | --- | --- | --- |
| **硬提醒与重要进展**（到期定时提醒、周期巡检摘要、任务等待答复/失败/验证通过） | Go 持久账本 `deermate_proactive_inbox` | 顶栏右侧「收件箱」按钮抽屉（按「待处理 / 稍后 / 已完成」分类处理） | **是**（安静时段非紧急项折叠不涨红点） |
| **软建议与近期关注**（`briefing` 近期焦点话题、已关注进度与长期目标话题讨论建议） | Go `briefing` + 零模型查看 `goal-suggestions.tsx` | 助手首页「最近的事」与「关于你 / 目标建议」区 | **否**（克制陪伴，不制造打扰焦虑） |

此外，在助手首页主操作条（`workspace-assistant.tsx`）增加一枚轻量状态胶囊 `assistant-reminder-pill`：
- 有即将到期的提醒时显示：`下一条提醒 · 明天 09:00`（点击直达 `/workspace/scheduled-tasks`）；
- 暂无提醒时显示：`新建提醒`（点击直达 `/workspace/scheduled-tasks`）。

### 3.3 核心交互闭环设计

#### 闭环 A：对话内一句话设提醒（借鉴 Meta Muse，保留 DeerMate 透明度）

1. 用户在助手首页或任意非临时对话输入：「明天早上 9 点提醒我复查发布清单」。
2. Router 解析并调用 `create_trigger`（`kind="reminder_only"`, `schedule_type="one_off"`, 自动带入用户时区）。
3. 对话回复下方渲染紧凑的 **「提醒已设好」内嵌卡片**（中性边框 + 蓝/灰状态徽章）：显示标题、精确本地时间（`tabular-nums`）与时区、`仅提醒（不调模型）` 说明，以及两个直达按钮：**「调整时间」**（弹出编辑窗）与 **「取消提醒」**（二次确认或一键撤回）。
4. 若当前处于**临时对话**，接口拒绝并由助手温和告知：「当前是临时对话，不会保存长期提醒；你可以切换到普通话题或去『定时与提醒』页面创建。」

#### 闭环 B：工作台「定时与提醒」管理页（`/workspace/scheduled-tasks`）

采用「一句话新建 + 按天日程时间线 + 结果双栏」交互结构，移除冗余统计卡与四状态筛选标签，页面自上而下分四层：

1. **页头与主操作条**：标题「定时与提醒」与白话副标题（「到点提醒你，或到点让助手替你做一遍。」），右侧两枚按钮：**「免打扰」**（开启免打扰时段后直接展示时间段，如 `免打扰 22:30–08:00`）与 **「新建提醒」**。
2. **顶部「一句话新建提醒」框（零模型确定性解析）**：
   - 支持直接输入自然中文/英文（如「工作日早上 9 点帮我梳理今天的重点待办」「1 小时后提醒我回消息」），前端本地确定性拆解为 **时间**、**重复周期**、可点击切换的 **模式芯片**（`✦ 助手代办` / `🔔 只提醒`）与 **时区**，实时预览「下次提醒：明天 09:00，之后每个工作日」；未识别出时间时温和提示示例或一键点 **「手动设置」** 预填完整表单。
   - 提供三条示例短句快速填入，且**必须由用户显式按下回车或点击「创建」才提交创建**，输入与预填绝不自动调用模型。
3. **双栏主体（桌面 `2:3` 双栏，窄屏垂直堆叠）**：
   - **左栏日程时间线（`TriggerTimeline`）**：仅在顶部出现失败项时显示警告条（「看原因 / 重新开启」）；正常生效项按 `next_fire_at` 自动归入 **「今天 / 明天 / 本周 / 以后」** 分组——左侧大号等宽时间（`tabular-nums`，`本周/以后` 附短日期），中间标题与 `✦ 助手代办 · 工作日` / `🔔 只提醒 · 一次` 元信息，右侧一键开关 `Switch`（不显示冗余「生效中」徽章）；已暂停/已完成/已过期条目默认折叠到底部 **「已暂停和已结束（n）」**。整行点击即选中规则。
   - **右栏最近结果面板（`TriggerResultsPanel`）**：展示当前选中规则的标题、模式与下次触发相对时间、`立即试跑` 与更多菜单（编辑/删除）、完整「要做的事」说明；下方以大卡高亮 **「最近一次」** 执行结果（时间·状态、结果摘要、`接着聊` 与 `完成` 按钮），更早运行历史紧凑列在下方。
4. **页脚配额摘要行**：单行收敛显示「`生效 N 条（上限 30）· 今天助手代办 used/20 次 · 时间按 Asia/Shanghai (GMT+8)`」（冷备审核冻结期保留顶部警告条）。

#### 闭环 C：新建 / 编辑弹窗与顶栏「收件箱」抽屉

- **新建 / 编辑提醒弹窗（按用户心智排序，去 Cron 黑话）**：
  1. **要做什么 / 提醒我什么**（首焦文本框；编辑且仅提醒时自动切换标签）
  2. **到点后**（分段切换：`让助手做` vs `只提醒我`，下方明确提示「助手会用你的对话模型跑一遍，结果送到收件箱。每天最多 N 次。」）
  3. **重复与时间**（单选下拉：`一次 / 每天 / 工作日（周一到周五）/ 每周五 / 自定义` + `时间（tz）`，一次性附「30 分钟后 / 2 小时后 / 明天 09:00」快捷按钮）
  4. **实时下次提醒预览卡**（显示「下次提醒：…，之后…」）
  5. **更多设置（折叠 `Disclosure`）**：名称（留空自动取正文前 20 字）、离线错过策略（`如果当时没开机：跳过这次 / 开机后补做最近一次`）、通知方式（`放进收件箱并提醒我 / 只记录，不提醒`）。
- **顶栏「收件箱」抽屉（`InboxDrawer`）**：标题「收件箱」，「全部已读」置于头部关闭按钮旁；三标签 **「待处理 / 稍后 / 已完成」**；卡片精简为「来源图标 + 触发相对时间 + 标题 + 摘要」，单行操作：**「查看」**（主按钮，直达原对话）/ **「完成」** / **「稍后 ▾」**（下拉支持 `2 小时后` / `明天 09:00`）；免打扰激活时在抽屉底部提示释放时间与暂存条数。

### 3.4 中文文案规范（遵循 `shuorenhua` 与 `i18n/copy.ts` 统一收口）

所有新增中英文案集中写入 `frontend/overlay/src/components/deermate/i18n/copy.ts`，严禁在组件内写行内双语三元表达式。典型对照如下：

| 避免的工程黑话 / 生硬表述 | P1 采用的自然中文文案 |
| --- | --- |
| 调用模型执行 / 纯提醒·零模型 | 助手代办 / 只提醒（弹窗：让助手做 / 只提醒我） |
| 触发器列表 + 触发频率 + `下次触发: 12/14 09:00 (UTC)` | 相对时间（`今天 14:00` / `明天 09:00`，悬停查看完整日期与时区） |
| 安静时段 / 主动收件箱 / 已暂缓 / 标为已处理 / 查看对话 | 免打扰 / 收件箱 / 稍后 / 完成 / 查看 |
| Misfire 策略：skip / catch_up_once | 如果当时没开机：跳过这次 / 开机后补做最近一次 |
| 状态：uncertain（幂等屏障未收敛） | 结果待确认（不会自动重发） |
| Proactive Inbox 暂无可操作事件 | 没有待处理的事 |

---

## 4. 前端架构与工程设计

严格遵循 [design.md](../../design.md) 与 [docs/engineering/frontend-standards.md](../engineering/frontend-standards.md)（`deermate-frontend-standards` 技能要求）。

### 4.1 严格三层目录规划

| 层次 | 文件路径 | 职责与门禁约束 |
| --- | --- | --- |
| `ui/` 原语层 | **不新增裸原语**（100% 复用现有 `Button`, `Card`, `Badge`, `Input`, `Textarea`, `Select`, `Switch`, `Dialog`, `MotionTabs`, `Disclosure`, `Skeleton`, `ErrorBanner`, `DropdownMenu`） | 保持原生交互标签独占 `ui/`，零违反 `design_gate.py` |
| `patterns/` 模式层 | `patterns/trigger-surfaces.tsx`（模板空态、弹窗表单、免打扰设置与公共元数据）<br/>`patterns/trigger-board.tsx`（一句话创建框、按天日程时间线、最近结果面板与页脚配额行）<br/>`patterns/inbox-surfaces.tsx`（顶栏徽章按钮与收件箱抽屉）<br/>轻量扩展 `patterns/shell.tsx` | 承担所有视觉组合、卡片层次、状态徽章与抽屉布局；只用 `design.md` 语义 Tailwind 类，禁止硬编码色值或 `style={{ ... }}` |
| 业务与路由层 | `triggers/model.ts`（API 客户端、类型、基础 Cron 预设与表单校验）<br/>`triggers/schedule.ts`（零依赖 `Intl` 时区转换、相对日期格式、按天分桶、`previewNextFires` 与本地一句话确定性解析）<br/>`workspace-triggers.tsx`（页面双栏状态与 React Query 编排）<br/>`workspace-inbox.tsx`（顶栏抽屉与时区/偏好数据桥接）<br/>覆盖 `app/workspace/scheduled-tasks/page.tsx`<br/>更新 `components/workspace/workspace-nav-chat-list.tsx`、`workspace-assistant.tsx` 与 `i18n/copy.ts` | 仅做数据请求、确定性本地计算与权限编排；零 `patches.json` 侵入（全部位于既有受管 overlay 路径内） |

### 4.2 CSS 预算、SSR 与性能预算约束

1. **严格守住 1100 行 CSS 预算**：
   - 手写 CSS 保持 **`1025 / 1100`** 行（净增量 `0` 行），全部使用 `design.md` 生成的 Tailwind 语义 utility，**绝不调高 `cssBudgetLines`**。
2. **SSR / 水合 / 鉴权红线**：
   - `/workspace/scheduled-tasks` 自动受现有 `src/proxy.ts` + `workspace/layout.tsx` 保护，未登录服务端直接返回 `HTTP 307 /login?next=%2Fworkspace%2Fscheduled-tasks`。
   - 一句话新建框、表单输入框在 SSR/首帧即允许输入，**禁止使用 `disabled={!hydrated}`**。
   - 顶栏收件箱与首页数据全部走轻量 JSON，**零重媒体、零 `requestAnimationFrame` 循环、零外部 CDN**。
3. **低耗刷新策略**：
   - 收件箱未读数使用 React Query `staleTime: 30_000`、`refetchInterval: 60_000`、`refetchIntervalInBackground: false`、`refetchOnWindowFocus: true`——切到后台标签页时零轮询请求。
4. **克制动效**：
   - 抽屉/弹窗遵循非对称展开收起（`250ms` 展开 / `150ms` 收起），开关与按钮遵循 `80ms` 按压回弹，状态切换尊重 `prefers-reduced-motion: reduce`，禁用 `transition: all`。

### 4.3 六态完整覆盖设计

| 界面状态 | `/workspace/scheduled-tasks`（定时与提醒页） | 顶栏收件箱抽屉 & 首页提醒区 |
| --- | --- | --- |
| **Loading** | 双栏 `Skeleton` 占位（左 `2` 栏时间线 + 右 `3` 栏结果面板），防 CLS | 抽屉内 2 行紧凑 `Skeleton`，顶栏图标保持占位不跳动 |
| **Empty** | 顶部一句话新建框（含 3 枚示例芯片）+ 温馨空态引导卡与 **3 张一键预填模板卡**（「梳理今天的重点待办」「整理本周进展」「提醒我回消息」——标题不含矛盾时间，点击仅打开预填弹窗，**绝不自动创建或调模型**） | 清爽空态文案（「没有待处理的事」）+ 快捷按钮「去设一条提醒」 |
| **Partial** | 时间线仅展示非空分组（`今天/明天/本周/以后`），已暂停/结束项默认折叠到底部；单规则存在未完成关联对话时不影响整页浏览 | 显示已加载项；免打扰激活时底部展示释放时间与暂存条数 |
| **Error** | `ErrorBanner` 说明真实原因并带「重试」按钮，**绝不伪装成空列表**；单条触发器连续失败 3 次时在时间线顶部突出警告条（「看原因 / 重新开启」） | 顶部内联错误条 +「重试」，保留上次已展示条目不清空 |
| **Paused / Quarantine** | 冷备审核期（`quarantined=true`）展示顶部明确只读提示条，允许暂停/删除，禁用一句话创建、新建与试跑；已暂停项收拢在折叠区 | 记忆关闭时，首页 `briefing` 近期关注与长期目标建议继续严格隔离个人记忆项，但不影响用户显式设定的定时提醒 |
| **Success** | 时间线默认选中首条生效规则并在右侧直接展示「最近一次」结果摘要、关联对话（「接着聊」）与完成按钮，时间带精确 `tabular-nums` 与悬浮完整时区 | 支持单行「查看 / 完成 / 稍后（2 小时后、明天 09:00）」，操作后同步刷新未读数 |

### 4.4 响应式五宽 × 双主题与无障碍

- **桌面宽屏（`1280 / 1440px`）**：顶部一句话新建框 + `2:3` 双栏（左按天日程时间线，右选中规则与最近结果面板）+ 页脚一行配额摘要；新建/编辑与免打扰用居中 `Dialog`。
- **平板与小桌面（`768 / 1024px`）**：在 `md` 以上保持 `2:3` 双栏并自动换行按钮；`md` 以下收拢为单栏堆叠，避免狭窄挤压与横向溢出。
- **手机端（`390px`）**：一句话输入框与「手动设置 / 创建」按钮上下换行，时间线与结果面板垂直堆叠（点击时间线项自动平滑滚动到结果面板），全部交互按钮触控高度 `>= 44px`；收件箱以全高抽屉展现。
- **键盘与焦点无障碍**：抽屉/弹窗打开时自动聚焦首个交互控件、背景 `inert`、`Escape` 关闭并恢复触发按钮焦点；失败/只提醒/助手代办均带文字与图标双指示，浅色/深色主题对比度均满足 WCAG AA。

---

## 5. 验收标准、实施拆分与待确认决策

### 5.1 稳定验收标准（Acceptance Criteria）

| 编号 | 验收项 | 对应验证手段 |
| --- | --- | --- |
| `AC-P1-01` | `one_off` 与 `cron` 触发器创建、时区换算、最小 15 分钟间隔校验、活跃上限 30 条与乐观锁更新 | Go `go test -race ./internal/controlplane -run TestTrigger` |
| `AC-P1-02` | 同时间槽 `UNIQUE(trigger_id, scheduled_slot)` 防重放屏障：并发扫描与进程重启绝不重复执行同一槽位 | Go 并发竞态单测 + 重启模拟测试 |
| `AC-P1-03` | 停机错过窗口 `skip`（不积压爆发）与 `catch_up_once`（仅补跑最新 1 次）；连续失败 3 次自动熔断转 `error` 并投递 `urgent` 提醒 | Go 模拟时钟单测 |
| `AC-P1-04` | `RestoreQuarantine` 模式下 `RunTriggerQueue` 零派发，仅允许查看/暂停/删除 | Go 隔离冷备单测 |
| `AC-P1-05` | `reminder_only` 到期零模型调用直投站内收件箱；含模型巡检超时入 `uncertain` 绝不重发 | Go + Python 离线契约单测 |
| `AC-P1-06` | Notification Governor 安静时段（含跨午夜）正确推迟非紧急项并到点释放、`urgent` 穿透、指纹去重与每日上限折叠 | Go 单测 |
| `AC-P1-07` | 持久 Router 4 个类型化工具（建/查/改/删）走 Go 鉴权接纳；临时对话拒绝建触发器；`assessor` 通道无写触发器权限 | Python `pytest` + Go 权限越权测试 |
| `AC-P1-08` | 前端 `/workspace/scheduled-tasks` 未登录服务端 `HTTP 307` 跳转；全页六态、五宽双主题零横向溢出、手写 CSS `<= 1100` 行、`design_gate.py` 通过 | Rstest `.test.ts` + `.dom.test.tsx` + `design_gate.py` + `verify_frontend_contracts.cjs` |
| `AC-P1-09` | 首页 `briefing` 建议保持零模型查看与记忆暂停隔离，首页「下一条提醒」胶囊与顶栏收件箱同步且无状态冲突 | Rstest DOM 单测 + 合成浏览器实机截图目视核验 |

### 5.2 分步实施计划（3 个可独立验证的切片）

1. **Slice 1 · Go 控制面后端底座**：落地 4 张 SQLite 表、轻量 5 段 Cron 解析器、`triggers.go` + `proactive_inbox.go` + `RunTriggerQueue`、REST API 与全套 `-race` 并发/停机/冷备/安静时段单测。
2. **Slice 2 · Python Router 工具与安全边界**：在受控运行时接入 4 个类型化触发器工具与 `deermate_trigger_card` 回执结构，补齐临时对话拒绝、外部来源防注入与离线模型契约测试。
3. **Slice 3 · 前端界面与全链路验收**：落地 `triggers/model.ts`、`trigger-surfaces.tsx`、`inbox-surfaces.tsx`、`workspace-triggers.tsx`、接管 `/workspace/scheduled-tasks`、升级顶栏收件箱与助手首页联动，跑完 `sync_design_tokens` / `design_gate` / `product_docs` / `eslint` / `tsc` / `rstest` / `next build` / 五宽双主题浏览器合同与实机截图核验。

---

## 6. 待审核确认的关键设计决策（供拍板）

在启动编码前，请确认以下 4 项产品与技术取舍（每项均给出推荐默认方案）：

1. **侧栏导航位置**：是否同意将接管后的 **「定时与提醒」**（`/workspace/scheduled-tasks`）从左侧「更多」折叠区**提升至主导航**（紧跟「我的工作」），让用户一眼可见？
2. **P1 周期巡检的默认权限上限**：建议 P1 阶段触发器默认仅开放 `reminder_only`（纯提醒，零模型）与**只读巡检**（`L0/L1`，仅整理摘要与建议，不自动改代码/发外部消息），把「自动执行写操作（`L3`）」留到 P2 独立策略审校层到位后再开放——是否确认？
3. **Cron 解析器选型**：建议在 Go 控制面使用**约 180 行零外部依赖的标准 5 段 Cron 解析器**（内建最小 15 分钟间隔校验与 IANA 时区处理），避免新增第三方依赖——是否确认，还是希望引入 `robfig/cron/v3`？
4. **对话中创建提醒的交互方式**：当用户在聊天中说「明天 9 点提醒我……」时，建议 **Router 直接调用 `create_trigger` 立即生效**，并在回复下方渲染带「调整时间 / 取消提醒」按钮的结构化确认卡（低摩擦，参考 Meta Muse），而不是每次创建前多问一轮二次确认——是否确认？
