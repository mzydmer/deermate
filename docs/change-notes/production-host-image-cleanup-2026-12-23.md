# 单机生产发布切换后旧镜像清理

结论：无需更新客户文档

理由：仅调整维护者单机发布脚本的切换后旧镜像清理逻辑、离线单测与单机运维指南，不影响客户可见功能、界面或工作流。

涉及文件：scripts/production_host.py、tests/test_production_release.py、docs/single-host.md

此前 `47.79.234.242` 在连续发布后 50 GiB 系统盘占用达到 `43.49 GiB`，导致 Deployment `8752582418`（运行 `51012607376`）在拉取前触发空间预检保护并最终于 4 小时后超时（零停机）；人工清理无用镜像和构建缓存后，重跑 Deployment `8778962580`（运行 `51230838996`）已切换成功。

本次在 `scripts/production_host.py` 新增 `cleanup_old_images`，仅在 `edge` 重新启动、`wait_healthy(edge, marker)` 通过且 `production-ci-pending` 清理完成后执行：按受管 `deermate-{gateway,control,frontend,nginx}` 仓库精确筛选并逐个执行不带 `--force` 的 `docker image rm`，跳过当前活跃镜像 ID、`edge`/Caddy 及无关镜像；显式保留 `releases/ci-*/previous` 旧配置和上一版回滚数据卷，绝不执行 `docker volume rm`/`prune` 或 `docker system prune`；清理失败仅打印告警，不影响已上线版本。

主机 `47.79.234.242` 运行的是固定安装副本，后续推送后需由管理员在目标机重新执行 `sudo install -m 0600 scripts/production_host.py scripts/production_release.py /opt/deermate/production-ci/` 才会启用新清理逻辑。
