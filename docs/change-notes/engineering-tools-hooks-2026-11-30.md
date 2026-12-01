# 固定工程工具、可选 hooks 与历史扫描的影响

结论：无需更新客户文档。
理由：本次改动只影响开源贡献与CI的依赖来源、静态检查和可选Git钩子，不改变个人助手的用户界面、API、任务执行、记忆或外部设备授权，因此工程说明留在贡献者导航。
涉及文件：scripts/engineering_tools.py、scripts/engineering_hooks.py、scripts/engineering_guard.py、tests/test_engineering_tools.py、tests/test_engineering_hook_integration.py、tests/test_engineering_guard.py、tests/test_engineering_checks.py、docs/engineering/verification.yml、docs/engineering/tools.json、docs/engineering/secret-scan-exceptions.json、.pre-commit-config.yaml、.gitleaks.toml、.gitleaksignore、.github/workflows/ci.yml、.github/workflows/release.yml、.github/workflows/alpha-release-body.yml、.github/dependabot.yml、.github/CODEOWNERS。

将7个官方Action的47处引用固定为解析后的完整提交；现有权限和受信发行条件保留。增加公开工具的版本/资产SHA-256与大小登记、checkout内安装/每次运行核验。可选hooks先只读审计scope/冲突，只有显式--install才写目标仓库；当前实际项目仅审计，未安装hooks。

真实隔离仓库完成4项工具/钩子验收：无效合成秘密被拒绝且不回显，Ruff错误不改变暂存区，失败断言阻断本地bare push且修正后成功，actionlint拒绝非法表达式并接受现有workflow。11项安装/缓存篡改/来源/原有hook与global/local路径保护反例通过。没有云端、模型或真实设备调用。

首次Gitleaks完整历史扫描为161 commits、28告警、非零；全部为源码摘要，通过逐条Git重算确认。仅加入28条提交/文件/规则/行号指纹及独立证据账本，不加规则/目录级allowlist；只读guard检查原JSON行与同提交文件SHA-256，错误或未审阅ignore保持失败。原告警报告已redact并留在私有.deermate，不进入公开artifact。

artifact清单不再上传整个发行目录，8处明确7天保留期，隐藏路径仅允许原合成报告/分发证据文件。Dependabot按实际Actions/Python/Go manifest配置，CODEOWNERS只使用既有维护者，不表示平台保护已启用。源码规模棘轮、完整workflow信任边界guard、全部专项注册与跨job聚合仍待实施；#21不关闭。

最终同源CI、全量Python、公开历史扫描及文档/design/token结果在实际运行后记录。初次Ruff导入/行宽修正、原28条扫描告警及未验证项均保留，不用工具安装成功代替行为验收。


实际验证：actionlint1.7.12、pre-commit4.7.0与Gitleaks8.30.1的官方资产SHA/大小均匹配；Ruff和真实workflow lint通过。全量Python569 passed / 17 skipped / 1条既有Starlette提示（116.26s），17项skip不计通过；当轮核心quick六项通过，其中工程测试55 passed / 4个opt-in skip。真实工具4项另显式执行通过，增加当前历史ignore集合后再复验4 passed（15.34s）。当前项目audit确认default hooks目录、无目标hook、installed=false。

28条历史例外均经同提交源码逐字节SHA重算证明，其中两条包内api.py明确映射src/deermate/api.py；不是凭64位hex外观放行。精确例外后161提交全历史扫描与约59KB实际staged diff扫描均退出0；新增guard7项反例通过。源码规模棘轮仍标not-implemented，不把它计入已通过范围。

新代码验证的父提交为61c3f2a、工作树dirty=true，未伪造clean producer或线上部署。固定工具/hooks切片的最终同源CI在远端执行后另记录；此前61c3f2a的13/13成功只证明核心注册表切片。

末次增加同位置但摘要不匹配的真实Git反例，guardfocused为8 passed（3.57s）；该新增测试后未重复无关全量runtime suite。真实hooks四项已包含当前精确ignore集合并通过。


67e5855的远端run46563320693在product-docs失败：actionlint调用runner自带ShellCheck，SC2034指出既有等待循环变量未使用；本机未装该辅助程序，原本静默少检查。已保持60次上限改用计数条件循环，并将官方ShellCheck0.11.0资产摘要纳入工具登记；actionlint安装自动补依赖，运行显式指定固定路径，缺失即失败。新增嵌套归档指定成员支持，仍只提取已核验普通文件。

补齐真实SC2034反例及缺辅助依赖拒绝后，固定工具的workflow lint通过，显式真实工具/核心/安装/guard专项62 passed（30.51s，无skip）。本次仅工程工具和workflow变更，未重复无关runtime全量套件；新源码仍须自己的远端CI，不以旧67失败或61成功替代。没有禁用ShellCheck、吞掉退出码或放宽断言。
