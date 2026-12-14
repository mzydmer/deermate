# 任务路由

先读 [AGENTS](../../AGENTS.md)、[STATUS](../STATUS.md) 和[文档策略](../DOCUMENTATION_POLICY.md)。下表按实际受影响职责选取，可以命中多行；不要求遍历所有历史文档。维护责任和成本层级见[工程指南](README.md)。

| 任务 / 触发条件 | owner 与最小上下文 | 生产接缝 / 验证入口 |
| --- | --- | --- |
| 文档、链接、交接 | 文档 owner；目标文章、对应需求/原始收据 | Markdown → catalog/图示 → 页面；执行下方文档检查，不为 prose 调用模型 |
| Go API、登录、设置、存储 | Go 控制面；[SPEC](../SPEC.md)、[backend](../../backend/README.md)、[security](../security.md)、[ADR 0007](../decisions/0007-go-control-plane.md) | admission → SQLite → API/UI；完整 Go 检查，触及页面时加 browser |
| Worker、Codex 会话、MCP | Python Worker；[local-worker](../local-worker.md)、[codex-conversation](../codex-conversation.md)、[ADR 0011](../decisions/0011-codex-conversation-turns.md)、[ADR 0012](../decisions/0012-one-chat-one-coding-session.md) | 原 task/session/native turn、workspace、取消和恢复；focused Python → owner 全量 → 协议专项 |
| 设备授权、SSH、relay | Go 授权 + Python relay；[agent-authorizations](../agent-authorizations.md)、[ssh-worker](../ssh-worker.md)、[security](../security.md)、[ADR 0014](../decisions/0014-user-managed-agent-authorization.md) | owner/device/project/grant 的本机确认、版本、过期和撤销；Go/Python 授权测试，真实设备另行验收 |
| DeerFlow、Gateway、兼容与版本 | Gateway 适配；[deerflow](../deerflow.md)、[deerflow-version](../deerflow-version.md)、[demo](../demo.md) | 唯一锁 → 干净 checkout → build → SQL/MCP；锁反例、驱动与实际 Gateway 专项 |
| 记忆、首页与持续秘书 | Go 策略/投影 + Python memory/runtime；[workspace v2](../specs/workspace-assistant-v2.md)、[personal-memory](../personal-memory.md)、[continuous-secretary](../specs/m4-continuous-agent.md) | policy/source/version → job → memory → snapshot；同时覆盖两个 owner，页面变化加 UI |
| React/Go UI、动效、布局 | 前端组件；[design](../../design.md)、[前端开发规范](frontend-standards.md)、[frontend](../../frontend/README.md)、受影响[产品指南](../product/catalog.json) | tokens → primitive → consumer → 实际 API；design/token + 受管前端 lint/types/unit/build + browser |
| Compose、Kubernetes、冷备恢复 | 部署与 storage；[single-host](../single-host.md)、[ACK](../ack-deployment.md)、[冷备规格](../specs/single-host-cold-restore.md)、[security](../security.md) | images/config → shared home → processes → ingress；Compose/固定 Helm、镜像 smoke、独立空卷恢复 |
| 可观测性 | Go/Python OTel；[observability](../observability.md)、[规格](../specs/vendor-neutral-observability.md) | durable association → propagation → span/exporter；拒绝与失败不改变业务，OTLP fixture 与真实后端分别验收 |
| 公开 Alpha 分发 | 发行维护；[releasing](../releasing.md)、[规格](../specs/public-alpha-release.md)、[发行说明](../../releases/alpha-notes.md) | clean source → 同 SHA candidate/CI → tag/assets；普通测试不发布，不移动旧 tag |
| Router、模型效果与研究 | Router 与评估；[研究入口](../research/router-offline-v1/README.md)、[评估协议](../research/router-protocol-v1.md)、原 dataset/config/provenance | frozen source/input → runner → independent judge → aggregation；先离线，live 有独立预算 |

表中的路径是当前导航合同。入口改名或移动时同次更新，命令参数以脚本 `--help` 和相应指南为准，不从 Issue 正文拼接执行 Shell。

## 可直接运行的基础检查

从仓库根执行；`TASK_BASE` 替换为真实任务起点 SHA。开发依赖与各专项前置条件见 README 和对应指南。

文档/设计/Go与Python tests/wheel已登记在[核心注册表](verification.yml)。可以先 `python scripts/engineering_checks.py plan --base "$TASK_BASE"` 看选择结果，再用 `run` 执行；指定检查用 `--check`。以下原命令继续可用，核心 `full` 尚不能代替未登记的专项、前端全套或其余静态检查。

```bash
python scripts/product_docs.py --base "$TASK_BASE"
python scripts/product_doc_diagrams.py
python scripts/design_gate.py
python scripts/sync_design_tokens.py --check
```

Go 行为变化保留完整离线 owner 检查：

