## Context

三套同构仓库队列（`reader/repository/detection_job_queue.go:206`、`reader/repository/firecrawl_job_queue.go:50`、`tagmanagement/repository/tag_job_queue.go:161`）第一刀 A 已把 Claim 前两段（回收过期租约、耗尽置 failed）、Stats 与退避公式收进 `queueutil`。剩下 `Claim` 主体（每份约 60～70 行）、`MarkCompleted`（约 10 行）、`MarkFailed`（约 18 行）仍逐字重复，仅 model、状态常量、排序键与 detection 独有的空 db 守卫有差异。

三张表的作业字段一致（`ID/ArticleID/Status/Priority/AttemptCount/MaxAttempts/AvailableAt/LeasedAt/LeaseExpiresAt/LastError/CreatedAt/UpdatedAt`），tag_job 多两个快照列、detection 多业务列，均不参与 Claim/Mark SQL 写入。`translation_jobs` 有 fencing/文章状态联动、`embedding_queues` 无租约走 SKIP LOCKED、`merge_reembedding_queues` 单条 CAS，均不在范围。

## Goals / Non-Goals

- G1 三队列 Claim/MarkCompleted/MarkFailed 收敛到 `queueutil` 公共骨架，排序/守卫/CAS/租约/时间语义逐字不变。
- G2 Enqueue、其它队列、schema/索引/迁移/重置/Stats/backoff/命名零变化。
- N1 不统一排序与 Enqueue；N2 不改空守卫差异；N3 不碰其它队列；N4 不加依赖。

## Decisions

### D1. `queueutil.ClaimJobs[T]` 泛型 API + 回调装配 → G1

```go
type ClaimOptions[T any] struct {
	PendingStatus string
	LeasedStatus  string
	FailedStatus  string
	Order         []string
	ID            func(*T) uint
	OnClaimed     func(job *T, now, leaseExpiry time.Time)
}

func ClaimJobs[T any](db *gorm.DB, model any, limit int, lease time.Duration, opts ClaimOptions[T]) ([]T, error)
```

- **实现约束**：
  1. `if limit <= 0 { return []T{}, nil }`（与三处原实现相同，非 nil 空切片）。
  2. `now := time.Now()`；`db.Transaction(func(tx *gorm.DB) error { ... })`。
  3. 事务内严格顺序：`ReclaimExpiredLeases(tx, model, opts.LeasedStatus, opts.PendingStatus, now)` → `FailExhaustedPending(tx, model, opts.PendingStatus, opts.FailedStatus, now)` → `q := tx.Model(model).Where("status = ? AND available_at <= ?", opts.PendingStatus, now)`；按 `opts.Order` 逐项 `.Order(clause)`；`.Limit(limit).Find(&jobs)`。
  4. `leaseExpiry := now.Add(lease)`；循环 `for i := range jobs`：`jobID := opts.ID(&jobs[i])`；`tx.Model(model).Where("id = ? AND status = ?", jobID, opts.PendingStatus).Updates(map[string]any{"status": opts.LeasedStatus, "attempt_count": gorm.Expr("attempt_count + 1"), "leased_at": now, "lease_expires_at": leaseExpiry})`；出错返回错误；`RowsAffected == 0` continue；否则 `opts.OnClaimed(&jobs[i], now, leaseExpiry)` 并 append 到 claimed；`jobs = claimed`。
  5. 返回 `jobs, err`（事务出错保持原行为返回已填充的 jobs 与 err）。
