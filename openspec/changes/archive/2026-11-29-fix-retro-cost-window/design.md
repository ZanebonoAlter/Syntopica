# Design：fix-retro-cost-window

<!-- diagrams: none(设计是两段 SQL 的 CTE 重排，上面的 proposal 已有 mermaid 说清增量判据，这里不重复画) -->

## D1 干净增量判据（唯一真相源）

相邻两条 `session.rollup` 快照（同 `session_id`，按 `id` 升序；**序列含一条窗口前基线**）：

```
Δturns = cur.turns − prev.turns
Δsteps = cur.steps − prev.steps
Δcost = cur.cost  − prev.cost
Δtok_in / Δtok_out / Δtok_cache 同理（tokens.input / output / cacheRead）
Δdur = cur.durationSec − prev.durationSec

干净 ⇔ 0 ≤ Δturns ≤ 20 ∧ Δcost ≥ 0 ∧ Δsteps ≥ 0
```

- `Δturns ≤ 20`：`harness-telemetry.ts` 的 `shouldWriteSnapshot` 保证 `turnCount % 20 === 0` 必写；同一进程内相邻快照回合差 ≤ 20。超过 ⇒ 跨进程重读（累计值不可比）。实测近 3 天：Δturns 0 的 1589 对、1–5 的 73 对、6–20 的 7 对、21+ 的 10 对（全部是重读跳变，¥2.5～¥44）。
- 单调：compaction / 分支切换会让累计值回落。
- 干净增量归到 **cur 的 `change` 列**（闭合这条增量的快照 = 这段时间在干什么）。
- 不干净 ⇒ 不归因、不计入任何分布；累计 `rebase_n` 与 `rebase_cost = Σ max(0, Δcost)` 披露。

**序列起点**：对窗口内每条 session_id，取 `events` 里 `ts < since` 的最后一条 rollup 作基线（`ru_base` CTE，直读 `events` 不经 `win`）。无基线且**首条 `turns ≤ 20`** ⇒ 该会话窗口内诞生，第一条快照整个算作一条干净增量（prev 视作全 0）。

**实现期补丁（impl-heavy 发现，主线程拍板）**：无基线但首条 `turns > 20` ⇒ 判重读。原因：pi-web 重启会给会话**换新 session_id**，telemetry 从 jsonl 头重读，新 id 的首条快照就是 (turns=64, ¥44)——不是窗口内诞生的会话，是带着全部历史的老会话。telemetry 首写必在 turn 1（bootstrap），同进程首条不可能 >20 回合，所以用同一个常量 20 判。真实账本：85 个会话 81 个无基线，其中 5 个首条 turns>20 合计 ¥178，剔除后 3 天合计从 ¥204 降到 ¥26。

**按模型增量（review R-3 后改为做）**：`ru_mseq` 把 `ru_seq.models_json` 按 `(session_id, model)` 展开 LAG 出同模型前值；`ru_mdelta` 只对干净增量行算 max(0, Δ)（模型首次出现按从 0 涨）。B' 的 `tm_flat`/`tm_model` 按归因增量 join 逐模型 Δ 求和；「未分模型」= 无 models 的整条 + 逐模型凑不齐 Δcost 的残差（下限 0），Σ按模型 = 任务成本。LIFE 同步。

## D2 STATS_SQL 改动清单（⑦ 段，行号以改前为准）

