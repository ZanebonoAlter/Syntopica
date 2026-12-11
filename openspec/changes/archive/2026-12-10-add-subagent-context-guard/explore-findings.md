
## harness 事件 kind 登记两处 + 未登记 kind 不扫 TTL
<!-- goal: G2 -->

新事件 kind 必须同时登记 **两处**，否则账本行永不 TTL 清扫（只剩 100MB 保险丝兜底）：

1) `HarnessEventKind` 联合类型：`.pi/extensions/lib/harness-log.ts:122-139`（编译期词汇表，写侧唯一校验面）。
2) `RETENTION_DAYS`：`.pi/extensions/lib/harness-log.ts:158-177`（`Partial<Record<HarnessEventKind, number>>`）。TTL 清扫只遍历 `RETENTION_DAYS ∪ LEGACY_RETENTION_DAYS`（harness-log.ts:257-267），**表里没有的 kind 永不清扫**。
3) 顺带更新文件头 kind 清单注释：harness-log.ts:10-40。

`logEvent(cwd, { kind, sessionId, change?, payload })` 签名见 harness-log.ts:141-147 / 291-310；kind 是 TS 联合类型而非运行时枚举，但 esbuild 不做类型检查 → 现成反例：`subagent-question-guard.ts:82` 写了 `kind: "subagent_question_guard.strip"`，既不在联合类型也不在 RETENTION_DAYS，等于永久留存。新扩展不要照抄这个漏洞。

旁路 helper（推荐）：`logPolicyDecision()` → kind 固定 `policy.decision`，payload 收敛为 `{policy, action, reasonCode, target?, durationMs?}`（lib/policy-decision.ts:84-120），action 五值 `block|warn|bypass|fail-open|pass`、reasonCode 必须 kebab-case。软提醒属于 warn 语义，用这条通道就**不用**新增 kind。

需要配套同步的文档/消费者：
- `.agents/skills/harness-facts/SKILL.md:37-51`（kind × 保留期 × payload 字段表）；若走 policy.decision 则改 :57 的 reasonCode 枚举清单。
- `scripts/harness/harness-retro.sh` 没有中央 kind 列表，按需 SQL 直查；但其 `TTL_DAYS_MIN=30`（:44）意味着可被 retro 消费的事件必须 ≥30 天保留期。retro ③段（fail-open）/④段（warn 聚类）只读 `kind='policy.decision'`（:712, 1308），**自建新 kind 不会自动进报表**——这也是选 policy.decision 通道更省事的理由。

**引用**：.pi/extensions/lib/harness-log.ts:122-177、.pi/extensions/lib/harness-log.ts:257-267、.pi/extensions/lib/policy-decision.ts:84-120、.pi/extensions/subagent-question-guard.ts:78-84、.agents/skills/harness-facts/SKILL.md:37-57、scripts/harness/harness-retro.sh:44

<!-- pinned 2026-12-10T13:00:52Z -->

## smoke 登记三处 + 无共享 stub 帮手
<!-- goal: none -->

新扩展 smoke 要在 `.pi/extensions/tests/run-harness-smoke.sh` 加 **三行**（该脚本是 `bash .pi/extensions/tests/run-smoke.sh` 的委托目标，run-smoke.sh 只跑 constraint-injection + 委托它）：

1) esbuild 打包（贴现有块，:62-66 是 subagent-question-guard 的范本）：
```
npx -y esbuild ../subagent-context-guard.ts --bundle --platform=node --format=cjs \
  --outfile=./.scg.cjs >/dev/null
```
2) 执行断言（:94 之后、`rm -f` 之前）：`node subagent-context-guard.smoke.cjs || rc=$?`
3) 清理清单追加产物：`rm -f ... ./.scg.cjs`（:95）

测试文件命名约定：`<扩展名>.smoke.cjs`，纯 CommonJS，`require('./.<bundle>.cjs').default` 取扩展默认导出。

