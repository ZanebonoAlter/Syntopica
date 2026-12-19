## 1. 搬家 → G1 G2

- [x] 1.1 `platform/scheduler/stale_reset.go`：新增 `ResetStaleTasks(ctx context.Context) (int64, error)`，SQL 从 `app/runtime.go` 第一段原样搬（`database.DB`，`status='running'`→`'idle'` + `last_error` 文案）。（验证：`go test -short ./internal/platform/scheduler/` 通过）
- [x] 1.2 `reader/repository/stale_reset.go`：5 个重置函数（feeds / articles / firecrawl_jobs / detection_jobs / translation_jobs），收 `(ctx, db)`；`reader/stale_reset.go`：5 个单步门面 `ResetStaleFeeds` / `ResetStaleArticlesFirecrawl` / `ResetStaleFirecrawlJobs` / `ResetStaleDetectionJobs` / `ResetStaleTranslationJobs`，各自取 `repository.Repo.DB()`（未初始化返回 `stale reset: database unavailable`）；不提供聚合门面（顺序要把 tag_jobs 插在 firecrawl 与 detection 之间）。（验证：`go build ./...` 通过）
- [x] 1.3 `tagmanagement/repository/stale_reset.go` + `tagmanagement/stale_reset.go`：`ResetStaleTagJobs`，取 `repository.Repo.DB()` 口径照 `maintenance.go`。（验证：`go build ./...` 通过）
- [x] 1.4 `app/runtime.go` 的 `resetStaleStates()` 改为 7 个域调用 + 原文案日志（`RowsAffected>0` 才打、translation 错只 Warn）；删无用 `models` import；验证 `grep -nE '\.Model\(|models\.' internal/app/runtime.go` 零命中，且 7 条日志文案与改前逐字一致。（验证：grep 零命中，7 条日志文案逐字保留）

## 2. 测试 → G1 G2

- [x] 2.1 `platform/scheduler/stale_reset_test.go`：sqlite 内存库，running→idle + last_error，非目标行不动，重复调用计数 0。（验证：`TestResetStaleTasks` 通过）
- [x] 2.2 `reader/repository/stale_reset_test.go`：PG 隔离库（`-short` skip），5 张表逐表断言状态/文案/租约列/计数/非目标行。（验证：`TestStaleReset{Feeds,ArticlesFirecrawl,FirecrawlJobs,DetectionJobs,TranslationJobs}` 通过）
- [x] 2.3 `tagmanagement/repository/stale_reset_test.go`：PG 隔离库，`tag_jobs` leased→pending + 清租约 + 计数。（验证：`TestStaleResetTagJobs` 通过）
- [x] 2.4 `internal/archtest/app_no_sql_test.go`：`internal/app/` 非测试文件禁写库方法集合（`Model` / `Save` / `Create(InBatches)` / `FirstOr(Create|Init)` / `Update(s|Column|Columns)` / `Delete` / `Exec(Context)` / `Raw(Context)` / `AutoMigrate`），不要求方法名前有 `.`（跨行链式排版也要拦），逐行匹配 + 空白归一兜底，基线空；配 `TestAppNoSQLGuardCatchesChainOnNextLine` 用合成字符串自检。（验证：改前 `runtime.go` 命中 14 行（7 `Model(` + 7 `Updates(`）应红，搬家后 PASS）

## 3. 收尾测试（影响包）→ G1 G2

- [x] 3.1 `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/app/ ./internal/platform/scheduler/ ./internal/reader/... ./internal/tagmanagement/... ./internal/archtest/`（跑前 `uptime` 确认 load1 < 2.5）。（验证：全部 ok，load1 1.53）
- [x] 3.2 `golangci-lint run ./internal/app/... ./internal/platform/scheduler/ ./internal/reader/... ./internal/tagmanagement/... ./internal/archtest/`。（验证：0 issues；`go vet` 与 `go build ./...` 均通过）
- [x] 3.3 隔离 PG（testcontainers，用完即删、`docker ps -aq` 对账）：`GOMAXPROCS=2 go test -count=1 -p 2 -run 'StaleReset' ./internal/reader/repository/ ./internal/tagmanagement/repository/`；「不在树莓派跑恢复演练」不适用于这类单测。（验证：两包 ok，testcontainers 异步回收后容器数回到 1）

## 4. 文档 → G1

<!-- doc-impact: database/DATA_LIFECYCLE.md flow/scheduler.md -->
- [x] 4.1 `docs/reference/database/DATA_LIFECYCLE.md` §进程启动状态重置：改指各域门面 + 补 `detection_jobs` 行（现文档漏列）。（验证：7 条逐表列出并标注域门面）
- [x] 4.2 `docs/reference/flow/scheduler.md:117`：`resetStaleStates` 说明改指各域门面。（验证：已改为各域门面说明）

## 5. Review → G1 G2

- [x] 5.1 派 code-review：对照 spec 增量与 D1～D4，重点审「7 段 SQL 是否一字不差」「日志文案/顺序/时点是否零变化」「app 零 SQL 守卫是否真能拦住」。review.md 建账。（验证：阻断 0 / 应修 2 / 建议 2，review.md 已建账）
- [x] 5.2 收 review 发现 R-1～R-4：守卫改方法名集合 + 合成字符串自检；删聚合门面 `ResetStaleState`/`StaleResetStats` 并回写 design/proposal/tasks；reader 门面 nil-Repo 改为返回错误；app 层探针转正为 `internal/app/reset_stale_states_test.go`。（验证：`go test -short` 影响包全 ok；PG 用例 `-run 'ResetStaleStates|StaleReset'` 三包 ok）

## 6. 验证 → G1 G2

- [x] 6.1 verify.md：改前/改后 SQL 对照、`git diff --stat`、影响包测试输出。**部署另征许可**；部署后重启日志核对 7 段（若当时无残留行则零日志，正常）。（verify.md 已写；部署待用户许可后由主线程执行）
