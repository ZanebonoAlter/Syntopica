
## 配置范式与落点（project-profile 是唯一既有范式）

3b 新增配置项一律沿 `.pi/extensions/lib/project-profile.ts` 范式，不新开加载器。

**现有落点**：`.pi/project.json`，`PROFILE_REL=".pi/project.json"`（project-profile.ts:196 附近）。
已接纳的顶层键白名单 `TOP_KEYS = ["stack","ignorePaths","qualityGate","testScopeGuard"]`（project-profile.ts:364 区）。
未在白名单的键 → `collectUnknownKeys` 收进 `unknown-key` reasonCode 一次性提示后**忽略**（不是报错）。
→ 3b 新增的键**必须**加进 TOP_KEYS，否则会被当未知键吞掉。

**必须复用的三件套**：
1. 一次性提示：`PROJECT_PROFILE_REASON_TEXT`（project-profile.ts:190-210）加 reasonCode + 中文文案；`emitWarnings`（:236）负责去重（key=`sessionId:reasonCode`）与落账（policy=`project-profile`，`logPolicyDecision`）。落账前置：有真实 sessionId 且仓库有 `.pi` 目录，否则不落账也不占去重位。
2. 按 label/target 去重的那类告警用 `warnGateOnce(repoRoot, sessionId, reasonCode, target)`（:298），policy 固定 `gate-command-config`，去重键 `sessionId:reasonCode:target`。外部模块（edit-map / ui-design-gate）用 `warnProjectProfileOnce`（:267）。
3. 读盘：`getProjectProfile(repoRoot, sessionId)`（:985）带 mtime+size 缓存 + 命中时补发提示；异常兜底 `defaultProfile()` 不抛（"配置是可选增强"硬约束，D2）。`resolveRepoRoot(cwd)`（:966）走 `git rev-parse --show-toplevel`，失败回退 cwd，同步、按 cwd 缓存。

**关键禁令**（project-profile.ts:11 注释）：禁用 `import.meta.url` / `__dirname` 定位**仓库**——引擎 smoke 是 esbuild bundle 后在 tests/ 下跑的。但 3c 的"包内路径"需求需要**包根**（不是仓库根），那是不同用途，可用 `import.meta.url`（jiti 下是真实 file URL），两者必须分开命名（`packageRoot` vs `repoRoot`）。

**reasonCode 现状全集**（新增时照此扩）：missing-file / invalid-json / invalid-stack / invalid-backend-root / invalid-frontend-root / invalid-ignore-paths / unknown-key / go-mod-missing / openspec-schema-missing / git-unavailable / invalid-quality-gate / missing-quality-gate / invalid-test-scope-guard / quality-gate-reloaded / selector-failed；gate 侧另有 spawn-rejected / exe-unresolved / unknown-gate-label / gate-label-collision。

**引用**：.pi/extensions/lib/project-profile.ts:TOP_KEYS、.pi/extensions/lib/project-profile.ts:PROJECT_PROFILE_REASON_TEXT、.pi/extensions/lib/project-profile.ts:getProjectProfile、.pi/extensions/lib/project-profile.ts:warnGateOnce、.pi/extensions/lib/project-profile.ts:resolveRepoRoot、.pi/extensions/lib/project-profile.ts:normalizeRepoRelativeDir

<!-- pinned 2026-12-01T01:51:10Z -->

## 脚本调用协议（两条互不相同的路径解析规则）

扩展调 `scripts/harness/*.sh` 有**两条独立通道**，3c 搬包前必须分别处理：

**通道 1 — spec-gate 硬编码字面量（23 处）**
`.pi/extensions/spec-gate.ts` 直接拼字面量数组传给 `runScript(pi, ctx, ["scripts/harness/xxx.sh", ...])`（:230/236/242/251/275/294/317/345/512）。
`runScript`（spec-gate.ts:457-476）= `pi.exec("bash", args, { signal, timeout: TIMEOUT_MS })`，**不传 cwd** → 依赖 session cwd 恰好是仓库根。路径是**裸仓库相对**，没有 `repoRoot` 前缀。
其余字面量出现在**用户可见文案**（:8-31 文件头、:365、:659、:664、:666 归档失败指引）—— 改这些需要「命令模板」而非单纯路径。
其它文件的文案级引用：`test-scope-guard.ts:64-65`（test-patrol 指引）、`constraint-injection.ts:1176/1204`、`lib/stage.ts:326`（`digestHow`）、`router-discipline.ts:211`、`lib/harness-log.ts:25`。

