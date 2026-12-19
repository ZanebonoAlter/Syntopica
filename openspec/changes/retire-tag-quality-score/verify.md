# retire-tag-quality-score 实现核验

## 行为对照

- 注册：Registry 中旧项换成 `topic_tag_maintenance`，间隔 3600 s，直接注册，不包 PauseAware。旧任务记录不删。三步顺序不变，各步失败写 WARN 和 Data（ref_count_error、feed_count_error、orphan_aux_error），继续下一步。
- ① 原样：只对 label_type='auxiliary'，按 topic_tag_semantic_labels.semantic_label_id 关联行 COUNT(*) 覆盖 ref_count。
- ② 结果口径原样，写入范围变化：article_topic_tags 按 article_id 内联 articles，按 topic_tag_id 分组 COUNT(DISTINCT a.feed_id)，不加归档或状态过滤。用 IS DISTINCT FROM 跳过相同值；无匹配文章时用相同 JOIN 的 NOT EXISTS 将非零或 NULL 归零。feed_count_updated 累加两条 SQL 的 RowsAffected。两条语句间若有关联变化，可能要下一轮对账。
- ③ 原样：auxiliary、ref_count=0、protected=false、active、created_at 早于执行时刻减一个日历日、id NOT IN (SELECT auxiliary_label_id FROM board_composition)，仍由 GORM Delete 清理。
- 新 PG 测试覆盖同源去重、陈旧计数、无关联、重跑更新 0 行且 updated_at 不变、移除最后关联归零、SQL 错误返回。短测跳过 PG 测试，不能替代上线前后对账。

## 删除与保留

- backend-go/internal/admin/scheduler/job_tag_quality_score{,_feed_count_test}.go：TagQualityScoreJob、RecalculateTopicTagFeedCounts，替换为 job_topic_tag_maintenance{,_test}.go，计数逻辑包内私有。admin/wire.go 与 app/runtime.go 同步替换。
- backend-go/internal/tagmanagement/service/core/quality_score{,_test,_unit_test}.go：ComputeAllQualityScores、computeQualityScore、percentileRank、tagMetricRow、默认常量和两个测试。删除 service/service.go、tagmanagement/wire.go 转发、core/types.go DTO 字段。
- service/board/tag_clustering{,_test,_unit_test}.go：ClusterUnclassifiedTags、ClusterUnclassifiedTagsWithConfig、collectUnclassifiedTagIDs、loadTagModelsMap、loadTagDateRanges、findConnectedComponents、FindSimilarTagsByKeywordOverlap、ClusteringResult。入口无外部调用；专用辅助只剩本组测试，连同 setupClusteringTestDB、关键词重叠三例、连通分量五例、默认配置一例删除。core/config_service.go、embedding.go、types.go 与转发层移除仅这条链使用的 LoadClusterConfig、ClusterConfig、DefaultClusterConfig、FindSimilarTagsAmongSet、SimilarityEdge。同步清理 platform/textutil/normalize.go 和 tagmanagement/handler/board_article_daily_counts_handler.go 的过期注释。
- front/app/api/abstractTags.ts、front/app/types/topicTag.ts：useAbstractTagApi、TagHierarchyNode、TagHierarchyResponse 与质量分映射无外部使用方，整文件删除。schedulerMeta.ts 和测试改用「标签维护」，复用图标及配色。
- 保留 models.TopicTag.QualityScore、列默认值、历史数据、dump-sanitizer 清单。未连接日常库，未部署、未重启。

## 文档

doc-impact.sh suggest --change retire-tag-quality-score 回退到全树，含其他会话；按本次路径核对。change-scope.sh 命中 admin、tagmanagement、platform、skeleton 和 frontend，按派发范围限包验证。

- docs/reference/architecture/backend.md
- docs/reference/api/schedulers.md
- docs/reference/architecture/overview.md
- docs/reference/database/DATA_LIFECYCLE.md
- docs/reference/architecture/tracing.md
- docs/reference/architecture/runtime.md
- docs/reference/flow/scheduler.md
- docs/reference/database/tables/topic-tags.md

flow/scheduler.md 保留 2026-08-23 历史记录。flow/data-enrichment.md 的质量分级指跨版块关系，database/tables/daily-report-watch.md 的 quality_breakdown 指日报分解，均非标签质量分，不改。

## git diff --stat（只读，按本次路径限定；未跟踪新文件另列 wc -l）

