# 单机生产发布的空间与公网验收

结论：无需更新客户文档

理由：仅调整维护者的镜像发布回执、单机磁盘预检和健康验收。客户使用方式不变。

涉及文件：`scripts/ghcr_images.py`、`scripts/production_host.py`、`scripts/production_release.py`、`tests/test_ghcr_images.py`、`tests/test_production_release.py`、`docs/single-host.md`。

生产试跑发现单个 614 MiB 镜像层实际下载约 0.1 MB/s。慢链路预取时间与停写切换分别校验。构建回执计入已解包的层大小，避免容器引擎只报告压缩字节。发布超时联动调整涉及 `.github/workflows/ghcr-images.yml` 和 `deploy/single-host/deermate-production.service`。

`scripts/reuse_runtime_images.py` 为慢速主机提供可选的已验证运行层复用。只接受同仓库主分支的成功构建、固定摘要及明确的非运行时差异。源文件、上游版本、构建工具或前端资产发生变化时使用本次完整构建，冒烟始终覆盖实际发布的镜像。

已实测并更新 `docs/STATUS.md` 和 `docs/EVOLUTION.md`。2026-12-09 生产发布运行 48224526716 成功，外部复核 50 个页面静态资源可访问。
