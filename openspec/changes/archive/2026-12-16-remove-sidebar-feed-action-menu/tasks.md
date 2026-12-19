## 1. 移除订阅源行尾菜单 → G1

- [x] 1.1 `front/app/features/shell/components/AppSidebarView.vue` 移除 `FeedActionMenu` import、`editFeed` / `markFeedAsRead` emit、`handleMarkFeedAsRead` 函数，以及未分类 / 分类订阅源行两处 `.feed-action-wrapper` 与 `<FeedActionMenu>` 挂载；验证 `grep -n "FeedActionMenu\|feed-action-wrapper\|handleMarkFeedAsRead" front/app/features/shell/components/AppSidebarView.vue` 零命中
- [x] 1.2 `front/app/features/shell/components/FeedLayoutShell.vue` 移除宽屏侧栏与窄屏抽屉两处 `@edit-feed` 接线及 `handleEditFeed` / `handleDrawerEditFeed`；验证 `grep -n "edit-feed\|handleEditFeed\|handleDrawerEditFeed" front/app/features/shell/components/FeedLayoutShell.vue` 零命中
- [x] 1.3 删除 `front/app/components/feed/FeedActionMenu.vue` 与 `front/app/components/feed/FeedActionMenu.test.ts`，清理 `front/app/components/layout/AppSidebar.css` 中 `.feed-action-wrapper` / 未使用的 `.feed-status-wrapper` 选择器；验证 `grep -rn "FeedActionMenu\|feed-action-wrapper\|feed-status-wrapper" front/app` 零命中
- [x] 1.4 清理引用与守卫登记：`AppSidebarView.test.ts`、`HomeReadingLayer.test.ts` 去掉 `FeedActionMenu` stub，`FeedLayoutShell.test.ts` 去掉 `editFeed` 事件桩，`primitives-contract.test.ts` 删除 `components/feed/FeedActionMenu.vue` 登记；验证受影响单测通过

## 2. 测试 → G1

- [x] 2.1 `front/app/features/shell/components/AppSidebarView.test.ts` 补回归断言：订阅源行不渲染 `.feed-action-wrapper`、无「更多操作」按钮，订阅源标题仍正常渲染；跑 `cd front && pnpm test:unit app/features/shell/components/AppSidebarView.test.ts app/features/shell/components/FeedLayoutShell.test.ts app/features/home/HomeReadingLayer.test.ts app/components/ui/primitives-contract.test.ts --maxWorkers=2` 全绿
- [x] 2.2 `cd front && pnpm lint` 0 error；`cd front && NODE_OPTIONS=--max-old-space-size=2600 pnpm exec nuxi typecheck` 退出 0

## 3. 文档 → G2

<!-- doc-impact: flow, standard -->
<!-- doc-impact-excuse: architecture=本 change 只改前端侧栏订阅源行菜单与两份文档；归属轨混入的 backend-go/internal/platform/tracing/scheduler.go 是其他 active change 的脏文件，本 change 未改架构代码 -->

- [x] 3.1 `docs/reference/flow/reading.md` 代码入口段去掉「订阅源更多菜单 = `AppDropdownMenu`」过时表述（该菜单随本 change 移除）；归档后按 §12 补变更溯源行指向本 change archive
- [x] 3.2 `docs/reference/standard/frontend/layout.md` 遗留手写层级登记表 `FeedActionMenu.vue` 行标注已删除（随 `remove-sidebar-feed-action-menu`）
- [x] 3.3 `docs/reference/standard/frontend/theming.md` 组件速查表 `AppDropdownMenu` 行删除已失效的「订阅源更多」用例
- [x] 3.4 `bash scripts/harness/doc-impact.sh verify openspec/changes/remove-sidebar-feed-action-menu` 通过（归档前）

## 4. 验证 → G1

- [x] 4.1 残留检查：`grep -rn "FeedActionMenu\|feed-action-wrapper\|feed-status-wrapper\|editFeed\|edit-feed\|markFeedAsRead\|订阅源更多" front/app docs openspec/specs` 无活跃代码引用，仅剩必要历史说明
- [x] 4.2 功能行为：首页阅读层左栏订阅源行无 ⋮ 按钮且标题可用宽度增加；选中订阅源后列表顶栏「全部标记已读」可用；设置 → 订阅源可正常定位与编辑（既有深链/删除能力不变）
- [x] 4.3 Review：派 `code-review` 子线程审 diff + 制品，处置意见并在 change 目录建 `review.md` 账，`bash scripts/harness/review-trace.sh openspec/changes/remove-sidebar-feed-action-menu` 退出 0
- [x] 4.4 归档前门禁：`openspec validate remove-sidebar-feed-action-menu --strict`、`bash scripts/harness/check-tasks-tail.sh openspec/changes/remove-sidebar-feed-action-menu`、`bash scripts/harness/ui-verification-trace.sh openspec/changes/remove-sidebar-feed-action-menu` 均退出 0
- [x] 4.5 域外红测试登记：若受影响测试外冒红，`bash scripts/harness/test-patrol.sh --register <test_id> --context remove-sidebar-feed-action-menu` 登记后继续

### 目标对账

- G1：到了 ——左栏订阅源行不再渲染 `.feed-action-wrapper` 与「更多操作」按钮（未分类/分类两分支均有断言）；选中源后列表顶栏「全部标记已读」仍在。
- G2：到了 ——首页/阅读层不再有编辑入口，编辑统一走设置 → 订阅源 section；深链定位与删除订阅源既有测试全绿。

| Scenario | 测试文件 |
| --- | --- |
| 左栏订阅源行无行尾操作菜单 | front/app/features/shell/components/AppSidebarView.test.ts |
| 设置工作区编辑订阅源 | front/app/features/settings/components/FeedDetailEditor.test.ts front/app/features/settings/components/SettingsSectionFeeds.test.ts |
| 深链目标不存在时优雅降级 | front/app/features/settings/components/SettingsSectionFeeds.test.ts |
| 删除订阅源能力保留 | front/app/features/settings/components/FeedDetailEditor.test.ts backend-go/internal/reader/repository/feed_delete_refs_test.go |
