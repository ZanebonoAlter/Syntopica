<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# remove-sidebar-feed-action-menu · UI 设计契约

（minor 档：只从既有左栏订阅源行移除行尾菜单与按钮，不新增页面 / 面板 / 组件，不改信息架构。）

## 入口与变更

| 入口 | 位置 | 变更 |
| --- | --- | --- |
| 订阅源行尾三点菜单（`FeedActionMenu`） | `AppSidebarView.vue` 未分类 / 分类订阅源行右侧 | **移除**整个按钮与菜单（含「标记为全部已读」「编辑订阅源」两项）；行尾不再占 20px |
| 编辑订阅源 | 设置 → 订阅源（`/settings?section=feeds`，支持 `?feed=<id>` 深链定位） | **不变**，仍是唯一编辑入口 |
| 全部标记已读 | 选中订阅源后的文章列表顶栏（`ArticleListPanelView.vue`） | **不变**，行为与拦截规则沿用 |

## 受影响状态

| 状态 | 影响 |
| --- | --- |
| loading | 无变化（订阅源行仍正常显示/骨架来自分类加载态） |
| empty | 无变化 |
| error | 无变化 |
| success | 订阅源行右侧不再渲染 ⋮ 按钮，标题 `.truncate` 可用宽度增加；点击订阅源行进入列表的行为不变 |

## 复用组件与布局模式

- 布局模式：不变（既有左栏宽度、分组、缩进与行高全部沿用）。
- 复用组件：无新增组件；`AppSidebarView` 保留既有 `AppButton` / `AppTooltip` / `FeedIcon` 行结构。
- 清理：删除 `FeedActionMenu.vue` 及其单测与样式 `.feed-action-wrapper`（`.feed-status-wrapper` 未在模板使用一并核对清理）；`FeedLayoutShell` 不再接线 `edit-feed`。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 订阅源行尾操作菜单整个移除，不保留单项菜单或替代按钮 | inline-edit | 不在行尾新增菜单 / 图标按钮；不保留三点触发器 | pinned |
| D2 | 编辑订阅源统一走设置工作区订阅源 section | page | 不在首页/阅读层再提供编辑入口或弹窗 | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 订阅源标题 / 图标 / 未读数 | 既有 `feedsStore`（不变） | 本 change 不新增或改动数据展示 |

## Prototype

无需原型（minor，approval=not-required，prototype=none）：仅移除既有行尾按钮与菜单，不新增界面结构。

## Acceptance

- 组件测试：`front/app/features/shell/components/AppSidebarView.test.ts` —— 订阅源行不渲染 `.feed-action-wrapper` 与「更多操作」按钮；既有导航/返回/计数用例保持通过。
- 组件测试：`front/app/features/shell/components/FeedLayoutShell.test.ts` —— 移除 `editFeed` 接线后窄屏抽屉与宽屏侧栏导航用例保持通过。
- 组件测试：`front/app/components/ui/primitives-contract.test.ts` —— 删除 `FeedActionMenu.vue` 登记后基线只降不升仍通过。
- 命令：`cd front && pnpm test:unit app/features/shell/components/AppSidebarView.test.ts app/features/shell/components/FeedLayoutShell.test.ts app/features/home/HomeReadingLayer.test.ts app/components/ui/primitives-contract.test.ts --maxWorkers=2` → 全绿。
