## D1 只删聚类，不动辅助标签数据管道

辅助标签本身是板块匹配（`semantic_board_matching.go` 的 direct-hit 门槛、board_composition）、组合标签（compose）与升级建议的原料，不能动。本次只下线 `GET /api/auxiliary-labels/clusters` 这一条「人工治理用的聚类视图」以及前端对应的簇 chip / 簇视图 / 自动调用。

## D2 后端删除范围（`internal/tagmanagement/handler/board_crud_handler.go`）

- 路由：`auxiliary.GET("/clusters", handler.clusterAuxiliaryLabels)` 一行删除。
- 函数：`clusterAuxiliaryLabels`、`normalizeAuxEmbeddings`、`clusterAuxLabels` 整段删除。
- 类型/缓存：`auxiliaryLabelClusterDTO`、`labelClusterDTO`、`auxClusterEmbeddingRow`、`auxClusterCacheMu`/`auxClusterCache`/`auxClusterComputeMu`/`auxClusterCacheTTL`/`auxClusterCacheData`、`auxClusterDistance` 删除。
- 清理因删除而不再使用的 import（`math`/`runtime`/`sort`/`sync`/`time` 等，以 `go build`/`go vet` 为准）。
- 测试：`internal/tagmanagement/description_repair_wiring_test.go` 里对 `/api/auxiliary-labels/clusters` 的路由注册断言删除（或换成其它仍存在的 aux 路由断言，保持 wiring 覆盖）。
- 保留：`listAuxiliaryLabels`、`disableAuxiliaryLabel`、`gcAuxiliaryLabels`、`mergeAuxiliaryAlias`、`suggestAuxiliaries`、`backfillAuxiliaryLabelEmbeddings` 等全部治理端点。

## D3 前端删除范围

- `front/app/api/auxiliaryLabels.ts`：删除 `getClusters`、`AuxiliaryLabelClusterItem`、`AuxiliaryLabelCluster`、`AuxiliaryLabelClustersResponse`；保留其它方法。
- `front/app/features/tags/composables/useAuxiliaryLabels.ts`：删除 `auxClusters`、`auxUnclusteredCount`、`loadClusters`。
- `front/app/features/tags/composables/useTagsPage.ts`：`onMounted` 去掉 `void auxLabels.loadClusters()`；return 去掉 `auxClusters`/`auxUnclusteredCount`/`loadClusters`。
- `front/app/features/tags/components/console/BoardRadarGovernance.vue`：去聚类解构与 `openAdvanced` 里的 `void loadClusters()`；`<AuxiliaryLabelPool>` 不再传 `:clusters`/`:unclustered-count`/`@select-cluster`。
- `front/app/features/tags/components/AuxiliaryLabelPool.vue`：删除 clusters/unclusteredCount props、`selectCluster` emit、簇 chip 区（`alp-clusters`）、簇视图分支（`activeClusterIndex >= 0` 的列表与分页）及对应样式；列表统一展示 `props.labels`（服务端分页），搜索/状态筛选/禁用/合并保持不变。
- 测试：更新 `BoardRadarView.test.ts`、`boardConsoleShellTestHarness.ts` 的 mock（去掉 `auxClusters`/`loadClusters`），确认无其它测试依赖 `getClusters`/簇 chip。

## D4 决策记录

- 为什么删而不是优化：该聚类只服务于人工按簇合并，而标签池 25.6k active / 263k disabled 说明人工治理没在用；`home-pipeline-data` 规格早已把它列为「绝对不碰」的贵端点。删掉后打开 `/tags` 即不再触发；若未来真需要簇能力，再按异步任务/近似算法重做。
- 存量为后续治理留白：disabled 标签清理不在本次范围，需要时另开 change。

## D5 验证与回退

- 后端：`cd backend-go && go build ./... && go vet ./internal/tagmanagement/...`，`golangci-lint run ./internal/tagmanagement/...`，影响包测试 `go test ./internal/tagmanagement/...`（按 change-scope 判定）。
- 前端：`cd front && pnpm exec eslint <改动文件> && pnpm test:unit <受影响测试> --maxWorkers=2 && pnpm exec nuxi typecheck`（load < 2.5 时）。
- 运行时验证（部署后）：打开 `/tags` 与标签池弹窗，Network 面板不再出现 `/api/auxiliary-labels/clusters`；`curl -s -o /dev/null -w '%{http_code}' http://localhost:5100/api/auxiliary-labels/clusters` 返回 404；`top` 不再出现后端 300%+ 鼓包。
- 回退：revert 提交并重启后端 + 重新铺前端静态产物即可（无数据迁移）。
