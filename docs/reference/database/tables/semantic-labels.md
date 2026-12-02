# 语义标签 / 板块域（`tables/semantic-labels.md`）

> 真相源 = 代码（GORM struct + `postgres_migrations.go`），本文件是投影。全局约定（FK 真相 / 向量维度 / 枚举 / 唯一与 CHECK 约束）见 [_conventions.md](_conventions.md)；完整表清单与导航见 [_index.md](../_index.md)。


### 5.1 semantic_labels（语义标签统一表）

辅助标签（`label_type=auxiliary`）和 SemanticBoard（`label_type=board`）共存于同一张表，通过 `label_type` 区分。

> 向量保留策略（2026-08-20 起）：`status='disabled'` 的行 `embedding` / `merge_embedding` 置 NULL（行本体与 aliases 保留），所有禁用路径（API 删除 board / DisableAuxiliaryLabel / 别名合并 / 批量软删 / 更新接口）同步置 NULL；重新启用由 backfill / llm_extract 重算向量。存量 disabled 向量已一次性清理（7.3 万行，~1.7 GB）。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `label` | VARCHAR(160) | NOT NULL | 展示名称 |
| `slug` | VARCHAR(**160**) | NOT NULL; **单列唯一** `idx_semantic_labels_slug` | 稳定标识 |
| `embedding` | vector | —（运行时维度） | 语义向量（struct `*string`，列名 `embedding`） |
| `merge_embedding` | vector | —（运行时维度） | 合并去重用向量（struct `*string`，列名 `merge_embedding`） |
| `label_type` | VARCHAR(20) | NOT NULL; index `idx_semantic_labels_label_type` | 类型：`auxiliary` / `board` / `composite`（约定，无 CHECK） |
| `aliases` | JSONB | DEFAULT '[]'（serializer:json） | 别名列表 |
| `ref_count` | INTEGER | NOT NULL DEFAULT 0 | 引用计数（辅助标签被 tag 引用次数） |
| `description` | TEXT | — | 描述 |
| `display_order` | INTEGER | NOT NULL DEFAULT 0 | 显示排序 |
| `source` | VARCHAR(**50**) | NOT NULL DEFAULT 'llm_extract' | 来源：`llm_extract` / `llm_suggest` / `manual`（约定） |
| `status` | VARCHAR(20) | NOT NULL DEFAULT 'active'; index `idx_semantic_labels_status` | 状态：`active` / `disabled` |
| `protected` | BOOLEAN | NOT NULL DEFAULT false | 是否受保护（不可自动删除） |
| `enrichment_enabled` | BOOLEAN | NOT NULL DEFAULT false | 循环 B 增强开关（默认关，耗资源需先绑数据源） |
| `window_days` | INTEGER | NOT NULL DEFAULT 14 | 循环 B 实时详情窗口天数（范围 1-365） |
| `context_layers` | JSONB | DEFAULT '["week","month","year","all"]' | 解读员读取的分层粒度配置 |
| `created_at` | TIMESTAMP | — | 创建时间 |
| `updated_at` | TIMESTAMP | — | 更新时间 |

> ⚠️ `slug` 约束是**单列 UNIQUE**（迁移 `20260521_0001` `UNIQUE(slug)`）。旧文档曾写「唯一约束 `(label_type, slug)`」，错误。
> ⚠️ `embedding` / `merge_embedding` 均为**无维度限定**的向量列（`vector`，无 typmod）——维度是运行时属性，不属于 schema 契约；迁移 `20261117_0001` 把存量的 `vector(2560)` 统一为无维度限定形态。旧文档曾写 `vector(1536)` / `vector(2560)`，均已过时。
> 描述修复链（§5.6）**只覆盖 `label_type='auxiliary'`**：组合标签（`composite`）在体检分诊里证据照常展示但**没有描述修复入口**（只读），其「建议摘除」仍走既有构成摘除接口；历史快照缺 `label_type` 时按「类型未知」处理，不臆造类型。

