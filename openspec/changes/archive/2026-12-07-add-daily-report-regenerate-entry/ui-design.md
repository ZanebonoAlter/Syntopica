<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# UI 设计契约 · add-daily-report-regenerate-entry

本 change 只做「入口可达性」：把后端早已具备的「窗口内指定日期整份重建」能力接到两个用户真实会停留的地方。不新增页面、不新增布局模式、不新造弹层类型，全部复用既有交互模式与组件。

## 入口与入口变更

| 入口 | 位置（现状） | 变更 |
| --- | --- | --- |
| A 阅读页「重新生成这天」 | `front/app/features/tags/components/DailyReportReader.vue` 的 `.drm-toolbar`（日期导航条） | 新增一个按钮，位于「较新一期」与关闭/返回之间。`mode === 'desk'` 与 `mode === 'overlay'` 都显示（两种模式看的是同一天的日报，重生成诉求一致）。文案「重新生成这天」，`data-testid="reader-regenerate"` |
| B 控制台按选中日生成 | `front/app/features/tags/components/console/BoardConsoleHeader.vue`（顶栏）+ `BoardConsoleShell.vue` 打开 `DailyReportGenerateDialog.vue` | 顶栏新增「重生成 MM/DD」按钮（`data-testid="console-generate"`，仅在 `selectedDate` 非空时渲染，点击 `generateOpen = true`）；对话框补 `initialDate` / `initialBoardId` 两个 prop，控制台打开时传当前 `selectedDate` + 当前板块（原来是空态默认 `todayKey()` + 全部板块）。日期输入加 `min`（窗口下界） |
| C 完成后就地刷新 | `DailyReportReader.vue` | 生成完成事件到达后 `reader.loadReports()`；页边注按既有 session 重新拉取。无布局变化 |
| D 生效时机徽标 | `front/app/features/tags/components/console/BoardComposeOverlay.vue`、`LaneConstraintScope.vue` | 徽标 SHALL NOT 再出现「次日日报生效」（次日语义去掉）；首义与归属修正的质心提交后立即重算，徽标跟随真实行为。徽标组的最终措辞随工作面草稿化统一为「保存后生效 / 立即生效」（现实现状） |

入口 A 只在**日报已存在**时出现（`reader.selectedDetail.value` 非空）；空态仍用既有「生成这一天」，两个按钮不同屏出现。

## 受影响状态

- **loading（触发中 / 生成中）**：入口按钮进入 disabled + 「正在重新生成…」；生成中再次点击无效。后端 409（全局互斥闸被定时任务占用）时恢复可点，toast 原样展示后端错误。
- **empty（当天无日报）**：不显示入口 A（沿用既有空态生成按钮）；控制台对话框行为不变。
- **error（超窗 / 请求失败 / 生成失败）**：
  - 超窗：前端用 `retention_days` 把日期 input 的 `min` 限住，并在超窗文案里说明「标签边已按窗口回收」；若仍被后端拒绝，原样展示 `该日期早于标签边保留窗口（N 天）…`。
  - 生成失败：由既有 `daily_report_progress` / 终态通知给出失败 toast，不动页面数据（旧日报保留）。
- **success（重建完成）**：正文、目录、页边注就地刷新。旧批注锚点 `section_id` 会失效，按既有降级路径显示（quoted_text 匹配 → 「原文已变更」）；确认框提前告知，不额外加新状态。

## 复用组件与布局模式

| 复用项 | 用途 |
| --- | --- |
| 既有 `.drm-toolbar` 裸 `button` + `Icon` | 入口 A（与「较早/较新一期」「返回矩阵」同款，不引入新按钮组件） |
| `useConfirm` → `AppConfirmDialog`（`size=sm`，`danger: true`） | 破坏性二次确认，文案范式照抄 `BoardRadarStatusBlock.vue:363` |
| `AppDialog`（`DailyReportGenerateDialog.vue`，既有 `width="400px"`） | 入口 B 的宿主，尺寸与结构本次不动；提交前统一过危险确认（含「全部板块」批量场景） |
| `AppInput type="date"` + `min` 属性 | 日期选择与窗口下界 |
| `AppButton` | 对话框底部「开始生成」保留既有用法 |
| `useDailyReportProgress`（加 `job_id` 归属过滤） | 生成进度展示，复用既有 WS 事件 |
| `bco__effect-badges` / `.lcs-timing` 既有徽标样式 | 只改文字，不新增徽标组件、不改布局 |
| 布局模式 | `split`（阅读台既有三栏：左目录 14rem / 正文 flex / 右页边注 clamp(15rem,17vw,17rem)），桌面 1440×900 与 1920×1080；窄屏既有降级不变。本次不改栏宽、断点、内容宽度 |

