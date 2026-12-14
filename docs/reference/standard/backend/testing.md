# 后端测试（testing + testcontainer）

<!--
doc-impact-applies: _test.go, backend-go/internal/testutil, tests/workflow, tests/firecrawl | section=🛑 DSN 安全红线（事故教训 — 不可违反）
-->

> **权威源**：本文件是后端测试约定的唯一权威。运行门禁见《开发执行规范》§4.1、集成测试执行纪律见 §6。
> 含 🛑 **DSN 安全红线（事故教训）**，必须遵守。

## 用例设计（测什么）

> 测什么 / 测到什么程度 / 验收措辞的权威源是 [`standard/shared/test-design.md`](../shared/test-design.md)（API 主线与真实 Bug 回归，跨前后端）。本节只列后端分层判据速查：

| 故事性质 | 层 | 载体 |
| --- | --- | --- |
| 纯逻辑（解析/判定/计算） | 函数单测 | `*_unit_test.go`（无 DB，勿提 SQLite） |
| SQL/迁移/约束/级联 | testcontainer PG | `testutil.SetupTestDB`（repository 禁 SQLite） |
| HTTP 契约（参数/缺省/状态码） | handler 测试 | 轻量 handler test |

## 框架

- 标准 `testing` 包 + `github.com/stretchr/testify` 断言（仅当文件已用 testify 时才 import，否则用标准 testing）
- 测试文件以 `*_test.go` 与源码放在同一包中
- 偏好表驱动测试（table-driven）
- setup 函数中使用 `t.Helper()` 获得更清晰错误追踪

## 测试分层

| 层级 | 文件后缀 | 运行方式 | 需要 Docker | 说明 |
|------|----------|----------|-------------|------|
| 单元测试 | `xxx_unit_test.go` | `go test -short ./...` | 否 | 纯逻辑，无外部依赖 |
| 集成测试 | `xxx_test.go` | `go test ./...` | 是 | testcontainers-go 启动隔离 pgvector 容器 |

轻量 CRUD 测试（无 pgvector 依赖）可继续用内存 SQLite（`glebarez/sqlite` + `mode=memory`），参考 `internal/reader/service/feed_service_test.go` 的 `setupFeedsTestDB` 模式。`admin/handler`、`platform/airouter`、`reader/*`、`topicgraph/handler` 等包仍用内存 SQLite。

**夹具不得访问真实外网**（change `fix-refresh-feed-tests-offline`）：测试夹具不得让被测代码访问真实外部主机；需要 HTTP 的用例用 `httptest` 本地服务，包含被测代码内部的二次请求（图标探测、favicon 下载等）——例如 RSS 夹具的频道 `<link>` 也要指向本地服务，否则刷新会去探测真实站点，耗时随外网波动。

## `testutil.SetupTestDB` 使用模式

集成测试标准入口函数，**进程级「黄金 schema」模型**——首次调用构建一次 schema，后续调用走轻量重置：

1. **跳过单元模式**：`-short` 时自动 `t.Skip`
2. **启动隔离容器**：testcontainers-go 启动一次性 pgvector 容器（镜像 `pgvector/pgvector:pg18-trixie`，与生产同构；进程级单例，首次调用启动，后续复用，进程退出由 Ryuk sidecar 自动销毁）
3. **首次调用——构建黄金 schema（进程内只发生一次）**：执行一次生产 `RunAutoMigrate` 与 `RunMigrations`（含迁移注入的 seed），并立即快照①迁移 seed 表全部行、②所有 vector 类型列的类型声明，缓存为进程级黄金 schema
4. **后续调用——`ResetTestData` 快速重置**：不再重建 schema，改为清空业务表 + 从快照恢复 seed + re-ALTER vector 列回黄金维度 + 重开连接池，结果等价于「生产首次启动后的状态」
5. **设置全局 DB**：兼容生产代码的 `database.DB`

```go
// xxx_test.go（集成）
func TestSomethingIntegration(t *testing.T) {
    db := testutil.SetupTestDB(t)
    // db 已连接，等价于生产首次启动后的 schema 与默认数据
    // ... 测试逻辑
}

// xxx_unit_test.go（单元）
func TestSomethingUnit(t *testing.T) {
    // 纯逻辑，不调用 SetupTestDB
}
```

