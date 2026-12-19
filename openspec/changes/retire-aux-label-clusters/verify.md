# verify · retire-aux-label-clusters

## 删除清单

- 后端 `backend-go/internal/tagmanagement/handler/board_crud_handler.go`：
  - 路由 `auxiliary.GET("/clusters", handler.clusterAuxiliaryLabels)`
  - 函数 `clusterAuxiliaryLabels`、`normalizeAuxEmbeddings`、`clusterAuxLabels`
  - 类型/缓存 `auxiliaryLabelClusterDTO`、`labelClusterDTO`、`auxClusterEmbeddingRow`、`auxClusterCacheMu`、`auxClusterCache`、`auxClusterComputeMu`、`auxClusterCacheTTL`、`auxClusterCacheData`、`auxClusterDistance`
  - 不再使用的 import `runtime` / `sort` / `sync` / `time`
- 后端 `backend-go/internal/tagmanagement/description_repair_wiring_test.go`：`/api/auxiliary-labels/clusters` 断言改为期望 404（下线条约）。
- 前端 `front/app/api/auxiliaryLabels.ts`：`getClusters`、`AuxiliaryLabelClusterItem`、`AuxiliaryLabelCluster`、`AuxiliaryLabelClustersResponse`。
- 前端 `front/app/features/tags/composables/useAuxiliaryLabels.ts`：`auxClusters`、`auxUnclusteredCount`、`loadClusters`。
- 前端 `front/app/features/tags/composables/useTagsPage.ts`：`onMounted` 的 `loadClusters()` 调用及 return 导出项。
- 前端 `front/app/features/tags/components/console/BoardRadarGovernance.vue`：聚类解构、`openAdvanced` 内 `loadClusters()`、`AuxiliaryLabelPool` 的聚类 props/事件。
- 前端 `front/app/features/tags/components/AuxiliaryLabelPool.vue`：clusters props、簇 chip 行、簇视图分支、相关样式（列表/搜索/筛选/禁用/合并保留）。
- 前端 `front/app/features/tags/components/console/BoardRadarView.test.ts`：mock 去掉 `auxClusters`/`loadClusters`。
- 文档：`docs/reference/api/semantic-boards.md`（端点表行 + 「GET /auxiliary-labels/clusters」章节）、`docs/reference/flow/semantic-board.md`（端点表行）、`docs/reference/flow/home-pipeline.md`（贵端点清单注明已下线）。

## 命令与结果

- `cd backend-go && go build ./...` → 通过
- `cd backend-go && go vet ./internal/tagmanagement/...` → 通过
- `cd backend-go && golangci-lint run ./internal/tagmanagement/...` → `0 issues.`
- `cd backend-go && GOMAXPROCS=2 go test -count=1 -p 2 -run TestDescriptionRepairWiringKeepsExistingAuxRoutes ./internal/tagmanagement/` → ok 27.9s（clusters 期望 404）
- `cd backend-go && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/tagmanagement/...` → 全部 ok
- `cd front && NODE_OPTIONS=--max-old-space-size=3072 pnpm exec nuxi typecheck` → 无类型错误（默认堆在树莓派上会 OOM，OOM 时退出码仍为 0，以日志为准；2048 日志干净）
- `cd front && pnpm test:unit app/features/tags/components/console/BoardRadarView.test.ts app/features/tags/components/console/BoardConsoleShell.test.ts app/features/tags/components/console/BoardConsoleShellRailViewSwitch.test.ts --maxWorkers=2` → 3 files / 115 tests passed
- `cd front && pnpm lint` → 0 errors（5 个既有 warning 在无关文件）
- `bash scripts/harness/doc-impact.sh verify openspec/changes/retire-aux-label-clusters` → 通过（声明: flow api，文件:3）
- `bash scripts/harness/check-standards.sh` → 唯一 FAIL 为无关 change `establish-performance-baseline`（既有）

## 未完成 / 待主线程

- 5.2 部署验证：本工作树同时带有其它 active change 的未提交改动（如 `rework-home-transport-and-board-bays`、`poll_handler.go`），本次未自动重启后端/铺前端静态产物；需用户确认时机，或先只提交本 change 文件后再部署。
- 部署后验收：`curl -s --noproxy '*' -o /dev/null -w '%{http_code}' http://localhost:5100/api/auxiliary-labels/clusters` 期望 404；打开 `/tags` 与标签池弹窗确认 Network 无 clusters 请求、其它治理功能正常、`top` 无 300%+ 鼓包。

## git diff --stat（本 change 文件）

见提交前 `git diff --stat -- <11 files>`：11 files changed, 10 insertions(+), 546 deletions(-)。
