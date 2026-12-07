# 发布 CI 的依赖兼容性和主分支校验

结论：无需更新客户文档。

理由：本次维护保留现有 SSH 检查的输出约定、原有安装命令和发布物格式。依赖解析和主分支发布凭据检查属于构建维护，产品使用流程不变。

涉及文件：.github/workflows/release.yml 使用与 go-control CI 一致的 Go 1.27.3。pyproject.toml 对开发和 SSH 两种安装路径使用相同的 cryptography 兼容上限。scripts/release_publish.py 在查找 CI 和按运行 ID 复验时都要求 main 分支，tests/test_release.py 覆盖其他分支提交相同 SHA 的情况。

验证：GitHub Actions 运行 47764008523 的 Linux Worker 在 AsyncSSH 2.24.2 与 cryptography 51.0.1 组合上有两项 SSH doctor 测试因标准错误输出失败。升级 AsyncSSH 后应在去除此上限前重新验证 SSH 预检套件。
