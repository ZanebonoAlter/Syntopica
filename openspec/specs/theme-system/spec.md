<!-- domain: ui -->

# theme-system Specification

## Purpose

三层 CSS 变量 token 架构和双主题切换系统（editorial ↔ dark）：Primitive token 定义原始色值，Semantic token 跟主题走，Component token 由复杂组件按需定义；`useTheme()` composable 管理主题状态。权威源在 [`standard/frontend/theming.md`](../../../docs/reference/standard/frontend/theming.md)，本 spec 固化浏览器回归级行为契约。

## Capability

三层 CSS 变量 token 架构和双主题切换系统。Primitive token 定义原始色值，Semantic token 跟主题走，Component token 由复杂组件按需定义。`useTheme()` composable 管理主题状态。

## API

### useTheme()

```typescript
interface UseThemeReturn {
  /** 当前主题名 */
  theme: Readonly<Ref<Theme>>
  /** 设置主题 */
  setTheme(theme: Theme): void
  /** 切换 editorial ↔ dark */
  toggleTheme(): void
  /** 当前是否 dark */
  isDark: Readonly<Ref<boolean>>
}

type Theme = 'editorial' | 'dark'

function useTheme(): UseThemeReturn
```

**行为**：
- 首次调用时从 `localStorage.getItem('syntopica-theme')` 读取，默认 `'editorial'`
- `setTheme()` 更新 `localStorage` + `useHead({ htmlAttrs: { 'data-theme': theme } })` (SSR-safe，避免 FOUC)
- 模块级单例：所有组件共享同一个 `currentTheme` ref

### 页面级主题锁定

TagsPage 和 TopicGraphPage 进入时自动切换到 dark，离开时恢复：

```typescript
// 由各页面组件自行调用，不在 useTheme 内部自动处理
const { setTheme, theme } = useTheme()
let saved: Theme

onMounted(() => {
  saved = theme.value
  setTheme('dark')
})
onUnmounted(() => {
  setTheme(saved)
})
```

## Token Catalog

### Layer 1: Primitive (`--raw-*`)

只在 Layer 2 定义中引用，不在组件中直接使用（图表等非 UI 场景除外）。

| Family | Tones | 用途 |
|--------|-------|------|
| `--raw-slate-*` | 50~900 | 蓝灰色板，替代旧 `--color-ink-*` |
| `--raw-stone-*` | 50~900 | 暖灰色板，替代旧 `--color-paper-*` |
| `--raw-red-*` | 50~900 | 红色板，替代旧 `--color-print-red-*` |
| `--raw-amber-*` | 400, 500 | 琥珀色，dark 主题强调 |
| `--raw-blue-*` | 400, 500 | 蓝色，辅助 |
| `--raw-teal-*` | 500, 600 | 青色，成功色系 |
| `--raw-indigo-*` | 500 | 靛蓝，信息色系 |
| `--raw-success` | 单值 | 语义绿 |
| `--raw-warning` | 单值 | 语义黄 |
| `--raw-error` | 单值 | 语义红 |
| `--raw-info` | 单值 | 语义蓝 |

### Layer 2: Semantic (`--color-*`, `--shadow-*`)

每个主题定义一套完整映射。组件直接引用这一层。

