## Context

`admin/scheduler/job_topic_tag_maintenance.go`（91 行）每小时跑一次，三段写 SQL：① 重算 `semantic_labels.ref_count`（label_type=auxiliary）；② 重算 `topic_tags.feed_count`（两条 SQL：有文章的更新 + 无文章的归零）；③ 删孤儿辅助标签（ref_count=0、未保护、active、超 1 天、不在 board_composition）。单步失败 `recordError` 后继续下一步。上一轮 retire-tag-quality-score 把它从 8 分钟压到 2 秒。现有测试 4 个：1 个 sqlite 跑「失败继续」，3 个 PG（`-short` 跳过）。

同模式先例：`job_board_health.go:60` → `tagging.RunBoardHealthCheckupWrapped(ctx, db)`。

## Goals / Non-Goals

- G1 写入权归 tagmanagement。G2 运行时零变化。
- N1 不改 SQL。N2 不合并 gcCleanup。N3 不碰 hard_merge / feed_count 存储方式。N4 不动注册与别名。

## Decisions

### D1. 三段 SQL 整体搬进 tagmanagement/repository，门面函数收 ctx 不收 db → G1 G2

- **结论**：`tagmanagement/repository/tag_maintenance.go` 放 `ReconcileAuxRefCounts(ctx, db)`、`reconcileTopicTagFeedCounts(ctx, db)`、`DeleteOrphanAuxLabels(ctx, db)` 三个函数，SQL 字面一字不改。`tagmanagement/maintenance.go` 放 `RunTopicTagMaintenance(ctx)`：从 `tagmanagement.InitRepository` 持有的 repo 取 DB（和 `RunBoardHealthCheckupWrapped` 同款），依次调三个函数，单步失败记进 `Stats.Errors[step]` 继续，返回 Stats。
- **落点**：backend-go/internal/tagmanagement/maintenance.go、repository/tag_maintenance.go
- **取舍**：门面收 `db *gorm.DB` 参数（像 `RunBoardHealthCheckupWrapped`）更易测，但会让 admin 继续持有 DB 句柄——和 A2 盲区同类问题。收 ctx 不收 db 更干净，代价是测试要走 `InitRepository`。选后者：tagmanagement 内部测试本来就走 `InitRepository`，不多一步。

### D2. Stats 用具名结构体，admin 的 data map 键名不变 → G2

- **结论**：`TagMaintenanceStats{ RefCountUpdated, FeedCountUpdated, OrphanAuxDeleted int64; RefCountErr, FeedCountErr, OrphanAuxErr error }`。admin job 把它映射回现有 `data` 键：`ref_count_updated` / `feed_count_updated` / `orphan_aux_deleted` / `<step>_error`，`started_at` / `finished_at` 仍在 admin 填。Summary 文案 `tag maintenance (feed_count_updated=%d, orphan_aux_deleted=%d)` 不变。
- **落点**：admin/scheduler/job_topic_tag_maintenance.go
- **取舍**：让 admin 直接把 Stats 序列化进 Data 更省代码，但会改 `scheduler_tasks.last_execution_result` 的 JSON 形状（前端设置页调度器列表可能读这几个键）。零变化优先。

### D3. 测试搬家按「PG 用例跟着 SQL 走，编排用例留 admin」 → G1 G2

- **结论**：`TestTopicTagMaintenanceRefCounts` / `FeedCounts` / `FeedCountsFailure` 三个 PG 用例搬到 `tagmanagement/repository/tag_maintenance_test.go`，改成直接调三个 repository 函数（断言不变）。`TestTopicTagMaintenanceContinuesAfterFailure`（sqlite）留 admin，改为 mock：给 `tagmanagement` 加一个包级 `var runMaintenance = RunTopicTagMaintenance` 缝，测试替换它返回带 Err 的 Stats，断言 job 仍返回 nil error 且 data 含 `ref_count_error`。
- **落点**：两处测试文件
- **取舍**：不留缝的话 admin 测试要起 PG 容器才能造「单步失败」——贵。缝是 Go 惯用法，项目里 `SetSubscriptionFetcher` 等 10+ 处同款。

### D4. SQL 搬家后 admin 零 SQL → G1

- **结论**：搬家后 `admin/scheduler/job_topic_tag_maintenance.go` 不再 import `gorm.io/gorm`（除缝的类型需要）、不再有 `db.Exec` / `.Where(...).Delete`。A2 架构测试的基线不含这个文件（它是 scheduler 不是 handler），不受影响。
- **落点**：admin/scheduler/job_topic_tag_maintenance.go
- **取舍**：无。

## Risks / Trade-offs

- `tagmanagement.InitRepository` 在 admin job 首次 tick 前必须已初始化——`app/runtime.go` 的装配顺序里 tagmanagement 在 scheduler 注册之前，现有 `RunBoardHealthCheckupWrapped` 同样依赖，无新风险。
- 缝 `runMaintenance` 是包级变量，并发测试替换会串——admin 测试本就串行，且只一个用例用它。
- 回退：revert 一个提交 + 重启。
