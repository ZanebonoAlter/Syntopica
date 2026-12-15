# 后端运行时与接口

## 先看启动主线

启动入口是 `backend-go/cmd/server/main.go`。外部库走「连接 → 监听 → 初始化 → 置 ready」；包内库先监听，再起库和连库：

1. `config.LoadConfig("./configs")` 读取配置；按 `database.mode` 决定库来源（见下方「包内自带数据库」）。尝试用包内库时先打开日志并发 `stage` 事件，再查找 pgsql。
2. 外部库走 `database.Connect(config.AppConfig)`，只连 PostgreSQL、不跑迁移。连不上就非零退出，不开始监听。
3. `net.Listen` 开始监听（`ResolveListenAddr()`：`SERVER_LISTEN_ADDR` 优先，否则 `:<SERVER_PORT>`），先挂 **bootstrap 路由**（`/health`、`/admin/shutdown` + 就绪门 + 静态页），并向 stdout 打 `{"event":"listening","port":N}`
   - 包内库模式在 `listening` 后启动父进程监视，再执行 `localpg.Ensure`（initdb → 起 postgres → 建库 → `CREATE EXTENSION vector`）和 `database.Connect`。起库阶段通过 `stage` 事件与 `/health` 对外可见。
4. `database.RunAutoMigrate` + `RunMigrations` 建表与版本化迁移（监听之后才跑；失败语义不变：AutoMigrate 失败只 warn，版本化迁移失败致命）
5. 各业务域 `InitRepository(database.DB)`：`admin`、`reader`、`taggingdomain`、`topicgraph`
6. `taggingdomain.EnsureVectorDimensionOnce()` 校正 `semantic_labels.embedding` 向量维度与 embedder 一致
7. `tracing.InitTracerProvider(database.DB, traceCfg)` 初始化 OpenTelemetry tracing
8. 根据配置切换 Gin `debug/release` 模式
9. 创建**完整** `gin.Engine`（CORS / Recovery / otelgin / Compress / 就绪门 + `app.SetupStaticFiles` + `app.SetupRoutes`），再用 `SwapHandler` 原子替掉 bootstrap 路由——完整路由的 handler 会解引用域单例，只能在域初始化之后建
10. `app.StartRuntime()` 启动后台 scheduler 与内容补全服务（`DEMO_READ_ONLY=1` 时跳过，`runtime` 传 nil）
11. `app.SetupGracefulShutdown(runtime, srv)` 注册优雅退出（所有模式都注册；这一步同时标记「初始化结束」，degraded 期挂起的关停请求从这里才能开跑）
12. 置 ready：`gate.SetReady()` + `{"event":"ready","port":N,"stages":{...}}`
13. 外部库模式在这时启动父进程监视（需设置有效的 `SYNTOPICA_PARENT_PID`）
14. `app.RunServer(srv, done)` 等关停序列完成；main 正常 return（不再 `os.Exit`，`tracer Shutdown` / `logging.Close` 等 defer 真实执行）

所以 `cmd/server` 现在只是薄入口，真正的运行时装配已经集中在 `internal/app/`。

### 包内自带数据库（桌面端）

`DESIGN` 层面的补充（change `embedded-postgres-runtime`）：桌面分发包带 `pgsql/`（PostgreSQL 18.7 + pgvector 0.8.7），边车自己管它的生老病死：

| 环节 | 做法 |
| --- | --- |
| 选源 | `database.mode`：`auto` 看 `DATABASE_DSN` 是否非空 / 二进制是否可定位；`external` 只用 DSN；`embedded` 必须用包内库 |
| 首启 | `pgdata/PG_VERSION` 缺失才 `initdb`（UTF-8 / locale C / 随机口令）；之后只复用，不删目录 |
| 端口 | `49152–65535` 随机候选，让 PostgreSQL 自己 bind，失败换下一个（≤5） |
| 建库 | 连 `postgres` 库 `CREATE DATABASE syntopica`（42P04 忽略），随后 `CREATE EXTENSION IF NOT EXISTS vector` |
| 关停 | 既有四步之后第⑤步：关连接池 → `pg_ctl stop -m fast`（12s）→ 超时 `-m immediate`（5s）；汇总行 `pg=<ms>` |
| 残留 | 启动前读 `postmaster.pid`，活着的本项目 postmaster 先 `immediate` 清场；`pg_ctl start` 等待被取消或超时，也会按 PID 文件认领本次拉起的进程并清理 |

