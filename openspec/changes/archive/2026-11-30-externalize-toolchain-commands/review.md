# review — externalize-toolchain-commands

> 审查档：通用审查（只审不改）。基线 HEAD `064e05a2`，审未提交 diff（`.pi/` 5 文件 +2 新文件）与全部制品。
> 对照：`gate-command-config` 25 Scenario、`harness-project-profile` / `gate-toolchain-health` 两处 MODIFIED、design D1/D2/D4/D5/D7/D8/D9/D10。
> 实测命令见文末「验证记录」。发现 3 Medium / 5 Low，无 High。

### R-1 2026-11-30【Medium】配置化 native 路径：argv[0] 不在 PATH 且未声明 `requires` 时，ENOENT 被记成本会话代码失败（mine + 粘性 + [中间态] 催修）
- **状态**：已修复
- **位置**：`.pi/extensions/lib/gate-commands.ts:310`（非 win32 无 interop → `direct(argv0)` 不解析 PATH，缺失交给执行侧）；`.pi/extensions/quality-gate.ts:1202`（环境故障分支只认 `isToolNotFound` = `/command not found/i`，`lib/failure-classify.ts:216`）；`quality-gate.ts:364-368`（`run` → `gateLog` 无 ENOENT 分流）
- **问题**：配置化路径以 `pi.exec(argv[0], …)` 直接 spawn，文件缺失时 pi 的 exec 通道（`core/exec.js:89-96`）把 ENOENT 转成 `code 1` + `stderr = "spawn <exe> ENOENT"`；侧 `env` 非空时是 `env: '<exe>': No such file or directory`。两种文本都不含 `command not found`，于是走普通失败分支：`ownership=mine`、进 `stickyFailures`、每回合纯对话重跑并发「[中间态]…必须修复」steer。legacy 经 `bash -c` 的同类缺失是 `command not found` → 环境故障、不计粘性（spec `linux-native-dev-environment` / `harden-gate-native-toolchain` 的口径）。`requires` 在 spec 里是可选项，未声明就没有探测兜底。
- **证据**：实测（esbuild 临时 bundle `/tmp/rv_bundle/qgateb.cjs` + 仿 pi.exec 的 mini exec，临时仓库，PATH 指向空目录）：
  - A：`argv:["definitely-missing-exe","vet","./..."]`、无 requires → `gate.check {cmd:"backend.vet", ok:0, ownership:"mine", diag:"spawn definitely-missing-exe ENOENT"}`，纯对话回合重跑同命令（粘性），steer `quality-gate-failure: … [中间态][backend.vet (本机)] … spawn definitely-missing-exe ENOENT`
  - B：同上 + 侧 `env {GOMAXPROCS:"2"}` → `diag:"spawn env ENOENT"`，同样 mine + 粘性
  - C：同上但声明 `requires:["definitely-missing-exe"]` → 零 gate.check，一条 `toolchain-down(target backend)` + 既有 steer（对照：有 requires 时口径正确）
- **违反**：`gate-toolchain-health` MODIFIED 原文「可执行文件缺失导致的失败与命令真实失败在执行结果上不可区分」——这条原则在配置化 native 路径回潮；design D4「非 win32 无 interop 不解析 PATH（现行为）」的前提是「现行为」会产出 `command not found`，配置化路径已不成立。
- **建议**（任一即可，均不触碰 legacy 分支）：① `buildSpawn` 在非 win32 无 interop 下也对裸名 `argv[0]` 调 `resolveExecutable`，不可达返回 `rejected:"not-found"`（走既有「拒绝 + 提示一次 + 不计粘性」，同时让 D4「探测与执行共用解析结果」对 native 形态名副其实）；② 或在 `gateLog` 的 `execPlatform === "native" && isToolNotFound(output)` 分支加一个配置化专属判定（`/spawn \S+ ENOENT/`、`/^env: '\S+': No such file/`），legacy 的 `bash -c` 不会产这两种文本，零变化不受影响（failure-classify.smoke T1–T7 的既有样本也不受影响）。
- **阻断归档**：否（Syntopica 本 change 不走配置化路径；但须在 Syntopica 迁移 change / 首个外部项目前修，否则忘写 `requires` 就是粘性假失败循环）。

