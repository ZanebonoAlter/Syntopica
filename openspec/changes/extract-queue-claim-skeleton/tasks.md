## 1. 新公共骨架 `platform/queueutil/claim.go` → G1

- [x] 1.1 定义 `ClaimOptions[T any]`（`PendingStatus`、`LeasedStatus`、`FailedStatus`、`Order []string`、`ID func(*T) uint`、`OnClaimed func(*T, now, leaseExpiry time.Time)`）与 `ClaimJobs[T any](db *gorm.DB, model any, limit int, lease time.Duration, opts ClaimOptions[T]) ([]T, error)`：`limit<=0` 返空切片；事务内 `ReclaimExpiredLeases` → `FailExhaustedPending` → 按 `opts.Order` 排序查询 due pending（limit）→ 逐条 CAS 更新（leased/attempt_count+1/leased_at/lease_expires_at；RowsAffected=0 跳过）→ `OnClaimed` 写回；返回 `jobs, err`。
- [x] 1.2 新增 `MarkJobCompleted(db, model, jobID, completedStatus) error`（status completed、租约列 nil、`last_error=""`）与 `MarkJobFailed(db, model, jobID, attemptCount, maxAttempts, errMsg, backoff, pendingStatus, failedStatus) error`（未达上限 pending + available_at=now+backoff；达上限 failed + available_at=time.Now()；保留两次独立 `time.Now()`）；只依赖 `time`/`gorm.io/gorm`。

## 2. 三队列改薄委托 → G1 G2

- [x] 2.1 `reader/repository/detection_job_queue.go`：`Claim` 保留 `limit<=0 → []models.DetectionJob{}, nil`、空句柄 `gorm.ErrInvalidDB` 守卫后调 `ClaimJobs`（Order `priority DESC, created_at DESC`）；`MarkCompleted`/`MarkFailed` 保留空守卫后调 helper。
- [x] 2.2 `reader/repository/firecrawl_job_queue.go`：`Claim` 无守卫直接调 `ClaimJobs`（Order `priority DESC, available_at ASC, id ASC`）；`MarkCompleted`/`MarkFailed` 调 helper。
- [x] 2.3 `tagmanagement/repository/tag_job_queue.go`：`Claim` 无守卫直接调 `ClaimJobs`（Order `priority DESC, created_at DESC`）；`MarkCompleted`/`MarkFailed` 调 helper。
- [x] 2.4 不改 `Enqueue`、`Stats`、排序键以外的任何行；方法名/签名/注释/错误返回原样。

## 3. 测试 → G1 G2

- [x] 3.1 新增 `platform/queueutil/claim_test.go`（本地 testJob struct + sqlite 内存库，cleanup 关库）：ClaimJobs 排序/due 过滤/limit/回收后领取/耗尽不领取/租约字段与 OnClaimed 写回/limit<=0 空切片；MarkJobCompleted 与 MarkJobFailed 两分支断言。
- [x] 3.2 三队列接线回归（各自既有测试风格）：detection 的 Claim 排序+租约写回+空守卫与 Mark 两方法；firecrawl 的 Claim 排序（available_at/id）+ Mark 两方法；tag_job 的 Claim 回收/耗尽/排序 + Mark 两方法（旧账 R-1 涉及的 tag 回收/耗尽接线一并钉住）。
- [x] 3.3 跑影响包测试：负载闸后 `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/queueutil/ ./internal/reader/repository/ ./internal/tagmanagement/repository/` 全绿；`golangci-lint`/`go vet` 同包 0 issues；`go build ./...` 通过；若起 PG 容器测后 `docker ps -aq` 回到 1。

## 4. 文档 → G2

- [x] 4.1 无文档改动：`package-layout.md` 已在上一刀补 `queueutil`；flow 行为契约不动。

<!-- doc-impact: none(纯内部重构，无对外行为变化) -->

## 5. Review → G1 G2

- [x] 5.1 派 code-review 对照 spec 与 D1~D4：逐条核对三队列排序/守卫顺序/守卫差异/CAS/租约/时间/错误与改前一致，未动清单（Enqueue、其它队列、ResetStale*、Stats/backoff、schema/迁移/retention、firecrawl 命名）零变化；review.md 建账收发现。（阻断 0 / 应修 0 / 建议 2 Low 均已修：注释悬空 + CAS 跳过测试）

## 6. 验证 → G1 G2

- [x] 6.1 写 `verify.md`（改动前后片段对照、测试/lint 输出、未动清单）；部署另征许可（纯骨架去重，重启后 `/health` 与启动日志即可）。（verify.md 已写；部署待用户许可）
