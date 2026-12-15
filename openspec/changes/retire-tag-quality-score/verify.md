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

## 主线程补记：前端类型检查（2026-12-15 13:50）

子线程的 `pnpm exec nuxi typecheck` 因 Node 默认堆上限（约 2 GiB）耗尽未完成。主线程在负载 1.7 时以 `NODE_OPTIONS=--max-old-space-size=3584` 重跑：**exit 0、`error TS` 0 条**，耗时 76 s，负载峰值约 2.1。删除 `api/abstractTags.ts`、`types/topicTag.ts` 与改 `schedulerMeta.ts` 未引入任何类型错误。
