# Review — standardize-ui-primitives-and-motion

> 审查快照：`0652c97f` + 实机修复提交 `52de81f0`（审查期间主线程已提交原工作树修复）。
> 范围：change 制品、三份 delta spec、实现 diff、当前工作树中属于本 change 的修复、两条阅读红线与三条 capability-parity 主故事。
> 未跑 build / 全量测试 / 浏览器；代码路径结论均标注「静态复现（未开浏览器）」。定向单测：8 个受影响文件 66/66 通过；图标子集 1/1 通过。

### R-1 2026-12-03【High】圆角回正只覆盖三档，`rounded-lg` / `rounded-xl` 仍被库全局放大
- **状态**：已修复（`@theme inline` 补齐 xs–3xl 七档；部署产物 `.rounded-lg{.5rem}` / `.rounded-xl{.75rem}` 实测复核）
- **位置**：`front/app/assets/css/main.css:5-9`；`front/node_modules/@nuxt/ui/.nuxt/ui.css:110-113`
- **问题**：D2 与 spec「既有圆角不变」要求把库的圆角标尺完整覆盖回 Tailwind 默认；当前只覆盖 `sm` / `md` / `3xl`，`lg` / `xl` / `2xl` 仍继承 Nuxt UI 的 `calc(var(--ui-radius) * N)`。这是全站视觉回归，不只影响试点页。
- **证据**：构建产物静态复核（未开浏览器）得到 `.rounded-lg{border-radius:calc(var(--ui-radius)*2)}`、`.rounded-xl{border-radius:calc(var(--ui-radius)*3)}`；两主题均设 `--ui-radius:.5rem`，所以实际为 16px / 24px，而 Tailwind 默认分别为 8px / 12px。当前 `front/app` 仍有 54 处 `rounded-lg`、12 处 `rounded-xl`。tasks 1.2 只断言了 `rounded-md`，未能发现该回归。
- **建议**：在 `@theme inline` 中完整恢复 Tailwind 圆角标尺（至少 `xs/sm/md/lg/xl/2xl/3xl`），并为 `rounded-lg` / `rounded-xl` 增加构建产物或计算样式断言。

### R-2 2026-12-03【High】通知「清空 → 确认 → 取消」会关闭面板，旧主故事未保持
- **状态**：已修复（确认前不关面板，取消后仍在；新增「取消后面板仍打开」用例；实机复验 `panelStillOpen:true`）
- **位置**：`front/app/components/ui/NotificationPanel.vue:67-74`；`front/app/components/ui/NotificationBell.vue:25-33`
- **问题**：`onClear()` 在等待全局确认前先 `emit('close')`。用户取消后通知不会被清空，但通知面板也已经关闭，无法回到原面板继续操作；这与旧的内联确认行为及本次选定的 capability-parity 故事②不一致，也使 `ui-verification/report.md` A-1 的「取消后回原状」失去代码依据。
- **证据**：静态复现（未开浏览器）：点击「清空」→ `handleOpenChange(false)` → `open=false` / `closePanel()` → 再进入 `confirmDialog()`；返回 `false` 时没有恢复 `open` 的逻辑。旧版 `0652c97f^` 的 `onClearConfirm()` 只在真正确认后清空，取消只关闭内联 `AppDialog`，面板保持打开。现有 `NotificationPanel.test.ts` 只断言 `clearAll` 未调用，没有断言面板仍打开。
- **建议**：先等待确认结果，取消时保持面板打开；确认成功后再关闭。若浮层必须为模态确认让位，取消后应恢复原面板与焦点，并补一条「取消后面板仍打开」的回归测试。

