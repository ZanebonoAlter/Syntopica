<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 入口与入口变更

两个入口的位置和打开方式都不变，只改名字和内容：

- **修正工作面右栏动作区按钮**：文字「辅助标签」→「辅助标签与主体词」，徽标 = 约束条数 + 主体词数 + 别名数；点开仍是 `AppDialog size="md"`。
- **新建泳道左栏面板**（`LaneConstraintScope`，恒为草稿态）：块头「辅助标签」→「辅助标签与主体词」；折叠块内在约束列表下方新增「主体词」区。

弹窗 / 面板里的变更：

- 「必须 / 偏好」模式按钮各包一层 `AppTooltip`，悬停给一句口径。
- 新增「主体词」区：区头带 tooltip；一个纯文本输入框（占位「输入一个词，如：DeepSeek」）+「主体词 / 别名」切换 + 「添加」，回车等同「添加」；下方是主体词与别名的合并列表（别名行带「别名」小标），每行可移除，未保存行标「未保存」。
- 修正工作面弹窗里，主体词区在每次保存成功后多出一行反馈（逐词状态徽标 + 一行汇总）。
- 约束输入框的占位文字里不再出现「主体词」字样。

## 受影响状态

| 状态 | 现在 | 改后 |
| --- | --- | --- |
| 弹窗读取中 / 读取失败 | 骨架 / 错误 + 重试 | 不变（主体词与约束一起读取，失败整窗同一套错误态） |
| 弹窗空态 | 「尚未设置辅助标签。」 | 「尚未设置辅助标签与主体词。」 |
| 弹窗正常·无主体词 | 无此区 | 主体词区只显示输入表单与空列表，不写空态长句 |
| 草稿未保存 | 约束行标「未保存」 | 主体词 / 别名行同样标「未保存」；右栏顶部「保存 · N」把主体词变更计入 N |
| 保存中 | 按钮进行态 | 不变 |
| 保存失败 | 失败项保留在草稿并提示 | 不变（主体词项同样保留并提示） |
| 反馈·正常 | 无 | 主体词区头下一行「近 30 天命中 X / 可判定 Y 段」；每行徽标「命中 N 段」 |
| 反馈·命中率低 | 无 | 行徽标「命中率低」，tooltip 放后端给的提示原文 |
| 反馈·无法评估 | 无 | 汇总行「暂无法评估」，行徽标同；**不显示 0%** |
| 校验失败（空词 / 超过 100 字 / 超过 30 个 / 与已有词重复） | 无 | 输入框下方内联一行错误，不弹窗、不 toast |
| 新建面板·草稿 | 只有约束 | 主体词表单与列表同为草稿，随「保存」一起建泳道；不显示反馈 |

## 复用组件与布局模式

沿用 `AppDialog size="md"`、`AppInput`、`AppButton`、`AppTooltip`（悬浮提示一律用它，不用原生 `title`）、现有行列表与「必须 / 偏好」切换按钮的写法。不新增组件、不改布局模式、不加自由宽度。新增控件一律 `AppButton` / `AppInput`，不写裸 `<button>`。无需原型。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 主体词与别名共用一个纯文本输入 + 「主体词 / 别名」切换 + 添加；回车等同添加 | dialog | 不得复用约束那套标签搜索下拉（主体词可以是「dsh」这类不是标签的写法）；不得要求先搜到标签才能添加 | pinned（用户 2026-12-09 选「建泳道时一起填」并确认主体词是「或」） |
| D2 | 口径说明只放 tooltip：必须「含这个词的内容才进这条泳道；配多条时每条都得沾」；偏好「两条泳道打平时优先选这条，不拦内容」；主体词「有效标签里含任一主体词或别名，才算这条泳道的内容」；别名「主体词的其它写法，和主体词一样算命中」 | dialog | 不得写成常驻说明句；不得出现「不影响生命周期 / 只影响吸附 / 重心」 | pinned（口径经用户 2026-12-09 对账） |
| D3 | 反馈只在保存成功后出现，文案取后端 `hint` 原文；无法评估时写「暂无法评估」 | inline-edit | 不得把无法评估显示成 0%；不得为了「打开即看命中率」在打开时发保存请求 | proposed |
| D4 | 新建泳道时主体词随建泳道一次提交，建完不显示反馈 | panel | 不得在泳道建好后再补发一次保存；不得留下「有泳道无主体词」的半成品 | pinned（用户 2026-12-09 选「建泳道时一起填」） |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 既有主体词 / 别名 | api `GET /api/daily-reports/topics/:id/constraints` 的 `subject_terms` / `subject_aliases` | 字段现成，按 snake_case 读 |
| 保存主体词 / 别名 | api `PUT /api/daily-reports/topics/:id/constraints`（`subject_terms` + `subject_aliases` + **完整约束集**） | 接口对 `constraints` 是全量覆盖，不传即清空，所以必须整集带上 |
| 命中率反馈 | api 同一 PUT 响应的 `term_feedback` | 只在保存后 |
| 新建泳道提交 | api `POST /api/semantic-boards/:id/persistent-topics/manual` | 本 change 新增可选 `subject_terms` / `subject_aliases` |
| 徽标计数 | 派生 约束条数 + 主体词数 + 别名数 | 关窗后同步 |
| 四条 tooltip 文案 | none（needs-approval：静态文案，口径已在对话中经用户确认） | 不请求接口 |

## 验收映射

- 组件测试：`front/app/features/tags/components/console/LaneConstraintDialog.test.ts`（主体词添加 / 切换别名 / 回车 / 移除 / 校验内联错误 / 保存后逐行与汇总反馈 / 无法评估不显示 0% / tooltip 文案）、`LaneConstraintScope.test.ts`（新建面板草稿上报含主体词与别名、占位文字不含「主体词」）、`BoardComposeOverlay.correction.test.ts`（按钮文字与计数、回执文案、mock 形状）。
- composable / API 测试：`front/app/features/tags/composables/useLaneCorrection.test.ts`、`useInlineCompose.test.ts`、`front/app/api/dailyReports.test.ts`。
- 真实页面：打开 #2888 的辅助标签弹窗看到既有主体词 DeepSeek 与别名（截图留 `ui-verification/report.md`），新建一条泳道时填主体词并确认落库。
