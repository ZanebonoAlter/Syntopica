# 主阅读页流程（Reading）

<!-- doc-impact-applies: backend-go/internal/reader/, backend-go/internal/admin/repository/, backend-go/internal/admin/handler/preferences_handler.go, front/app/features/articles/, front/app/features/feeds/, front/app/features/preferences/, front/app/features/search/, front/app/features/shell/, front/app/components/article/, front/app/components/feed/, front/app/features/settings/components/SettingsSectionFeeds.vue, front/app/features/settings/composables/useFeedSourceQuality.ts, front/app/pages/index.vue, front/app/pages/search.vue | section=业务约束与不变量 -->
> 大功能：应用启动 → 切分类 → 切 feed → 打开文章 → 记录阅读行为。
> 阅读行为是「偏好向量画像」的权重源（画像与订阅源发现见 [discovery.md](discovery.md)）。
> 跨端。互补：`architecture/frontend.md` §页面骨架、§数据映射规则。

## 需求说明

主阅读页是用户使用系统的核心场景，解决「打开应用 → 找到想看的文章 → 阅读并被系统理解」这条主链路：

- **启动即就绪**：应用挂载后并发拉分类 / feed / 文章，首屏不空。
- **导航切换**：切分类、切 feed，列表与正文即时更新；feed 可手动刷新（含进度轮询）。
- **阅读即记录**：打开、滚动、关闭、收藏等行为自动上报进 `reading_behaviors`，作为偏好向量画像的行为权重源（旧「偏好分数」已废弃，见 [discovery.md](discovery.md)）。
- **文章自动打标签**：refresh / Firecrawl / 内容补全完成后按规则入标签队列，用户也可手动重打标签。

## 链路设计

### 前端数据流

```mermaid
flowchart TD
  PAGE[page 挂载] --> SHELL[feature shell / view]
  SHELL --> API["app/api/*"]
  API --> BACK[backend API]
  BACK --> APISTORE["useApiStore 主数据源"]
  APISTORE --> FEEDS[useFeedsStore]
  APISTORE --> ARTICLES[useArticlesStore]
  FEEDS & ARTICLES --> RENDER[组件渲染]
```

### Store 职责

| Store | 角色 | 职责 |
| ------- | ------ | ------ |
| `useApiStore` | 主数据源 | 拉分类/feed/文章；执行 CRUD；OPML 导入导出；AI 总结接口；启动初始化 |
| `useFeedsStore` | 派生订阅视图 | feed 分组、分类视图、未读数 |
| `useArticlesStore` | 派生文章视图 | 筛选条件、当前文章、已读/收藏统计、排序过滤 |

> 偏好画像不再是阅读页 store，改为设置「兴趣画像」section + 发现页消费，见 [discovery.md](discovery.md)。

### 字段映射规则

- 后端响应保留 `snake_case`；前端内部统一 `camelCase`
- 前端 `id` 统一转 `string`
- 转换集中在 API 模块和 `useApiStore`，组件层不散落映射逻辑

### 应用启动

桌面打开 `/` 先到[首页脉络地图](home-pipeline.md)，不再直接显示三栏阅读；打开阅读层后才显示阅读壳。首页新手指引只在点击顶栏按钮后开始，不会自动播放。窄于 768px 时不画地图，直接打开单栏阅读。

```mermaid
sequenceDiagram
  participant App as app.vue
  participant Store as apiStore
  participant Home as 首页
  participant Shell as FeedLayoutShell
  App->>Store: initialize()
  par 并发拉取
    Store->>Store: fetchCategories()
    Store->>Store: fetchFeeds()
    Store->>Store: fetchArticles()
  end
  Store-->>Home: 数据就绪
  Home->>Shell: 打开阅读层（窄屏直接打开）
```

### 切分类 / 切 feed

```text
切分类: AppSidebar → FeedLayoutShell.handleCategoryClick()
        → apiStore.fetchFeeds(...) → apiStore.fetchArticles(...) → 列表/正文更新

切 feed:  AppSidebar → FeedLayoutShell.handleFeedClick()
          → apiStore.fetchArticles(feed_id) → apiStore.refreshFeed(feed_id)
          → 轮询 refresh_status → 刷新完成后再拉文章
```

上图的自动刷新链（前端按源 `refresh_interval` 定时刷源 + 刷完重取列表）**已退役**：首页改版后内嵌阅读层不再启动 `useGlobalAutoRefresh`，刷源只由后端 `auto_refresh` 调度器承担；列表要拿最新文章需手动点中栏刷新图标。首页内嵌层从已有源列表筛选文件夹；切换订阅源只读取文章，不自动抓取（`add-home-pipeline-status-page` 2026-12-05 用户拍板）。

### 打开文章（阅读行为上报）

```text
ArticleListPanel → ArticleContentView
  → apiStore.markAsRead()
  → useReadingTracker 记录 open/scroll/close/favorite
  → reading_behavior 接口批量上报（POST /api/reading-behavior/track-batch）
  → 后端聚合进 reading_behaviors 表（偏好向量画像的权重源，见 flow/discovery.md）
```

### 列表窄投影与导语来源（slim-article-list-payload）

- **列表窄投影**：`GET /api/articles` 只返回扫描-选择字段（`id`/`feed_id`/`category_id`/`title`/`link`/`image_url`/`pub_date`/`author`/`read`/`favorite`/`archived`/处理状态位/`created_at`/`tag_count`/`relevance_score`）与 `excerpt`（≤200 字符纯文本，`description` 抽取为空则回退 `content`），**不返回** `content`/`description`/`firecrawl_content`/`ai_content_summary` 等正文类大字段。
- **导语两段式不变**：`FeedLayoutShell.hydrateSelectedArticle` 仍是「先列表行首帧 → 再详情覆盖」；首帧导语优先级「详情 `description` →（详情未就绪）回退列表 `excerpt`」，详情返回后 `displayContent` 取值链与渲染结构不变——正文与完整导语的唯一来源仍是详情接口 `GET /api/articles/:article_id`。
- **自动刷新**：收敛为单调度器串行错峰（维护 `{feedId, intervalMinutes, nextDueAt}`，单个 `setTimeout` 排下一个到期项，同一分钟至多 1 个 feed 刷新）；刷新完成后只重取**当前筛选 + 当前页**（`per_page ≤ 100`），不再发 `per_page=10000` 的列表请求；`/api/feeds` 的 `per_page=10000` 保持不动（响应仅 14.6 KB）。

### 刷新查重限于本批链接（batch-feed-refresh-lookups）

- **查重读取**：`RefreshFeed` 先在整份文档内按 link 选最新日期变体，再按首现位置每 50 个非空 link 一批，由 `reader/repository.LookupFeedArticlesByLinks` 用一条 `feed_id = ? AND link IN ?` 投影查询取回 `id/feed_id/link/archived/title/description/content`；**不再** Pluck 全源历史 link，也**不再**逐篇 `First` 整行。归档行只回识别信息（三列内容在 SQL 里置空），抓取正文/译文/AI 摘要一律不带回。空批零查询。
- **读取量与历史脱钩**：查重 SELECT 次数 = ceil(本批唯一非空 link 数 / 50)，返回行数只与命中数有关（101 链接 80 命中：100 与 10000 历史均为 3 次 / 80 行，改前 81 次 / 180～10080 行）。
- **修订守卫**：`refreshExistingArticle` 仍按 PlainSummary 归一后的摘要 + 完整 RSS 正文判变化；UPDATE 条件带 id + 本源 + link + 未归档 + 原始 title/description/content（NULL 安全），影响 0 行即视为无动作——不失效翻译、不清标签、不校准 tag_count、不入队。入队只传 ID/FeedID/Link，各 worker 按原逻辑自行读取所需字段。
- **失败边界**：批查询出错即丢弃整批、刷新标错停止，不回退逐篇读取，不把读失败当成未命中插入；此前已提交的条目保留。

### 摘要纯文本化与第三方 HTML 渲染护栏（fix-reader-lede-blank-space）

部分源（智源社区等）的 RSS 条目把**整篇文章的 HTML** 塞进 `description`（该源 2148 篇里 1958 篇是 >2KB 的 HTML，均值 66 KB、最大 864 KB；全库 63303 行含真实标签标记、合计 381.0 MiB，按字符计 276 MB）。该 HTML 是公众号文章原样搬运，根节点带 `style="visibility: visible; opacity: 0;"` —— 若直接 `v-html` 渲染，内容**不可见却照样占位**（实测单篇导语段高 8046 px、正文从第 8787 px 才开始），用户看到的就是标题下方一大片空白；同一篇文章的可见文本还在导语段与正文段各渲染一遍。

```text
RSS item.description（可能是整篇 HTML）
  → 入库：reader/service/feed_service.go:buildArticleFromEntry
        description = htmltext.PlainSummary(raw, 300)  ← 去 script/style、剔隐藏子树、去标签、还原实体、折叠空白、截断
        content     = 源站原文（不动：正文源切换与 Firecrawl 兜底链路依赖它）
  → 详情 GET /api/articles/:id
  → 导语段：toPlainText(description, 300) → v-text（不再 v-html 直出第三方 HTML）
  → 原文源：sanitizeHtml(content) → 渲染（视觉隐藏剥声明 / 语义不展示移除子树）
```

隐藏处理分两类：**视觉隐藏声明**（`visibility:hidden`/`opacity:0`/`font-size:0`）在结构清洗里**剥离声明、保留内容**（内容有效只是被藏起来，剥声明后重新可见）；**语义不展示**（`display:none`/`hidden` 属性）**移除元素连同子树**（本就不展示，且常藏 SEO 关键词堆砌）。纯文本摘要侧取更严口径：任一隐藏声明包裹的子树整体不进入摘要（摘要不重复正文）。

> 事实澄清：用户报的「混着人类不可读的 aaaa」经全库核查**不是** SEO 关键词堆砌——剥标签、剥图片链接后搜 `aaaa` 全库 0 命中，真相是配图 CDN 文件名哈希（`.../hub-detail/3a8fed6844ebaaaae1a18986c50781fa1790748001235.webp`）里的十六进制连字。

