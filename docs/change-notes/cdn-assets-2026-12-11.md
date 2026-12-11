# 从前端发布镜像准备 CDN 静态资源

结论：无需更新客户文档

理由：此变更仅提供可手动运行的发布资产导出工具，直接读取已验收镜像的公开文件，未改变运行时页面、交互、默认部署或任何用户权限。

涉及文件：`.github/workflows/prepare-cdn-assets.yml`、`scripts/prepare_cdn_assets.py`、`tests/test_prepare_cdn_assets.py`、`docs/single-host.md`。
