
## 目标项目画像（公司 Java+Vue3 monorepo / Maven 多模块 / Windows）与四步路线决策

2026-11-30 用户答复（四个问题），决定后续四个 change 的范围：

## 目标项目画像（harness 的第二消费者）
- **公司项目**：Java（Maven）后端 + Vue 3 前端，**前后端同一仓库 + Maven 多模块**（根 pom 聚合子模块）。引擎的「一个仓库 / 两侧 / 各一个根」模型适用，不需要改引擎；多模块的按模块路由交给 selector 脚本（init 按模块结构生成）。
- **运行环境**：Windows（原生 Windows 与 WSL 两种都可能）；**树莓派不跑该项目**。
- **要带全套**：openspec 编排 + 归档门禁、质量门禁类扩展、子线程档位（agents + 模型路由）、约束注入 + 事实账本 / 复盘。
- **文档**：已有但结构不同 → init 必须由 agent 探查后映射（域目录 / 红线节名 / 规范文档路径），不能跑固定脚本。
- **模型供应商 / 网络**：无限制，模型路由可照搬 Syntopica 的。

## 对 Syntopica 自身的推论
- **Syntopica 不在 Windows 上用**（用户原话：没有「另一个 Windows 的 Syntopica」，开发环境只有树莓派）→ quality-gate 的 legacy Windows / WSL interop 路径对 Syntopica 是死代码，3a 可删；配置化路径保留 Windows / interop 两种执行形态供公司项目用。
- Syntopica 迁到配置化路径后可在树莓派上日常 dogfood（catch 配置化路径的真实 bug），package 里不带 legacy。

## 路线（每个一个 change）
1. **3a `migrate-syntopica-gate-to-config`**：Syntopica 的 `.pi/project.json` 加 `qualityGate`（四个静态 label 保名 + domain selector），`change-scope.sh` 输出键 `testTargets` → `targets`，schema 补通用字段（如 eslint 缓存失效、lint 编译错短路），删 legacy（含 Windows / WSL），legacy 形状的 smoke 断言**有意重写**，相应 spec REMOVED / MODIFIED。
2. **3b**：扩展与脚本里剩余的 Syntopica 专属钩子配置化 / 模板化（脚本路径、doc-impact 域、dev-process 假设、默认配置、schema 名），package 零项目专名。
3. **3c**：独立仓库 pi package，Syntopica 改为 `pi install` 消费者，全量 smoke 在消费形态下仍绿。
4. **3d**：agent 引导的 init skill + 模板 + 自检；在公司项目真跑（Windows 原生 + WSL）。

## 验收时序
Windows 真实执行验收（`mvn.cmd` 经 cmd.exe、WSL interop）只能在 3d 之后做——harness 得先能在那边加载。前两个 change（externalize-project-profile / externalize-toolchain-commands）归档时留的 A 项即指此事。

<!-- pinned 2026-11-30T14:23:44Z -->

## 3a 事实：legacy 行为可表达性对照 + env 执行语义 + 源码删除面 + change-scope 协议