包内库首启期间，前端靠 `/health` 的 `pg=embedded`、`status=starting` 和 `stage` 显示启动屏，等 ready 再进入应用。

### 两态健康检查与就绪门

把监听提到初始化之前，是为了让壳（或任何拉起这个进程的人）**1 秒内**拿到端口，而不是等初始化全部跑完：

- 监听后、初始化完成前，`/health` 返回 503：`status=starting`、`state=degraded`，带 `stage`、`stage_elapsed_ms` 和库来源 `pg`；连上库后才带 `database=connected`。
- 初始化完成后才置 ready：`/health` 返回 200，含 `status=ready`、`state=ready`、`database=connected`、`pg=embedded|external`，不再带阶段字段。
- 未就绪期放行 `/health`、`POST /admin/shutdown` 以及页面和静态资源（GET/HEAD 且不在 `/api` 下）。`/api` 和其他写请求返回 503 + `Retry-After: 1`，不执行业务逻辑（就绪门挂在 Compress / CORS / Recovery 之内、紧贴路由）。

stdout 生命周期事件（每行一个 JSON，中间可以夹普通日志）：

| 事件 | 何时输出 | 字段 |
| --- | --- | --- |
| `stage` | 尝试使用包内库时，查找 pgsql 和监听之前先报一次；包内库启动阶段变化后再报，同一阶段每 15 秒重报，直到就绪 | `stage`、`log_path`（边车日志路径） |
| `listening` | 监听成功 | `port`（系统分配的实际端口） |
| `ready` | 初始化完成、置 ready 时 | `port`、`stages`（`db-connect` / `listen` / `automigrate` / `migrate` / `domain` / `runtime` 各阶段毫秒） |
| `shutdown` | 关停序列开始与结束时各一行 | `step`（`start` / `done`）、`reason`（`signal` / `http:<原因>` / `parent-exited`） |

消费方（桌面壳）按行解析：只把能解析成 JSON 且带 `event` 字段的行当事件，其余输出转给自己的 stderr。

## Runtime 里实际启动了什么

`backend-go/internal/app/runtime.go` 里定义的 `Runtime` 目前会启动 10 类后台任务：

- `AutoRefresh`：扫描到点 feed 并触发刷新
- `PreferenceProfileUpdate`：以 `reading_behaviors` 为权重源重算偏好向量画像（纯向量算术，零 LLM）
- `RSSHubCatalogSync`：同步自建 RSSHub 实例路由目录 + 增量可用性校验 + 新路由 embedding
- `ContentCompletion`：基于正文生成文章级摘要
- `Firecrawl`：抓取文章完整正文（readability 进程内主力，Firecrawl 仅在 readability 不合格时兜底 SPA 站点）
- `BlockedArticleRecovery`：恢复因 Firecrawl 配置变更等原因阻塞的文章
- `DailyReport`：基于活跃主题标签生成每日叙事摘要
- `TopicTagMaintenance`：对账辅助标签引用数和标签来源数，清理孤儿辅助标签
- `LogCleanup`：清理过期日志
- `AuxLabelCleanup`：清理辅助标签

此外还会启动以下异步队列 worker：

- `tagging.StartAllWorkers()`：统一启动标签相关 worker（标签打标队列、embedding 向量化队列、合并后 re-embedding 队列）
- `startRepairExecutorFn`（`tagmanagement/service/auxrepair`）：辅助标签描述修复执行器，绑应用生命周期 ctx（关页面不取消已确认任务）；5s 轮询领取 `pending` / 租约过期任务，按 embedding → saving → matching 推进，20s 心跳续租 60s 租约，重启后由租约过期回收续跑；关停时先 cancel 再 join

对应启动逻辑也都在 `StartRuntime()` 里，不存在额外的隐藏入口。

## 运行时共享状态怎么暴露

当前 runtime 采用 `SchedulerRegistry` 模式对外暴露调度器：

- `registry.Register(name, scheduler)`：注册调度器
- `registry.StartAll()`：启动所有已注册调度器
- `registry.StopAll()`：停止所有已注册调度器

调度器框架位于 `internal/platform/scheduler`（`BaseScheduler` 工厂 + `Registry` + `PauseAware`，decouple-backend-domains 迁自 `admin/scheduler`），每个调度器只需一个 `JobFunc` 函数 + 一行注册代码；具体 job 定义（`job_*.go`）留在 `internal/admin/scheduler` 等域内编排。

## 启动参数与默认值

`StartRuntime()` 里目前写死了几组默认间隔：

