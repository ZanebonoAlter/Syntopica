# 链路追踪域（`tables/tracing.md`）
> 真相源 = 代码（GORM struct + `postgres_migrations.go`），本文件是投影。全局约定（FK 真相 / 向量维度 / 枚举 / 唯一与 CHECK 约束）见 [_conventions.md](_conventions.md)；完整表清单与导航见 [_index.md](../_index.md)。

## 已删表：`otel_spans`（2026-12-16）
> **这张表没有了**。change `retire-otel-tracing` 把整张表和写入链一起退役，迁移 `20261216_0001` 执行 `DROP TABLE IF EXISTS otel_spans`。
> 变更记录见台账 [`../SCHEMA_CHANGELOG.md`](../SCHEMA_CHANGELOG.md)（首条）；退役全貌见 [`../../architecture/tracing.md`](../../architecture/tracing.md)。

- 以前：GORM Span Exporter 把每条 span 写进这张表（`tracing.EnsureTracingTable` 启动时 AutoMigrate 建表 + `idx_otel_spans_start_time` 索引），3 天 TTL 由 `log_cleanup` 分批删；退役前 369 MB / 33 万行。
- 现在：表不存在；`EnsureTracingTable`、exporter、GORM 插桩、`otelgin` 中间件、`/api/traces` 六接口、`GetSession` 的 `timeline` 全部下线；业务代码里的 `otel.Tracer(...).Start(...)` 调用保留但变成 no-op span。
- 审计旧字段结构：看历史迁移与 `git log -- docs/reference/database/tables/tracing.md`（字段字典已在退役时移除，不再维护）；历史备份档本就排除这张表。
