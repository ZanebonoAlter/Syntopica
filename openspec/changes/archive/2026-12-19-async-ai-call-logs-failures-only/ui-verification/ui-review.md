# ui-review · async-ai-call-logs-failures-only

## 结论（通过 / 有条件通过 / 不通过 + 一句话）

**有条件通过**：新小节「调用日志记录」的四态、改即存交互、文案与 1440×900 布局均兑现 `ui-design.md` 契约，主故事完整；条件——补 `mdi:text-box-edit-outline` 进本地图标子集（守卫测试会红/离线空白，U-1），并补拍 1920×1080 整页证据、建 `ui-verification/report.md`（U-2）。

> 审查依据：7 张截图 + 主线程转述的截图子线程实测结论 + 代码/单测静态核对。本轮未开浏览器、未跑构建/测试（按 brief）。`ui-verification/report.md` 尚未建账，故无 R 轮/A-N 台账可对照。

## 四态

- **加载**：兑现。`logModeLoading` 初值 `true`（`SettingsSectionAiHealth.vue:77`），`onMounted` 与健康快照并行调 `getSettings()`（`:128-131`）；未返回前 `AppSelect` `disabled` 且外层 `visibility: hidden`，由绝对定位的同形 `AppSkeleton` 单行占位（`:220-239`、样式 `:272-283`），不闪默认值。实测记录：220×32 骨架、下拉隐藏、文本为空，返回后才显示实际值。**缺截图**（仅实测记录+代码）。观察：骨架 `:height="34"` 与实测控件高 32 差 2px，因容器由隐藏下拉撑高，不会跳动，仅 2px 视觉溢出。
- **空**：不适用，兑现。三值枚举必有其选中，模板无空态分支，也没有在说明里硬塞空态文案。
- **错误**：
  - 读取失败（按代码审，无截图）：`loadLogMode` 捕获后 `logMode=null` + `logModeLoadError`（`:94-97`）；下拉因 `!logMode` 禁用（`:226`），右侧 `role="alert"` 显示错误文案 + `AppButton variant="ghost" size="sm"`「重试」调 `loadLogMode`（`:241-245`），与 ui-design 一致。观察：禁用下拉此时是空白控件（无 placeholder），靠旁边错误文案说明；无读取失败单测（验收映射未要求）。
  - 保存失败：兑现。`rollbackLogMode` 先把 `logMode` 恢复为 `prev`，再 `notify.error(detail || '保存失败，已恢复为 <模式>')`（`:102-105`）；后端有文案时原样上抛、无文案时兜底含恢复说明，符合 `theming.md`「即时保存」规则。单测两条覆盖 reject 与 `success:false`（`SettingsSectionAiHealth.test.ts:183-214`）。不写行内错误文案（L2 forbidden 满足）。
- **正常**：兑现。`getSettings` 返回后按 `off/sampled/all` 选中（`:89-93`，未知值兜底 `off`）；截图 05 刷新后仍显示「抽样记录成功」，06 恢复「仅失败与降级」；改选成功无 toast/alert（单测 `:168-181` 断言三种 notify 均未调用）；在途 `logModeSaving` 参与 `disabled`（`:226`）。

## 交互与文案

- **改选即保存、无保存按钮**：兑现（L1）。仅一个 `AppSelect`，`@update:model-value="pickLogMode"`（`:229`）；`pickLogMode` 立即 `saveSettings({ ai_call_log_success_mode })`（`:107-122`）；页面无「保存」按钮（截图 01/02）。实测：切到采样后 `GET /api/ai/settings` 返回 `sampled`，刷新保持，改回后最终 `off`。
- **在途禁用**：兑现。`:disabled="logModeLoading || logModeSaving || !logMode"`（`:226`）；`pickLogMode` 另判 `logModeSaving` 防重入（`:110`）。无 spinner/状态行，但契约只要求在途 `disabled`，非破坏性设置也不必确认。
- **非破坏性，不弹确认**：兑现。改选只做 POST 保存，无 `useConfirm`/dialog，符合 theming「破坏性操作才走确认」。
- **文案**：
  - 三档「仅失败与降级 / 抽样记录成功 / 全部记录」能读懂，且标题/说明给了上下文（说明行「失败与降级始终记录」补全了 off 档语义）。
  - 说明行讲清了「只影响明细、不影响统计数字」（截图 01/02；`:217`）。瑕疵：「统计数字来自小时计数」是内部机制解释，触 `interaction.md`「界面文字只承担三类职责」的派生值机制科普禁项（原句出自 ui-design.md，属设计文案本身的问题），见 U-3。
  - 「抽样记录成功」未交代抽样比例（后端/flow 口径为每 10 条取 1，`docs/reference/flow/ai-summary.md:104`；`front/app/api/aiAdmin.ts:22`），用户无从判断审计完整度，见 U-4。
