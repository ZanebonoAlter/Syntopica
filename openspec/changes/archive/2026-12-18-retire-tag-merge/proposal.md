<!-- intent: pinned -->
<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- diagrams: none(纯移除：删标签合并界面入口、后端路由/服务/队列与两张表，不改其它链路或状态机) -->
<!-- constraint-domains: semantic-board -->

# retire-tag-merge · proposal

## Why

标签合并（merge-preview 扫描/LLM 评估、合并并改名、合并后向量重算队列、tag_merge_suggestions 增量建议）已确认不再使用：真库 `merge_reembedding_queues` 0 行、`tag_merge_suggestions` 15,300 行均为自动写的候选建议；前端只有版块态势治理弹层一个入口。用户 2026-12-18 拍板「功能下线，两个都删」（含底层 `POST /topic-tags/merge` + `HardMergeTags` 与两张表）。留着只继续涨 data、挂冗余路由/worker 与一处跨域 nolint 豁免。

## What Changes

- **前端**：删 `TagMergePreview.vue`、`TagMergeGroup.vue`、`useTagMergePreview.ts`、`api/tagMergePreview.ts` 及单测；`BoardRadarGovernance.vue`/`BoardRadarMasthead.vue` 去掉 `merge` 入口（`radar-more-merge` 按钮与 `RadarAdvancedKind` 的 `'merge'`）；`useTagsPage.ts` 去掉 `showMergePreview`/`handleMergeComplete`；相关测试同步（移除断言、mock、`nav` 列表里的 merge 项）。
- **后端**：删 `tag_merge_preview_handler.go`、`merge_reembedding_queue_handler.go`、`service/merge/tag_merge_suggest.go` 整目录、`service/core/merge_reembedding_queue.go`、`merge_suggestions.go`、`hard_merge.go`、`models/merge_reembedding_queue.go` 与 `TagMergeSuggestion` 模型；清掉路由/装配/worker/门面导出、`tagger.go` 的 `RecordMergeSuggestions` 调用、repository 的 suggestion 方法、`tag_management_handler.go` 的 `POST /topic-tags/merge`（**保留 `/topic-tags/search`**）、middleware（compress/readonly）对 merge SSE 路径的豁免、`testutil` golden 模型注册、`analysispause` 注释。删测试同步。删 `hard_merge.go` 顺带消掉 6 处 `nolint:depguard` 豁免中的 1 处（tagmanagement→reader/search）。
- **数据库**：新增 DROP 迁移 `20261218_0001`（`retire_tag_merge_migration.go`，仿 `retire_otel_tracing_migration.go`，不加 `MIGRATIONS_ALLOW_DESTRUCTIVE` 门控，用户已明确授权），`DROP TABLE IF EXISTS tag_merge_suggestions` 与 `merge_reembedding_queues`；历史迁移记录不改。同步移除 `scripts/db/backup-key-tables.sh` / `backup-key-tables.smoke.sh` 中的 `merge_reembedding_queues`（这两个脚本被 `harden-pg-backup` 改脏，改完按 hunk 只提交本 change 的一行删除）。
- **文档与规范**：更新 `docs/reference/api/tag-ops.md`、`docs/reference/flow/semantic-board.md`、`docs/reference/database/{tables/_index.md,tables/topic-tags.md,tables/embeddings.md,DATA_LIFECYCLE.md}`、`docs/reference/architecture/{map,overview}.md`（如有提及）、`docs/reference/api/_index.md`；spec delta：新增 capability `tag-merge-retirement`，`auxiliary-label` 删除 8 条 tag-merge-preview 相关 requirement，`tagging` 移除 `service/merge/` 与 HardMerge 场景描述，`public-read-only-demo` 改 SSE 豁免场景。

## Capabilities

### New Capabilities

- `tag-merge-retirement`：标签合并功能整体下线（UI 入口/后端接口/后台队列/两张表 DROP 迁移），保留辅助标签别名合并与标签搜索。

### Modified Capabilities

- `auxiliary-label`：删除 `tag_merge_suggestions` 表、增量记录、全量扫描、SSE 进度、查询/标记 suggestion、TagsPage 合并入口与扫描进度展示 8 条 requirement。
- `tagging`：domain 包结构不再包含 `service/merge/`；`ref_count` 自动维护场景去掉 HardMerge 路径。
- `public-read-only-demo`：只读演示场景不再列举已删除的两个 merge SSE 路径。

## Impact

- 用户可见：版块态势页「更多」菜单不再有「标签合并」入口；`TagMergePreview` 弹层消失；`/api/topic-tags/merge*`、`/api/embedding/merge-reembedding/*`、`POST /api/topic-tags/merge` 返回 404。
- 数据：部署重启时迁移 DROP `tag_merge_suggestions`（15,300 行自动建议）与 `merge_reembedding_queues`（0 行）；不可逆，用户已明确同意。无其他表数据变化、无需手动操作。
- 部署：需要后端重启（跑迁移）+ 前端静态产物重铺；按用户单独许可执行。
- 其它：不改辅助标签 alias 合并、标签搜索、常规 embedding/tag 队列与其它 active change 脏文件。
