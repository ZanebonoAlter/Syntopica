# 单 event 挂载按辅助词命中数确认为已确认

## Context

### 现行链路（改前）

1. **标签与辅助标签**：文章打标产生 event / keyword 标签；每个标签挂一组辅助标签（`topic_tag_semantic_labels` → `semantic_labels.label_type='auxiliary'`），版块侧有 composition（`board_composition`）。
2. **挂载**（`evaluateSemanticBoardMatches`，五级优先）：`composite_hit`（组合交集，score 1.0，免方向校验）→ `direct_hit`（辅助标签同 ID 交集 ≥2 且占比 ≥0.5，score 0.7）→ `hit_rate`（调整命中率 >0.5）→ `max_sim`（最高相似度 ≥0.8 且命中数 ≥2 且命中率 ≥0.3）→ `weighted`（0.6×maxSim + 0.4×hitRate ≥ 0.6）。落库 `topic_tag_board_labels`：`score` / `match_reason` / `direction_mismatch` / `aux_hits`。`aux_hits` = 标签辅助词与版块辅助词余弦 ≥0.8 的个数；`composite_hit` 恒 0。
3. **文章可见对**：`article_topic_tags ⋈ topic_tag_board_labels`，排除 `direction_mismatch=true`。
4. **确认派生**（`archive.go:DeriveConfirmed` + `ConfirmedPairsSubquery`）：满足任一即 confirmed——① event+keyword 同指；② 任一标签以 `composite_hit` / `direct_hit` / `hit_rate` 挂载；③ 独立标签数 ≥2。其余 tentative。
5. **消费面**：归档默认折叠 tentative；日报 board 通道只收 confirmed（三处：`article_count`、文章 ID 集、LLM 上下文）；缺口判定同口径；lane 召回通道不读 `topic_tag_board_labels`，口径不变；转正靠重打标 + 重跑匹配，无状态列。

### 问题

单 event 挂载 + `max_sim`/`weighted` + `aux_hits ≥ 2` 在现行代码里是 tentative。实测 12-01 中东版块 11 篇待确认里，3 篇属于这一类（「伊朗拟反制美国封锁」`max_sim` 1.00 / 4 个辅助词中 2 个、「伊朗警告若特朗普重启战争…」0.85 / 5 个中 2 个、「受伊朗战事影响玩具通胀」1.00 / 4 个中 2 个）。它们的 event 标签是文章自身标题抽出来的，辅助词中 2 个不同词各自命中版块——这已经是两份独立证据，而不是单点巧合。

同时 spec/flow 与实现存在漂移：
- 主 spec 与归档 delta 仍留着旧场景「单 event 标签辅助词命中 2 个 → confirmed」，代码不实现；
- 仍留着「单 keyword 标签进 tentative（无论 `max_sim` 还是 `direct_hit`）」，与条件 ②「不限类别」冲突。

### 决策

**D1：新增确认条件 ④——event 标签以 `max_sim` / `weighted` 挂载且 `aux_hits ≥ 2` → confirmed。**

- 只限 event：keyword 标签可能只有 2 个辅助词且是同义词（R-5 的目标案例 189386「AI 生成」的 `AI生成` / `AI 生成代码`），`aux_hits=2` 是 max_sim 的挂载前提而非互证。event 标签的辅助词来自事件标题的不同实体/动作词，实测全库单 event 挂载的标签辅助词**全部 ≥4 个**（241 对翻正样本无 N=2 形态），2 个命中是真正的部分互证。
- 包含 weighted：`weighted` 与 `max_sim` 同属单点规则，`aux_hits` 已按余弦命中数记录；weighted + `aux_hits≥2` 的样本（近 5 天 18 对，主要是中国国内新闻的 A股/国常会稿）抽查都在版块内。若只放开 `max_sim`，会漏掉这类。
- `aux_hits=1` 的 `weighted` 不放开（反重力文章就是 `weighted` 0.66 / `aux_hits=1`）。
- `direction_mismatch=true`、person 类别、`composite_hit`（`aux_hits` 恒 0）都不受影响。

**D2：Go 与 SQL 两份实现同步，不新增第三份判据。**

`DeriveConfirmed`（内存中的 `[]MountLink`）与 `confirmedPairsSubquery`（列表/日报/GAP 的 JOIN 子查询）是同一口径的两份实现；新增条件在两边同构，且保持现有 `direction_mismatch` 过滤与 `tt.status='active'` 过滤。

**D3：不加迁移、不改写历史。**

确认状态是查询时派生，无状态列；本次只改派生逻辑。历史日报内容不变（除非用户重新生成），归档视图的 tentative 计数立即变化。

**D4：spec 与 flow 同批修正。**

把旧场景「单 keyword 无论 `direct_hit` 都 tentative」改成「单 keyword 且非多锚点规则 → tentative」；把「单标签以 weighted 挂载 → 无论 aux_hits 都 tentative」改成「单 event weighted 且 `aux_hits=1` → tentative」；「单 event 标签辅助词命中 2 个」保留并明确限定 `max_sim` / `weighted`。flow 的条件表、红线 40、API 文档的 `aux_hits` 说明同步。

