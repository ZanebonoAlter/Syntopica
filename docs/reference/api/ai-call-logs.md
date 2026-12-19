# AI 调用日志 Call Logs

AI 调用业务日志（`ai_call_logs` 表，`models.AICallLog`）。按 session 回放编排、按 operation 分组查询。本端点记业务侧（prompt/token/operation/session）。专用代码侧的 OTel 链路 span（`otel_spans` + `/api/traces`）已于 2026-12-16 整体退役（见 [`traces.md`](traces.md)），本表与端点不受影响。

> **2026-12-19 起（async-ai-call-logs-failures-only）**：日志改为**异步批量写入**（调用方不等库，正常负载下 5 秒内可见）；默认只记**失败行**与**非首次尝试即成功的成功行**（供应商顺位迁移 `is_fallback=true`、或结构化降级 `request_meta.structured_stage`），其余成功行按 `ai_settings.ai_call_log_success_mode`（`off` 默认 / `sampled` 每 10 条取 1 / `all`）决定是否落行。**例外**：`operation` 以 `data_enrichment.` 开头的调用始终落库（成功行也不受开关影响，且不计入降级数）。表的持久化属性为 **UNLOGGED**（崩溃恢复后清空）。每次逻辑调用仍计入 `ai_call_stats_hourly`，观测统计看 [`ai-admin.md`](ai-admin.md) 的降级观测端点。

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/ai/call-logs` | AI 调用日志查询 |

## GET /api/ai/call-logs

查询参数（全部可选，组合过滤）：

| 参数 | 类型 | 说明 |
|------|------|------|
| `operation` | string | 业务操作名精确匹配（如 `daily_report.cluster_tags`） |
| `session_id` | string | 编排分组键精确匹配；非空时结果按 `created_at` **升序**（回放编排顺序） |
| `capability` | string | airouter capability 精确匹配（如 `embedding`） |
| `from` | ISO8601 | `created_at >= from` |
| `to` | ISO8601 | `created_at <= to` |
| `limit` | int | 默认 `50`，上限 `200`（超过截断为 200，不报错） |
| `offset` | int | 分页偏移，默认 `0` |

**排序**：`session_id` 非空时按 `created_at` 升序（编排回放）；否则降序（最近在前）。

**响应**：`{"success": true, "success_mode": "off", "data": [...]}`（`success_mode` 为当前成功记录模式 `off|sampled|all`，提示成功行是否完整），每条含：

| 字段 | 说明 |
|------|------|
| `id` / `operation` / `session_id` / `capability` | 标识与分组 |
| `route_name` / `provider_name` / `model` | 路由与实际调用方 |
| `success` / `latency_ms` / `error_code`*(失败时)* | 结果 |
| `token_usage` | `{prompt, completion, total}` 的 jsonb |
| `prompt` | 完整 messages 截断预览（前 500 runes + `...`） |
| `response_snippet` | 响应摘要 |
| `created_at` | 时间 |

> **按 session 回放编排**：`GET /api/ai/call-logs?session_id=daily_report_<board_id>_<uuid8>` 返回该日报编排期间已落库的 LLM/embedding 调用，按时间正序，可重建一次编排的全过程。`off` / `sampled` 模式下只会看到失败行与降级行（外加始终全记的 `data_enrichment.*` 调用），响应 `success_mode` 标明该口径；需要完整回放时把设置页 AI 健康 tab 的「调用日志记录」切到 `all`。
