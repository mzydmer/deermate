# 记忆、上下文与来源治理

工作台 v2 复用固定 DeerMem 文件事务和本人 FTS5；Go 负责策略、来源、范围、作业及投递屏障，Python 只承担内部存储和受限模型适配。没有新增向量数据库，也没有开放上游无门禁自动记忆。

> 2026-11-09 已部署既有云端实例。本地真实供应方闭环 16 项、独立 Codex 同根两轮、浏览器矩阵 33 项和旧镜像升级保留均有独立记录。云端另完成 22 项可信 HTTPS/API 和 13 项浏览器检查；这些结果不代表研究对照或云端到家庭 Agent 的新闭环。

![记忆生命周期：来源与遗忘屏障](../../../frontend/overlay/public/deermate/docs/diagrams/memory.svg)

图 4：本人表达经来源检查、范围和预算接纳后进入存储；读取与最终注入再次检查，遗忘屏障阻止迟到写回。

## 策略与范围

新账号采用有版本的产品默认（`episode_recall_enabled` 默认开启，`consolidation_schedule` 默认 `off`）。旧关闭缺乏来源时仍保持关闭，明确暂停不被启动或刷新覆盖；安装 owner 的升级选择由独立、带版本比较的操作记录。自动整理、定期整理、历史任务关联与使用已有记忆分别控制；任意设置变更均推进 `policy_revision` 并使未完成的后台提取或整理作业失效。

临时话题的负向策略先于运行时话题创建落库。真实 run 的本人身份及话题决定读写边界，客户端标记不能放宽；整个临时话题既不注入、不采集个人记忆，也不生成或召回任务情景卡。

个人偏好与避坑教训（`lesson`）可跨话题复用。项目要求使用本人私有项目标签，与共享项目 ACL 或 Worker 授权不同；只有当前明确提及的项目或原话题绑定才参与召回。阶段要求限定原话题，默认三十天有效；到期或关闭后转入归档或待清理状态。

## 任务情景记忆与跨任务关联召回

Go 控制面在工作记录进入终态（`completed`、`failed`、`cancelled`、`closed`）或收到独立验证状态变更时，在短事务内确定性写入或更新 `deermate_work_episodes`，并同步维护 per-owner trigram FTS5 索引（`deermate_episode_fts_{digest}`），全链路零模型调用。非临时话题下已落盘的终态编码任务也会按有界窗口同步情景卡。

情景卡对标题、目标、遗留问题与产物列表（仅保留最多 10 条脱敏相对路径/文件名）执行正文过滤，绝不复制密钥、凭据或原始长日志。对话或全局 Router 启动前，有界召回从本人范围内筛选最多 **5 条 `active` 个人记忆**（优先项目关联与个人 `lesson` / `preference`）以及最多 **3 条未归档历史任务情景卡**，附带稳定溯源 ID 与「历史记录参考、非当前仓库状态或权限授予」声明。每次有效注入同步更新 `last_recalled_at` 与 `recall_count`。

## 双时间轴生命周期、过期巡检与遗忘屏障

`deermate_memory_refs` 扩展 `lifecycle_state`（`active | stale_candidate | archived | forgotten`）、`valid_at`、`invalid_at`、`superseded_by`、`stale_reason`、`last_recalled_at`、`recall_count` 与 `consolidation_run_id`，将「可恢复归档（`archived`）」与「单向永久遗忘（`forgotten` + `deermate_memory_barriers`）」在语义和存储上严格分离：

- 确定性巡检（`SweepStaleMemories`，零模型调用）在访问待清理列表或定期巡检窗口触发：过期阶段记录直接归档为 `ttl_expired`；关联工作/话题关闭标记为 `work_closed`；超过 14 天未曾召回的阶段性事实标记为 `unused_ephemeral`。
- 读取历史与管理接口仅对 `status IN ('active', 'archived')` 且无遗忘屏障的记录读取 DeerMem 原文并核对哈希/修订版本；对话注入（`context=True`）严格只接受 `status='active' AND lifecycle_state='active'`。
- 恢复接口明确检查 `deermate_memory_barriers`，对已触发遗忘屏障的 `fact_id` 强制返回 `409`。

## 可控定期整理与撤销账本

手动与定期整理通过 `deermate_memory_consolidations`、`deermate_memory_consolidation_actions` 与 `deermate_memory_consolidation_budget` 实现硬边界控制：

- **预算与零闲置短路**：每 owner 每 UTC 日最多 2 次手动整理；`consolidation_schedule` 默认关闭（`off`），设为 `daily` / `weekly` 后每自然日/周最多 1 次，且距离上次整理无新增修改也无 `stale_candidate` 时直接短路跳过，零模型调用。
- **有界无工具执行器**：内部 Python 动作 `deermate.memory/actions/consolidate` 最多读取 25 条候选记忆（提示词与候选总上限 6,000 UTF-8 字节），输出上限 768 tokens、`max_retries=0`、禁用工具与响应 API，并通过 Pydantic 严格校验 `merge / supersede / archive_expired / extract_lesson`。等待模型期间不持有 SQLite 写锁；结果落库前再次核对 `policy_revision`、原话 `evidence` 子串、敏感词过滤及 `deermate_memory_barriers`，对无原文依据的幻觉条目单独丢弃（Run 状态记为 `partial`）。
- **不确定语义与粒度撤销**：供应方超时或断线保留原 `operation_id` 进入 `uncertain`，重启仅核对原缓存结果而不重发模型。整批或单条 `undo` 仅回滚仍归属该批次（且未遭后续手动编辑或遗忘屏障拦截）的合并/归档记录。

## 确定性首页与评估边界

首页与管理视图读取不主动触发提取、整理模型或 Native 执行。记录某条记忆或情景卡进入了模型上下文，不代表模型一定按它回答。当前仓库已完成 Go 控制面单测/并发测试、Python 有界契约单测及合成浏览器契约校验；`MEM-EP-12` 真实对话模型下的跨任务关联准度与整理回执质量仍为独立 opt-in 待评估项。
