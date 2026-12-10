## Context

动机见 `proposal.md` §Why，这里只列决定做法的现状与约束：

- **子线程判定已有单一真相源**：`lib/child-session.ts` 的 `isChildSession(ctx)`（session header 带 `parentSession`，或会话文件在父会话 `forks/` 目录下）。`quality-gate` 的子线程降载与 `constraint-injection` 的父子继承都用它，本扩展不得另起判定。
- **软提醒的既有范式**是 `router-discipline.ts`：`pi.sendMessage({ customType, content, display: true }, { deliverAs: "steer" })`，只在真投递时 `logPolicyDecision` 记账，全程 fail-open。但它的「每会话一次」只靠进程内 Map——对本扩展不够，见 D4。
- **pi 1.8.0 的事实**（已对照安装包 `dist/` 源码核实，2026-12-10）：
  - `ctx.getContextUsage()` 返回 `{ tokens: number | null; contextWindow: number; percent: number | null }`；`tokens` 在 compaction 之后、下一次模型响应之前为 `null`。
  - 扩展的 `turn_end` 处理器在 `agent.finishTurn` 里执行（`agent-session.js` `_installAgentBoundaryHooks`）；agent 循环紧接着排空 steer 队列（`agent-loop.js` `pendingMessages = await config.getSteeringMessages()`），把消息写入上下文，然后才进下一次模型调用。`sendMessage` 在 run 进行中走 `agent.steer()`。
  - steer 的消息在写入上下文的同时落盘：循环对它 emit `message_end`，`agent-session.js` 见到 `role === "custom"` 就 `appendCustomMessageEntry`。**下一个 `turn_end` 之前，提醒条目一定已在会话历史里。**
  - 会话条目 append-only（「Entries cannot be modified or deleted」）；compaction 只是追加一条 `compaction` 条目，旧条目（含提醒）仍在。`ctx.sessionManager.getEntries()` 返回全量条目的浅拷贝。
  - 自动 compaction 触发线：`contextTokens > contextWindow - reserveTokens`（默认 16384）。
- **记账层**：`policy.decision` 的 payload 形状由 `lib/policy-decision.ts` 归一（`policy` / `action` 五值 / `reasonCode` kebab-case ≤64 / `target` ≤120 字符）；`HarnessEventKind` 是 typed union，表外 kind 不进 TTL 清扫也不进 retro 取数。
- **复盘分类**：`scripts/harness/harness-retro.sh` 的 `INFORMATIVE_REASONS` 白名单决定一个 warn 算情报型还是纠正型；白名单外的 reasonCode 缺省进「软提醒失效」判定。
- 九个子线程档位（`.pi/agents/*.md`）都 `load_extensions: true`，扩展对全部档位生效。

## Goals / Non-Goals

**Goals:**

- 子线程在上下文涨过阈值、且还要继续干活的那一刻，收到一条可执行的提醒
- **一个子线程整条命只发一次**：压缩、重载、恢复之后都不重发，任何故障下都不会变成每轮一条
- 提醒与记账严格同步，复盘报表能按子线程回查
- 扩展任何环节出问题都不改变子线程的执行结果

**Non-Goals:**

- 不度量「提醒之后子线程是否真的交接了」（事件账本里有提醒时刻的 token 数与之后的 `session.rollup` 快照，要判断有效性感另行回检）
- 不抽公共的 harness 配置读取器
- 不改 `HarnessEventKind`、保留期表、pi 的 compaction 设置

## Decisions

### D1. 挂点选 `turn_end`，以「本轮有工具结果」为投递前提

- **结论**：监听 `turn_end`；`event.toolResults.length > 0` 才可能投递。
- **落点**：`.pi/extensions/subagent-context-guard.ts`
- **取舍**：不选 `tool_call`（`router-discipline` 的挂点）——一轮里会触发多次，也拿不到「本轮之后还继不继续」；不选 `agent_end` / `agent_before_settle`——那时子线程已收工，提醒要么白投要么多起一轮。有工具结果意味着循环必然进入下一次模型调用，提醒一定被读到；没有工具结果时不投，也就不会多起一轮。

### D2. 投递用 steer，不传 `triggerTurn`

- **结论**：`pi.sendMessage({ customType: "subagent-context-guard", content, display: true }, { deliverAs: "steer" })`，不传 `triggerTurn`。
- **落点**：`.pi/extensions/subagent-context-guard.ts`
- **取舍**：不用 `turn_end` 返回值里的 `custom_message` 草稿——仓内软提醒一律走 steer，smoke stub 可照搬 `router-discipline.smoke.cjs`。steer 在此边界的送达时序已对照运行时核实（见 Context）：处理器跑在 `finishTurn` 里，循环随后排空 steer 队列并落盘，再进下一次模型调用。不传 `triggerTurn`：子线程收工时不应为一条提醒多起一轮。

