<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- diagrams: none(后端只是把创建时已经解析到手的标题写回去、建完多调一次现成的刷新函数；前端左栏多画几个空分组头——没有状态机、没有新事务、没有跨层新调用，画出来跟现在一模一样) -->
<!-- intent: pinned -->

## Why

冷启动（全新库，一个分类一个订阅源都没有）时在设置页管理订阅源，有两处让人以为「没生效」的断点：

1. **点「添加分类」建出来的分类在设置页左栏看不到。** 左栏是拿订阅源列表反推分组画出来的（`useGlobalSettings.ts` 的 `feedsByCategory` 只按 feeds 建 key，`FeedMasterList.vue` 还会把空组二次丢掉），空分类天生没位置；而首页侧边栏是直接遍历全量分类，空分类照渲——同一个分类，两处口径不一样。数据本身没问题（详情面板的分类下拉已经能选到），纯粹是渲染口径和入口口径对不上。冷启动只是让它最刺眼：左栏直接是「还没有订阅源」空态，用户只能回首页对照才敢确认建成功了。
2. **新添加的订阅源显示「Untitled Feed」，必须手动刷新一次才出真名。** 后端创建时为了确认「这个地址能订阅」已经把 feed 抓下来解析过了，但解析出来的标题/描述直接扔掉、写死默认值；创建完也不做首刷，只有手动刷新那条路会把真名写回去。对比同文件里的 OPML 导入：导入完会立刻异步刷一遍，几秒内就有真标题和文章——两条路双标。前端这边添加对话框预览到了标题也不提交，设置页又不监听任何刷新完成事件，于是界面上的「Untitled Feed」会一直挂到用户手动刷新。

## What Changes

- **设置页左栏按全量分类建组**：`feedsByCategory` 先按分类顺序建 key（空分类 = 空数组），再把订阅源塞进去；`FeedMasterList` 渲染空分类分组头（计数 0 + 一行「该分类下还没有订阅源」占位），折叠语义不变。整体空态只在「没有任何订阅源且没有任何分类」时出现。「只看低命中」筛选开启时，筛空的分类仍不显示（沿用现有规则）。
- **创建订阅源时回填探测元数据**：后端验证阶段解析到的 feed 标题/描述直接写入新订阅源，不再默认 `Untitled Feed`；用户显式传了 `title` 的仍以用户为准。解析失败或标题为空才落默认值。
- **创建成功后立刻异步首刷**：`POST /api/feeds` 仍然同步返回 `201` + 订阅源对象；创建落库成功后复用手动刷新那条 worker 异步刷一次（拿真图标 + 首批文章），与 OPML 导入对齐。首刷失败不影响创建结果，错误照常写进 `refresh_error` / `refresh_status`。
- **所有走 `POST /feeds` 的入口自动受益**：首页空态引导、设置页「添加订阅源」、订阅发现的订阅对话框，不需要各自改前端。

## Capabilities

### New Capabilities

- `feed-create-bootstrap`: 约束「创建订阅源」这一刻的后端行为——探测到的元数据优先于默认值；创建落库后必须触发一次异步首刷，首刷结果不影响创建响应。

### Modified Capabilities

- `feed-settings-ui`: 订阅源主列表 SHALL 按全量分类建组，空分类可见（分组头 + 计数 0 + 占位行）；原「空分类不显示」限定为「只看低命中」筛选结果为空的场景；整体空态条件改为「无订阅源且无分类」。

## Impact

- 前端：`front/app/composables/useGlobalSettings.ts`（`feedsByCategory` 建组口径）、`front/app/features/settings/components/FeedMasterList.vue`（空组渲染、筛选时丢空组、整体空态条件）及其单测；`SettingsSectionFeeds.vue` 不改结构。
- 后端：`backend-go/internal/reader/service/feed_create_service.go`（`VerifySubscriptionURLWithOptions` 把 `ParsedFeed` 返回给创建方、`buildFeedFromOptions` 回填）、`backend-go/internal/reader/handler/feed_handler.go`（`CreateFeed` 落库后触发首刷，复用 `refreshFeedWorker`）及其单测。
- 接口：路径、请求/响应结构不变；`title` 缺省值从「写死 Untitled Feed」变为「探测标题，探测不到才 Untitled Feed」。
- 文档：`docs/reference/api/feeds.md` 的 `POST /api/feeds` 字段说明（`title` 默认值 + 创建后异步首刷）需同步；`docs/reference/flow/` 没有 feed 管理域文档，不新建。
- 数据：不改表结构；存量「Untitled Feed」记录不回填（下一次定时刷新会自愈）。