### R-2 2026-11-30【Medium】D9 热更新身份只比对静态 label 集：只改 `requires`（或 argv / env / cwd / timeoutMs / trigger / parser）不清工具链缓存
- **状态**：已修复
- **位置**：`.pi/extensions/quality-gate.ts:248-278`（`syncGateIdentity` 的身份 = `mode` + 两侧 `sideStaticLabels`），`:283-284`（`probeConfiguredRequires` 命中缓存即 `return`）
- **问题**：design D9 写「命令集身份变化 → 清空 sticky / reports / gateOkStates / **toolchain 缓存**」，实现把「身份」窄化为静态 label 字符串。会话中途只改 `requires`（label 不变）时 `configuredToolchain[side]` 与 `nativeToolchain[side]` 保持旧值：新加的不可达项不触发 `toolchain-down`，门禁照跑；反之删掉某项也不会重探。其余字段（argv / env / cwd / timeout / trigger / parser）每回合从 profile 副本现读，只有 requires 探测缓存是陈旧的。
- **证据**：实测（同一临时 bundle，mock exec）：T1 `requires:["go"]`（可达）→ 执行 `go vet`；T2 改为 `requires:["go","definitely-missing-xyz"]`（label 集不变）→ 下回合仍执行 `go vet`，`policy.decision` 零条（无 toolchain-down、无 quality-gate-reloaded）；T3 再改 label（`vet`→`vet2`）→ `quality-gate-reloaded(target backend)` + `toolchain-down(target backend)`。
- **违反**：design D9；tasks 2.4「profile 模式或命令集身份变化时清空 … toolchain 缓存」。
- **建议**：身份串并入 `requires.join(",")`（最小改动；其余字段本就现读无需入身份），或在 `probeConfiguredRequires` 里比对 `configuredToolchain[side]` 记录的 requires 名单与当前名单。
- **阻断归档**：否（罕见路径，但 D9 条文与实现不符应择一修正）。

### R-3 2026-11-30【Medium】配置化路径的「命令被拒绝执行 / 未知粘性键 / selector target 跨侧撞名」只 steer 不落账，偏离本仓库「fail-open 裁决记 `policy.decision`」惯例
- **状态**：已修复
- **位置**：`.pi/extensions/quality-gate.ts:316-324`（`noticeGateConfigOnce` 只 `pi.sendMessage`），调用点 `:401`（conflict）、`:413`（rejected）、`:932`（unknown）
- **问题**：spec 只写「提示一次」，steer 满足字面；但 `开发执行规范.md` §4「门禁裁决记账」要求 `block / warn / bypass / fail-open` 四类显著裁决统一追加 `policy.decision`，quality-gate 既有三处同类短路（`interop-down` / `toolchain-down` / `gate-lock-held`）都是 steer + 记账。被拒绝的命令 = 该命令本轮 fail-open 跳过，目前 harness-retro / harness-facts 完全看不到「拒绝率 / 哪些 label 被拒」，与 `docs/reference/harness/pi-extensions.md` 对 quality-gate 的「记账列」描述不一致。
- **证据**：smoke I6 (b) 断言本身：`messages.some(quality-gate-config-notice …)` 成立的同时 `polRows` 无对应行（`.pi/extensions/tests/quality-gate.configured.smoke.cjs:851-853` 只断言无 toolchain-down / interop-down，未断言拒绝是否记账）；实测 A/B/C 场景的 `policy.decision` 亦无拒绝类条目。
- **违反**：不违反 spec 字面；违反仓库记账惯例与 design D8「所有配置告警走 `warnProjectProfileOnce`」的精神（运行期告警被排除在外）。
- **建议**（不新增 `quality-gate.ts` 的 `logPolicyDecision(` 调用点，恰九处不变）：在 `lib/project-profile.ts` 的 `PROJECT_PROFILE_REASON_TEXT` 加 `gate-command-rejected` / `sticky-unknown-label` 两个 reasonCode，并提供按 `${sessionId}:${reasonCode}:${target}` 去重的 `warnGateOnce(repoRoot, sid, code, target)`（现有 `emitWarnings` 只按 reasonCode 去重，无法做到「每 label 一次」）；`noticeGateConfigOnce` 内部在发 steer 的同一边沿调它。账本 payload 仍是 `policy=project-profile, action=warn, reasonCode, target=<label>`，无自由文本。
- **阻断归档**：否（建议迁移前处理，否则首个外部项目的拒绝无从回溯）。

