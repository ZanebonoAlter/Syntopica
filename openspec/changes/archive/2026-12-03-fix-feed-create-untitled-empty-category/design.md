## Context

冷启动下在设置页管理订阅源有两处「看起来没生效」（详见 `explore-findings.md`）：

- **空分类不可见**：`front/app/composables/useGlobalSettings.ts` 的 `feedsByCategory` 只按 `apiStore.feeds` 建 key，`FeedMasterList.vue` 的 `filteredByCategory` 还会把空组二次丢掉；而首页侧边栏直接遍历全量分类。分类数据本身已经正确（`apiStore.createCategory` 成功后会 `fetchCategories`），纯粹是左栏派生口径问题。
- **Untitled Feed**：`backend-go/internal/reader/service/feed_create_service.go` 的 `VerifySubscriptionURLWithOptions` 为了验证可订阅已经 `ParseFeedBody`，但只看 err、把 `ParsedFeed` 丢了；`buildFeedFromOptions` 在 title 为空时写死 `Untitled Feed`；`feed_handler.go` 的 `CreateFeed` 落库后直接 201，不首刷。OPML 导入路径（`opml.go` 的 `refreshImportedFeed`）却有首刷。后台 `auto_refresh` 最迟 60s 会自愈，但设置页不消费刷新完成事件。

## Goals / Non-Goals

**Goals**

- G1 设置页左栏按全量分类建组，空分类可见（分组头 + 计数 0 + 占位行）。
- G2 新建订阅源直接带 feed 真实标题/描述。
- G3 新建订阅源落库后立刻异步首刷（与 OPML 对齐），响应不变。

**Non-Goals**

- N1 设置页实时监听刷新完成事件（左栏文章数/图标仍需重进或手动刷新才更新）。
- N2 OPML 导入路径（已正确，不动）。
- N3 前端 `AddFeedDialog` 提交预览标题（后端回填即可）。
- N4 60 秒自动刷新定时任务本身。
- 存量「Untitled Feed」记录不回填（下一轮定时刷新自愈）。

## Decisions

### D1. 左栏建组改为「分类优先」：先按分类顺序建键，再塞订阅源

- **结论**：`feedsByCategory` 先遍历 `feedsStore.categories` 为每个分类建 `[]`，再把 `apiStore.feeds` 按 `category` id 查表归组；无分类的 feed 落「未分类」组（按需创建、排最后）。空分类天然有 key。
- **落点**：`front/app/composables/useGlobalSettings.ts:feedsByCategory`
- **取舍**：否「把 `categories` 传进 `FeedMasterList`、在组件里拼空组」——派生点从 composable 挪到组件，`collapsedCategories` 等同源消费者口径会漂；在唯一派生点改一处即可。

### D2. 空组只在「只看低命中」筛选开启时丢弃；整体空态改为「无订阅源且无分类」

- **结论**：`filteredByCategory` 仅在筛选开启且筛后为空时跳过该分类；整体空态条件改为 `allFeeds.length === 0 && Object.keys(feedsByCategory).length === 0`；「有分类无订阅源」渲染空分组；筛选无匹配仍走既有「空结果提示 + 复位」。
- **落点**：`front/app/features/settings/components/FeedMasterList.vue:filteredByCategory`
- **取舍**：否「一律不丢空组」——会打破 B6-12「只看低命中筛选下空分类隐藏」既有契约与测试；否「保留整体空态不变」——有分类却显示「还没有订阅源」正是用户误以为没建成的直接原因。

### D3. 验证函数把解析结果交还创建方，options 缺省时回填 title/description

- **结论**：`VerifySubscriptionURLWithOptions` 返回 `*ParsedFeed`（原来被 `_, _` 丢弃）；`CreateFeedWithVerification` 在 `options.Title == ""` 且 `parsed.Title != ""` 时回填，description 同理；仍为空才由 `buildFeedFromOptions` 落默认值。回填的 title 按 `feeds.title` 列宽（200 字符）rune 安全截断（review R-3；`description` 是 text 列不截断）。
- **落点**：`backend-go/internal/reader/service/feed_create_service.go:VerifySubscriptionURLWithOptions`
- **取舍**：否「在 `buildFeedFromOptions` 里再抓一次」——同一 URL 抓两次，慢站点创建耗时翻倍且多一次超时面；否「前端提交预览标题」——三个入口（设置页/首页空态/订阅发现）都要改，且订阅发现路径未必有预览。

### D4. 创建落库后复用手动刷新 worker 异步首刷，响应不变