### 相关函数

- **`SetupTestDB(t) *gorm.DB`**：集成测试唯一入口（上述两阶段模型）。
- **`ResetTestData(t, db) *gorm.DB`**：黄金 schema 模式下测试间重置——truncate 业务表（跳过 `schema_migrations`）+ 从快照恢复 seed + re-ALTER vector 列回黄金维度 + 重开连接池。返回**重开后的新连接句柄**，调用方 MUST 重新赋值。黄金 schema 已构建后由 `SetupTestDB` 内部自动调用，一般无需手动调。
- **`TruncateAllTables(t, db)`**：CASCADE 清空所有业务表（**含 seed**，真·全空），无快照恢复、无重开。原义保留，供显式需要「连 seed 一起清空」的场景。
- **`ReimportTestDB(t, db) *gorm.DB`**：DROP schema + 重建 + 重跑迁移 + 重开连接池。作为**逃生口保留**——少数需要「干净迁移态」的回归测试（如 `TestReimportPreservesVectorInserts`）继续可用（只操作临时容器，不读开发/生产 DSN）。

### 🛑 黄金 schema 模型的三条约束

**约束①——新增迁移 seed 表必须同步登记快照**：当前快照表名清单仅 `ai_settings`、`embedding_config`（受控元数据，快照**内容**运行时从黄金 schema 的 DB 读取，不存手工副本，不会 drift）。未来若版本化迁移向第三张表注入 seed，MUST 同步把该表名加入 `ResetTestData` 的快照表名列表，否则该表 seed 不被恢复、测试失败。

**约束②——共享 schema 模型下禁止对集成测试加 `t.Parallel()`**：黄金 schema 是进程级共享态，所有测试串行轮流使用、测试间用 truncate 清数据。给集成测试加 `t.Parallel()` 会并发 truncate 串台、跨测试数据污染。

**约束③——跨包集成测试建库不依赖被测包 import 链（fix-test-schema-missing-tables，2026-09-30）**：`RunAutoMigrate` 的表集 = 静态模型列表 + 各域包 `init()` 里 `database.RegisterModels` 的副作用注册（tagmanagement/wire.go、dataenrichment/repository/models.go、platform/scheduler/task.go 等）。跨包测试二进制 import 链拉不到依赖包 → init 不执行 → 表不建 → 版本化迁移 ALTER 报 `relation does not exist`。修复模式：测试文件头部 blank import 对应域包（如 `cross_board_relation_test.go` 的 `_ "syntopica-backend/internal/tagmanagement"`、`constraints_test.go` 的 `_ "syntopica-backend/internal/platform/scheduler"`）或在测试文件内 `init()` 手动 `RegisterModels`（先例 `semantic_board_upgrade_test.go:1020`），均配注释说明机制。踩坑特征：单独跑全绿、迁移链报某表不存在——先查是不是缺域注册，不是迁移坏了。

> **性能现实**：黄金 schema + reset 把 `topicgraph/repository` 包（41 个 `SetupTestDB` 调用点）从 ~382s 降到 ~147s（~2.6x）。瓶颈在每次 reset 重开连接池（撤销测试对 vector 列的 ALTER 变异、清除失效 prepared statement）；进一步优化路径见 `openspec/changes/speed-up-testcontainer-setup/design.md` 决策⑥。

## 🛑 DSN 安全红线（事故教训 — 不可违反）

> 早期版本曾通过默认 DSN 连到开发库并执行 `TRUNCATE`/`DROP TABLE`，**清空了业务数据**。该路径已彻底移除。
> **2026-09-22 同类复发（换了一条入口）**：人工验证 entrypoint DO 块时 `psql -c "DO $$ TRUNCATE…$$"` 直接执行（`-c` 无 dry-run），CASCADE 级联清空本地 7 张表（categories/feeds/articles/article_topic_tags/reading_behaviors/user_preferences/两队列），靠当日 04:00 备份恢复。

**硬约束（按副作用划界，不按工具划界——测试代码与人工命令同样适用）：**

