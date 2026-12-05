<!-- domain: ui -->

# user-onboarding

## Purpose

首次使用引导流程，帮助新用户快速了解 Syntopica 的核心功能和操作路径。包括分步引导（guided tour）、空状态引导和页面级引导。

## Requirements

### Requirement: First-run detection
The system SHALL detect first-time users by checking the absence of the `syntopica_onboarding_complete` key in localStorage. When the key does not exist, the system MUST treat the user as a first-time user and set `isFirstRun` to true.

#### Scenario: First visit detected
- **WHEN** a user loads the application and `syntopica_onboarding_complete` is not present in localStorage
- **THEN** the system identifies the user as a first-time user and `isFirstRun` is true

#### Scenario: Returning user detected
- **WHEN** a user loads the application and `syntopica_onboarding_complete` is `"true"` in localStorage
- **THEN** the system identifies the user as a returning user and `isFirstRun` is false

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

### Requirement: Empty state guide for topic graph
When the topic graph has no data (no tags or no tag relationships), the system SHALL display a `TopicGraphEmptyGuide` component explaining why the graph is empty and suggesting actions (e.g., wait for content crawling and tagging).

#### Scenario: Topic graph empty state displayed
- **WHEN** the topic graph has no tag data to render
- **THEN** the system displays `TopicGraphEmptyGuide` with an explanation and suggested actions

#### Scenario: Topic graph empty state hidden when data exists
- **WHEN** the topic graph has tags and relationships to display
- **THEN** the `TopicGraphEmptyGuide` component is not displayed

### Requirement: Empty state guide for daily reports
When no daily reports exist, the system SHALL display a `DailyReportEmptyGuide` component explaining that daily reports require accumulated data and time.

#### Scenario: Daily report empty state displayed
- **WHEN** the daily report list is empty
- **THEN** the system displays `DailyReportEmptyGuide` with an explanation about data accumulation

#### Scenario: Daily report empty state hidden when reports exist
- **WHEN** at least one daily report is available
- **THEN** the `DailyReportEmptyGuide` component is not displayed

### Requirement: prefers-reduced-motion accessibility
The system SHALL respect the `prefers-reduced-motion: reduce` media query. When reduced motion is preferred, the guided tour highlight animations MUST be disabled (instant transitions only).

#### Scenario: Tour with reduced motion preference
- **WHEN** the user's system has `prefers-reduced-motion: reduce` enabled and the guided tour is active
- **THEN** all tour highlight transitions and popover animations are disabled, using instant state changes instead

### Requirement: useOnboarding composable API
The system SHALL provide a `useOnboarding` Vue composable exposing: `isFirstRun` (computed boolean), `isTourActive` (computed boolean), `startTour()` (function), `dismissTour()` (function), and `resetOnboarding()` (function). The composable MUST guard all `document` / `localStorage` / driver.js access with an `import.meta.client` check, so that it remains safe if SSR is ever enabled.

#### Scenario: Composable provides reactive state
- **WHEN** a Vue component calls `useOnboarding()`
- **THEN** the composable returns `isFirstRun` and `isTourActive` as reactive computed refs, and all functions are callable

#### Scenario: Composable client-guard (defensive, current app is SPA)
- **WHEN** `useOnboarding()` is called and `import.meta.client` is `false` (e.g., if SSR is enabled in the future, or during a Vitest run with the guard mocked off)
- **THEN** no driver.js instance is created and no localStorage access occurs; `isFirstRun` defaults to false and `isTourActive` defaults to false
- **NOTE** The Syntopica frontend currently runs with `ssr: false` (`front/nuxt.config.ts`), so this guard is a defensive reservation, not a response to an active SSR risk.

### Requirement: Tags page guided tour
The system SHALL present a separate guided tour on the tag management page (`/tags`, `TagsPage.vue`) covering the core semantic-board workflow. The tour SHALL consist of sequential steps highlighting: the board list (`data-onboarding="tags-board-list"`), the three content tabs (`data-onboarding="tags-content-tabs"`), the board actions group (`data-onboarding="tags-board-actions"`), and the add-board button (`data-onboarding="tags-add-board"`). The tour MUST use an independent completion key (`syntopica_onboarding_tags_complete`) so it does not interfere with the home tour, and MUST reuse the same `useOnboarding` driver-instance management, `prefers-reduced-motion` detection, and missing-element pre-filtering.

#### Scenario: Tags tour auto-starts on first visit
- **WHEN** a first-time visitor loads `/tags` and `syntopica_onboarding_tags_complete` is absent
- **THEN** the tags guided tour starts automatically after the page mounts

#### Scenario: Tags tour re-trigger from toolbar
- **WHEN** the user clicks the guide icon button in the `TagsPage.vue` top toolbar (next to `ThemeToggle`)
- **THEN** the tags guided tour starts immediately (no page reload)

#### Scenario: Independent completion markers
- **WHEN** the home tour is completed and the user visits `/tags`
- **THEN** the tags tour still runs (its `syntopica_onboarding_tags_complete` key is independent) until it is also completed

### Requirement: Settings page guided tour
The system SHALL present a separate guided tour on the settings page (`/settings`, `SettingsWorkspace.vue`) covering the core configuration chain (data source → AI capability → scheduled tasks). The tour SHALL highlight: the grouped sidebar nav (`data-onboarding="settings-nav"`), the feeds section (`data-onboarding="settings-nav-feeds"`), the AI providers section (`data-onboarding="settings-nav-ai-providers"`), and the runtime status composite section (`data-onboarding="settings-nav-runtime-status"`). Tour steps SHALL reference only section keys that exist in the grouped navigation; the legacy `settings-nav-schedulers` anchor SHALL NOT be referenced. The tour MUST use an independent completion key (`syntopica_onboarding_settings_complete`) and reuse the same `useOnboarding` driver management, `prefers-reduced-motion` detection, and missing-element pre-filtering.

#### Scenario: Settings tour auto-starts on first visit
- **WHEN** a first-time visitor loads `/settings` and `syntopica_onboarding_settings_complete` is absent
- **THEN** the settings guided tour starts automatically after the page mounts

#### Scenario: Settings tour re-trigger from header
- **WHEN** the user clicks the guide icon button in the `SettingsWorkspace.vue` header (next to the theme toggle)
- **THEN** the settings guided tour starts immediately (no page reload)

#### Scenario: Settings tour independent of other tours
- **WHEN** the home and tags tours are completed and the user visits `/settings`
- **THEN** the settings tour still runs (its `syntopica_onboarding_settings_complete` key is independent) until it is also completed

#### Scenario: Settings tour anchors resolve on grouped navigation
- **WHEN** the settings tour runs
- **THEN** every tour step anchor resolves to an existing element in the grouped sidebar (no step is silently skipped due to a missing `data-onboarding` anchor)
