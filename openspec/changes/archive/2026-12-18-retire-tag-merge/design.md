# design.md — retire-tag-merge

## 决策

- **D1 全删不留兼容层**：用户 2026-12-18 拍板「两个都删」——功能下线含底层 `POST /topic-tags/merge` + `HardMergeTags`，以及 `tag_merge_suggestions`、`merge_reembedding_queues` 两张表。无开关、无 soft-delete；旧 API 路径自然 404。
- **D2 保留边界**：`GET /api/topic-tags/search`（同 handler 文件里的独立端点，`tag_management_handler.go` 保留）；embedding queue 常规 worker 与其 event_keyword 刷新逻辑保留；辅助标签 alias 合并（`AuxiliaryLabelPool.vue` + auxlabel service）保留；其它活动队列不动。
- **D3 DROP 迁移**：新增 `backend-go/internal/platform/database/retire_tag_merge_migration.go`，Version `20261218_0001`，`Up` 无条件 `DROP TABLE IF EXISTS tag_merge_suggestions` / `merge_reembedding_queues`（仿 `retire_otel_tracing_migration.go` 不套 `MIGRATIONS_ALLOW_DESTRUCTIVE` 门控；用户已明确授权不可逆删除）；`Down: nil`；在 `postgres_migrations.go` 的 `migrations` 末尾 append（排序按 version）。不修改历史迁移文件；旧迁移中给两张表建索引/改列的代码保持原样（对不存在表已有 tableExists 保护）。
- **D4 顺带收益**：删除 `hard_merge.go` 消掉 `tagmanagement/service/core/hard_merge.go:13` 的 `//nolint:depguard // tagmanagement→reader/search` 豁免，并把该事实记入 B 档后续（6 处豁免降为 5 处）。
- **D5 备份脚本**：`scripts/db/backup-key-tables.sh:54` 与 `backup-key-tables.smoke.sh:58` 去掉 `merge_reembedding_queues`（表已删，保留表名会让 pg_dump -t 失败）。两个脚本工作树有 `harden-pg-backup`/其它会话改动 → 只做这一行删除，提交时按 hunk 挑本 change 部分，不暂存其它改动。
- **D6 不改动**：`scripts/db/cleanup-heuristic-tags-20261112.sql`（历史一次性脚本，含 drop 前表名；不再使用，留着不影响）；`docs/srs/**` 证据底稿（不回溯）；其它 active change 脏文件。

## 逐文件改动面

