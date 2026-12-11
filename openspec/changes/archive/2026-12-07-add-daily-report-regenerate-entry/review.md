# review · add-daily-report-regenerate-entry

审查范围：change 制品（proposal.md / design.md / specs/*/spec.md / tasks.md / ui-design.md / ui-verification/report.md）与实现 diff（commit `7510ae8b`「feat(daily-report): 支持按日重生成并立即应用泳道修正」），
对照 delta spec 与 `intent.md` 的 G1/G2/G3 与「不做」N1/N2/N3。审查方式：`code-review` 子线程只读审查 + 主线程复核，
后端 `internal/topicgraph/{repository,handler,service}` 测试、前端日报组件测试实跑。

### R-1 2026-12-07【High】lane-correction-surface 的徽标契约已被后续提交推翻，归档即写入矛盾

- **状态**：已修复
- 问题：delta 写「顶部常驻『立即生效』『无需保存』两枚徽标」，但工作面已改成草稿 + 显式保存（现实现只有一枚「保存后生效」），主 spec 里也已有「草稿与显式保存」条款。归档会把这段同步进主 spec，主 spec 自相矛盾且与实现不符；连带 `tasks.md` 3.3、`ui-verification/report.md` A-5 变成失实记录。
- 修复：delta 改写成现状条款（修正模式徽标 = 「保存后生效」、SHALL NOT 再渲染「次日日报生效」）；`tasks.md` 3.3 / 6.9、`ui-design.md` D 行与验收条目、`ui-verification/report.md` A-5、`design.md` D9 同步改成与现状一致。

### R-2 2026-12-07【Medium】lane-ops delta 整块替换时丢了「归属变更」需求的两段既有契约

- **状态**：已修复
- 问题：delta 的 MODIFIED 少了「端点 SHALL 为 `PATCH /api/daily-reports/sections/:id/assignment`……批量移除端点 `POST /api/daily-reports/topics/:id/detach-date`」与「加回的边界口径（幂等 200 / 无 embedding 写 NULL / 校验顺序）」两段，归档后主 spec 会丢对外端点契约与幂等口径。
- 修复：两段原文贴回 delta（`specs/lane-ops/spec.md`）。

### R-3 2026-12-07【Medium】控制台对话框不拦超窗日期，白走一趟才吃 400

- **状态**：已修复
- 问题：对话框只用 `retention_days` 给日期输入设 `min`，提交按钮不看窗口；控制台日期轴 14 天 > 重建窗口 7 天，8–14 天前的日子照样能提交（先过危险确认，再被后端 400）。违反红线 76「超窗日期 MUST 不可选或直接禁用并说明原因，MUST NOT 发起必然被服务端拒绝的请求」与 intent G2。
- 修复：对话框在已知窗口下禁用「开始生成」并显示「所选日期早于窗口下界（YYYY-MM-DD），无法重建」；控制台顶栏「重生成 MM/DD」同步 disabled + title/aria 说明；窗口天数未知时不猜、不拦（交给后端守卫）。覆盖用例见 `DailyReportGenerateDialog.test.ts` 与 `BoardConsoleShell.integration.test.ts`。

### R-4 2026-12-07【Medium】「已有日报先确认」fail-open + 硬编码 7 天窗口

- **状态**：已修复
- 问题：目标日报查询失败 → `return false` → 不弹确认直接覆盖；`days = (retentionDays ?? 7) + 1` 硬编码 7，窗口被 `ai_settings` 调大时旧日报查不到 → 静默覆盖。违反 delta spec「SHALL NOT 静默覆盖」。
- 修复：改用 `GET /daily-reports/today?date=` 精确查目标日的板块列表（不再按天数窗口回看）；查不到 / 查失败 / 窗口未知一律按「可能有既有日报」处理 → 先弹危险确认，取消不提交。

### R-5 2026-12-07【Medium】对话框的 WS 进度没按 `job_id` 过滤

- **状态**：已修复
- 问题：`useDailyReportProgress()` 未传 scope，`jobId` 只用于显示；定时任务的 `daily_report_done` 会把 `done` 拉起 → 提前 `emit('completed')`，控制台停在旧数据。违反红线 76「生成中 MUST 按 `job_id` 过滤 WS 进度」。
- 修复：对话框传 `{ jobId }` 作用域（与阅读页同款），后端 `daily_report_progress` / `daily_report_done` 均带 `job_id`，过滤安全；覆盖用例断言「别人的 job 终态不触发 completed」。

### R-6 2026-12-07【Medium】二次确认文案少说一条红线要求的风险

- **状态**：已修复
- 问题：红线 76 要求文案说明「整份覆盖、页边注锚点失效降级为文本匹配、人工改判不回放、可能无变化」，实现只覆盖前两项与「可能无变化」，缺「当天的人工改判（移除 / 加回）重建后不会回放」。
- 修复：阅读页与生成对话框两处文案补该句；delta spec（`daily-report-interface` 的 ADDED 与 MODIFIED 两条）同步要求这条文案。

### R-7 2026-12-07【Low】delta 丢了「touched ∪ pending」刷新口径，场景标题仍写「次日」

- **状态**：已修复
- 问题：主 spec「人工修正的派生值刷新时机」里的「质心刷新 SHALL 覆盖『当日 touched 话题』∪『`centroid_pending_recompute=true` 的话题』」在 delta 中被删（与 topic-graph 红线 23 冲突）；另有两处场景标题仍叫「次日生效 / 次日重算」，与正文相反，归档会原样进主 spec。
- 修复：口径贴回（挂在「失败由下一次日报生成重试」那条下）；场景标题改为「写入后质心落库后立即重算」「修正后受影响话题立即重算」。

### R-8 2026-12-07【Low】design.md D5 与实现自相矛盾；域声明偏窄

- **状态**：已修复
- 问题：D5 写「不新增按钮、不加右键菜单」，而 tasks 2.5 / ui-design 入口 B / 实现都新增了顶栏「重生成 MM/DD」按钮；`constraint-domains` 只写 `daily-report`，但本 change 改了 topic-graph 域的质心时序与该域 flow 文档。
- 修复：D5 结论改成「复用既有对话框 + 顶栏另加一枚按钮打开同一对话框」；域声明补 `topic-graph`。

### R-9 2026-12-07【Low】残留「次日生效」表述与失实的验收记录

- **状态**：已修复
- 问题：`docs/reference/flow/semantic-board.md` 仍写「首义仍只由左栏发起（次日生效）」；`daily_report_topic_repository.go` 的注释仍写「recomputed on the next daily report」；`ui-verification/report.md` A-2 引用的确认文案已随 R-6 变化，6.9 的勾选口径也宽于实机证据。
- 修复：flow 文档改「落库后即重算质心（旧的次日生效语义已废）」；Go 注释改「提交后立即重算」；A-2 与 A-5 文案同步，6.9 写明哪些条目实机覆盖、哪些由测试覆盖。
- 刻意未动：`openspec/specs/frontend-interaction-contract/spec.md` 与 `docs/reference/standard/frontend/interaction.md` 里的徽标例子（「立即生效」「次日生效」）——那是「界面只放结论型徽标、不放解说句」的**形式**举例，不是对当前徽标的断言；改它要另开 change 走 delta，不在本 change 范围内。

### R-10 2026-12-07【Low】页边注未随重建刷新（移交项，落为本 change 内修）

- **状态**：已修复
- 问题：`useMarginNotes` 只在 `reportId` 变化时重拉；同日整份覆盖后 report id 不变 → 页边注与正文高亮停留在上一版。红线 76 与 delta 场景都要求「就地刷新正文与页边注」。
- 修复：`finishRegenerate` 在重取列表与详情后强制 `marginNotes.load(true)`；回归断言「自己的 job 终态后批注接口被再次调用」。

### R-11 2026-12-07【Low】WS 静默 60s → 5s 轮询兜底路径缺测试

- **状态**：已驳回
- 理由：该路径依赖真实定时器 + 报告详情接口桩（轮询判定靠 `updated_at`/section 指纹变化），组件测试里稳定复现成本高、收益低；实现本身与阅读页同款且已在 6.9 实机走查中验证过正常路径。留作后续测试欠账巡检项，不阻塞本次归档。

## 审毕无发现（审查范围：后端质心时序与阅读页主链路）

- 后端质心时序：`SetTopicAnchorFromSections`、`detachSection`、`reassignSection`（来源 + 目标两条都刷）、`attachSection`、`DetachTopicSectionsByDate` 全部在事务提交成功后才重算；失败保留 `centroid_pending_recompute`；`effective_from` 全线 `immediate`。
- 阅读页 G1/G3：日期取 `selectedDetail.period_date`、板块取 `props.boardId`；进度按 `job_id` 过滤；超窗禁用并说明；409/4xx 原样透出、按钮恢复；WS 静默 60s 降 5s 轮询；窗口下界与后端 `IsDateOutsideRebuildWindow` 同口径。
- 不做项 N1/N2/N3：未碰生成算法与泳道归类逻辑，无跨板块批量入口，无绕窗路径。

## 目标对账

- G1：到了
- G2：到了
- G3：到了
