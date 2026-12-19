## MODIFIED Requirements

### Requirement: Database operations are auto-traced

系统 SHALL 通过自写 GORM trace 插件（`internal/platform/tracing/gorm_plugin.go` 的 `NewGORMPlugin()`，实现 GORM `Plugin` 接口 + callback）在 db 初始化处挂载，使所有 GORM 数据库操作自动产生 `SpanKind=Client` 的 span，并携带 `db.system`、`db.operation`、`db.statement` 等标准 DB semantic attributes。该 span SHALL 挂在当前 trace 的父 span 下（当存在活跃 trace 时），不要求业务代码做任何改动。

当 `InstrumentGORM` 配置为 `false` 时，系统 SHALL 不挂载该插件（退化为现状，仅 SlowLogger）。

`db.statement` 入库前 MUST 截断（上限 512 字符），超长部分以省略标记结尾，截断后仍可看出操作类型与被操作的表。

对 `otel_spans` 表自身的写入与删除 MUST NOT 产生 span 行。

> 截断是 2026-12-10 事故的直接修正项：该表当时 heap 647MB / 667,945 行、单行约 970B，每条 SQL 连完整语句文本一起存；那种几百个 id 的 `IN (...)` 一条就是几 KB。表越大，背景扫描与 checkpoint 的代价越高。

#### Scenario: 请求链路含 GORM 子 span

- **WHEN** 一个带活跃 trace 的 HTTP 请求执行若干 GORM 查询
- **THEN** 该 trace 的 span 树 SHALL 包含对应数量的 `SpanKind=Client` DB span，作为 HTTP / 业务 span 的子节点

#### Scenario: DB span 携带语句与操作类型

- **WHEN** 一条 `SELECT * FROM feeds WHERE id = ?` 执行
- **THEN** 对应 DB span 的 attributes SHALL 包含 `db.operation = SELECT` 与 `db.statement`（参数占位符化）

#### Scenario: 可按配置关闭

- **WHEN** `InstrumentGORM = false`
- **THEN** db 初始化 SHALL 不调用 `db.Use(tracing.NewGORMPlugin())`，GORM 操作不产生 span

#### Scenario: 超长 SQL 文本被截断存储

- **WHEN** 一条 SQL 文本长度超过 512 字符（如含数百个 id 的 `IN (...)` 列表）执行
- **THEN** 写入 `otel_spans` 的 `db.statement` MUST 已被截断到 512 字符以内（按 rune，先折叠连续空白）
- **AND** 可识别的表名 MUST 同时记在 `db.sql.table` 属性上；截断后的语句文本**不保证**能看出表名（长投影/长注释可以把表名挤出长度上限），但 MUST 保留语句开头的操作类型（`delete`/`insert`/`update`/`select` 等）

#### Scenario: otel_spans 表自身不被 trace

- **WHEN** 对 `otel_spans` 表执行写入或删除（含 `Raw` / `Exec` 形态的语句）
- **THEN** 该操作 MUST NOT 产生新的 `otel_spans` 行

### Requirement: Tracing sample ratio defaults low and is configurable

The tracing subsystem SHALL default its span sample ratio to 0.05 (5%) instead of 1.0 (full sampling). Full sampling at ~820k spans/day keeps `otel_spans` at a steady 4.3GB under the 7-day retention and generates constant dead-tuple churn; 5% covers routine debugging while cutting daily span volume ~95%.

The sample ratio SHALL be overridable by environment variable (`TRACE_SAMPLE_RATIO`, accepted range 0.0–1.0) without code changes, so an incident session can temporarily restore a higher ratio. Invalid values (unparseable, out of range) SHALL fall back to the default 0.05 with a warn log.

Sampling SHALL use parent-based semantics: spans that inherit an already-sampled trace context are always recorded, so a sampled root request keeps its full downstream tree (including GORM/HTTP child spans within it).

`otel_spans` 的保留期 SHALL 同样可从配置读取（不再硬编码），默认 3 天、配置上限 30 天。保留期价值 MUST 被清理作业真实消费——配置里写了但不被读取不算实现。

#### Scenario: Default sampling is low

- **WHEN** the backend starts with no tracing-related environment variables
- **THEN** the effective sample ratio is 0.05 and otel_spans daily insert volume drops by roughly 95% versus full sampling

#### Scenario: Environment override raises sampling

- **WHEN** the backend starts with `TRACE_SAMPLE_RATIO=1.0`
- **THEN** the effective sample ratio is 1.0 (full sampling) without any code change

#### Scenario: Invalid override falls back safely

- **WHEN** the backend starts with `TRACE_SAMPLE_RATIO=abc` or `=2.5`
- **THEN** the backend starts successfully with the default 0.05 ratio and logs a warn about the invalid value

#### Scenario: Sampled root keeps its span tree

- **WHEN** a root span is selected by the sampler and it triggers child spans (LLM call, SQL query)
- **THEN** all descendant spans of the sampled root are recorded and linked in one trace, regardless of the 0.05 ratio

#### Scenario: 保留期可配且有上限

- **WHEN** 维护者通过配置调整 `otel_spans` 保留期
- **THEN** 清理作业 MUST 使用该配置值作为删除阈值（不再硬编码 7 天）
- **AND** 超过 30 天的取值 MUST 被拒绝或收敛到 30 天

#### Scenario: 不配置时使用受限默认值

- **WHEN** 未显式配置 `otel_spans` 保留期
- **THEN** 系统 MUST 使用 3 天作为默认保留期

#### Scenario: 保留期配置真实生效

- **WHEN** 保留期被设为某个值后清理作业运行
- **THEN** 删除阈值 MUST 等于该配置值（可通过作业输出的删除量或 SQL 条件观测）
- **AND** 配置字段 MUST NOT 处于「有人写、没人读」状态