### 5.2 topic_tag_semantic_labels（tag-辅助标签关联，中间表）

纯关联表，**无 `id` 列，无时间戳**，复合主键。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `topic_tag_id` | BIGINT | PK; NOT NULL | 关联 tag ID（逻辑关联，GORM 声明 OnDelete:CASCADE） |
| `semantic_label_id` | BIGINT | PK; NOT NULL | 关联辅助标签 ID |

主键：`(topic_tag_id, semantic_label_id)`。索引：`idx_topic_tag_semantic_labels_topic_tag_id`、`idx_topic_tag_semantic_labels_semantic_label_id`（迁移 `20260521_0001`）。

> ⚠️ 旧文档曾列 `id BIGSERIAL PK`：代码无 `id`，复合主键。

### 5.3 topic_tag_board_labels（tag-SemanticBoard 匹配结果，中间表）

复合主键，无 `id`。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `topic_tag_id` | BIGINT | PK; NOT NULL | 关联 tag ID |
| `semantic_board_id` | BIGINT | PK; NOT NULL | 关联 SemanticBoard ID |
| `score` | FLOAT | NOT NULL DEFAULT 0 | 匹配分数 |
| `match_reason` | TEXT | —（自由文本，无 size/CHECK） | 匹配原因说明（如 `direct_hit` / `hit_rate` / `max_sim` / `weighted`，仅约定非强制） |
| `direction_mismatch` | BOOLEAN | NOT NULL DEFAULT false | 方向不匹配标记 |
| `aux_hits` | INTEGER | NOT NULL DEFAULT 0（迁移 `20261201_0001`） | 该 tag 在该版块辅助词余弦 ≥ `semantic_board_match_sim_threshold` 的命中个数；`composite_hit` 恒 0。文章级确认条件 ④ 读取它：仅 event 标签以 `max_sim` / `weighted` 挂载且 `aux_hits ≥ 2` 才算确认，keyword 的 `aux_hits` 不单独作确认依据（confirm-single-event-by-aux-hits） |
| `created_at` | TIMESTAMP | — | 创建时间 |
| `updated_at` | TIMESTAMP | — | 更新时间 |

主键：`(topic_tag_id, semantic_board_id)`。索引：`idx_topic_tag_board_labels_topic_tag_id`、`idx_topic_tag_board_labels_semantic_board_id`（迁移 `20260521_0001`）。`downgraded` 列已于 2026-11-12 随 retire-downgraded-mount 退役删除（挂载行为不变，迁移 `scripts/db/drop-downgraded-20261112.sql`）。

> ⚠️ 旧文档曾列 `id BIGSERIAL PK` 且 `match_reason VARCHAR(20)`：代码无 `id`，`match_reason` 为 `type:text` 自由文本。

### 5.4 board_composition（board 构成，中间表）

纯关联表，**无 `id` 列，无时间戳**，复合主键。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `board_id` | BIGINT | PK; NOT NULL | 关联 board ID（`label_type=board`） |
| `auxiliary_label_id` | BIGINT | PK; NOT NULL | 挂载单元 ID：`label_type=auxiliary` 辅助标签 或 `label_type=composite` 组合标签（add-composite-labels 起列语义复用） |

主键：`(board_id, auxiliary_label_id)`。索引：`idx_board_composition_board_id`、`idx_board_composition_auxiliary_label_id`（迁移 `20260521_0001`）。

> ⚠️ 旧文档曾列 `id BIGSERIAL PK`：代码无 `id`，复合主键。

### 5.5 board_health_snapshots（版块体检快照，add-board-health-checkup）

