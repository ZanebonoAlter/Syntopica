# design — externalize-toolchain-commands

> 事实依据见 `explore-findings.md`（命令集全貌 / 侧归属判断点 / 下游 label 依赖 / smoke 硬护栏）。行号基线 `064e05a2`。

## D1. 绞杀者：两条路径并存，Syntopica 本 change 不迁移
- **结论**：`qualityGate` 节缺失 → 走现有代码路径，一行不动；存在 → 走配置化执行路径。Syntopica 的 `.pi/project.json` 本 change 不加 `qualityGate`。
- **落点**：`quality-gate.ts` 读 profile 后分流；`lib/gate-commands.ts`（新）
- **取舍**：否决「把 legacy 每个怪癖都做成配置」——探路估算需要约 15 类字段，外加两个只为重放旧 `pi.exec` 形状（`bash -c "GOMAXPROCS=2 …"`、`cmd.exe /C "cd /d … && set …"`）的 runner 模式；`C:\Users\Admin\go\bin\golangci-lint.exe` 这类机器专属路径会被合法化，而 smoke 对这些形状有逐字断言，改造风险全压在「零行为变化」上。代价：两条路径并存到 Syntopica 迁移为止（下一个 change 消化，那次 spawn 形状的有意变化会被单独审）。

## D2. 命令身份四分离 + 侧登记表
- **结论**：内部身份 `(side, id)`；账本与提示用 `label`；`stickyFailures` / `failureReports` / `gateOkStates` **仍以 label 字符串为键**（三个 Map 的既有逻辑不动，下游 harness-retro / gate-status 按 `$.cmd` 分组不断）。侧路由统一经 `sideOfStickyKey(label)`：legacy 模式等价旧规则（`pnpm lint` → frontend，其余 backend）；配置化模式查 `labelSide` 登记表，未知 label 丢弃 + 提示一次。跨侧 label 重复 → 后声明的命令丢弃 + 提示。
- **落点**：`quality-gate.ts:625-632`（侧路由）、`:575-584`（前端禁用清理改为「清该侧全部 label」）、`lib/project-profile.ts`（登记表）
- **取舍**：否决「sticky 键改成结构化对象」——三个 Map 与所有读写点都要改，smoke 的 L/N/O/Q/T 场景全压在这上面；字符串键 + 登记表改动面最小，且 legacy 模式下可证等价。

## D3. 配置 schema
侧级（`qualityGate.sides.<side>`）：

| 字段 | 缺省 | 规则 |
| --- | --- | --- |
| `commands[]` | `[]`（该侧无自动门禁） | 顺序即执行顺序 |
| `trigger` | 不声明 = 侧根下全部路径 | `includeSuffixes` / `includeNames`（并集）− `excludeSuffixes`；`includeNames` 匹配侧根**直属**文件名 |
| `requires` | `[]` = 不探测 | 可执行文件名数组；任一不可达整侧 fail-open |
| `env` | `{}` | 叠加在进程环境上 |
| `parser` | `legacy-gate` | 见 D6 |

命令级（`commands[]` 元素）：

| 字段 | 必填 | 规则 |
| --- | --- | --- |
| `id` | 是 | 侧内唯一，`[a-z0-9-]+` |
| `kind` | 是 | `lint` / `vet` / `build` / `test` / `typecheck`（只作分类，不改变行为） |
| `argv` | 与 `selector` 二选一 | 非空字符串数组 |
| `selector` | 与 `argv` 二选一 | 见 D5 |
| `label` | 否 | 缺省 `<side>.<id>`；跨侧唯一 |
| `cwd` | 否 | 缺省侧根；仓库内相对路径（复用 R-6 / R-7 的校验：绝对 / `..` / 元字符拒绝） |
| `timeoutMs` | 否 | 缺省 120000；上限 180000（= 锁 TTL，见 Risks） |

- **落点**：`lib/project-profile.ts`（校验）、`lib/gate-commands.ts`（求值）
- **取舍**：否决 `phase: manual`（只声明不执行的命令清单）——init 完全可以在自己的产物里记录验证命令，引擎不需要知道；YAGNI。否决 `windowsArgv`——配置化路径不走 cmd.exe（D4），不需要 Windows 专属 argv。

## D4. 配置化路径的执行方式
- **结论**：不设模式开关，按「`argv[0]` 在 PATH 上解析到的文件类型 × 运行平台」选执行方式：

