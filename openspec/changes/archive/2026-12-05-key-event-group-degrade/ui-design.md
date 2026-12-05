<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# UI 设计契约 — 关键事件逐组降级

> minor 档：不新增页面 / 区块 / 控件形态，只改既有「话题 × 关键事件」泳道内**哪些组出标签**，以及降级组的节点长什么样。布局模式、列宽、行头、轴头、卡片列全部沿用现状。

## 入口与入口变更

- 入口不变：版块态势页 → 主舞台视图切换「矩阵 / 追踪」→「关键事件」→ 行内时间轴。
- 入口**无新增**：不新增按钮、菜单、抽屉或弹层入口。降级组的悬停提示走既有节点元素的 `title`，不引入新的可点通道。

## 受影响状态

| 状态 | 受影响 | 说明 |
| --- | --- | --- |
| success（有事件、放得下） | 否 | 全部标签照常显示，与现状逐像素一致 |
| success（有事件、放不下） | **是** | 由「整行只剩数字胶囊」变为「放得下的组显示完整标题 + 放不下的组显示点阵」 |
| success（收起兜底） | **是** | 兜底仍整行收起时，节点从 `MM.DD ★N` 变为「日期 + 点阵」（N > 5 仍为 `★N`），且每个降级组下方展开事件列表，行高随列表自适长高 |
| empty（无确认事件行） | 否 | 仍只渲染虚线轴与「无确认事件」 |
| loading（首帧测量中） | 否 | 沿用 `measuring` 乐观路径：测量完成前不误判降级 |
| error（接口失败） | 否 | 沿用既有保留旧内容 + 不冒称 0 条的口径 |

## 复用组件与布局模式

- 布局模式：`workspace`（沿用主舞台），列宽公式 `max(64px, 可用宽 / 可见日数)` 与舞台内横滚不变。
- 复用：`.kev-label`（KeyEventLabel，完整标题不截断）、`.kev-node`（节点胶囊）、`.kev-lead`（SVG 引线）、`.kev-cards`（日聚焦卡片列）全部沿用现有 class 与 token（`--color-event` / `--color-border-strong` / `--color-bg-elevated`）。
- 不新增组件文件；降级组点阵是 `.kev-node.has-count` 内部的子元素（`span.kev-density-dot`），样式落在 `KeyEventTimelineView.vue` 现有节点样式段。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| U1 | 降级组的判定粒度是「同日组」，不是「行」 | canvas | MUST NOT 因一组放不下就撤掉其它组的标签 | active |
| U2 | 放不下的组整组降级为「节点 + 计数点阵」，同组其余事件不出标签 | canvas | MUST NOT 只降级组内部分事件（半组标签会破坏引线树语义） | active |
| U3 | 降级组节点悬停以 `title` 列出当日全部标题 | canvas | MUST NOT 改 `selectedDate` / 打开 dialog / 遮挡相邻列 | active |
| U4 | 降级组节点点击仍写入该日 `selectedDate`（与现状一致） | canvas | MUST NOT 新增二次确认或跳转 | active |
| U5 | 降级优先级：独排即放不下的组最先，其余按占用面积降序；选中日组不参与标签降级 | canvas | MUST NOT 按日期新旧一刀切（会让早期日期永远看不见）；MUST NOT 把选中日组标成降级 | active |
| U6 | 降级组在节点下方就地展开当日事件列表（完整标题、一根引线连回节点） | canvas | MUST NOT 只留点阵/★N 让标题只能靠悬停；MUST NOT 用省略号截断列表标题 | active |
| U7 | 列表宽度优先按内容展开；行体右缘不够时折行 + 增高行高（自适扩容） | canvas | MUST NOT 压缩字号硬塞、MUST NOT 覆盖相邻列的节点或标签、MUST NOT 让同行的多个列表互相重叠 | active |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 事件日期 / 标题 / 话题归属 | api `/semantic-boards/:id/key-events?days=N` | 既有端点，本次不改 |
| 当日事件条数（点阵点数） | 派生 `count(events where sourcePeriodDate = date)` | 与现状 `★N` 同源 |
| 降级组集合 | 派生 `layoutKeyEventBandsWithDegrade(groups, bodyWidth, cardRect, maxLayers)` | 新增纯函数，无外部数据 |
| 日聚焦卡片事件 | api 同上（`rowCardEvents`） | 既有行为，降级组的事件照常进卡片 |

## 明确不做

- 不在本视图中出现「标签省略号截断」——标题仍完整显示，放不下时整组降级。
- 不在行内出现「展开本行 / 显示全部事件」的新按钮或抽屉。
- 不改动列宽、4 层阈值、观察窗控件与日聚焦卡片的宽度。
- 不为降级组引入自定义浮层（tooltip 走原生 `title`，避免新弹层通道与遮挡）。
- 不改行高公式（收起行留白另案处理）。

## 验收映射

- 纯函数层：`front/app/features/tags/components/console/keyEventLayout.test.ts`（新增「逐组降级」describe：单组超限只降该组、选中日组最后牺牲、降级到无可降才整行兜底、降级组不参与层数计算）。
- 组件层：`front/app/features/tags/components/console/KeyEventTimelineView.test.ts`（新增：密集行保留可放组标题、降级组只出 1 个节点 + 点阵、降级组节点 `title` 含当日全部标题、卡片仍展示降级组事件、非降级行零变化）。
- 实机：`bash scripts/dev/deploy-frontend.sh` 后用 agent-browser 在 1920×1080 打开版块「生成式 AI 与大模型厂商」→ 关键事件视图 → 14 天档，核对 LLM 生态相关新闻行至少出现 2 条可读标题，证据记入 `ui-verification/report.md`。
