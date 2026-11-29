
## 引擎 smoke 运行方式（run-smoke.sh / esbuild bundle）+ 现有配置事实

## 引擎 smoke 的真实运行方式（tasks 3.1/3.2 依赖）
- 总入口 `bash .pi/extensions/tests/run-smoke.sh`：先写 `.typebox-stub.cjs`（stub typebox），`npx -y esbuild ../constraint-injection.ts --bundle --platform=node --format=cjs --alias:typebox=… --outfile=./.bundle.cjs`，再 `node constraint-injection.smoke.cjs`（内部 `require('./.bundle.cjs')`），最后委托 `run-harness-smoke.sh`。
- `run-harness-smoke.sh`：对 harness-log / failure-classify / harness-telemetry / tool-output-spill / spec-gate / policy-decision / quota-gate / test-scope-guard / lib/ui-design-gate 逐个 esbuild 成 `.xxx.cjs` 再跑对应 smoke；共覆盖 18 个 smoke 文件（含 quality-gate.behavior、failure-fingerprint.smoke.ts）。
- **新增 smoke 的接入方式**：在 run-harness-smoke.sh 加一行 esbuild `lib/project-profile.ts`（及 `lib/edit-map.ts`）→ `.pprof.cjs` / `.emap.cjs`，再 `node project-profile.smoke.cjs`。runner 不是断言，加行不违反 3.1「现有断言一字不改」。
- 没有任何自动触发（quality-gate / check-standards / CI 均不调 run-smoke），改 harness 时手动跑。

## 现有配置事实（tasks 1.1 依赖）
- `.pi/constraint-injection.json` 现有键：stages(explore/propose/design/implement/verify/archive) / skillSignals / indexDoc(`docs/reference/constraints-index.md`) / budgetBytes / keywordDocs(array[9]，每条 {doc, section:"业务约束与不变量", keywords[]}) / stackSignals({frontend:[...], backend:[...]}) / findingsFile / recentInputWindow 等。`stackSignals.frontend[0]`=`front/`、`backend[0]`=`backend-go/` 是要删的两条路径前缀。
- `openspec/config.yaml:1` 已有 `schema: syntopica-ui`，ui-design-gate 读它即可（lib/ui-design-gate.ts:17 的 UI_SCHEMA 常量改为读取 + mtime 缓存）。
- edit-map 旧 5 条忽略前缀（lib/edit-map.ts:143-147）：`backend-go/frontend/`、`backend-go/.frontend-before-`、`front/.output/`、`front/.nuxt/`、`front/dist/`；前 4 类已确认在 .gitignore（`backend-go/frontend` 经 `git check-ignore -q` 验证），`.frontend-before-` 实现时需核对。

## delta spec 现状
- `specs/constraint-injection/spec.md` delta：MODIFIED 两个块（混合注入通道 L10-188、阶段驱动的约束路由与自主导入 L451-502），改了 3 处短语 + 新增 Scenario「域目录与红线节名由配置决定」。validate 有两条「requirement text >500 字符」WARNING，是主 spec 原文就有的，不是本 change 引入。

**引用**：.pi/extensions/tests/run-smoke.sh、.pi/extensions/tests/run-harness-smoke.sh、.pi/constraint-injection.json、openspec/specs/constraint-injection/spec.md:24

<!-- pinned 2026-11-29T13:23:56Z -->

## git check-ignore 批量中断 / 符号链接 fatal / ignorePaths 须含两条未被 gitignore 覆盖的前缀

