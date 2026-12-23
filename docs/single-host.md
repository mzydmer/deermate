# 最低成本单机部署

个人试运行可把同一套 Go 主服务、Python DeerFlow、前端、nginx 放到一台 Linux 服务器，用 Docker Compose 启动。原生 Codex 仍在家中机器上，云端先不注册 Worker。无需 ACK、NAT 网关、负载均衡、ACR 或托管数据库；复用服务器套餐自带的系统盘和网络。既有 [ACK 包](ack-deployment.md)仍可选。

本轮基础页面/API 已验收规格：**2 vCPU / 2 GiB 内存 / 40 GiB 系统盘，amd64 Ubuntu 24.04**。预编译镜像在本地构建后搬运；小服务器只运行容器，不编译 Next.js。四个常驻容器上限合计 1472 MiB；实际轻量云主机已完成基础验收，内核可见总内存 1613 MiB；这不代表模型负载已验收。单人、低并发起步，完整 Agent 工作量需另测。磁盘应保留升级和 SQLite/WAL/附件空间，不把 40 GiB 都分配给数据。

## 在构建机准备

先具备本仓库 deploy 依赖、Docker、Helm 3.18+（3.x）与固定上游 checkout。可以复用与当前源码一致的已有四镜像，或用现有 `scripts/ack_deploy.py build` 构建它们；`deermate-tools` 只在构建流程中使用，单机运行不需要它。

已运行本地 profile 时：

```bash
python scripts/single_host.py \
  --images-config .deermate/local-docker/images.yaml \
  --output .deermate/single-host/bundle
```

`--images-config` 只用于选镜像，Helm 上游统一读取 [deploy/deerflow.lock](../deploy/deerflow.lock)，并在 `bundle.json` 的 `upstream_pin` 保存已验证的 HEAD；原来的模型/Worker 凭据和运行数据不会复制。生成空模型/MCP 配置、新的内部密钥和可搬运的 Compose 包；已有输出目录会拒绝覆盖。可用 `--project`、`--port` 指定隔离实例，默认 `deermate-single` / `2027`，与现有本地 2026 入口分开。版本升级与回退见[版本锁规范](deerflow-version.md)。

镜像必须与服务器架构一致；当前最低成本候选是 amd64。将 bundle.json 中列出的四个镜像用 `docker save --output images.tar IMAGE1 IMAGE2 IMAGE3 IMAGE4` 导出，传到服务器后 `docker load --input images.tar`。可压缩后传输、再解压导入；准备足够临时磁盘空间。通过已核对主机身份的 SSH/SCP 搬运，不关闭主机公钥校验。传输的是镜像和新生成的应用配置，**不要打包整个 `.deermate`、`.codex`、用户 SSH 目录或原运行数据库**。

## 使用 GHCR 预构建镜像（可选）

若希望在云主机免去现场编译 Docker 镜像，[.github/workflows/ghcr-images.yml](../.github/workflows/ghcr-images.yml) 在 `main` 分支推进、`v*` 标签或手动触发时，会先用 `ack_deploy.py build` 构建四枚 Linux/amd64 运行时镜像（`deermate-control`、`deermate-gateway`、`deermate-frontend`、`deermate-nginx`）并跑通 `verify_release_workspace.py` 无状态启动冒烟，通过后才会推送到 `ghcr.io/<owner>/deermate-*`（附不可变 `sha-<12hex>` 与 `main` 或发布标签）。

在目标服务器准备好运行配置与按需拉取镜像（保留 `compose.yaml` 中 `pull_policy: never` 不变）：

```bash
python scripts/ack_deploy.py init --registry ghcr.io/mzydmer --context no-cluster --tag main
python scripts/single_host.py --images-config .deermate/ack/config.yaml --output .deermate/single-host --port 2027
python scripts/ghcr_images.py pull --bundle .deermate/single-host
./.deermate/single-host/start.sh
```

个人账号首次发布到 GHCR 的包默认状态为 **Private**；如需任意无凭据主机直接 `docker pull` / `ghcr_images.py pull`，需仓库管理员在 GitHub Packages 页面将四个包改为 Public，在此之前目标机需先执行 `docker login ghcr.io`。

## 在服务器启动

云资源购买、服务条款、SSH 访问设置在准备包之外完成。在 Ubuntu 24.04 上没有 Docker 时，可从系统软件源安装 `docker.io` 与 `docker-compose-v2`；确认 Docker daemon 和 Compose 插件可用。按服务器实际权限执行，勿直接给公共用户 Docker 管理权限。