| 解析结果 | Linux / macOS | win32 原生 | WSL（非 win32 且 `cmd.exe` 可达） |
| --- | --- | --- | --- |
| 普通可执行文件（无 PATHEXT 后缀） | 直接参数 + cwd + env | — | 直接参数 |
| `.exe` / `.com` | — | 直接参数（绝对路径；侧 env 非空时同 `.cmd` 行） | `cmd.exe /d /c` 独立参数 + `cd /d <winPath(cwd)>`（沿用 legacy 对 go.exe 的做法） |
| `.cmd` / `.bat` | 不可达（无 interop 时） | `cmd.exe /d /c` 独立参数，含 `cd /d <cwd>` | 同上 `.exe` 行 |

  - **pi 的命令执行通道只有 `{cwd, shell:false}`**（`core/exec.js`）：没有 `env`、没有 `windowsVerbatimArguments`。因此：环境变量 MUST 以不依赖执行通道的方式施加——直接参数形态用 `env K=V … <argv>` 前缀（coreutils `env`），cmd.exe 形态用 `set K=V &&`；cmd.exe 命令 MUST 以**独立参数**传入（`/d` `/c` `cd` `/d` `<cwd>` `&&` `set` `K=V` `&&` `<file>` `<arg…>` 各一项，任何一项不含引号），不拼成带内层引号的单串——否则 node 会把内层 `"` 转义。含空格的项由执行通道自行加引号，恰好是 cmd 认的形态。
  - 拼入 cmd.exe 的每一项做保守校验：含 `"` `^` `&` `|` `<` `>` `%` `!` `(` `)` 或换行 → 拒绝该命令 + 提示一次。WSL 下 cwd 不在 `/mnt/<盘符>/` 下 → 拒绝 + 提示。路径拼接按目标平台（win32 用 `path.win32`），保证形状与宿主无关、smoke 可在 Linux 上断言。
  - `requires` 探测与执行**共用同一个解析结果**（探测说可达，执行就用那个文件）。非 win32 下先按同名文件找（native），找不到且 `cmd.exe` 可达再按 PATHEXT 找。
  - 不做 legacy 的 `cmd.exe /C echo ok` 每回合预探；interop 故障靠执行输出的环境特征识别（复用 `isInteropFailure`，不加 sticky）。平台身份（win32 / native / WSL）会话内判一次。`selector` 产生的 target 始终 `bash -c`。
- **落点**：`lib/gate-commands.ts`（`checkRequires` / `buildSpawn` / `winPath` 纯函数，带 `platform` / `interop` 参数便于 smoke 断言形状；产出只有 `{file, args, cwd, timeoutMs}`）、`quality-gate.ts`（平台身份判定）
- **取舍**：否决「配置化路径不支持 Windows / interop」——用户的目标项目就在 Windows（Maven），不支持等于白做。代价：cmd.exe 行的引号与 `cd /d` 组合本机（Linux）无法实测，只能断言形状，真实执行由用户在 Windows 上验收（tasks 9-A）；沿用的正是 legacy 已在用户机器上跑通的组合，风险可控。

## D5. 选择器 JSON 协议
- **结论**：`selector: {adapter: "json-script", script, args?, tier?, timeoutMs?, budgetMs?}`。执行 `bash <repoRoot>/<script> <args...>`（15s，上限 30s），解析 stdout JSON `{targets:[{cmd, tier, cwd?}]}`，按 `tier` 过滤（省略 = 不过滤，全部 target 都执行、所属侧为声明它的命令的侧）后按序串行；每条 `bash -c <cmd>`，cwd = `<repoRoot>/<cwd ?? 侧根>`，label = `cmd` 原文；每条开始前比较 `budgetMs`（缺省 300000），超预算跳过 + 提示、不落账。脚本非零 / JSON 非法 → 提示一次、跳过该命令，**不回落任何静态命令**。
- **落点**：`lib/gate-commands.ts`
- **取舍**：协议就是 Syntopica `change-scope.sh --json` 的现有输出，升格为通用契约；脚本本身是项目专属物（init 模板化时生成），不进 package。target 的 `cmd` 是 shell 串，信任级别与项目脚本相同。

## D6. 解析器选择
- **结论**：`extractFailurePaths(output, {repoRoot, sessionId, parser?})`。`legacy-gate`（缺省）= 现有全部规则；`generic-path` = 通用 `path.ext:LINE[:COL]` + 整行裸路径 + `file:[LINE]` / `file:[LINE,COL]`（javac / Maven surefire / checkstyle 形式），**不走** Go 包锚点、不读 go.mod、不发 `go-mod-missing`。
- **落点**：`lib/failure-classify.ts`
- **取舍**：不新增「错误类别分类」——归因与分类本来分离（`classifyFailureOwnership` 只吃路径集合）；`generic-path` 只保证给出路径。