```
 .../admin/scheduler/job_tag_quality_score.go       |  82 -----
 .../job_tag_quality_score_feed_count_test.go       |  80 -----
 backend-go/internal/admin/wire.go                  |   4 +-
 backend-go/internal/app/runtime.go                 |  12 +-
 backend-go/internal/platform/textutil/normalize.go |   4 +-
 .../handler/board_article_daily_counts_handler.go  |   3 +-
 .../tagmanagement/service/board/tag_clustering.go  | 348 ---------------------
 .../service/board/tag_clustering_test.go           |  76 -----
 .../service/board/tag_clustering_unit_test.go      |  82 -----
 .../tagmanagement/service/core/config_service.go   |  54 ----
 .../tagmanagement/service/core/embedding.go        |  45 ---
 .../tagmanagement/service/core/quality_score.go    | 178 -----------
 .../service/core/quality_score_test.go             |  65 ----
 .../service/core/quality_score_unit_test.go        |  26 --
 .../internal/tagmanagement/service/core/types.go   |   7 -
 .../internal/tagmanagement/service/service.go      |   2 -
 backend-go/internal/tagmanagement/wire.go          |   6 +-
 docs/reference/api/schedulers.md                   |   2 +-
 docs/reference/architecture/backend.md             |   6 +-
 docs/reference/architecture/overview.md            |   2 +-
 docs/reference/architecture/runtime.md             |  14 +-
 docs/reference/architecture/tracing.md             |   2 +-
 docs/reference/database/DATA_LIFECYCLE.md          |   4 +-
 docs/reference/database/tables/topic-tags.md       |   4 +-
 docs/reference/flow/scheduler.md                   |   8 +-
 front/app/api/abstractTags.ts                      |  81 -----
 front/app/types/topicTag.ts                        |  19 --
 front/app/utils/schedulerMeta.test.ts              |   4 +-
 front/app/utils/schedulerMeta.ts                   |   6 +-
 29 files changed, 39 insertions(+), 1187 deletions(-)
  84 backend-go/internal/admin/scheduler/job_topic_tag_maintenance.go
  96 backend-go/internal/admin/scheduler/job_topic_tag_maintenance_test.go
 180 total
```

## 验证（2026-12-15，树莓派）

每条命令独立检查 1 分钟负载 < 2.5、D 态 postgres 数为 0，未通过每 30 秒复查，串行执行。首次后端编译发现 config_service.go 的 UpdateConfig 仍需 strconv，恢复 import 后完整重跑四项。下表为最终一轮各命令起跑负载及输出，Go 限 GOMAXPROCS=2；前四条在 backend-go/，后三条在 front/。

