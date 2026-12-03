<!-- ui-impact: major -->
<!-- ui-approval: approved -->
<!-- ui-prototype: ui-prototype/index.html -->
<!-- ui-stage: approved -->

> L0 契约（v2，2026-12-02 用户纠偏后重写：主角从「日历挂在哪」改成「两个试点页整页收口」）。业务口径见 `design.md`（决策 D1–D14 与伪代码），本文只管界面：入口、区域、交互、状态、布局、复用、原型、验收。**2026-12-02 用户在对话中明确批准**（R1 区域与层级 → R2 路径与手感 → R3 数据项，三轮逐轮确认），`ui-approval` 据此改为 `approved`；信息架构 / 主流程 / 布局模式一改就重置 `pending`。

## User Journey

- **试点一 · 三栏阅读页 `/`**（`FeedLayoutShell`）：主任务 = 找文章（侧栏选分类 / 订阅源 / 关注标签 → 列表筛选排序 → 点开）→ 读（正文 / 预览 / 原文 / 全屏）→ 处理（收藏 / 已读 / 重打标 / 抓正文 / 关注标签 / 状态菜单）；次任务 = 刷新订阅源、全部已读、看通知、暂停分析、窄屏抽屉导航。任务与流程不变，变的是每个控件的样式、状态与反馈。
- **试点二 · 全局设置页 `/settings`**（`SettingsWorkspace`）：主任务 = 改一项配置并确认已生效（订阅源与分类、AI 供应商与路由、数据源与网络、定时与运行状态）；次任务 = 导入导出 OPML、看队列与降级、管理页边注。任务与流程不变。
- 原型评审入口（不是产品界面）：`ui-prototype/index.html` 的「改造后」两页 + `ui-prototype/evidence/before-*.png` 的现状截图。

## Information Architecture

```text
三栏阅读页（不变）
├─ 顶栏 AppHeaderView：刷新 · 全部已读 · 暂停分析 · 通知铃铛 → 通知面板 · 「⋯」溢出菜单（窄屏）
├─ 侧栏 AppSidebarView（256px，可拖 200–500）：分类树 / 订阅源 / 关注标签 / 收藏入口
├─ 列表栏 ArticleListPanelView（20rem）
│  ├─ 标题栏：排序 · 订阅源状态筛选面板 · 日期筛选面板
│  │  └─ 日期筛选面板：快速选择（1/3/7/30 天内）· 日历（内嵌）· 清除 / 应用
│  ├─ 文章卡 ArticleCardView → 行处理状态 popover
│  └─ 空态 / 加载更多 / 无更多 / FeedEmptyGuide
└─ 正文栏 ArticleContentView（阅读列）：工具栏（ArticleContentToolbar → 状态菜单 ArticleStatusMenu）
   · 正文 / 预览 ArticleContentPreviewPanel（标签 ArticleTagList）· 全屏阅读层
   · 弹窗：AddFeedDialog / EditCategoryDialog

全局设置页（不变）
├─ 顶栏：标题 · 窄屏汉堡 → 侧栏抽屉
├─ 左栏导航 SettingsSidebar（200px，7 项 / 4 组）
└─ 内容区
   ├─ 订阅源 SettingsSectionFeeds：工具栏 · FeedMasterList（分段控件 / 筛选 / FeedDetailEditor：开关 · 下拉 · 输入）· FeedSourceQualityBlock
   ├─ 兴趣画像 SettingsSectionPreferences
   ├─ 页边注管理 SettingsSectionMarginNotes（下拉 · 搜索 · 列表 · 删除确认）
   ├─ AI 供应商 AIProviderManagement · 路由 AIRouterCapabilityRoutes（子 tab）
   ├─ 数据源与网络 SettingsSectionDatasourcesNetwork（子 tab：Firecrawl / 博查 / 网页搜索 / RSSHub / 研究数据源 / 代理）
   └─ 运行状态 SettingsSectionRuntimeStatus（子 tab：AI 健康 + DegradationPanel / 队列：TagQueuePanel · EmbeddingQueuePanel（分页）/ 定时 SchedulerStatusPanel）
```

- 不新增、不删除、不重排任何区域：两页的信息架构、导航与三栏 / 两栏结构全部保持现状，原型里区域数与现状一一对应。
- 新增的只有「公用组件」这一层：它在原型里单独成一屏附录（规则页），不进产品导航。

## Interaction Contract