**通道 2 — qualityGate selector 配置（已外置）**
`.pi/project.json` → `qualityGate.sides.<side>.commands[].selector.script`（仓库相对，如 `scripts/harness/change-scope.sh`）。
解析：`lib/gate-commands.ts:377-390 buildSelectorSpawn` → `bash <repoRoot>/<script> <args…>`，cwd = **仓库根**，超时 `selector.timeoutMs`（缺省 15s，上限 30s）。校验走 `normalizeGateDir`（project-profile.ts:387）：`.`/`./` = 仓库根，其余要求非绝对、无 `..`、无空白/shell 元字符。
→ 3c 若要「包内脚本」，此处需新增协议字段（如 `scriptFrom: "repo" | "package"`），**不能**靠 `..` 相对穿越（校验会拒）。

**已外置的同类事实**：`.pi/project.json` `qualityGate` 每侧 `root`/`commands`/`requires`/`env`/`parser`/`trigger`，`testScopeGuard.adapter`。quality-gate.ts 已完全配置驱动（:27 注释「命令集全部来自 .pi/project.json」），残留只有 Go 专属**解析器**（`parser:"go-toolchain"`），已是可选项。

**引用**：.pi/extensions/spec-gate.ts:runScript、.pi/extensions/lib/gate-commands.ts:buildSelectorSpawn、.pi/extensions/lib/project-profile.ts:normalizeGateDir、.pi/project.json:qualityGate

<!-- pinned 2026-12-01T01:51:10Z -->

## 文档布局耦合：路径已外置，残留=节名图例14条+2扫描根+宪法文案

文档布局耦合比旧清单小：**路径已基本外置，残留的是「节名图例」+ 两个扫描根 + 文案**。

**已外置（不要重复做）**：`.pi/constraint-injection.json` 已有
- `indexDoc: "docs/reference/constraints-index.md"`
- `domainDir: "docs/reference/flow"`（缺省 `DEFAULT_DOMAIN_DIR`，lib/stage.ts:314）
- `redlineSection: "业务约束与不变量"`（缺省 `DEFAULT_REDLINE_SECTION`，lib/stage.ts:315）
- `stages.<stage>.docs.{required,conditional.backend/frontend}` —— 实测 6 阶段并集 = **13 条**路径，覆盖 ROUTING_DOC_CATALOG 中除 `constraints-index.md` 外的全部 13 条。
- `keywordDocs[].{doc,section,keywords}`（9 条 flow 域）
`finalizeConfig`（constraint-injection.ts:504-522）校验 domainDir/redlineSection，并从 `profile.backendRoot/frontendRoot` 派生 `stackSignals` 前缀。

**真残留**（A2 清单主体）：
1. `lib/stage.ts:196-303` `ROUTING_DOC_CATALOG` —— 实测 **14 条**（不是 16），作用双重：① 配置缺失时的兜底文档清单（`STAGE_ROUTING_PLAN` + 四个常量）；② **唯一维护节名的地方**（`catalogSection(path)` :306，配置只写路径不写节名，防两处漂移）。14 条：
   - `docs/reference/constraints-index.md` → "执行规范（how，写对代码）"
   - `docs/reference/standard/frontend/layout.md` → "Requirements"
   - `docs/reference/standard/frontend/interaction.md` → "Requirements"
   - `docs/reference/standard/backend/code-style.md` → "格式与静态分析"
   - `docs/reference/standard/backend/lint.md` → "推荐启用 linters"
   - `docs/reference/standard/backend/package-layout.md` → "Domain 三层结构（统一约束）"
   - `docs/reference/standard/backend/testing.md` → "测试分层"
   - `docs/reference/standard/frontend/code-style.md` → "1. 通用约定"
   - `docs/reference/standard/frontend/lint.md` → "启用规则"
   - `docs/reference/standard/frontend/testing.md` → "单元测试（Vitest）"
   - `docs/reference/standard/shared/test-design.md` → "永久业务测试只留两类"
   - `docs/reference/standard/shared/commit-pr.md` → "提交前检查"
   - `docs/reference/standard/shared/doc-authoring.md` → "目录职责表"
   - `docs/reference/开发执行规范.md` → "13. change 头部声明与图表达（stage / 域 / diagrams marker）"
   **关键安全网**：`catalogSection` 未知路径返回 `null` → `readHow(path,null)` 输出「整篇」，即自定义路径**已经优雅退化**。所以外置这 14 条 = 把「节名图例」搬进配置，不改判定语义。
