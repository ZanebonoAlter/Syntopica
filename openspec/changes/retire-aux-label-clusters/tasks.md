## 1. 后端删除聚类端点 → G1 G3

- [x] 1.1 删除 `backend-go/internal/tagmanagement/handler/board_crud_handler.go` 中 `GET /api/auxiliary-labels/clusters` 路由注册、`clusterAuxiliaryLabels` / `normalizeAuxEmbeddings` / `clusterAuxLabels`、`auxiliaryLabelClusterDTO` / `labelClusterDTO` / `auxClusterEmbeddingRow` 与 `auxCluster*` 缓存变量/常量；清理不再使用的 import。验证：`cd backend-go && go build ./... && go vet ./internal/tagmanagement/...`。
- [x] 1.2 更新 `backend-go/internal/tagmanagement/description_repair_wiring_test.go` 中对 `/api/auxiliary-labels/clusters` 的注册断言（删除或替换为仍存在的 aux 路由），保证 wiring 测试仍覆盖。验证：`cd backend-go && GOMAXPROCS=2 go test -count=1 -p 2 ./internal/tagmanagement/...`。

## 2. 前端删除聚类 UI 与自动调用 → G1 G2

- [x] 2.1 `front/app/api/auxiliaryLabels.ts` 删除 `getClusters` 与 `AuxiliaryLabelCluster*` 类型；`useAuxiliaryLabels.ts` 删除 `auxClusters` / `auxUnclusteredCount` / `loadClusters`；`useTagsPage.ts` 的 `onMounted` 去掉 `loadClusters()` 调用及 return 项。验证：`cd front && pnpm exec eslint app/api/auxiliaryLabels.ts app/features/tags/composables/useAuxiliaryLabels.ts app/features/tags/composables/useTagsPage.ts`。
- [x] 2.2 `BoardRadarGovernance.vue` 去掉聚类接线；`AuxiliaryLabelPool.vue` 删除 clusters props、簇 chip、簇视图分支与相关样式，统一展示 `props.labels`；同步更新 `BoardRadarView.test.ts` 与 `boardConsoleShellTestHarness.ts` 的 mock。验证：`cd front && pnpm exec eslint app/features/tags/components/AuxiliaryLabelPool.vue app/features/tags/components/console/BoardRadarGovernance.vue app/features/tags/components/console/BoardRadarView.test.ts app/features/tags/components/console/boardConsoleShellTestHarness.ts`。

## 3. 测试 → G1 G2

- [x] 3.1 确认没有测试再引用 `getClusters` / `auxClusters` / `unclustered_count` / `/auxiliary-labels/clusters`（前端 grep 零命中；后端仅剩路由不存在即可）；按 `bash scripts/harness/change-scope.sh` 判定跑受影响包测试：`cd backend-go && GOMAXPROCS=2 go test -count=1 -p 2 ./internal/tagmanagement/...` 与 `cd front && pnpm test:unit app/features/tags/components/console/BoardRadarView.test.ts app/features/tags/components/console/boardHealth --maxWorkers=2`（以实际受影响文件为准）。

## 4. 文档 → G3

<!-- doc-impact: flow api -->
- [x] 4.1 跑 `bash scripts/harness/doc-impact.sh suggest --change retire-aux-label-clusters` 后更新：`docs/reference/api/semantic-boards.md`（删除 `GET /auxiliary-labels/clusters` 章节）、`docs/reference/flow/semantic-board.md`（端点表删该行）、`docs/reference/flow/home-pipeline.md`（贵端点清单去掉该端点），其它提到该端点的段落 grep 核对。

## 5. 验证 → G1 G2 G3

- [x] 5.1 跑 `bash scripts/harness/doc-impact.sh verify --change retire-aux-label-clusters` 与 `bash scripts/harness/check-standards.sh`；验证记录写 verify.md（构建/vet/lint/测试输出、删除清单、文档改动、`git diff --stat`）。
- [ ] 5.2 部署验证（主线程）：重启后端 + 重新铺前端静态产物后，`curl -s --noproxy '*' -o /dev/null -w '%{http_code}' http://localhost:5100/api/auxiliary-labels/clusters` 期望 404；打开 `/tags` 与标签池弹窗确认 Network 无 clusters 请求、标签列表/搜索/禁用/合并/组合标签 tab 正常、`top` 下后端不再出现 300%+ 鼓包。
