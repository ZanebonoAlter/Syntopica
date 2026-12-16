# verify — retire-otel-tracing（tasks 1.1–1.3 / 2.1–2.2 / 3.1–3.2 / 4.0–4.1 / 6.1）

> 一句话（人话）：`otel_spans` 这张 369 MB 的表和往它写数据的一整条链路都拆了——重启后不再建表、不再写 span、`/api/traces` 六个接口下线，事务日志里 `log_cleanup` 只剩 `ai_call_logs` 和向量缓存；AI 调用日志、向量缓存、降级面板、健康门一个字没动。
> **DROP 没在真库上跑过**：本 change 只写了迁移，实际删表等用户批准部署时由迁移链执行。

## 1. 删除清单

### 1.1 整文件删除（`backend-go/internal/platform/tracing/`）

| 文件 | 里面是什么 |
| --- | --- |
| `exporter.go` | `DatabaseSpanExporter` / `NewDatabaseSpanExporter` / `ExportSpans` / `batchInsert` / `convertSpan` / `convertSDK*` |
| `provider.go` | `InitTracerProvider`（注册 `TracerProvider`、采样器、propagator、stdout exporter） |
| `gorm_plugin.go` | `GORMTracePlugin` / `NewGORMPlugin` + create/query/update/delete/row/raw before/after 回调 |
| `handler.go` | `TraceHandler` + `GetTraceByTraceID` / `GetRecentTraces` / `SearchTraces` / `GetTraceStats` / `GetTraceTimeline` / `ExportTraceOTLP` |
| `query.go` | `QueryByTraceID` / `QuerySpansByTraceIDs` / `QueryRecentTraces` / `SearchTraces` / `GetTraceStats` / `BuildSpanTree` / `TraceDetail` 等 |
| `query_test.go` | 上者的单测 |
| `config.go` | `Config` / `DefaultConfig` / `DefaultRetentionDays` / `MaxRetentionDays` / `NormalizeRetentionDays`（只被 provider/exporter/log_cleanup 消费） |
| `config_test.go` | 上者的单测 |
| `model.go` | `OtelSpan` 模型、`EnsureTracingTable`（AutoMigrate + 索引）、`OtelAttribute/Event/Link/Value`、`Marshal*/Unmarshal*`；`ServiceName` 常量移到 `helpers.go` |

> `tracing/config.go`、`gorm_plugin.go`、`model.go` 不在 brief 的点名删除清单里，但不删会留成死代码并残留 `otel_spans` 字面引用（5.1 grep 会查到）。`model.go` 的 `ServiceName` 保留（挪进 `helpers.go`）。

**保留不动**：`helpers.go`（`ServiceName` + `Tracer()`）、`scheduler.go`（`TraceSchedulerTick`）、20+ 处业务代码里的 `otel.Tracer(tracing.ServiceName).Start(...)`、`cmd/instrumenter`、`go.mod` 的 otel 依赖。

### 1.2 存留文件里删掉的部分

| 文件 | 删了什么 |
| --- | --- |
| `cmd/server/main.go` | `traceCfg` 块、`httpclient.SetInstrumentation(...)`、`tracing.InitTracerProvider(...)` 调用与错误分支、`flushTracer` 闭包 + `defer flushTracer()`、`r.Use(otelgin.Middleware(tracing.ServiceName))`、`otelgin` / `tracing` import |
| `internal/app/router.go` | `/api/traces` 路由组（6 条 GET）、`tracing.NewTraceHandler(database.DB)`、`database` / `tracing` import |
| `internal/platform/httpclient/httpclient.go` | `instrumentHTTP` 变量、`SetInstrumentation`、`otelhttp.NewTransport` 包装、`otelhttp` import（`httpclient.New` 现在返回裸 transport） |
| `internal/platform/database/connect_postgres.go` | `cfg.Tracing.InstrumentGORM` 分支 + `db.Use(tracing.NewGORMPlugin())`、`tracing` import |
| `internal/platform/config/config.go` | `TracingConfig` 结构 + `Config.Tracing` 字段、4 条 viper 默认值（`tracing.sample_ratio` / `tracing.retention_days` / `tracing.instrument_gorm` / `tracing.instrument_http`）、`TRACE_SAMPLE_RATIO` / `TRACE_RETENTION_DAYS` / `TRACE_INSTRUMENT_GORM` / `TRACE_INSTRUMENT_HTTP` 解析、`strconv` 与 `tracing` import |
| `internal/admin/scheduler/job_log_cleanup.go` | `traceRetentionDays()`、`otel_spans` 分批删除段、`JobResult.Data` 的 5 个 `last_otel_spans_*` 键（`_deleted` / `_retention_days` / `_batches` / `_remaining` / `_timed_out`）、Summary 里的 `otel_spans=…` 段、`config` / `tracing` import |
| `internal/admin/handler/session_handler.go` | `trace_id` 反查（`traceIDSet` / `traceIDs` / `QuerySpansByTraceIDs`）、`BuildSpanTree` 与 timeline 兜底、span 的 `stretchWindow` 循环、响应 `data.timeline` 键、`summary.span_count` 键（见 §7 未验证项 5）、`tracing` import |
| `internal/app/runtime.go` | `log_cleanup` 的 Description 文案改为 `"Clean up expired ai_call_logs and ai_embedding_cache rows"`、Persistence 说明改为「清理过期的 AI 调用日志和向量缓存」（文案去 otel） |
| `internal/platform/tracing/scheduler.go` | 删 `if !span.IsRecording() { logging.Infof("[tracing] scheduler %q tick: tracing not recording", schedulerName) }` 判空日志与 `logging` import（provider 退役后每次 tick 必命中，否则每个 job 每次 tick 刷一行 INFO；主线程改的） |

