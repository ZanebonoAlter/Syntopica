# review — retire-otel-tracing（code-review，tasks 5.1）

> 审什么：工作树未提交改动（`git status --short -- backend-go docs/reference`，已剔除 brief 点名的他人脏改动）对照 `specs/otel-tracing-retirement/spec.md`（3 Requirement / 6 Scenario）与 `design.md` D1–D4 / D2b / D2c。
> 一句话：写入链、迁移、接口、配置、`log_cleanup`、`GetSession`、文档都拆得干净，lint/vet/build/受影响包测试全绿；**但 tracer 退役有个没被 design 覆盖的副作用——`ai_call_logs.trace_id` 从此全空，降级观测按它分组的「还原降级链」会失效**，这与 spec 保留项条款和用户「其他几个都有用不要动」相悖，列为阻断。
> 真库未碰（红线）；`DROP` 实效与 404 实机复核留给部署后（verify.md §7.1 已列）。

## 阻断

### R-1 2026-12-16【High】tracer 退役后 `ai_call_logs.trace_id` 新行全空，降级观测失去分组键
- **状态**：待处理
- **位置**：
  - 写入点（本 change 未改）：`backend-go/internal/platform/airouter/store.go:58-59` —— `if sc := trace.SpanContextFromContext(ctx); sc.HasTraceID() { logEntry.TraceID = ... }`
  - 链起点（本 change 未改）：`backend-go/internal/platform/airouter/router.go:219`（`Router.Chat`）、`:548`（`Router.Embed`）、`store_vendor.go:542`
  - 读方（本 change 未改）：`backend-go/internal/platform/airouter/observability.go:189-199`（`QueryDegradations` 按 `trace_id` 分组，空值每行自成组）
- **问题**：design D1 只论证了「业务 `Start` 调用变 no-op、零 I/O」，没论证「no-op span 没有 trace ID」对 `ai_call_logs.trace_id` 的影响。变更前每条 `Router.Chat` 的全部尝试共享一个有效 trace_id（被采样 drop 的 span 也带 ID）；变更后 `HasTraceID()` 恒 false，新行 `trace_id=''`。`QueryDegradations` 把空 trace_id 行当「单行组」处理（设计初衷是兼容历史无 trace 行，见 `observability_test.go:204`），于是：
  - 一次「失败→顺位命中」的降级不再能拼成链 → `events` 里永远没有 `fallback` / `structured` 事件，`stats.degradations` 恒 0；
  - `stats.calls` 从「链数」变成「尝试数」，`stats.failures` 从「全链失败数」变成「失败尝试数」——一次成功兜底会被记成 1 次失败、0 次降级。
  - 7 天窗口滚完后（旧的有 trace_id 行被 `log_cleanup` 清掉）设置页降级面板就彻底「看不见降级」。
  违反：spec Requirement 3「降级观测 `/api/ai/observability/degradations` … 行为不变」；`docs/reference/flow/ai-summary.md:14` 粗体「同一调用的全部尝试共享 trace_id，可还原降级链」；既有 capability `ai-route-observability` spec:26-36（fallback 事件要 from→to，需同组两行）；用户 G2 / U1「其他几个都有用不要动」。AI 健康门不受影响（`aihealth` 靠探针，不读 trace_id，已核）。
- **证据**：
  - 实测（临时目录，`go.opentelemetry.io/otel v1.44.0`，无 provider）：`otel.Tracer("x").Start(ctx,"s")` → `span.SpanContext().HasTraceID()=false`、返回的 ctx `SpanContextFromContext(...).HasTraceID()=false`；加 `trace.WithNewRoot()`（`TraceSchedulerTick` 的用法）同样 false。
  - SDK 源码 `$GOMODCACHE/go.opentelemetry.io/otel/sdk@v1.44.0/trace/tracer.go` `newSpan`：注释「Always generate a new span ID so other components can rely on a unique span ID, even if the Span is non-recording」，`!isRecording` 时返回 `newNonRecordingSpan(sc)`（sc 带有效 tid）；`Start` 里 `newCtx := trace.ContextWithSpan(ctx, s)` 把它注入 ctx。HEAD 的 `provider.go:52` 采样器是 `ParentBased(TraceIDRatioBased(0.05))`——所以变更前 fill 率是 100%，不是 5%。
  - `observability.go:192-196`：`key := r.TraceID; if key == "" { key = "#row-<id>" }`；`report.Stats.Calls = len(groups)`。
  - `noop_test.go` 只断言 `IsRecording()==false`，没覆盖 trace ID，所以没拦住。
