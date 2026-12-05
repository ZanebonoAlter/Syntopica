# Design — 关键事件逐组降级

> 制品角色：本文件是 **HOW**。契约（做什么）在 `specs/workshop-board-console/spec.md`（delta 已改「关键事件标签布局与横向滚动」）；动机与范围在 `proposal.md`；UI 合同在 `ui-design.md`（minor：四节轻量契约 + 交互决策，不重开原型）。

## Context

- 现行为：`layoutKeyEventBands` 逐组贪心归带，任一组在两带都找不到连续 k 层就 `overflowed`；组件 `rowCollapsed()` 的判据是 `overflowed || crossesGroupLabel || upLayers + downLayers > 4`（`KeyEventTimelineView.vue:1099-1104`），命中后整行标签与引线全部不渲染，节点退化为 `MM.DD ★N`。
- 实测触发场景（版块 1980，14 天档 11/21–12/04，选 12/04）：LLM 生态相关新闻行 5 组、选中日组进卡片后剩 4 组 5 条标签（11/23 宽 ~200px、11/29 ~400px、12/01 两条各 ~250px、12/02 ~330px），列宽 ~110px → 12/01 两条占 2 层，合计 5 层 > 4 → 整行收起。恰好是全场最密最长的一行。
- 约束（不改）：标签自然宽不截断、列宽 `max(64, 可用宽/日数)`、`KEY_EVENT_MAX_LABEL_LAYERS = 4`、`layoutKeyEventBands` 的归带代价与 R-15/R-16 语义、卡片矩形避让、取数窗口。

## Decisions

### D1. 降级决策是纯函数，组件不做「哪组该牺牲」的判断

- **结论**：新增 `layoutKeyEventBandsWithDegrade(groups, bodyWidth, cardRect, opts)` 返回 `{ layout, degradedDates, collapsed }`。组件只读这三个值。
- **落点**：`front/app/features/tags/components/console/keyEventLayout.ts`
- **取舍**：在组件里「试算 → 手动删组 → 重算」被否——组件已有 2400 行、两阶段测量，再塞搜索循环会让可测面继续下沉到 DOM；把降级塞进 `layoutKeyEventBands` 内部被否——该函数被单测直接断言 R-15/R-16，改语义会污染既有用例。

### D2. 降级顺序：组占用成本降序，选中日组最后

- **结论**：候选**排除选中日组**（它本来就不出标签，降级它省不出层数，还会把该日节点误标成计数盒）。其余组分两级：
  1. **独排即放不下的组最优先**（`doomed`）：几何溢出 / 引线穿组内标签 / 自身条数就超层数上限。这类组留在队列里只会拖垮别人，必须先降。
  2. 其余按 `cost(group) = Σ item.width + KEY_EVENT_LEADER_ELBOW × items.length` 降序。

  每降一组就重跑一次 `layoutKeyEventBands`，通过（`!overflowed && !crossesGroupLabel && 不越行体 && upLayers + downLayers <= maxLayers`）即停。
- **理由**：先降「3 条挤在一天」的组，一次省 3 层；单条且窄的组保留标题——正对「早期日期的单条事件看不见」的抱怨。按日期从新到旧降级被否：那会让 11/23 永远先被牺牲，正是本次要修的现象。纯按成本排序被否（review R-1）：一个 5 条 80px 的必败组成本很低，会排在 4 条 260px 的可显示组后面，先撤掉后者、最后两组全撤。
- **取舍**：按「组内条数」降级被否——一条 400px 的标签比两条 150px 更占地，条数不是成本；按「层序」降级被否——层序是布局结果不是原因。

### D3. 整行收起退化为兜底，判据收敛进返回值

- **结论**：`collapsed = true` 有两种成因（都是「行内已无标签可显示」）：① 所有非选中日组都被降级；② 降完最后一组仍放不下（几何无解）。组件 `rowCollapsed()` 改为读 `layout.collapsed`。
- **落点**：`KeyEventTimelineView.vue:1099`
- **取舍**：保留组件侧 `upLayers + downLayers > 4` 与新的 `degradedDates` 并存被否——两处判据会在「降级后层数恰好 = 4」时打架，必须单一来源。单独「候选降完就 fits」不计收起被否——那行内已无任何标签，`rowUpLayers` 会继续按残留层数定位轴带（实际为 0），语义上就是收起态。

### D4. 降级组渲染：日期前缀 + 计数点阵，悬停列全部标题

