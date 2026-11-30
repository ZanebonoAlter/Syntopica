
## quality-gate 命令集全貌 + 账本协议 + sticky 同键（label 兼顾名/分组键/侧标记）

2026-11-30 探路结论（只读核对基线 064e05a2）。Q = `.pi/extensions/quality-gate.ts`。

## 命令集全貌
门禁启动条件 = **该侧本轮路径触发 或 该侧有粘性失败**（不是每条命令各自判）；两侧都触发先后端后前端。
| 侧/kind | `gate.check` 的 `$.cmd` | native 实际命令 | 备注 |
|---|---|---|---|
| backend/lint | `golangci-lint` | `golangci-lint run --allow-parallel-runners --concurrency=2 ./...` | 非零且输出含 `typechecking error` / `[build failed]` 才短路其余后端命令（Q:1074-1115，gate-sample.ts:75-84） |
| backend/vet | `go vet` | `go vet ./...` | Q:1112-1124，非零不阻止 build |
| backend/build | `go build` | `go build ./...` | Q:1116-1124 |
| backend/test | 每条 target 的 `t.cmd`（如 `go test -short ./internal/reader/...`） | 同名 shell 串 | 调 `bash <repoRoot>/scripts/harness/change-scope.sh --json`（15s），只执行 `tier==="domain"`，串行，5 分钟预算在**每条开始前**比较不硬取消；跳过的无 gate.check（Q:1126-1157） |
| frontend/lint | `pnpm lint` | `pnpm exec eslint . --cache --cache-location node_modules/.cache/eslint/.eslintcache` | 命中过前端根直属 `eslint.config.*` 后本会话改跑无缓存 `pnpm exec eslint .`（Q:598-611, 1161-1190） |

执行包装：后端 native = `pi.exec("bash",["-c","GOMAXPROCS=2 <主体>"],{cwd: repoRoot/backendRoot, timeout:120000})`；Windows = `cmd.exe /C "cd /d <winPath(repoRoot)>/<B> && set GOMAXPROCS=2 && <主体>"`（绝对 exe 路径 `C:\Users\Admin\go\bin\golangci-lint.exe` / `D:\tool\Go\bin\go.exe` 是机器专属，Q:1073-1119）；前端同形无 GOMAXPROCS。typecheck/test:unit/build **不**由门禁执行。

## 账本协议（gate.check）
`gateLog(cmd, code, ms, output)` 的 `cmd` 实参 = 上表的 `$.cmd`，**是显示名兼历史分组键，不是实际执行串**。payload 字段只有：`cmd, phase:"turn_end", ok: code===0, ms, diag, [ownership], [flip:true], [sampled:true,n]`。无 `label/code/out/cwd/side/kind`。失败全记，成功按 gate-sample 采样（lib/gate-sample.ts:12-72）。

## sticky / 报告 / 采样同键
`stickyFailures`、`failureReports`、`gateOkStates` **都以同一个 label 字符串为 key**（Q:274-312, 848-866, 890-897）。`failureReports` 值 `{fp, rounds, foreign, mixed?}`，指纹 = `normalizeDiagFingerprint(truncateDiagGate(output), repoRoot)`。转绿行：同 key 本次 code===0 → 删 sticky；有 report 才删并发 `✓ [<cmd><链路>] 已转绿`（Q:859-867, 1192-1214）。账本 `flip` 与转绿行不是一回事；`[回归]` 按 key 本会话曾绿。锁文件 `cmd` 另一套：初始写侧名，执行前写未包装主体前 60 字符，前端固定 `pnpm exec eslint`（Q:261-268, 759-765）。锁 TTL 180s（Q:191-193）。

**引用**：.pi/extensions/quality-gate.ts:625、.pi/extensions/quality-gate.ts:847、.pi/extensions/quality-gate.ts:1057、.pi/extensions/lib/gate-sample.ts:12

<!-- pinned 2026-11-30T03:09:33Z -->

## 侧归属判断点全表 + toolchain/interop 状态机 + test-scope-guard 分类器性质

