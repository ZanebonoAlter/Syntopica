<!-- quant-claims: none -->

## Context

见 proposal.md 的 Why 与 specs/article-translation/spec.md 的行为契约。代码事实（带 file:line 的完整版见 explore-findings.md）：

- 打标签的排队控制是现成模板：入队点集中在 `FeedService.enqueueArticleProcessing` 与 firecrawl 成功 / 失败 / 手动抓取三处；`tag_jobs` 表（`internal/models/job_queue.go`）+ 部分唯一索引「一文至多一条活跃作业」+ 条件 UPDATE 领取 + `TagQueue` worker（1s 轮询、10min 租约、失败退避、`analysispause.IsPaused()` 为真不领取、启动收敛 leased→pending）。
- 暂停判据 `analysispause.IsPaused()` = 用户暂停 **或** AI 健康门未就绪；健康门的硬条件恰好是 `embedding` + `topic_tagging` 两条路由的首位模型可达——翻译复用 `topic_tagging`，天然落在同一道门后。
- `airouter.Router.Chat` 按 capability 分信号量桶（`topic_tagging` 默认 3 位、与打标签共享、等待无超时）；不设思考档会继承 qwen 的 thinking；只有空响应算失败，被 `max_tokens` 截断的非空输出会当成功；`ChatResult` 带 `Usage` 可判截断。
- `Article.ToDict()` 被详情、`PUT /api/articles/:id`、版块文章列表三处共用；列表 `GET /api/articles` 是显式窄投影。
- 前端：预览面板 `ArticleContentPreviewPanel.vue` 只保留阅读信息架构（有锁测试禁止再出现状态横幅 / 手动按钮行 / 内容源切换卡）；手动操作、内容源切换、状态图标与处理详情浮层都在工具栏的 `ArticleStatusMenu.vue`；`useArticleContentView.ts` 负责正文源选择与文章切换重置；feed 开关在 `FeedDetailEditor.vue`（受控、无乐观写）；能力路由说明是前端常量 `useAIRoutes.ts` 的 `routeDescriptions`。

约束：单用户、本地模型优先、翻译默认关闭、译文不得覆盖原文、失败不得阻断抓取 / 标签 / 摘要、入口只在 feed 设置。

## Goals / Non-Goals

**Goals:**

- feed 级 `auto_translate` 开关，默认 false，入口只在订阅源详情编辑区的处理开关组，复用现有受控即时保存契约。
- 开启后新文章正文就绪即自动入翻译队列；任何文章可在预览手动翻译 / 重译；有译文时预览默认显示译文，可切回原文。
- 译文独立字段、状态可观测、正文变更即失效；翻译失败只影响翻译自身。
- 复用 `topic_tagging` 路由与打标签排队规则，不新增供应商、密钥或 capability。

**Non-Goals:**

- 中英逐段双语对照排版、翻译记忆 / 术语库、译文编辑器。
- 批量回填翻译历史文章。
- 新增云端翻译供应商 / API key；不做独立翻译能力路由；不在队列面板新增翻译队列视图。
- 不改变现有摘要、标签、firecrawl、AI 检测等开关与 job 语义；不改变列表行字段集与搜索范围。

## Decisions

### D1. 翻译开关是 feed 独立布尔字段，入口只在订阅源详情编辑区

- **结论**：`feeds` 新增 `auto_translate`（bool，默认 false），加入创建 / 更新请求与 `bodyMap` 部分更新；前端只在 `FeedDetailEditor.vue` 的处理开关组加第 6 行，字段映射走 `stores/api.ts`（`FeedPayload` / `updateFeed` / `fetchFeeds`）、`types/feed.ts`、`useGlobalSettings.ts` 三处既有链路，组件层不散落映射。开→关时清掉该 feed 尚未开始的自动翻译作业（手动触发的不清）。
- **落点**：backend-go/internal/models/feed.go、backend-go/internal/reader/handler/feed_handler.go、front/app/features/settings/components/FeedDetailEditor.vue、tasks 1.1 / 1.2 / 5.1
- **取舍**：被否的「把翻译挂到打标签开关下」会让两件事无法独立开关；被否的「在 feed 卡片或预览里再放一个开关入口」违背用户「入口只在 feed 设置」的拍板，也制造第二个事实源。

