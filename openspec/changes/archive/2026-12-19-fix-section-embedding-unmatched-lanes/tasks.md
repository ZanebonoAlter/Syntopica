# fix-section-embedding-unmatched-lanes · 任务清单

## 1. 后端：section 向量有界重试 → G1

- [x] 1.1 新建 `backend-go/internal/topicgraph/service/daily_report_section_embed.go`：`embedSectionTexts`（调用 + 判定 + 等待 + 重试）、`isRetryableEmbedErr`、哨兵 `errShortEmbedResult`、包级缝 `sectionEmbedRetryBackoffs`（2s / 6s）与 `sectionEmbedSleep`（`ctx.Done()` 优先）；不改 airouter。
- [x] 1.2 `daily_report_orchestrator.go` section 向量调用点改走 `embedSectionTexts`：成功写回逻辑不变；重试耗尽（attempts > 1）打 error 日志（版块 / 尝试次数 / 受影响 section 数 / 后果），上下文取消记 warn，否则保持既有 warn 文案。
- [x] 1.3 回归测试 `backend-go/internal/topicgraph/service/daily_report_section_embed_test.go`（替换 `sectionEmbedSleep` 为计数器，`t.Cleanup` 还原）：首次成功 1 次 0 等；可重试失败后成功 2 次 1 等；不可重试 1 次 0 等；连续可重试失败 3 次 2 等（2s、6s）后返回错误；向量数不足（含 `(nil, nil)`）视同可重试；等待中 ctx 取消立即返回且不再调用；review 后补：`%w` 包装与 `errors.Join` 穿透、多绑定任一可重试即重试、`no_response` 可重试。

## 2. 前端：报告级提示 → G2

- [x] 2.1 `front/app/features/tags/components/daily-report/dailyReportMagazine.ts` 新增 `countUnmatchedSections(sections)`（只数 `topic_match_confidence === 'unmatched'`）并在 `dailyReportMagazine.test.ts` 补用例（`persistent_topic_id` 为空但非 unmatched 不计）。
- [x] 2.2 新建 `front/app/features/tags/components/daily-report/DailyReportUnmatchedNotice.vue`（props `count` / `regenerating` / `blockedReason`，emit `regenerate`；`role="status"` + `data-testid="unmatched-notice"`；`AppButton` secondary sm；关注级告警 token，无字面色值、无感叹符号）+ `DailyReportUnmatchedNotice.test.ts`（渲染 / 不渲染 / loading / 禁用 + title / 空串不拦截 / emit / 文案无感叹号 / 样式无字面色值）。
- [x] 2.3 `DailyReportReader.vue` 正文列 `<main class="drm-content">` 第一个子节点挂载提示：`count` 取 `countUnmatchedSections(selectedDetail.sections)`，`regenerating` / `blockedReason=regenerateBlockedReason`，`@regenerate="handleRegenerate"`；`DailyReportReader.test.ts` 补「有 unmatched → 首子节点是提示；无 → 不存在」。

## 3. 前端：unmatched 分区线索行去重 → G2

- [x] 3.1 `front/app/features/tags/components/KeyEventMarkerActions.vue` 新增 `suppressUnownedNote` prop（默认 false）：为 true 时 `hasDetail` 与行内说明的 `v-if` 都不含无归属说明；按钮禁用与 title 不变；`KeyEventMarkerActions.test.ts` 补两向用例。
- [x] 3.2 `front/app/features/tags/components/daily-report/DailyReportTopicSection.vue` 向 `KeyEventMarkerActions` 传 `:suppress-unowned-note="section.topic_match_confidence === 'unmatched'"`；`DailyReportTopicSection.test.ts` 补 unmatched / 普通分区两向断言。

## 4. Review → G1

- [x] 4.1 派 `code-review` 子线程聚焦 review（本 change 制品 + diff：重试边界、ctx 取消、提示四态、prop 传递是否真的接上），意见按 High / Medium / Low 处置后在 `review.md` 建账（7 条：4 Medium 已修、1 Low 已修、2 Low 驳回）。