- **键盘可达与焦点**：按代码审通过。`AppSelect` 内胆 Nuxt UI `USelect`（reka-ui SelectTrigger/SelectContent），支持 Tab 聚焦、Enter/Space 展开、方向键遍历、Enter 选定、Esc 关闭并回焦；`aria-label="调用日志记录模式"` 透传到触发器（`:227`）。焦点可见性由统一外壳/主题提供，截图 06 可见下拉外圈清晰焦点框。
- **无多余标签/装饰**：无保存按钮、无 AppSaveStatus、无手写状态文案；图标徽标与顶部健康卡一致（但该图标未进子集，见 U-1）。

## 双视口

- **1440×900**：兑现。截图 01 为整页（滚动到页面底部）：新小节位于观测块 `.obs-card` 下方，节间距为既有 `.space-y-4`（16px）；卡片内边距 `14px 20px 16px`、圆角 12px、subtle 边框/ elevated 底与观测块完全一致；标题、说明、下拉左对齐（20px 内边距），下拉 220px 单行；整页无横向溢出（证据记录+截图 01/02/04/05/06）。
- **1920×1080**：**部分证据**。截图 03 仅为 1592×156 的小节局部裁图：可见卡片占满既有内容宽、下拉仍 220px 单行、不拉伸不溢出；但**缺 1920 整页实机证据**，无法从截图证明「小节在观测块下方」与整页无横向溢出（见 U-2）。
- **布局模式备注**：新小节未自写最大宽度/自由宽度，沿用现有单栏卡片（兑现）。但 `ui-design.md` 写「contained 模式」，实际 `SettingsWorkspace.vue:190` 走 `AppPageShell mode="split" full-height`（既有页面，非本次引入），1920 下内容宽约 1592px；属 ui-design 表述与既有现状的出入，不影响本小节本身。
- **窄屏**：未在本轮证据范围（minor 档仅要求桌面双视口）；按代码 `flex-wrap: wrap` + `max-width: 100%` 无硬溢出风险，但无实机证据。

## 设计质量四项

- **设计质感**：通过。与同 tab 健康卡、降级观测块共用一套表面/圆角/内边距/节间距与 `AppSectionHeader`，「标题 + 说明 + 单一控件」节奏统一，整体协调无拼凑感。
- **原创性**：minor 档「复用契约」，不要求原创。实现走统一外壳与既有卡片语言，没有模板化堆砌或 AI 套路式装饰；可接受。
- **工艺细节**：通过（除 U-1 图标子集外）。字号层级 14px/600 标题 + 13px muted 说明（与 AppSectionHeader 一致；obs-card 自写标题为 13.5px，属既有组件的 0.5px 差，非本次引入）；间距 10px 标题下距与 obs-card 一致；控件 220px 单行不拉伸；只用主题 token 无硬编码色值；无多余标签。瑕疵记录：骨架高度 34 与实测控件 32 差 2px（无跳动）；图标未入子集见 U-1。
- **功能可用性**：通过。一眼能懂「这里控制成功调用是否写日志」，唯一主操作入口（下拉）直接可见，改选即生效无需猜保存时机；加载/错误/回滚都有反馈。观察（非 fail，符合 ui-design 约定位置）：小节位于降级观测块之后，事件流很长时（截图 01 有 15+ 行）在 1440×900 下需滚到页面底部才能看到，发现性依赖滚动；若后续希望更显眼需改 ui-design 位置约定，本次不作要求。

## 契约对照表（ui-design.md 条目 | 兑现情况 | 证据）

