# migrate-syntopica-gate-to-config 审查

范围：`cc9181e6` 与 `79fc6ffe`，以 `design.md` D1–D9 为准。下列实现行号指 `79fc6ffe`；首提交的行号另标 `cc9181e6`。下文 Q 指 `.pi/extensions/quality-gate.ts`。实测用同名隔离副本或 `/tmp` fixture，未改原仓实现、配置、索引或真实账本。

## Findings

| 编号 | 严重度 | file:line | 问题 | 建议修法 |
| --- | --- | --- | --- | --- |
| R-1 | Medium | `.pi/extensions/quality-gate.ts:1124` | native 的 `env` 丢工具、interop 会话里的直接 spawn ENOENT 被当代码失败，并触发粘性重跑 | 按实际执行器和失败来源识别工具缺失；用真实 spawn 输出回归 |
| R-2 | Medium | `.pi/extensions/quality-gate.ts:888` | 空门禁也关掉独立的 `edit.map` 归属采集 | 先做归属聚合，再短路门禁；分别断言两类事件 |
| R-3 | Medium | `.pi/extensions/quality-gate.ts:1088` | 链路标注用会话模式代替实际 spawn；C6/D2 把错标测成正确 | 从 spawn 传递实际链路；分别覆盖 WSL `cmd.exe` 与 Linux 直跑 |
| R-4 | Medium | `.pi/extensions/quality-gate.ts:442` | selector target 超时被计为代码失败，下一纯对话回合重跑 | 保留 exec 终止信息，按 target 超时契约告警，不计失败或粘性 |
| R-5 | Medium | `.pi/extensions/lib/project-profile.ts:230`、`:861` | 无 `.pi` 时连缺配置提示也没有；坏 JSON 则同时被报成缺节 | 无需落盘也能告知禁用原因；非法 JSON 保留一个明确的非法原因 |
| R-6 | Low | `.pi/extensions/quality-gate.ts:415` | 5min 数值未变，但超预算只点名首个跳过的包 | 遍历未跑目标或在一个提示中列出整批 |
| R-7 | Low | `.pi/extensions/quality-gate.ts:382` | 两路输出都空时，人工拼入的换行仍可命中合法 `shortCircuit` | 空输出判不命中；明确 signal/abort 和多流匹配边界 |
| R-8 | Low | `openspec/changes/migrate-syntopica-gate-to-config/tasks.md:19` | 首提交只有断言文本等价，不能证明全部用例已先经配置化 | 纠正阶段验收记录，保留真正命中迁移链路的反例 |
| R-9 | Low | `openspec/changes/migrate-syntopica-gate-to-config/specs/change-scope-gate/spec.md:11` | 脚本映射、通知、通用协议 `cwd` 的文档说法与实际不符 | 更新 WHEN/THEN；区分项目脚本必带与引擎协议可选 |
| R-10 | Low | `openspec/changes/migrate-syntopica-gate-to-config/specs/harness-project-profile/spec.md:5` | 文件缺失仍承诺 quality-gate 等同外置前，与 D1 相反 | 把布局/守卫缺省与门禁命令集缺省分开描述 |
| R-11 | Low | `openspec/changes/migrate-syntopica-gate-to-config/specs/harness-fact-log/spec.md:9`、`:60` | 记账条款没区分环境失败及门禁显著裁决 | 明定环境失败无 `ownership`，普通执行走 `gate.check`，显著裁决按各自契约走 policy |

### R-1 2026-12-01【Medium】工具链缺失变成代码失败并粘住
- **状态**：待处理
- **位置**：`.pi/extensions/quality-gate.ts:1124`；`.pi/extensions/lib/gate-commands.ts:324`；`.pi/extensions/lib/failure-classify.ts:219`
- **问题**：后端 `requires` 已解析后若工具消失，Syntopica 的 `env GOMAXPROCS=2 …` 返回的不是旧 Bash 文案；另外，interop 会话仍能直接 spawn Linux 工具，但此时连已识别的 `spawn … ENOENT` 也不会进入工具缺失分支。后者违反 `specs/gate-command-config/spec.md:79` 对 ENOENT 的要求。
- **证据**：隔离回合在 `pi.exec` 前删临时 PATH 工具：旧 `bash -c` 返回 `127 / command not found`，分类器命中；新 `env` 返回 `127 / env: ‘audit-tool’: No such file or directory`，未命中。新路径发 `[中间态]`，`gate.check.ownership=mine`，随后纯对话再跑一次、再记一次失败。放入假 `cmd.exe` 使 Linux 进入 interop 模式，直接 spawn 同一已删除工具，真实 `spawn audit-tool ENOENT` 命中检测函数，却同样发代码失败并粘住。H 的 `env` router 仍喂 Bash 文案（`.pi/extensions/tests/quality-gate.behavior.smoke.cjs:404–425`），所以未检出。
- **建议**：按 `SpawnSpec` 识别 `env` 启动指定工具失败等可靠特征；执行通道的 ENOENT 不应被全局平台标签挡掉。不要全局匹配普通工具输出里的 `No such file`。补文件在探测后消失的回归，断言环境 steer、无 `ownership`、下轮无粘性重跑。

