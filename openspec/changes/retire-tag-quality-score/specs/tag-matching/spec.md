## MODIFIED Requirements

### Requirement: 所有 tagmanagement 测试迁移到 Postgres

<!-- from: tag-embedding-management (2026-08-22 analysis-remediation) -->
<!-- kind: impl -->

`internal/tagmanagement/` 下全部 12 个测试文件 SHALL 使用 `testutil.SetupTestDB(t)` 替代各自的 SQLite setup 函数。其中 11 个直接 import `glebarez/sqlite`，另 1 个（`semantic_board_backfill_test.go`）间接复用即将删除的 `setupSemanticBoardMatchingTestDB`。迁移文件列表：

- `repository/tagger_embedding_test.go`
- `repository/tag_job_queue_test.go`
- `service/core/embedding_test.go`
- `service/core/metadata_test.go`
- `service/core/hard_merge_test.go`
- `service/core/merge_tags_reembedding_test.go`
- `service/auxlabel/auxiliary_label_service_test.go`
- `service/board/semantic_board_matching_test.go`
- `service/board/semantic_board_upgrade_test.go`
- `service/board/semantic_board_backfill_test.go`
- `handler/semantic_board_handler_test.go`
- `handler/merge_reembedding_queue_test.go`

#### Scenario: 迁移后的测试文件不引用 glebarez/sqlite

- **WHEN** 检查上述文件的 import 声明
- **THEN** 不存在 `"github.com/glebarez/sqlite"` 导入

#### Scenario: 迁移后的测试在 Postgres 下全部通过

- **WHEN** Docker Postgres 运行且执行 `go test ./internal/tagmanagement/... -v`
- **THEN** 上述所有文件中的测试通过