### 共性规则（全站基元，单一来源 `main.css` token；原型与实现同一份）

| 场景 | 规则 |
| --- | --- |
| hover 换色 | fast 120ms，ease-out，只动 `background-color` / `color` / `border-color` |
| 按压 | fast 120ms，ease-out；实心 / 描边按钮 `scale(.98)` + 加深；ghost / 纯图标只加深；不改变布局尺寸 |
| 焦点环 | 2px `--color-input-focus`、偏移 2px、仅 `:focus-visible`；不出现无替代的 `outline: none` |
| 浮层进出场 | 进场 base 200ms ease-out（透明度 0→1 + 6px 位移）；出场 fast 120ms ease-in；Esc / 点外部即刻触发 |
| 内嵌展开 / 收起 | base 200ms ease-in-out，`grid-template-rows: 0fr↔1fr` |
| spinner / 骨架屏 | 共享 `spin` / `pulse` / `--animate-skeleton`；骨架屏三形态（文本行 / 矩形 / 圆） |
| `prefers-reduced-motion: reduce` | 全部即时（全局兜底） |
| 可访问名 | 只含图标的按钮必有 `aria-label`；悬浮提示走 `AppTooltip`，不挂原生 `title` |
| 层级 | 页内浮层 `popover`（950，高于窄屏顶栏 900、低于弹窗 1000）；弹窗内 `nestedOverlayZ`；tooltip / toast 取 `toast` 档；样式表里不写数字 |
| 浮层表面 | 不透明语义 token（`--color-bg-elevated`），不用半透明的 `--color-dialog-bg`（R3 原型实测透底，2026-12-02 修正） |

状态：pinned——上表的数值与手感已由用户在原型 R2 确认（2026-12-02：路径和手感都对）；数值单一来源仍是 `main.css` 的 token，原型与实现同名同值。

### 试点一 · 三栏阅读页

| 元素 | 可用性 / 确认 | 反馈与边界 |
| --- | --- | --- |
| 顶栏刷新 / 全部已读 | 总可用；进行中 `loading` | 结果走 `useNotify`（success / error / warn 三型不变；实现期纠正：`useNotify` 本就没有 info 型）；按钮保留原标签 + spinner |
| 暂停分析 | 按现有 AI 健康条件可用 | 状态图标与文字同时变化 |
| 通知铃铛 → 通知面板 | 总可用；未读角标来自轮询 | 面板 popover 档；「清空」走全局二次确认（P3） |
| 「⋯」溢出菜单（窄屏） | 顶栏放不下的动作 | `AppDropdownMenu`；键盘 ↑↓ / Enter / Esc |
| 订阅源状态筛选 / 日期筛选面板 | 点标题栏图标开合；再点或点外部关 | `AppPopover` 承载；面板开合按浮层规则 |
| 日期筛选：快速选择 | 互斥单选，点击即生效（现状） | 选中 chip 实心；点已选中的 = 取消（现状） |
| 日期筛选：日历（区间，内嵌） | 任意日期可选 | 第一下记起点并高亮，第二下完成；反着点 = 重设起点；越界无 |
| 清除 / 应用筛选 | 总可用 | 行为不变（清除 = 清空并关面板；应用 = 写入 `start_date` / `end_date` 并关面板） |
| 文章卡：收藏 / 已读 / 更多 | 行内按钮；请求在途禁重复 | 收藏星形即时切换，失败回滚 + toast |
| 行处理状态 popover | 有处理状态才可点 | `AppPopover`：抓取 / 总结失败原因 + 重试动作 |
| 工具栏：重打标 / 抓正文 / 重新判定 / 关注标签 | 按文章状态可用 | 进行中按钮 `loading`，结果 toast |
| 状态菜单「更多操作」 | 总可用 | `AppDropdownMenu`；处理详情面板不动 |
| 全屏阅读 / 预览 | 窄屏同样可用 | 原地全屏层默认取 `Z_INDEX.inplaceFullscreen`（值仍 100，红线不变） |
| 删分类 / 删订阅源 | 现有入口与条件 | 现状是浏览器原生 `confirm()` / `alert()`；改走全局 `useConfirm`（danger）与错误通知，文案逐字保留（红线：删分类的连带语义必须对用户可见） |
| 加源 / 编辑分类弹窗 | 现有入口 | `AppDialog size="md"`（560，现状默认 480） |

### 试点二 · 全局设置页

