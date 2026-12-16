# verify.md — move-stale-state-reset-to-domains

日期：2026-12-16 · 机器：树莓派 4 核（每次重活前 `uptime` 已核，load1 < 2.5）

提交链：`c4d37d2a`（实现）→ `ef243766`（收 review 发现 R-1～R-4）。

## 1. 任务 1：7 段 SQL 逐字对照（搬家前后）

对照对象：`git show c4d37d2a^:backend-go/internal/app/runtime.go`（改前 `resetStaleStates()`，L44-126）vs 各域新文件：

| # | 表 | 改后位置 | SQL 对照 |
|---|---|---|---|
| 1 | `scheduler_tasks` | `platform/scheduler/stale_reset.go` | SAME |
| 2 | `feeds` | `reader/repository/stale_reset.go` | SAME |
| 3 | `articles`（firecrawl_status） | 同上 | SAME |
| 4 | `firecrawl_jobs` | 同上 | SAME |
| 5 | `tag_jobs` | `tagmanagement/repository/stale_reset.go` | SAME |
| 6 | `detection_jobs` | `reader/repository/stale_reset.go` | SAME |
| 7 | `translation_jobs` | 同上 | SAME |

code-review 机械对照（review.md 实测表）：7/7 SAME——Where 条件、Updates 键值、错误文案 `reset on startup: previous process terminated unexpectedly`、`leased_at`/`lease_expires_at` 置 nil、translation 状态常量 `TranslationJobStatusLeased → TranslationJobStatusPending` 逐字一致。

日志文案 + 顺序 + 时点（review.md 实测）：8 条日志串（7 条 Infof + 1 条 Warnf）逐字相同；调用顺序 `scheduler_tasks → feeds → articles → firecrawl_jobs → tag_jobs → detection_jobs → translation_jobs`；调用点仍在 `StartRuntime()` 第一行（`runtime.go:85`，`HealSequenceDrift` 在 `:93` 之前）。

## 2. 改动文件与 `git diff --stat`（`c4d37d2a^..ef243766`）

```
 backend-go/internal/app/reset_stale_states_test.go | 211 ++++++++++++++++
 backend-go/internal/app/runtime.go                 |  88 ++-----
 backend-go/internal/archtest/app_no_sql_test.go    | 190 ++++++++++++++
 .../internal/platform/scheduler/stale_reset.go     |  19 ++
 .../platform/scheduler/stale_reset_test.go         |  58 +++++
 .../internal/reader/repository/stale_reset.go      |  71 ++++++
 .../internal/reader/repository/stale_reset_test.go | 249 ++++++++++++++++++
 backend-go/internal/reader/stale_reset.go          |  65 +++++
 .../tagmanagement/repository/stale_reset.go        |  21 ++
 .../tagmanagement/repository/stale_reset_test.go   |  63 +++++
 backend-go/internal/tagmanagement/stale_reset.go   |  17 ++
 docs/reference/database/DATA_LIFECYCLE.md          |  17 +-
 docs/reference/flow/scheduler.md                   |   2 +-
 .../move-stale-state-reset-to-domains/design.md    |  62 +++++
 .../move-stale-state-reset-to-domains/proposal.md  |  35 +++
 .../move-stale-state-reset-to-domains/review.md    | 279 +++++++++++++++++++++
 .../move-stale-state-reset-to-domains/tasks.md     |  34 +++
 17 files changed, 1406 insertions(+), 75 deletions(-)
```

## 3. 测试与检查

| 命令 | 结果 |
|---|---|
| `gofmt -l` 改动 Go 文件 | 空 |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/app/ ./internal/platform/scheduler/ ./internal/reader/... ./internal/tagmanagement/... ./internal/archtest/` | 23 包全 ok |
| `GOMAXPROCS=2 go test -count=1 -p 2 -run 'StaleReset' ./internal/reader/repository/ ./internal/tagmanagement/repository/`（隔离 PG） | 两包 ok（容器对账：跑完回到基线 1） |
| `GOMAXPROCS=2 go test -count=1 -p 2 -run 'ResetStaleStates' ./internal/app/`（隔离 PG，app 层顺序/日志/失败不阻断） | 2 用例 PASS（review 实测 26.6s / 23.2s） |
| `golangci-lint run ./internal/app/... ./internal/platform/scheduler/ ./internal/reader/... ./internal/tagmanagement/... ./internal/archtest/` | 0 issues |
| `go vet ...` / `go build ./...` | 通过 |
| archtest 守卫反证 | 改前 `runtime.go` 喂新正则命中 14 行（7 `Model(` + 7 `Updates(`）必红；搬家后 `internal/app` 0 命中 PASS |
| code-review | 阻断 0 / 应修 2 / 建议 2，四条全部「已修复」（`ef243766`） |

## 4. 部署验证（待用户许可）

部署获批后执行 `env -u GOMAXPROCS -u GOFLAGS bash scripts/dev/start-dev.sh back --restart`，重启后核对日志中 7 段重置（若当时无残留行则零日志，属正常），补记于本节。

实际部署（2026-12-16 16:55:31）：负载 load1 1.32（< 2.5，无 go test/vitest/nuxi，容器数 1）→ `env -u GOMAXPROCS -u GOFLAGS bash scripts/dev/start-dev.sh back --restart` 重启成功（PID 470286，`/health` 200、首页 200、`Server listening on :5100` 16:55:31.086）。启动日志无 `Reset ... stuck` 行（当时 7 张表无残留行，`RowsAffected=0` 本就不打日志，符合「日志触发条件不变」）；启动后只读查询 `scheduler_tasks running / feeds refreshing / articles processing / firecrawl_jobs leased / tag_jobs leased / detection_jobs leased / translation_jobs leased` 均为 0（其中 tag_jobs 一条为重启后 worker 新领租约、随即完成）。API 与页面均 200。
