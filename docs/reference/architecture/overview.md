<!-- generated-by: gsd-doc-writer -->
# 项目架构总览

## 系统概述

Syntopica 是一个个人部署的 RSS 阅读器，采用前后端分离的单体架构。Go 后端（Gin + GORM + PostgreSQL + pgvector）负责 RSS 订阅拉取、文章持久化、AI 内容增强（Firecrawl 全文抓取、AI 整理稿生成）、日报生成、数据富化编排与阅读偏好追踪。Nuxt 4 前端（Vue 3 + Pinia + Tailwind CSS v4，`ssr: false` SPA，静态产物由后端同源托管）以 FeedBro 风格三栏布局呈现订阅、文章和正文。前后端通过 REST API 和 WebSocket 通信，系统面向单用户部署，不含认证体系。

> **注意：SQLite 版本已归档到 `sqlite` 独立分支，主分支不再维护 SQLite 支持。如需使用 SQLite 版本请切换到 `sqlite` 分支。**

## 技术栈

| 层级 | 技术 | 说明 |
| ------ | ------ | ------ |
| 前端 | Nuxt 4 + Vue 3 + TypeScript + Pinia + Tailwind CSS v4 | SPA（`ssr: false`），静态产物由后端同源托管 |
| 后端 | Go + Gin + GORM + PostgreSQL + pgvector | 单二进制 HTTP 服务 |
| AI | OpenAI 兼容 API（`internal/platform/airouter/` 多供应商/模型路由 + capability route） | 横切基础设施；六个业务域（admin/dataenrichment/discovery/reader/tagmanagement/topicgraph）是调用方 |
| 全文抓取 | readability + Firecrawl（`internal/reader/service/firecrawl_service.go`） | RSS 摘要补全为完整正文 |
| 实时通信 | Gorilla WebSocket（`internal/platform/ws/`） | 队列 / 日报进度等事件推送 |
| 定时任务 | `internal/platform/scheduler/`（BaseScheduler / Registry / PauseAware / persistence） | job 定义在 `internal/admin/scheduler/job_*.go` 与 `internal/dataenrichment/scheduler_jobs.go`，注册在 `internal/app/runtime.go`（17 个） |
| 可观测性 | 链路追踪已退役（2026-12-16 `retire-otel-tracing`） | `internal/platform/tracing/` 仅保留 no-op `Tracer()` / `TraceSchedulerTick()` |
| 配置 | Viper + `configs/config.yaml` | 运行时配置加载 |
| 部署 | Docker Compose | 两容器（PostgreSQL + 后端镜像）；前端静态产物由后端同源托管，数据经 `./data/` bind mount 持久化 |
| 许可证 | GNU General Public License v3 | 见 [LICENSE](../../../LICENSE) |

## 组件关系图

```mermaid
graph TD
    Browser["浏览器"]
    API["Go 后端<br/>Gin :5100（API + 静态托管）"]
    WS["WebSocket Hub<br/>/ws"]
    PostgreSQL["PostgreSQL + pgvector<br/>syntopica"]
    Browser -->|"REST / 静态页面"| API
    Browser -->|"WebSocket"| WS
    API --> PostgreSQL
```

### Mermaid 图例 / 读图说明

- 节点框：表示一个组件、服务或状态节点；框内通常是名称 + 补充信息。
- 箭头：表示方向性关系。组件图里通常表示调用、依赖或数据流；状态图里表示状态迁移。
- 起点 / 终态：在 `stateDiagram-v2` 中，`[*] --> 状态A` 表示入口，`状态B --> [*]` 表示终态或流程结束。
- 标签：箭头旁的文字一般表示触发条件、动作或迁移原因；如果没有标签，默认按箭头方向阅读即可。

当前文档里的 Mermaid 主要是组件关系图；如果后续文档出现状态图，建议按“起点 -> 中间状态 -> 终态”的顺序阅读，再看每条箭头上的条件说明。

## 核心子系统

### 1. 订阅与文章（基础数据面）

Feed 管理（`backend-go/internal/reader/`）和文章管理构成系统的基础数据层。Feed 刷新拉取 RSS 源、去重入库文章，后续所有增强能力（Firecrawl、内容补全、摘要、主题分析）都建立在文章记录之上。Feed 配置项（`firecrawl_enabled`、`article_summary_enabled`、`refresh_interval`）决定文章入库后的初始状态流转。

### 2. AI 与内容增强

两层叠加架构：

