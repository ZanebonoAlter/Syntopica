## 1. 阅读页重生成入口 → G1 G3

- [x] 1.1 在 `front/app/features/tags/components/DailyReportReader.vue` 新增 `handleRegenerate()`：日期取 `reader.selectedDetail.value.period_date`、板块取 `props.boardId`，提交前用 `useConfirm({ danger: true })` 弹「整份覆盖 / 批注可能错位 / 可能无变化」确认，取消不发请求；确认后调 `generateDailyReport({date, board_id})` 并把 `job_id` 存起来 —— 验证：新增的阅读页测试用例里「取消不发请求」「确认后参数为当期日期」两条断言通过
- [x] 1.2 在 `.drm-toolbar` 增加「重新生成这天」按钮（`data-testid="reader-regenerate"`），仅在 `reader.selectedDetail.value` 非空时渲染，pending 态 disabled 且文案为「正在重新生成…」—— 验证：组件测试断言空态无该按钮、有日报时有且可点、pending 时 disabled
- [x] 1.3 实现完成检测：监听 `daily_report_progress` / `daily_report_done` 且仅处理 `job_id` 匹配的事件；收到终态后 `await reader.loadReports()` 刷新正文与页边注；WS 超时（60s 无事件）降级为 5s 轮询 `getDailyReportDetail` 直到该 `period_date` 报告 `status === 'completed'` 且 `updated_at` 变化 —— 验证：测试里模拟 job_id 不匹配事件不触发刷新、匹配的终态事件触发 `loadReports`
- [x] 1.4 错误映射：409（全局闸占用）与 4xx 超窗文案原样 `notify.error(response.error)`，并把按钮恢复为可点；请求成功但生成失败走既有终态 toast —— 验证：测试用例覆盖 409 后按钮可再次点击、错误文案透出

## 2. 控制台按选中日生成 → G2

- [x] 2.1 `front/app/features/tags/components/DailyReportGenerateDialog.vue` 增加可选 props `initialDate?: string` / `initialBoardId?: number`，`selectedDate` / `selectedBoardId` 用它们初始化（缺省保持 `todayKey()` / `null`=全部板块）—— 验证：`DailyReportGenerateDialog.test.ts` 断言传入 initialDate 时输入框预填该日期、未传时仍为今天
- [x] 2.2 对话框打开时调 `getDailyReportGaps()` 取 `retention_days`，给 `AppInput type="date"` 设 `min = today - retention_days`；接口失败时不显示具体天数，仅保留「早于保留窗口的日期由服务端拒绝」文案 —— 验证：测试 mock gaps 返回 `retention_days: 7` 时 `min` 为 7 天前；mock 失败时无 `min` 且文案不出现具体天数
- [x] 2.3 对话框提交前若目标 `(date, board)` 已有日报（「全部板块」批量一律确认），先走 `useConfirm` 危险确认（与阅读页同文案口径），取消不发请求 —— 验证：测试断言已有日报时取消不调用 `generateDailyReport`
- [x] 2.4 `front/app/features/tags/components/console/BoardConsoleShell.vue` 打开 `DailyReportGenerateDialog` 时传 `:initial-date="selectedDate"` 与 `:initial-board-id="boardId"`；`completed` 事件后仍走既有 `refreshConsole()` —— 验证：`BoardConsoleShell.integration.test.ts` 断言选中 12-01 后打开对话框预填 12-01 与当前板块
- [x] 2.5 `BoardConsoleHeader.vue` 新增「重生成 MM/DD」按钮（`data-testid="console-generate"`，仅在选中日非空时渲染），`BoardConsoleBody` / `BoardConsoleShell` 透传 `selectedDate` 与 `@generate`；集成用例改为点击该按钮打开对话框 —— 验证：`pnpm test:unit features/tags/components/console/BoardConsoleShell.integration.test.ts --maxWorkers=2` 全绿

## 3. 首义/归属修正立即生效 → G1 G2

