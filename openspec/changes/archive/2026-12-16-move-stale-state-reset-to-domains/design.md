## Context

`backend-go/internal/app/runtime.go:44` 的 `resetStaleStates()` 在 `StartRuntime()` 开头对 7 张表各写一段 GORM 批量 UPDATE，用来清掉上一个进程异常退出时残留的进行中状态（`running` / `refreshing` / `processing` / `leased`）。这些表的写入方本来就在各自域里：

| 表 | 表归属（现写方） | 现模型/仓库位置 |
|---|---|---|
| `scheduler_tasks` | `platform/scheduler` | `platform/scheduler/task.go`、`persistence.go` |
| `feeds` | `reader` | `models.Feed`，`reader/repository/` |
| `articles` | `reader` | `models.Article`，`reader/repository/` |
| `firecrawl_jobs` | `reader` | `reader/repository/firecrawl_job_queue.go` |
| `detection_jobs` | `reader` | `reader/repository/detection_job_queue.go` |
| `translation_jobs` | `reader` | `reader/repository/translation_job_queue.go` |
| `tag_jobs` | `tagmanagement` | `tagmanagement/repository/tag_job_queue.go` |

唯一从域外直接改这些表的就是 `app/runtime.go`（arch-gap.md：「app 不只是装配」）。`main.go:202-205` 在 `StartRuntime()` 之前已调 `admin/reader/taggingdomain/topicgraph.InitRepository(database.DB)`，所以域门面取自己 repository 单例的 DB 是通的。

先例：B1（`move-topic-tag-maintenance-to-tagmanagement`）已把 admin 的标签维护 SQL 搬进 `tagmanagement`（域根门面收 ctx，SQL 在 repository）。本 change 用同一模式。

## Goals / Non-Goals

- G1 7 段重置 SQL 归表所属域，`app/runtime.go` 只调用与打原文案日志。
- G2 运行时行为零变化（SQL 字面、状态映射、错误文案、日志文案与触发条件、调用顺序、失败不阻断）。
- N1 不改 SQL 语义/条件。N2 不改表结构。N3 不碰队列基座（B4）、`HealSequenceDrift`、`registerDiscoveryV2Jobs`。N4 不挪启动时点、不改 `DEMO_READ_ONLY` 行为。

## Decisions

### D1. 三个域各一套门面，SQL 逐段进 repository → G1 G2

- **结论**：

  - `platform/scheduler/stale_reset.go`：`func ResetStaleTasks(ctx context.Context) (int64, error)`——`database.DB`（该包本来就用 `database.DB` 写 `scheduler_tasks`，`persistence.go` 同款）。
  - `reader/repository/stale_reset.go`：5 个函数 `ResetStaleFeeds(ctx, db)`、`ResetStaleArticlesFirecrawl(ctx, db)`、`ResetStaleFirecrawlJobs(ctx, db)`、`ResetStaleDetectionJobs(ctx, db)`、`ResetStaleTranslationJobs(ctx, db)`，每个 `(ctx, db *gorm.DB) (int64, error)`。
  - `reader/stale_reset.go`（root 包 `reader`）：5 个单步门面 `ResetStaleFeeds(ctx)`、`ResetStaleArticlesFirecrawl(ctx)`、`ResetStaleFirecrawlJobs(ctx)`、`ResetStaleDetectionJobs(ctx)`、`ResetStaleTranslationJobs(ctx)`，各返回 `(int64, error)`——从 `repository.Repo.DB()` 取 DB（未初始化时返回 `stale reset: database unavailable` 错误，不 panic，口径同 `tagging` 门面；`main.go` 保证 `StartRuntime` 前已 `InitRepository`）。**不提供聚合门面**：D2 要求在 firecrawl_jobs 与 detection_jobs 之间插 `tag_jobs`（归 `tagmanagement`），聚合门面表达不了这个顺序，app 按原顺序逐个调 5 个单步门面，`tagging.ResetStaleTagJobs` 插在 `ResetStaleFirecrawlJobs` 与 `ResetStaleDetectionJobs` 之间。
  - `tagmanagement/repository/stale_reset.go`：`ResetStaleTagJobs(ctx, db)`；`tagmanagement/stale_reset.go`（root 包 `tagging`）：`ResetStaleTagJobs(ctx) (int64, error)`，取 `repository.Repo.DB()` 口径照 `maintenance.go`。