- **AI Router**（`backend-go/internal/platform/airouter/`，横切基础设施，不属于任何业务域）：管理多 AI 供应商/模型与 capability route，支持 failover 与统一重试（`retry.go:DoChat`）；管理面在 `internal/admin/handler/ai_*.go`（`/api/ai`），启动健康门在 `internal/platform/aihealth/`；调用方覆盖 admin、dataenrichment、discovery、reader、tagmanagement、topicgraph 六域
- **内容处理**（`backend-go/internal/reader/service/`）：Firecrawl 全文抓取（readability 主力 + Firecrawl 兜底）、AI 内容补全生成整理稿

### 3. 主题图谱

拆分为 `tagmanagement/` 和 `topicgraph/` 域，形成从标签提取到日报生成的完整链路：

- `tagmanagement`（标签系统域）：标签提取、co-tag 扩展、元数据标注、辅助标签管理、语义板匹配与概念、标签合并、关注标签
- `topicgraph`（主题图谱域）：每日报告生成

此外，`tagmanagement` 还承担了以下高级能力：

- Tag embedding 向量化与自动合并（源 DELETE，不再使用 status='merged'）
- Event 标签多行 embedding（semantic title + event_keyword 关键词行）
- SemanticBoard 匹配与升级建议
- 合并后 re-embedding 队列
- Sector（板块概念）生成：auto / LLM / manual 三种模式
- rebuild_jobs 重建任务（模板变更触发批量重放）
- 7 Phase 层级清理（僵尸 Tag → 低质量 → 空 Node → 同 Level 去重 → Template 校验 → Sector 健康 → 聚类信号）

`tagmanagement/service/watched` 负责：

- 关注标签（watched tags）管理

### 4. 叙事摘要

叙事摘要（narrative）生成管线与 `narrative_summaries`/`narrative_boards` 两张表已随 change `retire-narrative-legacy` 全量下线（迁移 `20260824_0001` DROP 表；原 `/api/narratives/*` 路由已移除）。日报（`daily_report` / `board_daily_reports`）是其唯一承接者，见 [`flow/daily-report.md`](../flow/daily-report.md)。

### 4.5 版块控制台

版块控制台入口是 `front/app/pages/tags/[boardId]/index.vue`，挂载 `front/app/features/tags/components/console/BoardConsoleShell.vue`（日历轴 + 最新日报锚 + 版块切换/归档/失败态）；话题管理弹窗为 `front/app/components/dialog/TopicManageDialog.vue`，由控制台按需打开。

手动建泳道是用户即时操作（独立 API + 事务，不在 `SaveReport` 日报生成流程内）。后端 `topicgraph/repository.CreateManualTopic` 在单事务内：聚合选中 section 的 embedding（mean pooling 纯向量，不走 AI）→ `CreateTopic(status=active, source=manual)` 绕过 candidate 门禁 → 批量 `UpdateSectionTopicAssignment(confidence=manual)` 覆盖单值归属 → `RebuildBoardRelations` 幂等重建该 board 全部关系（含 identity 边）。任一步失败整事务回滚。建好的 active topic 在下一期日报被 `ListAnchorableTopicsByBoard` 纳入 AND-gate，与算法生成的 active topic 一视同仁。`board_persistent_topics.source` 区分 `auto`（算法）/ `manual`（人工），`daily_report_sections.topic_match_confidence` 第四态 `manual` 标记人工归属（不套用算法三态样式）。

### 5. 阅读偏好

阅读行为采集在 `backend-go/internal/admin/`（`/api/reading-behavior/track`、`/track-batch`、`/stats`，`admin/handler/preferences_handler.go`）；偏好向量画像的计算归 `backend-go/internal/discovery/`（`service/preference_profile_service.go` 的 `RecomputeAll`，纯向量算术零 LLM），接口 `/api/preference-profile`（查询 / `POST /recompute`），定时重算由 `admin/scheduler/job_preference_profile_update.go` 调 discovery 门面。旧偏好评分接口已删除（由 `/api/preference-profile` 取代）。

### 6. 链路追踪（已退役，2026-12-16）

原 `otel_spans` 表 + 写入链与 `/api/traces` 六接口已随 change `retire-otel-tracing` 整体退役（迁移 `20261216_0001` DROP 表）；业务代码里的 `otel.Tracer(...).Start(...)` 调用保留但返回 no-op span。现状与保留项见 [链路追踪](tracing.md)。

