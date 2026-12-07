<!-- complexity: complex -->
<!-- ui-impact: minor -->
<!-- constraint-domains: topic-graph, daily-report -->
<!-- intent: pinned -->
<!-- diagrams: full(重生成会把小节 id 换掉，人工留痕却把旧 id 存了下来，这条因果链跨「日报生成→留痕→读回显→前端渲染→写回校验」五段，光看文字容易漏掉「为什么用户既看不见也剔不掉」这个死结，画出来才看得清) -->

## Why

日报重跑是**整份覆盖重建**：同一天的那份日报重生成时，旧小节整段删掉、新小节插成**全新的 id**（`daily_report_repository.go` 的 `SaveReport`：先 `Delete` 旧 sections，再 `CreateInBatches` 新行）。而人工泳道修正的留痕（`topic_anchor_overrides.input_summary`）把当时选中的**小节 id 原样存下来**，跨时间持久化。

于是必然出现「悬空 id」，而今天的三处行为凑成了一个死结：

1. **读端点原样回显**（`GetTopicAnchorState` 把留痕 id 直接解析成 `section_ids`），前端把它当草稿基线；
2. **前端渲染时静默丢弃**（`anchorNodes` 找不到标题就 `continue`），所以那个失效节点在界面上**根本不存在**——用户看不见它，也没法在「挑选首义」里取消勾选（勾的是一份看不见的预勾集）；
3. **写端点当成致命错误**（`validateAnchorSectionVectors` 命中「节点 %d 不存在」直接整单拒绝）。

结果：**只要一条泳道的首义里引用过一个会被重跑换号的节点，这条泳道的首义就永久保存不了**——而且失败原因指向一个用户从未见过的 id。

现场实例（2026-12-07 诊断）：泳道「以色列与周边冲突」（topic 2）的首义留痕 id=7 写于 2026-12-02 11:32，含小节 9931；同日 16:41 那份 12-01 日报被重新生成，9931 被删（换成 10070-10076）。当天用户在泳道修正工作面保存，报「节点 9931 不存在」，且无论怎么点都过不去。

这类「引用可能失效」不是偶发脏数据，而是**重跑语义与跨时间留痕之间的结构性矛盾**：重跑每天都在发生，引用每天都在老化。

## What Changes

- **读端点自愈**：`GET /api/daily-reports/topics/:id/anchor` 回显的 `section_ids` 只含**仍然存在**的节点；被剔除的悬空 id 单列到新增字段 `dropped_section_ids`，不再混在「人工选定的节点」里冒充有效节点。
- **写端点容错**：`PATCH /api/daily-reports/topics/:id/anchor` 把「节点不存在」从致命错误改为**剔除并回报**（响应带 `dropped_section_ids`）；**跨版块仍然是致命错误**（那是用户选错，必须报错）；若选中的节点全部失效，返回可读错误而不是 500。
- **归属路径兜住同类症状**：`PATCH /api/daily-reports/sections/:id/assignment` 命中已删除的小节时，错误文案明确指向「该节点已被日报重生成替换」，前端据此把该节点移出草稿并提示，不再无限重试同一个死 id。
- **界面让失效节点可见**：「挑选首义」弹窗内新增失效节点提示区（列出被剔除的 id 与「已随日报重生成失效」结论）+ 一键剔除动作；保存回执区显示「已剔除 N 个失效节点」；保存前用已读到的节点清单核对草稿，把已消失的节点剔出草稿并如实告知。
- **存量核对与修正**：一次性**只读**盘点留痕里已悬空的 id（首义留痕 + 归属留痕；当前分别 1 条历史行 / 0 条）。**按「留痕只追加」红线，历史行不改写**——修正通过追加新留痕体现（现场那条历史行 id=7 已于 2026-12-07 由人工重设追加 id=14 修正；脚本负责核对并报出「最新一行是否仍含失效 id」）。

**不做**（详见 intent.md 与 design.md 的「否决方案」）：不实现「重跑时复用旧小节 id」（会让旧 id 指向另一个节点，静默错指更危险）；不自动把失效节点替换成同日期最新节点；不改重跑的整份覆盖语义。

## Capabilities

### New Capabilities

- 无（行为挂在既有泳道修正与日报重跑契约下）。

### Modified Capabilities

- `lane-ops`: 「人工重设泳道首义」的读写契约补上**失效节点处理**——读端点剔除悬空 id 并单独回报；写端点把「不存在」降为剔除而非整单失败，跨版块仍致命；「泳道节点归属变更」补上已删除小节的可区分错误与前端剔除语义；「人工修正留痕与可追溯」补上留痕引用可能随重跑失效的事实与自愈口径。
- `lane-correction-surface`: 「首义候选范围与版块内挑选」补上失效节点的可见形态与一键剔除动作；「草稿与显式保存」补上草稿里已消失节点的剔除与回执口径。

## Impact

- **后端**：`backend-go/internal/topicgraph/repository/daily_report_topic_repository.go`（`validateAnchorSectionVectors` / `SetTopicAnchorFromSections` / `SetSectionTopicAssignment`）、`daily_report_anchor_read.go`（`GetTopicAnchorState`）、`daily_report_anchor_handler.go` 与 `daily_report_assignment_handler.go`（响应与错误文案）、`daily_report_manual_topic.go`（手动建泳道复用同一套校验，受影响面要一起兜）。
- **前端**：`front/app/features/tags/composables/useLaneCorrection.ts`（基线、失效节点、草稿剔除、回执）、`front/app/api/dailyReports.ts`（`TopicAnchorState` / `TopicAnchorWriteResult` 新增 `dropped_section_ids`）、`front/app/features/tags/components/console/LaneAnchorPickerDialog.vue`（失效节点提示区与剔除动作）。
- **数据**：`topic_anchor_overrides.input_summary` / `section_assignment_overrides.section_id` 里的悬空 id 一次性**只读盘点**（历史行不改写、不删行、不做 UPDATE）；修正以追加新留痕体现。**不新增表、不改表结构**。
- **文档**：`docs/reference/flow/topic-graph.md`（首义/归属留痕的引用失效红线）、`docs/reference/flow/daily-report.md`（重跑导致的人工留痕引用失效）、`docs/reference/api/daily-reports.md`（anchor 端点的 `dropped_section_ids` 字段与错误口径）。
- **关联**：已归档的 `2026-12-07-add-daily-report-regenerate-entry` 引入了重生成入口（也就是本 bug 的触发器）；它已声明「`report_annotations.section_id` 重建后不重映射」，本 change 补上「人工修正留痕同样会悬空」这一半（主 spec 的 `daily-report-interface` 已在该次归档中同步，本 change 不再重复改它）。