| 元素 | 可用性 / 确认 | 反馈与边界 |
| --- | --- | --- |
| 左栏导航 / 窄屏抽屉 | 总可用 | 宽屏常驻 200px；窄屏 `AppSidebarDrawer`（替换自绘抽屉） |
| 子 tab（AI 路由 / 数据源与网络 / 运行状态） | 总可用 | `AppTabs`：键盘 ←→ 切换，当前 tab 有 `aria-selected` |
| 分段控件（订阅源筛选 / 质量块窗口 / 队列切换） | 互斥单选 | `AppSegmentedControl`：键盘 ←→ / 空格，选中项 `aria-checked` |
| 订阅源主从：开关 / 下拉 / 分类 | 改即保存（现状） | 成功不提示，失败 toast + 字段回滚 |
| RSS 地址行「保存」、代理 / RSSHub / 数据源 / 定时 / Firecrawl / 博查的保存按钮 | 显式保存 | 按钮旁共享状态行：保存中… / 已保存 / 失败 · 重试 |
| 订阅源更多菜单（编辑 / 刷新 / 删除） | 按订阅源状态可用 | `AppDropdownMenu`；删除走全局二次确认 |
| 导入 / 导出 OPML、添加分类 | 现有入口 | `AppButton`；导入弹窗 `size="md"` |
| 页边注删除 | 现有条件 | `useConfirm`（替换自绘 `AppDialog size="sm"`） |
| 队列面板分页（标签队列 / 向量队列） | 总可用 | `AppPagination`：「第 x / y 页 · 共 z 条」+ 上一页 / 下一页 |
| 加载 / 空 / 错误 | 各 section 现有条件 | 骨架屏统一 `AppSkeleton`；错误态保留重试 |

### 文字职责

- 两页只出现三类文字：动作标签、状态结论、必要确认与反馈；本次不新增任何解说性文案。
- 保存状态行是「状态结论」，常驻到下一次编辑；不加「已保存将在 3 秒后消失」之类的教学语。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| R-1 | 阅读页日期筛选区间在现有筛选面板内完成，日历直接铺在面板里，与快速选项并列可见（P4） | panel | dialog / drawer；面板里浮层套浮层；手写层级数字 | pinned（变更来源：用户 2026-12-02，R0 选「C 混合」） |
| R-2 | 阅读页订阅源状态筛选面板：`AppPopover` 承载，点外部 / Esc 关，行为不变（P6） | popover | dialog；手写层级 | pinned（保持现状形态，仅收口实现；用户 2026-12-02 要求整页收口不改交互） |
| R-3 | 阅读页行处理状态、文章状态「更多操作」、订阅源更多、顶栏「⋯」溢出菜单：`AppPopover` / `AppDropdownMenu`（P6） | popover | dialog；丢失列表上下文；手写层级 | pinned（同上） |
| R-4 | 阅读页通知面板：`AppPopover` 承载；「清空」走全局二次确认（P6 + P3） | popover | 自绘确认弹窗；手写层级 | pinned（同上） |
| R-6 | 阅读页删分类 / 删订阅源：全局 `useConfirm`，替换浏览器原生 `confirm` / `alert`（P3） | dialog | 原生 `confirm` / `alert`；改写确认文案 | pinned（红线 reading 6） |
| R-5 | 阅读页窄屏侧栏：`AppSidebarDrawer`，层级取档位表 | drawer | 手写层级 | pinned（同上） |
| S-1 | 设置页子 tab：`AppTabs`，只换实现，不改导航结构 | panel | 手搓 `role="tab"`；自写键盘 | pinned（同上） |
| S-2 | 设置页三处分段控件：`AppSegmentedControl`，键盘可达 | panel | 把 `role=tab` 贴到筛选器；手写按钮组 | pinned（同上） |
| S-3 | 设置页表单：即时保存失败才 toast；显式保存用共享状态行（P2：单字段就地改） | inline-edit | 即时保存成功也弹 toast；各写各的行内文案 | pinned（同上） |
| S-4 | 设置页删除页边注 / 删除订阅源等破坏性操作：`useConfirm`（P3） | dialog | 自绘确认；无确认 | pinned（红线：破坏性必须二次确认） |
| S-5 | 设置页窄屏导航：`AppSidebarDrawer` | drawer | 手写层级 | pinned（同上） |

