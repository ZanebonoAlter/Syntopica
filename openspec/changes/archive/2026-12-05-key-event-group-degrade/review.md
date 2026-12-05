# 关键事件逐组降级 — 审查报告

2026-12-04。审查范围：proposal、minor UI 合同、`workshop-board-console` delta、design、tasks，以及两份实现文件和两份测试的未提交 diff。结论：名义场景已经实现，但**短标题组触发硬约束时，算法仍可能先撤掉可显示的长标题，最后变回整行收起**。建议先修 R-1 再验收。

## High

### R-1 2026-12-04【High】便宜但必败的组会拖走能完整显示的组
- **状态**：已修复（候选排序加入 `keyEventGroupFailsAlone` 前置；新增 R-1 回归用例；spec/design/UI 合同同步为「独排即放不下最优先」）
- **位置**：`front/app/features/tags/components/console/keyEventLayout.ts:695-719`；契约 `openspec/changes/key-event-group-degrade/specs/workshop-board-console/spec.md:7,33-37`。
- **问题**：候选全按成本排队，循环只删不恢复。一个单独也放不下的低成本组，会让前面高成本、原本放得下的组先被删掉；最后所有候选都被删掉，触发整行收起，违背「放得下的组不连坐」。
- **证据**：直接执行仓库纯函数：1000px 行，12/01 为 4×260px（成本 1088，独排 4 层且无穿线），12/02 为 5×80px（成本 460，独排 5 层）；结果为 `degradedDates=[12/01,12/02], collapsed=true, placements=[]`。另一个反例：420px 行，高成本组 3×240px 可放，低成本组 2×310px 单独即穿线，同样整行收起。当前单测只覆盖「坏组恰好最贵」。
- **建议**：把独排即失败的组先判为不可放，只对剩余组间的空间竞争应用成本降序，并在 spec 中明确这一优先级、加上述两种回归用例。

## Medium

### R-2 2026-12-04【Medium】单个自然宽超过行体的标签被误判为可放
- **状态**：已修复（`keyEventBandLayoutFits` 增加 `left < 0 || left + width > bodyWidth` 越界判定；新增「标签自然宽 > 行体」回归）
- **位置**：`front/app/features/tags/components/console/keyEventLayout.ts:399,667-670`。
- **问题**：旧摆位函数只钳制左缘，新 `fits` 未校验标签右缘；单标签不穿组内线也不超层，因此不降级，却无法在行体内完整显示。这是沿袭的几何缺口，不是本次新增的截断样式。
- **证据**：直接执行纯函数：192px 行、1 条自然宽 500px 的标签，返回右缘 500px、`degradedDates=[]`、`collapsed=false`，违背 delta 的「贴右缘不越界」。
- **建议**：在降级判据校验 placement 的左右边界，对超宽组走降级而非截字，并增加「标签自然宽大于行体」回归。

### R-3 2026-12-04【Medium】固定 72px 门槛不能保证节点始终不越列
- **状态**：已修复（门槛 72→88px；`.kev-cell` 加 `container-type: inline-size`，`@container (max-width: 96px)` 收缩字号与点尺寸；不引入 overflow/省略号）
- **位置**：`front/app/features/tags/components/console/KeyEventTimelineView.vue:1289,2400-2447`。
- **问题**：点阵和数字胶囊都按内容自然宽渲染，而点阵门槛是固定像素、日期字体用 `rem`；放大文字时视觉节点可侵入邻列。
- **证据**：Chromium 隔离夹具提取实际节点 CSS，默认 16px 根字号下，64px 列的 5 条数字回退宽 42.59px，72px 列的 5 点宽 57.38px，均不越界；32px 根字号下，72px 列的同款五点宽 78.73px，64px 列的 `★99` 回退宽 88.95px。未部署、未在实机页面复测。
- **建议**：按日期与计数节点真实宽度择形态，并为数字回退仍超宽的情况提供不侵邻列、可通过悬停或卡片读全的表现。

