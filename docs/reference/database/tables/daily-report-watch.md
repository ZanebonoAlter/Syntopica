# 日报 / 持久话题 / Watch 域（`tables/daily-report-watch.md`）

> 真相源 = 代码（GORM struct + `postgres_migrations.go`），本文件是投影。全局约定（FK 真相 / 向量维度 / 枚举 / 唯一与 CHECK 约束）见 [_conventions.md](_conventions.md)；完整表清单与导航见 [_index.md](../_index.md)。


> 本域 15 张表：12 张由 `internal/topicgraph/repository` 的 `RegisterModels` 注册（`init()`）；`topic_anchor_overrides` / `section_assignment_overrides` 两张留痕表由显式迁移 `20261113_0002` / `20261113_0004` 建表，`daily_report_backfill_runs` 补填留档表由显式迁移 `20261125_0001` 建表（三张的模型都刻意不进 AutoMigrate）。部署若未引入该包则表不存在，迁移对它们用 `tableExists` 守卫，缺失时安全跳过。

### 9.1 board_daily_reports（板块日报主表）

每天每板块一条日报。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `semantic_board_id` | INTEGER | NOT NULL; index `idx_board_daily_reports_semantic_board_id` | 所属语义板块 |
| `period_date` | DATE | NOT NULL | 周期日期 |
| `title` | VARCHAR(256) | — | 日报标题 |
| `summary` | VARCHAR(256) | — | 日报摘要 |
| `highlights` | JSONB | — | 要点 |
| `dynamics` | TEXT | — | 动态 |
| `article_count` | INTEGER | — | 文章数 |
| `event_tag_count` | INTEGER | — | 事件标签数 |
| `cluster_count` | INTEGER | — | 聚类数 |
| `status` | VARCHAR(20) | DEFAULT 'generating' | 状态（`generating` / 完成） |
| `raw_clusters` | JSONB | — | 原始聚类 |
| `prev_report_id` | INTEGER | —（`*uint`） | 前一日报告 ID |
| `generation_prompt_version` | VARCHAR(20) | — | 生成 prompt 版本 |
| `created_at` | TIMESTAMP | — | 创建时间 |
| `updated_at` | TIMESTAMP | — | 更新时间 |

`Sections` 关联为逻辑关联（无 OnDelete）。

### 9.2 daily_report_sections（日报分区）

一分区 = 一聚类；域型泳道的一个聚类可拆成 2-6 个主题方向（兄弟分区共享 `cluster_index`，用 `bucket_index`/`bucket_title` 区分）。承载归属持久话题的字段。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `report_id` | INTEGER | NOT NULL; index `idx_daily_report_sections_report_id` | 所属日报 |
| `cluster_index` | INTEGER | — | 聚类序号 |
| `cluster_label` | VARCHAR(200) | — | 聚类标签 |
| `cluster_tag_ids` | JSONB | — | 聚类标签 ID 列表 |
| `article_count` | INTEGER | — | 文章数 |
| `best_tier` | INTEGER | DEFAULT 0 | 最佳层级 |
| `avg_score` | FLOAT | DEFAULT 0 | 平均分 |
| `quality_breakdown` | JSONB | —（迁移 `20260625_0001`） | 质量分解 |
| `embedding` | vector | —（运行时维度，迁移 `20260601_0002`） | 聚类向量 |
| `persistent_topic_id` | INTEGER | —（`*uint`，**刻意无 NOT NULL**）; index | 归属持久话题 ID（容忍回填窗口） |
| `topic_match_distance` | FLOAT | — | 归属匹配距离 |
| `topic_match_confidence` | VARCHAR(20) | — | 归属置信度：`anchor_hit` / `auto_new` / `unmatched` / **`manual`** |
| `topic_status_at_report` | VARCHAR(20) | —（`*string`，可空，迁移 `20260627_0001`） | 报告生成时话题状态快照（`candidate` / `active` / NULL） |
| `lane_tier` | VARCHAR(16) | —（迁移 `20260727_0001`） | 泳道归属标记：`l1_direct`（质心强挂直归属）/ `l2_llm`（弱区 LLM 留/换）/ `l3_new`（新开 candidate）；物化轨另有 `watch_keyword` / `watch_sentence`。NULL = 迁移前历史 section（旧流程产出，不回刷） |
| `bucket_title` | VARCHAR(200) | 可空（迁移 `20261024_0001`） | 泳道内主题分桶的方向名（add-intra-lane-theme-bucketing）。NULL = 未分桶/历史行；不参与任何跨天统计 |
| `bucket_index` | INTEGER | NOT NULL DEFAULT 0（迁移 `20261024_0001`） | 同一 `cluster_index` 内的桶序号（0 起、组内唯一）。未分桶 = 0；`(report_id, cluster_index)` **刻意无唯一约束**（兄弟桶共享） |
| `manual_assignment_at` | TIMESTAMPTZ | 可空（迁移 `20261113_0003`） | 最近一次人工归属变更时刻；历史行 NULL（**不回填**） |
| `manual_assignment_from_topic_id` | BIGINT | 可空（同上） | 变更前所属话题 id（`detach` 记来源；`attach` 为 NULL） |
| `manual_assignment_action` | VARCHAR(16) | 可空（同上） | 动作：`detach` / `attach`。**只保留最近一次**（会被下一次覆盖），完整历史在 `section_assignment_overrides`（§9.14） |
| `created_at` | TIMESTAMP | — | 创建时间 |

> HNSW 索引 `idx_daily_report_sections_embedding`：运行时由 `ensureSectionEmbeddingDimension` 创建（dim ≤ 2000 才建）。
> **瞬态字段（`gorm:"-"`，非持久化）**：`PersistentTopic`、`MatchedTopicID`。
> **已删列**：`threads`（JSONB，迁移 `20260529_0003` 迁移到独立表后 drop）、`prev_section_id`、`status`（迁移 `20260603_0001`）。

### 9.3 daily_report_threads（日报叙事线程）