## 5. 测试 → G1

- [x] 后端回归：`cd backend-go && go test ./internal/topicgraph/service/ -run 'SectionEmbed|EmbedSectionTexts|RetryableEmbed' -count=1`（期望 `ok`）。
- [x] 前端单测（只跑受影响文件，树莓派带 `--maxWorkers=2`、参数不带 `--`）：`cd front && pnpm test:unit dailyReportMagazine DailyReportUnmatchedNotice KeyEventMarkerActions DailyReportTopicSection DailyReportReader primitives-contract --maxWorkers=2`（8 文件 172 测试全绿，`primitives-contract` 基线未升）。
- [ ] 实机：打开一份含 unmatched 分区的日报（如 `/tags/2272/2026-10-05`，历史存量 3 个 unmatched 分区），1440×900 与 720 宽两档核对提示位置、按钮状态（该日期已超重建窗口 → 应禁用并给原因）、线索行无重复说明；证据在 `ui-verification/report.md` 建账——**待前端部署后补**（当前静态站仍是旧版产物）。

## 6. 文档 → G1

<!-- doc-impact: flow -->

- [x] `docs/reference/flow/daily-report.md`：「业务约束与不变量」新增约束 80（section 向量有界重试 + 阅读台报告级提示口径）；「代码入口」新增本 change 的后端重试与前端提示入口。
- [x] `docs/reference/flow/topic-graph.md`：核对后无需改动（「无归属新标记返回 400」口径不变，unmatched 仍是 embedding 为空的唯一例外）。
- [x] 归档后按 §12.2 补 flow 变更溯源链接（`docs/reference/flow/daily-report.md`「变更溯源」已补行，含 archive 全名）。

## 7. 验证 → G1

- [x] `cd backend-go && go test ./internal/topicgraph/service/ -run 'SectionEmbed|EmbedSectionTexts|RetryableEmbed' -count=1` → `ok syntopica-backend/internal/topicgraph/service`
- [x] `cd backend-go && golangci-lint run ./internal/topicgraph/service/... && go vet ./internal/topicgraph/service/...` → 零报告
- [x] `cd front && pnpm exec nuxi typecheck` → 本 change 文件 0 errors；整仓仅 1 条在外部文件 `features/home/components/HomeBoardBaysLayer.test.ts(118,50)`（属 rework-home-transport-and-board-bays 在途改动，未动），域外红已记账 test-patrol（`front/typecheck:HomeBoardBaysLayer.test.ts`）
- [x] `cd front && pnpm lint` → 0 errors（5 条 warning 均在外部文件）
- [x] `cd front && pnpm test:unit dailyReportMagazine DailyReportUnmatchedNotice KeyEventMarkerActions DailyReportTopicSection DailyReportReader primitives-contract --maxWorkers=2` → 全部通过
- [x] `bash scripts/harness/doc-impact.sh verify openspec/changes/fix-section-embedding-unmatched-lanes` → 通过（声明 flow，文件 2 个）
- [x] 12-18 日本新闻日报重新生成后（2026-12-19 12:12:19）：`select count(*) from daily_report_sections s join board_daily_reports r on r.id = s.report_id where r.semantic_board_id = 2128 and r.period_date = '2026-12-18' and s.persistent_topic_id is null and s.topic_match_confidence = 'unmatched'` → `0`（读接口核对：3 个分区均 `anchor_hit` / `active`，「关心的话题」区 3 个、「其他动态」0 个）

### 目标对账

- G1：没到
  - 理由：重试代码与回归测试已落地（commit e78fb7c8，含 review 后补的 5 条用例），但在跑的后端启动于 2026-12-19 13:23:23、早于 review 修复落盘（13:24–13:27），最终版要等下次重启后端才生效；用户已决定等其他 change 稳定后统一部署。
- G2：没到
  - 理由：提示与线索行去重已实现，8 个测试文件 172 条全绿；但前端静态站仍是旧产物（用户决定等其他 change 稳定后统一部署），线上看不到，部署后按第 5 节「实机」核对补证据。
- G3：到了
