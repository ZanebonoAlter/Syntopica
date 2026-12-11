## REMOVED Requirements

### Requirement: Guided tour auto-start on first run

**Reason**: 首页改成脉络地图后，新手指引不再自动播放（`panel-data-binding.md` 决定 19：默认不自动播放，首次访问直接用当前画面）。首页指引只能由用户点击顶栏控制条「新手指引」按钮开始，替代契约在 `home-pipeline-map`「新手指引」。本条只涉及首页；tags / settings 两页 tour 的自动播放仍按各自 Requirement。

**Migration**: 无数据迁移。首页不再有「首次访问自动弹讲解」分支；`syntopica_onboarding_complete` 对首页不再有读者。

### Requirement: Guided tour steps

**Reason**: 首页指引从「固定 5 步 driver.js + `data-onboarding` 锚点」整体改为「14 步 DOM 挖洞遮罩 + 说明卡，不用 driver.js」，步骤内容与顺序全部重定（身份 → 时间轴 → 图标组逐个 → ① 徽章 → 数据流连线 → hover / 点击区别 → ⑥⑨ 弹窗 → 三栏阅读入口 → ⑩ 日报阅读层 → 结束）。原 5 步的锚点（侧栏 / 话题图谱 / 标签管理 / 关注标签）在首页地图上已不存在。替代契约在 `home-pipeline-map`「新手指引」。

**Migration**: 无数据迁移。tags / settings 两页 tour 的步骤仍由各自 Requirement 定义，不受影响。

## MODIFIED Requirements

### Requirement: Guided tour navigation

首页新手指引 SHALL 提供上一步 / 下一步（末步为「完成」）/ 跳过控件；用户 SHALL 能逐步前进、回退或随时结束。完成最后一步或跳过后，指引结束、遮罩撤下，焦点 MUST 回到「新手指引」按钮（或触发前的焦点元素）。首页指引 SHALL NOT 读 `syntopica_onboarding_complete` 决定是否播放；完成 / 跳过时是否仍写该键实现时核（首页没有它的读者，MUST NOT 为它保留任何自动播放分支）。

#### Scenario: User advances through tour steps

- **WHEN** the user clicks "下一步" on any non-final tour step
- **THEN** the tour advances to the next step and highlights its target

#### Scenario: User goes back to previous step

- **WHEN** the user clicks "上一步" on any non-first tour step
- **THEN** the tour returns to the previous step and highlights its target

#### Scenario: User completes the final step

- **WHEN** the user clicks "下一步" (labelled "完成") on the final tour step
- **THEN** the tour ends, the overlay is removed, and focus returns to the「新手指引」button

### Requirement: Guided tour dismissal

首页新手指引 SHALL 允许用户随时按 **Esc**、点击「跳过」或说明卡右上角「×」结束。结束时遮罩撤下，焦点 MUST 回到「新手指引」按钮（或触发前的焦点元素）。遮罩 SHALL NOT 拦截地图交互（原型 `pointer-events: none`）：目标不在当前画面时用户可拖动地图寻找，说明卡提示「目标不在当前画面，可拖动地图寻找」；点击说明卡外的地图区域 SHALL NOT 结束指引，只传给地图。有 `dialog[open]` 打开时 Esc SHALL NOT 结束指引（先关弹窗）。

#### Scenario: User skips the tour

- **WHEN** the user clicks "跳过" on any tour step
- **THEN** the tour ends immediately, the overlay is removed, and focus returns to the「新手指引」button

#### Scenario: User clicks outside tour popover

- **WHEN** the user clicks on the map outside the cut-out / card during the tour
- **THEN** the tour does NOT end; the click is handled by the map as usual (e.g., drag to find an off-screen target)

#### Scenario: User presses Esc

- **WHEN** the user presses Esc during the tour and no dialog is open
- **THEN** the tour ends, the overlay is removed, and focus returns to the「新手指引」button

### Requirement: Guided tour re-trigger from header toolbar

首页顶栏控制条 SHALL 提供「新手指引」按钮（与身份、时间轴、入口图标同在控制条）。点击后 SHALL 直接开始 14 步新手指引，MUST NOT 经 `useOnboarding().startTour()`，MUST NOT 引入 driver.js，无需页面刷新。首页入口 SHALL NOT 引用 `useOnboarding` 或 driver.js（driver.js 依赖是否整体移除留到实现阶段核对；tags / settings 两页 tour 仍按各自 Requirement 使用）。

#### Scenario: User triggers tour replay from header toolbar

- **WHEN** the user clicks the「新手指引」button in the top control bar
- **THEN** the 14-step tour starts immediately (no page reload)

#### Scenario: Home entry has no driver.js / useOnboarding reference

- **WHEN** running `grep -c -E 'driver\.js|useOnboarding'` against the home page entry
- **THEN** the result is 0

### Requirement: Empty state guide for feeds

首页 `/` 的默认画面（地图）在用户没有任何 RSS 源且没有分类时，SHALL 由**顶栏今日态势**承载空库引导：显示「空库：整条线在等第一个订阅源」+「添加订阅源」动作（触发现有添加订阅源对话框，与 `FeedEmptyGuide` 同一入口，实现时核）。首页内的三栏阅读层打开后，SHALL 继续在内容区显示 `FeedEmptyGuide`（中文文案 + 「添加 RSS 源」动作按钮）；有至少一个源或分类时 `FeedEmptyGuide` 不显示，顶栏也不出现空库句。

#### Scenario: Feed empty state displayed

- **WHEN** the user's feed list is empty and no categories exist and the user opens `/`
- **THEN** the top bar shows「空库：整条线在等第一个订阅源」with an「添加订阅源」action (abnormal state); opening the three-column reading layer shows `FeedEmptyGuide` with a Chinese message and an "添加 RSS 源" action button in the sidebar

#### Scenario: Feed empty state hidden when feeds exist

- **WHEN** the user has at least one feed or category
- **THEN** `FeedEmptyGuide` is not displayed and the top bar does not show the empty-library line

#### Scenario: Empty-library action reuses the existing add-feed entry

- **WHEN** the user clicks「添加订阅源」in the top bar on an empty library
- **THEN** the existing add-feed dialog opens (same entry as `FeedEmptyGuide`'s button, 实现时核); no new feed-creation path is introduced