## git check-ignore 的三个坑（D5 实现与 smoke 3.3 必读，2026-11-29 实测）
- **批量语义**：`git -C <repoRoot> check-ignore --no-index --stdin -z`，输入 NUL 分隔路径；exit 0 = ≥1 条被忽略（stdout 输出被忽略者，NUL 分隔）；exit 1 = 无命中；**exit 128 = fatal 且整批中断，其余路径不出结果**（不带 -z 同样）。
- **符号链接 fatal**：`front/dist` 是符号链接（→ `front/.output/public`，`ls -ld` 实证），任何 `front/dist/...` 路径让 git 报 `fatal: pathspec ... is beyond a symbolic link`。一条坏路径即中断整批 → 实现须在 128 时逐条重试，单条 128 视为未忽略。
- **旧 5 条忽略前缀（edit-map.ts:143-147）中两条不被 gitignore 覆盖**：`backend-go/.frontend-before-*`（无规则）、`front/dist/`（gitignore 有 `dist` 但被符号链接挡住）。其余三条被覆盖：`backend-go/frontend/`（.gitignore:79）、`front/.output`（front/.gitignore:2）、`front/.nuxt`（front/.gitignore:4）。→ Syntopica 的 `.pi/project.json` `ignorePaths` 须为 `["backend-go/.frontend-before-", "front/dist"]` 才能零行为变化；loader 缺省仍是 `[]`。
- ignorePaths 匹配规则定为 `path.startsWith(entry)`（保留旧的非目录边界前缀语义）。

## loader 已落地 API（`.pi/extensions/lib/project-profile.ts`，任务 1.2）
`getProjectProfile(repoRoot: string, sessionId?: string): ProjectProfile`（`{backendRoot, frontendRoot, ignorePaths, source}`，mtime+size 缓存，按 repoRoot）；`resetProjectProfileCache(repoRoot?)`；`PROJECT_PROFILE_DEFAULTS`。**不向上查找**——调用方必须传仓库根（quality-gate.ts:534-552 有现成 `git rev-parse --show-toplevel` 实现；只有 cwd 的 lib 用 2b 追加的 `resolveRepoRoot(cwd?)`）。一次性提示：`logPolicyDecision(repoRoot, { sessionId, policy: "project-profile", action: "warn", reasonCode })`，reasonCode 集合 missing-file / invalid-json / invalid-stack / invalid-backend-root / invalid-frontend-root / invalid-ignore-paths / unknown-key；仓库无 `.pi/` 目录时只去重不落账。

**引用**：front/.gitignore:7、.gitignore:79、.pi/extensions/lib/edit-map.ts:143

<!-- pinned 2026-11-29T14:09:41Z -->

## failure-classify 直跑 strip-types 的导入约束（2.4 实现前置）

`.pi/extensions/tests/failure-fingerprint.smoke.ts` 由 run-harness-smoke.sh 以 `node --experimental-strip-types` 直跑，`import { normalizeDiagFingerprint } from "../lib/failure-classify.ts"`——ESM 直跑**不解析无扩展名相对导入**（ERR_MODULE_NOT_FOUND，已实测 Node 26.8.2）。因此 failure-classify.ts 新增的依赖链必须：静态导入只允许 `node:*` 与带 `.ts` 扩展名的叶子模块；project-profile.ts 若要被它静态导入，自身不得有无扩展名相对导入（policy-decision → harness-log → stage 链全是无扩展名）。已实测可行方案：project-profile.ts 用 `try { require("./policy-decision") } catch { null }` 守卫加载——jiti 2.7.0（pi 扩展加载器）下 require 可用、esbuild --bundle 会把 ESM 源里的 require 字面量打包、strip-types 下 require 未定义 → null 优雅降级（该形态只走指纹归一化路径，不产生提示）。
W5 断言用假根 `/home/x/Syntopica/backend-go/a.go`，要求与仓库相对形态同指纹 → 仓库根剥除不能只做字面 `startsWith(repoRoot+"/")`，必须保留按 repoRoot **basename** 锚定的正则（运行时派生，不写死 Syntopica）。

**引用**：.pi/extensions/lib/failure-classify.ts:normalizeDiagFingerprint、.pi/extensions/tests/failure-fingerprint.smoke.ts:14、.pi/extensions/lib/project-profile.ts:18

