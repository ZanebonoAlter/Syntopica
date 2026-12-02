# Design

## D1 确认状态在查询时派生，不落状态列

- **落点**：`backend-go/internal/tagmanagement/service/board/archive.go:ApplyWeakEvidenceFilter`（扩展）+ `handler/board_match_handler.go`（分组计数）；日报侧 `topicgraph/service/daily_report_orchestrator.go:collectBoardTags`
- **取舍**：不新增 `topic_tag_board_labels.confirm_status` 列。原因：confirmed 是 (aux_hits, 标签类别, 同对标签数) 的纯函数，落列就是第二份真相——文章重打标后必须同步刷所有相关行，而匹配现在按 tag 粒度跑，没有"文章级重算"入口。查询时派生让"重打标后自然转正"零成本。代价是列表查询多一层子查询聚合，4848 对的量级可忽略。

## D2 aux_hits 落列而不是重算

- **落点**：`semantic_board_matching.go:evaluateSemanticBoardMatches` → `replaceTopicTagBoardLabels`；迁移脚本新增列
- **取舍**：hits 在 `scoreSemanticBoardSimilarity` 已经算出来，但没持久化。查询时重算需要把 tag-aux × board-aux 向量对拉出来算余弦（每对 94×N 次向量运算），列表查询扛不住。落列后派生只读整数。回填脚本一次性重算存量 4511 行，树莓派上秒级。

## D3 多锚点规则整体参与确认，不按类别限定

- **落点**：specs delta「文章级确认状态派生」条件 2
- **取舍**：条件 2 的分界线是「挂载规则本身是否要求 ≥2 个辅助词在版块内」：`composite_hit`（组合交集）/ `direct_hit`（与 composition 同记录 ≥2 且占比 ≥0.5）/ `hit_rate`（调整命中率 >0.5）满足，`max_sim`（N=2 时两个全中即挂）/ `weighted`（加权拼分）不满足。实测单标签对里前三者 445 对、后两者 2852 对，分界干净。**不按 event/keyword 限定**：keyword 标签经 L1/L2 去重可累积多个辅助词（「人工智能」走 hit_rate 的 122 对是真命中）。**不以 aux_hits 数值判定**：「AI 生成」max_sim aux_hits=2 是 2 个辅助词全中，与 hit_rate 分母 3–5 中 2 个过线不是一回事。本决策替代了初版「direct_hit 不豁免」——那条的本意是防单 keyword 直接撞，但 direct_hit 的触发条件已经要求 ≥2 个辅助词精确命中，比 hit_rate 还强，豁免它没有道理。

## D4 日报排除放在 Step1 board 通道，不碰 lane 召回

- **落点**：`daily_report_orchestrator.go:collectBoardTags` 的 boardTagsQuery 追加 confirmed 子查询条件
- **取舍**：lane 召回通道（`laneRecalled`）本来就不走 `topic_tag_board_labels`，它有自己的 14 天窗口 + 向量距离口径（`ListAnchorableTopicsByBoard`），不受本次影响。只在 board 通道加条件，改动面最小。混合文章集（部分 confirmed）按 confirmed 对计 article_count——这是口径变化，用户可见日报 tag 集合变少。

## D5 归档视图折叠不隐藏，列表 API 默认过滤

- **落点**：`board_match_handler.go`（`tentative` 参数）+ `front/app/features/tags/composables/useBoardArchive.ts`（`tentativeRows` 派生）+ `BoardArchiveView.vue`（`<details>` 渲染）
- **取舍**：API 层默认过滤让"默认视图干净"成为服务端契约，不依赖每个消费方自觉；归档视图是唯一消费方，它传 `tentative=include` 拿全量后在前端折叠——折叠是纯展示决定，放前端。不新造折叠组件，用 `<details>`。

## D6 「弱证据」口径扩展而非新增并列概念

- **落点**：`archive.go:IsWeakEvidence` → 改为接收 (match_reason, tentative)；`ApplyWeakEvidenceFilter` 同步
- **取舍**：归档页已有「弱证据」过滤器、计数、行标记三处。tentative 与 max_sim 高度重叠但不等价（max_sim 可 confirmed，tentative 可 weighted）。把 weak 定义为并集，复用全部既有 UI 位，零新文案；`待确认` 只用在折叠组标题与行标记，与「弱证据」并存不互斥。

## 风险与边界

- **版块列表变空**：四个宽版块 tentative 占比高。折叠后头部有 `tentative_count`，用户可展开——不是删除。
- **日报变薄**：当日生成 tag 集合变少是预期行为；backfill 补档与当天生成同口径，不会出现"补的档和当天的档不一样"。
- **回填脚本**：只写 `aux_hits`，不碰 score / match_reason / direction_mismatch；幂等（重跑结果相同）；可在事务内 ROLLBACK 验证。
- **direction_mismatch=true 行**：既有口径已排除在可见对之外，派生时同样不计。