### R-4 2026-11-30【Low】selector target 不施加侧 `env`（Syntopica 迁移后 domain test 的 `GOMAXPROCS=2` 会丢），spec / design 均未写
- **状态**：已修复
- **位置**：`.pi/extensions/lib/gate-commands.ts:362-371`（`buildTargetSpawn` 不读 `opts.env`）；`.pi/extensions/quality-gate.ts:405`
- **问题**：静态命令经 `buildSpawn` 得到 `env K=V …` 前缀，selector target 恒为 `bash -c <cmd>`，侧 env 不生效。legacy 的 domain test 经 `runBackend` 带 `GOMAXPROCS=2`（`quality-gate.ts:1433-1446`），`tune-quality-gate-concurrency` D2 的限核对 test target 失效。spec Requirement「选择器 JSON 协议」与 D5 都没说 target 是否继承侧 env，属制品空白而非实现错。
- **证据**：smoke I8 断言 `targetCalls` 的 `args[0]==='-c'`（`quality-gate.configured.smoke.cjs:907-913`），无 env 前缀。
- **违反**：无条文可引（gap）。
- **建议**：spec D5 补一句「target 继承侧 env（以 `env K=V … bash -c <cmd>` 施加）」或明确「不继承」；若继承则 `buildTargetSpawn` 加前缀。
- **阻断归档**：否。

### R-5 2026-11-30【Low】spec / design 对执行矩阵的两处措辞与实现范围不一致
- **状态**：已采纳（spec「配置化路径的执行」与 design D4 表补写：win32 .exe 在侧 env 非空时同 .cmd 经 cmd.exe set；「元字符被拒绝」Scenario 限定 cmd.exe 形态）
- **位置**：`.pi/extensions/lib/gate-commands.ts:311-316`；`specs/gate-command-config/spec.md` Requirement「配置化路径的执行」；`design.md` D4 表
- **问题**：
  1. 实现把 **win32 + `.exe`/`.com` + 侧 env 非空** 也送进 cmd.exe 形态（`set` 注入，`gate-commands.ts:316` 的 `envEntries.length === 0` 条件；smoke `:461-463` 已断言）。spec 原文「win32 原生下的 `.exe` / `.com` 以绝对路径直接执行」与 D4 表「直接参数（绝对路径）」都没有 env 限定。实现是对的（win32 没有 coreutils `env`），但制品漏写。
  2. Scenario「参数含 CMD 元字符被拒绝」未限定「cmd.exe 形态下」；native 直接参数形态对含 `&`/`"` 的参数原样传参（无 shell，安全，不拒绝），smoke 也只在 win32/interop 下断言拒绝（`:437-439`、`:495-496`）。
- **建议**：spec Requirement 与 D4 表补「win32 `.exe`/`.com` 在侧 env 非空时经 cmd.exe `set` 注入」；Scenario 标题改「cmd.exe 形态下参数含元字符被拒绝」。
- **阻断归档**：否。

### R-6 2026-11-30【Low】loader 把同侧 label 重复也丢弃，spec / design 只写「跨侧唯一」
- **状态**：已采纳（spec 改为 label 在两侧全部命令中唯一，重名者丢弃并提示；与实现一致）
- **位置**：`.pi/extensions/lib/project-profile.ts:523-527`（`if (labelSide.has(label))`，注释「跨侧（含同侧）重复 → 后声明的命令丢弃」）
- **问题**：实现比 spec 严（同侧自定义 label 撞缺省 label 也丢），方向正确（sticky / report / gateOkStates 同键会互相消解），但 spec Requirement「跨侧 `label` 重复时后声明的命令 SHALL 被丢弃」与 D3「跨侧唯一」没写同侧。
- **建议**：spec 改为「`label` 在命令集内唯一（同侧亦不可重复）」。
- **阻断归档**：否。

### R-7 2026-11-30【Low】selector 脚本被中止（turn abort）时误记一条 `selector-failed`
- **状态**：已修复
- **位置**：`.pi/extensions/quality-gate.ts:385-392`（`r.code !== 0` / `catch` 一律按脚本失败处理）
- **问题**：pi.exec 对 abort 返回 `code 143`（`core/exec.js:110-118`），当前逻辑把用户中止也当成「脚本非零」→ `warnProjectProfileOnce("selector-failed")`；legacy 同情形（`:1476-1503`）静默 fail-open 零记账。
- **建议**：`exec` 返回后若 `d.signal?.aborted` 直接 `return`，不提示。
- **阻断归档**：否。

