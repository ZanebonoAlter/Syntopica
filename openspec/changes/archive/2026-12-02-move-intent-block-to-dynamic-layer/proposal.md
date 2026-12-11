<!-- complexity: simple -->
<!-- ui-impact: none -->
<!-- intent: pinned -->
<!-- diagrams: none(只把一段已渲染好的文本从稳定层搬到动态层，无新增数据流与状态机) -->

## Why

上个 change（`add-intent-pin-checkpoints`）把用户意图块放进了 constraint-injection 的**稳定层**，也就是 system prompt。它确实搭在既有快照上（`stableSnapshotKey = stageFamily|boundChange`），不新增失效时机 —— 但每次快照重建（新会话、换绑 change、阶段族切换）都要背上 858 字节、约 500 token，而 prompt 缓存是前缀制的，这部分字节进了每次重建的计费基数。

用户明确否决这个成本：system prompt 里任何一段新增内容都会拖累缓存，比「少一条消息」贵得多。意图块的信息密度也不支持这个价位 —— 「你怎么复核」那一列是给人看的，agent 不需要。

目标不变（每个阶段都看得见目标与边界），只换送达通道：**从稳定层搬到动态层**，system prompt 回到零新增字节。

## What Changes

- **删稳定层意图条目**：`constraint-injection.ts` 的 `planInjection` 不再把 `intent` 放进稳定 `PlanItem` 集；`splitPlanItems` / `InjectedDocEntry.reason` / `renderStableBlock` 里的 intent 分支一并移除。
- **改动态层投递**：意图块改成一个 `DynamicItem`（`key = openspec/changes/<c>/intent.md`，与现有 change 级文件同机制），在会话内**首投一次**；内容按既有指纹去重，目标和边界未变就不重复投。
- **压缩后补偿**：主会话 `session_compact` 之后，若本会话曾收到过意图块且目标仍有效，重投一次（复用既有动态补偿通道，不新造机制）。
- **记账口径跟随**：`intent.read` 只在**动态层实际送达**时记（删掉稳定层两个送达分支的调用），payload 与保留期不变（`path` / `goalCount` / `nonGoalCount`、30 天）。
- **spec 收口**：`constraint-injection` 的两条 Requirement（稳定层定义里点名意图块、意图块 SHALL 加入稳定层）与两个 Scenario 改为动态层语义。

## Impact

- 受影响 specs：`openspec/specs/constraint-injection/spec.md`（MODIFIED 两条 Requirement、两个 Scenario）。
- 受影响代码：`.pi/extensions/constraint-injection.ts`、`.pi/extensions/tests/constraint-injection.smoke.cjs`。不改 `lib/intent.ts`（grammar 与四道检查原样）、不改 `harness-telemetry.ts`（摘抄原样）、不改门禁接线。
- 用户可见行为：新会话里 agent 依然知道你的目标（第一条注入消息里有），但 system prompt 里不再有那张表；压缩后会再收到一次。
- 风险：动态层消息在极端情况下可能被后续上下文冲淡（比 system prompt 弱）。缓解 = 压缩后补偿 + 阶段切换时补投，并用 smoke 锁住这两条路径。