窗口下界真值来源：`GET /daily-reports/gaps` 响应的 `retention_days`（`front/app/api/dailyReports.ts:496`），前端不硬编码 7；接口失败时退化为「不显示天数」的通用文案，提交仍由后端守卫裁决。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 阅读页重生成入口的位置与形态：当天导航条内的单步动作按钮，点开危险确认后执行 | `page` | `drawer`, `command` | `pinned` |
| D2 | 破坏性确认（整份覆盖 + 批注可能失效）走全局确认弹窗，取消不发请求 | `dialog` | `inline-edit`, `canvas` | `pinned` |
| D3 | 控制台日期选择与生成入口的关系：矩阵选中日后，由顶栏单步按钮打开生成对话框，预填选中日期与当前板块；不新增日期格右键菜单/浮层 | `page` + `dialog` | `drawer`, `canvas` | `pinned` |

变更来源：用户 2026-12-02 在问答中选定「阅读页 + 控制台日期格」入口与「当前板块当天」作用域。

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 重生成目标日期 | `api GET /daily-reports/:id` → `period_date` | 阅读页取当前渲染报告的日期（优先于 URL 初始日期，避免切期后错位） |
| 目标板块 | 路由参数 `boardId`（`front/app/pages/tags/[boardId]/[date].vue`） | 控制台取当前 `boardId` |
| 窗口下界 / 可选最早日期 | `api GET /daily-reports/gaps` → `retention_days` | 前端以 `today - retention_days` 计算 `min`；失败时只给通用文案 |
| 窗口拒绝原因 | `api POST /api/daily-reports/generate` 4xx 响应 | 原样展示后端 `RebuildWindowRejectionMessage` |
| 生成进度（板块/进度/状态） | `ws /ws` → `daily_report_progress` | 需 `job_id` 归属过滤，避免与定时任务串台 |
| 生成最终计数 | `ws /ws` → `daily_report_done` | 复用既有 `total_saved/total_boards/failed_count` |

## 明确不做

- 不在日报阅读页头部增加日期选择器（日期只来自当前页面，切日期用既有「较早/较新一期」）。
- 不给矩阵日期格加右键菜单、长按菜单或悬浮操作条。
- 不做跨板块批量重生成面板。
- 不在确认框里放「跳过批注警告」或「记住选择」勾选项。
- 不新增「生成任务列表 / 历史任务」页面或抽屉。
- 不在修正工作面新增任何解释性文字（生效机制仍只以徽标表达）。

## 验收映射

- 组件测试（新建）：`front/app/features/tags/components/DailyReportReader.regenerate.test.ts` — 覆盖按钮三态、取消确认不发请求、确认后以 `{date: 当期, board_id}` 调 `generateDailyReport`、完成后调用 `loadReports`。
- 组件测试（扩展既有）：`front/app/features/tags/components/DailyReportGenerateDialog.test.ts` — `initialDate` / `initialBoardId` 预填、`min` 边界、窗口文案。
- 集成测试（扩展既有）：`front/app/features/tags/components/console/BoardConsoleShell.integration.test.ts` — 选中 12-01 后顶栏出现「重生成 12/01」，点击打开对话框且日期预填为 12-01、板块为当前板。
- 组件测试（扩展既有）：`front/app/features/tags/components/console/BoardComposeOverlay.correction.test.ts` — 徽标断言改为不含「次日日报生效」（工作面草稿化后为「保存后生效」）。
- 组件测试（扩展既有）：`front/app/features/tags/components/console/LaneConstraintScope.test.ts` — 块头徽标断言改为「立即生效」。
- 人工验证：`openspec/changes/add-daily-report-regenerate-entry/ui-verification/report.md` 建账 — 打开 12-01 板块日报 → 点「重新生成这天」→ 确认 → 看到进度 → 正文就地更新；再验证 10 天前日期在控制台对话框里不可选（提交按钮禁用 + 窗口下界说明）；改一次首义后徽标不再称「次日日报生效」。
