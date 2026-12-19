<!-- intent: pinned -->
<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- constraint-domains: reading -->
<!-- diagrams: none(纯移除：删侧栏组件挂载、事件接线与样式选择器，不改跨模块编排、数据流或状态机) -->

# proposal：移除侧边栏订阅源操作菜单

## Why

首页阅读层左栏的订阅源行尾有一个三点菜单，里面是「标记为全部已读」和「编辑订阅源」。用户实机点击发现**两项都没反应**：`FeedActionMenu.vue` 把菜单项交给 `AppDropdownMenu`（内部是 Nuxt UI `UDropdownMenu`），但监听的是 `@select` 事件、items 里也没写 `onSelect`，而 `UDropdownMenu` 只发 `update:open`，菜单项点击回调只能靠 item 的 `onSelect`——所以点击只是关掉菜单，既不标记也不跳转。

同时这两项在别处已有等价入口：「编辑订阅源」本来就只是跳设置页订阅源 section 的深链（`/settings?feed=<id>&section=feeds`），「标记为全部已读」在选中该源后的文章列表顶栏也有同款按钮。菜单留在左栏只占位（行尾 20px + 间距）没有独立价值，按用户选择直接整个移除。

## What Changes

- 从 `AppSidebarView.vue` 的未分类 / 分类订阅源行移除 `FeedActionMenu` 及 `.feed-action-wrapper` 容器；左栏订阅源行不再渲染行尾三点按钮
- 删除 `FeedActionMenu.vue` 组件及其单测；清理 `AppSidebarView` 的 `editFeed` / `markFeedAsRead` emit、`handleMarkFeedAsRead`、`FeedLayoutShell` 中对应的 `@edit-feed` 接线（`handleEditFeed` / `handleDrawerEditFeed`）与测试 stub
- 清理 `AppSidebar.css` 中仅服务该菜单的 `.feed-action-wrapper` 选择器（保留 `.feed-status-wrapper` 若仍被使用；实现时核对）
- 更新 `feed-settings-ui` spec：编辑订阅源的唯一入口是设置工作区订阅源 section，主界面/阅读层不再提供「编辑订阅源」菜单项；保留设置页深链定位能力（外部深链仍可用）
- 更新相关前端测试与 flow 文档中的过时表述（如有）

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `feed-settings-ui`: 「主界面编辑入口统一跳转设置工作区」requirement 改为编辑订阅源统一在设置工作区完成，主界面/阅读层不再提供编辑菜单入口（设置页深链定位本身保留）

## Impact

- 前端：`front/app/features/shell/components/AppSidebarView.vue`、`front/app/features/shell/components/FeedLayoutShell.vue`、`front/app/components/feed/FeedActionMenu.vue`（删除）、`front/app/components/feed/FeedActionMenu.test.ts`（删除）、`front/app/components/layout/AppSidebar.css`、相关测试（`AppSidebarView.test.ts`、`FeedLayoutShell.test.ts`、`HomeReadingLayer.test.ts`、`primitives-contract.test.ts`）
- 后端 / 接口 / 数据模型：无
- 部署后用户可见行为：首页阅读层与阅读页左栏的订阅源行尾不再有 ⋮ 菜单；编辑订阅源统一到「设置 → 订阅源」；列表顶栏「全部标记已读」不变
