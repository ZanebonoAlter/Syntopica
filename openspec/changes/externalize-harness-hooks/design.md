# design — externalize-harness-hooks

> 事实依据：`explore-findings.md`（A 逐处清单 / B 脚本三分类 / C 配置建议 / D 风险与分波 / E 不做）。行号基线 `005a3f8b`。

## D1. 落点：`.pi/project.json` 加两节，不新开文件
- **结论**：新增 `harness` 与 `devProcess` 两节，`TOP_KEYS` 白名单同步（`lib/project-profile.ts:355` 区）。`constraint-injection.json` 既有键（`indexDoc` / `domainDir` / `redlineSection` / `stages.docs` / `keywordDocs`）**不搬**——搬会破现有消费者 + 造双份漂移；只往它里面加 `sections`（14 条节名表，见 D5）。
- **理由**：`project.json` 已是消费方布局的单一落点，`project-profile.ts` 有完整的校验 / 一次性提示 / 缓存 / fallback 机器；3c 的硬约束「`project.json` 只能 init 写入」正好是消费方事实的正确去处。
- **取舍**：否决「新建 `harness.json`」——多一个文件就多一套加载与校验；否决「全部塞进 `constraint-injection.json`」——脚本侧也要读这些值。

## D2. 脚本解析协议（新 capability `harness-hook-resolution`）
- **结论**：`harness.scripts = { root, from: "repo"|"package", overrides? }`。解析顺序**固定**：
  1. 基准根：`from==="package"` → 包根（`new URL("..", import.meta.url)`，jiti 下 `import.meta.url` 是真实 file URL，已实测）；`from==="repo"` → `resolveRepoRoot(cwd)`。缺省 `"repo"`。
  2. `abs = join(base, root, name)`，或 `overrides[name]` 覆盖 `{script, from}`；校验沿用 `normalizeGateDir`（`lib/project-profile.ts:387`）：非绝对、无 `..`、无空白与 shell 元字符；`from==="package"` 额外要求解析结果仍在包根内。
  3. **预检存在性**（`existsSync`）——失败必须显式告警一次并**按调用方语义**处置（见 D3 的两条相反语义），`MUST NOT` 静默跳过。
  4. 执行时**显式传 `cwd: repoRoot`**（`pi.exec` 支持 `cwd`），不依赖 process cwd。
  5. 给脚本传配置**只能走 argv**（`pi.exec` 无 `env`）；优先复用已有 env 接缝（`constraint-digest.sh:45` / `constraint-coverage.sh:38` / `constraint-read-trace.sh:46`）的 argv 等价物（`--doc-root` 之类），保持 smoke 夹具可用。
- **落点**：新模块 `lib/hook-scripts.ts`（解析 + 预检 + 提示），`spec-gate.ts:457-476` `runScript` 接它，`lib/gate-commands.ts` selector 复用。
- **取舍**：否决「让 shell 脚本自己读 `project.json`」——没有 jq 保证，且会在每个脚本里复制一份 JSON 解析。

## D3. 两条路径的失败语义相反，不许套用同一套告警
- **结论**：
  - **`spec-gate` 的脚本（归档门禁）= fail-CLOSED**：路径解析不到 / 脚本缺失 → 显式告警 + 该检查判失败（今天会 `exit 127` → block 归档，且文案看不出根因）。改造后必须给出「脚本根配置错」这种能直接修的文案。
  - **selector（门禁命令）= fail-OPEN**：`selector-failed` 已有契约——该命令本轮跳过、不落 `gate.check`、一次性提示（`gate-commands.ts:378`）。保持。
- **理由**：两者一个是「不许放行」，一个是「不许卡住 agent」；混淆会把归档门禁变成静默放行，或把门禁命令变成硬阻断。

## D4. schema 名走既有推导源，禁止新增声明字段
- **结论**：`openspec/config.yaml` 顶层 `schema:` 是唯一事实源（`lib/ui-design-gate.ts:33-34` 已有 `CONFIG_REL` / `SCHEMA_LINE_RE` / per-repoRoot 缓存）。改三处：① 去掉 `lib/ui-design-gate.ts:25` 的 `UI_SCHEMA` 兜底常量（`workflowSchema===undefined` 分支改为「无 schema 即不判 UI」）；② `check-tasks-tail.sh:76` / `ui-prototype-check.sh:38` / `ui-verification-trace.sh:350` 改收 `--schema`，缺省仍 `syntopica-ui` 以保证既有 smoke 绿；③ `spec-gate.ts` 调用处把推导值传下去。
- **取舍**：否决「`.pi/project.json` 加 `schema` 字段」——`project-profile.ts:17` 与 `lib/ui-design-gate.ts:11-12` 两处注释都写明「可推导事实不得声明」，加了就是自己破自己的纪律。

