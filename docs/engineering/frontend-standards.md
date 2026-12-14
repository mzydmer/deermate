# DeerMate 前端开发规范

本规范适用于 DeerMate 所有前端与界面开发（包括 `frontend/overlay/` 受管 React/Next.js 应用、`frontend/patches.json` 上游集成补丁、`backend/internal/controlplane/*.html` Go 内嵌管理页以及工具扩展 UI）。视觉变量、组件配方与样式门禁以 [design.md](../../design.md) 为单一真源，本文件规定架构边界、性能预算、水合与交互质量、文案与状态以及验证交付闭环。

## 1. 架构分层与上游隔离

- **目录职责严格分层**：
  - `frontend/overlay/src/components/deermate/ui/`：基础原语层，封装原生表单控件与 Radix/shadcn 原语，独占原生交互标签与基础样式。
  - `frontend/overlay/src/components/deermate/patterns/`：复合交互模式、布局壳层与页面级样式（`.css`）。
  - `frontend/overlay/src/components/deermate/` 与 `src/app/`：业务特征与路由编排，只组合原语与模式，不私自拼装视觉体系。
- **上游集成 Fail-Closed**：
  - 禁止直接修改固定上游 checkout；必须修改上游文件时，只能通过 [frontend/patches.json](../../frontend/patches.json) 声明完整上游 `sha256` 与唯一锚点，确保上游变动时在构建前即失败阻断。
  - 本地同步 overlay 到隔离构建目录时使用覆盖拷贝（如 `cp -a frontend/overlay/. <build>/`），禁止 `rm -rf` 含有上游文件的目录（例如 `src/app/workspace/`）。
- **权限、隐私与状态边界**：
  - 前端按钮禁用、隐藏或跳转都不是权限边界，身份、授权、版本和额度裁决永远归 Go 控制面。
  - 临时对话与「记忆已暂停」必须严格隔离：记忆关闭或临时话题下，禁止读取、展示、推荐或写入任何个人记忆。
  - 不伪造执行结果：点击取消不等于已取消，模型宣称完成不等于独立验证通过，未检查与失败必须如实标注。

## 2. 路由鉴权、SSR 与首屏性能红线

- **鉴权跳转在服务端完成**：
  - 未登录访问受保护路由（如 `/workspace` 及子路径）必须在服务端直接返回 HTTP 重定向（如 `307 /login?next=...`），禁止先吐出空壳页让浏览器下载整套前端脚本后再做客户端跳转。
  - 凡经由 `src/proxy.ts` 传递内部请求路径头（如 `x-deermate-request-path`）时，必须先删除客户端自带同名请求头防止伪造，再对目标路径执行 `validateAuthNextPath` 与路由前缀白名单校验，杜绝开放重定向。
- **SSR 首屏可交互，禁止用 `!hydrated` 锁死输入**：
  - 表单输入框（如登录、初始化、搜索与草稿输入）在 SSR 原始 HTML 中必须立即可编辑，禁止设置 `disabled={!hydrated}`。
  - 水合后首个挂载 `useEffect` 必须通过 DOM `ref` 读取并保留用户在 JS 就绪前键入或浏览器自动填充的值，且用户输入优先于本地历史记忆（如记住的邮箱）。
  - 仅在需要阻止未水合前误点触发浏览器原生 `GET` 整页重载时，才允许对 `button[type="submit"]` 保留水合门禁，并在代码中写明原因。
- **重资源按需加载**：
  - 单文件 `> 200 KB` 的视频、音频、大型演示素材或重型编辑器禁止在首屏预下载或自动播放。
  - 演示视频首屏只渲染轻量 WebP/AVIF 静态海报（`<img>`），仅在用户显式点击打开播放器或弹窗后才条件挂载 `<video>` 发起网络请求。
- **Canvas 与持续动画预算**：
  - 所有 `requestAnimationFrame` 动画必须同时满足三项停机条件：`IntersectionObserver` 离屏暂停、`visibilitychange`（`document.hidden`）后台暂停、`prefers-reduced-motion: reduce` 静态降级。
  - 严禁在帧循环内调用 `getComputedStyle`、读取强制同步布局属性或逐个粒子重复提交 `beginPath() / fill()`；主题变量须在外部缓存并仅在 `resize` 与主题 `MutationObserver` 时刷新，多图元须按颜色批处理绘制。
- **外部依赖克制**：
  - 不在运行时请求外部字体 CDN、外部图床或引入整套冗余动效库；图片与媒体预留固定宽高比（`aspect-ratio`）防止 CLS 布局跳动。

## 3. 视觉系统、组件与微动效纪律

