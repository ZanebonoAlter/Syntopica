# queue-helper-kit Specification

## Purpose

TBD - created by archiving change extract-queue-base-helpers. Update Purpose after archive.

## Requirements

### Requirement: 队列公共 helper 单一实现
本 change 收敛的重复逻辑（3 处分钟指数退避、`detection_jobs`/`firecrawl_jobs`/`tag_jobs` Claim 内的过期租约回收与耗尽置 failed、`firecrawl_jobs`/`tag_jobs` 的 `Stats` 计数循环）MUST 由 `internal/platform/queueutil` 的单一实现承担；这 3 套队列的调用方 MUST NOT 再各自内联同样的 SQL 或字面公式。其它队列（`translation_jobs` / `embedding_queues` / `merge_reembedding_queues`）不在本要求范围。

#### Scenario: 退避公式与边界保持不变
- **WHEN** 对 `BackoffMinute(attempt)` 传入 attempt = 0、1、2、3、4、5、6、100
- **THEN** 返回分别为 1m、1m、2m、4m、8m、16m、16m、16m（`attempt <= 1` 归一到 1m；`min(2^min(attempt-1,4), 30m)` 分钟）

#### Scenario: 过期租约回收 SQL 与改前一致
- **WHEN** 表内存在 `status='leased'` 且 `lease_expires_at <= now`、`status='leased'` 且 `lease_expires_at > now`、`lease_expires_at IS NULL` 的行
- **THEN** 仅第一类被更新为 `status='pending'` 且 `leased_at IS NULL`、`lease_expires_at IS NULL`，其余行零变化

#### Scenario: 耗尽条目置 failed SQL 与改前一致
- **WHEN** 表内存在 `status='pending'` 且 `attempt_count >= max_attempts` 与未达上限的行
- **THEN** 仅前者被更新为 `status='failed'` 且 `available_at = now`，其余列与行零变化

#### Scenario: Stats 计数结果与报错文案不变
- **WHEN** 分别对有数据的 `firecrawl_jobs` / `tag_jobs` 表调用 `Stats()`
- **THEN** 返回的 `pending`/`leased`/`failed` 三个键计数与改前逐项相同；查库失败时错误文案分别仍以 `count <key> firecrawl jobs:` / `count <key> tag jobs:` 开头

#### Scenario: 非目标不动
- **WHEN** 检查本 change 的 diff
- **THEN** `translation_jobs` / `embedding_queues` / `merge_reembedding_queues` 队列文件、启动残留重置函数（`ResetStale*`）、表结构/索引/迁移、retention 清理名单与一切 `firecrawl*` 命名零变化
