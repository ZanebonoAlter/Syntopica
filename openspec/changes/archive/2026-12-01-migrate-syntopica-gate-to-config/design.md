# design — migrate-syntopica-gate-to-config

> 事实依据见 `explore-findings.md`（legacy 可表达性对照 / spec 与 smoke 处置表 / 残留耦合盘点）。行号基线 `cd3e1fed`。

## D1. 单路径：删 legacy，「节缺失」= 无自动门禁
- **结论**：`quality-gate.ts` 只剩配置化执行路径；`qualityGate` 节缺失或整节非法 → 两侧命令集为空、零探测、零记账、零锁，会话内提示一次（缺失 `missing-quality-gate`，非法沿用 `invalid-quality-gate`）。`PROJECT_PROFILE_DEFAULTS.qualityGate` 从 `null` 改为空命令集；`configured` 分流与 `syncGateIdentity` 的 `mode: legacy|configured` 退化为只有一种模式。
- **落点**：`quality-gate.ts`（删 :1472-1621 两块、:1023-1078 预探、散落 `!configured`）、`lib/project-profile.ts`
- **取舍**：否决「保留一套最小内置缺省命令」——那是另一个项目事实，正是前两个 change 要消灭的东西；缺配置就明确告诉用户「本仓没有自动门禁」，比静默跑一套猜的命令诚实。

## D2. 通用字段 `shortCircuit`：保住编译失败短路
- **结论**：命令级 `shortCircuit: { onOutputIncludes: string[], scope: "rest-of-side" }`——该命令非零退出且输出含任一模式时，同侧其后的命令本回合跳过（不执行、不落 `gate.check`、不提示，与 legacy 同）。Syntopica 配在 lint 上：`["typechecking error", "[build failed]`"]。
- **落点**：`lib/project-profile.ts`（校验：非空字符串数组、`scope` 仅 `rest-of-side`）、`lib/gate-commands.ts`（`shouldShortCircuit(result, spec)` 纯函数）、`runConfiguredGate`
- **取舍**：丢弃的代价是编译失败回合 gate.check 失败从 1 条变 3~N 条、steer 多块、harness-retro 分母膨胀、树莓派多耗 5–15s；加字段只多两个键，且对 Maven `COMPILATION ERROR` 同样有用。否决「侧级 sentinel」写法——它把「哪条命令是 lint」的判断留给引擎，命令级更直接。

## D3. 丢弃 eslint 会话级去缓存
- **结论**：不迁移 `eslintCacheOff` 那套「命中 `eslint.config.*` 后整会话去缓存」。Syntopica 配置直接带 `--cache --cache-location …`。
- **落点**：`.pi/project.json` 前端 lint 的 argv
- **取舍**：eslint 10 的 `lint-result-cache.js:159-161` 按 `hashOfConfigFor(config)` 失效缓存，改配置本身就会让受影响文件重 lint；legacy 的整会话全量只是更粗的兜底。代价：改配置后的首轮不再「全量」，依赖 eslint 自身的失效正确性。

## D4. 保留 interop 模式，只删预探与 legacy 拼法
- **结论**：保留平台判定（`process.platform==="win32"` → windows；非 win32 且 `cmd.exe` 可达 → WSL interop；否则 native）、`isInteropFailure` 输出特征识别（interop 故障记 `gate.check` 但不计粘性）、链路标注 `(wsl环境)` / `(本机)`。删除：`cmd.exe /C echo ok` 每回合预探、`interop-down` 记账与 steer、Windows 绝对路径（`D:\tool\Go\bin\go.exe` 等）、`cd /d … && set GOMAXPROCS=2 && …` 的 legacy 拼法（配置化的 `cmd.exe /d /c` 独立参数形态保留）。
- **落点**：`quality-gate.ts`（:1023-1078 删；平台判定与 `:1274` 分支留）、`lib/failure-classify.ts`（`isInteropFailure` 留）
- **取舍**：探路报告建议「`isInteropFailure` 可删、`gate-interop-health` 整个 capability REMOVED」——不采纳：公司项目要在 WSL 跑，配置化路径的 interop 模式靠它识别环境故障；删了会把 WSL 故障当代码失败粘住。

