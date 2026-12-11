# 数据库文档全局约定（`tables/_conventions.md`）

> 适用于 `tables/` 下全部域文档与 `_index.md`。本文件是全局事实唯一权威；域文档只写域内事实。

## 阅读约定（全局事实）

1. **表名**：GORM 未自定义 `NamingStrategy`，默认蛇形 + 复数；非默认表名由 struct 的 `TableName()` 显式指定。本文档每张表的真实表名以迁移 SQL 与 struct 为准。
2. **外键（FK）几乎不存在于 DB 层**：`gorm.Config` 设了 `DisableForeignKeyConstraintWhenMigrating: true`，且迁移 `20260601_0001` 主动 drop 了历史上全部 `fk_*`。完整清单见下方「DB 级外键（全库共 13 条）」。本文档中凡是写「关联 / FK」的地方，除特别注明外均为 GORM 逻辑关联，**不**对应 DB 级外键约束。
3. **向量列不承载维度（维度是运行时属性）**：所有向量列的类型声明都是**无维度限定**的 `vector`（`format_type` = `vector`，`atttypmod` = -1）——维度由 embedding 模型的实际输出决定，逐行随值存于 `dimension` 字段；配置表不持有任何维度键（迁移 `20260614_0001` 已删除 `embedding_config.embedding_dimension`）。**写库前必须校验「向量实际维度 == 随值留存的 dimension 字段」**，不一致则拒绝写入并记错误日志（列级约束消失后，这是唯一的维度防线）。索引规则：float32 HNSW 仅当维度 ≤ 2000 **且列带维度限定**时创建（裸 `vector` 列建不了——pgvector 报 `column does not have dimensions`）；`topic_tag_embeddings` 的 identity 部分索引使用 halfvec HNSW，表达式内嵌维度 ≤ 4000（迁移 `20261023_0001` 建、`20261117_0002` 在裸列上按数据采样维度补建），维度漂移时必须重建（表达式内嵌维度不会随运行期变化）。
4. **字段表列含义**：「类型」= DB 列类型；「约束/默认/索引」= NOT NULL / DEFAULT / 索引 / 唯一 / CHECK 等；「用途」= 业务含义。`string` 无 `size` 时 GORM 默认 256。
5. **枚举**：除非特别注明「+ CHECK」，枚举取值均为代码层约定，DB 层不强制。

---

## FK 真相（必读）

**本文档历史上把所有 GORM 关联都画成了「FK 约束」，这是系统性的误导。** 真相如下（代码权威）：