### R-3 2026-12-03【Medium】试点守卫清单漏掉实际挂载的 AI 组件，裸控件与字面量层级仍在两页内
- **状态**：已修复（`PILOT_FILES` 按设置/阅读真实挂载链补齐；AI 组件裸控件与字面量层级迁移完；裸按钮基线 453→437、裸下拉 27→21；侧栏拖拽条与 sticky 列头作为非浮层显式豁免）
- **位置**：`front/app/components/ui/primitives-contract.test.ts:60-105`；`front/app/features/ai/components/VendorCard.vue:193,203`；`front/app/features/ai/components/VendorDialog.vue:248,306,313`；`front/app/features/ai/components/ThinkingLevelSelect.vue:56`；`front/app/features/ai/components/ModelPoolStrip.vue:248`；`front/app/features/ai/components/CapabilitySwimlane.vue:453`
- **问题**：`SettingsWorkspace` 实际挂载 `AIProviderManagement` 及其子组件，但守卫的 `PILOT_FILES` 未包含这些文件，导致「两页整页收口」与「试点页无字面量层级」的断言漏检。阅读页也仍有 4 个裸按钮，设置页仍有 12 个裸按钮、6 个裸 `<select>`。
- **证据**：静态扫描（未开浏览器）：阅读页裸按钮位于 `ArticleContentPreviewPanel.vue:120`、`ArticleTagList.vue:94,104`、`TagQueueProgressChip.vue:28`；设置页裸 select 共 6 处，另有 `CapabilitySwimlane.vue:453` 的提示层 `z-index:10` 和 `ModelPoolStrip.vue:248` 的 Teleport 菜单 `z-index:60`。守卫仍绿是因为这些路径不在清单内，而不是因为它们已达标。
- **建议**：以 `SettingsWorkspace` / `FeedLayoutShell` 的真实组件树生成或校准试点清单，把上述 AI 组件纳入；按 spec 清零裸 select、原生日期与浮层字面量层级，再决定是否保留裸按钮基线。

### R-4 2026-12-03【Medium】仍有只含图标的按钮用原生 `title` 充当可访问名
- **状态**：已修复（`ArticleTagList` / `CapabilitySwimlane` 补 `aria-label` + `AppTooltip`，测试按可访问名断言）
- **位置**：`front/app/features/articles/components/ArticleTagList.vue:94-99`；`front/app/features/ai/components/CapabilitySwimlane.vue:143,165-166`
- **问题**：阅读页标签关注按钮、设置页能力泳道的移除/前移/后移按钮都只有图标与 `title`，没有 `aria-label`，违反「图标按钮必须有可访问名」与「不得以原生 title 充当可访问名」。
- **证据**：静态 DOM 扫描（未开浏览器）：`ArticleTagList.vue:97` 为 `:title="tag.isWatched ? '取消关注' : '关注标签'"`，按钮内只有 `<Icon>`；`CapabilitySwimlane.vue:143,165,166` 分别为 `title="移除"` / `"前移"` / `"后移"`，内容为 `×` / `←` / `→`，均无 `aria-label`。
- **建议**：补稳定的 `aria-label`，需要悬浮说明时外包 `AppTooltip`；把这类组件加入可访问名守卫或组件测试，避免只靠顶栏抽样。

### R-5 2026-12-03【Medium】设置页删除订阅源仍走浏览器原生 `confirm`
- **状态**：已修复（`useGlobalSettings.deleteFeed` 改走 `useConfirm({danger:true})`，文案逐字保留；新增取消不删用例）
- **位置**：`front/app/composables/useGlobalSettings.ts:111`；`front/app/features/settings/components/SettingsSectionFeeds.vue:84-91,171`
- **问题**：S-4 与 spec 要求删除订阅源走全局 `useConfirm`（danger），当前真实调用链仍执行 `window.confirm`，不属于全局确认层，也不会使用统一的危险色与确认组件。
- **证据**：静态复现（未开浏览器）：`FeedDetailEditor` 发出 `delete-feed` → `SettingsSectionFeeds.onDeleteFeed()` → `useGlobalSettings.deleteFeed()` → `window.confirm(...)`。该文案虽保留了连带删除后果，但确认载体不符合合同。
- **建议**：将 `deleteFeed` 改为 `useConfirm({ danger:true })`，保留现有标题、连带删除数量与不可撤销文案；补一条取消不调用 `apiStore.deleteFeed` 的测试。

### R-6 2026-12-03【Medium】ghost 配色修复删掉了按钮按压缩放与进一步加深
- **状态**：已修复（`AppButton` 补回按压：实心/描边缩放 + 加深、ghost/纯图标只加深；测试断言类名）
- **位置**：`front/app/components/ui/AppButton.vue:39-55`；`front/app/app.config.ts:72-87`；`front/.nuxt/ui/button.ts:30-32,125,310`
- **问题**：B-4 修复把自有 variant 改为库的 `(color, variant)` 后，删除了包含 `active:scale-[.98]` 与 `active:bg-*` 的自定义 variant；库默认按钮没有缩放，且 solid / neutral outline 的 active 背景与 hover 相同。批准合同要求实心/描边按下同时缩小并加深，当前不再成立。
- **证据**：静态复核（未开浏览器）：`AppButton.vue` 只传 `color/variant/size/loading`，没有 active class；`app.config.ts` 的 button base 只有圆角、禁用、过渡和焦点环。Nuxt UI 默认 primary solid 为 `hover:bg-primary/75 active:bg-primary/75`，neutral outline 为 `hover:bg-elevated active:bg-elevated`；构建 CSS 中也未生成 `active:scale-[.98]`。
- **建议**：在 `app.config.ts` 的库合法 variant 槽位或 `AppButton` 外层补回：solid/outline `active:scale-[.98]` + 明确的加深 token，ghost 仅加深；增加按下计算样式测试，避免只钉 `(color, variant)` 映射。