从分区独立出来的叙事线程（迁移 `20260529_0002` 从 sections.threads JSONB 迁出）。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `report_id` | INTEGER | NOT NULL; index `idx_daily_report_threads_report_id` | 所属日报 |
| `section_id` | INTEGER | NOT NULL; index `idx_daily_report_threads_section_id` | 所属分区 |
| `title` | VARCHAR(256) | — | 线程标题 |
| `summary` | VARCHAR(256) | — | 线程摘要 |
| `tag_ids` | JSONB | — | 关联标签 ID 列表 |
| `confidence` | FLOAT | DEFAULT 0 | 置信度 |
| `related_article_ids` | JSONB | 保序、去重（首个为准） | 关联文章 ID 列表（逻辑引用 `articles.id`，无 FK）。**写入时只允许存在的 id**：日报生成写库前过一次存在性校验；空引用写 `[]`，**不得**写 JSON `null`（`jsonb_array_elements_text` 遇 null 抛 22023）。**删除路径必须维护**：`articles` 行被删时同事务内改指保留条或剔除（详见 `flow/daily-report.md` 约束 21） |
| `embedding` | vector | —（运行时维度） | 线程向量 |
| `fit_distance` | FLOAT | —（`*float64`，**无 default**，刻意区分 nil 与 0.0） | 与所属分区的契合距离（nil = 无信号，0.0 = 完美契合） |
| `story_id` | BIGINT | —（`*uint` 可空；index `daily_report_threads_story_idx`；迁移 `20261105_0001` 建真实 FK → `board_stories(id) ON DELETE SET NULL`） | **历史列（retire-story-adopt-event-metrics 起停写）**：新生成/重建的日报恒 NULL，历史值只读保留且读路径不再对外返回；事件线链路已停写，该列只作回滚与存量核对依据 |
| `scope` | TEXT | NOT NULL DEFAULT 'single'; **CHECK** `chk_daily_report_threads_scope IN ('single','composite')`（迁移 `20261105_0001`） | 由 `tag_ids` 中 event 标签数推导：≥2 = composite（综合稿，永不建/挂事件线），否则 single |
| `is_development` | BOOLEAN | NOT NULL DEFAULT false（迁移 `20261105_0001`） | **历史列**：「同一事件线不同阶段（进展）」标记；跨期去重已退役，新报不再写该语义（默认 false），只读保留 |
| `story_manual` | BOOLEAN | NOT NULL DEFAULT false（迁移 `20261105_0001`） | **历史列**：新报恒 false；历史人工标记只读保留，自动归属已停写故不再有「跳过人工标记」路径 |
| `display_tier` | TEXT | NOT NULL DEFAULT 'body'; **CHECK** `chk_daily_report_threads_display_tier IN ('body','flash','hidden')`（迁移 `20261105_0001`） | 展示层载体：**新报恒 body**（跨期去重退役，不再产生 flash）；历史 flash/hidden 只读保留，读路径仍只回 body。身份/signals/热度永不读该列 |
| `created_at` | TIMESTAMP | — | 创建时间 |

> **已删列**：`status`、`prev_thread_id`（迁移 `20260603_0001`）。

> **`related_article_ids` 完整性（heal-dangling-article-refs）**：该数组是「按 ID 逻辑引用文章」的唯一 jsonb 持有者（全库 jsonb 列盘点结论）。契约：保序、去重、空写 `[]`、禁 JSON `null` 标量；删除 `articles` 行的三条路径（去重归并 `mergeDuplicateArticleGroup`、删订阅源级联 `DeleteFeedCascade`/`DeleteArticlesByFeed`、未来的删行原语）MUST 在同一事务内先调 `internal/platform/articlerefs` 维护再删行；日报写入前 MUST 对全部候选 id（含 Step7.5 watch 物化 thread）做一次存在性校验。存量悬空由迁移 `20260917_0002` 一次性修复（不可逆、幂等）；生成时快照计数不回填。

### 9.4 daily_report_section_relations（跨日分区关系，多对多）

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `from_section_id` | INTEGER | NOT NULL; index `idx_section_relations_from` | 起点分区 |
| `to_section_id` | INTEGER | NOT NULL; index `idx_section_relations_to` | 终点分区 |
| `distance` | FLOAT | NOT NULL | 距离 |
| `relation_type` | VARCHAR(20) | NOT NULL DEFAULT 'similarity'; index `idx_section_relations_type` | 关系：`similarity`（匈牙利时间线匹配）/ `identity`（持久话题连续性） |
| `created_at` | TIMESTAMP | — | 创建时间 |

**唯一约束（迁移 `20260620_0001`，三列宽化）**：`uq_section_relations_pair UNIQUE(from_section_id, to_section_id, relation_type)` —— 允许同一分区对的 identity 边与 similarity 边并存。

### 9.5 board_persistent_topics（板块持久叙事话题）

板块内持久叙事框架。一个板块 N 个话题，每个 section 归属一个话题（1:N）。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `semantic_board_id` | INTEGER | NOT NULL; 复合索引 `idx_persistent_topics_board_status(semantic_board_id, status)` priority:1 | 所属语义板块 |
| `label` | VARCHAR(200) | NOT NULL | 持久叙事标题 |
| `description` | TEXT | — | 描述 |
| `embedding` | vector | —（运行时维度） | 归属匹配与历史回刷聚类向量 |
| `status` | VARCHAR(20) | NOT NULL DEFAULT 'candidate'; 复合索引同上 priority:2; **CHECK** `chk_board_persistent_topics_status (status IN ('candidate','active','archived'))` | 状态：`candidate`（观察中）/ `active`（连续命中后晋升）/ `archived`（衰减归档） |
| `source` | VARCHAR(10) | NOT NULL DEFAULT 'auto'; **CHECK** `chk_board_persistent_topics_source (source IN ('auto','manual'))` | 来源：`auto`（算法聚类）/ `manual`（用户手动建泳道，绕过 candidate 直接 active） |
| `first_seen_date` | DATE | NOT NULL | 首次命中日期 |
| `last_seen_date` | DATE | NOT NULL | 最近命中日期 |
| `hit_count` | INTEGER | NOT NULL DEFAULT 1 | 总命中数 |
| `consecutive_hits` | INTEGER | NOT NULL DEFAULT 0 | 连续命中天数 |
| `centroid` | vector | —（`default:NULL`，迁移 `20260727_0001`；运行时维度） | 近 `persistent_topic_centroid_window`（默认 30）条 section embedding 的均权平均，作为 lane 分桶与归属的**匹配锚点**（取代旧首义向量 `embedding`）；NULL 时运行时退化首义 |
| `is_vacuum` | BOOLEAN | NOT NULL DEFAULT false（迁移 `20260727_0001`） | 吸尘器标记：`strong/(strong+mid) < persistent_topic_vacuum_ratio`（默认 0.20）则 true——质心过宽、沾边 tag 都被吸成最近邻，挂到它的 tag 从 L1 降级 L2 交 LLM 裁决 |
| `vacuum_strong` | INTEGER | NOT NULL DEFAULT 0（迁移 `20260727_0001`） | 近 `persistent_topic_vacuum_window`（默认 7 天）归属该 topic 且 `topic_match_distance < 0.18` 的 section 计数（吸尘器统计快照） |
| `vacuum_mid` | INTEGER | NOT NULL DEFAULT 0（迁移 `20260727_0001`） | 近窗口归属该 topic 且 distance ∈ [0.18, 0.30] 的 section 计数（吸尘器统计快照） |
| `centroid_pending_recompute` | BOOLEAN | NOT NULL DEFAULT false（迁移 `20261113_0001`） | 人工修正后的强制重算标记：质心刷新范围 =「当日 touched 话题 ∪ 本列为 true 的话题」，否则当天无新内容的泳道永远等不到重算。历史行 false，不触发重算 |
| `created_at` | TIMESTAMP | — | 创建时间 |
| `updated_at` | TIMESTAMP | — | 更新时间 |