每轮体检每活跃版块一条；同日多条保留不去重（手动补跑日报是真实数据点，趋势原样展示）；历史快照不覆盖。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | BIGSERIAL | PK | 自增主键 |
| `semantic_board_id` | BIGINT | NOT NULL; FK→semantic_labels(id) ON DELETE CASCADE | 目标版块（迁移 `20261006_0001` 建 FK；AutoMigrate 建表不建 FK） |
| `checked_at` | TIMESTAMPTZ | NOT NULL | 体检轮次时间 |
| `metrics` | JSONB | NOT NULL | 两级统计（版块级全部匹配行 + 标签级贴合度分布〔构成标签 × 全部挂载 tags，不按 aux 挂载数量筛样本〕，分布字段样本不足为 null）；另含 `triage[]`（标签级分诊清单）、`triage_guard`（板级闸门结论：actionable/total/ratio/threshold/degraded/reason，占比取 LLM 原始裁决）、`labels[].magnet`（磁铁信号，含 `good_mean`/`good_samples`/`caliber`：`healthy_subset`=新口径、空=历史快照旧口径）、`labels[].core_subject`（核心主体标记，缺字段=false） |
| `uncaptured_candidates` | JSONB | NOT NULL DEFAULT '[]' | 未收编候选 `[{aux_id,label,member_tags,member_articles}]`（member_tags 降序 top 50，扩充召回主路数据源） |
| `llm_score` | DOUBLE PRECISION | NULL | LLM 评分（0-100）；降级轮为 NULL（统计照常） |
| `llm_comment` | TEXT | NULL | LLM 一句评语 |
| `created_at` | TIMESTAMPTZ | — | 创建时间 |

主键：`id`。复合索引：`idx_board_health_snapshots_board_checked (semantic_board_id, checked_at)`（趋势查询）。

### 5.6 auxiliary_description_repair_jobs（共享描述修复任务，board-health-triage-advice）

一次用户确认的辅助标签描述重写 = 一条持久任务。任务**只记录请求与进度**，执行靠后台执行器；不依赖内存 map，重启后可查可恢复。

> **无 DB 级外键（刻意）**：`semantic_labels` / `topic_tags` 上**没有**指向本表的 FK。冻结引用的行事后被删（aux 标签 GC 删除模式、topic tag 删除）时，既不能阻塞删除、也不能级联丢掉修复历史——冻结 ID 保留，执行时把该项记为 `not_applicable`（见 §5.7）。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | BIGSERIAL | PK | 自增主键 |
| `auxiliary_label_id` | BIGINT | NOT NULL; index `idx_aux_desc_repair_jobs_label` | 目标辅助标签（逻辑关联 `semantic_labels.id`，**无 DB FK**） |
| `idempotency_key` | VARCHAR(64) | NOT NULL; **UNIQUE** `uq_aux_desc_repair_jobs_key` | 客户端幂等键（一次确认一键；同键同载荷重发回同一任务，同键异载荷 409） |
| `expected_version` | VARCHAR(64) | NOT NULL | 确认时看到的**不透明来源版本令牌**（服务端生成与校验，前端不解析） |
| `old_description` | TEXT | — | 确认时的原描述（审计/核对用） |
| `new_description` | TEXT | NOT NULL | 确认后的新描述（服务端 trim 后存） |
| `stage` | VARCHAR(16) | NOT NULL DEFAULT '' | 执行阶段：`embedding` / `saving` / `matching`（`pending` 时可空） |
| `status` | VARCHAR(20) | NOT NULL DEFAULT 'pending'; index `idx_aux_desc_repair_jobs_status` | 状态闭集：`pending` / `embedding` / `saving` / `matching` / `completed` / `embedding_failed` / `save_failed` / `matching_failed` / `conflict` / `unavailable`（约定，无 CHECK） |
| `description_committed` | BOOLEAN | NOT NULL DEFAULT false | 描述 + storage 向量是否已**原子提交**（true 不等于匹配全部完成） |
| `total` | INTEGER | NOT NULL DEFAULT 0 | 冻结范围总数（创建时全部活跃 topic_tags，含未归属者；**不因后续失效而缩小**） |
| `processed` | INTEGER | NOT NULL DEFAULT 0 | 匹配引擎**实际成功**处理的项数（合法零命中也算成功） |
| `failed` | INTEGER | NOT NULL DEFAULT 0 | 仍处失败态的项数 |
| `not_applicable` | INTEGER | DEFAULT 0（**无 NOT NULL**，加列兼容存量行；存量读作 0） | 处理时已失效/删除/合并而**持久跳过**的项数（**不是成功**，不计入 processed） |
| `error` | TEXT | — | 失败原因（内部可读文本） |
| `claim_owner` | VARCHAR(64) | NULL | 内部执行所有权（执行器实例标识） |
| `claimed_at` | TIMESTAMPTZ | NULL | 领取时刻 |
| `lease_expires_at` | TIMESTAMPTZ | NULL | 租约到期时刻（用 DB 实时时钟 `clock_timestamp()` 判定，不用固定 `now()`） |
| `committed_version` | VARCHAR(64) | NULL | 已提交的来源版本令牌（内部；**不进任何 HTTP DTO**） |
| `committed_at` | TIMESTAMPTZ | NULL | 提交时刻（内部；**不进任何 HTTP DTO**） |
| `phase_token` | VARCHAR(64) | NULL | 本次尝试的阶段执行权（原子 CAS 领取，结束即作废；内部） |
| `created_at` | TIMESTAMPTZ | — | 创建时间 |
| `updated_at` | TIMESTAMPTZ | — | 更新时间 |

