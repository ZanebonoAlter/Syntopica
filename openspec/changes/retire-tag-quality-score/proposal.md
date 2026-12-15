<!-- complexity: medium -->
<!-- ui-impact: minor -->
<!-- intent: pinned -->

## Why

实测（I0 基线）：`tag_quality_score` 每小时跑一次、耗时 227～494 s，把 1.66 万个 `topic_tags` 逐条 UPDATE，机器负载冲到 6～7、磁盘等待最高 67%，期间阅读页明显卡顿，并在 SD 卡上每小时白写一遍全表。只读调研（`i0-evidence/2026-12-14-b05/tag-quality-score.md`）确认：它是 2026-04-15 引入的「骨架」，语义分项从第一天起写死为常量 0.7；唯一读取它的 `ClusterUnclassifiedTags` 全仓无调用方；前端映射的 `/topic-tags/hierarchy` 接口已删除；1.66 万个标签只有 237 个不同分数、一半标签同分。冻结它用户可见行为零变化。任务上另挂着三件真在用的维护（auxiliary 标签 ref_count 对账、`topic_tags.feed_count` 全量重算、孤儿 auxiliary 标签清理），必须保留。

## What Changes

- 删除质量分计算（`core/quality_score.go` 及其测试、服务层包装、wire 引用）；`topic_tags.quality_score` 列与模型字段保留，值冻结。
- 新建调度任务 `topic_tag_maintenance`（「标签维护」，每小时，纯维护零 LLM、不受 analysis_paused 影响）承载三件维护；`feed_count` 重算只写发生变化的行；每步结果写进任务 Data 便于观测。移除 `tag_quality_score` 注册。
- 清理死代码：`tag_clustering.go` 中无调用方的 `ClusterUnclassifiedTags`（及其专用辅助）、前端 `api/abstractTags.ts` 与 `types/topicTag.ts` 中无调用方的质量分映射；API DTO 去掉无人消费的 `quality_score` 字段。
- 调度器页面条目更名（复用既有图标与配色，不新增图标）。
- 文档：调度器任务清单、调度器 API、后端架构、topic_tags 表说明等处对质量分的描述改为「已冻结、不再维护」。

## Capabilities

### New Capabilities

- `topic-tag-maintenance`：标签维护任务的三件事与「质量分已下线」的行为契约。

### Modified Capabilities

- `tag-matching`：「所有 tagmanagement 测试迁移到 Postgres」的文件清单去掉已删除的两份测试（14 → 12）。
- `tagging`：「topic_tags.feed_count 周期对账」改由 `topic_tag_maintenance` 承载，ref_count / feed_count 对账只写变化行。
- `analysis-pause-control`：分析类清单去掉 `tag_quality_score`；新增「暂停时标签维护照常执行」。
- `scheduler-observability`：持久化清单以 runtime.go 注册为准（含 `topic_tag_maintenance`），新增其结果持久化场景。
- `api-docs` / `architecture-docs` / `database-docs`：调度器清单与合并流程描述改为现状（含新任务、不含旧任务，质量分冻结）。

## Impact

- 代码：`backend-go/internal/tagmanagement/{service/core,service,wire.go}`、`backend-go/internal/admin/scheduler`、`backend-go/internal/admin/wire.go`、`backend-go/internal/app/runtime.go`、`front/app/utils/schedulerMeta.ts`（及测试）、`front/app/api/abstractTags.ts`、`front/app/types/topicTag.ts`、`docs/reference/` 若干。
- 行为：每小时不再有持续数分钟的负载/磁盘尖峰（首版实测 728 s → 93 s；ref_count 改为只写变化行后待复测）；`topic_tags.updated_at` 不再被整表刷新；标签列表/排序所用 `feed_count` 的修正照常。
- **有意的行为变化**：新任务不受 analysis_paused 影响——暂停分析时三件维护照常跑（原先随旧任务整轮跳过），符合调度器红线 7「维护类不受影响」。
- 接口：标签 DTO 去掉从未被赋值的 `quality_score` 字段（此前响应里就没有值）；调度器状态接口不再返回 `tag_quality_score`。
- 部署：后端重新构建并重启日常实例（由用户确认时机）；前端静态产物重新铺盘。无需迁移、无需清理数据；旧值冻结在列里。