> HNSW 索引 `idx_board_persistent_topics_embedding`：运行时由 `ensurePersistentTopicEmbeddingDimension` 创建（dim ≤ 2000 才建）。
>
> **质心维度**：`centroid` 同 `embedding` 用无维度 `vector` 声明，运行时由 `ensurePersistentTopicEmbeddingDimension` 同步维度。迁移 `20260727_0001` 离线用 pgvector `avg(vector)` 回填近 30 条 section 均权平均；回填失败（pgvector 版本不支持）则留 NULL，运行时 `ComputeTopicCentroid` 退化首义向量，不阻断。

**归属与生命周期（算法语义）**：`daily_report_sections` 通过 `persistent_topic_id` / `topic_match_distance` / `topic_match_confidence` / `lane_tier` 记录归属。归属由**泳道分桶**（lane-driven）决定，非旧双重确认 AND-gate：当天 tag 按到 topic **质心**的余弦距离分 L1/L2/L3 三桶（见 `flow/daily-report.md`）。`topic_match_confidence` 四态：`anchor_hit`（L1 直挂或 L2 LLM 留/换命中既有 topic）/ `auto_new`（L3 或 L2 换/新→新开 candidate）/ `unmatched`（section 无 embedding，无法分桶）/ `manual`（用户手动建泳道覆盖归属，非算法三态）。`lane_tier` 记录归属来源泳道（`l1_direct`/`l2_llm`/`l3_new`），历史 section（迁移前）为 NULL 视为旧流程数据、不回刷。`manual` 态由手动建泳道事务写入，前端独立样式区分。`topic_status_at_report` 与归属在同事务写入，不随后续状态回填，历史数据统一 NULL。

**排序与窗口边界**：可锚定话题选择器（`ListAnchorableTopicsByBoard`）选出全部 active 及 `last_seen_date` 在 `persistent_topic_candidate_decay_window`（默认 7 天）内的 candidate，按 `last_seen_date DESC, hit_count DESC, id ASC` 排序，candidate 最多保留 `persistent_topic_candidate_prompt_limit`（默认 20）条。`candidate_decay_window` 仅用于 prompt 卫生过滤，不触发任何状态变更；所有 status → archived 仅由用户在话题管理界面手动操作。

**候选展示门槛**：`consecutive_hits < upgrade_threshold`（默认 3）的 candidate（"observing"）在话题管理 UI 中隐藏，但仍持久化并参与可锚定集合。达门槛后自动可见。

**泳道召回（lane-first-recall，本表只读）**：日报生成时，每条 `status='active'` 的泳道以本表 `centroid`（NULL 则退化 `embedding`）为锚，在 `topic_tag_embeddings`（`embedding_type='semantic'`）上做 halfvec HNSW ANN 召回并逐条用原列 float32 距离复核（表达式写成 `(embedding)::halfvec(2560) <=> $1::halfvec(2560)` 以匹配 `idx_topic_tag_embeddings_semantic_halfvec_hnsw`；当日池仅千级时实测 EXPLAIN 走 Sort、索引不参与，`ef_search` 实际不生效——这是预期，不是配置错误）。两个参数进 `ai_settings`（迁移 `20261126_0001` 播种，在线可调、缺失/非法回退默认并告警）：`lane_recall_top_k`（默认 `8`）、`lane_recall_max_distance`（默认 `0.16`，标签级余弦距离）。

> **关键口径：泳道召回不写本表、也不写挂载表**。`embedding` / `centroid` / `hit_count` / `status` 均不被召回修改；召回的标签也**不会**新增 `topic_tag_board_labels` 行（挂载是永久事实，召回是单日行为）。泳道向量缺失或维度不可用（`IS NULL` / 非有限值 / 超 halfvec 4000 维）时跳过该泳道并记日志，不中断日报生成。详见 [`flow/daily-report.md`](../../flow/daily-report.md) 约束 71/72 与 [`flow/topic-graph.md`](../../flow/topic-graph.md)「泳道召回参数」。

**一次性清理迁移 `20260628_0001`**：幂等硬删所有 `status=candidate AND consecutive_hits < upgrade_threshold` 的历史 candidate。删除采用 `DeleteTopic` 语义：先将引用 section 的 `persistent_topic_id` / `topic_match_distance` / `topic_match_confidence` / `topic_status_at_report` 置 NULL（section 内容保留，仍可渲染为"其他动态"独立节点），再硬删 candidate 行，最后按 board 重建 relations 以清除指向已删 topic 的 identity/similarity 边。不可逆但 section 内容完整保留。第二次执行是 no-op。

**准入约束**：话题可绑定辅助标签约束（`required` 硬门 / `preferred` 软提示），日报生成时 section 须先过闸门才允许锚定到本话题；表结构见 §9.16，判定口径见 [`flow/daily-report.md`](../../flow/daily-report.md) 约束 74。约束不写本表任何列。

### 9.6 board_topic_watches（用户声明的话题 Watch 标签）

版块上用户声明的 Watch 标签。与持久话题刻意独立：无共享 FK、无共享生命周期；命中始终是只读覆盖层，不影响任何 topic 状态。`type=label` 是日报结束时的 AI 单信号检测；`type=keyword` 是 threads 标题+摘要的确定性文本匹配，并在创建时回扫近 14 天历史日报。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `semantic_board_id` | INTEGER | NOT NULL; index | 所属语义版块 |
| `label` | VARCHAR(200) | NOT NULL | label 关注文本或 keyword 表达式 |
| `type` | VARCHAR(10) | NOT NULL DEFAULT 'label'; **CHECK** `chk_board_topic_watches_type (type IN ('label','keyword'))`（迁移 `20260824_0002`） | 命中判定轨：`label`（AI）/ `keyword`（文本） |
| `status` | VARCHAR(20) | NOT NULL DEFAULT 'active'; **CHECK** `chk_board_topic_watches_status (status IN ('active','paused'))` | 状态：`active` / `paused` |
| `created_at` | TIMESTAMP | — | 创建时间 |
| `updated_at` | TIMESTAMP | — | 更新时间 |

`Hits` 关联声明 `constraint:OnDelete:CASCADE`（GORM 层）。

### 9.7 topic_watch_hits（Watch 命中记录）