## D7. 守卫适配器开关
- **结论**：`testScopeGuard.adapter`：`go-test`（缺省 = 现分类器）/ `off`（入口放行、不记账、不提示）；其它值视同 `go-test` + 提示一次。
- **落点**：`test-scope-guard.ts`
- **取舍**：`maven-test` / `gradle-test` 适配器另开 change——现有分类器是深度 Go 专属的文本解析（flag 跳过表、cwd 等于后端根），泛化等于重写。

## D8. 校验与降级
- **结论**：整节非法（非对象 / `sides` 非对象）→ `qualityGate = null`（= legacy）+ 提示 `invalid-quality-gate`；命令级非法（缺 id / id 重复 / argv 与 selector 并存或皆缺 / argv 非字符串数组 / cwd 越界 / label 跨侧重复 / timeoutMs 越界）→ 丢弃该命令 + 提示。所有配置告警走 `warnProjectProfileOnce`，**`quality-gate.ts` 不新增 `logPolicyDecision(` 调用点**（policy-decision smoke :458-466 断言恰九处）。
- **落点**：`lib/project-profile.ts`
- **取舍**：命令级丢弃而非整节作废——一条写错不该让整侧门禁消失。

## D9. 共享骨架不动 + 热更新边界
- **结论**：调度（子线程旁路、纯对话早退、快照）、锁（`gate:<side>[+side]`、TTL 180s）、采样、归属（mine / foreign / mixed）、账本 payload 字段集、两处 `toolchain-down` 落账点——配置化路径全部复用。会话内 profile 模式切换（legacy ↔ configured）→ 清空全部；配置化某侧的**生效配置**（label 集、`requires`、`env`、`parser`、命令内容）任一变化 → 只清该侧 sticky / reports / gateOkStates / toolchain 缓存；都提示 `quality-gate-reloaded`（review R-2：只比 label 集会漏掉只改 `requires` 的情形）。
- **落点**：`quality-gate.ts`
- **取舍**：清空 sticky 是保守选择——最坏少跑一轮粘性复检；会话中途改配置是罕见操作。

## D10. 测试策略
- **结论**：现有 smoke 一字不改（基线 1251 ✅ / 12 SMOKE OK）；新增 `quality-gate.configured.smoke.cjs` 覆盖配置化路径（Go 风格 + Java 风格两组配置）。**不做**「无配置 vs 显式 Go 配置」的 `pi.exec` 形状等价对照——spawn 形状本来就有意不同（D1 / D4），等价只在「账本口径 / 侧归属 / 粘性语义」层面，由新 smoke 的断言覆盖。
- **落点**：`.pi/extensions/tests/`
- **取舍**：形状等价留给 Syntopica 迁移那个 change 做（届时形状差异本身就是要审的对象）。

## 核心逻辑（伪代码）