### 1.3 配置键 / 接口路径

- 配置键：`tracing.sample_ratio`、`tracing.retention_days`、`tracing.instrument_gorm`、`tracing.instrument_http`；环境变量 `TRACE_SAMPLE_RATIO`、`TRACE_RETENTION_DAYS`、`TRACE_INSTRUMENT_GORM`、`TRACE_INSTRUMENT_HTTP`（结构删了 → 整组一起走；`TRACE_*` 残留只会被忽略）。
- 接口路径（6 条，全删 → 404）：`GET /api/traces`、`GET /api/traces/recent`、`GET /api/traces/search`、`GET /api/traces/stats`、`GET /api/traces/:trace_id/timeline`、`GET /api/traces/:trace_id/otlp`。
- 响应键：`GET /api/ai/sessions/:session_id` 的 `data.timeline`、`summary.span_count`。

### 1.4 新增 / 更新的测试

| 文件 | 内容 |
| --- | --- |
| `internal/platform/tracing/noop_test.go`（新） | 1.3：`Tracer("x").Start(ctx,"s")` → `IsRecording()==false`；`TraceSchedulerTick` 照常执行 fn 并传入非 nil ctx |
| `internal/platform/database/retire_otel_tracing_migration_test.go`（新） | 1.2 / 3.2：Description 四段 + 已注册 + Down 空；「表存在→删」「表不存在→不报错」；PG 事务内删表；完整迁移链跑两遍（含 `pg_tables` 断言，见 §3） |
| `internal/platform/config/config_test.go` | 删 `TestTracingSampleRatioDefaultsAndOverrides`；新增 `TestRetiredTracingConfigKeysIgnored`（config.yaml 残留 `tracing:` 段 + 残留 `TRACE_*` → `LoadConfig` 正常） |
| `internal/platform/httpclient/httpclient_test.go` | 删 otelhttp 包装/`SetInstrumentation` 相关 4 个用例；改为断言默认 transport 就是共享 direct transport、自定义 transport 原样保留 |
| `internal/admin/handler/session_handler_test.go` | 去掉 `tracing.OtelSpan` 造数与 timeline 断言；断言响应无 `timeline`、summary 无 `span_count`；`call_logs`/`trace_id`/token 聚合断言保留 |
| `internal/admin/scheduler/job_log_cleanup_test.go` | 去掉 `EnsureTracingTable`；分批删除契约测试改用 `ai_call_logs`（剩下唯一走分批删除的表）；删 `TestLogCleanupJobUsesConfiguredTraceRetention`；断言 Data 里没有任何含 `otel` 的键 |
| `internal/app/runtime_shutdown_test.go` | 删掉 main.go「`context.WithTimeout(..., 5*time.Second)` = tracer flush 必须有界」源码断言（tracer flush 已不存在） |

## 2. 迁移 `20261216_0001`

- 文件：`backend-go/internal/platform/database/retire_otel_tracing_migration.go`（`retireOtelTracingMigration()`），在 `postgresMigrations()` 末尾 `migrations = append(migrations, retireOtelTracingMigration())` 注册；排序执行器按 Version 排序，落在全链最后。
- Up：`DROP TABLE IF EXISTS otel_spans`（在迁移器默认的「Up + 记版本同一事务」里执行）。
- **不加** `MIGRATIONS_ALLOW_DESTRUCTIVE` 门控（design D2：intent 已明确授权、3 天 TTL、无 UI 消费、备份本就排除）。
- Down：`nil`（删表不可逆）。
- **Description 原文**：

