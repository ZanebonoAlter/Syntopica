
## 恢复底可信作布局底；包 HEAD 才是现行实现对账基线

用 `git ls-tree -r --name-only 025ee92b -- .pi/extensions scripts/harness` 与 `git -C ../pi-harness ls-tree -r --name-only b49f330` 对照（测试路径归一 `.pi/extensions/tests/` ↔ `tests/`）。底：顶层扩展 12 TS、lib 18 TS、tests 23 文件（19 CJS + 2 TS + 2 SH，均在顶层；总 TS 32）；`scripts/harness/` 顶层 44 SH（含脚本 smoke），递归另有 `lib/config.sh`（合计 45 SH），systemd 一对 service/timer。包：12 + 18 TS；tests 顶层 27（23 CJS + 2 TS + 2 SH），递归 28（再加 1 fixture SH；24 个 `*.smoke.*`，另 4 个 runner/helper/fixture，非 25 文件）；脚本顶层 39 SH、递归 40（含 lib/config.sh）。
仅包脚本：无；仅包 tests：`canary-consumer.smoke.cjs`、`consumer-config.cjs`、`fixtures/harness-script-repo.sh`、`package-invariants.smoke.cjs`、`profile-defaults.smoke.cjs`。仅底：`constraint-coverage.sh`、`merge-spec-family.sh`、`split-spec-family.sh`、`test-patrol.sh`、`test-patrol.smoke.sh`、`systemd/syntopica-browser-leak-guard.{service,timer}`。`test-assets.sh`、`browser-leak-guard.sh` 及其 `.smoke.sh`、`lib/config.sh` 均两边有（后者实现不同）。`split-spec-family.sh` 从包和项目均删掉（c67fefa/a31338a4），不要复活；其余仅底资产在项目 HEAD 已有，保留 HEAD，不覆盖项目专属改动。`merge-spec-family.sh` 只从包删除（b49f330）。项目 HEAD c0bc7909 顶层 26 SH，其中实际 `exec` 到包的桩是 21；其余 `constraint-coverage.sh`、`merge-spec-family.sh`、`test-patrol{,.smoke}.sh`、`stub.smoke.sh`（桩测试，不是桩）；目录另有 config/pkg 两个 lib 脚本和 systemd 一对。包 HEAD 是共用文件内容基线，底是恢复布局/相对路径依据，不应整树回滚。

**引用**：.pi/extensions/tests/、scripts/harness/、scripts/harness/lib/config.sh、scripts/harness/systemd/

<!-- pinned 2026-12-01T16:05:55Z -->

## 配置净差只在 .pi/project.json；裸恢复仅 harness.checks 未知

`git diff 025ee92b HEAD -- .pi/project.json .pi/constraint-injection.json .pi/settings.json .gitignore .pi/model-chains.json` + JSON 递归比较：后四个文件存在且完全不变；`.pi/project.json` 无删除，除排版外仅有：① `harness.scripts.from` 改 `repo`→`package`，回迁改 `repo`；② 新增 `harness.scripts.overrides` 的 `test-patrol.sh` / `constraint-coverage.sh` / `merge-spec-family.sh`，均 `{script:"scripts/harness/<同名>",from:"repo"}`，同目录执行后去掉三项冗余覆盖，不删脚本；③ 新增 `harness.commands.test-patrol-register`=`bash scripts/harness/test-patrol.sh --register {test_id} --context {change}`、`test-patrol-report`=`bash scripts/harness/test-patrol.sh --report`，保留，尤其包版不再内置 Syntopica 巡检模板；④ 新增 `qualityGate.sides.backend.commands[3]` (`id: domain-test`) 的 `selector.from:"package"`，删字段令其独立缺省 repo（或显式 repo），不改 `script`/`args`/`tier`；⑤ 新增 `harness.checks`，15 子键全保留：`ignorePaths`、`flowPackageExcludes`、`frontendFlowDir`、`docImpactDocumentRoots`、`docImpactPaths.{api,database,architecture,configuration}`、`standardDocs`、`backendLintFile`、`frontendLintFile`、`frontendStyleFiles`、`frontendThemes`、`standardReferenceFiles`、`flowTraceCutoff`、`flowTraceGraceDays`、`navigationFiles`、`modelTagFiles`（值以 HEAD 配置为准）。
证据：`git show 025ee92b:.pi/extensions/lib/project-profile.ts`，L527–528 selector 白名单含 `from`，L603–608 接受 repo/package；L877–880 `HARNESS_KEYS` 只接受 `scripts,commands,docs`，脚本接受 `root,from,overrides`，每项接受 `script,from`；L1002–1012 接受合法自定义命令键；L1098 只对未知 harness 一级键报路径，L1226 汇总 `unknown-key`。当前只有 `harness.checks` 被作为整体标记并丢弃，不会逐项报其子键；两处 `from:"package"` 是值合法但切换后基准根错误，不是 unknown-key。保留检查数据并带 b8225ef，不要因警告删配置。