| CTE | 现状 | 改后 |
| --- | --- | --- |
| `ru_raw` (1277) | `win` 内 rollup | 不变 |
| **`ru_base`**（新） | — | `SELECT session_id, MAX(id) FROM events WHERE kind='session.rollup' AND ts < since AND session_id IN (win 内 session) GROUP BY 1`，再 join 出整行 |
| **`ru_seq`**（新） | — | `ru_raw ∪ ru_base`，`LAG(turns/steps/cost/tokens.*/durationSec/id) OVER (PARTITION BY session_id ORDER BY id)`；`is_base = id NOT IN win` |
| **`ru_delta`**（新） | — | 从 `ru_seq` 算 Δ；`clean = (prev_id IS NULL) OR (0≤Δturns≤20 AND Δcost≥0 AND Δsteps≥0)`；**只保留窗口内的行**（`is_base=0`）；干净行输出 Δ 列 + `chg`（cur.change）；不干净行输出 `rebase_cost = max(0,Δcost)` |
| `ru` (1278) | 每 session 取 MAX(id) | **删**（被 ru_seq/ru_delta 取代） |
| `ru_t` (1279) | 终值投影 | 改为 `SELECT session_id, chg, SUM(Δturns), SUM(Δtok), SUM(Δtok_in), SUM(Δtok_out), SUM(Δtok_cache), SUM(Δcost), SUM(Δdur), parent FROM ru_delta WHERE clean GROUP BY session_id`；`chg` 取该会话**干净增量里 Δcost 最大的那条**的 change（每会话一行，供 sess_dist 与子线程占比） |
| `ru_sum` / `ru_child_sum` (1396) | Σtok 终值 | 不变（源换成新 ru_t，语义自动变增量） |
| `ru_chg` (1398) | `GROUP BY chg` on ru_t | 改为直接对 `ru_delta WHERE clean` 按 `chg` 聚合（一个会话可以给多个 change 贡献） |
| `top_chg` / `q_ctok` / `q_ccost` | 源 ru_chg | 不变 |
| `q_sturns/q_stok/q_scost/q_sdur` (1401-1404) | 源 ru_t | 不变 |
| **`rebase`**（新） | — | `SELECT COUNT(*) n, IFNULL(SUM(rebase_cost),0) cost FROM ru_delta WHERE NOT clean` |
| `ru_px` (1418) B' | 从 `ru` 投影终值 | 改为从 `ru_delta WHERE clean` 投影：`session_id, chg, Δcost, parent, models_json`（models_json 取 cur 快照的，仅作分桶） |
| `ru_attr` (1425) | 三路归因 | 不变逻辑（chg 直归 / parent 归父），但输入是增量行；子会话归父时父的 chg 取父会话**窗口内干净增量里 Δcost 最大**的 change |
| `tc` / `q_tc` | — | 不变 |
| JSON 新键 | — | `sess_dist.tok_in_p50 / tok_cache_p50`、`chg_dist` 同、`rebase.n / rebase.cost`、`m7.rebase_n / m7.rebase_cost / m7.tok_cache_pct` |

**`--change NAME` 过滤（CHANGE_PRED）**：`win` 已过滤；`ru_base` 直读 `events` 需同样套 `CHANGE_PRED`？**不要**——基线是该会话的上一条快照，不管它当时属于哪个 change；否则切 change 的会话在过滤后会丢基线、把第一条快照整个算入。`ru_base` 只按 `session_id IN (SELECT session_id FROM win ...)` 取。

## D3 LIFE_SQL（`--lifecycle` 成本卡，行 709-730）

同样模式，但**无窗口**（`ev` 是该 change 相关的全部事件）：
- `ru_seq` 对该 change 涉及的全部 session_id，序列 = 该 session 全部 rollup（不限 change）
- `ru_delta` 干净增量按 cur.change 归因；`life_ru = ru_delta WHERE clean AND attr = NAME`
- `cost_sum`（n/cost/turns/tc/dur）源换 `life_ru`
- `cost_model`（逐模型）：保留「终值快照 models」口径，输出文案标注「逐模型分布取最新快照（含历史）」
- `cost_nom` 同上

## D4 文案

⑦B 行：`per-session: turns 中位 X | tokens 中位 Y（真输入 A / 输出 B / 缓存读 C）| cost 中位 ¥Z | 时长中位 N min`
新增行：`快照重置          : N 次，跳变 ¥X 未归因（相邻快照 Δturns>20 或累计回落 = 进程重读/compaction）`
B' 行：`每任务成本 = 窗口内干净增量按闭合快照的 change 列归因（含子会话归父）`

SKILL.md ⑦ 段加一行「口径分界：2026-11-29 fix-retro-cost-window 起成本为窗口内干净增量，之前的报告不可比」。

## D5 风险

| 风险 | 缓解 |
| --- | --- |
| Δturns≤20 的上界依赖 telemetry 节流常量 | 常量在 `lib/session-rollup.ts:242` 硬编码 20；retro 侧也硬编码并在注释互指；smoke 断言 20 过、21 不过 |
| 无基线会话第一条整个算入 → 带入窗口前历史 | **实现期发现 resume 会换 id，没有基线**：首条 turns>20 判重读（已做）；turns 2–20 的双计上限实测 ¥0.95，有界接受（review R-5）。final 回填行：有同 id 前驱走增量、是首条受 turns≤20 约束，既有规则覆盖 |
| `--change` 过滤把别 change 的快照滤掉 → 序列断在切换处串账 | **review R-1 抓到**：序列改直读 events 不套过滤，只对窗口内行产增量（已做，smoke R9） |
| 旧 smoke G2/G7/S1 断言 | 它们的 fixture 全在窗口内且干净，增量 = 终值，断言不变；需跑一遍确认 |
| B' 的 P50 因口径变化而下降 | 预期行为，proposal 已说 |

## D6 验收

- `harness-retro.smoke.sh` 全过（含新 case R1-R6）
- 真实账本 `--days 3`：每任务成本合计 ≈ 差分脚本的 ¥35（±20%），不再是 ¥355
- 快照重置披露行出现且 N>0（真实账本有 38 次重读）
