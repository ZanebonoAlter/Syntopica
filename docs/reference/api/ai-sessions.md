# AI Session 聚合端点
> `GET /api/ai/sessions/:session_id` — 按编排 session 一次性返回该 session 的业务调用日志，供观测台一次请求拿全貌。
>
> 由 `otel-tracing-completion` change 引入。依赖前置 `ai-call-logging-schema`（session_id / trace_id 桥梁）。
> **2026-12-16 起（retire-otel-tracing D4）**：`otel_spans` 表退役，响应里不再有 `timeline`，也去掉了依赖 span 的 `summary.span_count`；`call_logs` 部分（`ai_call_logs` 查询与字段）一字未改。

## 路径

```
GET /api/ai/sessions/:session_id
```

归属 `/api/ai` group（与 `/api/ai/call-logs` 同 group）。handler：`internal/admin/handler/session_handler.go`。

## 作用

一次日报编排（cluster_tags / highlights / cluster_threads / merge / embedding 多次 LLM 调用）在观测层是「一个 session」的调用记录。本端点把该 session 的业务调用日志一次取全：

- **业务调用日志**：`ai_call_logs`（按 `session_id` 过滤，按 `created_at` 升序）

（以前的第二块数据「链路时间线 `otel_spans`」已随表退役，不再返回。）

## 响应

```json
{
  "success": true,
  "success_mode": "off",
  "data": {
    "session_id": "daily_report_42_ab12cd34",
    "summary": {
      "call_count": 6,
      "started_at": "2026-07-04T...",
      "ended_at": "2026-07-04T...",
      "total_tokens": { "prompt": 12340, "completion": 890, "total": 13230 },
      "error_count": 0
    },
    "call_logs": [ { "operation": "...", "prompt": "...", "token_usage": {...}, "trace_id": "...", ... } ]
  }
}
```

- `success_mode`（顶层，与 `success` / `data` 平级）：当前**成功记录模式** `off|sampled|all`。`off`（默认）/ `sampled` 下 `ai_call_logs` 只落失败行与非首次尝试即成功的成功行（顺位迁移 / 结构化降级），响应里的 `call_logs` 不是完整过程、`summary.total_tokens` 与 `call_count` 是**下界**（行为规则见 [`standard/backend/ai-logging.md`](../standard/backend/ai-logging.md)）
- `summary.total_tokens`：该 session 下所有 call_logs 的 `token_usage` 之和（prompt / completion / total 分别聚合；malformed 行跳过，不让单行失败拖垮整次聚合）
- `summary.started_at` / `ended_at`：取 call_logs 的最早 / 最晚 `created_at`
- `call_logs[].trace_id`：照旧返回（`ai_call_logs.trace_id` 列与 `idx_call_logs_trace` 索引保留，不在本次退役范围）

**已移除的键**：`data.timeline`（span 树）、`summary.span_count`（按 `otel_spans` 行数计）。

## 空态

session 不存在时返回 `success=true` + 空 `call_logs`（`[]`）+ 零值 summary，**不报 404**，便于前端空态统一处理。成功记录模式为 `off` 时，一个所有调用都首次即成功的 session 也会得到这种空态（同样是 `success=true` + 空数组 + `success_mode:"off"`，不是 404）——因为普通成功行未落库，而不是 session 不存在。

## 关联

- 业务日志字段详见 [`ai-call-logs.md`](ai-call-logs.md)。
- 链路 span 存储已退役（`/api/traces` 六接口 404），见 [`architecture/tracing.md`](../architecture/tracing.md)。