### 预览内容源与译文默认显示（add-feed-auto-translate）

阅读页正文有三种可选来源，源集合与默认源收口在 `front/app/utils/articleContentSource.ts`（`getArticleContentSources` / `resolveArticleContentBySource`），用户改选与切文重置在 `front/app/features/articles/composables/useArticleContentView.ts`：

```text
available     = [全文抓取(firecrawl_content 非空), 原文(content 非空), 译文(translated_content 去空白后非空)]
defaultSource = 有有效译文 ? 'translation' : available[0]        # 译文优先，其次全文抓取 → 原文
用户改选      → 本篇内保持（userContentSourceOverride）
切换文章      → override 清空，按新文章详情重新解析默认源            # 防串文
WS translation_completed → 重取详情；无 override 时切到译文
PUT /api/articles/:id 响应不含译文字段 → 合并时缺键 / undefined 一律跳过
```

- 「译文」选项仅在该篇有有效译文时出现，出现即默认选中；无译文的文章源集合、默认源与引入翻译前完全一致（部署后存量文章仍默认显示原文）。
- 译文视图的标题用 `translated_title`（为空回落原标题），正文按 Markdown 渲染后过图片代理；原文源与全文抓取源的清洗链（`buildOriginalContentHtml` / `marked` + `proxyImagesInHtml`）不变。
- 翻译状态与手动入口不占正文上方：状态在工具栏「处理详情」浮层、「翻译本篇 / 重新翻译」在 ⋯ 菜单（见 §业务约束与不变量 7）；译文实时更新靠 WS `translation_completed` / `translation_failed`，用户已手动改选其它源时保持其选择。

### 源视角观测（源 → 文章 → 标签 → 板块的反向聚合，add-source-board-hit-rate）

```text
GET /api/feeds/board-hit-stats?window=7
  → 单次批量聚合全部源（不逐源 N+1）
  → 每源三分解：入板块 in_board / 有标签未入板块 tagged_no_board
     / 未打标两分（排队中 untagged_pending · 已处理完 untagged_settled）
  → + 板块分布 boards[]（该源命中板块及去重篇数）
```

把正向链路（源 → 文章 → 标签 → 板块）反查为只读观测：命中 = 文章至少 1 个标签经 `topic_tag_board_labels` 挂到 `label_type='board' AND status='active'` 的版块；窗口白名单 {7,30,90} 天。口径三条硬约束（按文章去重 / 含已归档 / 限窗口）唯一实现在 `internal/tagmanagement/service/sourcestats/`，端点契约见 [feeds.md](../api/feeds.md)。入口在设置 → 订阅源（列表「入板块率」pill + 详情「来源质量」三分解块，只读展示，处置仍走既有订阅源编辑控件）。

### Feed 图标获取与渲染（本地化）

```text
RefreshFeed（icon_source ∈ {auto, fallback} 才重算；custom 不碰）
  → auto + icon 已是 /icons/ 路径：先校验磁盘文件仍在（heal-missing-feed-icons）
    文件在 → 整个管线跳过（冻结，好图标不被远程临时故障覆盖）
    文件丢失（目录被清/Dump 恢复 DB 未带图标）→ 视为未本地化，重跑管线自愈
  → 候选管线：RSS <image> → 站点首页 HTML <link rel="icon">（仅 image 缺失时请求）
    → {host}/favicon.ico 猜测
  → 逐候选后端下载验证（10s 超时 / 256KB 上限 / 图片 Content-Type 校验，失败顺延）
  → 首个成功：落盘 data/icons/feeds/<feed_id>.<ext>（临时文件 + rename 原子写），
    DB icon = /icons/feeds/<feed_id>.<ext>、icon_source = auto；全失败：mdi:rss + fallback
  → icon 下载失败不影响 RefreshStatus（仍 success）

前端 FeedIcon.vue 三类值：iconify id → <Icon>（本地子集，零联网）；
  http(s) 远程 URL（存量）→ <img> 经 /api/image-proxy 代理加载（add-image-proxy，防盗链；后端自有地址仍直连）；
  / 开头同源路径 → getApiOrigin() 拼后端源渲染 <img>（直连不进代理，避免自指拒绝）；
  <img> onerror 降级 mdi:rss（降级分支只接受合法 iconify 名，图片路径/URL 不得当图标名传给 <Icon>——
  非法名会渲染成空 <svg>，即空白）
```

UI 图标（mdi:*）同为本地化机制：启动时 `app/plugins/iconify-local.ts` 将 `app/assets/iconify-subset.json`（源码扫描生成的子集，162 个图标）注册进 `@iconify/vue`，运行时不请求 api.iconify.design；新增图标需 `pnpm generate:icons` 重新生成并提交产物。

### 外链图片代理加载（add-image-proxy）

列表封面、预览/阅读页头图、正文 `<img>`、侦探墙贴图、feed 外链 favicon **一律经 `GET /api/image-proxy?url=...` 同源加载，不直连图床**：图床普遍有 Referer 防盗链（2026-09-22 实测 `cdnfile.sspai.com` 空 Referer → 403 `x-exception-info: deny by referer access rule`，直连必图裂）。

```text
前端渲染点（ArticleCardView 封面 / ArticleContentPreviewPanel 头图 / 正文 displayContent / markdown.ts 整理稿 /
  侦探墙 CardGroup 贴图 / FeedIcon 外链 favicon）
  → proxiedImageUrl() / proxyImagesInHtml()（front/app/utils/imageProxy.ts）渲染时改写
    http(s) 外链 → /api/image-proxy?url=<enc>；相对路径、data:、blob:、已代理地址、同源绝对地址不改写
  → 后端 internal/platform/imageproxy：校验（仅 http/拒自指防循环）→ 查 data/image-cache/（HIT 直接返回）
  → 注入 Referer（默认图片自身 origin，per-host 可覆盖）+ 浏览器 UA → 上游；15s 超时（504）/失败 502
  → 200 + image/*：tee 落缓存（sha256 命名）→ 超 IMAGE_CACHE_MAX_MB（默认 256MB）按 mtime LRU 淘汰到 90% 水位
  → 上游非 200：状态码透传零缓存；前端按既有降级渲染（封面 @error → FeedIcon，侦探墙留空纹理）
```

**数据库仍存原始外链**（改写只发生在渲染层）——回滚零数据迁移；缓存整目录 `data/image-cache/` 删除即热清。配置见 [configuration.md](../configuration.md)，接口见 [api/system.md](../api/system.md)。

### 站内搜索（add-article-search）

`GET /api/search` 聚合端点 + `/search` 独立页（侧边栏「发现订阅源」下方入口）：关键词、语义、LLM 扩展三路召回 + RRF 融合，解决「找回那篇文章」（中文关键词）与「发现相关文章」（概念词）两个场景。

```text
查询串 q
  → 预处理四层管线（服务端 Go，internal/reader/search）
     L0 空白拆分（含全角，多词 AND）→ L1 标签词典正向最大匹配切词（3~8 字 topic_tags.label 内存缓存，逐词 AND LIKE）
     → L2 整串子串 LIKE → L3 trigram 模糊（similarity() ≥ 阈值，默认 0.10，ai_settings.search_trigram_threshold 可配，非法回退默认+warn）
     LIKE 通配符（% _ \）转义；>200 字符截断+warn；空/纯空白 400 拒绝
  → 三路并行召回：
     ① 关键词路（纯 SQL，pg_trgm GIN 索引加速，覆盖含归档 100% 文章，永远在线）
     ② 语义路（query embedding → identity 型 topic_tag_embeddings cosine 双约束：≥ search_semantic_min_cosine（默认 0.55）∧ top search_semantic_top_n（默认 8）
        → halfvec HNSW 部分索引取 top-128 近似候选 + 原始 float32 精确复算 → article_topic_tags 召回，文章分取 max cosine；3s 超时或 embedding 不可用即静默跳过，响应 semantic.skipped=true）
     ③ LLM 扩展路（expand=on 时：LLM 产 5~8 扩词 → 补跑 L1/L2，type=expand 区隔；10min TTL 缓存；失败主结果不受影响）
  → RRF 融合（k=60）+ 命中层级加权（整串 1.0/词典多词 0.85/单词 0.6/trigram 原始分 × 字段权重 title 1.0/description 0.7）
  → 排序（sort_by，默认 date）：按 Asia/Shanghai 日历日倒序分组 → 同日内 RRF/关键词/语义分 → 精确发布时间 → 文章 ID（全序确定）；relevance 保持纯 RRF 顺序，两模式同结果集
  → 分页返回：结果项 = 列表窄投影（同约束 9，无正文大字段）+ archived 标记 + hit_reasons（keyword|semantic|expand 各带命中文本与分数）+ semantic 块 + expand 块
```

**归档口径与列表端点互不影响**：搜索默认含归档（归档行文本全保留，是找回老文章的主力数据面），`archived=active-only` 才过滤；列表端点 `GET /api/articles?search=` 的中文匹配已从 tsvector（simple 分词器对中文失效，实测漏 97%）切换为同一套 trgm/子串管线，但其归档默认排除契约不变。旧 `search_vector` 列/触发器随迁移 20261013_0002 DROP（列数据可由 title/description 重算，可再生）。

## 业务约束与不变量

> 本节同时是 constraint-injection extension 的注入数据源——改 `internal/reader/` 或 `internal/admin/`（偏好/行为） 代码前会被自动注入 system prompt，必读。