Q = `.pi/extensions/quality-gate.ts`，G = `test-scope-guard.ts`。两种「归属」要分开：**命令属于哪侧** 与 **失败路径属于本会话还是外部**；后者只影响是否加 sticky，不决定命令的侧。

## 侧归属判断点（改造核心）
| 判断点 | 现读什么 | 行 |
|---|---|---|
| 入口快照 | edit/write/bash/apply_patch 任一，或 `stickyFailures.size>0`（只读 bash 也算） | Q:113, 540-546 |
| 前端禁用清理 | `frontendRoot===null` 时删 key `"pnpm lint"` 的 sticky/report | Q:575-584 |
| 后端 trigger | `^<backendRoot>/.*\.go$`（go.mod/.golangci.yml 不触发） | Q:613-622 |
| 前端 trigger | `^<frontendRoot>/` 且非小写 `.md`；两侧分别判；`ignorePaths` 不参与 trigger | Q:615-624 |
| eslint cache 归属 | 只看前端根直属 `eslint.config.*`，会话级布尔 | Q:598-611 |
| **粘性侧路由** | `c !== "pnpm lint"` 一律后端；`has("pnpm lint")` 才前端 | **Q:625-632** |
| CMD 可执行侧 | 入选侧 ∩ 侧根安全检查；仓库根不安全两侧早退 | Q:644-658 |
| native 可执行侧 | `nativeToolchain.backend/frontend` 整侧短路，`target` 为侧名 | Q:695-748 |
| 调度/锁/cwd | `isBackend/isFrontend` → 锁名 `gate:backend[+frontend]` / `gate:frontend` | Q:759-777 |
| 失败路径形态 | `expandSideForms` 先 backend 前缀再 frontend；Go 包锚点读 go.mod | Q:347-369, 810-826 |
| 加 sticky 条件 | 环境/外部失败不新增也不删旧；mine/mixed/降级新增 | Q:847-1033 |

## toolchain / interop 状态机
1. 子线程先退（至多一条 `bypass/child-session`）；主会话无代码工具且无 sticky 立即退（Q:503-546）。
2. 平台身份会话内只判一次：`process.platform==="win32"` 或 PATH 可访问 `cmd.exe`/`cmd` ⇒ windows，否则 native；`exeReachable` 是 `accessSync` 扫 PATH（Q:127-176, 644-650）。
3. Windows 健康不缓存：每回合 `cmd.exe /C echo ok`（2s，不查 stdout）；失败 ⇒ 本轮两侧 fail-open + 一条 `interop-down` + steer，sticky 保留，**不给被跳过的新改动补重试**（Q:644-686, 751-778）。
4. native 按侧懒探测缓存：后端 `go && golangci-lint`，前端 `pnpm`；只用于整侧短路 + 首次 `toolchain-down` 记账/steer（`target:"backend"|"frontend"`）；Windows 不走（Q:688-748）。
5. 执行中兜底：Windows 输出含 `UtilAcceptVsock`/WSL ERROR、native 含 `command not found` ⇒ 记 gate.check 但无 ownership、不加 sticky、不改探测缓存（Q:848-884, 1034-1053）。
6. 纯对话仍唤醒探针的条件：清理后仍有 sticky（任意后端 label 或未禁用的 `pnpm lint`）；孤儿 domain sticky 可持续唤醒整侧（Q:540-546, 575-584, 613-659）。

## test-scope-guard 是文本分类器（不是 includes 即拦）
- 通道：`bash` 的 `input.command` / `ctx_execute(shell)` 的 `code` / `ctx_batch_execute` 的 `commands[]`；粗筛含 `"go test"` 且 `"..."`（G:85-105）。
- 唯一 `full` 条件：剥修饰（timeout/env/nice/command/X=Y）后首两 token 恰为 `go` `test`，参数有独立裸 `./...` 或 `...`，**生效 cwd 等于后端根**（G:324-363）。flag 跳过表 G:49-54。`soft`（默认）只提醒；`hard` 才 block；`off` 入口放行（G:37-63）。
- 豁免：原文含 `# archive-gate` / `# allow-full-test` 或会话近 15 条命中 `/归档|§11|archive|验证节|pre-push|依赖变更|建议全量/`（G:39-46, 107-121）。reasonCode `full-go-test`。
- 无 pnpm/mvn/gradle/vitest 规则；cwd 比较已读 profile.backendRoot（G:411-449）。

