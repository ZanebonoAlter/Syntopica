<!-- complexity: medium -->
<!-- ui-impact: none -->
<!-- intent: pinned -->
<!-- diagrams: none(纯退役：删表 + 删写入链 + 删接口，不改跨模块编排) -->
<!-- constraint-domains: scheduler -->

## Why

`otel_spans` 369 MB（主堆 322 MB，33 万行），是日常库第五大表。只读核实：前端对 `/api/traces` 六个接口零引用；采样 5% 下 GORM 插桩（每条 SQL 一条 span）+ HTTP 插桩（每请求一条）仍每 6 小时写 6 万行；`ResourceAttributes` 每 span 重复存一份 service.name。唯一读方是调试 API 与 `GetSession` 的 trace 时间线拼装，均无 UI 消费。用户决定整体退役。

## What Changes

- G1：版本迁移一次性 `DROP TABLE IF EXISTS otel_spans`；删除 `tracing.EnsureTracingTable`、`log_cleanup` 的 otel 清理段与 Data 字段。
- G2：删除 `tracing/` 包（provider / gorm_plugin / handler / query / model）、`main.go` 的 `InitTracerProvider` + `otelgin.Middleware` + shutdown、`router.go` 的 `/api/traces` 组、`httpclient.SetInstrumentation`、配置键 `tracing.*` 与 `TRACE_SAMPLE_RATIO`；`GetSession` 去掉 `QuerySpansByTraceIDs`，响应里 `timeline` 字段移除。
- 不动：`ai_call_logs`、`ai_embedding_cache`、降级观测 `observability.go`、AI 健康门、任何前端文件。

## Capabilities

### New Capabilities

- 无。

### Modified Capabilities

- 新增 delta spec `otel-tracing-retirement`：声明表、写入链、接口、配置键的退役边界与保留项。

## Impact

后端 main / router / tracing / admin handler / scheduler / config / 迁移；`docs/reference/architecture/tracing.md`、`flow/scheduler.md`、`configuration.md`、`api/`、`database/tables/tracing.md`。部署后需重启一次；无前端发布；旧 span 数据随 DROP 消失（本就 3 天 TTL 且无人读）。回退：revert 提交 + 重启，表由 `EnsureTracingTable` 自动重建（历史 span 不可恢复，可接受）。