### R-4 2026-12-04【Medium】若干用例改坏了也不会红
- **状态**：已修复（补：宽列 6 条退 `★6`、64px 列 5 条不点阵、title 全量 6 行与中间条、普通节点单事件 title、降级组 1 节点 0 引线、先降级再点进全量卡片、`crossesGroupLabel` 触发降级、R-1/R-2 纯函数回归）
- **位置**：`front/app/features/tags/components/console/KeyEventTimelineView.test.ts:225,1834-1927`；`front/app/features/tags/components/console/keyEventLayout.test.ts:604-661`。
- **问题**：主路径测试确实能抓「重回整行撤掉」和「宽列 5 条不画 5 点」，但关键边界未被护住。
- **证据**：宽列只检 5 点，未检 6 条失败回退；64px 盒宽用例用 9 条，点数本已超限，不能证明 72px 门槛；`offsetWidth` 是模拟值，点阵还直接回 `NODE_WIDTH`，无法发现真实 CSS 越界。`title` 只查第一和最后一条，漏中间或换行错误照绿；降级组仅 `find` 节点和查 `d0` 无标签，未验该组恰好 1 个节点及零引线。卡片用例从选中日直接挂载且只验首条，不能证明「先降级 → 点击 → 当日全量」。纯函数降级用例亦未锁 `crossesGroupLabel` 是拒绝条件。
- **建议**：补宽列 6 条、5 条在 64/72px 的边界、浏览器实测盒宽、精确断言全标题行与节点/标签/引线 ID，以及先降级再点进全量卡片和仅穿线触发降级的用例。

### R-5 2026-12-04【Medium】规划制品没通过严格校验，且关键分支没写成同一口径
- **状态**：已修复（长 Requirement 拆为 MODIFIED + ADDED，`--strict` 通过；proposal 补 `diagrams: none` marker；design 补 `## 核心逻辑（伪代码）` 与 R-1 两级排序；spec/UI U5 统一为「选中日不参与标签降级」；补「列宽 <88px 也退回数字」与「降完即收起」分支）
- **位置**：`openspec/changes/key-event-group-degrade/proposal.md:1-3,13-14`；`openspec/changes/key-event-group-degrade/design.md:19-55`；`openspec/changes/key-event-group-degrade/specs/workshop-board-console/spec.md:3-13`；`openspec/changes/key-event-group-degrade/tasks.md:5,27,47-51`。
- **问题**：delta、design D2、UI U5 和 tasks 写「选中日组最后降」；代码直接排除选中日组，且卡片是其固定承接，不存在最后一次降级。delta 只允许点数超限回退数字，实际列宽 <72px 也回退；proposal 也漏了这一分支。proposal 缺 `diagrams` marker，design 有成本公式但缺 `## 核心逻辑（伪代码）`；tasks 的末三节齐全，但 1.1 也漏掉「全部降完且空布局通过仍算收起」。
- **证据**：`openspec validate key-event-group-degrade` 通过并报 Requirement >500 字符警告；加 `--strict` 退出 1。实现的选中日排除见 `keyEventLayout.ts:695-697`，数字回退见 `KeyEventTimelineView.vue:1289-1291`，空布局收起见 `keyEventLayout.ts:713-719`。marker 和伪代码规范见 `docs/reference/standard/shared/doc-authoring.md:44-55`。
- **建议**：将规范统一为「选中日不参与标签降级、卡片承接」及「点数或列宽超限回退」，补齐 marker、可推演反例的伪代码及实际函数落点，把长 Requirement 的细节拆入 Scenario 后重跑 strict。

## Low

### R-6 2026-12-04【Low】未降级的同日多节点也改成了同一份 tooltip
- **状态**：已修复（模板改为 `node.showCount ? nodeTitle(...) : 单事件 title`；新增普通节点 title 用例）
- **位置**：`front/app/features/tags/components/console/KeyEventTimelineView.vue:1308,1697,1824,1933`。
- **问题**：三处模板对所有节点调用按日 `nodeTitle`；即使同日多个事件各有节点、标签和引线，每个节点悬停文案也不再指出自己对应的哪一条。这超出「只改降级组」且与 UI 合同「放得下不变」不符。
- **证据**：四条同日事件能排满 4 层而不降级，但四个节点传入同一个 `projection,date`，生成相同的四行标题；旧模板读取 `node.event.titleSnapshot`。
- **建议**：仅合并计数节点用当日全标题；普通事件节点保留单事件 `title`。

## 核对通过与验收范围