## D5. 选择器协议落定：`targets` + 显式 `cwd`
- **结论**：`change-scope.sh --json` 输出 `{"base","paths[]","targets":[{"cmd","tier","cwd"}],"notices[]"}`；`cwd` 由脚本按 tier 显式给出（domain/platform/skeleton → `backend-go`，frontend → `front`），引擎不再依赖「声明 selector 的侧根恰等于目标 cwd」。`notices[]` 引擎不消费（与 legacy 同：从未读取），人类模式照旧打印。
- **落点**：`scripts/harness/change-scope.sh`、`specs/change-scope-gate` R「机器可读输出」
- **取舍**：否决「保留 `testTargets` 别名一版」——唯一消费方 legacy 在本 change 删除，别名无人用。否决「引擎消费 notices 并 steer」——那是新行为，另开 change。

## D6. `parser` 取值改名 `go-toolchain`
- **结论**：`legacy-gate` → `go-toolchain`（Go 包锚点 + golangci/vet 文件定位 + eslint stylish + 通用路径）。Syntopica 配置同 change 写新名。
- **落点**：`lib/project-profile.ts`（取值集合）、`lib/failure-classify.ts`（分支名）、smoke
- **取舍**：legacy 删除后 `legacy-gate` 这个名字会误导；改名是配置破坏性变更，但此刻唯一使用者是 Syntopica 自己。

## D7. Syntopica 配置的写法（迁移对照表）

| legacy 行为 | 配置写法 |
| --- | --- |
| `golangci-lint run --allow-parallel-runners --concurrency=2 ./...` | `{id:"lint", kind:"lint", label:"golangci-lint", argv:[…], shortCircuit:{onOutputIncludes:["typechecking error","[build failed]"], scope:"rest-of-side"}}` |
| `go vet ./...` / `go build ./...` | `{id:"vet", kind:"vet", label:"go vet", argv:["go","vet","./..."]}`、`{id:"build", kind:"build", label:"go build", argv:["go","build","./..."]}` |
| domain 测试（change-scope，5min 预算） | `{id:"domain-test", kind:"test", selector:{adapter:"json-script", script:"scripts/harness/change-scope.sh", args:["--json"], tier:"domain"}}` |
| `pnpm exec eslint . --cache --cache-location …` | 前端 `{id:"lint", kind:"lint", label:"pnpm lint", argv:[…]}` |
| `GOMAXPROCS=2` | 后端侧级 `env: {GOMAXPROCS:"2"}` |
| 后端触发仅 `.go`；前端排除 `.md` | 后端 `trigger:{includeSuffixes:[".go"]}`；前端 `trigger:{excludeSuffixes:[".md"]}` |
| 工具链探测 `go`+`golangci-lint` / `pnpm` | 后端 `requires:["go","golangci-lint"]`；前端 `requires:["pnpm"]` |
| 解析器 | 两侧 `parser:"go-toolchain"` |

顺序：lint → vet → build → domain-test（与 legacy 同）；执行顺序即数组顺序。

## D8. smoke 重写纪律
- **结论**：本 change 允许改既有断言，但**只改执行形状**（`bash -c "GOMAXPROCS=2 …"` → `env GOMAXPROCS=2 …`；`cmd.exe /C …` 场景删除），断言的语义（记账字段、粘性、采样、归属、steer 文案）不变。分两步提交：第一步给 fixture 加 `qualityGate`、router 换形状，让既有 129 条 behavior 断言在配置化下跑通；第二步删 Windows / 预探专属场景。`policy-decision.smoke.cjs` 的「恰九处 `logPolicyDecision(`」同步改为八。
- **落点**：`.pi/extensions/tests/*.smoke.cjs`
- **取舍**：否决「一次性重写」——两步提交让 review 能分开看「形状变化」与「场景删除」，前者若有语义漂移会在第一步暴露。

