# 个人记忆增强：任务情景记忆、过期清理与定期整理（Feature Spec）

- **Status:** Accepted（已完成本地与合成浏览器契约验证；真实模型质量评估独立待测）
- **Milestone:** M4.4 / M4.5 后续扩展（个人记忆与持续助手闭环）
- **Requirement IDs:** `FR-023`, `FR-024`, `FR-025`, `FR-028`, `FR-031`, `FR-034`, `NFR-001`, `NFR-003`, `NFR-004`, `NFR-005`（见 [SPEC.md](../SPEC.md)）
- **Tracking:** 待创建跟踪 Issue（设计评审通过后补充）
- **Updated:** 2026-12-08

---

## 1. Problem and outcome

### 触发背景与当前行为

DeerMate 在工作台 v2（[workspace-assistant-v2.md](./workspace-assistant-v2.md)、[ADR 0016](../decisions/0016-versioned-personal-memory-jobs.md)）与持续秘书 Alpha（[m4-continuous-agent.md](./m4-continuous-agent.md)、[ADR 0015](../decisions/0015-continuous-agent-control-plane.md)）中，已经落地了基于 `Go Control Plane + DeerMem + SQLite FTS5` 的显式个人偏好记忆、30 天话题阶段 TTL、单向遗忘屏障与有界工作检索。

但在真实连续使用中，仍有四个核心体验缺口：

1. **偏重“静态偏好”，缺少“纠错教训”**：能记住“回答先给结论”，但很难系统沉淀“上次这么改导致了什么坑”这类跨任务避坑经验（Lessons）。
2. **个人记忆与历史任务割裂**：`deermate_memory_refs` 与 `deermate_work_records` 各自独立检索。新任务开始时，助手不知道“之前在同项目做过什么、当时验证结果如何、留下了什么未决项，以及和当前任务的关联”。
3. **缺少过期与冲突治理**：除话题阶段 30 天 TTL 外，长期偏好或旧项目背景在用户工作重心转移后不会自动标记为“疑似过时 / 已冲突”，也缺少批量清理或归档入口。
4. **缺少可控的定期整理（Consolidation）**：长期使用后碎片化记忆持续累积，缺少按日/按周或手动触发的“合并重复、归档过期、提炼教训、输出可读回执并支持撤销”的整理能力。

### 目标结果

在不破坏 DeerMate 既有核心不变量（Go 独占策略与配额、闲置不偷偷耗模型、外部内容不扩权、遗忘屏障不可逆、不引入重型向量/图数据库）的前提下，补齐以下四项能力：

1. **任务情景记忆（Work Episodes）与跨任务关联召回**：任务结束或验证后由 Go 确定性生成结构化情景卡；新对话/新任务启动前自动召回最相关的历史工作与个人习惯/教训，并附带原对话与原回执溯源链接。
2. **纠错教训（`lesson`）与双时间轴生命周期**：记忆区分 `active / stale_candidate / archived / forgotten` 四态，记录 `valid_at / invalid_at / superseded_by`，过期或被新偏好替代的旧记录自动退出回答注入，但保留可核对历史。
3. **过期巡检与一键清理**：确定性规则自动识别超时、关联工作已关闭或长期未用的阶段性记忆，在「关于你」提供清晰的待清理视图与归档/恢复/彻底忘记操作。
4. **可控的定期与手动整理（Bounded Consolidation）**：默认关闭定时调用（零闲置消耗），支持手动一键整理与可选按日/按周整理；每次整理输出可读的「记忆整理回执」，支持单条或整次撤销。

### 完成定义（Definition of Done）

- 三阶段能力（情景记忆与关联召回、生命周期与过期清理、受配额约束的定期整理）均在 Go 控制面、Python 受限适配器与前端「关于你」界面完整实现；
- 满足本文档 `MEM-EP-01` 至 `MEM-EP-12` 全部离线与浏览器契约验收，且明确区分“离线/合成测试通过”与“真实模型质量评估”。

---

## 2. Scope

### 包含范围（In Scope）

