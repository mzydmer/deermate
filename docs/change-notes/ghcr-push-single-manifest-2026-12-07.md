# 修复 GHCR 单架构镜像构建与推送可靠性

结论：无需更新客户文档。

理由：本次变更新增 `--provenance=false --sbom=false` 单架构构建参数、透传子进程标准输出/标准错误并对 `docker push` 增加有界重试，仅修复 CI 与镜像打包发布脚本对 GHCR 新建包的并发推送可靠性，不改变任何用户界面、功能行为、权限模型或产品指南内容。

涉及文件：`scripts/ack_deploy.py`、`scripts/ghcr_images.py`、`tests/test_ghcr_images.py`、`docs/STATUS.md`、`docs/EVOLUTION.md`。

验证：离线运行 `ruff check`、聚焦 `pytest`（含真实 `helm template` 与打包契约校验）、`scripts/product_docs.py --base b8542115f2a4f178d1a5aef37656611395b18d50` 与 `scripts/engineering_checks.py run --profile quick` 均通过；实际 GHCR 四镜推送在推送至 `main` 后由 `Publish GHCR container images` Actions 工作流验证。
