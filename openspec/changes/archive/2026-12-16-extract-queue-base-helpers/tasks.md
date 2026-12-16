## 1. 新包 `platform/queueutil` → G1

- [x] 1.1 新增 `backend-go/internal/platform/queueutil/queue.go`：`BackoffMinute(attempt int) time.Duration`（`attempt <= 1 → 1m`；否则 `min(2^min(attempt-1,4), 30m)` 分钟），只 import `time`。
- [x] 1.2 同文件新增 `ReclaimExpiredLeases(tx *gorm.DB, model any, leasedStatus, pendingStatus string, now time.Time) error`：条件 `status = ? AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?`，`Updates(map[string]any{"status": pendingStatus, "leased_at": nil, "lease_expires_at": nil})`。
- [x] 1.3 同文件新增 `FailExhaustedPending(tx *gorm.DB, model any, pendingStatus, failedStatus string, now time.Time) error`：条件 `status = ? AND attempt_count >= max_attempts`，`Updates(map[string]any{"status": failedStatus, "available_at": now})`。
- [x] 1.4 同文件新增 `CountJobStatuses(db *gorm.DB, model any, label string, statuses map[string]string) (map[string]int64, error)`：逐状态 `Count`，报错 `fmt.Errorf("count %s %s: %w", key, label, err)`；只 import `fmt`/`time`/`gorm`。

## 2. 把 3 套同构队列的重复改调 helper → G1 G2

- [x] 2.1 `reader/repository/detection_job_queue.go` `Claim`：前两段 Updates 改调 `ReclaimExpiredLeases(tx, &models.DetectionJob{}, string(models.JobStatusLeased), string(models.JobStatusPending), now)` 与 `FailExhaustedPending(tx, &models.DetectionJob{}, string(models.JobStatusPending), string(models.JobStatusFailed), now)`；排序/limit/CAS/nil 守卫不动。
- [x] 2.2 `reader/repository/firecrawl_job_queue.go` `Claim` 同上；`Stats()` 改调 `CountJobStatuses(q.db, &models.FirecrawlJob{}, "firecrawl jobs", map[string]string{"pending": ..., "leased": ..., "failed": ...})`（保留外层错误换行语义与原 3 键结果）。
- [x] 2.3 `tagmanagement/repository/tag_job_queue.go` `Claim` 同上；`Stats()` 改调 `CountJobStatuses(q.db, &models.TagJob{}, "tag jobs", ...)`。

## 3. 测试 → G1 G2

- [x] 3.1 新增 `platform/queueutil/queue_test.go`：`BackoffMinute` 边界（0/1/2/3/4/5/6/100 → 1m/1m/2m/4m/8m/16m/16m/16m）；用 sqlite 内存库验证 `ReclaimExpiredLeases` 只更新过期 leased 行（`lease_expires_at > now` 与 `IS NULL` 行不动）、`FailExhaustedPending` 只更新 `attempt_count >= max_attempts` 的 pending 行、`CountJobStatuses` 计数与 `label` 报错文案（用关闭/缺表触发错误路径）。
- [x] 3.2 运行受影响包测试（`GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/queueutil/ ./internal/reader/repository/ ./internal/reader/service/ ./internal/tagmanagement/repository/ ./internal/tagmanagement/service/core/ ./internal/admin/scheduler/`）并 `golangci-lint`/`go vet` 同包；确认三处 `failureBackoff` 方法/函数包装行为不变（有既有测试覆盖）。

## 4. 文档 → G1

- [x] 4.1 `docs/reference/standard/backend/package-layout.md` platform 清单补 `queueutil`（与 vecutil 同位置风格）。

## 5. Review → G1 G2

- [x] 5.1 派 code-review 对照 spec 与 D1~D4：逐条核对 SQL 条件/Updates map 与改前逐字一致、`Stats` 报错文案一致、`BackoffMinute` 序列一致、未动清单（translation/embedding/merge/ResetStale*/schema/retention/firecrawl 命名）零改动；review.md 建账收发现。（阻断 0 / 应修 0 / 建议 1 Low：R-1 已采纳，改实 tasks 3.2 文案 + design D1 依赖说明）

## 6. 验证 → G1 G2

- [x] 6.1 写 `verify.md`（改动前后片段对照、影响包测试/lint 输出、未动清单）；部署另征许可（纯 helper 去重，重启后 `/health` 与启动日志即可）。（verify.md 已写；部署待用户许可）

<!-- doc-impact: standard/backend/package-layout.md -->