**引用**：.pi/project.json、025ee92b:.pi/extensions/lib/project-profile.ts、../pi-harness:extensions/lib/project-profile.ts

<!-- pinned 2026-12-01T16:06:12Z -->

## 保留配置化检查和已上线的降噪；不保留独立包接线

`git -C ../pi-harness show b8225ef`：要带，非包专属。它给 `HarnessSpec` 加 `checks: Record<string, unknown>`、缺省 `{}`、只校验对象、`structuredClone`；脚本解释子键，TS 不复制 schema。带上 schema/defaults 回归，否则现有配置会制造 `policy.decision(project-profile, unknown-key, harness.checks)` 噪声。
`git -C ../pi-harness show f05c967`：拆开带。两份门禁脚本及 smoke 在 025ee92b 就有，HEAD 版已接管现行行为。底版较多 Syntopica 硬编码路径、名单、主题、lint/溯源策略；HEAD 从 `stack`、`harness.docs`、`harness.checks` 和 constraint-injection 域目录读取。`doc-impact` 用配置驱动忽略生成物、文档根和 API/DB/架构/配置附加路径，无配置则按项说明 `[跳过]`/`[提示]`（仍尊重 gitignore）；`check-standards` 由 flow `doc-impact-applies` 推导 Go 域包，`flowPackageExcludes` 只附加过滤，不把平台/数据源误算作域；未配置段说明原因，不因缺省造 FAIL（实际错误/非法值仍可报 FAIL）。保留脚本、配套 smoke、完整本仓检查配置；历史提交记录同配置 check-standards 373 通过/0 失败/1 WARN、doc-impact 命中 1 文件；无配置 30/0/1 且有缺配置提示，这些是历史夹具数据，不是本次实测。保留 f05c967 的其他现行项目语义：单对 systemd 单元自动识别/多对显式指定、UI 验证从 stack 推路径/三 UI 脚本从 openspec/config.yaml 取 schema、domain-history 缺域资料失败而非猜测。
金丝雀不是线上功能：`canary-consumer.smoke.cjs` 用临时陌生仓 `acme-workflow`、`srv-java`、`web-ui`、`tools/ci`、`alpha,beta` 回放，断言读取夹具配置、拒绝旧项目名/路径漏入；`profile-defaults.smoke.cjs` 检验无配置时消费者字段中性并要求字段登记；`package-invariants.smoke.cjs` 的 Syntopica 关键词绊线是独立包约束，不必搬原样。默认值 smoke 值得保留；金丝雀可把来源改成本地路径，用来保护配置驱动，不必维护‘外包可消费’场景。`consumer-config.cjs` 和 `fixtures/harness-script-repo.sh` 为测试依赖，迁移被引用的夹具并重定路径。
不带：安装/包根/转发桩 glue 和包目录假设。用包 HEAD 实现叠回项目布局而非重放完整包提交；特别改 `constraint-digest.sh`（含烟测）的共享红线模块到 `.pi/extensions/lib/constraint-redlines.ts`，包脚本烟测 `../../tests/fixtures/`→本仓 `.pi/extensions/tests/fixtures/`，runner/test 导入 `../extensions/`→相对 `.pi/extensions/tests/` 的父目录；保留 `cfg_repo_root` 执行目标为仓库根的语义而非指向扩展树。`check-standards.sh` 的内部 doc-impact resolver 应走 repo；用包 HEAD 的 `lib/config.sh` 实现替代当前 source 包的 shim，核对项目专属 helper/调用者，不能直接删 lib；保留 c67fefa 对无效 `--delivery` 的清理。