## D5. 文档布局：14 条节名表进 `constraint-injection.json`，三个根进 `harness.docs`
- **结论**：
  - `sections: { "<path>": "<节名>" }`（实测 **14 条**，非旧清单的 16）写进 `.pi/constraint-injection.json`；`lib/stage.ts:305-307` `catalogSection` 改读配置，miss 仍返回 `null`（优雅退化为「整篇」）。
  - `harness.docs = { standardDir, researchDir, constitutionFile }` 提供 `constraint-injection.ts:765` 的 `walkDocs` 根、`:205` 的 `RESEARCH_DIR`、`:1414/:1862/:1946` 的宪法头。
  - `harness-telemetry.ts:118-120` 的 flow 域正则改为与 `domainDir` 同源（否则改名后遥测永远记 `digest:"absent"`，retro 会误读成「派发不带约束」）。
- **关键结构事实**：`buildStageRouting` 在有 `options.select`（配置）时直接 `return items`（`lib/stage.ts:394`），**走不到** `:397-421` 的四组兜底常量（`ROUTING_INDEX_DOC` / `ROUTING_UI_CONTRACT_DOCS` / `ROUTING_CODE_DOCS_BY_STACK` / `ROUTING_ACCEPTANCE_DOCS`）。所以那张表的**唯一实际作用**就是节名查表，不是「文档清单」——按文档清单去搬会顺手复制 13 条重复路径。
- **顺序**：先写配置再删常量（反了会掉一次「整篇」，注入体积暴涨到 `budgetBytes: 32768` 截断）。
- **取舍**：兜底常量**保留**（无配置语境下仍是合法缺省），只是 Syntopica 不再依赖它们；删不删由实现时看 smoke 是否用无配置语境跑路由装配（`constraint-injection.smoke.cjs` 待确认）。

## D6. dev-process：三样进配置，pidfile 必须同源
- **结论**：`devProcess = { patterns: string[], pidfiles: {dir, names}, startCommand }`。
  - `patterns` = 今天 `lib/dev-process-scan.ts:79-90` 的 8 条正则（字符串数组，**顺序与锚定不得变**）；缺省即这 8 条。
  - `pidfiles` = `{dir: ".pi/run", names: ["backend.pgid","front.pgid"]}`；`lib/dev-process-scan.ts:285-300` 与 `scripts/dev/start-dev.sh:121 pidfile_path()` 改为**同一事实**（脚本读扩展解析出的路径或读配置，不各写一份）。
  - `startCommand` 供 `dev-process-guard.ts:297` 的恢复文案。
- **取舍**：否决「正则改结构化字段（runtime/exe/args）」——8 条正则覆盖了 go-build 缓存路径与 Nuxt CLI 的多种形态，结构化会丢表达能力；字符串数组是最小外置。

## D7. `stack` 缺省改为「无」——本 change 唯一的语义变更
- **结论**：`backendRoot` 变 `string | null`（与 `frontendRoot` 对齐）；缺 `stack` → 两侧都不跑 + 新 reasonCode `missing-stack` 提示一次。
- **代价（实现时必核）**：`backendRoot` 现为非空 `string`，改 nullable 会波及 `test-scope-guard.ts:337-339`、`constraint-injection.ts:508-518` 的 `stackSignals` 派生、`emptyGateCommandSet`、`lib/edit-map.ts` 的 ignore 判定。**放最后一波**，且每处都要有「null 时怎么办」的明确写法（不是加 `!`）。
- **理由**：`backend-go` / `front` 是最纯粹的消费方假设，留着它等于包里还带 Syntopica 事实；缺配置就说「没配布局」，比猜一个目录诚实（与 3a 的 D1 同一条原则）。