- `auto_refresh`：60 秒检查一次
- `preference_profile_update`：3600 秒检查一次（偏好向量画像重算，零 LLM）
- `rsshub_catalog_sync`：86400 秒检查一次（每天一次，同步 RSSHub 路由目录）
- `content_completion`：60 秒检查一次
- `firecrawl`：300 秒检查一次
- `blocked_article_recovery`：3600 秒检查一次
- `topic_tag_maintenance`：3600 秒检查一次
- `daily_report`：86400 秒检查一次（每天一次）
- `log_cleanup`：86400 秒检查一次（每天一次）
- `aux_label_cleanup`：3600 秒检查一次

同时内容补全服务会先读取 `CRAWL_SERVICE_URL`：

- 有环境变量就用环境变量
- 没有就回落到 `http://localhost:11235`

监听地址与进程级开关（都只走环境变量）：

- **监听地址**：`SERVER_LISTEN_ADDR`（`host:port`）优先于 `:<SERVER_PORT>`；端口写 `0` 由系统分配，实际端口看 `listening` 事件。不设则与以前完全一样，监听全接口。
- **父进程监视**：`SYNTOPICA_PARENT_PID` 为正整数时启用，两条信号取先到——① Windows 用 `OpenProcess(SYNCHRONIZE)` + `WaitForSingleObject` 等父进程句柄，父进程终止即失效（强杀也必然触发）；② 边车 stdin 是管道时读到 EOF（壳退出关掉写端）。Unix 额外每秒比较父进程号。触发后一律 `RequestShutdown("parent-exited")`。服务器装法不设这个变量；边车 stdin 不是管道时只靠句柄/父进程号。
- **阶段耗时**：上面每个启动阶段都单独计时，随 `ready` 事件的 `stages` 字段输出——它是「ready 到底慢在哪」的唯一数据源。

## 当前路由面

`backend-go/internal/app/router.go` 目前把后端接口分成这些入口。

### 基础入口

- `GET /`：API 概览
- `GET /health`：启动期 503（`state=degraded` + `stage`），就绪后 200（`state=ready`）。启动期放行本端点、`POST /admin/shutdown` 和非 `/api` 的页面与静态资源 GET/HEAD；`/api` 和其他写请求返回 503 + `Retry-After: 1`。
- `POST /admin/shutdown`：环回关停入口（仅 `Content-Type: application/json`），先回 `200 {"accepted":true}` 再跑与 SIGTERM 相同的序列；未就绪期间同样可用。详见 [api/system.md](../api/system.md)
- `GET /api/tasks/status`：聚合 summary queue、content completion、firecrawl 的实时任务概览
- `GET /ws`：WebSocket 连接入口

### 核心业务 API

- `/api/categories`：分类 CRUD
- `/api/feeds`：订阅 CRUD、单 feed 刷新、批量刷新、feed 预览抓取
- `/api/articles`：文章列表、详情、统计、单条/批量状态更新
- `/api/reading-behavior`：阅读行为上报与统计
- `/api/preference-profile`：偏好向量画像读取与手动重算
- `/api/discovery`：订阅源发现（RSSHub 目录同步 / 推荐卡片 / 问答）
- `/api/settings/rsshub`：RSSHub 实例配置读写

### AI 与内容处理 API

- `/api/ai/summarize`：单篇摘要
- `/api/ai/settings`：旧摘要设置读写兼容入口
- `/api/ai/providers`：AI provider 管理
- `/api/ai/routes`：AI capability route 管理
- `/api/content-completion`：文章级内容补全触发、状态与总览
- `/api/firecrawl`：单文章抓取、feed Firecrawl 开关、状态、配置保存

### 主题与 digest API

- `/api/embedding`：embedding 配置与队列管理
- `/api/topic-tags`：关注标签、标签合并预览
- ~~`/api/narratives`~~：已废弃（narrative 生成并入 daily_report；历史数据经 `/api/semantic-boards/:id/narratives` 只读）

### Scheduler API

统一入口在 `/api/schedulers`：

- `GET /api/schedulers/status`
- `GET /api/schedulers/:name/status`
- `POST /api/schedulers/:name/trigger`
- `POST /api/schedulers/:name/reset`
- `PUT /api/schedulers/:name/interval`

这组 API 现在统一覆盖：

- `auto_refresh`
- `preference_profile_update`
- `rsshub_catalog_sync`
- `content_completion`
- `firecrawl`
- `topic_tag_maintenance`
- `daily_report`
- `log_cleanup`
- `aux_label_cleanup`
- `blocked_article_recovery`