### R-2 2026-12-01【Medium】禁用自动门禁切断 edit.map
- **状态**：待处理
- **位置**：`.pi/extensions/quality-gate.ts:888–903`；`openspec/specs/concurrent-change-coordination/spec.md:9–18`
- **问题**：D1 关闭的是自动门禁，不是并发归属。新 `return` 在唯一的 `syncEditMap` 调用之前；此时增量快照已更新，之后修正配置时也补不回已被消耗的路径。归属地图供并发检查和文档影响范围使用。
- **证据**：在临时仓用真事件 writer 预置 `stage.set(boundChange)`，两回合各 `write` 一条新 `.go` 路径。缺节或 `qualityGate:null`：零非 Git 执行、零 `gate.check`、零 `edit.map`；同样的编辑、仅改成合法但不命中 `.go` 的命令集：仍零门禁执行，却依次记 `[a.go]`、`[a.go,b.go]` 两个归属快照。
- **建议**：让增量归属独立于 `gateIsEmpty`，将门禁早退放在归属聚合之后、平台/工具链探测和抢锁之前。测试同时钉住 `edit.map` 有记录和 `gate.check` 为零。

### R-3 2026-12-01【Medium】链路标签与实际执行方式不一致
- **状态**：待处理
- **位置**：`.pi/extensions/quality-gate.ts:1088–1124`；`.pi/extensions/lib/gate-commands.ts:331–363`；`.pi/extensions/tests/quality-gate.behavior.smoke.cjs:228–293`
- **问题**：`execPlatform === "windows"` 同时覆盖 win32 原生和非 win32 interop，会话内的 Linux 直接参数和 `bash -c` target 也可能并存。它不是命令实际跨过 WSL 的证据。`gate-interop-health/spec.md:22–28` 要求按**实际执行方式**标注，当前 win32 本机失败也会走 WSL 标注，遇到同名诊断还可能走 WSL 环境分支。
- **证据**：实测在 Linux PATH 放假 `cmd.exe`，门禁真实尝试直接 spawn `audit-tool`，无 `cmd.exe` 调用，却产生 `[backend.lint (wsl环境)]`。C6/D2 同样在 `env` router 上断言 WSL 标签；C0 只能证明没有预探，不能证明经 `cmd.exe` 失败时标注正确。独立纯函数测试仍得到 `cmd.exe` + `[/d,/c,cd,/d,C:/work/proj/server,&&,C:/tools/mvn.cmd,-B,compile]` 的独立参数形态，未在真实 WSL/Windows 上执行。
- **建议**：区分宿主模式与单条命令链路，把 spawn 判出的 actual route 交给提示和 `gateLog`。同一 interop 会话测试原生直跑与真实 `cmd.exe` 形状的模拟执行；分别断言 `(本机)` 与 `(wsl环境)`、环境故障不粘住、两者均不预探。win32 原生不能发 WSL 恢复提示。

### R-4 2026-12-01【Medium】selector target 超时被当代码失败重跑
- **状态**：待处理
- **位置**：`.pi/extensions/quality-gate.ts:379–385`、`:403–406`、`:442`；`openspec/changes/migrate-syntopica-gate-to-config/specs/change-scope-gate/spec.md:70–74`
- **问题**：超时处理只覆盖 selector 脚本，不覆盖脚本返回的 target。delta 仍要求目标「超时输出 warn 不计失败」，当前执行恰好相反。legacy 的 `runBackend` 也只取 code，这是保留下来的契约差异，不是本次新造的超时 bug。
- **证据**：用实际 Pi `execCommand` 跑临时 target `exec sleep 1`、限 35ms，返回 `{code:143,killed:true,stdout:"",stderr:""}`。门禁落 `ok=false, ownership=mine`、发 `[中间态]`；随后纯对话重跑 selector 和该目标，累计两条失败。已有测试只造 selector 脚本 abort（`.pi/extensions/tests/quality-gate.configured.smoke.cjs:1419–1434`）。
- **建议**：把终止信息传出 `run`，区分 target 超时、用户中止与真实退出，超时按契约做非失败告警。不要单凭普通命令返回 `143` 就断言是超时；测试真实超时后下一轮零重跑。