### 7. 数据富化编排（dataenrichment）

`backend-go/internal/dataenrichment/`（`handler/`、`service/`、`repository/` + 根包 10 文件）：板块简报（`service/enrich_board.go`）、调查/辩论、板块 QA、生命周期上下文（lifeline 循环 A）、跨版块关系发现，以及板块信号解读报告（两阶段人工：发现只存候选 → 逐条研究，无评审）；后台 job 定义在根包 `scheduler_jobs.go`（`lifeline_monthly` / `lifeline_yearly` / `relation_expire`；`WeeklyLifelineJob` 定义保留但未注册）。详见 [`flow/data-enrichment.md`](../flow/data-enrichment.md)。

### 8. 订阅发现（discovery）

`backend-go/internal/discovery/`（`handler/`、`service/`、`models/` + `routes.go`/`wire.go`；无 `repository/` 子包）：RSSHub 路由目录同步、候选源库与端点可用性检查、推荐与问答发现、偏好向量画像；路由注册在 `discovery/routes.go`（`/api/discovery`、`/api/preference-profile`）。`admin` 侧保留 3 个 job wrapper（`job_discovery_v2.go`、`job_rsshub_catalog_sync.go`、`job_preference_profile_update.go`）与阅读行为采集。详见 [`flow/discovery.md`](../flow/discovery.md)。

### 9. 研究数据源（datasources）

`backend-go/internal/datasources/`：根包平铺（`fetch.go`/`cache.go` 预算 HTTP 与 TTL 缓存、`model.go`/`repository.go` 目录表 seed、`handler.go` 目录/probe API、`init.go` 启动 seed）、`sources/` 七源取数器（EIA/JODI/WDI/Comtrade/Yahoo/FRED/GDELT）、`wiring/` 装配（`register.go` 挂 `/api/datasources`、agent 工具适配与 key resolver 注入）。详见 [`flow/research-data-sources.md`](../flow/research-data-sources.md)。

## 数据流

> 业务链路的详细设计已迁至 [`flow/`](../flow/README.md)（按大功能切分，配 mermaid）。本节只给定位。

主数据流：RSS 源 → 后端拉取/解析 → PostgreSQL 持久化 → 可选（Firecrawl 全文抓取 / 内容补全 / 内容整理稿 / 日报生成 / 数据富化编排 / 标签向量化）→ 前端 REST API + WebSocket → Pinia store 映射 → feature 组件渲染。

前端内部：`pages`（路由入口）→ `features/*/components`（业务壳）→ `app/api/*`（唯一 HTTP 边界）→ `stores/api.ts`（主数据源 `useApiStore`）→ `stores/feeds.ts` + `stores/articles.ts` + `stores/discovery.ts`（派生视图）→ 组件渲染。

逐条链路的代码级追读见 [`map.md`](map.md) 与各 `flow/<大功能>.md`。

## 目录结构

