<!-- doc-impact: flow, api, database, architecture -->

# tasks.md — retire-tag-merge

## 1. 后端与数据库下线 → G1 G2

- [x] 1.1 删除 merge 专有后端文件：`tagmanagement/handler/tag_merge_preview_handler.go`、`handler/merge_reembedding_queue_handler.go`、`service/merge/` 目录（`tag_merge_suggest.go` 及其测试，先确认目录内无其它存活代码）、`service/core/merge_reembedding_queue.go`、`service/core/merge_suggestions.go`、`service/core/hard_merge.go`、`models/merge_reembedding_queue.go` 与 `models/tag_models.go` 的 `TagMergeSuggestion` struct；删除对应 merge 测试（`merge_reembedding_queue_test.go`、`hard_merge_test.go`、`merge_tags_reembedding_test.go`、`tag_merge_suggest_test.go`）。
- [x] 1.2 清理接线：`tagmanagement/routes.go` 去掉两个 Register；`wire.go` 去掉两个 route 别名与 `MergeReembeddingQueue`/`TagMergeSuggestion` 模型注册；`service/core/workers.go` 去掉 merge worker 启停与状态变量；`service/core/embedding.go` 删除 `mergeReembeddingEnqueuer`/`DefaultMergeReembeddingQueueFactory`/`MergeReembeddingQueueFactory`/`EnqueueMergeReembedding`/`MergeTags`；`service/service.go` 删除相关别名/门面导出与 `merge` import；`service/core/tagger.go` 删除 `RecordMergeSuggestions` 调用并清理无引用变量；`repository/repository.go` 删除仅服务 suggestion 的方法；`handler/tag_management_handler.go` 删除 `MergeTagsHandler` 与 `POST /merge` 路由并保留 `/search`。
- [x] 1.3 清理配套：`platform/middleware/{compress.go,readonly.go}` 删除 merge SSE 路径豁免；`platform/testutil/testutil.go` golden 模型清单删除两模型；`platform/analysispause/gate.go` 注释同步；核对 archtest/其它包因删除导致的编译引用。
- [x] 1.4 新增迁移：`platform/database/retire_tag_merge_migration.go`（Version `20261218_0001`，无条件 `DROP TABLE IF EXISTS tag_merge_suggestions` / `merge_reembedding_queues`，Down nil，仿 `retire_otel_tracing_migration.go`）并在 `postgres_migrations.go` append；新增 `retire_tag_merge_migration_test.go`（注册存在 + 表存在时删除 + 幂等）；不改历史迁移。
- [x] 1.5 备份脚本：`scripts/db/backup-key-tables.sh` 与 `backup-key-tables.smoke.sh` 各删 `merge_reembedding_queues` 一行（这两个文件有其它会话脏改动，只做这一行删除，提交时按 hunk 挑本 change 部分）。

## 2. 前端下线 → G1

- [x] 2.1 删除 `front/app/api/tagMergePreview.ts` + 测试、`front/app/features/tags/composables/useTagMergePreview.ts`、`front/app/features/tags/components/TagMergePreview.vue`、`front/app/features/tags/components/TagMergeGroup.vue`（及它们专有测试）。
- [x] 2.2 清理入口：`BoardRadarMasthead.vue`/`BoardRadarGovernance.vue` 删 `'merge'` 类型、`radar-more-merge` 按钮、`showMergePreview`/`handleMergeComplete`/`TagMergePreview` 挂载；`useTagsPage.ts` 删 `showMergePreview`/`handleMergeComplete`；同步 `BoardRadarMasthead.test.ts`、`BoardRadarView.test.ts` 与其他 grep 命中测试（包括 `primitives-contract` 若登记）；**不动** `AuxiliaryLabelPool` 的辅助标签 alias 合并。

## 3. 测试 → G1 G2

- [x] 3.1 后端受影响包（按负载闸门逐包、`GOMAXPROCS=2`、`-p 2`、不带 `--`）：`tagmanagement/handler`、`tagmanagement/service/core`、`tagmanagement/service`（若存在）、`tagmanagement/repository`、`tagmanagement/models`、`platform/middleware`、`platform/testutil`（`-short` 与按需）、`platform/database`（`-short` + 迁移测试）、`archtest`（如触及）；`go vet` 受影响包、gofmt。
- [x] 3.2 前端：`cd front && pnpm lint`、`pnpm exec nuxi typecheck`、受影响文件单测（`pnpm test:unit <文件...> --maxWorkers=2`）、`pnpm build`（逐项串行，负载闸门）。
- [x] 3.3 残留守卫：全仓 grep `merge-preview` / `merge-with-name` / `merge-reembedding` / `TagMergePreview` / `TagMergeGroup` / `useTagMergePreview` / `tagMergePreview` / `radar-more-merge` / `HardMergeTags` / `MergeReembeddingQueue` / `TagMergeSuggestion` 在代码与配置中零命中（允许历史归档/specs 与这次退役迁移测试的说明）；`git diff` 只含本 change 范围 + 其它会话脏文件区分。

## 4. 文档 → G1 G2

- [x] 4.1 更新文档：`docs/reference/api/tag-ops.md`、`docs/reference/api/_index.md`、`docs/reference/api/schedulers.md`、`docs/reference/flow/semantic-board.md`、`docs/reference/flow/scheduler.md`、`docs/reference/database/_index.md`、`docs/reference/database/DATA_LIFECYCLE.md`、`docs/reference/database/RESTORE.md`、`docs/reference/database/SCHEMA_CHANGELOG.md`、`docs/reference/database/tables/_conventions.md`、`docs/reference/database/tables/embeddings.md`、`docs/reference/database/tables/topic-tags.md`、`docs/reference/architecture/backend.md`、`docs/reference/architecture/frontend.md`、`docs/reference/architecture/overview.md`、`docs/reference/architecture/runtime.md`、`docs/reference/architecture/ui-navigation.md`、`docs/reference/configuration.md`、`docs/reference/deployment.md`（dirty 文件只按 merge 相关 hunk 改）；只删/改标签合并相关内容并补 flow 变更溯源行，不碰其它会话改动。
- [x] 4.2 spec delta 对账：`auxiliary-label`（REMOVED 8 条）、`tagging`（MODIFIED 包结构/ref_count）、`public-read-only-demo`（MODIFIED 只读场景）、新 `tag-merge-retirement`（ADDED）；`intent.md` 引用当前消息。

## 5. 验证 → G1 G2

- [ ] 5.1 review + 目标对账；`bash scripts/harness/check-standards.sh --change retire-tag-merge`、`doc-impact.sh verify`、`archive-readiness.sh` 全绿后 `openspec archive retire-tag-merge --yes`；归档后按范围 `git add` 提交（脚本 hunk 只含本 change）。
- [x] 5.2 部署（需用户单独说「部署」）：重启后端跑迁移 `20261218_0001`，只读核对两表已 DROP、merge 路由 404、`GET /api/topic-tags/search` 仍 200；`bash scripts/dev/deploy-frontend.sh` 重铺前端后确认版块态势「更多」菜单无标签合并入口；清临时文件。
