## Context

见 `proposal.md` 的 Why。实现前需要知道的三条现状约束：

1. `POST /api/daily-reports/generate` 已是完整的「窗口内指定日期 + 指定板块整份重建」：异步起 goroutine 返回 `job_id`，同日重跑走 `SaveReport` 的 upsert + 事务级 advisory lock，泳道归属由同一条管线里的 `assignAndUpdateTopics` 重算。**生成端点不需要任何改动**。
2. 重建窗口下界 = `today - retention_days`（默认 7，可由 `ai_settings` 覆盖），判定在 `IsDateOutsideRebuildWindow`；前端目前没有任何窗口天数副本，但 `GET /daily-reports/gaps` 响应已下发 `retention_days`。
3. 生成进度只通过 WS（`daily_report_progress` / `daily_report_done`）广播，没有任务表也没有 `GET /jobs/:id`。既有消费者 `useDailyReportProgress` 没有归属过滤，多入口并存后必须按 `job_id` 过滤，否则会和定时任务串台。

另一条不可忽视的数据语义：整份覆盖重建后 `report_annotations.section_id` **不重映射**（`repository/margin_notes_repository.go` 注释明确），旧批注会降级成 quoted_text 匹配。这是确认框文案必须说清的风险。

还有一条已验证的时序陷阱（2026-12-02 诊断）：质心刷新排在 `SaveReport` 提交**之后**，而泳道判定在保存**之前**。所以「改首义 → 重生成一次」用的仍是旧质心，第二次才生效——这正是用户 12-01 案例里「改了首义也修不好」的直接原因。

## Goals / Non-Goals

**Goals:**

- 阅读页与板块控制台都能对「窗口内的历史日期」触发单板重建，且参数取自真实渲染日期/选中日期，不取自今天。
- 触发链路与既有「生成日报」共用同一 API、同一把后端闸、同一套 WS 进度，不新增后端端点与状态。
- 用户在任何提交前都能看到「会整份覆盖 + 批注可能错位」和「窗口下界」，超窗不靠后端 400 才发现。

**Non-Goals:**

- 不新增「只重算泳道归属」的轻量路径（那需要后端新能力，见 Open Questions）。
- 不做全板/多板批量重建面板。
- 不改生成算法、泳道阈值、LLM 提示词。
- 不引入任务表、任务历史页或服务端 job 查询接口。

## Decisions

### D1. 复用既有 generate 端点，后端零改动

- **结论**：前端只调用 `POST /api/daily-reports/generate {date, board_id}`；窗口守卫、互斥闸、覆盖写全部沿用服务端现有实现，不新增任何 route/handler。
- **落点**：`backend-go/internal/topicgraph/handler/daily_report_handler.go:triggerGenerateDailyReport`
- **取舍**：否掉「新增一个 `/daily-reports/:id/regenerate` 语义端点」——它只会把同一套守卫复制一遍，还多一个会和 `daily_report_interface` 契约分叉的入口；也否掉「走调度器 `TriggerNowWithDate`」——全板作用域 + 占调度器 `isExecuting`，不适合按板重建。

### D2. 阅读页入口独立于空态生成逻辑

- **结论**：在 `DailyReportReader.vue` 新增 `handleRegenerate()`，日期取 `reader.selectedDetail.value.period_date`，板块取 `props.boardId`；不复用 `generateForDesk()`（它读 `props.initialDate || deskToday`，翻期后会取错日期）。
- **落点**：`front/app/features/tags/components/DailyReportReader.vue:generateForDesk`
- **取舍**：否掉「改造 `generateForDesk` 让空态和重生成共用」——空态语义是「这一天还没有日报，生成它」，重生成语义是「覆盖已有日报」，两者的确认与错误处理不同，合在一起会让空态误弹覆盖确认。

### D3. 完成判定走 WS 事件 + `job_id` 归属过滤