### R-5 2026-12-01【Medium】无目录时丢提示；坏 JSON 同时被说成缺节
- **状态**：待处理
- **位置**：`.pi/extensions/lib/project-profile.ts:216–247`、`:819`、`:852–865`、`:987`
- **问题**：`missing-quality-gate`/`invalid-quality-gate` 只走 `policy.decision`。不存在 `.pi` 时，Set 先占位、随后跳过写账；既无账也无可见提示，和 `gate-command-config/spec.md:27–30` 明列的「包括配置文件缺失」冲突。JSON 读/解析失败则追加 `invalid-json` 和 `missing-quality-gate`，把「无法判定节是否存在」报成「节不存在」。
- **证据**：两次编辑回合，合法 JSON 缺节只有一条 `missing-quality-gate`，整节非法只有一条 `invalid-quality-gate`；坏 JSON 同时有两码；无 `.pi` 时无账本、零 steer、零提示。去重实际键是 `sessionId+reasonCode`，仅模块实例内，同 `harness-project-profile/spec.md:5`，不是跨 reload 的账本判重。
- **建议**：文件真不存在时，`missing-file`（布局）和缺门禁原因都合理；合法 JSON 中无节用 `missing-quality-gate`，整节值非法用 `invalid-quality-gate`。坏 JSON 用 `invalid-json` 并说明门禁停用，不附 `missing-quality-gate`。保留不为外部仓造 `.pi` 的限制，为不能落账的配置提示提供一次非阻断、非落盘通道，或显式改契约说明这一例外。

### R-6 2026-12-01【Low】预算内外相同，通知漏掉后续跳过的包
- **状态**：待处理
- **位置**：`.pi/extensions/quality-gate.ts:415–419`；`cc9181e6:.pi/extensions/quality-gate.ts:1579–1588`
- **问题**：legacy 超预算对每个剩余 domain target 都给补跑提示；现在 `push` 一个即 `break`。agent 看不到其余也未跑的包，且提示从 `domain 测试总预算 5min` 变成通用 `selector 预算`。数值、未执行零记账、截止边界均未变。
- **证据**：临时 selector 返回三个目标，首个执行跨过预算。实际只跑/记 `first`，仅提示 `[second] 跳过`，`third` 不见于提示。旧循环用 `continue`，两个目标都会被点名。
- **建议**：恢复逐项目的提示，或合并通知但列齐未跑目标及实际预算。用至少两个待跳过目标测 steer，不只测零落账。

### R-7 2026-12-01【Low】空输出仍可命中人工分隔符
- **状态**：待处理
- **位置**：`.pi/extensions/quality-gate.ts:382–385`；`.pi/extensions/lib/gate-commands.ts:501–506`；`.pi/extensions/lib/project-profile.ts:381–383`、`:535–544`
- **问题**：`onOutputIncludes:["\n"]` 通过非空字符串校验。stdout/stderr 都没写出字节时，`stdout + "\n" + stderr` 仍包含模式，导致非零结果误短路。Syntopica 两个实际模式不受此边界影响。
- **证据**：用实际 Pi exec 超时得到 `143/killed:true`、双流为空；配置 `typechecking error` 时后续命令执行且落账，改配 `"\n"` 后只剩 lint。Pi `dist/core/exec.js:99–109` 对信号用 `128+signal`；子进程直接收 SIGKILL 实测 `137/killed:false`。现有普通 argv 路径不看 `killed`，若已输出真正模式，信号终止也会短路。
- **建议**：不要让拼接出的字节独自成为命中，至少明确双流皆空不匹配；说明有真实匹配输出的 signal/abort 是否应短路。把 `quality-gate.smoke.cjs:105–112` 对旧 helper 的样本改为断言真实配置和 `shouldShortCircuit`。