| Token | Editorial | Dark | 用途 |
|-------|-----------|------|------|
| `--color-bg-base` | `var(--raw-stone-50)` `#faf7f2` | `#080c12` | 页面底色 |
| `--color-bg-elevated` | `var(--raw-stone-100)` `#f5f0e6` | `rgba(17,27,38,0.98)` | 卡片/面板 |
| `--color-bg-sunken` | `var(--raw-stone-200)` `#e8dfd1` | `#0e161d` | 嵌入区域 |
| `--color-bg-overlay` | `rgba(26,26,26,0.4)` | `rgba(8,12,18,0.75)` | 遮罩 |
| `--color-bg-hover` | `rgba(255,255,255,0.85)` | `rgba(255,255,255,0.06)` | 悬停态 |
| `--color-bg-active` | `rgba(255,255,255,0.6)` | `rgba(255,255,255,0.08)` | 激活态 |
| `--color-text-primary` | `#1a1a1a` | `rgba(255,255,255,0.9)` | 主文字 |
| `--color-text-secondary` | `#5a5a5a` | `rgba(255,255,255,0.6)` | 次要文字 |
| `--color-text-muted` | `#8a8a8a` | `rgba(255,255,255,0.35)` | 辅助文字 |
| `--color-text-inverted` | `#faf7f2` | `#1a1a1a` | 反色文字 |
| `--color-border-subtle` | `rgba(26,26,26,0.08)` | `rgba(255,255,255,0.06)` | 微弱边框 |
| `--color-border-medium` | `rgba(26,26,26,0.15)` | `rgba(255,255,255,0.10)` | 中等边框 |
| `--color-border-strong` | `rgba(26,26,26,0.25)` | `rgba(255,255,255,0.18)` | 强边框 |
| `--color-accent` | `var(--raw-red-500)` | `rgba(240,138,75,0.85)` | 强调色 |
| `--color-accent-hover` | `var(--raw-red-600)` | `rgba(240,138,75,1)` | 强调悬停 |
| `--color-accent-subtle` | `rgba(217,74,74,0.08)` | `rgba(240,138,75,0.08)` | 强调淡底 |
| `--color-secondary` | `var(--raw-amber-500)` | `rgba(99,179,237,0.85)` | 辅助色 |
| `--color-tertiary` | `var(--raw-blue-400)` | `rgba(63,124,255,0.85)` | 第三色 |
| `--color-success` | `var(--raw-success)` | `var(--raw-success)` | 成功 |
| `--color-warning` | `var(--raw-warning)` | `var(--raw-warning)` | 警告 |
| `--color-error` | `var(--raw-error)` | `var(--raw-error)` | 错误 |
| `--color-info` | `var(--raw-info)` | `var(--raw-info)` | 信息 |
| `--color-input-bg` | `rgba(255,255,255,0.6)` | `rgba(255,255,255,0.04)` | 输入框底 |
| `--color-input-border` | `rgba(26,26,26,0.12)` | `rgba(255,255,255,0.10)` | 输入框边框 |
| `--color-input-focus` | `var(--raw-red-500)` | `rgba(240,138,75,0.85)` | 输入框聚焦 |
| `--color-dialog-bg` | `rgba(255,255,255,0.95)` | `rgba(17,27,38,0.98)` | 对话框底 |
| `--color-dialog-header` | `transparent` | `rgba(255,255,255,0.03)` | 对话框头 |
| `--color-dialog-divider` | `rgba(26,26,26,0.06)` | `rgba(255,255,255,0.06)` | 对话框分割线 |
| `--shadow-subtle` | `0 1px 3px rgba(26,26,26,0.06)` | `0 1px 3px rgba(0,0,0,0.3)` | 微阴影 |
| `--shadow-medium` | `0 2px 8px rgba(26,26,26,0.08)` | `0 2px 8px rgba(0,0,0,0.4)` | 中阴影 |
| `--shadow-strong` | `0 4px 16px rgba(26,26,26,0.12)` | `0 4px 16px rgba(0,0,0,0.5)` | 强阴影 |
| `--shadow-print` | 印刷阴影 | 暗色印刷阴影 | 特殊 |
| `--color-tag-event` | `rgba(196,136,60,0.85)` | `rgba(245,158,11,0.72)` | 事件分类色 |
| `--color-tag-event-bg` | `rgba(196,136,60,0.12)` | `rgba(245,158,11,0.18)` | 事件分类底色 |
| `--color-tag-event-border` | `rgba(196,136,60,0.25)` | `rgba(245,158,11,0.32)` | 事件分类边框 |
| `--color-tag-person` | `rgba(45,138,122,0.85)` | `rgba(16,185,129,0.72)` | 人物分类色 |
| `--color-tag-person-bg` | `rgba(45,138,122,0.12)` | `rgba(16,185,129,0.18)` | 人物分类底色 |
| `--color-tag-person-border` | `rgba(45,138,122,0.25)` | `rgba(16,185,129,0.32)` | 人物分类边框 |
| `--color-tag-keyword` | `rgba(74,93,138,0.85)` | `rgba(99,102,241,0.72)` | 关键词分类色 |
| `--color-tag-keyword-bg` | `rgba(74,93,138,0.12)` | `rgba(99,102,241,0.18)` | 关键词分类底色 |
| `--color-tag-keyword-border` | `rgba(74,93,138,0.25)` | `rgba(99,102,241,0.32)` | 关键词分类边框 |
| `--color-link` | `rgba(63,124,255,0.9)` | `rgba(99,179,237,0.9)` | 交互蓝色 |
| `--color-link-hover` | `rgba(63,124,255,1)` | `rgba(99,179,237,1)` | 交互蓝悬停 |
| `--color-link-subtle` | `rgba(63,124,255,0.08)` | `rgba(99,179,237,0.1)` | 交互蓝淡底 |
| `--color-link-border` | `rgba(63,124,255,0.2)` | `rgba(99,179,237,0.25)` | 交互蓝边框 |
| `--color-link-border-hover` | `rgba(63,124,255,0.4)` | `rgba(99,179,237,0.5)` | 交互蓝边框悬停 |

