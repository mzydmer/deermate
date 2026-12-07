<h1 align="center">DeerMate</h1>
<p align="center"><strong>一个私人助手，你的 Agent，你自己的机器。</strong></p>
<p align="center">接着上次聊，记下有用的事，把工作交给你自己的 Codex。</p>
<p align="center">
  <a href="LICENSE"><img alt="MIT 开源" src="https://img.shields.io/badge/license-MIT-black" /></a>
  <a href="https://github.com/mzydmer/deermate/actions/workflows/ci.yml"><img alt="DeerMate checks" src="https://github.com/mzydmer/deermate/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="Alpha 阶段" src="https://img.shields.io/badge/stage-Alpha-555" />
</p>
<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>
<p align="center"><a href="#开始使用">开始使用</a> · <a href="docs/product/guide/overview.md">使用指南</a> · <a href="#研究方向">研究方向</a> · <a href="CONTRIBUTING.md">参与开发</a></p>

DeerMate 是一个可自托管的个人助手：基于 **DeerFlow**，由 **Go 控制端**和 **Python Worker**连接你自己的执行设备。你可以交代一件新事、接着旧话题聊，或把有明确范围的代码任务交给 Codex，在同一个工作台查看安排、记忆和结果。

![DeerMate 助手首页：近期话题、唯一消息输入和已保存的偏好。来自本地真实界面，使用演示账号。](docs/assets/readme/workspace.png)

## 30 秒看懂 DeerMate

[![观看 30 秒 DeerMate 产品概念片预览。](docs/assets/readme/deermate-showcase-preview.gif)](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/deermate-showcase.mp4)