**没有共享的 pi / ctx stub 帮手**（`tests/` 下只有 fixtures/harness-script-repo.sh 和 consumer-config.cjs，后者只解析 .pi/project.json）。每个 smoke 自带 `makePi()`：
- router-discipline.smoke.cjs:44-56：`{ on: (name, fn) => handlers[name] = fn, sendMessage: (msg, opts) => steers.push({msg, opts}) }` + ctx `{ cwd: TMP, sessionManager: { getSessionId, getHeader } }`。
- subagent-question-guard.smoke.cjs:33-45：handlers 存成数组 `(handlers[name] ||= []).push(fn)`（同一事件多 handler 时不覆盖，更适合 before_agent_start + tool_call 双挂点）。
- 子线程 ctx 字面量范本：subagent-question-guard.smoke.cjs:47-62（CHILD 带 `getHeader: () => ({ parentSession: '/x/2026-12-02T09-17-04-991Z_parent.jsonl' })`，MAIN 的 getHeader 返回 null）。
- 账本断言直接开库：`new DatabaseSync(path.join(cwd,'.pi','harness','events.db'))` + `SELECT payload FROM events WHERE kind=...`（subagent-question-guard.smoke.cjs:25-31）。
- `getContextUsage` **目前没有任何 stub**（全仓 grep 仅命中本 change 的 stage.md）——新 smoke 要自己在 ctx 上加 `getContextUsage: () => ({ tokens: 300001, contextWindow: 200000, percent: 150 })`，并准备 `undefined` / `tokens: null` 两种退化用例。

**引用**：.pi/extensions/tests/run-harness-smoke.sh:62-66、.pi/extensions/tests/run-harness-smoke.sh:94-96、.pi/extensions/tests/subagent-question-guard.smoke.cjs:33-62、.pi/extensions/tests/router-discipline.smoke.cjs:44-56

<!-- pinned 2026-12-10T13:00:52Z -->

## getContextUsage 返回形状与 turn_end/session_compact 事件面
<!-- goal: none -->

**`ctx.getContextUsage()` 的准确形状**（`dist/core/extensions/types.d.ts:221-228`，文档 `docs/extensions.md:1277-1287`）：
```ts
interface ContextUsage {
  tokens: number | null;   // 估计 token；compaction 刚发生、下一次 LLM 响应前为 null
  contextWindow: number;   // 当前模型窗口，直接可用来做钳制
  percent: number | null;
}
ctx.getContextUsage(): ContextUsage | undefined   // 可能整个 undefined
```
所以阈值钳制一行可得：`Math.min(threshold, usage.contextWindow)`（或 `usage.percent > 某值`）。**不需要**去 `ctx.model` 找窗口：`ctx.model` 是 `Model<any> | undefined`，窗口字段名 `contextWindow`（`@earendil-works/pi-ai/dist/types.d.ts:682-696` 的 `Model` extends `BaseModel`，含 `contextWindow: number` + `maxTokens: number`）——`ctx.getContextUsage().contextWindow` 已是同源值。
注意 `ContextUsageEstimate`（`dist/core/compaction/compaction.d.ts`，字段 `tokens/usageTokens/trailingTokens/lastUsageIndex`）是**内部估算函数**的返回类型，不是扩展 ctx 的返回类型——别把两者混用。

**事件面**（`docs/extensions.md`）：
- `turn_end`（:715-745）：event 含 `turnIndex / message / toolResults / entries / outcome / messageEntryId / toolResultEntryIds / continue / context`；**可以返回 `{ entries: [...event.entries, {type:"custom_message", customType, content, display:false}], continue: true }`** 做结构化注入（draft 类型见 `types.d.ts:786-792`）。但既有软提醒一律走 `pi.sendMessage(..., {deliverAs:"steer"})`，建议保持一致（简单、有 TUI 可见性）。
- `session_compact`（:534-568）：event 含 `compactionEntry / fromExtension / reason("manual"|"threshold"|"overflow") / willRetry` —— 用来做「compaction 后重新武装」。
- `pi.sendMessage(message, options)`（:1627-1645）：`{ customType, content, display, details? }` + `{ deliverAs: "steer"(默认)|"followUp"|"nextTurn", triggerTurn? }`；`triggerTurn` 只在 idle 时立即起一轮，turn_end 语境不需要传（router-discipline 就没传，router-discipline.ts:128-132）。

