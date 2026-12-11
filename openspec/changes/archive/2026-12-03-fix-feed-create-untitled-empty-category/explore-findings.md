
## 设置页左栏空分类不可见的派生链路
<!-- goal: G1 -->

## 分类可见性链路（Bug 1 根因）

**唯一真理源**：`front/app/stores/api.ts:35` `categories = ref<Category[]>([])`（`useApiStore`）。`front/app/stores/feeds.ts:19-21` 是 `computed(() => apiStore.categories)` 纯透传，没有第二份。加载点：`front/app/app.vue:46` `apiStore.initialize()`（`stores/api.ts:272-277` 并行 fetchCategories + fetchFeeds），冷启动直接进设置页时 categories **不为空**——设置页 `onMounted` 不拉 categories 不是 bug。

**左栏为什么看不到空分类**：
- `front/app/composables/useGlobalSettings.ts:24-32` `feedsByCategory`：遍历 `apiStore.feeds`，用 `feedsStore.categories.find(c => c.id === feed.category)?.name || '未分类'` 做 key → **只按 feeds 建 key，空分类无 key**。
- `front/app/features/settings/components/FeedMasterList.vue:47-66` `filteredByCategory`：遍历 `feedsByCategory` entries，`:63` `if (filtered.length > 0) result[cat] = filtered` **二次丢空组**；`:173-176` `totalFeeds === 0` 时显示「还没有订阅源」整体空态；模板 `:178` 只遍历 `filteredByCategory`。
- `SettingsSectionFeeds.vue:11-18` 从 `useGlobalSettings()` 解构 `categories`（纯透传全量，用于详情下拉 `FeedDetailEditor.vue:207`）与 `feedsByCategory`；`reloadFeeds()` `:111-113` 只 `apiStore.fetchFeeds`。
- 首页侧边栏 `front/app/features/shell/components/AppSidebarView.vue:229-230`（宽屏）/`:306`（折叠态）直接 `v-for="category in feedsStore.categories"` → **空分类照渲**。设置页没有侧边栏（`pages/settings.vue` → `SettingsWorkspace.vue:41`）。

**入口**：工具栏「添加分类」`SettingsSectionFeeds.vue:126` → `AddCategoryDialog`（`front/app/components/dialog/AddCategoryDialog.vue:44-64`，`apiStore.createCategory` 成功后 `emit('added')` + `emit('close')`）→ 父 `@added="reloadFeeds"`。`apiStore.createCategory` 内部成功后会 `await fetchCategories()`（`stores/api.ts:72`），所以 store 已更新，只是左栏派生视图不显示。
另一条路：详情面板「＋新建分类…」`FeedDetailEditor.vue:63-69` → `SettingsSectionFeeds.vue:77-80 onCreateCategory` → `useGlobalSettings.ts:95-110 createCategoryAndAssign`（建分类后立刻把当前 feed 的 category_id 指过去），这条路因为 feed 挂上了所以可见。

**折叠状态**：`collapsedCategories` 来自 `useGlobalSettings`，spec `openspec/specs/feed-settings-ui/spec.md:29-42` 折叠语义；`:166`「空分类不显示」那句原本只针对「只看低命中」筛选空结果场景。

**修复落点**：`useGlobalSettings.ts:24-32` 先按 `feedsStore.categories` 顺序建键（空数组）再塞 feeds；`FeedMasterList.vue:63` 筛选关闭时不丢空组（筛选开启时保留丢空组）；`:173` 整体空态条件改为 feeds 与 categories 都为空。

**引用**：front/app/composables/useGlobalSettings.ts:feedsByCategory、front/app/features/settings/components/FeedMasterList.vue:filteredByCategory、front/app/stores/api.ts:categories、front/app/stores/feeds.ts:categories、front/app/features/settings/components/SettingsSectionFeeds.vue:reloadFeeds

<!-- pinned 2026-12-03T12:39:30Z -->

## 创建订阅源默认标题与首刷缺失链路
<!-- goal: G2 -->

## 创建订阅源链路（Bug 2 根因）

