# startup-stale-state-reset Specification

## Purpose

TBD - created by archiving change move-stale-state-reset-to-domains. Update Purpose after archive.

## Requirements

### Requirement: 启动残留状态重置按域归属

7 张业务表的启动期残留状态重置 SQL（`scheduler_tasks` / `feeds` / `articles` / `firecrawl_jobs` / `tag_jobs` / `detection_jobs` / `translation_jobs`）MUST 定义在其所属域的包内：`scheduler_tasks` 在 `platform/scheduler`，`feeds` / `articles` / `firecrawl_jobs` / `detection_jobs` / `translation_jobs` 在 `reader`，`tag_jobs` 在 `tagmanagement`。`backend-go/internal/app/runtime.go` MUST NOT 直接包含这些表的写 SQL 或 `models` 状态重置引用，只调用各域门面并保留原有日志。

#### Scenario: app 侧零 SQL
- **WHEN** 扫 `backend-go/internal/app/` 非测试代码中的 `.Model(` / `database.DB.` 写 SQL（架构守卫测试）
- **THEN** 零命中（`app/runtime.go` 中的 7 段重置全部改由域门面承担）

#### Scenario: 逐表状态映射与错误文案不变
- **WHEN** 对 7 张表各插入一行处于残留状态的数据，执行启动重置
- **THEN** `scheduler_tasks.status='running'` → `'idle'` + `last_error='reset on startup: previous process terminated unexpectedly'`；`feeds.refresh_status='refreshing'` → `'idle'` + `refresh_error` 同文案；`articles.firecrawl_status='processing'` → `'pending'` + `firecrawl_error` 同文案；`firecrawl_jobs` / `tag_jobs` / `detection_jobs` / `translation_jobs` 的 `status='leased'` → `'pending'` 且 `leased_at` / `lease_expires_at` 清为 NULL

#### Scenario: 非目标行不动
- **WHEN** 表中存在其他状态的行（如 `idle` / `pending` / 其他错误文案已存在）
- **THEN** 这些行不被更新（状态、错误文案、租约列零变化）

#### Scenario: 调用时点与顺序不变
- **WHEN** `StartRuntime()` 启动
- **THEN** 重置仍在调度器与 HTTP 启动之前、`HealSequenceDrift` 之前执行；7 步顺序与改前一致（scheduler_tasks → feeds → articles → firecrawl_jobs → tag_jobs → detection_jobs → translation_jobs）

#### Scenario: 日志文案与触发条件不变
- **WHEN** 某一步的 RowsAffected > 0
- **THEN** 输出与改前逐字相同的 `Reset %d ... stuck in '...' state` 日志；RowsAffected = 0 时不输出

#### Scenario: 翻译队列失败只告警不阻断
- **WHEN** translation_jobs 重置步骤返回错误
- **THEN** 输出 `Reset translation job leases: <err>` Warn 日志，`StartRuntime()` 继续执行不中止