1. **前端 `id` 一律字符串化、字段一律 camelCase，转换只在 API 模块/useApiStore，组件层不得散落映射**：后端 `snake_case` + 数值 id 到前端必须转 `string`，转换只发生在 API 模块 / `useApiStore`，组件层不得散落映射。违反会触发比较/路由参数类型错配。
2. **旧偏好分数体系已废弃删除，reading_behaviors 采集链路必须保留不动、只作偏好向量画像的行为权重源**：旧 `user_preferences` 表 + `preference_score` + `preference_update` 调度器已整体废弃删除（preference-vector-feed-discovery）；`reading_behaviors` 采集链路本身**保留不动**，改为作为偏好**向量画像**的行为权重源（按 SemanticBoard 聚合的 embedding），画像/调度/约束见 [discovery.md](discovery.md) §业务约束与不变量。
3. **Article 打标签时机必须与 feed 开关耦合：无 Firecrawl 入库即打，开启则经 tag_jobs 异步、含摘要先等正文**：
   - 普通 refresh 新文章：入库后立即打标签（feed 未开启 Firecrawl 时）。
   - feed 开启 Firecrawl：refresh 阶段**先不打标签**；Firecrawl 抓完写入 `tag_jobs` 队列，由 `TagQueue` worker 异步打标签；同时开启 `article_summary_enabled` 时，等 ContentCompletion 生成 `ai_content_summary` 后再 enqueue `tag_jobs`（打标签依赖整理后的正文）。
   - 手动打标签 `POST /api/articles/:article_id/tags`：只 enqueue 返回 `job_id`，`TagQueue` 完成后经 WebSocket 广播 `tag_completed`；mono 路径 LLM 提示词按优先级排序返回，后端写 `article_topic_tags` 前截断到文章级上限（6）作兜底。
   - **按 `content_form` 分流（aggregate-article-tagging）**：`tagArticle` 编排层读 `articles.content_form`——`aggregate`（聚合型文章，由摘要链路形态标记产生，见 [content-enrichment.md](content-enrichment.md) 约束 #10）走切片 map-reduce 路径：纯代码按 `## ` 栏目切片（跳导读、短栏目向后合并、超长按 `###` 细分、上限 8 片，无 `##` 结构回落 mono）→ 每片 1 次融合 prompt LLM 调用（event/person/keyword 三分类合一，每片上限 4 标签，单片失败重试 3 次后跳过不阻断）→ 跨片 `Slugify` 去重（保留首栏目出现者）→ 文章级上限 15、score 按片位置分层（首片 0.9/中间 0.7/尾片 0.5）；`mono` 与空值走原双分支提取路径，输入为预算 4000 runes 的分段采样（文集型按标题均匀采样/叙事型头中尾，计量前剥 markdown 噪声，见 [semantic-board.md](semantic-board.md) 约束 #18）、文章级上限 6、score 一律 0.7。两条路径共用同一入库链（`findOrCreateTag` → aux labels → `createArticleTopicTagLink` → event 标签 enqueue embedding）。
   - **提取容错（aggregate-tagging-resilience）**：JSON 解析入口（`parseRawTagObjects`，经 `jsonutil.SanitizeLLMJSON`）对尾逗号做无损修复；单标签校验失败降级不连坐——event/person 的 aux labels 校验失败时丢 aux 保标签（记 warning），融合路径 keyword 缺 description 跳过该标签（记 warning），mono 双分支同步降级；JSON 整体解析失败仍重试 3 次。聚合路径全部片处理完后标签数为 0（全片失败或全部空产出）时回落 mono 双分支提取，聚合文章不以 0 标签结束。**【2026-11-12 变更】回落链路不再含 heuristic 兜底**（retire-heuristic-tag-fallback：规则词兜底打标整体退役）——mono 提取失败即判失败，文章不写任何标签，打标任务标 failed 并进队列退避重试。
   - `TagQueue.Start()` 首次启动失败不阻塞应用，后台按 30 秒间隔重试最多 10 次。
   - **自动翻译入队点与打标签入队点并排（add-feed-auto-translate）**：`feed.auto_translate=true` 时，翻译作业与打标签在同一批内容就绪节点入队——普通入库（`article_created`）、全文抓取成功（`firecrawl_completed`）、抓取终态失败降级（`firecrawl_failed_fallback`）、手动抓全文完成（`manual_firecrawl_completed`）、刷新判变（`content_changed`）。闸门只有 `feed.auto_translate`（与 `tagging_enabled` 互不联动），`summary_completed` **不入队**（翻译输入是全文而非整理稿），手动端点不判开关（见 [content-enrichment.md](content-enrichment.md) §业务约束与不变量 17）；入队失败只 `Warnf`、MUST NOT 影响入库与打标结果。
4. **Feed 图标必须按 auto/custom/fallback 状态机管理并本地落盘 data/icons/feeds/，不用文章封面、下载失败不影响 refresh**：`icon_source` ∈ `auto`（系统抓取，可刷新覆盖）/ `custom`（用户设定，RefreshFeed 不碰）/ `fallback`（占位，可刷新重算）。重算走候选管线（RSS image → 首页 HTML link → favicon.ico 猜测），**后端下载落盘 `data/icons/feeds/`、DB 存 `/icons/...` 同源路径**；不用文章封面图当 feed icon；icon 下载失败不影响 refresh 成功状态。删除 feed 时清理其 icon 文件（失败不阻断）。favicon 探测以 RSS channel link（站点首页）为基准，不用 feed URL（聚合器域名）或 Google s2 等第三方服务。**DB 的 `/icons/...` 路径不等于文件一定在**：auto + 本地路径的冻结判据 MUST 含磁盘文件存在性校验（`IconStore.LocalIconExists`，仅 `fs.ErrNotExist` 算缺失），文件丢失时 MUST 重跑管线自愈——否则仅恢复 DB（dump/换机）会留下永久 404。前端 `<img>` onerror 降级 MUST 渲染合法 iconify 占位符（图片路径/URL 不得当图标名传给 `<Icon>`，非法名渲染成空白）。
5. **mdi:* 图标必须全部来自构建产物本地子集 iconify-subset.json，运行时零联网，新增图标须重新生成子集**：`mdi:*` 图标全部来自构建产物 `app/assets/iconify-subset.json`（`pnpm generate:icons` 生成并纳 git），运行时不访问 iconify API；源码新增图标名必须是子集的超集（一致性单测强制）。
6. **文章超限必须归档降级而非物理删除，favorite 永不归档，归档行永久保留（article-archive-instead-of-delete）**：`CleanupOldArticles` 对超出 `max_articles` 的最旧非 favorite 文章执行**归档降级**（`archived=true`），不物理删除——行与全部文本字段永久保留（日报线索按 ID 反查依赖此语义）；归档清除的衍生数据仅限 `reading_behaviors` 删除与 `search_vector` 置 NULL，**MUST NOT 删除 `article_topic_tags` 标签边**（offline-catchup 起归档降为纯生命周期标志，删边与孤儿清理职责整体移交时间窗 GC）。不变量：
   - 活跃窗口计数与归档候选集**仅统计 `archived=false`**（归档行不得侵蚀窗口，否则每次刷新会误归档新文章）；
   - **标签边保留窗从边创建时刻（打标落库时刻）起算**：迟到打标任务为已归档文章挂的边与普通边同窗保留，到期由 `aux_label_cleanup` 维护任务按 `tag_edge_retention_days`（默认 7 天）统一回收——不因归档即时消失、也不按归档位过滤；聚合消费方（日报候选、cotag 窗口、升级建议）继续按各自时间窗界定范围，不筛 `archived`（窗口口径见 `flow/scheduler.md`，日报补档消费见 `flow/daily-report.md`）。**回收范围仅限已归档文章的边（review M5-B）：未归档文章的边不回收，归档后才进入窗口倒计时**——活跃文章在分析面上，其标签是活数据，被阅读页标签角标/过滤直接消费。
   - RSS 去重（title dedupe）**含归档文章**（防老条目重复入库）；
   - reader 列表/全局统计/feed 统计默认过滤 `archived=false`，`GET /api/articles?archived=true` 显式查归档集；按文章 ID 的详情查询豁免过滤。
   - **删订阅源 / 删分类会连带物理删除文章行**（存量 FK `fk_feeds_articles`（`articles.feed_id`）、`fk_categories_feeds`（`feeds.category_id`）均为 ON DELETE CASCADE，实测存在；但这两条 FK 只在历史库存在，代码里一律**显式删除**、不依赖级联与否）：删除路径 MUST 在同一事务内同步维护「按 ID 引用文章」的 jsonb 数组（`daily_report_threads.related_article_ids`，维护器 `internal/platform/articlerefs`，契约与迁移见 `flow/daily-report.md` 约束 21）——否则日报线索会指向已不存在的文章，前端降级显示「文章 #id」，线索追溯不到来源。
   - **删分类的破坏性语义必须对用户可见**：删分类 = 连带删其下全部订阅源及其文章（不可撤销），前端确认文案 MUST 与之一致（`FeedLayoutShell.vue`，2026-09-17 用户决策：只改文案、保持删除语义）。
   - **删源 / 删分类必须同事务清理 NO ACTION 引用行，删除不得因残留引用失败（fix-feed-delete-and-sequence-drift，2026-09-28）**：`DeleteFeedCascade` MUST 在删文章前清 `reading_behaviors`（按 `feed_id`）与 `user_preferences`（按 `feed_id`）；`DeleteCategoryCascade` MUST 在删文章前清 `reading_behaviors`（按分类下 feed id 集合）与 `user_preferences`（`feed_id ∈ 分类下订阅源` 或 `category_id = 分类`，覆盖纯分类级偏好行）。引用表不存在（窄部署 / 已执行 DROP 迁移的环境）时跳过该步不报错；任一步失败整体回滚。**此前「有 `reading_behaviors` / `user_preferences` 子行时该删除仍会因 NO ACTION 外键失败」的既有行为已废止**（2026-09-28 用户报障：24 个订阅源中 18 个因 `fk_user_preferences_feed` 删不掉，前端报错但库中记录原样）。
   - `max_articles=0` 或 `9999` 仍为无限制；favorite 永不归档。
