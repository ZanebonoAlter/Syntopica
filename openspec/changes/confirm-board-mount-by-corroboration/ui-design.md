<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# UI Design Contract（minor：复用/状态契约）

## 入口与入口变更

本 change 不新增页面或面板。两个既有入口的行为变化：

1. **版块文章列表**（`GET /api/semantic-boards/:id/articles`，归档视图 `BoardArchiveView.vue` 是唯一消费方）：tentative 文章**照常显示**，不隐藏。
2. **日报**：tentative 对的 event 标签不进 `collectBoardTags`——纯后端口径，无 UI 变化。

归档视图的三处增量（均复用既有「弱证据」模式，不新造组件）：

| 位置 | 现状 | 变化 |
| --- | --- | --- |
| 日分组头（`ar-day-head`） | `N 篇` + `弱证据 M` | 追加 `待确认 K`（K=0 不显示，与弱证据同策略） |
| 行状态（`ar-row-status`） | `已入/未入日报` + `弱证据` | tentative 行追加 `待确认` 标记；**默认折叠**：tentative 行收进日分组末尾的 `<details>`「待确认 K 篇」，展开后与普通行同构 |
| 过滤器 `FILTERS` | 全部 / 未纳入日报 / 弱证据 | 不加新项。「弱证据」口径由后端扩展为 `max_sim ∪ tentative`，标签文案不变 |

**「默认折叠」的落点**：折叠发生在 `useBoardArchive.ts` 的 `groupViews` 派生（纯函数，已有 `weak` 派生先例），`BoardArchiveView.vue` 只渲染 `group.tentativeRows`。不新增 dialog、不改布局模式。

## 受影响状态

| 状态 | 受影响 | 说明 |
| --- | --- | --- |
| 列表有 tentative 行 | **是** | 折叠进 `<details>`，头部计数可见 |
| 列表无 tentative 行 | 否 | 与现状逐字一致（K=0 不渲染任何新元素） |
| 空态 / 加载 / 错误 | 否 | 不变 |
| `report_status=weak` 过滤 | 是 | 后端口径扩展，前端零改动 |
| 展开方向不匹配（`show_direction_mismatch`） | 否 | 独立开关，行为不变 |

## 复用组件与布局模式

- 零新组件。折叠用原生 `<details>/<summary>`（与归档页既有 `ar-days` 语义一致，键盘可达、无 JS 状态）。
- 文案：`待确认`（行标记 + 折叠标题 `待确认 N 篇`）。不复用「弱证据」字样——两者口径不同（max_sim 可同时是 confirmed）。
- 前端**不重算**确认状态：`tentative` 由后端随 `filtered_tags` 一并下发（字段语义在 specs delta 锚定）；`useBoardArchive` 只做分组。

## 验收映射

| 契约 | 验收 |
| --- | --- |
| tentative 行默认折叠、头部计数 | 组件测试 `front/app/features/tags/components/console/BoardArchiveView.test.ts`：含 tentative 行的 fixture → `tentativeRows` 长度 + 头部文本含 `待确认 K`；K=0 fixture → 不渲染 `待确认` |
| 行标记文案 | 组件测试 `front/app/features/tags/components/console/BoardArchiveView.test.ts` 断言 `待确认` 字样，且不含「弱证据」误标 |
| 前端不重算 | 单测 `front/app/features/tags/composables/useBoardArchive.test.ts`（`splitTentativeRows` 只读 `row.tentative`）；grep `useBoardArchive.ts` 无 `aux_hits` / `match_reason` 组合判定逻辑 |
| 真实页面折叠展示 | agent-browser 验证：`openspec/changes/confirm-board-mount-by-corroboration/ui-verification/report.md`（6 条判定 + 截图 `archive-tentative-expanded.png`） |
