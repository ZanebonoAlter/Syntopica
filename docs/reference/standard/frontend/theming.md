# 前端双主题系统（Theming）

> **权威源**：本文件是双主题/设计系统的唯一权威。`front/AGENTS.md` 顶部「Frontend-Specific Conventions」的红线要点深链指向本文件。
> 互补：`architecture/frontend.md` §设计系统 描述设计系统的架构定位；[prototype-content.md](prototype-content.md) V1/V2 定义 token 组合的可读性下限（对比度 4.5:1 / 3:1）——本文件管「取值」，那边管「够不够看清」，token 组合不达标须回本文件修 token。

## 视觉基调

editorial / magazine（杂志感），**禁止回退到蓝紫色 SaaS 视觉**。

## 三层 Token 架构

| 层 | 命名前缀 | 职责 |
|----|---------|------|
| Primitive（Layer 1） | `--raw-*` | 原始色值调色板 |
| Semantic（Layer 2） | `--color-*` | 语义化颜色，组件**只能引用这一层** |
| Component（Layer 3） | `--dialog-*` 等 | 组件级专用变量 |

**硬约束：组件只引用 Layer 2 语义 token，不直接使用原始色值（`--raw-*`）。**

### 事件语义色 `--color-event`

| 主题 | 取值 | 用途 | 对 `--color-bg-elevated` | 对 `--color-bg-base` |
|---|---|---|---|---|
| editorial | `#8f5a17` | 关键事件圆点描边 / 引线 / 日聚焦卡片首行日期 | 5.08:1 | 5.39:1 |
| dark | `#e0a75a` | 同上 | 8.17:1 | 9.19:1 |

- **与 `--color-tag-event` 是两套口径**：后者是文章事件标签的既有取色（亮色 `rgba(196,136,60,.85)`，对 `elevated` 仅 2.46:1），**只用于标签底色/边框，不得拿它画 1.5px 细线或排小号文字**；本 token 专供细线与正文级小字，两者互不复用、也不得互相改值对齐。
- **与强调色分工**：`--color-event` = 「事件」，`--color-accent` = 「当前选中」（亮色红 `#d94a4a` / 暗色橙红 `rgba(240,138,75,.85)`）。暗色下两者色相差仅约 11°，因此**选中态 MUST NOT 只靠颜色区分**——同时用整列淡底 + 轴头加粗 + 实心节点三重冗余。事件色 MUST NOT 用于表达选中（`key-event-day-focus-cards`）。
- 取值以**产品真实底色**为口径（`--color-bg-elevated` = `--raw-stone-100` = `#f5f0e6`、`--color-bg-base` = `--raw-stone-50` = `#faf7f2`）；新增/替换取值时 MUST 按这两个底色复算 ≥4.5:1，MUST NOT 拿纯白或原型内部色值当基准。

### 告警语义色（关注 / 停摆两级）

首页脉络地图的两级告警（站名徽章、前景坞阶段高亮、「下一步」区）共用同一组 token，**业务组件 MUST NOT 写字面色值**（`rework-home-map-content-first` 的验收用 `grep "#[0-9a-fA-F]\{3,8\}"` 对 `HomeForegroundDock.vue` / `HomeBadgesLayer.vue` 核对零命中）：

| token | editorial | dark | 用途 |
|---|---|---|---|
| `--color-error-subtle` | `rgba(196, 47, 60, 0.12)` | `rgba(196, 47, 60, 0.18)` | 停摆级告警的浅底：前景坞高亮底色、徽章停摆态浅底（半透明，叠在 `--color-bg-base` / `--color-bg-elevated` 上） |
| `--color-warning-text` | `#805013` | `#f0b66a` | 关注级告警文字：阶段名、徽章文字、折叠摘要条 |
| `--color-error-text` | `#a32130` | `#ff9aa3` | 停摆级告警文字，同上 |

