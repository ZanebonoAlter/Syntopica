<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# fix-section-embedding-unmatched-lanes · UI 设计契约

minor 档依据（proposal `ui-impact: minor`）：只在既有阅读台正文列里加一条状态提示（一句状态结论 + 一个复用既有动作的按钮），不改页面结构、不新增弹窗或布局模式。

## 入口与入口变更

- 入口：阅读台（`/tags/:boardId/:date`，`DailyReportReader.vue`）正文列 `<main class="drm-content">`。
- 新增：正文列**第一个子节点** `DailyReportUnmatchedNotice`——仅当日报里有 `topic_match_confidence = unmatched` 的分区时渲染，位置在关注索引与分区列表之前。没有这类分区时整块不渲染、零占位。
- 入口变更：无既有入口被移动、改写或禁用；线索行里「标为关键」按钮的禁用条件不变（仍看 `topicId`），只是 unmatched 分区的线索行不再重复写说明文字。
- 触发元素实际状态：「重新生成这天」按钮 `disabled = regenerating || !!blockedReason`，`title` 取拦截原因；点击走既有 `handleRegenerate`（既有二次确认框，`dialog` 模式，不在本 change 新增）。

## 受影响状态

| 状态 | 表现 |
| --- | --- |
| success（有 unmatched 分区） | 正文顶部一条关注级提示：「{N} 个分区未能归入话题泳道（生成时向量服务不可用），暂时不能标记关键事件。重新生成后会重新归属。」+ 右侧「重新生成这天」 |
| success（无 unmatched 分区） | 不渲染提示；线索行呈现与现状一致（含关注物化分区的既有无归属说明） |
| unmatched 分区的线索行 | 「标为关键」仍禁用，`title` =「该线索无有效话题归属，不能标记」；行内不再渲染说明文字 |
| loading（重新生成进行中） | 按钮进入 loading + disabled，标签保留；与工具栏入口状态同步（同一个 `regenerating`） |
| 重新生成完成 | 新日报换入后按新内容重算：有 unmatched 则提示按新数量继续显示，没有则自然消失 |
| error（重新生成失败） | 走既有重新生成流程的反馈（toast / 进度），提示保持显示并回到可点态 |
| disabled（超出重建窗口） | 按钮禁用，`title` 给出与工具栏入口一致的拦截原因；提示文字仍如实说明现状 |

## 复用组件与布局模式

- 复用：`AppButton`（`variant="secondary"` `size="sm"`，`loading` / `disabled`）、`Icon`（`mdi:alert-circle-outline`，与 `KeyEventMarkerActions` 错误提示同款线性图标）；确认走既有 `useConfirm`（`DailyReportReader.handleRegenerate` 内）。
- 不新增 `App*` 外壳：提示本体是状态块（`role="status"`），不是控件；唯一可交互元素是 `AppButton`。不新增裸 `<button>`（`primitives-contract.test.ts` 基线只降不升）。
- 布局：沿用阅读台既有 `reader` 三栏，不改栏宽与溢出策略；提示块在正文列内全宽，左对齐文案 + 右侧按钮同行，窄屏（≤720px）按钮折到文案下一行左对齐。
- 颜色只用 token：浅底 `--color-warning-subtle`、左侧 2px 竖线 `--color-warning`、文字 `--color-warning-text`；不写字面色值、不加感叹符号；正文级小字。
- 文字职责：只承担「状态结论」+「动作标签」，不写机制科普（不说 embedding / unmatched / 质心）。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| I1 | 未归属分区的报告级提示（状态结论 + 恢复入口） | `panel` | `dialog`, `drawer`, `popover` | `open`（P4：要在保留阅读上下文的前提下呈现，不夺焦；它是正文流里的独立块） |
| I2 | 「重新生成这天」（整份覆盖） | `dialog` | `popover`, `inline-edit` | `open`（P3：整份覆盖属破坏性操作，需二次确认——复用既有确认框，不新增） |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 未归属分区数量 N | `派生 count(report.sections where topic_match_confidence == 'unmatched')` | 数据来自 `api GET /daily-reports/:id`（`front/app/api/dailyReports.ts` `getDailyReportDetail`）；复算：抽一份日报，提示里的 N 与 `select count(*) from daily_report_sections where report_id = <id> and topic_match_confidence = 'unmatched'` 一致 |
| 「重新生成这天」可用性 / 拦截原因 | `派生 regenerateBlockedReason`（既有） | 复用阅读台既有守卫（重建窗口 / 进行中），本 change 不产生新数据 |

## 验收映射

- `front/app/features/tags/components/daily-report/dailyReportMagazine.test.ts`：`countUnmatchedSections` 只数 `topic_match_confidence === 'unmatched'`，`persistent_topic_id` 为空但非 unmatched（如关注物化分区）不计。
- `front/app/features/tags/components/daily-report/DailyReportUnmatchedNotice.test.ts`：count > 0 渲染 `role="status"` 与数量文案、点击 emit `regenerate`；count = 0 不渲染；`regenerating` → 按钮 loading + disabled；`blockedReason` → disabled 且 title 为原因。
- `front/app/features/tags/components/KeyEventMarkerActions.test.ts`：`suppressUnownedNote` 为 true 且无 marker 时不渲染 `.ke-detail__note`，按钮仍禁用且 title 保留；为 false 时维持现状。
- `front/app/features/tags/components/daily-report/DailyReportTopicSection.test.ts`：unmatched 分区的线索行收到 `suppress-unowned-note=true`，普通分区为 false。
- `front/app/features/tags/components/DailyReportReader.test.ts`：日报含 unmatched 分区时正文列第一个子节点是 `[data-testid="unmatched-notice"]`；不含时不存在。
- 实机（后端恢复、12-18 日本新闻日报重新生成前）：打开该日报，1440×900 与 720 宽两档各截一张图，核对提示位置、按钮可点、线索行无重复说明；证据在 `ui-verification/report.md` 建账。