另外保留一个兼容别名：

- `ai_summary` -> `content_completion`

但能力不是完全对称的：

- `auto_refresh`、`preference_profile_update`、`rsshub_catalog_sync`、`content_completion`、`firecrawl`、`topic_tag_maintenance`、`daily_report`、`log_cleanup`、`aux_label_cleanup`、`blocked_article_recovery` 支持统一状态查询
- `auto_refresh`、`preference_profile_update`、`rsshub_catalog_sync`、`content_completion`、`firecrawl`、`topic_tag_maintenance`、`daily_report`、`log_cleanup`、`aux_label_cleanup`、`blocked_article_recovery` 支持统一 trigger
- `auto_refresh`、`preference_profile_update`、`rsshub_catalog_sync`、`content_completion`、`firecrawl`、`topic_tag_maintenance`、`daily_report`、`log_cleanup`、`aux_label_cleanup`、`blocked_article_recovery` 支持 `reset` / `interval`

## Scheduler 状态现在能看到什么

当前 scheduler 状态主要来自两层：

### 进程内状态

每个 scheduler 自己维护：

- 是否已启动
- 是否正在执行
- 下次运行时间
- 当前处理对象 / 最近处理对象（部分任务）

### 数据库存档状态

当前 10 个调度器（`auto_refresh`、`preference_profile_update`、`rsshub_catalog_sync`、`content_completion`、`firecrawl`、`blocked_article_recovery`、`daily_report`、`topic_tag_maintenance`、`log_cleanup`、`aux_label_cleanup`）都通过 `NewTaskPersistence` 把最近一轮执行结果写进 `scheduler_tasks`，包含：

- `last_execution_time`
- `next_execution_time`
- `last_execution_duration`
- `last_error`
- `total_executions`
- `successful_executions`
- `failed_executions`
- `last_execution_result`

其中 `last_execution_result` 不是统一 schema，而是各 scheduler 自己的摘要 JSON。

## 几条关键运行时链路

### 链路 1：服务启动到定时任务进入运行态

1. 进程启动后完成配置与数据库连接，随即开始监听（此时 `/health` 报 degraded，壳已经从 `listening` 事件拿到端口）
2. 迁移、各域 `InitRepository`、`SetupRoutes` 都在监听之后完成，然后 `SwapHandler` 切到完整路由
3. `StartRuntime` 启动 scheduler，返回后才置 ready（`/health` 转 200、业务路径放行）
4. 每个 scheduler 在 `Start()` 阶段会初始化或修复自己的 `scheduler_tasks` 记录
5. 前端随后就可以查 `/api/schedulers/status` 看到所有调度器状态

这个顺序意味着：即使某个 scheduler 启动失败，HTTP API 仍然会起来，只是状态接口会暴露失败结果或缺失的 runtime 引用。启动期按状态码轮询 `/health` 的脚本会在这一段拿到 503——等到 200 为止即可，不是失败。

### 链路 2：手动触发自动刷新

1. 前端请求 `POST /api/schedulers/auto_refresh/trigger`
2. `TriggerScheduler` 从全局注册表 `admin/handler.Reg`（`SchedulerRegistry`）取到 `auto_refresh` 调度器
3. 如果实现了 `TriggerNow()`（或 `TriggerNowWithDate()`），就直接返回是否接受、是否真的触发、拒绝原因
4. 调度器执行扫描，结果写回 `scheduler_tasks.last_execution_result`
5. 前端再查 `/api/schedulers/auto_refresh/status` 就能看到最近一轮扫描摘要

### 链路 3：内容补全状态更新

## 这次补上的闭环

当前运行时已经补齐了这些缺口：

- `/api/tasks/status` 不再是固定占位，而是聚合 `content_completion`、`firecrawl` 的实时工作量
- `ResetSchedulerStats` 会真实清空支持调度器的统计状态；其中持久化调度器会同步重置 `scheduler_tasks`
- `UpdateSchedulerInterval` 会真实更新运行中的调度器间隔，而不是只返回"重启后生效"文案
- `PreferenceProfileUpdateScheduler`（旧 `PreferenceUpdateScheduler` 随偏好分数体系废弃删除）与新 `RSSHubCatalogSyncScheduler` 已挂入统一 runtime registry，也能从 `/api/schedulers/*` 查询和触发
- 调度器对外使用 `content_completion` 作为规范名，同时继续兼容旧名 `ai_summary`

还保留的边界有一点：

