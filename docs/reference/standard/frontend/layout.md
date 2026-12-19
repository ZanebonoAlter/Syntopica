# 前端布局契约（Layout）

<!--
doc-impact-applies: front/app/pages/, front/app/features/, front/app/components/ui/, front/app/components/dialog/ | section=Requirements
-->

> **权威源**：本文件是页面布局模式、内容宽度与弹窗尺寸档的唯一权威。UI 工作流（ui-impact 分档、ui-design.md 制品、原型审批）见《开发执行规范》§3 与 `openspec/schemas/syntopica-ui`；双主题 Token 见 [theming.md](theming.md)。
> 来源 change：`make-ui-design-first-class`（design D4）；层级档位表补 `inplaceFullscreen` / `header` / `popover` 与取值规则：`standardize-ui-primitives-and-motion`（design D4 / D9）。

## 为什么需要布局契约

主题系统统一了颜色，却没统一空间——「居中还是宽屏」「弹窗多宽」此前是每个页面自由发挥（DiscoveryPanel 860px、各弹窗 520/672/680/90vw 随手写），导致宽屏构图不一致、review 无从对齐。把宽度决策收敛为**少而稳定的枚举**，才能在 UI 原型与实现之间稳定传递。

## Requirements

### Requirement: 新界面必须显式选择布局模式

**级别**: MUST

新建或重构页面/面板 SHALL 通过统一 page shell（`AppPageShell`）选择以下四种布局模式之一，不得在业务组件中自写 `max-width` 居中逻辑：

| 模式 | 默认约束 | 典型用途 |
| --- | --- | --- |
| `reader` | 正文最大宽 **760px**，居中 | 长文、报告正文 |
| `contained` | 内容最大宽 **1120px**，居中 | 设置、治理、表单、普通列表 |
| `workspace` | 填满可用宽度 | 看板、时间线、带常驻侧栏工作台 |
| `split` | workspace 基础上显式主从栏（各栏 min/max + 溢出策略） | 列表+详情、编辑器 |

治理/设置类浏览筛选页面默认 `contained`（宽屏居中，不随父容器无限拉宽）；带常驻侧栏或列表-详情联动的页面选 `workspace` 或 `split` 并记录各栏最小宽度。

**全高 split（可选）**：设置工作区等需要固定页面、主从栏独立滚动的场景，使用 `<AppPageShell mode="split" full-height>`。壳体高度为 `100dvh` 减去壳体外的页头高度（CSS 变量 `--shell-header-offset`，默认 `0px`），不超过父容器的确定高度。主栏和从栏各自 `overflow-y: auto`。开关默认关闭，仅对 `split` 生效，不改变四种模式的宽度规则。

**嵌套全高**：内层用 `as="section" :gutter="0"` 避免重复主地标和留白。外层的 `--shell-header-offset` 会被继承，按视口计算的高度不一定等于内层剩余空间。参照设置页的能力路由：父容器有确定的可用高度，设 `display: flex; flex-direction: column; height: 100%; min-height: 0`，内层壳体（`.routes-split`）设 `flex: 1; min-height: 0`，让它在扣除同级工具栏后填满剩余空间。

#### Scenario: 新增治理列表页

- **WHEN** 新增以浏览、筛选和治理为主且无需多栏联动的列表页面
- **THEN** 实现 SHALL 使用 `AppPageShell mode="contained"`，内容在宽屏居中且不超过 1120px

#### Scenario: 需要自由宽度

- **WHEN** 少数特殊工作台确需脱离四模式
- **THEN** change 的 `ui-design.md` Layout Contract 节 MUST 记录理由、目标视口与溢出策略，经 review 允许

### Requirement: 交互模式选择判据先于布局定稿

**级别**: MUST

布局模式（本文件：`reader` / `contained` / `workspace` / `split`）只决定**容器宽度与栏数**，不决定操作以什么形态发生。同一页面可以是 `split` 布局 + `inline-edit` 交互。交互模式的词表、选择判据与禁止组合见 [interaction.md](interaction.md)（`page` / `panel` / `drawer` / `dialog` / `inline-edit` / `canvas` / `command` / `popover`），本文件不重复判据。

`ui-design.md` 的 `## Interaction Decisions` 台账 MUST 先于 Layout Contract 定稿——布局是为已选定的交互模式提供容器，反序会诱导「先挑一个好写的容器、再往里塞操作」。视觉与动效的下限（对比度、焦点可见、`prefers-reduced-motion`、glass/glow 剂量）见 [interaction.md](interaction.md)；动效 token（时长 / 缓动 / 按压 / 焦点环 / 浮层进出场）见 [theming.md](theming.md)「动效 token」。

#### Scenario: 单字段修改被塞进弹窗

- **WHEN** 某操作只需改一个名称，`ui-design.md` 却把它定为 `dialog`
- **THEN** review SHALL 依 `interaction.md` 判据 P2 要求改为 `inline-edit`，布局随之调整（不因此更换布局模式）

