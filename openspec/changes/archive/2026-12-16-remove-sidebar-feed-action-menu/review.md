# review — remove-sidebar-feed-action-menu

审查方式：`code-review` 子线程审 change 六个制品 + 11 个文件 diff + 全仓残留扫描；结论为代码 diff 无影响运行的缺陷，下文 3 个 Medium 为归档门禁账面问题、2 个 Low 为文档/测试守护补强，均已在本 change 修复。

### R-1 2026-12-16【Medium】proposal 头部缺 `diagrams` marker，归档门禁 ⑧ 必红

- **状态**：已修复
- **位置**：`openspec/changes/remove-sidebar-feed-action-menu/proposal.md:1-5`
- **问题**：头部缺 `<!-- diagrams: ... -->`，`diagrams-trace.sh` / `archive-readiness.sh` ⑧ 退出 1。
- **处置**：proposal 头部补 `<!-- diagrams: none(纯移除：删侧栏组件挂载、事件接线与样式选择器，不改跨模块编排、数据流或状态机) -->`。

### R-2 2026-12-16【Medium】验证节缺 Scenario→测试文件映射表，归档门禁必红

- **状态**：已修复
- **位置**：`openspec/changes/remove-sidebar-feed-action-menu/tasks.md` `## 4. 验证` 节
- **问题**：delta 新增 4 条 Scenario，验证节缺 `| Scenario | 测试文件 |` 表，`scenario-trace.sh` 退出 1。
- **处置**：补映射表（标题与 spec 逐字一致）：
  - 左栏订阅源行无行尾操作菜单 → `front/app/features/shell/components/AppSidebarView.test.ts`
  - 设置工作区编辑订阅源 → `front/app/features/settings/components/FeedDetailEditor.test.ts` `SettingsSectionFeeds.test.ts`
  - 深链目标不存在时优雅降级 → `front/app/features/settings/components/SettingsSectionFeeds.test.ts`
  - 删除订阅源能力保留 → `front/app/features/settings/components/FeedDetailEditor.test.ts` `backend-go/internal/reader/repository/feed_delete_refs_test.go`

### R-3 2026-12-16【Medium】「目标对账」没写判定词，归档门禁 ⑩ 必红

- **状态**：已修复
- **位置**：`openspec/changes/remove-sidebar-feed-action-menu/tasks.md` `### 目标对账`
- **问题**：原两条为目标复述，`intent-check.sh --phase archive` 解析不出「到了/没到」，报 `intent-unmet`。
- **处置**：改为 `- G1：到了 ——…` / `- G2：到了 ——…` 格式。

### R-4 2026-12-16【Low】theming.md 仍把「订阅源更多」列为 AppDropdownMenu 的使用方

- **状态**：已修复
- **位置**：`docs/reference/standard/frontend/theming.md:117`
- **问题**：组件速查表 `AppDropdownMenu` 行含已不存在的「订阅源更多」。
- **处置**：删除该用例；`tasks.md` 3.3 补记文档更新、4.1 残留 grep 增加 `订阅源更多` 关键词。

### R-5 2026-12-16【Low】回归用例只守未分类分支，分类订阅源行缺负向断言

- **状态**：已修复
- **位置**：`front/app/features/shell/components/AppSidebarView.test.ts`
- **问题**：新用例只覆盖未分类分支，模板第二处原挂载点（分类下订阅源行）没有负向断言。
- **处置**：新增分类夹具用例，断言分类订阅源行同样无 `.feed-action-wrapper` 与 `button[aria-label="更多操作"]` 且标题可见；6 文件 99 用例全绿。

### 观察（非缺陷）

- `primitives-contract.test.ts` 工作树 diff 中混入其他 active change 的登记删除（`VendorCard.vue`），属他人脏改动，本 change 不触碰。
- `ui-design.md` Acceptance 命令已补列 `HomeReadingLayer.test.ts`，与 tasks 2.1 对齐。
- Scenario「订阅源标题可用宽度增加」由人工/实机验收覆盖（jsdom 无法量宽度）；前半句「不渲染三点按钮或菜单」已有机检断言。