### Layer 3: Component (`--dialog-*`, `--button-*`, `--input-*`, `--toggle-*`)

由组件内部定义，映射到 Layer 2。详见各组件 spec。

## Migration

### 删除的旧 Token

```
--color-bg-primary      (孤儿，直接删除)
--color-bg-secondary    (孤儿，直接删除)
--color-bg-tertiary     (孤儿，直接删除)
--color-bg-card         (孤儿，直接删除)
--color-bg-hover        (旧定义删除，由 Layer 2 同名语义 token 替代)
--text-primary          (孤儿，直接删除)
--text-secondary        (孤儿，直接删除)
--text-muted            (孤儿，直接删除)
--text-inverted         (孤儿，直接删除)
```

### 替换的旧 Token

```
--color-ink-50~900       → --raw-slate-50~900 (或语义 token)
--color-ink-black        → --color-text-primary
--color-ink-dark         → --color-text-secondary
--color-ink-medium       → --color-text-secondary
--color-ink-light        → --color-text-muted
--color-ink-muted        → --color-text-muted
--color-paper-ivory      → --color-bg-base
--color-paper-cream      → --color-bg-elevated
--color-paper-warm       → --color-bg-sunken
--color-paper-sand       → --color-bg-sunken
--color-print-red-50~900 → --raw-red-50~900 (或语义 token)
--color-accent-teal      → --raw-teal-500
--color-accent-amber     → --raw-amber-500
--color-accent-indigo    → --raw-indigo-500
--color-accent-forest    → --raw-teal-600
```

### 保留的 Token (同名，值由主题决定)

```
--color-border-subtle
--color-border-medium
--color-border-strong
--shadow-subtle
--shadow-medium
--shadow-strong
--shadow-print
--color-success
--color-warning
--color-error
--color-info
```

## Constraints

- `data-theme` 必须挂在 `<html>` 元素上，确保全局级联
- 不使用 Tailwind `dark:` 前缀
- Primitive token 只在 Layer 2 的 `[data-theme]` 块内引用，不在组件 `.vue`/`.css` 中直接使用
- `useTheme()` 是模块级单例，不是 composable 实例级状态
- 主题切换不需要 CSS transition（直接切换）
- `localStorage` key: `'syntopica-theme'`
- Nuxt SSR 兼容：使用 `useHead({ htmlAttrs })` 设置 html 属性，避免 FOUC

## Requirements

### Requirement: Global theme ownership

用户选择的主题 SHALL 同时作用于 Feed、Tags、TopicGraph、Global Settings，以及首页脉络地图模式的 DOM 层（站名徽章、站点卡、顶栏控制条、新手指引遮罩与舞台底色）。首页 3D 场景配色不在此列，由昼夜循环决定（见 `home-pipeline-map`）。页面 SHALL NOT 在挂载时强制覆盖用户主题；首页地图模式 MUST NOT 因未打开阅读层而把控制条或徽章固定为浅色配色。