## D8. 脚本三分类：不发明配置 DSL，让项目专有脚本留在消费方
- **结论**：
  | 归属 | 脚本 | 依据 |
  | --- | --- | --- |
  | **随包（17 通用 + 6 可配置）** | archive-readiness / browser-leak-guard / change-abandon / concurrency-status / constraint-digest / constraint-read-trace / diagrams-trace / feedback / gate-status / harness-retro / merge-spec-family / review-trace / router-discipline / scenario-trace / split-spec-family / test-assets + change-scope / domain-history / check-tasks-tail / ui-prototype-check / ui-verification-trace（+ 各自 `*.smoke.sh`） | 只依赖 openspec 约定、账本 schema 或可配置的路径 |
  | **消费方专有（留项目，靠 `overrides.from:"repo"` 引用）** | `test-patrol.sh`（14 片分片表 + 每片 cwd/args）、`check-standards.sh`（A–E 五段全是 Syntopica 结构断言）、`constraint-coverage.sh`（包→域映射表）、`doc-impact.sh`（域/黑名单/文档清单）、`scripts/dev/start-dev.sh`（进程名与端口） | 它们断言的是**项目结构本身**，不是路径。要通用化就得发明「分片表 DSL」「检查项 DSL」，那是独立设计题 |
  | **init 生成（3d）** | `scripts/harness/systemd/*.{service,timer}` | 品牌命名的部署资产 |
- **理由**：3c 的目标是「包能装到公司项目并跑起来」，不是「所有脚本都通用」。把这些留在消费方，3b 的工作量从「发明两个 DSL」降到「定一条解析协议 + 一个 overrides 字段」，且 3d 的 init 有明确的「哪些脚本要拷/要生成」清单。
- **取舍**：否决「本轮就把 test-patrol 分片表配置化」——那是给一个项目专属的分片策略做通用抽象，收益低、验证成本高。

## D9. 同源收口三处已存在的漂移（只统一来源，不改判定）
1. **域白名单**：`check-standards.sh:122`（6 项，含 `discovery`）vs `doc-impact.sh:28`（5 项，少 `discovery`），两者注释都声称「与对方一致」。→ 统一为「从 `domainDir/*.md` 派生」，与 `domain-history.sh` 同源；判定内容不变（谁多谁少由目录实际文件决定）。
2. **黑名单**：`doc-impact.sh:122-135` 写死 `backend-go/frontend/`、`front/.output/` 等并注释「与 `lib/edit-map.ts` 的 `isExcludedPath` 同口径」，而 `edit-map.ts:155-160` 早已是 gitignore + `ignorePaths`。→ `doc-impact.sh` 改读 `ignorePaths`（通过 argv 传入），删注释里的错误承诺。
3. **pidfile**：`scripts/dev/start-dev.sh:121` vs `lib/dev-process-scan.ts:287`。→ 见 D6。
- **理由**：外置时若不收口，两份矛盾会**各自进配置、各自被当成真相源**，比现在更难查。

## D10. 纯标签清理与回归锚点
- **结论**：10 个文件头的 `@Syntopica`（12 处）与体内项目名提及改名（中性措辞：`harness` / `本仓`）。**例外**：`tests/failure-fingerprint.smoke.ts:36/:108/:120/:130` 的 fixture 是「剥仓库根前缀」规则的回归锚点——改名必须**同步改断言**，否则测试仍绿而规则实际失效。
- **落点**：`dev-process-guard.ts:2`、`tool-output-spill.ts:2`、`harness-telemetry.ts:2/:4`、`constraint-injection.ts:2/:255/:815/:2625`、`lib/{policy-decision,dev-process-scan,session-rollup,archive-accounting,edit-map,harness-log}.ts:2`、`lib/gate-sample.ts:76`、`lib/project-profile.ts:160`、`quality-gate.ts:1144`、`lib/edit-map.ts:155/:318`。

## D11. 项目事实必须落在消费方配置里，包内默认值改成「中性」（review R-1，修订 D1/D6）

- **结论**：Syntopica 把 `harness` 与 `devProcess` **显式写进** `.pi/project.json`（脚本根 / 命令模板 / 三个文档根 / 8 条 dev 正则 / pidfile / 启动命令）。包内默认值改中性：
  | 字段 | 旧缺省（= Syntopica 事实） | 新缺省 |
  | --- | --- | --- |
  | `harness.scripts` | `{root:"scripts/harness", from:"repo"}` | **保留**（这是仓库约定，不是某项目的事实） |
  | `harness.commands` | 一串 `bash scripts/harness/*.sh …` | 保留同形（`{scripts}` 占位后仍成立） |
  | `harness.docs.*` | `docs/reference/standard` / `docs/research` / `AGENTS.md` | **null**（该能力不启用；注入侧不扫标准目录、不引宪法文件） |
  | `devProcess.patterns` | 8 条 Go/Nuxt 正则 | **[]**（不认领任何进程） |
  | `devProcess.pidfiles` | `.pi/run/{backend,front}.pgid` | **null** |
  | `devProcess.startCommand` | `bash scripts/dev/start-dev.sh` | **null**（文案退化为不带命令的说明） |
