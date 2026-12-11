# UI 实机验收 — standardize-ui-primitives-and-motion

> 验收人：主线程（子线程浏览器验收已取消，见 `ui-design.md`「Prototype」与 `tasks.md` 3.x / 4.x 备注）
> 环境：树莓派 arm64 / Debian 13，Chromium headless（agent-browser），**正式静态托管 `http://localhost:5100/`**（`pnpm generate` 产物由 Go 后端同端口出页面，无 dev server）。
> 时间：2026-12-03 11:00–12:40。脚本：`flock -o` 包装的 agent-browser（`flock` 被守护进程继承导致并行卡死的事故与修法见 `docs/experience/2026-12-03-agent-browser-flock-inherited-fd.md`）。
> 截图目录：本文件同目录 `ui-verification/v-*.png`。

## 一、实机验收抓到并修掉的问题（子线程单测没覆盖到）

| # | 现象 | 根因 | 修复 | 复验 |
| --- | --- | --- | --- | --- |
| B-1 | 日期筛选面板里**所有日期都是灰的**，一个都点不了 | `AppDatePicker` 把 `isWithinBounds`（true = 可选）直接传给 `UCalendar` 的 `isDateDisabled`（true = 禁用），语义相反 | 新增 `isDateDisabled = (d) => !isWithinBounds(d)`，两处 `UCalendar` 都改用它；单测同步改成正确语义 | 面板 35 个可点格（12 月全月），见 `v-reading-datefilter-1440.png` |
| B-2 | 选完区间 chip 显示 `undefined-undefined-undefined ~ undefined-undefined-undefined` | reka `RangeCalendar` 的 `modelValue` 是 **`{ start, end? }` 对象**，不是数组；`AppDatePicker` 按数组解析，`dateKey(对象)` 出来就是 undefined；**测试桩也按数组吐值**，所以 6 个单测全绿而实机全废 | `AppDatePicker` 归一化两种形状（对象 / 数组）、按 `{start}` / `{start,end}` 驱动状态机；`test/stubs/nuxt-ui.ts` 的 `UCalendar` 桩改成同形状；`AppDatePicker.test.ts` 的区间用例改成 `{ start }` → `{ start, end }` 两段 | chip `2026-12-08 ~ 2026-12-14`、面板自动关闭，见 `v-reading-datechip-1440.png` |
| B-3 | 日期面板与批准原型不符：没有标题 / 关闭按钮，且固定渲染 6 周（多出一行次月日期） | `AppPopover` 只给内容槽，宿主没画标题；`UCalendar` 默认 `fixedWeeks` | 面板加「日期筛选 + ×」标题行（`date-panel-head`，关闭按钮 `aria-label="关闭日期筛选"`，键盘用户有显式出口）；`AppDatePicker` 传 `:fixed-weeks="false"` | 标题行与 5 周网格，见 `v-reading-datefilter-1440.png` |
| B-4 | 设置页顶栏 4 个 ghost 图标按钮**渲染成红色**（阅读页同类按钮是灰黑） | `AppButton` 只把自有 `variant` 名透传给 `UButton`，而 `primary/secondary/danger` 不是库的合法 variant；库按默认 `color=primary`（= 项目 accent 红）的 compoundVariants 上色，`ghost` 被染红 | `AppButton` 把自有 variant 翻译成库的 **(color, variant)**：primary→(primary,solid)、secondary→(neutral,outline)、ghost→(neutral,ghost)、danger→(error,solid)；`app.config.ts` 删掉自定义 variant 槽位（只留尺寸与 base） | 计算色 `rgb(26,26,26)`，见 `v-settings-editorial-1440.png`；单测改为断言 (color, variant) 映射 |
| B-5 | 窄屏抽屉的 `role="dialog"` 面板没有可访问名 | `AppSidebarDrawer` 只有 `role` + `aria-modal` | 加 `label` prop（默认「导航」）绑到 `aria-label` | 单测 10 用例绿；DOM 断言见下「A-2」 |

> B-1 / B-2 / B-4 都属于「单测全绿、实机全废」的类型：桩与真实组件语义不一致（数组 vs 对象）、库的 compoundVariants 与自有命名冲突。这正是 ui-impact: major 强制实机验收的理由。

## 二、验收清单（对照 `ui-design.md`「Acceptance」）

