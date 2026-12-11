# Tasks — 关键事件逐组降级

## 1. 布局纯函数：逐组降级

- [x] 1.1 在 `front/app/features/tags/components/console/keyEventLayout.ts` 新增：`KeyEventDegradeOptions`（`maxLayers` / `selectedDate` / `maxRounds`）、`KeyEventDegradeResult`（`layout: KeyEventBandLayout` / `degradedDates: string[]` / `collapsed: boolean`）、`layoutKeyEventBandsWithDegrade(groups, bodyWidth, cardRect, opts)`。实现（design D1/D2/D3）：① 先跑一次 `layoutKeyEventBands`，通过（`!overflowed && !crossesGroupLabel && upLayers + downLayers <= maxLayers`）即返回；② 否则候选按 `cost = Σ item.width + KEY_EVENT_LEADER_ELBOW × items.length` 降序、`selectedDate` 组排末尾，逐个加入 `degradedDates` 后重跑；③ 通过即停，耗尽候选仍不通过则 `collapsed = true` 并返回最后一次结果；④ `degradedDates` 用升序数组（渲染侧 `includes` 判等，组数 ≤ 14）；⑤ `collapsed` 只有两种成因——所有非选中日组都降完，或降完仍不通过（`candidates` 为空时不算收起）。验证：`cd front && pnpm test:unit keyEventLayout --maxWorkers=2`。

- [x] 1.2 保证 `layoutKeyEventBands` 签名、返回值与既有 R-15/R-16 语义零改动（新函数内部调用它，不改它）。验证：`git diff --stat front/app/features/tags/components/console/keyEventLayout.ts` 只增不改该函数体。

- [x] 1.3 补 `front/app/features/tags/components/console/keyEventLayout.test.ts` 用例：① 5 组里只 1 组放不下 → `degradedDates` 只含该组、其余 4 组仍出标签；② 降级顺序按成本降序（构造 2 条 250px 组 vs 1 条 400px 组，断言先降 2 条组）；③ 选中日组即使成本最高也最后降级；④ 全部组都放不下 → `collapsed = true` 且 `degradedDates` 含全部日期；⑤ 放得下时 `degradedDates` 为空、`collapsed = false`（与现状逐像素一致）。验证：同 1.1。

## 2. 组件接线

- [x] 2.1 `front/app/features/tags/components/console/KeyEventTimelineView.vue` 的布局重算入口（`recomputeLayouts` 一带）改为调 `layoutKeyEventBandsWithDegrade(groups, bodyWidth, cardRect, { maxLayers: KEY_EVENT_MAX_LABEL_LAYERS, selectedDate })`，把 `degradedDates` 与 `collapsed` 一并写入 `rowLayouts`。验证：`cd front && pnpm test:unit KeyEventTimelineView --maxWorkers=2`。

- [x] 2.2 `rowCollapsed(topicId)`（约 :1099）改为只读 `layout.collapsed`；删掉组件侧的 `keyEventLabelsCollapsed(layout.upLayers + layout.downLayers)` 与 `overflowed / crossesGroupLabel` 判断（单一来源，design D3）。验证：同 2.1，既有「归带溢出 → 收起」用例仍绿。

- [x] 2.3 `rowNodes()`（约 :1255）的退化判据从 `collapsed` 扩为 `collapsed || degradedDates.includes(date)`；`rowLabelViews()` 与 `rowLeaderPaths()` 过滤掉 `degradedDates` 命中的事件（只影响标签与引线，节点仍出 1 个）。验证：同 2.1，新增断言「降级组无标签、无引线、只有 1 个节点」。

- [x] 2.4 行高与轴带位置继续用 `layout.upLayers`（降级后已缩小，无需新公式）；`rowUpLayers()` 的「收起时归 0」分支保留（整行兜底时仍需要）。验证：同 2.1。

## 3. 降级组视觉

- [x] 3.1 节点内容：`MM.DD` 后接计数点阵——`n <= 5` 时渲染 `n` 个 `span.kev-density-dot`（4px 圆点、gap 2px、事件色），`n > 5` 或列宽 < 72px 时退回现有 `MM.DD ★n` 文本。样式落在 `KeyEventTimelineView.vue` 现有 `.kev-node.has-count` 段（design D4）。验证：`cd front && pnpm test:unit KeyEventTimelineView --maxWorkers=2`，断言「3 条 → 3 个 `.kev-density-dot`」「6 条 → 文本含 `★6`」。

- [x] 3.2 节点 `title` 改为当日全部标题换行拼接（`events.map(e => e.titleSnapshot).join('\n')`），覆盖活跃行 / 休眠行 / 「其他」行三处同构模板（约 :1655 / :1774 / :1875）。验证：同 3.1，断言 `title` 同时包含当日两条标题的子串。