**引用**：.pi/extensions/quality-gate.ts:613、.pi/extensions/quality-gate.ts:644、.pi/extensions/quality-gate.ts:688、.pi/extensions/quality-gate.ts:751

<!-- pinned 2026-11-30T03:09:33Z -->

## 下游 label 依赖表 + 解析器结构（无注册表）+ smoke 硬护栏（含九处 logPolicyDecision 源码形状断言）

## 下游对 `$.cmd` label 的依赖（改 label = 断历史）
- `scripts/harness/harness-retro.sh`：按 `$.cmd` 汇总、按 `(session_id, cmd)` 判曾绿变红/热段/红→绿耗时（:693-704, 786-788, 1203-1233, 1275-1295, 1455-1463, 1610-1612）；从 cmd 找 `internal/` 提取 domain（:1265-1273）；对 diag 匹配 Go 编译/测试/lint 特征（:1235-1263）。无 `cmd='pnpm lint'` 精确筛选。
- `scripts/harness/gate-status.sh`：以 `$.cmd` 分区取最新一条（:34-53, 71-83）。
- `scripts/harness/concurrency-status.sh`：直接打印 `$.cmd` / `$.ok`（:180-191）。
- `session-rollup.ts` / `harness-telemetry.ts` **不消费** gate label。
- `failure-classify.ts` / `gate-sample.ts` 匹配**输出**不收 label。
- `change-scope.sh`：生成 `go test -short ./internal/<d>/...`（tier domain）、`go vet/build ./...`、`pnpm lint` 等；**写死 `backend-go` / `front`**（:13-21, 113-158），输出 `{cmd, tier, cwd}` JSON 协议（:202-205）。
- `test-patrol.sh`：另一套栈专用执行/解析（`go test -short` 分片、`pnpm test:unit --maxWorkers=2`、进程名匹配 go build/golangci/pnpm build），未随命令集移植（:157-186, 388-413）。
- 其它栈耦合：`dev-process-scan.ts:81-85` 匹配 Go 产物与 `pnpm dev`；`check-standards.sh:119-149` 查 `.golangci.yml`/Go 目录/ESLint 配置；`doc-impact.sh:165`。

## 解析器结构（lib/failure-classify.ts，F）
| 规则 | 入口 | 边界 |
|---|---|---|
| Go test/vet 包锚点 | `GO_PKG_ANCHOR_RE` F:240，包行分支 F:326, 357-367；`goPkgToDirPrefix` F:243 只接受 runtime module 子包 | 命中 `#`/`FAIL` 分支后不再扫该行文件锚点；非 Go 的 `FAIL …` 会撞上并可能误发 `go-mod-missing` |
| golangci/vet 文件定位 | `FAILURE_PATH_ANCHOR_RE` F:232，扫描 F:369-374 | 通用 `path.ext:LINE[:COL]`，不看工具名 |
| ESLint stylish | `FAILURE_PATH_LINE_RE` F:236，F:376 整行裸路径兜底 | |
| tsc / Maven `file.java:[l,c]` / `ELIFECYCLE` | **无专用入口** | 不能指望给出归属路径 |
| 归因与分类分离 | `extractFailurePaths(output, ctx)` 与 `classifyFailureOwnership({paths,mine,foreign})`（F:381-466）分开 | 可只归因不分类 |
| 可插入点 | Q:908-917 调用处；ctx 现只有 `repoRoot/sessionId` | **无注册表**；新适配器不要无条件先试 Go 包锚点 |