**引用**：../pi-harness:f05c967、../pi-harness:b8225ef、scripts/harness/doc-impact.sh、scripts/harness/check-standards.sh、scripts/harness/constraint-digest.sh、scripts/harness/lib/config.sh

<!-- pinned 2026-12-01T16:06:54Z -->

## 包残留逐路径清单：21 转发入口、4 个接线/测试文件、3 篇文档

`git -c core.quotePath=false grep -n -E 'pi-harness|pi_harness_pkg|lib/pkg\.sh|packageRoot|PKG_ROOT' -- . ':!openspec/changes/archive'` 命中 28 文件/130 行（不含包外 settings，不动历史归档）。
① 代码/脚本：`scripts/harness/` 下 `archive-readiness.sh`、`browser-leak-guard.sh`、`change-abandon.sh`、`change-scope.sh`、`check-standards.sh`、`check-tasks-tail.sh`、`concurrency-status.sh`、`constraint-digest.sh`、`constraint-read-trace.sh`、`diagrams-trace.sh`、`doc-impact.sh`、`domain-history.sh`、`feedback.sh`、`gate-status.sh`、`harness-retro.sh`、`review-trace.sh`、`router-discipline.sh`、`scenario-trace.sh`、`test-assets.sh`、`ui-prototype-check.sh`、`ui-verification-trace.sh` 各用同名真实现替掉转发桩，命令名/参数不变；`lib/config.sh:6` 等改本地实现，不 source 包；`lib/pkg.sh` 和 `stub.smoke.sh` 随桩退役；`test-patrol.smoke.sh:16–17,629,632` 删 pkg 引导，留巡检测试，改读 `.pi/extensions/lib/harness-log.ts` 与 `.pi/extensions/tests/harness-log.smoke.cjs`。补搜包来源配置：`.pi/project.json` 切 repo 见配置 pin。
② 文档/skills：`AGENTS.md:92,124` 删全局包/跨仓维护指令，指向本仓源码、脚本及 smoke；`docs/reference/harness/pi-extensions.md:4,9,11,72,81–82,90,106,108,129,305,321,351,372,376,481,500`：头部 `doc-impact-applies` 和源码路径改 `.pi/extensions/`；把安装/升级/桩/跨机/包回滚整节改为项目自动发现、仓内测试及切换说明，selector 指本仓，不改实际机制。`docs/reference/开发执行规范.md:169,377,383,389,391`：换源码定位为 `.pi/extensions/...`，规则不变。`.agents/skills/harness-facts/SKILL.md`、`.agents/skills/harness-retro/SKILL.md` 无包引用，已用本仓 `scripts/harness/` 与 `.pi/harness/events.db`，不必为了回迁改文案。历史归档保留。
③ CI/开发脚本：`.github/`、`scripts/dev/`、`Makefile` 按指定正则和扩展 harness 入口检索均无包引用，不用手改。`scripts/harness/systemd/syntopica-browser-leak-guard.service` 现有 WorkingDirectory/ExecStart 已指本仓脚本，同名替换即可，无需因回迁重装 timer。仓外唯一已知必改入口：`~/.pi/agent/settings.json` 精确移除 `../../software/pi-harness`，保留其他 packages；将 `PI_HARNESS_PKG` 兜底写法从仓内文档/桩退役。

