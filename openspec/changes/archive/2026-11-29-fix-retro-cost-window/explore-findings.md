
## retro 成本口径 D1 未覆盖边界：进程重启换 session_id，首条快照即带全历史

`scripts/harness/harness-retro.sh` 已按 fix-retro-cost-window D1/D2/D3 改为相邻快照干净增量（ru_base→ru_seq→ru_delta；Δturns 上界 20 ↔ `.pi/extensions/lib/session-rollup.ts` shouldWriteSnapshot 的 turn%20 必写）。

**D1 未覆盖的边界（真实账本 --days 3）**：D5 假设「resume 通常同 id 有基线」，但 pi 进程重启会生成**新 session_id**，telemetry 从会话 jsonl 文件头重读，新 session 的**首条快照**就已经是 (turns=64, cost=¥44.07)。D1 规则「prev 不存在 ⇒ 窗口内诞生 ⇒ 首条整个算作干净增量」把这段重读历史整笔计入。真实账本 3 天窗口：85 个有 rollup 的 session，仅 4 个有窗口前基线；81 个「无基线」会话首条快照合计 ¥182.79，其中 **5 个首条 turns>20 的会话合计 ¥178.34**（主会话 01a1e25d 停在 turns=64/¥44.07 反复重写，每次重启派生的 01a21e0f / 01a21e42 / 01a21e61 / 01a21fed 首条都带同一笔历史）。全账本口径：首条快照 turns>20 的 session 共 64 个（累计 ¥1469）。

结果：Σ top_changes cost = ¥204.40（验收要求 ¥20–45）；扣除这 5 个可疑首条后 ¥26.06，落在区间内。rebase.n=76（10 对 Δturns>20 + 回落）、rebase.cost=¥192.26。

已做的披露（不改判据）：`effectiveness.rebase.nobase_sessions`（无基线会话数）、`rebase.nobase_suspect_n / nobase_suspect_cost`（首条 turns>20 的个数与金额，仅披露）；⑦B「快照重置」行尾追加 ⚠ 提示。

**候选判据扩展（需主线程拍板，未实施）**：首条快照 `turns > 20` 时按「跨进程重读」处理（不计干净、入 rebase）——同常量、同理由（telemetry turn%20 必写 ⇒ 同进程内不可能首条就 >20 回合）；实现点在 `ru_delta.clean` 的 CASE：`prev_id IS NULL` 改为 `prev_id IS NULL AND turns <= 20`（STATS_SQL 与 LIFE_SQL 各一处）+ 加一条 smoke。副作用：telemetry 中途挂载的会话（首条就 >20 回合）会被判重置——账本里 `session.start` reason 均为 startup、未见此形态。

**引用**：scripts/harness/harness-retro.sh:STATS_SQL ru_base/ru_seq/ru_delta/rebase_nobase、scripts/harness/harness-retro.sh:LIFE_SQL ru_seq/ru_delta/life_ru/life_last、scripts/harness/harness-retro.sh:ru_attr_last/tm_flat（models 累计 map 只取每会话最新干净快照，不按增量行求和）、.pi/extensions/lib/session-rollup.ts:shouldWriteSnapshot、scripts/harness/harness-retro.smoke.sh:R1–R7

<!-- pinned 2026-11-29T12:05:21Z -->