#### Scenario: Navigate between pages

- **GIVEN** 用户已选择 `editorial`
- **WHEN** 用户依次进入 Tags 和 TopicGraph
- **THEN** `<html data-theme>` 保持 `editorial`
- **AND** 返回 Feed 后仍保持 `editorial`

#### Scenario: 首页地图模式随主题

- **GIVEN** 用户已选择 `dark`
- **WHEN** 用户打开 `/`（未开阅读层）
- **THEN** 站名徽章、站点卡与顶栏控制条使用 dark token，深底浅字
- **AND** 3D 场景配色与 editorial 下相同

#### Scenario: 返回首页主题不被覆盖

- **GIVEN** 用户已选择 `dark`
- **WHEN** 用户从 `/settings` 返回 `/`
- **THEN** `<html data-theme>` 仍为 `dark`，首页 DOM 层按 dark 渲染

### Requirement: First-paint theme

应用 SHALL 在首次可见绘制前为 `<html>` 设置 `editorial` 或 `dark`，不得出现 `data-theme` 缺失后再切换的可见闪烁。

#### Scenario: Reload persisted dark theme

- **GIVEN** `syntopica-theme` 保存为 `dark`
- **WHEN** 用户刷新页面
- **THEN** 首次绘制即使用 dark token
- **AND** 页面不得先显示 editorial surface

### Requirement: Semantic surfaces

普通页面栏、卡片、面板、空状态、表单和统计卡 SHALL 使用主题响应的 semantic surface token。`--color-bg-overlay` SHALL 仅用于覆盖页面的模态遮罩。

**浮层面板 SHALL 允许使用玻璃表面 token 族**（`--glass-bg` / `--glass-blur` / `--glass-saturate` / `--glass-highlight` / `--glass-edge` / `--glass-shadow` / `--glass-card` / `--glass-text*`），两套主题各一套，玻璃不透明度 MUST NOT 低于 `.78`（`.62` 档实测次级与弱化文字不达对比度下限）。玻璃表面 MUST 由「底 + 模糊 + 双线描边 + 单层软阴影」四件组成；描边 MUST 用 `border` 或伪元素实现，MUST NOT 写进 `box-shadow`；`box-shadow` MUST 只有一层。玻璃 MUST 只用作面板表面，MUST NOT 用作卡片底、MUST NOT 双层叠加模糊。面板**内部**的卡片 MUST 用不透明 `--glass-card`（冷白），MUST NOT 用 editorial 的 `--color-bg-elevated`（米黄）。

#### Scenario: Dark Feed reader

- **WHEN** Feed 处于 dark
- **THEN** Header、文章卡、未选文章空状态、正文占位和全屏容器均使用 dark surface
- **AND** 不出现非媒体用途的大面积固定白色背景

#### Scenario: Editorial Tags header

- **WHEN** Tags 处于 editorial
- **THEN** topbar 使用 editorial surface
- **AND** 不呈现模态遮罩式灰层

#### Scenario: 玻璃面板在两套主题下都可读

- **WHEN** 用户在 editorial 或 dark 主题下打开首页，看到坞 / 建筑 HUD / 队列抽屉
- **THEN** 面板底不透明度 ≥ `.78`，主文字与次级文字对面板底对比度 ≥ 4.5:1，弱化文字 ≥ 3:1 且不承载唯一信息

#### Scenario: 面板内卡片不叠第二层玻璃

- **WHEN** 面板内出现卡片（引擎卡、队列卡片行、列表行）
- **THEN** 卡片用不透明 `--glass-card`，不再加 `backdrop-filter`，也不出现米黄底

#### Scenario: 减少透明时回退到冷白