1. **GORM 全局关闭外键迁移**：`backend-go/internal/platform/database/db.go` 设置 `DisableForeignKeyConstraintWhenMigrating: true`。
2. **迁移 `20260601_0001` 主动 DROP 了历史上 `embedding_queues` / `merge_reembedding_queues` / `topic_tag_embeddings` / `topic_tag_relations` / `topic_tags` 的全部 `fk_*` 约束**（`postgres_migrations.go:472-520`）。
3. **全库真实存在的 DB 级外键共 13 条**（历史版本曾误写 1/2/3/6 条，2026-09 逐条核对迁移代码修正至 8 条、2026-10 `add-topic-key-event-markers` 追加 5 条至 13；完整清单见下方「DB 级外键（全库共 13 条）」权威表）。
4. 其余所有「关联」都是 **GORM 应用层逻辑关联**（struct 的 `foreignKey` tag），DB 层**没有**对应的外键约束，`constraint_name` 形如 `fk_feeds_articles`、`fk_categories_feeds` **在数据库里并不存在**。
5. **级联删除（OnDelete:CASCADE）声明很不一致**：只有部分 GORM tag 声明了 `constraint:OnDelete:CASCADE`，很多关联没有任何级联声明。详见下方 [FK 引用矩阵](#fk-引用矩阵)。

> 结论：下文 Mermaid 图中的 `FK` 字样和关系连线，除特别标注外，**均表示 GORM 逻辑关联，不是 DB 物理外键**。ER 图描述的是「业务上的引用关系」，DB 完整性实际由应用层负责。

---

## 索引与约束总览（全局）

### pgvector 扩展（迁移 `20260403_0001`）

`CREATE EXTENSION IF NOT EXISTS vector`

### 全文检索（迁移 `20260417_0002`）

- ~~`articles.search_vector`（tsvector）+ GIN 索引 + 触发器~~（已删除，2026-08-20，零使用；列保留）

### 性能索引（迁移 `20260417_0001`）

| 索引名 | 表 | 列 |
| -------- | ------ | ------ |
| `idx_articles_read` | articles | `(read)` |
| `idx_articles_favorite` | articles | `(favorite)` |
| `idx_articles_feed_pub_date` | articles | `(feed_id, pub_date DESC)` |
| `idx_articles_feed_id_title` | articles | `(feed_id, title)` |
| `idx_articles_link` | articles | `(link)`（迁移 `20260917_0001`，跨 feed 打标复用 + 存量归并） |
| `idx_article_topic_tags_article_id` | article_topic_tags | `(article_id)` |
| `idx_feeds_category_id` | feeds | `(category_id)` |

### 向量唯一索引

| 索引名 | 表 | 列 | 迁移 |
| -------- | ------ | ------ | ------ |
| `idx_topic_tag_embeddings_tag_type_hash` | topic_tag_embeddings | UNIQUE `(topic_tag_id, embedding_type, text_hash)` | `20260514_0001` |

> 注：`topic_tag_embeddings.embedding` 的 ANN 路径是迁移 `20261023_0001` / `20261117_0002` 的 halfvec identity 部分 HNSW `idx_topic_tag_embeddings_identity_halfvec_hnsw`（表达式内嵌 `halfvec(N)`，N = 运行时维度，≤4000；维度变了必须重建）。运行时 float32 HNSW `idx_topic_tag_embeddings_embedding` 只在**列带维度限定**且 dim ≤ 2000 时存在——裸 `vector` 列建不了 float32 索引（pgvector `column does not have dimensions`），且存活的 float32 索引会把列钉在旧维度上（迁移 `20261117_0001` 在统一列类型前先删它，运行期在裸列分支也清理遗留索引）。`daily_report_sections.embedding` / `board_persistent_topics.embedding` 同理。
>
> 注：`semantic_labels.merge_embedding` 的 ANN 路径同理——迁移 `20261124_0002` 建的 halfvec 部分 HNSW `idx_semantic_labels_merge_halfvec_hnsw`（谓词 `label_type='auxiliary' AND status='active' AND merge_embedding IS NOT NULL`，供辅助标签 L2 去重召回），详见 [semantic-labels.md](semantic-labels.md) 索引节。

### 唯一约束（表级）

| 约束名 | 表 | 列 |
| -------- | ------ | ------ |
| `uq_section_relations_pair` | daily_report_section_relations | UNIQUE `(from_section_id, to_section_id, relation_type)` |
| `idx_ai_vendors_name` | ai_vendors | UNIQUE `(name)`（`20261005_0001`；vendor.name 全局唯一） |
| `idx_ai_models_vendor_name` | ai_models | UNIQUE `(vendor_id, name)`（`20261005_0001`；模型名唯一性收敛到 vendor 内） |
| `idx_air_route_model_link` | ai_route_models | UNIQUE `(route_id, model_id)`（`20261005_0001`） |
| `uq_board_upgrade_suggestions_hash` | board_upgrade_suggestions | 部分唯一 `(suggestion_hash) WHERE status='pending'` |
| `uq_articles_feed_link` | articles | 部分唯一 `(feed_id, link) WHERE link <> ''`（迁移 `20260917_0001`，入库判重键；空 link 行豁免） |

### CHECK 约束（迁移添加，DB 层强制）

| 约束名 | 表 | 表达式 | 迁移 |
| -------- | ------ | ------ | ------ |
| `chk_board_persistent_topics_status` | board_persistent_topics | `status IN ('candidate','active','archived')` | `20260619_0001` |
| `chk_board_persistent_topics_source` | board_persistent_topics | `source IN ('auto','manual')` | `20260702_0001` |
| `chk_board_topic_watches_status` | board_topic_watches | `status IN ('active','paused')` | `20260630_0001` |
| `chk_board_topic_watches_type` | board_topic_watches | `type IN ('label','keyword')` | `20260824_0002` |

### DB 级外键

**⚠️ 实测修正（2026-09-17，heal-dangling-article-refs）**：本仓库 `DisableForeignKeyConstraintWhenMigrating: true` 只阻止**新建** FK，**不会移除存量 FK**——真库现有 **25 条** FK（`pg_constraint` 实测），远多于下表「迁移引入」的 6 条。历史 GORM AutoMigrate 时代遗留的 FK 仍在生效，其中**两条会在删行时静默级联**，是引用完整性分析的关键事实：

| 约束名 | 表.列 → 引用 | ON DELETE | 后果 |
| -------- | ------ | ------ | ------ |
| `fk_feeds_articles` | `articles.feed_id → feeds(id)` | CASCADE | 删 feed 行 → 其全部文章行消失（日报 `related_article_ids` 悬空的根因之一） |
| `fk_categories_feeds` | `feeds.category_id → categories(id)` | CASCADE | 删 category 行 → 其下全部 feed 连文章一起消失（**第三条删行路径**） |
| `fk_article_topic_tags_article` / `fk_tag_jobs_article` / `fk_firecrawl_jobs_article` / `fk_translation_jobs_article` | 各自 `article_id → articles(id)` | CASCADE | 文章消失时依赖行随之消失（无需手工清理）；`fk_translation_jobs_article` 由迁移 `20261210_0001` 幂等补齐（AutoMigrate 全局关 FK，模型 tag 不生效） |
| `fk_reading_behaviors_article` / `fk_reading_behaviors_feed` / `fk_user_preferences_feed` / `fk_user_preferences_category` | 各自 → `articles` / `feeds` / `categories` | **NO ACTION** | 被引用行有这些子行时删除会 **FK 报错**——删除路径据此必须在**同一事务内先清引用行**：`DeleteFeedCascade` 清 `reading_behaviors`（按 `feed_id`）与 `user_preferences`（按 `feed_id`）；`DeleteCategoryCascade` 清 `reading_behaviors`（按分类下 feed 集合）与 `user_preferences`（feed 集合或 `category_id`），均在删文章之前（补全于 2026-09-28 fix-feed-delete-and-sequence-drift；此前 `user_preferences` 无人清理，导致删源/删分类必然失败）。`user_preferences` 已废弃但可能残留（见 B-2），其清理按表存在性探测容错（表不在则跳过不报错） |

**推论（约束）**：任何删除 `articles` 行的路径都必须同事务维护按 ID 引用文章的 jsonb 数组（`daily_report_threads.related_article_ids`，维护器 `internal/platform/articlerefs`）。删行路径全量清单（2026-09-17 实测）：去重归并迁移、`DeleteFeedCascade`（删 feed）、`DeleteCategoryCascade`（删分类，两级到文章）、以及仓库删行原语。**删除实现必须显式删行、不依赖上述 FK 是否存在**（存量 FK 不进新建库，靠级联会得到环境相关的行为）；被删文章的依赖行（`article_topic_tags`/`tag_jobs`/`firecrawl_jobs`）由删除路径显式清理，孤儿 `topic_tags` 仍交 `aux_label_cleanup` 回收。语义见 `flow/daily-report.md` 约束 21。

### 迁移显式引入的 FK（原有清单，仍有效）

| 约束名 | 表.列 → 引用 | ON DELETE | 迁移 |
| -------- | ------ | ------ | ------ |
| `topic_tags_merged_into_id_fkey` | `topic_tags.merged_into_id → topic_tags(id)` | CASCADE | `20260601_0001` |
| `fk_topic_watch_hits_watch` | `topic_watch_hits.watch_id → board_topic_watches(id)` | CASCADE | `20260801_0002` |
| `fk_topic_tag_embeddings_tag` | `topic_tag_embeddings.topic_tag_id → topic_tags(id)` | CASCADE | `20260820_0001` |
| `fk_board_topic_watches_topic` | `board_topic_watches.persistent_topic_id → board_persistent_topics(id)` | SET NULL | `20260825_0001` |
| `fk_topic_enrichment_result_parent_board` | `topic_enrichment_result(parent_result_id, semantic_board_id) → topic_enrichment_result(id, semantic_board_id)`（复合） | RESTRICT | `20260828_0001` |
| `fk_composite_components_composite` | `composite_components.composite_id → semantic_labels(id)` | CASCADE | `20260902_0001` |
| `fk_board_signal_candidate_discovery` | `board_signal_candidate(discovery_id, semantic_board_id, granularity, period) → board_signal_discovery(id, semantic_board_id, granularity, period)`（复合，靶靠唯一约束 `uq_board_signal_discovery_id_owner`） | RESTRICT | `20260922_0001` |
| `fk_topic_enrichment_result_signal_candidate` | `topic_enrichment_result(source_signal_id, semantic_board_id, granularity, period) → board_signal_candidate(id, semantic_board_id, granularity, period)`（复合，MATCH SIMPLE：`source_signal_id` 为 NULL 的旧行不在 FK 范围内） | RESTRICT | `20260922_0001` |
| `fk_topic_key_event_markers_board` | `topic_key_event_markers.semantic_board_id → semantic_labels(id)` | CASCADE | `20261012_0001` |
| `fk_topic_key_event_markers_topic` | `topic_key_event_markers.persistent_topic_id → board_persistent_topics(id)` | SET NULL | `20261012_0001` |
| `fk_topic_key_event_markers_report` | `topic_key_event_markers.source_report_id → board_daily_reports(id)` | SET NULL | `20261012_0001` |
| `fk_topic_key_event_markers_section` | `topic_key_event_markers.source_section_id → daily_report_sections(id)` | SET NULL | `20261012_0001` |
| `fk_topic_key_event_markers_thread` | `topic_key_event_markers.source_thread_id → daily_report_threads(id)` | SET NULL | `20261012_0001` |

> 其余所有表间关联均为 GORM 逻辑关联，**DB 层未强制**（`DisableForeignKeyConstraintWhenMigrating: true`）——**但请对照上方实测修正：存量遗留 FK 仍生效**，本句只描述「新关联不再靠 DB 强制」这一趋势，不能当成「没有 FK」读。

---

## 向量维度规则总述

**总则**：向量列的 schema 不承载维度（全部为无维度限定的 `vector`），维度是**运行时属性**——由 embedding 模型的实际输出决定，逐行随值存于 `dimension` 字段。

| 表.列 | 列类型 | 维度来源 | 说明 |
| -------- | ------ | ------ | ------ |
| `topic_tag_embeddings.embedding` | `vector`（无限定） | 运行时（当前生产 2560） | 写入前校验 `vector_dims == dimension`（`core.SaveEmbedding`）；identity 部分索引用 halfvec HNSW，表达式内嵌维度 ≤4000，维度漂移时重建 |
| `semantic_labels.embedding` | `vector`（无限定） | 运行时 | `auxlabel.EnsureSemanticLabelVectorDimension`（裸列不 ALTER） |
| `semantic_labels.merge_embedding` | `vector`（无限定） | 运行时 | 同上 |
| `daily_report_sections.embedding` | `vector`（无限定） | 运行时 | `ensureSectionEmbeddingDimension`（裸列不 ALTER） |
| `daily_report_threads.embedding` | `vector`（无限定） | 运行时 | （随分区维度） |
| `board_persistent_topics.embedding` | `vector`（无限定） | 运行时 | `ensurePersistentTopicEmbeddingDimension`（裸列不 ALTER） |
| `term_notes.embedding` | `vector`（无限定） | 运行时 | P2 预留，P1 永不写入 |
| `preference_vectors.embedding` | `vector`（无限定） | 运行时 | 偏好画像重算时按 `topic_tag_embeddings` semantic 轨维度写入（入库记 `dimension`/`model`，粗筛前校验一致） |
| `route_embeddings.embedding` | `vector`（无限定） | 运行时 | 路由向量，与偏好向量同空间（入库记 `dimension`/`model`） |

> **存量统一**：迁移 `20261117_0001` 把六个带维度限定的存量列（`topic_tag_embeddings.embedding` / `daily_report_sections.embedding` / `semantic_labels.embedding`+`merge_embedding` / `term_notes.embedding` / `board_persistent_topics.embedding`）统一为无维度限定形态（幂等；去 typmod 是放宽约束，不重写表、不改存量向量值——实测见 `database/RESTORE.md` §8）。**执行窗口实测（2026-11-17，一次性恢复库）**：不重写表体（`relfilenode` 不变），但 `topic_tag_embeddings`（33,832 行 × 2560 维）的 ALTER 耗时 ~310s——成本在该表 3 个 halfvec HNSW 索引被 PG 随 ALTER 重建，其余五列同秒完成；需在低峰执行。
> float32 HNSW 索引仅当维度 ≤ 2000 **且列带维度限定**时创建（pgvector 限制；裸 `vector` 列建不了）；`topic_tag_embeddings` 的 identity 行另有 halfvec HNSW 部分索引（≤4000 维，表达式内嵌维度），供语义搜索 ANN 候选；>4000 时两类索引都跳过，语义路回退全表精确扫描。

---

## 模型名列宽规则总述

embedding 模型名只有一个来源语义：`airouter.EmbeddingResult.Model` = 路由绑定的 `ai_models.name`。凡落库该值的列，列宽 **MUST NOT 窄于** `ai_models.name`（VARCHAR(100)）——注册表存得下的名字，任何落库处都必须存得下。

| 表.列 | 列宽 | 说明 |
| -------- | ------ | ------ |
| `ai_models.name` | VARCHAR(100) | **基准**：模型注册表（vendor 内唯一） |
| `ai_call_logs.model` | VARCHAR(100) | 调用日志快照 |
| `ai_embedding_cache.model` | VARCHAR(100) | embedding 缓存行 |
| `topic_tag_embeddings.model` | VARCHAR(100) | 标签向量（迁移 `20261103_0001` 由 50 加宽） |
| `candidate_embeddings.model` | VARCHAR(100) | 候选向量（同迁移加宽） |
| `preference_vectors.model` | VARCHAR(100) | 偏好向量（同迁移加宽） |
| `route_embeddings.model` | VARCHAR(100) | 路由向量（同迁移加宽） |
| `discovery_interest_entries.model` | VARCHAR(100) | 兴趣条目向量（同迁移加宽） |

> 违反后果实测（2026-11-03，fix-embedding-model-column-width）：本地 llama.cpp / GGUF 模型把模型文件绝对路径当名字注册（61 字符）→ 超限 → Postgres 报 `SQLSTATE 22001`（value too long for type character varying）→ 整条 embedding 任务失败（向量已算出却存不进去）；且命中 embedding 缓存时返回的是缓存行里存的模型名，**主路由是短名模型也挡不住**。
> 两条维护纪律：① gorm tag 与 DDL 必须同批改（`size:50` → `size:100`），否则 AutoMigrate 会把列改回窄列；② 列宽不变式由 `backend-go/internal/platform/database/embedding_model_column_width_test.go` 守住（新增窄列即红）。

---

## FK 引用矩阵

> **关键纠正**：本矩阵历史上的 30 行 `constraint_name`（如 `fk_feeds_articles`、`fk_categories_feeds`）**绝大多数在 DB 层并不存在**。下面拆成两部分——「真实 DB 级外键」与「GORM 应用层逻辑关联」。

### Part A — 真实 DB 级外键约束

即上方「DB 级外键（全库共 13 条，权威清单）」，不再重复维护两份。最早一条（`topic_tags_merged_into_id_fkey`，自引用，用于话题合并）由 `postgres_migrations.go` 显式 `ADD CONSTRAINT` 创建；迁移 `20260601_0001` 先 DROP 了所有历史 `fk_*` 后仅重建此 1 条，其余条目由后续版本迁移逐条补齐（2026-10 `20261012_0001` 一次补 5 条，全部落在 `topic_key_event_markers`）。

### Part B — GORM 应用层逻辑关联（foreignKey tag，DB 层未强制外键）

以下关联由 GORM struct 的 `foreignKey` tag 定义，是**业务引用关系**，**DB 层无对应外键约束**。按是否声明 `OnDelete:CASCADE` 分组。

#### B-1. 声明了 OnDelete:CASCADE 的逻辑关联（15 条）

> 即便声明了 CASCADE，也只是 GORM 在应用层操作时的语义约定；DB 层仍无物理 FK。**例外**：`translation_jobs.article_id` 已由迁移 `20261210_0001` 显式补齐物理外键 `fk_translation_jobs_article`（`ON DELETE CASCADE`，见上方「DB 级外键」），因为 AutoMigrate 在 `DisableForeignKeyConstraintWhenMigrating=true` 下不会建 FK。

| source_table | column | target_table | target_column | gorm 关联定义出处 |
| --- | --- | --- | --- | --- |
| `feeds` | `category_id` | `categories` | `id` | `Category.Feeds` (category.go:17) |
| `articles` | `feed_id` | `feeds` | `id` | `Feed.Articles` (feed.go:29) |
| `firecrawl_jobs` | `article_id` | `articles` | `id` | `FirecrawlJob.Article` (job_queue.go:28) |
| `tag_jobs` | `article_id` | `articles` | `id` | `TagJob.Article` (job_queue.go:52) |
| `translation_jobs` | `article_id` | `articles` | `id` | `TranslationJob.Article` (job_queue.go:93) |
| `topic_tag_embeddings` | `topic_tag_id` | `topic_tags` | `id` | `TopicTagEmbedding.TopicTag` (topic_graph.go:130) |
| `article_topic_tags` | `article_id` | `articles` | `id` | `ArticleTopicTag.Article` (topic_graph.go:166) |
| `article_topic_tags` | `topic_tag_id` | `topic_tags` | `id` | `ArticleTopicTag.TopicTag` (topic_graph.go:167) |
| `topic_tag_semantic_labels` | `topic_tag_id` | `topic_tags` | `id` | `TopicTagSemanticLabel.TopicTag` (semantic_label.go:40) |
| `topic_tag_semantic_labels` | `semantic_label_id` | `semantic_labels` | `id` | `TopicTagSemanticLabel.SemanticLabel` (semantic_label.go:41) |
| `topic_tag_board_labels` | `topic_tag_id` | `topic_tags` | `id` | `TopicTagBoardLabel.TopicTag` (semantic_label.go:58) |
| `topic_tag_board_labels` | `semantic_board_id` | `semantic_labels` | `id` | `TopicTagBoardLabel.SemanticBoard` (semantic_label.go:59) |
| `board_composition` | `board_id` | `semantic_labels` | `id` | `BoardComposition.Board` (semantic_label.go:70) |
| `board_composition` | `auxiliary_label_id` | `semantic_labels` | `id` | `BoardComposition.AuxiliaryLabel` (semantic_label.go:71) |
| `topic_watch_hits` | `watch_id` | `board_topic_watches` | `id` | `BoardTopicWatch.Hits` (daily_report_models.go:413) |

#### B-2. 无 OnDelete 声明的逻辑关联（仅 GORM foreignKey，无级联）

| source_table | column | target_table | target_column | 备注 |
| --- | --- | --- | --- | --- |
| `reading_behaviors` | `article_id` | `articles` | `id` | 无 OnDelete |
| `reading_behaviors` | `feed_id` | `feeds` | `id` | 无 OnDelete |
| `user_preferences` | `feed_id` | `feeds` | `id` | **表已废弃**（无 model；DROP 迁移受 `MIGRATIONS_ALLOW_DESTRUCTIVE` 守卫，未开启开关的环境仍残留）——删除路径按存在性探测容错，不依赖它消失 |
| `user_preferences` | `category_id` | `categories` | `id` | 同上 |
| `embedding_queues` | `tag_id` | `topic_tags` | `id` | 历史 DB FK 已被迁移 DROP |
| `merge_reembedding_queues` | `source_tag_id` | `topic_tags` | `id` | 历史 DB FK 已被迁移 DROP |
| `merge_reembedding_queues` | `target_tag_id` | `topic_tags` | `id` | 历史 DB FK 已被迁移 DROP |
| `topic_tag_analyses` | `topic_tag_id` | `topic_tags` | `id` | 无 OnDelete |
| `topic_analysis_cursors` | `topic_tag_id` | `topic_tags` | `id` | 无 OnDelete |
| `ai_models` | `vendor_id` | `ai_vendors` | `id` | 复合唯一 `(vendor_id, name)`；无 OnDelete，级联删除走应用层单事务（ai-provider-model-overhaul `20261005_0001`） |
| `ai_route_models` | `route_id` | `ai_routes` | `id` | 复合唯一 `(route_id, model_id)`；无 OnDelete |
| `ai_route_models` | `model_id` | `ai_models` | `id` | 复合唯一同上；无 OnDelete（应用层级联） |
| `board_daily_reports` | `semantic_board_id` | `semantic_labels` | `id` | 无 OnDelete |
| `board_daily_reports` | `prev_report_id` | `board_daily_reports` | `id` | 自引用，可空，无 OnDelete |
| `daily_report_sections` | `report_id` | `board_daily_reports` | `id` | 无 OnDelete（`BoardDailyReport.Sections`） |
| `daily_report_sections` | `persistent_topic_id` | `board_persistent_topics` | `id` | 可空，无 OnDelete |
| `daily_report_threads` | `report_id` | `board_daily_reports` | `id` | 无 OnDelete |
| `daily_report_threads` | `section_id` | `daily_report_sections` | `id` | 无 OnDelete（`DailyReportSection.Threads`） |
| `daily_report_section_relations` | `from_section_id` | `daily_report_sections` | `id` | 多对多，无 OnDelete |
| `daily_report_section_relations` | `to_section_id` | `daily_report_sections` | `id` | 多对多，无 OnDelete |
| `board_persistent_topics` | `semantic_board_id` | `semantic_labels` | `id` | 无 OnDelete |
| `board_topic_watches` | `semantic_board_id` | `semantic_labels` | `id` | 无 OnDelete |
| `topic_watch_hits` | `section_id` | `daily_report_sections` | `id` | 无 OnDelete |
| `topic_watch_hits` | `report_id` | `board_daily_reports` | `id` | 无 OnDelete |
| `board_data_sources` | `semantic_board_id` | `semantic_labels` | `id` | 无 OnDelete |
| `topic_lifeline_context` | `persistent_topic_id` | `board_persistent_topics` | `id` | 无 OnDelete |
| `topic_lane_snapshots` | `persistent_topic_id` | `board_persistent_topics` | `id` | UNIQUE + ON DELETE CASCADE（migration `20260910_0001`，每泳道一行滚动覆盖） |
| `topic_enrichment_result` | `persistent_topic_id` | `board_persistent_topics` | `id` | 无 OnDelete |
| `topic_enrichment_review` | `persistent_topic_id` | `board_persistent_topics` | `id` | 无 OnDelete |
| `topic_enrichment_review` | `curr_result_id` | `topic_enrichment_result` | `id` | 无 OnDelete |
| `topic_enrichment_review` | `prev_result_id` | `topic_enrichment_result` | `id` | 可空，无 OnDelete |
| `stock_debate_result` | `topic_enrichment_result_id` | `topic_enrichment_result` | `id` | 无 OnDelete |
| `stock_debate_result` | `persistent_topic_id` | `board_persistent_topics` | `id` | 无 OnDelete |
| `board_upgrade_suggestions` | `target_board_id` | `semantic_labels` | `id` | 可空，无 OnDelete |

> **单向不对称说明**：部分关联的 CASCADE 仅在「父→子」切片侧声明（如 `Feed.Articles` 有 CASCADE，而反向的 `Article.Feed` 指针无 `constraint` tag）。由于 DB 层无物理 FK，这只影响 GORM 的应用层删除行为，不构成 DB 级不一致。

---

## 关系模式说明

### 桥接表（Many-to-Many，无 id，复合主键）

以下三张桥接表**均无 `id` 列**，使用复合主键（代码权威）：

- **`topic_tag_semantic_labels`**：连接 `topic_tags` ↔ `semantic_labels`（auxiliary）。复合主键 `(topic_tag_id, semantic_label_id)`，无 `created_at`，两端 `OnDelete:CASCADE`。
- **`topic_tag_board_labels`**：连接 `topic_tags` ↔ `semantic_labels`（board），含 `score` / `match_reason` / `direction_mismatch`（`downgraded` 列 2026-11-12 退役）。复合主键 `(topic_tag_id, semantic_board_id)`，两端 `OnDelete:CASCADE`。
- **`board_composition`**：连接 `semantic_labels`（board）↔ `semantic_labels`（auxiliary）。复合主键 `(board_id, auxiliary_label_id)`，无时间戳列，两端 `OnDelete:CASCADE`。

> ⚠️ 旧版本文档曾把这三张表写成 `BIGSERIAL id PK`，与代码不符，已纠正。

### 带 id 的桥接/明细表

- **`article_topic_tags`**：连接 `articles` ↔ `topic_tags`，桥接表 + 关联评分，**有 `id`**，两端 `OnDelete:CASCADE`。
- **`ai_route_models`**：连接 `ai_routes` ↔ `ai_models`（ai-provider-model-overhaul，取代停写的 `ai_route_providers`），附带 `priority`（顺位 1..n）与 `thinking_level`（场景覆盖档，NULL=继承），**有 `id`**，无 OnDelete。
- **`daily_report_section_relations`**：连接 `daily_report_sections` ↔ `daily_report_sections`（跨日分区多对多），**有 `id`**，区分 `relation_type`（similarity / identity），唯一约束 `(from_section_id, to_section_id, relation_type)`，无 OnDelete。

### 自引用（Self-Referential）

- **`topic_tags.merged_into_id` → `topic_tags.id`**：话题合并，**唯一真实 DB FK**（`ON DELETE CASCADE`）。
- **`semantic_labels`**：辅助标签和 SemanticBoard 共存于同一张表，通过 `label_type` 区分（非外键自引用）。
- **`board_daily_reports.prev_report_id → board_daily_reports.id`**：前日报告链，可空，逻辑关联。

### 反规范化（Denormalized，无 FK 约束）

- **`ai_call_logs`**：存储 `route_name` 和 `provider_name`（冗余）以保留调用时的上下文快照，即使后续路由/供应商被修改或删除。
- **`board_upgrade_suggestions.auxiliary_label_ids`**（JSONB `[]uint`）：逻辑指向 `semantic_labels.id`（auxiliary），不保证完整性。
- **`daily_report_threads.tag_ids` / `related_article_ids`**（JSONB）：逻辑指向 `topic_tags.id` / `articles.id`，无 FK。其中 `related_article_ids` 的**完整性由写方维护**：任何删除 `articles` 行的路径 MUST 在同一事务内、删行前先改指保留条（去重归并）或剔除引用（删源级联等），维护器 `internal/platform/articlerefs`；数组保序、去重（首个为准）、空引用写 `[]`，MUST NOT 写 JSON `null` 标量（`jsonb_array_elements_text` 遇 null 抛 SQLSTATE 22023，会让整条查询静默失败）。存量悬空由迁移 `20260917_0002` 一次性修复（规范化非数组值 + 分批剪除悬空 id，幂等）；日报 job 每日以只读探针记录悬空计数。语义与约束见 `flow/daily-report.md` 约束 21。

### 追加式审计留痕表（append-only，刻意无 DB 级外键）

两张留痕表的引用列**故意不建 FK、也不声明 GORM 关联**——留痕必须比被引用的行活得更久（`ON DELETE CASCADE` 会静默抹掉「谁在什么时候改过什么」的历史，`RESTRICT` 又会阻塞删行）：

| 表 | 被引用对象（逻辑引用，无 FK） | 追加时机 |
| --- | --- | --- |
| `topic_anchor_overrides` | `board_persistent_topics.id`（`topic_id`，index `idx_topic_anchor_overrides_topic`） | 每次人工重设话题首义（`PATCH /api/daily-reports/topics/:id/anchor`） |
| `section_assignment_overrides` | `daily_report_sections.id` / `board_persistent_topics.id`（`section_id` index `idx_section_assignment_overrides_section`） | 每次人工移除 / 加回 section 的泳道归属（`PATCH /api/daily-reports/sections/:id/assignment`） |

> 两表都**无 UPDATE / DELETE 路径**（只追加），也**无 UNIQUE 约束**（同对象可有多行历史，按 `created_at`/`id` 排序即时间线）。建表走显式迁移 `20261113_0002` / `20261113_0004`，模型不进 AutoMigrate；字段见 [`daily-report-watch.md`](daily-report-watch.md) §9.13/§9.14。

### JSON-stored ID Lists（无 FK 约束的关系）

以下字段使用 JSON 数组存储关联 ID，不通过 FK 约束保证完整性：


### 已废弃表（无对应 model）

以下表在代码中无 GORM model，不再 AutoMigrate，仅作历史结构保留：

- `ai_summaries` / `ai_summary_feeds` / `ai_summary_topics`：AI 摘要旧体系
- `topic_analysis_jobs`：旧分析任务表
- `digest_configs`：旧摘要配置表

---

## 相关文档

- [数据库域文档索引](../_index.md) — 52 张业务表按域分档的字段字典与 ER 图
- [数据生命周期](DATA_LIFECYCLE.md) — 数据链路的状态字段流转
- [项目架构总览](../architecture/overview.md) — 系统架构全局视角
- [业务流程](../flow/README.md) — 链路概要设计、函数调用链、前后端协作
- [数据库审计报告](../_audit/database-gaps.md) — 文档与代码差异的逐项核查记录