### D2. 译文与翻译状态独立存储，只经详情接口下发

- **结论**：`articles` 新增 `translated_title`（size 500）、`translated_content`（text）、`translation_status`（size 20，默认 `incomplete`）、`translation_error`（text）、`translated_at`（可空时间）。词表 `incomplete | pending | complete | failed | skipped`，常量放 `models/article.go`（`AIDetectionStatus*` 先例）。`translated_content` 只进 `GET /api/articles/:id` 的详情分支（`ToDictWithTranslation()`），不进 `ToDict()`——后者被 `PUT /api/articles/:id` 与版块文章列表共用；`articleListColumns` / `ToListDict` 不动。原 `title` / `content` / `description` 永不写回。
- **落点**：backend-go/internal/models/article.go、backend-go/internal/reader/handler/article_handler.go、tasks 1.1 / 1.3
- **取舍**：被否的「译文写回 content」无法切回原文、破坏抓取权威数据；被否的「把译文塞进 `ToDict()`」会让每次点已读 / 收藏的 PUT 响应和版块列表都多带整篇译文。译名随详情下发，译文视图下标题显示译名，列表与搜索标题恒为原文。

### D3. 翻译调用复用 `topic_tagging` 路由（用户拍板），带四道护栏

- **结论**：`Capability: topic_tagging`、`Operation: "reader.article_translate"`（惯例 `<域>.<动作>`，`varchar(80)` 内）、`ThinkingLevel: "off"`（不继承 qwen thinking）、不开 `JSONMode`（纯文本，避免 4xx 三档降级链与 JSON 转义）。护栏：① 翻译 worker 并发 1，不用 airouter 桶做业务限流；② 每次 Chat 带 `context.WithTimeout`（常量 10 分钟）；③ 分段（≤3000 runes / 段，围栏代码块不拆），每段 `MaxTokens=4096`，`Usage.CompletionTokens >= MaxTokens` 判截断；④ 输出等于输入（剥围栏后比较）或为空判失败。译名单独一次小调用（`MaxTokens=200`），失败只回落原标题、不让整篇失败。路由懒解析走 `AIDetectionChatRouter` 式可注入接口，不复用 content completion handler 的包级单例与 legacy `AIService` 回退。
- **落点**：backend-go/internal/reader/service/ai_detection_service.go（接口与懒解析先例）、tasks 2.1 / 2.2
- **取舍**：被否的「新增 `article_translation` capability」需要迁移与用户再配一条线路；被否的「复用 `summary`」与用户拍板不符，且 summary 不在健康门硬条件内。共享 `topic_tagging` 3 并发位的代价由 D5 的让路规则兜住，并在 Risks 写明。

### D4. 翻译作业队列照抄打标签控制逻辑

- **结论**：新建 `translation_jobs`（镜像 `TagJob`：status `pending|leased|completed|failed`、attempt / max_attempts=3、available_at、leased_at、lease_expires_at、last_error、reason、force；加 `feed_id`，去掉 feed / category 名字快照；`article_id` FK `OnDelete CASCADE`），活跃唯一靠版本迁移的部分唯一索引 `WHERE status IN ('pending','leased')`。入队函数唯一入口，调用点与打标签并排：`enqueueArticleProcessing`（入库，reason `article_created`）、firecrawl 成功（`firecrawl_completed`）/ 终态失败（`firecrawl_failed_fallback`）、手动抓全文（`manual_firecrawl_completed`）、`refreshExistingArticle` 内容变更（`content_changed`，先清旧译文）、手动端点（`manual_api_trigger`）；闸门只有 `feed.AutoTranslate`（手动端点不校验），入队失败只 Warn。**不在 `summary_completed` 入队**——翻译输入是全文不是整理稿。worker：1s 轮询、租约 10 分钟、批 1、并发 1、退避同打标签（1 / 2 / 4 分钟，cap 30），`attempt_count >= max_attempts` 领取时转 failed；启动收敛 leased→pending；登记进 `job_log_cleanup`（failed 30 天 / completed 24 小时）与 `articleDependents`。完成 / 失败广播 `translation_completed` / `translation_failed`。
- **落点**：backend-go/internal/models/job_queue.go、backend-go/internal/reader/service/feed_service.go、backend-go/internal/platform/database/tag_job_unique_migration.go（部分唯一索引先例）、backend-go/internal/tagmanagement/service/core/tag_queue.go（worker 先例）、tasks 3.1 / 3.2 / 3.3
- **取舍**：被否的「调度扫描式（对齐自动总结）」没有「开关开启时刻」可依，开开关即全量回填历史，违背 proposal；被否的「在抓取同步流程里内联翻译」会拖慢入库。标记入队式天然只影响开关开启后的新文章。

