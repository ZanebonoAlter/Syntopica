# harness-retro 成本口径：窗口内干净增量，不信快照终值

<!-- ui-impact: none -->
<!-- diagrams: none(只改一段 SQL 的聚合方式和报告文案，没有流程、状态或数据结构变化) -->
<!-- constraint-domains: harness -->

## 起因

体检近 3 天会话时，`harness-retro --days 3` 报「`slim-harness-ledger` 花了 ¥225、`add-desktop-sidecar-bootstrap` 花了 ¥95、一个会话 9.3M tokens」。

这三个数都是假的。回原始账本核对：

| 报告说 | 实际 | 为什么假 |
| --- | --- | --- |
| 一个 change 花 ¥225 | 整个 3 天窗口真实消耗约 **¥35** | 报告把每个会话的**累计成本**（从会话诞生算起，可能两周前）算进了 3 天窗口，而且全部记到该会话**最后一条快照**时活跃的那个 change 名下 |
| 单会话 9.3M tokens | 真输入 0.9M，其余 8.4M 是**缓存读** | `tokens.total` 把缓存读和真输入加在一起，缓存读单价约 1/10 |
| 单会话 ¥44 | 那是 gpt-6.2-sol 在 11-13～11-24 花的 ¥37，被一个 11-27 的快照「重读」进来了 | pi 进程重启后 telemetry 从文件头重读累计值，把窗口前的历史一起带进来 |

## 根因：三个口径问题

**① 累计 ≠ 窗口内。** `session.rollup.cost` 是会话诞生以来的累计值。`--days N` 报告取「每会话最新一条快照」，把这个累计值整个算进窗口。开了两周的会话，两周的钱都算进今天。

**② `change` 列是「写这条时谁活跃」，不是「这个会话属于谁」。** 一个主会话一天里换了 8 个 change 名字——它一天干了 8 件事，这是对的。但报告把它的**全部**累计成本记到最后那个名字下，前 7 件等于白干。

**③ 快照之间的累计值不可比。** telemetry 在进程重启时从文件头重读（注释写明「重读只浪费一次 IO 不影响正确性」——这个假设错了）。重读会把窗口前的旧模型花费带进来（gpt-6.2-sol 的 ¥37 就是这么冒出来的），compaction 会把历史丢掉（累计值下降）。两种情况都让相邻两条快照的差值变得没意义。

## 改成什么

**一句话**：不信任何一条快照的绝对值，只信相邻两条快照之间**干净的增量**。

```mermaid
flowchart LR
    S1["快照 t-1<br/>cost=0.78 turns=391"] -->|"Δturns=44 > 20"| X["❌ 不可信<br/>进程重读，跳变 ¥42<br/>记入「快照重置」披露"]
    S1 -->|"Δturns=3 ≤ 20<br/>Δcost≥0"| OK["✅ 干净增量<br/>记到 t 时刻活跃的 change"]
    S2["快照 t-2<br/>cost=2.5"] -->|"cost 下降"| X

    style OK fill:#d4edda
    style X fill:#f8d7da
```

**干净增量的判据**（design D1）：相邻两条快照（同 session_id，按 id 序）满足 `0 ≤ Δturns ≤ 20` 且 `Δcost ≥ 0` 且 `Δsteps ≥ 0`。

- `Δturns ≤ 20`：telemetry 节流保证每 20 回合必写一条快照，同一进程内相邻快照的回合差不可能超过 20；超过就是跨进程重读
- 单调：累计值下降 = 历史被丢

**窗口内消耗** = Σ 干净增量，其中序列的第一项是「窗口前最后一条快照 → 窗口内第一条」；会话在窗口内才诞生的（无窗口前快照），第一条快照整个算入。

**按 change 归因** = 每个干净增量记到**闭合这条增量**的快照的 `change` 列（t 时刻活跃的那个）。子会话 change 为空时沿用既有的「归父」规则。

**不可信的增量不丢，单列披露**：次数 + 跳变金额（「快照重置 N 次，跳变 ¥X，未归因」）。

**tokens 拆开**：真输入 / 输出 / 缓存读分列，`total` 保留但不再是唯一口径。

## 哪些数字会变

| 指标 | 改前 | 改后 |
| --- | --- | --- |
| ⑦B 每 session / 每 change 的 turns·tokens·cost·duration | 累计终值 | 窗口内干净增量之和 |
| ⑦B 子线程 token 占比 | 终值 total | 干净增量 total（分子分母同口径） |
| ⑦B' 每任务成本（已归档 change） | 终值 cost 按 change 列 | 干净增量按闭合快照的 change 列 |
| `--lifecycle` 成本卡 | 每 (session, change) 取终值 | 干净增量按 change |
| 新增 | — | 「快照重置」披露行；tokens 三分 |

**不变**：覆盖率口径（有 rollup 的 session 占比）、注入负载、催修时距、波次、巡检——这些不吃 cost。

## 不做什么

- **不改 telemetry 的累计方式**。它是「全会话累计」口径，体检卡 `--lifecycle` 要用；改它牵动 `session-rollup` 的 81 条 smoke。retro 侧用增量法已经能自洽。
- **不做「按模型增量」**。`models` 是逐模型终值 map，做增量要 json_each 展开再 LAG，B' 的模型分桶本次保留「终值快照的 models 分布」并在文案标注「含窗口前历史」。

## Impact

- `scripts/harness/harness-retro.sh`：STATS_SQL 的 ⑦ 段 CTE（ru 系列）+ LIFE_SQL 的成本卡 CTE + Python 渲染
- `scripts/harness/harness-retro.smoke.sh`：新增 case（重置判据 / 窗口前基线 / 按 change 增量归因 / tokens 三分）
- `openspec/specs/harness-retro-loop/spec.md`：效能看板指标 B/B' 与生命周期成本卡的口径改写
- `.agents/skills/harness-retro/SKILL.md`：⑦ 段读法更新

## 部署后影响

- 用户可见：体检报告里成本数字普遍变小（去掉了窗口前历史与重读跳变），多一行「快照重置 N 次，跳变 ¥X」
- 需要操作：无
- 旧数据：不改账本；旧报告不可比（口径变了），SKILL.md 标注本次为口径分界