#### Scenario: 用弹窗尺寸档反推交互模式

- **WHEN** 设计理由是「这个内容 `md` 档装得下」
- **THEN** SHALL 判定为理由无效——尺寸档解决的是尺寸，不构成选弹窗的理由

### Requirement: 画布类工作面必须按容器真实像素 1:1 绘制

**级别**: MUST

> 本节约束的是**渲染保真**（选定了画布之后要画对），SHALL NOT 被读作「推荐使用画布」；是否该用画布见 [interaction.md](interaction.md) 判据 P1。

以图形画布为主体的工作面（点线图、关系图、编排画布）SHALL 按**容器真实像素 1:1** 绘制：SVG 坐标系与 CSS 像素 1:1（viewBox 宽 = 容器 `clientWidth`，或干脆不设 viewBox 而用 px 坐标），SHALL NOT 在挂载/开页那刻算死一个宽度后随视口变化被缩放或裁边；窗口尺寸变化 SHALL 重排重绘。

图面上的文字、编号与横条 SHALL NOT 越出画布边界；标签冲突时 SHALL 宁缺勿叠（放不下就不画，不得压字）。点的尺寸 SHALL 以**像素**为下限（普通点 ≥3px 半径），并 SHALL 把「已选」与「相近程度」用**两套独立视觉**表达（实心 + 勾号 vs 大小/深浅），大小 SHALL NOT 同时表达选中。

#### Scenario: 窗口变化后画布比例

- **WHEN** 用户拉宽/拉窄窗口
- **THEN** 画布 SHALL 按新容器宽度重排重绘，比例仍为 1:1，且无任何元素越出边界

#### Scenario: 图面标签放不下

- **WHEN** 两个标题位置冲突或超出画布
- **THEN** 实现 SHALL 跳过冲突标题（可悬停看全文），SHALL NOT 互相压字或溢出画布

### Requirement: 阅读列 breakout 宽度按容器查询收敛

**级别**: MUST

文章正文的标题 / 图片 / 表格 breakout（比阅读列宽出 `--breakout-extra`，默认 200px）SHALL 按**容器**可用宽度收敛，SHALL NOT 硬编码视口断点——阅读层三栏下正文列右侧没有视口边界那么远，按视口算会溢出面板被裁。实现用容器查询（`container-type: inline-size` + `cqw`）：收敛值 SHALL 为 `clamp(0, 100cqw - min(840px, 100cqw), 200px)`。SHALL NOT 因此改动阅读列宽（840px 是 `reading-article-pane` 的正式合同）。

#### Scenario: 窄面板下 breakout 收敛

- **WHEN** 阅读面板的内容宽不足以容纳 200px breakout
- **THEN** 标题 / 图片 / 表格的额外宽度按容器查询收敛到 0，内容完整可见不被裁

#### Scenario: 宽面板下 breakout 保留

- **WHEN** 阅读面板的内容宽足够容纳（如 1920 视口）
- **THEN** 标题 / 图片 / 表格仍比阅读列宽出 `--breakout-extra`，不被一刀切归零

### Requirement: 首页阅读层的底边 MUST 锚在地图画布底边

**级别**: MUST

首页阅读层（`HomeReadingLayer`）是**盖在 WebGL 地图画布之上**的浮层，它的底边 MUST 锚在地图画布的底边（即定位父级 `.home-map` 的底边，该父级高度本就是 `100% − var(--home-dock-height)`），SHALL NOT 按视口高度（`100dvh − 控制条高`）计算而伸到画布之外。

**为什么**：不透明面板一旦伸出画布底边，Chromium 会把画布上方一块当成「已遮挡」而不合成 —— 实测表现为阅读层底部变成近白块、深色地图被拦腰截断、视口最顶露出一条页面底色条。控制条高与画布底边是两个独立变量，按视口算必然越界。

阅读层高度 SHALL 随前景坞高度自动变化（坞展开 200px / 折叠 52px 走 `--home-dock-height` 变量），SHALL NOT 写死；阅读层内的左栏 / 文章列表 / 正文各自内滚，页面级不滚。

#### Scenario: 坞展开时阅读层不压坞

- **WHEN** 用户在首页打开阅读层且前景坞处于展开态
- **THEN** 阅读层底边停在坞顶边，坞完整可见、可点击，坞与阅读层之间露出地图

#### Scenario: 坞折叠时阅读层变高

- **WHEN** 用户折叠前景坞
- **THEN** 阅读层底边随之下移（读到的地图更多），无空白或裁切

### Requirement: 首页 embedded 阅读层的表面透明约定

**级别**: MUST

