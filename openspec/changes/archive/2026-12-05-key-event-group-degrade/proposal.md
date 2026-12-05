<!-- complexity: simple -->
<!-- diagrams: none(本 change 只改一处纯函数排序与节点表达，无跨模块数据流/状态机可画；降级循环与判据已在 design「核心逻辑（伪代码）」逐行描述) -->
<!-- ui-impact: minor -->
<!-- intent: pinned -->
<!-- constraint-domains: semantic-board, daily-report -->

## Why

关键事件视图的降级是**整行**粒度：一行里只要有任意一个同日组放不下，整行所有标题一起撤掉，只剩「MM.DD ★N」胶囊。

LLM 生态相关新闻是全屏事件最密、标题最长的一行（14 天档 8 条 confirmed，单条标题自然宽 200–400px，列宽约 110px），于是它成了唯一被整行收起的行——用户在看最该看见的那一行时，屏幕上只有 5 个数字胶囊（2026-12-04 实机反馈：「前面日期的关键事件全看不见」）。密度越高越看不见，机制方向是反的。

## What Changes

- **逐组降级取代整行收起**：先按日组跑双带布局；层数超上限或归带溢出时，按「组占用成本」从高到低把整组降级为「节点 + 计数」，其余组照常显示完整标题；只有降级到无可降仍放不下（或组内引线穿标签这类几何无解）时才整行收起兜底。
- **降级组表达升级**：`MM.DD ★N` 改为「日期前缀 + 计数点阵」（N ≤ 5 且列宽 ≥ 88px 时画 N 个点，任一不满足退回 `★N`），并在节点**下方就地竖排展开当日事件列表**（完整标题、不截断、一根引线连回节点）；列表宽优先按内容展开，行体右缘不够时折行并自行增高（自适扩容），不再依赖悬停才能读到标题。
- **spec 修订**：`workshop-board-console` 的「关键事件标签布局与横向滚动」Requirement、`收起按上带下带合计层数逐行判定` 与 `同日多条事件` 两个 Scenario 改写为「逐组降级优先、整行收起兜底」。
- **不动**：列宽公式与 64px 下限、4 层阈值、标签不截断、取数窗口、日聚焦卡片、后端与数据层、初始行高公式（收起行按可见内容收敛另案）。

## Capabilities

### New Capabilities

（无，本次只改既有视图的降级粒度，不新增能力域。）

### Modified Capabilities

- `workshop-board-console`: 关键事件行的降级粒度由「整行」改为「逐组」，并规定降级组的最小信息表达。

## Impact

- `front/app/features/tags/components/console/keyEventLayout.ts`：新增 `layoutKeyEventBandsWithDegrade` 等纯函数（降级候选排序 + 重排循环），`layoutKeyEventBands` 语义扩展为「接收已降级组集合」。
- `front/app/features/tags/components/console/KeyEventTimelineView.vue`：行布局结果增加 `degradedDates`，节点 / 标签 / 引线 / 日聚焦卡片按组分支；降级组节点改点阵并补全 `title`。
- `front/app/features/tags/components/console/KeyEventLabel.vue`：无改动（标签形态与不截断不变）。
- 测试：`keyEventLayout.test.ts`、`KeyEventTimelineView.test.ts` 增补逐组降级用例。
- 不改后端、不改 API、不改数据模型；无数据迁移、无需用户手工操作。