7. **阅读页右侧文章主体必须保持 reader 阅读列版式：列宽 ≤760px 居中、去卡片化、处理状态/手动操作不得占据正文上方（redesign-reading-pane）**：
   - 版式契约：正文/元信息/标签/导语/AI 整理稿同列对齐（`.reading-col`，max-width 840px，面板窄于 840 取可用宽），标题与图片/表格走 breakout 略宽于列，分区靠留白+细分隔线，不得回退到边框+投影卡片堆叠；标题衬线字体栈、红色 kicker/短粗线为编辑签名元素。
   - **CSS 作用域红线**：`ArticleContent.css` 的全局 `.markdown-body` 元素排版是 tags 域三面板（QAPanel/CausalAnalysisReport/BoardEnrichmentPanel）的共享宿主，基础排版不得改动；阅读页编辑版式覆写（引用块轻左边线、宋体 h2/h3、表格/图片 breakout 负边距）一律限定 `.preview-mode` / `.markdown-article` / `.markdown-summary` 作用域。共享纯增量例外：基础段的 `.markdown-body .mermaid-block` 系列规则（mermaid 图轻容器：上下 hairline + 小字图题，去卡片化合规）为三面板与阅读页共用，不属「阅读页覆写」。
   - 处理链状态只以工具栏单图标四态呈现（语义同 reading-list-panel）；「处理详情」浮层最多四行（全文抓取 / AI 总结 / 标签 + 翻译行），「更多操作」⋯ 菜单基础四项（手动抓取 / 生成总结 / 手动打标 / 翻译本篇——有有效译文时文案为「重新翻译」）＋疑似 AI 判定组两项（人工标记项按判定状态互斥二选一：判定状态为「疑似 AI 生成」时只出现「取消疑似 AI 标记」，未判定 / 已确认非 AI 时只出现「标记为疑似 AI 生成」；模型判定入口文案固定为「判定是否AI生成」，点它入队异步判定作业、不直接改本地判定字段）；其中手动抓取 / 生成总结按 feed 能力开关显隐，手动打标看全局 AI 能力是否开启，**翻译项常显**（不按 feed 开关显隐，进行中置禁用+加载态，失败在菜单内行内提示）；内容源切换只在有多个源时出现，选项为原文 / 全文抓取 / 译文三项（「译文」仅在有有效译文时出现，出现即默认选中）；**翻译行按需出现**（`translation_status != incomplete` 或有有效译文，或 feed 开了自动翻译）且**不参与四态聚合**——列表行字段集不因翻译变化；description 导语只在实质内容（normalize 后 ≥4 字符且与正文不重复）时渲染。
8. **源/版块命中统计端点必须只读，口径三条硬约束唯一实现在 sourcestats 包，不得复制口径或“顺手”加 archived 过滤**（add-source-board-hit-rate）：`GET /api/feeds/board-hit-stats` 与 `GET /api/semantic-boards/:id/source-breakdown` 只读（不写库、不触发打标或匹配）；口径唯一实现 `internal/tagmanagement/service/sourcestats/`，三条硬约束——按文章去重（`COUNT(DISTINCT id)` + `EXISTS`，不 JOIN 造成行倍增）、含已归档（窗口查询不得过滤 `archived`，高频源命中几乎全在归档区）、限窗口（白名单 {7,30,90}，缺省 7，非法 400 不回退默认）；每源恒等式 `articles == in_board + tagged_no_board + untagged_pending + untagged_settled`。权威口径见 `openspec/specs/tag-matching/spec.md`，要改口径先改 spec。
9. **`GET /api/articles` 列表 MUST NOT 携带正文类大字段（content/description/firecrawl_content/ai_content_summary/translated_content），导语只给 ≤200 字符纯文本 excerpt；正文、译文正文与完整导语唯一来源是详情接口**（slim-article-list-payload，译文见 add-feed-auto-translate）：列表窄投影只下发扫描-选择字段 + `excerpt`（由 `description` 去 HTML 标签、还原实体、折叠空白生成，抽取为空回退 `content`；源无字母/数字时为空串 `""`，字段恒存在；与正文重复（归一化后相同，或导语 ≥40 字符且被正文包含）也为空串——判据是阅读页去重 guard 的子集，避免首帧导语闪现；导语来自正文兜底（`description` 无实质文本）且无 Firecrawl 正文时同样为空串——展示正文即 `content`，导语必然重复），正文 `displayContent` 仍走详情接口 `GET /api/articles/:article_id`（契约不变，返回全部正文类字段）。阅读页导语按「详情 `description` →（未就绪）列表 `excerpt`」回退；`per_page` 缺省 20、`≤0` 视作 20、`>100` 按 100 返回并记 WARN 日志（含请求值与路径，不静默截断）；自动刷新单调度器串行 + 刷新后只重取当前筛选当前页是配套要求，列表行字段集（title/author/时间/已读/收藏/状态图标/文章级疑似 AI 标记 `ai_detection_status`）不变为回归红线。`ai_detection_status` 是 add-ai-generated-article-detection 显式纳入的非正文类小字段：只给判定状态枚举（`unknown` / `suspect` / `not_ai`），未判定也带该键（值 `unknown`）；置信分/来源/判定时间与判定样本一律不在列表下发，正文大字段禁令与 excerpt 回退链不受影响（判定入队节点与 feed 开关见 [content-enrichment.md](content-enrichment.md) §业务约束与不变量 16，字段契约见 `api/articles.md`）。译文正文 `translated_content` 同属正文类大字段：只经详情接口 `GET /api/articles/:article_id` 下发（`ToDictWithTranslation`），`PUT /api/articles/:article_id` 响应、版块文章列表与列表端点 MUST NOT 携带译文字段，列表行字段集 MUST NOT 因翻译变化（add-feed-auto-translate）。
10. **站内搜索默认覆盖含归档在内的全部文章，`archived=active-only` 才仅活跃，与列表端点的归档默认排除互不影响**（add-article-search）：`GET /api/search` 默认含归档行（归档行 title/description 全保留，是找回老文章的主力数据面），结果项带 `archived` 标记供前端角标；列表端点 `GET /api/articles?search=` 的归档默认排除契约不变。搜索结果项沿用约束 9 的列表窄投影（不带正文大字段，excerpt ≤200）。
11. **搜索关键词路径（纯 SQL + pg_trgm 索引）必须永远在线，语义路与 LLM 扩展路失败只能静默降级，不得让搜索整体报错**（add-article-search）：语义路 embedding 不可用/3s 超时 → 响应 `semantic.skipped=true`，前端降级提示条不弹窗；LLM 扩展失败 → 主结果正常返回，扩展区缺失提示一次；两者均不影响 HTTP 200。空/纯空白查询串 400 拒绝；LIKE 通配符转义、超长截断 200 字符。
12. **搜索 MUST 只读消费 topic_tag_embeddings 与 article_topic_tags，零写入、不触发任何打标或向量任务**（add-article-search）：语义路对 identity 型标签向量做 cosine 近邻（双约束：分数 ≥ search_semantic_min_cosine ∧ 排序 top search_semantic_top_n），经边表召回文章取 max cosine；标签召回走 halfvec HNSW 部分索引取 ANN 候选 + 原始 float32 精确复算（optimize-search-semantic-index，迁移 20261023_0001），不写库、不入队、不影响标签生命周期（与 topic-graph 域红线 1/4 兼容：搜索不足以为话题并状态变更触发器）。
13. **站内搜索默认按时间优先排序：按 Asia/Shanghai（UTC+8）日历日倒序分组，同一天内按融合相关度；`relevance` 模式显式恢复纯 RRF 顺序**（add-search-sort-modes）：日期用 `pub_date`（空回退 `created_at`），日界固定 UTC+8（不用 UTC，避免 00:00~08:00 的新闻被算到前一天）；两种排序返回同一结果集与 `total`，只改顺序；`sort_by` 缺省/非法静默回退 `date`，响应 `sortBy` 回显生效值；分页排序键全序确定（日 → RRF → 关键词分 → 语义分 → 精确时间 → 文章 ID）。
14. **文章预览弹窗内的全屏层必须盖过宿主浮层，否则「点了全屏像没反应」**：`ArticleContentView` 的全屏层（Teleport 到 `body`，`.fullscreen-article`）SHALL NOT 硬编码低于宿主遮罩的 z-index——2026-10-28 前硬编码 `z-[100]`，而弹窗宿主 `ArticlePreviewModal` 的 `AppDialog` 遮罩为 `9100`（与 `MarginNotesRail` 同源约定），全屏层被整屏遮罩盖住（实测 `elementFromPoint` 命中的仍是 `.preview-body`），用户点「全屏」看不到任何变化、也点不到「退出全屏」。层级 SHALL 由宿主经 `fullscreenZIndex` prop 传入（弹窗宿主传 `9200`；阅读页原地全屏保持缺省 `100` 不变）；取值 SHALL 低于全局 toast（`9999`），保证全屏中的失败提示可见。
15. **文章摘要 MUST 是 ≤300 字符纯文本，第三方 HTML MUST NOT 直接进 DOM，不可见内容 MUST NOT 形成空白占位**（fix-reader-lede-blank-space）：RSS 条目的 `description` 可能是整篇 HTML（智源社区均值 66 KB、最大 864 KB），入库时 MUST 经 `htmltext.PlainSummary(raw, 300)` 纯文本化（去 script/style、剔隐藏子树、去标签、还原实体、折叠空白、截断）；`articles.content` 作为正文源 MUST 保持源站原文不动（正文源切换与 Firecrawl 兜底链路依赖它）。导语段 MUST 以去标签纯文本渲染（`v-text`），MUST NOT `v-html` 直出 `description`；原文源渲染前 MUST 经保守清洗——**视觉隐藏声明**（`visibility:hidden`/`opacity:0`/`font-size:0`）剥离声明使内容重新可见、**语义不展示**（`display:none`/`hidden` 属性）连同子树移除、脚本/样式/`on*` 事件属性一律去除。清洗 MUST 在渲染路径生效（MUST NOT 依赖存量数据是否已回填）。摘要清洗口径与列表 `excerpt` 同源同实现（`internal/platform/htmltext`），仅长度上限不同（excerpt ≤200 / 摘要 ≤300）。