<!-- pinned 2026-11-29T14:19:17Z -->

## edit-map 忽略判定的 smoke 基线与账本根≠git 根场景（2.5 实现前置）

quality-gate.smoke.cjs 的 F3d/F3e/F3g/F5b 是 edit-map 忽略判定的硬基线（不在 constraint-injection.smoke.cjs 里；run-harness-smoke.sh 跑）：
- `isToolManagedPath(p)` 单参直调，期望 `backend-go/frontend/index.html` / `front/.output/public/index.html` / `front/.nuxt/tsconfig.json` 为 true（gitignore 覆盖）、`backend-go/.frontend-before-*` 与 `front/dist/x.js` 为 true（只能靠 `.pi/project.json` ignorePaths：前者无 gitignore 规则，后者 front/dist 是指向 front/.output/public 的符号链接 → git 128）。
- F5b：`syncEditMap(t1, 's1', [...])` 的 t1 是 `/tmp` 裸临时目录（无 .git、无 .pi/project.json）作账本根，却要求 `backend-go/frontend/_nuxt/a.js` 与 `backend-go/.frontend-before-x/index.html` 被剔除 → syncEditMap **不能**把 cwd 原样当 gitignore 真相源；需「cwd 含 .git 才用作 repoRoot，否则回退 resolveRepoRoot()（引擎进程所在仓库）」。
- 负例须不被 .gitignore 误伤：`front/app/features/frontend/a.vue`、`backend-go/frontendx/a.go`、`front/AGENTS.md`、`docs/reference/standard/frontend/layout.md`、`openspec/changes/foo/tasks.md`。
- `.gitignore` 含全局规则 `data/`、`build/`、`dist/`、`tests`、`logs/`、`/.*`（后接 `!.pi/` 系列放行）——对账 N−O 时需逐条核对是否出现已跟踪源码路径。

<!-- pinned 2026-11-29T14:19:23Z -->

## 2.5 对账结果：O−N 空；N−O 56 条全是已跟踪非产物文件（待拍板）+ behavior smoke 退化落账修正

2.5 实现后对账（路径集 = `git ls-files` 5823 ∪ `--others --exclude-standard` 36 ∪ smoke 字面 13）：O（旧 5 前缀命中）= 7（全是 smoke 字面；真实产物是 untracked-ignored，不进 ls-files）；N（gitignore ∨ ignorePaths）= 63；**O−N = ∅**。**N−O = 56 条，全是已跟踪文件**，按命中规则分：`.gitignore:46 /.*` → `.agents/skills/**`(14)、`.codex/*`(2)、`.vscode/settings.json`、`.env`、`.env.example`、`.gitignore`、`.dockerignore`、`.codegraph/.gitignore`；`.gitignore:49 tests`（全局）→ `front/tests/e2e/baseline.spec.ts`、`scripts/deploy/tests/fixtures/*.sql`(4)、`tests/data_enrichment_poc/**`(16, Python PoC)；`.gitignore:73 docs/research` → 6；`docs/experience` → 7。判断：**不是构建产物/本地文件**——其中含 e2e 测试、deploy fixture、skills 文档、`.gitignore` 本身；按 spec `--no-index` 语义，编辑这些文件将不再进 edit.map 归属（doc-impact 对账 / 并发态势漏算）。
实测对照：去掉 `--no-index`（index-aware）时 git 对已跟踪路径不报忽略（`.gitignore`/`front/tests/...`/`.agents/...` 均不报，`backend-go/frontend/index.html` 仍报）→ 若改为 index-aware，N−O 归零、untracked 产物行为不变；但与 spec「不受文件是否已跟踪影响」+ design D5「--no-index 明确按模式」冲突，需主线程拍板（改 spec 或修 .gitignore 加 `!` 放行 / `.agents/`、`!docs/research/`、`!front/tests/` 等）。
另：quality-gate.behavior.smoke.cjs 场景 O 在 `setPlatform('native')`（PATH 置空）下跑，git 对 spawnSync 不可达 → edit-map 走退化；早期实现把 git-unavailable 提示落到了回退 repoRoot（真实仓库）的账本（真实库已产生 2 行 id 178056/178058，session `smoke-o`，change externalize-project-profile，append-only 未删）；已改为落会话账本根（cwd），复跑后真实库行数不再增长。

