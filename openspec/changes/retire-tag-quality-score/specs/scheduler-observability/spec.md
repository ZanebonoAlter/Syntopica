## MODIFIED Requirements

### Requirement: 所有调度器持久化执行结果
全部调度器（以 `runtime.go` 注册清单为准，含 `topic_tag_maintenance`，不含已下线的 `tag_quality_score`）SHALL 在执行后将 `JobResult`（含 `Data` 计数与 `Summary`）写入 `scheduler_tasks.last_execution_result` 字段。SHALL NOT 有任何调度器在注册时缺少持久化配置。

#### Scenario: log_cleanup 结果持久化
- **WHEN** `log_cleanup` 调度器执行完成，删除了 42 条 `ai_call_logs` 和 10 条 `otel_spans`
- **THEN** `scheduler_tasks` 中 `log_cleanup` 行的 `last_execution_result` 包含 `last_ai_call_logs_deleted=42`、`last_otel_spans_deleted=10`

#### Scenario: aux_label_cleanup 结果持久化
- **WHEN** `aux_label_cleanup` 执行完成，禁用了 5 个辅助标签
- **THEN** 对应 `scheduler_tasks` 行的 `last_execution_result` 包含 `affected_count=5`

#### Scenario: blocked_article_recovery 结果持久化
- **WHEN** `blocked_article_recovery` 执行完成，恢复了 3 篇文章
- **THEN** 对应 `scheduler_tasks` 行的 `last_execution_result` 包含 `recovered_count=3`

#### Scenario: firecrawl 结果持久化
- **WHEN** `firecrawl` 执行完成，处理了 8 个任务（6 成功 2 失败）
- **THEN** 对应 `scheduler_tasks` 行的 `last_execution_result` 包含 `completed=6, failed=2, total=8`

#### Scenario: 重启后仍可见上次结果
- **WHEN** `log_cleanup` 执行后服务重启，前端再次加载调度器状态
- **THEN** `last_execution_result` 仍显示上次清理计数（SHALL NOT 因重启丢失）

#### Scenario: topic_tag_maintenance 结果持久化
- **WHEN** `topic_tag_maintenance` 执行完成，对账更新了 122 个标签的 feed_count、3 个辅助标签的 ref_count，删除 0 个孤儿
- **THEN** 对应 `scheduler_tasks` 行的 `last_execution_result` 包含 `feed_count_updated=122`、`ref_count_updated=3`、`orphan_aux_deleted=0`；若某步失败，同条结果含对应的 `<step>_error`，任务状态仍为 success