16. **刷新查重 MUST 只按本源本批去重链接分批查询，MUST NOT 预取全源历史链接或逐篇读取整行；批量预读失败 MUST 按刷新失败处理，MUST NOT 当作未命中插入**（batch-feed-refresh-lookups，2026-12-15）
17. **新建订阅源必须在创建时回填探测到的标题/描述并立即异步首刷，不得依赖定时刷新兜底**（fix-feed-create-untitled-empty-category）：`POST /api/feeds` 验证阶段 `ParseFeedBody` 的结果 MUST 回填到新源（请求显式传 `title` / `description` 的以请求为准；探测到的标题 MUST 按 `feeds.title` 列宽 200 字符 rune 安全截断，超长不得让建源 500）；落库成功后 MUST 同步置 `refresh_status=refreshing` 并走 `refreshFeedWorker` 异步首刷（与手动刷新同一执行体；`409` 与验证失败路径 MUST NOT 触发；首刷失败只写 `refresh_status` / `refresh_error`，MUST NOT 回滚建源）。图标不在创建时回填，仍由首刷走约束 4 的状态机。**建源校验与订阅源预览 MUST 共用同一出站策略层**（URL scheme、IP 策略、响应上限、超时、重定向逐跳），因此不可能出现「预览成功、添加失败」；预览 MUST NOT 使用绕过 IP 策略的通道。失败 MUST 分类为五类并给脱敏可行动文案：目标不可达 / 需要代理但未配置 / 代理不可达（已回退直连仍失败）/ 不是合法订阅源 / 内网地址未经授权，错误体 MUST NOT 含解析到的 IP、内网 URL 原文或凭据。**本约束只管「创建那一刻」**：`RefreshFeed` 一直无条件用源标题覆盖 `feed.Title`（自定义标题不持久），属既有行为，需要改另开 change。设置页订阅源列表 MUST 让「刷新中…」状态收敛（有界轮询重取，上限 60s），MUST NOT 让新条目永久停在「刷新中…」。

18. **阅读层顶栏那行工具栏 MUST 整行删除，四个动作各有去处且行为不变**（rework-reading-ia-and-home-chrome，2026-12-12 用户实机验收后改道）：折叠左栏 → **左栏自己顶部**（保留 `aria-expanded`，折到 48px 窄条仍能展开）；全部标记已读 → **列表面板标题行**（与刷新图标、范围指示、条数并列，拦截 MUST 保留可访问原因 `aria-disabled` + `aria-describedby`，MUST NOT 退化成原生 `disabled`——那样键盘用户与读屏拿不到原因）；切换深浅主题与返回地图 → **首页顶栏控制条右端**（主题沿用 `ThemeToggle`，`aria-label` 随当前主题变化，MUST NOT 固定成一句静态文案；返回地图仅在阅读层打开时显示）。窄屏的抽屉入口 MUST 保留。新位置的按钮 MUST 有可见焦点环（`:focus-visible`），MUST NOT 只靠气泡提示焦点。
19. **左栏第一分区 MUST 是「我的关注」（收藏入口 + 关注标签），收藏 MUST 复用既有 `favorite=true` 过滤，不得引入第三套收藏状态**（rework-reading-ia-and-home-chrome）：顶部「全部｜收藏」分段移除后，其「回到全部」的职能 MUST 由左栏顶行返回键承接——收藏态要退得出；「未分类」入口 MUST 保留并挪进「分类」区，embedded × 非 embedded、`activeFolder` × 非 `activeFolder` 四种组合下都存在（MUST NOT 只留一份给某一种模式）；收藏图标 MUST 与关注标签图标区分（收藏 `mdi:star`，关注标签保留 `mdi:tag` / `mdi:tag-multiple` 的抽象与具体之分）。
20. **列表面板标题行 MUST 常驻显示当前范围与条数，空态 MUST NOT 填 0**（rework-reading-ia-and-home-chrome）：范围优先级 MUST 为 版块 > 关注标签 > 收藏 > 分类 / 源 > 全部（与左栏层级一致），条数 MUST 复用既有分页总数、MUST NOT 为这条指示另开请求；首屏加载 / 空范围 / 请求失败时 MUST NOT 显示「· 0 篇」——范围短语保留，数字不显示（空态不填 0 是本域既有约束）。
## 代码入口

- **首页三栏阅读层**：`front/app/pages/index.vue` 打开 `front/app/features/home/components/HomeReadingLayer.vue`，复用 `features/shell/components/FeedLayoutShell.vue` 的 `embedded` 模式。点信源港站体先看完整卡，从「阅读全部文章」或「最近文章」进入；顶栏「文章」直接进入。地址仍是 `/`，不建 `/articles` 页面；`/?article=<id>` 仍可定位到文章。

- **订阅源抓取的策略层与通道层（unify-outbound-egress-policy）**：`backend-go/internal/platform/safefetch/`（策略层：scheme/解析后 IP 策略/2MiB/10s/重定向逐跳；通道由 `Options.Channel` 注入，零值=直连；直连拨 hostname 走标准库双栈竞速并在每次连接前校验 IP）、`backend-go/internal/platform/httpclient/failover.go`（代理熔断与回退直连）、`backend-go/internal/reader/service/feed_fetch_error.go`（五类失败分类与脱敏文案）、`feed_create_service.go`（建源校验接线）、`feed_service.go`（`FetchFeedPreview` 收敛到策略层）。

- **订阅源创建与首刷（fix-feed-create-untitled-empty-category）**：`backend-go/internal/reader/service/feed_create_service.go`（`VerifySubscriptionURLWithOptions` 返回 `*ParsedFeed`、`CreateFeedWithVerification` 回填并截断 title/description）、`backend-go/internal/reader/handler/feed_handler.go`（`CreateFeed` 落库后 `markFeedRefreshing` + `go refreshFeedWorker`；`refreshFeedWorker` 是手动刷新 / 创建首刷 / OPML 导入共用的唯一后台执行体）；设置页左栏按全量分类建组：`front/app/composables/useGlobalSettings.ts`（`feedsByCategory`）+ `front/app/features/settings/components/FeedMasterList.vue`（空分类分组头 + 占位行）；设置页「刷新中」收敛轮询在 `front/app/features/settings/components/SettingsSectionFeeds.vue`。
- **后端 reader 域**：`backend-go/internal/reader/handler/`（article/feed/content-completion/firecrawl handler）、`backend-go/internal/reader/service/`（feed_service、content_completion_service、icon_store——feed 图标下载落盘）、`backend-go/internal/reader/repository/`、`backend-go/internal/reader/routes.go`；favicon 两级探测在 `rss_parser.go`（`ProbeFaviconCandidates`）。
- **后端站内搜索（reader 域，add-article-search）**：`backend-go/internal/reader/search/`（handler：`GET /api/search`；service：四层预处理管线/三路召回编排/RRF 融合/排序投影；repository：trgm 关键词 SQL + 语义 cosine SQL + 标签词典内存缓存）；路由注册 `internal/reader/routes.go`；列表端点中文匹配同一管线（`article_handler.go`）；迁移 `20261013_0001`（pg_trgm 扩展 + title/description GIN trgm 索引）、`20261013_0002`（DROP search_vector 列）与 `20261023_0001`（identity 行 halfvec HNSW 部分索引，语义标签召回 ANN 候选）。
- **后端阅读行为（admin 域）**：`backend-go/internal/admin/handler/preferences_handler.go`（仅留 reading-behavior handler）、`backend-go/internal/admin/routes.go`（`/reading-behavior/*`）；旧 `preferences_service.go` / `job_preference_update.go` / `/user-preferences/*` 已删除。
- **后端偏好画像 / 订阅源发现（admin 域）**：`backend-go/internal/admin/service/{preference_profile_service,recommendation_service,catalog_sync_service,catalog_extras,rsshub_config}.go`、`backend-go/internal/admin/handler/{preference_profile_handler,discovery_handler}.go`、`backend-go/internal/admin/scheduler/{job_preference_profile_update,job_rsshub_catalog_sync}.go`，详见 [discovery.md](discovery.md)。
- **打标签（tagmanagement 域）**：`backend-go/internal/tagmanagement/`（`TagQueue`、article_tagger）。
- **文章翻译（reader 域，add-feed-auto-translate）**：`backend-go/internal/reader/service/article_translation_service.go`（`ArticleTranslationService.Translate`：分段 ≤3000 runes、围栏代码块不拆、跳中文/无正文、截断/空输出/原样回显/字面量被改即整篇失败）、`article_translation_enqueue.go`（`EnqueueAutoTranslationJob` 唯一入队入口 + 开关闸门 + 已有译文跳过 + 手动端点 `RequestArticleTranslation`）、`translation_queue.go`（单并发 worker：1s 轮询、租约 10min、批量 1、退避 1/2/4…帽 30min、打标有活让路）、`backend-go/internal/reader/repository/translation_job_queue.go`（claim 单事务三步 + 租约 fencing、`DeletePendingAutoTranslationJobsByFeed`、`HasRunnableTagJob`）、`backend-go/internal/reader/handler/article_handler.go`（`TranslateArticle`）、`backend-go/internal/models/job_queue.go`（`TranslationJob`）、`backend-go/internal/platform/database/translation_job_unique_migration.go`（`20261209_0001`）、前端 `front/app/utils/articleContentSource.ts` + `front/app/features/articles/composables/useArticleContentView.ts` + `front/app/features/articles/components/ArticleStatusMenu.vue`。
- **源/版块命中统计（tagmanagement 域 sourcestats）**：`backend-go/internal/tagmanagement/service/sourcestats/`（口径唯一实现：`ParseWindow` 白名单、`FeedBoardHitStats` 源视角、`BoardSourceBreakdown` 版块视角）；源视角端点 handler `internal/reader/handler/feed_board_stats_handler.go`，版块视角 `internal/tagmanagement/handler/board_source_breakdown_handler.go`；前端 `front/app/features/settings/components/`（`FeedSourceQualityPill.vue` 行 pill、`FeedSourceQualityBlock.vue` 详情三分解块、`FeedMasterList.vue` 工具栏）与 `front/app/features/settings/composables/useFeedSourceQuality.ts`。
- **前端**：`front/app/features/articles/`（列表/正文/阅读追踪；正文区组件 ArticleContentView/ArticleContentToolbar/ArticleContentPreviewPanel/ArticleStatusMenu——后者承担工具栏处理状态图标、详情浮层与 ⋯ 菜单）、`front/app/components/article/ArticleContent.css`（阅读列版式 + `.markdown-body` 共享排版）、`front/app/utils/htmlSanitize.ts`（第三方 HTML 保守清洗 `sanitizeHtml` + 纯文本抽取 `toPlainText`，导语段与原文源共用；无新依赖，DOMParser 不可用时降级转义纯文本）、`front/app/features/tags/components/ArticlePreviewModal.vue`（站内原文预览弹窗：承载 `ArticleContentView`，弹窗内全屏层层级 9200 > 遮罩 9100，见约束 14；收藏状态经 `useArticleFavoriteToggle` 乐观更新，见 [daily-report.md](daily-report.md) 约束 32）、`front/app/features/articles/composables/useArticleFavoriteToggle.ts`（收藏乐观更新 + 失败回滚）、`front/app/features/shell/`（FeedLayoutShell、导航；**窄屏降级**（mobile-viewport-stage1）：<768px 常驻侧栏改 `components/ui/AppSidebarDrawer.vue` 抽屉、列表↔阅读单栏切换 `viewMode`（仅窄屏分支读取）、列表滚动记忆经 `features/shell/components/feedListScrollBridge.ts` provide/inject 桥、断点判定 `composables/useMediaQuery.ts` `useIsNarrowViewport()`）、`front/app/stores/`（api/feeds/articles）、`front/app/composables/useReadingTracker.ts`（阅读行为采集）、`front/app/utils/articleContentGuards.ts`（description 展示 guard）。偏好画像 UI 与发现页入口见 [discovery.md](discovery.md)。图标：`front/app/components/feed/FeedIcon.vue`（三类 icon 值渲染 + 降级）、`front/app/plugins/iconify-local.ts` + `front/app/assets/iconify-subset.json`（UI 图标本地子集）、`front/scripts/generate-icon-subset.mjs`（子集生成）。阅读页控件自 2026-12-02（`standardize-ui-primitives-and-motion`）起只经公用外壳：日期筛选面板 = `AppPopover` + 内嵌 `AppDatePicker range`、行处理状态 = `AppPopover`、顶栏 / 侧栏图标按钮 = `AppButton` + `aria-label` + `AppTooltip`、删分类确认 = `useConfirm`（danger，文案不变）、四个弹窗 `AppDialog size="md"`；层级只取 `layout-contract.ts` 的 `Z_INDEX`（原地全屏层保持 100 是红线 14 的登记值）。
- 应用装配：`backend-go/internal/app/router.go`、`backend-go/internal/app/runtime.go`。

