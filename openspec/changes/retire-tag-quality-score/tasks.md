## 1. 新任务 → G1 G2

- [x] 1.1 新建 `backend-go/internal/admin/scheduler/job_topic_tag_maintenance.go`：三件维护按 D2/D3 顺序执行，feed_count 只写变化行并处理「关联清零」分支，单步失败记 WARN + 写入 Data；删除 `job_tag_quality_score.go`；`internal/admin/wire.go`、`internal/app/runtime.go` 改为注册 `topic_tag_maintenance`（Interval 3600，不包 PauseAware）。验证：`cd backend-go && go build ./... && go vet ./internal/admin/... ./internal/app/...`。

## 2. 删除质量分 → G1 G3

- [x] 2.1 删除 `internal/tagmanagement/service/core/quality_score.go`、`quality_score_test.go`、`quality_score_unit_test.go`，去掉 `service/service.go`、`tagmanagement/wire.go` 中的 `ComputeAllQualityScores` 包装与引用；DTO `service/core/types.go` 去掉 `quality_score`；删除无调用方的 `ClusterUnclassifiedTags`（`service/board/tag_clustering.go`）及其专用辅助（先 grep 确认无调用方、无测试依赖）。验证：`go build ./... && go vet ./internal/tagmanagement/...`。

## 3. 前端 → G1 G3

- [x] 3.1 `front/app/utils/schedulerMeta.ts`：条目改为 `topic_tag_maintenance`「标签维护」，复用 `mdi:tag-outline` 与原配色；同步 `schedulerMeta.test.ts`。删除无调用方的 `front/app/api/abstractTags.ts` 与 `types/topicTag.ts` 中的质量分映射（先 grep 确认无调用方）。验证：`cd front && pnpm exec eslint app/utils/schedulerMeta.ts app/utils/schedulerMeta.test.ts app/types/topicTag.ts && pnpm test:unit app/utils/schedulerMeta.test.ts --maxWorkers=2`；`pnpm exec nuxi typecheck`（负载 < 2.5 时跑）。

## 4. 测试 → G1 G2

- [x] 4.1 把 `job_tag_quality_score_feed_count_test.go` 改造为新任务的测试：覆盖「变化行更新 / 未变化行不写 / 关联清零归零」三例；删除质量分测试。
- [x] 4.2 `cd backend-go && golangci-lint run ./internal/tagmanagement/... ./internal/admin/... ./internal/app/... && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/tagmanagement/... ./internal/admin/... ./internal/app/...` 全过（一次一条，负载 < 2.5）。

## 5. Review → G2 G3

- [ ] 5.1 派 `code-review` 子线程对照本 change 的 specs/design 审 diff（重点：三件维护条件是否原样、feed_count 变化行与清零分支、死代码删除是否误伤、PauseAware 取舍）；意见处置后在 review.md 建账。

## 6. 文档 → G3

<!-- doc-impact: standard flow api database architecture -->
- [x] 6.1 `bash scripts/harness/doc-impact.sh suggest` 后逐处更新：`docs/reference/flow/scheduler.md`（任务清单与红线引用）、`api/schedulers.md`、`architecture/backend.md`（质量分描述改为已冻结）、`database/tables/topic-tags.md`（quality_score 标「已冻结、无消费方」）、`DATA_LIFECYCLE.md` / `flow/data-enrichment.md` / `database/tables/daily-report-watch.md` 中对质量分的提法核对后改为现状。

## 7. 验证 → G1 G2 G3

- [ ] 7.1 verify.md：构建/vet/lint/测试输出、删除清单（文件与函数）、文档改动清单、`git diff --stat`；部署前后三件维护逐行对账与下一个整点负载观察由主线程补记。
