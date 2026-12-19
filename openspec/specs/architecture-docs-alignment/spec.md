# architecture-docs-alignment Specification

## Purpose

TBD - created by archiving change align-architecture-docs. Update Purpose after archive.

## Requirements

### Requirement: 四份架构文档的现状口径一致

`docs/reference/architecture/overview.md`、`docs/reference/architecture/map.md`、`docs/reference/standard/backend/package-layout.md` SHALL 与 2026-12-17 实际代码一致：业务域清单含 `admin/dataenrichment/datasources/discovery/reader/tagmanagement/topicgraph`；调度框架归属 `internal/platform/scheduler/`、job 定义在 `internal/admin/scheduler/` 与 `internal/dataenrichment/scheduler_jobs.go`、注册在 `internal/app/runtime.go`；AI 路由归属 `internal/platform/airouter/`（基础设施）且调用方覆盖各业务域、管理面在 `internal/admin/`；platform 子包清单与实际 25 个子包一致；已删除的路由/文件/死链不再出现在正文。`ARCHITECTURE.md` 作为目标架构文档 MUST 保留九域目标表，仅更新 `establish-performance-baseline` 的状态行。`package-layout.md` MUST 保留章节标题「Domain 三层结构（统一约束）」且不篡改仍准确的机器守门数字。

#### Scenario: 现状事实校对

- **WHEN** 按 `backend-go/internal/`、`backend-go/internal/platform/`、`app/runtime.go` 注册、`.golangci.yml` 与 `check-standards.sh` 实况核对四份文档
- **THEN** 域清单/调度器归属/AI 路由归属/目录树/调度器数量与状态描述与代码一致；`ARCHITECTURE.md` 的九域目标表逐字保留、仅 baseline 状态行改变；无遗留死链

### Requirement: 文档改动范围受控

本 change MUST 只修改上述四份文档及本 change 制品；MUST NOT 修改其它会话的脏文档（`docs/README.md`、`docs/reference/flow/{ai-summary,reading}.md`、`docs/reference/deployment.md`、`docs/reference/api/ai-admin.md`、`docs/reference/standard/frontend/{layout,theming}.md` 等）、代码、测试、数据库或运行时配置。

#### Scenario: 变更面收敛

- **WHEN** 检查本 change 的 `git diff --name-only`
- **THEN** 仅包含四份目标文档与本 change 文档；`check-standards.sh` 的 doc-impact 与死链检查通过；不需要部署或运行业务测试