首页 embedded 阅读层（`HomeReadingLayer` → `FeedLayoutShell` 的 `embedded` 模式）垫在 WebGL 地图之上：阅读层容器 SHALL NOT 铺不透明底色（否则地图被盖住、玻璃失去透出意义），左栏与文章列表用玻璃表面（`AppGlassSurface`），正文区 SHALL 仍是不透明纸面（可读性优先）。独立阅读页（非 embedded）不适用——它没有地图垫底，SHALL NOT 变透明。

SHALL NOT 用「同特异性 + 产物顺序」来压过底色：容器自身不铺底色是唯一可靠解法（`:global(...)` 选择器与组件 scoped 规则同特异性时由构建产物顺序决定，MUST NOT 依赖这个顺序）。

#### Scenario: embedded 阅读层透出地图

- **WHEN** 用户在首页打开阅读层
- **THEN** 左栏与文章列表的玻璃底下能看到地图，正文区仍是不透明冷白纸面

#### Scenario: 独立阅读页不透明

- **WHEN** 用户在独立阅读页（非首页 embedded）读文章
- **THEN** 页面底色与正文纸面不透明，不透出下层内容

### Requirement: 弹窗必须使用统一尺寸档

**级别**: MUST

> 本节只解决「弹窗该多宽」。**是否该用弹窗**不在本节判定，见 [interaction.md](interaction.md) 判据 P1–P6——尺寸档装得下不构成使用弹窗的理由。

新弹窗 SHALL 使用 `AppDialog` 的 `size` 属性四档之一，受可视区宽度约束（**92vw 上限**）：

| 档 | 目标宽度 |
| --- | --- |
| `sm` | 420px |
| `md` | 560px |
| `lg` | 760px |
| `xl` | 1040px |

不得在业务组件中另写自由 `width`、重复 overlay/Teleport 或自建弹窗容器；旧 `width` prop 仅为存量兼容，新代码禁止使用。四档放不下时优先拆分内容或改页面，确需例外在 `ui-design.md` 说明。

#### Scenario: 新建弹窗

- **WHEN** 新弹窗可由四档尺寸之一容纳
- **THEN** 实现 MUST 复用 `<AppDialog size="...">`，不传自由 width

### Requirement: 浮层层级契约

**级别**: MUST

浮层层级 SHALL 取自唯一档位表（代码侧 `front/app/components/ui/layout-contract.ts` 的 `Z_INDEX`），组件 SHALL NOT 手写层级数字（存量例外见本节末「存量例外」与「存量迁移」登记表）：

| 档位 | 值 | 用途 |
| --- | --- | --- |
| `inplaceFullscreen` | 100 | 阅读页「原地全屏」层（内容在页面内铺满、非弹窗宿主）：红线 reading 14 要求保持 100、低于基础弹窗；弹窗宿主内的全屏层才经 prop 抬到 `readingFullscreen` |
| `header` | 900 | 窄屏固定顶栏：高于页内流内元素（含 sticky 列头），低于所有浮层——页内浮层下拉时不得被顶栏压住 |
| `popover` | 950 | 页内锚定浮层（下拉 / 菜单 / 气泡面板 / 日期选择，Teleport 到 body 且宿主不是弹窗）：高于顶栏、低于基础弹窗——页内浮层 MUST 被随后打开的弹窗整块盖住 |
| `dialog` | 1000 | 基础弹窗遮罩（`AppDialog` 默认） |
| `dialogNested` | 1100 | 弹窗内再开的嵌套浮层 |
| `readingTooltip` | 9099 | 阅读层内的行内预览浮层（高于阅读台遮罩 `.drm-overlay` 9000、低于阅读层弹窗 9100；replace-lane-lifeline-with-topic-events） |
| `readingDialog` | 9100 | 阅读层弹窗 |
| `readingFullscreen` | 9200 | 弹窗内全屏层 |
| `confirm` | 9500 | 全局统一确认弹窗（`useConfirm` 渲染端；高于任何内容浮层，低于 toast；fix-confirm-dialog-layer） |
| `toast` | 9999 | 全局提示 toast（`NotifyContainer`）与 tooltip（`AppTooltip`） |

规则：