### D5. worker 只在健康门就绪且分析未暂停时领取，并给打标签让路

- **结论**：领取前判 `analysispause.IsPaused()`（用户暂停 OR 健康门未就绪，含首探未完成的 fail-closed 窗口），为真本轮不领取；再看 `tag_jobs` 是否有「可立即执行」的作业（pending 且 `available_at <= now`，或 leased），有则本轮让路。两个判断都是每 tick 一次的轻量查询，恢复后自动继续。
- **落点**：backend-go/internal/platform/analysispause/gate.go、tasks 3.1
- **取舍**：被否的「只用 `scheduler.PauseAware`」是定时任务口径，队列 worker 的现成判据是 `IsPaused()`；被否的「翻译并发与打标签对等」会在 3 个共享并发位上把打标签拖慢，而打标签在摘要 / 检索的关键链上、翻译只是增强。

### D6. 手动翻译端点镜像手动打标签端点

- **结论**：`POST /api/articles/:article_id/translate`：文章不存在 404；不校验 feed 开关；有未完成作业则复用并返回同一 `job_id`；已有译文视为重译（`translation_status` 置 `pending`，旧译文保留，`force=true`）；返回 `{job_id, article_id, status}`。失败重试沿用「failed→pending」语义（手动端点再触发即可），不另开批量端点。
- **落点**：backend-go/internal/reader/routes.go、backend-go/internal/reader/handler/article_handler.go、tasks 3.4
- **取舍**：被否的「挂在 content-completion 路由组」会让翻译服务沾上该组 handler 的 legacy `AIService` 回退路径，与 D3 不一致；镜像打标签端点让两条「手动增强」行为一致。

### D7. 译文失效与重译规则

- **结论**：「有效译文」= `translated_content` 非空。正文变更（`refreshExistingArticle` 判变）→ 清空译名 / 译文 / 时间，`translation_status=incomplete`，开关开则入队 `content_changed`；手动重译 → `translation_status=pending`、旧译文保留到新译文原子落库；自动入队遇到有效译文且非 `content_changed` / `manual_api_trigger` → 跳过不重复调用。源文以中文为主（汉字占「汉字 + 拉丁字母」≥ 50%）或无正文 → `skipped`，不调模型。
- **落点**：backend-go/internal/reader/service/article_translation_service.go（新文件，承接 tasks 2.1 / 3.3）、tasks 2.3 / 3.3
- **取舍**：被否的「译文不过期」会在内容更新后长期展示对不上的旧译文；被否的「按源文 hash 判有效」要额外列与哈希维护，正文变更点已有确定性钩子可挂。

### D8. 预览切换与手动翻译落在工具栏 ⋯ 菜单与处理详情浮层，默认显示译文