> `popover` 是本次新增的第 8 个交互模式（词表与判据 P6 见 `design.md` D10），在 `interaction.md` 扩充前以本表为准。

## Data Provenance

路径按 `front/app/api/**` 里的写法（不带 `/api` 前缀）；原型里的值一律占位。

| 数据项 | source | 说明 |
| --- | --- | --- |
| 分类树、订阅源行（名称 / 未读数 / 图标） | api `GET /categories`、`GET /feeds` | `api/categories.ts:28`、`api/feeds.ts:14` |
| 关注标签列表与被关注标记 | api `GET /topic-tags/watched` | `api/watchedTags.ts:26` |
| 全部未读徽标 | api `GET /articles/stats` | `unread` |
| 文章列表行（标题 / 作者 / 时间 / 已读 / 收藏 / 归档 / 处理状态 / 疑似 AI 角标） | api `GET /articles`（`start_date` / `end_date` 为筛选参数） | `api/articles.ts:15`；正文类字段只在详情接口 |
| 收藏数徽标 | 派生 `articlesStore.favoriteCount` | 本地列表 filter |
| 行内处理状态（抓取 / 总结失败、管道线） | 派生 `firecrawl_error / completion_error / tag_count → pipelineState` | 前端派生 |
| 正文 / 摘要 / 标签明细 / AI 判定 | api `GET /articles/:id` | `api/articles.ts:28` |
| 队列进度 chip、通知未读角标、分析暂停态、AI 健康图标 | api `GET /poll` | `api/poll.ts:34` |
| 通知列表（标题 / 内容 / 时间 / 已读） | api `GET /notifications` | `api/notifications.ts:48` |
| 设置页：订阅源字段（19 个）、质量块 | api `GET /feeds`、`GET /feeds/board-hit-stats` | 保存 `PUT /feeds/:id` |
| 设置页：兴趣画像 | api `GET /preference-profile` | 重算 `POST /preference-profile/recompute` |
| 设置页：页边注列表 / 版块筛选 | api `GET /annotations`、`GET /semantic-boards` | 删除 `DELETE /annotations/:id` |
| 设置页：AI 供应商 / 模型 / 路由 / 健康 / 降级事件 | api `GET /ai/vendors`、`GET /ai/models`、`GET /ai/routes`、`GET /ai/health`、`GET /ai/observability/degradations` | `api/aiAdmin.ts` |
| 设置页：Firecrawl / 博查 / 网页搜索 / RSSHub / 代理 / 研究数据源 | api `GET /firecrawl/status`、`GET /settings/bocha`、`GET /settings/web-search`、`GET /settings/rsshub`、`GET /settings/proxy`、`GET /datasources` | 各自 POST 保存 |
| 设置页：定时任务状态与时间 | api `GET /poll`（`schedulers[]`）、`GET /ai/settings` | `POST /schedulers/:name/trigger` |
| 设置页：标签队列 / 向量队列计数与任务行 | api `GET /tag-queue/status`、`GET /tag-queue/tasks`、`GET /embedding/queue/status`、`GET /embedding/queue/tasks` | `createQueueApi.ts:32/37` |
| 原型里的全部数据（文章、订阅源、通知、配置项） | none | 已确认（用户 2026-12-02）：原型占位一律 `示例数据`（白名单），不出现真实版块名 / 文章标题 / 真实配置 |

## 明确不做

- 不新增、不删除、不重排两页的任何区域；不改三栏宽度、设置页导航结构、阅读列版式。
- 不改保存语义：即时保存仍即时，显式保存仍显式；不做脏标记 / 离开拦截。
- 不替换归档视图时间导航块里手输的起止日期（`console/RangeDateForm.vue`）。
- 不给阅读页加页边注栏；不给筛选日历加「有文章的日期」标记。
- 非试点页的控件（含日报生成对话框的日期、关键事件「所属日期」）不在本界面出现。
- 不迁 557 处 `<Icon>`，不迁 toast 到库的 `useToast`，不换 `AppDialog` 为 `<dialog>`。
- 原型里不出现真实数据；可点元素不带「删除 / 清空 / 重置 / 移除 / 彻底 / 销毁」字样（破坏性示例用「停用」并配二次确认）。

## State Matrix