label 类 AI 或 keyword 类文本匹配得到的 Watch 与日报分区的匹配。只读覆盖层，**不得**改变任何 section 的 `persistent_topic_id` 或任何 topic 状态；keyword 的 `reason` 固定为「含关键字『…』」。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `watch_id` | INTEGER | NOT NULL; 复合唯一 `idx_watch_section_report`; **FK** `fk_topic_watch_hits_watch → board_topic_watches(id) ON DELETE CASCADE`（迁移 `20260801_0002`） | 关联 Watch ID |
| `section_id` | INTEGER | NOT NULL; 复合唯一同上 | 命中分区 |
| `report_id` | INTEGER | NOT NULL; 复合唯一同上 | 所属日报 |
| `period_date` | DATE | NOT NULL | 周期日期 |
| `reason` | TEXT | — | 命中理由 |
| `created_at` | TIMESTAMP | — | 创建时间 |

复合唯一索引：`idx_watch_section_report (watch_id, section_id, report_id)`（gorm tag + 迁移 `20260630_0002` 双重声明）。

---

### 9.8 topic_lane_snapshots（泳道滚动态势快照）

每活跃泳道一行的滚动 14 天态势快照（每日日报生成后异步结算，upsert 覆盖；纯派生缓存，可随时重建）。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `persistent_topic_id` | INTEGER | NOT NULL; UNIQUE `idx_topic_lane_snapshots_topic`; **FK** `persistent_topic_id → board_persistent_topics(id) ON DELETE CASCADE`（迁移 `20260910_0001`） | 所属持久话题（泳道） |
| `rolling_summary` | TEXT | NOT NULL | ≤100 字短版态势句 |
| `rolling_detail` | TEXT | 可空（模型层空串=缺失） | ≤500 字长版成段叙述，与短版同窗同素材同一次结算生成；纯派生缓存——每日报结算 upsert 覆盖，无迁移动作（AutoMigrate 加列）；存量旧行空=合法，下个结算周期自愈补齐、不回填 |
| `as_of_date` | DATE | NOT NULL | 汇总截止（=最新报告期） |
### 9.9 topic_key_event_markers（话题关键事件注记）

人工主权的关键事件注记行：AI 只写 `suggested`，`confirmed`/`dismissed` 只能由用户动作产生；同版块同来源指纹唯一（重建重跑幂等）。来源指针可空——日报重生成删 thread/section 时 DB FK SET NULL 断开引用，确认快照保留（失效来源注记）。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `semantic_board_id` | INTEGER | NOT NULL; UNIQUE `idx_topic_key_events_board_source(semantic_board_id, source_key)`; **FK** `→ semantic_labels(id) ON DELETE CASCADE`（迁移 `20261012_0001`） | 所属版块（boards=semantic_labels 行） |
| `source_key` | VARCHAR(64) | NOT NULL; 同上复合唯一 | 来源指纹：SHA-256(board\|topic\|上海日期\|空白归一标题\|排序去重 tag+article ID)；任何漂移=新注记 |
| `persistent_topic_id` | INTEGER | 复合索引 `idx_topic_key_events_topic_state`; **FK** `→ board_persistent_topics(id) ON DELETE SET NULL` | 所属话题（话题删除→失效快照注记） |
| `source_report_id` | INTEGER | index; **FK** `→ board_daily_reports(id) ON DELETE SET NULL` | 来源日报（导航入口；SET NULL 保快照） |
| `source_section_id` | INTEGER | **FK** `→ daily_report_sections(id) ON DELETE SET NULL` | 来源分区（重建后失配→NULL=失效快照） |
| `source_thread_id` | INTEGER | **FK** `→ daily_report_threads(id) ON DELETE SET NULL` | 来源线索（thread 寻址动作的目标） |
| `source_period_date` | DATE | NOT NULL; 复合索引同上 | 来源报告期（轴定位；快照冻结） |
| `topic_label_snapshot` | VARCHAR(200) | — | 确认时话题名快照 |
| `title_snapshot` | TEXT | — | 确认时线索标题快照（展示不得重写新闻） |
| `summary_snapshot` | TEXT | — | 确认时线索摘要快照 |
| `tag_ids_snapshot` | JSONB | — | 标签 ID 快照数组 |
| `article_ids_snapshot` | JSONB | — | 依据文章 ID 快照数组（**确认时冻结**，可为 `null` = 未冻结文章）；版块级关键事件视图的「关联文章」展开入口读它（add-key-event-matrix-view），MUST NOT 用它反查实时文章集合 |
| `state` | VARCHAR(16) | NOT NULL DEFAULT 'suggested'; 复合索引同上; **CHECK** `ck_topic_key_event_markers_state IN ('suggested','confirmed','dismissed')` | 三态；AI 只写 suggested |
| `recommendation_reason` | TEXT | —（AI 行才有；手动标记为空） | 建议理由（服务端校验候选与证据归属后才落库） |
| `recommendation_basis` | JSONB | —（同上） | `{"evidence_article_ids":[...],"new_progress":bool}`；证据必须 ⊆ 线索文章 |
| `last_action` | VARCHAR(16) | — | 最近动作（mark/dismiss/unmark 审计） |
| `confirmed_at` | TIMESTAMP | —（可空） | 确认时刻（信号材料回溯标记用） |
| `decided_at` | TIMESTAMP | —（可空） | 最近人工决定时刻 |
| `revision` | INTEGER | NOT NULL DEFAULT 1 | 乐观锁版本；409 冲突返回最新行 |
| `created_at` / `updated_at` | TIMESTAMP | — | 创建 / 更新时间 |

> 幂等语义（add-topic-key-event-markers design D1）：PUT/PATCH 同目标同状态重复提交直接返回已保存行；状态变更必须携带最新 `revision`，冲突 409 附服务端最新行；重建重跑按 `source_key` 精确匹配重挂来源指针，失配即断开为独立快照注记（不伪造 section/关系）。
>
> 读端口径（add-key-event-matrix-view）：`GET /semantic-boards/:id/key-events?days=N` 只读 `state='confirmed'` 且 `source_period_date` 落在窗口内的行，按 `source_period_date ASC, persistent_topic_id ASC, id ASC` 排序；`suggested`/`dismissed` 不进载荷。`article_ids_snapshot` / `tag_ids_snapshot` 是**确认时冻结**的事实层快照，消费方只读、不得回写、不得当作实时关系。

### 9.10 key_event_recommendation_runs（推荐任务状态）

