# verify.md — retire-tag-merge

日期：2026-12-18 · 标签合并功能下线（前端 UI/入口、后端 API/扫描评估/队列/建议写入、两张表 DROP 迁移、文档与 spec）。需部署（后端重启跑迁移 + 前端静态重铺），部署需用户许可。

## 变更面（本 change 文件；不含其它会话脏文件）

- 后端删除：`internal/tagmanagement/handler/{tag_merge_preview_handler.go,merge_reembedding_queue_handler.go,merge_reembedding_queue_test.go}`、`service/merge/` 整目录、`service/core/{merge_reembedding_queue.go,merge_suggestions.go,hard_merge.go,hard_merge_test.go,merge_tags_reembedding_test.go}`、`models/merge_reembedding_queue.go`、`models/tag_models.go` 的 `TagMergeSuggestion`。
- 后端修改：`tagmanagement/{routes.go,wire.go}`、`service/service.go`、`service/core/{workers.go,embedding.go,tagger.go}`、`repository/repository.go`、`handler/tag_management_handler.go`（保留 `/search`）、`platform/middleware/{compress.go,compress_test.go,readonly.go,readonly_test.go}`、`platform/testutil/testutil.go`、`platform/analysispause/gate.go`、`platform/database/{retire_tag_merge_migration.go,retire_tag_merge_migration_test.go,postgres_migrations.go,constraints_test.go}`、`docker-compose.pg.yml` 注释、`service/core/seed_helpers_test.go`（新）、`handler/auxiliary_label_backfill_test.go`、`service/core/embedding_queue_batch_test.go`。
- 前端删除：`app/api/tagMergePreview.ts(+test)`、`features/tags/composables/useTagMergePreview.ts`、`features/tags/components/{TagMergePreview,TagMergeGroup}.vue`、`app/types/tagMerge.ts`。
- 前端修改：`BoardRadarMasthead.vue(+test)`、`BoardRadarGovernance.vue`、`BoardRadarView.test.ts`、`useTagsPage.ts`。
- 脚本：`scripts/db/backup-key-tables.sh`、`backup-key-tables.smoke.sh`（仅删 `merge_reembedding_queues` 行 + 计数 12→11 同步）。
- 文档（19 个 md）：`docs/reference/api/{tag-ops,_index,schedulers}.md`、`flow/{semantic-board,scheduler}.md`、`database/{_index,DATA_LIFECYCLE,RESTORE,SCHEMA_CHANGELOG}.md`、`database/tables/{_conventions,embeddings,topic-tags}.md`、`architecture/{backend,frontend,overview,runtime,ui-navigation}.md`、`configuration.md`、`deployment.md`（仅 del merge 词 hunk，其它会话改动未碰）。
- spec delta：`specs/tag-merge-retirement/spec.md`（新）、`specs/auxiliary-label/spec.md`（REMOVED 8 条）、`specs/tagging/spec.md`（MODIFIED 包结构/ref_count + 状态机/跨片去重/worker lifecycle）、`specs/public-read-only-demo/spec.md`（MODIFIED）。
- 其它会话脏文件（`docs/README.md`、`docs/reference/flow/{ai-summary,reading,home-pipeline}.md`、`docs/reference/standard/frontend/*`、`front/app/features/home/*`、`scripts/db/backup-watch.sh`、其它 change 目录等）未纳入本 change 提交。

## 验证输出

| 检查 | 结果 |
|---|---|
| 残留守卫 grep（`merge-preview`/`merge-with-name`/`merge-reembedding`/`TagMergePreview`/`TagMergeGroup`/`useTagMergePreview`/`tagMergePreview`/`radar-more-merge`/`HardMergeTags`/`MergeReembeddingQueue`/`TagMergeSuggestion`/`RecordMergeSuggestions`；排除归档/本 change/docs/srs） | 生产代码与配置 **0 命中**；剩余仅历史归档与主 spec（另有其它会话脏的 `standard/frontend/layout.md` 未碰） |
| `go vet` 受影响包（database、middleware、testutil、analysispause、tagmanagement/...、archtest） | 通过（首次暴露 3 个测试编译问题，见 review R-1，修复后通过） |
| `go test -short -count=1 -p 2`（database、middleware、testutil、analysispause、tagmanagement/...、archtest） | 全部 ok（database 0.122s、middleware 0.016s、testutil 0.057s、tagmanagement/handler 0.987s、repository 0.044s、models 0.055s、service/core 0.167s 等） |
| `go test -count=1 -p 2 -run 'TestRetireTagMergeMigration\|TestPostgresMigrations' ./internal/platform/database` | ok 32.101s（真 PG testcontainer，含新迁移注册/DROP/幂等） |
| `go test -count=1 -p 2 ./internal/tagmanagement/service/core` | 首次失败：既有 fake map 并发写（review R-2）→ 加 mutex 后重跑 ok 30.367s；后续 testcontainer 已清理回基线 1 |
| `go build ./...` | 通过（BUILD_RC=0） |
| `pnpm lint` | 0 errors（5 条既有 warning，均非本 change 文件） |
| `pnpm exec nuxi typecheck`（`NODE_OPTIONS=--max-old-space-size=4096`） | 通过 RC=0（默认 heap 在本次并发负载下 OOM，加 heap 后过） |
| `pnpm test:unit app/features/tags/components/console/{BoardRadarMasthead,BoardRadarView,BoardRadarStatusBlock}.test.ts app/components/ui/primitives-contract.test.ts --maxWorkers=2` | 4 files / 143 tests passed（9.55s） |
| `pnpm build`（`NODE_OPTIONS=--max-old-space-size=4096`） | 通过（`.output` 18:24 刷新，产物 grep merge 入口 0 命中；首次默认 heap OOM） |
| `doc-impact.sh verify openspec/changes/retire-tag-merge` | 通过（声明: flow, api, database, architecture；文件 19 个） |
| `check-standards.sh --change retire-tag-merge` | 通过 430 / 失败 0 / 警告 4（warn 为其它会话并发脏文件等） |
| `gofmt` 目标文件 | 干净 |
| 容器回收 | 每次 testcontainers 跑完按创建时间确认并 rm，最终 `docker ps -aq` 回基线 1（`syntopica-postgres`） |

## 待部署步骤（需用户明确说「部署」）

1. `env -u GOMAXPROCS -u GOFLAGS bash scripts/dev/start-dev.sh back --restart` → 后端跑 `20261218_0001` 迁移，启动日志无 merge worker；`/health` 200。
2. ✅ 真库只读核对（2026-12-18 20:05）：`pg_tables` 中 `tag_merge_suggestions` / `merge_reembedding_queues` 均已不存在（count=0），`schema_migrations` 有 `20261218_0001` 且为最新。
3. `bash scripts/dev/deploy-frontend.sh` 重铺静态产物（如果走静态托管）；首页/版块态势「更多」菜单确认无「标签合并」入口。
4. 完成后方可勾 tasks 5.2 并归档提交。