- **建议**：在**链起点**给 ctx 自铸 trace ID（不能放 `Store.LogCall`——它每次尝试调一次，放那里仍是每行一组）：`router.go:219` / `:548` 等顶层入口 `Start` 之后，若 `trace.SpanContextFromContext(ctx).HasTraceID()` 为 false，生成 32 字节随机 `trace.TraceID` 并 `ctx = trace.ContextWithSpanContext(ctx, trace.NewSpanContext(trace.SpanContextConfig{TraceID: tid}))`；补两条测试：① 同一次 `Router.Chat` 两次 `LogCall` 共享同一非空 trace_id；② 用 `LogCall` 真实写入的「失败→成功」两行喂 `QueryDegradations`，能还原出 1 条 `fallback` 事件、`calls=1`。`store.go` / `router.go` 当前不在另一会话脏文件清单里（脏的是 `openai_compatible.go` / `store_vendor.go`），可改，提交时请主线程协调。若主线程想接受面板失明，必须改 spec Req 3 与 `ai-summary.md:14` 的措辞并经用户确认——与 U1 相悖，不建议。

## 应修

### R-2 2026-12-16【Medium】go.mod 未 tidy：退役的插桩/导出器仍是直接依赖
- **状态**：待处理
- **位置**：`backend-go/go.mod:17,20`（`otelgin v0.67.0`、`stdouttrace v1.42.0`），`go.sum`（`contrib/propagators/b3`）
- **问题**：design D1「go.mod 保留 otel 依赖」指的是 API（`go.opentelemetry.io/otel` + `otel/trace`），现由 44 个业务文件继续 import，正确。但 `otelgin` / `otelhttp` 包装 / `stdouttrace` / `sdk` exporter 的代码已删，全仓（含测试、含 `cmd/`）零 import，`go.mod` 却原样未动——AGENTS.md 后端验证清单含 `go mod tidy`。
- **证据**：`GOPROXY=off go mod tidy -diff` 输出：删 `otelgin`、`stdouttrace` 两行直接依赖，`otelhttp` 降为 `// indirect`，`go.sum` 少 3 行。`otel/sdk` 因 `internal/topicgraph/service/daily_report_tracing_test.go` 的 tracetest 仍需保留。
- **建议**：`cd backend-go && go mod tidy` 后把 go.mod / go.sum 纳入本 change 提交。注意 diff 里 `golang.org/x/sys` 会从 indirect 提到 direct——那是 HEAD 既有 drift（`internal/platform/localpg/platform_*.go` 直接 import，非本 change 造成），提交说明里点一句即可。

### R-3 2026-12-16【Low】verify.md 与代码不一致：`scheduler.go` 的日志噪声行其实已经删了
- **状态**：待处理
- **位置**：`openspec/changes/retire-otel-tracing/verify.md` §1.2（删 `scheduler.go` 未列）、§5(a) 末条「但会出现 `[tracing] scheduler … not recording`」、§7.4「一行没改…请主线程定夺」
- **问题**：工作树 `backend-go/internal/platform/tracing/scheduler.go` 的 diff 删掉了 `logging` import 与 `if !span.IsRecording() { logging.Infof(...) }` 四行（mtime 00:17，晚于 verify.md），verify.md 仍按「未改」叙述。归档门禁读 verify.md，自述与实际不符会误导归档对账。
- **证据**：`git diff -- backend-go/internal/platform/tracing/scheduler.go`；`sed -n '1,25p'` 当前文件已无该分支。
- **建议**：verify.md §1.2 加一行「`tracing/scheduler.go`：删 `IsRecording()` 判空日志（否则每个 tick 刷一行）」；§5(a) 删掉「但会出现…」；§7.4 改为「已处理」。

### R-4 2026-12-16【Low】`sd-card-io-guard.sh` 仍巡检 `otel_spans`，表删后 `tables` 检查会被永久标 skipped
- **状态**：待处理
- **位置**：`scripts/harness/sd-card-io-guard.sh:276`（`relname IN ('otel_spans',…)`）、`:294`（`for table in otel_spans …`）；夹具 `sd-card-io-guard.smoke.sh:32,198`
- **问题**：brief 要求全仓残留「只能是注释或迁移本身」。这两行是活代码：DROP 后每轮输出「otel_spans 无表统计」；quiet 模式下 `report()`（:105-116）把 `check_levels[tables]` 从 `OK` 改成 `skipped`，盖掉另外两张表的 OK 结论（`rc` 不变，不报错，但检查结论失真）。
- **证据**：`sed -n '270-300p'`；`report()` 的 `skipped` 分支 `if [[ ${check_levels[$check]:-} != over ]]; then check_levels[$check]=skipped; fi`。
- **建议**：两处列表删掉 `otel_spans`，同步 smoke 夹具。属 `scripts/harness/`，不在 brief 范围内，交主线程决定并入本 change 还是单独清。