将生成的 bundle 放入仅部署管理员可读的目录，保留 `.env`、`*.env` 的 0600 权限。加载四个镜像后进入该目录：

```bash
./start.sh
```

脚本通过 Docker API 将允许的静态配置复制到专用命名卷，然后启动服务。不挂载宿主目录或 Docker socket；常驻服务非 root、drop ALL、no-new-privileges，日志按大小轮转。init 只初始化卷权限及缺失的 MCP seed，不重置已有账户或扩展配置。Go 只收到自己的 JWT bridge secret。

初次从个人电脑访问，使用已建立的服务器 SSH 账户：

```bash
ssh -N -L 2027:127.0.0.1:2027 YOUR_SSH_TARGET
```

打开 `http://localhost:2027`，创建首个管理员，然后在模型设置页添加实际 endpoint/model/key。端口 2027 只绑定服务器 loopback；无需放行公网 Web 端口。浏览器本地 HTTP 经 SSH 加密传输到服务器，服务器管理员与应用仍可读应用数据；此配置不宣称端到端加密或多租户隔离。公网域名/TLS 属于单独配置，必须同时调整 Go Host/Origin allowlist，不能只开放端口。

同时使用原 localhost:2026 实例时，使用独立浏览器 profile 访问云端转发入口（本轮使用 Codex 内置浏览器，与原 Chrome 分开）：Cookie 不按端口隔离，两套 localhost 应用可能互相覆盖登录 Cookie。固定上游 nginx 会把 127.0.0.1 重定向到 localhost，因此换一种 loopback 写法也不能隔离登录 Cookie。账户和数据卷仍分别保存，不会因此合并。

## 运维与边界

```bash
docker compose ps
docker compose logs --tail=100 gateway control
docker compose stop
docker compose start
```

应用账户、SQLite、DeerMem/FTS5、checkpoints、运行时 journal 与 managed-model 密钥保存在 `home` 命名卷，保留该卷和 bundle 的内部密钥。升级先建立跨库/文件共同恢复点，不能在运行中只拷贝一个 db 文件，也不要用 `down --volumes` 日常升级。[冷备与空卷恢复](backup-restore.md)工具在维护停写后离卷保存，完整校验后恢复到新隔离实例；原卷保留。恢复冻结执行和自动队列，只允许必要的受限遗忘/撤权维护，完成原操作、来源、密钥及授权核对后才考虑开放。工具不定时自动备份、不自动更新镜像或连接家中 Worker。

模型调用单独计费。首次购买活动/优惠券不等于同价续费；确认首年价格、续费价格、券是否可分次使用和自动续费状态。单机停机或容器停止未必停止套餐计费。真实云主机、网络、磁盘余量、模型调用与家庭链路需在目标服务器分别验收；[当前状态](STATUS.md)记录实际证据范围。

## 实际云端验收 · 2026-10-27

北京轻量 2 核/2 GiB/40 GiB、Ubuntu 24.04，Docker 29.1.3 / Compose 2.40.3，四个固定镜像已加载并健康运行。18 项初始接口检查（含 40 次、并发上限 4 的只读请求）和 10 项受控整机重启后检查通过；浏览器实际登录工作台和 Go 管理页，原会话/owner 在重启后保留。请求后与重启后主机 available 约 695/831 MiB，磁盘剩余约 26.9 GiB，没有观察到 OOM。

此范围不含模型调用、家庭 Worker、完整自动路由或公网域名/TLS。初始模型/MCP 仍为空；新 owner、内部密钥和访问资料留在私人目录。临时 SSH 新登录权限为 24 小时；到期不自动终止已经认证的会话，结束访问时应关闭对应隧道。不要为了继续部署而直接延长权限或关闭主机身份校验。详见[验收收据](verification/single-host-cloud-2026-10-27.json)。

## 可选公网 IPv4 HTTPS

`scripts/single_host_https.py` 为另行批准的公网部署生成配置，默认单机包仍仅绑定 loopback。选择适合提供公网网站的地域；中国内地 IP 网站也有备案要求。公网方案和验收条件见[专项规格](specs/single-host-public-ip.md)。