**部分唯一索引（迁移 `20261028_0001`）**：`uq_aux_desc_repair_jobs_label_active UNIQUE(auxiliary_label_id) WHERE status NOT IN ('completed','conflict','unavailable')`——同一辅助标签同时最多一个**未结束**任务；三种可重试失败态**不是**终态（未结束任务继续持锁，只能走 `retry`）。该索引在每次 AutoMigrate 成功后幂等重建（迁移可能已记录版本但建表未发生的自愈路径）。

**生命周期**：`pending`（创建，只冻结范围）→ `embedding`（事务外生成 storage 向量）→ `saving`（事务内锁行校验来源版本/类型/状态，原子写 description+embedding+阶段）→ `matching`（既有匹配引擎逐项推进 §5.7 条目）→ `completed`（`remaining=0` 且 `failed=0`）。失败落 `embedding_failed` / `save_failed` / `matching_failed`（**等用户显式 retry，不自动无限重跑**）；来源版本变化落 `conflict`、标签非 active/已删落 `unavailable`（终态死路，须重新核对）。计数不变量：`total = processed + failed + not_applicable + remaining`（服务端单源计算，前端不得重算）。

### 5.7 auxiliary_description_repair_items（描述修复任务条目＝冻结匹配范围）

一条任务 = 一个**冻结**的 topic_tag 范围，每 tag 一行。`(job_id, topic_tag_id)` 唯一 → 范围是固定集合：任务创建后新增的 tag **不在**范围内（沿既有实时匹配路径），任务创建后被删/禁用/合并的 tag **不删本行**（见下方「生命周期」）。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | BIGSERIAL | PK | 自增主键 |
| `job_id` | BIGINT | NOT NULL; **UNIQUE** `uq_aux_desc_repair_items_job_tag (job_id, topic_tag_id)` | 所属任务（逻辑关联 `auxiliary_description_repair_jobs.id`，**无 DB FK**） |
| `topic_tag_id` | BIGINT | NOT NULL | 冻结的 topic_tag（逻辑关联 `topic_tags.id`，**无 DB FK**；含未归属任何版块的标签） |
| `status` | VARCHAR(16) | NOT NULL DEFAULT 'pending' | 条目状态：`pending` / `succeeded` / `failed` / `not_applicable`（约定，无 CHECK；列是开放字符串，便于后续新增终态） |
| `error` | TEXT | — | 该项失败原因 |
| `created_at` | TIMESTAMPTZ | — | 创建时间 |
| `updated_at` | TIMESTAMPTZ | — | 更新时间 |