2. `constraint-injection.ts:765` `walkDocs(cwd, "docs/reference/standard", 2)` —— JIT `doc-impact-applies` 标签扫描根，**写死**，与 `domainDir`（已配置）不对称。`scanAppliesTags(cwd, domainDir)` :757。
3. `constraint-injection.ts:205` `const RESEARCH_DIR = "docs/research"` —— pin_finding 的 research 落点（:2583/:2609/:2629 文案同源）。
4. `constraint-injection.ts:1414 / :1862 / :1946` `> 与 AGENTS.md 优先级宪法冲突时，以宪法为准。` —— 注入块固定头 3 处 + :75 注释。宪法文件名是项目事实。
5. `harness-telemetry.ts:118-120` `parseConstraintBrief` 的正则 `/docs\/reference\/flow\/([a-z0-9-]+)\.md/` —— **必须**带 `docs/reference/flow/` 目录前缀才认域；domainDir 改名即失配（brief 侧解析与 INJECTION 侧会漂移）。
6. 注释/文案级：`spec-gate.ts:4/661/666`、`quality-gate.ts:4`、`quant-claim-gate.ts:16`、`lib/quant-claim.ts:13`、`constraint-injection.ts:57/1189`、`lib/constraint-redlines.ts:6`、`lib/ui-design-gate.ts`（openspec/config.yaml 路径本身，见 schema 条）。
7. `AGENTS.md` 字面量：`router-discipline.ts:4/23/39`、`test-scope-guard.ts:4/60/135`、`lib/edit-map.ts:145`、`quota-gate.ts:163/194`、`quality-gate.ts:7` —— 多为文档注释，`test-scope-guard.ts:60/135` 是**用户可见文案**。

**引用**：.pi/constraint-injection.json:indexDoc、.pi/constraint-injection.json:stages.docs、.pi/extensions/lib/stage.ts:ROUTING_DOC_CATALOG、.pi/extensions/constraint-injection.ts:scanAppliesTags、.pi/extensions/constraint-injection.ts:RESEARCH_DIR

<!-- pinned 2026-12-01T01:51:23Z -->

## schema 名写死 4 处（推导源已存在，别新增声明字段）

**schema 名 `syntopica-ui` 的真写死点只有 4 处**（不是 3 文件写死常量那么笼统），且推导源已经存在：

1. `.pi/extensions/lib/ui-design-gate.ts:25` `export const UI_SCHEMA = "syntopica-ui"` —— 仅作**白盒直调兜底**。真入口走 `resolveWorkflowSchema`（:482 `input.workflowSchema === undefined ? UI_SCHEMA : input.workflowSchema` 的兑底分支，注释 :23-24 明说「真实入口必须传 workflowSchema」）。推导源 = `<repoRoot>/openspec/config.yaml` 顶层 `schema:` 行（`CONFIG_REL="openspec/config.yaml"` :33，`SCHEMA_LINE_RE=/^schema:[ \t]*([^\r\n]*)/m` :34，带 per-repoRoot 缓存 :44）。
2. `scripts/harness/check-tasks-tail.sh:76` `grep -Eq '^schema:[[:space:]]*syntopica-ui[[:space:]]*$' "$CHANGE_DIR/.openspec.yaml"`
3. `scripts/harness/ui-prototype-check.sh:38` 门户⓪ legacy 豁免同款判断
4. `scripts/harness/ui-verification-trace.sh:350` `grep -Eq ... syntopica-ui ...`（:351 输出文案同）

→ 4 处**都指向同一个事实**（openspec/config.yaml 的 schema），且 3 个 Shell 脚本各自重新 grep 一遍。3b 应把「项目工作流 schema」提升为一等配置/推导值，扩展侧与脚本侧**同源读取**；不要新增 `.pi/project.json` 的 schema 字段（违反既有 D4「openspec schema 是可推导事实，不许声明」——project-profile.ts:17 与 lib/ui-design-gate.ts:11-12 注释都明写）。脚本侧传递方式建议环境变量（见 C 节）。