**compaction 重武装的既有两处范式**：constraint-injection.ts:2739-2745（置 `pendingSnapshot=true` 标记）、spec-gate.ts:218-225（清本会话指纹 Map）。两者都只动**本会话**状态——新扩展同理：`armed.delete(sessionId)` 或置 `warned=false`。

**引用**：.pi/extensions/constraint-injection.ts:2739-2745、.pi/extensions/spec-gate.ts:218-225、.pi/extensions/router-discipline.ts:126-134

<!-- pinned 2026-12-10T13:01:07Z -->

## 子线程软提醒的注入/去重/记账范式
<!-- goal: G1 -->

## 注入与记账范式（router-discipline 是最近亲模板）

- **注入形状**（`.pi/extensions/router-discipline.ts:126-134` `nudge()`）：
  `pi.sendMessage({ customType: "router-discipline-nudge", content, display: true }, { deliverAs: "steer" })`
  —— 不传 `triggerTurn`（那是 idle 时起一轮用的，turn 边界不需要）。
- **去重**：模块级 `const states = new Map<string, SessionNudgeState>()`（`:74`），key = sessionId（`ctx.sessionManager?.getSessionId?.()`），`stateFor(sid)` 惰性建（`:94-100`），布尔位 → 每会话每类一次；`pi.on("session_shutdown")` 里 `states.delete(sid)`（`:238-246`）。跨 `/reload` 不持久（软提醒可接受）。
- **主/子线程判定**：router-discipline `if (isChildSession(ctx)) return;`（`:145`）——新扩展方向相反 `if (!isChildSession(ctx)) return;`。判定面统一走 `lib/child-session.ts:isChildSession`（`:86-89`，header `parentSession` → `forks/` 路径兜底 `:70-78`）。
- **quality-gate 的子线程 turn_end 短路范式**：`.pi/extensions/quality-gate.ts:801-844`（`isChildSession` 在 `:814`，命中即整回合放行并 return `:843`）。
- **记账只在真投递 steer 的分支**（`:221-228`）：`logPolicyDecision(ctx.cwd ?? process.cwd(), { sessionId, policy: "router-discipline", action: "warn", reasonCode: "router-edit-streak", target })`；`try/catch` 吞异常不改行为（fail-open，`:232-233`）。`fix-router-discipline-noise` 教训：没投递就别记账。
- **逃生口范式**：`subagent-question-guard.ts:50,71` `MODE_OFF = process.env.SUBAGENT_QUESTION_GUARD === "off"`，factory 首行 `if (MODE_OFF) return;`。
- **ctx 最小类型面**：`subagent-question-guard.ts:61-64` 本地 `type GuardCtx = { cwd?; sessionManager?: { getSessionId? } }`，`ctx as never` 传给 `isChildSession`（`:75,:90`），避免 pi 版本类型差异炸加载。

## 骨架（新扩展照此）
```ts
pi.on("turn_end", async (event, ctx) => { try {
  if (!isChildSession(ctx)) return;
  const sid = ctx.sessionManager?.getSessionId?.(); if (!sid || warned.has(sid)) return;
  const u = ctx.getContextUsage?.(); if (!u || u.tokens == null) return;
  if (u.tokens <= effectiveThreshold(u.contextWindow, cfg)) return;
  warned.set(sid, true);
  pi.sendMessage({ customType: "subagent-context-guard", content, display: true }, { deliverAs: "steer" });
  logPolicyDecision(cwd, { sessionId: sid, policy: "subagent-context-guard", action: "warn", reasonCode: "context-high", target: String(u.tokens) });
} catch (e) { console.warn(...) } });
pi.on("session_compact", …warned.delete(sid));   // 重武装，照 spec-gate.ts:218-225
pi.on("session_shutdown", …warned.delete(sid));
```

