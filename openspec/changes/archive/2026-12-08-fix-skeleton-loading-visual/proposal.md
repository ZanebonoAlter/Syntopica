<!-- complexity: simple -->
<!-- intent: pinned -->
<!-- ui-impact: minor -->
<!-- diagrams: none(只改骨架屏的结构、token 与四处调用点的占位形状，没有链路或状态机变化) -->
<!-- constraint-domains: home-pipeline -->

## Why

首页数据没回来时，前景坞每一格顶着一整块近黑色矩形（暗色主题尤其明显），而且所谓动画是在把这块底色本身左右横飞：高光越出格子盖到隔壁，格与格之间来回压。用户原话：「现在前端的数据加载中动画咋是一个黑色大块，看着很难看，前端标准没有考虑这个吗」。

查下来是两层问题叠在一起：

- **共享组件 `AppSkeleton` 的实现有缺陷**（它管所有页面的加载占位）：底色行自己挂了位移动画、没有独立高光层，外层又不裁剪；`rect` 的圆角选择器写错，可见的那条永远是直角；暗色主题底色 `#0e161d` 比所在表面还深，看着就是黑块。扫描周期借用 320ms 的 `--duration-slow`，肉眼读成闪烁。
- **规范没堵住这个坑**：现有条款只规定「骨架屏必须用 `AppSkeleton`、动画必须用共享 token」，没有一条要求「占位和最终内容同形」「不许拿一整块实心顶替整块内容」「暗色主题下必须可辨」。首页四格恰恰都是 `variant="rect" height="100%"`——照章办事，照样出黑块。

## What Changes

- `AppSkeleton` 改为「静止底色 + 独立高光层」：底色行不动、始终在位；高光层是行内单独的子元素，只做 `transform` 扫描，被行裁剪、扫不出行外。圆角直接落在可见的行上，不再依赖变体选择器。
- 新增骨架专用语义色 `--color-skeleton-base` / `--color-skeleton-highlight`（明暗两套），暗色下底色比所在表面亮一档，不再发黑。
- 扫描周期独立成 token `--duration-skeleton`（1400ms），不再复用 `--duration-slow`。
- 首页前景坞四格加载态改为与最终内容同形的骨架（都由 `AppSkeleton` 拼装）：①文章 = 大数字条 + 说明条 + 点阵占位；②打标 = 两张引擎卡各三行；③版块 = 榜单行；④日报 = 数字条 + 说明条 + 点阵占位 + 进度条轨道。
- 补规范与契约：`ui-primitives` 加「骨架屏与内容同形」；`frontend-motion-contract` 加「骨架 shimmer 只动高光层」并把周期 token 写进单一来源条款；同步 `theming.md` / `prototype-content.md` / `code-style.md`。
- 补守卫：`AppSkeleton` 单测守住结构（底色不带动画、每行恰一个高光层）；控件基线新增「满高实心骨架」计数，基线 0。

## Capabilities

### Modified Capabilities

- `ui-primitives`：新增「骨架屏与内容同形」要求（同形、禁大面积实心、暗色可辨、高光不越界、调用点不带骨架色与动画）。
- `frontend-motion-contract`：动效 token 单一来源条款补骨架扫描周期 token；新增「骨架 shimmer 只动高光层」要求。

## Impact

- 代码：`front/app/components/ui/AppSkeleton.vue`、`front/app/assets/css/main.css`（token）、`front/app/features/home/components/HomeDock*.vue`（四格加载态）。所有使用 `AppSkeleton` 的页面扫描节奏随之从 320ms 变为 1400ms，形状不变。
- 测试：`AppSkeleton.test.ts`、`HomeForegroundDock.test.ts`（加载态断言由「5 块」改为同形）、`primitives-contract.test.ts`（新增基线项）。
- 文档：`docs/reference/standard/frontend/theming.md`、`prototype-content.md`、`code-style.md`。
- 无接口、数据或配置变更；纯前端，重新铺静态产物即生效。
