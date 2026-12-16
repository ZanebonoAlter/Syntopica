# queue-claim-skeleton Specification

## Purpose

TBD - created by archiving change extract-queue-claim-skeleton. Update Purpose after archive.

## Requirements

### Requirement: 同构队列领取与收尾骨架单一实现
`detection_jobs` / `firecrawl_jobs` / `tag_jobs` 三个同构仓库队列的领取事务主体（回收过期租约 → 耗尽置 failed → 按队列排序查 due pending → 逐条 CAS 置 leased 并写租约）与 `MarkCompleted` / `MarkFailed` MUST 由 `internal/platform/queueutil` 的单一泛型/helper 实现；三队列方法 MUST 只保留原签名、参数装配与委托。其它队列（`translation_jobs` / `embedding_queues` / `merge_reembedding_queues`）与三套 `Enqueue` 不在本要求范围。

#### Scenario: 三队列 Claim 排序与 CAS 语义不变
- **WHEN** 三个队列的 `Claim(limit, lease)` 被调用
- **THEN** detection 与 tag_job 仍按 `priority DESC, created_at DESC` 领取、firecrawl 仍按 `priority DESC, available_at ASC, id ASC` 领取；只取 `status='pending' AND available_at <= now` 的前 `limit` 条；逐条 `WHERE id=? AND status='pending'` 更新为 `status='leased'`、`attempt_count=attempt_count+1`、`leased_at=now`、`lease_expires_at=now+lease`；RowsAffected=0 的条目跳过不返回；返回的条目 `Status/AttemptCount/LeasedAt/LeaseExpiresAt` 与更新一致

#### Scenario: Claim 前置步骤与守卫顺序不变
- **WHEN** `limit<=0` 或（仅 detection）队列/数据库句柄为空时调用 `Claim`
- **THEN** `limit<=0` 先返回空切片且 `err=nil`；detection 在 `limit>0` 且句柄为空时返回 `nil, gorm.ErrInvalidDB`（顺序与改前相同）；firecrawl/tag_job 无空守卫保持原行为；正常路径事务内先执行过期租约回收与耗尽置 failed，再查询待领取条目

#### Scenario: MarkCompleted 收尾字段不变
- **WHEN** 对任一队列调用 `MarkCompleted(jobID)`
- **THEN** 该行 `status='completed'`、`leased_at=NULL`、`lease_expires_at=NULL`、`last_error=''`；其它列与行零变化；detection 空句柄仍返回 `gorm.ErrInvalidDB`

#### Scenario: MarkFailed 退避与达上限终止不变
- **WHEN** 对 pending 中 `attempt_count < max_attempts` 或 `attempt_count >= max_attempts` 的作业调用 `MarkFailed(job, errMsg, backoff)`
- **THEN** 未达上限：`status='pending'`、租约列 NULL、`last_error=errMsg`、`available_at≈time.Now().Add(backoff)`；已达上限：`status='failed'`、`available_at≈time.Now()`、租约列 NULL、`last_error=errMsg`；两次时间取值点与改前一致；detection 空句柄仍返回 `gorm.ErrInvalidDB`

#### Scenario: 非目标不动
- **WHEN** 检查本 change 的 diff
- **THEN** 三套 `Enqueue`、`translation_jobs` / `embedding_queues` / `merge_reembedding_queues` 队列、`ResetStale*`、`Stats`/`BackoffMinute` 实现、表结构/索引/迁移/retention、一切 `firecrawl*` 命名零变化
