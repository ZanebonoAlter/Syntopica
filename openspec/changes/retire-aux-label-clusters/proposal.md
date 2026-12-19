<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- intent: pinned -->

## Why

打开叙事工坊页面时，`useTagsPage()` 的 `onMounted` 会无条件请求 `GET /api/auxiliary-labels/clusters`。后端 `clusterAuxiliaryLabels` 把 2.5 万条 active 辅助标签的 2560 维 embedding 全量拉进 Go 内存（单条 SQL 13～39 s，历史上到过 300+ s 级别的 120s 超时），再做 O(N²) 两两余弦（约 8300 亿次乘加），实测吃 350% CPU 持续 7 分钟、内存从 1.5GB 涨到 1.9GB，期间和打标批处理一起把 SD 卡 IO 打满（单条 INSERT/UPDATE 阻塞 5～42 s）。

它产出的东西（聚类 chip）只供人工在标签池里按簇合并同义标签，而该池 active 25,632 条 / disabled 262,985 条，说明这层人工治理从未真正被使用；spec `home-pipeline-data` 也早已把该端点列为「贵端点……绝对不碰」，但 `useTagsPage.onMounted` 仍在首屏自动调用它，属既有规格违规。删掉聚类即可彻底止血，且不影响辅助标签的数据管道（板块匹配 / 组合标签 / 升级建议）。

## What Changes

- 后端：删除 `GET /api/auxiliary-labels/clusters` 路由，以及 `clusterAuxiliaryLabels`、`normalizeAuxEmbeddings`、`clusterAuxLabels`、`auxCluster*` 类型/缓存/DTO 与相关测试引用。
- 前端：删除 `getClusters` API 与聚类 DTO；`useAuxiliaryLabels` 去掉 `auxClusters` / `auxUnclusteredCount` / `loadClusters`；`useTagsPage.onMounted` 不再调用聚类；`BoardRadarGovernance` 去掉聚类接线；`AuxiliaryLabelPool` 删除簇 chip 与簇视图分支（保留标签池列表 / 搜索 / 筛选 / 禁用 / 合并，组合标签 tab 不动）。
- 文档：`docs/reference/api/semantic-boards.md` 删端点章节；`flow/semantic-board.md` 删端点表行；`flow/home-pipeline.md` 贵端点清单去掉该端点。
- 其余辅助标签治理能力与数据管道不动。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `auxiliary-label`：新增「辅助标签聚类端点已下线」行为契约（不再提供 `/api/auxiliary-labels/clusters`，前端不请求、不渲染簇）。
- `home-pipeline-data`：贵端点预算清单去掉 `/auxiliary-labels/clusters`（端点已删除）。

## Impact

- 代码：`backend-go/internal/tagmanagement/handler/board_crud_handler.go`（路由 + 聚类实现）、可能牵连该文件已不再使用的 import、`backend-go/internal/tagmanagement/description_repair_wiring_test.go`（引用路由的断言）；`front/app/api/auxiliaryLabels.ts`、`front/app/features/tags/composables/{useAuxiliaryLabels.ts,useTagsPage.ts}`、`front/app/features/tags/components/AuxiliaryLabelPool.vue`、`front/app/features/tags/components/console/BoardRadarGovernance.vue` 及其测试 mock。
- 接口：**BREAKING** 删除 `GET /api/auxiliary-labels/clusters`（前端是唯一消费方，一并删）。
- 行为：打开叙事工坊/标签池不再触发分钟级 300%+ CPU 与全表 embedding 拉取；标签池界面不再有簇 chip（列表/搜索/筛选/禁用/合并照常）。
- 部署：后端重新构建并重启，前端静态产物重新铺盘；无需迁移、无需清理数据。