## A1 legacy 独有行为 → 能否用 qualityGate 表达（基线：Q = quality-gate.ts 1695 行）
| legacy 行为 | 位置 | 结论 |
|---|---|---|
| eslint `--cache --cache-location node_modules/.cache/eslint/.eslintcache` | Q:1599-1601 | argv 原样写 |
| 会话内命中侧根直属 `eslint.config.*` → 整会话去缓存 | Q:625/794/847 状态，:975-984 检测 | **可丢弃**：eslint 10 `lint-result-cache.js:159-161` 按 `hashOfConfigFor(config)` 失效，改配置本身就会让缓存失效；legacy 只是更粗的兜底 |
| lint 输出含 `typechecking error` / `[build failed]` → 跳过同侧 vet/build/selector（未执行零记账） | `lib/gate-sample.ts:81-86`、Q:1543-1545 | **需加通用字段**：命令级 `shortCircuit: {onOutputIncludes:[…], scope:"rest-of-side"}`；丢弃的代价 = 编译失败回合 gate.check 失败从 1 条变 3~N 条、retro 分母膨胀、Pi 多耗 5-15s |
| domain 测试：`bash scripts/harness/change-scope.sh --json`（15s）只跑 `tier==="domain"`，5min 预算每条开始前比较 | Q:1556-1580 | `selector:{adapter:"json-script",script,args:["--json"],tier:"domain"}` 表达——**但键名不匹配**（见下） |
| `notices[]` | Q:1563-1567 | legacy **从未读取**（静默丢弃） |
| `GOMAXPROCS=2`、`--concurrency=2 --allow-parallel-runners` | Q:1497-1501, :1549 | 侧级 env / argv |
| 后端触发仅 `.go`（go.mod/go.sum/.golangci.yml **不**触发）；前端排除 `.md` | Q:986-999 | `trigger:{includeSuffixes:[".go"]}` / `{excludeSuffixes:[".md"]}`——**必须显式写**，漏写后端 trigger 会让 go.mod 改动触发门禁 |
| 五个账本 label：`golangci-lint` / `go vet` / `go build` / domain cmd 原文 / `pnpm lint` | — | 必须显式 `label` 保名，否则 `$.cmd` 变 `backend.lint`，`gate-status.sh:38-53` 按 cmd 分区的时间序列断档 |
| 锁文件 `cmd` 文本（命令行前 60 字） | Q:1498/:1597 | 配置化写 label 前 60 字（排查字段，可接受差异） |
| interop 故障识别 `UtilAcceptVsock` / WSL ERROR + `(wsl环境)` 标注 | Q:1274-1284、`lib/failure-classify.ts:204` | **保留**（配置化路径 WSL interop 模式仍需要；主线程纠正探路报告的「可删」） |
| `cmd.exe /C echo ok` 每回合预探 + `interop-down` 记账 + steer | Q:1023-1078 | 删（配置化从不做预探） |
| Windows 绝对路径、`cd /d … && set GOMAXPROCS=2 && …` legacy 拼法 | Q:1486-1507, :1605-1613 | 删 |

## A2 `env K=V cmd` 执行语义（实测 coreutils 9.7）
- execvp 替换进程：spawn PID == 工具 PID，与 `bash -c` 单命令同形；pi `exec.js:34-46` 的 SIGTERM→5s SIGKILL 打到工具本体
- `K=V` 之后以 `-` 开头的参数不会被 env 当选项
- 边角：侧 env 含 `PATH=…` 覆盖时，`resolveArgv0` 预解析（进程 PATH）与 env 的 execvp（新 PATH）查找结果可能不同；win32 原生无 coreutils env，但 win32 + env 走 `cmd.exe set`，不依赖 env

## A3 删除面（源码）
Q 净删 ≈300-350 行：:138 `INTEROP_PROBE_TIMEOUT_MS`；:145-157 `execPlatform`（保留平台判定给 interop 模式，删预探）；:183 `toolchainMissingText` 默认改由 requires 派生；:509-541 Q 内 `exeReachable`/`cmdExeReachable` 副本（gate-commands.ts:149-171 已有）；:625/:794/:847/:975-984 eslintCacheOff；:986-999 legacy 触发正则分支；:1023-1078 预探整块（≈56 行）；:1080-1130 工具链块去 legacy 表达式；:1274 `isInteropFailure` **保留**；:1462-1470 `if (configured)` 去门；:1472-1590 legacy 后端块（≈119 行）；:1592-1621 前端块（≈30 行）；:1691-1695 `winPath` 副本；散落 `!configured`/`configured ?:`（:962, :993-1008, :1043, :1091）。
`lib/`：`isInteropFailure` 保留；`isToolNotFound` 保留；`gate-sample.ts:81 isCompileFailure` 搬进 shortCircuit 实现；`project-profile.ts` `qualityGate:null=legacy` 改新语义；`test-scope-guard.ts` 不受影响（不消费 change-scope 输出）。

## A4 change-scope.sh 协议
现输出 `{base, paths[], testTargets[{cmd,tier}], notices[]}`（:170-183）；配置化 `parseSelectorTargets` 只认 `targets`（gate-commands.ts:463）；消费方只有 Q legacy :1559-1568（删）；`test-scope-guard.ts` / `test-assets.sh` 只在注释提及；smoke stub 22 处返回 `{"testTargets":[]}`。改输出 `targets` + 每个 target 显式 `cwd`（不再依赖「声明 selector 的侧根恰等于目标 cwd」）。tier：domain / platform / skeleton / frontend，legacy 只跑 domain。