**生命周期**：创建任务时一次性冻结当时**全部**活跃 topic_tags（不只枚举 `topic_tag_board_labels`、不只当前版块）；执行时逐项调既有匹配引擎——适用项成功 → `succeeded`（合法零命中也算成功）；报错 → `failed`（可重试）；处理前已删除/禁用/合并 → `not_applicable`（**不调用引擎**，不计成功、不计失败、不缩 `total`）。任务的 `processed` / `failed` / `not_applicable` 三个计数是本表的**单源聚合**（短事务内重算，不靠内存自增）。


### 5.4.1 composite_components（组合标签组件序列，中间表）

add-composite-labels 引入。纯关联表，复合主键，组件按 `position` 有序（顺序决定组合方向，如「美国国债×收益率」≠「收益率×美国国债」的语义侧重）。组件删除时经 FK ON DELETE CASCADE 级联清理。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `composite_id` | BIGINT | PK; NOT NULL; FK→semantic_labels(id) ON DELETE CASCADE | 组合标签 ID（`label_type=composite`） |
| `component_label_id` | BIGINT | PK; NOT NULL; FK→semantic_labels(id) ON DELETE CASCADE | 组件辅助标签 ID（`label_type=auxiliary`，active） |
| `position` | INTEGER | NOT NULL | 组件序号（1 起，有序） |

主键：`(composite_id, component_label_id)`。表由 AutoMigrate 从 `models.CompositeComponent` 创建，迁移 `20260902_0001` 兜底确保 FK 约束（cascade ensure）并 seed 三个 ai_settings（`composite_label_dedupe_sim=0.95`、`semantic_board_match_direct_hit_score_factor=0.7`、`semantic_board_upgrade_composite_min_cooccurrence=10`）。

### 5.5 board_upgrade_suggestions（板块升级建议）

每次板块升级生成批次产出的建议，带生命周期（pending → confirmed / dismissed）。

| 字段名 | 类型 | 约束/默认/索引 | 用途 |
| -------- | ------ | ------ | ------ |
| `id` | SERIAL | PK | 主键 |
| `batch_id` | VARCHAR(64) | NOT NULL; index | 生成批次 |
| `mode` | VARCHAR(32) | NOT NULL | 模式：split-board-upgrade-directions 起为四格键 `create:aux` / `create:composite` / `expand:aux` / `expand:composite`（旧值 discover_new/expand_existing 不再产生） |
| `decision` | VARCHAR(32) | NOT NULL | 决策：`create_new` / `merge_into_existing` / `compose`；`watch` 已退役（生成侧不再产生，存量 pending 行由迁移 `20260905_0002` 一次性 DELETE 清理，枚举值仅为存量行 DTO 兼容保留） |
| `board_label` | VARCHAR(160) | NOT NULL | 板块标签 |
| `description` | TEXT | — | 描述 |
| `target_board_id` | INTEGER | —（`*uint`，可空） | 目标板块 ID（merge_into_existing 与扩充方向 compose 建议挂载目标） |
| `auxiliary_label_ids` | JSONB | DEFAULT '[]'（serializer:json） | 辅助标签 ID 列表 |
| `confidence` | VARCHAR(16) | NOT NULL DEFAULT 'llm' | 置信度：`high` / `llm` |
| `evidence` | JSONB | —（serializer:json） | 证据快照 `{shortlist, margins, cotag_events, lane_briefs}`；compose 建议带 `{source, compose_cooccurrence, compose_window_days, compose_representative_titles}` |
| `status` | VARCHAR(16) | NOT NULL DEFAULT 'pending'; index `idx_board_upgrade_suggestions_status` | 状态：`pending` / `confirmed` / `dismissed` |
| `dismiss_reason` | TEXT | —（`*string`，可空） | 驳回原因 |
| `suggestion_hash` | VARCHAR(64) | NOT NULL | 稳定指纹 `(mode, decision, target_board_id, sorted_auxiliary_label_ids)` |
| `resolved_at` | TIMESTAMP | —（`*time.Time`） | 处理时间 |
| `resolved_by` | VARCHAR(50) | —（`*string`） | 处理人 |
| `created_at` | TIMESTAMP | — | 创建时间 |

