# 首批离线验证注册表的影响与边界

结论：无需更新客户文档。
理由：本次仅统一贡献者和CI调用现有离线验证器的入口，没有修改任何用户操作、产品接口、权限或执行行为，剩余专项覆盖仍单独报告。
涉及文件：scripts/engineering_checks.py、tests/test_engineering_checks.py、docs/engineering/verification.yml、.github/workflows/ci.yml。

关联 #21 B、NFR-004/005/006。涉及 `scripts/engineering_checks.py`、`tests/test_engineering_checks.py`、`docs/engineering/verification.yml` 与 `.github/workflows/ci.yml`：将文档、设计、Go verify/vet/race/evaluation/build 及 Python tests/wheel 的既有命令登记一次，本地与原 CI job 复用 argv/cwd/timeout。现有13个CI job、Python双平台与其他专项目标保持；本轮没有按路径删减 CI。

调度器只执行仓库受管的离线检查，plan不执行检查。新增/删除/重命名/未跟踪路径参与owner并集；缺base或共享合同变化保守扩展。quick/full仅表示当前核心注册表的检查层级，不是仓库全部专项覆盖：前端完整应用、Gateway、image/recovery与live/research仍使用原明确入口，未登记成自动执行项。不能用核心汇总代替这些检查。

失败、超时、取消、缺工具、缺失/重复结果或source/registry/profile/base不匹配均拒绝汇总成功；超时只终止本次创建的子进程组。每次收据单独保存，0600，仅含受管命令和身份/结果元数据，不记录测试stdout、私聊、原始trace或密钥。离线不表示依赖安装一定不联网。

本次只改变贡献者与CI的验证入口，未改变产品API、任务/记忆语义、授权、UI或部署，因此不修改客户产品指南与待发布产品日志。平台保护、Action固定、hooks、源码规模guard、全部专项注册及CI跨job聚合仍未完成；#21保持打开，不把helper函数的本地聚合冒充GitHub合并保护。

已有37项真实Git/子进程回归通过，含退出码、超时进程组、异常文件名及CLI不派发/失败传播。Ruff初次发现导入/行宽问题，修正后通过；最终实际执行与CI结果在交付时补记，不预先标记通过。


实际验证：受管核心quick的文档/图示/design/token/调度器测试5项通过；经同一run入口运行完整Python套件为551 passed / 13 skipped / 1条既有Starlette弃用提示（117.53s），13项skip不计通过；wheel隔离构建成功。最后仅增加结构化拒绝原因并复验37项调度器回归与Ruff通过，没有重复运行无关runtime suite。检查的工作树source为父提交8a0b8cf，dirty=true与实际runner/registry摘要保存在私有收据，不伪称clean producer。

本机当前PATH缺Go，本轮新入口的Go五项仍待对应CI执行，不以此前源码的绿灯替代。平台只读核对结果为rulesets空列表、经典branch protection读取403，不能据此断言当前主分支不受保护；未修改平台设置。
