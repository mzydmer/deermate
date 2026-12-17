# 文档影响评估：P2 切片 1（开放多 Agent 适配契约 v1、Codex 平移与 Go 确定性准入）

变更名称：P2 切片 1（开放多 Agent 适配契约 v1、Codex 平移与 Go 确定性准入）
结论：无需更新客户文档
理由：本切片仅完成后端 Python Adapter 契约 v1、`CodexAdapter` 兼容平移、Router Agent 无关工具与 Go 控制面准入账本的内部基础能力，未改动 `frontend/` 页面、安装命令或客户可配置行为；对外兼容性上 `deermate.codex.CodexAdapter`、`GET /capabilities` 与 `continue_codex` 均保持向后兼容，用户可见的新增执行器适配与策略审批入口将在后续切片连同受管界面统一交付并更新产品文档。
涉及文件：`src/deermate/adapters/`、`src/deermate/codex.py`、`src/deermate/models.py`、`src/deermate/store.py`、`src/deermate/worker.py`、`src/deermate/api.py`、`src/deermate/bridge.py`、`src/deermate/ssh.py`、`src/deermate/relay.py`、`src/deermate/mcp_server.py`、`src/deermate/chat_sessions.py`、`src/deermate/deerflow_tools.py`、`src/deermate/session_middleware.py`、`src/deermate/tooling.py`、`scripts/ack_deploy.py`、`backend/internal/controlplane/agent_adapters.go`、`backend/internal/controlplane/store.go`、`backend/internal/controlplane/server.go`、`backend/internal/controlplane/agent_adapters_test.go`、`tests/test_adapters.py`、`tests/test_ack_deploy.py`、`docs/specs/p2-multi-agent-adapters-policy-review.md`、`docs/STATUS.md`、`docs/EVOLUTION.md`
验证：
- Go 全量校验与构建（`cd backend && go mod verify && go vet ./... && go test -race ./... && CGO_ENABLED=0 go build ./cmd/deermate`）：通过（`all modules verified`；`ok github.com/mzydmer/deermate/backend/internal/controlplane 160.683s`，`ok github.com/mzydmer/deermate/backend/internal/observability (cached)`）。
- Python 代码风格（`ruff check ...`）：`All checks passed!`
- Python 全量离线测试与打包（`.venv/bin/python -m pytest -q && .venv/bin/python -m build --wheel`）：`627 passed, 14 skipped, 1 warning in 126.65s`（跳过项为需外部 `DEERMATE_ACK_UPSTREAM`/`DEERMATE_HELM`/`DEERMATE_DEERFLOW_CHECKOUT` 的选择性集成用例），成功构建 `deermate-0.1.0a1-py3-none-any.whl`。
- 设计与文档门禁（`sync_design_tokens.py --check`、`design_gate.py`、`product_doc_diagrams.py`、`product_docs.py --base 519cf8e`）：全部通过。
