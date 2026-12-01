- **审查者**：glm-5.4
- **结论**：需改后进

这次改动把「提醒了多少次」的账算对了（只在真投递 steer 时记一条），也把主线程写制品时的误报关掉了（openspec 制品 / docs / AGENTS.md / 两个 pi 配置不再计数）。代码逻辑本身没问题：24 条 smoke 全绿，全家桶 exit 0，用账本近 3 天数据核对 proposal 的两个数也站得住。要改的是四处「说的和做的不一样」：spec 里一句「ui-prototype 下仍计数」和实现打架（实现把原型目录里的 .md 也排除了，账本里就有这么一条真实路径）；proposal 里拿一句错话当不修 reload 的理由（「retro 会显示同 session 多次 steer」——retro 根本不按会话看）；tasks 说 smoke 覆盖了 §5 八项，但 `.pi/extensions/x.ts` 那条没有断言，而且真实会话走的绝对路径分支一条没测；文档任务指向 pi-extensions.md 里的 router-discipline 条目，那里压根没有这个条目。都是文字 + 补几条 smoke 的活，改完就能归档。

实测（只读）：`node router-discipline.smoke.cjs` → 24 passed / 0 failed，`.rd.cjs` 已清；`bash .pi/extensions/tests/run-harness-smoke.sh` → exit 0，全家桶 0 个 ❌，无残留 bundle；`openspec validate fix-router-discipline-noise` → valid。账本核对：近 3 天 `router-edit-streak` warn 87 行 / 8 会话；按 (session,target) 聚合 ≥3 次的只有 11 组，**11 组全是制品**（openspec .md ×8、docs .md ×2、AGENTS.md ×1），源码零组；bypass 8 条 = 8 会话各豁免一次，和 proposal「每开新会话要重新豁免」吻合。

> brief 指的 `ai-logging.md` 是 AICallLog 规范，不含 harness 记账口径；`constraint-digest --paths` 返回未命中、`--domains harness` 被拒（harness 不是业务域）。记账口径实际在 `docs/reference/harness/pi-extensions.md`，本次按它对照。

### R-1 2026-11-29【Medium】spec 自相矛盾：ui-prototype 下的 .md 实现是排除，spec 说「仍计数」
- **状态**：已修复
- **处置**：已修复：制品 glob 改为 `openspec/changes/<name>/(?!ui-prototype/)...md`——原型目录下的 md（账本真实样本 `ui-prototype/city-assembly-01/city-rules.md`）不再被排除。smoke 新增 2 条：相对路径原型 md ×3 → 提醒；绝对路径原型 md ×3 → 提醒。spec「制品路径不计入」Requirement 改为显式「但 ui-prototype/ 目录下的除外」+ 新 Scenario。
- **位置**：openspec/changes/fix-router-discipline-noise/specs/router-discipline/spec.md:46 vs :51；.pi/extensions/router-discipline.ts:41
- **问题**：glob 列表 `openspec/changes/**/*.md` 与 :51「`openspec/changes/**/ui-prototype/**` 仍按原规则计数」对 `ui-prototype/**/*.md` 给出相反答案。实现走 glob 侧（排除）。归档后这条矛盾进主 spec。
- **证据**：账本真实路径 `openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-rules.md`（3 天内 1 次 edit）；用源码同款正则探针 → excl。smoke 只测 `index.html`，没测这个子类。
- **建议**：二选一写死。倾向改 spec：:51 括号改成「（含原型目录下的 .md——那是设计笔记，和 tasks.md 同性质）」并明确 glob 优先；或实现加「`ui-prototype/` 下路径一律不排除」前置判断 + smoke 加 `ui-prototype/x.md` 计数断言。

