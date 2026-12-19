<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- constraint-domains: daily-report, topic-graph -->
<!-- intent: pinned -->
<!-- diagrams: full(向量失败后「重试几次、等多久、什么时候放弃、放弃后页面上怎么提示」是一条带回退的分支路径，光看文字容易漏掉等待与上下文取消的先后，画出来一眼看清) -->

# fix-section-embedding-unmatched-lanes · 提案

## Why

2026-12-18 日本新闻日报生成时，本地向量服务断连了一次（`ai_call_logs` 23:35:04，`section.embedding` / `network_error` / EOF）。日报把三个分区的文本**一次性**送去算向量，这一批全失败，而代码只记一条告警就继续出报告。没有向量的分区比不了话题质心，直接落 `unmatched`、`persistent_topic_id` 为空——于是整份日报没有「关心的话题」区，8 条线索全掉「其他动态」，每条都成了「无有效话题归属，不能标记」。

这是第一次整份报告级中招（11-18 以来全库 65 个无归属分区里 62 个是设计如此，只有这 3 个是故障），但一旦发生**没有自动恢复、页面上也看不出原因**：唯一的完整恢复路径是重新生成，而页面上只剩一排禁用按钮和一句重复的说明。

调查记录（含调用链 file:line）：`docs/research/daily-report-section-embedding-unmatched/explore-findings.md`。

## What Changes

- **后端 · 向量失败自动重试**：日报生成的 section 向量步骤遇到可重试失败（网络类错误，或返回向量数不足）时，按固定节奏重试——最多 3 次尝试，间隔 2 秒、6 秒；等待期间任务被取消就立刻退出。重试耗尽仍保持现有降级（无向量 → unmatched，日报照常出），但以 error 级日志留痕（版块 / 尝试次数 / 受影响分区数）。路由或配置类不可重试错误不重试。
- **前端 · 报告级提示**：阅读台正文分区列表之前出一条提示，说清有几个分区因向量缺失没归上话题泳道、这些分区暂不能标记关键事件，并给出「重新生成这天」入口（复用既有动作、二次确认、进行中状态与重建窗口守卫）。没有这类分区时不渲染、零占位。
- **前端 · 线索行去重**：这些 unmatched 分区的线索行不再逐条重复「无有效话题归属」说明；标记按钮保持禁用，原因放在按钮 title 里。

不改：泳道归属算法、分区划分规则（关心的话题 / 突发的新话题 / 其他动态）、关键事件「无归属返回 400」的口径、表结构与读接口。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `section-content-embedding`: 新增「Section embedding 瞬时失败有界重试」要求；「内容化生成」「历史回刷」两条既有要求不变。
- `daily-report-interface`: 新增「阅读台未归属分区的报告级提示」要求（含线索行去重）；「日报时间线组件 BoardDailyReportTimeline（报纸布局）」的分区划分规则不变。

`persistent-topic` 无 requirement 变更：unmatched 仍是「embedding 为空」的唯一合法例外（「DailyReportSection 强制归属 PersistentTopic」），无归属新标记仍返回 400（「作用域与来源保护」）。

## Impact

- **后端**：`backend-go/internal/topicgraph/service/daily_report_orchestrator.go`（section 向量调用点）+ 新文件 `daily_report_section_embed.go`（带重试的调用 helper）+ 回归测试。只读 `airouter.ProviderError`，不改 airouter；无表结构、无 API 变更。
- **前端**：`DailyReportReader.vue`（正文列顶部挂提示）、新组件 `daily-report/DailyReportUnmatchedNotice.vue`、`dailyReportMagazine.ts`（unmatched 计数口径）、`daily-report/DailyReportTopicSection.vue`（向线索行动作传「已由报告级说明」）、`KeyEventMarkerActions.vue`（新增一个 prop）。
- **数据**：12-18 日本新闻日报（report 1876）的修复走阅读台「重新生成这天」，不在本 change 代码范围（见 intent G3）。
- **风险**：向量服务整体停摆时，每份日报多等约 8 秒（只在失败路径）；重新生成会重跑聚类与 LLM、内容可能变（按钮沿用既有二次确认）。
- **UI 绑定点盘点**：本 change 不改任何动作的允许性（标记仍禁用、后端仍 400），无 409/门槛类变更。

## 部署后影响 + 需要的操作

- 部署后：向量服务短暂抖动不再让日报整版掉出话题泳道；真没归上时，阅读台顶部会有一条提示和「重新生成这天」按钮，线索行不再满屏重复说明。
- 需要手动做：等本地模型服务（`10.11.12.111:8080/8081`）可达后，在阅读台打开 12-18 日本新闻日报点「重新生成这天」（整份覆盖，会重新聚类）。
- 旧数据：已落库的 unmatched 分区不会被自动改写；不重新生成就一直是现状（提示条会如实说明）。