- **阶段 1（零额外模型调用）**：
  - Go 控制面在工作进入终态或产生独立验证证据时，确定性生成/更新 `deermate_work_episodes`（情景记忆卡）及本人 FTS5 索引。
  - Router / 助手回答前组装有界关联上下文：最多 5 条 `active` 个人记忆（含 `preference / goal / context / lesson`）+ 最多 3 条相关 `work_episodes`，每条附带稳定来源 ID 与“参考历史、非当前状态/非授权”标注。
- **阶段 2（生命周期与过期治理）**：
  - 扩展 `deermate_memory_refs` 生命周期字段（`lifecycle_state`、`valid_at`、`invalid_at`、`superseded_by`、`last_recalled_at`、`recall_count`）。
  - 新增 `lesson` 类别（明确纠错与避坑规则）。
  - Go 确定性过期巡检（TTL 到期、绑定工作已关闭、阶段性记忆长期未命中）自动标记 `stale_candidate` 或 `archived`，并提供归档/恢复 API。
- **阶段 3（定期整理与「关于你」UI 升级）**：
  - 新增受硬配额保护的整理作业（`manual` 手动触发 + 默认关闭的 `daily / weekly` 定时选项）。
  - Python 内部无工具、零重试整理适配器（`src/deermate/memory_consolidation.py`）对一批候选记忆输出受 Schema 校验的整理动作（`keep / merge / supersede / archive_expired / extract_lesson`）。
  - Go 落库整理回执并支持按批次或单条撤销（绝不复活已触发遗忘屏障的记录）。
  - 前端 `/workspace/memory`（「关于你」）新增分组标签与整理回执面板。

### 明确不包含（Out of Scope）

- **静态个人知识库 / 文档 RAG**：上传 PDF、规范手册、设计文档等静态资料的切块索引与问答属于独立知识库能力，不混入随时间演化的个人记忆写入与遗忘整理链路，后续另立 Spec。
- **外部向量库或图数据库**：本阶段继续复用单机 SQLite + FTS5 + DeerMem 文件事务，不引入 Neo4j、Qdrant、Milvus 或 Redis/Kafka。
- **跨账号共享项目记忆**：所有情景记忆、偏好与整理结果均严格限定为本人（`owner`）私有；项目标签仅用于本人组织与召回过滤，不授予任何项目 ACL 或设备权限。
- **无门禁后台自动消耗**：`consolidation_schedule` 默认 `off`；页面 GET/刷新、闲置待机绝不偷偷触发模型整理。
- **自动修改执行权限或自动重放任务**：记忆与情景关联只作为参考上下文，不能授予设备权限、切换工作区或触发外部写入。

### 外部参考与取舍说明

| 参考体系 | 借鉴机制 | DeerMate 刻意改造/不照搬的部分 |
| --- | --- | --- |
| **DeepSeek Harness (`session-query` / `compaction`)** | 原始日志为唯一权威源；跨会话精确查询与关系追溯；区分 `current / shadowed / log-only` | 增加 Go 调用方权限门禁与有界最近索引上限（参考 [continuous_recall.go](../../backend/internal/controlplane/continuous_recall.go)），不重放全量日志。 |
| **Zep / Graphiti** | 双时间轴（`valid_at` / `invalid_at`）失效而非粗暴删除，保留纠错与变更脉络 | 用 SQLite 结构化字段实现单机轻量版失效窗口，不引入独立图数据库。 |
| **Mem0** | 写入/整理阶段显式裁决 `ADD / UPDATE / DELETE / NOOP` | 所有裁决必须附带原话证据并由 Go 复核策略与遗忘版本，不允许模型直接覆盖或复活已遗忘事实。 |
| **Letta (MemGPT)** | 空闲期后台整理（Sleep-time Compute）将压缩与归并移出实时对话延迟路径 | 定时整理默认关闭、显式可控、强制每日配额与输出上限，并向用户交付可撤销的整理回执。 |

---

## 3. Contract and lifecycle

### 3.1 数据模型设计（Go SQLite，向后兼容迁移）

#### A. 扩展现有 `deermate_memory_refs`（见 [memory_store.go](../../backend/internal/controlplane/memory_store.go)）