- **结论**：`CreateFeed` handler 在 `CreateFeedWithVerification` 成功后 `go h.refreshFeedWorker(feed.ID)`；响应仍是同步 `201 + data`。首刷失败只写 `refresh_status` / `refresh_error`，不影响创建。`409`（URL 重复）与验证失败路径不触发。
- **落点**：`backend-go/internal/reader/handler/feed_handler.go:CreateFeed`
- **取舍**：否「同步首刷后再返回」——创建接口被慢站点拖到超时，OPML 已证明异步可行；否「前端创建成功后再调一次 `/refresh`」——三处前端都要改、多一次往返、还撞上 `useGlobalSettings.refreshFeed` 立刻 `fetchFeeds` 的既有竞态。
- **与 OPML 首刷的编排差异**（tasks 2.3 复核）：两路共用「置 refreshing + RefreshFeed」积木（`markFeedRefreshing` / `refreshFeedWorker`），但不合并成一个函数——OPML 导入在单 goroutine 内串行循环（批量导入不并发轰炸源站），创建后首刷则在 handler 内同步置 refreshing 后为单 feed 起独立 goroutine（照手动刷新）；OPML 对外行为不变。

### D5. 图标不在创建时回填，交给首刷的既有图标管线

- **结论**：创建时只回填标题/描述；图标仍默认 `mdi:rss` + `icon_source=fallback`，由首刷里的 `resolveFeedIcon`（含磁盘存在性校验与本地化）接管。
- **落点**：Scenario「探测标题回填」
- **取舍**：否「创建时直接用 `ParsedFeed.Image` 落 icon」——图标解析/本地化/校验是一条独立管线（heal-missing-feed-icons），在创建路径复制一遍必然漂；首刷几秒内就到，没必要抢。

### D6. API 文档同步 `POST /api/feeds` 的 `title` 默认值与首刷说明

- **结论**：`docs/reference/api/feeds.md` 的 `title` 行改为「未传时取 feed 自身标题，取不到才 `Untitled Feed`」，并补一句「创建成功后异步首刷一次」。
- **落点**：无代码落点：`docs/reference/api/feeds.md`，因为 纯文档修订，随 tasks 文档节执行。

### D7. 设置页用有界轮询让「刷新中…」收敛（review R-2）

- **结论**：`SettingsSectionFeeds.vue` 在挂载拉取、添加订阅源 `@added`、详情面板手动刷新之后，若列表里有 `refreshStatus === 'refreshing'` 的源，就按 `REFRESH_POLLING_INTERVAL`（2s）重取 feeds，直到没有 refreshing 或到 `MAX_POLLING_TIME`（60s）为止；同一时刻只跑一个轮询；组件卸载清理。不接 WS 事件，不改 `useGlobalSettings.refreshFeed`。
- **落点**：`front/app/features/settings/components/SettingsSectionFeeds.vue:reloadFeeds`
- **取舍**：否「创建时不置 refreshing」——用户看不到首刷正在跑，且手动刷新在设置页同样会卡「刷新中…」（既有问题），一刀只修一个症状；否「接 `auto_refresh_complete` WS 事件」——设置页没有 WS 消费基建，为一个状态文案引入事件通道过重。

## 核心逻辑（伪代码）

```go
// service/feed_create_service.go
func VerifySubscriptionURLWithOptions(ctx, rawURL, opts) (*ParsedFeed, error) {
    res, err := fetchWithLimits(ctx, rawURL, opts)   // 失败 → 返回验证错误（脱敏）
    parsed, err := ParseFeedBody(res.Body)             // 失败 → 返回「不是可解析的 feed」
    return parsed, nil                                  // ← 原来这里是 _, _ 丢弃
}

func CreateFeedWithVerification(ctx, rawURL, options) (*Feed, error) {
    parsed, err := VerifySubscriptionURLWithOptions(ctx, rawURL, ...)  // 失败 → 不创建
    if err != nil { return nil, err }
    if options.Title == "" && parsed.Title != ""        { options.Title = truncateRunes(parsed.Title, 200) } // feeds.title size:200
    if options.Description == "" && parsed.Description != "" { options.Description = parsed.Description }
    feed := buildFeedFromOptions(normalizedURL, options) // 仍为空 → "Untitled Feed"；Icon/Color/MaxArticles/RefreshInterval 默认不变
    tx: 插入 feeds                                       // 唯一键冲突 → 返回已存在（handler 映射 409）
    return feed, nil
}
```