### R-8 2026-12-01【Low】首提交的 129 条文本不变，不等于都跑过配置化路径
- **状态**：待处理
- **位置**：`openspec/changes/migrate-syntopica-gate-to-config/tasks.md:19–21`；`cc9181e6:.pi/extensions/tests/quality-gate.behavior.smoke.cjs:236–351`、`:783–797`
- **问题**：D8 / 任务 3.1 写「全部 fixture」「129 条在配置化下跑通」；实际第一步 A–D、I 等仍走 legacy，A/C/D 可保留的断言也到第二步才换被测链路。O 的 router 还从只接受 eslint 字样变成接受任意 `pnpm`，O 自身只凭调用计数和 mock 诊断不能证明是 eslint。
- **证据**：`git diff -U3 cc9181e6^ cc9181e6 -- .pi/extensions/tests/quality-gate.behavior.smoke.cjs` 有 29 个 hunk，`check(` 逐行比对 129→129、0 增删；但上述 A/C/D 未在这些 hunk 迁移，首提交场景仍 `setPlatform('windows')`、无 `writeGateConfig`、router 响应 `/C echo ok`。第二步的 A/C/D 改行为下节逐条列出；H 的 verifier 只保留 Bash 假输出，具体漏点见 R-1。
- **建议**：任务记录区分「一开始就须保留的 legacy-only 断言」和「首批确实经配置化的断言」。不改历史提交也能补最终证据：让可保留的 A/C/D 在正确执行形态下测，dispatch/聚合的 router 按关键 argv 或真实错误格式喂数据。

### R-9 2026-12-01【Low】change-scope 协议正确，映射与前端提示条款没同步
- **状态**：待处理
- **位置**：`openspec/changes/migrate-syntopica-gate-to-config/specs/change-scope-gate/spec.md:11–41`；`scripts/harness/change-scope.sh:117`、`:131–170`；`docs/reference/harness/pi-extensions.md:148`
- **问题**：domain 两个场景的 `THEN` 写 `go test ./internal/...`，脚本实际含 `-short` 与递归 `/...`。platform 表写 `go test ./internal/platform/<pkg>` 加升级提示，实际只出 `go vet ./...`；非代码示例被直接跳过，没有表中承诺的一致性提示。这些留自旧条款。本次删掉前端按平台的 notice 后，场景仍承诺按平台标注。通用 selector 文档还把项目脚本 `cwd` 必带扩成了引擎协议硬要求。
- **证据**：真脚本 smoke 得到 domain `go test -short ./internal/topicgraph/...`、platform `go vet ./...`、frontend `pnpm lint`（`.pi/extensions/tests/quality-gate.configured.smoke.cjs:1571–1625`）。脚本 `:170` 现只给固定的「留给人工与归档门禁」提示。通用契约 `openspec/specs/gate-command-config/spec.md:107–109` 仍是 `cwd?`，`.pi/extensions/lib/gate-commands.ts:391`、`:470–475` 也保留侧根缺省。
- **建议**：更新映射表及可验证的命令文本，按 D5 选择固定前端说明或保留按平台说明并明确；文档标明「change-scope 输出必带 cwd；通用 selector 可省略」。

### R-10 2026-12-01【Low】布局回落仍承诺旧门禁行为
- **状态**：待处理
- **位置**：`openspec/changes/migrate-syntopica-gate-to-config/specs/harness-project-profile/spec.md:5–9`；`docs/reference/harness/pi-extensions.md:44`
- **问题**：delta 的「配置文件缺失」场景把 quality-gate 列为「与外置前完全一致」，正文也说除 `ignorePaths` 外缺省均同旧；文档重复「删掉 `.pi/project.json` … 等同于外置前」。D1 明确无内置门禁命令集。读者按旧契约删除文件会失去门禁保护。
- **证据**：`.pi/extensions/lib/project-profile.ts:173–180` 默认空命令集，缺文件的转接见 `:987`；隔离空仓实测零 gate.check / 零非 Git 执行。
- **建议**：只承诺布局、路径推导等不变，文件缺失时门禁按 `gate-command-config` 进入空命令集。一起修正指南的同一句。