**引用**：.pi/extensions/router-discipline.ts:nudge、.pi/extensions/router-discipline.ts:stateFor、.pi/extensions/quality-gate.ts:turn_end、.pi/extensions/lib/child-session.ts:isChildSession、.pi/extensions/lib/policy-decision.ts:logPolicyDecision

<!-- pinned 2026-12-10T13:04:27Z -->

## pi API：getContextUsage 返回类型 / turn_end / steer / 自动 compaction 触发线
<!-- goal: G1 -->

## pi 扩展 API 事实（pi-web 0.20.0 + pi-coding-agent 1.8.0，2026-12-10 实测）

包根：`/home/zanebono/.nvm/versions/node/v26.8.2/lib/node_modules/@agegr/pi-web/node_modules/@earendil-works/pi-coding-agent/`

- **`ctx.getContextUsage(): ContextUsage | undefined`**（`dist/core/extensions/types.d.ts:273`，类型 `:221-228`）：
  ```ts
  interface ContextUsage { tokens: number | null; contextWindow: number; percent: number | null; }
  ```
  `tokens` 在 compaction 后、下一次 LLM 响应前为 **null**（天然不误报）。⚠️ `dist/core/compaction/compaction.d.ts:43` 的 `ContextUsageEstimate {tokens, usageTokens, trailingTokens, lastUsageIndex}` 是内部估算函数返回类型，**不是** ctx 返回类型，别混用。`ctx.model` 也有 `contextWindow: number`（`@earendil-works/pi-ai/dist/types.d.ts:682-696`），但 `ContextUsage.contextWindow` 已同源，不必另查。
- **`turn_end`**（`docs/extensions.md:715-745`）：每个 turn（一次 LLM 响应 + 工具调用）结束、assistant 与 tool-result 消息已持久化之后、下一次 provider 请求之前触发。event 含 `turnIndex / message / toolResults / entries / outcome / messageEntryId / toolResultEntryIds / continue / context`。`toolResults.length > 0` ⇒ 必有下一次 LLM 调用（steer 必被送达）；`= 0` ⇒ 本轮 run 通常结束。
- **`pi.sendMessage(msg, {deliverAs})`**（`docs/extensions.md:1627-1650`）：`"steer"`（默认）在当前 turn 工具跑完、下一次 LLM 调用前送达；`triggerTurn` 不传时 idle 会话只存不起轮——正好符合「子线程已结束就别为提醒多跑一轮」。
- **`session_compact`**（`docs/extensions.md:534-568`）：event 含 `compactionEntry / fromExtension / reason("manual"|"threshold"|"overflow") / willRetry`，用于重武装。
- **pi 自动 compaction 触发线**：`contextTokens > contextWindow - reserveTokens`（`docs/compaction.md:32-37`），`reserveTokens` 默认 16384、`keepRecentTokens` 默认 20000（可在 `.pi/settings.json` 的 compaction 节按模型覆盖，`:439-461`）。**推论**：固定 300k 阈值对窗口 < ~316k 的模型永远等不到（先被自动 compaction 吃掉），所以有效阈值必须对窗口钳制（设计取 `min(配置值, floor(contextWindow × 0.5))`，保证落在自动 compaction 之前且留足交接摘要的余量）。
- **`turn_end` 可返回 `{ entries: [...event.entries, { type:"custom_message", … }], continue: true }`** 做结构化注入（`types.d.ts:786-792`）；但仓内软提醒一律 `sendMessage + steer`，保持一致。

**引用**：pi-coding-agent/dist/core/extensions/types.d.ts:ContextUsage、pi-coding-agent/docs/extensions.md:turn_end、pi-coding-agent/docs/extensions.md:pi.sendMessage、pi-coding-agent/docs/compaction.md:When It Triggers

<!-- pinned 2026-12-10T13:04:27Z -->

## harness.json 配置读取 + policy.decision 记账口径
<!-- goal: G2 -->

## 配置读取

