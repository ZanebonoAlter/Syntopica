# verify.md — extract-queue-base-helpers

日期：2026-12-16 · 机器：树莓派 4 核（测试前负载闸 `awk '$1>=2.5{exit 2}' /proc/loadavg` 通过，实测 load 0.05～0.43）

提交：`8b1cf688`（`refactor(queueutil): 抽 3 套同构队列的 backoff/租约回收/Stats helper`）

## 1. 改动前后对照（任务 1/2）

- **新增** `backend-go/internal/platform/queueutil/queue.go`（56 行，只 import `fmt`/`time`/`gorm.io/gorm`）：
  - `BackoffMinute(attempt int) time.Duration`：`attempt <= 1 → 1m`；否则 `min(2^min(attempt-1,4), 30m)` 分钟（序列 1/2/4/8/16/16…）。
  - `ReclaimExpiredLeases(tx, model, leasedStatus, pendingStatus, now)`：`WHERE status=? AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?`，`Updates(map[string]any{"status": pendingStatus, "leased_at": nil, "lease_expires_at": nil})`。
  - `FailExhaustedPending(tx, model, pendingStatus, failedStatus, now)`：`WHERE status=? AND attempt_count >= max_attempts`，`Updates(map[string]any{"status": failedStatus, "available_at": now})`。
  - `CountJobStatuses(db, model, label, statuses)`：逐状态 COUNT；错误 `count %s %s: %w`。
- **调用点（6 文件）**：
  - `reader/repository/detection_job_queue.go:205` `Claim` 前两段内联 UPDATE → helper（排序 `priority DESC, created_at DESC`、limit、CAS、守卫零改动）。
  - `reader/repository/firecrawl_job_queue.go:50` `Claim` 同上；`Stats()` 同构循环 → `CountJobStatuses(..., "firecrawl jobs", ...)`。
  - `tagmanagement/repository/tag_job_queue.go:161` `Claim` 同上；`Stats()` → `CountJobStatuses(..., "tag jobs", ...)`。
  - `reader/service/ai_detection_worker.go:224`、`admin/scheduler/job_firecrawl.go:292`、`tagmanagement/service/core/tag_queue.go:326`：三处字面相同的退避 → 保留原函数/方法名，body 一行 `return queueutil.BackoffMinute(attempt)`；随之删除不再使用的 `minInt`（scheduler）与本地 `min`（core）。
- **测试** `queueutil/queue_test.go`（187 行，sqlite 内存库，无 testcontainers）：`TestBackoffMinute`、`TestReclaimExpiredLeases`、`TestFailExhaustedPending`、`TestCountJobStatuses`。

## 2. 未动清单（G2 核对）

`git diff --name-only 8b1cf688^..8b1cf688` 恰好 9 个文件（上列 7 + `package-layout.md` + 无其他）；diff 全文 grep `ResetStale|translation|embedding|merge_reembedding|retention|migrat|ALTER TABLE|CREATE INDEX` 唯一命中是测试内 `db.AutoMigrate(&testJob{})`（sqlite 内存库建测试表）。`go.mod`/`go.sum` 未动。translation/embedding/merge_reembedding 队列、启动残留重置、schema/索引、retention 名单、所有 `firecrawl*` 命名零改动。

## 3. 测试 / lint（任务 3）

| 命令 | 结果 |
|---|---|
| `gofmt -l` 改动文件 | 空 |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/queueutil/ ./internal/reader/repository/ ./internal/reader/service/ ./internal/tagmanagement/repository/ ./internal/tagmanagement/service/core/ ./internal/admin/scheduler/` | 6 包全 `ok`（0.010 / 0.130 / 4.168 / 0.046 / 0.184 / 1.259 s） |
| `golangci-lint run` 同 6 包 | 0 issues |
| `go vet` 同 6 包 / `go build ./...` | 通过 |
| Docker 容器数前后 | 1（未新建/未遗留） |

## 4. Review（任务 5）

`review.md`：阻断 0 / 应修 0 / 建议 1 Low（R-1 已采纳——tasks 3.2「有既有测试覆盖」不实，已改写；design D1 依赖补 `fmt`）。审查实测：PostgreSQL dialector DryRun 抓 SQL，旧内联 vs 新 helper 的 3 模型回收/耗尽 UPDATE + 2 模型 Stats COUNT 逐字相同（`nil` 确写 NULL）；backoff 16 个输入（含负数/MinInt/MaxInt）与旧公式全等；未动清单确认零变化。R-1 提醒：三处 backoff 包装与三处「耗尽置 failed」接线无既有测试钉住（变异测试仅在 review 探针验证），是否补队列级测试留待后续。

## 5. 部署验证（待用户许可）

纯 helper 等价替换，无接口/表/配置/前端变化；获批后重启后端核对 `/health` 200 与启动日志无新增 ERROR 即可。

实际部署（2026-12-16 20:55:59）：负载 load1 0.03（< 2.5，无 go test/vitest/nuxi，容器数 1）→ `env -u GOMAXPROCS -u GOFLAGS bash scripts/dev/start-dev.sh back --restart` 重启成功（PID 576674，`/health` 200、首页 200、`Server listening on :5100` 20:55:59.891）。启动后日志 0 条 `level=ERROR`；纯 helper 等价替换，无接口/表/配置/前端变化。