| ui-design.md 条目 | 兑现情况 | 证据 |
| --- | --- | --- |
| 入口：设置页 → AI 健康 tab，`<DegradationPanel>` 之后新增「调用日志记录」小节 | 兑现 | 截图 01/02/03；`SettingsSectionAiHealth.vue:213-245` |
| 内容：标题一行 + 说明一行 + `AppSelect` 三项（仅失败与降级 / 抽样记录成功 / 全部记录） | 兑现 | 截图 01/02/04；`:65-69`、`:216-230` |
| `DegradationPanel.vue` 本体不改；观测块 SHALL NOT 提供写操作 | 兑现 | `git status` 无 `DegradationPanel.vue` 改动；截图 07 + 取证 `.obs-card` 内 input/select/textarea/switch/combobox/checkbox 计数为 0 |
| loading：随 `GET /api/ai/settings` 取当前模式；占位 `AppSkeleton` 单行；不闪默认值 | 兑现 | `:76-100`、`:220-239`；实测记录 220×32 骨架/下拉隐藏/无默认值；缺截图 |
| success：显示当前模式；改选成功不做任何提示；停在生效值；在途 disabled | 兑现 | 截图 05/06；`:226`；单测 `:168-181`；无 toast 实测记录 |
| error：读取失败 → 下拉禁用 + 「重试」`AppButton`（ghost, sm） | 兑现（按代码审） | `:226`、`:241-245`；无截图（brief 明示按代码审） |
| error：保存失败 → 回滚到改选前值 + `useNotify().error(后端文案)` | 兑现 | `:102-122`；单测 `:183-214` |
| empty：不适用（三值必有其一） | 兑现 | 模板无空态分支；说明行无空态文案 |
| 组件：`AppSectionHeader` / `AppSelect` / `AppButton` / `AppSkeleton`；不新增基础组件 | 兑现（组件层） | 导入 `:8-11`；未新增 `components/ui/*`（仅 `primitives-contract.test.ts` 既有脏改动）。注：AppSectionHeader 图标未进子集，见 U-1 |
| 布局：沿用现有单栏 section 堆叠，不另写自由宽度；节间距用既有 | 兑现 | 根节点 `.space-y-4`；`.log-mode-card` 与 `.obs-card` 同样式；截图 03 宽 1592 时下拉仍 220px（未自写宽度）。备注：ui-design 写「contained」而既有 shell 为 `split`（非本次引入） |
| 数据：`useAIAdminApi().getSettings()` / `.saveSettings({ ai_call_log_success_mode })` | 兑现 | `SettingsSectionAiHealth.vue:89,114`；`front/app/api/aiAdmin.ts:33-52` |
| Interaction L1：inline-edit，禁保存按钮、禁改选后不保存中间态 | 兑现 | 无保存按钮；`pickLogMode` 即刻 POST（`:107-122`）；无「未保存」态 |
| Interaction L2：失败回滚 + `useNotify().error`；禁成功提示、禁停在未生效值、禁自写行内错误文案 | 兑现 | `:102-122`；单测 `:168-214`；截图 05（不回退/不长驻提示） |
| Data Provenance：下拉值来自 `GET /api/ai/settings`；改选写入 `POST /api/ai/settings` | 兑现 | 同上；实测 GET/POST 往返 `sampled` / `off` |
| 验收映射-组件测试：① sampled 显示 ② 改选 all 调 saveSettings ③ reject 回滚 + 失败文案 | 兑现（另多 1 例兜底文案） | `SettingsSectionAiHealth.test.ts:152-214`（读取文件静态确认，本轮未执行测试） |
| 验收映射-人工/浏览器：`ui-verification/report.md` 建账；1440×900 与 1920×1080 两档位置/可用/刷新保持 | 部分兑现 | 1440 整页+交互截图 01/04/05/06 + 实测刷新保持；1920 仅局部裁图 03；无 `report.md` → U-2 |

## 发现

