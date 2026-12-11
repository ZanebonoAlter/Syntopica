## Context

`AppSkeleton` 的底色行自己挂 `animate-skeleton`（`translateX(-100% → 100%)`，周期借用 `--duration-slow` 320ms）：整块底色横飞，`.app-skeleton` 与调用点容器都不裁剪，高光越界压到相邻区域；`rect` 的圆角写成了 `.app-skeleton--rect`（加在透明的根上），可见的行是直角；暗色主题底色 `--color-bg-sunken`（`#0e161d`）比所在表面还深。首页前景坞四格全部用 `variant="rect" height="100%"`，等于每格摆一块 96px 高的实心黑块。

## Goals / Non-Goals

**Goals**：共享骨架屏在任何主题、任何尺寸下都看得出是占位且不越界；首页四格占位与内容同形；规范与契约补上缺口并留守卫。

**Non-Goals**：不改前景坞的数据流、加载判定、文案与动作；不动 SPA 首屏 / 路由级加载；不重做首页其他视觉。

## Decisions

- **静止底色 + 独立高光层**：`animate-skeleton` 从底色行挪到行内子元素 `.app-skeleton__sheen`，行本身 `overflow: hidden` 负责裁剪。keyframes 不变（仍只动 `transform`），不新增 `@keyframes`，守卫基线不动。
- **圆角落在可见的行上**：`.app-skeleton__line` 默认 `--radius-sm`，circle 变体覆盖为 50%；不再靠变体选择器挑元素，杜绝「写了选择器但没命中」。
- **骨架专用语义色**：新增 `--color-skeleton-base` / `--color-skeleton-highlight`（editorial / dark 各一套），`AppSkeleton` 不再借用 `--color-bg-sunken`——后者在暗色下比表面还深，且被 Nuxt UI 的 `--ui-bg-muted` 复用，不能顺手调它。
- **周期独立 token**：`--duration-skeleton: 1400ms`，`--animate-skeleton` 改引用它。320ms 一轮对 96px 高的块就是频闪；过渡用的 fast/base/slow 三档语义不同，不混用。
- **同形骨架在调用点拼装**：`AppSkeleton` 保持 `text` / `rect` / `circle` 三个通用形态，不引入业务形态变体；首页四格用布局容器拼 `AppSkeleton`，①④ 共用的「数字 + 点阵」收成 `HomeDockMetricSkeleton.vue`。骨架色与动画只在共享件里出现一次。
- **守卫**：`AppSkeleton.test.ts` 断言结构（底色行不带 `animate-skeleton`、每行恰一个 `.app-skeleton__sheen.animate-skeleton`）；`primitives-contract.test.ts` 新增「满高实心骨架」计数，基线 0；`HomeForegroundDock.test.ts` 加载态断言由「5 块」改为四格各出同形件且无 `rect` 满高块。

## Risks / Trade-offs

- 所有 `AppSkeleton` 调用点的扫描节奏一起变成 1400ms——这是有意的统一，小行上高光扫过后有短暂停顿，属于常规 shimmer 观感。
- 暗色底色 `#22303d` 是定值而非派生：若日后调整暗色表面色，需同步核对可辨度（验收映射里有「明暗可辨」一项兜底）。
- happy-dom 不加载 SFC 样式，单测守结构，另在 `primitives-contract.test.ts` 加了源码级断言（底色行无动画且 `overflow: hidden`、`skeleton` keyframes 只动 `transform`、`--duration-skeleton` 在 token 守卫里）；颜色、圆角、越界三项靠 agent-browser 实跑 + DOM 实测留证。