- **落点**：上述 5 个新文件 + `app/runtime.go` 瘦身。
- **取舍**：门面收 ctx 不收 db（B1 同款）——app 不持 DB 句柄；SQL 函数收 db 便于 PG 单测直接传事务。

### D2. 行为一字不差：只搬 SQL，不改语义 → G2

- 每段 SQL 的 `Where` 条件、`Updates` 的 map 键值（含错误文案 `reset on startup: previous process terminated unexpectedly`、`leased_at` / `lease_expires_at` 置 nil、translation 的 `TranslationJobStatusLeased`→`TranslationJobStatusPending`）逐字照搬。
- 改前除 translation 外都不检查 GORM 的 `.Error`，只看 `RowsAffected`；改后 app 照旧只对 translation 的结果打 Warn（`Reset translation job leases: %v`），其余错误同样不新增日志、不阻断（reader 门面未初始化时返回错误，这 6 步的 err 照旧被忽略）。
- 7 步调用顺序与改前源码顺序一致：scheduler_tasks → feeds → articles → firecrawl_jobs → tag_jobs → detection_jobs → translation_jobs。
- 调用点仍在 `StartRuntime()` 第一行（`HealSequenceDrift` 之前），`DEMO_READ_ONLY` 路径不进入（与改前一致——`StartRuntime` 不在只读模式启动流程里）。
- 7 条 `Reset %d ...` Infof 文案、`RowsAffected > 0` 才打的条件保持逐字不变，仍留在 `app/runtime.go`。

### D3. 测试：逐表对照（PG 隔离库 / sqlite）+ app 零写 SQL 守卫 → G1 G2

- `platform/scheduler/stale_reset_test.go`：sqlite 内存库（`glebarez/sqlite` + AutoMigrate `SchedulerTask`，纯文本列）建 `running` / 其他状态行，调 `ResetStaleTasks`，断言 `status='idle'` + `last_error` 文案、非目标行不动、重复调用第二次计数 0。
- `reader/repository/stale_reset_test.go`（PG 隔离，`-short` skip，照 `tag_maintenance_test.go`）：5 个函数各自建「目标状态行 + 非目标行」，断言目标行新状态/错误文案/租约列 NULL、非目标行原样、返回值计数正确、重复调用计数 0。
- `tagmanagement/repository/stale_reset_test.go`（PG 隔离，`-short` skip）：`tag_jobs` 同款。
- `backend-go/internal/archtest/app_no_sql_test.go`：扫 `internal/app/` 非测试 `.go`，按写库方法名集合匹配（`Model` / `Save` / `Create(InBatches)` / `FirstOr(Create|Init)` / `Update(s|Column|Columns)` / `Delete` / `Exec(Context)` / `Raw(Context)` / `AutoMigrate`）——**不要求方法名前有 `.`**，因为链式调用把点留在上一行、方法名落在下一行行首是 gofmt 合法排版；逐行匹配保证行号，整文件空白归一兜底跨行调用。基线空（只降不升）——改前命中 `runtime.go` 7 行 `Model(` + 7 行 `Updates(`（旧模式只看得到 7 行），搬家后必须 0。另配 `TestAppNoSQLGuardCatchesChainOnNextLine` 用合成字符串自检模式，模式再被改窄先在那里红。
- `backend-go/internal/app/reset_stale_states_test.go`（PG 隔离，`-short` skip）：跑真实 `resetStaleStates()`，钉住规范里的三个行为 Scenario——7 步顺序与 7 条日志文案逐字、`RowsAffected=0` 不打日志、`translation_jobs` 缺失时只 Warn 不 panic 不中断。

### D4. 文档

- `docs/reference/database/DATA_LIFECYCLE.md`「进程启动状态重置（resetStaleStates）」节：7 段重置改指各域门面位置，并补上改前文档漏列的 `detection_jobs` 行（代码里本来就有这一段）。
- `docs/reference/flow/scheduler.md:117`：`resetStaleStates` 的说明改指各域门面。

### 已知风险 / 盲区

- 行为风险低：本次只搬调用位置与 SQL 归属，不改任何状态值或触发条件。
- 归属口径：`tag_jobs` 归 `tagmanagement` 而非 `reader`（其队列仓库与 service 都在 tagmanagement）；`detection_jobs`、`translation_jobs` 归 `reader`（仓库文件在 `reader/repository/`）。若 review 认为队列应归「任务平台」，留待 B4 队列基座统一时再收拢。