```bash
go -C backend mod verify
go -C backend vet ./...
go -C backend test -race ./...
CGO_ENABLED=0 go -C backend build ./cmd/deermate
```

Python focused tests 先选实际影响的测试模块。例如版本锁先运行 `python -m pytest -q tests/test_deerflow_lock.py`，授权先运行 `python -m pytest -q tests/test_authorization.py`，记忆先运行 `python -m pytest -q tests/test_personal_memory.py tests/test_memory_extraction.py`。这些例子不是完整覆盖声明。准备合并相关 Python 行为变化时再执行当前 AGENTS/CI 的 Ruff 范围、`python -m pytest -q` 和 `python -m build --wheel`。

前端根目录是 overlay，不是完整应用。使用 [frontend_dev.py](../../scripts/frontend_dev.py) 准备隔离目录，在其 `frontend` 中执行当前 CI 的 lint、typecheck、unit、build。已有 [浏览器合同](../../scripts/verify_frontend_contracts.cjs) 的五宽度/双主题 reduce 矩阵与正常动效验收分别报告；截图不代替焦点、点击、IME 和未知状态行为。

## 专项的前提与结果

| 专项 | 复用入口 | 前提 / 副作用 / 结果 |
| --- | --- | --- |
| Gateway/SSH | [demo 指南](../demo.md)、[verify_deerflow_gateway.py](../../scripts/verify_deerflow_gateway.py) | 固定上游与独立 SQL、fixture Worker/SSH；会启动本地进程，收据注明 local/SSH 和是否真实模型 |
| Browser | [design fixture](../../scripts/design_visual_fixture.py)、[verify_frontend_contracts.cjs](../../scripts/verify_frontend_contracts.cjs) | 受管前端、Go、Chromium 与 loopback fixture；仅合成账号，报告 console/network 与写请求数 |
| Image/Helm | [ACK 指南](../ack-deployment.md)、[ack_image_smoke.py](../../scripts/ack_image_smoke.py) | Docker、固定 Helm、构建网络与磁盘预算；只操作本次唯一项目/容器，不影响共享栈 |
| Recovery | [冷备规格](../specs/single-host-cold-restore.md)、[verify_single_host_restore.py](../../scripts/verify_single_host_restore.py) | 一致停写点、独立新空卷和不重叠网络；备份私有，恢复不复活遗忘/撤权，不重放未知工作 |
| OTel | [observability 指南](../observability.md)、[verify_observability.py](../../scripts/verify_observability.py) | 合成 OTLP 接收端；真实 ARMS/其他后端的接入、索引和截图单独计证 |
| Release workspace | [releasing](../releasing.md)、[verify_release_workspace.py](../../scripts/verify_release_workspace.py) | clean source、固定候选；验证器参数与写入范围按 runbook 核对，候选成功不表示公开发布 |
| Live/research | [secretary 验收](../secretary-acceptance.md)、[研究入口](../research/router-offline-v1/README.md) | 指定项目、设备 grant、模型/Native 调用数和时间上限；使用支持的确认流程，结束撤销临时授权 |

专项入口可能启动进程或写入合成数据，不能当只读巡检随手执行。依赖缺失、失败、取消、unknown、not-applicable 与未运行各自报告，不能填成成功。普通离线任务不需要云控制台、私人网络或模型凭据。

## 七类任务走读

本批导航验证逐一核对以下真实任务的源码/既有收据与上述路径；走读验证选路，不宣称重跑历史 suite：

| 任务 | 选择的上下文与检查 | 既有证据 |
| --- | --- | --- |
| #8 产品文档链接 | 文档 → catalog/图示与产品文档 gate | [PR14](https://github.com/mzydmer/deermate/pull/14)与原 producer 的文档/页面验收 |
| 记忆确认写竞争 | Go + Memory → race 与独立恢复 | [修复记录](../change-notes/memory-write-confirmation-2026-11-17.md)、[恢复收据](../verification/memory-authorization-restore-2026-11-17.json) |
| #1 Worker RPC 清理 | Worker → 生命周期、取消与平台差异 | [PR16](https://github.com/mzydmer/deermate/pull/16)与原 producer 的 CI |
| 首页记忆策略 | Memory + Go + UI → version/source 与页面行为 | [工作台规格](../specs/workspace-assistant-v2.md)及 STATUS 中历史验收 |
| 组件化前端 | UI → tokens/primitives/consumer、受管 build 与 browser | [组件化说明](../change-notes/frontend-overhaul.md) |
| #9 固定 DeerFlow | Gateway + version lock → checkout 反例与实际 Gateway | [版本锁收据](../verification/deerflow-version-lock-2026-11-13.json) |
| #4 共同冷备 | Deployment + Memory + Go/Worker → 停写/新卷/身份与撤权 | [冷恢复收据](../verification/single-host-restore-2026-11-16.json) |