**部分唯一索引（迁移 `20260717_0001`）**：`uq_board_upgrade_suggestions_hash UNIQUE(suggestion_hash) WHERE status='pending'`，保证同簇同决策不重复插入 pending 行；dismissed 行同 hash 在重新生成时用于冷却复查。

---


## 索引

### 语义标签 / 板块域索引（迁移 `20260521_0001`）

| 索引名 | 表 | 列 |
| -------- | ------ | ------ |
| `idx_semantic_labels_slug` | semantic_labels | UNIQUE `(slug)` |
| `idx_semantic_labels_label_type` | semantic_labels | `(label_type)` |
| `idx_semantic_labels_status` | semantic_labels | `(status)` |
| `idx_topic_tag_semantic_labels_topic_tag_id` | topic_tag_semantic_labels | `(topic_tag_id)` |
| `idx_topic_tag_semantic_labels_semantic_label_id` | topic_tag_semantic_labels | `(semantic_label_id)` |
| `idx_topic_tag_board_labels_topic_tag_id` | topic_tag_board_labels | `(topic_tag_id)` |
| `idx_topic_tag_board_labels_semantic_board_id` | topic_tag_board_labels | `(semantic_board_id)` |
| `idx_board_composition_board_id` | board_composition | `(board_id)` |
| `idx_board_composition_auxiliary_label_id` | board_composition | `(auxiliary_label_id)` |
| `idx_board_health_snapshots_board_checked` | board_health_snapshots | `(semantic_board_id, checked_at)` |

### 语义标签 / 板块域索引（辅助标签 L2 去重向量索引，迁移 `20261124_0002`，fix-aux-label-dedup-ann）

`idx_semantic_labels_merge_halfvec_hnsw` —— `semantic_labels.merge_embedding` 上的**部分 HNSW 索引**，表达式 `((merge_embedding::halfvec(N)) halfvec_cosine_ops)`，谓词 `WHERE label_type = 'auxiliary' AND status = 'active' AND merge_embedding IS NOT NULL`。

- **用途**：辅助标签 L2 语义去重的候选召回。改造前是「进程内加载全部 active 辅助标签的 merge 向量（26,713 × 2560 ≈ 547MB）逐条算余弦」，单标签 ≈1.0s、10 分钟 TTL 重载 ≈9.6s；改造后走本索引召回 top-32，再用原列 `merge_embedding <=> $1::vector` 精确 float32 重排 → `1-dist ≥ auxiliary_label_dedupe_sim` 判阈值，RefCount 降序 / ID 升序选唯一目标。
- **N = 运行时维度**（≤4000 才建，pgvector halfvec 上限）。列是无维度限定的 `vector`，所以 N 只能采样：迁移 `20261124_0002` 从**谓词覆盖的存量行**采样（`SELECT vector_dims(merge_embedding) ... GROUP BY`；表空则跳过，不猜维度；多维度并存则跳过——带维度的索引表达式会拒掉另一维度的写入）；启动期守卫 `auxlabel.EnsureVectorDimensionOnce → database.EnsureSemanticLabelMergeHalfvecIndex(db, dim)` 按运行时维度校核，不存在 / 内嵌维度不符 / INVALID 则 DROP 后重建。
- **降级口径（诚实版）**：索引缺失 / 建索引失败时，召回**退化为顺序扫描**——维度一致时这只影响速度，结果仍正确。但**存量旧维度行未清理时不是“变慢”而是“报错”**：召回 SQL 里的 `merge_embedding::halfvec(N)` cast 遇旧维度行直接报 pgvector `SQLSTATE 22P02`（`expected N dimensions, not M`；距离算子则是 `42883 different vector dimensions`），**整批辅助标签 attach 失败**（含本应 L1 命中的标签）。所以换 embedding 模型后必须先清理旧维度行：
  ```sql
  UPDATE semantic_labels SET merge_embedding = NULL
   WHERE label_type = 'auxiliary' AND status = 'active'
     AND merge_embedding IS NOT NULL AND vector_dims(merge_embedding) <> <运行时维度>;
  ```
  再走既有 backfill 端点 `POST /api/auxiliary-labels/backfill-embeddings` 重建向量（只处理 NULL 行）。启动期守卫发现存量维度与运行时维度不一致 / 多种维度并存时记 **ERROR** 并附上这段 SQL（不是 WARN），随后仍会照旧尝试建索引（存量清干净后即可成功），建索引失败只 WARN 不阻断启动。服务侧对维度类召回错误另有专门包装（附清理 SQL 与 backfill 指引），不会以裸 SQL 错误冒出去。
