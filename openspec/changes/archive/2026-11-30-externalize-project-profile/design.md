<!-- quant-claims: none -->

## Context

动机见 proposal.md「Why」。塑造方案的现状约束：

- 六个扩展各自写死 Syntopica 的事实（具体位置见 proposal「What Changes」），彼此不共享读取逻辑；`.pi/constraint-injection.json` 已外置 `stages` / `indexDoc` / `keywordDocs` / `stackSignals`，但 `stackSignals` 里混着两条路径前缀，与 quality-gate 等处的根目录常量重复。
- 引擎零第三方依赖（只靠 pi SDK + typebox + node 内置），node 没有内置 YAML 解析器。
- 现有引擎 smoke（`.pi/extensions/tests/`，19 个文件）拿 Syntopica 仓库当 fixture，断言里含大量项目路径；没有自动触发，改 harness 时手动跑。
- edit-map 当前用 5 条显式前缀忽略构建产物；这 5 条全部命中仓库 .gitignore 规则。

## Goals / Non-Goals

**Goals:**
- 行为零变化：Syntopica 上所有门禁判定与外置前一致，现有 smoke 不改断言全绿。
- 声明面最小：只有无法推导的事实进配置（4 必要 + 1 可选），可推导的从 go.mod / repoRoot / `openspec/config.yaml` 读。
- 为 init 脚手架提供稳定契约：字段集、缺省、空值语义在 spec 里定死，init 只负责问出来写下来。

**Non-Goals:**
- 不改测试 / lint 命令集（仍假设 Go + pnpm）。
- 不动 `scripts/harness/` 项目专属脚本（它们仍硬编码路径；模板化留给下一步）。
- 不搬 package、不动模型路由、不给引擎 smoke 加自动触发。

## Decisions

### D1. 配置载体：JSON，两个文件各管各的
- **结论**：栈布局放新建的 `.pi/project.json`（`stack.backend.root` / `stack.frontend.root` / `ignorePaths`）；域目录与红线节名加进现有 `.pi/constraint-injection.json`（`domainDir` / `redlineSection`），不另起文件。不用 YAML。
- **落点**：任务 1.1
- **取舍**：否决「单一 project.yaml 管全部」——node 无内置 YAML 解析器，为两个键破「零第三方依赖」不值；且约束配置本来就属于 constraint-injection，拆开放反而割裂。否决「全放 constraint-injection.json」——栈布局是六个扩展共享的事实，不该挂在某一个扩展的配置下。

### D2. 缺省值 = 外置前硬编码值；缺失 / 非法一律回落并一次性提示
- **结论**：loader 内置缺省（`backend-go` / `front` / `[]` / `docs/reference/flow` / `业务约束与不变量`）；文件缺失、JSON 非法、类型不符、绝对路径或含 `..` 视同缺失；每会话每类缺失只提示一次，走既有 harness-log 记账，不发 steer、不 block。
- **落点**：Scenario「配置文件缺失时行为与外置前一致」
- **取舍**：否决「缺配置就硬失败」——会把 Syntopica 现有工作流和未来 init 前的项目一起打断；一次性提示已足够让人发现。

### D3. 前端侧为空 = 跳过前端侧判定
- **结论**：`stack.frontend.root` 为 `null` 或空串时，quality-gate 前端触发判定恒 false、ui-design-gate 前端路径前缀恒不命中、constraint-injection 不派生前端路径信号；不产生提示。`stack.backend.root` 不提供空值语义，为空按缺省处理。
- **落点**：Scenario「无前端项目不触发前端门禁」
- **取舍**：否决「后端对称可空」——用户只拍板了前端可空；后端为空的语义牵涉 Go 命令集整体跳过，超出本 change「只做路径可配」的边界，留到换栈那一步。

### D4. 可推导事实由引擎读，配置里出现即忽略
- **结论**：Go module 名读 `<backend-root>/go.mod` 首个 `module` 行（按行解析，不跨行）；仓库根前缀优先按运行时 repoRoot 字面剥除（剥不掉时回退到「以仓库根 basename 作锚点」的正则，以兼容 smoke 里用假根的场景）；openspec schema 名读 `openspec/config.yaml` 顶层 `schema:`（去引号、去引号外注释）。三者均 mtime 缓存；读取失败时跳过对应归一 / 判定并一次性提示，不猜。
- **落点**：Scenario「module 名来自 go.mod」
- **取舍**：否决「保留为可选字段、声明优先于推导」——两处真相源必然漂移，正是这次要消灭的问题。保留 basename 兜底正则牺牲了「纯字面」的简洁，换来 smoke 的「假根」场景不被迫改写（该 smoke 用 `/home/x/Syntopica/` 作假根测归一）；已知边界：仓库根名的 basename 在外部路径里出现时可能被误剥，实际影响限于诊断指纹归一（不影响归属与门禁）。