- [x] 3.1 `backend-go/internal/topicgraph/repository/daily_report_topic_repository.go` 的 `SetTopicAnchorFromSections`：事务提交成功后立即调用 `RefreshBoardCentroids(topic.SemanticBoardID, []uint{topicID})`，失败只记日志（保留 pending 标记）；返回的 `EffectiveFrom` 改为 `immediate`（同步改常量与 handler 注释）—— 验证：`cd backend-go && go test ./internal/topicgraph/repository ./internal/topicgraph/handler` 通过，且新增用例断言提交后 `centroid_pending_recompute=false` 且 `centroid` 已按新首义变化
- [x] 3.2 归属变更路径（单条 detach/attach、`detach-date`）同样在事务提交成功后立即对受影响话题调 `RefreshBoardCentroids`；改挂时来源与目标两条都刷新 —— 验证：`go test ./internal/topicgraph/repository` 用例断言两话题标记已清、质心已变
- [x] 3.3 前端跟随语义变更：`front/app/api/dailyReports.ts` 的 `effective_from` 注释从 `next_report` 改 `immediate`；`BoardComposeOverlay.vue` 徽标组删掉「次日日报生效」；`LaneConstraintScope.vue` 块头徽标改「立即生效」；既有测试 fixture 与断言同步（工作面草稿化后徽标最终措辞为「保存后生效 / 立即生效」，见 `lane-correction-surface` delta）—— 验证：`pnpm test:unit features/tags/components/console/BoardComposeOverlay.correction.test.ts features/tags/components/console/LaneConstraintScope.test.ts --maxWorkers=2` 全绿

## 4. 测试 → G1 G2 G3

- [x] 4.1 新建 `front/app/features/tags/components/DailyReportReader.regenerate.test.ts`，覆盖：按钮出现条件（空态/有日报）、取消不发请求、确认后 `generateDailyReport` 参数为 `{date: period_date, board_id}`、job_id 不匹配事件不刷新、匹配终态触发 `loadReports`、409 恢复可点 —— 验证：`pnpm test:unit features/tags/components/DailyReportReader.regenerate.test.ts --maxWorkers=2` 全绿
- [x] 4.2 扩展 `front/app/features/tags/components/DailyReportGenerateDialog.test.ts`，覆盖 initialDate/initialBoardId 预填、窗口 `min` 边界、已有日报覆盖确认 —— 验证：`pnpm test:unit features/tags/components/DailyReportGenerateDialog.test.ts --maxWorkers=2` 全绿
- [x] 4.3 扩展 `front/app/features/tags/components/console/BoardConsoleShell.integration.test.ts`，覆盖选中历史日期打开对话框的预填与板块 —— 验证：`pnpm test:unit features/tags/components/console/BoardConsoleShell.integration.test.ts --maxWorkers=2` 全绿
- [x] 4.4 后端新增/修改用例覆盖「提交后立即重算」与失败保留标记 —— 验证：`cd backend-go && go test ./internal/topicgraph/repository ./internal/topicgraph/handler` 通过

## 5. 文档 → G1 G2 G3

<!-- doc-impact: flow, api -->

- [x] 5.1 更新 `docs/reference/flow/daily-report.md`：在「代码入口」补阅读页重生成入口与控制台预填入口的 file:symbol；在「业务约束与不变量」补一条红线：重生成 SHALL 在提交前告知整份覆盖与批注锚点失效、窗口下界以 `retention_days` 为准 —— 验证：`bash scripts/harness/doc-impact.sh verify --change add-daily-report-regenerate-entry` 无缺失域
- [x] 5.2 更新 `docs/reference/flow/topic-graph.md`「话题质心」节：首义/归属修正的生效时机从「次日」改为「提交后立即重算质心」，并说明一次性 `recompute-topic-centroids` 端点仍是存量修复入口 —— 验证：`grep -n "立即" docs/reference/flow/topic-graph.md` 命中对应段落
- [x] 5.3 更新 `docs/reference/api/daily-reports.md`：`effective_from` 从 `next_report` 改 `immediate`，副作用段补「提交后立即重算质心、失败保留标记」—— 验证：`grep -n "next_report" docs/reference/api/daily-reports.md | wc -l` 输出 0
- [x] 5.4 归档时在 `docs/reference/flow/daily-report.md` 的「变更溯源」表补一行指向本 change 归档目录（另补 `semantic-board.md` / `topic-graph.md` 两行）—— 验证：`grep -rn "add-daily-report-regenerate-entry" docs/reference/flow/*.md` 命中 3 行