- **两级告警只有一套语言**：浅底（`--color-warning-subtle` / `--color-error-subtle`）+ 左侧 2px 竖线（`--color-warning` / `--color-error`）+ 告警色文字（`--color-warning-text` / `--color-error-text`）。MUST NOT 加符号（含「!」）、MUST NOT 整块铺满饱和告警色；徽章与前景坞用同一组取值，不得各调一档。
- **对比度**：告警文字对它自己的浅底实测约 **5.3:1–8.8:1**（按 token 合成色复算；精确值取决于半透明浅底叠在哪个底色上，叠 `--color-bg-base` 时 editorial 关注级约 5.60）。**门禁口径取 ≥4.5:1**（见 `prototype-content.md` V1/V2），不写死两位小数；因此 MUST 按正文级小字使用，MUST NOT 靠放大字号达标；徽章文字、阶段名、坞摘要条都属正文级小字。
- 新增 / 替换取值时按「事件语义色」同款口径复算（editorial 对 `--color-bg-elevated` `#f5f0e6`、dark 对实际暗底），MUST NOT 拿纯白当基准。

## 主题切换

- 通过根元素 `data-theme="editorial|dark"` 切换
- 使用 `useTheme()` composable 管理主题状态
- 主题变量集中复用 `app/assets/css/main.css`
- 首页脉络地图模式（`/`，未开阅读层）：站名徽章、站点卡、顶栏控制条、新手指引遮罩与舞台底色 SHALL 走本套 token（作用面同 Feed / Tags / TopicGraph），MUST NOT 因未打开阅读层而把控制条或徽章固定成浅色；3D 画布是**唯一登记在册的例外**——配色由场景昼夜时刻决定（`features/home/scene/palette.ts` + `dayNight.ts`），不读主题、MUST NOT 做成浅 / 暗双主题
- Nuxt UI 的 dark 变体同判 `data-theme`（`main.css` 的 `@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *))`）；MUST NOT 给 `<html>` 加 `.dark` 类、MUST NOT 启用 `@nuxtjs/color-mode`（`nuxt.config.ts` `ui: { fonts: false, colorMode: false }`，两个布尔写 `false` 才不 installModule；字体走本地 `@fontsource/noto-serif-sc`，不启用 `@nuxt/fonts`）

### 3D 场景配色与 DOM 层归属

**归属切分**：3D 场景配色只跟**场景时刻**（`features/home/scene/clock.ts` 的 live / demo / frozen + `dayNight.ts` 的 `applyHour`），不跟产品主题；DOM 层（站名徽章 / 前景坞 / 顶栏控制条 / 站点卡 / 弹窗 / 阅读层）跟**产品主题**。两者相邻但各管各的：MUST NOT 让场景去读 `data-theme`，也 MUST NOT 让 DOM 层去抄场景色。前景坞仍按此切分——坞是 DOM（跟主题），坞下面那片海是场景（跟时刻），所以坞底色与紧邻海面的颜色不必一致。

**场景衍生色的语义对照**（只回答「这两个色是不是同一个意思」，**不是复用关系**；场景色值的唯一真源是 `scene/palette.ts` 与原型 `coastal-daynight-panels/index.html` 的 `PAL`）：

| 语义 | 场景侧（`palette.ts`） | DOM 侧 token |
| --- | --- | --- |
| 纸 / 建筑底色 | `stone` `#d8d0bc`、`plaster` `#e9e1cd`、`brick` `#c9b79b` | `--color-bg-elevated` `#f5f0e6`、`--color-bg-base` `#faf7f2`（同为暖纸家族，取值各自演化） |
| 强调红 / 警示 | `red` `#c0392b`、`neon` 同值、信标灯 `BEACON_HEX` | `--color-accent` `#d94a4a`（editorial；暗色为橙红） |
| 工业危险黄 | `hazard` `#d8a43c` | `--color-warning` |
| 水 / 屋面冷色 | `scan` `#5fb4c8`、`screen` `#3f5f6b`、`roofMetalC` `#7f8b93` | `--color-info` |

- 这张表**不构成复用约束**：MUST NOT 改 `palette.ts` 去 `var(--color-*)`，DOM 侧也 MUST NOT 引用 `PAL` 的十六进制值；改任何一边都不需要另一边跟着改。
- 场景自身的完整调色板、材质 `kind` 与昼夜行为见 `scene/palette.ts` 注释与 `design-diagram.md`，本文件不重复。