| 区域 / 状态 | loading | empty | error / 恢复 | success |
| --- | --- | --- | --- | --- |
| 阅读页 · 侧栏 / 列表 | 列表区 spinner + 骨架屏（`AppSkeleton`，替换现有纯 spinner） | 无文章：现有空态 + `FeedEmptyGuide` | 刷新失败 toast（现有三型） | 文章卡四态（默认 / 悬停 / 已读 / 收藏） |
| 阅读页 · 日期筛选面板 | 无加载态 | 未选区间：日历无高亮 | 不适用 | 起止格实心 + 区间浅色；标题栏 chip |
| 阅读页 · 正文栏 | 正文加载 spinner（现有） | 未选文章：现有空态 | 抓取 / 总结失败在行内状态 popover 里给原因 + 重试 | 正文 / 预览 / 全屏 |
| 阅读页 · 通知面板 | 列表加载 spinner | 无通知：现有空态 | 标记 / 清空失败 toast | 已读 / 未读两态 |
| 阅读页 · 顶栏动作 | 按钮 `loading` + 原标签 | — | 失败 toast + 回滚 | 图标态变化 |
| 设置页 · 各 section | `AppSkeleton`（替换 `fsq-skeleton` / `obs-skeleton`） | 各现有空态（无源 / 筛选空 / 分类空） | 现有错误态 + 重试按钮 | 正常态 |
| 设置页 · 即时保存字段 | 控件 `disabled` 直到响应 | — | toast + 回滚到保存前 | 不提示 |
| 设置页 · 显式保存 | 按钮 spinner + 状态行「保存中…」 | — | 状态行「失败 · 重试」 | 状态行「已保存」常驻 |
| 设置页 · 队列面板 | 骨架屏 | 无任务 | 错误字符串 + 重试（现有） | 计数 + 任务行 + 分页 |
| 设置页 · 破坏性确认 | — | — | — | 全局确认弹窗（danger 按钮） |

## Layout Contract

- 三栏阅读页沿用 `FeedLayoutShell` 固定栅格（`layout.md:187` 登记）：顶栏 + 侧栏 256px（可拖 200–500，折叠 48）+ 列表栏 20rem + 正文栏 `flex: 1`（阅读列 `max-width: 840px` 居中）；窄屏 <768：侧栏隐藏改抽屉、列表与正文互斥单栏、返回条。不改。
- 设置页沿用 `SettingsWorkspace`：顶栏 + 左栏导航 200px + 内容 `flex: 1`（`padding: 24px 28px`，无 max-width）；窄屏 <768 转列、汉堡开抽屉。不改。
- 弹窗只用尺寸档：加源 / 编辑分类 / 添加分类 / 导入 OPML 四个弹窗取 `md` = 560（92vw 上限）；不出现自由宽度。
- 层级：`Z_INDEX.inplaceFullscreen` 100（原地全屏，红线保持 100）、`header` 900（窄屏顶栏）、`popover` 950（下拉 / 菜单 / 气泡面板）、`dialog` 1000（弹窗、抽屉遮罩）、`nestedOverlayZ`（弹窗内浮层、抽屉面板）、`readingFullscreen` 9200（弹窗宿主内的全屏阅读）、`toast` 9999（toast、tooltip）；两页样式表里不再出现手写层级数字。
- 圆角：全站既有 `rounded-*` 像素不变；库组件经 `--ui-radius: 0.5rem` 得到 8px / 12px 两档；同页 radius 不超过 3 档。
- 目标视口：1440×900、1920×1080；窄屏 375×667、390×844；双主题 editorial / dark。

## Component Reuse

| 用途 | 复用 / 新增 |
| --- | --- |
| 按钮 | `AppButton`（对外 API 与尺寸不变，内部换 `UButton`）——两页全部裸按钮迁入 |
| 输入 / 开关 | `AppInput`（`:focus-visible`）、`AppToggle`（内部换 reka `Switch`） |
| 下拉 / 日历 | 新增 `AppSelect`、`AppDatePicker`（内嵌形态用于筛选面板） |
| 子 tab / 分段控件 | 新增 `AppTabs`、`AppSegmentedControl` |
| 浮层 | 新增 `AppPopover`（状态 popover / 通知面板 / 两个筛选面板）、`AppDropdownMenu`（三处菜单）；`AppTooltip` 换 `UTooltip` 内胆 |
| 骨架屏 / 分页 / 保存状态 | 新增 `AppSkeleton`、`AppPagination`、`AppSaveStatus` |
| 弹窗 / 确认 / 抽屉 | `AppDialog`（四处在试点页的调用补 `size`）、`AppConfirmDialog` + `useConfirm`、`AppSidebarDrawer`（设置页改用） |
| 层级与尺寸 | `layout-contract.ts`（新增 `header` / `popover`） |
| 主题映射 | `main.css` 两主题块 + `app.config.ts`（新增） |
| 根组件 | `app.vue` 加 `<UApp :locale="zh_cn" :tooltip="{ delayDuration: 400 }">` |
| toast | `useNotify` + `NotifyContainer`（语义 token、层级取表） |