先在新节点加载应用镜像、启动私有包，并迁移经过一致性备份的账号数据库与应用配置。确认 `/api/v1/auth/setup-status` 的 `needs_setup=false`，并验证恢复后的 owner 身份，之后再启动公网入口。不要将未经初始化的管理入口公开，也不要把本机 Codex/Worker/SSH 凭据放入迁移包。

在安装了项目部署依赖的受信机器上，对该目标的独立 bundle 执行：

```bash
python scripts/single_host_https.py --bundle /path/to/target-bundle --public-ip YOUR_PUBLIC_IPV4
```

脚本只更新文件，不创建云资源、不启动容器、不签发证书。它要求原 nginx 为 `127.0.0.1:2027`，保留 `compose.before-https.yaml`，拒绝重复覆盖，并在现有 `compose.yaml` 中加入 edge，确保后续 `start.sh` 仍使用相同配置。将更新后的 Compose 与 `edge/Caddyfile` 安装到目标 bundle；保留原 `.env`、内部密钥及运行数据。

目标机拉取固定官方 Caddy 镜像，确认云防火墙允许 TCP 80/443，然后在 bundle 目录执行：

```bash
docker pull caddy@sha256:5e5286cb37d44086d651a5363f05f43a692ce4d649d88fb1bd844579f45fa9e8
./start.sh
```

edge 使用 host 网络访问 loopback nginx，只增加 `NET_BIND_SERVICE` capability，根文件系统只读、内存限额 128 MiB，证书和 ACME 状态存放在独立命名卷。管理员 API 仅监听 `127.0.0.1:2019`；HTTP/3 未启用。配置精确 IP 的 `default_sni`，支持不发送 SNI 的 IP 客户端；错误 Host 在 edge 明确返回 421。四个应用容器的监听和权限保持原配置，Go 改用精确的 HTTPS Origin/Host 和 Secure Cookie。容器限额合计不是主机内存预留，须重新测量真实小主机的余量。

使用 Let's Encrypt `shortlived` IP 证书，Caddy 管理签发和自动续期；需接受 CA 订户协议并持续保留证书存储与公网验证端口。当前证书生命周期约 160 小时，首次签发成功不等于已观察到续期。用正常证书校验的外部浏览器和客户端验收 HTTPS、HTTP 跳转、登录和重启保留；不要忽略 TLS 错误。证书失效时应检查 edge 日志、时钟、存储和 80/443 连通性。

回退配置时，先用当前 Compose 停止 `edge`，再恢复 `compose.before-https.yaml` 并运行 `start.sh`，避免旧 edge 容器继续提供公网访问。另一台旧私有节点可保留回退；在新节点产生数据后，回切前还需做新的数据库一致性备份，不能直接用旧快照覆盖新工作。

## 从 GitHub Actions 发布到已初始化的单机实例

[Publish GHCR container images](../.github/workflows/ghcr-images.yml) 继续在 `main` 和版本标签构建、跑全栈冒烟并发布镜像。生产发布需在 Actions 中选择 `main`、保留 `publish` 并勾选 `deploy_production`。任务确认同一提交的 DeerMate checks 已成功，才在 GitHub 创建含四个 GHCR 摘要的生产请求。请求只包含公开发布元数据。

生产发布可在 `reuse_runtime_run` 填写主机当前版本的成功 GHCR 运行编号。只有当两次提交的差异全部属于 Go 控制服务、测试或指定发布维护文件时，CI 才从该运行的固定摘要复用 frontend 和 gateway 文件层。CI 记录基础摘要、校验文件层身份，并对最终四个镜像重新执行全栈冒烟。其他变更使用完整构建。

生产主机的定时任务通过出站 HTTPS 读取公开 GitHub API。在已由管理员管理的 `/opt/deermate` 单机包上，从已审阅的版本安装 [定时器](../deploy/single-host/deermate-production.timer)、[服务](../deploy/single-host/deermate-production.service) 及两个 Python 脚本。仓库需要是公开仓库，四个 GHCR 镜像也需要可匿名拉取。原仓库已配置现网 HTTPS 默认地址。其他仓库用 GitHub 仓库变量 `DEERMATE_PRODUCTION_ORIGIN` 指定自己的源地址，例如 `https://example.com`，地址末尾不加斜线。