提醒文案固定如下（实现不得改写要点，token 数与阈值按实际填）：

```
【上下文已较长】本子线程当前上下文约 {tokens} token（提醒阈值 {limit}，模型窗口 {window}）。
- 剩余工作不多：继续做完，正常交付，不必理会本条。
- 剩余工作还多（还要改多个文件 / 多轮调试）：不要再往下铺。按 docs/reference/开发执行规范.md §0.6「主线程纪律」的交接摘要模板结束本轮并交回主线程——摘要写给主线程用，必含：已确认决策 / 已落盘文件 / 本轮问题 / 下一轮要做 / 红线 digest。主线程会带摘要另派新线程接续，不要自己再拉长本轮。
不要为了省上下文跳过门禁或省略验证。
```

文案不用「收尾」二字：`impl-light` / `impl-medium` / `impl-heavy` 的 prompt 里「收尾」指跑门禁，撞义会让子线程以为要多跑一遍验证。

### D3. 用量口径与有效阈值

- **结论**：读 `ctx.getContextUsage()` 的 `tokens` 与 `contextWindow`；`tokens == null` 或取不到时跳过；有效阈值 = `min(配置值, floor(contextWindow / 2))`，`contextWindow` 非正数时不钳制。
- **落点**：Scenario「小窗口模型提前触发」
- **取舍**：不自己累加 `event.message.usage`——各 provider 对缓存读写是否计入 input 的口径不一，`getContextUsage` 已按「最近一次 usage + 尾随消息估算」统一。不用「窗口 − reserveTokens」做钳制——那条线贴着自动 compaction，留给子线程写交接摘要的余量不够；取一半是「够早、好记、各模型一致」的经验线。

### D4. 只发一次：会话历史为凭，进程内标记与熔断兜底

- **结论**：「已提醒」的主判据是**会话历史里已有本提醒的条目**（`getEntries()` 倒序扫，遇 `type === "custom_message"` 且 `customType === "subagent-context-guard"` 即已提醒），命中就永不再发。其上加两层：进程内 `done: Map<sessionId, boolean>` **先标记后投递**（`false` = 已投递待确认，`true` = 已确认落盘）；`pending: Set<sessionId>` 装「已投递但尚未确认落盘」的会话，**同时未确认的投递最多 `FUSE = 3` 条**，确认落盘或该会话 run 结束时释放**该会话自己的**额度。拿不到 sessionId 不发。不做 compaction 重武装。
- **落点**：Scenario「压缩之后不重发」
- **取舍**：不把进程内 Map 当唯一判据——`/reload`、resume 换进程都会清空，等于给重复投递留门（`router-discipline` 可接受，因为它提醒的是主线程、多一条无害；子线程一次派发就是一条命，用户明确要求只发一次）。不做「compaction 后重新武装」——用户明确只要发一次；压缩后旧提醒虽不在模型上下文里，再发就是重复投递。不用 `buildContextEntries()`（只含压缩后的活跃条目）当判据——压缩之后会误判成「没发过」。不按时间限流——限流只是把风暴变稀，不是不发。**额度按会话计而不做成进程级单一计数**（review R-3）：单一计数会让「一个子线程发完没等到下一轮」永久占住额度，累积到上限后**之后所有子线程的第一条提醒都被挡住**，功能静默失效；改成 per-session 集合后，额度随会话的确认或 run 结束释放，互不串味。

### D5. 配置落 `.pi/harness.json`，环境变量只做整体开关

- **结论**：键 `subagentContextGuardThresholdTokens`，缺省 300000，`<= 0` 关闭（读法与 `tool-output-spill.ts` 的 `loadThreshold` 同款，但**不缓存**：每次 `turn_end` 直接读文件）；`SUBAGENT_CONTEXT_GUARD=off` 时工厂函数直接返回、不注册监听。
- **落点**：`.pi/harness.json`
- **取舍**：不缓存配置——本扩展一个轮次才读一次小文件，开销可以忽略，换来「改配置立即生效」，真实探针也不必先重启会话（`tool-output-spill` 要缓存是因为它挂在逐条 `tool_result` 的热路径上）。不抽共享配置读取器到 `lib/`——仓内只有 `tool-output-spill.ts` 一处同款读法，抽公共件是另一件事。不用环境变量做阈值——阈值是项目级事实，应随仓库走；环境变量只留给「临时整体关掉」这一种用法。