```text
Syntopica/
├── front/                    # Nuxt 4 前端（SPA，ssr: false）
│   ├── app/
│   │   ├── api/              # 唯一 HTTP 边界，领域 API 模块
│   │   ├── assets/css/       # 全局主题与样式
│   │   ├── components/       # 通用可复用组件（article, common, dialog, feed, layout, ui）
│   │   ├── composables/      # 跨 feature 通用能力（useEventStream, useAI, useBackNavigation, useConfirm 等）
│   │   ├── features/         # 业务实现主体（ai, articles, discovery, feeds, home, preferences, search, settings, shell, tags）
│   │   ├── middleware/       # 路由中间件（tags-deep-link）
│   │   ├── pages/            # Nuxt 路由入口（index, discovery, search, settings, tags/[boardId]）
│   │   ├── plugins/          # Nuxt 插件（chunk-error-fallback, dayjs, iconify-local, nav-loading）
│   │   ├── stores/           # Pinia store（api, articles, discovery, feeds）
│   │   ├── types/            # 领域类型定义（api, article, category, feed, ai, common, discovery, reading_behavior, scheduler, search, tagMerge）
│   │   └── utils/            # 常量和纯工具函数（api, date, text, constants 等；单测就近 *.test.ts）
│   ├── server/api/           # Nuxt 服务端工具（fetch-feed.post.ts）
│   ├── public/               # 静态资源
│   ├── test/stubs/           # Vitest 测试桩（nuxt-imports, nuxt-ui）
│   ├── tests/e2e/            # Playwright 稳定 smoke（baseline.spec.ts）
│   ├── nuxt.config.ts        # Nuxt 配置
│   └── package.json
├── backend-go/               # Go + Gin 后端
│   ├── cmd/server/           # 启动入口
│   ├── configs/              # 配置文件（config.yaml）
│   ├── frontend/             # 前端静态产物（deploy-frontend.sh 铺盘，勿手改）
│   └── internal/             # 11 个顶层目录
│       ├── app/              # 应用装配（router.go 路由、runtime.go 启动与调度器注册、static.go 静态托管、readiness/lifecycle/shutdown）
│       ├── models/           # 共享 GORM 模型（24 条白名单，见 whitelist_test.go）
│       ├── admin/            # 管理后台域（handler/、repository/、scheduler/〔job 定义〕、routes.go、wire.go；无 service/）
│       ├── discovery/        # 订阅发现域（handler/、service/、models/、routes.go、wire.go；无 repository/）
│       ├── dataenrichment/   # 数据富化编排域（handler/、service/、repository/ + 根包 10 文件）
│       ├── datasources/      # 研究数据源域（根包平铺 8 文件 + sources/、wiring/）
│       ├── reader/           # 订阅与文章域（handler/、service/、repository/、search/ + stale_reset.go）
│       ├── tagmanagement/    # 标签系统域（handler/、service/、repository/、models/ + maintenance.go、stale_reset.go）
│       ├── topicgraph/       # 主题图谱域（handler/、service/、repository/、models/）
│       ├── archtest/         # 架构守门测试（handler DB 基线、admin 写权、app 无 SQL）
│       └── platform/         # 共享基础设施（25 子包）：aihealth, airouter, aisettings, analysispause, articlerefs, config, database, htmltext, httpclient, imageproxy, jsonutil, localpg, logging, middleware, modelcatalog, notification, queueutil, safefetch, scheduler, testutil, textutil, tracing, vecutil, websearch, ws
├── docs/                     # 项目文档
│   ├── README.md             # 文档 Wiki 入口
│   ├── reference/            # 跨里程碑活文档
│   │   ├── architecture/     # 架构文档（overview, backend, frontend, runtime, map, tracing, coupling-map 等）
│   │   ├── flow/             # 业务流程（五位一体活文档，见 flow/README.md）
│   │   ├── api/              # REST API 参考（按领域拆分，见 api/_index.md）
│   │   ├── database/         # 数据库文档（索引、全局约定、数据生命周期、按域字段说明）
│   │   ├── standard/         # 代码规范（backend / frontend / shared）
│   │   └── harness/          # pi harness 机制文档
│   │   # 另有 constraints-index.md, configuration.md, deployment.md, development.md, testing.md, 开发执行规范.md
│   ├── srs/                  # 需求规格与架构演进蓝图（architecture-evolution, syntopica-client）
│   ├── experience/           # 经验沉淀（踩坑记录、事故存档）
│   ├── research/             # 研究/探索记录（按主题分目录）
│   ├── archive/              # 历史归档
│   ├── merge-records/        # 合并记录
│   └── v1.*-*/               # 历史里程碑快照
├── tests/                    # 独立 Python 实验脚本（data_enrichment_poc）
├── deploy/                   # 部署制品（compose/、docker/、init.sh/init.ps1；same-origin/ 反代已弃用）
├── docker/postgres/init/     # PostgreSQL 初始化（01-enable-pgvector.sql）
├── desktop/                  # Tauri 桌面壳（shell/）与实验（lab/）
├── scripts/                  # 开发/运维/harness 脚本（dev/、deploy/、db/、harness/、research/）
├── openspec/                 # OpenSpec specs、changes 与归档
├── data/                     # PostgreSQL 数据持久化
├── docker-compose.pg.yml     # 本地开发 PostgreSQL（根目录日常入口）
├── .env.example              # 环境变量模板
├── AGENTS.md                 # 代理协作规则
├── LICENSE                   # GNU General Public License v3
└── README.md                 # 项目简介与启动指南
```

## 关键设计决策