- 连**真库**执行任何含 `TRUNCATE`/`DELETE`/`DROP`/`UPDATE`/`ALTER` 的语句（含 DO 块/存储过程内部），SHALL 包在 `BEGIN; …; ROLLBACK;` 内，或在一次性临时容器/库里跑；SHALL NOT 用 `psql -c` 裸跑——`-c` 没有 dry-run，语法验证也是真执行
- 无副作用的语法验证用解析路径（`sh -n` 管脚本、临时空数组的 DO 块、`pg_get_functiondef`），不碰有数据的库
- 执行清理类命令前 SHALL 先 `count(*)` 留底并确认可用备份（`backups/pg-key-*.dump`，注意 `pg_restore -t` 不带 schema 前缀、带前缀会**静默零匹配**）

**硬约束：**

- `testutil` 包**没有**默认 DSN，**不读取**任何环境变量（包括历史上的 `TEST_DB_DSN`）
- 它**只能**启动隔离容器，**无法**连接 `docker-compose.pg.yml` 跑的开发库（那是生产数据所在）
- **禁止**重新引入任何「默认数据库连接」或「env 覆盖」机制
- 集成测试文件命名：`xxx_test.go` 与源码同包；需要 Docker 的用 testcontainers，轻量 CRUD 可用内存 SQLite（见「测试分层」表）

## 集成测试常见陷阱

### 🛑 数据访问层（`*/repository/` 包）测试禁用内存 SQLite

**硬约束**：`backend-go` 下所有 `*/repository/` 包（数据访问层，直接发 SQL）的测试 **SHALL** 用 `testutil.SetupTestDB`（隔离 pgvector testcontainer），**SHALL NOT** 用内存 SQLite（`glebarez/sqlite` / `sqlite.Open`）测数据访问逻辑。

**根因**：本节下文记录的多起「SQLite 全绿、生产 PG 炸」事故（GROUP BY 缺列、vector/JSONB 空串、迁移 NOT NULL），温床都是 repository 层用 SQLite 测 DB 行为——SQLite 对 GROUP BY 语义、JSONB/vector 类型、约束宽松放过，PostgreSQL 严格拒绝，数据访问层用 SQLite 等于把生产 SQL 的运行时错误挡在测试之外。本约束把下文「改了发往真实 DB 的 SQL 时才补 testcontainer PG 用例」**前置**为「repository 包常驻禁 SQLite」，从源头消除假绿。

**判定法**：测试在 `*/repository/` 包 + 需要操作数据库（CRUD / 查询 / 级联 / 约束）→ 必须用 `testutil.SetupTestDB`，禁止 SQLite。

**例外**：不依赖数据库的纯算法/纯函数测试（距离计算、匈牙利分配、向量聚合等）SHALL 归入 `*_unit_test.go`（见「测试分层」），不受本约束——因其本就不产生 SQLite 与 PostgreSQL 的语义漂移。

**回归守卫**：迁移或新增 `*/repository/` 包测试时，验收必含 `grep -rnE 'glebarez/sqlite|sqlite\.Open' backend-go/internal/<pkg>/repository/` → 零命中。spec 化见 `openspec/specs/test-infrastructure/`「数据访问层（repository）测试禁用内存 SQLite」requirement。

### ⚠️ vector 列 seed 必须填合法值，不能依赖零值

部分 vector 列的 Go 字段是**非指针 `string`**（零值 `""`），pgvector 会拒绝空串：

| 模型 | 字段 | 类型 | 零值行为 |
|------|------|------|----------|
| `models.SemanticLabel` | `Embedding` / `MergeEmbedding` | `*string` | nil → NULL ✅ |
| `repository.DailyReportSection` | `Embedding` | `string` | `""` → **报错** ❌ |

**症状**：`invalid input syntax for type vector: "" (SQLSTATE 22P02)`
**修复**：seed 时用 `repository.FloatsToPgVector([]float64{0})` 填合法值（镜像生产 insert 前的填充）。

```go
section := repository.DailyReportSection{
    ReportID:     reportID,
    ClusterLabel: label,
    Embedding:    repository.FloatsToPgVector([]float64{0}),
}
```

