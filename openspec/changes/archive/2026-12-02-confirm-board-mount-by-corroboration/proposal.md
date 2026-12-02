<!-- complexity: complex -->
<!-- ui-impact: minor -->
<!-- constraint-domains: semantic-board, daily-report -->
<!-- diagrams: none(改动是单表加列 + 查询时派生 + 一处前端折叠，无跨模块数据流变化；核心口径以 proposal 三条件表 + design D1–D6 文字说明为准，已在对话中用 mermaid flowchart 贴出) -->

## Why

版块归属现在是**标签级**判定：`MatchTopicTag(tag)` 决定「这个标签属于哪些版块」，文章进版块等价于「它有任何一个标签属于这个版块」，文章层从头到尾没有判断。于是任何**单点巧合**都能把文章带进版块：

- 2026-12-01 article 189386《男车主被陌生异性搭讪敲诈？西安网警通报》进了「生成式 AI 与大模型厂商」「开发者工具与开源生态」「影视作品」三个版块。前两个靠 keyword 标签「AI 生成」（正文只在案例二提到一句"利用 AI 生成的图"）；第三个靠 event 标签的辅助词「短视频平台」× 版块辅助词「AI 视频制作」cos=0.876，weighted 0.600 压线。
- 存量盘点（2026-12-01 快照，4848 个文章×版块可见对）：有强匹配规则（direct_hit/hit_rate/composite_hit）的仅 17%；**单 event 标签且辅助词只命中 1 个的 1524 对（31%）**抽看基本全是"事件主体 × 宽版块只共享一个实体词"（«英伟达逼近死亡交叉»→AI 版块、«美联储发布金融稳定报告»→美国新闻），**单 keyword 标签 979 对（20%）**同理。两者合计占全库一半，四个宽版块（AI 与大模型 / 游戏 / 开发者工具 / 科技巨头）吸收了 96%。
- 分数切不开：误挂与真命中在同一分数带里混排，调阈值只能拟合单个样本且会陪葬真命中（GTA6→游戏 0.918、Claude→AI 1.0 都是单 keyword）。
- 模型侧没有可用的置信度：`article_topic_tags.score` 是硬编码 0.7；抽取 schema 从未要求置信度；本地 Qwen3.5-4B 对同一 prompt 重跑，两跑标签集完全一致的只有 ~23%——"让模型再判一次"在本机模型上不可靠，人工维护词表又被用户否决。

## What Changes

- **匹配结果新增文章级确认状态**：每个 (article, board) 对派生 `confirmed | tentative`。判据全部来自既有字段，不引入模型、不维护词表、不改阈值：
  - event 标签与 keyword 标签同时指向该版块 → confirmed
  - 任一标签以**多锚点规则**挂载（`composite_hit` / `direct_hit` / `hit_rate`，三者的触发条件本身就要求 ≥2 个辅助词在版块内）→ confirmed，不限类别；`max_sim` / `weighted` 是单点规则，`aux_hits` 数值不单独作确认依据
  - 独立标签数 ≥ 2 → confirmed
  - 其余 → tentative
  - direct_hit / composite_hit **不豁免**——它们只证明标签与版块有关，不证明文章属于版块
- **hits 持久化**：`topic_tag_board_labels` 新增 `aux_hits` 列，匹配时写入 `scoreSemanticBoardSimilarity` 已算出的 hits；确认状态由 (aux_hits, 标签类别, 同对标签数) 在查询时派生，**不新增状态列**（避免第二份真相）。
- **列表默认折叠 tentative**：`GET /api/semantic-boards/:id/articles` 默认只返回 confirmed 对，新增 `tentative=include` 参数展开；响应新增 `tentative_count`。
- **归档视图保留可见**：归档页（`BoardArchiveView.vue`）tentative 文章**照常显示**（默认折叠在日分组内，可展开），行状态标记「待确认」；沿用 `report_status=weak` 过滤口径扩展。
- **日报排除 tentative**：`collectBoardTags` 的 board 通道只收 confirmed 对的 event 标签（lane 召回通道不变——它本来就不走 `topic_tag_board_labels`）。
- **自动转正**：文章重打标后重跑匹配，`aux_hits` / 标签组合变化即自然改变派生结果，无需显式状态机。
- **回填**：一次性迁移脚本为存量 `topic_tag_board_labels` 回填 `aux_hits`（重跑 `scoreSemanticBoardSimilarity` 的 hits 部分，纯读向量，不调模型）。

### Out of Scope

- 匹配算法本身（五级优先、阈值、方向校验）不动
- 抽取提示词与模型不动
- 人工词表 / 模型二次裁决
- tentative 文章的删除或永久降级——只是默认视图折叠

### 依赖

- 无前置 change。`topic_tag_board_labels` 加列走既有迁移机制。

### Impact

- 后端：`tagmanagement/service/board/semantic_board_matching.go`（写 aux_hits）、`archive.go`（ApplyWeakEvidenceFilter 口径扩展）、`handler/board_match_handler.go`（tentative 过滤 + 计数）、`topicgraph/service/daily_report_orchestrator.go:collectBoardTags`（排除 tentative）、迁移脚本
- 前端：`features/tags/composables/useBoardArchive.ts`、`BoardArchiveView.vue`（待确认标记 + 折叠组）、版块文章列表页（tentative 折叠入口）
- 文档：`flow/semantic-board.md` 二、版块匹配节；`flow/daily-report.md` Step1 口径；spec `tag-matching` / `board-api` / `board-diagnostics`
- 用户可见行为变化：约半数版块文章从默认列表消失（可展开）；日报当日生成的 tag 集合会变少