- [x] 3.3 三处节点模板同步（活跃 / 休眠 / 其他），抽出一个同款分支或同款改动，避免只改活跃行。验证：`grep -c "kev-density-dot" front/app/features/tags/components/console/KeyEventTimelineView.vue` ≥ 3。

- [x] 3.4 新增 `layoutDegradedLists(degradedDates, groups, columnWidth, bodyWidth)` 纯函数（design D7/D8）：返回每个降级组的 `{ date, left, top, width, minWidth }`；宽度按「内容宽优先、行体右缘封顶」；同 x 区间重叠则 `left = prev.right + 8`，越界改垂直堆叠。单测：单列表不越界、两个列表不重叠、宽度取内容宽与列宽较大者。
- [x] 3.5 `layoutKeyEventBands` 增加可选第 5 参 `extraObstacles: KeyEventCardRect[]`（默认 `[]`，既有调用与 R-15/R-16 用例零变化）；下带相交判定改为「与任一矩形相交即改上带」。
- [x] 3.6 组件渲染 `.kev-degraded-list`：节点下方绝对定位，每条一行完整标题（`white-space: normal`、MUST NOT 省略号），一根竖引线连回节点；列表容器挂 `ResizeObserver`（或复用卡片列的测量入口）回填实测高。
- [x] 3.7 `rowHeight` 改为「标签行高 / 卡片占位 / 列表实测高」三方取大；列表高度变化时同一轮重算，MUST NOT 溢出压住下一行。
- [x] 3.8 测试：降级组下方列出全部标题（3 条 → 3 行）、`title` 仍保留、列表不越行体、两个降级组列表不重叠、选中日卡片与降级列表可同帧共存。

## 4. Review

- [x] 4.1 派 `change-review` 子线程审本 change 的规划制品与本轮 diff：逐条核对 design Decision 的落点可解析性；确认未触碰「标签不截断 / 列宽 64px 下限 / 取数窗口 / 卡片容量」四条既有 MUST；意见按 High/Medium/Low 在 `review.md` 建账。验证：`bash scripts/harness/review-trace.sh openspec/changes/key-event-group-degrade` 退出码 0。

## 5. 测试

- [x] 5.1 `cd front && pnpm test:unit keyEventLayout KeyEventTimelineView KeyEventLabel --maxWorkers=2` 全绿（含 1.3 新增 describe）。
- [x] 5.2 回归检查既有收起用例仍通过：`cd front && pnpm test:unit KeyEventTimelineView --maxWorkers=2 -t "收起"`，期望全绿（极端的「全部组都放不下」场景仍须整行收起）。

## 6. 文档

<!-- doc-impact: flow -->
<!-- doc-impact-excuse: api=后端零改动（端点/表结构/注记三态/快照字段全不动）; database=同上; architecture=只改前端视图内呈现，不改架构定位与骨架映射; standard=不新增 token 与控件，样式沿用既有 class -->

- [x] 6.1 改 `docs/reference/flow/semantic-board.md`「关键事件视图」节的「长窗降级」条（约 :355）：把「仅当层数 > 4 时**该行**才收起」改写为「先按同日组降级（占用面积最大的组先降），选中日组最后降；降级组节点显示日期 + 计数点阵并悬停列全部标题；仅当降级到无可降仍放不下才整行收起」。验证：`grep -n "逐组降级\|计数点阵" docs/reference/flow/semantic-board.md` 命中。
- [x] 6.2 同节「标签」条（约 :352）补一句降级组语义；文末「变更溯源」表追加本 change 一行。验证：`grep -n "key-event-group-degrade" docs/reference/flow/semantic-board.md` 命中。
- [x] 6.3 补 `openspec/changes/key-event-group-degrade/ui-verification/report.md`：1920×1080 实机核对「LLM 生态相关新闻行至少 2 条可读标题 + 降级组点阵」并记录证据。验证：文件存在且含 `### A-1` 条目。

## 7. 验证

- [x] 7.1 `cd front && pnpm lint && pnpm exec nuxi typecheck`，期望 0 error。
- [x] 7.2 `cd front && pnpm build`，期望构建成功。
- [x] 7.3 `bash scripts/dev/deploy-frontend.sh`，期望静态产物铺到 `backend-go/frontend/` 且健康检查通过。
- [x] 7.4 agent-browser 在 1920×1080 打开 `http://localhost:5100/` → 版块「生成式 AI 与大模型厂商」→ 关键事件视图 → 14 天档，期望：LLM 生态相关新闻行出现 ≥ 2 条完整标题（11/23 智谱 GLM-5.4、11/29 DeepMind HFE 一类），12/01 双条组显示计数点阵；其余行无回归。