- `.pi/harness.json` 现只有 `{"spillThresholdBytes": 32768}`；**`lib/` 没有共享配置读取器**（`lib/project-profile.ts` 只读 `.pi/project.json` + `.pi/constraint-injection.json`）。
- 范式在 `.pi/extensions/tool-output-spill.ts:32-53` 本地 `loadThreshold(cwd)`：同步 `readFileSync(join(cwd, ".pi/harness.json"), "utf8")` + `JSON.parse`，`try/catch` 吞「不存在/解析失败」回默认值；**显式非正数 = 关闭**（`v <= 0 ? null : Math.floor(v)`），非 number/NaN 走默认；`Map` 按 cwd 缓存单次进程内（改配置需 `/reload`）。
- 新键建议 `subagentContextGuardThresholdTokens`（默认 300000，`<= 0` 关闭，同语义）。

## 记账 API

- 推荐旁路：`logPolicyDecision(cwd, { sessionId, policy, action, reasonCode, target?, durationMs?, change? })` —— `.pi/extensions/lib/policy-decision.ts:110-127`；payload 经 `normalizeDecision`（`:84-97`）；`action` 五值 `block|warn|bypass|fail-open|pass`（`:26-32`）；`reasonCode` 必须 kebab-case ≤64（`:34-40`）否则归一成 `unknown`；`change` 不传时自动 `detectActiveChange(cwd)?.name ?? null`（`:121-124`）。
- **不要新增 `HarnessEventKind`**（`lib/harness-log.ts:122-139`，17 值 typed union）：`RETENTION_DAYS`（`:158-177`）表外的 kind 永远不被 TTL 清；`scripts/harness/harness-retro.sh` ③④ 段只读 `kind='policy.decision'`（`:712,:1308`），自建 kind 不进报表。走 `policy.decision` 即可零改记账层。
- 现成漏洞（勿模仿）：`subagent-question-guard.ts:82` 写了未登记 kind `"subagent_question_guard.strip"`。
- **事件目录在 skill**：`.agents/skills/harness-facts/SKILL.md:37-51`（kind × 保留期 × payload 表）、`:57` 起 policy.decision 的 reasonCode 枚举清单，**有 smoke 精确断言「漂移即 bug」**——新增 reasonCode `context-high`（policy `subagent-context-guard`）时实现者必须核对该 smoke（`.pi/extensions/tests/` 下 harness-facts 相关断言）并同步 skill 清单。
- sessionId 由调用方传（`ctx.sessionManager?.getSessionId?.()`）。

**引用**：.pi/extensions/tool-output-spill.ts:loadThreshold、.pi/extensions/lib/policy-decision.ts:logPolicyDecision、.pi/extensions/lib/harness-log.ts:HarnessEventKind、.agents/skills/harness-facts/SKILL.md

<!-- pinned 2026-12-10T13:04:27Z -->

## smoke 登记三处 + stub/账本断言范式
<!-- goal: none -->

## smoke 登记与 stub 范式

- 入口链：`bash .pi/extensions/tests/run-smoke.sh` → 跑 constraint-injection 全量 + 委托 `run-harness-smoke.sh`（`run-smoke.sh:11-17`）。**日常只验新扩展可直接 `bash .pi/extensions/tests/run-harness-smoke.sh`**。
- **登记一个扩展 = 改 `run-harness-smoke.sh` 三处**（无集中清单文件）：
  1. esbuild 打包（`:62-66`，subagent-question-guard 范本）：`npx -y esbuild ../subagent-context-guard.ts --bundle --platform=node --format=cjs --outfile=./.scg.cjs >/dev/null`
  2. 执行（`:94` 之后、`rm -f` 之前）：`node subagent-context-guard.smoke.cjs || rc=$?`
  3. 清理清单（`:95`）追加 `./.scg.cjs`