### R-7 2026-12-03【Medium】浮层出场没有反向位移，只做淡出
- **状态**：已修复（出场改 `slide-out-to-bottom-1.5`，核对安装包确认该类设置 exit 位移变量）
- **位置**：`front/app/app.config.ts:7-12`
- **问题**：进出场合同要求出场为进场的高速反向位移；当前 closed 仍使用 `slide-in-from-top-1.5`，它设置的是 enter 变量，exit 位移保持默认 0，因此关闭时只有淡出，没有 6px 反向位移。
- **证据**：静态复核（未开浏览器）：`tw-animate-css@1.4.0` 的 `enter` keyframes 读取 `--tw-enter-translate-y`，`exit` keyframes 读取 `--tw-exit-translate-y`；`slide-in-from-top-*` 只设置前者，`slide-out-to-bottom-*` 才设置后者。当前 `data-[state=closed]` 类没有 `slide-out-to-*`。
- **建议**：将 closed 位移改为 `data-[state=closed]:slide-out-to-bottom-1.5`（与从上方落入的进场反向），并用真实浮层断言 enter/exit 位移方向。

### R-8 2026-12-03【Medium】暗色浮层表面仍不是合同要求的不透明色
- **状态**：已修复（暗色 `--ui-bg-elevated` 取不透明 `#111b26`；旧的 `--color-bg-elevated` 半透明保留，避免影响带 `backdrop-filter` 的顶栏）
- **位置**：`front/app/components/ui/AppPopover.vue:48`；`front/app/assets/css/main.css:269`
- **问题**：`AppPopover` 明确使用 `bg-elevated`，暗色主题的 `--color-bg-elevated` 却是 `rgba(17,27,38,.98)`，Alpha 不是 1；这与 ui-design R3「浮层表面不透明」及 spec「浮层表面 MUST 不透明」不一致。
- **证据**：静态计算（未开浏览器）：`--ui-bg-elevated → --color-bg-elevated → rgba(17,27,38,.98)`，覆盖层仍会透出 2% 的底层内容。截图验收只能证明「没有明显白底」，不能证明 Alpha=1。
- **建议**：为浮层定义不透明的 elevated 表面 token，或把暗色 elevated 改为不透明值；增加 computed style 的 Alpha 断言。

### R-9 2026-12-03【Medium】既有公用外壳仍写死时长，动效 token 单一来源未完全落地
- **状态**：已修复（`AppInput` / `AppDialog` / 外壳与试点页时长改读 token；守卫新增字面量时长检查）
- **位置**：`front/app/components/ui/AppInput.vue:70`；`front/app/components/ui/AppDialog.vue:189,193`
- **问题**：spec 要求公用外壳样式只引用 token、不得写死时长；`AppInput` 与 `AppDialog` 仍分别使用 `0.15s` / `0.2s`，不会跟随 `--duration-fast/base`。
- **证据**：静态扫描（未开浏览器）：`AppInput.vue:70` 为 `transition: border-color 0.15s, box-shadow 0.15s`；`AppDialog.vue:189,193` 为 `0.2s`。当前守卫只扫 `transition-all` 类名，不覆盖公用外壳的 CSS 时长字面量。
- **建议**：改为 `var(--duration-fast)` / `var(--duration-base)`，并把 `components/ui/**/*.vue` 的时长字面量纳入守卫。

### R-10 2026-12-03【Medium】抽屉默认可访问名「导航」被复用到页边注抽屉
- **状态**：已修复（默认名改「侧栏」；设置页传「设置导航」、阅读页传「阅读导航」、页边注抽屉传「页边注列表」——最后一个是主线程补的，在 `DailyReportReader.vue:941`）
- **位置**：`front/app/components/ui/AppSidebarDrawer.vue:21,60`；`front/app/features/tags/components/DailyReportReader.vue:941`
- **问题**：B-5 修复给抽屉增加了默认 `label='导航'`，但同一公用组件也被日报阅读器的右侧页边注抽屉复用；该面板会被读屏报成「导航」，属于新引入的错误可访问名。
- **证据**：静态复现（未开浏览器）：`DailyReportReader.vue:941` 使用 `<AppSidebarDrawer side="right">` 且未传 `label`，最终面板 `aria-label` 取默认「导航」，而 `aria-label` 会覆盖抽屉内容作为可访问名。
- **建议**：让 `label` 成为必填，或使用中性默认值并在三个调用点显式传「导航」/「页边注」；补按调用场景断言可访问名的测试。

