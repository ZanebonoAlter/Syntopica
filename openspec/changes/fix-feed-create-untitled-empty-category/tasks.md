## 1. 设置页左栏空分类可见 → G1

- [x] 1.1 改 `front/app/composables/useGlobalSettings.ts` 的 `feedsByCategory`：先按 `feedsStore.categories` 顺序为每个分类建空数组键，再把 `apiStore.feeds` 按 `category` id 查表归组，无分类 feed 落「未分类」（按需创建、排最后）—— 验证：`pnpm test:unit composables/useGlobalSettings.test.ts --maxWorkers=2` 新增用例「空分类产出空数组键、顺序跟 categories」通过
- [x] 1.2 改 `front/app/features/settings/components/FeedMasterList.vue`：`filteredByCategory` 仅在「只看低命中」或搜索激活且筛后为空时跳过分类；整体空态条件改为「无订阅源且无分类」；组内为空时渲染占位行「该分类下还没有订阅源」（复用既有分组头/计数/折叠，不新增组件）—— 验证：`pnpm test:unit features/settings/components/FeedMasterList.test.ts --maxWorkers=2` 新增用例通过且 B6-12/B6-13 既有断言保持绿
- [x] 1.3 核对 `front/app/features/settings/components/SettingsSectionFeeds.vue` 与 `SettingsSectionFeeds.test.ts`：入口结构不变，深链/选中逻辑不受影响 —— 验证：`pnpm test:unit features/settings/components/SettingsSectionFeeds.test.ts --maxWorkers=2` 通过
- [x] 1.4 （review R-2 / design D7）`SettingsSectionFeeds.vue` 加有界轮询：挂载拉取、`@added`、详情面板手动刷新之后，若列表有 `refreshStatus === 'refreshing'` 的源，按 `REFRESH_POLLING_INTERVAL` 重取 feeds，无 refreshing 或到 `MAX_POLLING_TIME` 停止；同一时刻只跑一个；卸载清理。不改 `useGlobalSettings.refreshFeed` —— 验证：`SettingsSectionFeeds.test.ts` 追加「含 refreshing 时按 fake timers 重取直到停止 / 超时停止 / 卸载清理」通过

## 2. 后端创建订阅源回填探测元数据并首刷 → G2 G3

- [x] 2.1 改 `backend-go/internal/reader/service/feed_create_service.go`：`VerifySubscriptionURLWithOptions` 返回 `*ParsedFeed`（含 title/description），`CreateFeedWithVerification` 在 options 未显式给 title/description 时回填，仍为空才由 `buildFeedFromOptions` 落默认值；其余调用方签名同步、行为不变 —— 验证：`cd backend-go && go test ./internal/reader/service` 通过，新增用例覆盖「探测标题回填 / 显式 title 优先 / 标题为空落 Untitled Feed」
- [x] 2.2 改 `backend-go/internal/reader/handler/feed_handler.go` 的 `CreateFeed`：落库成功后 `markFeedRefreshing` + `go refreshFeedWorker(feed.ID)`；`409`/验证失败路径不触发；响应结构与状态码不变 —— 验证：`cd backend-go && go test ./internal/reader/handler` 通过，`feed_create_handler_test.go` 新增用例断言「创建成功触发一次 refresh、URL 重复不触发、验证失败不触发、响应仍为 201」
- [x] 2.3 复核 `backend-go/internal/reader/handler/opml.go` 的 `refreshImportedFeed`：叶子等价（置 refreshing + RefreshFeed）已抽成 `markFeedRefreshing` / `refreshFeedWorker` 共用；编排不等价（OPML 单 goroutine 串行 vs 创建单 feed 独立 goroutine），差异说明已补进 design.md D4 —— 验证：`cd backend-go && go test ./internal/reader/handler -run OPML` 通过
- [x] 2.4 （review R-3）`CreateFeedWithVerification` 回填 title 时按 `feeds.title` 列宽 200 字符 rune 安全截断（`description` 是 text 列不截断）—— 验证：`feed_create_service_test.go` 追加「超长标题（含多字节字符）截断到 200 字符、不切半个字、建源成功」通过

## 3. Review → G1 G2 G3

- [x] 3.1 派 change-review 子线程聚焦 review（制品 + diff；重点：空分组在筛选/深链/折叠三条路径下的边界、`refreshFeedWorker` 并发与 goroutine 泄漏、`VerifySubscriptionURLWithOptions` 其他调用方签名同步），意见按 High/Medium/Low 处置后写入 `openspec/changes/fix-feed-create-untitled-empty-category/review.md` —— 验证：`bash scripts/harness/review-trace.sh openspec/changes/fix-feed-create-untitled-empty-category` 无阻断
- [x] 3.2 处置 review 意见：R-1 补 flow 文档 + doc-impact 声明；R-2 → 1.4；R-3 → 2.4；R-4 驳回（既有 `RefreshFeed` 覆盖行为，另开 change）并收紧 spec 措辞；R-5 勾 tasks + 建验证账 —— 验证：review.md 各条状态行为 已修复/已采纳/已驳回（R-5 已随 6.7 建账关闭）

## 4. 测试 → G1 G2 G3

