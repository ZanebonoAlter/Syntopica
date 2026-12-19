<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 复用契约

调度器页面（`front/app/utils/schedulerMeta.ts` 驱动）只做条目更名：`tag_quality_score`「标签质量评分」→ `topic_tag_maintenance`「标签维护」，**复用同一图标 `mdi:tag-outline` 与同一配色**（图标已在本地子集内，不新增图标、不重新生成子集）。布局、交互、四态、双视口行为完全沿用既有列表契约，不改任何组件。

## 验收

- 调度器页面出现「标签维护」条目，状态、上次执行时间、耗时显示正常；不再出现「标签质量评分」（或仅作为无注册的历史行显示，视状态接口行为在 verify.md 写明）。
- `schedulerMeta.test.ts` 覆盖新键的中文名/图标/配色。