### R-8 2026-11-30【Low】smoke I8 预算用例 `budgetMs: 1` 依赖真实时钟，理论上有假红窗口
- **状态**：已修复
- **位置**：`.pi/extensions/tests/quality-gate.configured.smoke.cjs:948-962`
- **问题**：`deadline = Date.now() + 1` 与首条 target 的 `withinBudget` 比较之间若有 ≥2ms 调度停顿，首条也被跳过，断言 `bash -c` 恰一次失败。树莓派上概率低但非零。
- **建议**：`budgetMs` 放到 50、target 延时 200ms，或给 `runConfiguredGate` 注入 `now` 函数。
- **阻断归档**：否。

### R-9 2026-11-30【Low】同侧静态 label 与 selector target 的 `cmd` 原文撞名时共用 sticky 键
- **状态**：已修复
- **位置**：`.pi/extensions/quality-gate.ts:305-313`（`registerTargetLabel`：`known === side` 返回 true 不拒绝）
- **问题**：target 的 cmd 原文恰等于同侧某静态 label（如静态 `label:"go vet"` + target `"go vet"`）时两者共用 `stickyFailures` / `failureReports` / `gateOkStates` 键：target 转绿会清掉静态命令的粘性，反之亦然。跨侧撞名已丢弃 + 提示，同侧未处理。
- **建议**：同侧撞名同样丢弃 + 提示（与 R-6 口径一致），或在 spec 写明「target cmd 不得与静态 label 同名」。
- **阻断归档**：否。

## 已核对无发现