1. **弹窗内再开的浮层（嵌套浮层）MUST 严格高于宿主弹窗遮罩**——宿主遮罩与嵌套浮层同为 `body` 直接子节点，绘制顺序只由 z-index 决定，层级低于宿主即被整块盖住（用户点了入口完全看不到浮层）。
2. 弹窗 / 嵌套弹窗 / 阅读层内的浮层 SHALL 经 `hostZ` 传宿主层级，由 `nestedOverlayZ(hostZ)` 抬升（`AppSelect` / `AppDatePicker` / `AppPopover` / `AppDropdownMenu` 的 `hostZ` prop；宿主为基础弹窗 1000 时结果即 `dialogNested` 1100）；**宿主在更高档时**（如阅读层 9100）同一函数跳档——返回值 SHALL 严格大于 hostZ，**且不得落在任何已占档位上**（档位表是唯一占用清单）：裸抬升撞上「弹窗内全屏层」9200 时 SHALL 继续抬升跳过该档（落到 9200 与 `toast` 之间的档间空隙，如 9300）；嵌套浮层 SHALL 不越过全局提示档 `toast`（9999）。
3. 全屏层 SHALL 高于其宿主弹窗遮罩，且低于全局提示层（`Z_INDEX.toast`）。
4. 层级数字 SHALL 由档位表**内联绑定**注入（`:style="{ zIndex }"`），样式表不再写死第二份——避免双源漂移；「浮层组件展示合理性锚」要求的 overlay 定位规则（`position: fixed` + `inset: 0`）仍 SHALL 保留在 `<style>` 中。
5. 全局统一确认弹窗（`useConfirm` 渲染端 `AppConfirmDialog`）SHALL 取 `Z_INDEX.confirm`（9500），严格高于所有内容浮层并低于 `toast`；它可在任意宿主浮层内被唤起，层级 MUST NOT 依赖宿主档位或 DOM 顺序决胜。
6. **取值规则**：Teleport 到 body、宿主不是弹窗的页内浮层（下拉 / 菜单 / 气泡面板 / 日期选择）MUST 取 `popover`（`AppSelect` / `AppPopover` / `AppDropdownMenu` / `AppDatePicker` 不传 `hostZ` 时的默认值）；弹窗 / 嵌套弹窗 / 阅读层内的浮层 MUST 经 `hostZ` 取 `nestedOverlayZ(hostZ)`（规则 2）；原地全屏层 MUST 取 `inplaceFullscreen`（100 是红线 reading 14 的登记值，MUST NOT 改；仅弹窗宿主内的全屏层经 prop 抬到 `readingFullscreen`）；窄屏固定顶栏取 `header`；抽屉遮罩 / 面板取 `dialog` + `nestedOverlayZ(Z_INDEX.dialog)`（`AppSidebarDrawer`）；tooltip 与 toast 取 `toast`；全局确认取 `confirm`。页内 `position: sticky`（列头、tab 条的 z 5 之类）不脱离文档流、不是浮层，不在本契约内。`primitives-contract.test.ts` 守 `header` / `popover` 在表且 900 < 950 < 1000，并对试点页断言样式里不出现字面量层级数字与 Tailwind 任意值层级类。

> 事故记述（2026-10-30 用户实机报障）：版块治理工作面（`AppDialog size="xl"`，遮罩 1000）内点「创建并挂载」打开的组合标签创建弹窗，遮罩层级在 CSS 里写死 **60**，被宿主遮罩连同 backdrop blur 整块盖住——按钮点了毫无反应。根因是层级没有契约、随手写数字，修复方式是引入本节档位表并让嵌套浮层取 `dialogNested` 档。

**存量例外**：本契约对**新增与改造**的浮层立即生效；已入库的存量组件仍有手写层级数字（登记表见「存量迁移」节）——**保持现状不迁移**（避免大量用户可见变化混入其它 change），但**主动重构该组件时 SHALL 一并收敛到档位表**。

#### Scenario: 弹窗内嵌套浮层高于宿主遮罩

- **WHEN** 用户在弹窗内打开一个嵌套浮层（治理工作面内打开组合标签创建弹窗）
- **THEN** 嵌套浮层的 z-index SHALL 严格大于宿主弹窗遮罩的 z-index，渲染在宿主之上，不被宿主遮罩遮挡

#### Scenario: 嵌套浮层档位可按宿主抬升

- **WHEN** 宿主弹窗使用高于基础档的层级（如阅读层弹窗 9100）
- **THEN** `nestedOverlayZ(hostZ)` SHALL 返回严格大于 hostZ 的层级，供宿主显式传给嵌套浮层
- **AND** 返回值 SHALL 不等于任何其它已占档位（如 `readingFullscreen` 9200），且 SHALL 不超过 `Z_INDEX.toast`

#### Scenario: 层级档位单一事实源

- **WHEN** 新增或修改任一浮层组件
- **THEN** 其层级 SHALL 取自 `Z_INDEX` 档位表（组件内不得手写层级数字），且 `AppDialog` 默认层级 SHALL 等于 `Z_INDEX.dialog`

### Requirement: 浮层组件展示合理性锚

**级别**: MUST

自建浮层/弹窗容器（Teleport + overlay，存量未迁 AppDialog 的组件）与新浮层代码 SHALL 在组件单测中携带「展示合理性」机械锚。这是 2026-09-07 浮层丢失定位、退化为流内布局的回归守卫：

1. **样式规则锚**：源码 `<style>` 中 overlay 规则存在（`position: fixed` + `inset: 0`；层级按「浮层层级契约」由档位表内联绑定注入时，`<style>` 不再写死 `z-index`）；
2. **Teleport 挂载锚**：不 stub teleport 挂载时 overlay 渲染在 `document.body` 而非组件原地。

