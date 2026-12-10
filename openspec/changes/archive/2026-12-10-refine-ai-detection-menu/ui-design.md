<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 入口与入口变更

- 入口：文章详情页右上角「更多操作」（⋯ 按钮）→ 下拉菜单 → 「手动操作」分组。组件 `front/app/features/articles/components/ArticleStatusMenu.vue`，宿主 `ArticleContentView.vue` 以 `showManualDetectionAction: true` 常开该分组。
- 变更：该分组由三项收敛为两项——
  1. 人工标记项：判定状态 `suspect` → 显示「取消疑似 AI 标记」（发 `manual-ai-detection` `not_ai`）；判定状态 `unknown` / `not_ai` → 显示「标记为疑似 AI 生成」（发 `manual-ai-detection` `suspect`）。两项**互斥**，不再同时出现。
  2. 模型判定项：文案由「交由模型重新判定」改为「判定是否AI生成」（发 `recheck-ai-detection`，行为不变）。

## 受影响状态

只影响「手动操作」分组内的**渲染**状态，不影响任何请求的生命周期状态：

| 状态 | 行为 |
| --- | --- |
| success（判定状态 suspect） | 渲染「取消疑似 AI 标记」+「判定是否AI生成」 |
| success（判定状态 unknown / not_ai） | 渲染「标记为疑似 AI 生成」+「判定是否AI生成」 |
| loading（`manualDetectionLoading` / `manualRecheckLoading`） | 渲染不变，仅对应项置灰（`actionBusy` 期间全部置灰） |
| error | 不变：菜单内联错误位 `.asm-menu-error` 照旧展示 `manualActionError` |

判定状态变更后（如用户刚点了标记），宿主合并后的文章对象带新的 `aiDetectionStatus`，菜单项随之切换，无需刷新。

## 复用组件与布局模式

- 复用既有 `AppDropdownMenu` / `AppButton`，不新增组件、不新增图标资源（沿用 `mdi:robot-outline` / `mdi:check-circle-outline` / `mdi:refresh`）。
- 不涉及 layout mode 变更：文章详情沿用既有页面外壳与下拉菜单，本 change 不引入新面板/弹窗/导航。
- 判定状态判定复用既有工具函数 `isAiSuspect`（`front/app/utils/aiDetection.ts`），不另写一套状态判断。

## 验收映射

- 组件测试：`front/app/features/articles/components/ArticleStatusMenu.test.ts`
  - 「未判定（unknown）只渲染标记项」用例
  - 「疑似 AI 生成（suspect）只渲染取消项」用例
  - 「已确认非 AI（not_ai）只渲染标记项」用例
  - 「模型判定项文案为『判定是否AI生成』」用例
- 单元测试文件路径真实存在；本 change 为 minor，无 `ui-prototype/` 原型、无 `ui-verification/report.md` 建账需求。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 人工标记与人工取消是同一位置的互斥二选一，按文章当前判定状态渲染（触发控件仍是既有「更多操作」⋯ 按钮，菜本复用 `AppDropdownMenu`） | popover | dialog | pinned |
| D2 | 交回模型判定的入口固定文案「判定是否AI生成」，位置不变（仍在人工标记项之后），点击只入队异步作业、不弹确认 | popover | dialog | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 文章判定状态 | 表 `articles.ai_detection_status` | 经 `front/app/api/normalizers/article.ts` 归一为 `aiDetectionStatus`；`suspect` 决定渲染「取消疑似 AI 标记」，`unknown`/`not_ai` 渲染「标记为疑似 AI 生成」 |
| 模型判定入口文案 | 派生 | 固定字面量「判定是否AI生成」 |
| 人工标记/取消的请求载荷 | 派生 | `ai_detection_status` 取 `suspect` / `not_ai`，`ai_detection_source` 恒为 `manual`（不变） |
