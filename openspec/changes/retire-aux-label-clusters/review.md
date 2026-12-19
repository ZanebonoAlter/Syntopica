# review · retire-aux-label-clusters（code-review，2026-12-18）

审查范围：brief 列出的 11 个文件（后端 2 / 前端 6 / 文档 3），对照 `proposal.md`「What Changes」、`design.md` D1–D5、`specs/auxiliary-label/spec.md` 三个 Scenario、`specs/home-pipeline-data/spec.md`、`ui-design.md` 复用契约，以及 semantic-board 红线 1–8。

**结论：无 High / Medium。实现与制品一致，删得干净、没伤到数据管道和其它治理入口。** 下面 3 条 Low 都不挡归档，可随手修也可留到下次顺手。

### R-1 2026-12-18【Low】`homeMap.ts` 注释仍把已下线端点列为现存贵端点
- **状态**：待处理
- **位置**：`front/app/api/homeMap.ts:65`
- **问题**：文件头注释「贵端点（`thread-relations` / … / `auxiliary-labels/clusters`）这里**没有封装**」——读起来像该端点还存在、只是没封装。本 change 下线后这句话过时，属 G3「文档一起清掉，不留死代码」的漏网（该文件不在 brief 清单里，但它是全前端唯一还把这端点当「活的」来写的地方）。
- **证据**：`git grep -n "auxiliary-labels/clusters" -- front` 只剩这一处代码注释（其余是 `.nuxt` 构建产物与 harness spill 日志）。
- **建议**：把 `auxiliary-labels/clusters` 从括号里删掉，或改成「`auxiliary-labels/clusters` 已随 retire-aux-label-clusters 下线」。一行注释改动，不影响行为。

### R-2 2026-12-18【Low】「进 /tags 不发 clusters 请求」「标签池其它治理照常」两个 Scenario 没有自动化守卫
- **状态**：待处理
- **位置**：`front/app/features/tags/composables/useTagsPage.ts:190-193`（`onMounted`）、`front/app/features/tags/components/console/BoardRadarView.test.ts:139`
- **问题**：spec 的 Scenario 2（进入 `/tags` 不发 `/auxiliary-labels/clusters`）和 Scenario 3（列表/搜索/分页/禁用/合并不变）目前只能靠手工验收。`BoardRadarView.test.ts` 把 `AuxiliaryLabelPool` 整个 stub 掉（`AuxiliaryLabelPool: true`），`useTagsPage` / `useAuxiliaryLabels` 也没有测试文件——也就是说没有任何测试渲染过改造后的标签池、也没有测试盯着 `/tags` 挂载时发了哪些 URL。后端那一侧有 404 wiring 断言兜底（端点本身回不来了），但前端若日后有人把调用接回去，只会在每次进页静默打一个 404，没人会发现。
- **证据**：`ls front/app/features/tags/composables/*.test.ts` 无 `useTagsPage` / `useAuxiliaryLabels` 测试；`git grep -n "AuxiliaryLabelPool" -- 'front/app/**/*.test.ts'` 只有 `BoardRadarView.test.ts:139` 的 stub；首页同类守卫已有现成写法 `front/app/features/home/composables/useHomeMapData.test.ts:137`（断言 URL 列表不含 `clusters`）。
- **建议**：按「真实 Bug 回归」口径补一条小测试即可（这次事故是 300% CPU 的真 Bug，符合永久测试准入）：挂载 `useTagsPage()` 后断言没有 URL 命中 `/auxiliary-labels/clusters`，写法照抄 `useHomeMapData.test.ts:137`。不要求给标签池补整套交互测试——那条分支本次是纯删除、代码未动（见下方通过项），手工验收足够。

### R-3 2026-12-18【Low】`verify.md` 的 typecheck 证据写「exit 0」，在树莓派上不足为凭
- **状态**：待处理
- **位置**：`openspec/changes/retire-aux-label-clusters/verify.md`「命令与结果」节第 7 条
- **问题**：`pnpm exec nuxi typecheck` 记的是「exit 0」。但 `docs/reference/standard/frontend/testing.md:115` 明确写过：树莓派 8G 上 vue-tsc 阶段 OOM 时外层 `pnpm exec` **照样返回 0**，要以日志里有没有 `error TS` / `FATAL` 为准。审查时复跑印证了这一点：默认堆跑就是「exit 0 + 日志 FATAL OOM」。结论本身没问题（加堆后确实干净），只是证据形式以后别照抄。
- **证据**：审查复跑① `pnpm exec nuxi typecheck` → exit 0，但日志第 8 行 `FATAL ERROR: Ineffective mark-compacts near heap limit`；复跑② `NODE_OPTIONS="--max-old-space-size=3584" pnpm exec nuxi typecheck` → 日志 4 行、无 `error TS` / `FATAL`。
- **建议**：verify.md 该条改成带堆参数的命令 + 「日志无 error TS / FATAL」。归档门禁跑 typecheck 时同样用带堆参数的写法。

---

## 通过项（实测，非只读代码）