```text
// ① 求值：profile → 命令集（lib/project-profile.ts）
func resolveGateCommands(profile):
    if profile.qualityGate 节缺失: return null                         // D1：legacy，一行不动
    if 整节非法: warnOnce(invalid-quality-gate); return null
    for side in [backend, frontend]:
        s = qg.sides[side] ?? {commands: []}
        side.trigger  = compile(s.trigger)        // include 并集 − exclude；无 include = 全纳
        side.requires = s.requires ?? []
        side.env      = s.env ?? {}
        side.parser   = s.parser ?? "legacy-gate"
        for c in s.commands:
            if !validate(c): warnOnce(invalid-quality-gate, c.id); continue   // D8
            label = c.label ?? side + "." + c.id
            if label in labelSide: warnOnce(invalid-quality-gate, label); continue
            cmds.push({side, id: c.id, kind: c.kind, label, argv: c.argv, selector: c.selector,
                       cwd: c.cwd ?? sideRoot, timeoutMs: c.timeoutMs ?? 120000})
            labelSide[label] = side                                       // D2：侧登记表
    return {cmds, labelSide}

// ② 回合主流程（共享骨架不变，只标配置化分支）
on turn_end:
    if childSession or (无代码工具 and sticky 为空): return
    snapshot = git diff/ls-files；profile = getProjectProfile(repoRoot, sid)
    if profileModeChanged(profile): clearSticky/reports/gateOkStates/toolchain; warnOnce(quality-gate-reloaded)   // D9
    if profile.frontendRoot == null: dropSticky(side = frontend)
    backendHit  = matchTrigger(snapshot.new, cmds.backend.trigger)      // legacy: ^<root>/.*\.go$
    frontendHit = matchTrigger(snapshot.new, cmds.frontend.trigger)     // legacy: ^<root>/ 非 .md
    backendIn  = backendHit  or sticky.anySide(backend)
    frontendIn = frontendHit or sticky.anySide(frontend)
    if !(backendIn or frontendIn): return
    for side in selected:
        if !allReachable(side.requires): skipSide(side); log(toolchain-down, target: side); continue   // 复用既有落账点
    lock = acquire("gate:" + sides joined); if held: policy(gate-lock-held); return
    for side in selected:                                              // 先 backend 后 frontend
        for cmd in cmds[side]:
            targets = cmd.selector ? runSelector(cmd.selector, tier) : [cmd]     // D5；失败 → warnOnce, continue
            for t in targets:
                if now > budget: notice(skipped); break
                r = spawn(t)                                           // D4：argv + cwd + env；selector target 走 bash -c
                paths = extractFailurePaths(r.out, {repoRoot, sid, parser: side.parser})   // D6
                ownership = classifyOwnership(paths, mine, foreign)
                gateLog(t.label, r.code, r.ms, r.out)                  // $.cmd = label，payload 字段集不变
                if r.code != 0 and ownership in {mine, mixed, degraded}: sticky.add(t.label)

// ③ 侧路由（D2）
func sideOfStickyKey(label):
    return legacy ? (label == "pnpm lint" ? frontend : backend)       // 逐字节等价旧规则
                  : labelSide[label] ?? DROP(提示一次)
```

边界：`commands` 为空的侧 trigger 命中也不跑、不探测；`requires` 为空不探测；`selector` 的 target label 也进登记表（执行时登记）。

## Risks / Trade-offs

- **两条路径并存**：维护面翻倍，直到 Syntopica 迁移（下一个 change）后删 legacy。
- **Windows 两种执行方式本机无法实测**：win32 原生 `.cmd` 包装与 WSL interop（`cmd.exe` + `cd /d`）在树莓派上只能断言拼出来的形状，真实执行要用户在 Windows 上各验一遍（tasks 9-A）。interop 沿用的是 legacy 在用户机器上已跑通的组合。
- **Maven 冷启动可能撞 180s 上限**：首次编译要下依赖，超过 `timeoutMs` 上限会记一次失败并在下回合粘性重跑（那时依赖已缓存）。预热一次即可；放宽上限要先改锁续租，另开 change。
- **`timeoutMs` 上限 = 锁 TTL（180s）**：单条命令超时不能超过锁的存活期，否则活锁会被当 stale 覆盖；需要更长命令的项目得拆分或调脚本。
- **`generic-path` 只给路径不给分类**：Maven surefire 的失败原因不会进 diag 分类；harness-retro 的 Go 特征匹配对新栈无效（不报错，只是不归类）。
- **栈耦合未清完**：`test-patrol.sh` / `check-standards.sh` / `dev-process-scan.ts` 仍假设 Go + pnpm；init 模板化时处理。
- **Syntopica 迁移时 label 要保名**：四个静态名（`golangci-lint` / `go vet` / `go build` / `pnpm lint`）与 domain cmd 原文是账本历史分组键，迁移配置必须原样沿用。
- **Syntopica `change-scope.sh` 现输出键是 `testTargets` 且无 `cwd`**，与通用协议的 `targets` 不同——legacy 路径自己内联解析不受影响；Syntopica 迁移 change 要让脚本改输出 `targets`。
- **legacy 可达的唯一文本变更**：共享谓词 `isToolNotFound` 增加了 `spawn … ENOENT` 形态（review R-1 兜底）。legacy 路径只 spawn `bash` / `cmd.exe` / `git`，工具本体一律经 `bash -c` 查 PATH（缺失文案是 `command not found`），所以任何能跑 pi 的宿主上 legacy 输出都不可能出现该串；唯一理论输入是宿主连 bash 都没有——那时旧判法是「代码失败 + 粘性」，新判法是「环境故障」，方向更对，如实记为已知差异而非零变化。
- **引号边界**：cmd 链路里以 `\` 结尾且含空格的参数（如 `-Dx=C:\My Repo\`）经 mvn.cmd 转给 java.exe 时，MSVCRT 会把结尾 `\"` 当转义——罕见，不处理。