- 命名约定：`<扩展名>.smoke.cjs`（CommonJS），`require('./.<bundle>.cjs').default`。
- **无共享 stub 帮手**，每个 smoke 自带 `makePi()`：
  - `subagent-question-guard.smoke.cjs:33-45`：`handlers[n] ||= []` 存数组（同事件多 handler 不覆盖，**适合新扩展的 turn_end + session_compact + session_shutdown 三挂点**）
  - 子线程 / 主线程 ctx 字面量：`subagent-question-guard.smoke.cjs:47-62`（CHILD 带 `getHeader: () => ({ parentSession: '/x/2026-12-02T09-17-04-991Z_parent.jsonl' })`；MAIN 的 `getHeader` 返回 `null`）
  - `router-discipline.smoke.cjs:44-56`：`{ on, sendMessage: (msg, opts) => steers.push({...}) }`
  - 账本断言：`subagent-question-guard.smoke.cjs:25-31`（`new DatabaseSync(path.join(cwd,'.pi','harness','events.db'))` + `SELECT payload … WHERE kind=…`）；`router-discipline.smoke.cjs:6-13` 的「摘除 ExperimentalWarning 监听再 require node:sqlite」样板要一起抄
- **`getContextUsage` 目前不在任何 stub 里** → 新 smoke 自行在 ctx 上加 `getContextUsage: () => ({ tokens: N, contextWindow: W, percent: P })`。
- 必备用例：子线程+超阈值+有 toolResults → 1 条 steer + 1 行 `policy.decision`；再跑一轮不重复；主线程不动；未超阈值不动；`tokens: null` / `getContextUsage` 缺失不动；`session_compact` 后重新武装；配置 `<= 0` 关闭；窗口钳制（小窗口模型按一半触发）；turn_end 无 toolResults（子线程即将结束）不投递。

**引用**：.pi/extensions/tests/run-smoke.sh、.pi/extensions/tests/run-harness-smoke.sh、.pi/extensions/tests/subagent-question-guard.smoke.cjs、.pi/extensions/tests/router-discipline.smoke.cjs

<!-- pinned 2026-12-10T13:04:27Z -->

## 文档登记位 / 交接摘要模板位置 / 文案措辞注意
<!-- goal: none -->

## 文档登记位与提醒文案依据

- **扩展全景表** `docs/reference/harness/pi-extensions.md`：节标题 `:68`「## pi 扩展全景（.pi/extensions/）」，表头 `:72`：`| 扩展 | 挂点 | 触发 | 软硬 | fail 策略 | 事件库记账 |`；行样例 router-discipline（`:87` 附近，一扩展一行）。**新行插在 `subagent-question-guard` 行之后**（`:84`，同属子线程治理）。计数行 `:11`「12 个 pi 扩展 / lib 下 19 个共享模块」已过时（实测 13 个 .ts），新增后改 **14**。pi-extensions.md 里**没有**「门禁分层」「记账口径」独立节（只有 `:376` 一句且是 quality-gate 专属）——软提醒类只加全景表一行；`docs/reference/harness/` 下无独立事件目录（事件目录在 skill `harness-facts`）。
- **AGENTS.md**：扩展列举在 `:125`（不必为新软提醒加句）；**交接摘要纪律在 `:134`**（「多轮修复再派发前先交接摘要（人工 compact）…优先开新线程带摘要派发」）——若要挂一句，挂这里。
- **交接摘要模板**：`docs/reference/开发执行规范.md` §0.6「主线程纪律」（节标题 `:121`）内：小标题 `:191`「子线程多轮修复：再派发前先交接摘要」；必含项 5 条 `:197-201`；**模板代码块 `:203-214`**（标题 `## 交接摘要（第 N 轮 · <change> / <档位>）`，字段 已确认 / 已落盘 / 本轮问题 / 下一轮要做 / 红线 / 旧线程）；`:215` 明写「本条目前是流程纪律、无扩展拦截…若常被跳过，再考虑加『resume 超轮次提醒』轻量扩展」——本 change 正是其落地，proposal 可引用。
- **文案注意**：`.pi/agents/*.md` 九档正文**没有**任何 context / handoff / 交接 字样，无矛盾；但 impl-heavy `:45` / impl-medium `:63` / impl-light `:56` 的「收尾」指**跑门禁**，提醒文案别用「收尾」二字，改说「按交接摘要模板**结束本轮**并交回主线程」。摘要写给主线程用（子线程不自己派下一个）。

