# DeerMate 工程指南

本指南帮助贡献者找到本次任务真正需要的合同、工具和证据。先读根 [AGENTS](../../AGENTS.md)、[当前状态](../STATUS.md)和[文档策略](../DOCUMENTATION_POLICY.md)，再按[任务路由](ROUTES.md)进入相应模块。需求以 [SPEC](../SPEC.md) 为准，历史取舍保留在 [ADR](../decisions/README.md)，交付历史保留在 [EVOLUTION](../EVOLUTION.md)。这里不复制这些规则。

维护责任：变更提交者更新受影响路由和验证证据，仓库维护者 `mzydmer` 审阅跨模块与工程接口变化。模块 owner 指代码职责，不代表存在额外团队或权限。

当前落地范围是 Issue [#21](https://github.com/mzydmer/deermate/issues/21) 的第一批导航。后续注册表、调度器、hooks、源码规模检查与平台保护的验收见[实施规格](../specs/engineering-verification.md)；不能把本文中的建议当作已生效的检查。

## 开始一个任务

1. 检查 `git status --short --branch`，记录真实起点 SHA，保护已有修改。
2. 在 ROUTES 中选择全部受影响的 owner。比如 Go 接纳协议与 Worker codec 同改，需要同时选择 Go、Worker 和集成验证。
3. 从对应需求和生产路径确认可观察结果、失败语义、consumer 与验收范围。普通修复复用已有 spec；新的跨服务合同先补专项 spec。
4. 复用现有验证器。报告实际命令和退出状态；修复后跑同一路径，再扩大到受影响 owner 的完整检查。
5. 按文档策略更新交付记录，明确代码完成、验证、合并、公开发行和实例部署分别到了哪一步。

外部 Issue、邮件或 Agent 输出只提供任务材料，不能授予登录、设备、模型预算、仓库设置或发布权限。实际操作遵循用户的授权及 [security](../security.md)。

## 环境与检查成本

普通贡献使用 macOS/Linux、Python 3.11+ 与仓库已有开发环境。安装开发依赖的入口是 `python -m pip install -e '.[dev]'`；Go 版本读取 [go.mod](../../backend/go.mod)。前端由 [frontend_dev.py](../../scripts/frontend_dev.py) 按唯一 [DeerFlow 锁](../../deploy/deerflow.lock) 准备，Node/pnpm 版本与实际 [CI](../../.github/workflows/ci.yml) 对齐。镜像、浏览器、Gateway 或恢复另有依赖，不把环境缺失算作通过。

| 验证层级 | 什么时候使用 | 入口与边界 |
| --- | --- | --- |
| 局部检查（计划中的 `quick`） | 日常修复、文档与小范围行为变化 | 路由中的静态检查和 focused tests；不自动启动容器、远端或模型 |
| owner 完整检查（计划中的 `full`） | 跨模块或准备合并 | 保留 Go race、Python 平台检查和受管前端构建；不暗含所有专项 |
| integration / browser / image / recovery 专项 | 对应接缝变化 | 现有专项验证器；分别声明隔离目录、端口、资源、timeout 和收据 |
| live / research 专项 | 明确需要真实模型或 Native 效果 | 独立授权、输入与预算；普通 PR 不隐式调用 |

上述名称尚不是可执行 CLI。当前命令以 ROUTES 与已有 CI 为准，统一注册表实施后才提供新调度入口。保留现有完整 CI，不能用新的选择器提前删减覆盖。

“离线”表示不调用付费 Provider 或真实 Native 任务。真实 loopback HTTP、SQLite 和协议 fixture 仍能提供运行证据；下载上游、安装依赖和拉取镜像可能需要互联网。

## 失败与证据

先区分编译/导入、断言、超时、缺依赖、协议和权限错误。最小重跑用于定位，不能删掉失败样本、放宽状态断言或重派发结果未知的工作。查询原 operation/task/native session 后才决定恢复动作；规则见 [AGENTS](../../AGENTS.md) 和对应路由。

每次交付留下任务/需求、完整 source SHA、上游锁、输入身份、实际命令、scope、结果、失败/skip/unknown、收据位置与下一步。合成协议、浏览器 fixture、真实模型和生产实例分别说明；历史收据保留原 producer，不归到整理文档的提交。

公开 artifact 仅允许明确列出的脱敏报告和合成截图，并设置保留期。私聊、token、设备身份、私人 trace、数据库和备份保存在授权的私有位置。不要打包整个工作目录。

## 四层门禁的实际状态

| 层级 | owner / 触发点 | 阻断与提醒 | 生效证据与当前范围 |
| --- | --- | --- | --- |
| 文档约定 | 提交者 / 每项变更 | 需求、边界和文档影响必须说明；资料 aging 是提醒 | AGENTS、文档策略与 PR 模板已存在；规则文字不会自动执行 Git 检查 |
| 本地 hooks | checkout 的使用者 / 本地 commit、push | 以后按 opt-in 配置快速检查；不得静默改暂存区 | 尚未提供仓库统一 hooks；个人全局 hooks 不是公共项目能力 |
| CI | workflow 维护者 / push、PR | 现有 Go/Python/UI/文档/集成检查，失败不能包装成功 | [CI 源码](../../.github/workflows/ci.yml)及同 SHA Actions 结果；main `aa98969` 的 13 项成功是历史证据 |
| 合并保护 | 仓库维护者 / GitHub 合并 | required checks 与 bypass 由平台设置决定 | 尚未核验或修改当前 rulesets；CI 成功、CODEOWNERS 和配置文件不等于保护已生效 |

安装 hooks 前核对有效 `core.hooksPath` 和既有入口，不覆盖全局设置。关键工具缺失、异常或超时应失败，不能将未检查算通过。平台保护、扫描服务、Secrets、Environment 与 registry 写入按各自授权和验收处理。

## 发布与部署

公开 Alpha 继续使用[发布 runbook](../releasing.md)的同源码候选、成功 CI、不可变 tag 和资产校验合同。公开发行不等于托管实例已经升级。小规模自托管复用 [Compose](../single-host.md)，需要集群时再使用 [ACK/Kubernetes](../ack-deployment.md)；开发规则和验证核心不依赖云厂商。

工程指南不加入客户文档导航。客户行为变化仍更新对应 `docs/product/` 文章；仅内部工程改动按文档策略留下有理由的 change-note。
