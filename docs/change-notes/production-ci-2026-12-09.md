# 单机托管实例的 CI 发布

涉及文件：`.github/workflows/ghcr-images.yml`、`scripts/production_release.py`、`scripts/production_host.py`、`deploy/single-host/deermate-production.{service,timer}`、`backend/cmd/deermate/main.go`、`backend/internal/controlplane/server.go`、`tests/test_production_release.py` 和 `docs/single-host.md`。

结论：无需更新客户文档

理由：此变更只增加维护者使用的生产发布入口和机器可读的就绪响应头，不改变客户页面、账户、工作台操作或使用限制。上线与验证操作记录在单机指南。

沿用 NFR-006 的独立生产发布记录和 NFR-011 的停写恢复点。已有 GHCR 发布 job 产出经过冒烟的固定摘要，独立部署 job 使用 GitHub 内置凭据创建发布请求。现网服务通过出站 HTTPS 获取请求，由本机固定脚本校验和执行。这样可以继续使用原服务器管理边界，无需新增主机入站端口或配置跨实例云命令权限。首次真实切换需要操作员手动选择发布。

验证：Ruff、Actionlint、文档影响检查通过。GHCR、单机包和发布门禁的 Python 测试为 34 通过、3 跳过。

实际发布回执核对：GHCR 名称为 `ghcr.io/<owner>/deermate-<service>@sha256:…`。校验器按 owner 核验摘要路径，与构建发布工具一致，并覆盖嵌套错误路径的反例。
