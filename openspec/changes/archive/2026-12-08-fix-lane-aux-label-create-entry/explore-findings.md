
## 辅助标签弹窗现状与改后契约（LaneConstraintDialog.vue）
<!-- goal: G1 -->

现状（改前）：
- `options` computed：`searchState !== 'ready'` 返回空；ready 时有结果只装 `results.map(tag => ({ label: tag.label, tag }))`，零结果才装 `[{ label: term.trim(), tag: null }]`（「直接创建」）。
- `submit()`：`if (!value || !selection.value || !canSearch.value) return`——没点选直接不提交；重复词检查后 `emit('add', value, mode.value, selection.value)` 再 `clearForm()`。
- 「添加」按钮 `:disabled="disabled || !selection"`（data-testid `lane-constraint-submit`）。
- `onSearchKeydown`：Enter 且下拉展开时 `event.preventDefault(); choose(activeIndex)`，activeIndex=-1 时 `choose(-1)` 等于没按。
- `choose(index)`：有 tag → `selection='tag'`；无 tag → `selection='new'`；都会把 `term` 设成 option.label 并 `dismissSearch()`（清结果、关下拉）。
- `updateTerm()`：每次输入变化都清 `selection`、清结果并 300ms 防抖重新搜索（`useTopicTagSearchApi().searchTags`，mock 路径 `~/api/topicTagSearch`）。
- 搜索状态文案：loading「搜索中…」/ error「搜索失败，修改关键词后重试」/ ready 零结果「没有匹配的标签」。
- 父层 `useLaneCorrection.addConstraint(term, mode, selection)` 只把行推进草稿；`selection` 唯一用途是草稿行「新建词」徽标（`row.selection === 'new'`），落库后以接口返回的 `anchor_source` 为准。
- 后端 `resolveLaneConstraintAnchor` 不在本次范围：本版块同名/同别名标签有向量就复用，否则裸词算。

改后契约（design.md D1–D3 + 伪代码）：
1. `options`：下拉展开且 `term.trim()` 非空时 = （`searchState==='ready'` 时的结果列表）+ 末项 `{ label: 输入词, tag: null }`；若结果里有与输入词完全同名（trim + 小写相等）的标签则不再追加末项。搜索中 / 搜索失败（结果为空）列表里只有末项。
2. `submit()`：`selection` 为空时，结果里有同名标签 → `'tag'`，否则 `'new'`；显式点选优先；重复词检查保留。
3. 「添加」：`:disabled="disabled || !term.trim()"`。
4. 回车：下拉展开且 `activeIndex >= 0` → `choose(activeIndex)`；否则 `submit()`（下拉未展开时走表单默认提交）。
5. 搜索失败文案：「搜索失败，可直接创建或修改关键词后重试」。
不改：点选结果提交标签名的行为、composition 期间不搜索不响应回车、`dismissSearch`/`queueSearch` 的防抖与代际（generation）保护、草稿 + 保存流程、`LaneConstraintScope.vue`（新建泳道模式的纯手输块）。

测试文件：`front/app/features/tags/components/console/LaneConstraintDialog.test.ts`（主战场，旧断言「必须点选才能添加 / 有结果时无创建项」要改写）、`BoardComposeOverlay.correction.test.ts`（工作面联动回归）。命令（树莓派）：`cd front && pnpm test:unit app/features/tags/components/console/LaneConstraintDialog.test.ts app/features/tags/components/console/BoardComposeOverlay.correction.test.ts app/components/ui/primitives-contract.test.ts --maxWorkers=2`；typecheck 需 `NODE_OPTIONS=--max-old-space-size=2600 pnpm exec nuxi typecheck`；`pnpm lint` 不覆盖 .vue（无 Vue 插件），只代表 TS 干净。

**引用**：front/app/features/tags/components/console/LaneConstraintDialog.vue:options、front/app/features/tags/components/console/LaneConstraintDialog.vue:submit、front/app/features/tags/components/console/LaneConstraintDialog.vue:onSearchKeydown、front/app/features/tags/composables/useLaneCorrection.ts:addConstraint

<!-- pinned 2026-12-07T15:28:59Z -->