- **WHEN** `backdrop-filter` 不可用，或用户开启「减少透明」
- **THEN** 面板回退到不透明 `--glass-card`（冷白）并保留双线描边与单层阴影，内容与排版不变；MUST NOT 回退到 `--color-bg-elevated`（米黄）

### Requirement: Theme-aware settings

Global Settings 的六个 tab SHALL 在两种主题下保持可读层级。统计卡可以保留状态色相，但 SHALL 使用主题响应的低强调背景。

#### Scenario: Dark settings

- **WHEN** Global Settings 处于 dark
- **THEN** General 和 Preferences 不出现亮白渐变或大面积白卡
- **AND** Queues、Schedulers、Firecrawl 的标题、辅助文字、状态和操作控件均清晰可辨

### Requirement: Accessible controls

主题切换文案 SHALL 明确描述目标主题。按钮文字与背景 SHALL 使用不同语义 token，并在正常、hover、focus、disabled 状态下保持可辨识。

#### Scenario: Theme toggle label

- **GIVEN** 当前主题为 dark
- **THEN** 切换按钮的可访问名称为“切换为浅色模式”

#### Scenario: Tags add button

- **WHEN** Tags 板块详情显示“添加”按钮
- **THEN** 按钮文字不得与背景使用相同 computed color

### Requirement: Theme-aware visualizations

TopicGraph、Tags 中的 SVG、Canvas、公式和 CSS gradient SHALL 从当前主题 token 派生颜色，并在主题变化后更新。

#### Scenario: Matching formula in editorial

- **WHEN** MatchingConfigDialog 处于 editorial
- **THEN** 公式与公式容器具有清晰对比度
- **AND** 公式文字不得固定为白色

#### Scenario: TopicGraph route availability

- **WHEN** 用户访问 `/topics`
- **THEN** 页面无 CSS/Vite 编译错误
- **AND** 图谱可在当前用户主题下渲染

### Requirement: 内部滚动区滚动条跟随主题

凡页面的**内部滚动区**（`overflow` 为 `auto`/`scroll` 的栏、栏内列表、横向日期条、边注栏、文章列表等，不含页面级 `body` 滚动条）其滚动条 SHALL 通过全局工具类 `.scroll-thin` 复用同一套样式，SHALL NOT 在组件 scoped 样式里另写 `scrollbar-*` 配色/宽度声明（`scrollbar-gutter: stable` 这类布局预留属性不在此列）。

`.scroll-thin` SHALL 同时声明 `scrollbar-width: thin` 与 `scrollbar-color: var(--color-border-strong) transparent`，并 MAY 同时声明 `::-webkit-scrollbar` 系列伪元素兜底。三条机制 MUST 被一并理解，缺一条就会退回缺陷：

1. 标准属性一旦声明，Chromium（≥121）/ Firefox 会接管绘制并**忽略同元素的 `::-webkit-scrollbar`**——所以颜色 MUST 走标准属性，伪元素只是老引擎兜底；
2. `scrollbar-color` **继承**、`scrollbar-width` **不继承**（CSS Scrollbars L1）——所以**每个**滚动容器 MUST 自己挂 `.scroll-thin`，SHALL NOT 依赖父级把粗细带下去（父级只能把颜色带下去）；
3. 标准通道**没有 hover 语法**——hover 变亮 MAY 由 `::-webkit-scrollbar-thumb:hover` 提供给老 Chromium，SHALL NOT 被写成现代浏览器的可见行为或验收点。

滚动条颜色 SHALL 只来自 Layer 2 semantic token（拇指 `--color-border-strong`），SHALL NOT 硬编码色值、SHALL NOT 用与主题无关的固定浅色——否则 dark 主题下会出现浅色条或（深色硬编码时）几乎看不见的拇指。

页面级滚动条（`body` / 页面壳的 10px 「杂志条」及其 `::-webkit-scrollbar` 全局段）不在本要求范围内，SHALL NOT 因本要求改变。

#### Scenario: dark 主题下的内部滚动区

