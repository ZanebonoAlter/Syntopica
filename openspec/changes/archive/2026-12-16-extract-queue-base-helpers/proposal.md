<!-- complexity: small -->
<!-- ui-impact: none -->
<!-- diagrams: none(纯函数/单表 SQL helper 去重，无链路/数据流变化) -->
<!-- intent: pinned -->

## Why

B4 只读盘点（2026-12-16）显示 7 套队列里真正同构的是 3 套仓库队列（`detection_jobs` / `firecrawl_jobs` / `tag_jobs`）：它们各自内联了几乎逐行相同的「回收过期租约 → 耗尽置 failed」更新 SQL，`firecrawl_jobs` 与 `tag_jobs` 的 `Stats()` 计数循环完全一样，另外 3 处指数退避公式（`aiDetectionFailureBackoff` / `firecrawlFailureBackoff` / `TagQueue.failureBackoff`）字面一致。

B4 整刀 3～5 天且 4 套队列实质不同（translation 有真 fencing、embedding 无租约靠 SKIP LOCKED、merge 单条 CAS、tag_queue 只是 worker 壳）。按用户拍板先做 A 档：只抽无行为变化的公共 helper，把 3 套同构队列里重复的 SQL/公式/统计集中到一处；Claim/Mark 泛型骨架留待后续。

## What Changes

- 新增 `backend-go/internal/platform/queueutil`（只依赖 `time` 与已有的 `gorm.io/gorm`）：
  - `BackoffMinute(attempt int) time.Duration`：`attempt <= 1` 返回 1m；否则 `min(2^min(attempt-1,4), 30m)`（与现有 3 处字面公式一致）。
  - `ReclaimExpiredLeases(tx *gorm.DB, model any, leasedStatus, pendingStatus string, now time.Time) error`：`WHERE status = leased AND lease_expires_at IS NOT NULL AND lease_expires_at <= now` 清租约回 pending 的单表更新。
  - `FailExhaustedPending(tx *gorm.DB, model any, pendingStatus, failedStatus string, now time.Time) error`：`WHERE status = pending AND attempt_count >= max_attempts` 置 failed + `available_at = now`。
  - `CountJobStatuses(db *gorm.DB, model any, label string, statuses map[string]string) (map[string]int64, error)`：按传入的 key→status 映射逐状态 COUNT，报错文案保持 `count %s %s: %w`。
- 调用方改为委托（保留各自函数名/方法名/排序/limit/错误文案，无调用点变化）：
  - `reader/repository/detection_job_queue.go`、`reader/repository/firecrawl_job_queue.go`、`tagmanagement/repository/tag_job_queue.go` 的 `Claim` 第一、二步更新改调 `ReclaimExpiredLeases` / `FailExhaustedPending`。
  - `firecrawl_job_queue.go`、`tag_job_queue.go` 的 `Stats()` 改调 `CountJobStatuses`（label 分别 `firecrawl jobs` / `tag jobs`）。
  - `reader/service/ai_detection_worker.go` `aiDetectionFailureBackoff`、`admin/scheduler/job_firecrawl.go` `firecrawlFailureBackoff`、`tagmanagement/service/core/tag_queue.go` `failureBackoff` 方法体改调 `BackoffMinute`。
- 测试：`queueutil` 新增单测钉住退避序列与边界、SQL 更新范围（sqlite 可用）；受影响包现有测试全绿。
- 文档：`docs/reference/standard/backend/package-layout.md` platform 清单补 `queueutil`。

## Capabilities

### 新增

- `queue-helper-kit`：队列公共纯函数/单表 SQL/统计 helper 的边界契约。

## Impact

受影响的代码：`internal/platform/queueutil`（新增）、`internal/reader/repository/{detection,firecrawl}_job_queue.go`、`internal/tagmanagement/repository/tag_job_queue.go`、`internal/reader/service/ai_detection_worker.go`、`internal/admin/scheduler/job_firecrawl.go`、`internal/tagmanagement/service/core/tag_queue.go`。无接口、表结构、迁移、配置、前端改动。

不做：translation/embedding/merge_reembedding 队列；启动残留重置（B2 归属）；retention 清理名单；firecrawl 命名改名（另行讨论）。