- **结论**：`ArticleStatusMenu.vue` ⋯ 菜单新增第 4 个手动操作「翻译本篇」（有译文时文案「重新翻译」；进行中禁用 + 加载；错误行内提示），不按 feed 开关显隐；内容源切换组新增「译文」，仅在有效译文存在时出现，且此时**默认选中**；用户改选其它源后在本篇内保持，切换文章回到默认。处理详情浮层加「翻译」行（仅当 `translation_status != incomplete` 或 feed 开关开启时出现）；状态图标四态聚合不变，列表不受影响。`useArticleContentView.ts` 的 `activeContentSource` 扩为 `'original' | 'firecrawl' | 'translation'`，默认源解析与文章切换重置在此收口；PUT 响应不含译文字段，合并时缺键不得覆盖。收到 `translation_completed` 且用户未手动改选时重取详情并切到译文。
- **落点**：front/app/features/articles/components/ArticleStatusMenu.vue、front/app/features/articles/composables/useArticleContentView.ts、tasks 5.2 / 5.3
- **取舍**：被否的「切换区 / 翻译按钮放预览面板标题区」踩 reading 红线 7 与面板锁测试；被否的「译文并入 AI 整理稿区」会把机器整理稿和翻译混为一谈；被否的「把翻译并入状态图标四态」要求列表也带翻译状态，扩大列表字段集。译文选项跟随同组既有的 AppButton 分段形态，不新开控件。

### D9. 迁移只加列与表，不回填、不默认开启

- **结论**：feeds / articles 走现有 GORM AutoMigrate 新增列；`translation_jobs` 新表 AutoMigrate + 两个版本迁移：① `20261209_0001` 建部分唯一索引（非 postgres 跳过，与 tag_jobs 同款）；② `20261210_0001` 补物理外键 `fk_translation_jobs_article`（`ON DELETE CASCADE`）——本项目 AutoMigrate 在 `DisableForeignKeyConstraintWhenMigrating=true` 下不建 FK，模型上的 `constraint:OnDelete:CASCADE` 不生效，故单开一版迁移（先清孤儿行再建约束，带锁超时、幂等）；`articleDependents` 的应用层级联保留作双保险。默认 `auto_translate=false`、`translation_status=incomplete`；不做历史数据回填。按开发执行规范 §10 用 testcontainer PG 先插历史行再迁移验证。
- **落点**：backend-go/internal/platform/database/migrator.go、postgres_migrations.go、translation_job_unique_migration.go、translation_job_fk_migration.go、tasks 1.1 / 1.2 / 1.4
- **取舍**：被否的「迁移后默认开启」违背用户明确的默认关闭与本地算力约束；SQLite 空库迁移不算覆盖（§10）。

## 核心逻辑（伪代码）

### 关键数据结构（签名级）

```go
// models/article.go
const (
    TranslationStatusIncomplete = "incomplete" // 默认：无译文
    TranslationStatusPending    = "pending"    // 已入队 / 处理中
    TranslationStatusComplete   = "complete"
    TranslationStatusFailed     = "failed"
    TranslationStatusSkipped    = "skipped"    // 源文中文为主 / 无正文
)
type Article struct { /* … */
    TranslatedTitle   string     `gorm:"size:500" json:"translated_title"`
    TranslatedContent string     `gorm:"type:text" json:"translated_content"`
    TranslationStatus string     `gorm:"size:20;default:incomplete" json:"translation_status"`
    TranslationError  string     `gorm:"type:text" json:"translation_error"`
    TranslatedAt      *time.Time `json:"translated_at"`
}
func (a *Article) HasValidTranslation() bool { return strings.TrimSpace(a.TranslatedContent) != "" }

// models/job_queue.go —— 镜像 TagJob，活跃唯一 = 部分唯一索引 (article_id) WHERE status IN ('pending','leased')
type TranslationJob struct { ID, ArticleID, FeedID uint; Status string /* pending|leased|completed|failed */
    AttemptCount, MaxAttempts int; AvailableAt time.Time; LeasedAt, LeaseExpiresAt *time.Time
    LastError, Reason string; Force bool }

// reader/service —— 路由可注入，照 AIDetectionChatRouter
type TranslationChatRouter interface {
    Chat(ctx context.Context, req airouter.ChatRequest) (*airouter.ChatResult, error)
}
func EnqueueTranslation(db *gorm.DB, article *models.Article, reason string, force bool) (*models.TranslationJob, error)
func (s *ArticleTranslationService) Translate(ctx context.Context, job *models.TranslationJob) error
func (w *TranslationQueue) worker()   // 1s tick / lease 10min / batch 1 / concurrency 1
```

### 入队（唯一入口；调用点与打标签入队点并排）