## D9. spec 处置原则
- **结论**：REMOVED 的 Requirement 必带 **Reason** 与 **Migration**；所有「legacy 等价」「与 legacy 相同」「节缺失走 legacy」措辞删除；`gate-interop-health` 保留环境故障识别与链路标注两条，只删预探；`gate-concurrency-control` 只删「单会话门禁资源上限」一条（限核是 Syntopica 的配置事实）。
- **落点**：`specs/*/spec.md`（6 个 delta）
- **取舍**：不把 `change-scope-gate` 的项目命令清单整条 REMOVED——改为引用 `qualityGate`，脚本本身的映射表仍是 Syntopica 项目物，留在项目文档。
- **OpenSpec 2.1.1 约束**：MODIFIED 块不允许丢场景或改场景标题（「a MODIFIED requirement replaces the whole block, so archive refuses to drop them」）。需要删 / 改名场景的四条需求（`gate-command-config` 两条、`gate-toolchain-health` 一条、`harness-fact-log` 一条）以 **REMOVED 旧标题 + ADDED 新标题** 表达，REMOVED 块带 Reason / Migration。

## D10. 环境故障识别按「实际执行器 + 失败形态」，不按会话平台标签（review R-1 / R-3）

- **结论**：`buildSpawn` 的输出带上**每命令实际路由** `route: {kind: "direct" | "cmd", host: "native" | "interop"}`（`host` 仅在 `kind==="cmd"` 时有意义：`process.platform==="win32"` → native，否则 interop）。三处判定改用它：
  - **interop 环境故障**：仅 `kind==="cmd" && host==="interop"`（非 win32 宿主经 cmd.exe）——win32 本机 cmd.exe 失败是真实失败，不发 WSL 恢复建议；interop 会话里 Linux 工具直接 spawn 失败也不会被误判成 interop 故障。
  - **工具链缺失**：`isToolNotFound` 去掉 `execPlatform === "native"` 门控，**任何路由**都判；正则补 `env` 前缀形态 `env: ‘tool’: No such file or directory`（coreutils 实际文案），并保留 `spawn X ENOENT` / `command not found`。禁止匹配普通输出里的裸 `No such file`（会误判代码问题）。
  - **链路标注**：`(wsl环境)` 仅 `kind==="cmd" && host==="interop"`，其余一律 `(本机)`。
- **落点**：`lib/gate-commands.ts`（`SpawnSpec` 增 `route`）、`quality-gate.ts`（`linkTag` 与两条环境分支）、`lib/failure-classify.ts`（正则）
- **取舍**：**不**保留「平台标签 = 执行方式」的近似。会话内可能同时有 Linux 直接参数与 cmd.exe 两种 spawn，近似会张冠李戴（review 实测：Linux 上放个假 `cmd.exe` 就让本机直跑失败标成 `(wsl环境)`）。这条对公司项目更要紧——那边同时在 WSL 与 Windows 原生跑。

## D11. 归属聚合（edit.map）独立于自动门禁（review R-2）

- **结论**：`syncEditMap` 移到 `gateIsEmpty` 早退**之前**；无自动门禁的仓照样记 `edit.map`（并发归属与文档影响范围要用）。空命令集 → 零命令零探测零记账（`gate.check`）零锁，但归属事件照记。测试同时钉「`edit.map` 有记录」与「`gate.check` 为零」。
- **取舍**：D1 说「零记账」指门禁执行账；归属是另一件事，混在一起做等于关掉门禁就瞎了。

## D12. selector target 超时 = warn 非失败（review R-4）