## 6. 验证 → G1 G2 G3

- [x] 6.1 `cd backend-go && golangci-lint run ./... && go vet ./...` —— 期望：0 error
- [x] 6.2 `cd backend-go && go test ./internal/topicgraph/repository ./internal/topicgraph/handler ./internal/topicgraph/service` —— 期望：全部通过
- [x] 6.3 `cd backend-go && go build ./...` —— 期望：构建成功
- [x] 6.4 `cd front && pnpm lint` —— 期望：0 error
- [x] 6.5 `cd front && pnpm exec nuxi typecheck` —— 期望：无类型错误
- [x] 6.6 `cd front && pnpm test:unit features/tags/components/DailyReportReader.regenerate.test.ts features/tags/components/DailyReportGenerateDialog.test.ts features/tags/components/console/BoardConsoleShell.integration.test.ts features/tags/components/console/BoardComposeOverlay.correction.test.ts features/tags/components/console/LaneConstraintScope.test.ts --maxWorkers=2` —— 期望：全部通过
- [x] 6.7 `cd front && pnpm build` —— 期望：构建成功
- [x] 6.8 `bash scripts/dev/deploy-frontend.sh` —— 期望：静态产物铺到 `backend-go/frontend/`、后端重启后健康检查通过
- [x] 6.9 手工/agent-browser 走查 12-01：阅读页点「重新生成这天」→ 确认 → 进度结束 → 正文更新；控制台选中 12-01 预填正确、10 天前日期不可选；改一次首义后徽标不再称「次日日报生效」—— 期望：证据写进 `openspec/changes/add-daily-report-regenerate-entry/ui-verification/report.md`（实机覆盖到的条目见 report.md 的 A-1~A-4、A-6；「10 天前日期不可选」与「改首义后徽标」当时未走到实机动作，由组件/后端测试覆盖，边界在 report.md 的 A-5、A-7 里写明）
- [x] 6.10 `bash scripts/harness/check-standards.sh` —— 期望：无新增失败段
- [x] 6.11 `bash scripts/harness/doc-impact.sh verify --change add-daily-report-regenerate-entry` —— 期望：无缺失域

## 7. Review → G1 G2 G3

- [x] 7.1 派 `code-review` 子线程对照 delta spec 与 intent 目标审「制品 + 实现 diff」，重点抓「写了但没生效」（质心是否真在事务提交后立即重算、重生成是否取当期日期与当前板块、完成检测是否按 job_id 匹配、超窗/409 文案是否原样透出、是否越界改了生成算法）—— 验证：意见按 High/Medium/Low 落 `openspec/changes/add-daily-report-regenerate-entry/review.md` 建账（零发现写显式「审毕无发现」声明行）
- [x] 7.2 review 意见逐条处置：High/Medium 必须修复或写明「已采纳/误报丢弃」理由，`## 目标对账` 三条目标按 intent.md 逐条写「到了 / 没到」（没到必带理由行）—— 验证：`bash scripts/harness/review-trace.sh openspec/changes/add-daily-report-regenerate-entry` 退出码 0、`bash scripts/harness/intent-check.sh openspec/changes/add-daily-report-regenerate-entry --phase archive` 退出码 0
- [x] 7.3 R-1/R-2/R-7/R-8/R-9 制品侧修完：delta 与主 spec 现状对齐（徽标条款按「保存后生效」、归属变更两段契约贴回、场景标题去「次日」、touched ∪ pending 口径贴回）、design 与 proposal 措辞同步、flow 文档与 Go 注释去「次日」残留 —— 验证：`openspec validate add-daily-report-regenerate-entry --strict` 无 error
- [x] 7.4 R-3/R-4/R-5/R-6/R-10 前端侧修完：超窗禁用提交 + 窗口下界说明、已有日报查不准即确认、对话框按 `job_id` 过滤进度、确认文案补「人工改判不回放」、重建后强制重拉页边注 —— 验证：`cd front && pnpm test:unit features/tags/components/DailyReportGenerateDialog.test.ts features/tags/components/DailyReportReader.regenerate.test.ts features/tags/components/console/BoardConsoleShell.integration.test.ts --maxWorkers=2` 全绿（5 文件 94 条）
