# topic-tag-maintenance Specification

## Purpose

TBD - created by archiving change move-topic-tag-maintenance-to-tagmanagement. Update Purpose after archive.

## Requirements

### Requirement: 维护写入归 tagmanagement，admin 只编排

`semantic_labels.ref_count` 重算、`topic_tags.feed_count` 重算、孤儿辅助标签清理三段维护 SQL MUST 定义在 `tagmanagement` 包内；`admin/scheduler/job_topic_tag_maintenance.go` MUST NOT 直接包含对这两张表的写 SQL，只调用 `tagmanagement.RunTopicTagMaintenance` 并透传结果。

#### Scenario: admin 侧零 SQL
- **WHEN** 在 `backend-go/internal/admin/` 非测试代码中 grep `UPDATE semantic_labels` / `UPDATE topic_tags` / `.Delete(&models.SemanticLabel`
- **THEN** 零命中

#### Scenario: SQL 原样搬家
- **WHEN** 对比搬家前后三段 SQL 字面
- **THEN** 逐字符一致（含 WHERE 条件、`IS DISTINCT FROM`、`NOT IN (SELECT ... board_composition)`、cutoff 一天）

#### Scenario: 单步失败继续
- **WHEN** 第二步 `feed_count` 重算出错
- **THEN** job 仍返回 `nil` error，`Data` 含 `feed_count_error`，第一、三步照常执行并各有计数

### Requirement: 运行时结果形状不变

job 名、注册位置、执行周期、`scheduler_tasks.last_execution_result` 的 JSON 键名、Summary 文案 MUST 与搬家前一致。

#### Scenario: data 键名不变
- **WHEN** job 执行完成
- **THEN** Data 含 `started_at` / `finished_at` / `ref_count_updated` / `feed_count_updated` / `orphan_aux_deleted`，出错时含 `<step>_error`——与改前键名完全相同

#### Scenario: Summary 不变
- **WHEN** job 执行完成
- **THEN** Summary 为 `tag maintenance (feed_count_updated=%d, orphan_aux_deleted=%d)`

#### Scenario: 注册不变
- **WHEN** 查看 `app/runtime.go` 与 `admin/wire.go`
- **THEN** `TopicTagMaintenanceJob` 的注册与别名零改动
