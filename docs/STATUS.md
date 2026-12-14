# 当前开发状态与 Agent 接续

最后核对：2026-12-14（用户时区）。维护入口见 [AGENTS](../AGENTS.md)、[任务路由](engineering/ROUTES.md)和[文档策略](DOCUMENTATION_POLICY.md)。历史详情保留在 [EVOLUTION](EVOLUTION.md)、原收据与[本次整理前的完整 STATUS](https://github.com/mzydmer/deermate/blob/aa9896968367ec192fb07f95813e073b3d7e716a/docs/STATUS.md)，不重新归属 producer 或删除失败样本。

## 当前基线与交付

| 范围 | 实际状态 | 可复核来源 |
| --- | --- | --- |
| 入口脚本按需加载 | 在 `bac4857` 和线上交互基线 `30db66c` 分别完成本地验证。首页、登录页及工作台延后加载消息渲染器，补充浏览器体积检查。仅本地验证，未部署 | [验证与限制](change-notes/entry-performance-2026-12-14.md) |
| 运行时代码 | main `aa9896968367ec192fb07f95813e073b3d7e716a`；Go 控制/认证/API，Python DeerFlow/Worker/MCP/SSH，受管 React overlay | [SPEC](SPEC.md)、[架构](architecture.md)、[唯一上游锁](../deploy/deerflow.lock) |
| #1–9 旧问题 | 已关闭；后续修复不重复合并旧 issues worktree | GitHub Issues/已合并 PR；详细范围见历史 STATUS |
| 记忆/授权写竞争 | writer intent 修复已合入 main；42 项实际 API 冷恢复与 Go race 有留存证据 | [修复说明](change-notes/memory-write-confirmation-2026-11-17.md)、[恢复收据](verification/memory-authorization-restore-2026-11-17.json) |
| 前端安全维护 | 受管 Next 16.4.6 与相应依赖已固定，DeerFlow SHA 不变 | [变更说明](change-notes/frontend-security-2026-11-17.md)、[版本规范](deerflow-version.md) |
| main 历史 CI | 同 SHA 13/13 成功；这是原运行结果，不表示本次又重跑 | [Actions 44230471271](https://github.com/mzydmer/deermate/actions/runs/44230471271) |
| 公开 Alpha | `v0.1.0-alpha.1` 已公开；Worker 0.1.0a1，原 source 为 `b9f20fb75162a51102ecc53b0f9cee20d2e30aee`；无公共 OCI 镜像 | [Release](https://github.com/mzydmer/deermate/releases/tag/v0.1.0-alpha.1)、[发行收据](verification/public-alpha-release-2026-11-17.json) |
| 托管实例 | 2026-12-09 已由 GitHub Actions 按四个固定摘要部署 `e2a2f2f13293`，生产部署编号 `8399441937`。同一提交 13 项检查通过，公网连续三轮验收通过。单机停写切换期间公网探针观察到约 80 秒不可用。 | [生产发布](https://github.com/mzydmer/deermate/actions/runs/48224526716)、[提交检查](https://github.com/mzydmer/deermate/actions/runs/48224516968)、[单机发布指南](single-host.md) |
| 工程指南 #21 | 导航和首批核心注册表/选择器已实现并本地验证；剩余专项注册、跨job聚合、Action固定、hooks与guard尚未完成 | [Issue 21](https://github.com/mzydmer/deermate/issues/21)、[规格](specs/engineering-verification.md) |
| 交互提升 #22 | 新增开放问题，已读取验收要求；尚未实施 | [Issue 22](https://github.com/mzydmer/deermate/issues/22)、[design](../design.md) |
| 公开产品首页（/） | 极简科技风公开首页、V3-C 品牌徽标、30 秒概念片点击弹窗播放（首屏仅加载 `24 KB` WebP 海报，点击后再请求 MP4）、边聊边做与记忆/恢复图示、五节点架构交互、双 CTA 尾屏（粒子画布离开视口与标签页隐藏自动暂停并缓存颜色变量）、`/login` 与 `/docs` 回首页入口及浅深色 `theme-provider` 已在本地实现并完成离线单测与合成浏览器核验；尚未部署到托管实例 | [首页实现](../frontend/overlay/src/components/deermate/patterns/landing-page.tsx)、[粒子画布](../frontend/overlay/src/components/deermate/patterns/landing-canvas.tsx)、[双语文案](../frontend/overlay/src/components/deermate/i18n/copy.ts)、[design](../design.md) |
| GHCR 容器镜像 | `main` `0e9fd505848c2b46bce9f89b2e3873878f10641c` 运行 [47968308900](https://github.com/mzydmer/deermate/actions/runs/47968308900) 已通过全栈启动冒烟并成功推送 `deermate-{control,gateway,frontend,nginx}` 四枚镜像（标签 `sha-0e9fd505848c` 与 `main`）；当前本地登录/设置/新用户引导空态及全站文案优化尚未推送触发新一轮镜像 | [发布工作流](../.github/workflows/ghcr-images.yml)、[镜像工具](../scripts/ghcr_images.py)、[单机指南](single-host.md) |
| 控制台分屏、新用户引导与全站文案 | 首版全站 UI 已合入 `main` `0e9fd505848c`（CI [47968308898](https://github.com/mzydmer/deermate/actions/runs/47968308898) 全绿）；本轮继续完成登录/设置/工作台组件精修、**新用户三步上手准备与全站交互空态**（助手首页三步准备卡 + 三张只预填不自动调用模型的示例卡 + 右栏偏好入口、设置模型页三步提示、「我的工作」边聊边做与独立验证图示空态、「关于你」三项偏好模板一键填入空态、「全部对话」页与新话题/侧栏空态）以及**基于 `shuorenhua` 的全站中文产品文案去翻译腔优化**；本地构建、17 项前端 DOM 单测、78 项 Python 单测及五宽双主题 **143/143** 项浏览器合同均已通过，未部署到托管实例 | [文案表](../frontend/overlay/src/components/deermate/i18n/copy.ts)、[初始化与空态组件](../frontend/overlay/src/components/deermate/patterns/onboarding-surfaces.tsx)、[设置面板组](../frontend/overlay/src/components/deermate/patterns/settings-surfaces.tsx)、[拓扑展板](../frontend/overlay/src/components/deermate/patterns/auth-showcase.tsx) |
| 个人记忆增强：情景关联、过期清理与界面质感升级 | 已按[设计规范](specs/m4-memory-episodes-consolidation.md)与 [design.md](../design.md) 完成三阶段个人记忆闭环与工作台质感/动效增强：Go 控制面新增 `deermate_work_episodes` + per-owner trigram FTS5 索引、`lesson` 分类、确定性过期扫描、受配额与证据门禁保护的整理队列；Python 侧实现无状态零重试整理适配器与有界召回；前端在共享原语（抗锯齿、阴影深度、`80ms` 按压回弹、Select/Disclosure 非对称展开收起、弹跳 `Switch` 与动态滑块胶囊）、工作台壳层（跳过首屏的页切换动效、交叉模糊主题切换图标、磨砂粘性顶栏、次级按钮封装）及「关于你」四标签（Apple/Google 分组设置与记忆卡、`390px` 响应式垂直堆叠、字数计数编辑器）全面精修；已完成 Go `mod verify / vet` 与治理 `test -race` 复测、Python `ruff` 与 `design_system/product_docs` (`78 passed`) / 整理单测、`sync_design_tokens.py --check` / `design_gate.py`（96 UI 文件，手写 CSS 949/1100 行）、ESLint / `tsc --noEmit` / **37 项 Rstest DOM 单测**（含 `memory-governance.dom.test.tsx` 7 项）/ Next.js 16.4.6 生产构建（177 页）、**143/143** 五宽度×双主题浏览器合同合并通过、**16/16** 真实交互状态验证（通过 `e6f894d` 空态标题适配调用未修改 `verify_design_states.cjs`）及 **10 张**实机中文全页/窄屏截图逐张复核；真实模型质量评估 `MEM-EP-12` 与后续云端发布独立待测 | [规范](specs/m4-memory-episodes-consolidation.md)、[Go 治理实现](../backend/internal/controlplane/memory_governance.go)、[整理适配器](../src/deermate/memory_consolidation.py)、[治理界面组件](../frontend/overlay/src/components/deermate/patterns/memory-governance-surfaces.tsx) |
| 工作台「助手」首页体验交互重构 | 已在本地重设计工作台「助手」首页（`/workspace`，公开首页 `/` 保持结构未改）并按「说人话」标准完成文案精修：问候后直接置顶主对话框与单行操作栏（「开始新话题」、精确按钮「临时对话」与实时「记忆已开启 / 条待清理」状态胶囊）；区分老用户（一行四枚「快捷提问」芯片 + 支持「全部 / 等你答复 / 执行进展」筛选的「继续手头的事」待跟进卡片）与无待办新用户（2×2 四张起步卡含「接着上次做」与单行徽章精修的三步准备卡）；右栏升级为 `336px`「为你推荐」三标签个人行动卡（默认「此刻推荐」结合习惯、避坑教训、近期工作与用户当地时段确定性推荐如集中回邮件、咖啡小憩、运动或收尾工作等具体行动并严格遵守记忆暂停隔离，「习惯」「最近做过」与 `历史进度` 紧凑合并页脚）与统一卡片质感的话题推荐；本地已完成验证，尚未部署到托管实例 | [首页容器](../frontend/overlay/src/components/deermate/workspace-assistant.tsx)、[推荐引擎](../frontend/overlay/src/components/deermate/patterns/assistant-recommendations.ts)、[首页卡片组件](../frontend/overlay/src/components/deermate/patterns/assistant-home-surfaces.tsx)、[上手指南](product/guide/quickstart.md) |
| 入口直跳与首页首屏性能修复 | 针对 `30db66c` 线上性能排查本地完成 4 项修复：（1）新增受控代理 [proxy.ts](../frontend/overlay/src/proxy.ts) 与 [路径校验](../frontend/overlay/src/core/auth/workspace-request-path.ts) 并经 [patches.json](../frontend/patches.json) 修改 `workspace/layout.tsx`，未登录访问 `/workspace*` 时直接在服务端返回 `HTTP 307` 重定向到 `/login?next=...`（保留原路径与查询串、清除伪造请求头、保留未初始化跳转 `/setup`）；（2）[登录页](../frontend/overlay/src/app/(auth)/login/page.tsx) 移除 `#email`/`#password` 的 `!hydrated` 禁用并在首个挂载 effect 中同步早输入值（仅在前端初始化前禁用提交按钮）；（3）[粒子画布](../frontend/overlay/src/components/deermate/patterns/landing-canvas.tsx) 增加 `IntersectionObserver` 离屏暂停、`document.hidden` 后台暂停、主题/尺寸缓存颜色变量与每帧最多 3 次批处理绘制；（4）[公开首页](../frontend/overlay/src/components/deermate/patterns/landing-page.tsx) 将主舞台改为 `24 KB` WebP 静态海报并在点击打开弹窗后按需挂载 MP4（首屏 0 次 `.mp4` 请求）。本地已通过 `design_gate.py`（100 UI 文件）、`pytest`（`82 passed`）、受影响文件 `eslint` / 全量 `tsc --noEmit`、Rstest（9 文件 47 项 / 4 文件 12 项复核）、`next build --webpack`（177 页 + `ƒ Proxy`）、`design_visual_fixture.py` 实测 `HTTP 307` 与 `/login` SSR HTML 检查、Playwright 按需视频与画布暂停验证及合并 **143/143** 浏览器合同（0 失败/0 错误/0 模型提交）；本地已完成验证，尚未部署到托管实例 | [proxy.ts](../frontend/overlay/src/proxy.ts)、[workspace-request-path.ts](../frontend/overlay/src/core/auth/workspace-request-path.ts)、[login/page.tsx](../frontend/overlay/src/app/(auth)/login/page.tsx)、[landing-canvas.tsx](../frontend/overlay/src/components/deermate/patterns/landing-canvas.tsx) |

## 优先恢复与升级

原实例已恢复可用。下一轮生产发布沿用现有实例与数据卷，按 GHCR 摘要预拉、维护停写、复制并校验新卷，再启动和核验应用。详见 [GitHub Actions 发布](single-host.md#从-github-actions-发布到已初始化的单机实例)。

## 保留的验收边界

- 当前运行时已包含持续 Router/独立执行工作、单对话绑定 Native 会话、版本化个人记忆与秘书首页、用户管理授权及标准 OTel。具体实现范围以 SPEC、专项规格和原证据为准；不等于所有 Agent/外部来源均支持。
- 先前真实模型 ARMS 与合成四服务协议树有各自证据；新授权的隔离 `trace-demo` 两轮真实 Codex → ARMS 截图仍未完成，授权尚未安装，不能用 fake Native 代替。
- Router 首批离线研究保留 33 complete / 2 outcome_unknown / 1 failed，另有六项成功复跑；不补跑或抹去三项未完整通过，也不声称真实模型质量、账单或生产可靠性已验证。见[冻结结果](research/router-offline-v1/README.md)。
- 冷备为共同停写点、新隔离空卷、恢复前补施遗忘/撤权；实际 42 项服务验收不等于云端灾难恢复或外部设备恢复。见[冷备规格](specs/single-host-cold-restore.md)。
- 设备临时授权、模型预算、公开发行和托管升级分别核验；版本升级不恢复到期的家庭链路。Claude 等新 Native 适配仍待实现。

## 下一步

1. 完成首次由 GitHub Actions 触发的托管实例切换和公网验收。
2. 按 #21 A → B → C 继续剩余专项注册、跨job聚合、Action固定、hooks和guard；导航/七类走读及核心离线入口已本地检查，最终CI需核对同SHA。平台设置与实际效果分别记录。
3. 按 #22 选择真实交互切片，补正常动效下的快速反向、焦点、遮罩与 hit-testing；保留原 reduce/稳定截图覆盖。
4. 完成获准的 `trace-demo` 两轮真实 Codex/ARMS 验收，保存脱敏截图，结束后撤销临时 grant。