## Prototype

- 入口 `ui-prototype/index.html`：纯静态、无 API、无外部资源；顶部切换器（主题 editorial / dark、视口 宽屏 / 375）；主体是两页「改造后」各一屏（阅读页 / 设置页），按上面的 Information Architecture 逐区域画，控件用与实现同名的 token 和同款 CSS；附录一屏「规则页」= 按钮状态矩阵 + token 表 + 公用组件清单。
- 「改造前」= 现状截图（agent-browser 截正式托管的两页）：`ui-prototype/evidence/before-reading-wide.png`、`before-reading-375.png`、`before-settings-wide.png`、`before-settings-375.png`。已确认（用户 2026-12-02）：截图里是用户自己库里的真实文章标题 / 订阅源名，允许留在 change 目录作对照。
- 产物顺序：`ui-prototype/skeleton/index.html`（只有区域标题的骨架，R1 已通过：用户 2026-12-02 确认两页区域与层级；截图 `evidence/r1-skeleton-wide.png` / `r1-skeleton-375.png`）→ `index.html`（评审外壳）+ `app.html` / `prototype.css` / `prototype.js`（可点，R2 已通过：用户 2026-12-02 确认路径与手感）→ `fixture.json`（R3；`file://` 打开时回落到 `app.html` 内的字节一致镜像，同步命令见 `_meta.syncCommand`）。R2 / R3 截图：`evidence/r2-*.png`、`evidence/r3-*.png`。
- 数据：全部来自 `fixture.json` 的占位；与真实接口完全解耦。
- 预算偏离（已确认，用户 2026-12-02）：整页原型无法满足 `interaction.md` 的「≤12 短语/屏」——页面自身的标签与占位数据就是被评审的对象。改为三条约束：不加任何解说性文案（文字三职责仍成立）、数据只来自 `fixture.json`、不内联 >50KB 数据。
- 可点元素文案避开「删除 / 清空 / 重置 / 移除 / 彻底 / 销毁」；破坏性示例用「停用」并配二次确认（`ui-prototype-check.sh`）。

## Acceptance

- agent-browser 主链路（走正式静态托管 `:5100`）：
  1. 阅读页：刷新 → 全部已读 → 开通知面板 → 清空（二次确认）→ 开订阅源状态筛选 → 开日期筛选选一段区间 → 应用 → chip 显示 → 清除；点开文章 → 工具栏动作（`loading` → toast）→ 行状态 popover → 状态菜单「更多操作」→ 全屏阅读 → 退出。
  2. 设置页：切 section → 子 tab（键盘 ←→）→ 分段控件（键盘）→ 改一个即时保存字段（失败 toast）→ 改一个显式保存字段（状态行三态）→ 队列面板翻页 → 页边注删除（全局确认）→ 窄屏开侧栏抽屉。
  3. 两页所有图标按钮有可访问名（agent-browser 读 `aria-label`）；Tab 键走一遍焦点环可见。
- 视口：1440×900、1920×1080；窄屏 375×667、390×844；双主题 editorial / dark；无横向溢出、浮层不被裁切、层级正确（浮层在顶栏之上、在弹窗之下、弹窗内浮层在弹窗之上）。
- 与批准原型的差异说明；证据以 `ui-verification/report.md` 建账（`### A-N 场景【pass|fail|未覆盖】` + 依据行，未覆盖写原因）。
- 单测锚：`front/app/components/ui/primitives-contract.test.ts`、`layout-contract.test.ts`、`AppButton.test.ts`、`AppSelect.test.ts`、`AppDatePicker.test.ts`、`AppTabs.test.ts`、`AppSegmentedControl.test.ts`、`AppPopover.test.ts`、`AppDropdownMenu.test.ts`，以及补齐的 16 个试点组件测试；`front/app/assets/iconify-subset.test.ts`。
- 信息架构 / 主流程 / 布局模式变化须重新审批；颜色微调、文案修正只记录差异。