## 核心逻辑（伪代码）

```text
DeriveConfirmed(links):
  if len(links) >= 2: return true
  hasEvent = hasKeyword = false
  for link in links:
    if link.match_reason in {composite_hit, direct_hit, hit_rate}: return true
    if link.category == event and link.match_reason in {max_sim, weighted} and link.aux_hits >= 2:
      return true
    if link.category == event: hasEvent = true
    if link.category == keyword: hasKeyword = true
  return hasEvent and hasKeyword

confirmedPairsSubquery(boardFilter, includeDirectionMismatch):
  direction = "AND NOT COALESCE(tbl.direction_mismatch,false)"   // include=true 时去掉
  return """
    SELECT tbl.semantic_board_id, att.article_id,
      (COUNT(DISTINCT tbl.topic_tag_id) >= 2
       OR (COUNT(DISTINCT CASE WHEN tt.category='event' THEN tbl.topic_tag_id END) > 0
           AND COUNT(DISTINCT CASE WHEN tt.category='keyword' THEN tbl.topic_tag_id END) > 0)
       OR COUNT(CASE WHEN COALESCE(tbl.match_reason,'') IN ('composite_hit','direct_hit','hit_rate') THEN 1 END) > 0
       OR COUNT(DISTINCT CASE WHEN tt.category='event'
              AND tbl.match_reason IN ('max_sim','weighted')
              AND tbl.aux_hits >= 2 THEN tbl.topic_tag_id END) > 0) AS confirmed
    FROM article_topic_tags att
    JOIN topic_tags tt ON tt.id = att.topic_tag_id AND tt.status = 'active'
    JOIN topic_tag_board_labels tbl ON tbl.topic_tag_id = tt.id
    WHERE 1=1 {direction}
    GROUP BY tbl.semantic_board_id, att.article_id
  """
```

## 影响（实测，当前库）

- 全量可见对 5081：confirmed 2490→2730（+240，+9.6%），tentative 2591→2351（-240）。
- 每日翻正：11-27 +29、11-28 +9、11-29 +21、11-30 +26、12-01 +32、12-02 +19（约 20~30/天）。
- 分版块近 30 天 tentative 减少：全球科技 304→264、开发者工具 471→432、生成式 AI 522→490、中国国内 277→242、美国新闻 216→194、中东 92→86。
- 12-01 具体：中东 17→20 篇 confirmed（tentative 11→8）、美国新闻 9→13（27→23）、全球科技 27→35、开发者工具 87→90。
- 日报候选标签：12-01 中东 17→20 个 event 标签（3 个 `max_sim` 标签重新入列，均为质量位）。
- 缺口判定：近 30 天 11 个「板块-日」从零候选变为有候选；重建窗口 7 天内只有 2 个格子（11-26 刚果疫情、11-29 日本新闻），且补填只补空不覆盖。
- 归档「弱证据」：`max_sim` 翻正的文章仍是弱证据（弱证据 = 无强匹配 ∪ tentative，`max_sim` 属无强匹配），`weighted` 翻正的会离开弱证据集合。

## 边界与风险

- **报告变长**：每天全站约 20~30 对多进候选；单版块单日通常 +2~8 篇，LLM 上下文略增。抽查 16 条翻正样本都在版块内（美银/瑞穗/英伟达/A股/开源工具/游戏/台湾新闻等）。
- **单点误挂仍有漏网**：规则只解决「2 个辅助词命中」这一类；`weighted` + `aux_hits=1` 的擦线稿（以色列联合政府、加沙稳定部队等）仍是 tentative，需要另一次口径讨论，本 change 不处理。
- **归档「已确认 + 弱证据」并存**：`max_sim` 翻正后会同时显示已确认与弱证据标记；这是 D6 并集的既有语义，不是新 bug。
- **Go/SQL 漂移**：两份实现必须同构；任何一侧漏掉 `direction_mismatch` / `person` 过滤都会让列表与日报口径分叉。由测试与 review 兜底。
- **辅助词数量假设**：规则依赖「event 标签辅助词 ≥3 个」这一现状；若未来打标产出 2 个辅助词的 event 标签，`aux_hits=2` 会退化为结构性证据。design 记录该前提，后续打标规则变更时需回看。

## 验证策略

- 纯函数：`TestDeriveConfirmed` 覆盖 event/ keyword × max_sim/weighted × aux_hits 1/2/3 的组合，断言 `keyword+max_sim+aux=2` 仍 false、`event+max_sim+aux=2` true、`event+weighted+aux=2` true、`event+weighted+aux=1` false。
- SQL 口径：用既有 testcontainer / sqlite 夹具比较 Go 与 SQL 在同一组挂载下的结果一致（至少覆盖新增分支与 `direction_mismatch` 排除）。
- 数据核对（只读）：`SELECT` 复算 12-01 中东/美国新闻的 tentative 数变化（11→8、27→23），并确认反重力文章仍为 tentative。
- 生成链路不在本 change 自动重跑；如需验证日报，由用户显式重新生成。

## 待确认（Open Questions）

无。口径与阈值（event、`max_sim`/`weighted`、`aux_hits≥2`）已与用户对齐。
