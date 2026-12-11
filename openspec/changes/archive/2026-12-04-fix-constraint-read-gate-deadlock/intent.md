<!-- intent: pinned -->
<!-- pinned 2026-12-04T09:45Z（本会话机器摘抄；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# fix-constraint-read-gate-deadlock · 用户意图

## 原话

- U1 「在上一个会话中发现了一个记账的harness bug，你帮我调查下」（2026-12-04T09:31Z）
- U2 「A+B+D 一次收掉（推荐）」（2026-12-04T09:43Z）
- U3 「给活跃 change 预先补读（推荐）」（2026-12-04T09:43Z）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 归档门禁第七项卡住后，按提示重读一次就能转绿，不必开新会话、不必手工删事实库 | 造一个「文档在实现期窗之前读过」的 change 跑归档就绪自查，按提示重读后立刻全绿 | U1 U2 |
| G2 | 门禁提示能直接看出「为什么算未读」，并写清下一步该做什么 | 看未读域那几行，是否带窗口时间、既有记账行时间戳与补救动作 | U1 U2 |
| G3 | 活跃 change 不再埋着同一个坑 | 翻 embedded-postgres-runtime 的待办，看它有没有一条「实现期读 scheduler.md」的明确条目 | U3 |

## 不做

- N1 不改「约束文档必须在实现期内被读过」这条口径本身——只改「实现期窗起点在缺 implement 标记时怎么算」与「补救动作能不能生效」（U2）。
- N2 不动事实库既有事件（不 UPDATE、不 DELETE），补记只能追加新行（U2）。
- N3 不在本 change 里顺手修次生缺陷（spec-gate 的 LRU 自淘汰、quality-gate 锁 TTL、active-change 的 mtime 绑定、事实库 TTL 用墙钟）——那些单开 change（U2）。
- N4 不改其它门禁（review-trace / ui-verification-trace / diagrams-trace）的口径（U2）。

## 来源

上一个会话（session `01a23bd1-358d-7701-923e-ad6f1dd4ff14`）归档 `unify-outbound-egress-policy` 时的现场记录；本会话对事实库 `.pi/harness/events.db`、journal 与 `uptime` 的复核结论落盘在 `docs/research/harness-bug/explore-findings.md`。