- **建索引的 GUC 约束**：`maintenance_work_mem=256MB`（64MB 默认会让 2.6 万行落盘）+ `max_parallel_maintenance_workers=0`（Docker 默认 64MB `/dev/shm` 上并行建 HNSW 会报 `SQLSTATE 53100`）。迁移在事务内用 `SET LOCAL`（因此**不能**用 `CREATE INDEX CONCURRENTLY`，建索引期间接受一次短暂 SHARE 锁）；运行期守卫在固定连接上用会话级 `SET` + `RESET` 兜底。
- **查询侧硬约束**：召回 SQL 的 WHERE 必须与该部分索引谓词**逐字一致**，`halfvec(<dim>)` typmod 必须带维度（裸 `::halfvec` 不走索引）；`hnsw.ef_search` 必须 ≥ 本次候选上限（pgvector 默认 40：`LIMIT 32` 够用，兜底重查 `LIMIT 128` 必须同步提到 200）。
- **列维度过渡**：`ensureSemanticLabelVectorColumnDim` 的 `ALTER COLUMN … TYPE` 分支执行前 MUST 先 `DROP INDEX IF EXISTS idx_semantic_labels_merge_halfvec_hnsw`（表达式索引依赖列，带着它 ALTER 会失败）。
- **运维工具（不进 server 二进制）**：`backend-go/cmd/aux-label-dedup-parity/` 是新旧 L2 去重口径的一次性对账工具（`go run ./cmd/aux-label-dedup-parity --sample 200`）：冻结旧算法（进程内全量余弦）与现役 ANN 召回路径逐条比对，输出 `mismatch` 清单与「阈值内 ≥2 邻居」样本数。它住在 `cmd/` 下是被淘汰的旧算法不进服务二进制的关键（服务包只保留现役实现）——改服务侧召回口径时 MUST 同步该工具内的复刻，否则对账结论失真。连接串带 `options='-c default_transaction_read_only=on'`，对真库只读。

### 语义标签 / 板块域索引（描述修复链，迁移 `20261028_0001` + AutoMigrate）

| 索引名 | 表 | 列 | 来源 |
| -------- | ------ | ------ | ------ |
| `uq_aux_desc_repair_jobs_key` | auxiliary_description_repair_jobs | UNIQUE `(idempotency_key)` | AutoMigrate（模型 tag） |
| `idx_aux_desc_repair_jobs_label` | auxiliary_description_repair_jobs | `(auxiliary_label_id)` | AutoMigrate（模型 tag） |
| `idx_aux_desc_repair_jobs_status` | auxiliary_description_repair_jobs | `(status)` | AutoMigrate（模型 tag） |
| `uq_aux_desc_repair_jobs_label_active` | auxiliary_description_repair_jobs | UNIQUE `(auxiliary_label_id)` WHERE `status NOT IN ('completed','conflict','unavailable')` | 迁移 `20261028_0001`（部分唯一索引；每次 AutoMigrate 后幂等重建） |
| `uq_aux_desc_repair_items_job_tag` | auxiliary_description_repair_items | UNIQUE `(job_id, topic_tag_id)` | AutoMigrate（模型 tag） |


## 域 ER 图

