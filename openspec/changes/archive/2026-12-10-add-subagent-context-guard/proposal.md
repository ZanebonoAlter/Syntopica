<!-- intent: pinned -->
<!-- complexity: simple -->
<!-- ui-impact: none -->
<!-- diagrams: full(一条判定链有五个提前退出的分支，外加 compaction 之后重新武装的回边，光看文字容易看漏先后) -->
<!-- constraint-domains: dev -->

# 子线程上下文过长提醒：到 30 万 token 提示一次，活还多就交接

## Why

子线程干久了上下文只会越滚越大，而它自己**没有「你已经很长了」这个信号**。现在的结果是两头堵：要么一直糊到质量下降，要么等 pi 自带的有损 compaction 把前情压掉再接着干——两种都不是「带着清楚的摘要换人」。

仓库里主线程这一侧已经有 `router-discipline` 软提醒（别亲自下厨），子线程这一侧是空的。`开发执行规范.md` §0.6「主线程纪律」写了「多轮修复再派发前先交接摘要」，但那是**主线程在两轮之间**的动作，管不到一个子线程**内部**跑到几十万 token 的过程；那一条自己也写着「本条目前是流程纪律、无扩展拦截……若跑几轮发现常被跳过，再考虑加轻量扩展」。

用户原话：

> 我想在派发子线程时，对子线程加个上下文用量 hook，超过 300k 时提示上下文较长，如果还有较多工作考虑 handoff 让主线程派下一个

## What Changes

### 1. 新扩展：子线程每轮结束看一眼上下文用量

`.pi/extensions/subagent-context-guard.ts` 只在**子线程会话**里生效（复用 `lib/child-session.ts` 的 `isChildSession`），每轮结束读一次 `ctx.getContextUsage()`。超过阈值且**本轮还有工具结果**（说明子线程还要接着干）时，往它的上下文里 steer 一句提醒：

- 剩余工作不多 → 继续做完，正常交付
- 剩余工作还多 → 按 §0.6「主线程纪律」的交接摘要模板**结束本轮并交回主线程**（已确认决策 / 已落盘文件 / 本轮问题 / 下一轮要做 / 红线 digest），由主线程带摘要另派一个新线程

**不阻断、不打断**。子线程正在收工（本轮没有工具调用）时不打扰。

### 2. 阈值：默认 30 万，可配，对小窗口模型兜底

- 配置键 `.pi/harness.json` → `subagentContextGuardThresholdTokens`，默认 `300000`；填 `0` 或负数即关闭
- **有效阈值 = min(配置值, 模型窗口 ÷ 2)**。用户 2026-12-10 确认现在用的都是百万上下文，钳制在实际使用中不生效（100 万窗口 ÷ 2 = 50 万 > 30 万）；留着只是为了小窗口模型也能在自动 compaction 之前响——pi 的自动压缩线是「上下文 > 窗口 − 16384」，窗口不到约 31.6 万的模型等不到 30 万就先被压掉了
- 逃生口：`SUBAGENT_CONTEXT_GUARD=off` 整体关闭（与 `subagent-question-guard` 同款）

### 3. 只发一次，且不怕刷屏

一个子线程会话**整个生命周期只发一次**：之后被压缩（compaction）、扩展被重载、会话被主线程恢复（resume）接着跑，都不重发。「发过没有」不靠内存里的标记记，而是看**会话历史里有没有这条提醒的条目**——pi 的会话历史只增不删，提醒一经投递就留在里面，重载、换进程、压缩都冲不掉。

防 steer 风暴三道闩，任一道说「不发」就不发：

1. **会话历史**：历史里已有本提醒的条目 → 不发。这是主判据，重载 / 恢复 / 压缩之后依然成立
2. **进程内标记**：本进程已对该会话发过 → 不发（盖住投递到落盘之间的窗口，也让后面的轮次不必再翻历史）
3. **熔断**：同一个进程里连续发了几条却始终无法在历史里确认落盘（说明落盘或读历史出了问题）→ 停止再发，上限 3 条

拿不到会话 id 时也不发——宁可漏提醒一条，不冒重复投递的风险。

### 4. 每次提醒记一笔，复盘报表查得到

记一条 `policy.decision`：`policy=subagent-context-guard` / `action=warn` / `reasonCode=context-high` / `target=<tokens>/<窗口>`，事件行的 session 列就是子线程会话 id。只在**真的投递了提醒**时记（`fix-router-discipline-noise` 的教训：没投递就别记账）。

`harness-retro.sh` 把 `context-high` 登记进**情报型白名单**：每会话至多一条，计数反映的是「长上下文子线程出现了几次」这个趋势，不是「提醒被无视」，不该进「软提醒失效」名单。`harness-facts` skill 的词汇表同步加一行。

## 不做的事

- **不阻断、不中断子线程**：只提醒，剩余工作多不多由子线程自己判断
- **不做自动交接、不自动派下一个**：摘要写给主线程用，派不派、派谁仍由主线程决定
- **不管主线程自身的上下文用量**：主线程有用户看着，也有 pi 自带的 compaction
- **不改 pi 自带的 compaction 策略**：压缩之后也不重发
- **不新增事件 kind**：走既有 `policy.decision` 形状，不动记账层的保留期表与报表取数

## Capabilities

### New Capabilities

- `subagent-context-guard`：子线程上下文超过阈值时的一次性软提醒（阈值配置、投递条件、只发一次与防风暴、记账）

### Modified Capabilities

无。`harness-fact-log`「策略裁决的统一记账」已是一般契约（任何扩展写 `policy.decision` 须遵守 `policy`/`action`/`reasonCode` 形状），本 change 按既有形状写入；`harness-retro-loop`「软提醒失效判定」本就要求「情报型白名单与词汇表同步演进」，往白名单加一词在既有要求之内。

## Impact

- **新增**：`.pi/extensions/subagent-context-guard.ts`（约 120 行）、`.pi/extensions/tests/subagent-context-guard.smoke.cjs`
- **修改**：`.pi/extensions/tests/run-harness-smoke.sh`（登记三处）、`.pi/harness.json`（加一个键）、`scripts/harness/harness-retro.sh`（白名单加一词）
- **文档**：`docs/reference/harness/pi-extensions.md` 全景表加一行并修正计数、`.agents/skills/harness-facts/SKILL.md` 词汇表与查询配方、`docs/reference/开发执行规范.md` §0.6「主线程纪律」交接摘要那条补一句、`AGENTS.md` 同条补一句
- **零前端 / 零后端改动**；九个子线程档位都 `load_extensions: true`，覆盖全部档位
- **风险**：提醒本身占上下文（约 300 token，每个子线程至多一条）；steer 送达时序依赖 pi 内部顺序（已对照 1.7.0 运行时源码核实，见 design D2），升级 pi 后需用真实子线程复核一次
- **可回检**：`SELECT ts, session_id, payload FROM events WHERE kind='policy.decision' AND json_extract(payload,'$.policy')='subagent-context-guard'` —— 每行对应一个被提醒过的子线程

## 已知残留

- 300k 是经验值不是标定值；要调改 `.pi/harness.json` 即可，不必走 change
- 「提醒之后子线程是交接了还是硬撑」本 change 不度量。事件账本里能看到提醒时刻的 token 数与该子线程之后的 `session.rollup` 快照，要判断有效性感另行回检