### ⚠️ `ReimportTestDB` 内置重连，不可移除

`DROP SCHEMA public CASCADE` 会连坐销毁 pgvector 的 `vector` 类型，`CREATE EXTENSION IF NOT EXISTS` 重建时拿到**新 OID**（实测每周期递增：16387→17280→18173）。连接池里残留的 prepared statement 仍引用旧 OID，导致后续 vector 查询失败。

**症状（任一）：**
- `cache lookup failed for type <oid> (SQLSTATE XX000)`
- `cached plan must not change result type (SQLSTATE 0A000)`

**关键认知**：catalog 本身没坏（`pg_depend` 正常、扩展正确重注册），坏的是**连接的 prepared statement 缓存**。修复不是动 schema/扩展，而是 `ReimportTestDB` 重建后**关闭旧池、开新池**（已实现）。

> 补充：主路径（黄金 schema + `ResetTestData`）已不再触发 OID 漂移——黄金 schema 只建一次、从不 DROP 扩展，`vector` 类型 OID 全程稳定；`ResetTestData` 末尾的重开连接池改为清除「测试 `ALTER COLUMN ... TYPE vector(N)` 变异导致的 prepared statement 失效」。`ReimportTestDB` 仅作少数显式回归的逃生口走这条 DROP+重建+重开路径。

> 🛑 **切勿**为「优化」删掉 `ReimportTestDB` 末尾的 `openGorm` + `Close`——那是修这个坑的核心，删掉会复现 `cache lookup failed`。回归测试 `TestReimportPreservesVectorInserts` 守住这行。

### ⚠️ 独占连接漏归还 = 单连接池测试整包永久挂死（生产侧连接池耗尽）

**症状**：某个测试包跑到某条查询后**永久阻塞**——无报错、无输出，`go test` 一直不结束，直到 `-timeout` 才被 kill；单跑某个用例绿、整包跑挂；换到 testcontainer PG 的包不复现（池容量大，漏几条看不出来）。

**根因（事故）**：生产代码用 `sqlDB.Conn(ctx)` 从连接池借出**独占连接**（`*sql.Conn`），失败分支漏 `conn.Close()` → 借出的池槽位永不归还。单连接池环境（`sqlDB.SetMaxOpenConns(1)`，见 `internal/admin/scheduler` 的 SQLite 测试库）下第一次失败即占满唯一槽位 → 后续任何查询永久阻塞。本仓实例：日报生成闸的数据库探测失败分支（`internal/topicgraph/service/generation_gate.go` 的 T4 分支）漏 `conn.Close()`——探测失败一次漏一条池槽位；生产侧则是反复探测失败最终耗尽连接池（全站 DB 访问阻塞）。

**修复**：失败分支补 `_ = conn.Close()`（与同文件其他分支同款纪律）。⚠️ 归还顺序有讲究：闸的探测失败分支是**先 `killSession` 终止会话、后 `Close` 归还连接**——只 Close 不 kill 会把「会话仍存活、session 级 advisory lock 仍持有」的连接归还池，泄漏出永久 `already_running`；先 kill 则会话级锁随会话终结一并释放。

**硬约束**：

- 凡从连接池借出独占连接（`db.Conn(ctx)` / `sql.Conn`）的生产代码路径，SHALL 在**所有**分支（含错误、超时、回退降级）归还该连接——`defer` 只覆盖正常返回路径，显式的回退/降级分支 MUST 单独 Close。
- 「回退到无 DB 模式」的分支（如闸的 fail-open）最容易漏：它不是错误路径，review 容易放过。

**判定法**：测试**永久挂死**（而非失败）时，先查被测路径是否借出了独占连接、失败分支是否归还；`-timeout` 只把挂死变成失败、不修 bug——可以用它防无限阻塞，但不可用它替代修复。

**回归守卫**：`backend-go/internal/topicgraph/service/generation_gate_test.go:TestDailyReportGateProbeFailureReturnsConnection`（探测失败后池仍可用）。对应的业务不变量见 [`flow/daily-report.md`](../../flow/daily-report.md) 约束 36。

