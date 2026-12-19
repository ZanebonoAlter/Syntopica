# 文章内容增强流程（Content Enrichment）

<!-- doc-impact-applies: backend-go/internal/reader/, backend-go/internal/platform/ws/, front/app/features/articles/components/ArticleContentView.vue, front/app/features/articles/composables/useContentCompletion.ts | section=业务约束与不变量 -->
> 大功能：文章正文抓取（readability 主力 / Firecrawl 兜底）/ 内容补全（文章级 AI 整理稿）/ 手动触发。
> 跨端。互补：`architecture/backend.md` §具体数据链路示例、`flow/reading.md` §Article 打标签时机。

## 需求说明

文章入库时往往只有 RSS 摘要（`description`），正文为空或太短。内容增强解决「让每篇文章有可读全文 + 可读 AI 整理稿」：

- **正文抓取**：默认走进程内 readability（快、零外部依赖），SSR 站即够；SPA 站 readability 抓到空壳时自动降级 Firecrawl（树莓派渲染 JS）。
- **内容补全**：拿到正文后，按 feed 开关决定是否调用 LLM 生成文章级 `ai_content_summary`（整理稿），写回 articles 表。
- **手动兜底**：正文抓取与整理稿均可手动触发单篇 / 整 feed；force 模式可重生成。
- **状态可见**：前端通过 completion status / overview 接口看到抓取进度、补全进度与卡住原因。

> 注意：本 flow 的「内容补全」生成的是 **article 级** 整理稿（`articles.ai_content_summary`），不是 `ai_summaries` 表的 feed 聚合摘要，也不是日报。运行时 scheduler 名为 `content_completion`（兼容旧别名 `ai_summary`）。

## 链路设计

### 正文抓取双源降级链

```text
文章 URL
  ├─ 1. ReadabilityCrawler（进程内纯 Go，~200ms，零外部依赖）
  │     HTTP GET → go-readability 提正文 → html-to-markdown
  │     └─ isUsableArticle? (≥500字 + 垃圾词<3) → 是：采用，结束
  │
  └─ 2. FirecrawlCrawler（树莓派，JS 渲染兜底，仅 SPA 站需要）
        └─ readability 不合格时降级调用
```

- **SSR 站**（博客园、博客类）：readability 进程内搞定，不碰树莓派。
- **SPA 站**（36氪、掘金、智源）：readability 提到空壳，自动降级 Firecrawl 渲染 JS。
- 树莓派挂掉时，SSR 文章不受影响；仅 SPA 文章进入 `firecrawl_status=failed` 重试队列。

### 端到端处理链路（feed 刷新 → 抓正文 → 补整理稿）

```text
Feed refresh
  -> article created
  -> firecrawl_status = pending            (if feed.firecrawl_enabled)
  -> Firecrawl scheduler 抓全文
  -> firecrawl_status = completed
  -> summary_status = incomplete           (if feed.article_summary_enabled && feed.completion_on_refresh)
  -> ContentCompletion scheduler 基于 firecrawl_content 生成 ai_content_summary
  -> summary_status = complete
  -> translation_jobs 入队 + translation_status = pending   (if feed.auto_translate；只在内容就绪节点入队，summary_status 完成不入队)
  -> Translation worker 翻译全文 -> translated_content
  -> translation_status = complete                          (全文抓取未完成的作业延后 1 分钟重领、不调模型)
```

一句话：内容处理链路的核心对象始终是 `articles` 表，Firecrawl 与内容补全都在给 article 补字段；**不是**通过单独队列表驱动，而是通过 article 上的状态字段进入后续 scheduler 扫描范围。翻译这一跳例外——它由 `translation_jobs` 队列驱动（`translation_status` 只作展示与闸门状态），入队点与打标并排：普通入库 `article_created` / 全文抓取成功 `firecrawl_completed` / 抓取终态失败降级 `firecrawl_failed_fallback` / 手动抓全文完成 `manual_firecrawl_completed` / 刷新判变 `content_changed` / 手动端点 `manual_api_trigger`。

### feed 刷新入库判重与快讯更新语义（dedupe-rss-articles）

入库唯一性由 **link** 决定，标题不参与判重（快讯源会在同一 URL 下滚动改标题）。entry link 在解析层先剥 URL fragment（`textutil.StripURLFragment`，`#!` hashbang 保留）——V2EX 类源会在 link 尾部滚动刷新 `#replyN` 锚点，不剥则同一主题每次刷新都被当成新文章：

```text
RefreshFeed
  -> linkSet = 本 feed 全部 articles.link（含归档行）
  -> 条目 link 未命中 → INSERT 新行 + enqueueArticleProcessing
  -> 条目 link 已命中 → refreshExistingArticle
       ├─ title 与 description 均未变 → 直接跳过（零处理链成本）
       └─ 任一变化（快讯 upsert）→ UPDATE 内容字段
            + 状态按 buildArticleFromEntry 同款规则重置
              (firecrawl 开 → pending；摘要开 → incomplete；都关 → complete)
            + 清衍生字段（firecrawl_content / ai_content_summary / completion_* / content_form）
            + 删旧 article_topic_tags（含孤儿子标签清理）+ tag_count 重算
            + enqueueArticleProcessing 重走链
```