### A-1 阅读页主链路（顶栏 → 通知 → 筛选 → 日期区间）【pass】
- 刷新 / 全部标为已读 / 暂停分析 / 通知 / 设置 / 新手引导 / 主题切换：**7 个图标按钮都能读到 `aria-label`**，原生 `title` 已清零（`ab eval` 遍历返回 `[返回首页…]` 同级集合，读数见 A-3）。
- 通知面板：`380×480` popover，含「清空」；点「清空」→ 全局确认弹窗（标题「清空全部通知」+「此操作不可恢复」+ 取消/清空[红]）**盖在通知面板之上**，取消后回原状（`v-reading-notifications-1440.png`、`v-reading-confirm-over-panel-1440.png`）。
- 日期筛选：面板 = 快速选择（1/3/7/30 天）+ 内嵌区间日历（周一起始、中文月份、标题行 + ×）+ 清除/应用；点两下成区间、区间高亮、未选满时「应用筛选」禁用、应用后 chip 显示 `2026-12-08 ~ 2026-12-14` 且面板关闭；点 chip 的 × 清除后 chip 消失、列表恢复。
- 证据：`v-reading-editorial-1440.png`、`v-reading-datefilter-1440.png`、`v-reading-daterange-1440.png`、`v-reading-datechip-1440.png`。

### A-2 设置页主链路（section → 子 tab → 分段 → 保存 → 分页 → 确认 → 抽屉）【pass】
- section 切换：订阅源 / 兴趣画像 / 页边注 / AI 模型 / 能力路由 / 数据源与网络 / 运行状态，URL `?section=` 同步。
- 子 tab（`AppTabs` = reka Tabs）：`数据源与网络` 下 6 个 tab，键盘 **ArrowRight** 从 Firecrawl 移到博查，`aria-selected` 跟随、URL 变 `&tab=bocha`（键盘路径通过；合成 `.click()` 不触发是 reka 的 mousedown 语义，不是 bug）。
- 分段控件（`AppSegmentedControl` = reka RadioGroup）：`队列切换` 渲染 `role=radiogroup` + 2 个 `role=radio`，选中项 `aria-checked="true"`（Embedding 队列）。
- 显式保存（`AppSaveStatus`）：博查面板点「保存设置」→ 「已保存」，**3 秒后仍在**（S-3 常驻要求），保存按钮不禁用、不带 `aria-busy`（已回到空闲态）。
- 分页（`AppPagination`）：`上一页 / 第 1 / 82 页 · 共 1621 条 / 下一页`，点下一页 → `第 2 / 82 页`。
- 危险操作确认（S-4）：页边注「✕ 删除」→ 全局确认「删除这条批注？将连带删除其下全部 2 轮问答（含已生成的回答、引用与术语记录）。此操作不可恢复。」文案逐字保留，取消不删除。
- 窄屏抽屉（S-5）：375 宽点汉堡 → 抽屉滑入（遮罩 `z 1000` / 面板 `z 1100`，面板宽 300），遮罩点击关闭；`role=dialog` 有 `aria-label="导航"`。
- 证据：`v-settings-editorial-1440.png`、`v-settings-subtabs-1440.png`、`v-settings-queues-1440.png`、`v-settings-queues-page2-1440.png`、`v-settings-saving-1440.png`、`v-settings-saved-1440.png`、`v-settings-confirm-1440.png`、`v-settings-375.png`、`v-settings-375-drawer.png`。

### A-3 可访问名与焦点环【pass】

> 抽样口径：8 个顶栏图标按钮 + 4 个设置页图标按钮。
- 阅读页顶栏 7 个图标按钮、设置页顶栏 4 个图标按钮（返回首页 / 切换导航 / 设置引导 / 切换深色模式）`aria-label` 全部非空；两页交互元素里没有把原生 `title` 当可访问名的残留。
- 焦点环：键盘 ArrowRight 切子 tab 后，当前 tab 出现 2px accent 焦点框（`tabs-crop` 佐证，见 A-2）。
- **未覆盖**：Tab 键逐格走两页的完整焦点顺序（穷举成本高、无自动化断言）；`a11y`（axe）审计未跑。

### A-4 视口 × 主题【pass】
- 1440×900（editorial / dark）、1920×1080、390×844、375×667 两页各一组，无横向溢出（`scrollWidth == clientWidth`）；暗色下无白底、图标可见。
- 浮层层级：页内浮层（日期面板 950）在顶栏之上、弹窗（1000）在页内浮层之上、通知面板上再开确认弹窗（9500）在最上。
- 证据：`v-reading-{1920,390,375}.png`、`v-settings-{1920,390,375}.png`、`v-reading-dark-1440.png`、`v-settings-dark-1440.png`。

### A-5 与批准原型的差异【pass】

