# 文档影响检查：README 3D 产品概念片与预览 GIF 升级

结论：无需更新客户文档。

理由：本次仅新增 README 概念展示视频的 HTML 动画源与离线渲染脚本，并将中英文 README 的视频/预览 GIF 升级为 30 秒产品概念片（保留原 22 秒真实界面录屏链接），未修改工作台前端、Go 控制端、Worker、API、权限边界、记忆策略或线上部署行为，因此现有客户使用指南与产品变更日志无需调整。

涉及文件：README.md、README.zh-CN.md、docs/media.md、docs/assets/readme/deermate-showcase.mp4、docs/assets/readme/deermate-showcase-preview.gif、scripts/readme_showcase.html、scripts/render_readme_showcase.py、docs/verification/readme-showcase-2026-12-06.json、docs/verification/README.md 与 docs/EVOLUTION.md。

验证：使用无头 Chrome 与 PyAV 离线确定性渲染并校验 720 帧 MP4（1280×720、24fps、H.264 yuv420p + faststart）与 48 帧预览 GIF（8fps）可完整解码，零页面错误与零外部请求，并通过 ruff check、product_docs.py --base HEAD、product_doc_diagrams.py 与 git diff --check。