### ⚠️ 改了发往真实 DB 的 SQL（GROUP BY / 聚合 / 复杂 JOIN / 手写 raw SQL），必须有 testcontainer PG 用例真跑该路径

SQLite（内存单测）对 GROUP BY 语义、类型、约束都宽松；PostgreSQL（生产）严格。**两者语义不一致**——纯逻辑/SQLite 单测覆盖不了真实 SQL 的运行时错误。

**症状**：生产全板失败、报 `SQLSTATE 42803 column "..." must appear in the GROUP BY clause or be used in an aggregate function`（或其它 SQL 语义/类型错误），而本地 SQLite 单测全绿。

**根因（事故）**：`quality-scoring-observability` change 在 `collectBoardTags` 的 SELECT 加了 `topic_tag_board_labels.downgraded`，却漏在 GROUP BY 同步加该列。SQLite 不报错（允许 SELECT 非聚合列不进 GROUP BY），PG 直接拒掉 → 日报生成每个 board 都炸、界面全红。当时 testcontainer 集成测试没真跑到这条 SQL，漏网到生产。

**硬约束**：
- 凡改动涉及 ① SELECT 新列 + GROUP BY，② 复杂 JOIN/聚合，③ 手写 raw SQL——**验证必须在隔离的 testcontainer PostgreSQL 实际执行该查询**（seed 多行数据触发 GROUP BY/聚合），SQLite 不算覆盖。可以复用 API 主线或用临时探针验证，不要求另留永久业务用例。
- 判定法：改的 SQL 换成 PG 跑会不会和 SQLite 表现不同？会 → 用 PG 实证；真实缺陷则保留最小回归。
- 回归守卫样本：`TestCollectBoardTags_PGHonorsGroupBy`（`internal/topicgraph/service/collect_board_tags_test.go`；原名含 Downgraded 的用例已于 2026-11-12 随 retire-downgraded-mount 改名为 GroupBy）。

### ⚠️ JSONB 列空串陷阱（token_usage 事故）

非指针 `string` 字段写 JSONB 列时，零值 `""` 不是合法 JSON，PostgreSQL 拒绝；SQLite 把 jsonb 当 text、空串合法——SQLite 单测全绿，生产 INSERT 报错。同类于上面的 vector 空串（都是 PG 严格类型列拒绝空串）。

| 模型 | 字段 | 类型 | 零值行为 |
|------|------|------|----------|
| `models.AICallLog` | `TokenUsage` | `string` + `gorm:"type:jsonb"` | `""` → **报错** ❌ |

**症状**：`invalid input syntax for type json: "" (SQLSTATE 22P02)`，每次写日志失败。
**根因（事故）**：`ai-call-logging-schema` change 给 `AICallLog` 加 `token_usage jsonb`，Embed 调用没 token 时字段零值 `""`；SQLite 单测不报，生产 PG 拒。
**修复**：入库前判断空值用 `db.Omit("token_usage").Create()` 跳过该列（DB 置 NULL），或字段改 `*string`/`datatypes.JSON`。
**硬约束**：凡 model 有 `gorm:"type:jsonb"` 的 `string` 字段，写入路径必须处理空值（Omit 或指针），且**必须有 testcontainer PG 用例覆盖空值写入**（SQLite 测了等于没测）。
**判定法**：这个字段会不会在某些调用路径下是零值 `""`？会 → 必须处理 + PG 测。

### ⚠️ schema 迁移要在 testcontainer PG + 历史数据下测（AutoMigrate NOT NULL 竞争）

SQLite 内存测试每次新建**空库**，迁移在有数据时的行为（回填、NOT NULL 约束）完全不测；生产 PG 有历史数据，迁移行为不同。