### R-11 2026-12-01【Low】事实库条款没有写出现有例外
- **状态**：待处理
- **位置**：`openspec/changes/migrate-syntopica-gate-to-config/specs/harness-fact-log/spec.md:9`、`:60`；`.pi/extensions/quality-gate.ts:942–987`、`:1285–1303`
- **问题**：delta 声称 `ok=false` 都带 `ownership`、quality-gate「其余裁决」继续只走 `gate.check`，和保留的环境失败、工具链短路契约冲突。消费者若把无 `ownership` 一律理解成旧数据会把当前环境故障读错。这两处宽泛表述不是新回归，但本 delta 重发了对应条款。
- **证据**：环境失败路径明确不赋 `ownership`，正常失败才做归因；behavior C1–C5 和 configured ENOENT 回归锁定环境故障路径。G2 则要求 `policy.decision(toolchain-down,target=backend)` 且没有跳过命令的 `gate.check`（`.pi/extensions/tests/quality-gate.behavior.smoke.cjs:379–388`）。
- **建议**：区分实际执行事实、归属判断和显著裁决。明确环境故障无 `ownership`，`toolchain-down` / `gate-lock-held` / `child-session` 等仍按各自规范单独记 policy，不恢复 interop-down。

## 七项核对

### 1. D8：首提交逐场景

首波 29 个 `-U3` hunk 已逐块查对，不只比 `check(` 文本。下表中的 B 指 `.pi/extensions/tests/quality-gate.behavior.smoke.cjs`。首波证据为静态 diff，最终版已全量实跑。

| 场景 | `cc9181e6` 的证据 | 结论 |
| --- | --- | --- |
| E | B:353–380 | `bash`→`env`，账本条数、零 policy/steer、cwd 与 lint flag 语义保持。 |
| F | B:382–416 | 同一 VSOCK 样本文案，native 按代码失败、标本机、重跑的断言不变。 |
| G | B:419–449 | 探测仍只有 pnpm 可达，后端零执行/零 gate.check、单 `toolchain-down` + 前端正常；G5 仍筛 eslint。 |
| H | B:452–487 | 账本、PATH 建议、非粘性谓词不变，但 `env` 继续收到 Bash 假输出，掩盖 R-1。 |
| K | B:564–593 | 主会话不被当成子会话，零 bypass 与照常执行不变。J/J2 不更换被测子线程旁路。 |
| L / M | B:595–693 | 第一波改的是这两组 `windows`→`native`。同指纹静默、变更重发、转绿、跨会话重置不依赖平台标签；不再是旧链路的采样。 |
| N | B:695–766 | 基线、混合和无路径初值、`foreign-breakage` 及观测值均未改；router 命中同一输出。 |
| O | B:768–811 | 外部归属、同指纹静默、持续记账断言保留；`pnpm` router 不再验证 eslint 参数，见 R-8。 |
| P | B:813–846 | 同一坏库、同一失败、仍 fail-open 并粘性重跑。 |
| Q / B1 | B:848–980 | held 不执行/不写账、粘性保留、finally 释放仍测；interop-down 子例仍是 legacy，第二步才删。 |
| B4 | B:999–1113 | 混合 / 外部 / 本会话/转绿、记账、指纹并存条件均保留。 |
| R / FP | B:1115–1228 | 包锚点 `[build failed]` 和动态指纹样本内容不变；R 改由配置哨兵达成相同短路。 |
| OW | B:1230–1330 | 四种归属及归因降级用同一输入，字段/断言未减。 |
| T | B:1332–1405 | `testTargets`→`targets`、`cwd:backend-go`，目标命令 `go test -short ./internal/reader/...` 与归属判定保持。 |

- **A1–A5**：首波仍 legacy（B:236–259）；第二波 B:204–225 中 A1 的 `≥3 gate.check`、A2 零 policy、A3 零 steer、A5 `--allow-parallel-runners` 保留。A4 从「执行 echo ok」反转为「零 echo ok / 零 cmd.exe」，是 D4 有意删预探；对这些 Linux 工具不应要求 `cmd.exe` 执行。
- **C1–C5 / C0、C6**：首波仍 legacy（B:288–317）；第二波 B:228–259 中 C1 失败入账、C2 零 policy、C3 环境归因、C4 无代码催修保留。C5 从数下一轮 `cmd.exe` 改为数 `env` 门禁调用（建议直接断言零非 Git 调用）。C0 测无预探；C6 新增标签断言，但被测实际是 native 路径，见 R-3。
- **D1–D3**：首波仍 legacy（B:320–350）；第二波 B:262–293 中 `[中间态]` 与下一轮 lint 重跑一次不变；D2 旧标签谓词没有改，却在现在直接 `env` 的场景继续要求 `(wsl环境)`，不是实际链路等价。