模板与落地实例见 skill `agent-browser`「浮层展示锚模板」；验收四维度见《开发执行规范》§5.3。

#### Scenario: 重写样式块

- **WHEN** 浮层组件的 `<style>` 块被重写/精简，定位规则丢失使弹窗退化为流内 div
- **THEN** 机械锚单测 SHALL 失败拦截（而非依赖 lint 判定布局）

### Requirement: major UI change 双视口验收

**级别**: MUST

声明 `ui-impact: major` 的 change 验收 SHALL 覆盖 **1440×900** 与 **1920×1080** 两档桌面视口（布局符合所选模式、contained 不超 1120px 居中、workspace 使用可用宽度、dialog 不超 92vw、无横向溢出）；触及窄屏降级路径（主工作台/抽屉/单栏切换）的 change 另加 **375×667** 与 **390×844** 窄屏档。验收方式见《开发执行规范》§5.3（agent-browser 交互断言 + 视觉子代理分流；证据以 `ui-verification/report.md` 建账，归档由 `scripts/harness/ui-verification-trace.sh` 实物对账）。证据批量采集与增量复验按同节「验收轮预算与增量复验」执行。

#### Scenario: 宽屏构图验收

- **WHEN** major UI change 完成实现进入验收
- **THEN** 两档视口截图/检查证据 SHALL 记录在 tasks.md 验证节，宽屏内容被无限拉长视为阻断项（除非合同选择 workspace 并说明用途）

### Requirement: 窄视口断点与宽屏零变化

**级别**: MUST

窄视口降级统一以 **`@media (max-width: 767.98px)`** 为断点（与 Tailwind md 对齐），JS 侧统一读 `useIsNarrowViewport()`（`front/app/composables/useMediaQuery.ts`），不得另立断点值。窄屏降级改动 SHALL 全部落在媒体块/窄屏分支内：**≥768px 视口的布局与交互零变化**是回归红线（新状态如 viewMode 不得出现在宽屏渲染路径）。

#### Scenario: 断点跨越状态保持

- **WHEN** 用户在窄屏阅读态把窗口放宽到 ≥768px
- **THEN** 布局恢复宽屏三栏，当前选中文章保持；缩回窄屏时回到列表态

### Requirement: 主工作台窄屏降级（抽屉 + 单栏切换）

**级别**: MUST

主工作台（FeedLayoutShell）窄屏下：常驻侧栏隐藏，经顶栏汉堡入口以 `AppSidebarDrawer` 抽屉呈现（宽 `min(80vw, 320px)`，遮罩/Esc/选中即关）；文章列表与内容互斥单栏（`viewMode: 'list' | 'reading'`，仅窄屏分支读取），点文章进阅读态、返回回列表态并恢复列表滚动位置（超出已加载范围先补一页，仍不足落顶）。高度单位用 `100dvh`（`@supports` 回退 `100vh`）。

#### Scenario: 抽屉选中節选

- **WHEN** 用户在抽屉内点选订阅源/标签
- **THEN** 筛选生效、抽屉关闭、界面回到列表态

### Requirement: 核心页面 375px 不破版基线

**级别**: MUST

核心页面（主工作台/发现/设置/标签/日报）在 375px 宽视口下 SHALL 无横向溢出、交互元素可达；loading/empty/error 各状态同样不破版。存量页面已存在的其他断点值（如 720px/768px 整点）不强制回改，但新代码一律用 767.98px 断点。验收的机械断言清单与标准环境见 [`standard/shared/test-design.md`](../shared/test-design.md)「UI 验收机械断言」节（通用，不限窄屏）。

### Requirement: UI 复审的全系统与产品任务覆盖

**级别**: MUST

UI 复审 MUST NOT 只覆盖本次 change 新增组件/原型对照；涉及共享壳、导航或任一核心路由时，验收 SHALL 增加「全系统回归」一档：

1. **路由矩阵**：至少覆盖 `/`、`/search`、`/discovery`、`/settings`、`/tags`、`/tags/:boardId`、`/tags/:boardId/:date`、`/tags/:boardId/research`；每路由在 **editorial 与 dark** 两主题下检查，桌面 1440×900 必做，触窄屏的再加 375×667；
2. **产品任务走查**：按真实任务而非控件清单走一遍（例：只看今天的归档文章、从列表选每天事件、返回主页、冷启动新建版块）；旧版存在的功能 SHALL 先建「旧→新功能对照表」，缺失项要么迁移、要么在报告里显式判定为退役；
3. **暗色不是附加项**：新增独立路由/全屏页 MUST 提供自己的主题底色（或由全局 `html/body` 承接），不得依赖浏览器默认白底；复审证据须包含暗色截图；
4. **结论分流**：`pass/fail/未覆盖` 只描述证据，不替代产品判断；发现「功能没了/没法完成任务」时按 fail 处理，不得用「符合原型」放行。