通过幂等 `ALTER TABLE` 增量补齐以下列（旧数据平滑默认，不破坏已有记录）：

| 字段 | 类型 | 默认值 | 语义 |
| --- | --- | --- | --- |
| `lifecycle_state` | `TEXT` | `'active'` | `active` / `stale_candidate` / `archived` / `forgotten` |
| `valid_at` | `INTEGER` | `updated_at` | 事实生效时间（Unix 秒） |
| `invalid_at` | `INTEGER` | `0` | 失效时间（0 表示仍有效；归档或被替代时写入） |
| `superseded_by` | `TEXT` | `''` | 被哪条新 `fact_id` 替代（用于前端溯源与撤销） |
| `stale_reason` | `TEXT` | `''` | `ttl_expired` / `work_closed` / `superseded` / `unused_ephemeral` / `conflict_detected` |
| `last_recalled_at` | `INTEGER` | `0` | 最近一次被纳入回答上下文的时间 |
| `recall_count` | `INTEGER` | `0` | 被纳入回答上下文的累计次数 |
| `consolidation_run_id` | `TEXT` | `''` | 若由某次整理生成/合并，记录对应 `run_id` 以便撤销 |

`category` 枚举从 `preference | goal | context` 扩展为：`preference | goal | context | lesson`。

#### B. 新增 `deermate_work_episodes`（任务情景记忆表）

由 Go 在工作进入终态（`completed / failed / cancelled / closed`）或收到新独立验证回执时**确定性写入**，不依赖模型调用：

```sql
CREATE TABLE IF NOT EXISTS deermate_work_episodes (
  id TEXT PRIMARY KEY,                      -- 稳定 ID: "ep_" + hash(owner, work_id)
  owner TEXT NOT NULL REFERENCES users(id),
  work_id TEXT NOT NULL,                    -- 关联 deermate_work_records 或 task_id
  thread_id TEXT NOT NULL,                  -- 关联原始对话，用于一键回溯
  project_label TEXT NOT NULL DEFAULT '',   -- 私有项目标签（来自工作绑定，不代表授权）
  title TEXT NOT NULL,                      -- 简短任务标题（<= 160 字节）
  goal_summary TEXT NOT NULL,               -- 目标摘要（<= 400 字节）
  outcome_status TEXT NOT NULL,             -- completed | failed | cancelled | unverified
  validation_status TEXT NOT NULL,          -- passed | failed | unverified | not_checked
  touched_artifacts TEXT NOT NULL DEFAULT '[]', -- JSON 字符串数组，最多 10 条脱敏路径/文件名
  open_issues TEXT NOT NULL DEFAULT '',     -- 遗留/未通过项摘要（<= 400 字节）
  source_revision INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  archived_at INTEGER NOT NULL DEFAULT 0,   -- 0 表示参与情景召回
  UNIQUE(owner, work_id)
);
```

并为每个 `owner` 复用现有 per-owner FTS5 模式维护 `deermate_episode_fts_<digest(owner)[:24]>`（索引 `title`、`goal_summary`、`project_label`、`touched_artifacts`、`open_issues`），查询上限与 [continuous_recall.go](../../backend/internal/controlplane/continuous_recall.go) 保持一致（`ORDER BY rowid DESC LIMIT 20`，最终注入最多取 3 条）。

#### C. 新增整理作业与回执表

```sql
CREATE TABLE IF NOT EXISTS deermate_memory_consolidations (
  id TEXT PRIMARY KEY,                      -- 幂等 operation_id
  owner TEXT NOT NULL REFERENCES users(id),
  trigger_kind TEXT NOT NULL,               -- manual | scheduled
  status TEXT NOT NULL,                     -- queued | running | completed | partial | uncertain | cancelled | failed
  policy_revision INTEGER NOT NULL,
  deletion_revision INTEGER NOT NULL,
  model_frozen TEXT NOT NULL DEFAULT '',
  input_count INTEGER NOT NULL DEFAULT 0,
  receipt_json TEXT NOT NULL DEFAULT '{}',  -- 脱敏汇总：merged / superseded / archived / lessons_added 计数与摘要
  created_at INTEGER NOT NULL,
  completed_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS deermate_memory_consolidation_actions (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES deermate_memory_consolidations(id),
  owner TEXT NOT NULL REFERENCES users(id),
  action_kind TEXT NOT NULL,                -- merge | supersede | archive_expired | extract_lesson
  source_fact_ids TEXT NOT NULL,            -- JSON 数组
  target_fact_id TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  undone_at INTEGER NOT NULL DEFAULT 0
);
```

