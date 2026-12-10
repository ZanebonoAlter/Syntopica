<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->
<!-- ui-acceptance-contract: v1 -->

## 入口与变更

- **订阅源设置**：`FeedDetailEditor.vue` 处理开关组（AI 总结 / 刷新后自动总结 / 全文抓取 / AI 打标签 / AI 生成检测）末尾新增第 6 行「自动翻译」（`AppToggle` + `mdi:translate`），复用同一行的图标 / 标题 / 描述 / 受控即时保存模式。**入口只此一处**，feed 卡片、预览、别处都不再放开关。触发元素实际状态：受控、保存成功才翻转，保存失败保持原态并 toast。
- **文章预览**（阅读页右栏与预览弹窗共用的 `ArticleContentView`）：全部落在工具栏 `ArticleStatusMenu`——⋯ 菜单新增第 4 个手动操作「翻译本篇」（有译文时文案「重新翻译」，始终可见、进行中禁用 + 加载、失败行内提示）；⋯ 菜单内容源切换组新增「译文」（仅有译文时出现，且此时默认选中）；处理详情浮层新增「翻译」行。**正文滚动区零新增控件**，译文复用 `.markdown-body` 既有渲染，译文视图下 `h1` 显示译名。
- 入口变更均为既有菜单、浮层、toggle 行内的项与状态扩展（minor），无信息架构、页面布局模式或导航变化；面板 `ArticleContentPreviewPanel.vue` 不改（其锁测试继续守住「正文上方无状态 / 操作」）。

## 受影响状态

- **loading**：「翻译本篇」项呈加载 + 禁用（作业 pending / leased）；处理详情浮层「翻译」行显示「翻译中」（`translation_status=pending` 一态覆盖排队与执行中，不拆两态）；feed 开关保存沿用现有 toggle 的受控等待。
- **empty**：无译文 → 没有「译文」源选项，正文按现有默认源显示；对无正文文章点「翻译本篇」→ 菜单内提示没有可翻译的正文。
- **error**：翻译失败 → ⋯ 菜单内行内错误、可重试，浮层「翻译」行显示失败原因；开关保存失败 → toast + 开关保持原态。原文始终可读。
- **success**：译文落库（WS `translation_completed`）→ 预览自动切到译文（用户未手动改选时）、标题显示译名、「译文」源出现且选中；开关保存成功后翻转并随 refetch 保持。

## 复用组件与布局模式