### 第三方组件变量映射（Nuxt UI `--ui-*`）

`--ui-*` MUST 只出现在 `main.css` 的 `[data-theme="editorial"]` 与 `[data-theme="dark"]` 两个块（各写同一组映射；两块无 `@layer`、与库的 `:root` 同特异度且在后，稳赢），组件 MUST NOT 直接写 `--ui-*`——库组件的 `text-default` / `bg-elevated` / `border-muted` / `ring-primary` 等别名经 `--ui-*` 落到 Layer 2，随 `data-theme` 同步切换：

| `--ui-*` | 映射到 Layer 2 |
|---|---|
| `--ui-bg` | `--color-bg-base` |
| `--ui-bg-elevated` | `--color-bg-elevated` |
| `--ui-bg-muted` | `--color-bg-sunken` |
| `--ui-bg-accented` | `--color-bg-hover` |
| `--ui-bg-inverted` | `--color-text-primary` |
| `--ui-text` / `--ui-text-highlighted` | `--color-text-primary` |
| `--ui-text-muted` | `--color-text-secondary` |
| `--ui-text-dimmed` / `--ui-text-toned` | `--color-text-muted` |
| `--ui-text-inverted` | `--color-text-inverted` |
| `--ui-border` / `--ui-border-accented` | `--color-border-medium` |
| `--ui-border-muted` | `--color-border-subtle` |
| `--ui-border-inverted` | `--color-border-strong` |
| `--ui-primary` | `--color-accent`（editorial 下与 `--color-input-focus` 同为 red-500、dark 下同为橙色，库的 `focus-visible:ring-primary` 即项目焦点环色） |
| `--ui-color-error-400` / `--ui-color-error-500` | `--color-error`（danger 按钮不吃库默认红） |
| `--ui-success` / `--ui-warning` / `--ui-info` | `--color-success` / `--color-warning` / `--color-info` |
| `--ui-radius` | `.5rem`（常量，不随主题） |

- 两主题块各写 `color-scheme: light` / `dark`（剩余原生控件暗色下不再是一块白）。
- 圆角零副作用：紧跟 `@import "@nuxt/ui"` 之后 MUST 把 `--radius-sm`（`.25rem`）/ `--radius-md`（`.375rem`）/ `--radius-3xl`（`1.5rem`）覆盖回 Tailwind 默认——库的 `@theme default inline` 会把 `rounded-md` 从 6px 悄悄改成 4px。引入库 MUST NOT 改变既有页面已呈现的圆角 / 配色 / 字体（`ui-verification` 截图核对）；库组件经 `--ui-radius: .5rem` 得 8px / 12px 两档。
- 库的 variant / 尺寸 / 图标名以 `front/app/app.config.ts` 为单一来源：`ui.button` 登记与 `AppButton` 同名的四个 variant（`primary` 实心 / `secondary` 描边 / `ghost` / `danger` 实心 error）与三档尺寸（sm `4px 10px / 13px`、md `6px 14px / 14px`、lg `8px 18px / 15px`，圆角 8px）；`ui.popover` / `ui.select` / `ui.dropdownMenu` 的 `content` 槽位共用同一套进出场类（见「动效 token」）。
- 根组件：`app.vue` 用 `<UApp :locale="zh_cn" :tooltip="{ delayDuration: 400 }">` 包住 `<NuxtPage>`（`zh_cn` 让 `UCalendar` 的星期 / 月份为中文；tooltip 延迟 400ms 与原 `AppTooltip` 一致），`NotifyContainer` / `AppConfirmDialog` 与其并列、不包进去；MUST NOT 用库自带的 `useToast`（与 `useNotify` 两套 toast 会重复播报）。

## 统一组件（必须复用，禁止各写一套）