每报告一行的推荐任务状态（重建覆盖 state/token，迟到任务凭 token 失配整批丢弃）。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `report_id` | INTEGER | NOT NULL; UNIQUE `idx_key_event_runs_report` | 目标日报（一报告一行） |
| `semantic_board_id` | INTEGER | NOT NULL; index | 所属版块 |
| `state` | VARCHAR(16) | NOT NULL DEFAULT 'running'; **CHECK** `ck_key_event_recommendation_runs_state IN ('running','done','failed')` | running/done/failed；进程重启后无内存任务对应的 running 行读取降级为 failed |
| `generation_token` | VARCHAR(64) | NOT NULL | 生成代 token（uuid）：重建换 token，迟到批次对不上即丢弃 |
| `candidate_count` | INTEGER | — | 本轮候选线索数（≤40） |
| `suggested_count` | INTEGER | — | 本轮实际写/刷新 suggested 行数 |
| `error` | TEXT | —（可空） | 失败原因 |
| `created_at` / `updated_at` | TIMESTAMP | — | 创建 / 更新时间 |

### 9.11 board_stories（事件线，add-event-story-heat；**只读保留**）

> ⚠️ **本表自 change `retire-story-adopt-event-metrics`（2026-11-11）起只读保留**：在线生产已硬停写（归属入口与其调用已摘除，无 `ai_settings` 开关；review R-1），重建历史报也不再重算派生计数（review R-2），回填 CLI 写模式拒绝，不删表不迁移；下列字段/索引描述为历史口径与回滚（`git revert`）依据。现行「今日重点」用当天同事件聚簇（不落库），见 `flow/daily-report.md` 红线 46-47。

跨天同一事件的聚合体（一条线贯穿多天的多个 `daily_report_threads`），承载结构化指纹与热度汇总计数；热度证据在 `story_signals`，热度由 signals 实时计算不落本表。挂在版块下（`board_id`），可选关联首次归属话题（`lane_id` 仅展示分组用，不参与身份判定）。迁移 `20261105_0001`。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | BIGSERIAL | PK | 主键 |
| `board_id` | BIGINT | NOT NULL; index `board_stories_subject_idx` (priority 1)；迁移建真实 FK → `semantic_labels(id)`（boards 是 `label_type='board'` 的 SemanticLabel 行）ON DELETE CASCADE | 所属版块 |
| `lane_id` | BIGINT | —（可空；FK ON DELETE SET NULL） | 首次归属话题（board_persistent_topics.id）；可空——话题归档/删除不影响身份 |
| `title` | TEXT | NOT NULL | 事件线标题 |
| `subject` | TEXT | — | 主体原文（展示用，可能是「特朗普」也可能是「Trump」） |
| `subject_key` | TEXT | —; index `board_stories_subject_idx` (priority 2) | 归一化实体键（`person:trump` / `company:bytedance` / `org:pboc` / `product:gpt-5` / `other:*`）；主体归一化主判据 |
| `action` | TEXT | — | 动作（发布/宣布/涨价/回应/下架）；阶段判定与反向动作表输入 |
| `object` | TEXT | — | 对象（产品/政策/资产/事项） |
| `occurred_at` | TIMESTAMPTZ | —（可空） | 事件发生时间 |
| `status` | TEXT | NOT NULL DEFAULT 'active'; **CHECK** `chk_board_stories_status IN ('active','settled','merged')` | active（参与召回与热度）/ settled（已收束）/ merged（已合并，merged_into 指向存活者） |
| `first_seen_date` / `last_seen_date` | DATE | NOT NULL | 活跃区间（date 非时间戳），随新事件挂入滚动更新 |
| `thread_count` | INTEGER | NOT NULL DEFAULT 0 | 挂入事件数（composite 不计） |
| `article_count` | INTEGER | NOT NULL DEFAULT 0 | 关联文章数 |
| `participant_count` | INTEGER | NOT NULL DEFAULT 0 | 独立参与者数（按内容身份去重，feed 兜底）；**历史字段**（矩阵颜色通道已退役，不再有消费方） |
| `embedding` | vector | —（**无维度限定**，运行时维度） | 召回向量（title 级，只召回不判定） |
| `subject_embedding` | vector | —（**无维度限定**） | 主体归一化兑底向量（subject_key 的 embedding，cos ≥ 0.92）；仅为已建立事件线算一次 |
| `merged_into` | BIGINT | —（可空；FK → board_stories(id)）；index `board_stories_recall_idx` 为部分索引 `WHERE merged_into IS NULL AND status='active'` ON `(board_id, last_seen_date DESC)` | 指向合并后存活事件线；读取一跳解析（不允许两层链） |
| `origin` | TEXT | NOT NULL DEFAULT 'rule'; **CHECK** `chk_board_stories_origin IN ('rule','model','manual')` | rule（确定性判定）/ model（LLM 兕底，单分类器置信度 ≥0.75）/ manual（人工创建/合并，永不被自动判定覆盖） |
| `created_at` / `updated_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() | 创建 / 更新 |

### 9.12 story_signals（热度证据，add-event-story-heat；**只读保留**）

> ⚠️ **本表自 change `retire-story-adopt-event-metrics` 起只读保留**：不再有新写入（归属停写），历史行供回滚与存量核对；现行泳道热度不读本表（`heat-v2-lane-clues-1d` 按当天线索数现算）。

一行 = 一条报道证据在信源时间讨论过一条事件线；身份（事件归属）与热度（signals）分离，去重只作用于身份层。**参与者身份 = 内容身份优先、feed 兜底**：去重键 = `COALESCE(NULLIF(content_key,''), participant_key)`——同一篇内容（规范化链接相同）被多个 feed 各抓一份只算 1 个参与者（fix-duplicate-article-heat）。**2026-11-19 校正（review R-5）**：`participant_count` / 来源数 / 热度**已随事件线退役不再派生**（flow `daily-report.md` 红线 43/49），本段只描述历史口径；内容身份去重的现行消费面是当天聚簇的簇内篇数（`report_event_clusters.go` 复用 `heatParticipantKey`）。热度只读本表计算（`story_heat = Σ 0.5^(Δt/24h)` 窗口 48h；`lane_heat` 72h/14d 独立衰减的历史公式），也从日报派生不了任何现役数字。迁移 `20261105_0001`（+ `20261110_0001` 加 `content_key`）。**存量回填已终结**：`content_key` 已于 2026-11-10 用 `cmd/backfill-stories --backfill-content-keys` 回填并核对（1386 行全有值、`participant_count` 全库一致）；事件线停写后该命令的**写模式一律拒绝并非零退出**（仅 `--dry-run` 保留），不得再重算 `participant_count`。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `story_id` | BIGINT | NOT NULL; PK (1/2)；FK → board_stories(id) ON DELETE CASCADE；index `story_signals_story_idx` ON `(story_id, participant_key, observed_at DESC)` | 所属事件线 |
| `article_id` | BIGINT | NOT NULL; PK (2/2)；FK → articles(id) ON DELETE CASCADE | 报道文章（同一篇对同一条线只计一次证据） |
| `feed_id` | BIGINT | NOT NULL | 来源 feed |
| `participant_key` | TEXT | NOT NULL | 参与者键的 **feed 兜底值**（`feed:<id>`）；`content_key` 为空（内容身份不可判定）时按它去重，同参与者多篇只计一次 |
| `content_key` | TEXT | 可空（迁移 `20261110_0001` 新增）；index `story_signals_story_content_idx` ON `(story_id, content_key)` | 内容身份键 = `NormalizeArticleLink(articles.link)`（去 `#fragment`、去 `?query`、scheme/host 小写、path 原样；空 link → 空串 = 不可判定）；同一内容的多 feed 副本共用一个键，去重时优先于 `participant_key` |
| `kind` | TEXT | NOT NULL DEFAULT 'editorial'; **CHECK** `chk_story_signals_kind IN ('editorial','signal')` | editorial（信源报道，本期唯一写入值）/ signal（社媒等外部信号，预留位，写入路径未开放） |
| `observed_at` | TIMESTAMPTZ | NOT NULL; index `story_signals_time_idx` ON `(observed_at DESC)` | 信源时间 = `articles.pub_date`；热度衰减的 Δt 基准 |
| `observed_at_source` | TEXT | NOT NULL DEFAULT 'pub_date'; **CHECK** `chk_story_signals_observed_at_source IN ('pub_date','fallback')` | pub_date（信源时间，优先）/ fallback（文章缺 pub_date 时回退 created_at） |