- **理由**：review 实测「`.pi/project.json` 与 3b 前完全一致」，等于项目事实仍从包内默认值消费——搬包后公司项目不写配置就会静默继承 Go/Nuxt 规则与 Syntopica 文档路径。这与 3a D1（缺配置 = 不猜、不假装）同一条原则。
- **代价与纪律**：所有消费方必须处理 null/空（已有 nullable 范式）；**夹具纪律**——依赖这些默认值的 smoke 必须补写配置，不许把默认值改回去。逐字节等价由「Syntopica 显式配置 = 旧字面量」保证，而非由默认值保证。
- **提示**：缺失不提示（中性缺省是合法状态，不是错误）；只有「写了但非法」才提示。

## D12. 脚本读配置的通道：静态事实走配置、单次参数走 argv（review R-2，修订 D2 第 5 条）

- **结论**：D2 原写「给脚本传配置只能走 argv」，与实现（`lib/config.sh` 的 `cfg_value` 直读 `project.json`）不一致。修订为**两条通道各管一类**：
  - **单次调用参数**（本次要处理哪个 change、哪一侧、哪个 tier、用哪个 schema）→ **argv**，由调用方（扩展）解析后显式传入。
  - **静态项目事实**（`stack` 根、`domainDir`、`ignorePaths`、`pidfiles`）→ **脚本自己读配置**（统一经 `lib/config.sh`，`node -p`，不依赖 jq）。理由：脚本必须能**人工直接执行**（`gate-status` / `archive-readiness` / `start-dev` 都是人手跑的），那时没有扩展替它传 argv。
- **纪律**：同一事实只允许一处读法（不许一个脚本 argv、另一个脚本直读）；`cfg_value` 的缺省值必须等于该脚本外置前的字面量，且**随消费方配置**而非包内默认值。
- **取舍**：否决「全部走 argv」——人工执行会丢配置；否决「全部直读」——schema/tier 这类单次参数放进配置文件会造成「配置随调用变化」的假象。

## 核心逻辑（伪代码）

```text
resolveHookScript(name, {cwd, profile}):
    cfg = profile.harness.scripts                    // 缺失 → 缺省 {root:"scripts/harness", from:"repo"}
    ent = cfg.overrides?[name] ?? {script: name, from: cfg.from}      // D2 顺序固定
    base = ent.from === "package" ? packageRoot(import.meta.url) : resolveRepoRoot(cwd)
    abs  = normalizeGateDir(join(base, ent.script === name ? cfg.root : "", ent.script))
    if ent.from === "package" and !abs.startsWith(packageRoot): return {error:"escapes-package"}
    if !existsSync(abs): return {error:"missing-script", path: abs}   // 不静默
    return {path: abs, cwd: repoRoot}                                 // 执行显式传 cwd

spec-gate（fail-CLOSED）：resolve 失败 → 告警「harness.scripts 配置/脚本缺失」+ 该检查判失败
selector （fail-OPEN）：resolve 失败 → selector-failed：跳过该命令、不落 gate.check、提示一次
```

边界：`from:"package"` 在 3b 只是协议（脚本还没搬）；`overrides` 里 `script` 允许带子目录，但仍在基准根内。

## Risks / Trade-offs

- **`spec-gate` 是 fail-closed**：`scripts.root` 写错会让整仓**无法归档**，且旧文案是 `exit 127` 看不出根因。缓解：D3 的显式告警 + Wave 1 专门用「故意写错的副本」验证一次。
- **文档根改名 = 零报错静默退化**：`catalogSection` 全 miss 只是让注入变「整篇」→ 体积暴涨被 `budgetBytes` 截断。缓解：Wave 2 用 `constraint-digest --brief` 的**改前改后字节 diff** 卡住。
- **遥测正则失配最隐蔽**：域改名后 `digest:"absent"` 会被 retro 读成「派发不带约束」。缓解：正则与 `domainDir` 同源 + smoke 断言改名后仍能解析。
- **`backendRoot` nullable 是跨模块改动**：后果出现在 `constraint-injection` 的 `stackSignals` 与 `test-scope-guard` 的判定里。缓解：单独一波（Wave 6）+ 每处写清 null 语义。
- **`pi.exec` 无 `env`**：给脚本传配置只能 argv；想走环境变量就得 `bash -c 'export …'`（会多一层 PID，3a 刚去掉这层）。缓解：统一 argv。
- **脚本三分类的边界争议**：`doc-impact.sh` 归「消费方专有」意味着包不自带文档影响检查——3d 必须把它列进模板清单。已在 D8 写明。