- **单用户部署**：不含认证体系，前后端直连，适合个人使用场景
- **PostgreSQL + pgvector 持久化**：支持向量检索、关系查询，自托管经 `./data/` bind mount 持久化（桌面端用包内 PostgreSQL，见 [database/_index.md](../database/_index.md)）
- **状态位驱动的内容增强**：文章入库时按 feed 配置设置 `firecrawl_status` 和 `summary_status`，后续调度器按状态位流转处理
- **Feature-based 前端组织**：业务逻辑按 feature 目录组织（`features/*`），不再堆积在通用 `components/` 目录
- **snake_case → camelCase 边界映射**：后端 snake_case 在 API/store 边界统一转 camelCase，组件层不处理字段映射
- **统一调度器管理**：17 个已注册后台任务（`internal/app/runtime.go`；`lifeline_weekly` 注册已注释保留；`discovery_v2` 开关关闭时少 3 个发现 v2 任务）由 `internal/platform/scheduler/` 框架启动，统一 `/api/schedulers/*` API 查询状态、手动触发与修改间隔
- **多 provider AI 路由（基础设施）**：`internal/platform/airouter/` 管理供应商/模型和 capability route，支持 failover 与统一重试；六个业务域都是调用方，而非单 provider 调用

## 后台调度器一览

以下为 `backend-go/internal/app/runtime.go` 实际注册的 17 个任务（默认 `discovery_v2` 开关开启；`lifeline_weekly` 注册已注释保留）。框架在 `backend-go/internal/platform/scheduler/`，job 定义在 `internal/admin/scheduler/job_*.go` 与 `internal/dataenrichment/scheduler_jobs.go`；完整职责与业务约束见 [`flow/scheduler.md`](../flow/scheduler.md)。

| 注册名 | 调度器 | 间隔 / 触发 | 职责 |
| -------- | ------ | ------ | ------ |
| `log_cleanup` | LogCleanup | 86400 秒（启动延迟 5 分钟） | 清理过期 `ai_call_logs` / `ai_embedding_cache` 与队列表过期行 |
| `aux_label_cleanup` | AuxLabelCleanup | 3600 秒（启动延迟 10 分钟） | 按 `tag_edge_retention_days` 回收超窗标签边 + 清理孤儿辅助标签 |
| `blocked_article_recovery` | BlockedArticleRecovery | 3600 秒 | 恢复阻塞在 blocked 状态的文章 |
| `preference_profile_update` | PreferenceProfileUpdate | 3600 秒 | 调 discovery 重算偏好向量画像（零 LLM） |
| `rsshub_catalog_sync` | RSSHubCatalogSync | 24 小时 | 同步自建 RSSHub 实例的路由目录 |
| `topic_tag_maintenance` | TopicTagMaintenance | 3600 秒 | 对账辅助标签 ref_count、仅更新有变化的标签 feed_count、清理孤儿辅助标签（门面 `tagmanagement.RunTopicTagMaintenance`） |
| `auto_refresh` | AutoRefresh | 60 秒 | 扫描到点 feed 并触发 RSS 刷新 |
| `content_completion` | ContentCompletion | 60 秒 | 内容补全 + 生成 AI 整理稿（任务名/别名 `ai_summary`） |
| `daily_report` | DailyReport | 每日定时（`daily_report_time`，队列感知） | 为活跃版块生成日报，含缺档补填与 lifeline 月/年缺口自愈 |
| `relation_expire` | CrossBoardRelationExpire | 3600 秒（启动延迟 30 分钟） | 批量标记过期的已确认跨版块关系（`dataenrichment/scheduler_jobs.go`） |
| `board_upgrade_suggest` | BoardUpgradeSuggest | 每日 06:30 固定点 | 生成版块升级建议 + 观察池 watch GC |
| `firecrawl` | FirecrawlCrawler | 300 秒 | 抓取待处理文章完整正文（readability 主力 + Firecrawl 兜底） |
| `lifeline_monthly` | LifelineMonthlyRefresh | 每月 1 号 03:30 | 刷新活跃话题月度新闻汇总（循环 A，含历史回填；`dataenrichment/scheduler_jobs.go`） |
| `lifeline_yearly` | LifelineYearlyRefresh | 每年 1 月 1 号 04:00 | 刷新活跃话题年度新闻汇总（同上） |
| `candidate_availability_check` | CandidateAvailabilityCheck | 3600 秒（启动延迟 5 分钟） | 周期检查候选端点可用性（维护类；受 `discovery_v2` 开关控制） |
| `candidate_embedding_backfill` | CandidateEmbeddingBackfill | 3600 秒（启动延迟 5 分钟） | 候选有效介绍向量增量回补（分析类；受 `discovery_v2` 开关控制） |
| `discovery_run_maintenance` | DiscoveryRunMaintenance | 3600 秒（启动延迟 5 分钟） | 卡死 running 超 1 小时的发现 run 置 failed（维护类；受 `discovery_v2` 开关控制） |