> 写入幂等：复合主键 `(story_id, article_id)` 收敛（重复写入保留最新 observed_at）；归属变更时旧线 signal 删除、新线写入（`RecomputeSignalsForStory`）。证据不按 `archived` 过滤——归档只是轮转出 feed 活跃窗口（MaxArticles），不是撤回，归档报道照常计入热度（红线同 sourcestats 包「窗口查询不得过滤 archived」）；将来若需排除「撤回/恶意」须新增专用列，不得复用 `archived`。

### 9.13 topic_anchor_overrides（首义改写留痕，append-only；lane-manual-correction-loop）

人工重设话题首义（`PATCH /api/daily-reports/topics/:id/anchor`）每改一次追加一行：旧行**永不更新、永不删除**，所以「这条泳道的定义面什么时候被谁改成什么」永远可答。**另一条写入路径（align-lane-correction-workface 起）**：手动建泳道（`POST /supervision/.../persistent-topics/manual` 一类手动建话题入口 → `CreateManualTopic`）在建话题的**同一事务内**追加一行（`source=selected_sections`、`input_summary` = 实际参与聚合的 section id = 构成首义向量的那批节点），使「建话题时选中的节点」即首义集合可读回；留痕写失败则整个建话题事务回滚。**历史存量手动话题不回填**（当时未留痕，事后推断即编造），继续读作 `source=auto` 的「来源不可考」。读出口 `GET /api/daily-reports/topics/:id/anchor` 的 `override_count` 就是本表中该话题的行数（0 = `source=auto` 走自动首义；≥1 = `source=manual`，节点集取最新一行（`created_at DESC, id DESC`）的 `input_summary`）。与 `daily_report_sections` 的留痕三列不同，本表是**完整历史**而非「最近一次快照」。

> **建表方式**：显式迁移 `20261113_0002` `CREATE TABLE`——模型 `TopicAnchorOverride` 刻意不进 AutoMigrate 注册清单（`TableName()` 返回本表名）。
> **刻意无 DB 级外键**：`topic_id` 不建 FK——留痕是只追加的审计流水，话题被硬删时不应连带抹掉改写历史。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | BIGSERIAL | PK | 主键 |
| `topic_id` | BIGINT | NOT NULL; index `idx_topic_anchor_overrides_topic` | 被改写的话题（逻辑引用 `board_persistent_topics.id`，**无 FK**） |
| `old_embedding` | vector | 可空（运行时维度） | 改写前的首义向量；话题此前无可用向量时 NULL |
| `new_embedding` | vector | NOT NULL（运行时维度） | 改写后写入的首义向量 |
| `source` | VARCHAR(32) | NOT NULL | 输入模式；当前只有 `selected_sections`（首义由选定节点区间定义，不接自由文本） |
| `input_summary` | TEXT | NOT NULL DEFAULT '' | 选定 section id 的 JSON 数组（留痕原文） |
| `operator` | VARCHAR(64) | NOT NULL DEFAULT '' | 操作者；单用户无鉴权部署统一记本地用户 |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() | 追加时刻 |

### 9.14 section_assignment_overrides（泳道归属变更留痕，append-only；lane-manual-correction-loop）

人工移除/加回一条 section 的泳道归属（`PATCH /api/daily-reports/sections/:id/assignment`）各追加一行。`daily_report_sections` 上的留痕三列只保留**最近一次**变更（下一次即覆盖）——「移除 → 加回」会抹掉 detach 痕迹；本表补完整历史：谁在什么时候把哪条内容挪进 / 挪出哪条泳道。

> **建表方式**：显式迁移 `20261113_0004` `CREATE TABLE`（模型 `SectionAssignmentOverride` 同样不进 AutoMigrate）。
> **刻意无 DB 级外键**：`section_id` / `topic_id_from` / `topic_id_to` 均不建 FK——留痕必须比被硬删的 section 活得更久。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | BIGSERIAL | PK | 主键 |
| `section_id` | BIGINT | NOT NULL; index `idx_section_assignment_overrides_section` | 被移动的 section（逻辑引用 `daily_report_sections.id`，**无 FK**） |
| `topic_id_from` | BIGINT | 可空 | 变更前所属话题；`attach` 时为 NULL（此前无归属） |
| `topic_id_to` | BIGINT | 可空 | 变更后所属话题；`detach` 时为 NULL（不再归属任何泳道） |
| `action` | VARCHAR(16) | NOT NULL | 动作：`detach` / `attach`（与 §9.2 `manual_assignment_action` 同口径） |
| `operator` | VARCHAR(64) | NOT NULL DEFAULT '' | 操作者 |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() | 追加时刻 |

### 9.15 daily_report_backfill_runs（缺档补填运行留档，add-daily-report-gap-backfill）

一次「日报缺档补填」运行留一行。补填是**异步后台运行**（`POST /api/daily-reports/backfill-gaps` 受理即返 `job_id`，服务端旧到新串行补空）——用户侧靠 WS 进度与终态通知看到过程与结果，但**运行级留痕**只有本表，它也是缺口查询响应里 `last_run` 摘要的来源。