## smoke 硬护栏（一字不能动）
- `quality-gate.smoke.cjs`：:394-402 Go 类≥3 条且全以 `GOMAXPROCS=2 ` 开头、含 `--concurrency=2 --allow-parallel-runners`；:379-403 vet/build 串行；:409-419 `cmd.exe` 每条 `args[1]` 匹配 `cd /d <路径>/backend-go && set GOMAXPROCS=2 && `；:424-433 含 `eslint` 的 bash 调用恰一条、含完整 cache 参数、不含 GOMAXPROCS；:104-112 哨兵字面。
- `quality-gate.behavior.smoke.cjs`：:150-172 账本 `payload LIKE '%pnpm lint%'`；:298-383 mock 按执行串 `golangci-lint` 计重跑、三件套 `opts.cwd` 以 `backend-go` 结尾；:395-482 `toolchain-down` 账 `target:"backend"`；:584-783 转绿/外部提示含 `golangci-lint`、`foreign-breakage.target==="golangci-lint"`、`concurrent-mixed.target`；:827-903 锁名 `gate:backend`；:1234-1247 `json_extract(payload,'$.cmd')` 精确 `r.c===cmd`：`golangci-lint`→mine、`go vet`→foreign、`go build`→mixed；:1323-1351 selector mock 返回 `{"cmd":"go test -short ./internal/reader/...","tier":"domain"}`，外部提示含完整 cmd。
- `policy-decision.smoke.cjs`：:223-443 全量判定 fixture 全是 `go test ./...` 字面；:339-373 `reasonCode==="full-go-test"`；**:458-466 源码形状：`quality-gate.ts` 中 `/logPolicyDecision\(/g` 恰九处** + 匹配 `interop-down`/`toolchain-down`/`child-session`/`gate-lock-held`/`concurrent-mixed`/`attribution-degraded`/`"quality-gate"` 字面——**新增一个 `logPolicyDecision(` 调用点即红**；配置告警须走 `lib/project-profile.ts` 的 `warnProjectProfileOnce`。
- 多处 mock 只认 `git diff/ls-files/rev-parse`、`bash`/`cmd.exe`、`echo ok`、`change-scope`，再按 `golangci-lint`/`eslint`/`vet`/`build` 分流——换执行器不触发同一 fixture 分支。
- 无对 `go vet ./...` 整串相等断言；无 typecheck/test:unit 自动执行正向断言。

**引用**：.pi/extensions/tests/policy-decision.smoke.cjs:458、.pi/extensions/lib/failure-classify.ts:232、.pi/extensions/lib/failure-classify.ts:240、scripts/harness/harness-retro.sh:693

<!-- pinned 2026-11-30T03:09:33Z -->

## externalize-toolchain-commands 第一波 API 契约（第二波接线按此）