- **结论**：target 执行返回 `killed === true` 时——`ctx.signal.aborted` 为真 → 静默跳过（用户中止）；否则按超时处理：向 failures 推一条 warn（`[<cmd>] 超时未完成（约 120s），请手动补跑`），**不记 `gate.check`、不做归属、不进粘性**、下回合不因此重跑。非 `killed` 的非零退出（含自身 `kill -15` 得到 code 143）照常走 `gateLog`。selector 脚本自身的超时分支同步收紧为只认 `killed`（原 `|| code === 143` 会误判）。
- **落点**：`quality-gate.ts` target 执行块与 selector 调用
- **取舍**：与 delta `change-scope-gate` 的「超时输出 warn 不计失败」对齐；legacy 只取 `code` 是旧缺陷，不在迁移里继承。

## D13. 原因码划分：缺文件 / 语法坏 / 缺节 / 节非法（review R-5）

| 情形 | reasonCode | 门禁 | 备注 |
| --- | --- | --- | --- |
| `.pi` 目录或 `project.json` 不存在 | `missing-file`（布局，既有）+ `missing-quality-gate` | 空命令集 | 两条都真的写出来；不得因去重占位而漏写 |
| 文件在但 JSON 语法坏 / 读失败 | `invalid-json` | 空命令集 | **不再**附 `missing-quality-gate`（「无法判定」≠「没有」） |
| JSON 合法、无 `qualityGate` 键 | `missing-quality-gate` | 空命令集 | |
| `qualityGate` 在但整节值非法 | `invalid-quality-gate` | 空命令集 | |

- **去重键**：现为模块内 `sessionId + reasonCode`，保留（不跨 reload）；但**先判是否可落账再占位**，避免「Set 已占位、账本没写、提示消失」。
- **无法落账的仓**（无 `.pi` 目录）：**实测结论——没有任何可见通道**。`project-profile.ts` 的提示只经 `policy.decision` 账本，而账本就在 `.pi/harness/` 下；steer / notice 都从账本同边沿发，依赖落账成功。故此类仓为**静默无门禁**：不占去重位（`.pi` 一旦出现则补落一次），但不发提示。
  - 契约据此写成例外条款，不假装有提示。补偿手段放到 3d：**init 自检必须检查「配置存在且被 loader 接受」**，把「装了 package 却没写 `.pi/project.json`」在初始化阶段就拦下，而不是靠运行时提示。
  - 取舍：否决「新增一条非落盘的 UI 提示通道」——那是新的 harness 面，属于另一个 change 的范围；也否决「把账本写到用户级目录」——账本按仓归属是既有不变量（多仓混账会毁掉归因）。

## D14. `shortCircuit` 与预算提示的边界（review R-6 / R-7）

- 双流（stdout + stderr）**皆为空**时不命中短路（拼接的分隔符不得单独构成命中）；有真实匹配输出的 signal/abort 终止仍按命中处理（编译失败时被杀也要短路）。
- 预算耗尽时**列齐所有未跑目标**（回复 legacy 的逐条点名，或一条通知里全部列出），文案带实际预算（5min）。

## D15. 审查发现的制品纠错（review R-8 / R-9 / R-10 / R-11）

- `tasks.md` 进度注记纠正：第一波 A–D / I 等场景**仍在 legacy**跑，第二步才切配置化；「129 条在配置化下跑通」的说法只对第一波实际迁移的场景成立。
- `change-scope-gate` delta：映射表文字对齐真脚本（domain `go test -short ./<pkg>/...`、platform 出 `go vet ./...`）、前端 notice 不再承诺按平台标注；通用协议 `cwd?`（可选）与 change-scope 输出必带 `cwd` 分开写。
- `harness-project-profile` delta + `pi-extensions.md`：删「删掉 `.pi/project.json` 等同于外置前」——文件缺失时布局照旧、门禁进空命令集。
- `harness-fact-log` delta：区分执行事实（`gate.check`）、归属（环境失败无 `ownership`）、显著裁决（`toolchain-down` / `gate-lock-held` / `child-session` 仍各自记 policy；不恢复 `interop-down`）。
- `gate-command-config` delta 的 `:141` 括注「字段集不变」补上本次新增的 `shortCircuit`。