### D5. 忽略路径：git 忽略语义为主、`ignorePaths` 为辅
- **结论**：edit-map 每次调用用一次 `git check-ignore --stdin -z` 批量判定（**index-aware**：已跟踪文件不受忽略规则影响，仅未跟踪路径按模式判定）；exit 128（个别路径无法评估，如符号链接之下）时该批逐条重试、单条仍失败按未忽略；结果按路径缓存，随根 .gitignore mtime 失效；`ignorePaths` 作补充前缀（`startsWith` 匹配）；git 不可用退化为仅 `ignorePaths` 并一次性提示。
- **落点**：Scenario「已跟踪文件不因 ignore 规则被排除」
- **取舍**：否决「继续维护显式前缀列表」——5 条前缀里 3 条是 .gitignore 已有规则，双份维护且新项目要重新抄一遍。否决「`--no-index` 纯模式判定」（2026-11-29 实现期修订：对账实测会把 56 个已跟踪源文件——`.agents/skills/**`、`tests/data_enrichment_poc/**`、`docs/research` 等，被 `/.*`、全局 `tests` 等宽规则覆盖——判为忽略、踢出归属，违反零行为变化；git 原生语义恰好保住它们，untracked 产物判定不变）。否决「往 .gitignore 加 `!` 放行」——那是仓库卫生问题，改动面外溢到本 change 之外。已知残留：被宽规则覆盖的已跟踪目录下**新建**的未跟踪文件会被判为忽略（旧规则不会）——同一类 .gitignore 卫生问题，另开 change 收口。实测两条旧前缀不被 gitignore 覆盖（`backend-go/.frontend-before-`、`front/dist`——后者是指向 `.output/public` 的符号链接，git 对其直接 fatal），进 Syntopica 的 `ignorePaths`。否决「每条路径起一个子进程」——edit-map 一次处理上千路径，逐条 fork 不可接受。

### D6. `stackSignals` 删两条路径前缀，由 stack roots 派生
- **结论**：`.pi/constraint-injection.json` 的 `stackSignals.frontend` 删 `front/`、`stackSignals.backend` 删 `backend-go/`；constraint-injection 加载配置时把 `<root>/` 注入对应信号列表。关键词（`.go`、`nuxt` 等）留在 json。
- **落点**：任务 1.3
- **取舍**：否决「json 里保留、引擎去重」——留着就是留着第二份真相源；一次删干净。

### D7. 零行为变化靠「现有 smoke 不改断言」保证
- **结论**：现有 19 个引擎 smoke 文件断言一字不改，全部通过是本 change 的硬验收；新增 smoke 只覆盖新语义（缺省回落、非法取值、前端为空、go.mod / config.yaml 读取、gitignore 判定与退化、新旧忽略结果对账）。
- **落点**：任务 3.1
- **取舍**：否决「顺手把 smoke 里项目路径改成 fixture 变量」——那是搬 package 时造合成 fixture 的事，这里改会让「零变化」失去对照基线。

### D9. 缺 `.pi/project.json` 时不保证与 Syntopica 旧行为逐条等价（R-2 处置）
- **结论**：`ignorePaths` 的缺省值是通用空数组 `[]`，不内置 Syntopica 的两条特例（`backend-go/.frontend-before-`、`front/dist`）。因此删掉项目配置后，这两条路径不再被忽略——接受这个差异，把它写进 spec 的措辞与 Risks，而不是把项目事实塞进缺省值。
- **落点**：Scenario「配置文件缺失时行为与外置前一致」（其范围收窄为「除 `ignorePaths` 外的字段」）
- **取舍**：否决「把两条特例写进内置缺省」——缺省值将被当作「任何项目的历史行为」，而它只对 Syntopica 成立，与抽取 package 的目标直接冲突。否决「用 gitignore 补规则替代」——`front/dist` 是符号链接被 git 拒绝评估、`backend-go/.frontend-before-` 是临时备份目录，都不适合进 .gitignore。代价：删配置时归属地图会把这两类路径算进变更集（只影响统计与 review 噪音，不影响门禁阻断）。

### D10. 提示去重口径限定为「模块实例内」（R-8 处置）
- **结论**：`每会话每类只提示一次` 的保证范围限定为**同一个扩展模块实例**；跨扩展实例（pi 加载器可能各自加载模块）不保证全局只剩一条。同时修正「先占去重键再跳过记账」——只在成功记账后才占键，避免无账本时永久吞掉后续提示。
- **落点**：Scenario「非法取值视同缺失」
- **取舍**：否决「用事实库做跨实例幂等」——提示是无害噪音，为它引入一次读库查询与并发竞态不值得；否决「完全不提示」——那样配置写错会无声失效。