- **结论**：触发后记录返回的 `job_id`；监听 `daily_report_progress` / `daily_report_done`，只处理 `job_id` 匹配的事件；收到该 job 的终态（或该 board 的 `status === 'completed'`）后调 `reader.loadReports()` 刷新正文与页边注。WS 断连时退化为按 5s 轮询 `getDailyReportDetail` 直到 `period_date` 对应报告 `status === 'completed'` 且 `updated_at` 变化，避免「事件丢了按钮永远 pending」。
- **落点**：`front/app/composables/useDailyReportProgress.ts`
- **取舍**：否掉「纯 5s 轮询」——生成通常 1-3 分钟，轮询会在整段时间里持续打 API，且无法区分是不是自己触发的任务（同样会串台）；否掉「不做完成检测、只提示已触发」——用户的真实诉求是「重跑完直接看到新内容」。

### D4. 窗口下界取 `retention_days`，不硬编码 7

- **结论**：控制台对话框打开时调一次 `getDailyReportGaps()`，用响应里的 `retention_days` 算 `min = today - retention_days`；接口失败时不给具体天数，只保留通用文案「早于保留窗口的日期由服务端拒绝」。阅读页当前日期若已越过下界，入口直接禁用并说明原因。
- **落点**：`front/app/api/dailyReports.ts:getDailyReportGaps`
- **取舍**：否掉「前端常量 7」——`ai_settings` 的 `tag_edge_retention_days` 可被改，硬编码会在改配置后给出错误的可选范围；也否掉「每次点击都让后端算」——现成响应已经带了这个字段。

### D5. 控制台沿用既有生成对话框，只补预填 props

- **结论**：`DailyReportGenerateDialog.vue` 增加 `initialDate?: string` 与 `initialBoardId?: number` 两个可选 prop（缺省仍为 `todayKey()` / 全部板块），对话框内部 `selectedDate` / `selectedBoardId` 用它们初始化；`BoardConsoleShell` 打开对话框时传当前 `selectedDate` 与当前 `boardId`。入口**复用既有对话框**（不新开第二个对话框、不加右键菜单）；控制台顶栏另加一枚「重生成 MM/DD」按钮，打开同一个对话框、同一套确认与请求口径。
- **落点**：`front/app/features/tags/components/DailyReportGenerateDialog.vue:selectedDate`
- **取舍**：否掉「矩阵日期格右键菜单」——会在既有矩阵交互范式外新增一种入口形态，且移动端/触屏不可用；否掉「复制一个只服务历史日期的对话框」——两份日期与进度逻辑会立刻分叉。

### D6. 覆盖确认统一走 `useConfirm` 危险弹窗

- **结论**：阅读页与控制台在目标日期已有日报时，提交前都用 `useConfirm({ danger: true })`，文案包含「整份覆盖 + 页边注/人工锚定可能错位」；取消不发请求。
- **落点**：`front/app/features/tags/components/console/BoardRadarStatusBlock.vue:submitGenerate`
- **取舍**：否掉「只在阅读页加确认、控制台沿用无确认」——同一个破坏性动作两个入口两种安全口径；否掉「在对话框内联一段警示文字代替确认」——既有 `daily-report-interface` 契约要求二次确认，「危险样式弹窗」是已 pin 的交互模式。

### D7. 刷新用既有 `loadReports()`，页边注按既有 session 重拉

- **结论**：完成事件后调用 `reader.loadReports()`（会替换 section id 集合），页边注按现有实现重新拉取；不做「保留旧 section id」的兼容层。
- **落点**：`front/app/features/tags/components/DailyReportReader.vue:openLatestReport`
- **取舍**：否掉「只刷新正文、不碰页边注」——section id 已被重建替换，不重拉会显示上一版批注与悬空锚点；否掉「重映射旧批注到新 section」——后端没有该能力，属本 change 范围外。

## Risks / Trade-offs