```
onContentReady(article, feed, reason):            # article_created | firecrawl_completed | firecrawl_failed_fallback | manual_firecrawl_completed | content_changed
    if reason == content_changed:                 # refreshExistingArticle 判变后
        clearTranslation(article)                 # 译名/译文/时间清空, status=incomplete
    if !feed.AutoTranslate: return                # 闸门只有这一个；手动端点不走这里
    if article.HasValidTranslation(): return      # 已有译文不重复自动翻译
    if noBody(article): set status=skipped; return  # firecrawl_content 与 content 都空
    job = EnqueueTranslation(article, feed.ID, reason, force=false)   # 有活跃作业则复用并改写 reason
    if err: log.Warn; return                      # 入队失败不阻断入库/抓取
    article.translation_status = pending
```

### worker 主循环

```
loop every 1s:
    if analysispause.IsPaused(): sleep 1s; continue          # 用户暂停 或 健康门未就绪（含首探未完成）
    if tagQueueHasRunnableJob(): continue                     # 打标优先：pending 且 available_at<=now，或 leased
    jobs = Claim(1)                                           # 事务：过期 leased→pending；attempt>=max 的 pending→failed；
                                                             #       选 pending AND available_at<=now；逐行条件 UPDATE，RowsAffected==0 跳过
    for job in jobs:
        err = Translate(ctx(10min), job)
        if err == nil: MarkCompleted(job); article.status=complete; Broadcast(translation_completed)
        elif retryable(err) and job.AttemptCount < job.MaxAttempts:      # 路由 / 网络 / 超时
                       job.status=pending; AvailableAt = now + backoff(attempt)   # 1/2/4 分钟，cap 30
                       article.status 保持 pending; translation_error=err（仅备注）
        else:         job.status=failed; article.status=failed; article.translation_error=err
                       Broadcast(translation_failed)     # 只在最终失败广播，中间重试不打扰阅读
    # panic → recover 走失败路径；Stop → drain 10s；启动时 leased→pending
```

### 翻译服务

```
Translate(ctx, job):
    article = load(job.ArticleID)
    if article == nil: return errNotFound
    src = article.FirecrawlContent if non-empty else article.Content
    if cjkRatio(src) >= 0.5: article.status=skipped; return nil          # 不调模型
    chunks = splitMarkdown(src, maxRunes=3000, keepFenceTogether=true)    # 空行分段累加；围栏内不切
    out = []
    for c in chunks:                                                       # 顺序执行，不并发
        r, err = router.Chat(ctx, {Capability: topic_tagging, Operation: "reader.article_translate",
                                   ThinkingLevel: "off", MaxTokens: 4096, Messages: [system, c]})
        if err: return err
        text = stripCodeFence(r.Content)
        if text == "" or sameText(text, c): return errEmptyOrUnchanged
        if r.Usage.CompletionTokens >= 4096: return errTruncated          # 不落半截译文
        out.append(text)
    translatedTitle = translateTitle(article.Title, MaxTokens=200) or article.Title   # 失败只回落
    tx: article.translated_title/content = translatedTitle, join(out, "\n\n")
        article.translation_status = complete; translated_at = now; translation_error = ""
```

### 手动端点

```
POST /api/articles/:article_id/translate:
    article = byID or 404
    if hasActiveJob(article): return 200 {job_id: existing.ID, status: existing.Status}
    if article.HasValidTranslation(): article.translation_status = pending     # 旧译文保留
    if noBody(article): return 409 {error: "no_content"}
    job = EnqueueTranslation(article, feed.ID, "manual_api_trigger", force=true)
    return 200 {job_id: job.ID, article_id, status: job.Status}
```

### 前端默认源

```
resolveDefaultSource(article): article.translatedContent ? 'translation' : existingDefault(article)
onArticleChange(): userOverride = null; source = resolveDefaultSource(article)   # 防串文
onMenuSourcePick(s): source = s; userOverride = s
onWS('translation_completed', id): if id == current: refetchDetail(); if !userOverride: source = 'translation'
mergePutResponse(resp): 对 translated* / translation* 缺键跳过，不覆盖本地译文      # PUT 响应不含译文
```

### 失败与边界分支

