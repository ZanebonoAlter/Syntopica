# 详细设计地图（Map）

> **索引层**：业务域 → 流程文档（flow/）→ 架构骨架（architecture/）→ 代码入口。
> 这是从“我想了解某个业务怎么跑”出发的导航总图。架构骨架文档（overview/backend/frontend/runtime/tracing）描述定位与骨架；flow/ 是五位一体活文档（需求说明 / 链路设计 / 业务约束与不变量 / 代码入口 / 变更溯源）；本图把它们和代码入口连起来。
>
> **另见**：[coupling-map.md](coupling-map.md) — 跨功能传导耦合登记表（“改 A 会影响 B”），配合《开发执行规范》§7 架构体检使用。
>
> **另见**：[ui-navigation.md](ui-navigation.md) — 前端多步导航地图（板块日报 → 话题 → section → thread 等），给 Playwright / DeepSeek v4 Flash 按需功能验证复用。

## 三层关系

```mermaid
flowchart LR
  Q[我想了解某业务] --> MAP[本图: 定位 flow + 骨架 + 入口]
  MAP --> FLOW[flow/&lt;大功能&gt;.md<br/>五位一体: 需求/链路/业务约束/入口/溯源]
  MAP --> ARCH[architecture/*.md<br/>骨架与定位]
  MAP --> CODE[代码入口<br/>handler/service/repository]
```

## 业务域索引