**症状**：生产启动报 `column "..." of relation "..." contains null values (SQLSTATE 23502)`，本地 SQLite 单测全绿。
**根因（事故）**：`ai-call-logging-schema` change 给 `ai_call_logs` 加 `operation`，model tag 写了 `not null`，GORM AutoMigrate 启动时先尝试 `ADD COLUMN operation NOT NULL`，生产表有 20 万行历史数据（新列 null）→ AutoMigrate 失败（non-fatal warning，污染日志）；显式迁移随后回填 + SET NOT NULL 才补上。SQLite 空库 AutoMigrate ADD NOT NULL 直接成功，测不出。
**修复**：显式迁移管的表，model tag 不写 `not null`/`default`（让显式迁移唯一管约束，见 code-style.md「GORM model tag 与迁移」）；迁移本身用"ADD NULL → 回填 → SET NOT NULL"三步。
**硬约束**：凡 change 涉及 schema migration（新列/约束/回填），**门禁必须包含 testcontainer PG 迁移测试**——先插历史行（新列 null）→ 跑迁移 → 验证回填 + NOT NULL + 数据完整 + 索引；SQLite 空库迁移**不算**覆盖。或本地起 PG（`docker compose -f docker-compose.pg.yml up -d`）跑一次迁移看启动 SQL 日志。
**判定法**：迁移在有数据的库上跑，会不会和空库表现不同？会 → 必须补 PG + 历史数据迁移测试。

### ⚠️ 绿灯 ≠ 功能有效：测试通过后必须用真实数据核对"效果是否达预期"

测试断言的是**契约**（函数返回了非空 `ArticleContext`），不是**业务效果**（日报头条是否不再混淆）。二者之间隔着数据质量、依赖覆盖率、LLM 实际行为——这些测试抓不到。

**真实教训（`qwythos-thinking-toggle-report-grounding` change，2026-06-27）**：

为修复"日报头条看不见事件详情导致混淆"，给 `TagInput` 加了 `ArticleContext`（注入代表文章标题+摘要）。三层测试全绿：
- 单元测试 `TestBuildHighlightsPrompt_InjectsArticleContext` ✅
- testcontainer PG 集成测试 `TestCollectBoardTags_PopulatesArticleContext` ✅
- 门禁 lint/vet/build 全过 ✅

但连开发库核对真实数据时发现：
- 全库 1656 篇文章只有 **227 篇（13.7%）** 有 AI 摘要——`buildArticleContextForTag` 取 `ai_content_summary` 时大量命中空值；
- 根因不在 context 注入代码（实现是对的、fallback 到原始 content 也正确），而在**上游 AI 摘要覆盖率低**（18/25 个 feed 没开 `article_summary_enabled`、`summary_status` 状态机卡死），context 注入改不了这个上游缺陷。

**测试全绿掩盖了"功能上线了但效果受限于数据覆盖率"的事实**——如果只看测试结果就交付，用户会发现日报质量没明显改善，却要等部署后才察觉。

**硬约束（适用于"效果依赖数据质量/依赖覆盖率/LLM 实际行为"的功能）**：
1. **测试通过只是起点**。对于这类功能，完成 TDD 红绿循环后，**必须连真实库（或贴近真实的样本）核对实际产出**，不能只靠测试绿灯就交付。
2. **核对方法**：跑真实数据看输出，量化"覆盖率/命中率/实际注入量"，而非"函数返回了非空值"。例：不只看 `ArticleContext != ""`，要看"30 个 tag 里几个真的注入了内容、注入了多长、空的有几个"。
3. **发现效果不达预期时，先别急着改自己的实现**。像这次——context 注入没问题，问题在上游摘要覆盖率。先定位瓶颈在哪一层（自己这层 vs 上游数据层），再决定是改代码还是反馈给用户。
4. **主动和用户沟通**：当"测试全绿但实际效果受限"时，把量化数据摆给用户（如"覆盖率只有 13.7%，瓶颈在 feed 没开摘要"），让用户决定是接受现状、先补上游、还是调整预期。**不要等用户部署后自己发现效果不行。**

**判定法**：这个功能的效果是否依赖测试断言之外的"数据/环境/模型行为"？是 → 绿灯后必须做真实数据核对 + 效果评估，不能直接交付。

## 集成测试必需的 Docker 镜像

集成测试靠 testcontainers-go 自建隔离环境，因此本机必须能拉到下面两个镜像（均按**原始镜像名**引用，靠开发主机的 `registry-mirrors` 解决可达性，见 [development.md](../../development.md) Docker 镜像来源节）：

