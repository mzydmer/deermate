# 文档影响检查：新增 DeerMate 前端开发规范

结论：无需更新客户文档

理由：本次仅新增内部工程规范文档 `docs/engineering/frontend-standards.md` 并在 `AGENTS.md` 与 `docs/engineering/ROUTES.md` 中补充导航引用，未改动任何运行时代码、用户界面、交互流程、权限边界、产品限制或对外技术方案，客户可观察行为完全不变。

涉及文件：`docs/engineering/frontend-standards.md`（新建前端开发架构、性能、水合、交互与验证规范）、`AGENTS.md`（补充前端改动必读入口）、`docs/engineering/ROUTES.md`（前端任务路由补充规范链接）。

验证：运行 `.venv/bin/python scripts/product_docs.py --base HEAD`、`.venv/bin/python scripts/sync_design_tokens.py --check`、`.venv/bin/python scripts/design_gate.py` 与 `.venv/bin/python -m pytest -q tests/test_design_system.py tests/test_product_docs.py tests/test_frontend_overlay.py` 核验文档影响检查与门禁通过。
