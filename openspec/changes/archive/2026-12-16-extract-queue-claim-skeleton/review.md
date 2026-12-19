# Review：extract-queue-claim-skeleton（B4 第二刀）

审查对象：commit `c76a6b11`（`refactor(queueutil): 抽三队列 Claim 泛型骨架与 MarkCompleted/MarkFailed helper`），8 文件 +1110/−209，HEAD 即该提交。对照 `specs/queue-claim-skeleton/spec.md` 五个 Scenario、design D1~D4、tasks 2.1~2.4 / 3.1~3.2。

## 实测记录

| 命令 | 结果 |
| --- | --- |
| `awk '$1>=2.5{exit 2}' /proc/loadavg` | 通过（load 2.09） |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/queueutil/ ./internal/reader/repository/ ./internal/tagmanagement/repository/` | 3 包 `ok`（0.017s / 0.150s / 0.064s） |
| 同 3 包 `golangci-lint run` | `0 issues.` |
| 同 3 包 `go vet` | 无输出，exit 0 |
| `go build ./...` | exit 0 |
| `git diff --stat c76a6b11^..c76a6b11 -- backend-go/go.mod backend-go/go.sum` | 空（未变） |
| `git diff --stat HEAD -- <8 个提交文件>` | 空（工作区与提交一致，测试跑的就是提交内容） |
| 覆盖率 `-coverpkg=./internal/platform/queueutil/` 跑 queueutil + 两仓储包 | `ClaimJobs` 82.1%，`MarkJobCompleted` 100%，`MarkJobFailed` 100%；`claim.go:60`（CAS 跳过）count=0 |

## 逐项对照（brief 六项）

1. **三队列 Claim wrapper** ✅
   - detection：`limit<=0 → []models.DetectionJob{}, nil` 在前，`q == nil || q.db == nil → nil, gorm.ErrInvalidDB` 在后，再委托（`detection_job_queue.go:206-222`）。
   - firecrawl / tag_job：无空守卫，直接 `return queueutil.ClaimJobs(...)`；nil 接收者/nil db 仍走 `q.db` 解引用 → panic，与改前同路径（未实测，代码推演）。
   - Order：detection/tag `priority DESC, created_at DESC`；firecrawl `priority DESC, available_at ASC, id ASC`。方法名/签名/返回类型未变；注释见 R-1。
2. **ClaimJobs 事务语义** ✅
   - `limit<=0 → []T{}` 非 nil（`claim.go:22-24`，`TestClaimJobsLimitNonPositiveReturnsEmptySlice` 钉住 0 与 −1）。
   - `now := time.Now()` 只取一次（`:26`），贯穿 `ReclaimExpiredLeases` → `FailExhaustedPending` → `available_at <= now` → `leased_at: now`；`leaseExpiry := now.Add(lease)` 在 Find 之后（`:44`），与改前同位。
   - 查询：`tx.Model(model).Where("status = ? AND available_at <= ?")` + 逐项 `.Order` + `.Limit(limit).Find(&jobs)`（`:36-40`）。改前 Find 未设 `Model`，GORM 在 `Execute` 里 `if stmt.Model == nil { stmt.Model = stmt.Dest }` 从 `*[]models.X` 解析 schema；改后从 `*models.X` 解析——同一 schema、同一 SQL，零值 Model 不附加主键条件。
   - CAS：`WHERE id = ? AND status = ?` + map 五项（status / `attempt_count` `gorm.Expr("attempt_count + 1")` / `leased_at` / `lease_expires_at`）逐字一致（`:47-56`）；`RowsAffected==0 → continue`（`:60-61`）；`OnClaimed` 先改 `jobs[i]` 再 `append(claimed, jobs[i])`（`:62-63`），与改前「改 *job 再 append *job」同序。
   - `jobs = claimed` 只在循环正常结束后赋值（`:66`）；CAS/Find 中途出错返回时 `jobs` 仍是整批查询结果 + err——与改前相同（D1.5）。
3. **MarkJobCompleted / MarkJobFailed** ✅
   - Completed：`Where("id = ?")` + 四项 map（completed / `leased_at: nil` / `lease_expires_at: nil` / `last_error: ""`）（`claim.go:72-81`）。
   - Failed：`availableAt := time.Now().Add(backoff)` 先取，`attemptCount >= maxAttempts` 时 `updates["available_at"] = time.Now()` 再取——两次独立取值点保留（`:85-99`）；map 键与改前逐字一致。
   - 守卫：detection 两方法 `q == nil || q.db == nil → gorm.ErrInvalidDB` 保留在最前；firecrawl/tag 未新增守卫（`TestClaimDetectionJobsGuardOrder` 钉住 6 条守卫分支）。
4. **未动清单** ✅
   - `git diff --name-status`：仅 8 文件（1 新 claim.go、1 新 claim_test.go、3 队列 .go、3 队列 _test.go）。
   - diff 中含 `Enqueue|Stats|ResetStale|BackoffMinute|CountJobStatuses` 的增删行仅 tag_job 注释搬家一处（`-`/`+` 成对），无代码行。
   - `git status --porcelain` 的其它会话脏文件（ai_handler / postgres_migrations / 前端等）均不在本提交内；`go.mod`/`go.sum` 未变；translation/embedding/merge_reembedding 三个文件不在变更列表。
5. **测试质量** ✅（缺口见 R-2）
   - `claim_test.go`：每测试独立 `file:<name>-<UnixNano>?mode=memory&cache=shared` + `SetMaxOpenConns(1)` + `t.Cleanup` 关库，不用真库、不跨测试共享；`base := time.Now().Truncate(time.Second)` 做排序基准，时间窗口断言一律 ±2s，用 `Equal/Before/After`（比瞬时值不比时区）——无时区/精度脆弱。
   - 排序：queueutil 两套 Order 各一条；firecrawl 用 `available_at` 相同、id 不同造出 id 决胜（`rows[2]` vs `rows[3]`）；tag 用 `seedTagJobSQLiteRow` 钉 `created_at` 后验 `priority DESC → created_at DESC`；detection 排序由既有 `TestClaimDetectionJobsOrderedByPriorityThenNewest` 钉住。
   - 回收/耗尽/due 过滤/limit/租约写回：queueutil 与 firecrawl、tag 各自覆盖；Mark 两分支 ×3 队列 + queueutil 均有 `5/5` 边界与 `1/5` 普通分支。
   - 旧测试：3 个 `_test.go` 的 numstat 为 `210/0`、`200/0`、`217/0`，纯新增，无删改。
6. **风险点**
   - 泛型 + GORM：`Find(&jobs)`（`*[]T`）在泛型实例化后仍是真实具体类型，3 仓储测试用真模型跑通；SQL 形状与改前逐字相同，sqlite/PG 方言面未扩大。
   - 闭包：三个 wrapper 的 `ID`/`OnClaimed` 只用参数、不捕获接收者；无逃逸副作用。
   - nil 回调：`opts.ID`/`opts.OnClaimed` 为 nil 时首个 claimed 行会 panic——三个 wrapper 都必传，调用方受控（设计未承诺防御，不计发现）。
   - lint/vet/build 全绿，无隐藏编译问题。

## 发现

### R-1 2026-12-16【Low】tag_job Claim 注释搬家后「上方 WHERE」成了悬空引用
- **状态**：已修复
- **修复说明**：已修复 —— `tag_job_queue.go` 注释改为指向 `queueutil.ClaimJobs` 的 `WHERE available_at <= now` 过滤。
- **位置**：`backend-go/internal/tagmanagement/repository/tag_job_queue.go:166`
- **问题**：原在事务内、紧贴查询的「消费顺序」注释被搬到方法 doc comment，正文「退避语义由上方 WHERE available_at <= now 保证」逐字保留，但本文件已不再有任何 `available_at <= ?` 的 WHERE（现在在 `queueutil/claim.go:37`），读者在本文件找不到「上方」。tasks 2.4 要求「注释原样」，搬家是必要的，但指代应跟着改。
- **证据**：`grep -n "available_at <= ?\|上方 WHERE" tag_job_queue.go` 只命中第 166 行注释本身，无代码行；`git show c76a6b11 -- tag_job_queue.go` 显示该段由 `-`（事务内）整体移到 `+`（函数前）。
- **建议**：把「由上方 WHERE」改为「由 `queueutil.ClaimJobs` 内的 `WHERE available_at <= now`」，其余不动。

### R-2 2026-12-16【Low】CAS 抢不到就跳过（RowsAffected==0）这条契约零测试覆盖
- **状态**：已修复
- **修复说明**：已修复 —— `claim_test.go` 新增 `TestClaimJobsSkipsRowWhenCASLosesRace`（ID 返回不存在 id，CAS RowsAffected=0：返回空、OnClaimed 不调、行保持 pending/attempt=0/租约 nil）。
- **位置**：`backend-go/internal/platform/queueutil/claim.go:60-61`
- **问题**：spec Scenario 1 明文「RowsAffected=0 的条目跳过不返回」，但该分支在 queueutil + reader/repository + tagmanagement/repository 全部测试里一次都没执行。唯一名字像是覆盖它的 `TestClaimDetectionJobsConcurrentClaimYieldsEachJobOnce` 用 `SetMaxOpenConns(1)`，两个 worker 的事务被串行化，第二个 Find 直接拿 0 行，根本走不到 CAS——「看似覆盖、实则没碰到」。既有缺口、非本次引入，但现在是单一实现了，正是补一条确定性用例的时机。
- **证据**：`go test -coverpkg=./internal/platform/queueutil/ -coverprofile` 跑两仓储包后 `grep "queueutil/claim.go:60"` 两行均 `count=0`；queueutil 包自身跑同样 `60.5,60.13 1 0`。
- **建议**：在 `claim_test.go` 加一条：种 1 条 due pending，`ClaimOptions.ID` 返回不存在的 id（如恒 0），断言返回切片为空、`err == nil`、DB 行仍 `pending` 且 `attempt_count == 0`（证明 CAS 没命中就跳过、`OnClaimed` 未调用）。约 15 行，不需并发。

## 观察（非问题，供主线程参考）

- `LeasedAt/LeaseExpiresAt` 指针身份：改前所有 claimed 行共享外层同一个 `now`/`leaseExpiry` 指针；改后 `OnClaimed` 按值接收参数、`&now` 每次新开，每行各持一个指针。值逐字段相同，没有任何调用方依赖跨行指针同一性，属良性偏移。
- `claim_test.go` 的 `claimTestJob` = `queue_test.go` 的 `testJob` + `Priority/LastError/CreatedAt`，`setupClaimTestDB` 与 `setupQueueUtilDB` 除 AutoMigrate 模型外逐字相同——可给 `testJob` 加三列后复用，少 40 行。测试卫生，不强制。
- `ClaimJobs(db, model any, …, opts ClaimOptions[T])` 的 `model` 与 `T` 没有类型约束绑定（传 `&models.TagJob{}` 配 `ClaimOptions[models.DetectionJob]` 能编过）。三个 wrapper 的排序接线测试实际把表钉住了；若想编译期拦，可改 `model *T`，与 `queue.go` 既有 `any` 风格取舍由主线程定。
- `claim.go` 四条错误返回分支（`:30/:33/:41/:57`，回收失败/耗尽失败/Find 失败/CAS 失败）同样 count=0；D4 标「报错路径可选」，不计发现。
- firecrawl/tag 对 nil 接收者或 nil db 仍 panic，与改前一致（N2 不修）；此项未实测，按 `q.db` 字段解引用推演。

## 移交

无（纯后端骨架去重，无 UI 面）。

## 目标对账

- G1：到了 —— detection/firecrawl/tag_job 的 Claim/MarkCompleted/MarkFailed 均只剩参数装配与一行委托；排序、守卫、CAS、租约与时间语义与改前逐字一致（verify.md §1/§3）；helper 与控制点测试全绿。
- G2：到了 —— `git diff --name-only c76a6b11^..a4a00c14` 恰 8 文件；Enqueue、其它队列、ResetStale*、Stats/backoff、schema/迁移/retention、firecrawl 命名零变化（verify.md §2）。