### D6. 记账走 `policy.decision`，复盘登记为情报型

- **结论**：`logPolicyDecision(cwd, { sessionId, policy: "subagent-context-guard", action: "warn", reasonCode: "context-high", target: "<tokens>/<window>" })`，只在真投递的分支里调；`harness-retro.sh` 的 `INFORMATIVE_REASONS` 加 `context-high`，`harness-facts` skill 词汇表同步。
- **落点**：`scripts/harness/harness-retro.sh:INFORMATIVE_REASONS`
- **取舍**：不新增事件 kind——`HarnessEventKind` 是 typed union，表外 kind 不进 TTL 清扫也不进 retro 取数，等于记了个没人读的账。不留在纠正型缺省桶——每会话至多一条，计数反映「长上下文子线程出现次数」这个趋势，进「软提醒失效」名单是误报，会让人学会忽略那一段。

### D7. 全程 fail-open

- **结论**：`turn_end` 处理器整体 `try/catch`，异常只 `console.warn`，不抛出。
- **落点**：Scenario「用量查询抛异常」
- **取舍**：无备选：软提醒类扩展不得改变子线程的模型调用与工具执行结果（`router-discipline` 同款纪律）。

## 核心逻辑（伪代码）

### 关键数据结构

```
POLICY             = "subagent-context-guard"   # policy.decision 的 policy 标识，也是 customType
REASON             = "context-high"             # reasonCode（kebab-case）
DEFAULT_THRESHOLD  = 300000
FUSE               = 3                          # 熔断：已发但未见落盘的条数上限
MODE_OFF           = process.env.SUBAGENT_CONTEXT_GUARD == "off"

done:           Map<sessionId, boolean>        # 本进程的处理状态：false = 已投递待确认；true = 已确认落盘（此后永不再发）
pending:        Set<sessionId>                 # 已投递但尚未在历史里确认落盘的会话；同时最多 FUSE 个
```

### 主流程

```
loadThreshold(cwd) -> number | null:                           # 每次直接读文件，不缓存
    threshold = DEFAULT_THRESHOLD
    try:
        v = JSON.parse(read(cwd/.pi/harness.json)).subagentContextGuardThresholdTokens
        若 v 是 number 且非 NaN:  threshold = (v <= 0 ? null : floor(v))   # 显式非正数 = 关闭
    catch 任何异常:  保持 DEFAULT_THRESHOLD                                   # 文件不存在 / 解析失败
    返回 threshold

effectiveThreshold(cfg, window) -> number:
    window > 0 ?  min(cfg, floor(window / 2))  :  cfg

hasReminder(ctx) -> true | false:
    entries = ctx.sessionManager?.getEntries?.()
    若 entries 不是数组 → 返回 false                            # 读不到：当作没有
    倒序遍历 entries:
        若 e.type == "custom_message" 且 e.customType == POLICY → 返回 true
    返回 false
    （getEntries 抛异常 → 冒泡到外层 catch → 本轮不投递、不记账）

on turn_end(event, ctx):
    try:
        若 MODE_OFF → 返回
        若 !isChildSession(ctx) → 返回                              # 只管子线程
        sid = ctx.sessionManager?.getSessionId?.()
        若 !sid → 返回                                              # 拿不到会话身份：不发，不冒重复投递的险
        status = done.get(sid)
        若 status == true → 返回                                    # 已确认落盘：整条命只发一次
        若 status == false:                                         # 上轮发过、还没确认落盘
            若 hasReminder(ctx):  done.set(sid,true); pending.delete(sid)   # 确认落盘 → 释放本会话额度
            返回                                                     # 只核实，不重发
        若 event.toolResults.length == 0 → 返回                     # 正在收工，不打扰、不多起一轮
        cfg = loadThreshold(ctx.cwd)
        若 cfg == null → 返回                                       # 已关闭
        usage = ctx.getContextUsage?.()
        若 !usage 或 usage.tokens == null → 返回                    # compaction 后首轮，不误报
        limit = effectiveThreshold(cfg, usage.contextWindow)
        若 usage.tokens <= limit → 返回
        若 hasReminder(ctx):                                        # 历史为凭：整条命只发一次
            done.set(sid, true);  pending.delete(sid);  返回
        若 pending.size >= FUSE → 返回                             # 熔断：同时未确认的投递已达 3 条，停手
        done.set(sid, false)                                        # 先标记，后投递
        pi.sendMessage({ customType: POLICY, content: 文案(usage.tokens, limit, usage.contextWindow),
                         display: true }, { deliverAs: "steer" })   # 不传 triggerTurn
        pending.add(sid)                                            # 投递成功才占额度
        logPolicyDecision(ctx.cwd, { sessionId: sid, policy: POLICY, action: "warn",
                                     reasonCode: REASON, target: "<tokens>/<window>" })
    catch e:
        console.warn("[subagent-context-guard] fail-open", e)

on agent_end(_event, ctx):     pending.delete(sid)                 # 该会话这次 run 结束：释放本会话额度
                                #（done 不删——它要保证该会话此后不再发）

on session_shutdown(_event, ctx):  done.delete(sid); pending.delete(sid)   # 进程级清理
```