#### Scenario: 共享壳改动后的复审
- **WHEN** change 改动 `/tags` 及其子路由或全局导航
- **THEN** `ui-verification/report.md` SHALL 包含全系统路由矩阵与至少 3 条产品任务走查，且含 dark 截图
- **AND** 若旧功能未迁移且未显式判定退役，归档 SHALL 被 review 阻断

## 已登记例外（固定视口栅格）

「需要自由宽度」条款之外的**固定视口栅格**（无页面级纵向滚动、仅舞台内滚动）属于登记制例外，逐条登记于此；未登记的页面一律按四模式处理。

| change | 界面 | 理由 | 目标视口 | 溢出策略 | 回落规则 |
| --- | --- | --- | --- | --- | --- |
| `rework-workshop-into-radar-and-desk`（原始登记） | L0 `/tags` 雷达、L1 `/tags/:boardId` 版块态势（L0 右栏底部新增常驻管线状态块，`add-radar-pipeline-status` 增补；L1 右轨「当日日报」块内新增「当日其他话题」子块，`add-other-topics-to-context-rail` 增补） | 观看便利：4K 本地屏一次看全（三栏常驻 + 矩阵不靠滚动寻找），非挂墙数据大屏 | ≥1440×900 / 1920×1080 / 4K（150% 缩放 → 2560×1440 CSS px） | 页面本身 `overflow: hidden`；只有矩阵舞台/归档列表/编排画布内部滚动；版块栏与治理右轨各自独立滚动；L0 右栏改「上滚下驻」两段容器——上段内容区（今日该读 / 今天可能升温）独立滚动、下段管线状态块常驻右栏底部不随之滚动（`add-radar-pipeline-status` 增补） | <1440px 回落 `workspace` + 页面滚动；<768px 按窄屏线性化：L0 雷达单列（隐藏迷你泳道矩阵）、L1 只渲染版块摘要（泳道列表 + 每行 14 天迷你条 + 最新日报入口，矩阵/右轨不渲染）、L3 阅读台单栏（索引收为顶部锚点条），编排入口提示「新建泳道需要宽屏或横屏」 |
| `add-home-pipeline-status-page` | `/` 首页脉络地图（`rework-home-map-content-first` 增补底部前景坞） | 十站 3D 舞台需要固定视口栅格 | 1440×900 / 1920×1080 | 页面级不滚动，舞台内可自由缩放；前景坞横跨视口底，<1240px 坞内单行横向滚动 | `<768px` 不渲染地图，回落单栏阅读壳 |
| ↳ `rework-home-dock-visual-first` 增补 | 同上，只改坞的解剖：坞内轨道 `56px \| 4 × minmax(0,1fr)`（左端控制列 + 四个等宽阶段格），「下一步」区删除，坞高 200 / 折叠 52（晚间现代化：无衬线 + 等宽数字、最小 12px） | 图形为主、零说明句零数字；动作并入格头右端刊头槽；动效允许只动 transform / opacity / box-shadow 的 keyframes | 同上 | 同上；窄格（240px）格头细线收短箭头、状态词隐藏，动作不丢 | 同上（不新增分区、不改模式枚举，`ui-approval` 已于 2026-12-09 重置并通过） |
| ↳ `rework-home-dock-handle-and-source-jump` 增补（2026-12-17） | 同上，只改坞的解剖：坞内轨道 `4 × minmax(0,1fr)`（**左端控制列删除**，四格铺满、最小宽 1016 → 960）；折叠按钮改为**骑在坞上沿正中的把手**（`position:absolute; top:-10px; left:50%; translateX(-50%)`，不占栅格；把手条 32×20 上圆下方，按钮 24×16；读取失败时重试图标并排在把手内、仍是全坞唯一全局重试）；坞高 200 / 折叠 52 不变，但**坞高与地图画布高各自用 `height` 过渡同步连续变化**（`--duration-base` + `--ease-spring`，登记在册的布局属性动画例外，仅此两处），画布缓冲在尺寸稳定后只重分配一次 | 同上；① 格正常源瓦片可点（`AppButton`，进 tab 序列，点开三栏阅读层按 `feedId` 过滤），待修托盘图标仍只 hover | 同上 | 同上；把手不压任一格头（坞内重叠 10px < 格头 padding-top 16px） | 同上（不新增分区、不改模式枚举，`ui-approval` 2026-12-17 approved） |

登记后如信息架构或布局模式再变（例如新增第五区），MUST 回到该 change 的 `ui-design.md` 重置 `ui-approval` 并更新本表。

