<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 复用契约

改动只在既有组件内做减法，不新增任何界面结构、交互模式或设计 token：

- 叙事工坊总览（`/tags`）与「标签池」弹窗的布局/四态/双视口行为不变；
- `AuxiliaryLabelPool.vue`：删除顶部的簇 chip 行（`alp-clusters`）与「簇视图」分支，恢复为只展示分页标签列表——搜索、状态筛选、分页、禁用、合并操作位置与文案不变；
- `BoardRadarGovernance.vue` 弹窗的「辅助标签 / 组合标签」页签不变，只不再向 `AuxiliaryLabelPool` 传聚类 props；
- 不新增图标、不改配色、不做响应式改造。

## 验收

- 打开叙事工坊总览不产生 `GET /api/auxiliary-labels/clusters` 请求（DevTools Network 查看）；页面 CPU 无鼓包。
- 打开「标签池」→「辅助标签」：能看到标签列表、搜索/状态筛选/翻页、禁用与合并操作正常；不显示簇 chip；切换「组合标签」tab 正常。
- 宽/窄两视口下列表与弹窗不发生布局破版（沿用既有契约，仅少了顶部一行 chip）。
