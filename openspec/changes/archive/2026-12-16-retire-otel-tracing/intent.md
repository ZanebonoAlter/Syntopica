## 原话

- U1 「otel_spans没啥意义就直接删了，我看基本没啥用，其他几个都有用不要动」（2026-12-15 23:40）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | otel_spans 表及其写入链路整体退役，重启后不再自动建表，磁盘上那 369 MB 消失 | 让主线程重启后查一次表清单给你看，表不在；设置页调度器列表里 log_cleanup 的结果不再有 otel 字段 | U1 |
| G2 | 没有页面在用的 `/api/traces` 六个接口、GORM/HTTP 插桩、`otelgin` 中间件一并下线，AI 调用日志与向量缓存**原样不动** | 打开设置页看降级面板和 AI 健康卡片照常；让主线程列出调用日志与缓存两表的字段、TTL、索引对比，一字未改 | U1 |

## 不做

- N1 不动 `ai_call_logs`、`ai_embedding_cache`，不改它们的 TTL、字段或索引。（U1）
- N2 不删 `session_handler` 的 `GetSession` 接口本身，只去掉它对 span 的依赖。

## 来源

来自 `establish-performance-baseline` 的 `G3`