**前端提交**：`front/app/components/dialog/AddFeedDialog.vue:62-81` `handleAdd` 只发 `{ url, category_id }`（`:68-71`），**不传 title**（`types/feed.ts:125-131` `CreateFeedData` 支持 title/description/icon/color）。`handlePreview` `:36-63` 走 `POST /feeds/fetch`，结果只进 `preview` ref 供展示，`handleAdd` 不读它。成功后 `emit('added')` + `emit('close')`（`:76-77`）；`apiStore.createFeed` 成功后自己 `await fetchFeeds({per_page:10000})`（`stores/api.ts:176-178`），父组件 `@added="reloadFeeds"` 再拉一次（无害重复）。

**后端创建**：`routes.go:39` `POST /feeds` → `feed_handler.go:205 CreateFeed` → `:216 CreateFeedWithVerification` → `:249-253` 直接 201。
- `feed_create_service.go:113-133 CreateFeedWithVerification` → `:145-163 VerifySubscriptionURLWithOptions`：有界抓取 + `ParseFeedBody(res.Body)`，**只用来判断能不能解析**（`:159` `if _, err :=`），`ParsedFeed.Title/Description/Image` 全丢 → `:120` 开短事务建源。
- `:185-232 buildFeedFromOptions`：`feed.Title == ""` → `feedCreateDefaultTitle`（`:203-205`，常量 `"Untitled Feed"` `:35`）；Icon 默认 `mdi:rss` + `icon_source=fallback`（`:206-210`）；Color `#8b5cf6`；MaxArticles 100；RefreshInterval 60。只写 `LastUpdated`（`:201`），`LastRefreshAt` 保持 NULL。
- **创建流程没有任何首刷**（同步异步都没有），没有开关。

**OPML 对照**：`opml.go:150-156` 取不到标题才写 Untitled；`:46-57 refreshImportedFeed`（置 refreshing + last_refresh_at，同步 `feedService.RefreshFeed`）；导入结束 `:198-204` 对每个新 feed `go func(){ refreshImportedFeed(feedID) }()`，响应 `:216` `"async_update": true`。

**写回真标题的路径**：`feed_service.go:38 RefreshFeed` → `:62 feed.Title = parsed.Title`（`:63` Description、`:64-67` LastUpdated/LastRefreshAt/RefreshStatus、`:67-70` 图标走 `resolveFeedIcon`）。调用方：`feed_handler.go:464-470 refreshFeedWorker`（手动刷新，`:430-462` `RefreshFeed` handler 是 `go func` + `202 Accepted`）、`:565`（refresh-all）、`admin/scheduler/job_auto_refresh.go:159`（定时）、`opml.go:56`。

**兜底自愈**：`internal/app/runtime.go:237-247` `auto_refresh` 无条件注册、Interval 60s；`platform/scheduler/base.go:140-143` 首次执行在 Interval 后；`job_auto_refresh.go:50` 查 `refresh_interval > 0`，`needsRefresh` `:98-105` `LastRefreshAt == nil` → due。冷启动不影响调度器。即新建 feed 最迟 ~60s 被后台刷回真名，但 UI 不知道。

**修复落点**：`VerifySubscriptionURLWithOptions` 返回 `*ParsedFeed`（或 title/description）给 `CreateFeedWithVerification`，在 options 未显式给 title/description 时回填；`feed_handler.go CreateFeed` 落库成功后 `go refreshFeedWorker(feedID)`（与 OPML 对齐），响应不变。API 文档 `docs/reference/api/feeds.md:63-83` `title` 默认值说明需同步。

**引用**：backend-go/internal/reader/service/feed_create_service.go:CreateFeedWithVerification、backend-go/internal/reader/service/feed_create_service.go:VerifySubscriptionURLWithOptions、backend-go/internal/reader/service/feed_create_service.go:buildFeedFromOptions、backend-go/internal/reader/handler/feed_handler.go:CreateFeed、backend-go/internal/reader/handler/feed_handler.go:refreshFeedWorker、backend-go/internal/reader/handler/opml.go:refreshImportedFeed、backend-go/internal/reader/service/feed_service.go:RefreshFeed

<!-- pinned 2026-12-03T12:39:30Z -->

