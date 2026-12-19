<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 入口与变更

- 入口：设置页 →「AI 健康状态」tab（`front/app/features/settings/components/SettingsSectionAiHealth.vue`），现有一节 `AppSectionHeader「AI 健康状态」` + 文末 `<DegradationPanel>`。
- 变更：在 `<DegradationPanel>` 之后新增一个小节「调用日志记录」：标题一行 + 说明一行（「只影响日志明细（失败与降级始终记录），不影响统计数字。」）+ 一个下拉（`AppSelect`，三项：仅失败与降级 / 抽样记录成功（1/10）/ 全量记录；标题图标用图标子集已有的 `mdi:text-box`）。改选即保存，不设「保存」按钮。
- `DegradationPanel.vue` 本体不改：spec「观测块 SHALL NOT 提供任何写操作」保持成立，写操作放在它外面的新小节。

## 受影响状态

- loading：进入 tab 时随 `GET /api/ai/settings` 一并取当前模式；未返回前下拉禁用并显示占位（`AppSkeleton` 单行），不闪默认值。
- success：下拉显示当前模式；改选成功后**不做任何提示**（即时保存的统一规则，见 `standard/frontend/theming.md`「保存反馈与破坏性确认」），下拉停在生效值、请求在途时 `disabled`。
- error：读取失败 → 下拉禁用 + 「重试」`AppButton`（ghost, sm）；保存失败 → 下拉回滚到改选前的值 + `useNotify().error(后端文案)`。
- empty：不适用（开关三个值之一必有其一）。

## 复用组件与布局模式

- 布局：沿用 `SettingsSectionAiHealth.vue` 现有单栏 section 堆叠（contained 模式，不另写自由宽度）；新小节与上方观测块之间用既有 section 间距。
- 组件：`AppSectionHeader`（title + description）、`AppSelect`（统一控件外壳，禁原生 `<select>`）、`AppButton`（重试）、`AppSkeleton`（加载占位）。不新增基础组件。
- 数据：`useAIAdminApi().getSettings()` / `.saveSettings({ ai_call_log_success_mode })`（`front/app/api/aiAdmin.ts` 扩字段）。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| L1 | 改选即保存（inline 即时生效），不走「编辑 → 保存」两步 | inline-edit | 单独的「保存」按钮；改选后不保存的中间态 | pinned |
| L2 | 保存失败回滚到改选前值并 `useNotify().error` | inline-edit | 成功提示；失败后下拉停在未生效的值；自写行内错误文案 | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 下拉当前值 | api GET /api/ai/settings（`ai_call_log_success_mode`） | off / sampled / all |
| 改选写入 | api POST /api/ai/settings（`ai_call_log_success_mode`） | 非法值后端 400 |

## 验收映射

- 组件测试：`front/app/features/settings/components/SettingsSectionAiHealth.test.ts` 新增三例——① 设置接口返回 `sampled` 时下拉显示「抽样记录成功」；② 改选为 `all` 时调用 `saveSettings({ ai_call_log_success_mode: 'all' })`；③ 保存 reject 时下拉回滚并出现「保存失败」文案。
- 人工/浏览器验证：`ui-verification/report.md` 建账——1440×900 与 1920×1080 两档下新小节位于观测块下方、下拉可用、改选后刷新页面值保持。
