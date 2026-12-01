# 工程工具与可选 Git hooks

在已有开发虚拟环境中执行，依赖安装见 [CONTRIBUTING](../../CONTRIBUTING.md)。工具版本、官方下载地址/资产摘要和 Action 提交登记在 [tools.json](tools.json)。支持 macOS/Linux 的 amd64/arm64；不要求云账号或私人 Skill。

## 安装与验证

```bash
python scripts/engineering_tools.py install actionlint
python scripts/engineering_tools.py install gitleaks
python scripts/engineering_tools.py install pre-commit
python scripts/engineering_tools.py run actionlint
python scripts/engineering_guard.py
```

安装只写当前 checkout 的 `.deermate/engineering-tools/`，不修改全局 PATH、Python 环境或 Git 配置。actionlint安装会同时安装固定ShellCheck，运行时显式指定该二进制，缺依赖就失败，避免本机静默跳过而CI执行更多检查。下载前检查官方仓库和固定版本，校验完整SHA-256/大小后才提取指定普通文件；每次运行重新核对归档和可执行文件。

工具来源为 [actionlint](https://github.com/rhysd/actionlint)、[ShellCheck](https://github.com/koalaman/shellcheck)、[Gitleaks](https://github.com/gitleaks/gitleaks)和[pre-commit](https://github.com/pre-commit/pre-commit)，许可证及上游说明沿用各自项目。仓库不分发下载的二进制，Ruff复用既有开发依赖。

## 先检查，再选择是否安装 hooks

```bash
python scripts/engineering_hooks.py
```

默认只读审计：报告有效 hooksPath 的 scope、目标 hook 是否存在和安装是否兼容。根仓库与其 worktree 通常共用 Git hooks；有自定义 hooksPath 或已有 pre-commit/pre-push 时，安装器拒绝覆盖。它不修改用户级/系统级配置，也不替换既有脚本。

确认要在这个 Git 仓库启用时，贡献者手动执行：

```bash
python scripts/engineering_hooks.py --install
```

| 阶段 | 实际检查 | 失败行为 |
| --- | --- | --- |
| pre-commit | 固定 Gitleaks 的 staged diff、现有 Ruff | 发现疑似密钥、lint 错误或工具缺失就拒绝提交；不静默改暂存内容 |
| pre-push | 仓库受管核心 quick | 失败、超时或缺工具拒绝推送；不运行付费模型、真实 Native 或部署 |

已有 hooks 的维护者可以在自己的入口中显式调用受管 pre-commit 配置，先在隔离仓库检查兼容性。该集成由本机维护者决定，安装器不会自动包装原 hook。普通贡献者未装 hooks 仍能创建提交，因此 CI 继续独立重跑检查，平台合并保护另行核验。

## 全历史扫描与历史摘要例外

```bash
python scripts/engineering_guard.py
python scripts/engineering_tools.py run gitleaks git --redact --no-banner --ignore-gitleaks-allow --config .gitleaks.toml --timeout 60
```

规则继承 Gitleaks 默认规则，无路径或规则级放行。首次161个提交扫描的28条告警均为公开证据中的源码SHA-256；已逐条读取当时Git文件重算匹配。仅将这些具体提交/文件/规则/行号记入 [.gitleaksignore](../../.gitleaksignore)，依据保存在[摘要例外账本](secret-scan-exceptions.json)。

只读 guard 验证 ignore 集合恰好等于账本，逐条从原提交读取 JSON 和源码，检查64位摘要与实际文件一致。新告警不能仅靠增加 ignore 行通过；来源不匹配、错误行/规则、重复例外和未经证明的记录均失败。历史原收据和 producer 不改写。

## CI 与更新责任

现有 product-docs job 安装固定工具，运行 actionlint、工具/安装边界反例及真实隔离 hooks 验收，再核对例外账本并扫描完整 Git 历史。其他原 job 与双平台覆盖保留。公开 artifact 使用明确文件/有限扩展名清单，保留7天；真实数据库、备份、设备身份和测试原始日志不在清单内。

47处 Action 引用按官方 tag/ref 解析为完整提交，具体来源见 tools.json。本轮核对官方引用、Action 元数据入口和原 workflow 权限。Dependabot 仅为 Actions、根 Python manifest 和 backend Go manifest 每周提出 PR；受管前端 patch/lock 继续走原版本合同，机器人不自动合并、发行或部署。

更新工具或 Action 时，由提交者重新读取对应官方来源，更新固定提交/版本/摘要及实际 workflow，运行正反例并留下同源 CI。平台 required checks、Environment 与保护效果仍需实际核验，不能由这些配置文件推断已经生效。