- **结论**：
  - 节点内容：`MM.DD` + `n` 个 `span.kev-density-dot`（4px 圆点、gap 2px）；`n > 5` **或列宽 < 88px** 时退回 `MM.DD ★N`（沿用现文本）。列宽不足是并列的回退条件：`rem` 字号放大后 88px 列里的点阵仍可能比列宽还宽，此时靠 `@container (max-width: 96px)` 收缩字号与点尺寸，MUST NOT 用 overflow/省略号裁切（既有契约）。
  - `title` = 当日全部标题换行拼接（`events.map(e => e.titleSnapshot).join('\n')`），不再是第一条。
  - 点击仍写入该日 `selectedDate`（既有行为）。
- **落点**：`KeyEventTimelineView.vue:1642-1662`（三处同构模板：活跃行 / 休眠行 / 其他行，抽成一个 `renderNode` 分支或同款改动）
- **取舍**：自定义 popover 被否——新增弹层通道要处理遮挡、滚动跟随与键盘可达，收益不抵成本；只显示 `★N` 被否——数字读不出密度感，用户反馈的正是「看不见」。

### D5. 卡片与取数零改动

- **结论**：`rowCardEvents(topicId)` 仍按「选中日全部 confirmed 事件」取，不排除降级组；`computeKeyEventRequestDays` / `projectKeyEventDays` 不动。
- **理由**：降级只影响行内标签预算，事件本身一条不丢；spec 已要求「选中日的日聚焦卡片 SHALL 仍能读到当日全部事件」。

### D6. 兼容与回归

- **结论**：`layoutKeyEventBands` 签名与返回不变（新增函数内部调用它）；`degradedDates` 为空数组时行为与现状逐像素一致。
- **护栏**：`keyEventLayout.test.ts` 现有 18 个 describe 全绿 + 新增降级 describe；`KeyEventTimelineView.test.ts` 现有收起用例继续通过（它们构造的都是「全部组都放不下」的极端，仍应收起）。

### D7. 降级组就地展开事件列表（节点下方，自适扩容）

- **结论**：每个被降级的日期在节点下方渲染一块列表：左缘 = 该列左缘 + 4px、顶 = 轴带下缘 + 8px；列表内每条一个 `<span>`，完整标题、`white-space: normal` 允许折行、MUST NOT `text-overflow`。
  宽度优先「内容宽」：`width = max(列宽 − 8, 最长标题实测宽 + 20)`，上限 `bodyWidth − left`；触顶则折行、行高随实测高增长。一根竖引线从节点底缘连到列表首项中心（`keyEventLeaderPath` 的 down 语义，dotX 恒在列表左侧或内部）。
- **落点**：`front/app/features/tags/components/console/keyEventLayout.ts:layoutDegradedLists` + `KeyEventTimelineView.vue` 的 `.kev-degraded-list`
- **取舍**：只留点阵靠悬停被否（用户 2026-12-04 反馈：悬停才知道是什么，等于看不见）；固定「列宽」宽度被否——长标题会折成 4–5 行、行高失控；固定「内容宽 + 横向滚动扩容」被否——多列表会把行体撑爆且与既有 `bodyWidth = 列宽 × 天数` 口径打架。折行是「不截断」与「不越列」之间唯一同时成立的点。

### D8. 多个降级列表的横向分配与下带避让

- **结论**：同一行多个降级组按 x 升序：`left_i = max(列左缘 + 4, prev.right + 8)`；若 `left_i + 最小可读宽(列宽 − 8) > bodyWidth` 则改为垂直堆叠（`top_i = prev.bottom + 8`）。列表矩形 MUST 参与下带避让：`layoutKeyEventBands` 增加可选 `extraObstacles: KeyEventCardRect[]`，下带组与任一矩形相交即改走上带（默认空数组 = 既有行为零变化）。
- **实现补充（2026-12-04 两轮实机反馈）**：**列表与选中日卡片列横向相交时，先左移到卡片左侧**（列表右缘 = `min(卡片左缘 − 8, 节点 x + 4)`，节点仍在列表右端附近，引线竖直或只补一小段横线）；左侧连完整宽都放不下才压到卡片下方。**为什么不再「无条件下移」**：14 天档选中 12/04 时卡片向左翻转盖住 12/01–12/03，无条件下移会把 12/01 的列表挤到离节点 300px 以外、中间隔着整列卡片（用户原话「卡片把列表的空间都占了」）。左移一次后若再撞另一个列表，允许右移；同一位置只左移一次（防「左移 ↔ 右移」震荡）。
- **落点补充**：`layoutDegradedLists(degradedDates, groups, columnWidth, bodyWidth, { topOffset, cardRect, heights })`；`layoutKeyEventBandsWithDegrade` 结果新增 `lists` 字段；`KeyEventDegradeOptions.columnWidth` 缺省 `bodyWidth / 组数`。
- **落点**：`keyEventLayout.ts: layoutDegradedLists` / `layoutKeyEventBands(…, extraObstacles?)`
- **取舍**：把列表塞进卡片列偷换语义被否——卡片是「选中日全量」的固定承接，列表是「放不下」的就地补位，两者可能同帧共存；不管避让被否——上带标签会压住列表文字。