## 变更溯源

| 日期 | 变更 | 摘要 | 归档位置 |
|------|------|------|----------|
| 2026-12-16 | extract-queue-claim-skeleton | 三同构队列（detection/firecrawl/tag_job）`Claim` 泛型骨架与 `MarkCompleted`/`MarkFailed` 收敛到 `platform/queueutil`，排序/守卫/Enqueue 与其它队列零变化（arch-remediation B4 第二刀）。 | [change](../../openspec/changes/archive/2026-12-16-extract-queue-claim-skeleton/verify.md) |
| 2026-12-16 | extract-queue-base-helpers | 抽 `platform/queueutil`：三个同构队列（detection/firecrawl/tag_job）的过期租约回收、耗尽置 failed、Stats 计数与三处分钟指数退避收敛为公共 helper，SQL 与行为零变化（arch-remediation B4 第一刀 A；translation/embedding/merge 队列与 firecrawl 命名未动）。 | [change](../../openspec/changes/archive/2026-12-16-extract-queue-base-helpers/verify.md) |
| 2026-12-16 | move-stale-state-reset-to-domains | 启动残留状态重置（feeds refreshing / articles processing / firecrawl·detection·translation_jobs leased）从 `app/runtime.go` 下放 `reader` 域门面，SQL 与行为零变化（arch-remediation B2）。 | [change](../../openspec/changes/archive/2026-12-16-move-stale-state-reset-to-domains/verify.md) |
| 2026-12-16 | remove-sidebar-feed-action-menu | 移除首页阅读层/阅读页左栏订阅源行尾三点操作菜单（原「标记为全部已读 / 编辑订阅源」点击无效：`FeedActionMenu` 监听的 `@select` 从未触发、items 缺 `onSelect`）。两项均有等价入口（标记已读在选中源后的列表顶栏；编辑统一走设置 → 订阅源 section 深链），按用户拍板整个隐藏，行尾空出约 20px 给标题；删除 `FeedActionMenu.vue` 及 `edit-feed` 事件接线，更新 `feed-settings-ui` spec 与文档引用 | [`openspec/changes/archive/2026-12-16-remove-sidebar-feed-action-menu`](../../../openspec/changes/archive/2026-12-16-remove-sidebar-feed-action-menu) |
| 2026-12-15 | batch-feed-refresh-lookups | 刷新查重改为本批链接分批投影：`RefreshFeed` 先选变体再按首现位置每 50 个非空 link 一批，经 `LookupFeedArticlesByLinks` 单条 `feed_id + link IN` 投影取比较字段，不再 Pluck 全源历史 link、不再逐篇 `First` 整行（归档行三列内容在 SQL 置空，不带回抓取正文/译文/AI 摘要）。修订写入以 id+本源+link+未归档+原始 title/description/content 为守卫，影响 0 行即不失效翻译/不清标签/不入队；批查询失败按刷新失败停止。隔离对照 101 链接 80 命中：查重 81→3 次、返回 180/10080→80 行；部署后自然刷源差分两条旧 SQL 各 +0，新批量查询 48 次 / 2029 行。未测并发阅读 P95。 | [归档](../../openspec/changes/archive/2026-12-15-batch-feed-refresh-lookups/) |
| 2026-12-12 | rework-reading-ia-and-home-chrome | 左栏第一分区「文件夹」改「我的关注」（收藏入口移入并复用既有 `favorite=true` 过滤；顶部「全部｜收藏」分段移除，其退出职能迁到左栏顶行返回键）；「未分类」入口挪进「分类」区并合并为一份渲染（embedded × 非 embedded、`activeFolder` × 非 四种组合下都存在）；阅读层顶栏四动作改纯 icon（折叠左栏 / 全部标记已读 / 主题 / 返回地图），全名进 `aria-label` 与气泡且气泡在键盘聚焦时出现，主题沿用 `ThemeToggle`，「全部标记已读」拦截保留可访问原因；列表面板标题行常驻显示当前范围与条数（版块 > 关注标签 > 收藏 > 分类源 > 全部），空态不填 0 | [`openspec/changes/archive/2026-12-11-rework-reading-ia-and-home-chrome`](../../../openspec/changes/archive/2026-12-11-rework-reading-ia-and-home-chrome) |
| 2026-12-10 | rework-glass-panel-visual | 读层三栏表面改玻璃 HUD（左栏 / 列表玻璃、正文区不透明冷白纸面 `--panel-paper`）；左栏新增「版块」分区（活跃版块 + 标签数，点版块在阅读层内按既有 `concept_id` 过滤列表，不跳转、不新增写路径、不新开轮询）；文章列表行改冷白行卡 + 8px 留白；标题与导语改自托管无衬线（`--font-sans`），**正文保留衬线**，正文列宽 840px 与去卡片化版式不动；面板内卡片 MUST 冷白不透明（MUST NOT 用 editorial 的 `--color-bg-elevated` 米黄）；空态 / 错误态按区给原因，过滤态下「全部已读」MUST NOT 全站生效 | [archive/2026-12-11-rework-glass-panel-visual](../../../openspec/changes/archive/2026-12-11-rework-glass-panel-visual) |
| 2026-12-10 | add-feed-auto-translate | 约束 3 旁补自动翻译入队点（与打标签入队点并排，闸门 `feeds.auto_translate`，`summary_completed` 不入队）；约束 7 补「处理详情」四行 / ⋯ 菜单四项（新增「翻译本篇 / 重新翻译」，常显）/ 内容源三项（「译文」有译文时出现且默认选中）/ 翻译行不进四态聚合；约束 9 把 `translated_content` 纳入正文类大字段（只经详情 `ToDictWithTranslation` 下发，PUT 与版块列表不带）；新增「预览内容源与译文默认显示」链路设计（译文优先默认源、改选本篇保持、切文重置、PUT 缺键不覆盖） | [`openspec/changes/archive/2026-12-10-add-feed-auto-translate`](../../../openspec/changes/archive/2026-12-10-add-feed-auto-translate) |
| 2026-12-10 | refine-ai-detection-menu | 「更多操作」⋯ 菜单的疑似 AI 判定组收敛：人工标记项按判定状态互斥二选一（疑似 → 「取消疑似 AI 标记」，未判定 / 已确认非 AI → 「标记为疑似 AI 生成」），模型判定入口文案改「判定是否AI生成」；约束 7 同时把抓取 / 总结 / 打标 / 翻译四项的显隐来源逐项写明 | [`openspec/changes/archive/2026-12-10-refine-ai-detection-menu`](../../../openspec/changes/archive/2026-12-10-refine-ai-detection-menu) |
| 2026-12-05 | add-home-pipeline-status-page | 三栏阅读改为首页内嵌层（`FeedLayoutShell` 加 `embedded`）；左栏「全部｜收藏」变维度可与文件夹叠加、文件夹两级；行内与正文处理状态菜单均提供「重新打标签」；前端按源定时刷源退役（刷源只由后端 `auto_refresh` 承担） | `openspec/changes/archive/2026-12-05-add-home-pipeline-status-page/` |
| 2026-12-04 | unify-outbound-egress-policy | 出站拆策略层/通道层：`safefetch` 只做 scheme/IP 策略/2MiB/10s/重定向逐跳，通道由调用方注入（零值=直连，不读代理配置与环境变量）；建源校验与预览共用同一策略层（关闭预览接口的 SSRF 缺口）；候选可用性检测归抓取域可走代理、已授权内网端点强制直连、数据增强维持直连；直连改拨 hostname 走双栈竞速 + 逐连接 IP 校验（修 IPv6 黑洞吃满 10s 预算）；失败五分类脱敏文案；代理区仅只读作用域说明 | [`openspec/changes/archive/2026-12-04-unify-outbound-egress-policy`](../../../openspec/changes/archive/2026-12-04-unify-outbound-egress-policy) |
| 2026-11-21 | add-ai-generated-article-detection | 约束 9 末句更新：列表行允许字段集显式纳入「文章级疑似 AI 标记 `ai_detection_status`」（非正文类小枚举，只给状态、未判定也带键，置信分/来源/时间与判定样本不下发），正文大字段禁令与 excerpt 回退链不变；阅读页列表行封面缩略图右上角新增「AI」紧凑角标（完整文案走 title/aria-label；不占 meta 行宽度、不裁切、不改行高、不新增筛选/隐藏入口） | [`openspec/changes/archive/2026-11-25-add-ai-generated-article-detection`](../../../openspec/changes/archive/2026-11-25-add-ai-generated-article-detection) |
| 2026-11-06 | enable-unbound-jit-injection | 约束标签辖区补全：补后端漏网目录与前端业务区信号，修 5 条孤儿标签；未激活档编辑路径 JIT 注入见 change（本 flow 无业务行为变更） | [`openspec/changes/archive/2026-11-06-enable-unbound-jit-injection`](../../../openspec/changes/archive/2026-11-06-enable-unbound-jit-injection) |
| 2026-08-23 | fix-quality-audit-p0 | 修复前端 AI 摘要开关字段错读：stores/api.ts 改读后端真实返回的 `article_summary_enabled`（缺省按 gorm default:false），清理 `aiSummaryEnabled`/`ai_summary_enabled` 死字段与死 key；开关展示从「恒开启」变为真实值 | [`openspec/changes/archive/2026-08-23-fix-quality-audit-p0`](../../../openspec/changes/archive/2026-08-23-fix-quality-audit-p0) |
| 2026-05-13 | backend-package-restructure | 后端按域拆包：`feeds/articles/categories` → `reader/` 域，`preferences`/reading-behavior → `admin/` 域；本 flow「代码入口」的包路径即来自此次重组（旧 user-guide 的 `internal/domain/*`、`internal/jobs/` 路径已失效） | [`openspec/changes/archive/2026-05-13-backend-package-restructure`](../../../openspec/changes/archive/2026-05-13-backend-package-restructure) |
| 2026-07-25 | preference-vector-feed-discovery | 旧「偏好分数」(`user_preferences` 表 / `preference_update` 调度器 / `/api/user-preferences/*` / `usePreferencesStore` / `ReadingPreferencesPanel`) 整体废弃删除；`reading_behaviors` 采集保留并改为偏好**向量画像**权重源；约束迁至 [discovery.md](discovery.md) | [`openspec/changes/archive/2026-07-25-preference-vector-feed-discovery`](../../../openspec/changes/archive/2026-07-25-preference-vector-feed-discovery) |
| 2026-08-04 | slim-header-feed-actions | feed 管理入口迁移（BREAKING 用户习惯）：首页顶栏移除 4 个 feed 管理按钮（添加订阅/添加分类/导入 OPML/导出 OPML，11→7 按钮），聚合到设置页「订阅源」管理区（`/settings?section=feeds` 工具条）；业务链路无变化，仅 UI 入口路径 | [`openspec/changes/archive/2026-08-04-slim-header-feed-actions`](../../../openspec/changes/archive/2026-08-04-slim-header-feed-actions) |
| 2026-08-19 | article-archive-instead-of-delete | feed 超限文章从物理删除改为归档降级（`articles.archived` 字段）：行与原文永久保留、衍生数据清除（tags 边/行为/search_vector）；列表统计默认过滤归档、日报按 ID 反查豁免；旧死链（已删文章）无法复活 | [`openspec/changes/archive/2026-08-19-article-archive-instead-of-delete`](../../../openspec/changes/archive/2026-08-19-article-archive-instead-of-delete) |
| 2026-08-20 | aggregate-article-tagging | 打标链路按 `articles.content_form` 分流：aggregate 走栏目切片 map-reduce（每片融合提取、跨片去重、上限 15、score 0.9/0.7/0.5 分层）；mono/空值走原路径（截断 2000→4000 runes、上限 5→6）；形态标记由摘要链路产出（见 content-enrichment.md） | [`archive/2026-08-22-aggregate-article-tagging`](../../../openspec/changes/archive/2026-08-22-aggregate-article-tagging) |
| 2026-08-22 | aggregate-tagging-resilience | 提取链路容错：JSON 尾逗号无损修复（jsonutil）；单标签 aux/description 校验失败降级保留不再整片报废（mono+聚合同步）；聚合零产出回落 mono 双分支（含 heuristic 兜底）；修复后实测 event 存活（派早报 0→15 标签含 5 event、周刊首栏目 0.9 落地） | [`archive/2026-08-22-aggregate-tagging-resilience`](../../../openspec/changes/archive/2026-08-22-aggregate-tagging-resilience) |
| 2026-08-01 | localize-icons | Feed 图标从「存远程 URL 前端直连」改为「后端下载落盘 `data/icons/feeds/` + DB 存 `/icons/...` 同源路径」；favicon 探测增强（首页 HTML `<link rel="icon">` 解析 + `/favicon.ico` 猜测 + 下载验证）；UI 图标（mdi）改本地子集注册、运行时零联网 | [`openspec/changes/archive/2026-08-01-localize-icons`](../../../openspec/changes/archive/2026-08-01-localize-icons) |
| 2026-09-04 | constraint-declaration-redline | 约束节红线句格式化：本域「业务约束与不变量」节每条约束改写为首行加粗自含红线句 + 细节跟后（语义不变），declaration 注入降为红线层（上线后实测 bytes 降约 60%），细节层经关键词/JIT 全节注入按需补全；本域为格式改写，无业务行为变更 | [`openspec/changes/archive/2026-09-04-constraint-declaration-redline`](../../../openspec/changes/archive/2026-09-04-constraint-declaration-redline) |
| 2026-09-16 | heal-missing-feed-icons | 图标状态机加磁盘校验自愈：auto + `/icons/` 路径冻结前 `os.Stat` 本地文件（仅 `fs.ErrNotExist` 算缺失），文件丢失即重跑管线重抓（修复生产 20 个 feed 图标全 404——DB 从 dump 恢复、图标目录 `data/icons/` 未随行）；前端 `<img>` 降级只在合法 iconify 名时沿用 icon，否则强制 `mdi:rss`（原实现把图片路径当图标名传给 `<Icon>` → 空白而非占位） | [`openspec/changes/archive/2026-09-16-heal-missing-feed-icons`](../../../openspec/changes/archive/2026-09-16-heal-missing-feed-icons) |
| 2026-09-16 | offline-catchup | 归档不再删标签边：`CleanupOldArticles` 移除删边 + 孤儿清理段（文章行与内容字段保留语义不变），边改由时间窗回收——`aux_label_cleanup` 串接 `EdgeGC`（`tag_edge_retention_days` 默认 7 天），`article_topic_tags` 边回收/孤儿 tag 清理移交该 job | [`openspec/changes/archive/2026-09-16-offline-catchup`](../../../openspec/changes/archive/2026-09-16-offline-catchup) |
| 2026-09-18 | mobile-viewport-stage1 | 主工作台窄屏（<768px）适配阶段一：常驻侧栏改 `AppSidebarDrawer` 抽屉、列表/阅读单栏切换 `viewMode`（滚动记忆经 feedListScrollBridge 桥）、`100dvh`、四核心页 375px 不破版；宽屏零变化（DOM 断言 + bundle 指纹对照）；验收暴露三类实机缺陷（顶栏 flex 溢出互叠/backdrop-filter 锁 z-index 菜单被盖/微信源长单词撑破阅读态）已修，并沉淀通用「UI 验收机械断言」入 test-design.md、新手引导改默认关闭；断点契约与验收纪律入 [layout.md](../standard/frontend/layout.md) | [`openspec/changes/archive/2026-09-18-mobile-viewport-stage1`](../../../openspec/changes/archive/2026-09-18-mobile-viewport-stage1) |
| 2026-09-17 | heal-dangling-article-refs | 删除路径（删订阅源 / 删分类）连带删除文章时 MUST 同事务维护按 ID 引用的 jsonb 数组；显式删除不依赖遗留 FK；删分类确认文案与实现对齐 | [`openspec/changes/archive/2026-09-17-heal-dangling-article-refs`](../../../openspec/changes/archive/2026-09-17-heal-dangling-article-refs) |
| 2026-09-17 | declutter-article-list-panel | 阅读页中间栏（文章列表面板）行式改版：单一 surface 行式列表（去卡片框/消灭白奶油拼贴）、处理状态收敛为行尾单图标四态（排队⏳/处理中⟳/失败⚠/完成淡灰✓）+「处理详情」浮层（抓取/总结/标签三行+失败错误文案）、订阅状态卡缩为头部 ⓘ popover（只读）、日期筛选并入标题栏+条件 chip、单 feed 视图行内去重来源名、虚拟列表固定行高 80px；纯前端展示层，无业务约束变更；新 spec 能力 `reading-list-panel` | [`openspec/changes/archive/2026-09-17-declutter-article-list-panel`](../../../openspec/changes/archive/2026-09-17-declutter-article-list-panel) |
| 2026-09-17 | fix-bulk-markall-all-scope | 「全部文章」视图 header「全部标为已读」必现 400 修复：前端 `handleMarkAllRead` 无选中项时补发合法 scope（后端 `PUT /api/articles/bulk-update` 自 2026-06 硬化要求 ids/feed_id/category_id/uncategorized 至少一个），存量 bug（非近期回归） | [`archive/2026-09-17-fix-bulk-markall-all-scope`](../../../openspec/changes/archive/2026-09-17-fix-bulk-markall-all-scope) |
| 2026-09-17 | redesign-reading-pane | 阅读页右侧文章主体克制阅读版式重排：reader 840px 阅读列居中（760 起步、超宽屏反馈后上调）、去卡片化（留白+细分隔线分区）、宋体标题+红 kicker 编辑签名、暖米渐变背景（噪点方案试看后否决）、处理状态横幅撤除改工具栏单图标四态+详情浮层、手动操作收 ⋯ 菜单（按 feed 能力显隐）、description 导语化+guard 收紧；新 spec 能力 `reading-article-pane` | [`archive/2026-09-17-redesign-reading-pane`](../../../openspec/changes/archive/2026-09-17-redesign-reading-pane) |
| 2026-09-18 | add-source-board-hit-rate | 源视角观测：新增只读聚合 `GET /api/feeds/board-hit-stats`（窗口三分解 + 板块分布），把正向链路反查为「哪个源在喂有用的东西」；口径三条硬约束（按文章去重/含已归档/限窗口）唯一实现在 `sourcestats` 包；前端设置 → 订阅源列表 pill + 详情三分解块；版块视角与板块页来源面板见 [semantic-board.md](semantic-board.md) | [`openspec/changes/archive/2026-09-18-add-source-board-hit-rate`](../../../openspec/changes/add-source-board-hit-rate) |
| 2026-09-19 | render-mermaid-diagrams | markdown 宿主内 mermaid 围栏块客户端渲染为图（存量 29 篇 AI 总结自动受益，零迁移）：`useMermaidRender` composable 动态按需加载 mermaid chunk（无块零下载）、逐块渲染失败无损降级（源码保留 + warning 提示）、`data-theme` 切换重绘；容器为方案 B 轻容器（上下 hairline + 小字图题，原型审批选定）；覆盖阅读页 AI 整理稿/firecrawl 正文 + tags 三面板；新 spec 能力 `markdown-mermaid-render` + `reading-article-pane` 增量 | [`openspec/changes/archive/2026-09-19-render-mermaid-diagrams`](../../../openspec/changes/archive/2026-09-19-render-mermaid-diagrams) |
| 2026-09-19 | fix-preview-dialog-iframe-height | 文章预览弹窗（日报/版块共用 ArticlePreviewModal）切「内嵌网页」iframe 塌陷到 ~150px 修复：弹窗宿主高度链断裂（AppDialog body 非 flex，`.preview-body` flex:1 无效 → `h-full`/`flex:1` 整链 auto），内容区改内联确定高度 `calc(85vh - 110px)`（宁小勿大防双滚动条）；文本预览模式滚动移入内容区、工具栏常驻；新 spec 能力 `article-preview-dialog`；只动弹窗宿主，AppDialog/ArticleContentView/ArticleContent.css 未动 | [`openspec/changes/archive/2026-09-19-fix-preview-dialog-iframe-height`](../../../openspec/changes/archive/2026-09-19-fix-preview-dialog-iframe-height) |
| 2026-09-22 | add-image-proxy | 外链图片统一经 `GET /api/image-proxy` 加载根治图床防盗链 403 图裂（实测 sspai 禁空 Referer → `deny by referer access rule`）：后端注入 Referer（默认图片自身 origin，per-host 可覆盖）+ 浏览器 UA 转发，磁盘缓存 `data/image-cache/`（sha256 命名、mtime LRU、`IMAGE_CACHE_MAX_MB` 默认 256MB 淘汰到 90% 水位）；前端 6 个加载点（列表封面/预览头图/正文 img/整理稿/侦探墙贴图/外链 favicon）经 `proxiedImageUrl()` 渲染时改写，**库里仍存原始外链零迁移**，破图降级行为不变；删侦探墙 `referrerPolicy=no-referrer`（403 主因），后端自有地址（/icons、同源）不进代理防自指 | [`openspec/changes/archive/2026-09-22-add-image-proxy`](../../../openspec/changes/archive/2026-09-22-add-image-proxy) |
| 2026-09-24 | slim-article-list-payload | `GET /api/articles` 列表改窄投影：正文类大字段（`content`/`description`/`firecrawl_content`/`ai_content_summary`）不再下发，新增 ≤200 字符纯文本 `excerpt` 供列表首帧导语；正文与完整导语唯一来源收敛到详情接口；`per_page` 超 100 按 100 返回并记 WARN；阅读页导语改「详情 `description` → 列表 `excerpt`」回退、自动刷新单调度器串行错峰 + 刷新后只重取当前筛选当前页（单页体积 834 KB → <100 KB 量级） | [`openspec/changes/archive/2026-09-24-slim-article-list-payload`](../../../openspec/changes/archive/2026-09-24-slim-article-list-payload) |
| 2026-12-03 | fix-feed-create-untitled-empty-category | 新建订阅源：创建时回填验证阶段已解析到的标题/描述（`title` 按 `feeds.title` 200 字符 rune 安全截断，不再无脑 `Untitled Feed`），落库后 `markFeedRefreshing` + 异步 `refreshFeedWorker` 首刷一次（与手动刷新 / OPML 导入共用执行体，失败只写 `refresh_status`/`refresh_error` 不回滚）；设置页订阅源主列表改按全量分类建组（空分类显示分组头 + 计数 0 + 占位行，整体空态改为「无源且无分类」），并加 2s/60s 有界轮询让「刷新中…」自动收敛；红线 16 登记「自定义标题在既有 `RefreshFeed` 下不持久」 | [`openspec/changes/archive/2026-12-03-fix-feed-create-untitled-empty-category`](../../../openspec/changes/archive/2026-12-03-fix-feed-create-untitled-empty-category) |
| 2026-09-28 | fix-feed-delete-and-sequence-drift | 删源/删分类补 NO ACTION 引用清理（`reading_behaviors` 按 `feed_id`/分类下 feed 集合，`user_preferences` 按 `feed_id`/`category_id`；引用表缺失则跳过不报错）——删除不再被 `fk_user_preferences_feed`/`fk_user_preferences_category` 整体回滚（此前 24 个源中 18 个删不掉）；新增启动期序列漂移自愈（「下一次 nextval ≤ `max(id)`」→ `setval(max+1)`，幂等、单表失败不阻塞启动，修好清库+按表恢复漏 SEQUENCE SET 导致的新增主键冲突）。约束 #6 废止「有子行时删除会因 NO ACTION 外键失败」既有行为 | [`openspec/changes/archive/2026-09-28-fix-feed-delete-and-sequence-drift`](../../../openspec/changes/archive/2026-09-28-fix-feed-delete-and-sequence-drift) |
| 2026-10-13 | add-article-search | 站内搜索落地：新 `GET /api/search` 三路召回（pg_trgm 关键词/identity 标签向量语义/LLM 查询扩展）+ RRF 融合 + hit_reasons 命中解释，默认含归档；四层预处理管线（空白拆分/标签词典切词/整串/trigram，迁移 20261013_0001 装 pg_trgm 建 title/description GIN 索引）；列表端点中文匹配从 tsvector（漏 97%）切同一管线；旧 search_vector 列随 20261013_0002 DROP；前端新 /search 页 + 侧边栏入口；约束新增 #10-#12 | [`openspec/changes/archive/2026-10-14-add-article-search`](../../../openspec/changes/archive/2026-10-14-add-article-search) |
| 2026-10-23 | add-search-sort-modes | 站内搜索结果新增排序模式：`sort_by=date`（默认，Asia/Shanghai 日历日倒序分组 + 同日内按 RRF/关键词/语义分 + 精确时间/ID 全序）与 `sort_by=relevance`（旧 RRF 顺序），两模式同结果集、`sortBy` 回显、非法值回退 date；修复「实时新闻被旧高分文章压到几十页后」（真库实测 `q=英伟达` 近 3 天 118 篇命中但首屏仅 8 条 10-22、0 条当天）；前端搜索页过滤行加「最新优先/相关度优先」分段切换；约束新增 #13 | [`openspec/changes/archive/2026-10-23-add-search-sort-modes`](../../../openspec/changes/archive/2026-10-23-add-search-sort-modes) |
| 2026-10-23 | optimize-search-semantic-index | 语义搜索超时根治：标签召回从 14,658 条 2560 维 identity 向量全表余弦扫描（实测 3.74s，吃满 3s 预算）改为 halfvec HNSW 部分索引（迁移 20261023_0001，`(embedding::halfvec(N))`、`WHERE embedding_type='identity'`，≤4000 维）取 top-128 ANN 候选 + 原始 float32 精确复算；`ensureVectorDimension` 维度变更时 drop/重建该索引；语义行为契约（双约束/skipped/3s）不变 | [`openspec/changes/archive/2026-10-23-optimize-search-semantic-index`](../../../openspec/changes/archive/2026-10-23-optimize-search-semantic-index) |