```sh
sudo install -d -m 0700 /etc/deermate /opt/deermate/production-ci
sudo install -m 0600 scripts/production_host.py scripts/production_release.py /opt/deermate/production-ci/
sudo install -m 0644 deploy/single-host/deermate-production.{service,timer} /etc/systemd/system/
sudoedit /etc/deermate/production-ci.env
sudo systemctl daemon-reload
sudo systemctl enable --now deermate-production.timer
sudo systemctl start deermate-production.service
```

在 `production-ci.env` 设置 `DEERMATE_REPOSITORY=OWNER/REPO` 和 `DEERMATE_ORIGIN=https://example.com`。只在可信仓库启用该服务。GitHub 仅需作业内置凭据写入 Deployment，主机无需 GitHub PAT、阿里云 AK/SK 或外部 SSH。主机安装的是固定版本脚本。更新脚本需要重新执行管理员安装步骤。

**工作台登录跳转兼容性**

首次发布使用服务端登录跳转的版本前，先备份并更新主机上的 `production_release.py` 与 `production_host.py`。应核实两份文件来自同一已审阅的提交，且当前没有发布在执行。旧检查只接受 200，会在切换到新版时触发回滚。更新后，旧版工作台 200 仍可通过预检。新版仅接受 `/workspace` 到本站 `/login?next=%2Fworkspace` 的单次 307，探针还要验证目标页为 200 且脚本真实可用。外站、其他回跳地址、二次跳转、初始化页均不能通过。

主机串行处理最近请求，检查原运行对应 `main`、构建成功和镜像 revision。构建机记录镜像存储大小与解包层大小，两者取较大值。每个未缓存摘要拉取前，按该大小预留两倍空间用于下载和解包，并为同盘的数据副本和 800 MiB 运行余量留出空间。空间不足会在停写前退出。下载期间旧版继续服务。主机校验 Compose，并在停写前复核 GitHub 发布任务仍在运行、摘要与 main 未变且请求在 210 分钟内。Actions 提供四小时的公网验收窗口。校验通过后才停写，将旧数据卷复制到新卷并校验。旧配置和旧卷保留。新版在关闭公网入口期间验证容器、Go 就绪、管理员初始化状态、登录页、工作台和页面 JS。此阶段失败会恢复旧配置并重新启动旧版。重新开放后，Actions 从公网连续三次验证同一发布编号、页面及其引用的 JS，每次间隔 15 秒，再将 GitHub Deployment 标为成功。主机在开放 `edge`、通过健康核验并清理 `production-ci-pending` 后，会自动移除未再被使用的旧版 `deermate-{gateway,control,frontend,nginx}` 镜像（仅执行不带 `--force` 的 `docker image rm`，失败只打印告警不回滚已上线版本，不触碰当前运行镜像、`edge`/Caddy 或其他镜像），同时显式保留旧配置目录（`releases/ci-*/previous`）和上一版回滚数据卷（绝不执行 `docker volume prune` 或 `docker volume rm`），避免连续发版占满 50 GiB 系统盘。由于主机运行的是固定安装副本，更新此清理逻辑后需在目标主机重新执行 `sudo install -m 0600 scripts/production_host.py scripts/production_release.py /opt/deermate/production-ci/` 才会生效。

若公网复核失败，请从 `journalctl -u deermate-production.service` 与 Actions 日志确认失败阶段。开放公网后，先核对新卷中的写入再决定回退。若主机留有 `/opt/deermate/production-ci-pending`，按其中的旧配置目录检查当前容器、卷和上次运行情况，完成恢复后再清除记录。预检失败可在纠正原因后重新从 Actions 发起。现有部署包的 DeerFlow 上游版本变更时需要先审阅并更新运行配置。

### 准备静态 CDN 资源

在 Actions 的 **Prepare CDN static assets** 中填入目标版本已成功的主分支镜像发布运行 ID。任务从该运行的回执解析前端镜像摘要，并核对提交、架构与全栈冒烟结果。下载工作流产物中的压缩包即可获得 `public/_next/static/`、首页演示视频、封面和 `manifest.json`。清单记录每个对象的相对路径、大小与 SHA-256。部署到对象存储时以 `public/` 的内容作为对象根目录。保留仍在使用的旧版带哈希资源以支持回滚和已打开的页面。

此步骤只准备资源，运行时不需要阿里云凭据。启用流量还需要可控域名、DNS、HTTPS 和 OSS/CDN 配置。中国内地加速需要已备案域名。之后再为 Next.js 配置资源前缀、为公开媒体配置域名，并让发布探针校验该静态域名及视频 Range 响应，最后切换前端。