- **legacy 零行为变化（19 hunk 逐条，见下表）**：`git diff -U0 HEAD -- .pi/extensions/quality-gate.ts` 全部 22 行删除行都有 legacy 等价分支；两条 toolchain-down steer 改模板串后代入缺省值与 HEAD **逐字节相同**（脚本比对：`sub(cur) === head` 为 true；HEAD 中被替换的 CJK 字面量恰这两条）；`extractFailurePaths` 的 4 个 legacy 调用点都不传 `parser` → ctx 仍为 `{repoRoot, sessionId}`；`syncGateIdentity` legacy 下首次只登记、之后 `changedSides=[]` 直接返回，不碰 sticky / reports / gateOkStates / nativeToolchain、零记账；`resetGateCommandState` 只动 6 个新模块级状态。
- **硬约束**：五个改动文件 import 只有 `node:*` / `@earendil-works/pi-coding-agent` / `./`、`./lib/`（无第三方）；`grep -c "logPolicyDecision(" quality-gate.ts` = 9；`git diff HEAD -- .pi/extensions/tests/` 除 `run-harness-smoke.sh` 外零改动；`.pi/project.json` 键为 `["stack","ignorePaths"]`。
- **smoke**：`bash .pi/extensions/tests/run-smoke.sh` → exit 0，1427 ✅ / 0 ❌ / 13 SMOKE OK（configured smoke 176 项）；真实账本 `policy='project-profile'` 行数跑前后 2 不变；bundle 已由脚本清理；`gate.lock` 无残留。
- **解析器 legacy 不变**：HEAD 与工作树两份 `failure-classify.ts` + `project-profile.ts` 分别 import，20 个样本（空串 / `# pkg` / `FAIL pkg [build failed]` / vet 冒号 / golangci / eslint stylish / 整行裸路径 / 裸文件名 / `--- FAIL` / 绝对路径 / 时间戳前缀 / 多行 / 带 ctx / 不带 ctx）结果 0 diff；`generic-path` 方括号 / 冒号 / `FAIL <path>` 命中，`Class.method:12`、URL、版本号不命中。
- **test-scope-guard `off` 入口**：位于粗筛（含 `go test` 且 `...`）之后、`resolveRepoRoot`（async `pi.exec git rev-parse`，单 cwd 缓存）之后——只有通过粗筛的命令才付这笔 git，Java 项目几乎不会命中；`off` → 直接 `return`，无 `policy.decision`、无 `ui.notify`（该扩展只走 `ctx.ui.notify`，I10 的 `notes.length===0` 覆盖完整）。
- **loader 校验**：缺 id / argv+selector 并存 / 皆缺 / cwd `../x`、`/abs/x` / `timeoutMs` 300000、180001 / kind 非法 / argv 空、非字符串数组 / id 重复 / id 非法字符 全部丢弃 + 定位路径（smoke `:189-240` 逐条断言）；`180000` 接受；`cwd "."` → `""`；`qualityGate: null` 走「不是对象 → legacy + 提示一次」，与 spec「整节非法」一致，「节缺失」专指 `undefined`（零提示，I12 断言）；env key 正则 + value 字符串；`requires` 元素含空白 / 分隔符被丢弃。
- **拒绝字符集**：cmd.exe 形态对 `cwdArg` / 每个 `K=V` / `fileArg` / 每个 arg 逐项 `CMD_META_RE`（`gate-commands.ts:337,341,344,345`），env key 另查 `ENV_KEY_RE`；12 个样本（`& " % ^ | < > \n ! ( ) \r`）全拒绝（smoke `:437-439`）；拒绝后 `continue` 不落 `gate.check`、同侧其余照常（`quality-gate.ts:410-417`）。
- **buildSpawn 决策序**：win32 下不可能出现 native 类型（`resolveExecutable` 只回 PATHEXT 四种、`resolveDirectPath` 非 PATHEXT 扩展回 null）；interop + native → 直接参数（smoke `nat`）；`resolved` 缺该名 → 重新 `resolveExecutable`（smoke `reuse` / `reUse`）；`cd /d` 目录含空格作独立项由执行通道加引号（smoke `space`）。注：「探测与执行共用解析结果」对 **native** 形态是名义上的（`file = argv[0]`，由 spawn 再走同一 PATH；spec Scenario「直接参数执行」原文即如此），Windows 类型才真正用 `exe.file`。
- **侧登记表 / 账本 / toolchain-down / echo ok**：`routeStickySides(…, null)` 与 `c !== "pnpm lint"` / `has("pnpm lint")` 等价（代码 + I3）；`$.cmd` = label，payload 字段集与 legacy 相同（I1 逐键断言）；`toolchain-down` 复用 `:1024-1062` 两处既有 `logPolicyDecision` 落点、`target` 为侧名、`requires` 空 → `checkRequires([])` 恒可达不短路；I6 (b) 在 mock PATH 含 `cmd.exe` 时断言零 `cmd.exe` 调用、零 `interop-down`（配置化不进 windows 模式）。
- **制品**：proposal 头 `ui-impact: none` / `diagrams: full(…)` 齐全（`constraint-domains` 按 brief 纯工具链可省）；tasks 尾三节齐，`check-tasks-tail.sh` → `✓`；`openspec validate externalize-toolchain-commands` → valid（3 条「Requirement 过长」WARNING 为仓库既有风格）；`design-diagram.md` 与 D1 分流一致；D4 修订后 spec / design / 实现三者除 R-5 两处措辞外一致；`targets` vs Syntopica `testTargets` 已在 design Risks 记录。
- **smoke 质量**：I1–I12 断言均为精确形状 / 账本行 / steer 文本，mock router 对未预期命令 `throw`（多余调用会被捕获）；接线段 PATH 整替换在 `withPath` 的 `finally` 还原并末尾断言（`:908`），段内无需真实二进制（git 走 mock、其余走 node:fs / node:sqlite），宿主 PATH 变化不影响结果；I9 用同一输出在 `generic-path` / `legacy-gate` 下对照（前者零 `go-mod-missing`、后者一条 + `attribution-degraded`），是真正有区分度的断言。

## Scenario 覆盖对照（gate-command-config 25 条 + 2 处 MODIFIED）

