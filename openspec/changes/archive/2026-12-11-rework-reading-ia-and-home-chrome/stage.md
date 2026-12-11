<!-- stage: archive -->
<!-- constraint-domains: home-pipeline, reading -->

# Stage：rework-reading-ia-and-home-chrome

## 当前阶段

design —— 提案已写完，进入视觉合同与原型阶段。

## 目标

见 `intent.md` 的 G1–G5。

## 本阶段要产出的制品

| 制品 | 状态 |
| --- | --- |
| `intent.md` | ✅ 已写（用户 5 条批注逐条登记） |
| `proposal.md` | ✅ 已写（ui-impact: major） |
| `design.md` | ⬜ 待写（技术方案：顶栏 icon 化的可访问性、左栏 IA 迁移的数据流影响、读日报的路由解析链路、控制条 token、折叠条提示复用） |
| `ui-design.md` | ⬜ 待写（八节 + Prototype 节） |
| `ui-prototype/**` | ⬜ 待做（major 档须有可点击原型并获用户明确批准） |
| `specs/*/spec.md` | ⬜ 待写（delta） |
| `tasks.md` | ⬜ 待写 |

## 关键事实（已由 explore 摸清）

- 阅读层唯一实例：`pages/index.vue:99` → `HomeReadingLayer.vue` → `FeedLayoutShell.vue`（`embedded`）。无独立阅读路由。
- 顶栏容器 `.embedded-list-tools`（`FeedLayoutShell.vue:701-721`）：左端「折叠文件夹」「全部已读」，右端 slot `#embedded-actions`（首页注入 ThemeToggle +「返回地图」）。
- 左栏 `AppSidebarView.vue`：embedded 顶「全部/收藏」分段 `:220-225`；h2「文件夹」+「未分类」`:272-280`；「关注标签」子区 `:281-317`；「版块」`:320-345`；「分类」`:348-438`。
- **「未分类」是 embedded 下未分类订阅源的唯一入口**（分类区底部的同类块 `:407-413` 只对非 embedded 渲染）——左栏改名时 MUST NOT 把它弄丢。
- 收藏两套机制同一后端参数：embedded 走 `favoritesOnly` ref → `GET /api/articles?favorite=true`；非 embedded 走 `CAT_FAVORITES` 分类。改 embedded 的分段不影响非 embedded。
- 日报独立阅读页已存在：`/tags/[boardId]/[date].vue`，渲染 `DailyReportDeskShell` → `DailyReportReader`，全屏独立无全局导航；`?lane=` 是 topic id，但 desk 页**不消费** lane（只在返回矩阵时带回）。
- 首页「读日报」现状：`HomeForegroundDock.vue:111-113` → `open-report` → `HomeMap.vue:342-348` → `pages/index.vue:76-85` → `HomeDailyReportLayer` 浮层。
- 首页控制条 `HomeControlBar.vue`：背景 `--bar-surface: var(--color-bg-elevated)`（editorial `#f5f0e6` 奶油）、**未声明 font-family**；常驻，`inset: 16px 48px auto`。
- 四格左侧折叠竖条：`HomeForegroundDock.vue:137-147` 的 `.dock-controls`，`.dock-track` grid 第一列 56px（`:240-244`）；按钮已有 `aria-expanded` / `aria-label`，**无 tooltip**；坞内已有两处 `AppTooltip` 用法可照抄（`:153-155`、`:180-190`，`:delay="400" multiline`）。

## 约束

- 本 change 允许新增路由跳转（读日报），但 MUST NOT 改日报内容渲染与 tags 控制台界面本身。
- MUST NOT 动数据口径、接口契约、地图 3D 场景、四格主视觉形态、坞高与折叠行为、正文 840px 列宽。
- 全局 `--color-bg-*` 取值 MUST NOT 改；面板 / 控制条的暖色只改**局部用法**。
