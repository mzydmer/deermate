# 当前开发状态与 Agent 接续

最后核对：2026-12-07（用户时区）。维护入口见 [AGENTS](../AGENTS.md)、[任务路由](engineering/ROUTES.md)和[文档策略](DOCUMENTATION_POLICY.md)。历史详情保留在 [EVOLUTION](EVOLUTION.md)、原收据与[本次整理前的完整 STATUS](https://github.com/mzydmer/deermate/blob/aa9896968367ec192fb07f95813e073b3d7e716a/docs/STATUS.md)，不重新归属 producer 或删除失败样本。

## 当前基线与交付

| 范围 | 实际状态 | 可复核来源 |
| --- | --- | --- |
| 运行时代码 | main `aa9896968367ec192fb07f95813e073b3d7e716a`；Go 控制/认证/API，Python DeerFlow/Worker/MCP/SSH，受管 React overlay | [SPEC](SPEC.md)、[架构](architecture.md)、[唯一上游锁](../deploy/deerflow.lock) |
| #1–9 旧问题 | 已关闭；后续修复不重复合并旧 issues worktree | GitHub Issues/已合并 PR；详细范围见历史 STATUS |
| 记忆/授权写竞争 | writer intent 修复已合入 main；42 项实际 API 冷恢复与 Go race 有留存证据 | [修复说明](change-notes/memory-write-confirmation-2026-11-17.md)、[恢复收据](verification/memory-authorization-restore-2026-11-17.json) |
| 前端安全维护 | 受管 Next 16.4.6 与相应依赖已固定，DeerFlow SHA 不变 | [变更说明](change-notes/frontend-security-2026-11-17.md)、[版本规范](deerflow-version.md) |
| main 历史 CI | 同 SHA 13/13 成功；这是原运行结果，不表示本次又重跑 | [Actions 44230471271](https://github.com/mzydmer/deermate/actions/runs/44230471271) |
| 公开 Alpha | `v0.1.0-alpha.1` 已公开；Worker 0.1.0a1，原 source 为 `b9f20fb75162a51102ecc53b0f9cee20d2e30aee`；无公共 OCI 镜像 | [Release](https://github.com/mzydmer/deermate/releases/tag/v0.1.0-alpha.1)、[发行收据](verification/public-alpha-release-2026-11-17.json) |
| 托管实例 | 本轮升级尚未应用；当前本机 HTTPS/SSH 超时，控制台登录待恢复，原因未确认 | 下方恢复优先项；不把 main 或 Alpha 当作已部署 |
| 工程指南 #21 | 导航和首批核心注册表/选择器已实现并本地验证；剩余专项注册、跨job聚合、Action固定、hooks与guard尚未完成 | [Issue 21](https://github.com/mzydmer/deermate/issues/21)、[规格](specs/engineering-verification.md) |
| 交互提升 #22 | 新增开放问题，已读取验收要求；尚未实施 | [Issue 22](https://github.com/mzydmer/deermate/issues/22)、[design](../design.md) |
| 公开产品首页（/） | 极简科技风公开首页、V3-C 品牌徽标、30 秒概念片弹窗、工作流与五节点架构交互、双 CTA 尾屏、`/login` 与 `/docs` 回首页入口及浅深色 `theme-provider` 已在本地实现并完成离线单测与五宽双主题合成浏览器核验；尚未部署到托管实例 | [首页实现](../frontend/overlay/src/components/deermate/patterns/landing-page.tsx)、[主题覆盖](../frontend/overlay/src/components/theme-provider.tsx)、[design](../design.md) |
| GHCR 容器镜像 | `main` `b654d2aa9c65f0cb3658fdc0564b1f9b3049f8da` 运行 [47829121510](https://github.com/mzydmer/deermate/actions/runs/47829121510) 已通过全栈启动冒烟并成功推送 `deermate-{control,gateway,frontend,nginx}` 四枚镜像（标签 `sha-b654d2aa9c65` 与 `main`，匿名 manifest 读取均返回 HTTP 200）；当前后续本地 UI 提交尚未推送触发新一轮镜像 | [发布工作流](../.github/workflows/ghcr-images.yml)、[镜像工具](../scripts/ghcr_images.py)、[单机指南](single-host.md) |
| 控制台分屏与全站界面 | `/login` 与全双语 `/setup` 升级为桌面端 1:1 左右分栏（左栏纯净表单与两步首次部署指引、右栏柔和品牌网格与 DeerMate 三节点几何矢量架构拓扑图，窄屏折叠为单栏），「保持登录」与设置弹窗文案统一为 DeerMate；工作台侧栏/顶栏、助手聚焦卡、我的工作、关于你、产品文档顶栏及 Go 内嵌管理/授权页（`/admin`、`/admin/agents`）统一对齐 V3-C 品牌标识、面包屑与卡片层级；本地构建、单测及五宽双主题 143 项浏览器合同已全部通过，未部署到托管实例 | [认证外壳](../frontend/overlay/src/components/deermate/auth-frame.tsx)、[拓扑展板](../frontend/overlay/src/components/deermate/patterns/auth-showcase.tsx)、[顶栏外壳](../frontend/overlay/src/components/deermate/patterns/shell.tsx)、[Go 管理页](../backend/internal/controlplane/admin.html) |

## 优先恢复与升级

现有托管实例在上次依赖预热期间开始出现 SSH banner 与 HTTPS 超时；当时未切换应用镜像或配置。控制台命令恢复失败，正常重启触发单独身份验证，是否执行成功尚无确认。不能把内存压力、网络或实例状态猜测写成根因。

2026-11-30 再次从本机检查仍超时；本机全局代理/TUN 下阿里云登录域名也出现连接中断。先恢复受支持的控制台访问，核对既有实例状态与操作记录，再检查系统/容器日志、数据和原服务。新建资源、重置系统与重派发未知业务任务不属于本次恢复步骤。

本地升级包和备份/回退、旧列逐值及配置守卫已准备；升级未完成。恢复后先核对旧服务和原账号历史数据，再使用有界构建资源准备镜像、共同冷备、隔离验收和受守卫切换。公网登录/API/页面通过后才补实际部署收据。

## 保留的验收边界

- 当前运行时已包含持续 Router/独立执行工作、单对话绑定 Native 会话、版本化个人记忆与秘书首页、用户管理授权及标准 OTel。具体实现范围以 SPEC、专项规格和原证据为准；不等于所有 Agent/外部来源均支持。
- 先前真实模型 ARMS 与合成四服务协议树有各自证据；新授权的隔离 `trace-demo` 两轮真实 Codex → ARMS 截图仍未完成，授权尚未安装，不能用 fake Native 代替。
- Router 首批离线研究保留 33 complete / 2 outcome_unknown / 1 failed，另有六项成功复跑；不补跑或抹去三项未完整通过，也不声称真实模型质量、账单或生产可靠性已验证。见[冻结结果](research/router-offline-v1/README.md)。
- 冷备为共同停写点、新隔离空卷、恢复前补施遗忘/撤权；实际 42 项服务验收不等于云端灾难恢复或外部设备恢复。见[冷备规格](specs/single-host-cold-restore.md)。
- 设备临时授权、模型预算、公开发行和托管升级分别核验；版本升级不恢复到期的家庭链路。Claude 等新 Native 适配仍待实现。

## 下一步

1. 恢复既有实例访问，保留数据，完成本轮 main 的托管升级与公网验收。
2. 按 #21 A → B → C 继续剩余专项注册、跨job聚合、Action固定、hooks和guard；导航/七类走读及核心离线入口已本地检查，最终CI需核对同SHA。平台设置与实际效果分别记录。
3. 按 #22 选择真实交互切片，补正常动效下的快速反向、焦点、遮罩与 hit-testing；保留原 reduce/稳定截图覆盖。
4. 完成获准的 `trace-demo` 两轮真实 Codex/ARMS 验收，保存脱敏截图，结束后撤销临时 grant。
