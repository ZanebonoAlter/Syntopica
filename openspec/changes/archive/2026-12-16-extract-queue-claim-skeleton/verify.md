# verify.md — extract-queue-claim-skeleton

日期：2026-12-16 · 机器：树莓派 4 核（重活前负载闸已过；测试/lint 期间 load 0.35～3.18，跑前复核）

提交链：`c76a6b11`（实现）→ `a4a00c14`（收 review 建议）

## 1. 改动前后对照（任务 1/2）

- **新增** `backend-go/internal/platform/queueutil/claim.go`（100 行）：
  - `ClaimOptions[T]{PendingStatus, LeasedStatus, FailedStatus, Order []string, ID func(*T) uint, OnClaimed func(*T, now, leaseExpiry time.Time)}`
  - `ClaimJobs[T](db, model, limit, lease, opts) ([]T, error)`：`limit<=0 → []T{}, nil`；事务内 `ReclaimExpiredLeases` → `FailExhaustedPending` → `tx.Model(model).Where("status = ? AND available_at <= ?", pending, now)` 按 `Order` 排序 `Limit(limit).Find(&jobs)` → 逐条 CAS `WHERE id=? AND status=pending` 更新 `status/attempt_count+1/leased_at/lease_expires_at`（RowsAffected=0 跳过）→ `OnClaimed` 写回。
  - `MarkJobCompleted`：`status=completed`、租约列 NULL、`last_error=""`。
  - `MarkJobFailed`：未达上限 pending + `available_at=time.Now().Add(backoff)`；`attemptCount>=maxAttempts` 改 failed + `available_at=time.Now()`（两次独立 `time.Now()`）。
- **三队列方法只留 wrapper**：
  | 文件 | Claim 排序/守卫 | 改前→改后（生产行数） |
  |---|---|---|
  | `reader/repository/detection_job_queue.go` | `priority DESC, created_at DESC`；`limit<=0` 先于 `q==nil\|\|db==nil → nil, gorm.ErrInvalidDB`；Mark 保留空守卫 | Claim 55~60 行 → 16~23 行装配；MarkCompleted/MarkFailed 各约 3~4 行委托；文件 −65/+10 |
  | `reader/repository/firecrawl_job_queue.go` | `priority DESC, available_at ASC, id ASC`；无空守卫 | 文件 −70/+10 |
  | `tagmanagement/repository/tag_job_queue.go` | `priority DESC, created_at DESC`；无空守卫 | 文件 −74/+19 |
  - 方法名、签名、注释、错误返回、Enqueue、Stats 全部原样（tag 仅 review 后修正一处注释指代）。
- **净行数**：生产代码 100 + 39 − 209 = **净减 70 行**（原估 180～220 偏高，因泛型回调装配与三处 options 占回一部分）；测试新增 1009 行（多用于钉住接线与旧缺口）。

## 2. 未动清单（G2 核对）

`git diff --name-only c76a6b11^..a4a00c14` 恰 8 个文件（queueutil 新 2 + 三队列及三测试）；diff grep `Enqueue|Stats|ResetStale|translation|embedding|merge_reembedding|ALTER TABLE|CREATE INDEX|migrat` 零代码命中；`go.mod/go.sum` 未变；其它会话脏文件（ai_handler、postgres_migrations、前端等）未动。firecrawl 命名零变化。

## 3. 测试 / lint（任务 3）

| 命令 | 结果 |
|---|---|
| `gofmt -l` 改动文件 | 空 |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/queueutil/ ./internal/reader/repository/ ./internal/tagmanagement/repository/` | 3 包全 `ok`（0.018 / 0.179 / 0.056 s） |
| `golangci-lint run` 同 3 包 | 0 issues |
| `go vet` 同 3 包 / `go build ./...` | 通过 |
| Docker 容器数 | 1（全程 sqlite 内存库，无新建容器） |

新增测试：`queueutil/claim_test.go` 7 个用例（排序两套 Order、due 过滤、limit、回收后领取、耗尽不领取、CAS 抢不到跳过、limit<=0 空非 nil、MarkCompleted/MarkFailed 两分支）；detection/firecrawl/tag_job 三测试文件分别 +210/+200/+217 行接线回归（排序、租约写回、回收/耗尽、Mark 两分支、detection 空守卫顺序）。

## 4. Review（任务 5）

`review.md`：阻断 0 / 应修 0 / 建议 2 Low，均**已修复**：
- R-1 tag_job 注释「上方 WHERE」悬空 → 改为指向 `queueutil.ClaimJobs` 的过滤条件。
- R-2 CAS 抢不到跳过（RowsAffected=0）零测试 → 新增 `TestClaimJobsSkipsRowWhenCASLosesRace`（ID 返回不存在 id：返回空、OnClaimed 不调、行保持 pending/attempt=0/租约 nil）。

审查观察（良性、不改）：claimed 行不再共享同一 `now`/`leaseExpiry` 指针（值相同）；`Find` 由「不设 Model」变「设 Model」但同 struct/同 SQL（三库真模型测试通过）。

## 5. 部署验证（待用户许可）

纯内部骨架等价替换，无接口/表/配置/前端变化；获批后重启后端核对 `/health` 200 与启动日志无新增 ERROR。

实际部署（2026-12-16 22:48:46）：负载 load1 0.48（< 2.5，无 go test/vitest/nuxi，容器数 1）→ `env -u GOMAXPROCS -u GOFLAGS bash scripts/dev/start-dev.sh back --restart` 重启成功（PID 624153，`/health` 200、首页 200、`Server listening on :5100` 22:48:46.695）。启动后日志 0 条 `level=ERROR`；纯骨架等价替换，无接口/表/配置/前端变化。