### 3.2 记忆生命周期状态机

```mermaid
stateDiagram-v2
    [*] --> active: 明确写入 / 快路径 / 提取接纳
    active --> stale_candidate: TTL 临近或到期 / 关联工作关闭 / 整理检出冲突
    stale_candidate --> active: 用户确认仍有效
    stale_candidate --> archived: 自动到期归档 / 用户一键清理 / 整理归档
    active --> archived: 被新事实 supersede(invalid_at) / 手动归档
    archived --> active: 用户手动恢复（未被遗忘屏障拦截）
    active --> forgotten: 用户点“忘记”建立单向遗忘屏障
    stale_candidate --> forgotten: 用户点“忘记”建立单向遗忘屏障
    archived --> forgotten: 用户点“忘记”建立单向遗忘屏障
    forgotten --> [*]
```

**关键不变量**：
- `archived` 与 `forgotten` **语义严格分离**：`archived` 不再注入回答上下文，但可在「关于你 → 已归档」查看历史变更或手动恢复；`forgotten` 写入 `deermate_memory_barriers` 单向屏障，清理正文与索引，**不可恢复、不可被迟到整理作业复活**。
- `stale_candidate` 在未确认前仍可被降权展示或由用户一键清理；达到硬过期条件（如话题阶段 30 天 TTL 到期且未续期）后由 Go 确定性转为 `archived`。

### 3.3 任务前关联召回契约（Pre-Task Association Recall）

当用户在非临时对话中发送消息或向 Router 交代新任务时，Go 控制面在组装上下文前执行一次**零模型调用的有界召回**：

1. **查询条件**：当前 `owner` + 当前话题绑定项目标签（若有）+ 用户当前消息关键词（截断至前 256 字符做 FTS5 匹配）。
2. **返回上限（硬上限）**：
   - `active` 个人记忆（`preference / goal / context / lesson`）：最多 **5 条**（优先顺序：同项目 `lesson` > 个人 `preference/lesson` > 同项目 `context/goal`）。
   - `work_episodes`（`archived_at = 0`）：最多 **3 条**（优先同项目且最近更新/命中关键词的历史工作）。
3. **上下文包装边界**：注入到 Router 提示词时，明确拆分为两个带边界声明的区块：
   - `[个人偏好与历史教训]`：仅作风格与避坑参考，不授予新权限。
   - `[相关历史工作记录]`：标注任务时间、结果状态、独立验证状态与 `work_id`，明确声明**“以上为历史记录，不代表当前仓库状态或已重新验证”**。
4. **使用统计**：记录 `last_recalled_at` 与 `recall_count`（仍沿用既有口径：纳入上下文不等于证明模型采纳了该事实）。

### 3.4 Go 公开 API 契约（全部受既有 Session + CSRF + Owner 保护）

