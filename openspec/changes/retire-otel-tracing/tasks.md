## 1. 退役写入链 → G1

- [x] 1.1 删 `tracing/exporter.go`、`model.go` 的 `EnsureTracingTable`、`provider.go` 的 `InitTracerProvider`；`main.go` 去掉 tracer 初始化 / shutdown / `otelgin.Middleware`；`httpclient.go` 去掉 otelhttp 包装与 `SetInstrumentation`；`connect_postgres.go` 去掉 GORM 插桩挂载。验证：`go build ./...`，启动日志无 tracing 行。
- [x] 1.2 新增迁移 `DROP TABLE IF EXISTS otel_spans`（Version `20261216_0001`，Description 按 design D2b 四段格式：动作 | 对象 | 原因 | 回退），在 AutoMigrate 后执行；`job_log_cleanup.go` 删 otel 清理段、`traceRetentionDays`、三个 Data 键。验证：迁移单测覆盖「表存在 → 删」「表不存在 → 不报错」；log_cleanup 现有测试更新后全绿。
- [x] 1.3 加单测：`tracing.Tracer("x").Start(ctx, "s")` 返回的 span `IsRecording()==false`，`TraceSchedulerTick` 照常执行 fn。

## 2. 退役接口与配置 → G2

- [x] 2.1 删 `router.go` 的 `/api/traces` 组与 `tracing/handler.go`、`query.go`；`session_handler.go` 删 timeline 分支与 `BuildSpanTree`。验证：六个路径 404、`GetSession` 200 且无 `timeline` 键。
- [x] 2.2 删 `config.go` 的 `Tracing` 结构、三个 viper 默认值、`TRACE_SAMPLE_RATIO` 解析；`main.go` 的 `traceCfg` 块。验证：config.yaml 残留 `tracing:` 段或环境变量残留时启动正常（加一条配置单测）。

## 3. 测试 → G1 G2

<!-- doc-impact: flow api configuration architecture database -->
- [x] 3.1 按 change-scope 判定范围跑 `GOMAXPROCS=2 go test -short -count=1 -p 2` 受影响包（platform/tracing、platform/config、platform/httpclient、platform/database、admin/handler、admin/scheduler、app）；golangci-lint / vet / build 串行 0 issues。先 `uptime`，load1 ≥ 2.5 等。
- [x] 3.2 隔离 testcontainers 库：跑迁移链含 DROP，`pg_tables` 无 `otel_spans`；再跑一次迁移链不报错。容器用完即删并对账 `docker ps -aq`。

## 4. 文档与台账 → G1 G2

- [x] 4.0 新建 `docs/reference/database/SCHEMA_CHANGELOG.md`（表结构变更台账：日期 / change / 版本 / 动作 / 对象 / 可逆性 / 跨版本注意 / 回退），本次 DROP otel_spans 作为首条；新建 `docs/reference/database/_conventions.md`「表结构变更规范」节（六条规则见 design D2c），`constraints-index.md` 的 database 行路由到它。
- [x] 4.1 更新 `docs/reference/architecture/tracing.md`（改为「已退役」指针页或删除并改引用）、`flow/scheduler.md`（log_cleanup 描述去 otel）、`configuration.md`（删 `TRACE_SAMPLE_RATIO` 与 tracing 默认值表三行）、`api/` 对应 traces 接口文档、`database/tables/tracing.md`；`doc-impact verify` + `check-standards` 通过。

## 5. Review → G1 G2

- [ ] 5.1 派 code-review 对照 delta 与 D1–D4：确认业务代码里的 `otel.Tracer(...).Start` 零改动、`ai_call_logs` / `ai_embedding_cache` 零改动、迁移幂等、无遗漏的 `otel_spans` 字面引用（grep 全仓非测试非 archive）。review.md 建账。

## 6. 验证 → G1 G2

- [x] 6.1 verify.md：构建 / lint / 测试输出、删除清单（文件与函数）、文档改动清单、`git diff --stat`、迁移前后 `pg_tables` 截图或 SQL 输出。**后端部署与 DROP 实际执行另征用户许可**；部署后复核 `otel_spans` 不存在、`log_cleanup` 一次成功、降级面板可用。