页面与功能组件 MUST 只经下表外壳使用控件（外壳住 `front/app/components/ui/`，`AppTooltip` 在 `components/common/`）；SHALL NOT 新写裸控件或各写一套的替代物。全仓裸 `<button>` / `<select>` / `type="date"` / `@keyframes` / `transition-all` 的出现数由 `components/ui/primitives-contract.test.ts` 以登记基线守住，基线 MUST 只随迁移下调（法条：`openspec/specs/ui-primitives`）。

| 组件 | 用途 | 关键 props / emits | 禁止各写一套的替代对象 |
|------|------|------|------|
| `AppPageShell` | 页面骨架（`reader` / `contained` / `workspace` / `split`） | `mode`、`gutter`、`as`、`asideMin`、`asideSide` | 自建页面容器、手写 `max-width` |
| `AppDialog` | 对话框（尺寸档 `sm` 420 / `md` 560 / `lg` 760 / `xl` 1040，92vw 上限） | `modelValue`、`title`、`size`、`closeOnOverlay`、`closeOnEscape`、`showClose`、`zIndex`、`semanticDialog`、`dialogLabel`；`update:modelValue`（旧 `width` 勿用） | 自建弹窗容器、自由宽度、重复 overlay / Teleport |
| `AppDrawer` | 右侧详情 / 治理抽屉（Teleport + 遮罩 + Esc + body 滚动锁） | `open`、`label`、`width`（`32rem`）、`testid`、`closeTestid`；`close` | 手写 Teleport 抽屉 |
| `AppSidebarDrawer` | 窄屏导航抽屉（层级取 `dialog` + `nestedOverlayZ`） | `open`、`side`（`left` / `right`）；`close` | 自绘侧栏抽屉（设置页原 `settings-sidebar-drawer`） |
| `AppConfirmDialog` + `useConfirm()` | 全局二次确认（渲染端已挂在 `app.vue`，层级 `confirm`） | `useConfirm({ title, message, confirmText?, cancelText?, danger? })` → `Promise<boolean>` | 浏览器原生 `confirm()` / `alert()`、自绘确认弹窗 |
| `AppButton` | 按钮（内胆 `UButton`；五态齐全，`loading` 保留原标签 + 内联 spinner） | `variant`（`primary` / `secondary` / `ghost` / `danger`）、`size`（`sm` / `md` / `lg`）、`disabled`、`loading`、`type` | 裸 `<button>`、自写 `.btn-*` 类 |
| `AppInput` | 文本 / 数字输入（`:focus-visible`） | `modelValue`、`type`、`placeholder`、`disabled`、`error`、`step`、`min`、`max`、`maxlength`、`inputId`；`update:modelValue` | 裸 `<input>` |
| `AppRangeInput` | 连续范围滑杆（原生键盘操作） | `modelValue: number`、`min`、`max`、`step`、`ariaLabel`、`ariaValueText`、`disabled`；`update:modelValue` | 裸 `<input type="range">`、手写滑杆 |
| `AppToggle` | 开关（内胆 reka-ui `Switch`，自带 role / 键盘） | `modelValue: boolean`、`disabled`、`label`；`update:modelValue` | `<div @click>` 手写开关、原生 checkbox |
| `AppSelect` | 下拉单选（内胆 `USelect`） | `modelValue`、`items`（`{ label, value }[]` 或 `string[]`）、`placeholder`、`disabled`、`size`、`hostZ`、`ariaLabel`、`dataTestid`；`update:modelValue` / `change` | 裸 `<select>`、自绘下拉 |
| `AppDatePicker` | 日期 / 区间选择（内胆 `UCalendar`；`embedded=true` 只渲染日历本体，否则再包一层 `UPopover`） | `modelValue`（`'YYYY-MM-DD'` / `[start, end]` / `null`，对外一律字符串）、`range`、`min`、`max`、`embedded`、`disabled`、`hostZ`、`ariaLabel`、`dataTestid`；`update:modelValue` / `change` | `<input type="date">`、手写日历；MUST NOT 接受原生 `Date`（日期口径沿用 `utils/todayKey` 的本地日历日，禁 `toISOString`） |
| `AppTabs` | 分区 tab（内胆 reka-ui `Tabs`，只渲染触发器、内容由宿主渲染；键盘 ←→ 切换） | `modelValue`、`items`（`{ label, value }[]`）、`disabled`、`ariaLabel`、`dataTestid`；`update:modelValue` / `change` | 手搓 `role="tab"` 按钮组（设置页原 `SettingsTabsNav`） |
| `AppSegmentedControl` | 互斥筛选的分段控件（内胆 reka-ui `RadioGroup`；选中项 `aria-checked`） | `modelValue`、`items`（`{ label, value }[]`）、`size`（`sm` / `md` / `lg`）、`disabled`、`ariaLabel`、`dataTestid`；`update:modelValue` / `change` | 三份手写分段按钮（`FeedMasterList` / `FeedSourceQualityBlock` / `SettingsSectionQueues`）；MUST NOT 拿 `AppTabs` 顶替（tab 是分区切换、分段控件是互斥筛选，混用会把 `role=tab` 贴到筛选器上） |
| `AppPopover` | 锚定瞬时浮层容器（内胆 `UPopover`；行处理状态、通知面板、列表标题栏两个筛选面板） | `open`、`hostZ`、`disabled`、`mode`（`click` / `hover`）；`update:open`；插槽 `default`（触发器）/ `content` | 手写 `.head-pop` 面板、floating-ui 自绘 popover |
| `AppDropdownMenu` | 锚定菜单（内胆 `UDropdownMenu`；顶栏溢出 / 订阅源更多 / 文章状态「更多操作」） | `open`、`hostZ`、`disabled`；`update:open`；插槽 `default` / `content` / `item` | 手写「更多」菜单、floating-ui 菜单 |
| `AppTooltip` | 悬浮提示（内胆 `UTooltip`，层级 `toast`） | `content`、`disabled`、`placement`、`delay`（400） | 原生 `title=` 充当可访问名、floating-ui 自绘 tooltip |
| `AppProgress` | 只读进度条：单段用 `UProgress`，分段及不确定态用 reka-ui `Progress`；减少动态效果时不做过渡 | `label`（可访问名）、`value`（`null` 为不确定态）、`max`、`secondary`（第二段）、`status`（`neutral` / `warning` / `error`）、`valueText`、`size`（`xs` / `sm` / `md`） | 手写 `role="progressbar"`、拼叠多条进度条 |
| `AppSkeleton` | 骨架屏（静止底色 + 独立高光层，统一 shimmer `--animate-skeleton`） | `variant`（`text` / `rect` / `circle`）、`width`、`height`、`lines`、`label`、`dataTestid` | 各自前缀的骨架屏类（`fsq-skeleton` / `obs-skeleton` 等）、纯 spinner 列表加载态、单块 `rect` 填满整块内容区 |
| `AppPagination` | 「第 x / y 页 · 共 z 条」+ 上一页 / 下一页 | `page`、`total`、`perPage`、`ariaLabel`、`dataTestid`；`update:page` / `change` | 逐字重复的分页（`TagQueuePanel` / `EmbeddingQueuePanel` 两套） |
| `AppSaveStatus` | 显式保存的状态行（规则见「保存反馈与破坏性确认」） | `status`（`idle` / `saving` / `saved` / `error`）、`error`、`dataTestid`；`retry` | 各写各的行内「保存中…/已保存」文案 |
| `AppSectionHeader` | 区块标题 | `title`、`description`、`icon` / `iconName` | 手写 section 头 |
| 全局类 `.scroll-thin` | 页面内部滚动区（`overflow: auto/scroll` 的栏、栏内列表、横向日期条、边注栏） | 类名（`app/assets/css/main.css`） | 裸写 `scrollbar-width` / 硬编码滚动条颜色 |

