<!-- complexity: small -->
<!-- ui-impact: none -->
<!-- diagrams: none(无新链路：7 张表的启动更新语句原样搬家，写入函数从 app 挪进各域) -->
<!-- intent: pinned -->

## Why

架构调研（`arch-boundaries.md` / `arch-gap.md`）记了一条：`backend-go/internal/app/runtime.go:44 resetStaleStates()` 在 `StartRuntime()` 开头直接对 7 张业务表批量 UPDATE（`scheduler_tasks` / `feeds` / `articles` / `firecrawl_jobs` / `tag_jobs` / `detection_jobs` / `translation_jobs`）。`app/` 本该只做装配，却知道 5 个业务域的表结构、状态枚举和错误文案——是「绕过 repository 直接改表」里最不该有的一处，也是 A 档 depguard 拦不住的（import `models` 即可，无需 import 域包）。

同表多写方 + 写入权归位是 `arch-remediation.md` B 档的头两刀：B1（标签维护写入归 tagmanagement）已归档；本 change 做 B2，归档后 `app/` 零业务表写 SQL。

## What Changes

- **`platform/scheduler`**（`scheduler_tasks` 归它写）：新增 `ResetStaleTasks(ctx context.Context) int64`，`status='running'` → `'idle'` + `last_error`。
- **`reader`**（5 张表归它写）：新增 5 个单步门面 `ResetStaleFeeds(ctx)` / `ResetStaleArticlesFirecrawl(ctx)` / `ResetStaleFirecrawlJobs(ctx)` / `ResetStaleDetectionJobs(ctx)` / `ResetStaleTranslationJobs(ctx)`（各返回 `(int64, error)`），分别管 `feeds`（`refreshing`→`idle`）、`articles`（`firecrawl_status processing`→`pending`）、`firecrawl_jobs` / `detection_jobs` / `translation_jobs`（`leased`→`pending`，清 `leased_at` / `lease_expires_at`）；SQL 放 `reader/repository/`。不提供聚合门面——调用顺序要把 `tag_jobs` 插在 firecrawl 与 detection 之间。
- **`tagmanagement`**（`tag_jobs` 归它写）：新增 `ResetStaleTagJobs(ctx context.Context) (int64, error)`。
- **`app/runtime.go`**：`resetStaleStates()` 只保留 7 个域门面调用与原文案日志（文案、`RowsAffected>0` 才打、translation 出错只 Warn 不阻断），零 SQL、零 `models` 引用。
- **测试**：各域 PG 隔离库对照测试（逐表状态映射 / 错误文案 / 租约列清空 / 非目标行不动）；`archtest` 新守卫扫 `app/` 目录写业务表 SQL（基线 0）。
- **文档**：`docs/reference/database/DATA_LIFECYCLE.md`「进程启动状态重置」节改指各域门面（并补上漏列的 `detection_jobs` 行）；`docs/reference/flow/scheduler.md` 代码入口节 `resetStaleStates` 改指各域门面。

## Capabilities

### 新增

- `startup-stale-state-reset`：启动残留状态重置按域归属 + 行为不变。

## Impact

- 代码：`app/runtime.go` 减约 70 行；新增 `platform/scheduler`/`reader`/`tagmanagement` 门面与 repository 函数；新增测试。
- 运行时：零变化（同状态映射、同错误文案、同日志文案与触发条件、同启动时点与调用顺序）。
- 守门：`archtest` 新增 app 禁直写 SQL 守卫。

## 非目标

见 intent.md N1～N4。