## API 面概览

后端通过 `backend-go/internal/app/router.go` 与各域 `routes.go` 注册主路由组（完整清单见 [API 文档索引](../api/_index.md)）：

| 路由组 | 职责 |
| -------- | ------ |
| `/api/categories`、`/api/feeds`、`/api/articles`、`/api/search` | 分类 / 订阅 / 文章主数据面与站内搜索 |
| `/api/import-opml`、`/api/export-opml` | OPML 导入导出 |
| `/api/ai` | AI 供应商/模型/路由管理、健康检测、调用日志、编排会话与设置（`admin` 管理面） |
| `/api/content-completion` | 文章级内容补全（AI 整理稿）触发与状态 |
| `/api/firecrawl` | Firecrawl 抓取、配置、状态 |
| `/api/schedulers`、`/api/analysis/pause` | 调度器状态查询/手动触发/配置、全局分析暂停开关 |
| `/api/reading-behavior` | 阅读行为上报与统计（`admin`） |
| `/api/preference-profile` | 偏好向量画像查询与重算（`discovery`） |
| `/api/discovery` | 订阅源发现：候选源库、推荐、run、兴趣、问答 |
| `/api/semantic-boards`、`/api/daily-reports`、`/api/persistent-topics/:topicId/enrichment` | 语义版块、日报与话题数据富化 |
| `/api/topic-tags`、`/api/embedding/*`、`/api/tag-queue` | 关注标签、标签合并预览与打标/embedding 队列 |
| `/api/notifications`、`/api/settings/*` | 通知中心与各域设置（rsshub/proxy/bocha/web-search/comtrade/fred） |
| `/api/datasources` | 研究数据源目录与 probe |
| ~~`/api/narratives`~~ | 已下线（`retire-narrative-legacy`，日报见 `/api/daily-reports`） |
| ~~`/api/traces`~~ | 已下线（2026-12-16 `retire-otel-tracing`，六接口 404） |
| `/ws` | WebSocket 实时推送 |

## 部署方式

系统通过 Docker Compose 部署：

- **同源单镜像（默认）**（`deploy/compose/docker-compose.yml`，两个服务）：`postgres`（pgvector）+ `syntopica` 后端镜像；前端静态产物由后端同源托管在 `:5100`（`internal/app/static.go` 服务 `backend-go/frontend/`），数据经 `./data/` bind mount 持久化
- **本地裸跑静态托管**（树莓派日常形态）：`bash scripts/dev/deploy-frontend.sh` 构建前端并铺到 `backend-go/frontend/`，访问 `http://<host>:5100/`（API、WebSocket、feed 图标、页面同端口，见 [deployment.md](../deployment.md)）
- **SQLite 模式**：已归档到 `sqlite` 分支，主分支不再维护

默认端口：后端 `http://localhost:5100`（API + 同源静态页面）；`http://localhost:3000` 只是 `cd front && pnpm dev` 的本地开发 server（绑 0.0.0.0，有 HMR，仅调样式时临时用）。

## 相关文档

- [后端架构](backend.md)：Go 后端分层、目录结构、数据模型、业务链路详解
- [后端运行时](runtime.md)：启动顺序、调度器管理、路由面、优雅退出
- [前端架构](frontend.md)：Nuxt 4 分层、feature 组织、数据映射规则、设计系统
- [业务流程](../flow/README.md)：主链路、前端状态职责、定时任务链路、业务约束
- [详细设计地图](map.md)：业务域 → 流程文档 → 架构骨架 / 代码入口
- [链路追踪](tracing.md)：已退役（`otel_spans` / `/api/traces` 下线后的保留项与替代观测入口）
- [数据库文档](../database/_index.md)：域文档导航 + 完整表清单（字段字典与 ER 图按域拆分在 `tables/`）
- [数据库全局约定](../database/tables/_conventions.md)：FK 真相、6 条真实 DB FK、索引与约束总览、FK 引用矩阵
- [数据生命周期](../database/DATA_LIFECYCLE.md)：6 条数据链路的状态字段流转
- [开发指南](../development.md)：构建、测试、验证命令
- [内容增强](../flow/content-enrichment.md)：Firecrawl + AI 内容补全流程
- [API 文档](../api/_index.md)：按领域拆分的 REST API 参考