| 业务域 | 归属 | 流程设计（flow/） | 架构骨架（architecture/） | 后端入口 | 前端入口 |
| -------- | -------- | ------------------ | -------------------------- | ---------- | ---------- |
| 首页脉络地图 | 业务域 | [home-pipeline.md](../flow/home-pipeline.md) | [frontend.md](frontend.md) §页面骨架 | `internal/reader/`（入库统计与归板率缓存） | `front/app/features/home/`（底部前景坞 `components/HomeForegroundDock.vue` + 四个阶段编排组件 + 展示小组件 `HomeEngineCard`（hero 卡 + 加工线）/ `HomeBoardRanking`（紧凑排行条）/ `HomeBoardHoverCard`（版块卡）/ `HomeStepBar`（寄信轨道）+ 随形骨架 `HomeDockMetricSkeleton.vue`（`HomeDockNextStep` / `HomeDotMatrix` / `HomeStagePill` 已于 2026-12-09 退役）；阶段聚合、脚注、日报日程与主动作在 `composables/deriveHomeMap.ts` 的 `stationAlerts()` / `stageNotes()` / `stageAlerts()` / `deriveDock()` / `dailyReportTodayState()`）、公用外壳 `front/app/components/ui/AppProgress.vue`（前景坞进度条）、`front/app/pages/index.vue`、`front/app/composables/useBackNavigation.ts`（有来源回上一处 / 无来源回各自默认家） |
| 阅读 | 业务域 | [reading.md](../flow/reading.md) | [frontend.md](frontend.md) §页面骨架 | `internal/reader/{handler,service}/` | `features/articles/`、`features/shell/`、`stores/`、`features/settings/`（订阅源来源质量：入板块率 pill + 详情三分解，add-source-board-hit-rate） |
| 偏好画像与订阅源发现 | 业务域 | [discovery.md](../flow/discovery.md) | [backend.md](backend.md) | `internal/discovery/`（decouple-backend-domains 自 admin 迁出，域内结构自包含（handler/service/models + routes.go/wire.go，无 repository 子包）：service `discovery_run_service.go` run 化两段执行、`discovery_recall.go` 双路召回、`candidate_{catalog,embedding,check}_service.go` 候选源库/向量回补/可用性、`recommendation_service.go`/`preference_profile_service.go`/`catalog_sync_service.go`、`discovery_v2_switch.go` 等三 ai_settings 配置；handler `discovery_handler.go` 异步受理+runs/:id+interests+history/restore、`candidate_catalog_handler.go`（含 access-confirm）、`preference_profile_handler.go`、`route_param_option_handler.go`；models 域独占 12 模型；路由注册 `discovery/routes.go`）；admin 侧 `scheduler/job_discovery_v2.go` 三 job 与 `job_rsshub_catalog_sync.go`/`job_preference_profile_update.go` 经 discovery root 门面，另保留阅读行为采集 `/api/reading-behavior` | `features/discovery/`（三页签：推荐面板/候选源库/兴趣记录 + run 结果视图 + 四弹窗）、`pages/discovery.vue`、`features/settings/`（兴趣画像 / RSSHub 实例配置 section） |
| 内容增强 | 业务域 | [content-enrichment.md](../flow/content-enrichment.md) | [backend.md](backend.md) §具体数据链路示例 | `internal/reader/{handler,service}/`（`firecrawl_service.go`、`firecrawl_config.go`、`content_completion_service.go`、`handler/firecrawl_handler.go`）、`internal/reader/repository/firecrawl_job_queue.go`、`internal/platform/ws/`（进度推送） | `features/articles/`、`app/api/` |
| 数据富化编排 | 业务域 | [data-enrichment.md](../flow/data-enrichment.md) | [backend.md](backend.md) | `internal/dataenrichment/`：双入口——简报 `enrich_board.go`（`EnrichBoard`）+ 调查 `board_investigation_synthesis.go`（`InvestigateBoardQuestion`，配 `board_investigation{,_research}.go`）；另有 `board_brief.go` 简报生成、`situation_cards.go` 态势卡、`freshness_gate.go` 补全门、`board_brief_review.go`/`board_investigation_review.go` 按 kind 分链 review、`board_interpret.go`+`board_analysis.go`（legacy-only）；根包 `scheduler_jobs.go` 定义 lifeline 月/年与 relation_expire job（weekly 定义保留未注册）；板块信号解读报告（board-signal-reports，工作台主视图）`signal_detect.go`/`signal_material.go`/`signal_research.go`/`signal_calculation.go`/`signal_compose.go`（两阶段人工：发现只存候选→逐条点击 40 轮研究，无评审）；handler 侧 `board_qa_handler.go` 板块 QA、`legacy_history_handler.go` 旧简报/调查历史只读、`analysis_runner.go` job 互斥轮询、`signal_discovery.go`+`signal_research.go` 信号路由；跨版块关系发现 `relation_scout.go`+`relation_resolver.go`+`relation_discovery.go`（+`relation_discovery_handler.go` 六路由、`search_internal_context.go` 动态授权） | `features/tags/`(`BoardEnrichmentPanel.vue` 信号解读工作台主视图：`SignalCandidateList`/`SignalReportList`/`SignalReportView`+`useSignalWorkbench`，旧简报/调查/legacy 三分派视图与绑定入口卸载保留、`DebateSection.vue`、`composables/useBoardEnrichment.ts`；跨版块关系 `BoardRelationPanel.vue`+`useBoardRelations.ts` 不再从面板挂载) |
| AI 调用路由 | 横切基础设施（非业务域，保留 flow 索引） | [ai-summary.md](../flow/ai-summary.md) | [backend.md](backend.md) | `internal/platform/airouter/`（基础设施：供应商/模型/路由、failover、统一重试 `retry.go:DoChat`）、`internal/platform/aihealth/`（启动健康检测 + 自动拉起 + 内存快照 + `Healthy()`）、`internal/platform/aisettings/`、`internal/admin/handler/ai_*.go`（管理面：供应商/模型/路由/设置/健康/调用日志）、调用方覆盖 admin/dataenrichment/discovery/reader/tagmanagement/topicgraph 六域、`internal/platform/ws/`（进度推送） | `features/ai/`(AI 路由/供应商配置面板 + 嵌入队列面板；非日报/叙事入口) |
| 日报 / Digest | 业务域 | [daily-report.md](../flow/daily-report.md) | [runtime.md](runtime.md) §Scheduler | `internal/admin/`(scheduler, daily_report job)、`internal/topicgraph/`(含 lane_snapshot 泳道态势结算 + `GET /semantic-boards/:id/lane-dynamics` + `repository/thread_relations.go` 线索相关推荐读模型 / `GET /daily-reports/:id/thread-relations`，replace-lane-lifeline-with-topic-events) | `features/tags/components/daily-report/`(日报全屏阅读层 + section 可视化 + `ThreadRelatedEvents.vue` 线索相关 chip)、`features/tags/composables/useThreadRelatedEvents.ts`、`features/tags/components/lane-dynamics/`(泳道动态视图)、`features/articles/`(关联文章正文)、`app/utils/{topicAnchor,matchQuality,threadFit}.ts`(observability: System 1 tag↔板块 / System 2 section↔话题 / System 3 thread↔section) |
| 话题图谱 | 业务域 | [topic-graph.md](../flow/topic-graph.md) | [backend.md](backend.md) | `internal/topicgraph/{handler,service,repository}/` | `features/tags/`、`pages/tags/[boardId]/`（`BoardConsoleShell`） |
| 语义版块 | 业务域 | [semantic-board.md](../flow/semantic-board.md) | [backend.md](backend.md) | `internal/tagmanagement/{handler,service,repository}/` + 根包 `maintenance.go`（`RunTopicTagMaintenance`）、`stale_reset.go`（`ResetStaleTagJobs`）(auxlabel 辅助标签、auxrepair 描述修复执行链、board、boardhealth 版块体检+快照+只读端点) | `features/tags/`(含 BoardHealthPanel 体检治理面板) |
| 定时任务（横切） | 横切基础设施（非业务域，保留 flow 索引） | [scheduler.md](../flow/scheduler.md) | [runtime.md](runtime.md) §Scheduler | 框架 `internal/platform/scheduler/`（BaseScheduler/Registry/PauseAware/persistence/SchedulerTask）、域内 job `internal/admin/scheduler/job_*.go`（12 个 job 文件供 14 个注册项，`job_daily_report_tag_observation.go` 为日报观测辅助）+ `internal/dataenrichment/scheduler_jobs.go`（3 个注册项；weekly 定义保留未注册）、`internal/app/runtime.go`（注册 17 个，另 `lifeline_weekly` 注释保留）（analysis-pause 健康门：`internal/platform/analysispause/` + `internal/platform/aihealth/`，`IsPaused` = 用户暂停 \|\| 模型不健康） | `features/settings/` |
| 研究数据源 | 业务域 | [research-data-sources.md](../flow/research-data-sources.md) | [backend.md](backend.md) | `internal/datasources/`：`sources/{eia,jodi,wdi,comtrade,yahoo,fred,gdelt}.go` 七源取数器（四量类 + 三快频：日度价格/宏观序列/新闻热度，add-fast-frequency-datasources）+ `fetch.go`/`cache.go` 预算 HTTP 层与 TTL 缓存 + `model.go`/`repository.go` 目录表 seed + `handler.go` 目录/probe API；`wiring/` 装配（路由 + agent 工具适配 + Comtrade/FRED key 动态 resolver 注入 dataenrichment 注册表，不改现有工具面） | 无（ui-impact: none，研究对话页属后续 change） |

