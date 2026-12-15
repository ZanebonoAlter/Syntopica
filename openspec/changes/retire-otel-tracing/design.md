## Context

`otel_spans` 由 `tracing/model.go:42` 启动 AutoMigrate 建表，`provider.go` 用 PG exporter 把 span 写进去；GORM 插桩（`connect_postgres.go:25`）每条 SQL 一条 span，`otelgin` 每请求一条。业务代码（dataenrichment / topicgraph / tagmanagement / reader / airouter 等 20+ 文件）直接调 `otel.Tracer(tracing.ServiceName).Start(ctx, ...)` 创建 span；`cmd/instrumenter` 是独立插桩工具。前端对 `/api/traces` 零引用，`GetSession` 用 `QuerySpansByTraceIDs` 拼 timeline 也无 UI。

## Goals / Non-Goals

- G1：表消失且不再重建；写入链（provider + exporter + gorm 插桩 + otelgin + httpclient 包装）移除。
- G2：接口、配置键、timeline 字段下线；`ai_call_logs` / `ai_embedding_cache` / 降级观测 / 健康门一字不动。
- N1/N2：不碰缓存与调用日志；不删 `GetSession`。

## Decisions

### D1. 只拆存储，保留 span API → G1 G2
- **结论**: 删除 exporter、`InitTracerProvider`、`EnsureTracingTable`、`otelgin.Middleware`、`httpclient` 的 otelhttp 包装、GORM 插桩挂载、`/api/traces` 组、`GetSession` timeline、`log_cleanup` otel 段。保留 `tracing.ServiceName`、`Tracer()`、`TraceSchedulerTick()` 与业务代码里的 `otel.Tracer(...).Start` 调用——provider 未注册时 `otel.Tracer` 返回 no-op tracer，`Start` 返回 non-recording span，零 I/O 零分配。`cmd/instrumenter` 不动。
- **落点**: backend-go/internal/platform/tracing/provider.go
- **取舍**: 全删业务代码里的 20+ 处 `Start` 调用可一并去掉 go.mod 的 otel 依赖，但改动面 30+ 文件、与 ai-summary 留痕 trace_id 语义耦合，收益只是依赖体积；用户只要求「删表」。go.mod 保留 otel API 依赖，在 design 记为已知债务。

### D2. 一次性迁移 DROP TABLE → G1
- **结论**: 新增版本迁移 `DROP TABLE IF EXISTS otel_spans`，在 AutoMigrate 之后执行（EnsureTracingTable 已删，不会再建）。幂等：表不存在时不报错。不走 `MIGRATIONS_ALLOW_DESTRUCTIVE` 门控——本 change 的 intent 已明确授权，且该表 3 天 TTL、无 UI 消费、备份本就排除，没有「误删用户数据」面。
- **落点**: backend-go/internal/platform/database/postgres_migrations.go
- **取舍**: 用门控会让多数部署残留空表壳；手工 `psql DROP` 不进迁移链、新库与升级库不一致。

### D2b. 迁移 Description 按标准格式写，表结构变更入台账 → G1
- **结论**: 本次迁移 Description 固定四段：`动作 | 对象 | 原因 | 回退`，例：`drop-table: otel_spans | 原因 retire-otel-tracing：369 MB 无 UI 消费（仅调试 API，前端零引用） | 回退：revert 提交后 EnsureTracingTable 自动重建空表，历史 span 不可恢复（本就 3 天 TTL）`。同时在 `docs/reference/database/SCHEMA_CHANGELOG.md` 新建「表结构变更台账」，逐条记：日期 / change / 版本号 / 动作（ADD-TABLE / DROP-TABLE / ADD-COLUMN / DROP-COLUMN / ADD-INDEX / DROP-INDEX / ALTER-COLUMN）/ 对象 / 可逆性 / 跨版本注意（旧版应用连新库会怎样、新版应用连旧库会怎样）/ 回退命令。本次作为台账首条。
- **落点**: docs/reference/database/SCHEMA_CHANGELOG.md
- **取舍**: 只靠 `schema_migrations.description` 字段查不起来（要连库），且历史迁移 Description 格式不一（有的带 ⚠️ 有的不带）；台账是离线可读的跨版本升级清单。不写「所有历史迁移回填」——只记本次起，历史按需补。

### D3. log_cleanup 只删 otel 段，Data 字段同步清理 → G1
- **结论**: `job_log_cleanup.go` 删 `otel_spans` 清理分支、`traceRetentionDays` 与 Data 里 `last_otel_spans_*` 三个键；`ai_call_logs` 与 `ai_embedding_cache` 的清理、批次大小、保留天数不变。
- **落点**: backend-go/internal/admin/scheduler/job_log_cleanup.go
- **取舍**: 保留字段但恒为 0 会让前端/日志误以为仍在清理；删干净更诚实。

### D4. GetSession 去 timeline → G2
- **结论**: `session_handler.go` 删 trace_id 反查与 `BuildSpanTree`，响应去掉 `timeline` 键；`ai_call_logs` 部分的查询不变。`TraceID` 列与 `idx_call_logs_trace` **保留**——它们属于 ai_call_logs，不在本 change 范围。
- **落点**: backend-go/internal/admin/handler/session_handler.go
- **取舍**: 删 TraceID 列会改 ai_call_logs 结构，违反 N1。

### D2c. 表结构变更规范写入 _conventions.md → G1
- **结论**: `docs/reference/database/_conventions.md` 新建「表结构变更规范」节，规定：① 增/删表、列、索引一律走版本迁移，禁止手工 `psql DDL`；② 迁移 Description 四段格式（见 D2b）；③ 删表前核对三件事——AutoMigrate 注册已移除、清理任务/读方已移除、备份排除清单或保留策略已更新；④ 破坏性迁移的 `MIGRATIONS_ALLOW_DESTRUCTIVE` 门控仅用于「用户数据不可逆」场景，纯日志/缓存/追踪类表经 change 授权后直接执行；⑤ 每次结构变更同步追加 SCHEMA_CHANGELOG 一行；⑥ 跨版本兼容性必须写明：旧应用连新库、新应用连旧库各自会怎样。
- **落点**: docs/reference/database/_conventions.md
- **取舍**: 写进 testing.md 不合适（那是测试规范）；写进 开发执行规范.md 太重。数据库目录下独立文件，由 constraints-index 的 database 域路由到。

## Risks / Trade-offs

- go.mod 仍带 otel 依赖（~几 MB），编译时间不变；记为后续「retire-otel-api」候选，不在本 change。
- `otel.Tracer` 在无 provider 时返回 noop，是 OpenTelemetry SDK 的文档化行为，不是推测；实现期加一条单测断言 `tracing.Tracer("x")` 返回的 span `IsRecording()==false`。
- 迁移 DROP 在 33 万行表上约 1～3 秒，持 AccessExclusiveLock；重启窗口内执行，与部署停机重叠。
- 回退：revert 提交 + 重启，`EnsureTracingTable` 自动重建空表；历史 span 不可恢复（本就 3 天 TTL）。