- 重打标不内联调用 AI：靠链条完成事件（`article_created` / `firecrawl_completed` / `summary_completed`）按既有 `tag_jobs` 路径接力，此时旧标签已清、`existingCount=0`，正常走 AI 打标。
- 数据库唯一部分索引 `uq_articles_feed_link ON articles(feed_id, link) WHERE link != ''` 兜底并发刷新：冲突的 `Create` 报错被 `continue` 吞掉，不影响刷新整体成功；空 link 行不受约束。
- 跨 feed 的同 link 副本**不归并存储**（feed 视图语义不变），但打标结果复用（见 `flow/topic-graph.md`）。

### Firecrawl / 内容补全状态查询

```mermaid
sequenceDiagram
  participant UI as ArticleContentView
  participant CC as useContentCompletion
  participant API as content-completion API
  participant BE as 后端
  UI->>CC: getCompletionStatus(articleId)
  CC->>API: GET /content-completion/articles/:id/status
  API-->>CC: 抓取状态/整理状态/错误
  CC-->>UI: 展示状态
```

### 手动抓取全文

```text
ArticleContentView
  → useFirecrawlApi.crawlArticle(articleId)  (POST /api/firecrawl/article/:id)
  → 后端执行抓取 → 写回 firecrawl_content / firecrawl_status / firecrawl_crawled_at
  → 成功后 summary_status 设为 incomplete（仅当 feed 双开 article_summary_enabled && completion_on_refresh；触发后续补全）
  → 再次查询 completion status → UI 更新
```

### 手动生成整理稿

```text
ArticleContentView
  → completeArticle(articleId, { force: true })  (POST /api/content-completion/articles/:id/complete)
  → 后端生成 ai_content_summary → 更新 summary_status / summary_generated_at
  → 再次查询 completion status → UI 渲染整理稿
```

### 关键状态字段

feed 级开关：`firecrawl_enabled`、`article_summary_enabled`（AI 总结主开关，含手动总结可用性）、`completion_on_refresh`（刷新后自动总结闸门，默认 false）、`tagging_enabled`、`max_completion_retries`。

article 级状态：`firecrawl_status`（`pending`/`processing`/`completed`/`failed`）、`firecrawl_content`、`firecrawl_error`、`firecrawl_crawled_at`；`summary_status`（`incomplete`/`pending`/`complete`/`failed`）、`ai_content_summary`、`content_form`（`mono`/`aggregate`/空）、`completion_attempts`、`completion_error`、`summary_generated_at`、`summary_processing_started_at`。

### 摘要字段入库即纯文本化（fix-reader-lede-blank-space）

部分源的 RSS 条目把**整篇文章的 HTML** 塞进 `description`（智源社区 2148 篇里 1958 篇是 >2KB 的 HTML，均值 66 KB、最大 864 KB；全库 63303 行含真实标签标记、合计 381.0 MiB，按字符计 276 MB），且与 `content` 逐字相同（该源 2148/2148）。这类 HTML 是公众号文章原样搬运，根节点带 `style="visibility: visible; opacity: 0;"`——直接渲染则内容不可见却照样占位（实测导语段 8046 px、正文从第 8787 px 才开始），用户看到标题下方一大片空白。

```text
RSS item.description（可能是整篇 HTML）
  → 解析层 rss_parser.go:convertGofeedToParsed 原样透传（解析层保持忠实反映源）
  → 入库层 feed_service.go:buildArticleFromEntry
        description = htmltext.PlainSummary(raw, 300)  ← 清洗口径唯一实现在 internal/platform/htmltext
        content     = 源站原文（不动：正文源切换与 Firecrawl 兜底链路依赖它）
  → 列表投影 excerpt ≤200 字符（reader/handler/article_excerpt.go，与摘要同源同口径，仅长度上限不同）
  → 存量回填：go run ./cmd/clean-article-descriptions（默认 dry-run，--apply 才写库，幂等）
```

清洗口径（去 script/style → 剔隐藏子树 → 去标签 → 还原实体 → 折叠空白 → 截断）与列表 `excerpt` 共用 `internal/platform/htmltext` 一份实现——两套正则必然漂移，会让同一篇文章在列表与详情给出两个导语。渲染侧护栏（导语改纯文本 `v-text`、原文源保守清洗）见 [reading.md](reading.md) §摘要纯文本化与第三方 HTML 渲染护栏。

### 正文与封面外链图片经代理（add-image-proxy）

