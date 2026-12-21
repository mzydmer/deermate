# 文档影响检查：修复 macOS ELOOP 错误码映射与 lazy-panels 单测断言

结论：无需更新客户文档

理由：本次改动仅修复只读调研适配器在 macOS 上未从 `errno` 模块读取 `ELOOP`（值为 62，而非 `os` 缺失属性后回退的 Linux 值 40）导致的跨平台单测失败，并同步更新覆盖层 `lazy-panels.test.ts` 中因 P2 切片 3 新增两处按需懒加载设置页而产生的 `dynamic()` 数量断言（9 → 11）。用户操作、界面表现、权限边界、接口契约与技术方案均未发生变化。

涉及文件：`src/deermate/adapters/research.py`、`tests/test_claude_and_research.py`、`frontend/overlay/tests/unit/components/workspace/lazy-panels.test.ts`。

验证：运行 `.venv/bin/ruff check`、`.venv/bin/python -m pytest -q tests/test_claude_and_research.py tests/test_frontend_overlay.py tests/test_design_system.py tests/test_product_docs.py`、`.deermate/ui-verify/frontend` 下 `pnpm exec eslint --max-warnings=0 tests/unit/components/workspace/lazy-panels.test.ts` 与 `pnpm test run tests/unit/components/workspace/lazy-panels.test.ts`、`sync_design_tokens.py --check`、`design_gate.py`、`product_docs.py --base f323f939b598fe13d5969f45dec23c4eb2948813` 与 `git diff --check`，随后推送并核验 `DeerMate checks` 全 13 项通过。