### 2. D7：legacy 与真实配置逐项对照

| 维度 | 核对结果 |
| --- | --- |
| 后端 argv / 顺序 / label | `.pi/project.json:10–25` 对 `cc9181e6:.pi/extensions/quality-gate.ts:1544–1588`：`golangci-lint run --allow-parallel-runners --concurrency=2 ./...`、`go vet ./...`、`go build ./...`、domain selector，顺序及静态/动态 label 相同。 |
| 前端 argv / 触发 | `.pi/project.json:28–35` 对旧 Q:1003–1011、:1605–1617：旧路由仅排 `.md`，没有另排某一类前端配置；`pnpm exec eslint . --cache --cache-location node_modules/.cache/eslint/.eslintcache` 原样拆 argv。改过 `eslint.config.*` 后不再全会话去 cache 是 D3 明示差异。后端旧 Q:1000–1007 则只收 `.go`，不是 go.mod/go.sum/.golangci.yml。 |
| requires | `.pi/project.json:11`、`:29` 与旧 Q:1103–1109 的本机工具名一致。Windows/WSL 从绕过探测到按配置探测是 D4/迁移取舍。只缺一项时新提示列实际缺失，旧后端固定显示 `go / golangci-lint`（旧 Q:186、:1126；新 Q:287–293），是文案差异，不多跑门禁。 |
| env | 旧 Q:1518–1538 每次 `runBackend` 都设 `GOMAXPROCS=2`，`:1587` 的 domain target 也调用它；旧 Q:1567–1570 的 selector 脚本本身不包。新配后端侧 env，target 继承、脚本不继承，范围相同（`gate-commands.ts:367–400`）。不是只给 lint/vet/build。 |
| 超时与预算 | 旧 Q:1528、:1570、:1579、:1616 对 `project-profile.ts:54–59`、`:497–513`、`:617`：命令/target 120s，selector 脚本 15s，目标总预算 300s、自展开后计时，`now<=deadline` 时可开始。值一致，预算提醒粒度不同（R-6）。旧 selector 非零/坏 JSON 静默，新按既有通用 selector 契约记一次 `selector-failed`（Q:403–414）；是另一项诊断差异。 |
| 账本、锁、解析器 | 真实配置 smoke I13 测五类 `$.cmd` 及旧成功 payload（`.pi/extensions/tests/quality-gate.configured.smoke.cjs:1222–1284`）。锁保持全仓互斥、finally 释放；`gate.lock.cmd` 从命令行前缀改成 label（Q:380；`design.md` Risks 已说明）。`legacy-gate`→`go-toolchain` 是名称/校验改动，`failure-classify.ts:356` 后规则分支未变。 |

### 3. D4：删除面与文档矩阵

- `79fc6ffe` 去掉 legacy 的绝对路径、`/C echo ok` 和 `interop-down` 分支；`logPolicyDecision(` 在 Q 中由 9→8。没有配置化活调用指向被删副本：Q 导入 `cmdExeReachable`（`:108–121`），`exeReachable` 仍在 `gate-commands.ts:150–171` 内用，`winPath` 仍供 `:340–347` 调用。`gate-sample.ts:82` 的 `isCompileFailure` 只有 smoke 活引用，不再驱动运行时。
- `isInteropFailure` 分支与账本/非粘性处理仍在（Q:1116–1123、`:1285–1305`）；`isToolNotFound` 分支也还在，但 R-1 表明保留函数不等于兜底生效；链路判定与标注缺陷见 R-3。
- `docs/reference/harness/pi-extensions.md:129–137` 的执行矩阵和 `:246`「win32 / WSL interop 同样探测」符合接线：Q:932–943 将两者传 `interop=true`；`gate-commands.ts:224–253` 仍按宿主区分 win32 走 PATHEXT，WSL 先同名 native 再 PATHEXT。两者同按 `requires`，不是同一种搜索算法；`requires=[]` 无逐项文件探测。实际 Windows 进程未实测。

### 4. D1：空门禁早退与警告

Q:834–837 先判首次 `touchedCode`，**不是** `gateIsEmpty` 在触碰判断之前；这是 D1 伪代码的纯对话快速路径。Q:875–889 先清旧配置身份并更新快照，再判空门禁，在第二次触碰/粘性判断和任何平台/`requires` 探测（`:932–943`）、抢锁之前。隔离实测缺节/整节非法零门禁 spawn / `gate.check` / 锁。这里同时误挡了 `edit.map`（R-2）；正常告警只在模块实例内每原因一次，坏 JSON 与无 `.pi` 的实际结果见 R-5。