**引用**：.pi/extensions/quality-gate.ts:1472、.pi/extensions/lib/gate-sample.ts:81、scripts/harness/change-scope.sh:175、.pi/extensions/lib/gate-commands.ts:463

<!-- pinned 2026-11-30T14:44:51Z -->

## 3a 事实：spec 逐条处置表 + smoke/文档处置表 + 依赖「节缺失=legacy」的全部位置

## A3 spec 处置表（探路盘点；主线程决策见 design D1–D8，以 design 为准）
| capability | Requirement / Scenario | 处置 |
|---|---|---|
| gate-command-config | R「门禁命令集由配置声明」末句「节缺失走 legacy」+ S「节缺失时走既有命令集」+ S「整节非法回落 legacy」 | MODIFIED：节缺失/整节非法 = **无自动门禁 + 提示一次** |
| 同上 | R「命令身份与侧归属分离」末句「legacy 登记表等价原规则」+ S「legacy 侧路由逐字节等价」 | MODIFIED 删句；REMOVED 该 Scenario |
| 同上 | R「配置化路径的执行」中与 legacy 对照的措辞、「MUST NOT 执行 legacy 的 echo ok 预探」 | MODIFIED 措辞（改为「MUST NOT 做每回合链路预探」） |
| 同上 | R「解析器与守卫按配置选择」`legacy-gate` | MODIFIED 改名 `go-toolchain` |
| 同上 | — | ADDED R「同侧命令短路」（shortCircuit） |
| gate-interop-health | R「interop 探测与门禁短路」(S×4) | **REMOVED**（echo ok 预探是 legacy 专属） |
| 同上 | R「环境故障识别与失败粘性豁免」(S×3)、R「cmd 链路失败提示显式标注执行链路」(S×3) | **MODIFIED 保留**（配置化路径 WSL interop 模式仍需要；主线程纠正探路的「整 capability REMOVED」） |
| gate-concurrency-control | R「单会话门禁资源上限」(S：限核参数 / vet 与 build 串行) | **REMOVED**（限核成为 Syntopica 配置事实 env/argv；串行由 commands 顺序保证） |
| 同上 | R「门禁命令全局互斥」、R「混合归属失败降级」 | 不动 |
| gate-toolchain-health | R「native 工具链探测与门禁短路」正文 legacy 工具集句 + windows 句；S「windows 模式不受影响」 | MODIFIED 正文；REMOVED 该 Scenario |
| 同上 | R「短路记账与环境提示」:53「MUST NOT 出现『重启 WSL』」 | MODIFIED 措辞 |
| change-scope-gate | R「quality-gate turn_end 跑影响包 go test」(S×6)（把项目命令集与触发写进引擎契约） | MODIFIED：触发与命令集由 qualityGate 决定，tier=domain 由 selector 执行 |
| 同上 | R「机器可读输出（--json）」`testTargets`、S「平台标注随宿主变化」；R「改动范围→验证命令判定」Windows 措辞 | MODIFIED（键名 `targets` + cwd；去 Windows） |
| harness-fact-log | R「门禁记账（gate.check）」:259 项目命令清单；:263 同根因短路句 + S | MODIFIED 泛化（label / shortCircuit） |
| 同上 | R「策略显著裁决统一记账」:170 interop-down 句；S「interop 探测短路被记账且不双写」；:218 措辞 | MODIFIED + REMOVED 该 Scenario |
| harness-project-profile | S「命令集节缺失时只有布局生效」 | MODIFIED（跟随新语义） |
| harness-retro-loop | :173「interop 链路故障」例子 | 措辞 |

依赖「节缺失 = legacy」的全部位置：`gate-command-config` R1 + 2 Scenario；`harness-project-profile` 1 Scenario；`gate-toolchain-health` R1；`project-profile.ts:144-152`（`PROJECT_PROFILE_DEFAULTS.qualityGate=null`）、`:646-660`（节缺失 → null 不提示）、`:176`（reasonText）；smoke `quality-gate.configured.smoke.cjs` I11（:1098-1130）、I12（:1131-1142）、I3（:1324-1328）、:131 注释。

