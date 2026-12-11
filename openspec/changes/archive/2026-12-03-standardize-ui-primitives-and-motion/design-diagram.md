# design-diagram — standardize-ui-primitives-and-motion

> `proposal.md` 头部声明 `<!-- diagrams: full(…) -->`。两块图只画稳定骨架；决策的文字依据在 `design.md`，被否方案与取舍也在那里，图不重复。

## 图一 · 分层与依赖

这张图回答：接入组件库之后，「配置 → token → 主题映射 → 外壳 → 页面」谁依赖谁，守卫站在哪一层。

```mermaid
flowchart LR
  CFG["nuxt.config.ts<br/>modules + ui.fonts/colorMode=false<br/>icon.fallbackToApi=false"] --> CSS["main.css<br/>@import tailwindcss → @nuxt/ui → tw-animate-css"]
  CSS --> TOK["@theme static<br/>--duration-* / 默认 transition<br/>圆角标尺覆盖回默认"]
  CSS --> MAP["[data-theme=editorial|dark]<br/>--ui-* → --color-*（Layer 2）"]
  APP["app.config.ts<br/>ui.button 尺寸 / ui.icons(mdi)<br/>弹层进出场类"] --> SHELL
  TOK --> SHELL
  MAP --> LIB["库组件<br/>UButton / USelect / UCalendar / UPopover<br/>text-default · bg-elevated · ring-primary"]
  LIB --> SHELL["App* 外壳<br/>AppButton / AppToggle<br/>AppSelect / AppDatePicker"]
  Z["layout-contract.ts<br/>Z_INDEX.popover / nestedOverlayZ"] --> SHELL
  SHELL --> PAGES["页面只认外壳<br/>ArticleListPanelView<br/>DailyReportGenerateDialog<br/>KeyEventTimelineView"]
  GUARD["primitives-contract.test.ts<br/>基线只减不增"] -. 数个数 .-> PAGES
  GUARD -. 存在性 .-> TOK
```

图不表达的约束：圆角覆盖必须紧跟库的 `@import`；`--ui-*` 只允许出现在 `main.css` 的两个主题块里。

## 图二 · 日历选择流程

这张图回答：用户从点开日历到选中一个日期或一段区间，中间经过哪几步、哪几步会被挡住。

```mermaid
flowchart TD
  S([用户点日期控件]) --> E{embedded?}
  E -- 是 --> CAL["日历本体直接显示<br/>高度过渡 base 时长"]
  E -- 否 --> POP["UPopover 打开<br/>透明度 + 位移，base 进 fast 出<br/>z = popover 档 或 nestedOverlayZ(hostZ)"]
  POP --> CAL
  CAL --> P{点到的日期}
  P -- 越界 min/max 或禁用 --> X[不可点，无弹错]
  P -- 窗口内 · 单日 --> EMIT1["emit 'YYYY-MM-DD'<br/>弹层形态选完即关"]
  P -- 窗口内 · 区间第一下 --> H[记为起点并高亮]
  H --> P2{第二下}
  P2 -- 早于起点 --> H
  P2 -- 不早于起点 --> EMIT2["emit [start, end]<br/>弹层形态选完即关"]
  ESC([Esc / 点外部]) --> R[清起点，关弹层]
```

图不表达的约束：日报生成的 min 来自 `GET /daily-reports/gaps` 的 `retention_days`、max 恒为今天（本地日历日）；提交前的二次确认流程不在日历里，保持现状。