| # | Scenario | 实现证据 | smoke 证据 | 备注 |
| --- | --- | --- | --- | --- |
| 1 | 节缺失时走既有命令集 | `:889-890` `configured=false` | I12 + 既有 smoke 全绿 | |
| 2 | Java + Vue 3 声明命令集 | `label = where`（`project-profile.ts:505`） | 求值 `:147`；执行层由 I1（go vet / 自定义 label）覆盖 | mvn 成功执行的正向用例未单测（I5/I6 都是缺 mvn / 被拒） |
| 3 | 自定义 label 落账 | 同上 | I1（`$.cmd='eslint'`，steer 含 `[eslint (本机)]`） | |
| 4 | 触发范围由配置决定 | `compileTrigger`（`gate-commands.ts:394-409`） | 纯函数 `:321`；集成 I7 / I9 只覆盖「未声明 = 全纳」 | `includeSuffixes`/`includeNames` 无集成用例 |
| 5 | 命令非法被丢弃 | `resolveGateCommand` | `:189-240`（13 例） | |
| 6 | 整节非法回落 legacy | `:611-620` | 纯函数 `:242-256` + I11（legacy 命令真跑 + 一条 invalid-quality-gate） | |
| 7 | 命令集为空的侧不跑门禁 | `configuredTriggerHit` `:295` | I7 | |
| 8 | 前端失败不唤醒后端 | `routeStickySides` | I2 | |
| 9 | 未知 label 不唤醒 | `:926-935` | 仅纯函数 I3 | 集成路径「正常流程不可达」（D9 先清），未造违例 |
| 10 | legacy 侧路由逐字节等价 | `:316-322` `labelSide===null` | I3 + behavior smoke 粘性复检 | |
| 11 | 禁用前端清掉该侧全部粘性 | `:862-869` + `clearGateSideState` | I4 | |
| 12 | 直接参数执行 | `gate-commands.ts:303-310` | 纯函数 `:379-391` + I1 | |
| 13 | 工具链缺失整侧短路 | `probeConfiguredRequires` + `:1006-1014` | I5 | |
| 14 | Windows .cmd 经 cmd.exe | `:316-346` | 纯函数 `:420-432`（形状） | 真实执行 9-A |
| 15 | WSL 经 cmd.exe + cd /d | 同上 + `winPath` | 纯函数 `:472-497` + I6(b)（interop-path 拒绝） | |
| 16 | cmd.exe 形态下的环境变量 | `:339-342` | 纯函数 `envC` | |
| 17 | 参数含元字符被拒绝 | `:337-345` | 纯函数 `:437-439` / `:495-496` | 「同侧其余照常」无集成用例（I6 单命令）；见 R-5 |
| 18 | 探测与执行解析一致 | `opts.resolved` 复用 | I6(a)(b) + 纯函数 `reuse` | native 形态名义上成立（见上） |
| 19 | 超时上限 | `GATE_COMMAND_TIMEOUT_MAX_MS` | `:189-240`（180000 接受 / 180001 丢弃） | |
| 20 | 按 tier 过滤执行 | `parseSelectorTargets` | I8 | |
| 21 | 选择器失败不猜 | `:385-392` | I8（非零 + 非法 JSON） | |
| 22 | 方括号行号被归因 | `extractGenericPathLine` | 纯函数 `:553` + I9 | |
| 23 | 非 Go 输出不触发 go.mod 提示 | `:384-387` 提前 return | I9（对照 legacy-gate） | |
| 24 | 守卫关闭 | `test-scope-guard.ts:102` | I10 | |
| 25 | 守卫缺省不变 | 同上 | I10 + policy-decision smoke | |
| M1 | harness-project-profile「命令集节缺失时只有布局生效」 | `TOP_KEYS` + `raw===undefined → finish(null)` | `:123` + I12 | |
| M2 | gate-toolchain-health「配置化路径按 requires 探测」 | `probeConfiguredRequires` | I5（requires 空侧不探测由 I4/I7 隐含） | |

## legacy 零变化逐 hunk 判定（`git diff -U0 HEAD -- .pi/extensions/quality-gate.ts`）