## A3 smoke 处置表
| 文件 | 规模 | 3a 处置 |
|---|---|---|
| quality-gate.smoke.cjs（446 行） | B2 段 :335-425 | 重写 4 条、删 B2-2；fixture 写 qualityGate；router 从 `bash` 改 `env`/`go`/`golangci-lint`。≈50 行 |
| quality-gate.behavior.smoke.cjs（1381 行 / 129 checks） | 全文件 | **最大**：每 scenario 的 setup router 换形状（`cmd.exe`/`bash -c` → `env` + 直接参数），fixture 全部加 qualityGate；删 ≈23 条（A1-A5、B1-B5、C1-C5、D1-D3、I1-I3、2 个 windows scenario、B1-8 一半），其余 ≈106 条逻辑不变只换 router。≈800 行 touched |
| policy-decision.smoke.cjs :458-466 | 1 check | 「恰九处 logPolicyDecision(」→ 八；删 `interop-down` 子句 |
| quality-gate.configured.smoke.cjs（1360 行 / 187 checks） | — | I11、I12、I3、:131、I6(b) 改 ≈8 条 |
| failure-classify.smoke.cjs :81-96 | 8 checks | **保留**（isInteropFailure 保留） |
| project-profile.smoke.cjs :257 | stub | `{"testTargets":[]}` → `{"targets":[]}` |

文档：pi-extensions.md :16 表行、:48、:75、:123-129（执行矩阵含 WSL 列——保留 WSL 列，改「legacy」措辞）、:146、:152、:232-238；AGENTS.md :119「Windows + WSL 宿主必须经 Windows cmd」删；开发执行规范.md :366 核对；change-scope.sh :156 notice Windows 措辞。

## A5 迁移后树莓派日常差异（只有两项会改 gate.check 数量）
编译失败短路（不加字段则 +2~N 条失败）、后端 trigger 漏写（多跑）。其余（spawn 形状、eslint 缓存、domain 命令/预算、label、粘性/采样/归属/payload、toolchain-down 文案、锁 cmd 字段、环境故障兜底）可做到一致。

**引用**：openspec/specs/gate-interop-health/spec.md、openspec/specs/change-scope-gate/spec.md、openspec/specs/harness-fact-log/spec.md、.pi/extensions/tests/policy-decision.smoke.cjs:458

<!-- pinned 2026-11-30T14:44:51Z -->

## 3b/3c/3d 事实：扩展与脚本残留耦合清单 + pi package 资源边界 + import.meta.url 定位自带脚本

## B（3b/3c/3d 用）扩展与脚本残留耦合盘点

### B1 扩展里写死的项目事实
- **脚本路径**：`spec-gate.ts` ×11 处调用 `scripts/harness/*.sh`（archive-readiness / check-standards / check-tasks-tail / doc-impact ×2 / review-trace / constraint-digest / constraint-read-trace / diagrams-trace / ui-prototype-check / ui-verification-trace / concurrency-status / test-patrol），写死仓库相对 → 配置键 `harness.scriptDir`（缺省 `scripts/harness`）+ package 内引用（见 B3）
- **文档目录/节名**：`constraint-injection.ts:765` `walkDocs(cwd,"docs/reference/standard",2)`；`:205 RESEARCH_DIR="docs/research"`；`:1414/:1862/:1946` 「AGENTS.md 优先级宪法」文案；`lib/stage.ts:198-314 ROUTING_DOC_CATALOG` 16 条路径+节名（**需设计**：搬进配置 `routingDocs:[{path,section,stack}]`）；`lib/constraint-redlines.ts` ×1；`harness-telemetry.ts:113-125` `/docs\/reference\/flow\/([a-z0-9-]+)\.md/` 应取 domainDir
- **schema 名字面**：`lib/ui-design-gate.ts:25 UI_SCHEMA="syntopica-ui"`、`ui-design-gate.ts:15`、`check-tasks-tail.sh:76`、`ui-verification-trace.sh:350`、`ui-prototype-check.sh:38` → 改读 `openspec/config.yaml`
- **dev-process**：`lib/dev-process-scan.ts:79-88 DEV_CMDLINE_PATTERNS`（go run / go-build 缓存 / nuxt / pnpm / agent-browser）、`:285-298` pidfiles `.pi/run/{backend,front}.pgid`、`dev-process-guard.ts:297` 文案 `start-dev.sh stop` → 配置键 `devProcess.{cmdlinePatterns,pidfiles,stopCommand}`
- **缺省侧根**：`lib/project-profile.ts:144-146` `backend-go`/`front` → 3b 改「缺 stack 则两侧都不跑 + 提示」
- **本就通用**：openspec 约定路径（`openspec/changes/<x>/.openspec.yaml`、`review.md`、`tasks.md`）、`.pi/harness.json`、`TOP_KEYS` 白名单、`openspec/config.yaml` schema 读取
- `.pi/constraint-injection.json` 是 Syntopica 实例（stages 6 档指向 docs/reference、keywordDocs 10 域业务词、stackSignals nuxt/pinia/gorm/gin）→ 3d init 生成骨架版
- 12 处 `@Syntopica` 文件头标签

### B2 `scripts/harness/*.sh`（28 个非 smoke）三分类
通用 11：gate-status / change-abandon / feedback / review-trace / scenario-trace / test-assets / diagrams-trace / concurrency-status / router-discipline / merge-spec-family / split-spec-family（+browser-leak-guard 改名单元名）
项目专属 11（配置/模板）：check-tasks-tail（schema 名、尾三节）、domain-history（domainDir）、archive-readiness（聚合清单、standard 路径）、doc-impact（:128-131 写死 AGENTS.md×3 / constraints-index.md / backend-go/frontend / .frontend-before / front/.output）、constraint-read-trace、constraint-digest（已半配置化）、change-scope（路径→命令映射）、ui-prototype-check（:38 schema）、ui-verification-trace（:104 `(front|backend-go)/*.test.ts|*_test.go`、:350 schema）、harness-retro（2437 行；:1238/:1252 Go/pnpm 特征与 `# syntopica-%`）、archive-readiness
Syntopica-only 3：constraint-coverage（:53-56 包→域映射写死）、check-standards（.golangci.yml / internal 域结构 / eslint.config.js / standard 结构）、test-patrol（:157-169 分片表 7 个 domain 包、:264 `syntopica-backend/`、Go 输出解析）

### B3 pi package 能带什么 / 扩展怎么引用自带脚本
- `RESOURCE_TYPES = ["extensions","skills","prompts","themes"]`（package-manager.js:86）；agents / settings.json / model-chains.json / project.json / constraint-injection.json / harness.json / openspec config+schemas / 文档骨架 / scripts 都得 init 写
- **扩展能定位自己**：无 API（`ExtensionContext`/`ExtensionAPI` 无 package/path 字段），但 jiti 加载下 `import.meta.url` 是真实 file URL（`loader.js:503-507` `createJitiImpl(import.meta.url,…)`；实测 jiti 2.7 `import.meta.dirname` 为 undefined）
- **方案 A（推荐）**：脚本随 package，扩展用 `new URL("../scripts/x.sh", import.meta.url)` 定位，**不拷贝**；package.json `files` 白名单含 `scripts/`；脚本 cwd 用 `ctx.cwd`（项目根）
- 方案 B：走 skill（skill 可带 scripts/，由 agent bash 调）——适合人工/派发前脚本（constraint-digest、gate-status）
- 方案 C：init 拷进项目——只给**项目必须改的**脚本（change-scope / check-standards / test-patrol）
- 约束：selector 协议的 `script` 现只收仓库相对路径（`project-profile.ts:351-356`）→ 3b 要支持 package 内路径

### B4 openspec 层
`openspec/config.yaml`（schema `syntopica-ui` + 100% 项目专属 context）；`schemas/syntopica-ui/schema.yaml` 367 行中 ≈15 行含 Syntopica/docs 路径；templates ≈8 行引用；代码写死 schema 名四处。模板化总量：schema.yaml ≈15 行 + 模板 ≈8 行 + 4 处读配置 + 目录改名。

**引用**：.pi/extensions/lib/stage.ts:198、.pi/extensions/spec-gate.ts:224、.pi/extensions/lib/ui-design-gate.ts:25、dist/core/package-manager.js:86

<!-- pinned 2026-11-30T14:44:51Z -->