- **GIVEN** 主题为 `dark`，且某内部滚动区（如叙事工坊雷达总览左右两栏、文章列表）内容溢出
- **WHEN** 滚动条渲染出来
- **THEN** 该容器的 computed `scrollbar-width` SHALL 为 `thin`
- **AND** computed `scrollbar-color` SHALL 为 `rgba(255, 255, 255, 0.18)`（`--color-border-strong` 的 dark 值）与透明轨道，SHALL NOT 为系统浅色原生条

#### Scenario: editorial 主题下的内部滚动区

- **GIVEN** 主题为 `editorial`
- **WHEN** 同一内部滚动区内容溢出
- **THEN** computed `scrollbar-color` SHALL 为 `rgba(26, 26, 26, 0.25)`（`--color-border-strong` 的 editorial 值）
- **AND** 细条语义与 dark 主题一致（同档 `thin`）

#### Scenario: 单一事实源与「类挂在滚动容器本身」

- **GIVEN** 仓库内任一内部滚动区容器
- **WHEN** 检查其滚动条声明
- **THEN** 该容器的 class 属性 SHALL 含 `.scroll-thin`（挂在滚动容器**本身**，不是相邻 wrapper）
- **AND** 该文件 SHALL NOT 残留 `scrollbar-*` 配色/宽度声明（生命线 `.drm-lifeline__scroll` 为显式豁免）
- **AND** `.scroll-thin` SHALL 同时包含标准属性与 `::-webkit-scrollbar` 兜底（回归测试机械断言）

#### Scenario: 页面级滚动条不受影响

- **WHEN** 应用任意页面整体滚动
- **THEN** 页面级滚动条 SHALL 保持既有 10px 杂志条样式（`--color-bg-sunken` 轨 + `--color-border-medium` 拇指）
- **AND** `html` 的 computed `scrollbar-color` SHALL 保持 `auto`（内部工具类的颜色继承不得从 `html` 起算）

### Requirement: 面板内冷灰与徽章文字 token

面板内的底轨与骨架 SHALL 走 Layer 2 token `--color-panel-sunken`（editorial `#eceff3` / dark `#0d1218`）与 `--color-panel-skeleton`（editorial `#d5dbe3` / dark `#22303d`），占位 MUST 比轨道显眼；阅读区纸面的骨架 SHALL 单独一档 `--color-pane-skeleton`（editorial `#e6e9ee` / dark `#22303d`）。状态徽章 / pill 的文字色 MUST 用 `-text` 系 token（`--color-error-text` / `--color-warning-text` / `--color-success-text`），MUST NOT 直接用 `--color-error` / `--color-warning` / `--color-success`。实现 MUST NOT 在面板作用域内私自重绑全局 token 或写颜色字面量。

#### Scenario: 骨架与底轨不显黄

- **WHEN** 面板处于 loading 态，或进度条 / 排行条有空轨
- **THEN** 底轨与骨架取面板档冷灰 token，MUST NOT 落回全局 `--color-skeleton-base` / `--color-bg-sunken`（暖色）

#### Scenario: 徽章文字在深底上可读

- **WHEN** 状态徽章渲染在 dark 主题的面板上
- **THEN** 徽章文字与徽章底对比度 ≥ 4.5:1（用 `-text` 系 token）

### Requirement: 无衬线中文字体自托管

前端 SHALL 自托管无衬线中文字体（`@fontsource/noto-sans-sc`，400 / 500 / 600 / 700，按 unicode-range 分片加载，与现有衬线同机制），并在全局样式入口定义 `--font-sans`。面板 / 坞 / HUD / 抽屉 / 列表 / 阅读区标题与导语 MUST 显式引用 `var(--font-sans)`，MUST NOT 靠继承或系统字体栈兜底。**衬线只保留文章正文**。

#### Scenario: Windows 上不再落到宋体

- **WHEN** 用户从 Windows 浏览器打开首页或阅读页
- **THEN** 面板文字由自托管无衬线字体渲染，不依赖系统字体栈兜底

#### Scenario: 衬线只留正文

- **WHEN** 用户打开一篇文章
- **THEN** 标题与导语是无衬线，正文段落是衬线
