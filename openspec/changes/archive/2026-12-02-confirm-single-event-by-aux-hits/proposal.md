<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- diagrams: none(改动是确认派生的单条件分支，无跨模块数据流或状态机变化；Go/SQL 两份实现的逐条件等价已用伪代码写进 design「核心逻辑（伪代码）」节) -->
<!-- intent: pinned -->
<!-- constraint-domains: semantic-board, daily-report -->

## Why

「文章级确认」现在要求满足三者之一：≥2 个独立挂载、event+keyword 同指、任一标签走多锚点规则（`composite_hit` / `direct_hit` / `hit_rate`）。单 event 标签以 `max_sim` / `weighted` 挂载、辅助词命中 2 个的形态一律判 tentative——哪怕该 event 标签有 4~5 个辅助词、命中的是 2 个不同词。12-01 中东版块里「伊朗拟反制美国封锁」（`max_sim` 1.00，4 个辅助词中 2 个）就这样被折进「待确认」，重生成日报后整块消失。

这条口径在 spec 里本来就有（旧场景「单 event 标签辅助词命中 2 个 → confirmed」），R-5 复核时从代码里删掉了但没删场景，于是 spec 与代码互相矛盾；同期另一条旧场景（「单 keyword 标签无论 `direct_hit` 都 tentative」）也和条件 ② 冲突。用户看到的现象是：明显在版块内的事件稿被折进待确认，而反重力那种跑错版块的单点挂载同样待确认——两类完全不同的证据被同一个开关处理。

为什么现在做：日报已按 confirmed 排除 tentative，这一类（全站近 5 天每天 20~30 对）正在让报告持续变薄；把「event 辅助词命中 ≥2」补回确认口径，能精准捞回这类稿子，同时靠 `aux_hits=1` 继续挡住反重力的单点巧合。

## What Changes

- 确认口径增加第 4 条：文章在本版块有 event 标签以 `max_sim` / `weighted` 挂载且 `aux_hits ≥ 2` → confirmed。仅限 event；单 keyword 挂载（含 `max_sim` 且 `aux_hits=2`）仍 tentative。
- Go 纯函数 `DeriveConfirmed` 与 SQL 派生 `ConfirmedPairsSubquery` 同步实现，保持逐条件等价（`direction_mismatch=true` 不计、person 类别不计）。
- 修正 `tag-matching` spec 两条与代码矛盾的旧场景，把新条件写进正文。
- 不动任何挂载打分/阈值/方向校验，不动 lane 召回通道；无迁移、无状态列（查询时派生）。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `tag-matching`: 文章级确认状态派生增加「event 标签辅助词命中 ≥2」条件，并修正两条旧场景。

## Impact

- 代码：`backend-go/internal/tagmanagement/service/board/archive.go`（`DeriveConfirmed` / `confirmedPairsSubquery`）。消费方无需改动——归档列表、弱证据过滤、日报 board 通道（`article_count` / 文章 ID 集 / LLM 上下文）、缺口判定都经这两个实现派生。
- 测试：`archive_test.go` 纯函数用例；SQL 派生沿用既有 handler / service 用例。
- 数据：全量可见 (article, board) 对 5081，confirmed 2490→2730（+240，+9.6%），tentative 2591→2351（-9.3%）；每天全站约 20~30 对翻正。近 5 天单 event 且 `aux_hits≥2` 的 117 对全部是 4 个以上辅助词的标签（不存在 N=2 的结构性证据）。
- 历史日报不回溯：只影响之后重新生成；归档视图的待确认计数实时变化。
- 文档：`docs/reference/flow/semantic-board.md`、`docs/reference/flow/daily-report.md`、`docs/reference/api/semantic-boards.md`；主 spec 在归档时同步。