- **遵守 [design.md](../../design.md) 单一真源**：
  - YAML frontmatter 是颜色、字号、圆角、阴影、间距与语义 token 的唯一来源，禁止手改生成 CSS。
  - `ui/` 之外禁止出现裸原生 `<button>`、`<input>`、`<textarea>`、`<select>`、`<details>`、`<summary>`；`ui/` 与 `patterns/` 之外禁止使用视觉 utility（颜色、边框、圆角、阴影、字号）与内联 `style={{ ... }}`（`scripts/design_gate.py` 明文豁免项除外）。
  - 手写 CSS 仅允许放在 `ui/` 或 `patterns/`，总行数严控在 `cssBudgetLines`（当前 `1100` 行）内，禁止以调高预算规避治理。
  - 营销页（`/`）与产品工作台（`/workspace`）配方分离，不将营销大投影、大留白或大面积渐变搬入密集工作台。
- **排版与布局**：
  - 中文与混排标题应用 `--ds-tracking-cjk`（`0px`），不套用英文负字距；数字、时间与统计列使用 `tabular-nums`。
  - 弹性/栅格容器子项允许收缩（`min-w-0`），宽表格与代码块局部横向滚动，长文件名与路径可访问完整值，确保全站五档宽度均零整页横向溢出。
- **克制、可中断的微动效**：
  - 遵循 `design.md` 语义时长：按压回弹约 `80ms`，常规反馈 `150ms`，选择/Tab 切换 `250ms`，浮层/折叠展开与收起采用非对称时长（展开约 `250ms`、收起约 `150ms`）。
  - 禁止 `transition: all` 与无意义装饰循环；页面切换动效跳过首屏初始加载，且所有动效可被打断并尊重 `prefers-reduced-motion: reduce`。

## 4. 产品文案、六态完整与无障碍

- **文案统一收口与「说人话」**：
  - 所有第一方中英文案统一写入 `frontend/overlay/src/components/deermate/i18n/copy.ts`，禁止在业务组件内写 `zh ? "..." : "..."` 行内三元文案。
  - 中文界面文案以用户行为和真实结果为主语，去掉英文直译腔和内部架构黑话，同时保留事实边界、真实限制与既有测试合同关键词（可用 `shuorenhua` 审校）。
- **六态完整，绝不空白或误导**：
  - 任何列表、卡片与数据视图必须完整覆盖：`loading`、`empty`（含新用户冷启动引导或一键预填示例——只填草稿，绝不自动调用模型）、`partial`、`error`（说明原因并给重试入口）、`paused / no-permission`、`success`。
  - 禁止把接口失败、网络中断或无权限伪装为「暂无数据」。
- **多端、双主题与键盘无障碍**：
  - 每次 UI 改动必须兼顾浅/深双主题与五档宽度（`390 / 768 / 1024 / 1280 / 1440`）。
  - 浮层/弹窗/抽屉必须管理初始焦点、背景不可交互、`Escape` 关闭以及关闭后恢复触发元素焦点；触屏主要可点元素命中区不小于 `44×44px` 且不重叠；状态信息同时提供文字或图标，不能只靠颜色表达。

## 5. 测试、门禁与交付验收闭环

每次前端改动按实际影响范围执行下列闭环检查（命令从仓库根目录或受管构建目录运行）：

1. **设计与文档门禁**：
   - `.venv/bin/python scripts/sync_design_tokens.py --check`
   - `.venv/bin/python scripts/design_gate.py`
   - `.venv/bin/python scripts/product_docs.py --write` 及 `--base <task-base>`（按 [DOCUMENTATION_POLICY.md](../DOCUMENTATION_POLICY.md) 同步更新 `docs/product/` 或 `docs/change-notes/`）
   - `.venv/bin/python -m pytest -q tests/test_design_system.py tests/test_product_docs.py tests/test_frontend_overlay.py`
2. **静态检查、单测与生产构建**（隔离受管前端目录内）：
   - `eslint`（至少覆盖全部修改/新增文件及受影响模块）与 `tsc --noEmit`：0 错误、0 警告。
   - `rstest`：纯逻辑走 `.test.ts`（node 环境），组件交互/SSR/画布/焦点走 `.dom.test.tsx`（happy-dom 环境），新增逻辑与修复的问题必须附带回归测试。
   - `npx next build --webpack`：确认构建通过、路由与 `Proxy` 类型符合预期、无弃用警告。
3. **本地真实运行验收**（`scripts/design_visual_fixture.py`）：
   - 涉及鉴权/跳转/SSR 时：直接请求验证 HTTP 状态码、`Location`、防伪造请求头及原始 SSR HTML 属性。
   - 涉及性能/媒体/动画时：用 Playwright 实测网络请求数（如首屏 0 次重资源下载）与视口/隐藏态暂停行为。
   - UI 改动回归 [scripts/verify_frontend_contracts.cjs](../../scripts/verify_frontend_contracts.cjs)（覆盖五宽度 × 双主题、0 失败 / 0 错误 / 0 模型提交），并对受影响的关键页面截图逐张目视核查，验收结束后清理临时进程并确认端口释放。
4. **诚实交接**：
   - 更新 [docs/STATUS.md](../STATUS.md) 与 [docs/EVOLUTION.md](../EVOLUTION.md)，记录实际执行命令与结果。
   - 严格区分「本地已实现」「本地已验证」「已推送 main」「CI 已通过」「云端实例已部署」，不得越级宣称。
