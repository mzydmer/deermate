# 文档影响检查：中英文 README 结构与视觉全面改版

结论：无需更新客户文档。

理由：本次仅重构仓库根目录下中英文 README 的视觉排版、AI 产品定位叙事与素材呈现（新增适配深浅色模式的 V3-C 跃动智能眼镜小鹿徽标与方形头像 `deermark-dark.png` / `deermark-light.png` / `deermark-avatar.png` 并复用既有的暗色架构图），完整保留既有安装命令、安全/加密边界、研究事实与真机录屏入口，未改变任何工作台 UI、Go 控制端、Worker、API 或产品行为。

涉及文件：README.md、README.zh-CN.md、docs/assets/readme/deermark-dark.png、docs/assets/readme/deermark-light.png、docs/assets/readme/deermark-avatar.png、docs/assets/readme/architecture.png、docs/media.md 与 docs/EVOLUTION.md。

验证：检查中英文 README 全部相对文件路径与内部/跨文档锚点（含 `#research`、`#研究方向`、`#get-started`、`#开始使用`），验证三张 512×512 PNG 徽标/头像尺寸通道并在无头 Chrome 中实拍深浅色头部预览、`architecture.png` 与原交付稿逐字节一致，并通过 `product_docs.py`、`product_doc_diagrams.py` 与 `git diff --check`。