**滚动条红线**（`unify-inner-scrollbar-style`，2026-11-18）：内部滚动区一律挂 `.scroll-thin`，禁止裸写 `scrollbar-width` 或硬编码颜色。两条机制必须记住——① 一旦声明 `scrollbar-width`/`scrollbar-color`，Chromium(≥121)/Firefox 就接管绘制并**忽略同元素的 `::-webkit-scrollbar`**（伪元素只能当老引擎兜底）；② `scrollbar-color` **继承**、`scrollbar-width` **不继承**，所以**每个滚动容器自己挂类**，指望父级带下去只会得到「颜色变了、宽度没变」。页面级 10px 杂志条（`main.css` 全局 `::-webkit-scrollbar` 段）不在此列。回归由 `app/assets/css/scrollbar-style.test.ts` 机械守住。

页面布局模式与弹窗尺寸档的完整契约（批准基线、双视口验收、例外登记）→ [layout.md](layout.md)。

**表里没有的控件怎么办（三步，别在页面里手搓）**：① 先查本表与 `layout.md`「组件速查」，能复用就直接复用；② 确实没有 → 在 `front/app/components/ui/` 新建 `App*` 外壳，内胆优先 `@nuxt/ui` / reka-ui（禁引 `@nuxt/ui` 的裸模块：`#build/ui/*` 在 vitest 下不可解析，外壳模板里用 `U*` 让 Nuxt 自动导入）；根元素必须 `v-bind="scopeAttrs"`（`useScopeAttrs()`）把调用方的 `data-v-*` 转出去，否则页面 scoped 样式会静默失效；③ 落地后同步三处：本表加一行（含「它替代了什么」）、`front/app/components/ui/primitives-contract.test.ts` 的试点/基线清单、外壳自己的单测。动效、层级、可访问名按 [interaction.md](interaction.md) 与 `ui/layout-contract.ts` 取值，不另立数值。

