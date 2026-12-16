# otel-tracing-retirement Specification

## Purpose

TBD - created by archiving change retire-otel-tracing. Update Purpose after archive.

## Requirements

### Requirement: otel_spans 表与写入链路整体退役

系统 SHALL NOT 再创建、写入或清理 `otel_spans`；启动时 SHALL NOT 对其 AutoMigrate；版本迁移 SHALL 在一次性事务内 `DROP TABLE IF EXISTS`。GORM 插桩、HTTP 客户端插桩、`otelgin` 中间件与 tracer provider SHALL 全部移除，进程内不再初始化 OpenTelemetry SDK。

#### Scenario: 重启后表不存在且不再重建

- **WHEN** 部署本变更后重启后端
- **THEN** `otel_spans` 在 `pg_tables` 中不存在，启动日志无 tracing 初始化行，运行 1 小时后表仍不存在

#### Scenario: 迁移幂等

- **WHEN** 在已无 `otel_spans` 的库上再次执行迁移链
- **THEN** 不报错，迁移记录正常写入

### Requirement: trace 调试接口与配置键下线

`/api/traces` 六个接口 SHALL 移除（返回 404）；`tracing.sample_ratio` / `instrument_gorm` / `instrument_http` 与 `TRACE_SAMPLE_RATIO` SHALL 从配置结构与文档移除；`GetSession` 响应 SHALL NOT 再包含依赖 span 的 timeline 字段。

#### Scenario: 旧接口 404

- **WHEN** `GET /api/traces/recent`、`/api/traces/stats` 等六个路径
- **THEN** 404，且不影响同组其它 `/api/*` 路由

#### Scenario: 配置残留不致启动失败

- **WHEN** 用户的 config.yaml 仍含 `tracing:` 段或环境变量仍设 `TRACE_SAMPLE_RATIO`
- **THEN** 后端正常启动，忽略未知键

### Requirement: 保留项不受影响

`ai_call_logs` 与 `ai_embedding_cache` 的表结构、TTL（7 天 / 14 天）、索引、写入字段 SHALL 与变更前完全一致；`log_cleanup` 对这两表的清理照常；降级观测 `/api/ai/observability/degradations` 与 AI 健康门行为不变。

#### Scenario: 降级面板与清理任务正常

- **WHEN** 变更部署后打开设置页降级面板，并等待一次 `log_cleanup` 执行
- **THEN** 面板数据正常加载；`log_cleanup` 成功且 Data 只含 `ai_call_logs` / `ai_embedding_cache` 相关字段
