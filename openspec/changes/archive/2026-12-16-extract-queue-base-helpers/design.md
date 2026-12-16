## Context

B4 只读盘点（`docs/research/queue-base/explore-findings.md`）把 7 套队列按表/状态机/租约的实质差异分完：真正同构的只有 3 套仓库队列（`detection_jobs` / `firecrawl_jobs` / `tag_jobs`），translation/embedding/merge_reembedding 各有独立语义（fencing、无租约 SKIP LOCKED、单条 CAS），`tag_queue.go` 只是 worker 壳。

3 套同构队列里能无风险抽出的重复共有四类：
- `Claim` 事务前两步（回收过期租约 → 耗尽置 failed）逐字相同（仅 model 不同）；
- `firecrawl_jobs` 与 `tag_jobs` 的 `Stats()` 循环逐字相同（仅 model 与报错 label 不同）；
- 3 处指数退避（`ai_detection_worker.go:224`、`job_firecrawl.go:292`、`tag_queue.go:326`）字面相同；
- 排序/limit/fencing/Enqueue 冲突语义仍各不相同，不在 A 档范围。

## Goals / Non-Goals

- G1 抽 `platform/queueutil`，3 套同构队列的四类重复改调公共 helper，行为零变化。
- G2 其余队列、启动重置归属、schema/索引、retention 名单、firecrawl 命名零变化。
- N1 不做 Claim/Mark 泛型骨架（B4 后续刀）。N2 不改 translation/embedding/merge。N3 不做 firecrawl 改名。

## Decisions

### D1. 新叶子包 `internal/platform/queueutil`，只依赖 `fmt`/`time` + `gorm.io/gorm` → G1

- **结论**：`platform` 子包不对业务域产生反向依赖，depguard 对 platform 天然放行；`reader`/`tagmanagement`/`admin` 都已直接或间接依赖 GORM 与 platform 包。
- **理由**：放 `platform/scheduler` 会把队列 SQL 混进调度器基座（调度器与队列是两层）；放某个业务域会导致另一个域反向依赖（detection 在 reader，tag_job 在 tagmanagement，firecrawl 的 backoff 在 admin）。新建叶子包与 B3 `vecutil` 同型。

### D2. SQL helper：model + 状态字符串参数化，条件与 `Updates` map 逐字保留 → G1 G2

```go
package queueutil

func ReclaimExpiredLeases(tx *gorm.DB, model any, leasedStatus, pendingStatus string, now time.Time) error
func FailExhaustedPending(tx *gorm.DB, model any, pendingStatus, failedStatus string, now time.Time) error
```

- 迁移前代码块：
  `tx.Model(&models.X{}).Where("status = ? AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?", leased, now).Updates(map[string]any{"status": pending, "leased_at": nil, "lease_expires_at": nil})`
  与 `Where("status = ? AND attempt_count >= max_attempts", pending).Updates(map[string]any{"status": failed, "available_at": now})`。
- **关键边界**：第一条必须保留 `lease_expires_at IS NOT NULL`（translation 的回收没有该条件且用 transition map，不能误套）；`Updates` 用 map 才会把 `nil` 写成 NULL；状态字符串由调用方传（`models.JobStatusLeased/Pending/Failed` 或 translation 不接入）。
- 调用方 `Claim` 的事务体、排序键（detection/tag_job `priority DESC, created_at DESC`；firecrawl `priority DESC, available_at ASC, id ASC`）、逐条 CAS、租约时长与 `nil/limit` 守卫全不动。

### D3. `BackoffMinute` 与 `CountJobStatuses` → G1

```go
func BackoffMinute(attempt int) time.Duration
func CountJobStatuses(db *gorm.DB, model any, label string, statuses map[string]string) (map[string]int64, error)
```

- `BackoffMinute`：`attempt <= 1 → time.Minute`；否则 `backoff := time.Duration(1<<min(attempt-1,4)) * time.Minute`，`> 30*time.Minute` 返回 30m，否则返回 backoff（与现有 3 处字面一致：序列 1/2/4/8/16/16… 分钟）。保留三处原函数/方法名做一行委托（`aiDetectionFailureBackoff` / `firecrawlFailureBackoff` / `TagQueue.failureBackoff`），测试与调用点零改动。**不并入** `translationFailureBackoff`（上限位移 5、attempt≥6 给 30m，与前三者在 6 次后不同）和 embedding（30s 起、3 次上限）。
- `CountJobStatuses`：按传入 `statuses map[string]string`（key=`pending`/`leased`/`failed`）逐状态 `Model(model).Where("status = ?", st).Count(&n)`；任一失败立即返回 `nil, fmt.Errorf("count %s %s: %w", key, label, err)`。调用方 `Stats()` 传 `label="firecrawl jobs"` / `"tag jobs"`，返回值与报错文案逐字不变。

### D4. 范围边界：不顺手做 B、不改名，只记录欠账 → G2

- **不做 Claim/Mark 泛型骨架**：三队列排序键、nil 守卫、translation 的 fencing 与文章状态联动差异已盘点清楚，属于 B4 下一刀，需独立对照测试；本 change 仅抽 A 档 helper。
- **不碰启动残留重置**（B2 刚归档：`specs/startup-stale-state-reset/spec.md` 要求重置 SQL 归属各域门面）；`ResetStale*` 与 `app/runtime.go` 编排零改动。
- **firecrawl 命名不改名**：用户指出线上主要是自带 readability（代码事实：`job_firecrawl.go:34-37` 生产用 `FallbackCrawler(ReadabilityCrawler, FirecrawlService)`，firecrawl 是兜底；但 `firecrawl_jobs` 近 24h 仍有 114 条 completed、10 个 feed `firecrawl_enabled=true`，不是死代码）。全仓库改名为 `page_fetch/content_fetch` 需动 95 个 Go 文件 + 48 个前端文件 + 38 份参考文档 + `articles.firecrawl_*` / `feeds.firecrawl_enabled` 列迁移，收益纯命名、风险高；建议单独开 change 讨论（可先只改对外 UI 文案或新代码命名），本 change 不做。
- **顺手记录不改**：`detection_jobs`、`merge_reembedding_queues` 未接 `job_log_cleanup` retention 清理；`firecrawl_jobs` 无部分唯一索引（依赖 Enqueue 事务内查重）；`tag_queue.failureBackoff` 的 cap 分支实际不可达。均留作后续评估。

## Open Questions

无（A 档范围已与用户确认）。