## 动效 token（单一来源 `main.css` `@theme static`）

时长与缓动 MUST 只定义在 `front/app/assets/css/main.css` 的 `@theme static`，组件样式 MUST 只引用 token、MUST NOT 写死时长数值（法条：`openspec/specs/frontend-motion-contract`；`primitives-contract.test.ts` 守 token 与减动兜底块存在）。Tailwind v4 没有 `--duration-*` 命名空间，这些时长 token 不产生工具类：模板写 `duration-(--duration-fast)`，CSS 写 `var(--duration-fast)`。取值以 `main.css` 为准，改 token 必须同步本表。

| token | 值 | 用途 |
|---|---|---|
| `--duration-fast` | 120ms | hover 换色、按压、浮层出场 |
| `--duration-base` | 200ms | 浮层进场、内嵌展开 / 收起、toast 进出场；`--default-transition-duration` 同值 |
| `--duration-slow` | 320ms | 打标队列进度条宽度过渡、设置页边注脉冲的时长基数 |
| `--duration-skeleton` | 1400ms | 骨架屏高光扫描周期（循环动画专用，不用于过渡） |
| 缓动 | 进场 `ease-out`、出场 `ease-in`、位移 `ease-in-out`（复用 Tailwind 内置曲线，MUST NOT 新造 `--ease-enter` 之类别名；`--default-transition-timing-function: var(--ease-out)`） | — |
| `--animate-skeleton` | `skeleton` keyframes + `--duration-skeleton` + `ease-in-out` infinite | 骨架屏唯一动画（`AppSkeleton`） |