本域抓取入库的正文 HTML/Markdown 与封面 `image_url` 存储的都是**原始图床地址，抓取/存储/整理稿生成链路零改动**；渲染时才由 `proxiedImageUrl()` / `proxyImagesInHtml()`（`front/app/utils/imageProxy.ts`，正文落点 `useArticleContentView.ts` 的 `displayContent` 与 `utils/markdown.ts` 的 `renderMarkdown*`）改写为同源 `/api/image-proxy?url=...` 加载——图床 Referer 防盗链（如 sspai 禁空 Referer 403 图裂）由后端代理注入 Referer 解决。图片字节经代理缓存于 `data/image-cache/`（上限 `IMAGE_CACHE_MAX_MB` 默认 256MB，mtime LRU 淘汰），上游失败状态码透传、前端按既有降级渲染。链路详情与排查见 [reading.md](reading.md) §外链图片代理加载。

## 业务约束与不变量

> 本节同时是 constraint-injection extension 的注入数据源——改 `internal/reader/`（crawler / content_completion / firecrawl） 代码前会被自动注入 system prompt，必读。

1. **展示层正文按 AIContentSummary→FirecrawlContent→Content→Description 优先级取用，内容补全只用 firecrawl_content、为空直接失败**：展示层 `AIContentSummary → FirecrawlContent → Content → Description`；但**内容补全（`CompleteArticle`）只用 `firecrawl_content`**——为空直接失败（`No firecrawl content available`），不会退而用 `content`/`description`。故 Firecrawl 未完成的文章进不了补全链路。展示链另有一个与处理链正交的选项（add-feed-auto-translate）：文章有有效译文（`translated_content` 去空白后非空）时阅读页预览**默认显示译文**与译名，可在内容源切换里切回原文 / 全文抓取；译文只是展示选择，不修改上条优先级链，也不入正文类字段（原文 `title`/`content`/`description`/`firecrawl_content` 永不写回）。
2. **内容补全必须四道门禁全过才执行：article 存在、feed 存在且开启 article_summary_enabled、firecrawl completed、非 force 时重试未超限**：① article 存在；② feed 存在且 `article_summary_enabled=true`（否则报 `AI summary not enabled for this feed`）；③ `firecrawl_status == completed`（否则报 `firecrawl not completed`）；④ 非 force 时 `completion_attempts < max_completion_retries`（超限标 `failed` 并返回 `max completion retries exceeded`）。
3. **补全状态机为 incomplete → pending → complete|failed，失败超限置 failed、未超限回退 incomplete**：`incomplete → pending → (complete | failed)`。开始处理先 claim（置 `pending` + `completion_attempts += 1` + 清 `completion_error` + 记 `summary_processing_started_at`）；成功置 `complete` + 写 `ai_content_summary` + `summary_generated_at` + 清 lease；失败时若已达重试上限置 `failed`，否则回退 `incomplete`。
4. **补全重试上限 max_completion_retries 默认 1、可按 feed 覆盖，force=true 跳过上限并清空旧稿重新生成**：`max_completion_retries` 默认 **1**，可由 feed 覆盖；`force=true` 跳过上限检查并清空旧 `ai_content_summary` / `summary_generated_at` 重新生成。
5. **同一 article 不得被并发补全处理，claim 用条件 UPDATE 乐观锁，抢不到返回非错误**：`claimArticleForCompletion` 用条件 UPDATE（`WHERE` 带 `summary_status` + stale 判断，靠 `RowsAffected>0` 判定是否抢到）保证同一 article 不会被并发 scheduler / 手动触发同时处理；抢不到直接返回（非错误）。
6. **补全处理租约超 32min（30min lease + 2min grace）即 stale 可重新 claim，卡死文章由 blocked_article_recovery 重置**：`summary_processing_started_at` 超过 `30min`（lease）+ `2min`（clock skew grace）= 32min 视为 stale，可被重新 claim；`blocked_article_recovery` scheduler 配合把卡在 `processing`/`pending` 的文章重置。Firecrawl 同理有自己的 processing 超时恢复。
7. **Firecrawl 调度固定 3 worker 并行、单批最多 50 篇，只抓 firecrawl_enabled 且 firecrawl_status=pending 的文章**：`FirecrawlScheduler` 每 300 秒轮询，只查 `feeds.firecrawl_enabled=true AND articles.firecrawl_status=pending`，单批最多 50 篇、**固定 3 worker 并行**（jobs channel 分发，`firecrawlWorkerCount=3`）抓取，每 worker 处理完一篇后 500ms 礼貌限速；completed/failed 计数用 `atomic.Int32`，WS 广播计数快照（瞬时可能乱序、批末守恒 `completed+failed==total`）；抓前置 `processing`、抓后置 `completed`/`failed`；进度经 `platform/ws` 广播 `firecrawl_progress`。租约/退避/terminal 降级（`firecrawl_failed_fallback` retag）语义与串行时代一致。**不受 `analysis_paused`/健康门管制**（2026-09-23 night-window-alignment：抓取是纯 Pi 算力零 LLM 调用，白天健康门关闭时照抓，不再把全天正文压到晚间窗口；抓取完成仅落状态位 + 下游 `tag_jobs` 照常入队，worker 暂停不消费，不硬调 LLM，见 `flow/scheduler.md` 约束 7）。
8. **补全成功且 feed.tagging_enabled=true 时必须 enqueue tag_jobs 以整理稿重新打标签**：补全成功且 `feed.tagging_enabled=true` 时，enqueue `tag_jobs`（reason=`summary_completed`）重新打标签（整理稿是更优的打标签输入）。
9. **内容补全调度器规范名为 content_completion、兼容旧别名 ai_summary，均非 ai_summaries 表的 feed 聚合摘要**：对外规范名为 `content_completion`，仍接受旧别名 `ai_summary`；它**不是** `ai_summaries` 表里的 feed 聚合摘要。
10. **整理稿首行形态注释必须剥离后入库：标记值存 articles.content_form，正文不得残留注释，解析失败降级 mono**：摘要 system prompt（`GetSystemPrompt("zh")`）要求模型在首行输出形态判定 HTML 注释 `<!-- form: mono|aggregate -->`（异构栏目合集 = aggregate，单主题多章节也算 mono）。入库前 `parseContentFormMark` 解析并剥离该注释行：标记值存 `articles.content_form`，剥离后正文存 `ai_content_summary`（摘要正文**不得**残留注释）；解析失败（模型未输出/非法值）时 `content_form` 落空、原文照存，下游打标降级走 mono 路径。`force` 重生成时同步清空 `content_form` 防旧值残留。存量文章（change 合并前）`content_form` 为空，不回填。
11. **同一 feed 内文章按规范化 link 唯一（标题不参与判重；entry link 入库前先剥 URL fragment、`#!` hashbang 保留），同 link 快讯更新只能 upsert 既有行、内容未变时不得触发任何处理链**：入库唯一性键 = `(feed_id, link)`，link 在解析层先经 `textutil.StripURLFragment` 剥 URL fragment（V2EX 类源滚动刷新锚点 `#replyN`，不剥则同主题每次刷新都被判为新文章；`#!` hashbang 为 SPA 路由标识、保留），由 DB 唯一部分索引 `uq_articles_feed_link`（`WHERE link != ''`）兜底并发刷新；标题**不参与判重**（快讯源在同一 URL 下滚动改标题）。link 已命中的条目**不得插入新行**——`title` 与 `description` 均未变→直接跳过（不打标/不抓取/不生成摘要）；任一变化→ UPDATE 原地更新内容字段 + 按 `buildArticleFromEntry` 同款规则重置状态 + 清衍生字段 + 删旧标签（含 `tag_count` 重算）+ 经 `enqueueArticleProcessing` 重走链，重打标靠链条完成事件接力、不在刷新路径内联调 AI。跨 feed 同 link 各留一份（不跨 feed 归并存储），打标结果复用见 [`flow/topic-graph.md`](topic-graph.md)。
12. **自动总结双层开关：标记侧与扫描侧均须 article_summary_enabled && completion_on_refresh 双开才进自动总结链，completion_on_refresh 默认 false，手动路径只看主开关**：`article_summary_enabled` 为能力主开关（关→无任何总结能力含手动入口），`completion_on_refresh` 为刷新后自动总结闸门（仅控自动，不影响手动）。标记侧三处（`buildArticleFromEntry` 两分支、`job_firecrawl` 抓取成功/终态失败降级两处）均要求双开才置 `summary_status=incomplete/pending`；扫描侧 `ListReadyArticles` JOIN feeds 条件含 `completion_on_refresh=true`；`blocked_article_recovery` 告警统计同步加闸门。闸门关的 feed 积压文章不被调度消费；手动触发（`POST /api/content-completion/articles/:id/complete`）与前端手动按钮只依赖主开关。存量迁移（20260920_0002，幂等）：全部 feed `completion_on_refresh` 置 false + 存量 `pending/incomplete` 冻结为 `complete`（`failed` 保留失败可观测性）；已生成整理稿不动。前端 feed 数据缺省回退一律 `?? false`，词汇表：AI 总结 / 刷新后自动总结 / 全文抓取 / AI 打标签，编辑入口收敛至 settings 深链 `/settings?feed=<id>&section=feeds`（EditFeedDialog 已删）。
13. **正文类字段（content/description/firecrawl_content/ai_content_summary/translated_content）仅由详情接口 GET /api/articles/:article_id 消费，列表接口 MUST NOT 返回（只给 ≤200 字符纯文本 excerpt）**（slim-article-list-payload，译文列 add-feed-auto-translate 并入）：正文/完整导语的消费边界收敛到详情接口（列表窄投影契约见 [reading.md](reading.md) §列表窄投影与导语来源）；补档（crawler/firecrawl）与补全链路写入的正文照旧**完整落库**（`firecrawl_content`/`ai_content_summary` 等字段与处理链零改动），列表投影只影响下发、不影响存储与生成。
14. **文章摘要字段 MUST 是 ≤300 字符纯文本，源站整篇 HTML MUST NOT 入库为摘要；`articles.content` 正文源 MUST 保持源站原文不动**（fix-reader-lede-blank-space）：RSS 条目 `description` 可能是整篇 HTML（智源社区均值 66 KB、最大 864 KB），入库时 MUST 经 `htmltext.PlainSummary(raw, 300)` 纯文本化（去 script/style → 剔隐藏子树 → 去标签 → 还原实体 → 折叠空白 → 按 rune 截断加省略号），清洗 MUST 幂等；`content` MUST NOT 被摘要的清洗规则改写（`fallback_crawler.go` 与 `dataenrichment/service/signal_sources.go` 均取 `content`，后者明确不取 `description`）。摘要清洗口径 MUST 与列表 `excerpt` 同源同实现（唯一实现在 `internal/platform/htmltext`），仅长度上限不同。存量回填 MUST 提供默认 dry-run、幂等、只改 `description` 的独立命令。
15. **刷新判变比较键两侧必须共用同一清洗投影，同一文档内重复 link 只处理 pubDate 最新变体（缺失/相等回退首现），归档行刷新永久冻结不入处理链**（fix-feed-refresh-churn）：`refreshExistingArticle` 比较 `description` 时库存侧若仍含标记 MUST 先经同一 `PlainSummary` 投影归一（比较键对清洗口径漂移免疫，存量 62k 行旧口径 HTML 曾因两侧异键被整源误判有变→清标签重入队；库存干净行 `HasMarkup` 短路为纯字符串比较，零 HTML 解析开销——仅一次实体解码 + 标记正则）；`RefreshFeed` 按 link 分组选代表，同文档重复 link 只处理 `pubDate` 最新的变体（`newestEntryByLink`，`pubDate` 缺失或相等时回退首现，不再依赖 newest-first 惯例；实证 feed 31 文档同 link 双吐致 167936 每小时双写双清标签）；`archived=true` 行 MUST 跳过改写/清标签/重入队（归档=冻结快照，feed 元数据照常更新；归档行**永久冻结**——当前无解档入口，若产品需要解档另开 change）；tag_jobs / detection_jobs 入队幂等由 `(article_id) WHERE status IN ('pending','leased')` 部分唯一索引数据库级兜底（迁移 20261120_0002 / 20261120_0003，Enqueue 撞索引按复用原地更新、两试皆空时只记 warn 并按已存在语义返回成功、MUST NOT 报错中断调用方；`POST /api/tag-queue/retry` 批量重试同样跳过已有活动作业的文章、同文章多条 failed 只重试最新一条）。