### R-2 2026-11-29【Medium】proposal 用一句错话当「不修 reload」的理由；spec 重申一条明知不成立的 SHALL
- **状态**：已修复
- **处置**：已修复：proposal 那句改成「重复提醒的可见性靠账本 session_id 列直接查，不靠 retro——retro ④ 段只按 policy+reasonCode 聚合，没有 session 维度」。delta spec 不再重申「每会话至多一次」（那是主 spec 原文，MODIFIED 块保留但本次不加码）。
- **位置**：openspec/changes/fix-router-discipline-noise/proposal.md:40；delta spec:18；scripts/harness/harness-retro.sh:1257
- **问题**：「记账修正后，这个问题在 retro 里会自然显示为同 session 多次 steer」——retro ④ 的 `warns` CTE 只 `GROUP BY policy, reason`，没有 session 维度，也没有「提醒后是否服从」的判定，从来到不了「同 session 多次」；改后每会话恰好 1 行，更看不出。顺带回答 brief 第 2 点：④ 从来只是频次计数，不是「没人理」判定，本次没关掉真信号；近 3 天 11 组真触发全是制品，改后 router-discipline 会从 ④ 段消失——这是对的。「改了什么文件」另有 quality-gate 的 `edit.map` 记着，不丢。另外 delta :18 保留「同一会话内每类信号 SHALL 至多提醒一次」，而 proposal 自己承认 01a21e09 一个会话被提醒 6 次。
- **证据**：`grep -n warns harness-retro.sh` 仅 :1257 一处且无 session_id；实跑 `harness-retro.sh --days 3` ④ 段：`router-discipline / router-edit-streak : 87 次`，就是纯计数。
- **建议**：proposal:40 改成「retro ④ 只看频次；同 session 重复 steer 用 harness-facts 按 session_id 查 `policy.decision`」或删掉这条理由；delta :18 改成「每次扩展加载内至多一次」或在 Requirement 下加一句已知缺口，别让主 spec 带着明知不成立的话。

### R-3 2026-11-29【Medium】smoke 没测绝对路径分支；spec「扩展源码仍计数」零断言；tasks 7.1「§5 八项覆盖」不实
- **状态**：已修复
- **处置**：已修复：`isArtifactPath` 加路径归一化（绝对路径剥 cwd 且兼容尾斜杠、`./` 去前缀、`..` 回退一层，逃出 cwd 的 `..` 不匹配任何 glob → fail-safe 计数）。smoke 新增 8 条：绝对路径制品 ×4 不计数、绝对路径原型 md 计数、`./` 与 `../` 归一化、子目录 `front/AGENTS.md` 计数、`.pi/extensions/x.ts` 计数、read 制品目录下大文件仍提醒、制品 edit 插中间不重置源码 streak。tasks 7.1 改为如实列出 32 条覆盖。spec 拆出「排除仅限列出的路径」「路径先归一化再匹配」两条 Requirement。
- **位置**：.pi/extensions/tests/router-discipline.smoke.cjs:111-133（section 2-3 全是相对路径）；tasks.md:38 / :52；delta spec:69
- **问题**：(a) `isArtifactPath` 的剥 cwd 分支（ts:48）是真实会话的主路径，smoke 一条没测；(b) `.pi/extensions/<name>.ts` 在 spec 有 WHEN/THEN、tasks §5 有行，smoke 无断言，7.1 的「八项覆盖」因此不实；(c) `.pi/model-chains.json` 未测（只测 settings.json）。
- **证据**：账本 87 行里绝对路径 60 行（`/home/zanebono/software/Syntopica/...`），相对路径只 1 个会话；`grep "ctx, '" smoke` 无 `/home` 开头用例。我用同款正则探针跑过绝对路径 + cwd 尾斜杠 → 都 excl，实现是对的，只是没锁住。
- **建议**：smoke 补 4 条——绝对路径 tasks.md ×5 不提醒、cwd 带尾斜杠、`.pi/extensions/x.ts` ×3 提醒、`.pi/model-chains.json` ×3 不提醒；tasks 7.1 改成实数。

### R-4 2026-11-29【Medium】文档任务指向不存在的条目；用户可见规则没提制品豁免
- **状态**：已修复
- **处置**：已修复：`pi-extensions.md` 全景表补了 router-discipline 一行（挂点 / 触发条件含制品排除 / 软硬 / fail 策略 / 记账口径）；`开发执行规范.md:164` 软提醒那句补了制品路径清单与「记账与提醒同步」。两处都是 ISS-06 的欠账。顺带核实：read 提醒**从来不记账**（ISS-06 既有行为，账本里只有 `router-edit-streak` / `router-excused` 两种 reasonCode），全景表如实写了。
- **位置**：tasks.md:47；docs/reference/harness/pi-extensions.md（全景表 :13-27、变更记录 :271-）；docs/reference/开发执行规范.md:164
- **问题**：tasks §6 写「pi-extensions.md（router-discipline 条目：若写了「每会话一次」需核对口径）」，但该文档全景表与变更记录里**没有** router-discipline 任何条目（ISS-06 欠账），按字面执行是空操作。doc-impact 已声明 harness，归档门禁会查。另外 开发执行规范.md:164 的用户可见规则「每会话每类各一次」没提制品豁免。
- **证据**：`grep -rn router-discipline docs/reference/harness/` → 0 命中；`grep -n router-discipline docs/reference/*.md` → 仅 开发执行规范.md:164/169/172。
- **建议**：§6 改成两件实事：① pi-extensions.md 全景表加一行（挂点 tool_call / 软 / fail-open / 事件库 policy.decision warn+bypass）+ 变更记录加一行；② 开发执行规范.md:164 补「openspec 制品 / docs / 两个 pi 配置不计」。