- **[重跑可能修不好归类]** 若 12-01 的根因是候选池没有对应 topic、或辅助标签约束在分组前拦掉，同样的输入重跑仍是 0 → 确认框与结果提示不承诺「一定能改好」；诊断结论写进 `explore-findings.md`，必要时另开 change 修归类逻辑。
- **[重建丢批注锚点]** 覆盖后旧 `section_id` 悬空，批注降级为文本匹配 → 确认框提前告知；刷新后按既有降级路径展示，不新增状态。
- **[WS 事件串台 / 丢失]** 定时任务与手动任务同时广播进度 → 所有消费按 `job_id` 过滤；断连超时后降级轮询，按钮不会永久 pending。
- **[全局闸被占用]** 定时日报正在跑时手动入口会拿到 409 → 原样展示后端错误并恢复按钮，不自动重试（避免用户在不知情时排队烧 LLM 额度）。
- **[LLM 成本]** 每点一次都是整板单日的完整重算 → 入口只在单板单日、且必须过确认；不提供「一键全部重跑」。
- **[时间口径]** 用户机器时区与服务器可能不同 → 日期一律用 `period_date`（服务端日期字符串），不做客户端时区换算；默认值仍用 `todayKey()`（本地日）只在「没有选中日期」时使用。
- **[立即重算与在途日报并发]** 修正提交后立即重算质心，可能与正在跑的日报生成（用旧质心判定、结束时再刷新）交错 → 质心刷新本身按话题串行、幂等，且 `SaveReport` 的 post-commit 刷新会再算一次；最终值一致，但某一次在途日报可能仍用旧锚点，UI 不承诺「修正会改变正在生成的那一份」，只承诺下一次触发生效。
- **[生效徽标语义变更]** 去掉「次日日报生效」会让老用户短暂困惑 → 随本 change 在 flow 文档与 `lane-correction-surface` 同步说明，不做双语义并存。

### D8. 首义/归属修正提交后立即重算受影响话题质心

- **结论**：`SetTopicAnchorFromSections` 与归属变更（detach/attach）仍在事务内只写数据与 `centroid_pending_recompute=true`；**事务提交成功后**立即调用 `RefreshBoardCentroids(boardID, []{affectedTopicIDs})`（该函数会重算并条件清标记），失败则保留标记等待下一次日报生成重试。`effective_from` 从 `next_report` 改为 `immediate`。
- **落点**：`backend-go/internal/topicgraph/repository/daily_report_topic_repository.go:SetTopicAnchorFromSections`
- **取舍**：否掉「不改时序，只在 UI 上标『次日生效』」——用户改完首义的诉求是「马上重跑一天看效果」，次日生效等于入口白做；否掉「在写事务内直接算质心」——违反既有「事务内不重算」约束，且聚合查询要走事务外连接；否掉「前端在提交后额外调 recompute 端点」——两次请求之间存在竞态，且全板重算成本远大于单话题。

### D9. 生效徽标去掉次日语义

- **结论**：修正工作面顶部徽标组 SHALL NOT 再出现「次日日报生效」；`LaneConstraintScope` 的块头徽标同步去掉次日语义；`dailyReports.ts` 里 `effective_from` 的类型注释与测试 fixture 从 `next_report` 改 `immediate`（响应字段保留，值变化）。徽标组的**最终措辞**由工作面草稿化改造统一（现为「保存后生效」，非草稿态的即时生效项为「立即生效」），本 change 只拥有「去掉次日语义」这一条。
- **落点**：`front/app/features/tags/components/console/BoardComposeOverlay.vue`
- **取舍**：否掉「保留『次日日报生效』但只标注在首义旁」——徽标是结论型组件，留一枚已无对象的徽标会直接误导；否掉「改成『质心已重算』」——用户关心的是修正是否生效，不是内部计算步骤。

## Migration Plan

- 纯前端上线，无数据迁移、无配置变更、无 API 兼容性问题。
- 发布方式：按仓库惯例构建静态产物铺到 `backend-go/frontend/` 并重启后端（`bash scripts/dev/deploy-frontend.sh`）。
- 回滚：撤掉前端改动重新构建即可；后端与数据不受影响（已重生成的日报无法自动回滚，但属用户主动确认的覆盖）。

## Open Questions

- 是否值得后续增加「只重算泳道归属、不重跑文案」的轻量端点：能显著降本，但要后端在 `assignAndUpdateTopics` 上开口子并保证 section 文案不失效。留待本 change 上线后按实际重跑频率决定，不阻塞当前实现。
- 质心立即重算后，「命中计数」是否也应该同步重算一次（目前仍由下一次日报生成维护）：本次不动，避免把算法所有权与人工修正混在一起。
