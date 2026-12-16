<!-- complexity: small -->
<!-- ui-impact: none -->
<!-- diagrams: none(SQL 搬家，数据流与链路不变，仅调用方向 admin→tagmanagement 收口) -->
<!-- intent: pinned -->

## Why

架构调研（arch-boundaries.md §6「同表多写方」）发现 `admin/scheduler/job_topic_tag_maintenance.go` 直接对 `semantic_labels` 与 `topic_tags` 写 SQL，是标签表的两个写方之一（另一个 tagmanagement 自己）。写入权散在两个域 = tagmanagement 改表结构时不知道 admin 还有一份在写。本 change 把三段 SQL 搬进 tagmanagement，admin 只调一个函数。同模式已有先例：`job_board_health.go:60` 调 `tagging.RunBoardHealthCheckupWrapped`。

## What Changes

- 新增 `backend-go/internal/tagmanagement/maintenance.go`（root 门面）：`RunTopicTagMaintenance(ctx) (TagMaintenanceStats, error)`，返回 `RefCountUpdated / FeedCountUpdated / OrphanAuxDeleted` 三个计数与逐步错误。
- 新增 `backend-go/internal/tagmanagement/repository/tag_maintenance.go`：三段 SQL 原样搬入，`reconcileTopicTagFeedCounts` 一并搬。
- `admin/scheduler/job_topic_tag_maintenance.go` 瘦成编排：拿 DB → 调函数 → 填 `data` → 返回；错误记录方式（`recordError` 继续下一步）不变。
- 测试 `job_topic_tag_maintenance_test.go` 的 3 个 PG 用例搬到 `tagmanagement/repository/`，admin 侧只留「调了函数、结果透传、单步失败继续」的薄测试。

## Capabilities

### 修改

- `topic-tag-maintenance`（已归档 retire-tag-quality-score 建立）：增一条 Requirement「维护 SQL 归 tagmanagement，admin 只编排」。

## Impact

- 代码：新增 2 文件、瘦化 1、测试搬家 1；`app/runtime.go` / `admin/wire.go` 不动。
- 运行时：零变化（同 SQL、同库、同 job、同周期）。
- 守门：admin 从 import `models` + 原生 SQL 变成 import `tagmanagement` root——A1 depguard 合法。
- 文档：`docs/reference/flow/scheduler.md` 代码入口节 `topic_tag_maintenance` 行改指向新位置；`architecture/coupling-map.md` 补一条「admin→tagmanagement 维护调用」。

## 非目标

见 intent.md N1～N4。