其余 `syntopica-ui` 命中均为注释或 smoke fixture（`archive-readiness.smoke.sh:148/161/179`、`check-tasks-tail.smoke.sh:126/134/150`），不改。

**引用**：.pi/extensions/lib/ui-design-gate.ts:UI_SCHEMA、scripts/harness/check-tasks-tail.sh:76、scripts/harness/ui-prototype-check.sh:38、scripts/harness/ui-verification-trace.sh:350

<!-- pinned 2026-12-01T01:51:23Z -->

## dev-process 专有事实：8 条 cmdline 正则 + pidfile 名 + start-dev 文案

dev-process 治理的专有事实共 4 组，全部在 `lib/dev-process-scan.ts` + `dev-process-guard.ts`：

1. **`DEV_CMDLINE_PATTERNS`（lib/dev-process-scan.ts:88-97，8 条正则）** —— 决定"什么是 dev 服务"：
   - m1 `/go run .*cmd\/server\/main\.go/`（Go 后端 + **Syntopica 目录结构** `cmd/server/main.go`）
   - m2 `/\.cache\/go-build\/.*\/main$/`（go run 编译产物）
   - m3 `/\bsh -c nuxt dev\b/`、m4 `/nuxt\.mjs dev\b/`、m5 `/@nuxt\+cli.*dev\/index\.mjs/`（Nuxt）
   - m6 `/\bpnpm dev\b/`
   - m7 `/\bagent-browser\b/`、m8 `/--user-data-dir=\/tmp\/agent-browser-chrome-/`（agent-browser 残留）
   `isDevCmdline`（:100）纯函数消费；注释明写"要排除 K 类形状须另开 change 改模式"。
   → 外置形态：正则字符串数组，**必须保持顺序与锚定**（m2 的 `$`、m8 的窄前缀都是刻意的防误杀）。

2. **pidfile 白名单（lib/dev-process-scan.ts:281-300 `readPidfilesDefault`）**
   `for (const name of ["backend.pgid","front.pgid"]) readFileSync(join(repoRoot, ".pi","run",name))` —— 文件名 `backend.pgid`/`front.pgid` 与目录 `.pi/run` 均写死。写入方 = `scripts/dev/start-dev.sh`。
   → 外置形态：`{ dir: ".pi/run", files: ["backend.pgid","front.pgid"] }`。

3. **泄漏五条件里唯一的项目事实**：条件②"cwd 在仓库根之下（含根本身）"（dev-process-guard.ts:10-11 注释、decide 判定），repoRoot 已由调用方传入，无需配置。

4. **用户可见文案**：`dev-process-guard.ts:297` 「建议：接管栈用 `bash scripts/dev/start-dev.sh stop` 清理；…新起 dev 服务一律走 `bash scripts/dev/start-dev.sh`」+ :290 特征描述。属"命令模板"类，随①一起配置化或留项目侧。

其余 dev-process 逻辑（tty_nr==0、PGID≠自身组、starttime 窗口、组信号红线 pgid≤1）**无项目假设**，纯 /proc 语义，随包。

附带：`scripts/harness/browser-leak-guard.sh`（1286 行）+ `scripts/harness/systemd/syntopica-browser-leak-guard.{service,timer}` —— systemd 单元名带 Syntopica 品牌，属项目专属部署资产。

**引用**：.pi/extensions/lib/dev-process-scan.ts:DEV_CMDLINE_PATTERNS、.pi/extensions/lib/dev-process-scan.ts:readPidfilesDefault、.pi/extensions/dev-process-guard.ts:safePidfiles

<!-- pinned 2026-12-01T01:51:36Z -->

## scripts/harness 42 脚本实测分类 + 8 个内部写死项目事实的脚本

`scripts/harness/` 实测 **42 个 `.sh`**：17 个 `*.smoke.sh` + 25 个实体脚本。目录里另有 `systemd/`（2 个 Syntopica 命名单元）。

