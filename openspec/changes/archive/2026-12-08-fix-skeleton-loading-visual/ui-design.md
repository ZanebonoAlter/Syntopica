<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 入口与变更

首页前景坞（底部四格流程条）在数据未返回时的加载占位。四格的整块实心矩形换成与各自最终内容同形的骨架；共享 `AppSkeleton` 的底色、高光、圆角、扫描节奏一并修正——其它用 `AppSkeleton` 的页面（通知面板、订阅源质量块、车道锚点选择弹窗等）随之受益，形状不变。

## 受影响状态

只改**加载态**。空态、错误态、完成态、动作按钮与文案都不动。

| 格 | 加载态（本次改） | 加载完成后的内容（对齐对象） |
| --- | --- | --- |
| ①文章 | 左：数字条 + 说明条；右：点阵网格 + 说明条 | 近 24 小时入库大数字 + 说明 + 订阅源点阵 |
| ②打标 | 两张引擎卡，各有标题条 + 同行徽标占位、状态条、数值条和副行占位 | 两张引擎卡（标题、状态、今日完成 / 排队） |
| ③版块 | 四行各有名次条、名称条、数值条；数值紧跟名称，行右留空；底部有说明条和色带条 | 版块关注榜排名行、底部统计和色带 |
| ④日报 | 上方左列是数字条 + 说明条，右列是点阵网格 + 说明条；下方是内缩轨道 + 标签条 | 今日出报状态 + 版块覆盖点阵 + 时间进度条 |

骨架行高、行距、左右分栏比例对齐最终内容，数据到达时 `.dock-visual` 高度不变、不跳版。减动（`prefers-reduced-motion`）下高光层静止，只留底色。

## 复用组件与布局模式

- 骨架件只用 `AppSkeleton`（`text` 条 / `rect` 块），调用点 MUST NOT 自带骨架颜色或动画；允许用布局容器把多个 `AppSkeleton` 拼成同形骨架。①④ 共用的「数字 + 点阵」骨架收成首页内一个拼装件 `HomeDockMetricSkeleton.vue`。点阵占位按 `HomeDotMatrix` 几何摆点：订阅源每行 11 个 7px 点，取典型 3 行；版块覆盖每行 6 个 8px 点，取典型 2 行。点在网格内把圆角收成 2px（只调形状，对齐真实点）；骨架两列互相居中、④ 主区在轨高内居中，与完成态 `.dock-visual-split` 同一套对齐，数据到达时不下移。
- 沿用 `HomeForegroundDock.vue` 既有的 `.dock-visual` / `.dock-visual-split` 分栏与 96px 轨高，不改前景坞布局契约。
- 共享件契约（实现在 `AppSkeleton.vue` + `main.css`）：
  - 结构：`.app-skeleton__line` = 静止底色行（`overflow: hidden`、圆角 `--radius-sm`，circle 变体 50%）；行内恰一个 `.app-skeleton__sheen.animate-skeleton` 高光层，`linear-gradient(90deg, transparent, highlight, transparent)`，只动 `transform`。
  - 底色 `--color-skeleton-base`：editorial `var(--raw-stone-200)`；dark `#22303d`（比所在表面亮一档，暗色下可辨）。
  - 高光 `--color-skeleton-highlight`：editorial `rgba(255, 255, 255, 0.65)`；dark `rgba(255, 255, 255, 0.12)`。
  - 周期 `--duration-skeleton` 1400ms + `ease-in-out` infinite。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 加载占位不响应点击、对读屏隐藏（`aria-hidden`），与现状一致 | passive | 给骨架加进度语义或「加载中」文案 | 复用既有契约 |

## Data Provenance

无新增数据；骨架只是版式占位，不绑定任何字段、不显示任何数值。

## 验收映射

- 同形：暗色主题下打开首页并延迟版块 / 日报两个接口，前景坞四格的占位轮廓与随后出现的内容一致，无整块实心矩形，扫光不越出所在格（agent-browser 实跑，截图与 DOM 实测入 `ui-verification/report.md`）。
- 明暗可辨：深色与浅色主题各截一张加载态，骨架底色与所在表面可区分（底色色值由 DOM 实测留证）。
- 扫描节奏：一轮约 1.4 秒，无忽明忽暗的闪烁；减动下高光静止、底色仍在。
- 组件测试映射：`front/app/components/ui/AppSkeleton.test.ts`（底色行不带动画、每行恰一个高光层）、`front/app/features/home/components/HomeForegroundDock.test.ts`（四格加载态各出同形骨架、无 `rect` 满高块）、`front/app/components/ui/primitives-contract.test.ts`（新增「满高实心骨架」基线 0）。
- 标准控件基线：`front/app/components/ui/primitives-contract.test.ts`。