```
drop-table | otel_spans | 原因 retire-otel-tracing：369 MB 无 UI 消费（仅调试 API，前端零引用） | 回退：revert 提交后 EnsureTracingTable 自动重建空表，历史 span 不可恢复（本就 3 天 TTL）
```

（四段 = 动作 `drop-table` | 对象 `otel_spans` | 原因 | 回退；design D2b 的示例写成 `drop-table: otel_spans | 原因 … | 回退：…`，是「动作:对象」合并的三段，与它自己写的「四段」不一致，这里按「四段」落。见 §7 第 6 条。）

## 3. 命令输出摘要

工作目录 `backend-go/`，`uptime` 每次开跑前均 < 2.5（跑完收尾时 1.3）。

| 命令 | 结果 |
| --- | --- |
| `gofmt -l <本次改动文件>` | 空（注：`session_handler_test.go` 里第 171 行附近有他人存量未格式化行，未动） |
| `GOMAXPROCS=2 go build ./...` | exit 0 |
| `GOMAXPROCS=2 go vet ./internal/platform/{tracing,config,httpclient,database}/... ./internal/admin/{handler,scheduler}/... ./internal/app/... ./cmd/server/...` | exit 0 |
| `GOMAXPROCS=2 golangci-lint run <同上 8 个包>` | `0 issues.` |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 <7 个受影响包>` | 全 ok：tracing 0.003s / config 0.008s / httpclient 0.524s / database 0.084s / admin/handler 1.415s / admin/scheduler 1.244s / app 1.209s |
| 隔离 testcontainers（PG）：`go test -count=1 -run 'TestRetireOtelTracing\|TestDestructiveMigration' ./internal/platform/database/` | exit 0，ok 23.3s |
| 隔离 testcontainers（PG）：`go test -v -count=1 -run 'TestRetireOtelTracing' ./internal/platform/database/` | 全 PASS，关键日志见下 |

PG 迁移链证据（`-v` 输出）：

```
=== RUN   TestRetireOtelTracingMigration/drops_existing_table
=== RUN   TestRetireOtelTracingMigration/idempotent_when_table_is_absent
=== RUN   TestRetireOtelTracingMigration/postgres_drops_table_and_reruns_cleanly
--- PASS: TestRetireOtelTracingMigration (18.21s)
=== RUN   TestRetireOtelTracingMigrationChainIdempotent
    before chain run: pg_tables 含 otel_spans = true
    after first chain run: pg_tables 含 otel_spans = false, version recorded = true
    after second chain run: pg_tables 含 otel_spans = false, version recorded = true
--- PASS: TestRetireOtelTracingMigrationChainIdempotent (0.16s)
ok  	syntopica-backend/internal/platform/database	18.401s
```

容器对账：跑前 `docker ps -aq` = 1 个（`52be468d6d8a` 日常 pg，跑了 7 小时）；跑完多了 testcontainers 起的 `pgvector/pgvector:pg18-trixie` 与 `testcontainers/ryuk:0.13.0` 两个（Ryuk 回收在本机不稳，见 testutil 注释），已 `docker rm -f`；再对账 `diff` 一致，只剩 `52be468d6d8a`。**没碰 5432 日常库。**

文档门禁：
- `bash scripts/harness/doc-impact.sh verify openspec/changes/retire-otel-tracing` → 通过（声明: flow api configuration architecture database）
- `bash scripts/harness/check-standards.sh --change retire-otel-tracing` → 通过 412 / 失败 0 / 警告 1（唯一 WARN：新 capability `otel-tracing-retirement` 尚无 main spec，归档合并后自动消）

`git diff --stat`（只列本 change 相关文件；工作树里有其他会话的脏改动，未还原、未格式化）：

```
 backend-go/cmd/server/main.go                      |  30 ---
 .../internal/admin/handler/session_handler.go      |  45 +---
 .../internal/admin/handler/session_handler_test.go |  72 ++----
 .../internal/admin/scheduler/job_log_cleanup.go    |  72 ++----
 .../admin/scheduler/job_log_cleanup_test.go        | 110 +++------
 backend-go/internal/app/router.go                  |  13 -
 backend-go/internal/app/runtime.go                 |   4 +-
 backend-go/internal/app/runtime_shutdown_test.go   |   2 -
 backend-go/internal/platform/config/config.go      |  45 ----
 backend-go/internal/platform/config/config_test.go |  50 ++--
 .../internal/platform/database/connect_postgres.go |   7 -
 .../platform/database/postgres_migrations.go       |   2 +
 .../internal/platform/httpclient/httpclient.go     |  38 +--
 .../platform/httpclient/httpclient_test.go         |  65 +----
 .../internal/platform/tracing/config.go            |  57 -----
 .../internal/platform/tracing/config_test.go       |  59 -----
 .../internal/platform/tracing/exporter.go          | 181 --------------
 .../internal/platform/tracing/gorm_plugin.go       | 253 -------------------
 .../internal/platform/tracing/handler.go           | 255 --------------------
 .../internal/platform/tracing/helpers.go           |   9 +
 .../internal/platform/tracing/model.go             | 118 ---------
 .../internal/platform/tracing/provider.go          |  68 ------
 .../internal/platform/tracing/query.go             | 267 ---------------------
 .../internal/platform/tracing/query_test.go        |  65 -----
 24 files changed, 127 insertions(+), 1760 deletions(-)