- 控件：`AppToggle`（feed 开关）、`AppDropdownMenu`（⋯ 菜单）、既有 AppButton ghost 分段组（`ArticleStatusMenu` 的 `.asm-seg` 内容源切换形态）、`AppPopover`（处理详情浮层）、`.markdown-body` + `renderMarkdown`（译文渲染）、`notify`（保存失败提示）。不新写控件、不新开互斥单选形态（「译文」跟随同组既有按钮形态）。
- 布局：设置工作区既有 feed 详情滚动区（纵向单列，加行只增高）+ 阅读页 reader 面板既有工具栏；不新增 layout mode、不新增 dialog 尺寸档、不改双视口契约。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| T1 | feed 自动翻译为订阅源详情处理开关组第 6 行 toggle，默认关闭、受控即时保存，入口只此一处 | inline-edit | 不新增页面 / 弹窗；不在 feed 卡片或预览里再放开关；不默认开启；不回填历史 | pinned |
| T2 | 原文 / 译文切换是工具栏 ⋯ 菜单内容源切换组里的「译文」选项，有译文时默认选中，改选后本篇内保持 | popover | 不在正文上方放切换区 / 胶囊 / 按钮；不做双语对照；不新增 dialog / drawer / 导航；不覆盖或删除原文 | pinned |
| T3 | 「翻译本篇 / 重新翻译」是 ⋯ 菜单第 4 个手动操作，不按 feed 开关显隐 | popover | 不做成正文旁的独立按钮；不弹模态确认；不离开阅读上下文 | pinned |
| T4 | 翻译状态只出现在处理详情浮层「翻译」行，不进入状态图标四态聚合 | popover | 不在正文滚动区加状态横幅；不改变列表行状态图标 | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 自动翻译开关 | 表.feeds.auto_translate / api `PUT /api/feeds/:id`（既有更新接口，body 按 key 部分更新） | 新增 bool，默认 false；映射只在 `stores/api.ts`（`FeedPayload` / `updateFeed` / `fetchFeeds`），类型在 `types/feed.ts`，setting 联合类型在 `useGlobalSettings.ts`；组件不散落映射 |
| 译名 / 译文 / 翻译状态 / 错误 / 完成时间 | api `GET /api/articles/:id` | 详情响应新字段 `translated_title` / `translated_content` / `translation_status` / `translation_error` / `translated_at`（表 articles 同名列），camelCase 映射只在 `api/normalizers/article.ts`；只经详情下发，PUT 响应不含——合并时缺键不得覆盖本地译文 |
| 「译文」源是否出现 | 派生 `translatedContent.trim() !== ''` | 有效译文判据，与后端 `HasValidTranslation` 同口径 |
| 打开文章时的默认内容源 | 派生 `有有效译文 ? 译文 : 现有默认源` | 用户在 ⋯ 菜单改选后本篇内保持；切换文章重置（防串文） |
| 翻译进行中 / 可重试 | 表.articles.translation_status（经详情字段） | `pending` → 菜单项禁用 + 加载；`failed` → 行内错误 + 可重试 |
| 手动翻译作业标识 | api `POST /api/articles/:article_id/translate` | 返回 `job_id` / `article_id` / `status`；无正文 409 |
| 翻译完成 / 失败刷新 | api WS `translation_completed` / `translation_failed` | 当前文章命中时重取详情；用户已改选源则保持其选择 |
| 能力路由「主题提取」说明 | none（前端静态文案，needs-approval） | `useAIRoutes.ts` 的 `routeDescriptions.topic_tagging` 补「文章翻译」；口径须与后端调用方一致，用户 2026-12-09 当场要求补这条说明 |

## 明确不做

- 不出现中英逐段双语对照排版。
- 不出现翻译专属的新页面、弹窗、抽屉或导航入口。
- 不出现正文上方的译文切换区、翻译按钮或状态条。
- 不出现在 feed 卡片、预览或任何别处的第二个自动翻译开关。
- 不出现覆盖 / 替换原文的保存行为（译文永远是独立字段）。
- 不出现默认开启的自动翻译或批量历史回填。
- 不出现云端翻译供应商选择或新 API key 配置。
- 列表行、搜索结果、版块文章列表里不出现译文或翻译状态；标题仍显示原文。
- 队列面板不出现翻译队列视图。

## State Matrix

minor 只列受影响状态：翻译中（菜单项加载 + 禁用，浮层「翻译：翻译中」）、无译文（无「译文」源、正文按现有默认）、翻译失败（菜单内行联错误 + 可重试，浮层显示原因，原文可读）、译文就绪（默认显示译文与译名，「译文」源出现且选中）、无正文手动翻译（菜单内提示）、开关保存中 / 保存失败保持原态。原文预览、标签、摘要等既有状态不受翻译开关关闭影响。

## Layout Contract

沿用现有设置工作区（feed 详情滚动区）与阅读页 reader 面板既有工具栏，不新增自由宽度与 dialog 尺寸；切换控件与手动操作都在 ⋯ 菜单（覆盖式定位，点外部 / Esc 关闭），翻译状态只在工具栏状态图标的处理详情浮层里多一行，正文滚动区版式不变，窄屏随现有工具栏自适应，不改变双视口契约。

## Component Reuse

`AppToggle`（feed 开关）、`AppDropdownMenu` + AppButton ghost 分段组（`ArticleStatusMenu.vue` ⋯ 菜单与内容源切换）、`AppPopover`（处理详情浮层）、`FeedDetailEditor.vue` / `SettingsSectionFeeds.vue`（设置工作区既有行）、`useArticleContentView.ts`（默认源解析与文章切换重置）、`.markdown-body` 既有渲染；不新增基础组件。

## Prototype