- `admin/handler.Reg` 仍然是启动时由 `StartRuntime` 通过 `SetRegistry` 设置的全局变量，不是正式依赖注入容器；调度器对外使用 `content_completion` 作为规范名，同时通过持久化名 `ai_summary` 兼容旧前端

## 优雅退出怎么做

关停只有一个流程、一个入口函数 `RequestShutdown(reason)`：`sync.Once` 保证一个进程里只跑一次序列。三条路都能触发它（change add-desktop-sidecar-bootstrap 起；此前只有信号这一条）：

| 触发路径 | 入口 | `reason` |
| --- | --- | --- |
| 信号 | `SIGINT` / `SIGTERM`（`SetupGracefulShutdown` 注册） | `signal` |
| HTTP | `POST /admin/shutdown`（仅环回 + JSON；先回 200 再 `go` 关停） | `http:<请求体 reason>`，空则 `http:unspecified` |
| 父进程监视 | `SYNTOPICA_PARENT_PID` 为正整数时，父进程句柄失效（Windows）或壳接入的 stdin 管道关闭；Unix 上父进程号变化也会触发 | `parent-exited` |

序列开始与结束各往 stdout 打一行 `shutdown` 事件（`step` 分别是 `start` 与 `done`，`reason` 带触发原因），壳据此知道「已经在下线」还是「已经下完」。序列本身按**固定五步**执行（graceful-shutdown-hardening change 重构、board-health-triage-advice 插入 repair 步；实现见 `backend-go/internal/app/runtime.go`）：

1. **① `srv.Shutdown`（5s 上限）**：先关 listener——**端口立即释放**（不再等进程退出），同时排空在途 HTTP 请求；超时强制关闭（有界优先）
2. **② 描述修复 worker 停止（外包 10s 上限）**：先 `appCancel()` 取消应用生命周期 ctx，再在独立 goroutine 里 `stopRepairExecutorFn()` join worker（DB 释放前不允许还有 worker 在写）；超时只告警、不谎称已 join，也不阻断后续步骤。demo 模式（`runtime == nil`）时 worker 从未启动，本步为 no-op
3. **③ `Registry.StopAll(30s)`**（`runtime != nil` 时）：逐个停调度器，上限保持历史值；超时只记 warn
4. **④ 工作队列停止（外包 10s 上限）**：`tagging.StopAllWorkers()`（tag queue / embedding / merge-reembedding 三队列）在独立 goroutine 里跑，外层 `select` + 10s 兜底；超时只告警不重试（卡死的 worker 随进程退出，队列持久化保证可恢复）。`workers.go` 本体零改动
5. **⑤ 停包内库**：先关闭连接池，再用 `pg_ctl stop -m fast`（12s），超时再用 `-m immediate`（5s）。外部库跳过此步。

关停耗时汇总一行：`shutdown steps: http=…s repair=…s registry=…s workers=…s total=…s pg=…ms`。任一步 panic / 异常 / 超时都**不阻断后续步骤**（每步独立 recover，失败记 warn）；序列结束 `close(done)` → main 正常 return → 执行 tracer flush、`logging.Close()` 等 defer。`DEMO_READ_ONLY=1` 不启动调度器，但仍会摘 HTTP 端口；端口占用等启动错误仍以非零退出码结束。

两个边界值得记住：

- **degraded 期收到关停**：先取消包内库启动；其他初始化步骤在当前步骤返回后跳过后续阶段。不置 ready、不发 `ready` 事件，到 `SetupGracefulShutdown` 登记好已经启动的组件后再执行关停序列。
- **幂等**：信号、HTTP、父进程监视各触发几次，序列都只跑一次；但 HTTP 端点每次都回 `200 {"accepted":true}`（不告诉你「已经关过了」）。

关停各步预算：http 5s + repair 10s + registry 30s + workers 10s，包内库另计 fast 12s + immediate 5s，合计 72s，在壳的 90s 等待窗内。**端口在第一步就释放**，不必等到进程退出。

## 读代码建议

如果你想顺着运行时看代码，建议按这个顺序：

1. `backend-go/cmd/server/main.go`
2. `backend-go/internal/app/router.go`
3. `backend-go/internal/app/runtime.go`
4. `backend-go/internal/platform/scheduler/base.go`（调度器框架）
5. `backend-go/internal/platform/scheduler/registry.go`
6. `backend-go/internal/admin/scheduler/job_*.go`（域内 job 定义，import platform/scheduler）
再回到 `docs/reference/architecture/backend.md` 看业务分层，会比较容易把“启动装配”和“业务链路”对上。
