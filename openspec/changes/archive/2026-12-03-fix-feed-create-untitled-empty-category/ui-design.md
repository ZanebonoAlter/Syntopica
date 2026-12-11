<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# UI 设计契约 · fix-feed-create-untitled-empty-category

本 change 只修两处「看起来没生效」：设置页左栏让空分类有位置；新添加的订阅源不再是 Untitled Feed。不新增页面、弹层、导航或布局模式，全部在既有 `split` 布局与分组渲染里改口径。用户 2026-12-03 在问答中选定「设置页也显示空分类」与「探测标题 + 创建后立即首刷」。

## 入口与入口变更

| 入口 | 位置（现状） | 变更 |
| --- | --- | --- |
| A 设置页「添加分类」 | `front/app/features/settings/components/SettingsSectionFeeds.vue` 工具栏第 2 个按钮 → `AddCategoryDialog` | 入口本身不变。变更在结果呈现：对话框关闭后左栏立刻多出该分类的分组头（计数 0 + 一行占位），而不是像现在这样毫无变化 |
| B 左栏分类分组 | `front/app/features/settings/components/FeedMasterList.vue`（`split` 布局 master 栏，width 320px） | 数据从「按订阅源反推的分组」改为「按全量分类建组」；空分类渲染为分组头 + `该分类下还没有订阅源` 占位行；折叠/展开、排序、筛选行为不变 |
| C 整体空态 | 同上，`totalFeeds === 0` 时的「还没有订阅源」 | 条件改为「没有任何订阅源 **且** 没有任何分类」。有分类没订阅源时显示分组（即 B 的空分组形态），不再是整体空态 |
| D 添加订阅源后的列表标题 | `AddFeedDialog` 关闭 → `reloadFeeds` → 左栏新条目 | 入口不变。新条目标题直接是 feed 真实标题（后端回填），不再是 `Untitled Feed` |

## 受影响状态

- **empty（左栏，受影响）**：
  - 无订阅源、无分类 → 维持现有整体空态「还没有订阅源」。
  - 无订阅源、有分类 → 每个分类一行分组头（计数 0）+ 占位行「该分类下还没有订阅源」；分组头可折叠（折叠后只剩分组头）。
  - 有订阅源、某分类为空 → 该空分类照常出现在分类顺序里，形态同上；其余分组不变。
- **success（添加分类后）**：对话框关闭 → 左栏出现新分组头，无需回首页对照；成功提示沿用 `useGlobalSettings` 既有 `success` 消息条（本 change 不新增文案）。
- **success（添加订阅源后）**：列表新条目标题为真实标题、描述为 feed 自带描述；首刷期间条目 meta 显示「刷新中…」（后端创建时同步置 refreshing），设置页按 2s 有界轮询重取，首刷结束后就地变成真实文章数 / 图标（最多等 60s），不需要重进页面。
- **error（首刷失败）**：不影响创建成功的事实，列表条目照常出现（标题已是探测标题）；`refresh_status` / `refresh_error` 走既有字段与既有详情面板展示，左栏不新增错误态。
- **loading**：无新增 loading 态；添加对话框的 `loading` 与列表 `statsLoading` 沿用现状。
- **筛选态**：「只看低命中」开启时，筛空的分类**仍不显示**（沿用 B6-12 既有规则与测试）；筛选关闭后才显示空分类。

## 复用组件与布局模式

| 复用项 | 用途 |
| --- | --- |
| 布局模式 `split`（设置页订阅源区既有：master 栏 320px / min 280px，detail 栏 flex:1） | 不改栏宽、断点、溢出策略；窄屏（≤768px）既有上下堆叠降级不变 |
| `FeedMasterList` 既有分组头（折叠箭头 + 分类名 + 计数） | 空分类复用同一分组头，计数显示 `0` |
| 既有列表项样式类（`.feed-master__*`） | 占位行复用列表项容器的字体/间距，文字用 `--color-text-muted`，不新增组件 |
| `AddCategoryDialog` / `AddFeedDialog` / `AppButton` | 入口不变，不改对话框结构 |
| 时长 token（`--duration-fast`） | 折叠动画沿用既有，不写裸毫秒 |

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 空分类以**分组头 + 占位行**形式出现在左栏，与侧边栏口径一致；不另开「分类管理」面板，也不把工具栏「添加分类」改成必须绑定订阅源 | `panel` | `drawer`, `dialog`, `canvas` | `pinned` |
| D2 | 「只看低命中」筛选开启时沿用「筛空即隐藏」规则，不显示空分组 | `panel` | `command` | `pinned` |

变更来源：用户 2026-12-03 问答选定「设置页也显示空分类 (Recommended)」。

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 左栏分组与顺序 | 派生：`feedsStore.categories`（透传 `apiStore.categories`，`GET /api/categories`）顺序建键 + `apiStore.feeds`（`GET /api/feeds`）按 `category` 归组 | 空分类 = 空数组；无 `category` 的 feed 落「未分类」组，位置沿用现状（追加在全部分类之后） |
| 分组计数 | 派生：该分类下 feed 数 | 空分类为 `0` |
| 新订阅源标题/描述 | api `POST /api/feeds` 响应 `data.title` / `data.description`（后端探测回填） | 前端不传 title；探测不到时后端落 `Untitled Feed` |

## Acceptance

- 组件测试（真实文件）：
  - `front/app/features/settings/components/FeedMasterList.test.ts` 新增用例：空分类渲染分组头 + 计数 0 + 占位行；「只看低命中」开启时空分类隐藏（B6-12 既有断言保持绿）；无订阅源有分类时不显示整体空态。
  - `front/app/composables/useGlobalSettings.test.ts` 追加用例：`feedsByCategory` 对空分类产出空数组键，分类顺序跟 `categories`。
  - `front/app/features/settings/components/SettingsSectionFeeds.test.ts` 追加用例：`@added` 后列表含 `refreshing` 源时按 fake timers 重取，直到无 refreshing 停止；超过 `MAX_POLLING_TIME` 停止；卸载时清理定时器。
- 后端单测（真实文件）：`backend-go/internal/reader/service/feed_create_service_test.go`（探测标题回填 / 显式 title 优先 / 解析失败落默认）、`backend-go/internal/reader/handler/feed_create_handler_test.go`（创建成功后触发首刷且响应不变）。
- 人工验证（冷启动，建账 `ui-verification/report.md`）：A-1 全新库进设置页点「添加分类」→ 左栏出现分组头；A-2 再添加一个订阅源 → 列表条目直接是真实标题；A-3 回首页几秒内该订阅源有文章。