### D9. 行高三方取大

- **结论**：`rowHeight = max(标签行高, 卡片列占位高, 降级列表实测高)`。列表高与卡片高同口径：渲染完成后一次性读 `offsetHeight`（`ResizeObserver` 已在卡片列上，扩展到列表容器即可）。
- **落点**：`KeyEventTimelineView.vue:rowHeight`
- **取舍**：把列表高并进 `keyEventRowHeight(layerCount)` 被否——公式按层数线性增长，折行后的实际高度与标题长度相关，纯函数拿不到。

## 核心逻辑（伪代码）

```text
layoutKeyEventBandsWithDegrade(groups, bodyWidth, cardRect, { maxLayers = 4, selectedDate }):

  fit(layout) = !layout.overflowed
                && !layout.placements.any(p => p.crossesGroupLabel)
                && !layout.placements.any(p => p.left < 0 || p.left + p.width > bodyWidth)
                && layout.upLayers + layout.downLayers <= maxLayers

  # 首跑：layoutKeyEventBands 内部已跳过选中日组（该日不出药丸，名称由卡片承接）
  layout = layoutKeyEventBands(groups, bodyWidth, cardRect, selectedDate)
  if fit(layout): return { layout, degradedDates: [], collapsed: false }

  # 候选：排除选中日组 —— 它不占标签层，降它省不出预算
  candidates = groups
    .filter(g => g.items.length > 0 && g.date != selectedDate)
    .sort(by: (=.doomed ? 1 : 0) DESC, cost(g) DESC, date ASC)

  # 独排即放不下：几何溢出 / 引线穿组内标签 / 自身条数超层数上限
  doomed(g) = !fit( layoutKeyEventBands([g], bodyWidth, null, undefined) )

  cost(g) = Σ item.width + 12 × g.items.length

  degraded = []
  for g in candidates:                       # 每组最多试一次 → 轮数 ≤ 候选数
      degraded.push(g.date)
      # 已确定降级的组转成「列表障碍区」，参与剩余组的下带避让
      obstacles = cardRect ? [cardRect] : []
                 + layoutDegradedLists(degraded, groups, columnWidth).rects
      layout = layoutKeyEventBands(groups - degraded, bodyWidth, obstacles, selectedDate)
      if fit(layout): break

  allDegraded = candidates.nonEmpty && degraded.length == candidates.length
  # ① 全部候选降完：行内已无标签可显示（收起的实质）
  # ② 降完仍不 fit：几何无解兜底
  collapsed = allDegraded || !fit(layout)
  return { layout, degradedDates: sort(degraded), collapsed }
```

边界：
- `candidates` 为空（行内只有选中日组）→ 不降级、不收起（`allDegraded = false`）。
- 选中日组进卡片后仍可能条数很多，但卡片有独立容量规则（≤4 全展开 / >4 内部滚动），不参与行内标签预算。
- 降级集合只增不减：布局单调收敛，不存在「降了又恢复」的震荡。

## 接线改动清单

| 位置 | 改动 |
| --- | --- |
| `keyEventLayout.ts` | 新增 `KeyEventDegradeOptions` / `KeyEventDegradeResult` / `layoutKeyEventBandsWithDegrade` / `degradedDatesFor` |
| `KeyEventTimelineView.vue` `recomputeLayouts` | 改为调 `layoutKeyEventBandsWithDegrade`，把 `degradedDates` 与 `collapsed` 一并存进行布局结果 |
| `rowCollapsed()` | 读 `layout.collapsed`（删掉组件侧层数判断） |
| `rowNodes()` | 判据从 `collapsed` 改为 `collapsed || degradedDates.has(date)` |
| `rowLabelViews()` | 过滤掉 `degradedDates` 命中的事件 |
| `rowLeaderPaths()` | 同上过滤 |
| 节点模板（3 处） | 计数点阵 + 全量 `title` |
| 样式 | 新增 `.kev-density-dot` 与 `.kev-node.has-density` 的横向排布 |

## Risks

- **风险 1**：降级循环每组重跑一次布局，最坏 O(组数²)；实测单行组数 ≤ 14（14 天档），重排上限 14 次，纯 JS 毫秒级。加 `KEY_EVENT_DEGRADE_MAX_ROUNDS = 组数` 兜底。
- **风险 2**：首帧 `measuring` 时标签宽为 0，降级判定会误判为「都放得下」→ 布局照旧先乐观渲染，测量后重算；`degradedDates` 只在实测宽后生效（与现 `rowCollapsed` 同一时点）。
- **风险 3**：同一行既有降级组又有选中日卡片时，下带障碍区变多 → 由既有 `cardRect` 相交规则处理，不需要新逻辑。