| 2026-11-20 | fix-reader-lede-blank-space | 摘要纯文本化 + 第三方 HTML 渲染护栏：`articles.description` 入库即 ≤300 字符纯文本（清洗口径唯一实现 `internal/platform/htmltext`，与列表 excerpt 同源）、`content` 正文源保留源站原文不动；导语段由 `v-html` 直出改纯文本 `v-text`（修复智源类「整篇被 `opacity:0` 根节点包裹」导致的 8046px 不可见空白；实测导语区 8046px→30px、正文起始 8787px→771px）；原文源渲染前保守清洗（视觉隐藏剥声明 / 语义不展示移除子树 / 可执行嵌入与危险 URL 剔除）；新增硬线约束 15；用户报的「aaaa 关键词堆砌」经全库核查为配图 CDN 哈希误判（剥标签后 0 命中） | [`openspec/changes/archive/2026-11-20-fix-reader-lede-blank-space`](../../../openspec/changes/archive/2026-11-20-fix-reader-lede-blank-space) |
| 2026-12-03 | 2026-12-03-standardize-ui-primitives-and-motion | 阅读页三栏外壳收口（行为与版式不变）：顶部 18 个操作收进 `App*` 外壳 + 溢出菜单、日期筛选换内嵌区间日历、通知面板换浮层、行状态菜单换 `AppDropdownMenu`、删分类/删源改应用内确认（文案逐字保留）；阅读列版式、`.markdown-body`、行高与三栏宽度未动。红线 7（760px 阅读列）与红线 14（预览全屏压过宿主浮层）验收复核通过 | [archive/2026-12-03-standardize-ui-primitives-and-motion](../../../openspec/changes/archive/2026-12-03-standardize-ui-primitives-and-motion) |