**后端**
- 删净：`clusterAuxiliaryLabels` / `normalizeAuxEmbeddings` / `clusterAuxLabels` / `auxCluster*` / `labelClusterDTO` / `auxiliaryLabelClusterDTO` 在 `backend-go` 下 grep 零命中；`"/clusters"` 路由注册零命中（只剩测试里那条 404 断言）。import 清掉 `runtime` / `sort` / `sync` / `time`，保留的 `math` 仍被其它函数使用。
- 没误删：`board_crud_handler.go:173-180` 仍注册 list / merge-alias / backfill-embeddings / gc / `:id/disable`；`/semantic-boards/suggest-auxiliaries` 未动。
- 不留死代码：`service.ParsePgVector` 还有调用方 `handler/board_match_handler.go:424`；升级建议管线自带的聚类 `service/board/semantic_board_upgrade.go:547 ClusterCandidates` 与本次删的 handler 聚类是两套代码，未受影响（spec 里「升级建议前置聚类不受影响」这句属实）。
- 红线 1–8 所在的 `service/auxlabel` 包本次未触及；串行跑 `go test -p 1 ./internal/tagmanagement/service/auxlabel ./internal/tagmanagement/service/auxrepair` 全绿（56.9s / 57.9s）。
- 生产 404 是真 404：`internal/app/static.go:92-97` 对 `/api/` 前缀未命中路由直接交给 NoRoute、不做 SPA 兜底，不会出现「假 200 返回 index.html」。
- 命令：`go build ./...` 通过；`go vet ./internal/tagmanagement/...` 通过；`golangci-lint run ./internal/tagmanagement/...` → 0 issues；`TestDescriptionRepairWiringKeepsExistingAuxRoutes`（断言 `/api/auxiliary-labels/clusters` → 404）PASS。

**前端**
- 残留零：`getClusters` / `auxClusters` / `auxUnclusteredCount` / `loadClusters` / `selectCluster` / `AuxiliaryLabelCluster*` / `alp-cluster*` / `activeClusterIndex` 在 `front` 下 grep 零命中（剩下的「簇」字样都是日报事件聚簇，不相干）。
- `AuxiliaryLabelPool.vue` 模板三分支 loading → empty → list（含服务端分页 + 合并提示）完好；保留的样式类（`alp-page-nav--bottom` / `alp-merge-hint` / `alp-row-self` / `alp-row--merge-target`）在 list 分支都仍在用，没有留下孤儿 CSS；`<AuxiliaryLabelPool>` 唯一调用方 `BoardRadarGovernance.vue:142` 已同步去掉聚类 props/事件。
- `useTagsPage.onMounted` 仍拉 boards + 分页标签列表；`handleDisableAuxLabel` / `handleMergeAuxLabel` 原样返回。
- 命令：eslint 改动 .ts 文件 0 errors（`.vue` 被 eslint 配置忽略，属既有配置，非本次问题）；`pnpm test:unit BoardRadarView --maxWorkers=2` → 38/38 通过；typecheck（堆 3584）日志无 `error TS`。

**文档与制品**
- `docs/reference/api/semantic-boards.md`（表行 + 端点章节）、`flow/semantic-board.md`（表行）、`flow/home-pipeline.md`（贵端点清单）三处改动与代码事实一致；`semantic-board.md:222` 的「聚类 → co-tag 事件」指升级建议管线（仍在），不是被删的端点，无需改。
- `specs/home-pipeline-data/spec.md` 是对主 spec「一次性只读拉取与贵端点预算」的整段替换，标题与主 spec 第 32 行一致、正文只动了 clusters 相关两句，归档 sync 不会丢内容。

## 观察 / 移交（不计问题）

1. **线上仍是旧版，G1 部署前不生效**：在跑的后端 PID 33020 启动于 20:07，`board_crud_handler.go` 改于 23:01；已铺盘的 `backend-go/frontend/_nuxt/DiuYkhPx.js`（20:17）里仍含 `/auxiliary-labels/clusters` 调用。D5 的运行时验证（curl 404 / Network 无请求 / `top` 无鼓包）本审查**未实测**——故意没打线上 `/clusters`，旧二进制会把 O(N²) 聚类真跑起来。部署时 `bash scripts/dev/deploy-frontend.sh`（构建 → 铺盘 → 重启后端）一步到位，不存在「新前端打旧后端」的窗口；部署后按 `verify.md`「待主线程」节的命令验。
2. **`backend-go/server-e2e.out.log:173` 是被 git 跟踪的旧日志**，仍写着 `GET /api/auxiliary-labels/clusters --> ...clusterAuxiliaryLabels`。既有垃圾文件、不属本 change，建议另行 untrack，免得以后 grep 误判「还有残留」。
3. **主 spec `openspec/specs/home-pipeline-data/spec.md:36,67` 仍列该端点**：delta 已写好，归档 `openspec archive` sync 后自动覆盖，归档前不用手改。
4. **树莓派上 `go test ./internal/tagmanagement/...` 默认并行会抢 Docker**：5 个包各起一个 testcontainers Postgres，`auxlabel` / `auxrepair` 报 `container create: context deadline exceeded`（各 58 条）。`-p 1` 串行复跑全绿，与本次改动无关。归档门禁跑这一片时建议带 `-p 1`（或照 tasks.md 的 `-p 2` + `GOMAXPROCS=2`）。
5. **`TestDescriptionRepairWiringKeepsExistingAuxRoutes`（`description_repair_wiring_test.go:357`）** 现在既断言保留路由 200、也断言下线路由 404，函数名只说了前一半；旁边注释写清了，不改也行。
6. UI 类移交 `ui-review`：无。本次 `.vue` 改动是纯删除分支，模板结构已核对；双视口表现沿用既有契约，按 `ui-design.md` 验收节手工看一眼即可。

## 临时产物

审查用临时目录 `/tmp/syntopica-retire-aux-label-clusters-review.AAkNxM`（diff 切片与命令日志），审查结束已删除。