- 入队竞态：部分唯一索引 + 复用语义，自动 / 手动同时触发只会有一条活跃作业。
- 进程崩溃：租约 10 分钟过期可重领；启动收敛把 leased 重置为 pending（与 tag_jobs 同款）。
- 暂停窗口：`IsPaused()` 为真期间零领取零调用；首探未完成的 fail-closed 窗口同样不领取。
- 截断 / 空输出 / 原样回显：该段判失败 → 整篇失败，不写任何译文字段；属不可重试错误，直接 failed、不退避重试。可重试错误（路由 / 网络 / 超时）按退避重试，文章状态保持 pending，只在最终失败时广播。回显判定两侧先做同一规范化（去全部空白与零宽字符），另加兜底：输入含 ≥3 个拉丁词而输出无任何汉字 → 同样判回显。
- 字面量校验：译文里的 URL / 链接目标 / 行内代码 / HTML 标签必须与原文**多重集一致**（不比顺序；行内代码去反引号比、HTML 归一化自闭合与大小写、URL 忽略尾部标点），不一致即判失败（不可重试）——宁可失败也不落坏链接。
- 中文源文 / 无正文：`skipped`，零调用；手动触发无正文返回 409。「中文为主」的判定把平假名 / 片假名 / 谚文计入非中文证据（命中即不跳过），日文 / 韩文源文照常翻译。
- 等全文抓取：抓取未完成的作业不调模型、等下一轮；作业 `created_at` 距今 ≥2h 后不再等，改用当前可得源文（`firecrawl_content` 为空用 `content`）翻译，仍无正文则 `skipped` 收口。
- 正文变更：先清旧译文再按开关入队；归档行不自动翻译（refreshExistingArticle 对归档行直接 return）。
- 删文章：物理外键 `fk_translation_jobs_article` 级联删除 + `articleDependents` 应用层同事务删除（双保险）。

## Risks / Trade-offs

- [与打标签共享 `topic_tagging` 3 个并发位，翻译高峰拖慢打标] → 翻译 worker 并发 1、打标有可执行作业即让路、每次调用 10 分钟超时；这是用户拍板复用的已知代价，在 ai-summary.md 变更溯源写明。
- [长文翻译慢或超上下文] → ≤3000 runes 分段、每段 MaxTokens 4096、截断即判失败；异步队列不阻塞阅读。
- [译文破坏图片链接 / 代码 / Markdown] → 提示词只翻自然语言、围栏不拆、剥围栏容错；译文独立字段可重译；以含图含代码文章的 scenario 验收。
- [本地模型被长文占满导致队列堆积] → 退避重试 + max_attempts 3，超限 failed 等手动；作业表按 failed 30 天 / completed 24 小时清理。
- [默认显示译文改变既有阅读习惯] → 仅对「有译文」的文章生效，⋯ 菜单一键切回原文；开关默认关、无回填，部署后存量文章全部仍显示原文。
- [PUT 响应不含译文字段，前端合并时误覆盖] → 合并逻辑对译文字段缺键跳过，组件测试锁住。
- [文章切换串文] → 默认源解析与用户改选状态在 `useArticleContentView` 的文章切换 watcher 里重置，组件测试锁住。

## Migration Plan

1. 后端发布：AutoMigrate 增加 `feeds.auto_translate`（默认 false）、`articles` 五个译文列（默认 `incomplete` / NULL）、`translation_jobs` 表；版本迁移建部分唯一索引。旧二进制不读新列，向前 / 回滚兼容，无需数据回填。
2. 前端构建并静态部署（`bash scripts/dev/deploy-frontend.sh`），含重生成的 `iconify-subset.json`。
3. 回滚：关闭开关即可；新增列 / 表与译文数据保留不影响旧版运行；如需彻底清理由后续手动 DDL（不在本 change 自动 DROP）。
4. 用户操作：部署后默认无变化；需要时对某个 feed 打开「自动翻译」，或在文章预览 ⋯ 菜单手动翻译单篇。

## Open Questions

无。多语言并存（同一文章多目标语言）当前不做，唯一索引按 `article_id` 即可；未来要做时唯一键需含语言列，另开 change。
