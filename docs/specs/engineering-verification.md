# 工程导航、验证调度与证据规格

状态：#21分批实施；导航/核心调度已合入，固定工具、可选hooks和导航/摘要guard已本地验收；全部专项、跨job聚合、规模棘轮与平台保护尚未完成。需求依据NFR-004/005/006/010。[Issue #21](https://github.com/mzydmer/deermate/issues/21)跟踪验收，[当前状态](../STATUS.md)记录交付，[工程指南](../engineering/README.md)是贡献者入口。

## 目标与范围

让贡献者与编码 Agent 根据变更找到最小上下文，并复用本地/CI 同一受管验证定义。保留现有 Go、Python 双平台、受管 UI、Gateway、镜像、恢复及文档检查；不重写运行时，不重排生产任务，不改变公开发行或部署授权。

仓库维护者负责横向工程接口，模块变更提交者维护对应 owner、路径、命令和证据。外部依赖使用公开工具，个人 Skill/hook 只是可选 host adapter。不得从 Issue、分支名或 PR 正文生成可执行命令。

## A：导航与权威

- 根 AGENTS 与 CONTRIBUTING 只链接工程入口，不复制业务边界。
- ROUTES 覆盖文档、Go、Worker、授权、Gateway、Memory、UI、部署、OTel、发行与研究；跨 owner 选取并集。
- 命令指向真实入口，列出 cwd、成本和专项副作用；未实现的 profile 明确标为计划。
- STATUS 只保存当前摘要和下一步，历史详情通过固定来源、EVOLUTION 与原收据引用，旧失败不删除或改成成功。
- 用七类已有真实任务走读选路；导航通过不冒充历史产品 suite 重跑。

## B：受管注册表与执行

首批唯一核心注册表已位于 `docs/engineering/verification.yml`，登记文档/设计、Go及Python tests/wheel。owner路径是when_changed来源，`--check`提供最小失败重跑；元数据含argv/cwd/依赖/成本/timeout/私有收据路径，配置未知字段、未知owner/profile、逃逸路径或重复ID均失败。quick/full目前限核心范围，汇总标注core-offline-only；Ruff/前端/Gateway/镜像/恢复等剩余专项仍需逐项迁入，不能据首批实现关闭B。

选择器读取 Git NUL 分隔变更，覆盖新增、删除、重命名和未跟踪文件。多 owner/profile 取并集。缺 base、diff 失败、共享合同或选择器变化时扩大离线范围并报告原因；不能静默跳过，也不能扩大成 live/设备任务。

本地与 Actions 调用同一选择/执行接口，执行只用仓库受管 argv，不经过 Shell 拼接。每项 timeout 有界；缺工具、异常、非零和取消保留失败。aggregate 只接受全部预期项的明确成功或有理由的 not-applicable，拒绝缺项、未知、失败和取消。

普通 quick/full 不包含付费模型、真实 Native 或已有设备任务。integration/browser/image/recovery 各自声明隔离目录、端口、资源预算和必要网络；live/research 另有用户 scope/预算和受信确认。实施全覆盖之前不删减现有完整 CI，不通过 workflow-level paths 让 required check 消失。

workflow 使用最小权限与受信触发，不执行不受信 PR 的特权代码；第三方 Action 固定经来源核验的完整 SHA。actionlint 只补 workflow 检查，不能替代实际 CI。Dependabot 按真实 manifest 配置，受管前端 patch/lock 的来源合同不能被临时目录更新绕过。

hooks 通过公开工具 opt-in 安装；先核对有效 hooksPath 和既有入口，不覆盖全局设置或静默改暂存区。在独立测试仓库使用无效合成凭据、格式错误和失败断言验证拒绝路径及正常路径。仓库设置、required checks、扫描服务与 Environment 分别记录建议/已配置/已验证；需要外部写入的步骤按其具体授权进行。

## C：只读巡检与证据

guard 仅检查仓库受管工程导航、注册表与第一方源码规模，不读取运行时私有目录，不联网，不执行文档命令。新增第一方源文件上限拟为 1000 物理行；先审阅现有例外的真实行数与原因，例外只降不升，回到阈值内即移除。generated/upstream/依赖通过明确 ownership 排除，不能机械切片或放大 baseline 通关。

真实坏链接、非法配置、例外增长、生成漂移和 required 结果缺失必须使 gate 非零，正常路径通过。资料 aging 仅提醒，不对历史 ADR/收据制造过期噪音。不能批量伪造 last_verified。

公开收据保存 source/upstream/input、实际命令/结果、失败/skip/unknown 和授权范围。artifact 使用明确 allowlist 与保留期，不发布私人 trace、设备身份、数据库或备份。用普通修复和跨 Go/Worker 合同任务演练闭环，和真实模型/部署分别计证。

## 验收判定

A的导航与七类走读、B的核心注册/选择/执行、固定工具/hooks切片可独立提交。47处Action固定与4项真实隔离工具反例已有本地证据；导航/profile/历史摘要例外guard已落地，源码规模棘轮及完整workflow信任边界guard待补。#21继续打开，直至剩余专项、跨job聚合与对应反例完成。平台保护未经真实设置与失败/修复PR验证只能报告未验证。#22复用本路由，UI语义以design.md和实际API为准。