16. **疑似 AI 判定 MUST 只在三个内容就绪节点入队，且必须由 feed 级开关 `ai_detection_enabled` 闸门过滤；入队失败只记日志、MUST NOT 阻断入库/抓取/打标**（add-ai-generated-article-detection D4）：三个节点为——① 全文抓取成功完成（`job_firecrawl.go:processFirecrawlJob`，判定输入优先用全文）、② 全文抓取终态失败降级（同一函数，输入回退 RSS 正文，付费墙/反爬长文因此不会永远拿不到结论）、③ feed 未开全文抓取时文章入库（`feed_service.go:enqueueArticleProcessing`，输入用 RSS 正文；开了抓取则只在①/②入队，不在入库时重复入队）。三处统一走 `service.EnqueueAIDetectionJob`，开关为 false 或 feed 查不到时零作业；同文章已有未完成作业时由队列原地更新（部分唯一索引 `uq_detection_jobs_article_active` 兑底并发双插，迁移 `20261120_0003`）。判定与打标彻底解耦：入队失败（含 DB 不可用）只 `Warnf` 一行，不返回错误、不改入库与打标结果。显式重判入口（`POST /api/articles/:article_id/ai-detection/recheck`）是独立动作，不判 feed 开关。

17. **自动翻译 MUST 只在内容就绪节点入队、由 feed 级开关 `auto_translate` 闸门过滤；源文以中文为主或无正文记 `skipped` 零调用；正文变更 MUST 让旧译文失效**（add-feed-auto-translate D4/D7）：入队点与打标签并排——普通入库（`article_created`）、全文抓取成功（`firecrawl_completed`）、抓取终态失败降级（`firecrawl_failed_fallback`，用 RSS 正文）、手动抓全文完成（`manual_firecrawl_completed`）、刷新判变（`content_changed`），统一走 `service.EnqueueAutoTranslationJob`；`summary_completed` **不入队**（翻译输入是全文不是整理稿），手动端点不判开关（约束见 `api/articles.md`）。闸门只有 `feeds.auto_translate`（默认 false）：关→开只影响之后入队的文章、MUST NOT 回填历史；开→关在同一事务删该 feed 的 `pending` 自动作业（手动触发的不删）并复位停在中途的文章（有译文→`complete`，否则→`incomplete`）。源文取 `firecrawl_content`、为空回退 `content`；两者都空或汉字数 ≥ 拉丁字母数（至少一个汉字，等价于汉字占汉字+拉丁字母一半以上）时记 `skipped`、零模型调用（入库时无正文的自动入队直接置 `skipped`、不建作业；手动无正文返 409）；全文抓取未完成的作业由 worker 延后 1 分钟重领、不调模型。已有有效译文且非 `content_changed` / `manual_api_trigger` 时自动入队跳过不重复调用；入队失败只 `Warnf`、MUST NOT 阻断入库/抓取/打标。正文变更（刷新判变或重新抓取）先清译名/译文/时间并置 `incomplete`，开关开则重新入队；手动重译期间旧译文保留到新译文原子落库。