> 实线关系 = GORM 逻辑关联；标注「真实DB FK」的边 = DB 物理外键（共 13 条，全清单见 [_conventions.md](_conventions.md)）。外域邻居表仅标名，字段见其所属域文档。

```mermaid
erDiagram
    semantic_labels ||--o{ board_composition : "board side"
    semantic_labels ||--o{ board_daily_reports : "semantic_board_id"
    semantic_labels ||--o{ board_data_sources : "semantic_board_id"
    semantic_labels ||--o{ board_persistent_topics : "semantic_board_id"
    semantic_labels ||--o{ board_topic_watches : "semantic_board_id"
    semantic_labels ||--o{ board_upgrade_suggestions : "target_board_id (可空)"
    semantic_labels ||--o{ auxiliary_description_repair_jobs : "auxiliary_label_id (逻辑)"
    semantic_labels ||--o{ composite_components : "component side (FK CASCADE)" %% 真实DB FK
    semantic_labels ||--o{ composite_components : "composite side (FK CASCADE)" %% 真实DB FK
    semantic_labels ||--o{ cross_board_relation_runs : "source_board_id (逻辑)"
    semantic_labels ||--o{ cross_board_relations : "source_board_id / target_board_id (逻辑)"
    semantic_labels ||--o{ topic_tag_board_labels : "board side"
    semantic_labels ||--o{ topic_tag_semantic_labels : "auxiliary label side"
    topic_tags ||--o{ topic_tag_board_labels : "tag side"
    topic_tags ||--o{ topic_tag_board_labels : "topic_tag_id"
    topic_tags ||--o{ topic_tag_semantic_labels : "tag side"
    topic_tags ||--o{ topic_tag_semantic_labels : "topic_tag_id"
    topic_tags ||--o{ auxiliary_description_repair_items : "topic_tag_id (逻辑)"
    auxiliary_description_repair_jobs ||--o{ auxiliary_description_repair_items : "job_id (逻辑)"

    board_composition {
        BIGINT board_id PK "复合主键 (board_id, auxiliary_label_id)"
        BIGINT auxiliary_label_id PK "无 id / 无时间戳"
    }
    board_daily_reports {
    }
    board_data_sources {
    }
    board_persistent_topics {
    }
    board_topic_watches {
    }
    board_upgrade_suggestions {
        SERIAL id PK
        VARCHAR status "pending|confirmed|dismissed"
    }
    auxiliary_description_repair_jobs {
        BIGSERIAL id PK
        BIGINT auxiliary_label_id "逻辑关联，无 DB FK"
        VARCHAR idempotency_key "UNIQUE"
        VARCHAR status "pending|embedding|saving|matching|completed|…"
        INTEGER total "冻结范围数"
        INTEGER processed "实际成功数"
        INTEGER failed "失败数"
        INTEGER not_applicable "失效跳过数（非成功）"
    }
    auxiliary_description_repair_items {
        BIGSERIAL id PK
        BIGINT job_id "UNIQUE(job_id,topic_tag_id)"
        BIGINT topic_tag_id "逻辑关联，无 DB FK"
        VARCHAR status "pending|succeeded|failed|not_applicable"
    }
    composite_components {
    }
    cross_board_relation_runs {
    }
    cross_board_relations {
    }
    semantic_labels {
        SERIAL id PK
        VARCHAR status
    }
    topic_tag_board_labels {
        BIGINT topic_tag_id PK "复合主键"
        BIGINT semantic_board_id PK "复合主键（无 id）"
        BIGINT topic_tag_id PK "复合主键 (topic_tag_id, semantic_board_id)"
        BIGINT semantic_board_id PK "无 id"
    }
    topic_tag_semantic_labels {
        BIGINT topic_tag_id PK "复合主键"
        BIGINT semantic_label_id PK "复合主键（无 id）"
        BIGINT topic_tag_id PK "复合主键 (topic_tag_id, semantic_label_id)"
        BIGINT semantic_label_id PK "无 id / 无 created_at"
    }
    topic_tags {
    }
```