> 第一波（tasks 1.1/1.2/1.3/2.5）落地后的接线契约。quality-gate.ts 本波未动（logPolicyDecision( 仍 9 处）。

## project-profile.ts（求值层，纯函数）
- `ProjectProfile` 新增 `qualityGate: GateCommandSet | null`（null = legacy）与 `testScopeGuardAdapter: "go-test" | "off"`；`PROJECT_PROFILE_DEFAULTS` 同步；`cloneProfile` 深拷贝命令集（含 `labelSide` Map）。
- `resolveGateCommands(raw: unknown, opts: {backendRoot: string; frontendRoot: string | null}): {gate: GateCommandSet | null; invalid: string[]; unknown: string[]; warnings: ProfileWarning[]}`（:599）。节缺失（undefined）→ gate null 零提示；整节非法（非对象 / sides 非对象 / qualityGate 为 null）→ null + `invalid-quality-gate`（target `qualityGate` / `qualityGate.sides`）；命令级非法丢弃 + target `<side>.<id>.<field>`（缺 id 用 `<side>.commands[<i>]`，label 重复 target 为 `<side>.<id>`）；侧级非法 target `<side>.<field>`；无该侧（frontendRoot null）却声明命令 → 整侧 commands [] + target `<side>`。所有 invalid 合并成**一条**提示（target 逗号拼接，normalizeDecision 截 120 字符）。配置内未知键走 `unknown-key`（与顶层合并为一条）。
- `GateCommandSpec` 是判别联合 `{selector: null, argv: string[]} | {argv: null, selector: GateSelectorSpec}`；`cwd` 已规范化（缺省 = 侧根字符串，`""` = 仓库根），`timeoutMs` 缺省 120000。`GateSideSpec = {side, root: string|null, commands, trigger: GateTriggerSpec|null, requires, env, parser}`；`GateSelectorSpec = {adapter:"json-script", script, args, tier: string|null, timeoutMs(15000, ≤30000), budgetMs(300000)}`。
- `normalizeGateDir(raw)` 导出（:304）：`.`/`./` → `""`；复用 isCommandSafeStackPath + normalizeRepoRelativeDir。
- reasonCode 类型集合：`PROJECT_PROFILE_REASON_TEXT`（:166，code → 文案）+ `ProjectProfileReasonCode`；新增 `invalid-quality-gate` / `invalid-test-scope-guard`（brief 未列，testScopeGuard 非法专用）/ `quality-gate-reloaded` / `selector-failed`（后两者本波只入集合，第二波经 `warnProjectProfileOnce(repoRoot, sid, code, target?)` 发）。

## gate-commands.ts（运行时纯函数，不执行进程）
- `compileTrigger(trigger: GateTriggerSpec | null | undefined): (sideRelPath: string) => boolean`（:369）：输入侧相对路径（`/` 分隔，剥 `./`，反斜杠归一）；include = suffix endsWith ∪ 侧根直属名（不含 `/`）− exclude；无 include / null = 全纳。
- `checkRequires(names: readonly string[], opts?: {platform?, interop?, path?, pathext?}): {missing: string[]; resolved: Record<string, {file, kind} | null>}`（:200）。kind ∈ `native|exe|com|cmd|bat`。win32 只按 PATHEXT（缺省 .COM;.EXE;.BAT;.CMD）；非 win32 先同名 X_OK（native），找不到且 interop 再 PATHEXT。interop 缺省 = 非 win32 && `cmdExeReachable({platform, path})`（:137，与 quality-gate 现有判定同语义；`exeReachable(name, opts)` :122 = 现有 X_OK 扫描同形，第二波可切换）。
- `buildSpawn(input: {argv: readonly string[]; cwd?: string|null; timeoutMs?: number|null}, opts: {repoRoot; sideRoot; env?; platform?; interop?; resolved?; path?; pathext?}): SpawnSpec | {rejected:"not-found"} | {rejected:"cmd-metachar", arg} | {rejected:"interop-path", path}`（:304）。矩阵：native → `{file: argv[0], args, cwd: join(repoRoot, cwd ?? sideRoot), env: {...process.env, ...sideEnv}, timeoutMs}`；win32 + exe/com → file = 绝对路径；win32 + cmd/bat → `{file:"cmd.exe", args:["/d","/s","/c", '""<abs>" <args>"'], windowsVerbatimArguments: true}`；非 win32 + interop + 任意 Windows 类型 → `cmd.exe /d /s /c '"cd /d <winPath(cwd)> && set "K=V" && "<winPath(file)>" <args>'`（侧 env 以 set 注入：Linux 环境变量不跨 interop 边界），cwd/file 不在 /mnt/<盘符>/ 下 → `interop-path`。**执行 cmd.exe 形态时 pi.exec/spawn 必须带 `windowsVerbatimArguments: true`**，否则 node 把内层引号转义成 `\"`。引号：安全集原样；含空白且无元字符加引号；含 `" ^ & | < > %` 换行 → `cmd-metachar`（不执行，提示一次跳过）。非 win32 无 interop 不解析 PATH（现行为）。
- `buildSelectorSpawn(selector, opts)`（:336）→ `bash <repoRoot>/<script> <args…>` cwd 仓库根；`parseSelectorTargets(stdout, tier: string|null|undefined): {targets:[{cmd, cwd?}]} | null`（:397；tier null 不过滤；cwd 越界条目丢弃）；`withinBudget(deadlineMs, nowMs)`（:425）；`winPath(p)`（:347）。
- 已知偏差：change-scope.sh 现输出键是 `testTargets`（非 spec 的 `targets`）且无 cwd → Syntopica 迁移 change 需改脚本；spec Scenario 写「归因路径含 <backend.root>/…」，lib 层返回输出原样路径（侧相对形态比对靠 quality-gate 既有 expandSideForms）。

## failure-classify.ts
- `ExtractFailurePathsContext.parser?: GateParserKind`（:355）；省略 / legacy-gate 逐字节不变（28 样本基线比对 0 diff）；generic-path（:273 `extractGenericPathLine`）：剥 `[ERROR]` 类前缀 → 方括号 `file:[L,C]` → 冒号 `file:L[:C]`（裸文件名只认常见源码扩展名白名单）→ 剥 `FAIL ` 后整行裸路径；不走 GO_PKG_ANCHOR_RE、不调 resolveGoModule、无 go-mod-missing。

## smoke
- `tests/quality-gate.configured.smoke.cjs` 125 断言，bundle `.gcmd.cjs` 已接入 run-harness-smoke.sh（esbuild lib/gate-commands.ts；rm 列表含 .gcmd.cjs）。全量 run-smoke：1376 ✅ / 13 SMOKE OK / exit 0（基线 1251 / 12）。

**引用**：.pi/extensions/lib/project-profile.ts:resolveGateCommands、.pi/extensions/lib/project-profile.ts:normalizeGateDir、.pi/extensions/lib/gate-commands.ts:buildSpawn、.pi/extensions/lib/gate-commands.ts:checkRequires、.pi/extensions/lib/gate-commands.ts:compileTrigger、.pi/extensions/lib/gate-commands.ts:parseSelectorTargets、.pi/extensions/lib/failure-classify.ts:extractFailurePaths、.pi/extensions/tests/quality-gate.configured.smoke.cjs

<!-- pinned 2026-11-30T03:44:17Z -->

## 第二波接线事实：buildSpawn 独立参数形态 + quality-gate 分流/侧路由/热更新 + 守卫 off + 接线 smoke harness

## lib/gate-commands.ts（1.2 修订，D4）
- `SpawnSpec` 只有 `{file, args, cwd, timeoutMs}`（pi.exec 通道只有 cwd/shell:false，无 env / windowsVerbatimArguments）。
- `buildSpawn(input, opts)` 决策序：① `platform !== "win32" && !interop` → 任何 argv[0] 都直接参数、不解析 PATH（现行为）；env 非空 → `{file:"env", args:["K=V",…, argv[0], …rest]}`。② 解析 `opts.resolved?.[argv0] ?? resolveExecutable ?? resolveDirectPath`；native → 直接参数 **file = argv[0]**（spec Scenario「直接参数执行」原文 `["GOMAXPROCS=2","go","vet","./..."]`；brief 写的 `resolved.file ?? argv[0]` 与 spec 冲突，按 spec）。③ null → `{rejected:"not-found"}`。④ win32 + exe/com + env 空 → `{file: 绝对路径}`。⑤ 其余 → `{file:"cmd.exe", args:["/d","/c","cd","/d",cwdArg,"&&",(set,"K=V","&&")*,fileArg,…rest]}`，结构项外的每项校验 `CMD_META_RE = /["^&|<>%!()\r\n]/`（`&&`/`set` 本身含 & 故不能整表校验）；interop：cwdArg/fileArg = `winPath()`，cwd 选项 = 仓库根（WSL 路径）；cwd/file 不在 `/mnt/<盘符>/` → `interop-path`（cwd 先于 file 报）。
- 路径拼接按目标平台：`pathlibOf(platform)`（win32→path.win32）；`toHostPath()` 把目标形状转回宿主形状再做 accessSync（smoke 在 Linux 用 POSIX 临时目录模拟 win32，上报 `\tmp\x\mvn.cmd` 形状）。
- `buildSelectorSpawn` / `buildTargetSpawn` 始终 `{file:"bash"}`，不经 PATH 解析。`quoteCmdArg`/`cmdLine` 已删。

## quality-gate.ts（2.1–2.4）
- 分流变量在 edit.map 之后：`const gateSet = profile.qualityGate; const configured = gateSet !== null;`，legacy 专属块以 `!configured` 为门（eslint 缓存 / `cmd.exe /C echo ok` 预探 / 两段 legacy 执行）；3.6 短路块条件扩为 `execPlatform === "native" || configured`，steer 文案 `缺 ${toolchainMissingText.side}`（legacy 缺省值与原文逐字相同）。
- `export function routeStickySides(sticky, labelSide: Map|null): {backend, frontend, unknown[]}`——labelSide null = legacy 规则（`pnpm lint` 前端、其余后端）。turn_end 用 `configured ? gateLabelSide : null`；unknown → 删 sticky/report + `quality-gate-config-notice` steer 一次（正常流程不可达：D9 已按身份清空）。
- 工具链：`probeConfiguredRequires(gate, side, interop)` 调 `checkRequires(requires, {platform, interop})`，结果写 `configuredToolchain[side]`（会话缓存，执行复用 `.resolved`）并置 `nativeToolchain[side] = missing.length===0`，让既有两处 `logPolicyDecision(toolchain-down)` 落点原样复用（count 恒 9）。requires 空 → `{missing:[]}` 恒可达；探测会话内不重判。
- 热更新 `syncGateIdentity(profile, repoRoot, sid)`：首次观测只登记；模式切换 → `clearGateSideState("all")`；配置化某侧静态 label 集变化 → 只清该侧（spec「禁用前端清掉该侧全部粘性」要求后端粘性保留，与 D9「清空」取按侧解释）；任一变化 `warnProjectProfileOnce("quality-gate-reloaded", "mode|configured->legacy"|"backend,frontend")`。`gateLabelSide = static labelSide ∪ gateRuntimeLabels(selector target 运行时登记)`。
- `runConfiguredGate(deps: {pi, signal, repoRoot, sessionId, gate, lockSessionId, linkTag, sides, gateLog, failures})`：selector → `buildSelectorSpawn` → `parseSelectorTargets`（非零/非法 JSON/抛异常 → `warnProjectProfileOnce("selector-failed", label)`，不回落）；每条 target 前 `withinBudget(deadline)`，超预算 `failures.push("[cmd] 跳过：selector 预算已耗尽…")`（走 quality-gate-failure steer，不落账）；跨侧 label 冲突丢弃 + 提示；rejected spawn → `quality-gate-config-notice` steer 每命令会话一次。`gateLog(cmd, code, ms, out, parser?)` 第 5 参按侧传入；legacy 不传 → ctx `{repoRoot, sessionId}` 不变。
- 配置化触发 `configuredTriggerHit`：侧相对路径 = `p.startsWith(root+"/") ? p.slice(root.length+1) : (root==="" ? p : null)`；commands 空的侧恒不触发（不探测、不抢锁）。

## test-scope-guard.ts（2.6）
入口在 candidates 粗筛 + resolveRepoRoot 之后、classifyTestRun 之前：`if (getProjectProfile(repoRoot ?? cwd, sessionId).testScopeGuardAdapter === "off") return;`。

## 接线 smoke（quality-gate.configured.smoke.cjs 文末段）harness 要点
- 驱动 `.qgateb.cjs`（导出 default + `routeStickySides`）与 `.tsg.cjs`；mock `pi.exec` 按 cmd 分流；账本落临时仓库 `.pi/harness/events.db`。
- **PATH 必须整替换为 mock 目录**（宿主 PATH 自带 go/pnpm/golangci-lint，前置会污染 requires 探测），场景结束还原。
- legacy 触发只认 `.go`：fixture 带 `server/a.go` 给 I11/I12；eslint 归因需含分隔符的侧相对路径（`app/x.ts`），裸 `x.ts` 不出路径 → attribution-degraded。
- `/mnt` 不可写：interop cmd.exe 真实执行形状只在纯函数段断言；接线段 interop 场景只能观察 interop-path 拒绝。

**引用**：.pi/extensions/lib/gate-commands.ts:buildSpawn、.pi/extensions/quality-gate.ts:routeStickySides、.pi/extensions/quality-gate.ts:syncGateIdentity、.pi/extensions/quality-gate.ts:runConfiguredGate、.pi/extensions/quality-gate.ts:probeConfiguredRequires、.pi/extensions/test-scope-guard.ts:tool_call、.pi/extensions/tests/quality-gate.configured.smoke.cjs

<!-- pinned 2026-11-30T10:13:25Z -->
