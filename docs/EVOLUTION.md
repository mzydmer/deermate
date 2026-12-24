# 项目演进记录

按事件追加项目的重要变化，保留当时的背景、选择、结果和证据。当前状态见 [STATUS.md](STATUS.md)，需求见 [SPEC.md](SPEC.md)。日期按项目记录日期，不把未来计划写成已经发生。

若历史记录有误，追加明确的修正及引用；不要悄悄将旧事件改写成当前结论。后续 commit 可以在合并时补上引用，但无需为了填写自身哈希反复提交。

## E-001 · 2026-10-25 · 项目定位与开源设计预览

- **背景：** 希望一个私人秘书能协调本地和云端 Agent，按职责派工，返回进展与产物。
- **结果：** 确定名称 DeerMate，建立公开仓库，提供中英文 README、架构、安全边界、接入契约、M0–M5 路线、贡献模板和概念视频。
- **交付：** [`9eb2079`](https://github.com/mzydmer/deermate/commit/9eb207939c4cabb0788001cf6424a948af3925b8)。此阶段交付文档与原创概念媒体，没有声称运行能力已经实现。
- **验证边界：** 视频使用模拟数据，不是 live 产品录屏；页面和媒体已检查。

## E-002 · 2026-10-25 · 选择 Python 自有后端

- **原因：** Hermesh 符合远程派工方向，但项目维护者希望后端使用 Python。
- **决定：** DeerMate 自有控制服务、Worker 和适配器使用 Python；计划用标准 SSH；Hermesh 保留为可选桥接，不移植或承诺兼容其底层协议。
- **依据：** [ADR 0001](decisions/0001-python-first.md)，随初始设计记录。
- **影响：** 需要独立完成会话、身份、恢复和远程安全设计，不能将 Hermesh 的能力算作默认方案已经具备。

## E-003 · 2026-10-25 · 建立首个实施目标

- **结果：** 创建 [Issue #1](https://github.com/mzydmer/deermate/issues/1)，定义 Python Worker 与 Codex 单任务生命周期的验收标准，并链接到 README 与 roadmap。
- **交付：** [`e9f228d`](https://github.com/mzydmer/deermate/commit/e9f228dbc443422490cb74c7f695bf24d3e9d360)。
- **影响：** 将大范围私人助手愿景拆为先证明本地任务，再扩展远程与秘书入口的顺序。

## E-004 · 2026-10-25 · M1 本地 Worker 与 Codex 适配

- **结果：** 实现 Python API/CLI、SQLite 任务、幂等提交、Codex 原生会话、worktree、补丁与独立验证记录、取消和继续、显式重启恢复，以及本地接纳边界。
- **关键选择：** 保存原生会话身份；不确定任务不自动重放；无验证或能力被拒绝时要求检查，不将模型文字当作验收证据。见 [ADR 0002](decisions/0002-durable-local-tasks.md)。
- **代码基线：** [`7dfe34a`](https://github.com/mzydmer/deermate/commit/7dfe34ac610a4f2ecd600ab77d28432786916b6a)，分支 `feat/m1-local-worker`。
- **验证：** 18 项离线测试、Ruff 与 wheel 构建通过；[GitHub CI](https://github.com/mzydmer/deermate/actions/runs/40175946902) 的 Ubuntu/macOS 两组通过。真实 Codex 完成临时修复、独立测试与 diff；真实中断和继续保留同一原生会话。
- **证据范围：** 本地 live 测试环境和结果记于 [local-worker.md](local-worker.md#verification)；临时原始记录未保存在仓库。远程、硬崩溃恢复、完整秘书和仪表盘不在本次验证范围。
- **交付状态：** 已推送开发分支；未合并主线、未发布包。PR 创建遇到连接器写权限与浏览器操作问题，不影响代码和既有 CI。

## E-005 · 2026-10-25 · 建立 Agent 接续与规格追踪

- **原因：** 已有 roadmap、架构和操作文档，但缺少统一的 Agent 入口、稳定需求编号、当前交付快照和演进记录。
- **结果：** 增加根目录 [AGENTS.md](../AGENTS.md)、[SPEC.md](SPEC.md)、[STATUS.md](STATUS.md)、本演进日志、决策索引、已有 M1 决策记录和[变更规格模板](specs/TEMPLATE.md)。README、贡献指南和 PR 模板提供接续入口。
- **范围：** 只补文档与协作规则；运行代码基线仍为 `7dfe34a`。本次文档提交是该事件的版本化交付记录。
- **验证：** 本次检查本地文档链接、规格编号与测试/源码映射，并核对远端主线和 PR 状态；不将旧测试或 CI 声称为本次重新运行。
- **下一步：** 优先推进 M2.1 的 DeerFlow 后台 MCP 契约，之后再做 SSH 远程边界。

## E-006 · 2026-10-25 · 本地 Python MCP 与 DeerFlow 驱动兼容

- **目标：** 推进 FR-012 / AC-M2-01，使秘书连接能够提交持久任务，在连接重建后查询同一个 Worker 任务。
- **结果：** 新增独立于执行进程的 stdio MCP 桥接、三个严格 schema 的工具、状态和证据映射、8 秒取消确认预算、错误与身份边界、DeerFlow 配置示例及[接入指南](deerflow.md)。不增加 Go 服务或数据库迁移。
- **关键取舍：** Worker 独立运行；MCP 不持有执行生命周期或直接访问 SQLite；review/recovery 不映射为成功；取消只能确认后返回终态。见 [ADR 0003](decisions/0003-independent-mcp-bridge.md)。
- **代码交付：** [`2a941b1`](https://github.com/mzydmer/deermate/commit/2a941b140348727b6298009dcdf04a3397691caf)，新分支 `feat/m2-deerflow-bridge`，继承此前 M1 和 Agent 文档。
- **验证：** 常规检查 51 passed、1 skipped；显式运行真实上游驱动与桥接/MCP 检查 34 passed；token 边界调整后相关 28 项通过；Ruff 与 wheel 构建通过。新增固定上游驱动的 CI job，但不预先宣称远端 CI 通过。
- **兼容证据：** 实际加载 DeerFlow `a1b89d0432de4e45adc59f512cb25bb386ea1e51` 的未修改 ordinary-task 驱动，经真实 MCP/HTTP 完成提交、重建句柄、取消、完成、失败、待答；底层 Codex 使用离线协议 fixture，本次没有调用真实模型。
- **验收边界：** 没有启动完整 DeerFlow Gateway/SQL tracker 或前端，AC-M2-01 仍为部分验证；没有 SSH/跨主机连接。主线本次核对仍为 `e9f228d`，无开放 PR、无正式 release。
- **接续：** 先补完整 Gateway/SQL 重启验收，再推进 SSH；规格与当前任务分别见 [M2.1 规格](specs/m2-deerflow-task-bridge.md)和 [STATUS](STATUS.md)。
- **追加远端验证：** 推送后的 [CI 40180093367](https://github.com/mzydmer/deermate/actions/runs/40180093367) 在 `6f0a51f` 完成，Ubuntu/Python 3.11、macOS/Python 3.12 及 `deerflow-contract` 三个 job 均 success。此后只补验证记录，未修改运行代码。

## E-007 · 2026-10-25 · 实际 Gateway/SQLite 进程验收

- **目标：** 补上 AC-M2-01 的真实后台服务路径，证明先前驱动检查未覆盖的 SQL 跟踪、进程替换和 HTTP 查询/取消。
- **实现：** 新增 [verifier](../scripts/verify_deerflow_gateway.py)、独立 opt-in pytest 入口与 CI job。启动固定 DeerFlow 的原始应用/lifespan、SQL repository/service、MCP 工具发现/包装/调用及后台 poller，不用 mock 替换这些组件。
- **结果：** 14 项检查通过：Gateway 停止后 Worker 继续运行；新 Gateway 接续同一 SQL/Worker/native ID；原始取消路由取得确认；验证成功/失败返回 SQL/HTTP；Worker 失联成为可重试的跟踪异常，恢复后要求显式处理，没有重复原生会话或轮次。
- **代码交付：** [`14b0d8d`](https://github.com/mzydmer/deermate/commit/14b0d8da17e1978c10a80e7e997aa3f5d962aeb7)，分支 `feat/m2-gateway-verification`，继承此前实现。Worker/MCP 产品运行代码仍为 `2a941b1`。
- **证据：** [有限 JSON 收据](verification/deerflow-gateway-2026-10-25.json)保存源码/lock/verifier 哈希、依赖版本、fixture ID 和检查结果，没有私密路径、token、原始日志或数据库。独立 pytest 入口 1 passed（37.72 秒）；常规 51 passed、2 skipped；Ruff 和 wheel 构建通过。
- **环境：** macOS/Python 3.12.14，完整上游 frozen 环境。为锁定的 cryptography 50.0.0 在忽略目录构建 OpenSSL 3.5.9，没有修改系统安装或正常配置。新增 CI 尚需实际核对远端结果，不能用本地通过替代。
- **边界：** 临时数据库、离线 Codex fixture、带单次密钥的测试提交入口代替模型选工具；没有配置聊天模型，通知 run 在模型装配阶段失败。未验证 UI、模型生成通知、历史库升级、硬崩溃或远程 SSH。未创建产品端点或扩大运行权限。
- **下一步：** M2.2 SSH 身份、密钥和远程 Worker；模型/通知与 UI 体验另行验收。
- **追加远端验证：** [CI 40201412129](https://github.com/mzydmer/deermate/actions/runs/40201412129) 在 `28d6cc5` 完成，两个常规平台、原生驱动和实际 Gateway 共四组均 success；`deerflow-gateway-receipt` artifact 已上传，ID `12601528420`。此后只更新验证记录，未改验收脚本或产品运行代码。

## E-008 · 2026-10-25 · 注册式直接 SSH Worker

- **目标：** 推进 FR-013 / AC-M2-02，通过标准 SSH 使用独立 Worker，保持权限、任务身份和不确定副作用的边界。
- **实现：** AsyncSSH 固定 loopback 目的地转发；显式 known_hosts、专用私钥/token 和可选加密私钥口令引用；注册期限/撤权、定时连接过期、凭据轮换；CLI `--worker` 和远程 MCP；SQLite 实例身份与 `instance_id:task_id` 绑定句柄。没有增加 shell、SFTP、公共 HTTP 或新的加密协议。
- **取舍：** 沿用 HTTP/恢复契约；断线不自动重试修改请求；服务器公钥撤销的既有会话窗口明确可见；权限失效不误报任务停止。见 [ADR 0004](decisions/0004-ssh-loopback-transport.md)。
- **代码：** [`f7804ee`](https://github.com/mzydmer/deermate/commit/f7804eee9f45647222ef5a48e8d19d342a161d1b)，分支 `feat/m2-ssh-worker`，继承此前实现；主线本次核对仍为 `e9f228d`、无开放 PR。
- **验证：** 常规 74 passed、3 skipped；22 项 SSH 协议用例通过并保存[有界收据](verification/ssh-transport-2026-10-25.json)；实际固定 DeerFlow 驱动的 local/SSH 两变体通过；Ruff、wheel 和依赖一致性通过。包括身份错误、凭据权限、撤权/过期、空闲连接关闭、轮换、接纳后丢响应与幂等恢复。
- **环境：** macOS/Python 3.12，AsyncSSH 2.24.1、bcrypt 5.0.0、cryptography 48.0.1、MCP 1.30.0。测试只用生成的密钥、临时真实 SSH 服务器和离线原生 fixture，未访问真实 SSH daemon/用户密钥或请求模型。
- **边界：** 尚非真实双机/OpenSSH/NAT 部署验收；既有实际 Gateway 演示为本地路径，SSH 上游驱动已单独通过。新 CI 将回归并保存两平台 SSH 收据，远端结果需核对后追加。
- **接续：** 合并 Gateway 与 SSH 为同一演示/验收链，再推进已注册真实设备与受限账户部署。规格与操作见 [M2.2](specs/m2-ssh-worker.md)、[SSH 指南](ssh-worker.md)和 [STATUS](STATUS.md)。
- **追加远端验证：** [CI 40206131865](https://github.com/mzydmer/deermate/actions/runs/40206131865) 在 `96ca52b` 四组均 success，覆盖两个常规平台、两种驱动绑定及实际本地 Gateway 回归。已核对两平台 SSH artifact `12604035037` / `12603233873` 与 Gateway artifact `12602959515`；此后只补验证记录，运行代码未变。

## E-009 · 2026-10-25 · Gateway → MCP → SSH → Worker 组合演示

- **目标：** 完成 M2.3，把此前分开的 Gateway 与 SSH 验收接成同一条实际链路，推进 FR-012/FR-013 和 AC-M2-01/AC-M2-02。
- **实现：** 既有 verifier 增加 `--transport ssh`，启动使用临时密钥的受限 SSH 进程并注册真实 Worker 实例；保留本地模式。`--replay` 根据实际收据生成离线 HTML，含事件时间、实例/任务身份、修复 diff 和验证输出。产品运行代码仍为 `f7804ee`，未增加产品权限或工具。
- **结果：** 21 项组合检查通过，覆盖 SQL 提交、实例绑定、Gateway 替换、原始取消接口、成功/失败验证、SSH-only 失联重连、撤权后取消失败及恢复授权后确认、Worker 恢复与无原生会话/轮次重放。五次提交对应五个原生会话/轮次。
- **验证：** 实际 Gateway local/SSH pytest 2 passed（92.59 秒），常规 74 passed、4 skipped；Ruff 与 wheel 通过。[收据](verification/gateway-ssh-2026-10-25.json)含当前源码/工具/renderer 哈希；[回放](assets/gateway-ssh-demo.html)已在浏览器检查单步、10×播放、21 项结果及窄屏布局，无控制台警告/错误。
- **边界：** 同机真实协议与离线 Codex fixture；测试入口只替代模型选工具。原始 diff 从只读 Worker 观察连接获得，任务验证经 Gateway 返回。没有真实设备/OpenSSH/NAT、模型通知、产品 UI、历史升级或硬崩溃声明，也没有修改用户 SSH 配置或调用模型。
- **交付：** 分支 `feat/gateway-ssh-demo`；CI 增加两种 Gateway 模式及 JSON/HTML artifacts，远端结果核对后追加。`main` 本次核对仍为 `e9f228d`，无开放 PR、未发布。
- **接续：** 已注册设备上的受限账户部署与服务验收，之后单独推进配置模型的通知/聊天体验。见[演示指南](demo.md)、[M2.3 规格](specs/m2-gateway-ssh-demo.md)和 [STATUS](STATUS.md)。

- **追加远端验证：** [`728deb7`](https://github.com/mzydmer/deermate/commit/728deb7df1553f10c2d016b91607a615961d2b10) 已推送；[CI 40255200451](https://github.com/mzydmer/deermate/actions/runs/40255200451) 完成且五个 job 均 success，包含实际 Gateway local/SSH。已核对 Gateway local/SSH artifact `12622301410` / `12621728883` 和两平台 SSH 收据 `12621993322` / `12621764111`。此后仅补验证记录，产品运行代码与验收工具未变。

## E-010 · 2026-10-25 · 阿里云 ACK 控制端部署包

- **目标：** 按用户明确要求准备 ACK 部署脚本和快速安装方式；这一要求取代此前暂缓 Kubernetes 的建议。
- **实现：** Python CLI 生成私有配置、准备固定上游、构建/推送 ACR 镜像、脱敏预览、显式 context 的 Helm 安装升级、状态、port-forward 和 SSH capabilities 查询。复用上游 Chart/Dockerfiles，以 Python post-renderer 注入受限凭据和策略，见 [ADR 0005](decisions/0005-ack-control-plane.md)。
- **边界：** 单 Gateway、20Gi RWO 云盘、SQLite/checkpoints、Recreate；保留应用鉴权。默认无 Worker、无公网入口、无 provisioner/RBAC 或云端 bash 工具。私钥/token 进入内存卷中的私密普通文件，部署重启更新；MCP 配置由 Helm 管理。
- **本地验证：** 14 项部署用例通过，包括实际固定 Chart 的 Worker 关闭/启用两种配置；常规初次回归 86 passed、6 skipped。真实 post-renderer 输出已生成；镜像与非 root 启动 CI 结果核对后追加。
- **交付：** `feat/ack-deployment`；[部署说明](ack-deployment.md)、[规格](specs/m2-ack-deployment.md)、公开配置与可选 Ingress 示例。未连接用户 ACK 或私有设备，未调用模型或宣称真实部署成功。

- **追加远端验证：** [CI 40266316155](https://github.com/mzydmer/deermate/actions/runs/40266316155) 在 `ca23f2c` 六个 job 全部 success；ACK job 构建四个 linux/amd64 镜像，并通过 UID 1000 启动、就绪、匿名拒绝、MCP/SSH 导入和 root-owned fsGroup 卷中的凭据复制检查。[保留证据](verification/ack-package-2026-10-25.json)来自已核对 SHA256 的 artifact `12626344052`。未执行 ACR 推送、真实 ACK 安装、前端登录、模型调用或家庭 SSH 连接；此后仅更新文档和证据索引。

## E-011 · 2026-10-26 · 本地 Docker、真实浏览器登录与 Codex 执行

- **目标：** 按用户要求先安装 Docker、启动项目并验收真实执行，云端 AK/SK 后续再接。用户明确选择先验收页面/登录/Codex，暂不接秘书模型。
- **实现：** 新增 Mac 本地 Python 编排与受限 Compose profile，复用 ACK 镜像；只开放 localhost:2026。专用生成配置/SSH 凭据经 Docker API staging 到命名卷，无宿主目录或 Docker socket 挂载。独立 host Worker 使用本机 Codex 登录和生成的 demo 项目；owner/key 入口调用实际上游 MCP/SQL，替代模型选工具。
- **运行反馈：** 修复非 root 无本地用户名导致 AsyncSSH 失败、前端 Corepack 运行时下载，以及构建 HTTP/下载瞬态问题；同步到 ACK layer/post-renderer 和镜像探针，不修改固定上游 checkout/lock。见 [ADR 0005](decisions/0005-ack-control-plane.md)。
- **结果：** 实际容器 Gateway → MCP → SSH → 真实 Codex 修复一行代码，独立 unittest 通过并返回 diff；14 项验收含重复提交、认证边界、Gateway 重启保留 session/SQL/结果。上游 duplicate-owner 409 保留原 Worker handle，attempt 始终 1；重复检查复用持久幂等键，没有新增模型任务。
- **浏览器：** 隔离 Linux Chromium 实际提交登录表单，进入工作区，四项检查通过、无 page errors，截图已查看。未操作锁屏 Mac 桌面或使用个人浏览器资料；Docker 图形首次设置未操作，后台 daemon/实际容器正常。
- **验证：** 本轮常规 91 passed/6 skipped；真实固定 Chart + 本地部署策略 19 passed；Ruff、wheel 通过。[有限收据](verification/local-docker-2026-10-26.json)包含 Docker/镜像身份、源码快照哈希、真实任务/会话、diff 和测试输出；owner 密码、凭据、原始日志不入库。
- **交付：** `feat/local-docker-runtime`；[本地指南](local-docker.md)、[M2.5 规格](specs/m2-local-docker.md)。远端 CI 推送后核对追加；主线本轮核对仍为 `e9f228d`、无开放 PR，未合并或发布。
- **边界/接续：** 秘书模型未配置、无完整对话/通知/路由声明；无实际 ACK/ACR、双机/OpenSSH/NAT 验收。维持本地服务，后续收到云端配置再按 ACK 指南部署。

- **追加本地停启验收：** 已实际执行 profile 的 `down`/`up`，重新登录、原 SQL 结果、Worker 实例/原生会话/attempt 保留，新 SSH capabilities 查询通过；未新增模型任务。三个容器恢复健康并保持运行，结果追加到同一有限收据。

- **追加远端交付：** `bf02720` 已推到 `feat/local-docker-runtime`；[CI 40295603001](https://github.com/mzydmer/deermate/actions/runs/40295603001) 的两平台常规、驱动和 Gateway local/SSH 共五个 job 已核对 success。ACK job 仍构建镜像，尚未确认本轮完整 CI 或取得新镜像探针 artifact；本地真实功能验收已完成。此后只补文档/收据，不修改运行源码。

## E-012 · 2026-10-26 · DeerMate 工作台与统一动效

- **目标：** 按用户明确请求安装 transitions-dev、transitions-polish、text-to-lottie，并在既有本地运行栈上重构前端。M4.1 先做只读工作台，M3 路由/专职 Agent 仍待实现。
- **实现：** 作者固定版本 skill 安装在用户目录；DeerMate 品牌登录/默认首页、真实近期任务筛选和证据、账户作用域 session 草稿交接。使用 hash 校验的源码 overlay，复用原认证、API 和 composer，本地/ACK 共用，无上游 checkout/lock 修改。见 [ADR 0006](decisions/0006-frontend-overlay.md)。
- **动效：** transitions-dev 原 sliding-tabs snippet、transitions-polish 时序/不对称抽屉/短 stagger；原创透明 Lottie 使用官方 Skia player 检查 0/45/89 帧，再在产品自托管 MIT light player 渲染。保留静态 fallback、减少动态效果与键盘交互；不分发 skill 集合。
- **运行反馈：** 本地 MCP 配置 GET 需要同目录锁文件；init 改为 home 卷内 owner-only 普通配置种子，每次 up 应用；staging/凭据仍只读。实际 GET 恢复 200，没有修改 Worker 核心或宿主授权。
- **阶段验证：** 94 passed/6 skipped，实际 Chart/本地/overlay 22 passed，Ruff 通过。首轮生产构建/TypeScript、13 项真实浏览器检查和 Skia 帧检查通过；最终入口/证据摘要/主题和焦点修正的浏览器验收随后追加，不提前宣称完成。
- **边界：** 只读任务范围限最近 20 对话、每对话 20 项；配置不代表设备在线，未配置模型不派单；M3 专职路由、真实云端/设备/NAT 和完整任务控制未新增验收。
- **补记此前 CI：** `bf02720` 的 CI 40295603001 六个 job 均 success；[历史 ACK 收据](verification/ack-package-2026-10-26.json)绑定 artifact `12638651102` 且 ZIP digest 已核对，不覆盖此后前端 overlay。

- **追加最终交付：** `fa452e3` 已推送；本地最终生产/TypeScript 编译、16 项浏览器检查通过，未新增模型任务，已有 Worker 会话/attempt 保留。已查看工作台、证据、深色/手机截图；Skia 0/45/89 及实际播放推进通过。[有限收据](verification/frontend-workspace-2026-10-26.json)保留源码/镜像/依赖身份和检查结果，不含凭据。
- **构建范围：** 本地 npm 下载变慢后复用经 package/lock 摘要核对的同 pin 依赖镜像，重新编译最终源码。[CI 40303558560](https://github.com/mzydmer/deermate/actions/runs/40303558560) 独立执行当前源码的标准四镜像构建，六个 job success，[probe artifact](verification/workspace-package-2026-10-26.json) `12641727909` 已核对 ZIP SHA256。此后只补文档/收据；保持本地应用运行，移除临时浏览器/类型检查容器。


## 2026-10-26 · Go 主服务、登录与管理后台（M4.2）

用户最新要求将主后端、管理后端、用户管理登录及前端接口改为 Go，取代原 Python-only 控制端方向。新增 [ADR 0007](decisions/0007-go-control-plane.md) 与 [迁移规格](specs/go-control-plane.md)，保留原决策的历史理由。

实现独立 Go 二进制：本地登录、摘要持久化会话、会话绑定 CSRF、用户/角色/停用/密码重置、最后活跃管理员保护、偏好、近期审计、工作区摘要和 `/admin` 页面。复用原用户 UUID/密码哈希与偏好；短期真实用户 JWT 连接内部 DeerFlow，去除浏览器伪造 internal 身份和上游认证 Cookie。普通用户执行/配置被拒绝，项目级授权另行设计。DeerFlow、现有 Worker/MCP/SSH 与部署工具保留 Python。

本地 Compose 增加非 root Go 服务，只注入必要 bridge secret，先用 SQLite online backup 保存原数据，再切换 nginx/SSR 入口。ACK 五镜像构建及 Go sidecar/Service 接入保持原 RWO/Recreate 单实例；Python runtime 改为 Pod 内 loopback，健康探针携带固定允许 Host。未连接 ACK、推送 ACR 或宣称生产/HA。

验证：Go 模块校验、vet、7 项竞态测试通过（最终测试 8.666 秒）；常规 Python 94 passed/6 skipped（51.10 秒）；实际固定 Chart/本地/overlay 22 passed（1.50 秒）；Ruff、wheel、原 Chart post-renderer 和标准 Go Dockerfile 构建通过。实际本地 27 项 API 检查及 18 项浏览器检查通过，原账号/历史真实 Codex 任务保留，管理页面可创建/停用，浏览器 page errors 为零。追加 Go 重启后会话/任务保留验证；本轮模型任务为零。Go/API/browser [有限收据](verification/go-control-plane-2026-10-26.json)与[管理页截图](assets/deermate-admin-go-2026-10-26.png)区分本轮和历史原生执行证据。

交付补记：源码 `4af38d6` 已推送 `feat/go-control-plane`；本轮 [CI 40313922279](https://github.com/mzydmer/deermate/actions/runs/40313922279) 的 Go、双平台 Worker、契约及双传输 Gateway 六个 job 已通过，ACK 标准镜像构建仍在运行。另以实际在线备份核对原 owner ID 与密码哈希完全一致，未记录这些值。


## 2026-10-26 · Vercel 风格与统一前端设计规范（M4.3）

用户要求形成 `design.md` 并约束后续所有前端。新增根目录 [设计规范](../design.md)，参考官方 Geist 与 Web Interface Guidelines，定义 DeerMate 自有中性浅/深色 token、无衬线排版、组件、页面模板、状态、动效和验收流程。AGENTS、贡献指南、中英文 README、前端说明均接入该规范；NFR-008 记录长期约束。

React 和 Go 管理页共用 canonical CSS，Go 副本由 Python 标准库脚本同步，构建和 CI 拒绝漂移。首轮落地登录、工作台、证据界面和管理页；保留鹿标、原交互和动画时序。截图复核发现的登录标题衬线继承已修正。管理页移除主说明中的实现细节，密码重置改为遮罩输入的原生 dialog，覆盖 Escape、焦点恢复和提交。未引入 Vercel 内部组件、额外运行时字体或 CDN。

验收：最终 25 项真实浏览器检查通过，原任务 1 条仍可读、page errors 0、模型任务 0；检查浅/深色、390px 手机、键盘/减少动态效果及管理功能。已查看桌面、登录、手机和深色管理截图，见[有限收据](verification/vercel-design-2026-10-26.json)。色彩基础对比度已计算（正文/状态色 >=4.5、必要边界/焦点 >=3）；未声称完整独立 WCAG 审计。Go 7 项测试通过（6.798 秒）、固定 Chart/本地/overlay 22 passed（2.99 秒）、Ruff/token 同步/相对链接通过。标准前端镜像构建通过；最终少量样式修正在 package/lock 完全一致的标准镜像依赖上重新编译，保留 base/最终镜像身份。

当前分支 `feat/vercel-design-system` 基于 Go 分支 `e7db6dd`。补记上一轮 Go [CI 40313922279](https://github.com/mzydmer/deermate/actions/runs/40313922279) 七个 job 现已核对全部 success，含标准五镜像构建；这不是本轮新风格的 CI，也不代表 ACK 部署。本轮设计源代码交付状态另见 STATUS。

设计交付补记：源码 `c349431` 已推送 `feat/vercel-design-system`，最终验收为 25 项浏览器检查通过；[CI 40318918329](https://github.com/mzydmer/deermate/actions/runs/40318918329) 正在运行。本地四个应用容器保持健康。


## 2026-10-26 · 完整开发栈合并 main

按用户明确要求，将主线从 `e9f228d` fast-forward 到 `51d58b2`。当前开发 head 包含所有十个功能分支，保留原有提交历史及分支，没有压缩、重写或删除。GitHub 连接器创建 PR 返回 403；改用已有 SSH Git 权限，通过普通推送完成远端主线更新。无 PR 创建，不声称存在审阅/批准记录。

合并包含 Worker/Codex、MCP/SSH、Go 主服务/管理/认证/前端 API、Docker/ACK 包，以及工作台和 design.md。已核对来源 `c349431` 的 [CI 40318918329](https://github.com/mzydmer/deermate/actions/runs/40318918329) 七个 job 全部成功；其后为文档更新，实际功能代码与已验收来源一致。主线安装说明改用 main；主线 CI 结果另行核对。原生模型任务未重跑，本地服务/账户/任务数据保留。此为源码 alpha 集成，不是 release、ACK 安装或专职路由完成声明。

## 2026-10-26 · 阿里云 ACK 控制台检查与创建草案

用户请求部署 ACK，随后明确尚无集群、先准备创建方案。已检查登录后的杭州/北京 ACK 列表及北京 ACR，并填写尚未提交的基础版单 ECS 开发集群草案。记录实际控制台列出的节点、磁盘、NAT、EIP、CLB 固定报价及未计价项；创建预算、RAM 角色授权、ACR 凭证和集群 API 连通方式仍待确认。账号、网络标识、截图和私有草案留在 Git 忽略目录。

应用草案未复制任何凭据，registry 使用 `pending.invalid`、context 使用 `ACK_NOT_CREATED`，防止被误认为可执行的云配置。实际固定 Chart 离线渲染为 11 个资源/3 个 Deployment，未访问集群 API；没有创建资源、RAM 授权、镜像推送、Helm 安装或模型任务。当前控制台报价与范围见[有限记录](verification/ack-console-plan-2026-10-26.json)；不构成 ACK 实际验收或家庭 Worker 连通证明。

## 2026-10-26 · 最低成本单机运行候选

用户认为 ACK 报价过高，要求最便宜的最小配置。增加可选 [Compose 单机包](single-host.md)与 [ADR 0008](decisions/0008-single-host-budget.md)，使用已有四镜像、本机磁盘和新生成内部密钥，无需 ACK/NAT/负载均衡/镜像仓库。保留 Go 用户/API 权限、非 root、loopback 发布与 SQLite/home；移除本地开发 submit shim，默认模型/MCP 为空，不搬运原生账号或原数据。2 核/2 GiB 是待目标机验收候选，限额不是低内存主机保证。

独立新卷测试四个容器，在合计 1472 MiB/2 核的常驻限额下健康运行，14 项 HTTP 检查和 5 项重启保留检查通过；原部署/Worker 保留。首次探针的 HTTP 状态码、MCP 字段和只读路由预期已按源码修正，应用认证未改变。模型调用 0，未做模型并发或实际 2 GiB 云主机测试。常规回归 96 passed/7 skipped（50.84 秒），实际 Chart/本地/overlay/单机专项 25 passed（1.37 秒），Ruff/wheel 通过；新脚本 lint/渲染检查已接入 CI，远端结果另查。

控制台核对北京轻量 2 核 2 GiB/40 GiB/Ubuntu 24.04 的首年活动与券后报价，自动续费关闭；价格截图/私人计划留在忽略目录，账号/优惠券标识不入库。没有购买、接受协议或声称云端安装完成。来源和边界见[有限收据](verification/single-host-2026-10-26.json)。


## 2026-10-26 · 最低成本云主机创建与 Docker 就绪

用户确认北京 2 核 2 GiB / 40 GiB / Ubuntu 24.04、1 年首购券后零元、自动续费关闭和服务条款后，重新登录阿里云并完成单个轻量服务器订单。收银台显示实付 ¥0 与支付成功，控制台显示实例运行中；没有提交原 ACK 方案或创建其附加资源。此前“未购买”的记录属于准备阶段，现由此条追加更新。

现有 Workbench 免密普通 Shell 已连接，sudo 可用。通过 Ubuntu 官方 apt 源安装 Docker，实际验证引擎 29.1.3 active 与 Compose 2.40.3。内核可见总内存 1613 MiB，Docker 安装后 available 1108 MiB、磁盘剩余约 35 GiB；标称套餐尚不等于应用容量验收。

本机部署包及摘要已准备。浏览器上传要求扩展本地文件权限；当前采用待确认的独立临时 SSH 访问方案，密钥尚未添加，应用未上传/启动。没有云端模型、家庭 Worker 或应用验收声明。[资源准备收据](verification/single-host-cloud-2026-10-26.json)只记录有限事实；私密标识、凭据和截图不入库。


## 2026-10-27 · 最低成本云端单机部署与整机重启验收

收到用户对临时 admin SSH 的明确确认后，完成专用公钥登记、控制台核对的主机公钥固定和传输限制。初版 `permitlisten=none` 公钥选项写法不适用，改用 admin 的 sshd 本地转发限制，语法/生效配置通过；`-R` 与其他目的端口实际被拒绝。24 小时公钥、私人访问脚本和凭据不入库。

上传约 1464 MiB 预构建镜像与新配置，两份 SHA-256 通过；四个 image ID 与已有验证来源一致。Ubuntu Docker 29.1.3 / Compose 2.40.3 下四服务健康，唯一应用入口为 loopback 2027。原本地 2026 四服务及其数据保持。本轮无需新构建镜像或修改应用认证。

实际 18 项初始 HTTP 检查通过，包含 40 次、并发上限 4 的只读请求及匿名/Host/Origin/CSRF 边界。随后受控重启整台主机，boot identity 改变、四服务自动恢复；10 项重启后检查证明原 owner 与会话保留。内置浏览器实际登录、工作台 Gateway 正常、管理页账号列表和重启后页面均核验。初次验收探针修正 canonical localhost 与初始 email 格式；固定上游 redirect 和现有 Go 校验保持不变。

目标机 OS 可见总内存 1613 MiB，负载后/重启后 available 约 695/831 MiB，磁盘约 26.9 GiB；观察点没有 OOM、服务重启计数为零。[有限收据](verification/single-host-cloud-2026-10-27.json)不含云/账号/订单/密钥标识。模型调用 0、家庭 Worker 为空；没有声称模型容量、云到家庭执行链路、公网 TLS、HA 或硬崩溃恢复。下一步单独接模型并设计受限家庭网络。


## 2026-10-27 · 域名候选查询与 HTTPS 草案准备

用户要求进一步配置域名和 HTTPS，并明确选择先查域名候选及报价。已从万网实时公开结果核对可注册状态、首年与续费展示价；域名尚未选定，没有下单或修改 DNS。候选名称、报价和截图仅留在私人目录，避免在注册前公开计划。

核对官方文档：现有北京节点的对外网站需先完成阿里云 ICP 备案，不能由 HTTPS 代替。域名控制台当前要求重新登录，未进入实名资料填写。准备 Caddy edge 与 Go Origin/Host 草案，示例配置使用官方镜像 Caddy v2.11.7 在无网络、无发布端口的临时容器 validate 通过；临时容器已移除。这是配置准备，不是实际证书/HTTPS 或备案通过证明；云端当前仍为原 SSH/loopback 入口，后续依次完成域名选择、注册/实名/备案与公网 HTTPS 验收。


## 2026-10-27 · 暂缓域名，准备公网 IP 与零元首月候选

用户在选定一个域名候选后改为“先开公网访问，先不买域名”。没有提交域名订单或购买域名。核对阿里云关于内地 IP 网站也需备案的官方说明后，准备非中国内地的新加坡候选，未直接公开原北京实例。

同账号重新登录后实际比较通用型与国际型，选择更低标价的国际型 2 核/2 GiB/40 GiB / Ubuntu 24.04，1 个月 ¥39、使用现有券后预览 ¥0、自动续费关闭；非中国优化线路的取舍保留。新订单/资源、跨地域账号配置迁移、24 小时临时 SSH、80/443 公网入口与证书条款已组成可审核草案，等待用户确认，没有提前创建新实例或授权。

原云端 SQLite online backup 与 quick_check 已完成，原服务保持。IP HTTPS 的 Let's Encrypt shortlived/Caddy 示例在 network=none 的隔离容器 validate 通过，issuer 内目录字段按实际 CLI 结果修正为 dir；临时容器已移除。此证据不代表证书签发或自动续期验证。私人密钥、备份路径、账号、优惠券及报价截图不入库。

## 2026-10-27 · 公网 IP HTTPS 部署验收

用户明确批准新加坡零元首月方案、条款、临时 SSH、云账号/配置迁移及公网 80/443 后，已完成国际型 2 vCPU/2 GiB/40 GiB Ubuntu 24.04 实例购买，实付 ¥0、购买时自动续费关闭。保留北京私有实例回退，域名未购买；首月券后优惠不保证续费价格。

新增 `scripts/single_host_https.py` 和 [ADR 0009](decisions/0009-public-ip-https.md)：可选受限 Caddy 2.11.7 edge、持久证书卷、精确 Go HTTPS Origin/Host 与 Secure Cookie，保留原 Compose 备份及私有默认。目标主机公钥经 Workbench 核对；临时密钥限制已实际验证，私钥未离开本机。现有云 SQLite 一致性快照和 5 份应用配置核对后恢复，原 owner UUID/密码保留，没有复制 Mac/native/Worker 凭据。外部验收修正了 IP 无 SNI 客户端的证书选择和未知 Host 空响应，最终正常证书校验与 421 拒绝均通过。

实际完成 24 项初始 HTTPS 检查（含 40 次、并发上限 4 的只读请求）、17 项受控整机重启后检查，以及浏览器登录/工作台/管理账号行与重启后会话保留。证书签发为 Let's Encrypt `shortlived`，正常链/IP SAN 验证通过，同一证书在重启后保留；自动续期配置已启用，尚未观察到真实续期。另一云节点验证 80/443 可达、6 个内部应用/管理/Worker 端口关闭或过滤；没有将受本机代理影响的裸 TCP 结果作为隔离证据。目标机可见内存 1613 MiB，请求后/重启后 available 约 717/829 MiB，磁盘剩余 26.7 GiB，观察点无 OOM；北京及原 Mac 四服务仍健康。见[有限验收收据](verification/single-host-public-ip-2026-10-27.json)。

最终 `python -m pytest -q` 为 **103 passed / 7 skipped**；设置实际上游和 Helm 后，固定 Chart/本地 Compose/overlay/单机/HTTPS 专项为 **32 passed**。Ruff、wheel、最终 Caddy 无网络 validate 通过；CI 增加新 renderer 的 lint 和实际 bundle 契约覆盖。模型调用 0、家庭 Worker 未配置；模型容量、云到家庭执行、HA 和实际证书续期仍另行验收。私人地址/账号/云标识/截图留在忽略目录，公开收据只保留脱敏事实。

## 2026-10-27 · 北京旧节点下线，永久退订待确认

用户在公网部署成功后要求下线并退订北京旧节点，取代此前保留在线回退的安排。停止四应用容器后，将最终一致性数据库、完整应用 home 与配置归档保存到本机私人目录，三份归档/数据库哈希及 SQLite quick_check 通过。控制台关机的令牌/安全验证服务失败后，经既有授权 SSH 正常 poweroff，云控制台确认已停机，旧 2027 隧道已关闭。北京关机后，新加坡 5 项正常 HTTPS 页面/API 检查通过。

退订预览：已区分现金与代金券，无新增支付，具体金额留在私人记录；尚未提交不可恢复的退订，已在完整准备后请求永久释放与退订规则的最后确认。实际退款及释放结果另验。见[下线收据](verification/beijing-retirement-2026-10-27.json)。本轮仅运维与状态文档变更，未重复调用模型或重跑应用测试。

## 2026-10-27 · 北京退订已获确认，受阻于官方身份验证

用户已明确确认永久退订北京旧实例及系统盘并接受退订规则，该授权无需重复请求。三次通过正常费用控制台提交同一实例的退订，均出现空白的官方身份验证窗口；首次未完成后清除日期筛选检查退订订单为 0，未盲目重放不确定请求。完整刷新及正常同账号 SSO 刷新恢复了列表，验证窗口仍无法完成；独立打开官方验证入口仅显示流程已结束。尚无成功退订回执、资源释放或实际退款声明。页面保留给用户完成身份验证。

新加坡在此期间另有 5 项页面/API 正常 HTTPS 检查通过；北京最终备份和停机安排保持。更新[下线收据](verification/beijing-retirement-2026-10-27.json)区分已授权、已尝试与已完成状态；本轮仅运维/文档变更，未调用模型或重复运行应用回归。

## 2026-10-27 · 北京永久退订及退款完成

用户完成阿里云身份验证后，已重新核对北京旧节点：详情页显示“当前资源不存在”，北京列表为空；对应退订订单详情明确显示“退款成功（含券）”，全部退回代金券、现金为零、没有新增支付。最终结算较早预览略有变化，具体金额和云标识只留在私人记录。没有重复提交已完成的退订。

新加坡公网工作台、管理页、owner 与两个 API 共 5 项正常 HTTPS 检查通过，保留实例继续运行。北京最终一致性数据库、完整 home/配置与校验记录保存在本机；旧 2027 隧道已关闭，专用北京 SSH 配置归档，新加坡运维配置保留。更新[下线收据](verification/beijing-retirement-2026-10-27.json)、当前 STATUS 和规格，原保留在线回退的安排已由用户退订要求取代。本轮仅运维/文档变更，模型调用为 0，没有重跑应用回归或新增云资源。

## 2026-10-28 · 家庭 Worker 接入前的只读连接预检

继续开发 M2 接入路径，新增 `deermate ... doctor` 和无参数 MCP 工具 `check_worker_connection`。它们复用已有 loopback/SSH 连接，检查凭据、授权期限、SSH 主机身份、Worker 实例及协议能力，输出有界脱敏 JSON 与明确退出码。成功仅表示 API 当时可达；原生登录、容量、项目授权和任务结果明确标记未检查。SSH 在每次转发前检查协议，不兼容响应在修改请求前被拒绝；撤权检查不将运行中任务误报为停止，恢复连接不创建新任务或原生会话。Go 主后端与管理/登录/前端 API 语言边界保持。

预检专项 45 passed；最终全量 148 passed / 7 skipped（63.03 秒，一条已有 Starlette 弃用提示）；固定上游 local/SSH driver 与实际 Gateway 4 passed（104.17 秒）。最终 SSH Gateway 独立跑过 26 项检查，[收据](verification/worker-preflight-gateway-2026-10-28.json)保留源码/脚本哈希与有限结果。Ruff、wheel 和 diff whitespace 检查通过。本机运行中的 Worker 也通过新 doctor 命令的真实 HTTP 检查，未提交新原生任务。

更新[规格](specs/m2-worker-preflight.md)、README、接入指南、SPEC、STATUS 和 roadmap。MCP 增量工具正常出现在 DeerFlow 工具发现中，原三个后台任务契约和 SQL 跟踪继续通过。公网容器未在本轮升级，真实家庭 OpenSSH/NAT、配置模型后的派单/通知与容量仍待单独接入验收；本轮模型调用为 0。

## 2026-10-28 · 真实秘书模型、原生派单与结果通知

复用本机已保存的千问模型，通过受认证 HTTPS 管理接口接入云端，未写出明文模型 key；云端 catalog/key 均为 0600，加密内容和正式聊天 run 已验证。另更新本地 Gateway 的 Worker wheel，保留原账号、数据库、Go/前端镜像，升级前做一致性备份；仅刷新同机生成密钥的开发注册，没有改变系统 SSH 或云端访问授权。

新增 `scripts/verify_secretary.py`，显式 `--live` 后使用正式 thread/run/checkpoint API，让真实模型先做 MCP 预检再提交一次 demo 任务。真实 Codex 的一行补丁、原生会话/attempt 1、独立测试退出码 0 与 SQL/MCP 结果核对通过，通知 delivered。验收器只读访问操作员本机 Worker 的实例/请求指纹映射，不扩大公共 API 或 MCP 读库权限。稳定 intent 和 run attempted 在发送前持久化；超时/重启只核对，不自动重放。修复本地旧 submit shim 按名字选择工具，兼容新增预检。

初次 12/32 图步骤不足，分别留下聊天/派单 run error；已接纳任务仍完成并通知。保留失败证据并只读核对，修正为 128 图步骤后用独立有界新尝试通过。整轮两项原生任务、9 次 runtime 可观测 LLM 调用，另 2 次 provider 工具探针；不将其等同于账单或 SDK 请求数。最终全量 170 passed / 7 skipped（62.46 秒）、实际固定部署契约 29 passed（1.78 秒）；Ruff/wheel 通过。一条已有 Starlette 弃用提示保留。[公开有限收据](verification/secretary-live-2026-10-28.json)记录源码哈希、成功范围和失败尝试。

真实云到家庭仍需网络接入。已准备两组专用账号/限时密钥、loopback 反向转发、到期移除/断开 timer 及回退脚本；目标 Ubuntu 仅临时配置通过 sshd 语法/生效策略检查，没有激活配置、创建账号或注册云 Worker。新增登录/转发权限已请求用户确认，见[方案](specs/m2-home-reverse-link.md)与[拟议 ADR 0010](decisions/0010-temporary-home-reverse-link.md)。Go 主/管理/登录/前端 API 边界保持；本轮不是浏览器派单、家庭系统 sshd 或公网 Gateway 镜像升级验收。

## 2026-10-28 · 获批临时云到家庭链路与真实派单

用户单独批准两组无 shell/无 sudo 的专用 SSH 账号、单端口转发和最多 24 小时期限后，经阿里云命令助手安装。Mac 主动出站，把已有 loopback Worker 接到云端 loopback 监听；独立 reader 账号仅可读取该监听。固定主机密钥、应用实例与 demo 项目权限保持，Mac 系统 sshd 未修改，原 admin 密钥未延长。实际 sshd 语法/生效策略、特权组检查、9 项正负向 SSH 用例和 systemd timer 验证通过。timer 已 active，固定 UTC 2026-10-30 02:29:56 移除公钥/云端 Worker 凭据并终止专用会话；实际到期尚未观察。

云端从已核对 SHA 的公开 `2e7fdac` 源码构建 wheel，采用当前依赖版本约束和预缓存离线 uvx；未放宽 HTTP 命令白名单。原 Gateway 镜像保持；固定上游后台工具快照不支持热启用，按其生命周期账本/锁激活并做受控 Gateway 重启。首次未启用工具的模型 run 接纳零任务，保留其记录，未重放。临时凭据 staging 已从活动配置和回退归档移除，运行时文件仅 owner 可读，反向私钥和原生登录留在 Mac。

正式云端 run success（3 次 LLM 调用）由真实模型先预检再提交一次，家中 Codex 完成一个 demo 修复。MCP/Worker 恰好一个任务，原生 session、请求映射及 attempt 1 对应，补丁只改预期文件，独立 unittest exit 0，通知 delivered。主动断开专用反向会话后 connector 恢复传输，同一 intent 只读重查通过，没有追加模型/原生执行。浏览器确认公网任务、补丁摘要和独立验证抽屉，未重验浏览器输入/流式 UI。

验收器新增可选公网 IP SSH 路径交叉核对，必须与 HTTPS origin 同主机且与独立本机 Worker 身份一致，阻断时在模型 run 前退出。新增 5 项离线用例，验收器专项 27 passed；全量 **175 passed / 7 skipped**（63.83 秒，一条已有 Starlette 弃用提示），Ruff/wheel 通过。上轮固定部署契约 29 passed，本轮未改镜像模板、Go 或前端，未重复运行。更新[接入规格](specs/m2-home-reverse-link.md)、[Accepted ADR 0010](decisions/0010-temporary-home-reverse-link.md)、[验收指南](secretary-acceptance.md)及[独立脱敏收据](verification/home-link-2026-10-28.json)。

本次证明一个手工配置的限时 alpha 链路；两条 SSH 都在可信云主机终止，云端可读内容。通用设备配对、Mac 重启守护、正式永久接入、项目级 Go 授权及专职路由仍需开发；没有新增付费云资源或公开 Worker 端口。

## 2026-10-29 · Codex 多轮会话按轮保留证据

用户希望网页能持续与远程 Codex 问答。采用 [ADR 0011](decisions/0011-codex-conversation-turns.md)：每轮创建子任务，继承原生会话/工作区和项目策略，父结果不变。SQLite head 原子接纳防止并发/旧父任务分叉；原 CLI resume 限于最新任务。新增 capability 标志、鉴权 continue API、CLI 与 MCP；旧基本操作列表保留，旧控制端可继续原操作。

可选 `continue_codex` provider 按实际 user/chat/incarnation 查询已有跟踪行，把公开 task ID 私下映射到已注册 Worker handle，经原 ordinary driver 形成独立后台行。固定上游要求 task toolset 各角色名称不重复，因此子任务查询/取消使用独立 raw 别名。没有改写上游源码、Go 公开接口或前端，没有自动审批恢复或延长 SSH 授权。

全量 199 passed / 7 skipped（70.73 秒，一条已有 Starlette 弃用提示）；会话/固定部署专项 53 passed；原 ordinary driver 两变体通过，实际 Gateway/SQL/SSH 28 项通过，含三轮/结果保留/跨聊天拒绝/同调用核对。真实公网升级和原生问答仍需单独验收，进度见 STATUS。新增可复用 opt-in 多轮验收脚本，先持久化完整 ledger，再发正式模型 run，未知结果只读核对。

### 同日追加 · 真实三轮已部署验收

源码 `f6e8b21` 已推送。家中 Worker 在无活动任务时一致性备份并升级，保留实例和 4 项既有任务/结果。云端从该公开归档核对 SHA，使用既有基底/依赖构建无网络 wheel 镜像层，更新原 Compose image 并仅替换 Gateway；账号、加密模型、home 卷、Go/前端和 SSH 账号/期限均保留。原到期 unit 哈希不变、timer active，未新增付费资源或公网端口。

原对话的两次真实模型 follow-up 各 success（各 2 次 LLM 调用），通过 scoped provider 接入普通后台任务；累计三项 Worker/MCP 任务共用原生 session/workspace/base/policy，独立测试退出 0、通知 delivered、父证据保留。第三轮原文没有重新发送第二轮标记，Codex 仍准确回忆；两次问答没有改变原单文件补丁。相同 ledger 只读复查通过，总 Worker 任务仍为 6。浏览器核对完整对话与结果，截图留在忽略目录，未重验键入/流式交互。[真实有限收据](verification/codex-conversation-live-2026-10-29.json)保留源码/脚本绑定、部署与边界。另补本地 Gateway 20 项检查通过，SSH Gateway 28 项；不将 fixture 等同于真实模型证据。
# 2026-10-29 · Public tools and connection diagnostics

The minimal profile only configured Codex delegation, while the capability catalog
showed guide entries for web tools. Added bundled public search and a screened Jina
page reader to the common deployment configuration. Added an admin-only Tools &
connections page through the pinned runtime's supported extension/assets API,
retaining Go public authentication and its admin runtime gate. Existing MCP forms
still own configuration and credentials; metadata checks snapshot one saved
platform/current-owner connection, reuse upstream discovery, bound time/concurrency,
and never call a business tool or return raw transport errors. Private connectors
still require separately authorized services/accounts.

Validation: full suite **213 passed / 7 skipped**, actual pinned deployment contracts
**32 passed**, Ruff, wheel (including browser resources), JavaScript syntax and shared
token checks passed. Pinned provider assembly, plugin assets, URL rejections, a real
MCP metadata fixture without execution and public search/read smoke **8 checks
passed**, zero model calls. Local fake-IP DNS correctly blocked domain reads; the
public literal smoke used `https://1.1.1.1/` without weakening URL admission. Cloud
deployment and real model/UI acceptance are pending at this source commit. See
[spec](specs/m2-tools-and-connections.md) and [usage](tools-and-connections.md).
## 2026-10-29 · Cloud tool execution verified

Source `815d8d8` deployed to the existing cloud Gateway. The first packaging attempt
stopped before activation on a resource-directory assertion; reconciled the saved
checkpoint and unchanged original configuration, then completed packaging and the
immutable image update. Existing account/model/Codex configuration and expiry units
were retained; no extra cloud instance or SSH grant was created.

HTTPS/admin login, plugin assets, native tool inventory, saved MCP discovery (three
model-visible Codex tools), unknown-server refusal and anonymous denial passed.
One admitted real chat selected both web tools and received search results/page
content. An obsolete profile-name probe was rejected before run admission and its
attempted intent preserved; no uncertain run was replayed. Browser navigation and
connection test passed. A UI-only refinement removes the duplicate host title and
updates the row label after a test; it does not change the verified tool behavior.
See [sanitized receipt](verification/tools-and-connections-2026-10-29.json).

## 2026-10-29 · Tooling delivery complete

UI refinement `e542b7a` is deployed in an immutable offline Gateway layer; final
receipt confirms the existing home/model/account/Codex settings and expiry units
were preserved, readiness passed, zero active work before replacement, no OOM and
restart count zero at the observation point. The final browser page has one title,
three loaded native tools and a successful three-tool MCP discovery with updated
row status. Desktop dark theme screenshot retained privately. Shared tokens, JS
syntax, wheel resource equality and pinned offline plugin/MCP checks passed after
the UI refinement. Retained successful chat was reconciled read-only after upgrade;
no second model run or native task was submitted. Final sanitized
[receipt](verification/tools-and-connections-2026-10-29.json) separates the
model-verified tool implementation from the later UI commit. Private business-data
connectors and actual temporary-grant expiry remain outside this acceptance.

## 2026-10-29 · One chat, one coding session and automatic names

Added a durable chat admission journal and a fail-closed configured runtime
middleware. Registered raw coding submissions bind executor/server/project once;
later submissions use the existing child-task continuation, including after
restart. Deterministic tracking IDs and run/tool-call identity reconcile duplicate
calls without replay; pending/uncertain, active, changed-project/executor and
ambiguous legacy requests cannot create a replacement session. Names derive from
the first human message, using the existing title/rename state. Added an owned
conversation action to inspect the canonical journal. Go public auth/API ownership
and Worker/native grants are unchanged; Claude execution remains unimplemented.

Full suite **244 passed / 7 skipped**, pinned deployment contracts **32 passed**,
configured middleware/real LangChain graph **10 checks**, actual Gateway local/SSH
**22/30 checks** passed. New Gateway cases prove repeated raw submit becomes one
root plus continuation across restart; reconciliation/project refusal adds no
native turn. Ruff, wheel, JS syntax and shared token checks passed. Native/model
work in these receipts is fixture-only; cloud deployment and real Codex/UI checks
are pending at this source commit. See [spec](specs/m2-chat-session-binding.md),
[ADR 0012](decisions/0012-one-chat-one-coding-session.md) and
[offline receipt](verification/chat-session-binding-offline-2026-10-29.json).

## 2026-10-29 · Single-session cloud and browser acceptance

Implementation `4e5c05d` is deployed as an immutable offline Gateway layer. Ready
checkpoint, original home/model/account/Codex configuration, unchanged expiry
units, no OOM and restart count zero were verified in the saved deployment receipt.
No Worker grant, new cloud resource or frontend image rebuild was required.

Two normal user runs deliberately selected the raw `deermate_submit_task` tool.
The server created exactly one root and one child: same binding, native Codex
session, registered project and workspace. Both independent validations exited 0
and completion notifications were delivered. The first message automatically
named the chat; a real browser rename persisted through the second question. The
conversation action displayed the canonical round-two native ID and completed
state. Private screenshot and attempted intents are retained; no uncertain request
was replayed. Public [live receipt](verification/chat-session-binding-live-2026-10-29.json)
contains no account credentials, live chat/native IDs or workspace paths. The
separate [offline receipt](verification/chat-session-binding-offline-2026-10-29.json)
covers failure/concurrency/restart cases. Claude execution and actual temporary
access expiry remain unverified.
## 2026-10-29 · 个人记忆与今日简报规格提案

用户要求对私人助手记忆和首页做大迭代，并明确先出 spec、不写代码。本轮准备
[M4.4 规格](specs/m4-personal-memory-briefing.md)及
[ADR 0013 提案](decisions/0013-memory-backed-personal-briefing.md)，补充 FR-023–FR-028
和未勾选路线图。首页方向为个人问候、可核对的今日关注、可解释的新话题及明确动作；
区分长期记忆、关注主题和进展证据，约定来源时效、更正/遗忘、权限/预算与单会话关联。

核对了当前首页/Go 用户模型和固定 DeerFlow 记忆接口的源码，确认最小部署记忆仍禁用，
称呼/时区和新的简报能力均非现有功能。仅验证文档链接、需求引用和 diff 范围；没有
改应用代码、启用记忆、导入私人历史、调用模型、创建调度或部署。所有新增验收标准待
后续实施与评审，不能视为已通过。

## 2026-10-30 · 记忆技术原型与关键时序设计

按用户要求补充[技术设计](specs/m4-memory-technical-design.md)：五条时序图覆盖采集、
召回注入、简报发布/读取、首页动作、纠正/遗忘竞争，另有事实生命周期图。提交可编辑
Mermaid 源和六张 SVG；用 Mermaid CLI 11.4.2 实际渲染，并逐图检查 PNG 预览。

按固定上游 `a1b89d0432de4e45adc59f512cb25bb386ea1e51` 源码明确原型为 Go/现有 SQLite
产品层加本地 DeerMem：Markdown 事实、JSON 共享摘要、FTS5/BM25 派生检索。说明默认检索
和上下文注入不同、词法相关性模式会绕过 FTS5、提取队列仅在进程内；Go 持久作业、
提交回执/策略门禁、项目过滤及摘要删除谱系需要后续实现。同步主规格、ADR 和接续状态，
仍为 Proposed，保留 MEM-01–MEM-21 待验收状态。

本轮只检查固定源码、文档链接/需求引用、SVG 与 Mermaid 渲染及 diff；没有变更应用依赖、
代码或配置，没有启用记忆、回填历史、调用业务模型、创建调度或部署。渲染工具仅安装在
被忽略的本地工具目录，没有加入产品镜像或运行时依赖；图形验证不代表记忆功能验收。


## 2026-11-02 · M4.4a 个人记忆基础实现与本地验收

用户同意开始实施后，先交付[个人记忆基础](personal-memory.md)：Go 提供称呼/时区、独立启用策略、显式事实 CRUD、来源哈希/版本引用、确定性存储投递与遗忘屏障；工作台提供管理和个人问候。受限 Python 适配器复用固定 DeerMem 文件事务、FTS5/BM25、中文 tokenizer 和上下文格式化；仅本人个人范围，不启用旧全局记忆或共享摘要，不自动回填历史。最多 2,000 条未清理事实/用户、50 条列表页、10 条搜索结果，近期明确偏好有独立召回入口，按约 1,500 tokens 的离线估算预算注入。

投递在短暂共享 SQLite 保留期间复核账号/策略和目标屏障，期间不调用模型；Go 单次投递一个操作，队列跳过停用/待完成账号以免阻塞其他用户，并保留回归测试；重启按固定事实与 provider 操作标记核对，不重放模型或 Native。纠正先撤下旧事实，遗忘先停止读/注入再清理正文；不因另一条事实的删除取消无关显式保存。读取核对规范正文 revision/哈希/来源标记；账号切换时检查身份预期头并清除未使用前端查询缓存。原公开 memory/provider 入口不能绕过个人 Go API。架构选择由 [ADR 0013](decisions/0013-memory-backed-personal-briefing.md)接受并分阶段落实。

[脱敏收据](verification/personal-memory-2026-11-02.json)记录：15 项固定 Provider/真实 LangChain 图契约、21 项实际 Go→Gateway API 和 9 项真实浏览器检查通过；普通 Python **244 passed / 8 skipped**，Go mod/vet/race/无 CGO 构建、Ruff/wheel、前端 TypeScript/生产构建与 token 一致性通过；本轮实际固定 Chart/Compose/单机/HTTPS 子集 **24 passed**。浏览器验证保存/中文搜索/纠正、关闭后管理/遗忘、账号切换、390px/浅深色/减少动态效果。首个缓存验收镜像遗漏旧模板中的 token import，在截图复核时发现；最终从固定源码应用全部集成补丁重建、核对全部源文件，并加入实际样式变量/控件边框检查，不能把先前仅操作通过视为最终视觉验收。

独立四服务在合计 1472 MiB 容器限额下健康，无 OOM 观测；保留证据后停止临时环境，不代表实际 2 GiB 云主机压测。没有真实模型/Native 调用、云访问、新资源、授权延期或既有本地/云端升级。自动提取、项目来源、关注主题、今日简报及一键动作仍待后续阶段；完整 MEM-01–MEM-21 未标记全量通过。原临时 SSH 授权已过期限，实际云端清理和证书续期本轮未核对。


## 2026-11-02 · M4.4b 从新对话保存明确记忆

在 M4.4a 基础上加入默认关闭的独立采集开关；新普通对话中的“请记住：我偏好简洁的中文回答。”可自动保存并从记忆列表打开原对话。采用有边界的确定性规则，仅接纳明确个人偏好/长期目标/学习背景，不调用提取模型，不把项目指令、引用、助手/通知/建议、回放或一次性提问当成稳定偏好。语义推断和自动更正仍待后续带预算实现，见[规格](specs/m4-explicit-memory-capture.md)。

Go 在真实 run 成功接纳后核对固定 SQLite 中的 owner、interactive origin、原消息 ID/正文哈希、当前 incarnation 和个人范围，原子保存来源与现有投递账本；不复制原对话正文，不改变聊天请求/响应或执行授权。存储恢复继续按原操作核对，采集失败不重发聊天。每日明确采集限每用户 50 条、实例 500 条（UTC），独立于主动聊天。旧 schema 升级保留资料和事实，自动采集默认关闭。

手动纠正推进旧采集的版本屏障；显式单事实投递仍按目标屏障复核。内部适配器在规范写入、排名及最终注入前检查来源；对观察到的删除、编辑、换代/范围变更保留单向失效标记，移除编辑记录也不会复活旧偏好。管理页隐藏失效正文并允许清理；用户手动纠正后的事实脱离旧对话来源。provider 文件事务、FTS5、格式化器与单投递队列继续复用。

[脱敏收据](verification/explicit-memory-capture-2026-11-02.json)：**25 项固定存储/图/来源契约、33 项实际 Go→Gateway API、14 项浏览器检查通过**；另用真实输入框/SDK 验证两轮流式对话，普通问答不采集、第二轮明确指令保存成功；Python **244 passed / 8 skipped**，Go mod/vet/race/无 CGO 构建、Ruff/wheel、TypeScript/前端生产构建、24 项固定 Chart/Compose/单机/HTTPS 子集与 token/JS 检查通过。浏览器检查开关、正常合成 run 的来源链接、原对话内容、来源移除后的隐藏/清理、账号切换与手机/深色模式；来源列表及手机截图已复核。完整前端 1,301 个源文件、安装后 Gateway 源码和 Linux 控制端 binary 已核对。

独立四服务在 1472 MiB 合计容器限额下健康，无 OOM 观测；证据保留后停止临时环境。仅使用合成账号和离线 Fake 对话模型，没有真实供应方/Native 调用、云访问、新资源、授权延期或既有本地/云端升级。额外提取模型调用为零，不代表真实模型质量或 2 GiB 主机容量验收。下一步为关注/任务证据与有来源的首页读模型；语义提取、项目范围、简报动作和完整 MEM 标准保留未完成状态。


## 2026-11-02 · M4.4c–e 个人关注、确定性简报和首页动作

连续完成显式长期关注、真实任务证据、最多三项今日关注、已读/暂停/完成/当天隐藏，以及最多两个有效个人目标的新话题建议。关注独立于最近 20 条，来源删除/归档/换代/范围变化隐藏旧内容；任务完成、独立验证、取消请求和最后同步分别展示。Go 继续拥有公开策略和动作账本，DeerMem 仍保存目标正文，没有新增服务或通用记忆引擎。

首页 GET/刷新只读现有记录，语义版本不随核对秒数变化，不调用整理模型或 Native。点击前预览规范问题和范围，持久 intent 后才接纳。只读跟进沿用原对话，目标建议新建有正常名称的本人对话；两种运行的工具集为空，实际工具入口仍强制拒绝。下一条普通消息不继承这次限制。Codex 单轮续接比较原项目/执行器/head 指纹，复用原 journal/ordinary driver；未知结果不盲重放、不会新建替代原生会话。原始插件与保留幂等键由公开 Go 代理封锁。

[收据](verification/personal-home-2026-11-02.json)：固定 Provider/真实图/来源/首页能力 **41 项**、实际 Go→Gateway API **43 项**、浏览器 **14 项**通过；API 包括双进程重启后的 intent/暂停/目标建议保留，浏览器包括结果/新话题命名、反馈、手机 44px 点击区、深色/减少动态、错误恢复、键盘及账号切换。Python **244 passed / 9 skipped**，Go mod/vet/race/无 CGO 构建、Ruff/wheel、TypeScript/生产构建、**27 项**固定部署/overlay 子集、共享 token 和源码对应关系通过。复核 1,302 个前端文件、28 个 Gateway 安装文件和 Linux 控制端 binary；手机及桌面截图已查看。

验收仅用合成资料、离线 Fake 对话模型与 continuation Submitter 测试替身，没有真实供应方/Native、云访问、新权限或 SSH 延期。四服务在合计 1472 MiB 容器限额下健康且无 OOM 观测，保留证据后停止临时环境；不代表实际 2 GiB 主机压测。完整 MEM-01–MEM-21 仍未全量通过：语义自动提取/归并、共享项目、历史导入、持久模型作业预算、外部订阅、真实新入口执行及性能继续跟踪。既有本地与云端未升级。

## 2026-11-03 UTC · M4.4a–e 云端升级与首页显示修正

按用户指令升级既有新加坡单机，没有创建 ACK 或其他云资源。用户单独批准一小时临时 admin/sudo SSH，禁用转发、PTY、Agent/X11；经已登录控制台核对主机密钥，上传 SHA-256 校验后的预构建升级包。升级前保留 SQLite 一致性备份、应用/配置归档及旧镜像，先核对没有活动任务。Go/Gateway 部署 `701a309`，运行配置和后续启动用的源配置同步；保留账号、历史对话/任务和加密模型文件。

首次只读准备因 Node 参数误用停止，修正后才进入正式切换。第一次正式切换发现自制包中的 Go binary 缺执行位，自动恢复旧镜像/配置，未恢复或覆盖数据库；保留失败证据，将执行位修正为 0755 并核对可执行后，第二次切换成功。公网页面又发现未保存个人时区时问候取设备时间、简报取 UTC，以及关注选择器显示 UUID 两处缺陷；`ad37588` 统一个人时区/默认 UTC 并复用既有对话标题工具。TypeScript、生产构建和共享 token 检查通过；该修正后端/Python 源码与 `701a309` 相同，仅替换前端。服务器核对 5,619 个前端源码/编译资产、28 个 Gateway 安装文件和 Go binary 哈希，原安装未混入 Fake 模型。

[脱敏云端收据](verification/personal-home-cloud-2026-11-03.json)：最终公网可信 HTTPS/API **25 项**、实际浏览器 **8 项**通过，覆盖原登录/密码、9 个旧对话及抽样消息、模型目录、个人资料/空关注/简报、默认关闭、owner/CSRF/匿名/原始插件拒绝、时区/对话名称和 5 项历史完成任务。1 个账号、9 个对话、19 次运行、5 个任务的历史行哈希以及模型文件字节保持。五服务运行正常，四个有 healthcheck 的服务 healthy，均未观测 OOM；主机 available 内存观察值约 647 MiB，不是负载或性能验收。最终深色桌面截图已查看，截图和原始私有痕迹仅留在 Git 忽略目录。

临时部署公钥已删除，在配置到期前用同一密钥建立新连接得到 publickey 拒绝；本机部署私钥随后删除，其余公钥保持。旧家庭 Agent 授权期限及配置字节未更改，未恢复链路、调用模型/Native 或创建生产测试事实/关注。记忆/明确采集/目标建议仍默认关闭，不自动导入历史。原 localhost 实例未升级；实现阶段完整本地检查保留 `701a309` 的原收据，本次不重跑或扩张其声明。完整 MEM、真实新首页 Native 入口、实际负载、旧家庭授权到期清理和证书实际续期仍需分别验收。

## 2026-11-03 用户管理 Agent 授权

用户要求从设计进入实现并上线。新增 Go 管理页/API、显式期限/范围、逐版本本机确认、取消待确认、撤销与状态观测；以主动出站 HTTPS 替代新增 SSH 账号/到期 timer 的产品化依赖，保留旧 SSH 方式与历史任务。Go 与 Worker 双向接纳、90 秒观测和单 owner 门禁在提示词外执行；过期队列不启动，在途 finish/stop 策略独立测试。见 [ADR 0014](decisions/0014-user-managed-agent-authorization.md)与[指南](agent-authorizations.md)。

Python 250 passed / 9 skipped；Go mod/vet/race/无 CGO/Linux 构建、Ruff/wheel 和 29 项固定部署子集通过；真实 Go→连接器→Worker→离线 Native 的修复、验证、幂等与撤销通过，浏览器确认待本机状态、取消与 390px 布局。本条先记录本地验收；云端上线与旧过期记录导入在实际完成后另记，不能据此推断已恢复本机执行权限。

## 2026-11-03 · M4.5 持续任务方案待用户审核

用户要求基于前项调研先制定 spec 和 plan，审核通过后再开始改造。以 `19284cd` 为设计基线，新增[持续任务/事件调度/可追溯记忆 spec](specs/m4-continuous-agent.md)、[P0–P7 实施 plan](specs/m4-continuous-agent-plan.md)和 [Proposed ADR 0015](decisions/0015-continuous-agent-control-plane.md)，在基础规格保留 FR-030–FR-032 为拟议需求。

方案复用已经实现的用户授权、出站 HTTPS、原 Worker/driver/journal 和 DeerMem；Go 保存持续工作及事件，DeerFlow 负责受限研判与秘书对话，执行仍保持一对话一原生会话。首期单仓库/Codex，先观察/本人接纳，再接入有边界的 auto；明确引用召回、预算/背压、未知结果核对、来源失效、UI 与升级回退要求。其他执行器、站外写入、语义提取和模型 Watchdog 留在后续。

所有实施项、CONT-01–CONT-19 和实机验收均未开始；本轮只检查设计文档的链接、编号及边界一致性，不调用模型/Native、不调整线上服务或权限。接受设计与实现、验证、发布分别记录。

用户进一步询问是否体现 DSH Router 思想后，明确补入独立持久 Router Session、host 工具边界、异步 Assessor/Worker 回报、已关联 Thread 直通及越范围 handoff。区分 Go 确定性 dispatcher、DeerFlow Router、Codex 任务会话和设备 Worker 服务，避免只有一个改名的聊天入口。新增 CONT-20–CONT-23；全部 23 条仍待验收，spec/plan/ADR 保持待审核。

## 2026-11-03 · README 研究定位与可复现评估方向

按用户要求在中英文 README 增加研究问题、明确标注为 Proposed 的 Router/Worker 图、Go/Router/执行会话分工、五项可测量价值，以及受控对照/消融和开放复现材料的计划。归属 DSH 与上下文工程的设计来源；不宣称新算法、已有 benchmark 或未经测量的性能提升。plan 增加 R-EVAL-01–R-EVAL-05，区分离线调度测试、真实模型质量、功能验收和注意力代理指标。

同时修正 README 中设备配对仍规划、旧临时链路仍可用、个人首页未升级云端等过时表述，保留本地授权验收和历史真实 Native 证据的各自边界。本轮仅编辑文档并核对链接、状态与中英文内容，不运行模型/Native 或上线新架构。

## 2026-11-04 UTC · M4.5 获准进入实施

用户明确批准按 spec/plan 连续开发，设计和 ADR 0015 转为 Accepted。以 `5a1ed3a` 为实现基线，先核对固定运行时、原生 journal、用户授权协议与幂等查询，再逐阶段实现。批准不代表 CONT 或比较实验已经通过，也不恢复旧云端/家庭授权。


## 2026-11-04 · M4.5 第一轮实现进入集成验收

新增 Go 工作/事件/决策与发送屏障，固定 DeerFlow 的持久 Router/无工具 Assessor 适配、原 journal 的 Native 续接、只读 GitHub 来源及来源失效检查、有界检索和工作首页。持续任务协议由设备心跳明确报告；新模块与来源默认关闭，auto 仍需有效范围和非零额度。

隔离 Compose 的合成账号通过真实页面完成两轮离线 Router 对话，使用相同 Thread；既有个人部署未作为 fixture。当前细化仍在测试，完整验收、低内存测量、真实 Provider/Native 与云端交付尚未由本条记录确认。见 [实施记录](specs/m4-continuous-agent-plan.md)。

## 2026-11-04 · M4.5 Alpha 恢复、授权与完整离线链路

`b952ee9` 在 `e172857` 第一轮实现上补齐固定授权/设备/版本检查、Assessor 独立槽、明确拒绝的持久回执、账户重认证后的只读核对、来源规则/批次快照和失效索引、原生 head 改变的显式恢复。新一轮排队清除上一轮验证标记/摘要，历史回执仍保留。新增独立 fixture 准备、API/进程中断、低内存读取、完整 Native 协议和指定旧 Go 镜像回退脚本，默认不接触个人或云端实例。

最终 Go mod/vet/race/无 CGO 构建、Python **260 passed / 11 skipped**、固定 DeerFlow **37 passed**、Ruff/wheel、TypeScript/完整生产构建、共享 token 及实际固定 Helm/Compose **29 项**通过。真实 Go/Gateway 完成两轮同一 Router Thread，并在接纳后丢 ACK/重启 Go 时核对一个原 run，perform 计数为 1。实际 ordinary driver→relay→连接器→Worker→假 Codex 两轮共用一根，两次独立测试通过；Native 在途时 Router 能处理新输入。没有真实模型/Codex 调用。

1,000 个合成工作/10,000 个事件，各 100 次、并发 1 的列表/详情/引用/搜索 p95 为 69.666/39.341/42.354/84.995 ms，四服务健康，无 OOM，容器合计限额 1472 MiB。初次误用跨架构 binary 已排除；amd64 的全量 BM25 评分搜索 p95 505.319 ms 未达标，改为最近索引匹配上限 20 后通过。结果不是冷读、真实 2 GiB 主机或 Router 对照实验。

早期 toy Worker 镜像缺 Git、MCP CLI 命令错误分别阻断准备/派发；后者留未知操作，没有重放。修正后用全新隔离实例完成原生链路。停用模块→指定旧 Go `m4c`→新镜像实际保留账号/线程/工作/journal 及未知操作，未覆盖数据库。最终 Python/Gateway 32 个源文件及前端 16 个 overlay 文件与实际镜像逐文件匹配；完整 Native 镜像早于最终 Go 验证标记修正，后者以专项及最终 race 回归验证。

同源 390px iframe 的浅深色、未授权按钮与键盘焦点已经真实检查并留截图。完整 CONT-16、更多中断/公平性、真实 GitHub/Provider/Codex、云端发布和 R-EVAL 比较仍未完成；原个人 2026 实例未升级，旧 SSH 不恢复。中英文 README、基础规格、plan、STATUS 和[使用指南](continuous-secretary.md)已同步实现/验收/部署边界。[脱敏收据](verification/continuous-secretary-2026-11-04.json)保留失败与限制。

交付核对：本轮 Git SSH/HTTPS 推送分别因公钥/凭据不可用而失败，远端 main 通过 GitHub 连接器核对仍为 `5a1ed3a`。本地提交完整保留；没有借插件另造提交链或改写远端历史。两个独立合成 Compose 已停止，数据/未知操作证据保留。

## 2026-11-04 · 持续秘书真实视口验收与前端恢复修正

用户解锁 Mac 后继续实际浏览器验收，在独立 2037 合成实例发现工作间追问草稿串用、已结束工作仍有输入，以及手机控件被后置样式缩小。现按工作保留草稿，已有原生轮次须填写明确下一步；成功回执只清除本次提交的同工作草稿。另修复未知回执后 revision/head 投影改变可能换操作 ID 的问题：页面内保留原完整请求和 ID，明确拒绝才释放，刷新后的恢复仍走服务端原操作核对。

补工作/回执/规则/建议的加载与空状态，关键读取失败时保留内容、提示过时并停写；局部规则/回执故障可独立恢复。真实 Chrome 390/1280/1440px、浅深色、键盘焦点与减少动态通过；临时 nginx 注入规则/回执 503 和工作列表过时后，写入停用、原操作核对仍可用，恢复后原两条回执和动作重新可读。普通合成用户看不到 owner 的持续工作和草稿。8 个合成阶段只验证文案与布局，不冒充真实取消/路由生命周期。

Node 24 离线意图恢复 8 项、overlay 3 项、相关部署/前端子集 24 passed / 3 skipped、Ruff/token、完整 TypeScript/Next 生产构建通过。最终运行镜像 17 个 overlay 源文件逐一一致。验收前后 run=7、Native task=2、模型预算预留=5，没有新增模型或 Native 调用；Go/Worker 未修改，未重跑上轮完整套件。新增 CI job 尚未在远端运行。macOS 后续自动锁屏时通过浏览器视口能力继续；带原设备工具缩放的截图已排除，公开截图来自新建的正常标签页。

[UI 收据](verification/continuous-ui-2026-11-04.json)与新截图保留实际范围。来源候选/凭据失效/背压的完整 UI 矩阵、真实 Provider/Codex/GitHub、云端及 R-EVAL 仍未完成。浏览器临时视口已恢复，2037 fixture 已停止且保留数据，个人 2026 与云端不变，未恢复旧 SSH 或新增真实设备权限。本轮未重试远端发布。

## 2026-11-04 Agent 授权首期上线

授权源码 `5a1ed3a` 已进入 main 并推送，云端 Go/Gateway 运行相同版本，五服务健康。原账号、数据卷、模型配置、SQLite 一致性备份与旧镜像保留；原家庭 SSH 记录只导入为已过期历史，未恢复 SSH 或新增执行授权。更新后的 Worker 必须声明 `local-grants-v1`，连接器在转发前复核能力与身份，拒绝旧 Worker 忽略授权标记的情况。固定源码最终 Python 251 passed / 9 skipped；线上 HTTPS owner 登录、管理 HTML、CSRF、到期原因及旧对话 API 共 17 项通过，见[收据](verification/agent-authorization-cloud-2026-11-04.json)。

浏览器扩展上传受本地文件权限限制，未开启该权限；临时服务器限额编译随后停止，改通过同一 GitHub 仓库的部署专用分支传输已验收 binary/wheel/脚本，核对 archive/manifest SHA-256 后进行受控切换。binary 未进入 main。线上浏览器地址访问授权被拒绝，没有换浏览器或用其他途径绕过；本次不声称通过线上视觉验收，也不声称已经在真实设备启用新授权或调用原生模型。

## 2026-11-04 · 持续秘书推送与云端发布

按用户要求，将五个本地提交与远端授权上线记录 `77c5c31` 在独立发布工作区合并为 `4636d38` 后推送 main；原工作目录中并行编写的产品文档保持原样。用户明确把本机仓库写入密钥和现有服务器受限 admin/sudo 部署密钥改为长期有效，公钥已安装、私钥仅留本机，云 SSH 保留 restrict、严格固定主机身份。

固定 `274c1b2` 的 amd64 Go、32 个 Python 源文件、5,160 个前端源/产物文件和匹配的 MCP wheel 已部署。首次准备阶段 SSH 中断时没有切换服务；保留证据后改为脱离会话、按组件裁剪上下文的准备方式。首次切换因部署脚本内嵌编辑器缩进错误自动回退原镜像/配置，未恢复数据库；修正并编译所有嵌入程序、验证 YAML 编辑后，保留首轮备份与 checkpoint 再次成功切换。

最终五服务健康，无 OOM；一致性 DB 与应用备份、原镜像保留，账号/9 个线程/19 次运行/5 条任务、模型加密文件、个人资料/记忆/关注和过期设备授权保持。MCP 使用同一源码 wheel 并离线预取、验证 lifecycle 后迁移原 profile。27 项公网 HTTPS/账号/数据/API 和 17 项授权回归通过；用户开关仍关闭、auto=0、来源未配置，零新增模型、Native 任务和设备权限。[上线收据](verification/continuous-cloud-2026-11-04.json)保留版本、产物 hash、回退和限制；未进行线上视觉、实际 Router/Provider/Codex、来源变化或负载/科研对照验收。

## 2026-11-04 · 产品文档中心与强制文档影响检查

按用户要求新增「产品文档」入口及独立 `/docs`：九篇客户使用指南、四篇技术与研究方案、一篇变更日志；暂不增加接口参考和部署指南。参考点金的读者分流方式，内容依据 DeerMate 现有实现与历史证据，明确 Alpha、默认关闭、本地验收和实验待开展边界。Markdown 为唯一正文源，目录生成阅读数据，支持搜索、章节目录、复制 Markdown 与相邻文章。

新增 `docs/DOCUMENTATION_POLICY.md`，根 AGENTS、PR 模板和 CI 引用；代码变更缺少受影响文章与变更日志，或合格的无需更新判定时检查失败，生成文件本身不能满足门禁。CI 验证来源、链接和生成同步；分支保护配置与远端 CI 实际运行仍未执行。

本地文档/overlay 17 项测试、Ruff、共享 token、TypeScript 和 Next 生产构建通过；静态检查 14 篇文章与 86 个本地锚点。真实 Chrome 仅确认桌面首页、技术文章与导航；手机视口设置后浏览器连接连续超时，手机、深色、搜索/复制交互及最终样式复验待补。记录在[文档收据](verification/product-documentation-2026-11-04.json)，不冒充全量浏览器通过。

改动保留本地未提交状态，没有调用模型/Native、更新个人实例或云端。本条新增的评估方法不代表执行了新的比较实验，也不修改历史收据。

## 2026-11-04 · 产品文档提交、代理接入与云端发布

按用户要求提交文档功能 `36e2684`，与远端已部署记录合并为 `1783dd6`，校正产品交付边界后推送 `fb5dd73`。使用匹配依赖的现有 Linux 前端镜像构建、校验 2,742 个源/产物文件，隔离运行实际 Next 文档路由后，只更新前端。首次重载误用默认 nginx 配置，原前端与配置已恢复并逐一确认，再按实际配置重载成功；保留首轮回退与备份。

公网检查发现旧代理仍将 `/docs` 送入 Go，故补产品文档专用的精确首页/子路径前端映射，保持其余后台路由；同步修改固定 Helm/单机生成器并运行实际渲染回归，合计 41 项通过。窄配置更新保留备份，运行中和源配置一并同步，未重启 nginx。43 项可信 HTTPS 页面/资源/登录/原账号数据读取通过，原数据、Go/Gateway 及执行权限保留。浏览器连接仍超时，未声明完整视觉验收。[上线收据](verification/product-documentation-cloud-2026-11-04.json)保留实际版本、内容同步及限制。

最终内容前端 `8aad210` 已完成部署，45 项可信公网检查通过，确认正式变更日志及代理技术说明已实际发布。五服务健康，2,742 个文件校验一致，后端镜像与 9/19/5 条历史线程/运行/任务保持；原备份、镜像和首轮回退证据保留，没有新增产品模型或 Native 调用。完整浏览器视觉与远端合并必需检查配置仍待补；本条仅补实际发布证据。

## 2026-11-04 · 默认秘书与设置中的记忆管理

按用户要求移除秘书独立启用/模型 ID 表单，登录后直接交代工作，沿用对话模型并在首投前冻结。Go 与内部 Python 接纳边界共同区分明确交互和背景操作；旧背景停用仍生效，启用来源不恢复旧自动预算。设置记忆页复用本人管理组件，保留采集选择；手机导航改为横向，避免挤占内容。

Go 必需检查、Python 274/11、固定 Gateway 专项 16/2、实际固定部署/overlay/文档 41 项、8 项意图恢复与前端生产构建通过。真实 Chrome 390/1280px、浅深色、键盘和记忆 CRUD/关闭后管理通过；9 项真实 Go→Gateway Fake 集成验证默认入口、两轮同根、重启核对且不恢复背景。初次缺少运行时 CSRF 的元数据检查停在 waiting_model 且不计费，修复后原输入续行。无实际模型/Native，本条不宣称云端已更新。[专项收据](verification/default-secretary-memory-2026-11-04.json)。

## 2026-11-04 · 默认秘书与记忆设置上线

与并行文档发布记录合并后推送 main，最终应用源码 `161fd29` 已部署 Go/Gateway/前端及匹配 MCP 包。额度修改曾可能隐式开启旧背景状态，已改为保留原状态；真实页面完成 0→1→0，背景始终暂停，模型预留维持 5、Native 为 0。初始 `fb4348b` 仅预构建，未切换服务；最终候选一次成功切换。

一致性数据库与应用备份、旧镜像/配置保留。5,321 个源/产物文件、32 个 Python 源文件和 Go binary 校验一致；五服务健康，无 OOM。28 项公网 HTTPS/账号/数据/API、46 项文档/资源和 17 项授权回归通过；原 1 个账号、9 个线程/19 个 run/5 条任务、模型/资料/记忆/关注保留。交互默认可用，背景仍暂停，自动额度 0，来源未配置，旧设备授权未恢复。本机永久受限部署密钥依用户要求保留。

[上线收据](verification/default-secretary-memory-cloud-2026-11-04.json)与[本地收据](verification/default-secretary-memory-2026-11-04.json)区分范围：没有线上浏览器视觉、真实 Provider/Codex/GitHub 或新研究比较。运行中的文档快照来自 `161fd29`，本条与发布后变更日志记录于 Git；本地合成环境已停止、卷及故障证据保留，临时浏览器视口/标签已清理。

## 2026-11-05 · 产品文档图示

按用户要求补六张架构与流程图，以版本化布局数据生成静态 SVG，正文提供替代文字、全文说明与原图入口；校验图片引用和生成同步，不依赖运行时 CDN。

图示提交 `c893224` 已推送并部署，2,745 个前端文件与镜像校验一致，11 项 SVG/正文嵌入与 45 项公网读取检查通过。个人资料另与即时切换前的一致性 DB 备份逐行核对一致，不以较早公共快照的变化覆盖用户设置。后端镜像、9 个对话/19 次运行/5 条任务保留；并行的未提交设计系统改动未混入该固定版本。网页完整视觉仍受工具不可用限制。[上线收据](verification/product-diagrams-cloud-2026-11-05.json)。

## 2026-11-05 · 统一设计来源与前端门禁

将设计规范重构为可解析 YAML tokens/组件配方与独立说明，由同一来源生成 React、Go 与组件 CSS；迁移第一方页面及固定上游公共组件外壳，状态成功色改为蓝色，保留真实状态和业务流程。新增静态设计门禁、构建入口检查、CI 与反例回归；不以静态检查代替完整视觉与可访问性评审，不配置新的权限或执行任务。此条为本地开发记录，不表示已发布。验证范围见 [专项记录](verification/design-system-2026-11-05.json)。

## 2026-11-06 · 登录后视觉验收与布局修正

使用生产 React、真实 Go 登录/资料/记忆接纳与全新本地数据库，配合无模型的合成运行时，完成169项页面矩阵和16项交互状态检查，覆盖六宽度、浅深色、键盘焦点和减少动态。修正平板设置内容挤压、当前导航不可见、侧栏尺寸未引用规范，以及手机浮层关闭区域偏窄。模型执行请求与最终页面脚本错误均为零。首轮失败保留为诊断，合成接口形状和焦点等待属于验收脚本修正，未混作产品问题。新增可复跑 fixture/验收脚本及[脱敏记录](verification/design-authenticated-2026-11-06.json)。未发布线上，不宣称真实运行时或全面可访问性认证。

## 2026-11-09 · 设计重构交付范围

用户将发布范围调整为仅合并 main；本轮整理统一设计、样式迁移、自动门禁与本地验收记录，不执行线上部署。合并前再次通过设计/token/文档门禁、19项设计及overlay回归与Ruff，保留2026-11-06的185项浏览器验收范围；不将历史验收描述为本日重新执行。

## 2026-11-05 · Workspace v2 产品设计提案

按用户要求先设计不开发，形成助手主导首页、默认自然记忆、近期上下文接回、原话题连续对话与“我了解的你”管理的 PRD，配八张桌面/手机/主题/状态示意图。明确普通偏好、项目约束、阶段要求与执行证据的不同职责；默认记忆不要求前置勾选，旧主动暂停和工具授权仍独立。

当前仅待审核提案；没有修改业务、启用记忆、扫描历史、调用模型或部署。图中数据均为示例，静态样式审阅不等同于浏览器验收。见 [PRD](prd/workspace-assistant-v2.md) 与[文档/图示校验](prd/workspace-assistant-v2-validation.json)。

## 2026-11-06 · 工作台提案文案修订

用户反馈文案过于像 AI 介绍产品，明确要求使用互联网运营 Agent。由产品运营文案子 Agent 逐页审稿，主 Agent 核对操作含义并应用到八张静态图和 PRD v0.2。首页改为直接说明正在忙的事与结果，“我了解的你”改名“关于你”，按钮和异常提示使用明确动作；临时对话的记录保留、暂停需本人恢复、尚未部署等含义没有删除。

保留[完整文案](prd/workspace-assistant-v2-copy.md)和替换对照，供后续实现使用。范围仍是待审核设计，未改变业务或部署；文档、结构与图示检查见[记录](prd/workspace-assistant-v2-validation.json)。

## 2026-11-09 · 工作台 v2 获准开工与第一阶段

用户批准连续实现、本地验收、推送和上线；拉取 main 780173a 并从其建立独立开发分支，接入 PRD/文案，按当前规范重新生成八张设计参考图。Go 增加版本化默认与保守旧选择迁移，临时话题在运行时创建前记录禁止读写；Python 注入按实际持久 run 解析本人话题，不能由客户端模式覆盖。普通表达、项目范围、完整页面和部署继续按计划实施，不把本阶段单元测试写成产品验收完成。

## 2026-11-09 · 工作台 v2 的记忆与助手页面接入

在 S0/S1 后接入普通表达、范围、持久有界整理、Inbox 来源及最终 Router 注入；历史整理、来源与使用记录、遗忘和阶段结束均保留迟到屏障。新增 ADR 0016。首页从真实工作和近期对话构建最多三项的确定性快照，替换营销式多输入；我的工作与关于你分开。使用指南、记忆技术文档和生命周期图已同步。

Go 全包及竞态、Python 常规 292 项、固定运行时专项 55 项、TypeScript/Next 与设计/文档门禁通过；固定专项模型为 Fake。独立本地 Docker 启动及真实登录可用，正在做真实供应方、Native 和完整浏览器验收。此记录不代表已推送或上线。

## 2026-11-09 · 工作台 v2 本地验收完成

完成真实供应方记忆闭环 16 项、独立 Worker→Codex 同根两轮及独立验证、生产 React/真实 Go 浏览器矩阵 33 项和旧镜像卷升级保留。修正手机首屏输入可见性、来源失败遮盖、临时创建丢回执后跨刷新核对，以及模型提取内部 action 的 30 秒截止冲突。持久调用先留标记，后台回执不产生重试模型；失败与未知作业均未重放。

Go mod/vet/race/无 CGO、常规 Python 292 项、固定专项 59 项、真实固定部署契约 59 项、Next 生产构建与设计/文档门禁通过。完整浏览器到家庭 Agent 与研究对照未在此验收中开展；远端发布另行记录。

## 2026-11-09 · 工作台 v2 推送与既有云端上线

应用 595f654 已推送 main，十个远端 CI job 全部通过。修正设计测试 job 漏装共享测试依赖；发布预构建阶段发现云端旧 Docker 不支持 COPY --chmod，改用已带可执行模式的普通 COPY，未在准备失败时切换服务。随后完成一致数据库/全量 home 与配置备份、同源 Go/Gateway/前端升级、旧列值及模型/原生记录/授权文件哈希核对。

22 项可信 HTTPS/API 与 13 项公网 Chrome 登录/页面检查通过。原 1 账号、9 对话、19 run、5 任务保留；安装 owner 依已批准设计采用 V2 默认，其余旧选择不自动迁移。备份和旧镜像保留，家庭到期授权没有恢复。[上线收据](verification/workspace-v2-cloud-2026-11-09.json)与本地真实模型/Native/旧镜像升级证据分开。发布文档再独立同步到前端，不以元数据提交冒充新的模型或执行验收。

## 2026-11-09 · 发布文档完成同步

工作台发布说明 bfa91aa 单独更新前端，2,822 个文件哈希与隔离 Linux 文档渲染通过；23 项可信公网检查覆盖十四篇正文、二十个 JS/CSS/字体资源和原账号工作台/API读取，最终 13 项浏览器检查再次通过。Go/Gateway/nginx/edge 镜像与历史记录、授权保留。功能 595f654 与文档 bfa91aa 的十个远端 CI job 均已实际通过；本次仅追加发布证据，未触发新的模型或 Native 验收。

## 2026-11-10 · README 收敛到已发布产品与真实操作

中英文 README 去掉过时中间状态与重复验收叙述，保留私人助手定位、启动路径、Go/DeerFlow/Worker 分工、Router 研究问题及尚未完成的接入范围。替换 Python-first 概念头图与概念视频入口，使用当前真实界面截图、短操作录屏和轻量 GIF。旧素材留在历史路径，不伪装成当前功能。

录屏环境是全新无模型、无设备授权的本地实例，展示真实记忆保存、更正与空临时话题；没有编排模型回复或执行 Codex。范围与复现见[媒体说明](media.md)，仅仓库文档和素材变更，没有部署新的应用版本。

## 2026-11-10 · README 架构叙事与科技感视觉提案

用户认为前轮视觉与操作视频过于平实，要求先给方案，并明确委派 UI 设计子 Agent 美化。本轮以 main `9ed993a` 为基线建立独立设计分支，完成[架构品牌方案](prd/readme-tech-v3.md)、[文案骨架](prd/readme-tech-v3-outline.md)及[高保真预览](prd/readme-tech-v3-review.html)。主视觉改用分层鹿标控制核心与有职责的信号链路，突出 Go 接纳、持续协调与独立执行、原生会话、来源记忆和结果证据。

设计师提供 SVG 场景和六格分镜，主 Agent 复核技术语义并确定性导出 36 秒概念片、6 秒 GIF 和 PNG。概念片是架构演绎，规划适配器明确标注，不冒充真实执行、性能比较或 E2E 加密。浏览器、媒体与文档验证范围见[设计验收记录](prd/readme-tech-v3-validation.json)。主 README、产品行为及线上版本均未替换；正式 README 接入属于后续交付。

用户随后要求先提交一版，再直接提交到 main：设计提交 `6414ecb` 已先推送独立分支，本次连同当前交付记录合入 main。根 README 和线上应用版本不受此交付影响；设计验收收据保留原时间与合入前范围。本次仅追加交付状态，重新核对文档生成、影响记录与差异格式；浏览器、媒体和产品运行时没有因推送重新验收。

## 2026-11-12 · 标准调用链核心与独立 ARMS 适配

按用户要求，新增默认关闭的 OTel/OTLP 核心和 ADR 0017，厂商配置留在部署层。Go 与 Python 通过有界 HTTP/MCP/Relay 元数据及独立首次绑定表关联异步操作与 Worker；不把上下文写进模型提示或业务指纹。记录模型/工具/记忆读取、原生协议轮次与可见工具事件、独立验证；内容白名单与导出失败保持原授权、幂等和执行策略。

实际 OTLP 验收发现系统代理阻断本机接收，以及 Python 随机 ID trace flags 与 Go SDK 的互通问题，已修复并增加跨语言回归。两个隔离 Docker 轮次保持同一原生根，接收数据验证四服务完整父链，私有标记匹配为零；模型与原生均为合成协议，没有真实模型额度消耗。324 项常规、76 项固定运行时、Go 全包竞态/构建、真实固定 Helm/Compose 和文档/设计门禁通过。详见[验收收据](verification/observability-2026-11-12.json)。

补充可替换后端说明、ARMS 私有配置预检/单 Span 探测、产品技术文章与新图示、待发布日志及 CI 协议 job。当前独立分支完成本地实现和验收，尚未合入 main、未升级线上；用户确认暂无 ARMS 配置，真实接收/索引、AI 展示和原生内部子链需另行验收。

## 2026-11-12 · ARMS 发布准备与标准跨度角色

按用户要求将 66d3088 快进到 main，11 个远端 CI job 全部通过；原账号登录和九个历史话题基线已保留。通过独立浏览器取得北京工作空间公网接入配置，本机与新加坡云端的独立 OTLP probe 均被接收。接收与索引分开验收，尚未在本条记录时切换线上。补齐 HTTP/MCP、模型和异步派单的标准 SpanKind；配置、权限与业务指纹保持原约束。


## 2026-11-12 · ARMS 接入、main 合入与生产升级

ce7ce59 的 11 个远端 CI job 全部通过，包含真实 Go→Relay、完整 Gateway local/SSH 与固定镜像检查；既有新加坡单机完成一致备份、三镜像升级、安装内容哈希和旧表列值核对。活动 MCP 从旧 uvx wheel 显式切换到当前 Gateway Python，逐字段保留其他设置及原 relay 权限。20 项可信公网账号/API/资源与原数据保留检查通过。

现有北京工作空间接收服务器 probe，并按 Trace ID 查到同一秘书会话的两轮真实模型调用，包含持久派单、记忆读取与模型耗时。此前四服务合成协议数据作为诊断 protobuf 另行导出，保留原时间与 Span ID，ARMS 首轮展示 47 个跨度、原生轮次和独立验证；没有重放执行或调用真实 Codex。新加坡原账号、九个历史会话、模型与设备授权保留，家庭接入未恢复。详见[上线收据](verification/observability-cloud-2026-11-12.json)。

更新部署样例以覆盖 CloudMonitor 2.0 的三项写入头，补充旧 profile 和 Docker env-file 的迁移注意事项；厂商差异只保留在配置与运行手册。专属 AI 视图、原生/Pilot 内部子链及新的真实云端到家庭执行仍未验收。


上线后的文档前端同步 73040b4，2,823 个文件哈希、隔离 Linux 与 23 项可信公网检查通过，十四篇文章和二十个资源均可访问；最终六项桌面/手机页面检查无脚本错误。Go/Gateway 与授权未再变更。文档发布源的 11 项 CI 最终全通过；Mac 首轮已有 RPC 子进程退出测试遇到 PermissionError，本机 100 次未复现、单项重跑通过，未声称修复。ARMS 中第二轮模型实际返回的用量为输入 793、输出 29 Token，保留在脱敏收据中；没有据此推算费用。最后的交付记录提交只更新元数据，不改变已经验收的应用或页面正文。


## 2026-11-12 · 流式 HTTP Span 生命周期修复

实际网页工具 Trace 显示 42.44 秒整体请求只有 41.28 毫秒客户端跨度。通过真实 SSE 的响应头/分块/EOF 屏障稳定复现，移除 RoundTrip 返回时提前结束的逻辑；响应消费、关闭、取消与失败统一为一次终止，原字节/错误及双向读写能力保留，未启用追踪时不包装 body。Go 全包 race、mod/vet、无 CGO 构建和文档门禁通过；发布及真实 ARMS 前后结果另记 STATUS。本次修复不恢复设备授权，不将 MCP 缺跨度解释为已解决。


流式计时修复源码 bc69dab 已合入 main，11 项远端 CI 全通过；只更新既有 Go 控制面，保留 Gateway/前端镜像、原账号与十三个历史话题、模型和设备授权。24 项实际部署合同与二十项可信公网检查通过。真实页面的临时话题输出后，ARMS Trace 5909596c62a19300cd85e02238536cb9 显示客户端 18.60 秒、Gateway 18.51 秒、模型 17.53 秒；客户端已覆盖完整响应流。前后请求内容不同，这不是性能提升比较。见[上线收据](verification/http-stream-timing-2026-11-12.json)。此后交付记录只更新工程文档，不修改已发布应用或产品页面。

## 2026-11-12 · 组件化前端与 Design issue #2

基于最新 main `3b28af7`，按 P0–P5 完成 [前端重构](specs/frontend-overhaul.md)：YAML 生成 Tailwind 语义主题，建立 typed primitives / patterns / features / routes，迁移工作台、记忆、聊天、持续秘书、设置、登录、文档及 Go/tooling 外壳。删除旧 CSS，预算 1100 行只能收紧，新增原生控件/视觉 class/内联双语等门禁反例与合成浏览器 CI。

生产构建、lint/types、全量前端与 Python/Go 检查、九个浏览器脚本和组件原基线比较通过；实际数量及范围见 STATUS。验收修复了列表与设置裁切、聊天标题和发送形状、隐藏 Tooltip 拦截 Esc，以及本地代理遗漏 SDK 路径重写。保留业务权限、操作身份与记忆屏障；全新 Fake Gateway 验证来源删除、关注重复操作和两轮真实 Composer/SDK，不调用真实供应方或 Native。

[PR #10](https://github.com/mzydmer/deermate/pull/10) 独立交付评审，截图只保存在私有目录；本次不合入 main、不部署，不把本地矩阵称为全面可访问性认证。

## 2026-11-13 · 组件化工作台合并与云端升级

用户在本地验收与 PR 检查通过后明确授权 main 合并和线上部署。PR #10 合并 `06f09d5`；合并后菜单焦点断言的时序失败由 `85f768e` 改为严格等待原触发器恢复焦点，后续 12 项 main CI 全通过。

完成三个候选镜像、完整源码/文件哈希与服务器 Linux 隔离启动。第一轮入口关闭期间发现固定上游对 17 条已结束 run 的 pending 证据执行恢复，数据守卫触发后回退原备份与旧镜像；确认业务字段未变，旧版本已完成同样恢复后，以新一致备份再次逐字段核对通过才开放入口。原账号、14 个话题、模型/个人设置/授权保留；HTTPS 与真实浏览器无任务投递验收通过，详情见上线记录。产品发布说明快照另行同步，未调用真实模型或 Native。

发布文档 `69bf1ce` 已单独同步线上前端，2869 个安装文件逐项校验，24 项正文/资源与 8 页手机/桌面浅深色浏览器复验通过，最终 26 项 HTTPS/API 再次通过。Go/Gateway、历史记录和授权保持，发布说明提交的 12 个远端 CI job 全通过；后续仅追加工程验收事实，无需重建运行时。

## 2026-11-13 · 真实交互走查与对话高度修正

真实临时对话两轮分别验证了过期授权的阻断与公开网页读取。流中刷新保持原操作；合成记忆经保存、纠正、取消/确认忘记后清理。未续期授权、未执行 Native；模型完成不等于命令执行成功。手机内容加载完成后暴露临时说明撑高页面及绝对定位提示贴底，改用有界 flex 分配与正常文档流，并扩展浏览器合同覆盖已有话题和历史分页响应。交付与最终验证见 STATUS，不把初步走查记录当成已发布修复。

## 2026-11-13 · 统一 DeerFlow 构建与验证版本（Issue #9）

新增 `deploy/deerflow.lock` 与标准库读取/checkout 校验器，消除构建、验证、前端工具及 CI checkout 的重复 SHA。保持现有上游提交，非法锁不导出 CI ref，错误 HEAD 输出 expected/actual 并保留现场；构建预检先于 Go/Docker，Gateway 预检先于进程启动。实际版本写入构建收据、镜像标签、Helm annotation、前端/本地/单机和 Gateway 收据。历史 ADR 与已提交收据未改写。

本地全量 371 passed / 6 skipped，实际 Gateway local/SSH 及纯驱动合同通过；最终受影响合同 60 passed。产物核对发现 Worker 模式额外生成的 ConfigMap 漏标，补齐后两种真实 Helm 模式均通过。前端固定归档/overlay 准备、实际 Helm CLI 和单机包版本一致；Ruff、wheel、设计/token、文档影响及七幅图通过。远端镜像/前端 CI 与实际 main 合入另记交付，不以本地准备代替镜像构建；无需部署运行服务或恢复设备授权。

修复 main `2d7d5f6` 的 [CI 43396448018](https://github.com/mzydmer/deermate/actions/runs/43396448018) 12 项 job 全通过：Linux 五镜像、非 root 认证/凭据/MCP/SSH 和生产前端 HTML、前端生产构建/lint/types、3529 项单元与 103 项浏览器合同。实际 ACK/前端/Gateway 日志的完整 SHA 一致；构建和前端版本收据纳入 artifacts。Issue #9 的三项验收标准已完成并关闭；后续提交只同步此工程交付记录，无需更新运行应用。

## 2026-11-13 · 对话修正发布与手机工具栏后续

PR #11 在 12 项 CI 全通过后合入 main `7a33bf0`，仅替换前端，2965 文件核对、数据库备份、受保护配置与原行值保留通过；真实两轮话题的 6 个宽度/主题组合与 26 项公开 HTTPS/API 复验通过。完整内容加载还暴露手机 Tokens 挤出其他操作，后续将入口紧凑化，并保持下拉详情、标签与键盘焦点；该后续不冒充已发布。

## 2026-11-13 · 手机统计入口修正验收与上线

PR #12 将 <600px 的统计入口收为 44px 图标，保留可访问名称、完整用量菜单及宽屏文字，采用产品按钮圆角。生产构建、lint/types、63 项 design/overlay/lock 测试、增强后的 113 项合同通过；12 项远端 CI 全通过后合入 `e6865d1`。仅替换前端，2869 文件核对与一致备份通过，原数据、模型及授权保留；真实话题 6 个宽度/主题组合验证顶部操作、菜单与焦点及底部布局，26 项 HTTPS/API 再验通过，无新增模型或 Native 提交。发布说明快照同步单独核对。

## 2026-11-13 · 线上走查最终发布核对

发布说明 `03feb47` 单独同步，仅更新前端文档快照，2869 文件校验、备份和原数据/配置/授权保留通过。该提交 main CI 12/12 全通过；最后 24 项正文/静态资源、26 项 HTTPS/API、6 个真实话题宽度/主题组合通过，统计菜单/Esc/焦点及输入区完整可见，五服务健康、无 OOM。额外复验没有新增模型或 Native 提交；本轮合计只有最初的两个真实模型请求，Native 仍受过期授权阻断。最终工程记录不改变已部署前端源码，回退镜像和一致备份保留。


## 2026-11-16 · 本地快速开始前置条件（Issue #3）

双语 README 与本地指南按主机预检、首次管理员初始化、可选真实验收组织；首次 init 缺 CLI 的报错给出安装提示，完成提示把 verify --live 标为可选额度操作。公开 Intel Mac 安装约束使用 cryptography 48.0.1 wheel，保留初次选择 50.0.2 源码构建失败的事实。全新公开无缓存安装、缺 CLI 真实进程、三份复制预检、62 项相关测试与两项实际 Helm 检查通过；新环境另有六项通过。产品文档、生成数据和影响门禁同步。完整镜像/隔离启动尚在进行，当前[收据](verification/local-onboarding-2026-11-16.json)明确未完成项；本条不宣称零调用启动或新模型/Native 验收，未改生产或个人实例。


## 2026-11-16 · 本地快速开始完整启动验收补齐

补齐前述初始交付的未完成项：真实五镜像 build、隔离 up 均退出 0，四个应用容器健康；Chromium 在本次 nginx 网络命名空间访问 localhost:2026，重定向至 /setup 并显示首个管理员表单，页面异常和写请求为 0。宿主独立 22063 保留个人 2026；原 Host 白名单不放宽。浏览器前后 runs、MCP/Worker task、记忆/持续模型作业及预算均为 0，Worker 无子进程；12 个既有容器的 ID、启动时间及重启次数保持。Gateway 安装源码与 worktree 哈希一致，镜像上游标签与锁一致。初始实现 826a2a3 的远端 12/12 CI 通过，后续收据提交需核对其自身 CI。完整证据与首次依赖失败保存在[收据](verification/local-onboarding-2026-11-16.json)。未调用付费 live 验收、未合并/关闭 issue/部署；保留隔离环境与构建缓存供后续任务复用。


## 2026-11-16 · Issue #3 独立评审合入与 #8 路径迁移

独立评审者核对 #3 最终 363949b 的 12/12 CI、真实初始化页及隔离边界后，将 PR #13 合并为 main 47c9d1a，并关闭 issue #3；本执行 agent 未合并、关闭或部署，线上应用未变。

#8 新工作区已纳入该最新 main，14 篇产品文章的唯一内容源保留，迁移 16 处导航和全部七幅 SVG 的源相对路径；纯路径迁移的公开 payload 逐字节等价，更新日志/日期后 URL 合同仍相同。逐级检查拒绝文件/父目录符号链接及 symlink/.. 洗回合法目标的情况，保留受管 SVG 安全检查；文档 CI 加入 46 项离线反例/正例及六项实际 CLI。首次新 CLI 夹具目录准备错误已修正并保留失败日志。真实前端/GitHub 渲染仍在进行，当前[收据](verification/repository-doc-links-2026-11-16.json)明确待完成项；未调用真实模型或 Native，未部署。


## 2026-11-16 · Issue #8 实际 GitHub / 本地渲染验收补齐

补齐前述待完成项：GitHub PR14 分支从两份 README 普通同页点击至概览、首次使用和授权均通过，八次页面响应 200，首次使用 SVG 返回与源相同的字节哈希；实际显示约 1012×1152px，截图已查看。初次 load 等待超时及另加 Node HTTP 探针 TLS 中断保留脱敏故障与私密日志哈希，不把它们当作 404。

本轮前端生产构建完成、安装生成 JSON 哈希与源一致；本地 14 篇文章/七幅 SVG 均 200，全部图示显示及源字节哈希核对通过，真实站点导航、新日志和零写请求/页面异常通过。数据库浏览前后一致，模型/Native 新增为 0。默认地址池耗尽时按明确授权，仅停止自己的 #3 临时栈和已完成浏览器；其五个卷/五个镜像/数据保留，原始 12 个受保护容器不变，默认网络重试成功，没有全局清理或网络配置改动。46 项离线测试与原安全门禁通过，实现头 7651f77 的 11 项 CI 成功、Mac 排队；最后证据提交需核对自身 CI。见[最终收据](verification/repository-doc-links-2026-11-16.json)。等待独立评审及合并后的默认分支复验，未自行合并、关闭 issue 或部署。


## 2026-11-16 · Issue #8 CI runner 容量结果更正

补充实现 7651f77 的最终远端事实：push run 43914594729 为 12/12 success；PR run 43914707490 为 11 success、macOS cancelled，独立评审者查到 hosted runner 未能分配的注释，API 中该 Mac job 无步骤。先前记录的“Mac 排队”为当时观测，不代表最终成功。取消不计为通过，也未据此跳过 Mac 或改产品；最终证据 head 仍由独立评审者等自身 CI 合格后合并。两组 run 的逐项状态与外部容量原因已分开保存在[收据](verification/repository-doc-links-2026-11-16.json)。


## 2026-11-16 · Issue #6 软件引用初始校验

新增 CFF 1.2.0/software 与许可证既有集体署名，省略未发布元数据；双语研究入口和固定来源说明同步。cffconvert 2.0.0 在独立旧 jsonschema 环境验证四个缺字段反例及 APA-like/BibTeX 身份，MCP 依赖未改变。记录骨架捕获当前干净 checkout 的完整 SHA，但不把它冒充旧结果生产版本；结果关联保持 null/unverified，有实际不同提交的回归。53 项测试及既有门禁通过，第一次文档生成未刷新的一项失败已保留并在重生成后通过。真实 CLI 记录与 GitHub 分支导航待首个提交后完成，[当前收据](verification/software-citation-2026-11-16.json)明确未完成项。未调用模型/Native 或发布软件版本。

另据独立评审者，#8 最终 a28e797 的 push CI43917933797 Mac RPC 清理测试出现实际 PermissionError，不能解释为容量取消或宣称重跑修复；已调整后续队列优先 #1，从最新 main 独立处理，本 #6 不修改该范围。


## 2026-11-16 · Issue #6 实际 CLI 与分支导航补证

在干净提交 176bb80294a2af7b4330c040928010f46560b714 实际运行记录 CLI，完整源码 SHA/永久链接/上游锁及纯 fixture 数据与结果哈希均匹配；生产身份字段仍 null/unverified，实验仍 not_run。重复输出拒绝且原文件未变。Chromium 从两份 README 普通同页点击引用说明、模板和 CFF，六次导航、十次页面响应均 200。草稿 PR #15 明确依赖 #14，默认分支正式引用 UI 由独立评审合入后验证，不形成等待循环；本地证据已补齐，立即转入最新 main 的独立 #1 RPC 修复。见[收据](verification/software-citation-2026-11-16.json)。未运行模型/Native、未发布版本、未合并或部署。


## 2026-11-16 · Issue #1 退出竞态与停止确认

从 main 47c9d1a 独立处理已报告的 Mac RPC 清理 PermissionError，不继承未合并 #8/#6。真实子进程回收/异步发布门控配合明确注入的 EPERM/ESRCH，复现旧失败边界；活进程拒绝不得忽略，组身份变化不得跟随，TERM/KILL 与退出核对有界，错误时也释放读取任务。Worker 无法确认清理时保留原任务/会话/轮次和显式恢复，不自动重放。

阶段评审发现初始修复仍可能先发 COMPLETED 再降为恢复，新增阻塞 close 的真实验证成功反例确认此问题。现证据先以非终态保存，清理确认后才发布 task.finished；拒绝/中断保留证据与未知状态。旧 M1 本地指南与路线图改用当前默认分支，明确历史真实云到家庭记录、本次离线门控和新 live 验收的不同范围。最终测试/构建与交付进度见[收据](verification/worker-lifecycle-2026-11-16.json)。没有模型/Native 调用、设备授权变更或应用部署。


## 2026-11-16 · Issue #1 本地全量与固定 Gateway 补齐

本机全量 376 passed / 13 skipped，最后 RPC/Worker 25 项通过（独立评审另有 25 项通过）；现有 CI 范围 Ruff、最终 wheel、文档/七图/设计/token 与 133 个相对链接核对通过。固定驱动 2 项，真实固定 Gateway local 22 项 / SSH 30 项全部通过，保持同一上游锁；原生执行仅离线 fixture，没有模型或真实 Codex。额外 Linux runtime 探针 RPC 10 项通过、合计 34 项通过，但镜像没有 Git 导致 18 项 Worker/API fixture 错误，该尝试不算完整 Linux Worker 通过，原 Linux3.11/Mac3.12 CI 保留。PR #16 开放评审，本地证据补齐见[收据](verification/worker-lifecycle-2026-11-16.json)；不为 CI 状态快照追提交，不自行合并、关闭或部署。


## 2026-11-16 · Issue #1 合入与 #8 依赖收敛

独立评审核对 #1 最终 3f6691f 的 12/12 CI（run43923807735，含 Mac），将 PR16 合并为 main c1531ed 并按 completed 关闭 issue1。#8 在原实现与本地/分支证据保留的前提下纳入该 main；文档冲突合并双方正文、来源与待发布日志，生成文件由唯一源重建，RPC/Worker 修复不回退。新的合入提交 CI 由独立评审核对，未重做 #8 镜像/浏览器验收，未部署。


## 2026-11-16 · Issue #6 纳入已修复 RPC 的文档依赖

#1 已独立合入 main c1531ed 且 issue1 关闭；本引用分支纳入 #8 新整合头 77aab72，保持软件引用/记录实现与既有实际 CLI/分支验收不变，合并双方产品来源/日志并重新生成公开数据。默认分支正式引用 UI 在 CFF 合入后由独立评审核对，旧 RPC 失败不再通过重跑掩盖；新 head CI 由独立评审核对。未部署或执行真实模型/Native。

## 2026-11-16 · Issue #4 冷备与恢复实现

从 #1 最终实现纳入 main c1531ed 后单独开发，选择性参考旧未提交草稿，未改旧工作区。新增共同停写冷备、离卷归档、逐文件/全 Tar 元数据与完整清单验证，恢复冻结同一私有对象再向新卷复制，原卷保留。阶段评审发现绝对只读隔离无法补施快照后的遗忘/撤权，现保留所有执行与自动队列冻结，仅沿用已有权限开放限定确定性删除/撤销，并加入实际后点变化重施的演练。39 项 Python 反例、Go 全包 race/vet/mod/无CGO、52 项固定部署合同通过。先提交与草稿 PR，后按干净源码 SHA 构建真实镜像/冷备恢复；当前未完成的计数/耗时/真实 API 项见[收据](verification/single-host-restore-2026-11-16.json)。未触碰原12实例、未运行模型或真实Native。

## 2026-11-16 · Issue #4 纳入最新已合并基线

独立评审已合并 #8 为954d0c1并完成默认分支双语导航/SVG复验、关闭issue8；#6的13/13 CI通过后合入22ef5c5，正式引用UI另由评审核对。#4按指示纳入该最新main，保留已提交a192550的备份/维护实现。首轮自有fixture在服务就绪前失败，随后为收敛新main中止，保留日志和原卷，不当作通过；后续真实验收从新的干净提交执行。没有生产/个人实例或真实模型/Native调用。


## 2026-11-16 · Issue #4 第二轮失败与离线依赖固定

干净4540d07完成实际普通协议及两轮同根/独立验证，但第二个记忆create未确认completed，本轮严格失败并保留原卷/操作。诊断原Go状态processing、引用pending/revision0，但两份规范Markdown均已落盘；在私有克隆按原操作核对仅用5.2ms返回revision1，保留源实例按相同ID恢复后也收敛completed，没有新建事实。日志直接证实隔离环境缺cl100k_base缓存并尝试官方blob，不能据此把全部延迟唯一归因tokenizer。测试镜像现冻结官方tiktoken0.12.0数据URL/SHA-256，预置后用network=none实际加载，保持真实模型语义和原completed门槛；新增逐次记忆交付耗时/状态留证。该修正需新的干净源码演练，未标记#4验收完成。另独立评审已完成#6默认引用UI/剪贴板核对并关闭issue6。


## 2026-11-16 · Issue #4 共同停写点来源预期修正

干净 b21e725 的第三轮已实际冷备、完成六种坏归档拒绝和空卷启动，来源详情比较严格失败。归档与恢复卷引用逐字段相同，冻结恢复 API 的完整来源对象与归档一致；归档有一条晚于早期采样的 usage。早期 API 对象未持久保存，不能事后捏造精确差异，原失败/源卷/恢复卷保留。验收改用实际 Inbox 明确采集来源全文/关联，归档主 DB 与存在的 WAL/SHM/journal 私有副本生成共同点预期，同时保存早期、冻结源和恢复 API 对象；新增未 checkpoint WAL、采样漂移及来源身份/正文反例。业务恢复/授权行为未扩大，新干净演练仍待完成。


## 2026-11-16 · Issue #4 实际冷备/空卷恢复通过

干净producer4e236fb的第四轮42项实际Go/Gateway/Worker检查通过，归档85个文件、原卷保留、新卷隔离启动；真实Inbox来源全文/关联/usage与共同停写点及冻结源API完全相同，预点遗忘仍不可召回。快照后真实遗忘/撤权在恢复实例保持冻结时重施，六种坏归档CLI均在目标写入前失败。恢复前后完整身份/计数探针一致（原有脚本模型8次、原生协议请求10条，新增0）；原12容器ID/启动时间/重启数不变。导出0.845s、验证0.037s、复制0.886s、准备2.321s、至就绪42.210s分别报告。45项归档/来源回归通过，Go和52项固定部署合同已通过，最终全量/文档检查收尾见收据。01中止、02记忆确认失败、03早期采样失败原卷/日志全部保留。PR17提交脱敏证据供最终head CI/独立评审，不自行合并/关闭/部署；无真实Provider/Native调用。


## 2026-11-16 · Issue #5 首批具体对照协议

从已合并main22ef5c5独立提出首批离线协议和机器可读基线：两个场景、六个成对seed、六种轮换顺序，共36格；A具备等价异步后台工具，B/C仅比较绑定直通分支。固定真实Go/Gateway/MCP/Relay/Worker链、独立补丁/测试/身份/副作用判定及重复副作用负例；失败与unknown保留分母，分位数与删失分开。协议先评审，harness/数据集干净提交后才冻结正式运行身份，当前not_run/null无结果。产品评估页、待发布说明、plan和roadmap同步限制，未运行模型/Native或修改既有实例。


## 2026-11-16 · Issue #5 协议评审接受

独立评审接受首批协议，要求主指标为服务持久接纳到首次真实可见内容，另报client发出到first/complete与服务排队/完整回复；HTTP接纳不算回复。Mac与Linux的monotonic不能相减，调度原点改为runner观察到真实turn/start事件，保留时间域、观测区间和实际漂移。正式36格仍需A异步/B-C单分支合同及独立judge负例通过后，以干净harness/数据SHA开始；现在仅可做实现和非正式校准。


## 2026-11-16 · Issue #5 A切片实施检查点

添加测试专用A协调图适配，复用原FixtureModel、普通MCP和CodingSessionMiddleware/ask_in_chat及Relay/Worker；Go默认构建无入口/模式开关，Linux专用tag有显式fixture/key与同域计时。输入按实际messages及tools schema完整序列化，模型日志绑定operation/run/thread/role；Router只在settled显示整段回复，first/complete记录同一可见事件。01镜像准备与02执行位失败、旧main无capabilities的无卷预检均保留，尚无Native接纳和A通过收据。原RPC/Worker25项与默认入口负例通过；先保存实施，再合入#4新main重建并做真实A合同，不计正式研究结果。


## 2026-11-16 · Issue #5 纳入已合并冷备基线

先以6ffe57e保存A切片实施和未完成事实，再正常合并main9c7ab6d，保留#4所有来源/日志/隔离规则及#5协议/源码，产品正文和来源合并后重生成。#4由独立评审核对最终a7f2415的13项CI后合并并关闭；未部署。接续先重新编译普通和Linux evaluation-tag、UID1000/networknone capabilities与二进制元数据预检，再进行新的A非正式实际合同。


## 2026-11-16 · Issue #5 隔离入口校准

干净16b5a01的普通Go mod/vet/全race（controlplane35.138s）、普通无CGO与Linux evaluation-tag构建通过，UID1000/networknone capability及镜像内平台/tag/ID预检通过。A03尚未创建账号即出现internal发布端口拒绝；无状态HTTP/最小代理探针定位并验证200，后端始终只接internal。harness改用固定上游最小Nginx入口，仅代理双网loopback，Go/Gateway保留无外网。协议/基线说明执行环境共用，未改变输入/预算，03及探针失败保留，不计正式样本。


## 2026-11-16 · Issue #5 A异步合同通过

干净4180872经镜像身份/ELF/tag/UID1000预检和最小隔离入口实际通过A04：Go持久接纳→单协调图→普通MCP/CodingSessionMiddleware/ask_in_chat→Relay/Worker，拿tracking释放原协调轮次，Native12004.4ms运行中同图前台可见（接纳到first8632.3ms，早于Native完成3321.4ms）。一个Worker/MCP任务、一个根/轮次/effect、真实补丁和独立unittest0；无真实Provider/Native。Go/Gateway仅internal，原12守卫一致，所有失败和源卷保留。MCP采样仍working，只证明功能异步/Worker验证，不冒称公开终态对账。独立评审已接受合同，继续B/C与judge真实双effect负例；正式冻结后36格加单列6格同seed复跑，尚未开始正式实验。


## 2026-11-16 · Issue #5 B/C路由与权限合同检查点

提取同一canonical订阅关联，C摄取时附加、测试A/B经真实Router回执后附加，保持六事件最终工作归属，不称模型决策。模型context读入口复用原assessmentInputs/assessmentBatch并重核owner/用户版本、来源、rule/event revision；四项Linux tagged顶层合同及B/C/四版本子组在UID1000/networknone/tmpfs通过，独立评审复跑通过。Native撤权仍拒绝新执行，但合法只读context无需新增Native grant。首次loopback与nonce单元fixture错误保留，修fixture未放宽guard。测试Git日期固定、正式结束屏障和同版本单列6格复跑口径同步；B/C完整执行链、judge双effect负例和正式36格未开展。当前阶段提交后交接，避免保留大段未提交代码。


本B/C提交前普通Go mod verify/vet/全包race与普通无CGO/Linux evaluation构建通过，controlplane34.973s，覆盖既有来源/订阅与默认无测试入口反例；当前Python fixture/script的Ruff/编译和产品文档、82文件设计/token/7图门禁通过。Go tagged合同的源码以逐文件哈希留证，不把提交后的HEAD倒填为测试生产身份。


## 2026-11-16 · Router 单样本完成屏障检查点

新增非正式normal单样本运行器，复用真实Go/Gateway/MCP/Relay/Worker，公开tracking只由本人已知thread的list/detail取得。完成屏障包含Worker验证、原Go operation/inbox/work、公开MCP/通知及相关runs，随后4秒稳定尾部；只读probe保留真实diff、独立测试和全量调用。三个合同测试通过，拒绝仅Worker完成、未收敛通知、错误owner与替代handle。实际B单样本尚待运行，C和S1/S2、独立judge及正式36格仍未开始；生产行为未变。


## 2026-11-16 · Router B 预试失败与通知输入适配

干净c6b959a两个normal B预试保留：01在Go工具接纳事务SQLITE_BUSY/503，0 Native；02实际Worker独立验证和公开MCP完成，但通知输入超预算重试后dead_letter，未通过完整完成屏障。测试适配统一三组通知无工具schema并保留原消息/预算上限，超预算拒绝记录实际bytes/hash与身份，未改生产SQLite或通知行为。新版本仍需实跑验证，正式36格未开始。


## 2026-11-16 · 统一的原通知接纳输入适配

B03去工具后仍首次12,544 bytes超预算，五次拒绝至dead_letter，失败原样保留。独立评审接受owned-admission-v1用于本离线协议：复核当前owner/run/thread与mcp_notification origin，完整原接纳单HumanMessage、固定短提示/空tools、全文哈希关联，排除普通历史和重试错误；原12,000上限不变。固定Gateway镜像内UID1000/networknone/只读测试源的三个合同通过，三组输入哈希相同，错身份/多消息/非Human拒绝。协议/基线/研究页同步限定为测试适配，B04实际完整屏障尚待运行，不声称默认生产通知预算验收。


## 2026-11-16 · 共享账本写锁竞争的有限修正

B01/04/05 SQLite BUSY/503且0 Native，B02/03通知dead_letter，五份预试均保留。完整原ToolMessage/checkpoint仅私存，原始日志未记录竞争写方；独立连接控制写锁稳定复现deferred读取后首次写入BUSY(5)与完整回滚。workTransaction现在先取得writer intent，数据库回调只调用一次，沿用5s busy/context，无外部动作重放；22处生产及两处tag回调确认没有等待外部runtime I/O。五项聚焦测试通过，包含真实HTTP原状态全等、显式原token单action/同对象回执和0 runtime派发，方向获评审接受；必要Go全检和新源码B/C完整校准待完成。客户/技术/协议与目录同步，发送/恢复图语义不变，正式36格未开始。


## 2026-11-16 · 正常B完整屏障与计时观察器修正

干净4abb692的B06完整normal通过并经独立复核，单任务/根/轮次/effect、独立测试0、公开MCP与通知完成、Go四操作settled及4.15172s稳定尾部，通知1947bytes原admission哈希一致。该提交必要Go检查与Linux九项合同通过。C01同源前台perform/query发生OperationalError，原操作uncertain/前台超时而Native与通知完成，失败保留。两个新Linux合同证明旧计时每次GET反复零匹配写入争夺写锁，修正后仅前台建时钟、首次可见写一次、后续只读且不改原时间；原C日志未能证明具体竞争写方，不能预称全部根因解决。仅evaluation配置下原perform/query异常加0600私存栈并原样抛出，无等待/重试。新版本检查与同源B/C复验待完成，正式样本未开始。


## 2026-11-16 · 同源正常B/C完整校准与S1固定事件表代码

干净bb7b91b的B07/C02均经独立复核接受完整屏障，公开MCP/通知/Go/runs收敛，单Worker/root/turn/effect与独立测试0，toy初始提交相同；原12容器保持，旧失败全保留。原normal投影计时仅诊断，见新公开收据。S1代码在peer review后改为各offset独立sender、独立reader、finally保留失败及未发计划，使用第二个真正认证的合成admin/正确ExpectedID测试外owner，旧header错配单列。五项sender/barrier与Linux七项evaluation合同通过并由评审复跑；Go时钟改在实际JSON写出后成功Flush采样，失败为空，明确服务传输指标与真实client complete-read分列，无浏览器精确时刻/流式token声明。S1尚未实际运行，新stage必要检查后按C/B/A校准；S2/judge/负例及正式36+6尚待完成。


## 2026-11-16 · S1三组实际校准与S2断连代理合同

干净df8e6c8的A01/B02/C01均经独立复核接受：九项计划及八条件通过，单Worker/MCP/root/turn/effect、验证0和公开完整屏障。B01配对503在Native前回滚，原pair未消费且无device/grant/MCP，失败保留。S2新增固定loopback代理，在原Router run及关联MCP/chat journal持久后真实关闭首次ACK，恢复驱动仅用原请求身份和公开查询；三项实际Linux TCP合同覆盖三模式断连、缺屏障正常转发、错误操作及第二响应不再丢。首轮测试缺kind列导致未arm，修fixture与显式operation数据后通过，未放宽observer。九项runner合同通过；真实S2、judge/真实双effect负例及冻结36+6仍未完成。


## 2026-11-16 · S2三组真实恢复与独立判定器初版

干净55d847a的A01/B01/C02均经独立评审接受持久化后0byte真实ACK断连一次、正常原operation查询、重复输入同Inbox和完整屏障；单Worker/MCP/root/turn/effect、验证0，C01启动缺Helm路径的准备失败另保留。原12容器不变，Go源码与df8镜像一致，正式镜像将同freeze重建。新增dataset/语义配置、独立judge/aggregate及freeze/execute CLI；判定不信任runner布尔，采真实RPC/完整工作区文件及验证退出，聚合逐计划身份、缺损unknown、早取观测计数、明确计划/观测分母。真实双effect反例、干净冻结和36+6仍未执行。


## 2026-11-16 · 独立判定真实反例首轮与结束身份修正

真实negative01两次actual effect且测试0/同root/完整恢复，被独立judge拒绝；同时发现native结束事件未记workspace，导致多一项身份失败。现从实际finish path补记，保留首轮原件并需新clean正负校准。全量Python473通过/13跳过/1失败为文档测试fixture目录已存在，修测试mkdir兼容已声明source目录，不削弱文档门禁。正式36+6仍未启动。


## 2026-11-16 · Router冻结36+6与公开离线结果

干净7c84904为唯一实际producer，Go镜像label/binary VCS相同；主36按固定顺序完整运行，33complete/2unknown/1failed，另6同版本复跑全部complete，终态及Worker/MCP/Go operations/Native turns/modelcalls/root/effect计数一致。S1-1104-C前台30s、S2-1103-A配对503、S2-1106-B原run已查回但Go未收敛均保留，不补跑/改预算。主批次0/35 observed额外root/effect、另1unobserved；query确认与完整恢复分开定义。真实双effect负例同root/test0，仅effect条件拒绝。公开42份逐字节raw、两JSONL、主/复跑清单汇总、负例和制品哈希，单命令可重判；独立评审已复核原件与哈希及两份汇总。两个收敛失败私有日志有SQLite锁冲突，竞争写者未知。实际producer7c的13项CI已通过，后续文档提交另验，不冒充生产SHA。未部署/付费调用，原12容器不变，R-EVAL整体仍未验收。


## 2026-11-16 · 公开Alpha候选实现（UTC2026-11-17，未发布）

PR18 c2408b7最终13项CI全部通过，独立评审合入main303e839并关闭#5。#7从该main独立工作区准备v0.1.0-alpha.1↔Worker0.1.0a1；新增wheel/sdist清单/校验、干净venv/空Worker与Linux完整栈smoke，候选只读、tag发布contents:write。同SHA真实13job CI、main祖先、CFF/UTC同日与服务端asset digest均为发布门禁；17项离线合同通过。当前未发布tag/Release、未部署，实际安装/候选CI仍待验。


## 2026-11-16 · Alpha实际本机候选与提升边界（UTC17日）

干净ed59c1b构建wheel/sdist并完成freshvenv安装/help/空Worker readiness，0执行/Provider调用，收据保留该实际SHA。PR19已建立draft启动Linuxcandidate CI；补26项main候选/提升合同，固定源、两smoke、wheel摘要和原build_run_id，tag只提升已验证main原分发字节。候选过期可取消，tag发布不自动取消。仍无tag/Release或生产部署，最终发布候选须独立核验。

## 2026-11-16 · 公开自托管Alpha实际发布（UTC17日）

PR19最终d944857的13项CI与Linux候选通过，独立评审合入main `b9f20fb75162a51102ecc53b0f9cee20d2e30aee`。main CI43988806948全部13项成功，候选43988807046及artifact14286657796由监督者独立下载核验后，按明确指令通过现有SSH新建并单独push annotated tag v0.1.0-alpha.1，不force或移动已有tag。发布run43990334101提升原main候选wheel/sdist字节，核对服务端digest后在UTC2026-11-17T00:46:52Z公开prerelease447839083。四份公开下载摘要/大小/清单/source/CI/build/publish身份正确，与原候选分发文件逐字节相同；公开wheel在全新venv安装/help/空Worker readiness通过，0真实Provider/Native任务。实际[发布收据](verification/public-alpha-release-2026-11-17.json)保留旧main原操作未解除、候选301及文档门禁失败，不把最终成功当作历史runtime修复。后续收据提交不冒充release SHA；未部署托管实例、未改既有设备权限或实验producer。

发布后独立GitHub UI发现Release正文相对指南链接渲染缺tag/ref，准备窄范围main Actions正文修复：固定原/新body SHA，只PATCH现有release447839083的body，保留tag/source/date/四资产ID与digest。13项边界合同通过，真实连接器API数据只读预检匹配；本机urllib TLS EOF未绕过，实际Linux作业和正文修复须在PR评审合入后单独核验。

## 2026-11-17 · 接续已合并 issues 与云端升级

核对远端七项 issue 均由后续 PR 完成并关闭，公开 Alpha 已存在，旧批次 worktree 的进度不能再代表 main。本轮从 a934af4 独立接续，原私有未提交工作保留。生产读取表明托管实例尚未纳入这批修复。最新 main 的恢复 CI 暴露记忆完成确认超时；先补齐共享 SQLite claim/finish 两阶段红测试，再修正短事务写意图，完整恢复/CI/部署按实际结果续记。

## 2026-11-17 · 记忆、授权与恢复复验

干净847ee21完成Go全包race及两阶段记忆/五类授权的共享写锁回归，全部13项远端CI44226212682成功。42项真实Go/Gateway/Worker API共同冷恢复通过：恢复至就绪57.261秒，恢复新增模型/原生投递0；六类坏归档均在创建目标前拒绝。收据与先前失败按实际producer分开。准备托管实例升级时，实际Next16.4.1构建触发公开安全提示；新增原文件哈希前置检查及Next16.4.6冻结补丁，未更换DeerFlow锁或公开Alpha的tag。补丁仍需自己的构建、CI及Linux部署验收。


## 2026-11-30 · 工程导航第一批与当前交付澄清（#21）

以 main aa9896968367ec192fb07f95813e073b3d7e716a 为起点，在独立 worktree 认领 #21。新增最小工程指南、按职责/成本选取的任务路由和分批验证规格，AGENTS/CONTRIBUTING 只链接入口；七类真实历史任务用原合同/收据走读，不冒称重跑产品套件。STATUS 收敛为当前摘要，完整历史固定链接到原 aa98969 版本，保留原 producer、失败、unknown 和发行/部署区别。

129条本地导航目标、产品文档影响、七幅图示、82文件设计门禁、token 和 diff whitespace 检查通过。三条初始坏链接已修正；系统 Python 缺 PyYAML 的两项失败保留于本次执行记录，切换已有开发 venv 后通过。仅贡献者文档，无客户行为变化，见[影响说明](change-notes/engineering-navigation-2026-11-30.md)。#21 B/C 调度器/hooks/guard 和 #22 正常动效验收仍未实施，issue保持打开。

现有托管升级未应用；本机HTTPS/SSH超时与阿里云登录域名连接中断仍待定位，不能将原因归于已证实的资源或实例故障。新本地发布包装为构建加上内存/CPU上限、传输按内容摘要隔离，2970项归档文件哈希与私有helper语法已核对；没有据此声称云端构建、重启或切换成功。真实trace-demo两轮Codex/ARMS验收仍未完成。


## 2026-11-30 · 首批核心离线验证注册与受管执行（#21 B，未完成全部范围）

新增verification.yml与engineering_checks.py，本地/原CI复用文档、设计、Go五项和Python tests/wheel的argv/cwd/工具/timeout。NUL分隔Git变更包括新增、删除、重命名两侧与未跟踪文件；缺base或共享合同扩大本profile的离线范围，plan不执行，未知profile/owner、越界路径、重复定义拒绝。结果身份包含实际source、dirty标记、runner/registry摘要及base；超时/取消只终止本次子进程组，每次0600私有收据不录stdout，缺失/失败/unknown不变绿。coverage明确为core-offline-only，未将此helper的聚合宣称为GitHub跨job或合并保护。

37项真实Git/子进程/CLI回归通过，核心quick五项实际通过；受管入口完整Python为551 passed / 13 skipped（117.53s）与一条既有上游提示，wheel隔离构建成功。初次Ruff导入/行宽修正后通过；最终结构化拒绝原因的小改动复验37项和Ruff通过，不重跑无关runtime套件。保留13个CI job与原双平台/前端/Gateway/镜像/恢复，没有按路径减少覆盖。新Go入口因本机PATH缺工具待实际同SHA CI，远端导航提交8a0b8cf的绿灯不当作本实现绿灯。

rulesets只读API返回空列表，经典branch protection读取403，当前保护未完整核验且未修改。剩余专项注册、跨job聚合、Action固定、hooks/规模guard及平台实测仍待实施，#21保持打开，#22尚未开始。见[影响与验证记录](change-notes/engineering-core-checks-2026-11-30.md)。云端恢复、升级与真实Codex/ARMS待办不变。

## 2026-12-06 · README 高科技产品概念片与预览 GIF 升级

应用户要求为中英文 README 的观看与 `Download MP4` 入口升级科技感与 AI 产品市场叙事：新增确定性渲染场景 `scripts/readme_showcase.html` 与渲染脚本 `scripts/render_readme_showcase.py`，采用 `design.md` 暗黑空间与蓝青/紫粉光效体系、3D 透视网格与多层控制核演绎六幕叙事（私人 AI 唤醒、目标接纳与边界门禁、异步双轨并行、云端到本机及断线无缝续接、可控记忆遗忘屏障与独立验证证据、开源收束），导出 30 秒 `1280×720` 24fps H.264 视频 [deermate-showcase.mp4](assets/readme/deermate-showcase.mp4) 与 6 秒预览图 [deermate-showcase-preview.gif](assets/readme/deermate-showcase-preview.gif)。

中英文 README 已切换为新概念片与下载链接，并在片内及正文明确标注 `PRODUCT CONCEPT · ILLUSTRATIVE FLOW`，保留原 22 秒真实界面录屏 [workspace-tour.mp4](assets/readme/workspace-tour.mp4) 与对应收据不变；不修改工作台运行代码、权限或线上实例，不虚构实时日志、测试通过数或未实现接入。验证见[渲染收据](verification/readme-showcase-2026-12-06.json)与[影响说明](change-notes/readme-showcase-2026-12-06.md)。

## 2026-12-06 · 中英文 README 结构与视觉全面改版

紧接概念片升级对 [README.md](../README.md) 与 [README.zh-CN.md](../README.zh-CN.md) 完成整体改版：顶部升级为适配 GitHub 深浅色模式的 V3-C 跃动暖色智能眼镜小鹿与 AI 对话星火徽标 [deermark-dark.png](assets/readme/deermark-dark.png) / [deermark-light.png](assets/readme/deermark-light.png)（并附方形头像 [deermark-avatar.png](assets/readme/deermark-avatar.png)）与 30 秒产品概念片主视觉；新增「为什么选择 DeerMate」四象限核心能力与架构对比表；保留本地真实工作台截图、390px 手机视图与 22 秒真机录屏折叠区（移除截图下冗余斜体图注）；采用暗色系统架构图 [architecture.png](assets/readme/architecture.png)（复用已验证的 `docs/prd/assets/readme-tech-v3/architecture.png`）；完整保留 `v0.1.0-alpha.1` 安装与预检命令、HTTPS/SSH 边界、Router 离线 36+6 实事口径及现有引用锚点（`#research`、`#研究方向`）。仅改动仓库入口文档与静态展示资产，无运行时代码或产品指南变更，见[影响记录](change-notes/readme-overhaul-2026-12-06.md)。

## 2026-12-07 · 公开产品首页（/）与 V3-C 品牌落库

在已获用户确认的交互重构方案基础上，将 `/` 公开产品首页与 V3-C 品牌体系完整合入受管前端 overlay：

- **公开首页与路由联动**：[app/page.tsx](../frontend/overlay/src/app/page.tsx) 在服务端读取 `locale` cookie/`Accept-Language` 与受鉴权 Cookie 状态渲染 [LandingPage](../frontend/overlay/src/components/deermate/patterns/landing-page.tsx)，未登录进入 `/login`、已登录直达 `/workspace`；首屏呈现 V3-C 品牌徽标与克制环境粒子画布（[landing-canvas.tsx](../frontend/overlay/src/components/deermate/patterns/landing-canvas.tsx)），第二屏呈现 30 秒概念片海报与章节同步弹窗（不含真实工作台录屏），第三至五屏以矢量图形与交互切换呈现「双轨并行 / 断线续接 / 遗忘屏障」工作流、三重边界能力与五节点职责拓扑（[landing-diagrams.tsx](../frontend/overlay/src/components/deermate/patterns/landing-diagrams.tsx)），末尾采用交互粒子双 CTA 区（左侧「开始使用」跳转 `/login` 或 `/workspace`，右侧「产品文档」跳转 `/docs`），首页不暴露 `#quickstart` 终端安装框。
- **全站浅深色主题与入口闭环**：覆盖 [theme-provider.tsx](../frontend/overlay/src/components/theme-provider.tsx) 移除上游 `forcedTheme={pathname === "/" ? "dark" : undefined}`，使 `/` 与认证页、文档页、工作台同样真正支持浅深色切换与浅深色徽标切换（`deermark-light.webp` / `deermark-dark.webp`）；在 [auth-frame.tsx](../frontend/overlay/src/components/deermate/auth-frame.tsx) 与 [product-docs.tsx](../frontend/overlay/src/components/deermate/product-docs.tsx)（含 [docs.css](../frontend/overlay/src/components/deermate/patterns/docs.css) 单行对齐修复）接入返回首页与文档入口。
- **叠加脚本、产品文档与 CSS 预算**：更新 [frontend_overlay.py](../scripts/frontend_overlay.py) 在构建时自动同步 [deermate-showcase.mp4](assets/readme/deermate-showcase.mp4)（附单测 [test_frontend_overlay.py](../tests/test_frontend_overlay.py)）；同步更新 [overview.md](product/guide/overview.md)、[quickstart.md](product/guide/quickstart.md)、[changelog.md](product/changelog.md) 与 [catalog.json](product/catalog.json)；手写 CSS 共 734 行，保持在 `design.md` 的 1100 行预算之内。
- **验证与实事边界**：通过 `sync_design_tokens.py --check`、`design_gate.py`（87 UI 文件）、`product_docs.py --base 5a7e641`、`product_doc_diagrams.py`（7 张图）、`ruff check` 与 82 项 Python 相关单测、Go 控制面 `mod verify / vet / test -race / build`、生产构建 Next.js 16.4.6（ESLint 0 错误 0 警告、`tsc --noEmit` 零错误、Vitest 全量 337 个测试文件 / 3532 条用例通过），以及本地回环 `design_visual_fixture.py` + 真实 Go 二进制的 [verify_frontend_contracts.cjs](../scripts/verify_frontend_contracts.cjs) 133 项契约（390/768/1024/1280/1440 五宽度 × 浅深双主题）与未登录中文 `/` 首页、主题切换按钮及渲染截图视觉核验。上述均为本地与合成环境验证结果，不代表托管实例已完成升级。

## 2026-12-07 · 新增 GHCR 容器镜像自动验证与发布流程

新增面向远端单机拉取运行的 GHCR 自动镜像发布链路（仅限 `main` 分支与 `v*` 标签或手动触发，无 PR 写权限）：

- **OCI 标签与构建整合**：在 [ack_deploy.py](../scripts/ack_deploy.py) 新增受校验的 `DEERMATE_OCI_SOURCE` / `DEERMATE_OCI_REVISION` 可选环境标签支持（`org.opencontainers.image.source`、`licenses=MIT`、`revision`），不影响既有离线/本地打包调用；在 [ci.yml](../.github/workflows/ci.yml) 将 [ghcr_images.py](../scripts/ghcr_images.py) 纳入 `ruff check` 清单。
- **规划 / 冒烟先于推送 / 拉取工具**：新增 [ghcr_images.py](../scripts/ghcr_images.py) 提供确定性 `plan`（生成不可变 `sha-<12hex>` 与 `main`/`v*` 标签，拒绝 `:latest`）、基于真实 `build-receipt.json` 的 `publish`（记录推送后 `RepoDigest` 与 Step Summary），以及从 `single_host.py` 产物或 `(owner, tag)` 拉取四枚运行镜像（`control`、`gateway`、`frontend`、`nginx`）的 `pull` 子命令。
- **CI 发布工作流**：新增 [ghcr-images.yml](../.github/workflows/ghcr-images.yml)，先调用 `ack_deploy.py build` 本地构建并运行 `verify_release_workspace.py` 完成无状态全栈健康冒烟，通过后才使用作业 `GITHUB_TOKEN`（`packages: write`）登录 `ghcr.io` 推送并始终清理凭据与上传回执产物；单机拉取用法见 [single-host.md](single-host.md) 与[变更影响记录](change-notes/ghcr-image-publish-2026-12-07.md)。

## 2026-12-07 · 修复 GHCR 单架构镜像构建与推送重试

在 `main` 连续两次实跑（[47823829854](https://github.com/mzydmer/deermate/actions/runs/47823829854) 与 [47826948095](https://github.com/mzydmer/deermate/actions/runs/47826948095)）中定位并修复 `docker push` 至新建 GHCR 包失败的问题：

- **定位根因**：GitHub `ubuntu-latest` 运行器使用 Docker 29 containerd 镜像存储，未显式关闭 attestation 时 `docker buildx build --load` 会连带生成 `unknown/unknown` provenance attestation manifest list；向新建 GHCR 包首次推送时，`deermate-control`（首跑）与 `deermate-gateway`（次跑）均停在 attestation manifest 与空包（`tags: null`）并使主镜像推送返回退出码 `1`，而 [ghcr_images.py](../scripts/ghcr_images.py) 原 `_default_runner` 使用 `capture_output=True` 吞掉了 Docker Stderr。
- **修复与测试**：在 [ack_deploy.py](../scripts/ack_deploy.py) 为所有 `docker buildx build` 调用统一加入 `--provenance=false --sbom=false`（`BUILDX_ATTESTATION_ARGS`），消除单架构 `linux/amd64` 镜像之外的冗余 attestation index；在 [ghcr_images.py](../scripts/ghcr_images.py) 修复 `_default_runner` 在非零退出时透传子进程 `stdout`/`stderr`，并为 `publish()` 的 `docker push` 增加有界退避重试（默认最多 3 次）；在 [test_ghcr_images.py](../tests/test_ghcr_images.py) 补齐对应单测，变更影响记录见 [ghcr-push-single-manifest-2026-12-07.md](change-notes/ghcr-push-single-manifest-2026-12-07.md)。合入 `main`（`b654d2aa9c65`）后，GitHub Actions 运行 [47829121510](https://github.com/mzydmer/deermate/actions/runs/47829121510) 全程通过，四枚 GHCR 镜像（`control`、`gateway`、`frontend`、`nginx`）的 `sha-b654d2aa9c65` 与 `main` 标签均已公开可读。

## 2026-12-07 · 控制台分屏入口与全站工作台界面统一重构

按用户确认的左右分屏参考与全页面一致风格方案，对控制台入口、受保护工作台各视图、产品文档中心及 Go 内嵌管理页完成统一视觉与交互升级：

- **1:1 左右分屏认证与双语初始化（`/login`、`/setup`）**：重构 [auth-frame.tsx](../frontend/overlay/src/components/deermate/auth-frame.tsx) 与新增 [auth-showcase.tsx](../frontend/overlay/src/components/deermate/patterns/auth-showcase.tsx)，桌面端（`>= 960px`）左栏采用无外框纯净 `canvas` 承载 V3-C 品牌顶栏（含返回首页、中英文切换、明暗主题按钮）、居中表单、两步首次部署指引与直达 `/docs/guide/overview` 的底栏，右栏基于 `design.md` 既有 `gradient-*` token 经 `color-mix` 生成柔和品牌网格底并绘制 DeerMate 三节点几何矢量拓扑图（中央 `Go 边界控制` 鹿角眼镜徽标连接「私人助手 · 双轨对话 / 长期记忆 · 遗忘屏障 / 受权设备 · 独立可验」三顶点，在 `/setup` 下高亮初始化状态）；窄屏（`< 960px`）自动折叠为单栏表单。重写 [setup/page.tsx](../frontend/overlay/src/app/(auth)/setup/page.tsx) 消除此前硬编码英文，实现完整中英双语切换，并覆盖 [remember-session-option.tsx](../frontend/overlay/src/components/auth/remember-session-option.tsx)（及单测 [remember-session-option.test.ts](../frontend/overlay/tests/unit/components/auth/remember-session-option.test.ts)）将「保持登录」描述统一为 `DeerMate`。
- **工作台、设置弹窗、文档顶栏与 Go 管理页对齐**：[workspace-header.tsx](../frontend/overlay/src/components/workspace/workspace-header.tsx) 升级为 V3-C [BrandMarkImage](../frontend/overlay/src/components/deermate/brand.tsx) 与主按钮「新话题」；[workspace-nav-menu.tsx](../frontend/overlay/src/components/workspace/workspace-nav-menu.tsx) 展示邮箱与管理员/成员角色副标题并提供管理工作台快捷入口；[shell.tsx](../frontend/overlay/src/components/deermate/patterns/shell.tsx) 顶栏升级为 `DeerMate / <标题>` 面包屑及中英切换、快捷设置弹窗、使用指南与主题按钮；[workspace-assistant.tsx](../frontend/overlay/src/components/deermate/workspace-assistant.tsx)、[workspace-work.tsx](../frontend/overlay/src/components/deermate/workspace-work.tsx)、[continuous-secretary/index.tsx](../frontend/overlay/src/components/deermate/continuous-secretary/index.tsx) 与 [personal-memory.tsx](../frontend/overlay/src/components/deermate/personal-memory.tsx) 统一采用结构化 `Card` 容器与不折字表单标签；[settings-dialog.tsx](../frontend/overlay/src/components/workspace/settings/settings-dialog.tsx) 增配 V3-C 徽标并将副标题文案统一为 `DeerMate`；[product-docs.tsx](../frontend/overlay/src/components/deermate/product-docs.tsx) 顶栏同步升级 V3-C 徽标；Go 内嵌管理页 [admin.html](../backend/internal/controlplane/admin.html) 与 [authorizations.html](../backend/internal/controlplane/authorizations.html) 同步内联矢量徽标顶栏、导航入口、本地主题切换按钮与窄屏 44px 触控命中区。
- **验证与文档闭环**：更新 [design.md](../design.md)、[quickstart.md](product/guide/quickstart.md)、[changelog.md](product/changelog.md) 与 [catalog.json](product/catalog.json)，通过 `sync_design_tokens.py --check`、`design_gate.py`（89 UI 文件，手写 CSS 保持在 1100 行预算内）、`product_docs.py --base b654d2aa9c65`、`product_doc_diagrams.py`、82 项 Python 单测、Go `mod verify / vet / test -race / build`、前端 `tsc --noEmit` / ESLint 零错误、Rstest 单测（含新增 [auth.dom.test.tsx](../frontend/overlay/tests/unit/deermate/auth.dom.test.tsx)）、Next.js 16.4.6 生产构建，以及 [verify_frontend_contracts.cjs](../scripts/verify_frontend_contracts.cjs) 扩展 `auth_entry` 后的五宽度 × 双主题 **143/143** 项浏览器几何、对比度与无障碍合同验收。以上均为本地构建与合成回环环境实测，未升级既有托管实例。

## 2026-12-07 · 登录页、工作台与设置中心布局及组件细节精修

在首版全站 UI 合入 `main`（`0e9fd505848c`，远端 CI [47968308898](https://github.com/mzydmer/deermate/actions/runs/47968308898) 与 GHCR 发布 [47968308900](https://github.com/mzydmer/deermate/actions/runs/47968308900) 均已通过）基础上，针对登录/初始化、工作台三视图与设置中心完成深度组件精修：

- **登录与初始化（`/login`、`/setup`）**：[auth-showcase.tsx](../frontend/overlay/src/components/deermate/patterns/auth-showcase.tsx) 统一左栏 64px 细线顶栏、带细边框的触感 `RememberSessionOption` 容器（[remember-session-option.tsx](../frontend/overlay/src/components/auth/remember-session-option.tsx)）与紧凑双列 `STEP 01 / STEP 02` 首次部署指引卡片；右栏升级为带坐标十字准星、同心边界环、双行协议副标题节点与三格底部技术规格条的蓝图级三节点几何矢量架构拓扑图，并消除中文主标题单字孤行。
- **工作台三视图（`/workspace`、`/workspace/work`、`/workspace/memory`）**：在 [workspace.css](../frontend/overlay/src/components/deermate/patterns/workspace.css) 与 [composer.tsx](../frontend/overlay/src/components/deermate/patterns/composer.tsx) 将助手主台输入框改为与上方聚焦卡左右严格齐平的悬浮容器（`12px` 圆角、`level-2` 阴影与细线底栏），同时保持 `>= 1280px` 右侧任务详情抽屉停靠时 `<main>` 自动收缩零横向溢出；[focus-row.tsx](../frontend/overlay/src/components/deermate/patterns/focus-row.tsx) 嵌套于聚焦卡内时采用 `canvas-soft` 层次底色，侧栏底栏增加细线分隔；[continuous-secretary/index.tsx](../frontend/overlay/src/components/deermate/continuous-secretary/index.tsx) 为 `/workspace/work` 的「GitHub 来源与规则」补齐紧凑卡片外框；[personal-memory.tsx](../frontend/overlay/src/components/deermate/personal-memory.tsx) 将 `/workspace/memory` 原全宽纵向堆叠搜索按钮升级为横向「关键词输入框 + 搜索按钮 + 适用范围下拉」工具栏，并以细线分区收束底部「新增或纠正记忆」编辑器。
- **设置中心双栏重构与上游残留清理**：新增 [settings-surfaces.tsx](../frontend/overlay/src/components/deermate/patterns/settings-surfaces.tsx) 并覆盖 [settings-dialog.tsx](../frontend/overlay/src/components/workspace/settings/settings-dialog.tsx)、[settings-section.tsx](../frontend/overlay/src/components/workspace/settings/settings-section.tsx)、[appearance-settings-page.tsx](../frontend/overlay/src/components/workspace/settings/appearance-settings-page.tsx) 与 [about-settings-page.tsx](../frontend/overlay/src/components/workspace/settings/about-settings-page.tsx)——消除原三层嵌套边框，改为左侧 `canvas-soft` 品牌导航栏（底部附账号角色条，打开时自动聚焦当前激活标签）+ 右侧粘性标题栏与 `700px` 内容列的无嵌套双栏分屏；重写「外观」页解决原上游 `grid-cols-[1fr_240px]` 在弹窗内挤压截断的问题，改为三枚内嵌 DeerMate 矢量迷你工作台预览卡（系统/浅色/深色）与双语切换卡；在 [ui/utils.ts](../frontend/overlay/src/components/deermate/ui/utils.ts) 为 `tailwind-merge` 注册 `h-ds-*` 与 `rounded-ds-*` 类组，修复多行卡片型 `<Button className="h-auto">` 高度被覆盖的根因；重写「关于」页替换原上游 `# 🦌 About DeerFlow` 与外链 Star 图，改为真实双语「关于 DeerMate」（`v0.1.0-alpha.1`、四层职责边界卡片、产品指南/技术架构直达入口与开源致谢）。
- **新用户初始化引导（Onboarding）与全站交互空态**：针对全新实例走查空态缺失问题，新增 [onboarding-surfaces.tsx](../frontend/overlay/src/components/deermate/patterns/onboarding-surfaces.tsx) 并接入各路由——`/workspace`（[workspace-assistant.tsx](../frontend/overlay/src/components/deermate/workspace-assistant.tsx)、[secretary-conversation.tsx](../frontend/overlay/src/components/deermate/secretary-conversation.tsx)）在未连接模型或零历史事项时自动展示三步初始化引导卡（`STEP 01` 打开「设置 → 模型」并呈现三步接入提示、`STEP 02` 预设个人偏好、`STEP 03` 按需管理设备授权；未配模型时收起后仍保留单行快捷提醒）、零聚焦事项时展示三张点击即预填输入框的场景起步卡片（不自动触发模型请求）及右栏偏好引导空态卡；`/workspace/work`（[workspace-work.tsx](../frontend/overlay/src/components/deermate/workspace-work.tsx)）空态升级为双轨执行与独立验证矢量图解、状态图例及筛选重置；`/workspace/memory`（[personal-memory.tsx](../frontend/overlay/src/components/deermate/personal-memory.tsx)）空态提供三枚常用偏好模板一键填入编辑框；覆盖 `/workspace/chats`（[chats/page.tsx](../frontend/overlay/src/app/workspace/chats/page.tsx)）、`/workspace/chats/new`（[welcome.tsx](../frontend/overlay/src/components/workspace/welcome.tsx)）与侧栏（[workspace-sidebar.tsx](../frontend/overlay/src/components/workspace/workspace-sidebar.tsx)）补齐一致双语空态引导。
- **全站中文产品文案去翻译腔优化（`shuorenhua`）**：按用户指定引入 `MrGeDiao/shuorenhua` 编辑边界（保留全部事实、否定与安全边界、版本号、协议标识 `Go / DeerFlow / DeerMem / SQLite FTS5 / Codex / MCP / SSH / operation_id / secret_ref / v0.1.0-alpha.1` 及责任归属，不新增未经验证声明），系统清理 [copy.ts](../frontend/overlay/src/components/deermate/i18n/copy.ts)、[login/page.tsx](../frontend/overlay/src/app/(auth)/login/page.tsx)（同时修正未初始化提示泄漏上游 `DeerFlow` 名称的问题）与产品指南中的公文腔、生硬名词化与架构黑话（如将首页主标题“统筹你的 Agent 与设备 / 零自动消耗 / 双轨并行，互不阻塞 / 设备与权限主权 / 原文溯源切片 / 单主权实例 / 受权设备”改写为直接自然的中文“连上你的 Agent 与设备 / 闲置不调模型 / 聊天和执行分开走，互不耽误 / 代码与密钥留在自己机器 / 保留原话出处 / 授权设备”，并将模型密钥托管说明收紧为不虚构落盘加密声明的“密钥保存在服务端不在前端暴露”）。
- **验证与文档同步**：更新 [overview.md](product/guide/overview.md)、[quickstart.md](product/guide/quickstart.md)、[memory.md](product/guide/memory.md)、[changelog.md](product/changelog.md) 与 [catalog.json](product/catalog.json) 并重新生成产品文档索引；通过 `sync_design_tokens.py --check`、`design_gate.py`（95 UI 文件）、`product_docs.py --base 0e9fd505848c`、78 项 Python 设计与文档单测、17 项 Rstest DOM 单测（`landing.dom.test.tsx`、`auth.dom.test.tsx`、`onboarding.dom.test.tsx`、`patterns.dom.test.tsx`）、Next.js 16.4.6 生产构建（177 静态页）、新用户全流程空态与预填交互断言，以及五宽度 × 双主题 **143/143** 项浏览器契约验收与中文渲染截图逐图核对。

## 2026-12-08 · 个人记忆增强：任务情景记忆、过期清理与可控整理

- **目标与边界（[`m4-memory-episodes-consolidation.md`](specs/m4-memory-episodes-consolidation.md)）**：遵循 Go 控制面统一收口权限、配额、状态机与生命周期（[ADR 0007](decisions/0007-go-control-plane-for-api-and-auth.md)），Python 侧保持无状态、无工具、零重试（`max_retries=0`、`max_tokens=768`）有界推理；个人记忆支持 `lesson`（避坑教训）、确定性过期识别、`archived`（可恢复）与不可逆 `forgotten`（遗忘屏障）隔离，定期整理默认 `off` 以保证空闲零模型调用，临时对话严格保持零召回零捕获。
- **Go 控制面与任务情景闭环**：新增 `deermate_work_episodes` 及单次请求作用域内 per-owner `fts5` trigram 检索索引（[memory_governance.go](../backend/internal/controlplane/memory_governance.go)），在任务取消前结算、关闭与终态流转时幂等写入项目标签、摘要、验证与执行结果；提供 `/api/me/memory/{episodes,stale,facts/*/archive|keep|restore,consolidations,consolidations/*/undo,settings}` 接口，并由 `RunMemoryConsolidationQueue` 驱动手动与可选定时整理及按批次/单条撤销（[server.go](../backend/internal/controlplane/server.go)、[main.go](../backend/cmd/deermate/main.go)）。
- **Python 无状态整理与任务有界召回**：新增 [`memory_consolidation.py`](../src/deermate/memory_consolidation.py)（Pydantic 校验、`MERGE`/`SUPERSEDE`/`ARCHIVE`/`NOOP` 严格收窄，拦截目标越权与不可逆遗忘写操作）；[`memory.py`](../src/deermate/memory.py) 为常规任务并行加载最多 5 条个人记忆与最多 3 条匹配项目或文本的任务情景，并累计 `recall_count` / `last_recalled_at` 与 `archived` 过滤（兼顾无历史列时的兼容）。
- **前端工作台与 Apple/Google 质感及动效增强**：
  - **记忆治理界面**：在「关于你」重构 `生效中 / 待清理与已归档 / 历史任务关联 / 整理记录` 四标签，并按 Google Account / Apple 系统设置分组结构重塑设置面板（折叠头实时摘要徽章、双列身份与紧凑内联时区操作、细线分组开关与 `sm:w-72` 整理频率选择器）、统一搜索+清空+适用范围过滤条、卡片化记忆条目（[memory-governance-surfaces.tsx](../frontend/overlay/src/components/deermate/patterns/memory-governance-surfaces.tsx)、[profile-form.tsx](../frontend/overlay/src/components/deermate/memory/profile-form.tsx)、[personal-memory.tsx](../frontend/overlay/src/components/deermate/personal-memory.tsx)）与字数计数录入卡，同时将 `.dm-memory-list > li` 遗留栅格选择器收窄至非 `[data-slot="dm-fact-row"]`，确保 `390px` 移动端垂直流畅堆叠。
  - **共享原语与工作台微动效**：依据 `make-interfaces-feel-better`、`transitions-dev` 与 `transitions-polish` 强化 [upstream.css](../frontend/overlay/src/components/deermate/ui/upstream.css)、[primitives.css](../frontend/overlay/src/components/deermate/ui/primitives.css)、[field.tsx](../frontend/overlay/src/components/deermate/ui/field.tsx)、[motion-tabs.tsx](../frontend/overlay/src/components/deermate/ui/motion-tabs.tsx)、[selection.tsx](../frontend/overlay/src/components/deermate/ui/selection.tsx)、[disclosure.tsx](../frontend/overlay/src/components/deermate/ui/disclosure.tsx) 与 [shell.tsx](../frontend/overlay/src/components/deermate/patterns/shell.tsx)、[workspace.css](../frontend/overlay/src/components/deermate/patterns/workspace.css)、[focus-row.tsx](../frontend/overlay/src/components/deermate/patterns/focus-row.tsx)、[workspace-work.tsx](../frontend/overlay/src/components/deermate/workspace-work.tsx)、[continuous-secretary/index.tsx](../frontend/overlay/src/components/deermate/continuous-secretary/index.tsx)：全局字体平滑、`balance/pretty` 排版与 `tabular-nums` 等宽数字、同心圆角与层级阴影、`80ms` `scale(0.97)` 按压反馈、Select/Disclosure 非对称展开收起（`250ms/150ms`）、bounce 滑块、交叉模糊主题图标切换、磨砂粘性顶栏及跳过首屏加载的可中断路由/标签交错过渡（严格尊重 `prefers-reduced-motion`）。
- **验证状态**：Go 侧完成 `go mod verify / go vet ./... / go test -race ./internal/controlplane`（及 10/10 并发复测）与 `CGO_ENABLED=0` 二进制构建；Python 侧 `ruff check` 与离线单测（含 `test_memory_consolidation.py`、`test_design_system.py`、`test_product_docs.py`）通过；前端最终构建完成 `sync_design_tokens.py --check`、`design_gate.py`（96 UI 文件，手写 CSS `949` 行 <= `1100` 预算）、`product_docs.py --base 917db88`、ESLint / `tsc --noEmit` / **7 文件 37 项 Rstest 单测**（含 `memory-governance.dom.test.tsx` 7 项）/ Next.js 16.4.6 生产构建（177 静态页），以及未修改的 [verify_frontend_contracts.cjs](../scripts/verify_frontend_contracts.cjs) 分片合并 **143/143** 浏览器合同、**16/16** 真实交互状态验证（通过 `e6f894d` 空态标题适配运行未修改 `verify_design_states.cjs`）和 10 张中文桌面浅深色及 `390px` 移动端实机截图目视核对；真实模型质量评估 `MEM-EP-12` 与后续托管实例升级独立待测。

## 2026-12-09 · 单机生产发布接入 Actions

维护者可从现有 GHCR 工作流手动发起生产发布。同一提交的 CI 和全栈冒烟通过后，GitHub 记录四个镜像摘要。主机通过出站 HTTPS 取得请求，以停写的数据卷副本启动新版，并在开放公网入口前检查健康状态。公网就绪响应携带发布编号供 Actions 验证。首次 Actions 实际切换独立验收，配置与回退操作见 [单机指南](single-host.md#从-github-actions-发布到已初始化的单机实例)。

## 2026-12-09 · 首次由 Actions 完成生产切换

首轮试跑在停写前终止，主机下载 614 MiB 前端层的速度约为 0.1 MB/s。调整下载时间和磁盘预检后，复跑复用了已验证的前端、Gateway 文件层。与原线上版本相比，四个发布镜像只有 8,327,285 字节新增压缩层。主机保留上一版配置和数据卷，完成切换后公网返回部署编号 `8399441937` 与提交 `e2a2f2f132938ea38c58a5621273050a5911d987`。GitHub 连续三次核对就绪状态、账户初始化状态、登录页、工作台及 JS。独立公网探针在 12:13:25 最后一次看见旧版健康，12:14:50 第一次看见新版健康（北京时间）。[首次试跑](https://github.com/mzydmer/deermate/actions/runs/48221085645) · [成功复跑](https://github.com/mzydmer/deermate/actions/runs/48224526716)

## 2026-12-09 · 工作台「助手」首页体验交互重构

- **背景与范围区分**：澄清重构目标聚焦于已登录工作台「助手」首页（`/workspace`），先将此前误施于公开产品首页（`/`）的本地改动回退至基线 `30db66c`，保持 `/` 首页介绍与边界不变，专注改善用户进入工作台后的操作效率与核心功能聚焦。
- **体验与信息架构重构（[`workspace-assistant.tsx`](../frontend/overlay/src/components/deermate/workspace-assistant.tsx)、[`assistant-home-surfaces.tsx`](../frontend/overlay/src/components/deermate/patterns/assistant-home-surfaces.tsx)、[`onboarding-surfaces.tsx`](../frontend/overlay/src/components/deermate/patterns/onboarding-surfaces.tsx)、[`goal-suggestions.tsx`](../frontend/overlay/src/components/deermate/goal-suggestions.tsx)、[`workspace.css`](../frontend/overlay/src/components/deermate/patterns/workspace.css)）**：
  - **主栏对话优先与场景分流**：在 `PersonalGreeting` 下方直接置顶主对话框与 `AssistantComposerToolbar`（「开始新话题」、精确按钮名称 `临时对话` 与实时「记忆已开启 / 条待清理」计数状态胶囊）；无待办新用户展示 `2×2` 四张快速场景卡（新增「接着上次做」`starter-card-continuity`，点击只填入草稿不自动发送）与单行徽章精修后的紧凑型「开始前的三步准备」清单；有待办用户收敛为一行四枚「快捷提问」`AssistantQuickPromptsStrip` 芯片，并在「继续手头的事」待办卡增加「全部 / 等你答复 / 执行进展」状态筛选与最多 5 条列表上限。
  - **右栏「为你推荐」主动行动卡（[`assistant-recommendations.ts`](../frontend/overlay/src/components/deermate/patterns/assistant-recommendations.ts)）**：将 `.dm-assistant-grid` 右栏调宽至 `336px` 并把 `AssistantContextCard` 升级为三标签「为你推荐」：`此刻推荐` 基于已启用记忆中的习惯/避坑教训、最近 `WorkEpisode` 与用户本地时区时段（纯确定性本地计算，零模型调用）推荐最多 3 条可点击动作（集中回邮件、咖啡小憩、运动放松、防坑自检或接着历史任务推进），保留原文依据引用与当日已完成/跳过/恢复持久化，且在 `memoryEnabled === false` 时严格跳过记忆条；`习惯` 与 `最近做过` 分列个人习惯明细与近三次工作记录，页脚合并 `HistoryProgress compact` 胶囊；同步在 `GoalSuggestions` 接入 `SectionHeader` 与 `AssistantSuggestionItemCard` 卡片样式。
  - **产品文案与目录同步（`shuorenhua` 精修）**：按「说人话」标准梳理全页中英对照文案，修正上下方位指引并保留核心事实、边界与合同关键字，同步更新 [overview.md](product/guide/overview.md)、[quickstart.md](product/guide/quickstart.md)、[changelog.md](product/changelog.md) 与 [catalog.json](product/catalog.json)。
- **验证与当前状态（本地已验证，尚未部署到托管实例）**：完成上述「为你推荐」卡片与推荐引擎落地后全套复测通过——`product_docs.py --write` 与 `--base 30db66c`、`sync_design_tokens.py --check`、`design_gate.py`（98 UI 文件）与 `pytest`（`tests/test_design_system.py`、`tests/test_product_docs.py` 共 `78 passed`）；前端通过 `eslint` 与 `tsc --noEmit`（0 错 0 警）、8 文件 `41` 项 Rstest 单测（含 `buildAssistantRecommendations` 隐私与时段测试、`AssistantContextCard` 三标签与恢复测试）及 Next.js 16.4.6 生产构建（177 页）；未修改的 [verify_frontend_contracts.cjs](../scripts/verify_frontend_contracts.cjs) 分片跑完五宽度（`390/768/1024/1280/1440`）双主题合并 **143/143** 项唯一检查（0 失败 / 0 错误 / 0 模型提交），并完成 6 张实机中文截图（活跃用户浅/深色展示去运动、咖啡时间、集中回邮件、避坑教训、近期工作及已完成条，新用户冷启动浅/深色展示时段建议与「记为习惯」，以及 `390px` 手机端）逐图复核。本地已验证，尚未部署到托管实例。

## 2026-12-10 · 入口直跳与首页首屏性能修复

- **问题根因核实（基线 `30db66c`）**：用户实测指出四类延迟/卡顿并经源码逐项核实：（1）未登录访问 `/workspace` 时 [workspace/layout.tsx](../frontend/patches.json) 因布局无法读取请求 URL 而渲染 `<WorkspaceLoginRedirect />`，导致浏览器先下载 42 个脚本后才跳转 `/login`；（2）[/login](../frontend/overlay/src/app/(auth)/login/page.tsx) 在邮箱与密码输入框显式设置 `disabled={!hydrated}`，页面绘制后仍锁定输入直至脚本初始化完成；（3）[landing-canvas.tsx](../frontend/overlay/src/components/deermate/patterns/landing-canvas.tsx) 首屏 120 粒子与页尾 620 粒子持续运行 `requestAnimationFrame`（离屏与隐藏标签不暂停）并在每帧调用 `getComputedStyle(document.documentElement)`；（4）[landing-page.tsx](../frontend/overlay/src/components/deermate/patterns/landing-page.tsx) 主舞台挂载 `src="/deermate/media/deermate-showcase.mp4"`（`4.8 MiB`）并在首屏加载即调用 `vid.play()`。
- **修复实现**：
  - **未登录 `/workspace*` 服务端直跳保留 `next`**：新增 [workspace-request-path.ts](../frontend/overlay/src/core/auth/workspace-request-path.ts) 与 Next.js 16 受控代理 [proxy.ts](../frontend/overlay/src/proxy.ts)（仅匹配 `/workspace` 与 `/workspace/:path*`，先删除伪造 `x-deermate-request-path` 头再写入经 `validateAuthNextPath` 校验的路径与查询串），并通过 [frontend/patches.json](../frontend/patches.json) 修改受管 `src/app/workspace/layout.tsx`（校验原文件 `sha256: 9fc9f7f8624a40f2c14be3b1ff5d3cbb964fd2565a9e5b430ec7f7a92dd9c29a`），在 `unauthenticated` 分支直接于服务端 `redirect(buildLoginUrl(nextPath))`（其余 `needs_setup` / `system_setup_required` / `account_disabled` / `gateway_unavailable` 分支不变）。
  - **登录页首屏即允许输入**：移除 `/login` `#email` 与 `#password` 的 `disabled={!hydrated}` 与 SSO 按钮冗余 `!hydrated`，接入 `emailInputRef` / `passwordInputRef` 在首个挂载 effect 读取水合前已输入值（优先保留用户输入，不覆盖为记忆邮箱）并在 `handleSubmit` 兜底读取 ref，仅保留提交按钮的 `!hydrated` 门禁以防止早点触发原生 GET 重载。
  - **首页粒子画布离屏暂停与批处理渲染**：`AmbientParticleField` 接入 `IntersectionObserver`（离屏即停、入屏再启，并输出可读属性 `data-animating` / `data-variant`）与 `visibilitychange`（`document.hidden` 时暂停），改为仅在 `resize` 与主题 `MutationObserver` 更新缓存颜色变量（帧循环零 `getComputedStyle`），采用平方距离判断并将 740 粒子的绘制合并为每帧至多 3 次 `beginPath/fill` 调用。
  - **演示视频真按需加载**：主舞台替换为轻量 `<img data-testid="showcase-poster">`（复用 `24 KB` WebP 海报），移除 `stageVideoRef` 与挂载自动播放 effect，仅在点击打开 `Dialog` 后渲染 `<video>` 并触发请求。
- **本地验证与遗留说明（本地已验证，尚未部署到托管实例）**：通过 `sync_design_tokens.py --check`、`design_gate.py`（100 UI 文件）、`pytest -q tests/test_design_system.py tests/test_product_docs.py tests/test_frontend_overlay.py`（`82 passed`）、受影响 10 文件 `eslint` 与全量 `tsc --noEmit`（0 错 0 警）、Rstest 全套 9 文件 `47` 项及改动相关 4 文件 `12` 项复测（含 [workspace-request-path.test.ts](../frontend/overlay/tests/unit/deermate/workspace-request-path.test.ts)、[landing-canvas.dom.test.tsx](../frontend/overlay/tests/unit/deermate/landing-canvas.dom.test.tsx) 与更新的 [auth.dom.test.tsx](../frontend/overlay/tests/unit/deermate/auth.dom.test.tsx)、[landing.dom.test.tsx](../frontend/overlay/tests/unit/deermate/landing.dom.test.tsx)）、Next.js 16.4.6 `next build --webpack`（177 页与 `ƒ Proxy`，无 `middleware` 弃用警告）；在本地 `design_visual_fixture.py` 实测初始化前 `/workspace -> HTTP 307 /setup`、初始化后未登录 `/workspace -> HTTP 307 /login?next=%2Fworkspace`、`/workspace/work?tab=done&task_id=42 -> HTTP 307 /login?next=%2Fworkspace%2Fwork%3Ftab%3Ddone%26task_id%3D42`、伪造 `X-DeerMate-Request-Path: //evil.example` 被剥离回退 `/login?next=%2Fworkspace`、`/login` SSR HTML `#email`/`#password` 无 `disabled`；Playwright 实测首页初始加载与全程滚动 `.mp4` 请求数为 `0`、点击播放后按需触发 `1` 次、中段滚动时 `hero`/`closing` 粒子均处于 `data-animating="false"`；分片 [verify_frontend_contracts.cjs](../scripts/verify_frontend_contracts.cjs) 合并通过 **143/143** 项五宽度双主题检查（0 失败 / 0 错误 / 0 模型提交）。线上观测到的 `/login` 短暂 `503` 与健康检查超时可通过减少首页 5 MB 并发带宽占用显著缓解，而是否触及 ECS CPU 或带宽配额上限仍需结合云主机运行期监控指标核实；本地已验证，尚未部署到托管实例。

## 2026-12-14 · 延后入口页的富文本渲染依赖

- 在 `bac4857` 上把回复渲染器改为按需加载，减少次要链接的预取。工作台服务端跳转、画布离屏暂停、视频点击加载均为已有行为。另在 `30db66c` 上单独移植性能变更，避开助手首页改版。
- 生产构建用 Next.js 16.4.6 Turbopack，Chromium 1440 × 900，独立上下文访问后等待 2.3 秒。下表为同一套本地环境的单轮资源计数，gzip 按每个脚本独立压缩估算，包含水合后加载的脚本。工作台使用合成账户，无展开回复。

| 入口 | 脚本数 | JS gzip 字节 | 全部请求数 |
| --- | --- | --- | --- |
| 首页 | 33 → 19 | 892,040 → 382,307 | 43 → 27 |
| 登录页 | 33 → 19 | 892,112 → 382,091 | 44 → 26 |
| 匿名工作台跳转后 | 33 → 19 | 892,112 → 382,091 | 45 → 27 |
| 已登录工作台 | 46 → 32 | 1,134,863 → 633,417 | 79 → 62 |

- Chromium 直连本地 Next，下载 250,000 字节/秒，延迟 120 毫秒，三次冷启动。登录提交按钮可用时间中位数从 4,484 毫秒降至 2,570 毫秒。首次内容绘制中位数从 880 毫秒变为 888 毫秒。限速实验不代表中国内地实网表现。
- [验证方法和限制](change-notes/entry-performance-2026-12-14.md)。浏览器复查了 SSR 输入可用、工作台请求伪造路径头被替换、离屏及模拟隐藏的动画暂停和恢复、点击播放、打开文档及回复格式化。没有变更域名、ECS 或线上版本。
- 本地验收通过。Turbopack 与 webpack 生产构建完成，`pnpm lint`、`pnpm typecheck` 和 `pnpm test run --pool.maxWorkers 2 --pool.minWorkers 1` 通过，344 份测试文件共 3,557 项。`node scripts/verify_frontend_contracts.cjs` 五种宽度、两种主题共 144 项通过，0 失败、0 页面错误、0 模型提交。`product_docs.py --write` 与 `--base bac4857`、设计和令牌检查通过，设计、文档与覆盖层 pytest 共 82 项通过。

## 2026-12-14 · 在原工作台上单独验证入口加载优化

- 基于 `30db66c`，从 `c05727e` 引入匿名工作台直跳、登录表单保留提前输入、视频点击加载及画布离屏暂停。保留原有助手首页、推荐、样式、文案、认证判定与操作流程。将富文本渲染器从通用组件首屏依赖中移出，次要文档链接按点击加载。
- 线上 HTML 引用的现代浏览器脚本均与 `30db66c` 静态归档匹配。逐个文件用 gzip 6 级压缩估算，首页 31 个脚本、844,941 字节，登录页 31 个、845,504 字节。未登录的工作台原本先返回 HTTP 200，列出 42 个脚本、1,081,947 字节，跳转前可能取消部分请求。
- 本地 Next.js 16.4.6 生产构建，合成账号已初始化。首页 19 个脚本、379,101 字节，登录页 19 个、378,885 字节。匿名工作台先返回 307，登录地址保留原路径及查询串。登录后冷开工作台统计 31 个脚本、624,124 字节，历史回复展开前不需要下载渲染器。
- 以 Chromium 验证 SSR 输入可用、伪造请求路径头被覆盖、首页离屏和模拟隐藏时暂停动画、恢复动画、点击才请求视频、点击能打开文档。见[测量方式和限制](change-notes/entry-performance-2026-12-14.md)。只做本地验证，未合并或发布。
- 验证结果：Turbopack 生产构建通过。下载 2 Mbps、延迟 120 毫秒的本地限速测试中，三次登录按钮可用时间为 2,273、2,713、2,381 毫秒。未在真实内地终端测量。专项单测 `pnpm test run tests/unit/deermate` 44 项通过，`node scripts/verify_frontend_contracts.cjs` 五种宽度、两种主题共 144 项通过，无页面错误或模型提交。`product_docs.py --write` 与 `--base 30db66c`、设计及令牌检查均通过，设计、文档与覆盖层 pytest 共 82 项通过。

## 2026-12-14 · 工作台登录跳转与发布探针兼容

- 待发版本沿用 `86e3001` 的工作台代码与交互。将助手改版的延期独立为 `3827a9a`，上一个提交保留改版实现。延续当前主分支的 CDN 准备工具、工程规范和入口优化，更新使用指南及生成文档。
- 旧生产探针要求匿名工作台返回 200。主机与 Actions 现在共享检查，只允许匿名工作台跳转一次到精确的同站登录地址，继续验证目标页面及 JS。旧版 200 保留给预检和恢复。
- 本地通过设计、令牌、文档和 Python 回环测试。合并仓库不会更新主机上的固定脚本，需在申请生产切换前按[单机部署说明](single-host.md)单独完成安装与校验。

## 2026-12-14 · 产品技术文档体系重构（标杆对照与四大核心演进路线）
- **背景与目标**：按用户要求梳理 DeerMate 当前技术文档，参考 **Meta Muse**、**OpenAI Dots** 与 **OpenAI Codex / Agents Harness** 等 2026 个人 Agent 标杆，从「架构链路与多 Agent 分发」「记忆治理与优化」「定时任务提醒」「主动提醒与只读巡检」四个核心维度，严格区分当前仓库已实现能力、明确空白与后续演进方向。
- **文档重构内容（仅文档与生成索引更新，无运行时代码变更）**：
  - 升级 [architecture.md](product/technical/architecture.md)（`系统架构、标杆对照与演进路线`）：新增与 Muse / Dots / Codex Harness 的四维对照表、「当前已有 vs 演进方向」全景矩阵、P1–P3 分阶段演进路线，并整合最新入口代理（`src/proxy.ts`）、前端性能与可观测性边界。
  - 升级 [orchestration.md](product/technical/orchestration.md)（`路由链路、多 Agent 分发与可靠执行`）：清晰刻画当前 Go 四通道（`router / assessor / native / source`）、单 owner 持久 Router、无工具 Assessor、可插拔原生执行层（首批已验证 Codex 适配器）、发送屏障与冷备恢复，并补充开放多 Agent 适配协议（Claude Code、ACP 生态、自定义 CLI/MCP、调研/浏览器/桌面）、并行子任务编排、类 Sentinel / Auto-Review 独立策略审校与凭据隔离代理的演进设计。
  - 升级 [memory.md](product/technical/memory.md)（`记忆治理、情景关联与演进思路`）：系统归纳当前五层记忆实现与 `briefing` 近期关注/长期目标话题建议（零模型查看）边界，吸收 Muse Active Memory / Spaces、Dots 长周期多任务范围漂移（8.6% → 19.7%）与 Codex 上下文压缩经验，给出混合召回、按空间分域的 Active Memory Scope、长会话自动压缩与 `MEM-EP-12` 真实模型评测演进路径。
  - 新增 [proactive-scheduling.md](product/technical/proactive-scheduling.md)（`定时任务提醒与主动提醒演进`）：明确盘点现有积木（记忆整理队列、单仓库 GitHub 轮询、`briefing` 近期关注与长期目标话题建议）与空白，给出 Go 统一持久触发器账本（`one_off / cron` + 防重放屏障 + 停机策略）、四层信号 × 四级 Custom Rules 自主权梯度、多通道防打扰治理与安全红线。
  - 完整保留 [evaluation.md](product/technical/evaluation.md) 冻结的 36+6 Router 离线实验数据与引用边界；同步更新 [catalog.json](product/catalog.json)、[changelog.md](product/changelog.md)、[DOCUMENTATION_POLICY.md](DOCUMENTATION_POLICY.md) 与 [STATUS.md](STATUS.md)，并重新生成 `product-docs.generated.json`。

## 2026-12-14 · P1 落地：用户级「定时与提醒」与站内「主动收件箱」
- **审定规格与决策（[`p1-triggers-proactive-inbox.md`](specs/p1-triggers-proactive-inbox.md)）**：按用户确认的四项设计决策实施 P1——① 将「定时与提醒」（`/workspace/scheduled-tasks`）提升至左侧主导航；② P1 触发器支持**直接调用用户已配置模型**执行定时任务（同时保留零模型纯提醒）；③ Go 控制面内置零依赖 5 段确定性 Cron 解析器；④ 对话内由助手直接调用 `manage_trigger` 创建生效。协议与数据结构全程保持多 Agent 开放，不绑定 Codex。
- **Slice 1 · Go 控制面后端（[`cron.go`](../backend/internal/controlplane/cron.go)、[`triggers.go`](../backend/internal/controlplane/triggers.go)、[`proactive_inbox.go`](../backend/internal/controlplane/proactive_inbox.go)、[`triggers_test.go`](../backend/internal/controlplane/triggers_test.go)）**：新增 4 张 SQLite 账本表与日预算表、`RunTriggerQueue` 后台调度循环（15 秒索引扫描、短写事务先取写意图、`UNIQUE(trigger_id, scheduled_slot)` 防重放屏障、`skip`/`catch_up_once` 停机策略、连续失败 3 次自动熔断、`RestoreQuarantine` 冻结）、Notification Governor 打扰治理器（跨午夜安静时段暂存释放、`urgent` 穿透、指纹去重与日上限折叠），开放 `/api/me/triggers*`、`/api/me/inbox*`、`/api/me/notification-preferences` 并在 `/api/me/workspace-snapshot` 增量附带 `inbox_summary` 与 `upcoming_triggers`，同时在 `server.go` 阻断浏览器直连 `/api/plugins/deermate.triggers/`。
- **Slice 2 · Python 运行时与安全隔离（[`triggers.py`](../src/deermate/triggers.py)、[`triggers_middleware.py`](../src/deermate/triggers_middleware.py)、[`tooling.py`](../src/deermate/tooling.py)、[`test_triggers.py`](../tests/test_triggers.py)）**：新增 `deermate.triggers` 插件执行动作（按 `operation_id` 缓存防重放，支持经 `agent_runs` 启动持久线程轮次或直接有界调用配置模型）与 `manage_trigger` 交互式工具（严格隔离临时对话与外部 `assessor` 通道）。
- **Slice 3 · 前端受管界面与实用化交互重设计（[`triggers/model.ts`](../frontend/overlay/src/components/deermate/triggers/model.ts)、[`triggers/schedule.ts`](../frontend/overlay/src/components/deermate/triggers/schedule.ts)、[`trigger-surfaces.tsx`](../frontend/overlay/src/components/deermate/patterns/trigger-surfaces.tsx)、[`trigger-board.tsx`](../frontend/overlay/src/components/deermate/patterns/trigger-board.tsx)、[`inbox-surfaces.tsx`](../frontend/overlay/src/components/deermate/patterns/inbox-surfaces.tsx)、[`workspace-triggers.tsx`](../frontend/overlay/src/components/deermate/workspace-triggers.tsx)、[`workspace-inbox.tsx`](../frontend/overlay/src/components/deermate/workspace-inbox.tsx)、[`scheduled-tasks/page.tsx`](../frontend/overlay/src/app/workspace/scheduled-tasks/page.tsx)）**：100% 复用既有 `ui/` 原语与 `design.md` 语义 token，手写 CSS 净增量 `0` 行（保持 `1025/1100`）；经产品/交互审视重构页面结构，采用顶部「一句话新建提醒」（零模型确定性解析，仅用户显式回车或点击「创建」才提交）+ 左侧按天（`今天 / 明天 / 本周 / 以后`）分组时间线与右侧最近结果 `2:3` 双栏（折叠暂停项、失败项顶部「看原因 / 重新开启」、页脚单行汇总配额与时区）、按用户心智重排「新建/编辑提醒」弹窗与「更多设置」、精简顶栏「收件箱」抽屉（「待处理 / 稍后 / 已完成」，支持 `2 小时后` / `明天 09:00`）与「免打扰」设置，助手首页使用相对时间渲染「下一条提醒」，全量文案同步去掉工程黑话并消除模板标题与周期的时间矛盾；保持无 `!hydrated` 输入禁用与后台停止轮询。
- **本地验证与范围说明（本地已验证，尚未部署到托管实例）**：已合入 `origin/main`（`01bb109`）入口性能基线并完成复测：Go 侧通过 `go mod verify`、`go vet ./...`、`go test -race ./...` 与 `CGO_ENABLED=0 go build ./cmd/deermate`（无缓存 `go test -race -count=1 ./internal/controlplane -run 'TestTrigger|TestInbox|TestCron|TestNotification'` 于同 Go 源码 `61bae71` 耗时 `7.619s` 通过）；Python 侧通过 `ruff check` 与 `pytest`（`117 passed`，含 `test_production_release.py`）；门禁通过 `sync_design_tokens.py --check`、`design_gate.py`（`106` UI 文件，手写 CSS `1025/1100`）、`product_docs.py --write / --base origin/main`；前端通过受影响文件 ESLint（`0` 错 `0` 警）、全量 `tsc --noEmit`（`0` 错）、Rstest `12` 文件 `63 passed`、Next.js 16.4.6 受管路径 `--webpack` 生产构建（`--debug-build-paths "src/app/**,!src/app/blog/**,!src/app/[lang]/docs/**"` 覆盖 `43` 静态/SSG 路由与 `ƒ Proxy`，因本机 `runc` 占用导致内存余量受限跳过未改动的上游 Nextra MDX，全量 178 页已在 `61bae71` 构建通过且已在 `2baab52` CI 覆盖）、分片 [verify_frontend_contracts.cjs](../scripts/verify_frontend_contracts.cjs) `[390, 1440]` **`60/60`**（`0` 失败 / `0` 错误 / `0` 模型提交，覆盖 `lazy_reply` 与 `checkEntryScripts`）及 `61bae71` 实拍 `9` 张 v2 中文截图目视核验。针对 `2baab52` `DeerMate checks`（Run `49468063207`，11/13 通过）暴露的两处旧断言，进一步补齐 [test_ack_deploy.py](../tests/test_ack_deploy.py)（含 `DEERMATE_ACK_UPSTREAM`/`DEERMATE_HELM` 共 `24 passed`）与覆盖层页面单测 [scheduled-tasks-page.dom.test.tsx](../frontend/overlay/tests/unit/app/scheduled-tasks-page.dom.test.tsx)（`5 passed`，Rstest `13` 文件 `68 passed` + 定向 `tsc --noEmit` 0 错 + ESLint 0 错）。托管实例升级与真实模型长周期准时率尚待独立验收。

## 2026-12-16 · P2 切片 1：开放多 Agent 适配契约 v1、Codex 平移与 Go 确定性准入
- **审定规格与确认范围（[`p2-multi-agent-adapters-policy-review.md`](specs/p2-multi-agent-adapters-policy-review.md)）**：规格更新为 `Accepted`，确认全部 9 项架构决策与 3 项前端交互稿结论；本次完成切片 1（`AC-P2-01` ~ `AC-P2-03`），聚焦内部适配契约、兼容平移与 Go 控制面准入账本，暂不改动 `frontend/`。
- **Python Adapter Contract v1 与 Codex 兼容平移（[`adapters/base.py`](../src/deermate/adapters/base.py)、[`adapters/codex.py`](../src/deermate/adapters/codex.py)、[`adapters/registry.py`](../src/deermate/adapters/registry.py)、[`codex.py`](../src/deermate/codex.py)、[`worker.py`](../src/deermate/worker.py)、[`store.py`](../src/deermate/store.py)、[`api.py`](../src/deermate/api.py)）**：新增契约 v1 常量、Pydantic 清单/健康检查模型、`AgentAdapter` 协议与 `AdapterRegistry` 二进制探测；将 `CodexAdapter` 迁至 `deermate.adapters.codex` 并在 `deermate.codex` 保留同名同对象 re-export；`SubmitTask`/`Task`、`Store`、`Worker` 与各链路传输入口（`bridge.py`、`ssh.py`、`relay.py`、`mcp_server.py`、`chat_sessions.py`）支持可选 `adapter_id`（缺省时 `exclude_none=True` 保持既有提交指纹与 `GET /capabilities` 不变），新增 `GET /adapters` 并对未注册 `adapter_id` 返回 HTTP 422。
- **Agent 无关 Router 工具与兼容别名（[`deerflow_tools.py`](../src/deermate/deerflow_tools.py)、[`session_middleware.py`](../src/deermate/session_middleware.py)、[`tooling.py`](../src/deermate/tooling.py)、[`scripts/ack_deploy.py`](../scripts/ack_deploy.py)）**：按决策 5 新增 `continue_agent` 与 `dispatch_agent`（拦截 `assessor`、校验派发输入并用标准库 HS256 JWT 调用 Go 内部准入接口，缺配置或非可信来源即失败关闭），保留 `continue_codex` 作为 1 个发布周期过渡别名；`CodingSessionMiddleware` 按 `SUPPORTED_EXECUTORS` 校验执行器并同时拦截 `continue_agent`/`continue_codex`；`tooling.py` 提供 `worker_tools_config()` 与向后兼容的 `runtime_config(worker_enabled=False)`。
- **Go 控制面 Adapter 账本与确定性准入（[`agent_adapters.go`](../backend/internal/controlplane/agent_adapters.go)、[`store.go`](../backend/internal/controlplane/store.go)、[`server.go`](../backend/internal/controlplane/server.go)、[`agent_adapters_test.go`](../backend/internal/controlplane/agent_adapters_test.go)）**：新增 `deermate_agent_adapters` 与 `deermate_dispatch_decisions` SQLite 账本表、`ValidateAdapterManifest`、`ValidateAdapterHealth`、纯确定性 `AdmitAgentDispatch`（校验清单版本、未知能力、启用状态、工具面、健康度、`work_mode` 及写入权限）、`adapterWriteTx` 与受 `RestoreQuarantine` 保护的 5 个 HTTP/内部路由。
- **本地离线验证（工作区未提交未推送）**：Go `go mod verify`、`go vet ./...`、`go test -race ./...`（`controlplane 160.683s`，`observability cached`）及静态编译 `go build ./cmd/deermate` 通过；`ruff check` 通过；`.venv/bin/python -m pytest -q` 为 `627 passed, 14 skipped, 1 warning in 126.65s`（跳过项均为需外部 checkout 的选择性集成检查）；`.venv/bin/python -m build --wheel` 成功产出 `deermate-0.1.0a1-py3-none-any.whl`；`sync_design_tokens.py --check`、`design_gate.py`、`product_doc_diagrams.py` 与 `product_docs.py --base 519cf8e` 均通过。

## 2026-12-16 · P2 切片 2：Go 独立策略审校层（Policy Gate）与 GitHub 凭据代理
- **前置推送说明**：P2 切片 1 已于本轮提交并推送至 `origin/main`（`9439045`），本切片基于 `9439045` 推进 `AC-P2-06` ~ `AC-P2-09` 后端能力，仍不改动 `frontend/` 与 `backend/go.mod`。
- **Go 独立策略审校核心与收件箱联动（[`policy_gate.go`](../backend/internal/controlplane/policy_gate.go)、[`proactive_inbox.go`](../backend/internal/controlplane/proactive_inbox.go)、[`triggers.go`](../backend/internal/controlplane/triggers.go)、[`store.go`](../backend/internal/controlplane/store.go)、[`server.go`](../backend/internal/controlplane/server.go)）**：新增 `deermate_policy_rules`、`deermate_policy_decisions`、`deermate_credential_leases`、`deermate_policy_settings` 4 张账本表；实现意图规范化 `CanonicalizeOutboundIntent` 与稳定 `operation_id`（`pol_...`）、纯确定性规则评估 `EvaluatePolicyRules`（硬拒绝 `vcs.push_default`/`vcs.merge`/`fs.write_outside_worktree`、拒绝默认分支、强制仓库白名单与 `deermate/` 分支前缀、只读适配器写操作一律拒绝、日次数上限、L0/L1/L2 及受限 L3）与「审校只收紧不放宽」组合器 `CombinePolicyVerdicts`；将 `DeliverInboxItem` 拆出事务内 `deliverInboxItemTx`，确保 `approval_request` 在安静时段与日上限满载时不折叠、不静默延期（仅附带 `quiet_mode_silent: true`）并在收件箱置顶展示；并在 `pumpTriggers` 增加待审批过期扫描及 `RestoreQuarantine` 冻结（仅放行租约撤销与凭据删除安全出口）。
- **GitHub 加密凭据与单次作用域代理（[`policy_proxy.go`](../backend/internal/controlplane/policy_proxy.go)）**：采用标准库 AES-256-GCM 与按 owner+JWTSecret 派生的密钥将 GitHub 写令牌加密存于 `0600` 独立文件（零明文入库、绝不回落至只读 `github-read-token`）；签发 10 分钟有效的单次作用域句柄 `dm_lease_...`（严格校验仓库、分支、仅草稿 PR、禁止 force-push，范围不匹配当即吊销租约）；通过单次原子领取状态实现并发幂等，`done` 强制依赖经清洗的上游回执，上游超时/异常仅落 `outcome_unknown` 且绝不自动重放，仅限人工 `resolve` 迁出。
- **Python 无工具审校插件与对抗验证（[`policy_review.py`](../src/deermate/policy_review.py)、[`tooling.py`](../src/deermate/tooling.py)、[`test_ack_deploy.py`](../tests/test_ack_deploy.py)、[`policy_gate_test.go`](../backend/internal/controlplane/policy_gate_test.go)、[`test_policy_review.py`](../tests/test_policy_review.py)）**：新增无工具新鲜上下文审校插件 `deermate.policy`（对外部 `<untrusted_reference>` 隔离且拒绝/脱敏凭据模式）与内部意图客户端，接入 `runtime_config()` 插件列表；Go 与 Python 对抗单测全覆盖恶意 Issue 注入、只读执行器越权、审校放宽拦截、并发审批幂等、代理作用域防逃逸、`outcome_unknown`、零凭据泄露及 `RestoreQuarantine` 冻结。
- **本地离线验证（工作区未提交未推送）**：Go `go mod verify`、`go vet ./...`、`go test -race ./...`（`controlplane 196.567s`，`observability cached`）及静态编译 `go build ./cmd/deermate` 通过；`ruff check` 通过；`.venv/bin/python -m pytest -q` 为 `631 passed, 14 skipped, 1 warning in 131.71s`；`.venv/bin/python -m build --wheel` 构建 `deermate-0.1.0a1-py3-none-any.whl`；`sync_design_tokens.py --check`、`design_gate.py`（106 UI 文件）、`product_doc_diagrams.py` 与 `product_docs.py --base 943904571b0dd651d37731c6a155f73bdb82c9ab` 均通过。

## 2026-12-17 · P2 切片 3：审批工作台、按设备执行 Agent 与对外规则受管前端
- **前置推送说明**：P2 切片 2 已提交并推送至 `origin/main`（`e8df188b482857a9dc5a70ff531024da078864e3`）；本切片在此基线上完成 `AC-P2-07`、`AC-P2-10` 与触发器 `L2` 准备模式，并严格落地全部三项前端交互评审结论（执行 Agent 按设备分页签、对话切换只在输入框「执行方」菜单、命令权限卡保持三选项且不提供永久放行）。
- **后端 L2 与只读元数据补全（[`triggers.go`](../backend/internal/controlplane/triggers.go)、[`policy_gate.go`](../backend/internal/controlplane/policy_gate.go)、[`agent_adapters.go`](../backend/internal/controlplane/agent_adapters.go)、[`triggers.py`](../src/deermate/triggers.py)）**：允许创建与更新 `L2` 定时触发器并继续以 `422` 拒绝 `L3`；在触发执行负载及收件箱证据补充 `autonomy_level` 与 `draft_ready_for_approval` 标记；`GET /api/agent-adapters` 与 `GET /api/me/policy/settings` 增加 `quarantined` 字段，`GET /api/me/policy/decisions` 支持 `work_id` 过滤。新增 `TestTriggersP2AutonomyLevelL2`、`TestPolicyGateWorkFilterAndQuarantinedMetadata` 与 `test_manage_trigger_in_store_supports_l2_and_blocks_l3`。
- **受管前端模式、页面与受控集成（[`agents/model.ts`](../frontend/overlay/src/components/deermate/agents/model.ts)、[`policy/model.ts`](../frontend/overlay/src/components/deermate/policy/model.ts)、[`approval-card.tsx`](../frontend/overlay/src/components/deermate/patterns/approval-card.tsx)、[`agent-surfaces.tsx`](../frontend/overlay/src/components/deermate/patterns/agent-surfaces.tsx)、[`policy-surfaces.tsx`](../frontend/overlay/src/components/deermate/patterns/policy-surfaces.tsx)、[`chat-agent-surfaces.tsx`](../frontend/overlay/src/components/deermate/patterns/chat-agent-surfaces.tsx)、[`inbox-surfaces.tsx`](../frontend/overlay/src/components/deermate/patterns/inbox-surfaces.tsx)、[`settings-dialog.tsx`](../frontend/overlay/src/components/workspace/settings/settings-dialog.tsx)、[`workspace-settings-deep-link.tsx`](../frontend/overlay/src/components/workspace/workspace-settings-deep-link.tsx)、[`chat-agent-bridge.tsx`](../frontend/overlay/src/components/deermate/chat-agent-bridge.tsx)、[`task-detail.tsx`](../frontend/overlay/src/components/deermate/task-detail.tsx)、[`patches.json`](../frontend/patches.json)）**：新增共享 `patterns/*` 与管理员受控业务页；手写 CSS 保持 `1025/1100` 行（净增 `0` 行），全部文案收口至 [`copy.ts`](../frontend/overlay/src/components/deermate/i18n/copy.ts)，`pickDefaultAdapter` 优先返回当前就绪可派单执行方；工作台设置以动态懒加载方式注册 `agents` 与 `policy` 两页签且 UI 从不暴露 `L3`；恢复隔离期内仅保持 GitHub 凭据「立即吊销并清除」可用。同步更新 [`orchestration.md`](product/technical/orchestration.md)、[`changelog.md`](product/changelog.md) 与 `product-docs.generated.json`。
- **本地验证与范围说明（本地工作区尚未提交推送，尚未部署）**：Go `go mod verify / vet / test -race ./...`（`controlplane 185.392s`，`observability cached`；修剪两处测试末尾空行后复跑 `-race -run 'TestTriggers|TestPolicyGate'` `16.112s`）及 `CGO_ENABLED=0 go build ./cmd/deermate` 通过；`ruff check` 与定向 `pytest`（`128 passed, 2 skipped`）+ wheel 构建通过；ESLint `--max-warnings=0` 0 错 0 警、`tsc --noEmit` 0 错、Rstest 14 文件 **`72 passed`**（含 [`agents-policy-model.test.ts`](../frontend/overlay/tests/unit/deermate/agents-policy-model.test.ts) 与 [`p2-surfaces.dom.test.tsx`](../frontend/overlay/tests/unit/deermate/p2-surfaces.dom.test.tsx)）；Next.js 16.4.6 受管路径 `--webpack` 生产构建（`43` 静态/SSG + `ƒ Proxy`）、[`verify_frontend_contracts.cjs`](../scripts/verify_frontend_contracts.cjs) **`144`** 项（5 宽×2 主题 + `checkEntryScripts`）及合成实时 Go 后端浏览器检查（`settings=agents` / `settings=policy` / 仅 `L0`–`L2` / `L2` 定时 / `executor` 切换 / 收件箱实时待批+Diff 弹窗+拒绝）全部通过。真实远端 Claude Code / Gemini CLI / Qoder CLI 实机进程集成留待切片 4 验证。

## 2026-12-17 · P2 切片 4：Claude Code 官方流式适配、只读调研沙箱与租约到期提醒
- **前置推送说明**：按用户指示已提交并将 P2 切片 3 推送至 `origin/main`（`67834c72d5c1e466d78c165c3cc6369211a25757`）；本切片在此基线上完成 P2 规格 `AC-P2-04`、`AC-P2-05` 与 24 小时授权到期提醒（`claude-code`、`research`、设备能力上报与 `lease_expiring` 收件箱提醒），未修改 `frontend/` 与 `backend/go.mod`。
- **Claude Code 原生官方流式适配器（[`claude_code.py`](../src/deermate/adapters/claude_code.py)、[`config.py`](../src/deermate/config.py)）**：落实 P2 决策 8，直接对接官方 `claude -p --verbose --output-format stream-json --input-format stream-json --permission-prompt-tool stdio` NDJSON 双向控制协议（不经社区 ACP 桥）；在 `Settings.claude_command` 校验、`AdapterRegistry.probe_one`（返 `status="error"`）与 `ClaudeCodeAdapter.start()` 三个层级硬拒绝 `--dangerously-skip-permissions`、`--allow-dangerously-skip-permissions`、`--yolo` 与 `bypassPermissions`；非可写项目自动附加 `--permission-mode plan` 并在 `control_request` 拦截并记录 `policy.denied`；可写项目限制文件编辑不越出 task worktree，对 `Bash` 实施任务级精确命令白名单（`allow_session` / `allow_once` / `deny`）与 `AskUserQuestion` 交互恢复，`session_id` / `turn_id` 与 `--resume` 沿用统一会话连续性模型，并内置隔离进程组的独立测试执行器与 `64KB` 输出截断。保持 `Settings.policy()` 对默认 `["claude"]` 兼容，避免破坏既有未升级历史任务指纹。
- **零子进程只读调研适配器与 Worker `write_scope="none"` 隔离（[`research.py`](../src/deermate/adapters/research.py)、[`worker.py`](../src/deermate/worker.py)、[`registry.py`](../src/deermate/adapters/registry.py)、[`adapters/__init__.py`](../src/deermate/adapters/__init__.py)）**：落实 `AC-P2-05`，`ResearchAdapter` 全文件零 `subprocess`/`pty`/`create_subprocess_*` 导入与调用；通过 `dir_fd` + `O_NOFOLLOW` 逐层打开常规文件并拒绝路径穿越、符号链接、`.git` 与 `.env`/密钥文件；内置零 `deerflow` 强依赖的自包含公共 HTTP(S) 防 SSRF 校验（拦截 `localhost`/私网/回环/元数据/内网解析及重定向每跳复查）并将外源网页包入 `<untrusted_reference>` 隔离标签；直接调用 `validate()` 恒抛 `PermissionError`；`Worker._execute_traced` 对 `write_scope == "none"` 跳过 `git worktree` 创建、diff 收集与测试执行，标定 `validation_status="not_applicable"` 且在无 `policy_denied` 时正常结案为 `completed`。
- **设备能力同步与 Go 24 小时到期提醒（[`device_connector.py`](../src/deermate/device_connector.py)、[`chat_sessions.py`](../src/deermate/chat_sessions.py)、[`authorizations.go`](../backend/internal/controlplane/authorizations.go)、[`triggers.go`](../backend/internal/controlplane/triggers.go)）**：设备连接器在 Worker 可达时读取 `/adapters` 并按 Go 清单模型映射主动推送至 `POST /api/agent-devices/adapters`；Go 控制面 `pumpTriggers` 每次周期扫描同步调用 `notifyExpiringAgentGrants`，为进入 `<= 24h` 窗口的激活授权向收件箱推送按 `(grant_id, expires_at)` 去重的 `lease_expiring` 续期提醒（支持续期后新窗口再次提醒，恢复隔离期内自动跳过）。同步更新 [`changelog.md`](product/changelog.md)、[`orchestration.md`](product/technical/orchestration.md) 与 `product-docs.generated.json`。
- **本地离线串行全量验证（工作区未提交未推送，尚未部署）**：Go `go mod verify`、`go vet ./...`、`go test -race ./...`（`controlplane 199.018s`、`observability (cached)`，含 [`agent_adapters_test.go`](../backend/internal/controlplane/agent_adapters_test.go) `TestAgentGrantLeaseExpiringInboxReminder` 与 `TestAgentAdaptersSlice4ReportAndResearchDispatch`）及 `CGO_ENABLED=0 go build ./cmd/deermate` 全部通过；`ruff check` 0 错误；全量 `.venv/bin/python -m pytest -q` 为 **`645 passed, 14 skipped`**（`135.41s`，含 [`fake_claude.py`](../tests/fake_claude.py) 与 [`test_claude_and_research.py`](../tests/test_claude_and_research.py)）；`.venv/bin/python -m build --wheel` 成功产出 `deermate-0.1.0a1-py3-none-any.whl`；`sync_design_tokens.py --check`、`design_gate.py`、`product_docs.py --base 67834c72d5c1e466d78c165c3cc6369211a25757`、`product_doc_diagrams.py` 与 `git diff --check` 全部通过。真实物理机器的在线 Claude Code 及通用 ACP（Gemini CLI / Qoder CLI）适配器留待 P2 切片 5 接续。

## 2026-12-21 · P2 切片 5：通用 ACP 适配器、Gemini CLI / Qoder CLI 与 SPEC 登记
- **前置推送说明**：按用户指示已提交并将 P2 切片 4 推送至 `origin/main`（`2d5eea032103d955942fdff1cc9b2e79c12e1b8d`）；本切片完成 P2 规格最后一个实施切片（`AC-P2-04` 离线协议层、`AC-P2-11` 与 `SPEC.md` 登记），未修改 `frontend/` 与 `backend/go.mod`。
- **通用 ACP 客户端与双执行器配置（[`acp.py`](../src/deermate/adapters/acp.py)、[`gemini.yaml`](../src/deermate/adapters/profiles/gemini.yaml)、[`qoder.yaml`](../src/deermate/adapters/profiles/qoder.yaml)、[`config.py`](../src/deermate/config.py)、[`registry.py`](../src/deermate/adapters/registry.py)、[`adapters/__init__.py`](../src/deermate/adapters/__init__.py)）**：实现 JSON-RPC 2.0 stdio 协议客户端（`initialize -> session/new | session/load -> session/prompt`、`session/update` 流式聚合、`session/cancel` 与严格 `stopReason` 回执确认，EOF 前绝不伪造完成或取消），内置零强依赖 YAML 子集回退解析（在装有 PyYAML 时自动优先 `yaml.safe_load`）；`config.py` 新增 `gemini_command` / `qoder_command` 与 `find_forbidden_acp_flag`（条件写入 `Settings.policy()` 保持历史指纹兼容），并在配置校验、健康检查、启动前与运行期 `modes.currentModeId` / `current_mode_update` 四层拒绝 bypass/yolo 标记与模式；文件代理 `fs/read_text_file` 与 `fs/write_text_file` 严格限制在任务 worktree 内、拦截符号链接逃逸与 `.git` 读写、拒绝只读项目写入并禁用 `terminal/*`；`check_acp_login` 仅检查环境变量与凭据路径存在性不读明文，`sanitize_acp_env` 仅保留当前 profile 自身声明的登录环境变量；`allow_session` 仅做任务内精确命令缓存，始终向对端回传 `allow_once` 绝不写永久授权。
- **SPEC 登记与文档更新（[`SPEC.md`](SPEC.md)、[`p2-multi-agent-adapters-policy-review.md`](specs/p2-multi-agent-adapters-policy-review.md)、[`roadmap.md`](roadmap.md)、[`changelog.md`](product/changelog.md)、[`orchestration.md`](product/technical/orchestration.md)）**：正式登记 `FR-P2-01` ~ `FR-P2-10` 与 `AC-P2-01` ~ `AC-P2-11`（不改动既有 `FR-001`–`FR-034` 编号），`roadmap.md` M3 实机/部署复选框保持诚实未勾选并补充离线进度说明，重新生成 `product-docs.generated.json`。
- **本地离线串行全量验证（工作区未提交未推送，尚未部署）**：Go `go mod verify`、`go vet ./...`、`go test -race ./...`（`controlplane 188.904s`、`observability (cached)`，含 [`agent_adapters_test.go`](../backend/internal/controlplane/agent_adapters_test.go) `TestAgentAdaptersSlice5AllFiveAdaptersReportAndDispatch`）及 `CGO_ENABLED=0 go build ./cmd/deermate` 全部通过；`ruff check` 0 错误；全量 `.venv/bin/python -m pytest -q` 为 **`660 passed, 14 skipped, 1 warning in 143.75s`**（含 [`fake_acp.py`](../tests/fake_acp.py)、[`test_acp_adapters.py`](../tests/test_acp_adapters.py) 与更新后的 [`test_adapters.py`](../tests/test_adapters.py)）；`.venv/bin/python -m build --wheel` 成功构建并确认 `deermate/adapters/profiles/gemini.yaml` 与 `qoder.yaml` 已打包入 wheel；最终设计与文档门禁见本次回复核验结果。真实物理设备上的在线 Claude Code / Gemini CLI / Qoder CLI 实跑收据与云端发布留待单独授权验收。

## 2026-12-22 · P2 线上部署与 Gemini CLI (`gemini --acp`) 实跑验收及协议互通修复
- **CI 修复与生产部署（`f323f93`、`a628c24`）**：P2 切片 5（`f323f93`）合入 `main` 后，修复 macOS `errno.ELOOP`（`research.py`）与 `lazy-panels.test.ts` 动态导入计数（`9 -> 11`），提交 `a628c245cc7a79ce37db0023f5906db6dace56cc` 使 `DeerMate checks`（[`50764377382`](https://github.com/mzydmer/deermate/actions/runs/50764377382)）**13/13** 全绿；随后触发 [`ghcr-images.yml` run `50766294187`](https://github.com/mzydmer/deermate/actions/runs/50766294187) 创建 GitHub Deployment `8722263804`，于 `2026-12-21T09:23:48Z` 完成 `https://47.79.234.242` 切换并通过 readiness、account setup、login、workspace 与 JS 公网探测。
- **真实 `@google/gemini-cli` `0.74.1`（`gemini --acp`）实跑发现的 4 项真实互通问题与修复**：
  1. **新环境 `session/load` 鉴权要求**：在全新隔离 `HOME` 下 `session/new` 默认 `AuthType.USE_GEMINI`，但 `session/load` 严格要求 `selectedType` 非空，否则报错 `ACP session/load failed: Authentication required`。已在 [`gemini.yaml`](../src/deermate/adapters/profiles/gemini.yaml) 新增 `env_auth_methods`（`GEMINI_API_KEY: gemini-api-key`、`GOOGLE_API_KEY: vertex-ai`），并在 [`ACPLoginCheck`](../src/deermate/adapters/acp.py) 与 [`ACPAdapter.start`](../src/deermate/adapters/acp.py) 中按对端 `authMethods` 公告调用无密文载荷 `authenticate` RPC。
  2. **`session/load` 历史回放污染摘要**：真实 `gemini --acp` 在返回 `session/load` 结果前通过 `streamHistory` 推送历史 `agent_message_chunk`。已新增 `_drain_pre_prompt_events()`，在 `session.ready` 与 `session/prompt` 之前排空预发送通知（仍保留 `_deermate_eof` 并对 `current_mode_update` 强制模式门禁）。
  3. **上游 503 重试静默不可见**：默认 `auto` 模型实测遇到 Google `503 UNAVAILABLE` 重试循环（`[Retry 1/10]...`）并以 `agent_thought_chunk` 输出；已支持记录有界 `notice` 与 `[Retry ...]` 前缀的 `retry_notice` 事件（不存储普通思考流）。
  4. **版本探测超时余量不足**：Node.js CLI `gemini --version` 实测耗时 `4.07s`–`4.87s`，贴近原 `5s` 超时；已在 [`registry.py`](../src/deermate/adapters/registry.py) 引入 `PROBE_TIMEOUT_SECONDS = 15`。
- **端到端实跑收据与离线回归**：在全新隔离 `HOME` 下使用真实 `gemini --acp -m gemini-3-flash-preview`（`0.74.1`，经作用域内已有可用 `GEMINI_API_KEY` 注入）通过 [实跑收据](verification/gemini-acp-live-2026-12-22.json)：Task 1（`7.654s`）完成 `edit` 权限 `allow_once` 审批、`answer.py` 单行修复、基仓库隔离与 `unittest` 校验通过（`Ran 1 test in 0.000s OK`）；Task 2（`5.434s`）通过真实 `session/load` 保留同一 `session_id`（`403ec959-8696-4c1a-b0ff-4dbbc4a17f8b`）并准确返回 `a + b`、无历史回放污染。同步在 [`fake_acp.py`](../tests/fake_acp.py) 与 [`test_acp_adapters.py`](../tests/test_acp_adapters.py) 增加 `--require-auth-for-load`、`EMIT_RETRY_NOTICE` 及超时常量回归（聚焦离线 `40 passed in 15.43s`）；本地改动尚未提交推送或重部署，`qoder-cli`、`claude-code` 实跑及跨公网 `deermate-device` 配对仍待后续独立验收。

## 2026-12-23 · Deployment 8778962580 生产上线与单机发布旧镜像清理
- **`a89fef0` 主干 CI 与首次部署超时记录**：上述 `gemini --acp` 互通修复与收据以 `a89fef06b6d603e59957996c0dd95079ceeeeec7` 推送至 `main`，`DeerMate checks`（[`51008231334`](https://github.com/mzydmer/deermate/actions/runs/51008231334)）经 macOS runner 容量重跑后 **13/13** 通过。首轮发布 [`51012607376`](https://github.com/mzydmer/deermate/actions/runs/51012607376)（Deployment `8752582418`）因 `47.79.234.242` 50 GiB 系统盘已占 `43.49 GiB`，触发 `production_host.py` 拉取前空间预检保护并于 4 小时后超时（零停机，保留原失败记录）。
- **清理后重跑上线（Deployment `8778962580`）**：运维人工执行无用镜像与构建缓存清理后，重跑 [`ghcr-images.yml` `51230838996`](https://github.com/mzydmer/deermate/actions/runs/51230838996)（Deployment `8778962580`）于 `2026-12-23T03:01:27Z` 标记 `success`，切换 `https://47.79.234.242`；公网 `/health/ready` 实测返回 `HTTP/2 200`（`x-deermate-backend: go`、`x-deermate-deployment: 8778962580/a89fef06b6d603e59957996c0dd95079ceeeeec7`），readiness、account setup、login、workspace 与 JS 探测通过。
- **切换后旧镜像清理（提交 `03440bb`）**：在 [`production_host.py`](../scripts/production_host.py) 新增 [`cleanup_old_images`](../scripts/production_host.py) 并在 `edge` 启动、健康核验与 `production-ci-pending` 清理完成后执行，仅逐个以不带 `--force` 的 `docker image rm` 删除受管 `deermate-{gateway,control,frontend,nginx}` 仓库中未再被活跃镜像 ID 引用的旧镜像，保留上一版回滚数据卷、`releases/ci-*/previous`、`edge`/Caddy 及无关镜像；清理失败仅告警不回滚。同步补充 [`test_production_release.py`](../tests/test_production_release.py) 离线单测、[`single-host.md`](single-host.md) 与 [变更记录](change-notes/production-host-image-cleanup-2026-12-23.md)；离线验证 `ruff` 0 错、`pytest` `93 passed in 5.50s`、`product_docs.py --base a89fef06b6d603e59957996c0dd95079ceeeeec7` 与 `git diff --check` 通过。新清理逻辑尚未推送，也需在 `47.79.234.242` 重装 `/opt/deermate/production-ci/` 副本后才会生效。

## 2026-12-24 · 主机清理脚本安装确认与「交给 Mate + 事项」切片 1–4 本地落地
- **主机清理脚本安装确认（2026-12-23）**：`411e761` 中的 [`production_host.py`](../scripts/production_host.py)（SHA-256 `9401457c9142e58c38177349d9839c39b8a9346f3d7bdedf5c5addf392ba35ab`）与 [`production_release.py`](../scripts/production_release.py)（SHA-256 `e9f1802e38b68df32c4fea9bf5c24c4873d03f27508093adf7866d65a66ddbf9`）已通过 `py_compile` 与 SHA-256 校验，以 `0600` 安装至 `47.79.234.242:/opt/deermate/production-ci/`（`def cleanup_old_images` 已确认存在，旧版已备份）；同步修正 `STATUS.md` 中的过时待重装说明。
- **Mate 切片 1（`1a1320b`）**：新增 Go 交办单/步骤/决策/幂等表（`deermate_delegation_{items,steps,decisions,ops}`），实现零模型确定性 `BuildDefaultBrief`、<=3 题追问默认校验、`DeriveItemState` 五态收敛、`StepExecutorVisible` 5 规则、临时对话禁止创建、`confirm` Go `AdmitAgentDispatch` 准入与幂等、单次停止及失败恢复。
- **Mate 切片 2（`0c898cd`）**：新增单一 `GET /api/me/attention-queue` 聚合 6 类待处理项与 `workspace_snapshot.go` 增量 `attention_summary`；前端落地 Mate 实时看板首页（`需要你 / 进行中 / 已交付`）、左右分栏可编辑交办单、右侧抽屉（`事项 / 查看过程`、单次停止无重发、核对原结果弹窗）、`⌘K` 命令面板与快捷键说明（批准外发不设单键快捷键，点击后 5 秒撤销窗口才发请求）、铃铛/标题 `(n) DeerMate` 联动与 `/workspace/work` 事项列表。
- **Mate 切片 3（`fa37237`）**：新增 [`delegation_runtime.go`](../backend/internal/controlplane/delegation_runtime.go)（纯函数 `EvaluateDefaultContinue`、`ProcessDelegationTimeouts` 免打扰暂停与结束后从头重新计时、`ApplyDeliverableTrustRules` 强制外部来源 `untrusted_reference=true` 与独立验证证明、`RunDelegationQueue` 隔离检查并接入 `main.go`），补充 `choose`/改选快照/`hold`/`deadline`/`adopt`/`unadopt`/`revise` 路由、`confirm-stop` 取消待决策项与结束项移出队列过滤，并新增 [`mate-deliverable-surfaces.tsx`](../frontend/overlay/src/components/deermate/patterns/mate-deliverable-surfaces.tsx) 接入首页与事项页。
- **Mate 切片 4（导航改名 + 文档同步 + 全量验证）**：重排主导航为「首页 / 事项 / 对话 / 提醒 / 关于你」（保留原路由路径，将 `/workspace/agents` 移出默认侧栏，设置中改为「执行环境」），同步 [`p3-mate-delegation-items.md`](specs/p3-mate-delegation-items.md)、[`SPEC.md`](SPEC.md)（`FR-DL-01`–`12`、`AC-DL-01`–`14`）、[`guide/*.md`](product/guide/overview.md)、[`changelog.md`](product/changelog.md)、[`catalog.json`](product/catalog.json) 与生成产物。修复合成测试发现的 `MateWorkItemsSection` `390px` 溢出（补 `grid-cols-1` + `min-w-0`）与误置 `backend/.deermate/ui-verify/control` 的旧二进制问题后，本地通过：Go `mod verify / vet / test -race ./...`（`controlplane 238.132s`）+ `CGO_ENABLED=0 go build`、`product_docs.py --write / --base 411e761`、`product_doc_diagrams.py`（7 图）、`sync_design_tokens.py --check` / `design_gate.py`（123 UI 文件，CSS `1025/1100`）、`pytest`（`82 passed in 15.15s`）、ESLint 0 错 0 警、`tsc --noEmit` 0 错、Rstest 全量 `350` 文件 `3591 passed`（溢出修复后 `mate-surfaces.dom.test.tsx` `7 passed`）、Next 16.4.6 受管路径 `--webpack` 构建（`43/43` 静态页 + `ƒ Proxy`）、**144/144** 五宽双主题合成浏览器合同（0 失败 / 0 错误 / 0 模型提交）及 5 张实拍截图目视复核。均仅在本地 `main` 提交，**未推送、未跑远端 CI、未部署、未执行真实模型多步实跑**。