> **建表方式**：显式迁移 `20261125_0001` `CREATE TABLE`（模型 `repository.DailyReportBackfillRun` **刻意不进 AutoMigrate**，SQL 是 schema 唯一权威——jsonb 逐日明细契约与四态 `status` CHECK 由迁移固化，不让 AutoMigrate 猜）。迁移对 `board_daily_reports` 做 `tableExists` 守卫：日报域模型未注册的最小部署跳过整段，不炸启动。
> **为什么独立成表**（不复用 `scheduler_tasks.last_execution_result`）：手动补填不走调度任务，塞进调度结果会丢；调度任务结果结构随调度器变动，而补填留档需要稳定的逐日明细 + 四态终态；缺口查询还要按 `started_at` 倒序读「最近一次运行」。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | BIGSERIAL | PK | 主键 |
| `run_id` | VARCHAR(64) | NOT NULL; UNIQUE index `uq_daily_report_backfill_runs_run_id` | 一次运行的唯一标识（与 WS 终态消息 `daily_report_backfill_done.run_id` 同值） |
| `trigger_scope` | VARCHAR(20) | NOT NULL DEFAULT 'manual'; CHECK `ck_daily_report_backfill_runs_trigger_scope` IN ('manual','scheduled') | 触发来源：`manual`（手动端点）/ `scheduled`（调度器） |
| `window_start` | DATE | NOT NULL | 补填窗口下界（含） |
| `window_end` | DATE | NOT NULL | 补填窗口上界（含） |
| `status` | VARCHAR(24) | NOT NULL DEFAULT 'running'; CHECK `ck_daily_report_backfill_runs_status` IN ('running','success','partial','failed','budget_exhausted') | 终态四态 + 运行中态 `running`（收尾时改写） |
| `daily_details` | JSONB | NOT NULL DEFAULT '[]'::jsonb | 逐日明细数组（契约见下） |
| `filled_count` | INTEGER | NOT NULL DEFAULT 0 | 补出篇数 |
| `failed_count` | INTEGER | NOT NULL DEFAULT 0 | 失败格数 |
| `remaining_count` | INTEGER | NOT NULL DEFAULT 0 | 未完成缺口数（预算耗尽 / 失败 / 当日无内容时 > 0） |
| `started_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() | 开始时间 |
| `finished_at` | TIMESTAMPTZ | 可空（运行中为 NULL） | 结束时间 |
| `created_at` | TIMESTAMPTZ | NOT NULL DEFAULT now() | 建行时间 |

CHECK 约束第三条：`ck_daily_report_backfill_runs_window` — `window_end >= window_start`（倒置窗口被拒）。

**`daily_details` jsonb 契约**：数组，元素 `{"date": "YYYY-MM-DD", "filled": int, "failed": int, "remaining": int}`，按日期升序；**空写 `[]` 不写 `null`**（对齐本域 jsonb 数组契约：空集合写 `[]`、不写 `null` 标量）。语义：`filled` = 该日补出篇数；`failed` = 该日生成失败的格数；`remaining` = 该日**仍未有报告**的格数（失败格与「当日无内容」格都计入，故 `remaining ≥ failed`）。

**写路径**（谁写、何时收尾）：

| 时机 | 入口 | 行为 |
| ---- | ---- | ---- |
| 运行开始（第一个格子生成**之前**） | `repository.CreateBackfillRun` | 插入一行 `status='running'`、`daily_details='[]'`、`started_at=now()`——先建行保证中途崩溃的运行也可见。表缺席时**静默跳过**（留档是增强，不是补填的前置条件） |
| 运行收尾 | `repository.FinalizeBackfillRun` | 按 `run_id` **原地 UPDATE**（`status` / `daily_details` / `filled_count` / `failed_count` / `remaining_count` / `finished_at`）——**幂等，不新建行**（重复收尾 / 补偿任务不会把一次运行拆成两行）。表缺席时静默跳过 |
| 只读 | `repository.LatestBackfillRun` | `ORDER BY started_at DESC, id DESC` 取最近一行；表缺席或无记录时返回 `(nil, nil)`（缺口查询响应的 `last_run` 字段随之缺省） |

**保留策略**：本表**无自动清理**（仓库内没有针对本表的删除 / 裁剪代码），只增不删；`idx_daily_report_backfill_runs_started`（`started_at DESC`）供「读最近一次」与按时间倒序浏览。

> **同迁移播种的设置项**：`20261125_0001` 同时向 `ai_settings` 播种 `daily_report_backfill_budget_minutes` = `60`（描述「日报缺档补填整轮预算（分钟）」）——整轮补填的分钟预算可在设置里在线调；读不到 / 非法值时回退默认 60。键值属 AI 路由域（见 [`ai-routing.md`](ai-routing.md)），此处只记它与本表同迁移落地。

### 9.16 board_persistent_topic_constraints（话题辅助标签约束，topic-lane-auxiliary-label-constraint）

话题上的人工准入约束：用户输入主体短词（如「以色列」），后端算成**约束锚向量**落库；日报生成时 section 的标签集合必须**分腿覆盖**全部 `required` 约束才允许锚定到该话题（判定口径见 [`flow/daily-report.md`](../../flow/daily-report.md) 约束 74、[`flow/topic-graph.md`](../../flow/topic-graph.md) 红线 26）。以**向量**而非 tag id 承载——tag 边按 `tag_edge_retention_days`（默认 7 天）回收，id 集合会自行失效，向量与 GC 无关。

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | bigserial PK | |
| `topic_id` | bigint NOT NULL | → `board_persistent_topics.id`，**真实 DB FK** `fk_board_persistent_topic_constraints_topic`，`ON DELETE CASCADE`（话题删则约束随删） |
| `term` | varchar(100) NOT NULL | 用户输入的短词本体（前端原样回显） |
| `term_embedding` | vector NOT NULL | 约束锚向量，**不限维度**（与 `unify-vector-column-dimension` 终态一致）；写入时校验与存量 tag 向量同空间同维度 |
| `embedding_model` | varchar(100) NOT NULL | 向量空间标识：与 tag 向量的 `model` 不同或维度不同时该 tag 被跳过（既不判满足也不判违反） |
| `mode` | varchar(16) NOT NULL DEFAULT `required` | CHECK `mode IN ('required','preferred')`；`preferred` 只进 L2 提示词、不拦截也不进相对偏好参照集 |
| `margin` | numeric NULL | 相对偏好严格度覆写，CHECK `NULL 或 0≤margin≤1`；NULL = 取 `ai_settings.persistent_topic_constraint_margin_default`（默认 `0.05`） |
| `max_distance` | numeric NULL | 绝对距离上限覆写，CHECK `NULL 或 0≤max_distance≤1`；NULL = 取 `persistent_topic_constraint_max_distance_default`（默认 `0.55`） |
| `created_at` / `updated_at` | timestamptz NOT NULL | |

约束与索引（迁移 `20261124_0001`，幂等重跑安全）：

- `uq_board_persistent_topic_constraints_topic_term` UNIQUE `(topic_id, term)`——同一话题内短词唯一；
- `idx_board_persistent_topic_constraints_topic` `(topic_id)`；
- 锚向量是短词的纯函数：PUT 批量替换时**短词未变即复用存量向量**（不依赖 embedding 可用），要重算则先删后加。

> **不参与生命周期**：约束不改 `hit_count` / `consecutive_hits` / `status` / `centroid`，也不参与质心计算；锚算失败严格拒绝写入（503），不留「有话题无约束」的半成品。

---


## 索引

### 叙事域索引（迁移 `20260420_0001` / `20260430_0001`）

| 索引名 | 表 | 列 |
| -------- | ------ | ------ |

### 日报 / 持久话题 / Watch 域索引

| 索引名 | 表 | 列 | 迁移 |
| -------- | ------ | ------ | ------ |
| `idx_board_daily_reports_semantic_board_id` | board_daily_reports | `(semantic_board_id)` | `20260526_0001` |
| `idx_daily_report_sections_report_id` | daily_report_sections | `(report_id)` | `20260526_0001` |
| `idx_daily_report_threads_report_id` | daily_report_threads | `(report_id)` | `20260529_0001` |
| `idx_daily_report_threads_section_id` | daily_report_threads | `(section_id)` | `20260529_0001` |
| `idx_section_relations_from` | daily_report_section_relations | `(from_section_id)` | gorm tag |
| `idx_section_relations_to` | daily_report_section_relations | `(to_section_id)` | gorm tag |
| `idx_section_relations_type` | daily_report_section_relations | `(relation_type)` | `20260619_0001` |
| `idx_persistent_topics_board_status` | board_persistent_topics | `(semantic_board_id, status)` | `20260619_0001` |
| `idx_watch_section_report` | topic_watch_hits | UNIQUE `(watch_id, section_id, report_id)` | `20260630_0002` |
| `idx_board_upgrade_suggestions_status` | board_upgrade_suggestions | `(status)` | `20260717_0001` |
| `idx_topic_key_events_board_source` | topic_key_event_markers | UNIQUE `(semantic_board_id, source_key)` | gorm tag（AutoMigrate） |
| `idx_topic_key_events_topic_state` | topic_key_event_markers | `(persistent_topic_id, state, source_period_date)` | gorm tag（AutoMigrate） |
| `idx_key_event_runs_report` | key_event_recommendation_runs | UNIQUE `(report_id)` | gorm tag（AutoMigrate） |
| `daily_report_threads_story_idx` | daily_report_threads | `(story_id)` | `20261105_0001` |
| `idx_topic_anchor_overrides_topic` | topic_anchor_overrides | `(topic_id)` | `20261113_0002` |
| `idx_section_assignment_overrides_section` | section_assignment_overrides | `(section_id)` | `20261113_0004` |
| `board_stories_recall_idx` | board_stories | 部分索引 `(board_id, last_seen_date DESC) WHERE merged_into IS NULL AND status='active'` | `20261105_0001` |
| `board_stories_subject_idx` | board_stories | `(board_id, subject_key)` | `20261105_0001` |
| `story_signals_time_idx` | story_signals | `(observed_at DESC)` | `20261105_0001` |
| `story_signals_story_idx` | story_signals | `(story_id, participant_key, observed_at DESC)` | `20261105_0001` |
| `story_signals_story_content_idx` | story_signals | `(story_id, content_key)` | `20261110_0001` |
| `uq_daily_report_backfill_runs_run_id` | daily_report_backfill_runs | UNIQUE `(run_id)` | `20261125_0001` |
| `idx_daily_report_backfill_runs_started` | daily_report_backfill_runs | `(started_at DESC)` | `20261125_0001` |
| `uq_board_persistent_topic_constraints_topic_term` | board_persistent_topic_constraints | UNIQUE `(topic_id, term)` | `20261124_0001` |
| `idx_board_persistent_topic_constraints_topic` | board_persistent_topic_constraints | `(topic_id)` | `20261124_0001` |


## 域 ER 图

> 实线关系 = GORM 逻辑关联；标注「真实DB FK」的边 = DB 物理外键（共 13 条，全清单见 [_conventions.md](_conventions.md)）。外域邻居表仅标名，字段见其所属域文档。

```mermaid
erDiagram
    board_daily_reports ||--o{ board_daily_reports : "prev_report_id (自引用, 可空)"
    board_daily_reports ||--o{ daily_report_sections : "report_id"
    board_daily_reports ||--o{ topic_watch_hits : "report_id"
    board_persistent_topics ||--o{ daily_report_sections : "persistent_topic_id (可空)"
    board_persistent_topics ||--o{ stock_debate_result : "persistent_topic_id"
    board_persistent_topics ||--o{ topic_enrichment_result : "persistent_topic_id"
    board_persistent_topics ||--o{ topic_enrichment_review : "persistent_topic_id"
    board_persistent_topics ||--o{ topic_lifeline_context : "persistent_topic_id"
    board_persistent_topics ||--|| topic_lane_snapshots : "persistent_topic_id (UNIQUE, OnDelete:CASCADE)" %% 每泳道一行滚动14天态势
    board_topic_watches ||--o{ topic_watch_hits : "watch_id (OnDelete:CASCADE)" %% 真实DB FK
    daily_report_sections ||--o{ daily_report_section_relations : "from_section_id"
    daily_report_sections ||--o{ daily_report_section_relations : "to_section_id"
    daily_report_sections ||--o{ daily_report_threads : "section_id"
    daily_report_sections ||--o{ topic_watch_hits : "section_id"
    semantic_labels ||--o{ board_daily_reports : "semantic_board_id"
    semantic_labels ||--o{ board_persistent_topics : "semantic_board_id"
    semantic_labels ||--o{ board_topic_watches : "semantic_board_id"

    board_daily_reports {
        SERIAL id PK
        VARCHAR status
    }
    board_persistent_topics {
        SERIAL id PK
        VARCHAR status "candidate|active|archived"
    }
    board_topic_watches {
        SERIAL id PK
        VARCHAR status "active|paused"
    }
    daily_report_section_relations {
        SERIAL id PK
    }
    daily_report_sections {
        SERIAL id PK
    }
    daily_report_threads {
        SERIAL id PK
    }
    semantic_labels {
    }
    stock_debate_result {
    }
    topic_enrichment_result {
    }
    topic_enrichment_review {
    }
    topic_lifeline_context {
    }
    topic_lane_snapshots {
        SERIAL id PK
        VARCHAR rolling_summary "≤100字态势句"
        TEXT rolling_detail "≤500字长版叙述；空=缺失（存量/生成失败）"
        DATE as_of_date "汇总截止=最新报告期"
    }
    topic_watch_hits {
        SERIAL id PK
    }
```