## 代码入口

- **后端 reader 域（正文抓取）**：`backend-go/internal/reader/service/crawler.go`（`Crawler` 接口 + 中立 `ScrapeResult`）、`readability_crawler.go`（进程内主力）、`fallback_crawler.go`（降级链）、`firecrawl_service.go`（Firecrawl 兜底）、`backend-go/internal/reader/handler/`（content_completion_handler、firecrawl handler）。
- **后端 reader 域（内容补全）**：`backend-go/internal/reader/service/content_completion_service.go`（`CompleteArticle` / `CompleteArticleWithForce` / `claimArticleForCompletion` / `ListReadyArticles` / `GetOverview`）、`backend-go/internal/reader/service/content_form.go`（`parseContentFormMark` 形态标记解析/剥离）、`backend-go/internal/reader/service/feed_service.go`（refresh 写入初始状态位、`RefreshFeed` 的 linkSet 判重 + `newestEntryByLink`/`seenInDoc` 同文档去重（pubDate 最新变体）、`refreshExistingArticle` 快讯 upsert 与归档冻结、`buildArticleFromEntry` 摘要纯文本化入库）、`backend-go/internal/reader/service/rss_parser.go`（`convertGofeedToParsed` 内经 `textutil.StripURLFragment` 剥 entry link fragment，判重/入库/索引三方同一规范化实现）、`backend-go/internal/reader/routes.go`（`/content-completion/*`、`/firecrawl/*`）。
- **后端 reader 域（文章翻译，add-feed-auto-translate）**：`backend-go/internal/reader/service/article_translation_service.go`（`Translate`：分段 ≤3000 runes、围栏代码块不拆、每段 `max_tokens=4096`、译名单独一次 `max_tokens=200`）、`article_translation_enqueue.go`（`EnqueueAutoTranslationJob` 唯一入队入口 + 开关闸门）、`internal/admin/scheduler/job_firecrawl.go` 与 `internal/reader/handler/firecrawl_handler.go`（入库 / 抓取终态 / 手动抓全文入队点）、`feed_service.go`（`enqueueArticleProcessing` 与刷新判变先清旧译文）、`backend-go/internal/reader/handler/article_handler.go`（`TranslateArticle`）。
- **平台层（HTML 清洗，唯一实现）**：`backend-go/internal/platform/htmltext/`（`PlainText`/`PlainSummary` 纯文本摘要、`SanitizeHTML` 保守结构清洗；列表 `excerpt` 与文章摘要共用）；存量回填命令 `backend-go/cmd/clean-article-descriptions/`（默认 dry-run）。
- **后端调度（admin 域）**：`backend-go/internal/admin/scheduler/job_firecrawl.go`、`job_content_completion.go`、`job_blocked_article_recovery.go`。
- **平台层**：`backend-go/internal/platform/airouter/`（补全走 `CapabilitySummary` 路由，失败回退 fallback AIService）、`backend-go/internal/platform/ws/`（进度广播）、`backend-go/internal/tagmanagement/`（补全后 enqueue tag job）。
- **前端**：`front/app/features/articles/components/ArticleContentView.vue`、`front/app/features/articles/composables/useContentCompletion.ts`、`front/app/features/shell/components/FeedLayoutShell.vue`（feed 开关编辑）、`front/app/utils/articleContentSource.ts`（内容来源切换）、`front/app/api/`。

