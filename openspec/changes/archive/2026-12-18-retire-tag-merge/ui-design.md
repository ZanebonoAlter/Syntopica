<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# retire-tag-merge · UI 设计契约

（minor 档：只从既有版块态势治理弹层移除「标签合并」入口与弹层，不新增页面 / 面板 / 组件，不改信息架构。）

## 入口与变更

| 入口 | 位置 | 变更 |
| --- | --- | --- |
| 标签合并入口（`radar-more-merge`） | 版块态势「更多」菜单（`BoardRadarMasthead.vue`） | **移除**该按钮与 `pick('merge')` 分支 |
| 合并预览弹层（`TagMergePreview.vue`） | `BoardRadarGovernance.vue` 弹层槽 | **移除**挂载与 `showMergePreview`/`handleMergeComplete` 接线；组件与 API 文件删除 |
| 标签搜索 `GET /api/topic-tags/search` | 标签搜索调用方 | **不变**（保留） |
| 辅助标签 alias 合并 | `AuxiliaryLabelPool.vue` | **不变**（不同功能，不在范围） |

## 受影响状态

| 状态 | 影响 |
| --- | --- |
| loading | 无变化（「更多」菜单其它入口 normal） |
| empty | 无变化 |
| error | 无变化 |
| success | 「更多」菜单不再出现「标签合并」项；报表/匹配/回填/辅助标签池等其它入口行为不变 |

## 复用组件与布局模式

- 布局模式：不变（既有菜单容器与其它菜单项原样）。
- 复用组件：无新增；`BoardRadarMasthead` 既有菜单按钮结构保留 `upgrade/backfill/matching/labels`。
- 清理：删 `TagMergePreview.vue`、`TagMergeGroup.vue`、`useTagMergePreview.ts`、`api/tagMergePreview.ts` 与其测试；清理 `useTagsPage.ts` 的 `showMergePreview`/`handleMergeComplete`。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 标签合并入口整个移除，不保留禁用项或替代按钮 | page | 不在菜单留占位/禁用项；不引入新入口 | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 版块态势菜单项 | 既有 `BoardRadarMasthead` | 不新增数据展示 |

## Prototype

无需原型（minor，approval=not-required，prototype=none）：仅移除既有按钮与弹层。

## Acceptance

- 组件测试：`front/app/features/tags/components/console/BoardRadarMasthead.test.ts` —— 「更多」菜单不再渲染 `radar-more-merge`，其余入口仍在。
- 组件测试：`front/app/features/tags/components/console/BoardRadarView.test.ts` —— 移除 merge mock/断言后既有态势用例通过。
- 组件测试：`front/app/api/tagMergePreview.test.ts` 删除（API 已删）；`useTagsPage` 相关测试保留并通过。
- 命令：`cd front && pnpm lint && pnpm exec nuxi typecheck && pnpm test:unit <受影响文件> --maxWorkers=2 && pnpm build`（受负载闸门约束逐项执行）。