```

新增（未跟踪）：`internal/platform/tracing/noop_test.go`、`internal/platform/database/retire_otel_tracing_migration.go`、`internal/platform/database/retire_otel_tracing_migration_test.go`、`docs/reference/database/_conventions.md`、`docs/reference/database/SCHEMA_CHANGELOG.md`、`openspec/changes/retire-otel-tracing/verify.md`。

## 4. 文档改动清单

| 文件 | 改了什么 |
| --- | --- |
| `docs/reference/database/SCHEMA_CHANGELOG.md`（新） | 表结构变更台账，表头：日期 / change / 迁移版本 / 动作 / 对象 / 可逆性 / 跨版本注意 / 回退；本次 DROP `otel_spans` 作首条 |
| `docs/reference/database/_conventions.md`（新） | 「表结构变更规范」六条（按 design D2c 原文）；文件头注明与 `tables/_conventions.md`（表结构事实）的分工 |
| `docs/reference/constraints-index.md` | 「执行规范」表加一行：数据库表结构变更 / 迁移 → `database/_conventions.md` + `database/SCHEMA_CHANGELOG.md` |
| `docs/reference/architecture/tracing.md` | 改为「已退役」指针页：还剩什么 / 已退役什么 / 替代观测入口 / 回退办法 / 历史 |
| `docs/reference/architecture/overview.md` | §6 链路追踪改「已退役」；API 表 `/api/traces` 划掉标 404；详细文档索引措辞 |
| `docs/reference/architecture/runtime.md` | 启动主线删第 7 步（`InitTracerProvider`）、第 9 步去 `otelgin`，后续重新编号（14→13 步）；第 14 步去 `tracer Shutdown` 字样 |
| `docs/reference/architecture/map.md` | 链路追踪行标已退役；日报 / Digest 行的架构文档从 `tracing.md` 改指 `runtime.md §Scheduler` |
| `docs/reference/architecture/method-instrumenter.md` | 头部加「已退役」状态块；「数据库里怎么验证」改「已失效（历史参考）」；修掉指向 `tracing.md §2` / `§查询 API` 的悬空引用 |
| `docs/reference/flow/scheduler.md` | `log_cleanup` 清单行去掉 `otel_spans`（补 `ai_embedding_cache` 14 天与队列表行）；「变更溯源」表加 2026-12-16 `retire-otel-tracing` 一行（链当前 change 目录） |
| `docs/reference/configuration.md` | 删 `TRACE_SAMPLE_RATIO` / `TRACE_RETENTION_DAYS` / `TRACE_INSTRUMENT_GORM` / `TRACE_INSTRUMENT_HTTP` 四行 + 默认值表 Tracing 五行；表下补一条「已退役，残留键被忽略」 |
| `docs/reference/api/traces.md` | 改为「已下线」页：六接口列表标 404 + 替代观测入口 |
| `docs/reference/api/_index.md` | traces 行标「已下线，六接口 404」 |
| `docs/reference/api/ai-sessions.md` | 去掉「trace_id 反查 / `QuerySpansByTraceIDs` / `BuildSpanTree`」段与 `timeline`/`span_count` 响应字段；`call_logs` 口径不变 |
| `docs/reference/api/ai-call-logs.md` | 头部措辞：`/api/traces` 已退役，本表与端点不受影响 |
| `docs/reference/database/tables/tracing.md` | 改为「已删表：`otel_spans`」页（指向台账 + tracing.md） |
| `docs/reference/database/_index.md` | 域表行标已删、追踪域小节改成「表已删」、ER 图文末去掉 `otel_spans` 框线行 |
| `docs/reference/database/DATA_LIFECYCLE.md` | `log_cleanup` 行去掉 `DELETE FROM otel_spans …` 段，保留 `ai_call_logs` 分批删除并指向新 Data 键 `last_ai_call_logs_*` |
| `docs/reference/deployment.md` | 「监控」节整段改为「已退役」说明 + 替代观测入口 + 迁移版本号 |
| `docs/README.md` | 加 `database/_conventions.md` 与 `database/SCHEMA_CHANGELOG.md` 两行索引 |

未动（故意）：`flow/ai-summary.md` 与 `flow/scheduler.md` 的 2026-12-11 等历史溯源行（历史事实）、`deployment.md` 的 autovacuum 调参注释（457/482 行，历史理由）与备份排除段（648 行，字面与脚本一致）、`scripts/db/backup-key-tables.sh`（见 §7）、`openspec/` 的 proposal / design / specs（不改契约）。

## 5. 部署后影响 + 需要的操作

**(a) 部署后用户可见变化**
- 设置页 → 诊断 → 运行状态 → 调度器状态里，`log_cleanup` 的 `last_run_summary` 不再是 `…, otel_spans=N/3d (…), …`，`last_execution_result` 里也没有 `last_otel_spans_*` 了；其它字段照旧。
- 磁盘：`otel_spans` 369 MB 随 DROP 消失（实际磁盘回收由 PG autovacuum 慢慢做）。
- 调 `GET /api/traces/*` 变成 404（前端本来就没引用过这些接口）。
- 设置页降级面板、AI 健康卡片、AI 调用日志、`/api/ai/sessions/:session_id`（少 `timeline` 键）都照常。
- 启动日志里没有 `[tracing] TracerProvider initialized successfully` 这类行了；`TraceSchedulerTick` 的 `tracing not recording` 噪声行也已删掉（见 §1.2）。

**(b) 需要用户操作**
- 批准部署后**重启一次后端**（迁移链自动跑 `20261216_0001`，1~3 秒），其他什么都不用做。
- `config.yaml` 里的 `tracing:` 段和 `TRACE_*` 环境变量可留可删，不影响启动。

**(c) 旧数据怎么降级**
- 历史 span 数据随 DROP 不可恢复（本就 3 天 TTL、无 UI 消费、备份已排除，可接受）。
- 回退（revert 提交 + 重启）：`EnsureTracingTable` 会随代码回来并重建**空表**，写入链恢复；`schema_migrations` 里 `20261216_0001` 那行对旧代码无害。
- `ai_call_logs`（含 `trace_id` 列、`idx_call_logs_trace`）、`ai_embedding_cache`、降级观测、健康门一字未改。

## 6. 回退办法

1. `git revert` 本 change 对应提交（或把本 change 的改动逆向撤回）。
2. 重启后端：`EnsureTracingTable` 回来 → 空 `otel_spans` 表自动建回；provider / GORM 插件 / `otelgin` / httpclient 包装 / `/api/traces` / timeline / log_cleanup otel 段一起回来。
3. **回退后再前滚（坑）**：`schema_migrations` 已记 `20261216_0001`，迁移链会跳过该版本（`migrator.go` 的 appliedVersions 判断），所以回退期间旧代码的 `EnsureTracingTable` 若重建了空表，前滚后这张表会永久留下。先手工 `DROP TABLE IF EXISTS otel_spans`（或删 `schema_migrations` 该行）再启动；当前迁移实现是裸 `DROP TABLE IF EXISTS`（没有 `tableExists` 分支，表不存在也不报错），因此手工 DROP 不是可选项而是必需。`psql -c` 没有 dry-run——先 `count(*)` 留底、确认备份，或用事务包 `BEGIN; …; ROLLBACK;` 演练。
4. 历史 span 不可恢复。

## 7. 未验证项 / 留给主线程与 review 的观察

1. **真库部署未验证**：重启后 `pg_tables` 无 `otel_spans`、启动日志无 tracing 行、`log_cleanup` 跑一次成功且 Data 无 otel 键、降级面板可用、`GET /api/traces/recent` 等六路径实机 404 —— 按红线「不碰日常库」没碰 5432，等用户批准部署后由主线程复核。
2. **前端没跑**（ui-impact: none、前端零引用、未改前端文件）；也没跑全量 `go test ./...`（红线：只跑受影响包）。
3. **迁移在 33 万行表上的实际耗时**没测（隔离库表很小）；design 预估持 AccessExclusiveLock 1~3 秒。
4. ✅ **`TraceSchedulerTick` 的日志噪声（已处理）**：brief 原本要求不动 `TraceSchedulerTick`，但 provider 退役后 `if !span.IsRecording() { logging.Infof("[tracing] scheduler %q tick: tracing not recording", schedulerName) }` **每次调度 tick 都会命中**（每个 job 每次 tick 一行 INFO，15 个调度器）；已删掉该分支与 `logging` import（见 §1.2）。
5. **`summary.span_count` 也一起删了**：brief / design D4 只点名 `timeline`，但 `span_count` 同样只按 `otel_spans` 行数算，留着只能硬编码 0（design D3 说「删干净更诚实」）；前端 grep 零引用；已写进 `api/ai-sessions.md`。若 review 要求保留 `span_count: 0` 请告知（一行）。
6. **迁移 Description 用严格四段** 而不是 design D2b 示例的三段形式（`drop-table: otel_spans | 原因 … | 回退：…`）；如 review 要求照抄示例，改一行字符串即可。
7. **备份排除清单**：原 verify 未改；审查 R-7 后已删掉主脚本 `scripts/db/backup-key-tables.sh` 的 `otel_spans` 行（smoke 计数 13→12 同步，见 §8）；`desktop/lab/embeddedpg/scripts/backup-key-tables-embedded.sh` 仍列，属 lab 脚本、无害（见 §8「已知、不处理」）。
8. **历史迁移里的 `otel_spans` 字面引用**仍在 `postgres_migrations.go:1978/2024`（20260917 那条迁移，`tableExists(db,"otel_spans")` 守卫的旧索引清理）——历史迁移不改；5.1 grep 会看到它，属预期。
9. **`scheduler_test` / 其它包**未新增针对 `/api/traces` 的 404 行为测试：`app.SetupRoutes` 依赖各域单例，造完整 gin 引擎成本高，404 由「路由未注册」+ 无对应 handler 保证，靠部署后 curl 复核。

## 8. 审查整改（code-review R-1～R-5 + 两项建议）

> 来源：`review.md`（2026-12-16）。已修：R-1（阻断）、R-2、R-3、R-4、R-5，以及建议项 R-6 的前端死键与 R-7 的主脚本排除清单一并处理；其余建议记入「已知、不处理」。

### R-1（阻断）trace ID 自铸，恢复降级观测分组键

- 新文件 `backend-go/internal/platform/airouter/trace_context.go`：`ensureTraceID(ctx)`——`trace.SpanContextFromContext(ctx).HasTraceID()` 为 false 时用 `crypto/rand` 生成 16 字节 trace ID，`trace.ContextWithSpanContext(ctx, trace.NewSpanContext(trace.SpanContextConfig{TraceID: tid}))` 注入；已有 trace ID 时原样返回。
  - 注：brief / review 建议的 `trace.SpanContextWithTraceID` 在 otel v1.44.0 不存在（已核 `trace` 包源码），等价落为 `trace.NewSpanContext(...)`。
- 注入点（写 `AICallLog` 的公共入口；全仓 grep `LogCall` 确认只有 `airouter/router.go` 9 处调用，公共入口是 `Chat` / `Embed` / `LogLocalFailure`，`embedSingle` / `embedBatch` / `embedViaBindings` 都在 `Embed` 的 ctx 链上）：
  - `Router.Chat`（`Start` 之后）
  - `Router.Embed`（`Start` 之后，`ctx` 重新赋值）
  - `Router.LogLocalFailure`（nil 守卫之后）
  - **不在** `Store.LogCall` 里生成——同一次调用的多条尝试行共享链起点铸出的 ID。
- 新增测试 `backend-go/internal/platform/airouter/trace_context_test.go`：
  - `TestRouterChatSynthesizesTraceIDForCallLog`：无 provider 时 `Router.Chat` 写出的 `AICallLog.TraceID` 非空、32 位 hex、`trace.TraceIDFromHex` 可解析。
  - `TestRouterChatFallbackRowsShareTraceID`：一次 `Router.Chat` 的「primary 空响应失败行 → backup 成功行」两条 log 的 `TraceID` 相同且合法。
  - 输出：`--- PASS: TestRouterChatSynthesizesTraceIDForCallLog (0.02s)` / `--- PASS: TestRouterChatFallbackRowsShareTraceID (0.02s)`；整包 `ok syntopica-backend/internal/platform/airouter 1.219s`。

### R-2 go.mod tidy

- `cd backend-go && GOPROXY=off go mod tidy`：
  - go.mod：删 `go.opentelemetry.io/contrib/instrumentation/github.com/gin-gonic/gin/otelgin v0.67.0`、`go.opentelemetry.io/otel/exporters/stdout/stdouttrace v1.42.0`；`otelhttp v0.69.0` 降为 `// indirect`；`golang.org/x/sys v0.45.0` 由 indirect 提为 direct（HEAD 既有 drift，`internal/platform/localpg/*.go` 直接 import，非本 change 造成）。
  - go.sum：删 otelgin / b3 / stdouttrace 共 6 行。
- `GOMAXPROCS=2 go build ./...` → exit 0。

### R-3 verify.md 与代码对齐（`scheduler.go`）

- `verify.md`：§1.2 增 `tracing/scheduler.go` 行（删 `logging` import 与 `if !span.IsRecording() { logging.Infof(...) }` 判空日志）；§5(a) 删掉「但会出现 …tracing not recording」句；§7.4 由「请主线程定夺」改为「已处理」。
- 证据：`git diff -- backend-go/internal/platform/tracing/scheduler.go` 删 1 行 import + 4 行判空分支。

### R-4 `sd-card-io-guard.sh` 去掉 `otel_spans` 巡检

- `scripts/harness/sd-card-io-guard.sh:276`：`relname IN ('topic_tag_embeddings','semantic_labels')`；`:294`：`for table in topic_tag_embeddings semantic_labels`。
- `scripts/harness/sd-card-io-guard.smoke.sh`：夹具删 `otel_spans` 行；R-8 的 WARN 断言改用 `SEM_LIVE=1000 SEM_DEAD=500` + `semantic_labels` 尺寸。
- 输出：`bash scripts/harness/sd-card-io-guard.smoke.sh` → `PASS: sd-card-io-guard smoke`；`bash -n` 通过。

### R-5 `SCHEMA_CHANGELOG.md` 回退列补「回退后再前滚」

- `docs/reference/database/SCHEMA_CHANGELOG.md` 首条「回退」列补：回退后再前滚时 `schema_migrations` 已记 `20261216_0001`，迁移链跳过、不会重跑；回退期间 `EnsureTracingTable` 若重建了空表，须先手工 `DROP TABLE IF EXISTS otel_spans`（`psql -c` 无 dry-run，先 `count(*)` 留底并确认备份）再启动；当前迁移是裸 `DROP TABLE IF EXISTS`（无 `tableExists` 分支，表不存在也不报错）。
- `verify.md` §6 第 3 条同步改写（原先把删版本记录写成「可选项」，现写明手工 DROP 是必需 + 红线提醒）。

### 建议项 1（R-6 子集）：前端死键 `last_otel_spans_deleted`

- `front/app/types/scheduler.ts`：删 `last_otel_spans_deleted?: number`。
- `front/app/utils/schedulerMeta.ts` `log_cleanup` 分支：删 spans 读取与 `条追踪` 段，仅保留 `last_ai_call_logs_deleted` 的「清理了 N 条 AI 日志」。
- 全 `front/app/` grep 零其它引用。
- 输出：`pnpm exec eslint app/utils/schedulerMeta.ts app/types/scheduler.ts` 无输出（通过）；`pnpm test:unit app/utils/schedulerMeta.test.ts --maxWorkers=2` → `9 passed (9)`。未跑 `nuxi typecheck`（删可选字段 + 零引用；类型检查归归档门禁）。

### 建议项 2（R-7 子集）：备份排除清单去 `otel_spans`

- `scripts/db/backup-key-tables.sh` `EXCLUDED` 删 `otel_spans`（13→12 张）。
- `scripts/db/backup-key-tables.smoke.sh`：`EXPECTED` 同步 + 头部注释 / A 节标题 / ok 文案 `13 张`→`12 张`。
- `docs/reference/deployment.md:648` 排除范围列举同步删 `otel_spans`。
- 输出：awk 复算 `EXCLUDED_LIST` 恰 12 行、与 `EXPECTED` 一致；`bash -n` 两脚本通过。完整 smoke 需要连 5432 日常 PG 容器建一次性测试库，按红线未跑（留给主线程）。

### 已知、不处理（其余建议项）

- R-7 剩项：`desktop/lab/embeddedpg/scripts/backup-key-tables-embedded.sh:34` 仍列 `otel_spans`——lab 嵌入式脚本，`pg_dump --exclude-table` 对不存在的表不报错，无害，不在本 change 范围。
- R-8：`scripts/research/performance-baseline/stack/start.sh:117` 仍注入 `TRACE_SAMPLE_RATIO=0`——配置已退役被忽略，属 `establish-performance-baseline`。
- R-9：`config_test.go` 的 `TestRetiredTracingConfigKeysIgnored` 是弱断言（未放已知键自证文件已读）；同文件 `:36-60` 已证明 `LoadConfig(dir)` 会读 `config.yaml`，不改。
- R-10：文档小偏差 / 存量格式——`architecture/tracing.md:25` 写「三个 Data 键」实现删了 5 个；`method-instrumenter.md:55/92-100` 现在时描述；`runtime.go:456` 注释仍提 tracer flush；`session_handler_test.go:171-177` HEAD 存量未 gofmt 行未顺手改（避免与其它会话改动冲突）。
- R-11：`noop_test.go` 未加 trace ID 断言——trace ID 现在铸在 `airouter` 入口，noop tracer 本身行为未变。

### 收尾校验（本轮）

| 命令 | 结果 |
| --- | --- |
| `gofmt -l internal/platform/airouter/{router.go,trace_context.go,trace_context_test.go}` | 空 |
| `GOMAXPROCS=2 go vet <9 个包>` | exit 0 |
| `GOMAXPROCS=2 golangci-lint run <9 个包>` | `0 issues.` |
| `GOMAXPROCS=2 go build ./...` | exit 0 |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 <9 个包>` | 全 ok（airouter 1.219s / tracing 0.003s / config 0.008s / httpclient 0.546s / database 0.087s / admin/handler 1.418s / admin/scheduler 1.267s / app 1.214s / cmd/server 0.031s） |
| `bash scripts/harness/sd-card-io-guard.smoke.sh` | `PASS: sd-card-io-guard smoke` |
| `front: pnpm exec eslint`（2 文件） | 通过 |
| `front: pnpm test:unit app/utils/schedulerMeta.test.ts --maxWorkers=2` | `9 passed (9)` |

（开跑前 load1 在 0.15～7.6 间波动，跑测试时 1.48；未跑全量 `go test ./...`、未碰日常库、未 commit。）

## 主线程收尾（2026-12-16 01:05）

- 5.1 code-review 首轮不通过（阻断 1 / 应修 4 / 建议 6），R-1～R-5 及两个建议已整改，G2 改为到了。
- 主线程另删 `tracing/scheduler.go` 的 `tracing not recording` 噪声日志与 logging import。
- 提交 `74091bb2`，索引态在临时 worktree `go build ./...` 通过。`router.go` / `postgres_migrations.go` 按 hunk 挑选，未混入其他会话的 aiModelSpec 改动。
- `docs/reference/deployment.md` 与 `scripts/db/backup-key-tables.sh` 的 otel 排除项删除属本 change，但与 harden-pg-backup 的改动交织，随该 change 一并提交。
- **待用户批准**：部署（重启执行 DROP，33 万行约 1～3 秒锁表，与停机重叠）。

## 部署验证（2026-12-16 08:44）

- 时间线：00:49 其他会话重启过后端，当时工作树已含本 change 迁移，DROP 已在那次执行（`schema_migrations` 含 `20261216_0001`），但二进制是审查整改前版本（仍有 `tracing not recording` 噪声日志、无 R-1 trace_id 修复）。
- 08:44:43 主线程 `start-dev.sh back --restart`（load1 0.24），线上二进制 = 提交 `74091bb2` + 工作树中其他会话的 `aiModelSpecFieldsMigration()` 注册行（纯加列 5 个，`20261214_0001` 已执行，属 rework-ai-model-manager-and-nav-badges，用户批准连带）。
- 结果：`/health` 200、页面 200、`/api/traces/recent` 404、`/api/ai/observability/degradations` 200；`pg_tables` 无 `otel_spans`；新进程启动后 `INSERT INTO otel_spans` 0 条、`tracing not recording` 0 条；库大小 6017 → 5657 MB（−360 MB）。
- 待观察：R-1 trace_id 自铸——部署后尚无 AI 调用（`ai_call_logs` 近 2 小时 0 行），需等首次调用后核对 `trace_id` 非空。