**内部也写死项目事实的 8 个脚本**（随包前必须配置化，否则搬走即失效）：
1. `change-scope.sh`（222 行）— `tier_cwd()` :90-95 `domain|platform|skeleton → backend-go`；`frontend → front`；`backend-go/internal/{app,models,platform}` 排除表 :77；`backend-go/go.mod|go.sum` 依赖判定 :124；`front/*` :153；输出 `pnpm lint` :168。→ 全部可由 `stack.{backend,frontend}.root` 替代。
2. `test-patrol.sh`（942 行）— `SHARD_ORDER` :43-47 静态 14 片 + `SHARD_ALL="be-all"`；`shard_setup()` :155-190 每片写 `SHARD_CWD=backend-go|front` + `SHARD_ARGS=(go test -short … ./internal/<pkg>/...)` / `(pnpm test:unit app/features/<x> --maxWorkers=2)`。**这是最重的一张写死表**。`--report`/`--init`/台账逻辑本身通用。
3. `check-standards.sh`（384 行）— A 段 `docs/reference/{standard,flow}/*.md` 清单 :79-103 + flow 五段式节名 :103-115；B 段 `backend-go/.golangci.yml` :120、`DOMAIN_WHITELIST="admin dataenrichment reader tagmanagement topicgraph discovery"` :122-126；C 段 `front/eslint.config.js` :149、`front/app/assets/css/main.css` + `--raw-`/`--color-`/`data-theme`/`editorial` 断言 :151-166；D 段 `REF_FILES` :167；E 段 flow 溯源 + `CUTOFF="2026-06-29"` :185；F/G 段 doc-impact 对账；`MODEL_TAG_FILES` :271。
4. `constraint-coverage.sh`（314 行）— :53-91 一整张 `backend-go/internal/<pkg>/|域` 与 `front/app/features/<x>|域` 映射表（**Syntopica 业务标签全量硬编码**）。
5. `domain-history.sh`（276 行）— `BUSINESS_DOMAINS="semantic-board topic-graph daily-report …research-data-sources"` :28（**可直接由 `domainDir/*.md` basename 派生，零新配置**）。
6. `doc-impact.sh`（479 行）— `DOMAIN_WHITELIST="admin dataenrichment reader tagmanagement topicgraph"` :28（注意与 check-standards 的 6 项白名单**已经漂移**：doc-impact 少 `discovery`）；`filter_blacklist` :122-135 写死 `AGENTS.md|front/AGENTS.md|backend-go/AGENTS.md`、`backend-go/frontend/`、`backend-go/.frontend-before-`、`front/.output/`、`front/.nuxt/`、`front/dist/`（与 `lib/edit-map.ts:isArtifactPath` 声称"同口径"，实际 edit-map 已改 gitignore 判定 → 两侧真漂移风险）。
7. `check-tasks-tail.sh` — `syntopica-ui` :76（见 schema 条）。
8. `ui-prototype-check.sh` / `ui-verification-trace.sh` — `syntopica-ui` :38 / :350。

**其余 17 个实体脚本**（通用随包）：archive-readiness / browser-leak-guard（除 systemd 单元名）/ change-abandon / concurrency-status / constraint-digest / constraint-read-trace / diagrams-trace / feedback / gate-status / harness-retro / merge-spec-family / review-trace / router-discipline / scenario-trace / split-spec-family / test-assets。
（`constraint-digest.sh` 需注意：它读 `docs/reference/flow/<域>.md`，虽凭参数工作，但内部默认域目录需确认 → 待实现时确认。）

**引用**：scripts/harness/change-scope.sh:tier_cwd、scripts/harness/test-patrol.sh:SHARD_ORDER、scripts/harness/check-standards.sh、scripts/harness/constraint-coverage.sh、scripts/harness/domain-history.sh:BUSINESS_DOMAINS、scripts/harness/doc-impact.sh:DOMAIN_WHITELIST

<!-- pinned 2026-12-01T01:51:36Z -->

## pi.exec 无 env 选项：配置下沉脚本只能走 argv/cwd（含既有 doc-root env 先例与 from 协议）

**`pi.exec` 的 options 只有 `signal` / `timeout` / `cwd` / `maxBuffer`，没有 `env`**（pi docs/extensions.md:1897-1905；gate-commands.ts:391 注释「执行通道无 env 选项」是同一事实的既有实证）。
→ 3b/3c 里「扩展把配置传给 shell 脚本」**只能走 argv 或 cwd**，或退化成 `bash -c 'export K=V; exec bash <script> …'`（quality-gate 已用 `env K=V … bash -c` 手法，见 gate-commands.ts:391-404 buildTargetSpawn）。