### 5. D2：shortCircuit

`.pi/extensions/quality-gate.ts:379–385` **先** `gateLog`，`:469–470` 再判短路；`break` 只离开当前侧命令循环。先触发短路的失败票据保留，后续命令及还没展开的 target 零票据/零跳过提示，另一侧继续。target 路径 `:397–444` 不读 `shortCircuit`。实测第一轮 `lint=false` 时只记 lint，下一轮纯对话 lint 转绿，selector、target 以及后接静态命令恢复。正常非零未命中不短路；signal/空输出边界见 R-7，target 超时另见 R-4。

### 6. 侧身份

Q:195–236 序列化的是 loader 求值后的 `GateCommandSet`；对象键递归排序、数组保序。Q:243–275 按变更侧清标签、粘性、报告、采样及工具链缓存，调用 loader 提示；同一模块实例内同会话同 reasonCode 最多一条，重复变化仍会清状态。实测仅调换 `env` 及 `shortCircuit` 属性顺序：后端/前端粘性照跑，零 `quality-gate-reloaded`；只改后端模式字符串：只剩前端重跑，恰记 `quality-gate-reloaded(target=backend)`。未见按 JSON 原文比较的副作用。

### 7. 七份 delta 逐条对照

| Delta | 实现、场景和删除核对 |
| --- | --- |
| `change-scope-gate:3,43,62` | `change-scope.sh:60–70` 读相对 base 的累计状态；`:90–94`、`:179–199` 实输出 `base/paths/targets/notices`，无 `testTargets`，每 target 按 tier 带 `cwd`；引擎 `:397–442` 只取匹配 tier，保留 cmd 原文作 label，不读 notices。真脚本直接测及引擎接线均通过（configured smoke `:1571–1625`）。回合快照增量和前端残留隔离未见回归；映射文字和超时契约差异见 R-9/R-4。 |
| `gate-command-config:3,23,55,77,117,139,143` | 新四场景分别有 SC1 `:1502–1512`、SC2 `:1548–1568`、SC3 `:1514–1519`、SC4 `:1521–1528`；SC4 有第二 target，没在 selector 后放静态命令，建议补上。loader 校验、label 分离、trigger、通用解析器/守卫取值仍接线；失败/告警的反例见 R-1/R-5/R-7。REMOVED 两条原契约（缺节回 legacy、legacy 侧路由等价）的 Reason/Migration 成立；`:141` 括注「字段集不变」漏写此次新增 `shortCircuit`。 |
| `gate-concurrency-control:3` | REMOVED 的两核默认已从引擎删除、转进 `.pi/project.json:12–20`，await 顺序仍串行；Reason/Migration 成立。全局锁和 mixed 降级未移除，behavior B1/B4 实跑通过。 |
| `gate-interop-health:3,22,43` | REMOVED 的预探确已无实现、不会再写 `interop-down`；C0 验无预探，C1–C5 验环境分类、记账、非粘性，D1/D3 与 F 盖真实/本机路径。第二条实际链路契约 **未**被 C6/D2 验证，见 R-3。 |
| `gate-toolchain-health:3,27,43` | 旧硬编码工具和 Windows 豁免被替换，Reason/Migration 成立。按侧缓存/失效（Q:243–293）、一侧缺失零实际命令且另一侧可跑、首边沿一条 policy 与 PATH 恢复提示都有 behavior G / configured I5–I6 的覆盖；事后缺失兜底仍有 R-1。 |
| `harness-fact-log:3,58,129` | 旧条款的 interop-down 场景删除合实，替代条款保留其余 policy；`gateLog` 仍用采样状态、稳定 label、旧 change 绑定和 diag，短路未执行目标无票据。环境失败 / 其他 policy 例外未写清（R-11），另有超时计失败反例（R-4）。 |
| `harness-project-profile:3` | 非法 root / 忽略逐项校验 / 路径归一未改，project-profile smoke 实跑通过；缺节走空门禁而布局仍生效。文件缺失承诺及无 `.pi`/坏 JSON 提示不一致见 R-10/R-5。 |

## 验收与真实账本

