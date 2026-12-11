<!-- complexity: complex -->
<!-- ui-impact: minor -->
<!-- constraint-domains: reading, ai-summary -->
<!-- diagrams: full(给 feeds、articles 加列并新建翻译作业表，译文有一套「没翻 / 排队 / 完成 / 失败 / 跳过」的状态；入队、让路打标、暂停、失败重试这几步谁先谁后光看文字容易漏——画 ER、状态图和时序图) -->
<!-- intent: pinned -->

## Why

订阅源里大量外网动态（如 commandcode.ai、opencode.ai 的 changelog）是英文，纯原文阅读累；现有 AI 通道只做摘要、标签与补全，没有整篇正文翻译，用户得跳出系统借助外部工具。打标签那条本地 AI 路由已经稳定在跑，具备低成本中英翻译能力，但产品上既没有订阅源级的自动翻译开关，也没有原文/译文切换。

本 change 给每个订阅源加一个**默认关闭**的自动翻译开关，文章预览里**默认显示中文译文**、可手动切回原文；翻译复用打标签的 AI 路由与排队规则，不改变未开启时的任何现有行为，不新增云端供应商或密钥。

## What Changes

- 每个 feed 新增「自动翻译」开关（`auto_translate`），**默认关闭**，入口只放在订阅源设置现有的处理开关组（与 AI 打标签 / AI 生成检测同一排），沿用即时保存契约；关闭时抓取、标签、摘要、预览与现在完全一致。关→开只影响之后入队的文章，不回填历史。
- 新建翻译作业队列，**照抄打标签的控制逻辑**：在正文就绪节点（入库、全文抓取成功 / 终态失败、手动抓全文、内容变更重处理）入队，同一文章至多一条未完成作业；worker 只在 **AI 健康门就绪且分析未暂停** 时领取，打标签队列有可执行作业时让路；失败按打标签同款退避重试，超限记失败、可手动重试。
- 翻译调用**复用 `topic_tagging` 能力路由**（打标签那条），operation 固定 `reader.article_translate`，显式关闭思考档、纯文本输出；能力路由设置页的「主题提取」说明补上「文章翻译」这一供血对象。不新增 capability、供应商或密钥。
- 译文独立存储（译名 / 译文正文 / 状态 / 错误 / 时间），**绝不覆盖原文**，只经文章详情接口下发；列表、搜索、版块文章列表不带译文。
- 文章预览（阅读页右栏与预览弹窗共用的 `ArticleContentView`）：有译文时**默认显示译文与译名**，可在工具栏 ⋯ 菜单的内容源切换里切回原始内容 / Firecrawl 全文；⋯ 菜单新增「翻译本篇 / 重新翻译」手动操作；处理详情浮层加「翻译」一行。任何文章都可手动翻译，不要求 feed 开关开启。
- 源文以中文为主或无可译正文时直接跳过，不调模型；正文变更后旧译文清空并按开关重译；手动重译期间旧译文保留到新译文落库。长文分段翻译，任一段失败或输出被截断则整篇失败，不落半截译文。
- 非目标（明确不做）：不做中英逐段对照排版、不做翻译记忆 / 术语库 / 译文编辑器、不批量回填历史文章、不新增云端供应商或 API key、译文不进列表与搜索。

## Capabilities

### New Capabilities

- `article-translation`: 文章翻译领域能力——feed 自动翻译开关默认关闭、复用打标签排队规则的自动触发与健康门 / 暂停闸门、手动翻译与重译、译文独立存储只经详情下发、原文变更失效、中文跳过、分段原子性与失败重试、完成事件广播。

### Modified Capabilities

- `feed-settings-ui`: 订阅源详情编辑区的处理开关组新增「自动翻译」开关（默认关、字段名契约、受控即时保存、入口只在此处）。
- `article-preview-dialog`: 预览内默认显示译文、可切回原文、手动翻译入口在工具栏菜单。
- `reading-article-pane`: ⋯ 菜单新增「翻译本篇 / 重新翻译」手动操作，内容源切换新增「译文」并作为有译文时的默认源；处理详情浮层新增「翻译」行，状态图标四态聚合不变。
- `ai-capability-routing`: `topic_tagging` 的业务用途新增「文章翻译（`reader.article_translate`）」；能力路由页「主题提取」行的供血说明同步。

## Impact

- 后端：`feeds` 表新增 `auto_translate`（默认 false）；`articles` 新增 `translated_title` / `translated_content` / `translation_status` / `translation_error` / `translated_at`（不动 `title` / `content` / `description`）；新建 `translation_jobs` 表（镜像 `tag_jobs`，活跃作业部分唯一索引走版本迁移）。reader 域新增翻译服务与翻译队列 worker，入队点挂在现有打标签入队点旁；手动端点 `POST /api/articles/:article_id/translate` 镜像手动打标签端点；WS 新增 `translation_completed` / `translation_failed`。AI 调用走 `internal/platform/airouter` 的 `topic_tagging` 路由，不新增供应商。
- 前端：订阅源设置 toggle（`FeedDetailEditor.vue`，字段映射在 `stores/api.ts` 与 `types/feed.ts`）；`ArticleStatusMenu.vue` 的 ⋯ 菜单项与内容源「译文」、处理详情浮层「翻译」行；`useArticleContentView.ts` 默认源解析与文章切换重置；`api/normalizers/article.ts` 译文字段 camelCase 映射；`useAIRoutes.ts` 路由说明补「文章翻译」；图标子集重生成（`mdi:translate`）。
- 数据与迁移：纯新增列与表，默认值保证存量 feed 与文章行为不变；`doc-impact` 覆盖 flow（reading / ai-summary / content-enrichment / scheduler）、api、database 三类文档。
- 部署：部署后默认无行为变化；仅当用户对某个 feed 打开自动翻译（或在预览里手动翻译）才产生本地 AI 调用，无需额外手动操作。