### R-5 2026-11-29【Low】proposal Impact 与 tasks 2.2 写错文件名
- **状态**：已修复
- **处置**：已修复：proposal Impact 与 tasks 2.2 改为 `run-harness-smoke.sh`（全家桶入口），并注明 `run-smoke.sh` 只跑 constraint-injection 再委托。
- **位置**：proposal.md:50；tasks.md:15
- **问题**：写的是 `run-smoke.sh`，实际注册在 `run-harness-smoke.sh:65`。
- **证据**：`grep -c router-discipline run-smoke.sh` → 0。
- **建议**：两处改成 `run-harness-smoke.sh`。

### R-6 2026-11-29【Low】smoke 的空 try/finally 是死代码；清理钩子注册晚于 setupRepo
- **状态**：已修复
- **处置**：已修复：删掉空 try/finally；`process.on("exit")` 挪到 `setupRepo()` 之前注册。实测 main 中途抛异常时 bundle 也被清理（`ls .rd.cjs` 不存在）。
- **位置**：.pi/extensions/tests/router-discipline.smoke.cjs:201-210
- **问题**：`try { setupRepo(); main()… } finally { /* 只有注释 */ }` 读者会以为 finally 在清理；`process.on('exit')` :210 才注册，`setupRepo()` 若 mkdtemp 成功后 writeFileSync 失败，TMP 漏在 os.tmpdir()。bundle 没事：main 内任何异常走 `.catch → process.exit(1)`，exit 钩子照常触发（实测 `.rd.cjs` 已清）。无恒真断言；`r === undefined` / `!threw` 两条是弱的设计不变量检查，能抓住「有人加了 return block」的回归。steer 内容有用正则测到（`/超过 200 行/`、`/连续第/`、`/impl-light \/ impl-heavy/`），不是只数次数。read `docs/reference/big.md`（docs 下的 .md）仍提醒 → 已覆盖「排除只管 edit」。
- **证据**：代码阅读 + 实测 `ls .rd.cjs` → 不存在。
- **建议**：`process.on('exit')` 挪到 :23 `const BUNDLE` 之后、`try` 之前；删空 finally。

### 观察（不是问题，brief 第 1 点其余项）
- `review.md` / `explore-findings.md` → 排除：合理（处置发现是改代码；连改 review.md 是在改状态字段）
- `openspec/specs/<name>/spec.md` → 计数：spec 明说、smoke S2 有断言；理由比 openspec/changes 薄（主 spec 也是主线程本职），但线画在 `changes/` 可接受
- `front/AGENTS.md`、`backend-go/AGENTS.md` → 计数：与 spec「裸 AGENTS.md」一致；想放宽改 `**/AGENTS.md`
- `././` 双前缀、`src/../openspec/…` → 计数：fail-safe 方向（多提醒不漏提醒），可不管；兄弟目录前缀碰撞探针试过，`^docs` 锚住不会误排除
- 制品 edit 插在两次源码 edit 之间**不重置** streak（ts:185 的 return 在 :188 clear 之前）：行为合理但 spec「换文件重置」没说、smoke 没测，建议 spec 补一句
- spec 归档同步：MODIFIED 块含完整 Requirement 文本与 4 个 Scenario，`impl-light / impl-heavy` 会随 archive 整段替换进主 spec；「main spec 仍计数」scenario 对应 smoke `check('main spec 第 3 次提醒…')`
- 自指：proposal:55「主线程写 proposal / tasks / docs 时不再看到提醒」已覆盖本 change 自己的 tasks.md；「不持久化 editWarned」前两条理由成立，第三条见 R-2
