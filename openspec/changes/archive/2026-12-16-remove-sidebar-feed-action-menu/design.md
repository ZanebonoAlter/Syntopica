## Context

见 proposal.md「Why」。现状要点：

- `AppSidebarView.vue` 在未分类与分类两个订阅源行分支渲染 `FeedActionMenu`；`FeedActionMenu.vue` 监听 `AppDropdownMenu` 的 `@select`，但 `AppDropdownMenu` 只转发 Nuxt UI `UDropdownMenu` 的 `update:open`，菜单项点击回调只能靠 item 的 `onSelect`，两处都没接上，导致两项点击都无效。
- 两项动作在别处已有等价入口：「编辑订阅源」→ 设置页订阅源 section 深链（`FeedLayoutShell.handleEditFeed`）；「标记为全部已读」→ 选中订阅源后列表面板标题行的「全部标记已读」（`ArticleListPanelView` + `FeedLayoutShell.handleMarkAllRead`）。
- 订阅源行尾 `.feed-action-wrapper` 固定占 20px 宽，挤占标题空间。

## Goals / Non-Goals

**Goals:**
- 左栏订阅源行不再渲染三点菜单与任何替代触发器，标题宽度恢复
- 清理组件、单测、事件接线、样式与守卫登记，保持仓内零残留引用
- 同步 `feed-settings-ui` spec 与相关文档

**Non-Goals:**
- 不改设置页订阅源编辑器与深链定位行为
- 不改文章列表顶栏「全部标记已读」行为
- 不改分类行的编辑/删除按钮
- 不新增替代操作入口

## Decisions

### D1. 整个移除订阅源行尾菜单，而不是修复或保留单项

- **结论**：从 `AppSidebarView.vue` 两处订阅源行移除 `FeedActionMenu` 挂载与 `.feed-action-wrapper` 容器，删除组件、单测、样式选择器与事件；左栏不再有行尾操作入口
- **落点**：`front/app/features/shell/components/AppSidebarView.vue`
- **取舍**：修复 `onSelect` 保留菜单——已否：两项均有更合适入口，且行尾 20px 仍占位；只删「编辑订阅源」保留「标记为全部已读」——已否：单项菜单仍需三点触发器，既不省空间又保留重复入口

### D2. 清理 `FeedLayoutShell` 的 `edit-feed` 事件链，保留设置页深链与列表顶栏标记已读

- **结论**：移除 `FeedLayoutShell.vue` 中宽屏/窄屏两处 `@edit-feed` 接线与 `handleEditFeed` / `handleDrawerEditFeed`；设置页 `?feed=<id>&section=feeds` 深链与 `handleMarkAllRead` 保持不动
- **落点**：`front/app/features/shell/components/FeedLayoutShell.vue`
- **取舍**：保留 handler 与 emit 以防外部复用——已否：`AppSidebarView` 是唯一调用方，留下死代码只会误导后续维护

### D3. 规格用 REMOVED + ADDED 替换旧 requirement

- **结论**：`feed-settings-ui` delta 删除「主界面编辑入口统一跳转设置工作区」并要求左栏订阅源行无行尾菜单、编辑统一在设置工作区、深链定位与删除能力保留
- **落点**：Scenario「左栏订阅源行无行尾操作菜单」
- **取舍**：用 MODIFIED 沿用旧标题——已否：旧标题语义与「主界面不再有入口」相反，整条替换为新 requirement 更清晰

### D4. 守卫基线与文档同步删除登记与过时描述

- **结论**：`primitives-contract.test.ts` 移除 `components/feed/FeedActionMenu.vue` 登记；`AppSidebarView.test.ts` / `FeedLayoutShell.test.ts` / `HomeReadingLayer.test.ts` 去掉对应 stub/emit 并补「订阅源行无行尾菜单」回归；`docs/reference/flow/reading.md` 等文档按 `doc-impact.sh` 结果同步（若命中）
- **落点**：`front/app/components/ui/primitives-contract.test.ts`
- **取舍**：保留守卫登记不管——已否：登记路径已不存在会让守卫契约与仓库漂移

## Risks / Trade-offs

- [删除 `FeedActionMenu.vue` 后仍有隐藏引用导致构建/测试失败] → 修改前全仓 grep `FeedActionMenu` / `markFeedAsRead` / `editFeed` / `edit-feed` / `feed-action-wrapper`，按清单逐项清理并跑 lint/typecheck/受影响单测
- [用户失去左栏快捷「标记为全部已读」] → 选中订阅源后列表面板标题行有同款按钮且带拦截说明；proposal 与 spec 已记录该等价入口
- [Dashboard/其他页面共用 `AppSidebarView` 被一并移除菜单] → 这是预期统一行为：编辑统一走设置页，阅读页与首页阅读层一致