> 日报域三套 observability 并列、展示面互补（System 1 tag↔板块 / System 2 section↔话题 / System 3 thread↔section），入口 utils 见上行，细节见 [daily-report.md](../flow/daily-report.md) §0/§4。

## 横切基础设施（非业务域，不进 flow/）

| 基础设施 | 架构文档 | 入口 |
| --------- | --------- | ------ |
| 运行时 / 启动 / 优雅退出 | [runtime.md](runtime.md) | `internal/app/runtime.go`、`cmd/server/main.go` |
| 桌面壳本地模式（sidecar 托管） | [runtime.md](runtime.md) §先看启动主线 | `desktop/shell/src/{main,sidecar}.rs` → sidecar 进程契约（`listening` / `ready` / `shutdown` 事件、环回 `/admin/shutdown`、`SYNTOPICA_PARENT_PID`）→ `backend-go/internal/app/{readiness,shutdown_endpoint,lifecycle}.go`；见 [change add-desktop-sidecar-bootstrap](../../../openspec/changes/add-desktop-sidecar-bootstrap) |
| 路由面 | [runtime.md](runtime.md) §当前路由面 | `internal/app/router.go` |
| 链路追踪（已退役，2026-12-16） | [tracing.md](tracing.md) | `internal/platform/tracing/`（只剩 `ServiceName`/`Tracer()`/`TraceSchedulerTick()`；`otel_spans` 已 DROP） |
| WebSocket / 事件流 | [frontend.md](frontend.md) §实时事件流 | `internal/platform/ws/`、前端 `composables/useEventStream` |
| 数据库 | [overview.md](overview.md)、[database/](../database/) | `internal/platform/database/`（迁移执行器支持事务外执行 `RunOutsideTx` / 声明性 `Down` / `withLockTimeout` 锁守卫，编写规范见 [standard/backend/code-style.md](../standard/backend/code-style.md)「迁移编写规范」） |

## 代码规约去哪查

- 代码怎么写、包怎么分层、lint/测试配置 → [`standard/`](../standard/README.md)
- 业务链路怎么跑 / 业务约束与不变量 → [`flow/`](../flow/README.md)（五位一体；业务约束节是 constraint-injection extension 注入数据源）
- 架构骨架与定位 → 本目录其余文档

## 前端交互验证怎么跑

- **导航地图**：[ui-navigation.md](ui-navigation.md)（多步导航 + 选择器 + 断言锚点，增量维护）
- **验证方式**：agent-browser 按需交互验证 + kimi-coding/k3 视图验证（断言现写现跑，不堆固定回归脚本）；规则见 [开发执行规范.md §5.3](../开发执行规范.md)，命令用法见 `.agents/skills/agent-browser/`
- **交互约定**：状态标记左对齐、状态说明不伪装动作、可观测性展示分层 → [`standard/frontend/interaction-conventions.md`](../standard/frontend/interaction-conventions.md)
- **稳定 smoke**：`front/tests/e2e/baseline.spec.ts`（仅页面骨架/响应式，不堆业务交互回归）
