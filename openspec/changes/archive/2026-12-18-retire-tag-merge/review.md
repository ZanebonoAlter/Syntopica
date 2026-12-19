# review.md — retire-tag-merge

审查范围：本 change 全量 diff（后端 25+ 删除/修改、前端 9 删除/修改、迁移与测试、脚本、19 份文档与 spec delta）；核对红线边界（保留 `/topic-tags/search`、辅助标签 alias 合并、常规 embedding/tag 队列；历史迁移不改；其它会话脏文件不动）与测试证据。实现由 impl-medium 子线程完成，主线程复核并补修验证问题。

### R-1 2026-12-18【Medium】删除 merge 测试后残留 3 处测试编译/协程问题

- **状态**：已修复
- **位置**：`backend-go/internal/platform/middleware/compress_test.go`、`backend-go/internal/tagmanagement/handler/auxiliary_label_backfill_test.go`、`backend-go/internal/tagmanagement/service/core/embedding_queue_batch_test.go`
- **问题**：删掉 merge 专属源文件/测试后：① `compress_test.go` 子测引用已移除的 `streamingPaths` 编译失败；② `decodeResponseBody` 原是已删 `merge_reembedding_queue_test.go` 的 helper，被 `auxiliary_label_backfill_test.go` 继续调用导致 undefined；③ `seedTag`/`seedArticle`/`seedFeed` 原是已删 `hard_merge_test.go` 的 helper，被 `edge_gc_test.go` 继续调用导致 undefined。
- **证据**：`go vet` 报 `compress_test.go:135 undefined streamingPaths`、`auxiliary_label_backfill_test.go:55 undefined decodeResponseBody`、`edge_gc_test.go:64 undefined seedArticle`；`git grep HEAD` 显示 helper 原定义在被删测试文件内。
- **修复说明**：删除 `streamingPaths` 子测；`decodeResponseBody` 移入 `auxiliary_label_backfill_test.go`；三个 seed helper 移入 `service/core/seed_helpers_test.go`；`go vet` 受影响包通过。

### R-2 2026-12-18【Medium】`service/core` 并发 worker 测试在真 PG 下触发 fake map 并发写

- **状态**：已修复
- **位置**：`backend-go/internal/tagmanagement/service/core/embedding_queue_batch_test.go:20-27`
- **问题**：`TestEmbeddingQueueWorkerConcurrencyCap` 启动 4 个 embedding worker 并发调用 `fakeBatchEmbedder.GenerateEmbeddingsBatch`，该 fake 无锁向 `batchCalls` map 写入，Go runtime 报 `fatal error: concurrent map writes`（退出码 1）。属既有测试 fake 线程安全缺陷，本次真 PG 验证暴露。
- **证据**：非 short 跑 `./internal/tagmanagement/service/core` 输出 `fatal ... internal/runtime/maps.fatal` 栈指向 `embedding_queue_batch_test.go:26`（goroutine 4679 `EmbeddingQueueService.worker → processTasks → blockingBatchEmbedder → fakeBatchEmbedder`）。
- **修复说明**：给 `fakeBatchEmbedder` 加 `sync.Mutex` 保护 `batchCalls` 写入；该包全量真 PG 重跑 `ok ... 30.367s`，`-short` 0.167s 通过。

### R-3 2026-12-18【Low】doc-impact verify 对 tasks.md 花括号路径误判

- **状态**：已修复
- **位置**：`openspec/changes/retire-tag-merge/tasks.md` §4.1
- **问题**：`doc-impact.sh` 从「## 4. 文档」checkbox 抽取所有反引号 `.md` 路径，`docs/reference/architecture/{map,overview}.md` 这类花括号缩写被当成不存在文件 → 2 FAIL。
- **证据**：`doc-impact.sh verify` 报 `声明的文档不存在: docs/reference/architecture/{map,overview}.md`、`.../tables/{_index.md,...}`。
- **修复说明**：把 §4.1 展开为真实存在的 19 个 md 路径清单；复跑 `doc-impact.sh verify` 通过（声明: flow, api, database, architecture  文件:19 个）。

## 目标对账

- G1：到了 —— 部署后实测旧 merge 路由 3 条均 404、`/api/topic-tags/search` 200；后端 merge 专用文件/接口/服务/worker/建议写入全删且生产代码残留 grep 零命中；前端合并入口与组件/API 全删且 lint 0 errors、typecheck 通过、受影响 4 个测试文件 143 用例通过、`pnpm build` 产物全新且无 merge 残留；受影响后端包 `go vet` 通过、`go test -short` 全绿、真 PG 受影响包（database 迁移测试、repository、models、service/core、handler）通过。
- G2：到了 —— 新增 `20261218_0001` 迁移 DROP `tag_merge_suggestions` 与 `merge_reembedding_queues`（`-short` 与真 PG 迁移测试均通过）、历史迁移未改、备份脚本两处已删表项、19 份文档与 4 个 spec delta 同步已对账。部署后真库表存在性核对留 §5.2，需用户授权「部署」后执行。