## 核心逻辑（伪代码）

```text
on turn_end:
    if childSession or (无代码工具 and sticky 为空): return
    snapshot = git diff/ls-files；profile = getProjectProfile(repoRoot, sid)
    if profile.qualityGate 为空命令集:                       // D1：节缺失 / 整节非法
        warnOnce(missing-quality-gate | invalid-quality-gate); return
    syncGateIdentity(profile)                              // 生效配置变化 → 清该侧状态 + 提示
    if profile.frontendRoot == null: 清前端侧全部 sticky/report
    platform = win32 ? windows : (cmdExeReachable() ? interop : native)      // D4：无预探
    for side in [backend, frontend]:
        hit  = matchTrigger(snapshot.new, side.trigger) or sticky.anySide(side)
        if !hit: continue
        r = checkRequires(side.requires, {platform})        // 探测与执行共用解析结果
        if r.missing: skipSide(side); log(toolchain-down, target: side); continue
    if 两侧都未入选: return
    lock = acquire("gate:" + sides)  ; if held: policy(gate-lock-held); return
    for side in selected:                                   // 先 backend 后 frontend
        for cmd in side.commands:
            targets = cmd.selector ? runSelector(cmd.selector) : [cmd]     // D5；失败 → warnOnce, continue
            for t in targets:
                if !withinBudget(deadline, now): notice(skipped); break
                spawn = buildSpawn(t, {platform, resolved})               // rejected → warnGateOnce, continue
                r = pi.exec(spawn.file, spawn.args, {cwd, signal, timeout})
                paths = extractFailurePaths(r.out, {repoRoot, sid, parser: side.parser})
                gateLog(t.label, r.code, r.ms, r.out, parser)              // 共享：粘性 / 采样 / 归属 / 并发
                if r.code != 0 and cmd.shortCircuit and hitAny(r.out, cmd.shortCircuit.onOutputIncludes):
                    break                                     // D2：同侧其余命令本回合跳过
    release(lock)

环境故障三条（共享 gateLog 内，不变）：interop 输出特征（interop 模式）/ spawn ENOENT / command not found
    → 记 gate.check、不计粘性、不分级、steer 标环境问题
```

边界：`shortCircuit` 只在本回合生效，下回合照常从第一条开始；selector 的 target 不带 `shortCircuit`（它属于声明它的命令，target 失败不短路同侧其它 target）。

## Risks / Trade-offs

- **trigger 漏写会改门禁范围**：后端不写 `includeSuffixes:[".go"]` 会让 go.mod / `.golangci.yml` 改动触发后端门禁。缓解：迁移配置显式写全 + smoke 加「go.mod 改动不触发后端」对照。
- **label 漏写让账本断档**：`gate-status.sh` / `harness-retro` 按 `$.cmd` 分区，缺省 `backend.lint` 会让时间序列断成两条。缓解：五个 label 显式保名；迁移后首个真实会话用 `gate-status.sh` 对照。
- **behavior smoke 大面积重写可能掩盖语义回归**：按 D8 两步提交，第一步只换形状。
- **spec 删改面广**（6 个 capability、约 12 处）：归档前用 `scripts/harness/test-assets.sh <capability>` 逐个走查 Scenario → 测试映射。
- **eslint 缓存行为变化**（D3）：改配置后不再整会话全量；若 eslint 的配置 hash 失效有漏，会漏 lint——eslint 10 源码已核，接受。
- **spawn 形状变化**：`env` 前缀与 `bash -c` 同 PID 语义（探路实测），锁文件 `cmd` 字段从命令行前 60 字变 label 前 60 字（排查辅助字段）。
- **需要重启 pi**：扩展代码变更后旧会话仍跑旧代码；配置是 mtime 缓存、新回合即读。