```go
// handler/feed_handler.go
func (h *FeedHandler) CreateFeed(c *gin.Context) {
    feed, err := h.feedService.CreateFeedWithVerification(ctx, url, options)
    if err != nil { 映射 400/409 并返回 }                // ← 不首刷
    go h.refreshFeedWorker(feed.ID)                       // ← 新增：与手动刷新同一条路径；失败只写 refresh_error
    c.JSON(201, {"success": true, "data": feed.ToDict(), "message": ...})  // 结构不变
}
```

```ts
// composables/useGlobalSettings.ts
const feedsByCategory = computed<Record<string, RssFeed[]>>(() => {
  const grouped: Record<string, RssFeed[]> = {}
  for (const c of feedsStore.categories) grouped[c.name] = []      // 空分类 = 空数组，顺序跟 categories
  for (const f of apiStore.feeds) {
    const name = feedsStore.categories.find(c => c.id === f.category)?.name ?? '未分类'
    ;(grouped[name] ??= []).push(f)                                // 「未分类」按需创建，排最后
  }
  return grouped
})
```

```ts
// features/settings/components/FeedMasterList.vue
const filteredByCategory = computed(() => {
  const result = {}
  for (const [cat, feeds] of Object.entries(props.feedsByCategory)) {
    const kept = props.lowHitOnly ? feeds.filter(lowHitPredicate) : feeds
    if (props.lowHitOnly && kept.length === 0) continue             // 仅筛选态丢空组（B6-12 不变）
    result[cat] = sortBy(props.sortMode, kept)
  }
  return result
})
const totalFeeds        = computed(() => allFeeds.length)           // 语义不变：订阅源总数
const isEmptyState      = computed(() => totalFeeds === 0 && Object.keys(feedsByCategory).length === 0)  // 完全为空
const isFilterNoMatch   = computed(() => props.lowHitOnly && Object.keys(filteredByCategory).length === 0) // 筛选无匹配 → 既有提示 + 复位
// 模板：isEmptyState → 整体空态；isFilterNoMatch → 筛选空结果；否则遍历 filteredByCategory，
//       组内为空时渲染占位行「该分类下还没有订阅源」，分组头/折叠/计数复用既有。

// features/settings/components/SettingsSectionFeeds.vue（D7）
let pollTimer: ReturnType<typeof setTimeout> | null = null
let pollDeadline = 0
async function reloadFeeds() {
  await apiStore.fetchFeeds({ per_page: 10000 })
  ensureRefreshingWatch()                      // 挂载拉取 / @added / 手动刷新之后都调
}
function ensureRefreshingWatch() {
  if (pollTimer) return                        // 同一时刻只跑一个轮询
  if (!apiStore.feeds.some(f => f.refreshStatus === 'refreshing')) return
  pollDeadline = Date.now() + MAX_POLLING_TIME // 60s 上限，防止慢站点把页面拖成永动机
  const tick = async () => {
    pollTimer = null
    await apiStore.fetchFeeds({ per_page: 10000 })
    const stillRefreshing = apiStore.feeds.some(f => f.refreshStatus === 'refreshing')
    if (stillRefreshing && Date.now() < pollDeadline) pollTimer = setTimeout(tick, REFRESH_POLLING_INTERVAL)
  }
  pollTimer = setTimeout(tick, REFRESH_POLLING_INTERVAL) // 2s
}
onBeforeUnmount(() => { if (pollTimer) clearTimeout(pollTimer) })
```

**边界**：分类名恰好叫「未分类」时与无分类 feed 同组（按 name 建 key 是既有行为，本次不改为按 id，见 Risks）；`categories` 未加载（空数组）且 feeds 为空 → `isEmptyState` 为真，与现状一致；`refreshFeedWorker` 并发：同一 feed 若用户在首刷期间手动点刷新，两条 `RefreshFeed` 同时跑——与 OPML 导入后用户立刻手动刷新是同一既有情形，由 `refresh_status` 字段承接，本次不加锁。

## Risks / Trade-offs

- **按分类名建 key 的碰撞**（既有）：分类名「未分类」与无分类 feed 同组；改成按 id 建 key 会牵动 `collapsedCategories` 与 `FeedMasterList` 的所有按名查找，超出本次范围，留作后续。
- **首刷与定时刷新重叠**：创建后 ~60s 内 `auto_refresh` 可能再跑一次；`needsRefresh` 以 `last_refresh_at` 判断，首刷写回后不再重复，无副作用。
- **慢站点首刷占 goroutine**：与手动刷新 / OPML 导入同一 worker 池与超时，不新增风险面。
- **存量 Untitled Feed**：不回填，下一轮定时刷新自愈；用户手动刷新也立即生效。

## Migration Plan

无数据迁移、无接口结构变更。部署后新建订阅源即刻生效；存量记录靠定时刷新自愈。

## Open Questions

无。