### R-5 2026-12-16【Low】台账「回退」列漏写「回退后再前滚」的坑
- **状态**：待处理
- **位置**：`docs/reference/database/SCHEMA_CHANGELOG.md:10`「回退」列；`verify.md` §6 第 3 条
- **问题**：revert 后旧代码的 `EnsureTracingTable` 重建空表并恢复写入，但 `schema_migrations` 已记 `20261216_0001`；再部署新代码时迁移跳过，表永久留下、再次长到几百 MB。verify.md §6.3 把删版本记录写成「想让迁移链干净」的可选项，没说它是再前滚的前置条件。台账是「离线可读的跨版本升级清单」（D2b），这正是该写的那一句。
- **证据**：`migrator.go:160-162` `if appliedVersions[migration.Version] { continue }`。
- **建议**：台账回退列与 verify.md §6 补一句「回退过再前滚：先手工 `DROP TABLE IF EXISTS otel_spans`（或删 `schema_migrations` 该行）再启动」，并带上 `psql -c` 无 dry-run 的红线提醒。

## 建议

### R-6 2026-12-16【Low】前端残留 `last_otel_spans_deleted`（死代码，不会崩）
- **位置**：`front/app/types/scheduler.ts:88`、`front/app/utils/schedulerMeta.ts:184-186`
- **说明**：可选字段 + `!== undefined` 守卫，后端不再返回就只是「不显示 N 条追踪」。proposal 明确不动前端，记为后续清理项。

### R-7 2026-12-16【Low】备份排除清单仍含 `otel_spans`，与新规范③的字面不符
- **位置**：`scripts/db/backup-key-tables.sh:50`、`desktop/lab/embeddedpg/scripts/backup-key-tables-embedded.sh:34`、`scripts/db/backup-key-tables.smoke.sh:54`
- **说明**：`pg_dump --exclude-table` 对不存在的表不报错，无害；但 `_conventions.md` 规则③写「备份排除清单或保留策略已更新」，首条 change 自己没做。要么三处一起删，要么在台账注明「保留以兼容回退窗口」。`deployment.md:648` 同步。

### R-8 2026-12-16【Low】`start.sh` 仍注入 `TRACE_SAMPLE_RATIO=0`
- **位置**：`scripts/research/performance-baseline/stack/start.sh:117`
- **说明**：现被忽略，无害；文件属 establish-performance-baseline，建议在那边顺手清。

### R-9 2026-12-16【Low】配置残留单测是「弱断言」
- **位置**：`backend-go/internal/platform/config/config_test.go:128-147`
- **说明**：只断言 `AppConfig.Server.Port == "5100"`（默认值）——yaml 没被读到也过（`LoadConfig("./definitely-missing")` 同样 NoError）。同文件 :36-60 的用例已证明 `LoadConfig(dir)` 会读 `dir/config.yaml`，所以不是空转，但建议在 yaml 里放一个已知键（如 `server.port: "5199"`）并断言，让这条测试自证「文件读了、tracing 段被忽略」。

### R-10 2026-12-16【Low】文档小偏差与存量格式
- `docs/reference/architecture/tracing.md:25`「`last_otel_spans_*` 三个 Data 键」——实际删了 5 个（`_deleted/_retention_days/_batches/_remaining/_timed_out`，`job_log_cleanup.go` diff 可见；design D3 也写三个，实现是超集）。
- `docs/reference/architecture/method-instrumenter.md:55`、`:92-100` 仍用现在时描述 otelhttp / otelgin（头部状态块已声明三层删除，可加删除线免误读）。
- `backend-go/internal/app/runtime.go:456` 注释仍提「tracer flush」。
- `backend-go/internal/admin/handler/session_handler_test.go:171-177` gofmt 未格式化——HEAD 即如此（`git show HEAD:… | gofmt -l` 命中），非本 change 引入；文件本次已在改，顺手 `gofmt -w` 即可。