- **为什么回调而不是给 models 加方法/嵌入公共 struct**：models 白名单与 JSON/schema 不碰；按队列传 `Order`（firecrawl 与 detection/tag 不同）与 `OnClaimed`（写回三个字段）最小侵入，调用方仅多 ~10 行选项装配而删去整个事务体。
- **守卫位置**：`limit<=0` 由 helper 处理；但 detection 原实现是 `limit<=0` 先于空句柄检查，所以 detection wrapper 必须先 `if limit <= 0 { return []models.DetectionJob{}, nil }` 再 `if q == nil || q.db == nil { return nil, gorm.ErrInvalidDB }`，然后才调 helper；firecrawl/tag_job 无空守卫，直接 `return queueutil.ClaimJobs(...)`（helper 内 `limit<=0` 返回空）。参数 `model` 传 `&models.X{}` 类型；wrapper 的 `Claim` 方法名/签名不变。

### D2. `MarkJobCompleted` / `MarkJobFailed` 共享收尾 helper → G1

```go
func MarkJobCompleted(db *gorm.DB, model any, jobID uint, completedStatus string) error
func MarkJobFailed(db *gorm.DB, model any, jobID uint, attemptCount, maxAttempts int, errMsg string, backoff time.Duration, pendingStatus, failedStatus string) error
```

- `MarkJobCompleted`：`db.Model(model).Where("id = ?", jobID).Updates(map[string]any{"status": completedStatus, "leased_at": nil, "lease_expires_at": nil, "last_error": ""}).Error`（逐字沿用）。
- `MarkJobFailed`：`status := pendingStatus; availableAt := time.Now().Add(backoff); updates := map[string]any{"status": status, "leased_at": nil, "lease_expires_at": nil, "last_error": errMsg, "available_at": availableAt}`；若 `attemptCount >= maxAttempts` 则 `updates["status"]=failedStatus; updates["available_at"]=time.Now()`；`db.Model(model).Where("id = ?", jobID).Updates(updates).Error`。保留原两次 `time.Now()` 调用点，不合并成一个变量。
- Wrappers 守卫保留：detection `MarkCompleted`/`MarkFailed` 保留 `if q == nil || q.db == nil { return gorm.ErrInvalidDB }` 在最前；firecrawl/tag_job 无守卫原样；wrapper 从入参 job 取 `job.ID/AttemptCount/MaxAttempts` 传给 helper。

### D3. 范围与不动清单 → G2

- **不动** `Enqueue`（detection/tag 的唯一索引冲突合并与 firecrawl 事务查重语义不同）、三个队列的排序键、limit 与事务边界、`Stats()`/`BackoffMinute` 调用、`ResetStale*`（B2 归属）。
- **不动** translation_jobs / embedding_queues / merge_reembedding_queues、schema/索引/迁移/retention、firecrawl 命名。
- **不动** `docs/reference/flow/*` 行为契约（纯内部骨架去重，无对外行为变化）。
- 记录 TODO 但不修：三队列 `MarkCompleted`/`MarkFailed` 及 tag_job 回收/耗尽接线缺测试（review R-1 旧账），本 change 的测试任务补接线回归以防本次换骨后静默错。

### D4. 测试设计 → G1

- `queueutil/claim_test.go`（sqlite 内存库 + 本地 `testJob` struct）：
  - ClaimJobs：排序（priority DESC, created_at DESC 或自定义 Order）、只取 `pending && available_at<=now`、limit、过期租约被回收后参与领取、耗尽行置 failed 不参与领取、CAS 后字段（Status/AttemptCount/LeasedAt/LeaseExpiresAt）经 OnClaimed 写回、limit<=0 返回空非 nil。
  - MarkJobCompleted / MarkJobFailed：普通与达上限分支、清租约、last_error、available_at 时间窗口；空/缺表报错路径可选。
- 三仓储测试补接线回归（各自既有 sqlite/PG 风格，放对应 *_queue_test.go）：
  - detection：Claim 排序/租约写回、MarkCompleted/MarkFailed、nil db → ErrInvalidDB（原有测试若已覆盖则补缺）。
  - firecrawl：Claim 排序（available_at/id）与 Mark 收尾。
  - tag_job：Claim 回收/耗尽/排序、MarkCompleted/MarkFailed。
- 只跑影响包，不用 `go test ./...`。

## Open Questions

无。
