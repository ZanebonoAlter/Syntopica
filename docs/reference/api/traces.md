# 链路追踪 Traces（已下线）
> **2026-12-16 起（change `retire-otel-tracing`，迁移 `20261216_0001`）**：`otel_spans` 表与整条写入链退役，下面六个接口全部删除。
> 现在请求这些路径一律 **404**（同组其它 `/api/*` 路由不受影响）；前端对它们本来就是零引用。

| 方法 | 路径 | 以前的作用 | 现在 |
|------|------|------|------|
| GET | `/api/traces` | 按 trace_id 查询 | 404 |
| GET | `/api/traces/recent` | 最近链路 | 404 |
| GET | `/api/traces/search` | 搜索链路 | 404 |
| GET | `/api/traces/stats` | 追踪统计 | 404 |
| GET | `/api/traces/:trace_id/timeline` | 时间线 | 404 |
| GET | `/api/traces/:trace_id/otlp` | OTLP 导出 | 404 |

## 替代去哪里看
- AI 调用业务日志：`ai_call_logs` 表 + [`ai-call-logs.md`](ai-call-logs.md) 的端点（`/api/ai/call-logs`、`/api/ai/sessions/:session_id`）。
- 降级观测与 AI 健康：`GET /api/ai/observability/degradations`、设置页 AI 健康卡片。
- 调度器状态：`GET /api/schedulers/status`。
- 退役全貌见 [`architecture/tracing.md`](../architecture/tracing.md)。