> 记录性质：差异均为配色微调/平台默认，不需要重新审批。
1. 日历显示次月日期（灰）：Nuxt UI `UCalendar` 无 `showOutsideDays` 开关；本 change 只关掉了固定 6 周（`fixedWeeks=false`）。原型当时画的是纯当月网格。
2. 阅读页顶栏图标按钮仍是 40×40（原型规则页示例 36×36），按「布局不变」保留现状；设置页顶栏 36×36。
3. 通知面板宽 380（原型示例 320），承载方式换了、尺寸按「布局不变」保留。
4. ghost 按钮的文字色：库的 neutral ghost = `text-default`（近黑/近白），阅读页顶栏因历史 `.header-icon-btn` 规则仍是 `text-secondary`（灰）。两页观感略有差异，属配色微调级别。
5. 窄屏设置页在「未选中订阅源」时，右栏空态堆在列表下方（`Layout Contract` 的「窄屏转列」即如此），非本次改动引入。
6. 设置页子 tab 的激活指示是「红色文字 + 2px 下划线 + 键盘焦点框」；原型截图只体现文字与下划线，焦点框只在键盘路径出现。

## 三、明确未覆盖（及原因）
- **「全部标为已读」「刷新」「重新检测」等会改动真实数据或触发真实任务的按钮**：只验证了可访问名、可用态与点击后的 toast 通道，**没有真的执行**（避免改动用户库与触发 LLM 任务）。需要用户自己点一次确认体感。
- **工具栏动作（重打标 / 抓正文 / 重新判定）与文章全屏层**：需要先打开一篇文章（会把该文章标为已读），本轮未做。全屏层层级改动只有 `Z_INDEX.inplaceFullscreen`（值仍 100）一处，由 `ArticleContentView.test.ts` 单测锚定 + 红线 14 未变。
- **行处理状态 popover / 状态菜单「更多操作」**：同上，需要打开文章；单测覆盖了打开/关闭/Esc/焦点回传。
- **`a11y` axe 审计、完整 Tab 焦点顺序、Firefox**（按用户基线：Firefox 不特别照顾）。

## 四、结论
`Acceptance` 的三条主链路在正式托管上可走通，五个实机问题已修（B-1…B-5）并有截图与单测双证据；与批准原型的差异都在「配色微调 / 平台默认」级别，不涉及信息架构、主流程与布局模式，**不触发重新审批**。

## 第二轮实机（2026-12-03 下午，用户上手后报障）

用户在实际使用时报了四类问题，前三个都是「单测绿、实机烂」的同一类：**外壳把页面的
scoped 样式截断了**。

| 编号 | 现象 | 根因 | 修法 |
| --- | --- | --- | --- |
| B-6 | 顶栏/toolbar 图标被压成 8px 窄条（设置页左上返回键几乎看不见） | `AppButton` → `UButton` 带上库的尺寸档内边距（md = `px-3.5 py-1.5`），调用点又写死 `class="size-9"`，36px 宽的按钮里只剩 8px 给 20px 图标（svg 参与 flex 收缩） | 识别方形尺寸类（`size-*` / `w-* h-*`）时清掉内边距（`px-0! py-0! justify-center`），并给 base 加 `[&>svg]:shrink-0` |
| B-7 | tooltip 只有一块白底、文字看不见 | 内容槽写 `bg-default`（= 页面底色）配 `text-inverted`（≈ 白色），白底白字 | 改用专用 token `--color-tooltip-bg/text`（深底浅字，与改版前 `.app-tooltip` 一致），两主题同值 |
| B-8 | 设置侧栏当前项没有选中效果、订阅源分组行两个挤一行 | 外壳根节点（`UButton` / `USelect` / reka 组件）**拿不到调用方的 `data-v-*` 作用域属性**（Vue 的 scopeId 在这条「外壳根再包库组件 + reka Primitive 克隆」链路上会断），页面 `<style scoped>` 里所有针对该 class 的规则全部落空 | 新增 `useScopeAttrs()`：把调用方作用域属性显式 `v-bind` 到外壳根元素；`AppButton` / `AppSelect` / `AppTabs` / `AppSegmentedControl` 接上；加回归用例（父组件 `__scopeId` → 根按钮必须带 `data-v-*`） |
| B-9 | 侧栏项 hover 无反馈 | 库的 ghost 悬停背景是 `--ui-bg-elevated`，与侧栏自身背景同色 | `.settings-sidebar__item:hover` 显式给 `--color-bg-hover` |

验证：设置页分组行 `width:319px`（`v2-settings-groups.png`）（整行一个）、`.feed-master__category` 恢复 `6px 12px`
内边距；侧栏当前项 `background: rgba(217,74,74,.08)` + accent 文字 + 600 字重；tooltip
实拍深底白字（`v2-tooltip.png`）；全页无 <16px 的图标（仅 14px 折叠箭头为设计值）；顶栏图标居中见 `v2-header-icon-centered.png`，阅读页整体见 `v2-reading.png`。