- `bash .pi/extensions/tests/run-smoke.sh` 在 `79fc6ffe` 的隔离副本串行执行：**exit 0，1465 条 ✅，13 个 `SMOKE OK`，45s**，副本未生成仓库级账本。初次副本取名 `repo`，仅 W5 失败；该用例硬写 `/home/x/Syntopica/...` 而实现按 repo basename 归一（`failure-fingerprint.smoke.ts:106–109`、`failure-classify.ts:167–171`），改用同名副本重跑全绿，未改用例。
- `openspec validate migrate-syntopica-gate-to-config`：**exit 0，valid**。有三条 >500 字符的 requirement 长度提示（`gate-command-config` 两条，`harness-fact-log` 一条），不是语义验收。未实测真实 Windows/WSL，也未在原仓制造 `.go` / eslint 编辑回合。
- 实库仅用 `node:sqlite` `readOnly:true` 查。审查前后均为 **`project-profile=5`、`gate-command-config=0`**，不是 brief 的 3 行：原两条 `git-unavailable`（178056、178058）仍在，另有三条 `invalid-quality-gate` / `backend.parser,frontend.parser`（178826、178830、178861）。后两条紧邻两次 startup，均晚于第二次提交。这个 target 与旧 loader 读取新值吻合：旧 `project-profile.ts:421,685` 将不认的 parser 留在等价默认规则上，非整节失效。D6 已明确不兼容：可接受为有限过渡，不是门禁执行问题；但旧加载器显然不止遇到一次，应先重启常驻父会话及其派发链。若必须容许新旧同时运行，可过渡期先不显式写 parser（两版缺省同规则），或先让兼容值随版本部署，再切配置。不删历史行。

## 结论

**需修后归档。** 最终 smoke 与 OpenSpec 校验虽绿，仍有实测的迁移等价性和契约偏差。若只修三条，先修 **R-1**（工具链异常不会被当代码故障反复记账）、**R-2**（关门禁不能丢文件归属）、**R-3**（保留的 interop 能力需要按真实链路提示和验收）。target 超时的 R-4 紧随其后；不应把它或静默缺提示当成已验证通过。未改实现、制品或 `.pi/settings.json`。

## 处置（2026-12-01，commit 682855c7）

11 条全部处置：Medium 5 条全修（不推迟）、Low 6 条全修。决策见 `design.md` D10–D15。

| 编号 | 处置 | 落点 / 说明 |
| --- | --- | --- |
| R-1 | 已修（D10） | `failure-classify.ts` 补 coreutils `env` 文案并去平台门控；`quality-gate.ts` 任何路由命中都归环境故障（记 `gate.check`、无 `ownership`、不粘性） |
| R-2 | 已修（D11） | `syncEditMap` 提前到空门禁早退之前；空门禁仍零 `gate.check`、零锁 |
| R-3 | 已修（D10） | `SpawnSpec` 带每命令 `route{kind,host}`；`（wsl环境）` 仅 `cmd+interop`，其余 `（本机）`；win32 cmd.exe 失败按真实失败处理 |
| R-4 | 已修（D12） | 只认 `killed`：中止静默、超时 warn 补跑不记账不粘性；未杀的 143 按真实失败 |
| R-5 | 已修（D13） | 四类原因码分离；先判可落账再占去重位。**无 `.pi` 目录时实测无任何可见通道**（提示只经账本），契约写成例外，补偿放 3d init 自检 |
| R-6 | 已修（D14） | 预算耗尽列齐所有未执行 target |
| R-7 | 已修（D14） | 双流皆空不短路；信号终止前有真实匹配输出仍短路 |
| R-8 | 已修（D15） | `tasks.md` 进度如实记录（第一波 20 块换 router；A–D / I 等 16 块第二步才切配置化） |
| R-9 | 已修（D15） | `change-scope-gate` 映射表对齐真脚本（`go test -short ./pkg/...`、platform 只出 `go vet ./...`）；`cwd` 区分「脚本必带」与「通用契约可选」 |
| R-10 | 已修（D15） | 删「删掉 `project.json` 等同外置前」；布局照旧、门禁进空命令集 |
| R-11 | 已修（D15） | `harness-fact-log` 分清执行事实 / 环境故障无 `ownership` / 显著裁决各自记 policy；明确不恢复 `interop-down` |

验证：全量 `run-smoke.sh` → exit 0 / **1484 ✅** / 13 SMOKE OK（较修复前 +19 条新断言）；`logPolicyDecision(` 恰 8；真实账本 `policy='gate-command-config'` 仍 **0**。