## 设置页不消费刷新完成事件（范围外事实）
<!-- goal: none -->

## 设置页刷新同步现状（本次 N1 不做，防实现时顺手扩大范围）

- `front/app/utils/eventTypes.ts:12` `auto_refresh_complete` 常量全仓无消费方。
- `useGlobalAutoRefresh` 只在 `FeedLayoutShell` 内初始化（`pages/index.vue:6` → `FeedLayoutShell.vue` ~:184）；设置页既不轮询也不监听刷新事件。
- `front/app/features/feeds/composables/useRefreshPolling.ts`（`startPolling` `:12` / `stopPolling` `:54`）目前只被 `AppSidebarView.vue:3` 使用，设置页未接。
- 已知竞态（本次不修）：`useGlobalSettings.ts:86-93 refreshFeed` 在 `apiStore.refreshFeed`（后端 `202` + go）返回后**立刻** `fetchFeeds`，此时后台刷新多半未完成。
- 结论：首刷完成后设置页左栏的文章数/图标不会自动更新，要重进页面或手动刷新；intent N1 已明确排除。

**引用**：front/app/utils/eventTypes.ts:auto_refresh_complete、front/app/features/feeds/composables/useRefreshPolling.ts、front/app/composables/useGlobalSettings.ts:refreshFeed

<!-- pinned 2026-12-03T12:39:30Z -->

## safefetch 建源校验：忽略代理 + 逐 IP 顺序拨号 → 本机 github.com/双栈源建不出来
<!-- goal: none -->

真机走查 fix-feed-create-untitled-empty-category（tasks 6.7）时发现：`POST /api/feeds` 建源校验走 `internal/platform/safefetch`（backend-go/internal/platform/safefetch/safefetch.go），有两个与代理网络/双栈相关的既有行为，导致 github.com 这类源在本机（代理-only，IPv6 有地址但不通）永远建不出来：
① safefetch 按设计 `Transport.Proxy = nil` 忽略环境代理（防代理绕过 SSRF 私网检查，D7 of improve-discovery-recommendations），本机直连 github.com 不通 → `feed verification failed: safefetch: request timed out (after 10s)` → handler 返回 400（feed_handler.go CreateFeed：ErrFeedVerification/ErrInvalidFeedURL → 400）。而「预览订阅源」走 `POST /api/feeds/fetch` → FeedService.FetchFeedPreview（代理感知的 httpclient）能成功 → UX 不一致：预览成功、添加失败。
② `dialValidated` 对 LookupIPAddr 返回的所有 IP 逐个**顺序**拨号，`net.Dialer{Timeout: cfg.Timeout}` 与整体 10s 超时相同，没有 Happy Eyeballs；双栈域名（如 Cloudflare 的 gh-proxy.com，3×AAAA + 8×A）在本机解析 IPv6 优先（有全局 IPv6 地址 240e:…，RFC 6724），IPv6 不通 → 10s 预算全耗在第一个 IPv6 地址，IPv4 永远轮不到。curl --noproxy 用 Happy Eyeballs 1.4s 就通。
③ UI 建源 POST 体只有 `{url, category_id}`（AddFeedDialog 不发 flags），后端 FeedCreateOptions 零值 → 新源 tagging/firecrawl/article_summary 全 false（与库内旧源全 true 不同）。
既有 console error：AddFeedDialog.vue 分类项 `{ label:'未分类', value:'' }` 触发 reka-ui 「A <SelectItem /> must have a value prop that is not an empty string」×3，该文件本 change 未改动。
走查结果与证据：openspec/changes/fix-feed-create-untitled-empty-category/ui-verification/report.md（A-1 pass；A-2~A-4 未覆盖·环境阻断；A-4 轮询用既有源被动观察 2.7s 收敛）。

**引用**：backend-go/internal/platform/safefetch/safefetch.go:dialValidated、backend-go/internal/reader/handler/feed_handler.go:CreateFeed、backend-go/internal/reader/service/feed_create_service.go:VerifySubscriptionURLWithOptions、front/app/components/dialog/AddFeedDialog.vue:categoryItems

<!-- pinned 2026-12-03T14:23:13Z -->