**引用**：docs/reference/harness/pi-extensions.md:72、docs/reference/开发执行规范.md:191、AGENTS.md:134

<!-- pinned 2026-12-10T13:04:27Z -->

## steer 在 turn_end 的送达/落盘时序 + 会话历史 append-only（防 steer 风暴的依据）
<!-- goal: G1 -->

## steer 在 turn_end 边界的送达与落盘时序（pi-coding-agent 1.8.0，2026-12-10 读 dist 源码核实）

包根 `/home/zanebono/.nvm/versions/node/v26.8.2/lib/node_modules/@agegr/pi-web/node_modules/@earendil-works/pi-coding-agent/`

1. **扩展 `turn_end` 处理器跑在 `agent.finishTurn` 里**：`dist/core/agent-session.js:593-605` `_installAgentBoundaryHooks` —— `finishTurn = async (turn) => { extensionContinue = await this._dispatchTurnEndBoundary(turn.message, turn.toolResults); ... }`；`_dispatchTurnEndBoundary`（`:559-590`）经 `_extensionRunner.emitBoundary({type:"turn_end", turnIndex, message, toolResults, messageEntryId, toolResultEntryIds, outcome})` 调到扩展。
2. **steer 队列在 finishTurn 之后、下一次模型调用之前排空**：`@earendil-works/pi-agent-core/dist/agent-loop.js:189-192` —— `decision = await config.finishTurn(...)` → `emit turn_end` → `pendingMessages = await config.getSteeringMessages()` → `hasMoreToolCalls || pendingMessages.length > 0` 则继续内层循环，在下一轮开头把 pending 消息 push 进上下文再调模型。
3. **`pi.sendMessage(..., {deliverAs:"steer"})` 在 run 进行中走 `agent.steer()`**：`agent-session.js:1985-2023` `sendCustomMessage` —— `isStreaming && triggerTurn !== false` → `this.agent.steer(appMessage)`；`isStreaming` = `_isAgentRunActive`（`:1144-1146`），边界处为 true。**不传 `triggerTurn`** 时不会额外起轮。
4. **steer 的消息在进上下文时即落盘为 `custom_message` 条目**：agent-loop `:121-124` 对每条 pending 消息 emit `message_start`/`message_end`；`agent-session.js:831-836` 收到 `message_end` 且 `message.role === "custom"` → `sessionManager.appendCustomMessageEntry(customType, content, display, details)`。所以**下一个 `turn_end` 之前，提醒条目一定已在会话历史里**——历史检查零滞后。
5. **会话条目 append-only**（`session-manager.d.ts:346-350`：「Entries cannot be modified or deleted」）；compaction 只是追加 `compaction` 条目，旧条目（含提醒）仍在。`ctx.sessionManager` 的类型 `ReadonlySessionManager`（`:178`）暴露 `getEntries()`（浅拷贝全量，不含 header）、`getBranch()`、`getEntry()`、`getLeafEntry()`、`getHeader()`、`getSessionId()`、`getSessionFile()`。条目形状 `CustomMessageEntry { type:"custom_message"; customType; content; display; details? }`（`:109-115`），另有 `CustomEntry { type:"custom"; customType; data? }`（不进模型上下文）。

**推论**：「这个子线程是否已被提醒」可以做成**不依赖内存状态的事实判断**——`entries.some(e => e.type === "custom_message" && e.customType === "subagent-context-guard")`，整条命恒真，reload / resume / compaction / sessionId 不稳都冲不掉。仓内扩展尚无 `getEntries()` 用例（2026-12-10 grep 零命中），本 change 是首例，pi 官方文档示例有同款用法（`session_start` 里遍历 entries 恢复 custom 状态）。

**引用**：pi-coding-agent/dist/core/agent-session.js:_installAgentBoundaryHooks、pi-coding-agent/dist/core/agent-session.js:sendCustomMessage、pi-coding-agent/dist/core/session-manager.d.ts:ReadonlySessionManager、pi-coding-agent/dist/core/session-manager.d.ts:CustomMessageEntry

<!-- pinned 2026-12-10T13:19:26Z -->