### 失败与边界分支

- **配置文件不存在 / 不是合法 JSON / 键不是数字**：一律回退 300000，扩展照常加载
- **配置为 0 或负数**：`loadThreshold` 返回 `null`，读配置后直接返回，不投递不记账
- **`tokens` 为 `null`**（compaction 之后、下一次模型响应之前）或 `getContextUsage` 不存在：跳过本轮
- **`contextWindow` 缺失或非正数**：不钳制，直接用配置值
- **历史读不到**（`getEntries` 返回非数组）：当作「没发过」——由进程内 `done` 标记与熔断兜底，同一会话仍只发一次；换进程后理论上可多发一次，这是唯一残留的重复窗口，需要「历史读不到」与「换进程」同时发生
- **历史读取抛异常**（`getEntries` 本身抛错）：异常冒泡到外层 catch → **本轮不投递、不记账**，只留一条警告（比「当作没发过」更保守：宁漏发不误发）
- **拿不到 sessionId**：不发
- **sessionId 每轮都变**（理论上）：进程内标记失效，历史判据仍挡住；历史也读不到则熔断把同时未确认的投递压在 3 条
- **steer 发出后 run 被中止、消息没落盘**：`done` 已置位，本进程不重发；该会话 run 结束（`agent_end`）时释放额度，让别的会话能发；恢复到新进程后历史里没有提醒 → 允许再发一次（它确实没收到过）
- **多会话共享一个进程**：`done` 与 `pending` 都按 sessionId 分开；额度只在「投递尚未确认落盘」期间占用，确认落盘或该会话 run 结束即释放**本会话**的额度，不清其他会话的（review R-3 已修）
- **`sendMessage` / `logPolicyDecision` 抛异常**：`done` 已先置位，不重试；异常被外层 `catch` 吃掉并留一条警告
- **`/fork` 出来的会话**：header 带 `parentSession`，会被当成子线程——共享判定面的固有性质（`quality-gate` / `constraint-injection` 同样如此），本 change 接受；从已被提醒的会话 fork 出来的会话历史里有提醒，永不再被提醒（偏安全）

## Risks / Trade-offs

- [提醒本身占上下文] → 约 300 token，每个子线程至多一条
- [子线程过度反应，把能一次做完的活硬拆成两轮] → 文案把「继续做完」放在第一条，是否交接由子线程判断；主线程验收时看得到拆分是否无谓。实测拆多了改文案即可，不动机制
- [整条命只发一次 → 无视提醒、跑过上百万 token 的子线程不会再被提醒] → 用户拍板（U2「只要发一次」）；这类子线程可从 `session.rollup` 的 token 量事后认出来
- [steer 送达时序依赖 pi 内部顺序] → 已对照 **pi-coding-agent 1.8.0**（装机实测版本；`agent-session.js` `_installAgentBoundaryHooks` / `agent-loop.js` steer 排空）的源码核实；升级 pi 后的复核办法写进 `pi-extensions.md`（派一个真实子线程跑到阈值，看转录里是否恰好出现一条 `subagent-context-guard` 消息）
- [熔断额度按会话计，极端情况下（第 4 个并发子线程遇到 3 条未确认投递）仍可能一条不发] → 方向是宁漏发不风暴；额度随会话确认或 run 结束释放，不会长期占住
- [每轮读一次配置文件] → turn 粒度、小文件，开销可忽略；换来改配置即时生效
- [harness-retro 白名单漏登记] → 已列为任务；漏了的效果是④段误报「软提醒失效」，不会丢事件

## Migration Plan

无数据迁移。扩展文件落盘后 `/reload` 或重启 pi 生效。回滚 = 删除 `subagent-context-guard.ts` 与 smoke 文件，还原 `run-harness-smoke.sh` / `.pi/harness.json` / `harness-retro.sh` 三处，没有存量数据需要处理。