- 裸 `transition-colors` 等未显式指定时长的过渡自动落进 base + ease-out（`--default-transition-duration` / `--default-transition-timing-function`）。
- 按压：实心 / 描边按钮 `active:scale-[.98]` + 颜色加深；ghost / 纯图标只加深；MUST NOT 改变布局尺寸。焦点环：2px `--color-input-focus`、偏移 2px、仅 `:focus-visible`；MUST NOT 出现无替代的 `outline: none`。
- 浮层进出场 = 透明度 0→1 + 6px 位移，进场 base ease-out、出场 fast ease-in；Esc / 点外部即刻触发关闭、焦点回触发控件。库弹层（Popover / Select / DropdownMenu）经 `app.config.ts` 对应 `content` 槽位换成同一套（`data-[state=open]:animate-in fade-in slide-in-from-top-1.5 duration-(--duration-base) ease-out`，closed 反向 fast + ease-in）。
- 减动：`@media (prefers-reduced-motion: reduce)` 一条全局兜底（`main.css`：`*`、`*::before`、`*::after` 的 animation / transition 时长压到 0.01ms、迭代 1 次、delay 0），对库弹层与工具类同样生效；MUST NOT 逐组件写 `motion-reduce:` 分支。
- 动画只用 `transform` / `opacity`，MUST NOT 动画布局属性、MUST NOT `transition-all`、MUST NOT 新写无限循环的脉冲；共享 keyframes 不新写（Tailwind 内置 `spin` / `pulse`、tw-animate-css `animate-in fade-in`）。登记在册的例外：① 日报 Peel 翻页转场（`composables/usePeelTransition.ts` + `components/PeelTransition.vue`，gsap 时间线，不受 CSS 兜底影响）；② 首页前景坞 `.foreground-dock` 与 `.home-map` 的同步 `height` 过渡（`rework-home-dock-handle-and-source-jump`，两侧声明一致 `--duration-base` + `--ease-spring`，仅此两处、各自 `prefers-reduced-motion` 下 `transition: none`，见 `layout.md` 坞解剖）。

### 骨架屏（同形占位）

1. 底色固定不动；只有独立高光层用 `transform` 扫过。每行裁掉超出边界的高光，不盖住邻近内容。
2. 用布局容器把多个 `AppSkeleton` 拼成内容轮廓：行数、行高、行距和分栏比例都对齐，换成真实内容时不跳动。不得用单块 `rect` 填满内容区，也不要在调用处自定骨架颜色或动画。全仓 `variant="rect"` + `height="100%"` 的基线为 0，由 `front/app/components/ui/primitives-contract.test.ts` 守住。
3. 两套主题都要看得清轮廓，深色下底色要比所在表面略亮：

   | token | 浅色（editorial） | 深色（dark） |
   |---|---|---|
   | `--color-skeleton-base` | `var(--raw-stone-200)` | `#22303d` |
   | `--color-skeleton-highlight` | `rgba(255, 255, 255, 0.65)` | `rgba(255, 255, 255, 0.12)` |

4. 高光按 `--duration-skeleton` 每 1400ms 扫一轮。开启「减少动态效果」时高光不扫描，只留静止底色。

注意：浅色底色与 `--color-bg-elevated-strong` 同值，骨架别放在该表面上（会隐形）；第 2 条的守卫只认源码里的静态写法（含单双引号、绑定字面量、`v-bind`、kebab-case 标签、`style` 内联高），运行时拼出来的高度不归它管。

契约见 [ui-primitives「骨架屏与内容同形」](../../../../openspec/specs/ui-primitives/spec.md)与 [frontend-motion-contract「骨架 shimmer 只动高光层」](../../../../openspec/specs/frontend-motion-contract/spec.md)。

## 保存反馈与破坏性确认

| 场景 | 规则 |
|---|---|
| 即时保存（改即生效的开关 / 下拉，如设置页订阅源字段） | 成功 MUST NOT 提示；失败 MUST `useNotify().error(后端文案)` 并把字段回滚到保存前的值；请求在途控件 `disabled` |
| 显式保存（保存按钮，如代理 / RSSHub / 数据源 / 定时 / Firecrawl / 博查） | 按钮旁 MUST 放 `<AppSaveStatus>`：`saving` →「保存中…」、`saved` →「已保存」、`error` →「保存失败 · 重试」（`retry` 事件重发）；状态行 MUST 常驻到下一次编辑，MUST NOT 加自动消失计时器；MUST NOT 各写各的行内文案 |
| 破坏性操作（删除 / 清空 / 停用等不可逆或影响面大的动作） | MUST `useConfirm({ danger: true })` 走全局 `AppConfirmDialog`（层级 `confirm`；说明后果、确认按钮 danger 色）；MUST NOT 用浏览器原生 `confirm()` / `alert()`，MUST NOT 自绘确认弹窗 |

两种保存模式各有既有 spec 场景，MUST NOT 互改语义（只统一反馈形态）；状态行是「状态结论」类文字（见 [interaction.md](interaction.md)），不加教学语。