### D8. 命令集与脚本不在本 change
- **结论**：quality-gate / test-scope-guard 的命令（golangci-lint、go vet、go test、pnpm lint 等）与 `scripts/harness/` 全部不动。
- **落点**：无代码落点：proposal.md「不在本 change」段，因为这是范围边界决策、不需要代码承接；换命令集与脚本模板化各开后续 change。
- **取舍**：否决「顺手把命令集也抽成配置」——命令集依赖工具链语义（`./...` 的含义、`-short` 的约定、cwd 要求），不是路径替换；混进来会让「零行为变化」无法用现有 smoke 验证，也会把本 change 从 1 天级拖成周级。代价是多一轮 change。

## 核心逻辑（伪代码）

```text
// ① loader：读 → 校验 → 缓存
func getProjectProfile(repoRoot, sessionId):
    st = stat(repoRoot/.pi/project.json)
    if cache.key(repoRoot) matches (st.mtimeMs, st.size) or (both = absent):
        return cache[repoRoot]                      // 缓存只看 mtime+size
    raw = tryReadJson(p)
    if raw is null:                                 // 缺失 或 解析失败
        return defaults + warnOnce(repoRoot, sessionId, missing-file|invalid-json)
    sig  = sanitizeDir(raw.stack.backend.root)  or DEF_BACKEND   // 非法→缺省
    frt  = raw.stack.frontend.root
    frt  = null            if frt == null or frt == ""   // 合法无前端
    frt  = DEF_FRONT       if frt is present but invalid  // 非法→缺省(非 null)
    frt  = sanitizeDir(frt) if string
    ign  = [sanitizeDir(x) for x in raw.ignorePaths if validElement(x)]
    // validElement: 字符串 且 非绝对 且 不含 ".." ——否则丢弃该元素 + 提示一次
    // 关键：sanitizeDir 必须先校验再剥斜杠，不能先剥后校验（否则 /cache → cache 被静默启用）
    return {sig, frt, ign, source: file}

// ② edit-map：缓存 → 补充前缀 → 批量 git → 退化
func isIgnored(path, repoRoot):
    if cacheValid() and path in gitCache:
        return gitCache[path] or matchesAnyPrefix(path)     // 补充前缀每批现算
    if matchesAnyPrefix(path, ignorePaths): return true     // 不缓存
    batchGather(path)
    r = git check-ignore --stdin -z
    switch r.exit:
        0,1  -> 逐条写回 gitCache（stdout 列出者为 true）
        128  -> if isPerPathReject(stderr):                 // 可识别的单路径无法评估
                   for p in batch: gitCache[p] = (git check-ignore p).exit == 0
                else: globalDegrade = true                  // 整体故障
    if globalDegrade: clear(gitCache); result = matchesAnyPrefix(path)
    gitCache[path] = result

// ③ 缓存失效（gitCache）
invalid: 根 .gitignore mtime / 嵌套 .gitignore 变化 / 仓库索引 mtime 变化 / 整体故障
不缓存: ignorePaths 匹配结果（每批现算）

// ④ 派生事实
resolveGoModule(repoRoot): go.mod 首个 `module <name>` 行（行级解析，不跨行）
    → 匹配路径时按 "<name>/" 完整边界截尾（module 名可含多段 /）
resolveWorkflowSchema(repoRoot): openspec/config.yaml 顶层 `schema:` 标量
    → 去引号 + 去引号外注释；空值/无此键 → null（不猜）
```

边界：`frontendRoot=null` 时前端触发/前缀判定恒 false，且不注入前端路径信号；`backendRoot` 不可为空（空按缺省）。

## Risks / Trade-offs

- [gitignore 判定比旧 5 条前缀宽] → index-aware 语义下差异只剩未跟踪路径；对账实测 `O − N = ∅`，`N − O` 全部是未跟踪产物。残留：被 `.gitignore` 宽规则覆盖的已跟踪目录下**新建**的未跟踪文件会被判为忽略（`.agents/skills/`、`tests/`、`docs/research/` 等）——仓库卫生问题，另开 change 修 .gitignore。
- [符号链接下的路径让 `git check-ignore --stdin` 整批 fatal（本仓库 `front/dist` → `.output/public`）] → exit 128 时逐条重试，单条失败按未忽略；`front/dist` 与未被 gitignore 覆盖的 `backend-go/.frontend-before-` 进 `ignorePaths`。
- [域目录可配后，`constraint-digest.sh` 等脚本仍硬编码 `docs/reference/flow`] → 缺省值相同，Syntopica 上无差异；脚本模板化时一并收口，记在这里防遗忘。
- [一次性提示若走 steer 通道会打断回合] → 只走 harness-log 记账，不发 steer、不 block。

## Migration Plan

1. 顺序：1.x（配置 + loader）→ 2.x 逐个消费者改造，每个改完跑对应 smoke → 3.x 全量引擎 smoke。
2. 部署：无部署动作；`.pi/project.json` 入库，`.pi/constraint-injection.json` 改两键删两条。
3. 回滚：`git revert` 单提交即可；旧代码不读 `.pi/project.json`，文件留着无害。