### U-1【High】新小节图标 `mdi:text-box-edit-outline` 未加入本地图标子集，守卫测试必红且离线缺图
- 位置：`front/app/features/settings/components/SettingsSectionAiHealth.vue:218`、`front/app/assets/iconify-subset.json`
- 问题：新增 `icon-name="mdi:text-box-edit-outline"` 不在 `iconify-subset.json` 的 icons 键中（当前 188 个图标里无 `text-box-edit-outline`），该图标名仅在 `SettingsSectionAiHealth.vue` 出现且本 change 未更新子集。按 `front/scripts/iconify-scan.mjs` 的引号字面量提取规则（`ICON_NAME_RE` 匹配 `prefix:name`），它会被计入 app 引用的 mdi 集合，`front/app/assets/iconify-subset.test.ts` 会报 missing 1 icon（守卫测试红）；运行时 `@iconify/vue` 本地集合查不到该图标，会依赖外部图标服务/渲染空白，违反 `theming.md`「图标 MUST 构建期打包，运行时 MUST NOT 向外部图标服务取图」。截图 02 里图标可见只说明取证环境能取到（或缓存），不代表离线可用。
- 证据：静态扫描确认 `SettingsSectionAiHealth.vue` 引用的 mdi 名中仅 `mdi:text-box-edit-outline` 缺失于子集；`git status` 显示 `iconify-subset.json` 未修改；`front/package.json` 的 `build` 不会自动执行 `generate:icons`。
- 建议：`cd front && pnpm generate:icons` 后提交 `app/assets/iconify-subset.json`（或改用子集已有的 `mdi:text-box` 等图标），并复跑 `pnpm test:unit app/assets/iconify-subset.test.ts --maxWorkers=2` 确认全绿。

### U-2【Medium】1920×1080 仅有局部裁图，且 `ui-verification/report.md` 未建账
- 位置：`openspec/changes/async-ai-call-logs-failures-only/ui-verification/03-call-log-section-1920x1080.png`；`ui-verification/` 目录（无 `report.md`）
- 问题：`ui-design.md` 验收映射要求「`ui-verification/report.md` 建账——1440×900 与 1920×1080 两档下新小节位于观测块下方、下拉可用、改选后刷新值保持」。当前 1920 档只有 1592×156 的小节裁图（`file` 尺寸），看不到整页里与观测块的相对位置，也看不到整页横向溢出；`report.md` 未建账，缺 A-N 状态条目与轮次记录。
- 证据：`ls ui-verification/` 仅 7 张 png；03 尺寸 1592×156；01/04/05/06 提供 1440 整页证据。
- 建议：补拍 1920×1080 整页（滚动到小节、包含上方观测块底部作位置参照）并按格式建 `ui-verification/report.md` 记录两档与四态；若主线程判定 minor 档免建账，请在 `ui-design.md` 验收映射中写明豁免。

### U-3【Low】说明行含机制科普「统计数字来自小时计数」
- 位置：`front/app/features/settings/components/SettingsSectionAiHealth.vue:217`；截图 01/02
- 问题：`interaction.md`「界面文字只承担三类职责」把「派生值机制科普」列为禁项。「（失败与降级始终记录）」是必要状态结论，但「统计数字来自小时计数」是在解释内部计数口径；后半句「不受该开关影响」才是用户需要的结论。
- 建议：收成结论句，如「只影响日志明细（失败与降级始终记录），不影响统计数字」；ui-design.md 的说明描述同步。

### U-4【Low】「抽样记录成功」未告知抽样比例
- 位置：`front/app/features/settings/components/SettingsSectionAiHealth.vue:66`；`front/app/api/aiAdmin.ts:22`；`docs/reference/flow/ai-summary.md:104`
- 问题：三档中只有 sampled 是「不确定的完整度」，界面没有给出比例（实际每 10 条取 1）。用户选它时不知道会丢多少明细，评估审计需求只能猜。
- 建议：选项文案或说明行补「每 10 条记 1 条 / 约 10%」；若刻意不暴露，请在 ui-design.md 记录理由。

## 移交（不属于 UI 验收、该给 code-review 的发现，没有写「无」）

无。另附一条给主线程的制品备注（非代码问题）：`ui-design.md`「复用组件与布局模式—布局」写「contained 模式」，但既有 `SettingsWorkspace.vue:190` 实际是 `AppPageShell mode="split" full-height`（本次未改），新小节只是跟随现有卡片；建议主线程定夺是否更正 ui-design.md 表述。

## 处置（主线程，2026-12-19）

- U-1【High】已修复：标题图标改用图标子集已有的 `mdi:text-box`；`pnpm test:unit iconify-subset` 1 passed，复拍 01 图标正常渲染。
- U-2【Medium】已修复：补拍 1920×1080 整页（03），`report.md` 已建账。
- U-3 已修复：说明文案收成「只影响日志明细（失败与降级始终记录），不影响统计数字。」
- U-4 已修复：选项文案补抽样比例；复拍发现 220px 下拉里被截断，再收成「抽样记录成功（1/10）」，04 / 05 复拍 `scrollWidth == clientWidth`，无截断。
