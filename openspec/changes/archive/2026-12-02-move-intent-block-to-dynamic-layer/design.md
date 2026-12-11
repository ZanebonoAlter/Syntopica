# design — move-intent-block-to-dynamic-layer

## Context

上个 change 把用户意图块放进稳定层（system prompt）。它搭在既有快照上（`stableSnapshotKey = stageFamily|boundChange`），同族内不重建、改目标走差异消息——所以**没有新增失效时机**。但稳定层每重建一次（新会话 / 换绑 change / 阶段族切换），system prompt 就多 858 字节（≈500 token），而 prompt 缓存是前缀制的：这段字节进了每次重建的计费基数，且信息密度不高（「你怎么复核」列是给人看的，agent 用不上）。

用户判定这笔账不划算：**system prompt 里新增任何常驻内容都比一条动态消息贵**。

## Goals / Non-Goals

- **目标**：意图块退出 system prompt（G1）；每个阶段仍看得见、压缩后能补回（G2）；不动 grammar 与门禁（N1）；不新增人工确认（N2）。
- **不做**：不缩减意图内容本身（N3 要求不为了省 token 把目标裁到看不见）；不改 `lib/intent.ts`、`harness-telemetry.ts`、`spec-gate.ts`、`archive-readiness.sh`。

## D1. 意图块从稳定项改动态项，复用既有两条补偿路径

- **结论**：`planInjection` 不再把 `intent` 放进稳定 `PlanItem` 集，改为产出一个 `DynamicItem`：`key = openspec/changes/<c>/intent.md`、`body = renderIntentBlock(doc)`、`reason` 标为意图（与 change 级文件同形态）。稳定集、`splitPlanItems`、`InjectedDocEntry.reason`、`renderStableBlock` 里的 intent 分支一并移除。
- **为什么不用新机制**：动态层已有两条现成保障——① **阶段切换时动态层全量集合重置**（新 change 的命中集合与旧阶段无关），意图块随之补投一次；② **`session_compact` 后重发一次动态层当前有效集合**（一条消息）。把意图放进动态集，G2 要求的「阶段切换 + 压缩后能补」自动成立，不需要另写重发逻辑。
- **落点**：Scenario「规划到归档都看得到用户意图」。
- **取舍**：不保留「稳定层里再放一份瘦身版」的双份方案——双份会让 system prompt 仍有意图字节，等于没解决 G1。

## D2. 记账跟着「实际送达」走，不跟着代码位置走

- **结论**：`intent.read` 只在**动态层实际送达**时记（删掉稳定层快照新建与子会话首投两处调用），payload 仍是 `path` / `goalCount` / `nonGoalCount`，按 `(会话, change 路径)` 去重，保留 30 天，写账失败旁路。去重口径不变：同一会话内重复补投（阶段切换、压缩）不重复记。
- **落点**：Scenario「同一快照内只送新的目标和不做」与 `harness-fact-log` 的既有 `intent.read` 契约（不动 spec，只在实现里换调用点）。
- **取舍**：不因为「补偿投递也算送达」而重复计数——`intent.read` 表达的是「这个会话看见过目标」，不是「发了几次消息」。

## D3. 用字节断言证明 system prompt 真的没变

- **结论**：smoke 增加三条硬断言：① 绑定有意图的 change 时，稳定块字节**不包含** `🎯 用户意图` 与任何目标文字；② 改目标后稳定块字节与改前**完全相等**；③ 动态层收到意图块，且同一会话内不重复投递（除阶段切换/压缩）。
- **落点**：设计层面的验收，对应 `constraint-injection` spec 的稳定层恒定 Scenario（改写后仍要求稳定层字节恒定，且明示不含意图）。
- **取舍**：不靠「人工看 system prompt」验收——那既不可重复也看不见。

## Risks / Trade-offs

- **动态消息比 system prompt 弱**（可能被后续上下文冲淡）→ 靠阶段切换重置与压缩补偿两条既有路径覆盖；如果实测仍丢，下一步才考虑提高投递优先级，而不是回到稳定层。
- **压缩补偿的子线程缺口**：无 `before_agent_start` 的 pi-web 托管子会话本就不做 compact 重发（既有例外，不伪造通道）→ 子线程压缩后可能看不到意图；这与改前一致（改前子会话靠 `deliverChildInitStable` 首投稳定块，改后首投动态块），不构成回归，但要在 smoke 里锁住首投仍在。
- **spec 里的稳定层语义要同步**：若只改实现不改 spec，下一个人会按 spec 把意图加回稳定层。

## Migration Plan

单次提交内完成：先改 spec delta，再改 `constraint-injection.ts`（挪集合 + 改记账调用点），再改 smoke（三条硬断言），最后全量 smoke。无数据迁移、无配置变更、不需要 reload 以外的操作（扩展改动需 `/reload` 或重启 pi-web 生效）。

## Open Questions

无。
