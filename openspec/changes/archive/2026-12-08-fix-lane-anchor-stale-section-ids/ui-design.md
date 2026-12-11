<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# UI 设计契约 · 失效节点可见与剔除

> 档位 **minor**：在既有「泳道修正工作面」结构与交互模式内，增加一处状态展示与一个单步操作；不新增页面、面板、弹窗或导航，不改信息架构与布局模式。

## 入口与入口变更

| 入口 | 位置 | 本次变更 |
| --- | --- | --- |
| 泳道修正工作面 | 版块控制台 `/tags/<boardId>` → 点泳道行「编辑」 → `BoardComposeOverlay.vue`（修正模式） | **入口不变**。工作面右栏「挑选首义」「保存 · N」「逐项回执」位置与形态全部保持 |
| 挑选首义弹窗 | 工作面右栏「挑选首义」按钮 → `LaneAnchorPickerDialog.vue`（既有 `AppDialog size="lg"`） | **弹窗内新增一块只读提示区**（失效节点清单 + 一键剔除），位于既有「首义来源」只读块之后、筛选区之前。不新开弹窗、不新开面板 |
| 保存回执区 | 工作面右栏逐项回执（`data-testid="lane-correction-receipts"`） | **回执文案变化**：首义项成功时追加「已剔除 N 个失效节点」；归属项失败时文案点名「该节点已被日报重生成替换」 |

## 受影响状态

| 状态 | 是否受影响 | 表现 |
| --- | --- | --- |
| loading | 否（读取态由既有区块承担） | 失效节点区只在读出结果后出现；读取在途与读取失败由上方既有「首义来源」只读块显示（同一个 `getTopicAnchor` 请求，不重复给第二个「读取中…」与第二个重试按钮） |
| empty | 是（新增） | `dropped_section_ids` 为空数组时**整块不渲染**（不留空白、不显示「无失效节点」这类占位句） |
| error | 否（读取态由既有区块承担） | 同 loading：读取失败与重试由既有「首义来源」只读块承担（`AppButton variant="ghost" size="sm"` 的重试形态） |
| success | 是（新增） | 剔除动作是草稿级操作（不写库），成功后提示条即时收敛为「已剔除 N 个失效节点，首义范围已更新」；不弹二次确认 |

既有四态（首义来源读取、候选加载、保存中、回执）行为不变。

## 复用组件与布局模式

- **布局模式**：既有 `workspace`（泳道修正工作面为全屏工作台，左右两栏；本次不动布局模式与栏宽）。
- **弹窗**：复用既有 `AppDialog size="lg"`（挑选首义弹窗），**不新建弹窗、不写自由宽度**。
- **组件**：新增提示区只用既有 `AppButton`（`variant="ghost" size="sm"` 的重试/剔除动作）与既有 `lap-source` 块样式族（同一套只读区排版），不引入新基础组件。
- **提示**：失效节点的保存反馈走既有逐项回执区；草稿级提示沿用既有 `notifyWarn` / `notifySuccess` 通道。

## 验收映射

| 契约条目 | 验证方式 | 落点 |
| --- | --- | --- |
| 失效节点区在空态不渲染 | 组件测试 | `front/app/features/tags/components/console/LaneAnchorPickerDialog.test.ts` |
| 失效节点区列出被剔除的 id | 组件测试 | 同上（新增用例） |
| 一键剔除把失效 id 移出弹窗预勾集 | 组件测试 | 同上（新增用例） |
| 保存时草稿里的已消失节点被剔除并回执说明 | 组件测试 | `front/app/features/tags/composables/useLaneCorrection.test.ts`（新增用例） |
| 读端点回显不含悬空 id、悬空 id 单列 | 后端用例 | `backend-go/internal/topicgraph/repository/daily_report_anchor_test.go` + `daily_report_anchor_read_ext_test.go` |
| 写端点剔除失效 id、跨版块仍致命 | 后端用例 | `backend-go/internal/topicgraph/repository/daily_report_anchor_test.go` |
| 实机走查（打开工作面 → 挑选首义 → 剔除 → 保存） | agent-browser 或人工验证，建账 | `openspec/changes/fix-lane-anchor-stale-section-ids/ui-verification/report.md` |

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| UI-1 | 失效节点提示区放在既有「挑选首义」弹窗内，紧随「首义来源」只读块 | `dialog` | 不新开面板（`panel`）、不新开抽屉（`drawer`）——弹窗内已有只读来源区与候选列表的上下文，分散到别处会让人对不上「哪几个节点没了」 | pinned |
| UI-2 | 剔除失效节点是弹窗内的单步草稿操作，点击即从预勾集移除，不做二次确认 | `dialog` | 不弹二次确认弹窗（草稿级操作，尚未写库）、不设「危险操作」确认 | pinned |
| UI-3 | 「已剔除 N 个失效节点」写在工作面既有的逐项回执行里 | `panel` | 不只用 toast（toast 会随时间消失，回执区是本工作面的既有回执载体）、不新增独立提示条组件 | pinned |
| UI-4 | 弹窗内失效节点条目按「id + 已失效」两行呈现，不展示标题占位 | `inline-edit` | 不显示「节点不存在」之类的空标题、不给失效节点编造标题或日期 | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 失效节点 id 清单 | `api GET /daily-reports/topics/:id/anchor` | 新增字段 `dropped_section_ids`；留痕里指向已删除小节的 id |
| 当前首义节点集 | `api GET /daily-reports/topics/:id/anchor` | `section_ids`，已剔除悬空 id |
| 首义来源结论与来源节点 | `api GET /daily-reports/topics/:id/anchor` | `anchor_origin`（`resolved` / `title` / `period_date`） |
| 质心滚动窗口口径 | `api GET /daily-reports/topics/:id/anchor` | `centroid`（窗口大小、α、参与节点数、`degraded`） |
| 候选节点标题与日期 | `表.daily_report_sections.cluster_label` + `board_daily_reports.period_date`（经 `GET /semantic-boards/:id/section-timeline`） | 候选列表与时间线的既有来源，不新增 |
| 保存后被剔除的 id | `api PATCH /daily-reports/topics/:id/anchor` | 响应新增字段 `dropped_section_ids`；回执文案据此生成 |
| 归属失败的失效节点 | `api PATCH /daily-reports/sections/:id/assignment` | 错误文案点名「该节点已被日报重生成替换」，前端据此移出草稿 |

## 明确不做

- 画布上不出现「失效节点卡片」——画布按日期定位节点，失效节点已无日期，画上去会变成无坐标的幽灵卡片。
- 界面不出现「自动替换为最新节点」的动作或按钮——那会做无声的语义替换。
- 界面不出现「批量修复历史留痕」的入口——存量清理是一次性脚本，不是用户日常操作。
- 弹窗内不出现失效节点的标题、日期、所属版块等已不可考的字段——没有就是没有，不拿别的字段顶替。
- 工作面不出现新的面板、抽屉或第二层弹窗。