**[▶ 观看 30 秒产品概念片](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/deermate-showcase.mp4)** · [下载 MP4](https://raw.githubusercontent.com/mzydmer/deermate/main/docs/assets/readme/deermate-showcase.mp4) · [真实界面录屏（22 秒）](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/workspace-tour.mp4) · [素材说明](docs/media.md)

此片为概念演绎，用于直观展示 DeerMate 的个人 AI 协作体验、边界控制、本机 Codex 执行、可控记忆与独立验证，并非真实运行录屏。如需查看未编排的真实界面操作，可打开[22 秒本地界面录屏](https://github.com/mzydmer/deermate/blob/main/docs/assets/readme/workspace-tour.mp4)。

## 可以用它做什么

| | 在工作台里 |
| --- | --- |
| **接着上次的事** | 首页带回几条有来源和时间的近期事项；回到原话题继续，或直接交代下一步。 |
| **记下你的习惯** | 普通表达中的偏好可以跨对话使用。在「关于你」查看来源与范围，纠正、暂停整理或忘记一条记录。 |
| **只谈这一次** | 临时话题不读取、不新增长期记忆，普通聊天记录仍会保存。 |
| **让自己的 Codex 干活** | 连接设备上的指定项目；后续追问沿用同一个原生会话和工作区，每轮分别保留结果与验证。 |
| **检查实际结果** | 「我的工作」分别显示执行、独立验证和未知状态，不凭模型一句“完成了”认定成功。 |

新账号默认开启记忆，已有账号保留原选择。执行代码需要配置模型、可用的执行器和有效设备授权。[第一次使用](docs/product/guide/quickstart.md) · [接入设备](docs/agent-authorizations.md)

<details>
<summary>查看手机界面</summary>

<img src="docs/assets/readme/memory-mobile.png" alt="390px 手机记忆管理界面，使用演示数据。" width="390" />

</details>

## 开始使用

公开自托管 Alpha：[v0.1.0-alpha.1](https://github.com/mzydmer/deermate/releases/tag/v0.1.0-alpha.1)（Worker `0.1.0a1`）已公开预发行，提供经过校验的 wheel/sdist 与校验和。[平台、校验、源码构建与兼容回退](releases/alpha-notes.md)。维护者托管实例的 rollout 单独记录。

完整本地工作台需要 **macOS、Docker Desktop、Python 3.12+、Git、Helm 3.18+（3.x），以及 PATH 中可用的 Codex CLI**。脚本首次 `init` 就检查 Codex，`up` 会启动本机 Worker 和使用生成密钥的 SSH 开发连接。先看[平台说明](docs/local-docker.md#主机预检)。

缺少 Codex 时，按 [OpenAI 官方安装说明](https://learn.chatgpt.com/docs/codex/cli#install-codex)安装（macOS：`curl -fsSL https://chatgpt.com/codex/install.sh | sh`），然后在能通过 `command -v codex` 的终端继续。

```bash
git clone --branch v0.1.0-alpha.1 --depth 1 https://github.com/mzydmer/deermate.git
cd deermate
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -e '.[dev]' 'cryptography==48.0.1'
```

此依赖约束使用已发布的 Intel Mac 二进制 wheel；更新的仅源码版本可能需要 OpenSSL 构建工具，见[依赖说明](docs/local-docker.md#主机预检)。

先做主机预检，任一检查失败即停止当前命令块：

```bash
(
  set -e
  command -v codex || { echo "缺少 Codex CLI，请先安装再执行 init。" >&2; exit 1; }
  docker info --format '{{.OSType}}/{{.Architecture}}'
  helm version --short
)
```

预检通过后启动工作台：

```bash
(
  set -e
  python scripts/local_docker.py init
  python scripts/local_docker.py build
  python scripts/local_docker.py up
)
```

打开 **http://localhost:2026**。新 profile 显示首个管理员初始化页即通过启动检查，创建自己的管理员后完成安装。启动不提交模型请求或 Native 轮次，也不要求 Codex 已登录。需要与助手对话时再配置聊天模型；执行代码前，用 `codex login status` 核对登录。可选的[真实执行验收](docs/local-docker.md#可选真实执行验收)是独立步骤，会使用 Codex 额度。首次构建会下载固定版本的 DeerFlow 和镜像依赖。

| 部署方式 | 说明 |
| --- | --- |
| 本地完整工作台、模型配置与验收 | [本地 Docker](docs/local-docker.md) |
| 小型 Linux 服务器，Docker Compose | [单机部署](docs/single-host.md) |
| 只运行 Worker，支持 macOS/Linux | [Worker 安装](docs/local-worker.md) |
| Kubernetes / ACK | [可选集群部署](docs/ack-deployment.md) |

可选 [OpenTelemetry 调用链](docs/observability.md)关联操作、任务和原生轮次；默认关闭、不采集对话正文，可更换兼容 OTLP 后端。[ARMS 配置](deploy/observability/arms/README.md)独立提供。

## 架构与分工

```mermaid
flowchart LR
    U[你] --> G[Go 控制端]
    G <--> R[DeerFlow Router]
    G -->|运行时与授权链路| W[Python Worker]
    W <--> C[你机器上的 Codex]
    G -->|策略与来源| M[个人记忆]
    R <-->|有界上下文| M
```

Router 负责统筹对话，Worker 保留代码工作的独立会话。Go 在接纳前检查身份、项目范围、预算和操作编号。回执丢失后先核对原操作，不重新提交一份相同工作。

个人记忆复用 DeerMem 文件与 FTS5。清楚的偏好走快速整理，一般归纳受模型预算限制。刷新首页不会调用模型，也不会启动代码任务。

传输使用 HTTPS 或 SSH，云端应用和执行端可以读取任务内容；当前不宣称端到端加密。worktree 用于隔离代码改动，不代替操作系统沙箱。[架构说明](docs/architecture.md) · [安全边界](docs/security.md)

## 研究方向

DeerMate 研究怎样让私人助手跨 Agent 会话、跨个人设备持续推进工作。架构借鉴 [DSH Super-agent 的 Router/Worker 思想](https://github.com/deepseek-ai/dsh-superagent-prototype)，重点验证三个问题：

| 问题 | 计划评估的机制 |
| --- | --- |
| 长任务执行时，秘书能否保持响应？ | Router/Worker 分工，已关联事件直通原工作。 |
| 断线恢复后，能否避免重复副作用？ | 持久操作身份、固定原生会话、显式未知状态。 |
| 记忆能否有用、可追溯、可纠正？ | 规范来源、有界召回、范围检查和遗忘屏障。 |

[首批 Router 离线实验](docs/research/router-offline-v1/README.md)已运行 36 项：33 项完成、2 项未知、1 项完整屏障失败；另有同版本独立六项复跑全部通过。公开原始 JSON/JSONL、清单、独立判定器和真实重复副作用负例。脚本 toy 结果不代表真实模型质量、账单或注意力收益。[研究 Spec](docs/specs/m4-continuous-agent.md) · [评估方法](docs/product/technical/evaluation.md)

引用项目请使用 [CITATION.cff](CITATION.cff)。[引用与复现说明](docs/research/references.md)解释本项目取舍，原始固定版本见[既有研究来源](docs/specs/m4-continuous-agent.md#15-调研依据与已接受选择)。实验报告还需记录完整源码提交及数据集/结果版本。

## 当前进展

**工作台 v2 已发布到既有线上实例。** 助手、记忆管理、Go 登录/API 与 Codex 适配均有实现和验收记录。真实模型、原生多轮、浏览器与部署验证分别记录范围，见[验证索引](docs/verification/README.md)。

| 接入 | 当前状态 |
| --- | --- |
| Codex、MCP、受限 HTTPS / SSH Worker 连接 | 已实现；执行需要有效的项目和设备授权。 |
| GitHub 观察 | 单仓库、有界 Alpha；来源和自动执行需另外配置。 |
| Claude / ACP、DeepSeek Harness、Qoder | 其他执行器适配待开发。 |
| Hermesh、Product Hunt 跟踪、邮件、桌面自动化 | 可选桥接与工作流待开发。 |

[开发状态](docs/STATUS.md) · [路线图](docs/roadmap.md) · [变更日志](docs/product/changelog.md)

## 开源生态

基于 [DeerFlow](https://github.com/bytedance/deer-flow)、[Codex](https://github.com/openai/codex)、[MCP](https://github.com/modelcontextprotocol/python-sdk) 和 [AsyncSSH](https://github.com/ronf/asyncssh)。[DSH Super-agent](https://github.com/deepseek-ai/dsh-superagent-prototype)是研究架构参考，[Hermesh](https://github.com/hermeshai/hermesh)保留为可选桥接方向。各项目独立维护，并有自己的许可证与服务条款。

## 参与开发

先读[贡献指南](CONTRIBUTING.md)。编码 Agent 从 [AGENTS.md](AGENTS.md)接续；前端统一遵循 [design.md](design.md)。欢迎贡献执行器适配、恢复场景、记忆反例和可复现评估。

[提交问题](https://github.com/mzydmer/deermate/issues) · [安全反馈](SECURITY.md) · [项目演进](docs/EVOLUTION.md)

[MIT](LICENSE) · © 2026 DeerMate contributors