| 方法与路径 | 用途 | 幂等与边界 |
| --- | --- | --- |
| `GET /api/me/memory/episodes?q=&project=&limit=10` | 查询本人历史任务情景卡 | 只读、零模型调用；`limit <= 20`；脱敏路径展示 |
| `POST /api/me/memory/episodes/{id}/archive` | 归档单条情景卡（不再参与关联召回） | 需 `operation_id`；不删除原对话或原任务记录 |
| `GET /api/me/memory/stale` | 列出 `stale_candidate` 与近期 `archived` 记忆及原因 | 只读、零模型调用；分页返回 |
| `POST /api/me/memory/facts/{id}/archive` | 手动归档单条记忆（写入 `invalid_at`） | 需 `operation_id`；已被遗忘的返回 `409` |
| `POST /api/me/memory/facts/{id}/restore` | 将 `archived` 记忆恢复为 `active` | 需 `operation_id`；若存在 `deermate_memory_barriers` 强制拒绝 |
| `POST /api/me/memory/consolidations` | 手动发起一次记忆整理 | 需 `operation_id`；冻结模型与额度后异步执行，立即返回作业 ID |
| `GET /api/me/memory/consolidations?limit=10` | 查看近期整理记录与结构化回执 | 只读、零模型调用 |
| `POST /api/me/memory/consolidations/{id}/undo` | 撤销指定整理批次（或 body 指定单个 `action_id`） | 需 `operation_id`；只撤销仍归属该次整理的变更，绝不复活 `forgotten` 记录 |
| `PATCH /api/me/memory/settings` | 扩展：`consolidation_schedule`（`off\|daily\|weekly`）、`episode_recall_enabled` | 推进 `policy_revision`，使旧版本未完成整理作业失效 |

### 3.5 前端「关于你」（`/workspace/memory`）交互设计

沿用 [design.md](../../design.md) 共享组件与中性设计语言，不新增复杂子路由：

1. **顶部视图切换（`MotionTabs` / 分段筛选）**：
   - `生效中`（默认）：展示 `active` 的偏好、目标、背景与新增「教训」标签，支持搜索与范围过滤。
   - `待清理与已归档`：展示 `stale_candidate`（附过期/冲突原因徽标，如「超过 30 天」「关联工作已结束」「与新偏好冲突」）与 `archived` 记录，提供「一键归档已过期」「保留」「恢复」「彻底忘记」。
   - `历史任务关联`：展示 `deermate_work_episodes` 情景卡列表，显示项目标签、结果与独立验证状态，支持点击跳回原对话或归档。
   - `整理记录`：提供**「立即整理记忆」**按钮（按钮旁标明今日剩余整理次数与将使用当前对话模型）及历史整理回执列表，每条回执清晰列出「合并了哪些、归档了哪些、新增了哪条教训」，并附「撤销」按钮。
2. **「记忆设置与个人资料」折叠区**：
   - 新增「在任务中关联历史工作记录」开关（`episode_recall_enabled`）。
   - 新增「定期整理记忆」下拉选择：`关闭（默认） / 每天一次 / 每周一次`，并明确提示“仅在有新增记忆或待清理项时才会调用当前对话模型；无变化时不消耗额度”。

---

## 4. Authority and data boundaries

1. **权限归属**：
   - Go Control Plane 独占所有策略、定时调度、配额预留、生命周期迁移、情景卡生成与遗忘屏障校验。
   - Python 适配器（proposed `src/deermate/memory_consolidation.py`）仅作为内部无工具、零重试（`max_retries=0`）的结构化整理执行器，不暴露公开 HTTP 端口，不直接操作 SQLite 权限表。
2. **不可信输入隔离**：
   - 外部网页、GitHub Issue/PR 评论、仓库文件正文与工具自由文本**永远不能**直接进入 `preference` 或 `lesson`。
   - `work_episodes` 仅从 Go 已落库的规范工作目标、结构化终态、独立验证状态与脱敏产物路径生成；`lesson` 仅从本人交互纠错消息或已接纳的本人记忆整理中产生，并要求附带原话证据。
3. **敏感信息防护**：
   - 沿用 [memory_extraction.py](../../src/deermate/memory_extraction.py) 与 [memory_store.go](../../backend/internal/controlplane/memory_store.go) 的前后双重敏感信息过滤（API Key、密码、验证码、私钥、长卡号等）。
   - 情景卡仅保存脱敏相对路径/文件名，不复制凭据、环境变量或大段工具日志。
4. **硬配额与零闲置原则**：
   - 整理作业使用独立于实时聊天与实时提取的预算槽：每 Owner 每 UTC 日最多 **2 次手动整理**；开启定时整理时，每自然日（`daily`）或每自然周（`weekly`）最多 **1 次定时整理**，且若距离上次整理后**无新增/变更记忆且无 `stale_candidate`**，Go 直接短路跳过，**零模型调用**。
   - 单次整理输入硬上限 **6,000 UTF-8 字节**（最多打包 25 条候选记忆），输出硬上限 **768 tokens**，`max_retries=0`，调用前冻结模型与 `policy_revision` / `deletion_revision`，等待模型期间绝不持有 SQLite 写锁。