| 镜像 | 用途 | 来源常量 |
| --- | --- | --- |
| `pgvector/pgvector:pg18-trixie` | 测试用 PostgreSQL（与生产 `docker-compose.pg.yml` 同镜像，保证 pgvector 行为一致） | `internal/platform/testutil/testutil.go` 的 `pgImage` |
| `testcontainers/ryuk:0.13.0` | Ryuk sidecar——容器回收器（testcontainers-go v0.42.0 的 `ReaperDefaultImage`） | testcontainers-go 内部常量 |

### ⚠️ Ryuk 镜像缺失会泄露容器

`testutil.go` 的容器清理**完全委托 Ryuk**（代码显式不调 `TerminateContainer`）。若 Ryuk 镜像拉不下来，testcontainers 会先建好 pgvector 容器、再在启动 Ryuk 时失败返回——**已建的容器无人回收**。

> **泄漏有三类，不是只有 `exited`**：`created`（建了没跑）/ `exited`（跑完没回收）/ **`running`（测试进程已死、容器还在跑，解着一个空转的 postgres）**。2026-12-10 排查时就撞到 8 个 `running` 的残留（已跑 7~8 小时），而当时的清理命令只挑 `exited`，这一类永远清不到。
>
> 判据（**含四道身份校验**，标签不是所有权证明）：带 `org.testcontainers` 标签 ∧（`exited` ∨ `created` ∨（`running` 且**本次启动**至今超过 2 小时））**且同时**：① 无 `com.docker.compose.*` 标签（Compose 管理的永不算）；② **没有任何 bind mount**（testcontainers 用匿名卷，生产库是 `./data` bind mount）；③ 不是回收器（`org.testcontainers.reaper=true` 或镜像含 `ryuk`）；④ 名称不是 `syntopica-postgres`。**身份不明（inspect 失败/字段缺失）只报不删。**
>
> 两个容易搞错的地方：① 超龄看 **`State.StartedAt`** 而不是创建时间——创建很久但刚重启、测试仍在用的容器会被误杀；② `running` 的容器**默认只报告不删除**，要删得显式 `--force-running`。
>
> 日常巡检：`bash scripts/harness/sd-card-io-guard.sh`（默认 dry-run）会把三类都列出来；确认后加 `--apply` 才真删。

**症状与判定**：

```bash
docker ps -aq | wc -l          # 跑几轮集成测试后只增不减
docker ps -a --filter name=ryuk # 无输出（sidecar 根本没起来）= 命中本節
```

**清理**：只删带 `org.testcontainers` 标签的测试容器，**不要**动 compose 管理的生产库与数据目录：

```bash
# 先看清单（含状态与启动时间），确认没有活跃测试容器再动手
docker ps -a --filter label=org.testcontainers=true --format '{{.Names}}\t{{.Status}}\t{{.CreatedAt}}'
```

> 更推荐直接用巡检脚本而不是手敲 `docker rm`：它自带四道身份校验 + 「running 默认只报」的保护（`bash scripts/harness/sd-card-io-guard.sh --apply`；清 running 需再加 `--force-running`）。

> 删 exited 容器用的是 `docker rm -f -v`，会连匿名卷一起删——这对测试容器是对的（它们的数据本来就是临时的），也因为如此，**任何带 bind mount 的容器必须被排除在候选外**（否则会真删掉挂载目录里的东西）。

> `syntopica-postgres` 是 `docker-compose.pg.yml` 的持久化容器（数据在 `./data/`），MUST NOT 被当泄漏物删除。

**修复**：补齐 `testcontainers/ryuk:0.13.0` 后，再跑一次集成测试，运行前后 `docker ps -aq | wc -l` 应回到同一数字。

### 回收依赖 Ryuk 握手成功（`TESTCONTAINERS_HOST_OVERRIDE=127.0.0.1`）

镜像在也不等于回收生效：Ryuk 必须完成握手并登记过滤器（日志含 `adding filter`），容器才会在测试进程退出后被回收。本机实测 testcontainers-go v0.42 经 IPv6 回环 `[::1]` 握手时收到 `read ack: connection reset by peer`，只打一行 `Reaper handshake failed` 就吞掉错误——Ryuk 从未收到过滤器，测试退出后容器静默泄漏（`kill -9` 也不回收）。