**引用**：.pi/extensions/lib/edit-map.ts:judgeArtifacts、.gitignore:46、.gitignore:49、.pi/extensions/tests/quality-gate.behavior.smoke.cjs:672

<!-- pinned 2026-11-29T14:35:46Z -->

## 1.3/2.6 落地：constraint-injection 域目录/节名/路径信号派生 + stage.ts 可选参数 + 残留清单

任务 1.3/2.6 落地事实（2026-11-30）：
- constraint-injection.ts `loadConfig(cwd)` 现经 `finalizeConfig(raw, profile)` 补齐 `domainDir` / `redlineSection`（非字符串/空/绝对路径/含 `..` → 缺省 `DEFAULT_DOMAIN_DIR` / `DEFAULT_REDLINE_SECTION`，两常量从 lib/stage.ts 导出）并把 `${backendRoot}/` / `${frontendRoot}/`（frontendRoot=null 不派生）前置注入 `stackSignals`。缓存 key = cwd + json mtime + 生效 roots（`.pi/project.json` 单独变更也刷新）。repoRoot 走 `resolveRepoRoot(cwd)`，不传 sessionId → 本扩展不落 project-profile 提示账（由其他消费者落账，去重集合按 sessionId 隔离互不干扰）。
- 域目录消费点 4 处：`listFlowDomains(cwd, domainDir)`（缓存加 dir 键）、`scanAppliesTags(cwd, domainDir=缺省)`（JIT 标签扫描目录随配置）、`buildRedlineItem(cwd, domain, domainDir, redlineSection, minSectionBytes)`、`buildRoutingItems → buildStageRouting({domainDir, redlineSection})`。
- **lib/stage.ts 也改了**（brief 未列但属同一契约）：`StageRoutingOptions` 新增可选 `domainDir?` / `redlineSection?`，缺省 = 原写死值；导出 `DEFAULT_DOMAIN_DIR` / `DEFAULT_REDLINE_SECTION`。只有 constraint-injection.ts 导入它。
- **仍未读配置的残留**：lib/stage.ts `FLOW_DOC_RE`（`isConstraintDocPath`，constraint.read 记账白名单仍只认 `docs/reference/flow/*.md`）与 json `keywordDocs[].doc/.section`（配置数据）。自定义 domainDir 下读 `docs/rules/*.md` 不记 constraint.read——记账口径问题，归主线程拍板（4.1 review / 7 文档）。
- `lib/constraint-redlines.ts` 未改：`extractRedlines(sectionText)` 本就只吃节文本，节名由 `extractSection(content, sectionName)` 决定。
- 验证：constraint-injection.smoke 283 ✅ / 0 ❌；一次性 Scenario 脚本（A 配置生效 / B 键缺省 / C 非法值回落）全绿；stackSignals 派生脚本（缺省根 / 自定义根 server/、web/ / frontend=null）全绿；真实账本行数脚本前后不变。

**引用**：.pi/extensions/constraint-injection.ts:loadConfig、.pi/extensions/constraint-injection.ts:finalizeConfig、.pi/extensions/constraint-injection.ts:listFlowDomains、.pi/extensions/constraint-injection.ts:buildRedlineItem、.pi/extensions/lib/stage.ts:buildStageRouting、.pi/extensions/lib/stage.ts:isConstraintDocPath、.pi/constraint-injection.json:stackSignals

<!-- pinned 2026-11-29T14:59:57Z -->