### 后端删除（整文件/整目录）
- `internal/tagmanagement/handler/tag_merge_preview_handler.go`（463 行，10 个 merge-preview/merge-with-name 端点）
- `internal/tagmanagement/handler/merge_reembedding_queue_handler.go`（95 行，/embedding/merge-reembedding/*）
- `internal/tagmanagement/service/merge/`（`tag_merge_suggest.go` 499 行 + 测试 128 行；先确认目录其它文件仅 merge 专有）
- `internal/tagmanagement/service/core/merge_reembedding_queue.go`（340 行）
- `internal/tagmanagement/service/core/merge_suggestions.go`（50 行）
- `internal/tagmanagement/service/core/hard_merge.go`（110 行）
- `internal/tagmanagement/models/merge_reembedding_queue.go`
- 对应测试：`handler/merge_reembedding_queue_test.go`、`service/core/hard_merge_test.go`、`service/core/merge_tags_reembedding_test.go`、`service/merge/tag_merge_suggest_test.go`；核对其它测试引用。

### 后端修改
- `tagmanagement/models/tag_models.go`：删 `TagMergeSuggestion` struct（确认无其它字段复用）。
- `tagmanagement/routes.go`：删 `RegisterMergeReembeddingQueueRoutes(rg)`、`RegisterTagMergePreviewRoutes(rg)`。
- `tagmanagement/wire.go`：删 `RegisterTagMergePreviewRoutes`/`RegisterMergeReembeddingQueueRoutes` 别名与 `RegisterModels` 的 `&tagmodels.MergeReembeddingQueue{}`/`&tagmodels.TagMergeSuggestion{}`（保留 `TagCategoryMeta` 等）。
- `tagmanagement/service/core/workers.go`：删 merge worker 启停调用与 `mergeQueueSvc/mergeQueueOnce` + `Start/StopMergeReembeddingQueueWorker`。
- `tagmanagement/service/core/embedding.go`：删 `mergeReembeddingEnqueuer`、`DefaultMergeReembeddingQueueFactory`、`MergeReembeddingQueueFactory`、`EnqueueMergeReembedding`、`MergeTags`（约 485-515 行）。
- `tagmanagement/service/service.go`：删 merge 相关类型/别名与门面导出、`merge` 包 import；保留 `search` 等；确认 `service/service.go` 下其它导出不被其它文件需要。
- `tagmanagement/service/core/tagger.go:175`：删 `RecordMergeSuggestions(...)` 调用；检查 `savedCandidates` 变量是否随之无用；保留 `FindSimilarTags` 等匹配逻辑（tag match 仍要）。
- `tagmanagement/repository/repository.go`：删仅服务 suggestion 的 `TagMergeSuggestion` 方法（`ListPendingSuggestions`、`CreateSuggestion` 等，按实际被删调用方核）。
- `tagmanagement/handler/tag_management_handler.go`：删 `MergeTagsHandler` 与 `tags.POST("/merge", MergeTagsHandler)`；保留 `SearchTagsHandler` 与 `/search`。
- `platform/middleware/compress.go`：从 SSE 白名单删两行 `/api/topic-tags/merge-preview/{scan,evaluate}/stream`。
- `platform/middleware/readonly.go`：删 `/merge-preview/scan/stream`、`/merge-preview/evaluate/stream` 豁免与注释，保留 readonly 其它行为。
- `platform/testutil/testutil.go`：从 golden 模型清单删 `&tagmodels.MergeReembeddingQueue{}`、`&tagmodels.TagMergeSuggestion{}`（保留其余）；注释里的 `fk_merge_reembedding_queues_*` 可同步说明或留历史注释（不硬删历史说明，按实际）。
- `platform/analysispause/gate.go`：注释提到 MergeReembeddingQueue 的 worker 列表删/改（仅注释）。
- `platform/database/postgres_migrations.go`：append 新迁移；新增 `retire_tag_merge_migration.go` + `retire_tag_merge_migration_test.go`（仿 `retire_otel_tracing_migration_test.go`：注册存在 + 表存在时删表/幂等）。
- `archive` / archtest / 其它测试：更新因删除路由/worker/模型/`service/merge` 导致的编译失败；`compress_test.go`、`readonly_test.go`、`embedding_queue_orphan_test.go` 等同步；如 svc 列表/archtest baseline 文件数减少允许（只降不升）。

### 前端删除
- `front/app/api/tagMergePreview.ts` + `tagMergePreview.test.ts`
- `front/app/features/tags/composables/useTagMergePreview.ts`
- `front/app/features/tags/components/TagMergePreview.vue`
- `front/app/features/tags/components/TagMergeGroup.vue`

### 前端修改
- `front/app/features/tags/components/console/BoardRadarMasthead.vue`：`AdvancedKind` 去掉 `'merge'`；删 `data-testid="radar-more-merge"` 按钮。
- `front/app/features/tags/components/console/BoardRadarGovernance.vue`：删 `TagMergePreview` import、`showMergePreview`/`handleMergeComplete` 解构与 `'merge'` 分支、template 挂载；`RadarAdvancedKind` 去掉 `'merge'`。
- `front/app/features/tags/composables/useTagsPage.ts`：删 `showMergePreview`、`handleMergeComplete` 及其返回导出（确认没有别处用 `handleMergeComplete`）；相关类型/返回值调整。
- 测试：`BoardRadarMasthead.test.ts`、`BoardRadarView.test.ts`（mock `TagMergePreview`/`showMergePreview` 移除、`radar-more-*` 列表去掉 merge）、其它 grep 命中 `merge-preview`/`TagMergePreview`/`tagMergePreview`/`useTagMergePreview`/`radar-more-merge` 的测试。
- 全局 grep 确认无残留引用（`ragMerge`/`merge-preview`/`merge-with-name`/`merge-reembedding`），注意别误删「辅助标签合并」相关字样的其它功能。

### 文档/规范
- `docs/reference/api/tag-ops.md`：删 `/api/embedding/merge-reembedding/*` 3 条与 10 条 merge 路由说明与章节；页面标题/说明同步。
- `docs/reference/api/_index.md`：如列了 merge 端点则同步。
- `docs/reference/flow/semantic-board.md`：删/改标签合并相关段落与变更溯源引用（保留其它）。
- `docs/reference/database/tables/{_index.md,topic-tags.md,embeddings.md}`、`DATA_LIFECYCLE.md`、`RESTORE.md`/`RESTORE_DRILL.md` 等：删两张表条目/更新表清单，加入本次退役溯源行（按 doc-impact 提示）。
- `docs/reference/architecture/{map,overview}.md`：如有 merge 入口/queue 描述同步（只改本 change 触及行）。
- `docs/reference/configuration.md`、`deployment.md`（dirty 则只按 hunk）如有引用按需。
- openspec delta specs：`specs/tag-merge-retirement/spec.md`（新）、`specs/auxiliary-label/spec.md`（REMOVED 8 条 merge requirement）、`specs/tagging/spec.md`（MODIFIED domain package structure 去掉 `service/merge/`；`ref_count 自动维护` 场景去 HardMerge）、`specs/public-read-only-demo/spec.md`（MODIFIED 只读场景去掉两个 SSE 豁免）。

## 验证

- 后端：`cd backend-go && GOMAXPROCS=2 go test -count=1 -p 2 ./internal/tagmanagement/...`（按受影响包分别跑：handler、service/core、service/merge 已删、repository、models）、`./internal/platform/middleware`、`./internal/platform/database`（`-short` + 带 Docker 的迁移测试）、`./internal/platform/testutil`、`./internal/archtest`、`./internal/app`（如可）；`go vet` 受影响包；gofmt。
- 前端：`cd front && pnpm lint`、`pnpm exec nuxi typecheck`、受影响的 unit 测试（`--maxWorkers=2`，不带 `--`）、`pnpm build`（受负载闸门，逐项串行）。
- 真库：只读核对两张表存在（部署前）；`grep` 全仓 merge-preview/merge-with-name/merge-reembedding/TagMergePreview/useTagMergePreview 应零生产命中（历史档/docs/srs除外）。
- 负载纪律：每次重活前查 `/proc/loadavg` <2.5、无 D 状态 postgres、无 go test/compile/vitest/nuxi；不满足等 30 秒；树莓派禁止并行 build/test。Docker 容器基线 1。
- 部署（需用户单独许可）：重启后端跑迁移 `20261218_0001`，验证两表已 DROP、路由 404、`/api/topic-tags/search` 仍 200；重铺前端静态产物验证「更多」菜单无标签合并入口。