**既有 env 接缝先例（3b 应对齐而非另发明）**：
- `scripts/harness/constraint-digest.sh:41-48`：`FLOW_DIR="docs/reference/flow"` / `STD_DIR="docs/reference/standard"`，`CONSTRAINT_DIGEST_DOC_ROOT` 存在时重写为 `$ROOT/flow`、`$ROOT/standard`
- `scripts/harness/constraint-coverage.sh:36-40`：`CONSTRAINT_COVERAGE_DOC_ROOT`（同形状）+ `CONSTRAINT_COVERAGE_SAMPLES` :107
- `scripts/harness/constraint-read-trace.sh:46-47`：`CONSTRAINT_READ_TRACE_FLOW_DIR`、`CONSTRAINT_READ_TRACE_DB`
- `scripts/harness/change-abandon.sh:32-34`：`CHANGE_ABANDON_ROOT`、`PI_SESSION_ID`

**现状缺陷（本轮应顺手收口）**：`spec-gate.ts:runScript`（:457-476）调 `pi.exec("bash", args, …)` **不传 `cwd`**，脚本路径是裸仓库相对路径 → 判定隐含假设「session cwd == 仓库根」。与 `buildSelectorSpawn`（显式 `cwd: repoRoot` + 绝对 `<repoRoot>/<script>`）不一致。这是 D 节风险 1（路径解析失败 → hook 静默不跑）。

**3c 协议建议（字段名）**：selector/hook 脚本引用统一为
`{ "script": "<path>", "from": "repo" | "package", "args": [...], "timeoutMs": N }`
- `from` 缺省 `"repo"`（**保持今天语义等价**：`bash <repoRoot>/<script>`）
- `from:"package"` → `bash <packageRoot>/<script>`，`packageRoot = new URL("..", import.meta.url)`（jiti 下 import.meta.url 是真实 file URL，已实测）
- 解析顺序固定：先按 `from` 取基准根 → 拼路径 → 存在性检查失败即走既有 `selector-failed` / `exe-unresolved` 一次性提示 fallback，**不许静默跳过**
- `script` 校验沿用 `normalizeGateDir`（非绝对、无 `..`、无空白/shell 元字符），`from:"package"` 时禁止 `..` 逃出包根

**引用**：.pi/extensions/spec-gate.ts:runScript、.pi/extensions/lib/gate-commands.ts:buildSelectorSpawn、scripts/harness/constraint-digest.sh:45、scripts/harness/constraint-read-trace.sh:46、scripts/harness/constraint-coverage.sh:38

<!-- pinned 2026-12-01T01:52:00Z -->

## D7 nullable 侧根消费点

D7  nullable 契约：ProjectProfile.backendRoot 与 frontendRoot 均为 string|null；stack 整节缺失时两侧 null 并发一次 missing-stack，只声明一侧时另一侧 null 但不补目录、不额外提示。quality-gate 的 configuredTriggerHit 已对 root=null 返回 false，runConfiguredGate 也在 root=null 时 continue，因此无侧根不会 selector/probe/lock/gate.check。brief 外还有两处 backendRoot 消费：failure-classify.resolveGoModule 必须在 backendRoot=null 时直接返回 null 且不发 go-mod-missing；quality-gate.expandSideForms 必须在 backendRoot=null 时跳过 backend 前缀展开。

**引用**：.pi/extensions/lib/project-profile.ts:ProjectProfile、.pi/extensions/quality-gate.ts:configuredTriggerHit、.pi/extensions/lib/failure-classify.ts:resolveGoModule、.pi/extensions/quality-gate.ts:expandSideForms

<!-- pinned 2026-12-01T04:08:14Z -->

## failure-fingerprint 仓库根剥离规则现状

仓库根剥离已由运行时 repoRoot 派生：先按 `<repoRoot>/` 字面剥除，再按 repoRoot basename 的 `^/…/<name>/` 正则剥除同仓别处 checkout 的绝对路径。failure-fingerprint 的 W5 必须覆盖 basename 规则，不能只测字面匹配；中性 fixture 应传一个同名但不同字面前缀的 repoRoot。W5b 继续验证非仓库根绝对路径保留。

**引用**：.pi/extensions/lib/failure-classify.ts:stripRepoRootPrefix、.pi/extensions/tests/failure-fingerprint.smoke.ts:W5

<!-- pinned 2026-12-01T04:23:10Z -->