### R-11 2026-12-16【Low】`noop_test.go` 补 trace ID 断言
- **位置**：`backend-go/internal/platform/tracing/noop_test.go`
- **说明**：现只断言 `IsRecording()==false`。无论 R-1 怎么定，建议补一条显式断言把「无 provider → span 与 ctx 均无 trace ID」钉成测试里的文档化事实，免得下一个依赖 trace_id 的读方再踩。

## 逐项核对（brief 11 项）

| # | 项 | 结论 | 依据 |
| --- | --- | --- | --- |
| 1 | D1 边界 | ✅ | 含 `otel.Tracer(...).Start` 的 44 个文件与脏文件交集只有 `tracing/helpers.go`（定义处）和另一会话的 `openai_compatible.go` / `store_vendor.go`（其 diff 的 ± 行不含 otel/tracing）；`helpers.go` 保留 `ServiceName` 常量 + `Tracer()`；`scheduler.go` 保留 `TraceSchedulerTick` 且仍 `fn(ctx)`（`noop_test.go` 断言）；`git status -- backend-go/cmd/instrumenter` 为空 |
| 2 | N1 边界 | ✅（表/代码）⚠️（数据语义见 R-1） | `models/ai_models.go` 脏 hunk 只在 :118-123（`AIModel`，他人改动），`AICallLog` :160-179（含 `TraceID` :176）、`AIEmbeddingCache` :192-200 未动；`idx_call_logs_trace` 定义在 `postgres_migrations.go:3882`，本 diff 只加两行 append；`observability.go` / `observability_test.go` git status 为空；`aihealth` 不读 trace_id |
| 3 | 写入链拆干净 | ✅ | 全仓非测试 grep：Go 里 `otel_spans` / `InitTracerProvider` / `EnsureTracingTable` / `otelgin` / `otelhttp` / `NewGORMPlugin` / `SetInstrumentation` 只剩注释、`retire_otel_tracing_migration.go` 与 20260917 历史迁移（:1978/2024，`tableExists` 守卫）；`TRACE_SAMPLE_RATIO` 只剩 `config_test.go:129`（验证被忽略）；`main.go` 启动路径无 `otel.Set*` / `sdktrace` / `stdouttrace`；`httpclient.New` = `opts → base=c.Transport 或 sharedDirect() → c.Transport=base`，`WithTransport` 原样保留，测试断言 `c.Transport == sharedDirect()` / `== custom`；非 Go 残留见 R-4 / R-6 / R-7 / R-8 |
| 4 | 迁移 `20261216_0001` | ✅ | `retire_otel_tracing_migration.go:22` `DROP TABLE IF EXISTS otel_spans`；`main.go:183 automigrate` → `:191 migrate`，`OtelSpan` 模型与 `EnsureTracingTable` 已删故不会重建；`migrator.go:209-213` 按 Version 排序，`20261216_0001` 是全链最大（尾部 append 那批最大为 `20261205_0002`）；Description 用 `\|` 切 4 段，测试 `require.Len(parts, 4)` + 四个关键词；无 `IsDestructiveAllowed()` 调用（D2）；测试覆盖「存在→删」「不存在→不报错/重跑 no-op」（sqlite）+ PG 事务内 + 全链两遍（`-short` 跳过，采信 verify.md 的容器输出）；无 VIEW/TRIGGER/FK 依赖该表，DROP 不会连带失败 |
| 5 | log_cleanup | ✅ | diff：`traceRetentionDays()`、`otel_spans` 批删段、Summary 的 `otel_spans=` 段、Data 5 个 `last_otel_spans_*` 键全删；`aiCallLogsCutoff … -7`（:199）、`embeddingCacheCutoff … -14`（:211）、`defaultBatchDeleteOptions()` 三参数一字未动；`job_log_cleanup_test.go:138-142` 遍历 Data 断言无 `otel` 子串，:266 再断言一次；分批契约测试改用 `ai_call_logs` |
| 6 | GetSession | ✅ | 响应是 `gin.H` map，`"timeline"` 键与 `summary.span_count` 键在 diff 里物理删除（非注释屏蔽）；`ai_call_logs` 查询（`Where session_id / Order created_at`）不在 diff 内；`session_handler_test.go` 断言 `NotContains(data,"timeline")`、`NotContains(summary,"span_count")`，`call_logs[].trace_id` 保留 |
| 7 | /api/traces | ✅（静态） | `router.go` 当前全文无 traces 组，同组 `reader/topicgraph/admin/discovery/imageproxy/tagmanagement/dataenrichment/wiring` 注册未动；`handler.go` / `query.go` 已删；全仓对 `tracing.NewTraceHandler` / `QuerySpansByTraceIDs` / `BuildSpanTree` / `OtelSpan` 等已删符号零引用；404 静态成立：`static.go:92-95` SPA 兜底明确排除 `/api/` 前缀 → gin 默认 NoRoute 404。未实机 curl（不连库），部署后按 verify.md §7.1 复核 |
| 8 | 配置 | ✅ | `config.go` 删 `TracingConfig` 结构、`Config.Tracing` 字段、4 条 viper 默认、4 个 `TRACE_*` 解析、`strconv`/`tracing` import；`configs/config.yaml` HEAD 与工作树都无 `tracing:` 段；`TestRetiredTracingConfigKeysIgnored` 写含 `tracing:` 的 yaml + 4 个 env → `LoadConfig` NoError（弱断言见 R-9） |
| 9 | noop tracer 单测 | ✅ | `noop_test.go:17` `if span.IsRecording() { t.Fatal }`；`TraceSchedulerTick("demo","test",fn)` 后断言 `called && gotCtx != nil` |
| 10 | 文档 | ✅（细节见 R-3/R-5/R-10） | `SCHEMA_CHANGELOG.md` 八列与 D2b 一致、首条八字段齐；`_conventions.md` 六条与 D2c ①–⑥ 逐条对应；`constraints-index.md` 执行规范表新增一行可路由到两文件，`_conventions.md` 头部 `doc-impact-applies: backend-go/internal/platform/database/` 命中路径；`tracing.md` / `api/traces.md` / `tables/tracing.md` 改为已退役指针页，`scheduler.md:23` 清单行与 :126 溯源行已更新，`configuration.md:34` 退役说明，`runtime.md` 启动 14→13 步，`deployment.md:758` 监控节退役，`overview.md` / `map.md` / `method-instrumenter.md` 标退役；`flow/scheduler.md`「业务约束与不变量」无 otel 条款，红线摘要 8 条与本 change 无冲突 |
| 11 | 包布局 | ✅ | `package-layout.md:51-54`：`internal/platform` 是基础设施层不走三层；`database/` 目录已有 `articles_created_at_index_migration.go`、`lane_recall_migration.go` 等 20+ 个同模式独立文件，`retire_otel_tracing_migration.go` 命名与放置一致，`_conventions.md` 规则①也写明「同目录下的 `*_migration.go` 工厂函数」 |