- **终止和兜底**：已核对，无无限循环发现。一次初排，随后最多每候选一次重排；watch 依赖输入而非布局输出。实测仅选中日时无候选、空布局通过且不收起；全部候选降完且空布局通过仍收起；给 `maxRounds:1` 时仍 `!fits` 则收起（生产未传此限）。有效输入下默认降完所有非选中日组后已无 placement，不会残留 `crossesGroupLabel`；未耗尽前 `fits` 显式拦截穿线，R-1 是先删错组而非漏拦截。
- **既有 MUST**：标题仍按自然宽渲染、未引入省略号（几何越界另见 R-2）；列宽公式 `max(64, 可用宽/日数)`、上下带合计 4 层、选中日不出标签均已核对，无发现。卡片矩形逐行传入且每轮重排继续做下带避让，无发现。confirmed 限制来自原板级只读查询（`backend-go/internal/topicgraph/repository/key_event_markers.go:635-639`，未执行数据库查询），前端取数/窗口未改，无发现。
- **接线**：`rowNodes` 的 `collapsed / degradedGroup / !dayFitsNodes` 可同时命中，但单一 OR 只合并一次；第三项仅表示列内容不下多个节点，不等于撤标签，归带从同一列心接线。部分降级的日期已从布局输入移除，`rowLabelViews` 测量结束后按 placement 过滤，`rowLeaders` 只遍历 placement；全收起时两者不显示。活跃 / 休眠 / 其他三处均已同步点阵、点击、title。卡片从选中日事件投影取全量，不读 `degradedDates`，已核对，无发现；点击全量回归测试缺口见 R-4。
- **交互**：64px 列不会渲染点阵，默认字号的数字回退实测未越列；缩放边界见 R-3。Chromium DOM 实测 `title` 保留换行；原生 tooltip 能表达多行，但显示长度和键盘/触屏可达性不是 HTML 属性能保证的，未验证实机视觉提示；点击卡片仍是读全的路径。
- **逐条 Decision 落点**（以下文件位于 `front/app/features/tags/components/console/`）：D1 文件可定位，实际符号 `keyEventLayout.ts:688 layoutKeyEventBandsWithDegrade`，组件入口 `KeyEventTimelineView.vue:878 runLabelLayout`，不是清单的 `recomputeLayouts`；D2 未列落点，实际是 `keyEventLayout.ts:638 keyEventGroupCost` 与 `:695` 排序；D3 旧 `:1099` 不再命中，实际 `KeyEventTimelineView.vue:1117 rowCollapsed`；D4 旧行号不命中，实际 `rowNodes:1277`、`nodeTitle:1308` 和模板 `:1697/:1824/:1933`；D5 未列显式落点，`rowCardEvents:749` 与 `keyEventLayout.ts` 的 `computeKeyEventRequestDays` / `projectKeyEventDays` 均存在；D6 未列显式落点，原 `layoutKeyEventBands:423` 本体未变、两个测试文件存在，但「逐像素一致」不能涵盖 R-6 的悬停行为。清单 `degradedDatesFor` / `rowLeaderPaths` 实际是 `rowDegradedDates` / `rowLeaders`。
- **制品其余部分**：`ui-impact: minor` 与域 marker 合法；minor UI 四节及 Interaction Decisions / Data Provenance 齐；delta 的 WHEN/THEN 具备可验证条件；tasks 尾部测试/文档/验证三节齐全。上述结构项已核对，无发现。tasks 的部署、实机验收未勾，目录内未见 `ui-verification/report.md`，本次不部署。
- **实测命令**：`cd front && pnpm test:unit keyEventLayout KeyEventTimelineView KeyEventLabel --maxWorkers=2`：3 文件、182 测试通过；`cd front && pnpm test:unit KeyEventTimelineView --maxWorkers=2 -t '收起'`：19 通过、104 跳过；范围内 `git diff --check` 通过；严格 spec 校验结果见 R-5。仅写本报告，不改产品代码或部署。

状态说明：仓库门禁只接受 `待处理` 等封闭词，本报告用 `待处理（open）` 表示 brief 中的 open（`scripts/harness/review-trace.sh:48`）。

## 目标对账

- G1：到了
  - 依据：`/tmp/kev-verify-5.png` 中 LLM 生态行显示 3 条完整标题（智谱 GLM-5.4 / DeepMind HFE / 大模型密集发布）；`KeyEventTimelineView.test.ts` 的「逐组降级」describe 守住「只降放不下的那一组，其余照常保留」。
- G2：到了
  - 依据：`/tmp/kev-verify-5.png` 中 12.01 节点正下方列出 2 条完整标题；`ui-verification/report.md` A-8 记录 DOM 实测（宽 250 / 高 48 / 2 行）。
- G3：到了
  - 依据：`/tmp/kev-verify-5.png` 列表顶与轴带下缘同高、右缘与卡片列留 8px；`keyEventLayout.test.ts`「与卡片列横向相交 → 先左移到卡片左侧」与「卡片左侧也放不下 → 才压到卡片下方」两条路径。