`testutil` 在首次启动容器前（`ensureReaperHostOverride`，仅改进程内环境）若 `TESTCONTAINERS_HOST_OVERRIDE` 为空则设为 `127.0.0.1`，强制握手走 IPv4 回环；用户已显式设置该变量时不覆盖。testcontainers-go 首次读取后缓存配置，所以设置必须早于第一次 `tcpostgres.Run`。

**验证命令**（跑一个需要数据库的集成测试，退出后观察标签集合，要求 60 s 内归零）：

```bash
# 运行前确认标签集合为空
docker ps -aq --filter label=org.testcontainers=true | wc -l
# 跑一个集成测试（正常退出或运行中 kill -9 都应被回收）
cd backend-go && GOMAXPROCS=2 go test -count=1 -run TestDataSourcesKeyResolverChain ./internal/datasources/wiring
# 退出后每 5 s 查一次，60 s 内应归零
docker ps -aq --filter label=org.testcontainers=true | wc -l
```

**泄漏排查命令**：

```bash
# 1) 看残留容器（含状态）
docker ps -a --filter label=org.testcontainers=true --format '{{.Names}}\t{{.Status}}\t{{.CreatedAt}}'
# 2) 找 Ryuk 容器并看日志是否登记了过滤器（应含 adding filter）
docker ps -a --filter label=org.testcontainers.reaper=true --format '{{.Names}}'
docker logs <reaper-container-name> 2>&1 | grep -E 'adding filter|client connected'
# 3) 确认本次测试进程的环境变量是否覆盖了主机
#    （未设置时 testutil 会补 127.0.0.1；测试进程里 echo $TESTCONTAINERS_HOST_OVERRIDE 不等于空则应见 127.0.0.1）
# 4) 90 s 仍未回收时，看还有谁连着 Ryuk 端口（日志里暴露的监听端口）
ss -tnp | grep <ryuk-port>
```

清理只删带 `org.testcontainers=true` 标签的容器（`docker rm -f -v <id>`），日常 `syntopica-postgres` 与 compose 管理的容器绝不能动。

## 运行

```bash
cd backend-go
go test ./...                  # 含集成测试（需 Docker）
go test -short ./...           # 仅单元测试
go test ./internal/reader/service -v                         # 单个包
go test ./internal/topicgraph/repository -run TestName -v    # 单个测试
```

> AGENTS.md 约定：日常验证**只跑本次修改影响的包**，不跑全量。

### 巡检分片（滚动全量兜底）

全量 `-short` 在树莓派上只值 **42 秒**（2026-09-17 实测，warm build cache；39 包 ok / 11 包无测试文件），因此后端巡检不需要拆细：

```bash
bash scripts/harness/test-patrol.sh --shard be-all        # 整片：go test -short -count=1 ./internal/... ./cmd/...（≈42s）
bash scripts/harness/test-patrol.sh                       # 默认：按「最久未巡优先」跑一片
bash scripts/harness/test-patrol.sh --shard be-reader     # 指定单片（±5~33s）
bash scripts/harness/test-patrol.sh --report              # 台账汇总（欠账清单 + 分片进度）
```

- 轮转分片 6 片：`be-admin`／`be-dataenrichment`／`be-reader`／`be-tagmanagement`／`be-topicgraph`／`be-skeleton`（platform+models+app+cmd 合并），实测单片 3~33s（`survey.md` §2）；`be-all` 不入轮转，仅显式指定。
- 巡检命令固定 `-short -count=1`：`-short` 跳过 DB 集成（无需 Docker），`-count=1` 绕过结果缓存、每次真跑。**集成测试（`go test ./...`）不在巡检范围内**，仍是已知盲区（见《开发执行规范》§6）。
- 分片结果写 `patrol.check` 事件 + `test_debt` 台账；撞见非本 change 红 → `bash scripts/harness/test-patrol.sh --register <test_id> --context <change名>`（归档纪律见 §11.4）。

## 资料来源

收敛自原 `testing.md`（§后端 / §后端测试分层约定 / §集成测试常见陷阱）与《开发执行规范》§4.2、§6。
