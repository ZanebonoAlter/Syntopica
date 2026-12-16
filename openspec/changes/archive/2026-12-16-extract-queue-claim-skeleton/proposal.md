<!-- complexity: small -->
<!-- ui-impact: none -->
<!-- diagrams: none(纯后端队列骨架去重，无链路/数据流/前端变化) -->
<!-- intent: pinned -->

## Why

B4 第一刀 A 已归档（`platform/queueutil` 的退避公式、租约回收、耗尽置 failed、Stats 已共享）。三个同构仓库队列（`detection_jobs` / `firecrawl_jobs` / `tag_jobs`）的 `Claim` 事务主体、`MarkCompleted`、`MarkFailed` 仍各自写了一遍：领取 due 任务、逐条 CAS 抢占（attempt_count+1 + 租约列）、清租约收尾、失败退避/达上限终止。

三份实现除 model、状态常量、排序键与 detection 独有的空 db 守卫外逐字相同。本 change 做 B4 第二刀：抽 `ClaimJobs[T]` 泛型骨架与 `MarkJobCompleted` / `MarkJobFailed` helper，三队列改薄委托；排序、守卫、Enqueue 语义和其余队列一律不动。

## What Changes

- `backend-go/internal/platform/queueutil` 新增：
  - `ClaimOptions[T]`（`PendingStatus`、`LeasedStatus`、`FailedStatus`、`Order []string`、`ID func(*T) uint`、`OnClaimed func(*T, now, leaseExpiry time.Time)`）
  - `ClaimJobs[T any](db *gorm.DB, model any, limit int, lease time.Duration, opts ClaimOptions[T]) ([]T, error)`：`limit<=0` 返回空切片；事务内按序执行 `ReclaimExpiredLeases` → `FailExhaustedPending` → 查询 due pending（按 `opts.Order` 排序、limit）→ 逐条 CAS（`id=? AND status=pending` 更新 leased/attempt_count+1/leased_at/lease_expires_at；RowsAffected=0 跳过）→ `OnClaimed` 写回字段。
  - `MarkJobCompleted(db, model, jobID, completedStatus) error`：按 id 置 completed、清空租约与 `last_error`。
  - `MarkJobFailed(db, model, jobID, attemptCount, maxAttempts, errMsg, backoff, pendingStatus, failedStatus) error`：按 id 写 pending + 清租约 + `last_error` + `available_at=time.Now().Add(backoff)`；`attemptCount>=maxAttempts` 时改 failed + `available_at=time.Now()`（保留两次 `time.Now()` 独立取值）。
- 三队列改薄委托（保留方法名、签名、排序、守卫顺序与错误返回）：
  - `internal/reader/repository/detection_job_queue.go`：保留 `limit<=0` 先返空、空 db 守卫返 `gorm.ErrInvalidDB`；排序 `priority DESC, created_at DESC`。
  - `internal/reader/repository/firecrawl_job_queue.go`：无空守卫；排序 `priority DESC, available_at ASC, id ASC`。
  - `internal/tagmanagement/repository/tag_job_queue.go`：无空守卫；排序 `priority DESC, created_at DESC`。
- 测试：`queueutil/claim_test.go` 用本地测试 struct + sqlite 内存库钉住 ClaimJobs（排序、due 过滤、limit、租约字段、CAS/回调、回收/耗尽前置）与两个 Mark helper；三个队列测试补接线回归（各队列 Claim 排序/租约写回、MarkCompleted、MarkFailed 达上限与未达上限、detection 空守卫）。

## Capabilities

### 新增

- `queue-claim-skeleton`：三套同构队列共享的领取/收尾泛型骨架契约。

## Impact

代码：`internal/platform/queueutil/claim.go`（新）、`internal/reader/repository/{detection,firecrawl}_job_queue.go`、`internal/tagmanagement/repository/tag_job_queue.go` 及对应测试。无接口、表结构、迁移、配置、前端、文档变化。

不做：三队列 Enqueue；translation_jobs / embedding_queues / merge_reembedding_queues；启动残留重置；Stats/backoff；retention；firecrawl 命名。