## 实测记录

- `uptime` 开跑前 load1 0.98 / 0.76，收尾 0.29。
- `gofmt -l <19 个改动文件>` → 只命中 `session_handler_test.go`（HEAD 即未格式化，hunk :171-177 非本次改动，见 R-10）。
- `GOMAXPROCS=2 go build ./...` exit 0；`go vet` 8 个包 exit 0；`golangci-lint run` 8 个包 `0 issues.`。
- `GOMAXPROCS=2 go test -short -count=1 -p 2` 8 个包全 ok（tracing 0.014s / config 0.010s / httpclient 0.570s / database 0.090s / admin/handler 1.413s / admin/scheduler 1.358s / app 1.230s / cmd/server 0.032s）。
- `GOPROXY=off go mod tidy -diff` → 见 R-2（只读，go.mod/go.sum 未改）。
- no-op tracer 探针（`/tmp` 临时模块，otel v1.44.0）：`Start` 返回的 span 与 ctx `HasTraceID()` 均 false → R-1。
- 未跑：testcontainers 的 PG 迁移链用例（`-short` 跳过）、全量 `go test ./...`、真库 `pg_tables`、实机 404 curl——按红线与 brief 范围留给主线程部署后复核。

## 移交

- 无 UI 类移交。R-6 的前端死代码属跨模块一致性清理，谁下次动 `schedulerMeta.ts` 顺手带走即可。

## 目标对账

- G1：到了（代码与迁移层面）——写入链、provider、GORM 插桩、otelgin、httpclient 包装、`EnsureTracingTable` 全删；迁移 `20261216_0001` 在 AutoMigrate 之后执行 `DROP TABLE IF EXISTS`，无门控，幂等；`log_cleanup` 不再碰 otel。真库上的 DROP 与「运行 1 小时后表仍不存在」待部署后复核。
- G2：到了——六个接口、GORM/HTTP 插桩、otelgin 下线均到位，`ai_call_logs` / `ai_embedding_cache` 的表结构、TTL、索引、代码一字未改；R-1 已在 `airouter` 入口补铸 trace ID（`ensureTraceID`，同一次调用的多条尝试行共享 ID），降级观测的分组键恢复（见 `verify.md` §8）。
