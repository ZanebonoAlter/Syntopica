<!-- complexity: complex -->
<!-- ui-impact: minor -->
<!-- constraint-domains: daily-report, topic-graph -->
<!-- intent: pinned -->
<!-- diagrams: full(重生成链路与「提交后立即重算质心」都是跨层时序，两张图比读文字快) -->

## Why

日报重生成的能力后端早就齐了——`POST /api/daily-reports/generate {date, board_id}` 就是「窗口内整份覆盖重建」，7 天窗口、互斥闸、唯一键幂等都有。问题出在前端入口：**只有「当天日报还没生成」的空态才露按钮**。

- 日报阅读页（`/tags/<boardId>/<date>`）只有空态生成按钮，日报一旦存在，页面上就没有任何写操作入口；
- 板块控制台的「生成日报」对话框只从空态按钮打开，日期默认今天；
- 雷达状态块只有「重新生成今日日报」，日期写死 `todayKey()`。

于是遇到「某个历史日的泳道归类错了」——比如 12-01「生成式AI与大模型厂商」的 LLM 生态泳道是 0，阶跃星辰 step5 没被吸进去——用户看完想重跑那一天，界面上找不到任何入口，只能手敲 API 或等第二天的定时任务。看着错的日报却修不了，这是纯粹的可达性缺口。

更糟的是，**即使补上入口，用户当天做的「改首义」也不会生效**（2026-12-02 只读诊断结论，见 `explore-findings.md`）：

- 12-01 那条 Step 5 发布（tag 309784）是 L1 直挂——到「具身智能与世界模型」0.1084、到「LLM 生态」0.1194，L1 命中后不调 LLM，重跑多少次都进不了 LLM 生态，除非 LLM 生态的质心移动；
- 用户 09:43 重设了该话题首义，`centroid_pending_recompute=true` 却一直没被消费；`topicAnchorVec` 优先用 **centroid** 而不是首义；
- 质心重算又排在 `SaveReport` 提交**之后**，即「改首义 → 重生成一次」仍用旧质心判定，要重跑第二次才生效——而前端根本没有「重算质心」入口。

所以这个 change 分成两半：补入口，并让「首义/归属修正」在保存后立即重算质心，保证「改完 → 重跑一次」真的能改判。

## What Changes

- **阅读页新增「重新生成这一天」**：针对当前 URL 的板块 + 日期，复用 `generateDailyReport({date, board_id})` 触发重建；点按钮先弹二次确认（整份覆盖、页边注可能失效、可选范围），确认后才发请求。
- **控制台矩阵新增「重生成选中日」**：日期取当前选中的那天（不再锁死今天），复用同一确认与请求路径；窗口外的日期入口不可用，并说明原因（标签边已回收）。
- **窗口天数取服务端真值**：用 `GET /daily-reports/gaps` 响应里的 `retention_days` 作为可选范围与文案来源，不硬编码 7；超窗提交仍由后端守卫兜底，4xx 文案原样展示给用户。
- **异步跟踪与就地刷新**：触发后用返回的 `job_id` 做归属判断（WS `daily_report_progress` / 或在完成事件后轮询报告详情），完成后刷新正文与页边注；失败、超窗、被全局闸挡住（409）都要有可读提示，按钮进 pending 态防重复点击。
- **修正后质心立即生效**：重设首义、移除/加回归属在事务提交后立即重算受影响话题的质心并清 `centroid_pending_recompute`（不再等「下一次日报生成」）；`effective_from` 从 `next_report` 改为 `immediate`，修正工作面徽标去掉「次日日报生效」这层次日语义（徽标最终措辞随工作面草稿化统一为「保存后生效 / 立即生效」，见 `lane-correction-surface` 的 delta 现状条款）。
- **生成入口复用现有能力**：端点、窗口守卫、互斥闸、覆盖写语义一律复用现有实现，不新增日报生成端点。

## Capabilities

### New Capabilities

- 无（行为挂在既有日报契约下）。

### Modified Capabilities

- `daily-report-interface`: 新增「阅读页按当前日期重生成」与「控制台按选中日重生成」两个入口契约；把既有的「重新生成今日日报的二次确认」泛化为「重新生成指定日期（窗口内）的二次确认」；明确窗口天数由服务端 `retention_days` 下发，以及超窗时前端禁用文案与后端拒绝文案的对应关系。
- `lane-ops`: 首义重设与归属变更的生效时机从「下一次日报生成统一重算」改为「写入事务提交后立即重算受影响话题并清待重算标记」；`effective_from` 改为 `immediate`。
- `lane-correction-surface`: 修正工作面生效徽标去掉「次日日报生效（首义/重心）」的次日语义（徽标组形态已由工作面草稿化改造统一，delta 按现状写「保存后生效」）。

## Impact

- 前端：`front/app/features/tags/components/DailyReportReader.vue`（阅读页入口 + 确认 + 刷新）、`front/app/features/tags/components/console/BoardConsoleShell.vue` 与矩阵相关组件（选中日入口）、`front/app/api/dailyReports.ts`（gaps / 详情复用）、`front/app/composables/useDailyReportProgress.ts`（job 归属过滤）、`front/app/features/tags/components/console/BoardComposeOverlay.vue` 与 `LaneConstraintScope.vue`（生效徽标）。
- 后端：日报生成端点零改动；改动集中在 `backend-go/internal/topicgraph/repository/daily_report_topic_repository.go` 的 `SetTopicAnchorFromSections` 与归属变更路径（事务提交后立即重算质心并清标记），以及 `AnchorEffectiveFrom*` 常量与 handler 响应。
- 数据：同 `(board, date)` 整份覆盖；`report_annotations.section_id` 重建后不重映射，旧批注会降级为引用文本匹配，确认框必须提前说明。
- 文档：`docs/reference/flow/daily-report.md` 的「代码入口」与「业务约束与不变量」节需补重生成入口的说明与红线引用。