| 命令 | 负载 | 结果 |
| --- | --- | --- |
| `go build ./...` | 2.02 | exit 0，无输出 |
| `go vet ./internal/tagmanagement/... ./internal/admin/... ./internal/app/...` | 1.90 | exit 0，无输出 |
| `golangci-lint run ./internal/tagmanagement/... ./internal/admin/... ./internal/app/...` | 1.91 | 0 issues. |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/tagmanagement/... ./internal/admin/... ./internal/app/...` | 1.93 | 17 包 ok，admin/scheduler 1.300s，app 1.217s，service/core 0.194s，service/board 0.066s；testcontainers 标签容器 0 个 |
| `pnpm exec eslint app/utils/schedulerMeta.ts app/utils/schedulerMeta.test.ts` | 2.35 | 0 errors, 2 warnings（测试原有 97、104 行 no-explicit-any）；topicTag.ts 已删，不传给 ESLint |
| `pnpm test:unit app/utils/schedulerMeta.test.ts --maxWorkers=2` | 2.49 | Test Files 1 passed (1)，Tests 9 passed (9)，1.75s |
| `pnpm exec nuxi typecheck` | 2.49 | **未完成**。外层 exit 0，但 Node 在约 2 GiB 堆上限报 FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory；不能算通过。按只跑一次的限制未重试，3.1 暂不勾选。 |

未因负载跳过命令。未跑全量测试、前端构建、非短测 PG 用例。5.1 评审、7.1 部署前后三项逐行对账、负载曲线及调度耗时待主线程补证。未据此宣称已消除尖峰。

## 首版部署与整改复核

4dfd5e25 后端重启后 /health 200，/api/schedulers/status 仅列新任务、不列旧任务。14:03 手动运行持久化 success，92.98 s；前后快照 feed_count 变化 122 行、ref_count 变化 1 行、孤儿候选均为 0。快照只能证明变化量，不证明与旧算法逐行相等。整改后代码与参考文档相对该提交 5 文件 +89/-11（不含 change 制品）。六份规范增量已补。整改版 054c2116 在 14:41:24 手动触发一次，HTTP 200、accepted=true，持久化耗时 1.9914 s；feed_count 更新 129 行、ref_count 更新 0 行、清理孤儿 1 行（触发前候选 1）。该次运行继承 GOMAXPROCS=2。首轮相关子查询核对 12 s 超时，14:42 恢复默认并发重启后 /health 200；只读独立分组统计 LEFT JOIN 全表核对，两项计数差异均为 0。非同数据性能对照，默认并发下自然调度窗口仍待观察。

## 主线程补记：前端类型检查（2026-12-15 13:50）

子线程的 `pnpm exec nuxi typecheck` 因 Node 默认堆上限（约 2 GiB）耗尽未完成。主线程在负载 1.7 时以 `NODE_OPTIONS=--max-old-space-size=3584` 重跑：**exit 0、`error TS` 0 条**，耗时 76 s，负载峰值约 2.1。删除 `api/abstractTags.ts`、`types/topicTag.ts` 与改 `schedulerMeta.ts` 未引入任何类型错误。

## 整改轮（2026-12-15）

| 项 | 处置 |
| --- | --- |
| R-1 | 待主线程补规划制品。主规范命中 7 处能力，其中 tag-matching 是测试清单，已有 delta；另 6 项见下。 |
| R-2 | 已实跑临时 PG，4 项通过，Ryuk 自动回收。 |
| R-3 | 已补短测：SQLite 内存库缺两组计数表，调用 Job 本体，断言两个错误均记入 Data，最后仍删除 1 个孤儿。 |
| R-4 | 部署影响已记入 verify；proposal 待主线程同步。 |
| R-5 | PG 夹具将有关联的 feed_count 置 NULL，验证重算为 1；仅成功且删除数大于 0 时记 Info。 |
| R-6 | 删除唯一声明 IsLowQuality；embeddings.md 标明两项历史 seed 无读者，backend.md 改正任务名并补 RSSHub。DTO 说明见 verify，proposal 待同步。 |

### 部署后影响

首版 4dfd5e25 移除 PauseAware 后，即使 analysis_paused 开启，引用数对账、来源数重算和孤儿清理也照常执行；此前整轮跳过。这是调度器红线 7 对维护类任务的要求。旧 DTO 的 quality_score 从未赋值且带 omitempty，原响应就没有该字段；数据库列保留，旧值冻结。无需手动迁移或重算。

主线程提供的首版实测：13:31 旧任务 727.96 s，部署后手动触发成功，92.98 s，feed_count_updated=122、orphan_aux_deleted=0。快照对比 feed 修正 122 行、aux 变化 1 行、孤儿 0→0。此数据不是整改后耗时，整点负载和本轮部署效果待复测。

本轮将 auxiliary 标签左连接到关联表，按标签统计非空的 topic_tag_id（复合主键成员），无关联计为 0；IS DISTINCT FROM 只写不同值，包括 NULL。临时 PG 测试在回滚事务内放宽 ref_count 非空限制以覆盖 NULL，验证关联值变化/不变、无关联非零/零/NULL、非辅助标签，首轮写 3 行、次轮 0 行。未连接日常库。

### 验证输出

逐条执行，GOMAXPROCS=2，每次启动前 load < 2.5，无并行 Go 测试或编译。后端目录下：

```text
go build -p 2 ./...                                               exit 0
go vet -p 2 ./internal/admin/scheduler/... ./internal/tagmanagement/...    exit 0
GOFLAGS="-p=2" golangci-lint run ./internal/admin/scheduler/... ./internal/tagmanagement/...    0 issues.
go test -short -count=1 -p 2 ./internal/admin/scheduler/... ./internal/tagmanagement/...    exit 0
ok  syntopica-backend/internal/admin/scheduler  1.343s
ok  syntopica-backend/internal/tagmanagement/service/core  0.194s

go test -count=1 -p 2 ./internal/admin/scheduler -run 'TopicTagMaintenance' -v
--- PASS: TestTopicTagMaintenanceContinuesAfterFailure (0.00s)
--- PASS: TestTopicTagMaintenanceRefCounts (19.59s)
--- PASS: TestTopicTagMaintenanceFeedCounts (0.14s)
--- PASS: TestTopicTagMaintenanceFeedCountsFailure (0.14s)
PASS
ok  	syntopica-backend/internal/admin/scheduler	19.891s
docker ps -aq --filter label=org.testcontainers=true | wc -l
0
openspec validate retire-tag-quality-score --strict
Change 'retire-tag-quality-score' is valid
```

PG 首跑发现夹具漏填 label，改用模型创建后重跑通过。失败路径用例的缺表日志是预期结果。容器跑前 0、回收后 0，未手动删除。strict 仅验证现有 change 的格式，不能证明 R-1 已解决。

### 相对 4dfd5e25 的范围

按禁止 Git 操作的要求未执行 git diff --stat，待主线程只读补录。本轮涉及 job_topic_tag_maintenance.go 及其测试、tagmanagement/service/core/types.go、database/tables/embeddings.md、architecture/backend.md，以及 change 下 review.md 与 verify.md。5.1 和 7.1 仍有规划同步、统计或整点观察未完成。