## 变更溯源

| 日期 | 变更 | 摘要 | 归档位置 |
| ------ | ------ | ------ | ---------- |
| 2026-12-16 | extract-queue-claim-skeleton | 三同构队列（detection/firecrawl/tag_job）`Claim` 泛型骨架与 `MarkCompleted`/`MarkFailed` 收敛到 `platform/queueutil`，排序/守卫/Enqueue 与其它队列零变化（arch-remediation B4 第二刀）。 | [change](../../openspec/changes/archive/2026-12-16-extract-queue-claim-skeleton/verify.md) |
| 2026-12-16 | extract-queue-base-helpers | 抽 `platform/queueutil`：三个同构队列（detection/firecrawl/tag_job）的过期租约回收、耗尽置 failed、Stats 计数与三处分钟指数退避收敛为公共 helper，SQL 与行为零变化（arch-remediation B4 第一刀 A；translation/embedding/merge 队列与 firecrawl 命名未动）。 | [change](../../openspec/changes/archive/2026-12-16-extract-queue-base-helpers/verify.md) |
| 2026-12-10 | add-feed-auto-translate | 新增约束 17：自动翻译只在五个内容就绪节点（入库 / 抓取成功 / 抓取终态失败降级 / 手动抓全文 / 刷新判变）入队，闸门 `feeds.auto_translate`（关→开不回填、开→关清 `pending` 并复位中途文章）；中文源文与无正文记 `skipped` 零调用、抓取未完成延后 1 分钟；正文变更清旧译文、手动重译保留到新译文落库；约束 1 补「有有效译文时预览默认显示译文」、约束 13 把 `translated_content` 并入正文类字段 | [`openspec/changes/archive/2026-12-10-add-feed-auto-translate`](../../../openspec/changes/archive/2026-12-10-add-feed-auto-translate) |
| 2026-11-21 | add-ai-generated-article-detection | 疑似 AI 判定入队挂三个内容就绪节点（全文抓取成功 / 抓取终态失败降级 / 未开抓取时入库即判），统一由 `feed.ai_detection_enabled` 闸门过滤（关闭即零作业）；入队失败只记日志、不阻断入库与打标；与打标队列完全独立（`detection_jobs`，部分唯一索引 `uq_detection_jobs_article_active`，迁移 `20261120_0003`） | [`openspec/changes/archive/2026-11-25-add-ai-generated-article-detection`](../../../openspec/changes/archive/2026-11-25-add-ai-generated-article-detection) |
| 2026-11-21 | fix-feed-refresh-churn | 刷新判变比较键双侧同投影（存量旧口径 HTML 不再误判有变→整源清标签重入队）、同文档重复 link 只处理首现（止住 167936 每小时双写）、归档行刷新冻结、tag/detection 队列入队部分唯一索引数据库级幂等（迁移 20261120_0002/0003）；配套存量数据面处置：62,329 行旧口径摘要回填（释放 346.8 MiB）+ 清理挂归档文章的 1,150 条无效 pending 作业 | [`openspec/changes/archive/2026-11-23-fix-feed-refresh-churn`](../../../openspec/changes/archive/2026-11-23-fix-feed-refresh-churn) |
| 2026-11-06 | enable-unbound-jit-injection | 约束标签辖区补全：补后端漏网目录与前端业务区信号，修 5 条孤儿标签；未激活档编辑路径 JIT 注入见 change（本 flow 无业务行为变更） | [`openspec/changes/archive/2026-11-06-enable-unbound-jit-injection`](../../../openspec/changes/archive/2026-11-06-enable-unbound-jit-injection) |
| 2026-05-10 | global-settings-feed-controls | feed 级新增 `tagging_enabled` 开关与 Firecrawl / 内容补全 toggle 并列；Firecrawl 完成回调也检查 `tagging_enabled` 决定是否入 tag 队列 | [`openspec/changes/archive/2026-05-10-global-settings-feed-controls`](../../../openspec/changes/archive/2026-05-10-global-settings-feed-controls) |
| 2026-05-13 | backend-package-restructure | `contentprocessing/` → `reader/` 域（content_completion / firecrawl 归入 reader service）；旧 user-guide 的 `internal/domain/*`、`internal/jobs/` 路径已失效 | [`openspec/changes/archive/2026-05-13-backend-package-restructure`](../../../openspec/changes/archive/2026-05-13-backend-package-restructure) |
| 2026-07-11 | lightweight-crawler-fallback | readability 进程内主力 + Firecrawl 兜底降级链，消除树莓派单点 | [`openspec/changes/archive/2026-07-11-lightweight-crawler-fallback`](../../../openspec/changes/archive/2026-07-11-lightweight-crawler-fallback) |
| 2026-08-20 | aggregate-article-tagging | 摘要调用附带内容形态判定：首行 `<!-- form: mono\|aggregate -->` 解析后存 `articles.content_form`，为下游打标分流提供依据；force 重生成同步清空 | [`archive/2026-08-22-aggregate-article-tagging`](../../../openspec/changes/archive/2026-08-22-aggregate-article-tagging) |
| 2026-08-21 | nightly-throughput-embedding-cache-parallel-crawl | firecrawl 队列串行→固定 3 worker 并行（jobs channel 分发、atomic 计数、每 worker 500ms 礼貌限速）；租约/退避/terminal 降级语义不变；夜间窗口 avg_wait 3.8h→分钟级 | [`openspec/changes/archive/2026-08-21-nightly-throughput-embedding-cache-parallel-crawl`](../../../openspec/changes/archive/2026-08-21-nightly-throughput-embedding-cache-parallel-crawl) |
| 2026-09-04 | constraint-declaration-redline | 约束节红线句格式化：本域「业务约束与不变量」节每条约束改写为首行加粗自含红线句 + 细节跟后（语义不变），declaration 注入降为红线层（上线后实测 bytes 降约 60%），细节层经关键词/JIT 全节注入按需补全；本域为格式改写，无业务行为变更 | [`openspec/changes/archive/2026-09-04-constraint-declaration-redline`](../../../openspec/changes/archive/2026-09-04-constraint-declaration-redline) |
| 2026-09-17 | dedupe-rss-articles | RSS 入库判重键 `(feed_id, title)` → `(feed_id, link)`（标题不参与判重）+ 同 link 快讯 upsert（内容未变跳过、变化则更新内容、重置处理链、删旧标签并重算 tag_count）+ 存量 409 组重复同事务归并迁移与 `uq_articles_feed_link` 唯一部分索引 | [`archive/2026-09-17-dedupe-rss-articles`](../../../openspec/changes/archive/2026-09-17-dedupe-rss-articles) |
| 2026-09-20 | fix-v2ex-link-fragment-dedupe（直接修复，未开 change） | 补齐判重的「link 锚点漂移」病例：解析层经 `textutil.StripURLFragment` 剥 entry link 的 `#fragment`（`#!` hashbang 保留，解析/迁移同一实现）+ 存量迁移 `20260920_0001` 剥 `articles.link` fragment 并按 20260917_0001 契约归并重复（v2ex 两源 93 组/282 行）| [`docs/research/duplicate-articles-v2ex/`](../../research/duplicate-articles-v2ex/explore-findings.md) |
| 2026-09-22 | unify-feed-summary-toggles | 总结开关双层闸门语义修复：`completion_on_refresh` 从死字段变为真正生效的自动总结闸门（标记侧三处+扫描侧统一双开条件）、默认值统一 false、幂等迁移 20260920_0002 存量全关+pending/incomplete 冻结 complete、死代码 ListArticlesForCompletion 删除、EditFeedDialog 移除改 settings 深链、FeedDetailEditor 补 AI 总结开关/重试/URL、词汇表统一、列表展示总结标识 | [`openspec/changes/archive/2026-09-22-unify-feed-summary-toggles`](../../../openspec/changes/archive/2026-09-22-unify-feed-summary-toggles) |
| 2026-09-22 | add-image-proxy | 正文/封面外链图片渲染时经 `/api/image-proxy` 代理加载（图床 Referer 防盗链 403 由后端注入 Referer 解决）；抓取/存储/整理稿链路零改动、库中仍存原始 URL；改写落点 `useArticleContentView.ts` displayContent 与 `utils/markdown.ts` renderMarkdown*；链路详情见 [reading.md](reading.md) §外链图片代理加载 | [`openspec/changes/archive/2026-09-22-add-image-proxy`](../../../openspec/changes/archive/2026-09-22-add-image-proxy) |
| 2026-09-23 | night-window-alignment | firecrawl 调度移出 analysis_paused/健康门管制（纯抓取零 LLM，白天照抓；下游 tag_jobs 只入队不消费，不硬调 LLM）；约束 7 追加摘门说明，见 `flow/scheduler.md` 约束 7 | [`openspec/changes/archive/2026-09-24-night-window-alignment`](../../../openspec/changes/archive/2026-09-24-night-window-alignment) |
| 2026-09-24 | slim-article-list-payload | `GET /api/articles` 列表改窄投影：正文类字段（`content`/`description`/`firecrawl_content`/`ai_content_summary`）不再下发、仅详情接口消费（列表新增 ≤200 字符纯文本 `excerpt` 供首帧导语）；补档/补全写入的正文照旧完整落库、处理链零改动；链路详情见 [reading.md](reading.md) §列表窄投影与导语来源 | [`openspec/changes/archive/2026-09-24-slim-article-list-payload`](../../../openspec/changes/archive/2026-09-24-slim-article-list-payload) |
| 2026-09-30 | fix-test-schema-missing-tables | 测试库建库自洽修复（纯测试基建，产品行为零改动）：跨包集成测试 setup 显式补齐 `RegisterModels` 副作用注册（`RunAutoMigrate`+`RunMigrations` 不依赖被测包 import 链建齐全部表）、退役表迁移补 `tableExists` 守卫、`reference_roles` 断言对齐退役现实，消账 9 个真红测试欠账（CrossBoardRelation/database 族）；契约沉淀 capability `test-db-fixture` | [`openspec/changes/archive/2026-09-30-fix-test-schema-missing-tables`](../../../openspec/changes/archive/2026-09-30-fix-test-schema-missing-tables) |
| 2026-11-20 | fix-reader-lede-blank-space | 摘要字段入库即纯文本化（`buildArticleFromEntry` → `htmltext.PlainSummary(raw, 300)`，去 script/style→剔隐藏子树→去标签→还原实体→折叠空白→截断加省略号；`content` 正文源保留源站原文不动）；列表 excerpt 与摘要共用同一清洗实现，仅上限与实质文本地板不同；刷新判重改为比较清洗后摘要 + 正文源字段（修「摘要即整篇 HTML」源每轮刷新重跑处理链）；整理稿降级改用正文源字段的文本投影（`PlainTextAll`，保留隐藏子树文本，修 Firecrawl 失败时无内容可总结）；存量回填 `cmd/clean-article-descriptions`（默认 dry-run，只改 description，实测 63303 行 / 381.0 MiB → 预计释放 348.8 MiB）；新增硬线约束 14 | [`openspec/changes/archive/2026-11-20-fix-reader-lede-blank-space`](../../../openspec/changes/archive/2026-11-20-fix-reader-lede-blank-space) |