**登记项的增补口径**：表内 `change` 列记录**原始登记**该例外的 change；后续 change 若在同一界面上增补实现、且不新增分区、不改四种布局模式枚举，SHALL 在对应单元格内标注增补来源 change 名 + 在本表下方追加一条增补说明，SHALL NOT 为同一界面另起一行重复登记（重复登记会被读成两条互相独立的例外）。**`add-radar-pipeline-status` 的增补**：L0 `/tags` 雷达右栏底部新增常驻管线状态块——右栏改「上滚下驻」两段容器（上段内容区独立滚动 + 下段状态块常驻底部），**不新增第五区、不改布局模式枚举**，页面仍为三栏常驻，故仍属本条固定视口栅格例外、不触发上段的 `ui-approval` 重置条件；窄屏（<768px）该状态块随页面流落到雷达单列下方、板块清单单列（来源：`add-radar-pipeline-status` 的 `ui-design.md` 与 `ui-verification/report.md`）。

**`add-other-topics-to-context-rail` 的增补**：L1 `/tags/:boardId` 右轨「当日日报」块**内部**新增「当日其他话题」子块（当日未入正式/休眠泳道的分区：标题 + 该分区线索数 + 归属状态词）——子块挂在**既有顶层区块内**，右轨仍是版块体检 / 当日日报 / 话题追踪 / 构成候选 / 来源构成五块，**不新增第五区**，**四档布局模式枚举不变**、页面仍为三栏常驻 + `overflow: hidden`，故仍属本条固定视口栅格例外、不触发上段的 `ui-approval` 重置条件；子块默认隐藏、仅 `@media (min-width: 1440px)` 显示（1200–1439.98px 右轨随页面流动，出该子块会改变该视口下的页面高度，故该视口不出现），窄于 1440px 一律不渲染该子块（来源：`add-other-topics-to-context-rail` 的 `ui-design.md`）。

**`rework-home-map-content-first` 的增补（前景坞 = 自由宽度例外）**：`/` 脉络地图底部新增常驻**前景坞**（四阶段串行条 + 「下一步」区）——坞是舞台内绝对定位的 DOM 层（`inset: auto 0 0`），不新增页面级纵向分区、不改四种布局模式枚举，页面仍为 `workspace` + 固定视口栅格、仍不出现页面级纵向滚动，故仍属本条例外、不触发上段的 `ui-approval` 重置条件。**前景坞宽度登记为自由宽度（≠四模式任一档）**：底部固定、**宽 = 视口宽**（理由：横跨下方海面区域，不遮挡地图主体带；目标视口 1440×900 与 1920×1080）；高度展开 **208px** / 折叠 **52px** 串行摘要条；四阶段等宽 grid（每段 min 240px）+「下一步」区固定 280px；**视口 <1240px 时整条改坞内单行横向滚动**，滚动收在坞内（`overflow-x: auto`），页面不被撑宽、坞内也不出现横向溢出。理由 / 目标视口 / 溢出策略的完整记录对应上方「需要自由宽度」条款，落在 `openspec/changes/rework-home-map-content-first/ui-design.md` 的 Layout Contract 节。

**泳道矩阵标签列宽 + 名称看全（2026-11-26 直接修复，用户当场要求不开 change）**：L1 矩阵第一列 MUST 按「先给日格下限、余量归名字」分配，不得再写死上限——`grid-template-columns: minmax(7rem, max(10rem, min(19rem, calc(100% - var(--matrix-cols, 14) * 2.6rem))))`：日格按 2.6rem 保底（两位数 + `MM/DD` 短格式的下限），余量全给标签列，再用 7rem / 19rem 卡上下界（约 20 个汉字）；>31 天档容器是 `min-width: max-content`（宽不定，百分比/calc 会退化成 auto），只给固定 `minmax(9rem, 13rem)`。名称仍被省略号截断时 SHALL 用悬停/聚焦卡片补全名与本行指标（`useNameHoverCard`：只对真被截断的文本出卡、不挂原生 `title`、Teleport + `fixed` 免被矩阵滚动容器裁剪、层级取 `Z_INDEX.toast`）；左栏版块名（栏宽仍为固定 17rem）同款浮层。实测 1920 / 1600 全泳道名零截断、1440 标签列 262px；再收窄就会退回「日格挤名字」（旧 `minmax(7rem, 10rem)` 在 1920 屏上标签列只有 160px、日格 70px 只放 1–3 位数）。

## 存量迁移

- **不迁移**：存量页面的自由宽度与旧 `width` 弹窗保持现状，仅在主动重构该界面时按本契约收敛（避免大量用户可见变化混入其他 change）。
- **不迁移（层级同款）**：存量浮层组件里手写的层级数字保持现状，仅在主动重构该组件时收敛到 `Z_INDEX` 档位表；新建或改造的浮层 MUST 取档位表，不得手写层级数字。遗留清单见下表。
- 新代码（新页面/新弹窗/重构）一律走本契约；例外必须登记在 change 的 `ui-design.md`。

### 遗留手写层级登记表