- [x] 4.1 前端：`front/app/composables/useGlobalSettings.test.ts` 追加 `feedsByCategory` 空分类用例；`front/app/features/settings/components/FeedMasterList.test.ts` 追加「空分类分组头 + 计数 0 + 占位行」「无订阅源有分类不显示整体空态」「筛选开启时空分类隐藏（B6-12 保持）」—— 验证：`cd front && pnpm test:unit composables/useGlobalSettings.test.ts features/settings/components/FeedMasterList.test.ts --maxWorkers=2` 全绿
- [x] 4.2 后端：`backend-go/internal/reader/service/feed_create_service_test.go` 追加探测回填三例；`backend-go/internal/reader/handler/feed_create_handler_test.go` 追加首刷触发/409 不触发/验证失败不触发/响应不变 —— 验证：`cd backend-go && go test ./internal/reader/service ./internal/reader/handler` 通过
- [x] 4.3 review 回归用例：1.4 的轮询收敛（`SettingsSectionFeeds.test.ts`）与 2.4 的超长标题截断（`feed_create_service_test.go`）—— 验证：随 6.2 / 6.5 命令通过

## 5. 文档 → G1 G2 G3

<!-- doc-impact: flow, api -->
<!-- doc-impact-excuse: database=未改表结构/迁移，只是 handler 测试里 AutoMigrate 建临时 sqlite 库被启发式误判；content-enrichment 域=reader 路径标签命中但本 change 不触碰补全/判变/打标链路，红线落在 reading.md 约束 16 -->

- [x] 5.1 更新 `docs/reference/api/feeds.md` `POST /api/feeds`：`title` 说明改为「不传时取 feed 自身标题，取不到才 `Untitled Feed`」，`description` 同理；响应段补「创建成功后服务端异步首刷一次（图标/首批文章），首刷失败不影响创建」—— 验证：`rg -n "异步首刷" docs/reference/api/feeds.md` 命中
- [x] 5.2 （review R-1）更新 `docs/reference/flow/reading.md`：「业务约束与不变量」补约束 16（创建时回填探测标题 + 立即首刷 + 刷新中状态必须收敛），「代码入口」补订阅源创建与首刷的 file:symbol —— 验证：`rg -n "fix-feed-create-untitled-empty-category" docs/reference/flow/reading.md` 命中
- [ ] 5.3 归档时按 §12.2 同步主 spec（`openspec archive` 自动合入 `feed-settings-ui` 与新建 `feed-create-bootstrap`），并在归档目录核对 delta 已合入 —— 验证：归档后 `rg -n "订阅源主列表按全量分类建组" openspec/specs/feed-settings-ui/spec.md` 与 `ls openspec/specs/feed-create-bootstrap/spec.md` 命中

## 6. 验证 → G1 G2 G3

- [x] 6.1 `cd backend-go && golangci-lint run ./... && go vet ./...` —— 0 issues / vet 无输出（全量跑完，变更内只含 reader + discovery 两包）
- [x] 6.2 `cd backend-go && go test ./internal/reader/service ./internal/reader/handler` —— 期望：全部通过（只跑影响包，不跑全量）
- [x] 6.3 `cd backend-go && go build ./...` —— 期望：构建成功
- [x] 6.4 `cd front && pnpm lint && pnpm exec nuxi typecheck` —— 期望：0 error / 无类型错误（lint 5 条 warning 均在未触碰的既有文件）
- [x] 6.5 `cd front && pnpm test:unit composables/useGlobalSettings.test.ts features/settings/components/FeedMasterList.test.ts features/settings/components/SettingsSectionFeeds.test.ts --maxWorkers=2` —— 期望：全部通过
- [x] 6.6 `cd front && pnpm build && bash scripts/dev/deploy-frontend.sh` —— 期望：静态产物铺到 `backend-go/frontend/`、后端重启后健康检查通过（首次尝试被看门狗中止：其他会话浏览器自动化把 load1 顶到 31；负载回落后重试成功，后端 PID 258217 /health 200）
- [x] 6.7 冷启动 agent-browser 走查并建账 `openspec/changes/fix-feed-create-untitled-empty-category/ui-verification/report.md`：A-1 pass（空分类分组头 + 计数 0 + 占位行立刻可见，首页侧边栏同口径）；A-2 / A-3 未覆盖（后端建源校验 `safefetch` 不走代理且逐 IP 顺序拨号，本机直连测试源超时——环境问题非本 change；未擅自换有文章的真实源，因 UI 建源 `tagging_enabled` 默认 true 会触发 LLM 打标）；A-4 pass（被动验证：设置页轮询对既有源的「刷新中…」2.7s 自动收敛）；测试分类已删，库回到 28 源 / 5 分类 —— 期望：判定条目 ≥ 1 且如实记录
- [x] 6.8 `bash scripts/harness/check-standards.sh && bash scripts/harness/doc-impact.sh verify openspec/changes/fix-feed-create-untitled-empty-category` —— 期望：无新增失败段 / 无缺失域（check-standards 381 通过 / 0 失败 / 1 既有警告；doc-impact verify 通过；review-trace / ui-verification-trace / check-tasks-tail / openspec validate 全过）