5. **临时话题隔离**：
   - 临时话题（`mode = temporary`）全流程不读取 `work_episodes`、不读取个人记忆、不产生任何情景卡或记忆提取。

---

## 5. Acceptance criteria

| Criteria ID | 可观察验收结果 | 验证方式 |
| --- | --- | --- |
| `MEM-EP-01` | 工作进入终态或收到独立验证结果后，Go 自动写入/更新 `deermate_work_episodes` 与本人 FTS5，且零模型调用 | Go 单元测试 + 并发写锁测试 |
| `MEM-EP-02` | 非临时新对话/Router 请求前自动召回最多 5 条 `active` 记忆 + 最多 3 条相关情景卡，附带溯源 ID 与非授权声明；临时对话零召回 | Go + Python 离线集成测试 |
| `MEM-EP-03` | `archived` 与 `forgotten` 记忆均不进入 FTS5 召回与最终提示词；`archived` 可恢复，`forgotten` 恢复请求被单向屏障拒绝（`409`） | Go 屏障与恢复单元测试 |
| `MEM-EP-04` | 确定性过期巡检正确识别 TTL 到期、关联工作已关闭与长期未用阶段记忆，标记 `stale_candidate` / `archived`，零模型调用 | Go 定时/巡检单元测试（可注入时钟） |
| `MEM-EP-05` | 手动整理与定时整理严格遵守配额；无新增且无过期待处理项时短路跳过、零模型调用；`consolidation_schedule=off` 时闲置零调用 | Go 预算与调度测试 |
| `MEM-EP-06` | 整理模型输出经严格 Schema 与原话证据校验；无原文依据的 `merge / extract_lesson` 或含敏感词输出被 Go 拒绝 | Python 契约测试 + Go 接纳对抗测试 |
| `MEM-EP-07` | 整理执行期间用户手动“忘记”某条源记忆（推进 `deletion_revision`），迟到整理结果不得复活该记忆，仅应用安全子集或整批失效 | Go 竞态与屏障注入测试 |
| `MEM-EP-08` | 整理回执支持整次与单条 `undo`，准确回滚仍归属该批次的合并/归档，且绝不覆盖用户之后手动纠正的内容或复活已遗忘事实 | Go 事务与回滚测试 |
| `MEM-EP-09` | 整理等待供应方期间断线/超时进入 `uncertain`；重启后只核对原 `operation_id` 缓存结果，不重发模型调用 | 跨进程重启与故障注入测试 |
| `MEM-EP-10` | 跨账号（Owner A / Member B）严格隔离，B 无法读取、搜索或撤销 A 的情景卡、待清理项与整理回执 | Go API 越权测试 |
| `MEM-EP-11` | 前端 `/workspace/memory` 四标签视图、待清理操作、整理回执与撤销交互在 390/768/1024/1280/1440px × 浅深色下通过几何、对比度与键盘无障碍检查 | Rstest DOM 单测 + `verify_frontend_contracts.cjs` |
| `MEM-EP-12` | **真实模型质量验证（独立验收，不以离线 Fixture 替代）**：在真实对话模型下抽样验证跨任务关联准确度、冲突识别误伤率与整理回执可读性 | 独立 opt-in 实测收据（待实施后另行记录） |

---

## 6. Failure cases and limits