| # | 位置 | 类别 | legacy 判定 |
| --- | --- | --- | --- |
| 1 | :105 import | ④ | 加 import / type，无行为 |
| 2 | :163 +260 行 | ④ | 新模块级状态与 7 个新函数，仅 `routeStickySides` 被 legacy 调用且 `labelSide=null` 分支等价旧规则 |
| 3 | :728 `resetGateCommandState()` | ④ | 只清新状态 |
| 4 | :778 同上 | ④ | 同上 |
| 5 | :858 `syncGateIdentity(profile, …)` | ① | legacy：首次登记、之后 no-op、零记账（代码路径核对） |
| 6 | :863 前端禁用清理 | ② | 遍历 sticky∪reports，`routeStickySides([key], null).frontend` ⇔ `key === "pnpm lint"`，恰等价原两行 delete（迭代副本，删除安全） |
| 7 | :889 `gateSet` / `configured` | ① | 纯赋值 |
| 8 | :900 `!configured &&` | ① | legacy 恒 true |
| 9 | :917-935 触发 + 粘性路由 | ②③ | else 分支与原表达式同形；`stickySide.backend/frontend` ⇔ `some(c !== "pnpm lint")` / `has("pnpm lint")`；`unknown` 在 legacy 恒空，循环体不执行 |
| 10 | :937 `isBackend/isFrontend` | ② | 同义 |
| 11 | :950 注释 | ④ | — |
| 12 | :958 `&& !configured` | ① | legacy 恒进原分支 |
| 13 | :1006 `if (configured) {probe}` + `|| configured` | ①③ | legacy 不探测；条件退化为 `execPlatform === "native"` |
| 14/15 | :1036 / :1059 steer 模板串 | ② | 代入缺省 `go / golangci-lint` / `pnpm` 后逐字节相同（脚本比对） |
| 16 | :1166 `gateLog` 第 5 参 | ③ | 可选参，4 个 legacy 调用点都不传 |
| 17 | :1235 `extractFailurePaths` ctx | ③ | `parser` undefined → `{repoRoot, sessionId}` |
| 18 | :1386 `if (configured) {…}` + `isBackend && !configured` | ① | legacy 跳过新块，原块条件不变 |
| 19 | :1509 `&& !configured` | ① | 同上 |

`failure-classify.ts`：`generic-path` 在 `resolveGoFacts` 定义之前 `return`，`const text` 仅上移；`test-scope-guard.ts`：+1 行入口 `return`，缺省 / `go-test` 不命中。

## 总评

- **能否归档**：可以归档。legacy 零行为变化成立（19 hunk 逐条等价 + 1427 项 smoke 全绿 + 真实账本不变），硬约束四项全过，25 个 Scenario 全部有实现证据、23 个有 smoke 证据（#9 未知 label 仅纯函数、#4 的显式 trigger 仅纯函数）。
- **必须先修的条目**：无阻断项。建议归档前顺手处理 R-5 / R-6（纯制品措辞，改 spec/design 即可）；R-1 / R-2 / R-3 不阻断本 change，但须在「Syntopica 迁移到配置化路径」那个 change 开工前落地（R-1 否则忘写 `requires` 即粘性假失败循环，R-3 否则拒绝率无从回溯）。
- **legacy 零变化一句话**：成立——所有 legacy 可达分支在 `configured=false` 下与 HEAD 逐表达式等价，两条改为模板串的 steer 代入缺省值后逐字节相同，`syncGateIdentity` / `resetGateCommandState` 在 legacy 下不触碰任何既有状态、零记账。
- **已知未做**（不计缺陷）：文档任务 7、tasks 4.x / 5.x / 8.4 / 8.5 / A / B 未勾；Windows 真实执行只断言形状；Maven 冷启动 180s 上限已在 Risks。

## 验证记录

- `git diff -U0 HEAD -- .pi/extensions/quality-gate.ts`（19 hunk，22 行删除行逐条对照）；`git diff HEAD -- .pi/extensions/tests/`（仅 `run-harness-smoke.sh`）
- 脚本比对 HEAD vs 工作树：两条 toolchain-down steer 代入缺省值后 `=== true`；HEAD 消失的 CJK 字面量恰 2 条
- `/tmp/rv_fc_cmp.mjs`：两份 `failure-classify.ts`（HEAD / 工作树）20 样本 `diffs=0`；`generic-path` 9 样本
- `grep -c "logPolicyDecision(" .pi/extensions/quality-gate.ts` → 9；五文件 import 清单；`.pi/project.json` 键 `["stack","ignorePaths"]`
- `cd .pi/extensions/tests && bash run-smoke.sh` → exit 0，1427 ✅ / 0 ❌ / 13 SMOKE OK（47s）；configured smoke 176 项；真实账本 `policy='project-profile'` 2 行不变
- 临时 esbuild bundle `/tmp/rv_bundle/qgateb.cjs` + 仿 `core/exec.js` 的 mini exec 驱动：ENOENT 三场景（R-1）、requires 热更新三回合（R-2）——结果见各条证据；临时 bundle / 仓库已删除
- `bash scripts/harness/check-tasks-tail.sh openspec/changes/externalize-toolchain-commands` → `✓`；`openspec validate externalize-toolchain-commands` → valid（3 WARNING：Requirement 过长）