## 图标

使用 Iconify，不引入新的图标库。两套管线并存、都离线：

- 业务代码 `<Icon icon="mdi:…">`（`@iconify/vue` + 本地子集 `app/assets/iconify-subset.json`；`app/assets/iconify-subset.test.ts` 守「子集必须覆盖所有用到的 mdi 名」）不动。
- 公用外壳内的库图标经 `@nuxt/icon`：`app.config.ts` 的 `ui.icons` 把库默认图标全部改指 mdi（名字 MUST 已在 `iconify-subset.json`，缺就 `pnpm generate:icons`）；`nuxt.config.ts` `icon.fallbackToApi: false` + `clientBundle.scan.globInclude: ['app/app.config.ts', 'app/components/ui/**']`（`@nuxt/icon@2.2.0` 只认 `globInclude`，写成 `include` 会被静默忽略、打包退回全量）——图标 MUST 构建期打包，运行时 MUST NOT 向外部图标服务取图（缺图渲染空白而不是联网）。

## Observability 数据展示分层

可观测信号（质量 / 匹配度 / 贴合度等）的前端展示遵循**分层哲学**，避免数字污染沉浸阅读：

- **正文极轻**：用形态 / 色彩 / 降级表达状态，**不直接渲染数字**。
- **分数进探究区**：具体数值与明细只在 hover 或展开的探究区呈现。
- **软降级保信息**：离群 / 异常项做视觉降级（灰 token + 折叠 + 标记），**不删除**，由用户甄别。
- **token 派生**：降级 / 分档样式从 Layer 2 语义 token 派生，不在 utils 里硬编码颜色（纯函数只产布尔判定 / 中文标签，如 `topicAnchor.ts` / `matchQuality.ts` / `threadFit.ts`）。

具体三系列实例（日报 section 头部徽章 + thread 行降级）见 [daily-report.md](../../flow/daily-report.md) §4；本规范仅收敛为跨 feature 可复用的展示约定。

## 玻璃面板（首页与阅读层）

| Layer 2 token | 用途 |
| --- | --- |
| `--glass-bg`、`--glass-blur`、`--glass-saturate` | 两套主题各一档背景，模糊 24px；底色不透明度不低于 `.78` |
| `--glass-edge`、`--glass-highlight`、`--glass-shadow` | 外侧勾边、内侧高光、单层软阴影；不可用阴影模拟描边 |
| `--glass-card` | 玻璃内部的不透明卡片底，也是玻璃不可用或减少透明时的外壳底 |
| `--glass-text`、`--glass-text-secondary`、`--glass-text-muted` | 主／次文字至少 4.5:1；弱化文字至少 3:1，不单独承载信息 |
| `--color-panel-sunken`、`--color-panel-skeleton`、`--color-pane-skeleton` | 面板底轨、面板骨架、阅读纸面骨架；不重绑全局暖色 token |
| `--color-success-text` | 成功徽章文字，与其背景至少 4.5:1；不拿 `--color-success` 当文字色 |

- 统一外壳用 `AppGlassSurface`：`as` 默认 `div`，透传根元素属性。调用方负责布局、动效和内部卡片；内部卡片不再套玻璃。回退保留双线描边和单层阴影。
- 面板及阅读标题／导语显式用 `--font-sans`（自托管 Noto Sans SC，400／500／600／700，按 Unicode 分片加载）；文章正文保留衬线。
- 入退场用 `--ease-spring`，悬停和状态切换用 `--ease-standard`，时长复用既有 token。只过渡 `transform`、`opacity`、`box-shadow`，不对模糊做动画；减少动效时停在可见终态。

## 资料来源

本规范源自 v1.3.3 架构深化，内容收敛自原 `front/AGENTS.md` §主题系统 与 `development.md` §前端样式约定。

组件家族补全、动效 token、`--ui-*` 映射、图标离线与保存反馈：`standardize-ui-primitives-and-motion`（design D2–D5、D11、D14；法条 `openspec/specs/ui-primitives`、`frontend-motion-contract`）。