| 故障或边界场景 | 系统行为 | 用户在界面看到什么 |
| --- | --- | --- |
| 供应方超时 / 断线（`uncertain`） | 保留原 `operation_id` 与调用标记，禁止自动重试；后续仅核对原缓存结果 | 整理记录显示「结果待核对，未重复调用模型」 |
| 未配置对话模型时点击「立即整理」 | Go 在接纳前拦截，不创建模型调用 | 提示前往「设置 → 模型」添加对话模型；确定性过期巡检与手动归档仍可用 |
| 整理输入超过 6,000 字节 / 记忆条数过多 | 按优先级（`stale_candidate` + 最近更新 + 同类别聚类）截取最多 25 条分批处理，剩余留待下次 | 回执注明“本次检查了 N 条记忆，其余将在下次整理处理” |
| SQLite 短时写锁竞争 | 复用短事务 writer-intent 与 5 秒有界等待；等待耗尽保留原操作状态供队列核对 | 不丢状态、不重复提交模型请求 |
| 模型产出幻觉合并或编造教训 | Go 校验所有 `source_fact_ids` 均属于本批次且无遗忘屏障，`extract_lesson` 必须带原话证据，不合规条目直接丢弃 | 回执仅展示通过核验的变更，并在状态标明 `partial` |
| FTS5 索引损坏或不可用 | 遵循既有边界，不退回无界全表扫描；只读返回降级提示 | 页面提示「历史关联暂不可用，已有记忆仍保留」 |

---

## 7. Implementation and rollout

按三个可独立验证、可独立回滚的小步推进：

1. **Phase 1 — 任务情景记忆与跨任务关联召回（零模型成本）**
   - Go：`deermate_work_episodes` 迁移、工作终态挂钩生成情景卡、per-owner FTS5 索引与 `GET /api/me/memory/episodes`。
   - Python/Router：在最终 Router 提示词组装处接入有界情景卡与 `lesson` 注入（受 `episode_recall_enabled` 与临时话题门禁控制）。
   - 前端：在 `/workspace/memory` 增加「历史任务关联」标签与设置开关。
2. **Phase 2 — 生命周期状态、纠错教训与过期清理**
   - Go：`deermate_memory_refs` 增量列迁移、`lesson` 类别支持、确定性过期巡检与 `stale / archive / restore` API。
   - Python：`memory_extraction.py` 扩展识别用户明确纠错为 `lesson`（仍要求原话证据）。
   - 前端：`/workspace/memory` 增加「待清理与已归档」标签、原因徽标与一键清理/恢复操作。
3. **Phase 3 — 可控定期与手动整理（Consolidation）**
   - Go：`deermate_memory_consolidations` / `actions` 账本、预算与定时调度器（默认 `off`）、`consolidations` 与 `undo` API。
   - Python：新增 `src/deermate/memory_consolidation.py`（有界、无工具、零重试结构化整理）。
   - 前端：`/workspace/memory` 增加「整理记录」标签、「立即整理记忆」入口与可撤销整理回执卡。

**兼容性与回滚**：
- 所有新增列与新表均为幂等向前兼容迁移；若需回滚，关闭 `episode_recall_enabled` 与 `consolidation_schedule=off` 即可退回工作台 v2 既有行为，已保存的个人事实、原对话与遗忘屏障不受影响。
- 若 Phase 3 引入新的定时调度架构权衡，届时补充独立 ADR，与 [ADR 0016](../decisions/0016-versioned-personal-memory-jobs.md) 明确衔接而非静默改写旧决策。

---

## 8. Verification and handoff

> 当前已完成 Phase 1–3 Go 控制面、Python 受限适配器与前端「关于你」四标签交互落地，并通过 Go race、Python 离线单测、Rstest DOM 单测、设计规范校验与五宽双主题合成浏览器验收；`MEM-EP-12` 真实对话模型效果抽样评估仍为独立 opt-in 待测项，不得以合成测试替代。

- 已同步更新 [memory.md](../product/guide/memory.md)、[technical/memory.md](../product/technical/memory.md)、[changelog.md](../product/changelog.md)、[catalog.json](../product/catalog.json)、[STATUS.md](../STATUS.md) 与 [EVOLUTION.md](../EVOLUTION.md)，并完成 `product_docs.py --write` 与 `--base e6f894d8857c3045a7b31b8740e3572b9ed62216` 校验。
- [roadmap.md](../roadmap.md) 的 M1–M4 主线勾选项保持原状，本次能力作为 M4 个人记忆与持续助手闭环的增量扩展记录。
