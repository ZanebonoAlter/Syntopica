# 业务链路追踪（已退役）
> **一句话**：`otel_spans` 表、写入链、`/api/traces` 六个接口和 tracing 配置键已整体退役（change `retire-otel-tracing`，迁移 `20261216_0001`）。
> 业务代码里的 `otel.Tracer(tracing.ServiceName).Start(...)` 调用**一行没改**——没有注册 TracerProvider 时 OpenTelemetry 官方 SDK 返回 no-op tracer，`Start` 拿到的是 non-recording span（零 I/O、零分配），所以这些调用是空转、不改行为。
> 哪些东西还在、哪些没了、现在要看运行状况该去哪，看下面。
---
## 现在还剩什么
| 东西 | 在哪 | 状态 |
| --- | --- | --- |
| `tracing.ServiceName` / `tracing.Tracer()` | `backend-go/internal/platform/tracing/helpers.go` | 保留（20+ 处业务调用点仍在用） |
| `tracing.TraceSchedulerTick()` | `backend-go/internal/platform/tracing/scheduler.go` | 保留（调度器入口包装照常执行 job body） |
| 业务代码里的 `otel.Tracer(...).Start(...)` | 20+ 个 service / airouter 文件 | 保留原样；因为是 no-op span，等于没埋点 |
| `cmd/instrumenter` 织入器 与 `go.mod` 的 otel API 依赖 | `backend-go/cmd/instrumenter/`、`go.mod` | 保留（见 [method-instrumenter.md](method-instrumenter.md)）；去掉依赖留给后续 change |
| 前端 `client.ts` 的 `traceparent` 透传 | `front/app/api/client.ts` | 保留（后端不再回写 `traceparent`，实际不会复用 trace） |

## 已经退役的（别再去查）
| 东西 | 以前在哪 | 现在 |
| --- | --- | --- |
| `otel_spans` 表（369 MB，33 万行） | PostgreSQL | 迁移 `20261216_0001` 一次性 `DROP TABLE IF EXISTS otel_spans`，台账见 [`database/SCHEMA_CHANGELOG.md`](../database/SCHEMA_CHANGELOG.md) |
| TracerProvider / DB span exporter / 采样 | `internal/platform/tracing/{provider,exporter,config,model,gorm_plugin}.go` | 已删除；进程内不再初始化 OpenTelemetry SDK |
| HTTP 入口自动 span | `otelgin.Middleware`（`cmd/server/main.go`） | 已删除 |
| GORM 每条 SQL 一条 span | `connect_postgres.go` 挂 `GORMTracePlugin` | 已删除 |
| 出站 HTTP 自动 span | `httpclient` 工厂的 `otelhttp` 包装 / `SetInstrumentation` | 已删除（`httpclient.New` 返回裸 transport） |
| 调试接口 `/api/traces` 六个路径 | `internal/app/router.go` + `tracing/handler.go` + `tracing/query.go` | 已删除，请求落 404；接口文档见 [`api/traces.md`](../api/traces.md) |
| `GetSession` 响应里的 `timeline`（还顺带 `summary.span_count`） | `internal/admin/handler/session_handler.go` | 已删除；`ai_call_logs` 部分照旧，见 [`api/ai-sessions.md`](../api/ai-sessions.md) |
| `log_cleanup` 的 `otel_spans` 清理段 | `internal/admin/scheduler/job_log_cleanup.go` | 已删除（`traceRetentionDays` + `last_otel_spans_*` 三个 Data 键一并去掉） |
| 配置键 `tracing.sample_ratio` / `retention_days` / `instrument_gorm` / `instrument_http` 与 `TRACE_*` 环境变量 | `internal/platform/config/config.go` | 已删除；旧部署残留这些键只是被忽略，不影响启动 |

## 现在要看运行状况去哪
- **AI 调用业务日志**：`ai_call_logs` 表 + `GET /api/ai/call-logs`、`GET /api/ai/sessions/:session_id`（只剩 `call_logs`，不再有 span 时间线）。这条链路**没动**——它是复盘 AI 调用的账本（2026-12 起默认只记失败与降级行、成功行按开关 `ai_call_log_success_mode`，响应带 `success_mode`，见 [`standard/backend/ai-logging.md`](../standard/backend/ai-logging.md)）。
- **AI 降级观测 / 健康门**：`GET /api/ai/observability/degradations` 与设置页 AI 健康卡片（`internal/platform/aihealth/`），**没动**。
- **调度器运行状态**：设置页「诊断 → 运行状态 → 调度器状态」与 `GET /api/schedulers/status`，`log_cleanup` 的结果里不再有 otel 字段。
- **结构化日志**：`logs/app.log`（`internal/platform/logging`）。

## 回退办法
revert 对应提交 + 重启。`EnsureTracingTable` 会随代码回来、启动时自动重建空表，写入链随之恢复；**历史 span 不可恢复**（本来就 3 天 TTL、无 UI 消费、备份脚本已把这张表排除）。

## 历史
- 2026-09 / 10：接入 OpenTelemetry（`otelgin` + 自写 GORM 插件 + 出站 HTTP 包装），落库 `otel_spans`；`cmd/instrumenter` 取代 go-instrument 做方法级 span 织入；`otel-tracing-completion` 加了日报编排 span 与 `/api/ai/sessions/:session_id` 的 timeline。
- 2026-12-11 `guard-sd-card-io-pressure`：`otel_spans` 保留期从 7 天缩到 3 天并改分批删除（这张表在 SD 卡上太重了）。
- 2026-12-16 `retire-otel-tracing`：核查「前端对 `/api/traces` 零引用、timeline 无 UI 消费、只剩调试 API 在读」，决定整表退役，只拆存储不拆业务调用点（design D1）。后续候选：把 otel API 依赖与 20+ 处 `Start(...)` 调用一起清掉（`retire-otel-api`）。