**引用**：AGENTS.md:92、docs/reference/harness/pi-extensions.md:4、docs/reference/开发执行规范.md:169、scripts/harness/lib/config.sh:6、scripts/harness/test-patrol.smoke.sh:629、scripts/harness/systemd/syntopica-browser-leak-guard.service:20

<!-- pinned 2026-12-01T16:07:30Z -->

## 主 specs：退独立交付契约，保留钩子失败语义

`git show --stat c0bc7909 -- openspec/specs` 与归档 `2026-12-01-consume-harness-package/specs/` 均只涉及 3 个 spec；跨主 specs 补查还找到更早的 selector 包来源场景。建议 delta：
- `harness-package` REMOVED：`包与消费方的边界`、`包根与包内布局`、`版本与升级`、`消费方最小可用`（整项独立包交付能力退役，必要的中性缺省回写有效 specs，不再承诺消费方安装）。
- `harness-hook-resolution` MODIFIED：`脚本基准根与解析顺序`（撤外包固定布局承诺，主场景转项目根；撤独立包专属场景，保留仓根路径校验/覆盖/预检契约）。`两条失败语义相反`、`命令模板` 不变。
- `harness-project-profile` MODIFIED：`项目布局配置的读取与回落`（去包消费示例，明确本仓来源与 `harness.checks` 不透明对象）；`缺省侧根` 等不变。
- `gate-command-config` 的 `选择器 JSON 协议` 也直接写 `from:package`。最小回迁不强制删除历史通用 `from:package` 解析兼容分支；若保留该兼容，协议不变；若同时退役该配置值，则 MODIFIED 此 Requirement 并同步 `harness-hook-resolution` 的包分支、逃逸场景及 `harness-project-profile` 的来源校验契约，仍保留 repo 路径预检、cwd、JSON 与 fail-open。不能只删项目 config 的 package 值就宣称删除了 API。历史归档不改；其他 grep 的 Go 包命中无关。

**引用**：openspec/specs/harness-package/spec.md、openspec/specs/harness-hook-resolution/spec.md:9、openspec/specs/harness-project-profile/spec.md:11、openspec/specs/gate-command-config/spec.md:51、openspec/changes/archive/2026-12-01-consume-harness-package/

<!-- pinned 2026-12-01T16:07:52Z -->

## 加载切换：在同一次停机窗口先撤包声明，再落本地扩展

所查为当前安装版 pi docs：`docs/packages.md` L13–17、L123–151：全局/项目包声明、按 npm 名/git URL/本地绝对路径去重（只防同一 package 的等价声明）；`docs/extensions.md` L9、L123–136：受信任的 `.pi/extensions/` 单独自动发现，支持 `/reload`。安装版 `dist/core/resource-loader.js` L542–551、L575–595 按解析路径组织加载，`dist/core/extensions/loader.js` L576–599 遍历路径实例化；不能靠相同 TS 文件名覆盖。包 HEAD 的扩展无显式替换声明。包资源与项目副本路径不同，可各加载一份，出现重复 handler/注入/门禁/记账，即使某些工具名冲突另有处理。
建议先准备好将切换的源码、脚本及配置，再结束或暂停该项目会话/关闭自动启动路径，在同一窗口先从 `~/.pi/agent/settings.json` 的 packages 撤 `../../software/pi-harness`（不动其他项 G；若另有手工 `-e` 或显式包路径，也不要同时启用），紧接着落 `.pi/extensions/`、真实脚本及 repo 来源配置；中间不要 reload 或接受新会话。不要先暴露本地源码给仍启用包的实例，也不宜撤包后长时间暴露无扩展间隙。全局撤包会影响仍依赖它的其他仓库；此事按用户退役包的决定执行时提前确认影响，不删除外包目录作为切换前提。CLI 可 `/reload` 或新开进程。pi-web 推荐切换完 `systemctl --user restart pi-web` 一次，并新开/重连会话确认只剩项目扩展；若能明确让所有相关会话完成资源 reload，则服务重启不是 pi 规范硬要求；仅刷新网页不够。当前轮未改 settings、未 reload、未重启。