无需原型（minor，approval=not-required，prototype=none）：全部为既有菜单 / 浮层 / toggle 行内的项与状态扩展，复用现有设计契约。

## Acceptance

### Delivery Contract（v1 交付合同）

> 归档对账由 `scripts/harness/ui-verification-trace.sh` 机检：`ui-verification/report.md` 里每个**必验** A-ID 的最新判定必须是 `pass`，且该条依据必须点名本行声明的每个视口的真实 PNG（读 IHDR 宽高，不信文件名）。非必验项允许「未覆盖」，但必须写明原因。
> 本 change 的译文故事依赖真实模型；实机取证走**临时库 + 临时后端实例**（不往真库写测试数据），模型不可达时相关项按「未覆盖 + 原因」记账，并由组件测试兜底。

| A-ID | 必验故事与打开状态 | 必验视口 |
| --- | --- | --- |
| A-1 | 订阅源设置里第 6 行「自动翻译」开关存在、默认关、即时保存（提交 `auto_translate`）、刷新页面后仍保持开启 | 1440x900, 390x844 |
| A-2 | 订阅源设置里第 6 行开关与既有 5 行处理开关排版一致（同一组、行距 / 图标 / 文案层级不破版），且不是页面新增分区或新入口 | 1440x900, 390x844 |
| A-3 | 文章预览工具栏 ⋯ 菜单第 4 项「翻译本篇」始终可见（不依赖 feed 开关），无译文文章点击后给出可读反馈（正文缺失 → 行内中文提示；有正文 → 「翻译中」态） | 1440x900, 390x844 |
| A-4 | 能力路由页「主题提取」那行说明含「文章翻译」，与后端 `topic_tagging` 供血关系一致 | 1440x900 |
| A-5 | 有译文的文章打开时默认显示译文正文与译名，内容源分段出现「译文」且默认选中；用户可切回原文（原文内容一字未改） | 1440x900 |
| A-6 | 处理详情浮层「翻译」行按需出现（翻译状态非未翻译时出现），不进状态图标四态聚合；失败时行内可见失败原因 | 1440x900 |

- 组件 / 单元测试扩展真实存在的文件：
  - `front/app/features/settings/components/FeedDetailEditor.test.ts`：第 6 行 toggle 渲染、默认关、`data-testid="feed-toggle-auto-translate"`、`update-feed` 发 `auto_translate`、保存失败不翻转。
  - `front/app/features/articles/components/ArticleStatusMenu.test.ts`：「翻译本篇」始终可见、进行中禁用 + 加载、有译文文案「重新翻译」、失败行内提示；「译文」源仅有译文时出现且默认选中；处理详情浮层「翻译」行按需出现、状态图标形态不变。
  - `front/app/features/articles/components/ArticleContentView.test.ts`：有译文默认显示译文与译名；改选源后切文章回到默认（防串文）；PUT 响应合并不覆盖译文字段。
  - `front/app/features/articles/components/ArticleContentPreviewPanel.test.ts`：既有「正文上方无状态 / 操作」锁继续通过。
  - `front/app/features/ai/components/AIRouterCapabilityRoutes.test.ts`：「主题提取」说明含文章翻译。
  - `front/app/assets/iconify-subset.test.ts`：`mdi:translate` 进子集。
  - `backend-go/internal/reader/handler/feed_handler_refresh_interval_test.go`：`auto_translate` PUT 持久化、默认 false、部分更新不影响其它开关。
  - 后端翻译端点 / 服务 / 队列 claim / 迁移的测试按 change-scope 落在受影响包（reader handler / service / repository），用例先行。
- **agent-browser 实机取证**在 `openspec/changes/add-feed-auto-translate/ui-verification/report.md` 建账（格式 `### A-<N> <场景>【pass|fail|未覆盖】` + 依据行 + 截图点名；轮次账按 `### R-<N>` 块记 `mode / items / budget / shots / parent / derived-from`）。逐条故事与必验视口以本节 `### Delivery Contract` 表为唯一判据（该表取代此前的 A1…A6 散列，两者编号一度冲突，以合同表为准）。