### R-11 2026-12-03【Medium】AI 供应商显式保存仍只有 toast，没有共享三态状态行
- **状态**：已修复（`VendorDialog` + `AIProviderManagement` 接 `AppSaveStatus`：保存中锁定、失败留框可重试、已保存常驻；成功/失败 toast 均移除，单一反馈。实机复验：保存后对话框内「已保存」2 秒后仍在）
- **位置**：`front/app/features/ai/components/VendorDialog.vue:325-328`；`front/app/features/ai/components/AIProviderManagement.vue:111-133`
- **问题**：设置页 AI 模型区的供应商新增/编辑是显式保存表单，但保存按钮旁没有 `AppSaveStatus`；成功由父层 toast 后关闭对话框，失败只 toast 并留在对话框，没有常驻失败原因与重试状态行，不符合「显式保存表单 MUST 使用共享状态行」。
- **证据**：静态复现（未开浏览器）：`VendorDialog` footer 只有取消与保存按钮；父层 `onSave()` 成功调用 `notify.success('已保存')` 或 `notify.warn(...)`，失败调用 `notify.error(...)`，均未维护 `saving/saved/error` 状态行。`ui-design.md` 将 AI 供应商列在设置页主任务内，且 spec 的保存反馈要求未限定仅 D8 枚举的八个表单。
- **建议**：为供应商表单接入 `AppSaveStatus`，保存中禁用重复提交，失败保留对话框并显示原因与重试，成功常驻「已保存」直到下一次编辑。

## 审毕无发现

- 审毕无发现（审查范围：`proposal.md` marker、`ui-design.md` 批准标记与八节/Interaction Decisions/Acceptance、三份 delta spec 的 WHEN/THEN 结构及 tasks 尾三节）。
- 审毕无发现（审查范围：D1–D14 当前落点；`AppTabs`=reka Tabs、`AppSegmentedControl`=reka RadioGroup、图标扫描 `globInclude` 等实现期纠正均有文字记录）。
- 审毕无发现（审查范围：阅读页日期筛选主故事①，`AppDatePicker → ArticleListPanelView → FeedLayoutShell → useArticlePagination → api/articles` 事件链完整，修复后的区间对象归一化与 chip/清除路径成立）。
- 审毕无发现（审查范围：设置页主故事③的 Bocha/Firecrawl 路径，section → 子 tab → 字段 → composable → api → `AppSaveStatus` 链路完整，已保存状态常驻）。
- 审毕无发现（审查范围：reading 红线 7 与 14；`0652c97f` 未改 `ArticleContent.css`，`ArticleContentView.vue` 原地全屏默认值仍为 `Z_INDEX.inplaceFullscreen=100`）。
- 审毕无发现（审查范围：图标离线与全局减动；`fallbackToApi:false`、图标子集测试及 `prefers-reduced-motion` 全局兜底均存在且定向测试通过）。
- 审毕无发现（审查范围：本轮定向单测执行，8 个受影响文件 66/66 通过，图标子集 1/1 通过；未运行 build、全量测试或浏览器）。

## 目标对账

- **G1**：到了
  - 依据：两页裸控件大幅收口（裸 `<button` 589→437、裸 `<select` 35→21、`type="date"` 3→1），新增/改造 13 个 `App*` 外壳，`primitives-contract.test.ts` 基线只降不升；非试点页（`features/tags/**`）按 N1 留给后续批次。
- **G2**：到了
  - 依据：`docs/reference/standard/frontend/{theming,layout,interaction,code-style}.md` 补全组件表 / 动效 token / `--ui-*` 映射 / 层级档位表 / 词表第 8 模式 `popover` + P6 / 控件红线；守卫把裸控件数、手写动效、字面量层级与时长变成可执行断言。
- **G3**：到了
  - 依据：`ui-verification/report.md` 三条主链路 pass + 28 张截图（四视口 × 双主题）；与批准原型的 6 条差异均为配色微调/平台默认，不触发重新审批；实机 5 个 bug（含 2 个 High）已修，review 11 条全部「已修复」。