**引用**：docs/reference/harness/pi-extensions.md:104、~/.pi/agent/settings.json、pi-coding-agent/docs/packages.md、pi-coding-agent/docs/extensions.md、pi-coding-agent/dist/core/resource-loader.js

<!-- pinned 2026-12-01T16:08:31Z -->

## 验证以同输入的退出码、门禁输出和记账对照为准

本轮只读，以下均为迁移执行阶段命令，未跑。先在仍加载包时用同一已知 change、同一 git base/输入，留退出码、分类、脚本输出和 ledger 新增量；本地落地后逐项对照，忽略路径、时间、回迁自身 diff 等预期变化，勿拿历史 373/0/1 当固定目标。
- `bash .pi/extensions/tests/run-smoke.sh`：025ee92b 文件头给的入口，esbuild bundle constraint-injection 回归（切档/绑定/注入/JIT/pin），再委托 `run-harness-smoke.sh`（子会话 bypass/profile/脚本预检/门禁与记账等）；退出 0，所迁 smoke 全绿。
- 串行 `bash scripts/harness/doc-impact.smoke.sh`、`bash scripts/harness/check-standards.smoke.sh`、`bash scripts/harness/constraint-digest.smoke.sh`、`bash scripts/harness/archive-readiness.smoke.sh`、`bash scripts/harness/test-patrol.smoke.sh`：退出 0，各走本地实现/fixture；定向 shell 语法可 `bash -n <受影响脚本>`。对其他受影响 smoke 逐文件执行，对已知红基线先比包版（c67fefa 提到其时 `ui-verification-trace.smoke.sh` 有既有红，不可写成此次实测或当固定失败数）。不要默认跑全量业务测试。
- `bash scripts/harness/check-standards.sh --change add-desktop-sidecar-bootstrap` 与 `bash scripts/harness/doc-impact.sh verify openspec/changes/add-desktop-sidecar-bootstrap`：同快照下每段红/绿/WARN、判定文件、退出码与原入口一致；不因 package 缺失报错，也不因误配 `harness.checks` 全段跳过。`bash scripts/harness/change-scope.sh --json`：合法 JSON `{base,paths,targets,notices}`，同输入 `domain` 目标与 cwd 不变；不需实际执行其建议测试来证明 selector 路径。
- `bash scripts/harness/constraint-digest.sh --brief --domains scheduler`：退出 0，输出 scheduler「业务约束与不变量」的 brief 红线及细节 read 指引；共享源码 `.pi/extensions/lib/constraint-redlines.ts` 被正常 bundle，无「该域红线不可用」、包路径或双份输出。
- `bash scripts/harness/archive-readiness.sh add-desktop-sidecar-bootstrap`（或选切换时仍 active 且有 tasks 的 change）：九项自查/软提醒保持原样、红项相同，无路径/找不到脚本误报；真全绿才为 0，有硬性红项为 1，参数/目录/schema 错为 2。会话用已知路径做单次增量触发，`bash scripts/harness/gate-status.sh` 能读同一 `.pi/harness/events.db`（查询成功退出 0 不等于全绿），核对缺脚本仍归档 fail-closed / selector fail-open；新会话只出现一份注入/门禁，且无新的 `project-profile` unknown-key。不清理既有 ledger 记录。

**引用**：025ee92b:.pi/extensions/tests/run-smoke.sh、scripts/harness/gate-status.sh、scripts/harness/archive-readiness.sh、docs/reference/flow/scheduler.md:96、openspec/changes/add-desktop-sidecar-bootstrap/tasks.md

<!-- pinned 2026-12-01T16:08:54Z -->
