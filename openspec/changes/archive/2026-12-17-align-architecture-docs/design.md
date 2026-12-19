# design.md — align-architecture-docs

## 事实基线（2026-12-17 实查）

- `backend-go/internal/` 顶层 11 目录：`admin, app, archtest, dataenrichment, datasources, discovery, models, platform, reader, tagmanagement, topicgraph`。
- `backend-go/internal/platform/` 25 子包：`aihealth, airouter, aisettings, analysispause, articlerefs, config, database, htmltext, httpclient, imageproxy, jsonutil, localpg, logging, middleware, modelcatalog, notification, queueutil, safefetch, scheduler, testutil, textutil, tracing, vecutil, websearch, ws`。
- 调度器：框架 `platform/scheduler/`（`BaseScheduler`/`Registry`/`PauseAware`/`persistence`/`stale_reset.go`）；job 定义 `admin/scheduler/job_*.go`（14 个）与 `dataenrichment/scheduler_jobs.go`（3 个）；`app/runtime.go` 实注册 17 个（`lifeline_weekly` 被注释）。
- airouter：`platform/airouter/`（27 文件，含 B5 `retry.go:DoChat`）；调用方覆盖 6 域 + app/platform；管理面在 `admin/handler/ai_*`。
- 偏好画像归 `discovery/service/preference_profile_service.go`，admin 只剩阅读行为采集与设置接口；admin 无 `service/`。
- B1 `tagmanagement/maintenance.go:RunTopicTagMaintenance`；B2 `reader/stale_reset.go`、`tagmanagement/stale_reset.go`、`platform/scheduler/stale_reset.go`；6 处 `nolint:depguard` 仍在。
- package-layout 机器守门现状准确：白名单由 flow 头 `doc-impact-applies` 减 `flowPackageExcludes` 推导（实际 6 域，datasources 豁免）；`THREE_TIER_EXEMPT="admin discovery datasources"`；handler DB baseline 11 文件；shared model whitelist 24 条。

## 改动口径

- `overview.md`：按实况重写过期段落（技术栈行、核心子系统补 3 域、internal 树/platform 清单、docs 树、调度器表 9→17 或改链接指向 `flow/scheduler.md`、删不存在的 API 路由引用、部署两容器 + 后端 5100 同源静态托管、死链与前端目录树更新）。保留 `retire-tag-quality-score` 已改的 `TopicTagMaintenance` 名称，不回滚。
- `map.md`：表格加「归属」列（业务域 vs 横切基础设施）；AI 路由/定时任务两行保留（flow 索引必需）但移到横切或注明归属；修正 dataenrichment 已删方法卡引用（5 个文件均不存在）、firecrawl 入口（`reader/service/`）、不存在的 `topic-graph.spec.ts`/`daily-report-magazine.spec.ts`；补 tagmanagement repository/maintenance/stale_reset 入口与 scheduler 的 dataenrichment 来源。
- `package-layout.md`：修正「L1 脚本据此校验」口径；补三层结构例外与根包文件例外登记；platform 清单改成 25 子包说明并补 `internal/archtest/`；B1/B2 措辞改待 C2。**不动** `## Domain 三层结构（统一约束）` 标题与守门表数字（已核对准确）。
- `ARCHITECTURE.md`：仅改 `establish-performance-baseline` 状态一行；九域目标表/模式差异/候选不动。
- 不碰：`flow/*`、`runtime.md`、API 文档、`coupling-map.md`（可作 follow-up 记录）、其它会话脏文档、代码、`.pi/project.json` 配置（死链人工复核即可）。
- 验证：`bash scripts/harness/check-standards.sh --change align-architecture-docs`；`bash scripts/harness/doc-impact.sh verify openspec/changes/align-architecture-docs`；人工/dead-link 检查 overview 与 map 所有 markdown 链接目标存在；不改代码因此不跑 go/pnpm 测试，也不部署。
