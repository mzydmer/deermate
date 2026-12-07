# 新增 GHCR 容器镜像自动验证与发布流程

结论：无需更新客户文档。

理由：本次变更新增面向运维与 CI 维护者的 GHCR 镜像打包、启动冒烟与推送工作流，客户产品使用界面、操作方式、权限模型和隐私边界均保持不变，且 `docs/product/` 按规定不收录运维与部署指南。

涉及文件：`.github/workflows/ghcr-images.yml`、`.github/workflows/ci.yml`、`scripts/ghcr_images.py`、`scripts/ack_deploy.py`、`tests/test_ghcr_images.py`、`docs/single-host.md`、`docs/STATUS.md`、`docs/EVOLUTION.md`。

验证：离线运行 `ruff check`、`pytest -q tests/test_ghcr_images.py tests/test_ack_deploy.py tests/test_single_host.py tests/test_release.py`（含真实 Helm chart 与 bundle 渲染检查）、`pytest -q` 全量 Python 单测、`python -m build --wheel`、`product_docs.py --base 8ba4b85` 与 `engineering_checks.py quick` 均离线验证通过；实际 GHCR 推送与包公开可见性需待 GitHub Actions 在 `main` 执行后确认。
