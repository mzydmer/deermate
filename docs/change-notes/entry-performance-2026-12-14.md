# 入口脚本按需加载

结论：无需更新客户文档

理由：本次调整浏览器请求资源的时机，页面入口、账户权限、任务分发和数据格式均保持原有约定。无需配置域名或修改部署参数。

涉及文件：`frontend/overlay/src/components/deermate/` 的消息组件、图标按钮、登录框架和首页、工作台链接，以及 `frontend/overlay/tests/unit/deermate/` 和 `scripts/verify_frontend_contracts.cjs` 的回归检查。另含 `frontend/patches.json`、`frontend/overlay/src/proxy.ts`、`core/auth/workspace-request-path.ts`、登录页和首页画布。

## 实现与限制

- 公共 UI 入口导出头像和消息组件时，原有静态导入同时带入 Markdown、图表、代码高亮和数学排版依赖。现仅在渲染回复时加载 SafeStreamdown。加载中或下载失败时，先移除内部标签，再由 React 按纯文本显示。首次展开可能稍后才出现格式，若脚本下载失败，可刷新重试。
- 首页保留工作台或登录主按钮的预取。次要文档链接和认证页返回首页的链接在导航时加载。此外，从 `c05727e` 单独引入工作台匿名请求的服务端跳转、登录表单水合前输入保留、演示视频点击加载及画布离屏暂停。保留 `30db66c` 的工作台、引导卡片和推荐交互。
- 浏览器回归按资源计时中的 `decodedBodySize` 统计 Next.js 脚本，首页和登录页各限 1,650,000 字节，合成空工作台限 2,700,000 字节。限额为不同打包器留有余量，能拦住完整渲染库再次进入首屏。

## 验证方法

验证：固定上游 `a1b89d0` 和锁文件，以生产模式构建，在回环地址运行 `scripts/design_visual_fixture.py`，使用独立 Chromium 上下文、真实 Go 认证及合成账户。浏览器计数包含水合后请求。各脚本以 gzip 6 级单独压缩再相加，估算传输体积。实测结果见 [项目演进记录](../EVOLUTION.md)。不涉及生产账户、真实模型调用或线上发布。
