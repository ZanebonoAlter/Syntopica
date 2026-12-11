## MODIFIED Requirements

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

## ADDED Requirements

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