| 组件 | 手写层级值 | 收敛时机 |
| --- | --- | --- |
| `MarginNotesRail.vue` | 9100 | 主动重构该批注侧栏时改取 `Z_INDEX.readingDialog` |
| `ArticlePreviewModal.vue` | 9100 / 9200（本地常量） | 主动重构该预览弹窗时改取 `Z_INDEX.readingDialog` / `Z_INDEX.readingFullscreen` |
| ~~`AppTooltip.vue`~~ | ~~9999~~ | ✅ 已收敛（`standardize-ui-primitives-and-motion`）：内胆换 `UTooltip`，层级取 `Z_INDEX.toast` |
| ~~`FeedActionMenu.vue`~~ | ~~9999~~ | ✅ 已收敛（同上）：改 `AppDropdownMenu`，层级取 `popover` 档；组件已随 `remove-sidebar-feed-action-menu` 删除 |
| ~~`NotifyContainer.vue`~~ | ~~9999（Tailwind `z-[9999]`）~~ | ✅ 已收敛（同上）：层级取 `Z_INDEX.toast` |
| ~~`AppSidebarDrawer.vue`~~ | ~~1000 / 1001~~ | ✅ 已收敛（同上）：遮罩 `Z_INDEX.dialog` + 面板 `nestedOverlayZ(Z_INDEX.dialog)` |
| `DateAssociationMarker.vue` | 1000 | 主动重构该标记时收敛到档位表（`Z_INDEX.dialog`） |
| `AppDrawer.vue` | 60 / 61 | 主动重构该抽屉时改取 `Z_INDEX.dialog`（遮罩）与嵌套浮层档 |
| `UpgradeSuggestionPanel.vue` | 100 | 主动重构该面板时改取 `Z_INDEX.dialogNested` |
| `TagMergePreview.vue` | 78 | 主动重构该预览时改取 `Z_INDEX.dialogNested` |
| `BoardRadarGovernance.vue` | 60 | 主动重构该治理面时收敛到档位表（浮层取 `Z_INDEX.dialogNested`） |

> 登记表只记「组件 → 手写层级值 → 收敛时机」，不要求逐行改造；新写浮层一律不得再进表。已收敛项划掉保留（审计留痕，不删行）。

## 组件速查

| 场景 | 组件/用法 |
| --- | --- |
| 页面骨架 | `<AppPageShell mode="reader\|contained\|workspace\|split">` |
| 弹窗 | `<AppDialog size="sm\|md\|lg\|xl">`（旧 `width` 勿用于新代码） |
| 浮层层级 | `Z_INDEX` 档位表（`~/components/ui/layout-contract`）：页内浮层 `popover` 950（高于顶栏 `header` 900、低于弹窗 `dialog` 1000）；弹窗 / 阅读层内的浮层经 `hostZ` 取 `nestedOverlayZ(hostZ)`（跳过已占档位、不越过 `toast`）；原地全屏 `inplaceFullscreen` 100；tooltip / toast `toast` 9999 |
| 窄屏导航抽屉 | `<AppSidebarDrawer :open=".." @close="..">`（仅窄屏容器，宽 min(80vw,320px)，层级取档位表；来源 mobile-viewport-stage1） |
| 右侧详情/治理抽屉 | `<AppDrawer :open=".." width="32rem" label=".." @close="..">`（Teleport + 遮罩 + Esc + body 滚动锁；32rem，窄屏 100vw；来源 rework-workshop-into-radar-and-desk） |
| 右栏常驻底部状态块 | 「上滚下驻」两段容器（上段内容区独立滚动 + 下段状态块常驻右栏底部、不随之滚动）：`front/app/features/tags/components/console/BoardRadarStatusBlock.vue` + `BoardRadarView.vue` 右栏（L0 `/tags` 雷达专用模式；来源 add-radar-pipeline-status；登记例外见 §已登记例外） |
| 窄屏断点 | `useIsNarrowViewport()`（composables/useMediaQuery.ts，断点 767.98px） |
| 按钮/输入/开关/标题 | `AppButton` / `AppInput` / `AppToggle` / `AppSectionHeader`（见 [theming.md](theming.md)） |
| 下拉 / 日期 / tab / 分段控件 | `AppSelect` / `AppDatePicker`（`embedded` 内嵌在面板里）/ `AppTabs` / `AppSegmentedControl`（见 [theming.md](theming.md)「统一组件」表） |
| 锚定浮层 | `AppPopover`（状态 popover / 通知面板 / 筛选面板）、`AppDropdownMenu`（「更多操作」/ 溢出菜单）、`AppTooltip`（悬浮提示）；层级不传 `hostZ` 即 `popover` / `toast` 档 |
| 骨架屏 / 分页 / 保存状态 | `AppSkeleton` / `AppPagination` / `AppSaveStatus` |
| 全局二次确认 | `useConfirm({ title, message, danger? })`（渲染端 `AppConfirmDialog`，层级 `confirm` 9500；不用原生 `confirm()` / 自绘确认） |
| 通知 toast | `useNotify()`（success / error / warn；渲染端 `NotifyContainer`，层级 `toast`） |
