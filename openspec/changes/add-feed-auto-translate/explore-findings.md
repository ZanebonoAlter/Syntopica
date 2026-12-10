
> **⚠ 2026-12-09 晚更正（用户拍板后重写规划制品，以本条为准）**：AI 调用改为**复用 `topic_tagging`（打标签）路由**，operation `reader.article_translate`——下文首条里「CapabilitySummary / summary ROUTE 1」的说法已作废；触发方式改为**照打标签控制逻辑的标记入队式**（translation_jobs 队列，不用调度扫描）；前端落点是工具栏 `ArticleStatusMenu`（⋯ 菜单 / 内容源「译文」/ 处理详情浮层），不是预览面板；complexity 改 complex。现行事实见下方后五条 pin 与 design.md D1–D9。

## feed-auto-translate 实现落点与关键决策
<!-- goal: none -->

change add-feed-auto-translate 已规划完成并 openspec validate --strict 通过（17 tasks，未实现）。用户决策：feed 级自动翻译开关默认关；文章预览原文/译文切换；译文独立字段不覆盖原文；复用本地 qwen AI 路由，不新增云端供应商/key、不做独立 translate capability。

关键代码事实（实现直接用）：
- Feed 开关字段：backend-go/internal/models/feed.go 的 Feed（现有 bool：article_summary_enabled/completion_on_refresh/firecrawl_enabled/tagging_enabled/ai_detection_enabled），新增 AutoTranslate bool `auto_translate` default false。
- feed 更新契约：backend-go/internal/reader/handler/feed_handler.go——CreateFeedRequest 值类型、UpdateFeedRequest 指针 *bool + bodyMap exists 判定 + updates map（参考 ai_detection_enabled/tagging_enabled 分支，约 30-54、228、355-381 行）；opts 透传在 internal/reader/service/feed_create_service.go。后端开关测试：feed_handler_refresh_interval_test.go（callUpdate JSON 模式）。
- 译文存储：backend-go/internal/models/article.go Article 加 translated_title/translated_content/translation_status/translation_error/translated_at 可空列；原 title/content/description 不写回。
- AI 调用：复用 internal/platform/airouter（Router.Chat + CapabilitySummary 文本路由，summary ROUTE 1 绑本地 qwen model 7=10.11.12.111:8080）；增强服务/异步 job/按需端点参考 internal/reader/service/content_completion_service.go 与 internal/reader/routes.go contentCompletion 组（POST /articles/:id/complete、/feeds/:id/complete-all、GET /articles/:id/status）、internal/app/runtime.go job 注册。自动翻译闸门参考自动总结/调度扫描，默认关、幂等跳过已有译文、失败不阻断抓取/tagging/摘要。
- 前端：开关 front/app/features/settings/components/SettingsSectionFeeds.vue + FeedDetailEditor.vue（AppToggle，api/feeds.ts PATCH）；预览切换 front/app/features/articles/components/ArticleContentPreviewPanel.vue（现有 AI 稿/正文两 markdown 区 + useContentCompletion/useArticleContentView + api/contentCompletion.ts）；组件测试 ArticleContentPreviewPanel.test.ts。
- 验证：bash scripts/harness/change-scope.sh 定受影响包（reader/...、platform/airouter、app）；前端 pnpm test:unit features/articles/components/ArticleContentPreviewPanel.test.ts features/feeds --maxWorkers=2（不带 --）+ typecheck/lint/build；openspec validate add-feed-auto-translate --strict。doc-impact 域 reading, ai-summary。

**引用**：backend-go/internal/models/feed.go、backend-go/internal/models/article.go、backend-go/internal/reader/handler/feed_handler.go、backend-go/internal/reader/service/content_completion_service.go、backend-go/internal/reader/routes.go、front/app/features/articles/components/ArticleContentPreviewPanel.vue、front/app/features/settings/components/SettingsSectionFeeds.vue

<!-- pinned 2026-12-09T10:22:54Z -->

## 阅读列信息架构：预览面板只留 IA，处理状态/手动操作在工具栏
<!-- goal: G1 -->

阅读页右栏渲染链：FeedLayoutShell.vue:702 用 ArticleContent（features/articles/public 导出 ArticleContentView.vue）→ ArticleContentView.vue:173（普通模式）/ :214（全屏模式）挂 ArticleContentPreviewPanel.vue。tags 域的预览弹窗 ArticlePreviewModal.vue:244 同样挂 ArticleContentView（search.vue:43 复用它）。

ArticleContentPreviewPanel.vue 模板骨架（自上而下）：.reading-col > .kicker（红小标+细线）→ .article-meta（日期/作者/已读）→ h1.article-title-full → .tag-row（ArticleTagList + 疑似 AI chip + 手动打标签 AppButton）→ taggingError 行 → .lede（纯文本 v-text）→ .article-image → .ai-block（markdown-summary，AI 整理稿，无则整块不渲染）→ hr.section-sep → .article-body（markdown-article v-html / 空态「前往原文阅读」按钮）。

关键：文件头注释（:17-19）写明「处理状态横幅/手动按钮行/内容源切换卡已迁入 ArticleStatusMenu（redesign-reading-pane design D3/D4），本面板只保留阅读信息架构」；ArticleContentPreviewPanel.test.ts:186 「no longer renders processing banner / manual action row / content source toggle」断言正文里不含「手动抓取全文/手动生成总结/Firecrawl 全文」。内容源二选一（原始内容 / Firecrawl 全文）在 ArticleStatusMenu.vue:358-375 的 ⋯ AppDropdownMenu #source 槽里，用两个 AppButton + asm-seg/asm-seg-on 类实现互斥高亮。

所以「原文/译文」切换 + 「翻译本篇」若放进 PreviewPanel 正文上方，与该决策及既有测试口径直接冲突。

**引用**：front/app/features/articles/components/ArticleContentPreviewPanel.vue:17-19、front/app/features/articles/components/ArticleContentPreviewPanel.vue:104-176、front/app/features/articles/components/ArticleStatusMenu.vue:355-376、front/app/features/articles/components/ArticleContentPreviewPanel.test.ts:186-196、front/app/features/articles/components/ArticleContentView.vue:173,214、front/app/features/shell/components/FeedLayoutShell.vue:702、front/app/features/tags/components/ArticlePreviewModal.vue:243-252

<!-- pinned 2026-12-09T14:16:31Z -->

## 互斥单选控件与图标子集现状
<!-- goal: G2 -->

ui 目录全部外壳（front/app/components/ui/）：AppButton / AppConfirmDialog / AppDatePicker / AppDialog / AppDrawer / AppDropdownMenu / AppInput / AppPageShell / AppPagination / AppPopover / AppProgress / AppRangeInput / AppSaveStatus / AppSectionHeader / AppSegmentedControl / AppSelect / AppSidebarDrawer / AppSkeleton / AppTabs / AppToggle / ThemeToggle（另有 NotificationBell/NotificationItem/NotificationPanel 与 layout-contract.ts、overlayStack.ts、useScopeAttrs.ts）。

项目认可的「互斥单选」：
- AppSegmentedControl.vue（reka-ui RadioGroup，role=radiogroup）——纯筛选/分段语义，实测用在 SettingsSectionQueues.vue:19、FeedMasterList.vue:151、FeedSourceQualityBlock.vue:113、AppSidebarView.vue:182（都是设置/侧栏筛选，不在阅读列）。
- AppTabs.vue（reka-ui Tabs，activation-mode=automatic）——只用于 SettingsTabsNav.vue 一个地方。
- 阅读页内容源切换用的是 AppButton 组（ArticleStatusMenu.vue:358-375 + .asm-seg 样式 :518-530），不是 AppSegmentedControl，且位于 popover 菜单内。

primitives-contract.test.ts 基线机制：纯 fs+正则扫 .vue/.ts/.css，按 BASELINE 常量（rawButton 429 / rawSelect 21 / nativeDate 1 / transitionAll 0 / fullHeightSkeleton 0）计数，规则「只降不升」，另对 PILOT_FILES 清单守「字面量 z-index」。

图标子集：front/app/assets/iconify-subset.json（186 个图标），生成命令 `pnpm generate:icons`（= node scripts/generate-icon-subset.mjs，扫描 app/ 源码 iconify 名 → @iconify-icons/mdi 逐图标导入）；一致性守卫 app/assets/iconify-subset.test.ts「subset covers all mdi icons referenced in app source」，缺图标则测试失败并要求重跑 pnpm generate:icons 并提交。

`mdi:translate` / `mdi:translate-off` / `mdi:language` 均不在子集内；可复用的近似既有图标：compare-horizontal、text-box、text-box-search、file-document、book-open-outline。

**引用**：front/app/components/ui/AppSegmentedControl.vue:1-45、front/app/components/ui/AppTabs.vue、front/app/features/articles/components/ArticleStatusMenu.vue:355-376,518-530、front/app/components/ui/primitives-contract.test.ts:55-70、front/app/assets/iconify-subset.test.ts、front/scripts/generate-icon-subset.mjs、front/package.json

<!-- pinned 2026-12-09T14:16:31Z -->

## feed 开关即时保存链 + 数据映射位置
<!-- goal: G3 -->

feed 处理管线开关（全在 FeedDetailEditor.vue:281-358 的 .feed-detail__toggles 里，逐个手写 div.feed-detail__toggle-row，不是数组循环）：
1) AI 总结 mdi:brain → 'article_summary_enabled'（articleSummaryEnabled）
2) 刷新后自动总结 mdi:refresh-auto → 'completion_on_refresh'（completionOnRefresh）
3) 全文抓取 mdi:web → 'firecrawl_enabled'（firecrawlEnabled）
4) AI 打标签 mdi:tag-multiple → 'tagging_enabled'（taggingEnabled）
5) AI 生成检测 mdi:robot-outline → 'ai_detection_enabled'（aiDetectionEnabled，data-testid=feed-toggle-ai-detection[-input]）
每个 AppToggle 都是 `:model-value="!!feed.xxxEnabled"` + `@update:model-value="emit('update-feed', feed.id, '<snake_setting>', $event)"`，无本地 state。

保存链：SettingsSectionFeeds.vue:217 `@update-feed="updateFeedSetting"` → composables/useGlobalSettings.ts:65 updateFeedSetting（setting 是那 10 个 snake_case 名的联合类型）→ stores/api.ts:199 updateFeed → api/feeds.ts:23 updateFeed → 成功后 stores/api.ts fetchFeeds 重新映射。失败只在 useGlobalSettings 里 `feedSaveError` + notify.error，不做本地回退——因为值本来就是受控的（apiStore.updateFeed 从不乐观写本地），toggle 在请求返回前保持旧态。

布局约束：.feed-detail__toggles 是纵向 flex column（:574-580），行 .feed-detail__toggle-row 单个一行（:582-589，12px 14px 内边距，最后一行去 border），外层 .feeds-detail 是 overflow-y:auto 的滚动容器（SettingsSectionFeeds.vue:278-283）——没有固定两列/高度上限，加第 6 行只是变高可滚动。

数据映射位置：feeds 的 snake→camel 在 stores/api.ts:132-155（FeedPayload → RssFeed，含 articleSummaryEnabled/completionOnRefresh/firecrawlEnabled/taggingEnabled/aiDetectionEnabled 默认值），api/feeds.ts 里不做映射；文章的映射在 api/normalizers/article.ts:126 normalizeArticle（ai_content_summary→aiContentSummary、firecrawl_content→firecrawlContent 等），getArticle（api/articles.ts:27）只额外收口 ai_detection_* 四字段。

**引用**：front/app/features/settings/components/FeedDetailEditor.vue:281-358、front/app/features/settings/components/FeedDetailEditor.vue:574-600、front/app/features/settings/components/SettingsSectionFeeds.vue:217,278-283、front/app/composables/useGlobalSettings.ts:65-93、front/app/stores/api.ts:121-164,199-226、front/app/api/normalizers/article.ts:126-152、front/app/api/articles.ts:27-37

<!-- pinned 2026-12-09T14:16:31Z -->

## airouter 契约与 summary 并发（translation 复用面）
<!-- goal: none -->

复用 CapabilitySummary 调翻译的全部硬事实：
- 入口：Router.Chat(ctx, ChatRequest)（router.go:213）；ChatRequest 字段 openai_compatible.go:45-60（Capability/Operation/SessionID/Messages/Temperature/MaxTokens/Metadata/JSONMode/JSONSchema/ThinkingLevel）。只有 Operation 有非空校验（router.go:214-217），无正则/allowlist；ai_call_logs.operation 是 varchar(80)（models/ai_models.go:157）。Capability 空值不报错，走 LoadRouteWithModels 后 ErrRouteNotFound（store_vendor.go:78-93）。
- CapabilitySummary 常量 store.go:20；capability 枚举红线固定七类（docs/reference/flow/ai-summary.md 约束 2）。
- 并发：defaultConcurrency 不含 summary（router.go:28-38）→ resolveConcurrency 回退 3（router.go:148-156）；ai_routes.max_concurrency 可覆盖（models/ai_models.go:58，admin 保存 ai_handler.go:524）。信号量按 capability 存 sync.Map，LoadOrStore 容量固定（router.go:158-162），改配置需重启；acquireSem 只受 ctx 约束（router.go:164-172）。
- 审计字段 models/ai_models.go:155-174；成功行还记 prompt/response_snippet/token_usage（router.go:393-404），LogLocalFailure 补写本地失败（router.go:478+）。
- 结构化输出 opt-in：structured := req.JSONMode && req.JSONSchema != nil（router.go:245）；不设就纯文本。先例：discovery strict rerank 用纯文本 + 应用层解析（discovery_run_service.go:465-476，operation "discovery.recommendation_rerank"）。
- thinking：请求级 > 绑定级 > 模型默认 > medium（thinking.go:36-48）；qwen-chat-template 非 off 显式 enable_thinking=true（thinking.go:74+）。max_tokens 默认 16384（openai_compatible.go:390-394），timeout=vendor.TimeoutSeconds 默认 600s（openai_compatible.go:303-308、store_vendor.go:229-233）。
- 服务装配坑：NewRouter() 构造时捕获 database.DB（router.go:113-121），包级/init 早构造=空 store；AI 判定服务因此 lazy resolve（ai_detection_service.go:120-130）。content completion 用 context.Background() 调 Chat（content_completion_service.go:407），等信号量无超时。
- 先例校验接口：reader/service 的 AIDetectionChatRouter（ai_detection_service.go:84-90）+ fakeAIDetectionRouter（ai_detection_service_test.go:26-48）是唯一可注入的 Chat 接口；ContentCompletionService.router 是具体 *airouter.Router。

**引用**：backend-go/internal/platform/airouter/router.go:28-38、backend-go/internal/platform/airouter/router.go:148-172、backend-go/internal/platform/airouter/openai_compatible.go:45-60、backend-go/internal/platform/airouter/store.go:20、backend-go/internal/platform/airouter/thinking.go:36-63、backend-go/internal/reader/service/content_completion_service.go:396-420、backend-go/internal/reader/service/ai_detection_service.go:84-90

<!-- pinned 2026-12-09T14:28:21Z -->

## 正文就绪路径与 Article 序列化出口（translation 挂点/泄漏面）
<!-- goal: none -->

翻译自动触发与字段泄漏的关键事实（全 backend-go）：
- 内容补全入口 ContentCompletionService.CompleteArticleWithMetadata（content_completion_service.go:103），闸门：feed.ArticleSummaryEnabled（:118-120）、firecrawl_status ∈ {completed,failed}（:127-130，文档红线只写 completed，代码已接受 failed）、重试上限 + claim 乐观锁（:132-157、455-486）。内容优先级：firecrawl_content → htmltext.PlainTextAll(content) → description（:172-189）。成功落库后可选 enqueue retag（:201-223）。
- 自动扫描：ListReadyArticles(50)（:228-250）= firecrawl_status IN(completed,failed) + feeds.article_summary_enabled + completion_on_refresh + summary_status ∈ {incomplete, pending−stale}。job 注册 runtime.go:256-265（key content_completion、60s、PauseAware(analysispause.IsPaused=用户暂停||AI 健康未就绪)、job 内串行 ≤50 → 并发 1）。firecrawl job runtime.go:309-320（300s、3 worker、非 PauseAware，job_firecrawl.go:24）。
- 标记侧四处：buildArticleFromEntry 两分支（feed_service.go:404-431）、job_firecrawl 成功（job_firecrawl.go:226-240）、终态失败（:194-198）；手动 /content-completion/articles/:id/complete（content_completion_handler.go:63-99）同步执行；手动 /firecrawl/article/:id（firecrawl_handler.go:24-118）只置 completed+summary_status=incomplete；refreshExistingArticle 内容变更后重走链（feed_service.go:220-300）。
- 状态值无常量：summary_status "complete|incomplete|pending|failed"（models/article.go:55 default:complete），firecrawl_status "pending|processing|completed|failed"（+ legacy "waiting_for_firecrawl"/"blocked"，job_blocked_article_recovery.go:20）。
- Article 序列化出口只有 ToDict（models/article.go:90-124）与 ToListDict（:130-153）。ToDict 使用者：详情 GET /api/articles/:id（article_handler.go:421）、PUT /api/articles/:id（:566）、版块文章 GET /api/semantic-boards/:id/articles（board_match_handler.go:225-233 查询 articles.*，:329 ToDict）。ToListDict 只用于 GET /api/articles（article_handler.go:308，列集 articleListColumns :31）。搜索是独立投影 ArticleSearchRow/articleSearchSelect（search/repository.go:44-72）+ camelCase map（search/handler.go:329-350），不含新列。
- 其它消费者全部窄列/窄 DTO：story_signals_repository.go:38-46（id/feed_id/pub_date/created_at/link）、daily_report_repository.go:582（id/link）、margin_notes_repository.go:585-599（全行但只用 title+正文做 prompt）、daily_report_orchestrator.go:494-512（内联 row）、dataenrichment/signal_sources.go:124-135（显式列）；WS hub 所有消息 DTO 无文章行（platform/ws/hub.go:41-102）。→ 没有直接 json.Marshal(GORM Article) 的端点。
- 归档：CleanupOldArticles 只置 archived=true + 删 reading_behaviors（feed_service.go:349-385），文本字段永久保留；refreshExistingArticle 对 archived 行直接 return（:247-252）。
- feeds 无 updated_at（models/feed.go:9-38），无法表达「开关开启时刻」；扫描式自动翻译会把历史文章一起翻。

**引用**：backend-go/internal/reader/service/content_completion_service.go:103-250、backend-go/internal/reader/service/feed_service.go:404-431、backend-go/internal/admin/scheduler/job_firecrawl.go:194-240、backend-go/internal/models/article.go:36-153、backend-go/internal/tagmanagement/handler/board_match_handler.go:225-233、backend-go/internal/reader/handler/article_handler.go:26-32、backend-go/internal/reader/search/repository.go:44-72

<!-- pinned 2026-12-09T14:28:21Z -->

## 翻译 UI 真实落点：状态与手动操作在 ArticleStatusMenu，预览面板有「禁横幅」锁测试
<!-- goal: none -->

change add-feed-auto-translate 的 ui-design/tasks 把前端落点写成 ArticleContentPreviewPanel.vue「工具行/标题区」+「翻译本篇按钮」，与现状不符：

- ArticleContentPreviewPanel.vue（front/app/features/articles/components/）只保留阅读信息架构：kicker → meta → 标题 → 标签行(含唯一存活操作「手动打标签」AppButton) → 导语 → 题图 → .ai-block AI 整理稿 → .article-body。文件头注释（:17-19）写明「处理状态横幅/手动按钮行/内容源切换卡已迁入 ArticleStatusMenu（redesign-reading-pane D3/D4）」；ArticleContentPreviewPanel.test.ts:186-196 有锁测试断言面板**不再渲染** processing banner / manual action row / content source toggle——往面板加「翻译本篇」按钮或译文切换区会直接踩锁 + reading 红线 7。
- 真实落点：ArticleContentToolbar.vue（<header class="article-header">，在正文滚动容器之外）里的 ArticleStatusMenu.vue——(a) 四态状态图标 + AppPopover 处理详情浮层（抓取/总结/标签三行）；(b) ⋯ AppDropdownMenu 手动操作（手动抓取全文/生成 AI 总结/手动打标签，按 feed 能力显隐、同一时刻至多一个、进行中禁用+加载）；(c) ⋯ 菜单 #source 槽（:355-376）的内容源二选一：AppButton variant=ghost size=sm 组 + role="group" + .asm-seg/.asm-seg-on，仅双源可用时出现。
- 对应主契约：openspec/specs/reading-article-pane/spec.md「处理状态以工具栏单图标加详情浮层呈现」「手动操作与内容源切换收进更多菜单」。翻译应落为：⋯ 菜单第 4 个手动操作「翻译本篇」+ #source 槽新增「译文」选项（有译文才出现）+ 状态图标/处理详情浮层加「翻译」行；错误走菜单内行内提示。
- 现有测试文件：ArticleStatusMenu.test.ts、ArticleContentToolbar.test.ts、ArticleContentView.test.ts（都在同目录）。互斥单选语义控件 AppSegmentedControl 只用于设置/侧栏，阅读链 0 处使用——译文选项跟随同组既有 AppButton 形态即可，别新开控件形态。
- 宿主：ArticleContentView 被 FeedLayoutShell.vue:702（阅读页右栏）与 features/tags/components/ArticlePreviewModal.vue:244（tags/日报/搜索页预览弹窗）共用，改动有两处回归面。
- Article 类型（types/article.ts:16-53）无任何 translation 字段；normalizeArticle（api/normalizers/article.ts:126-152）被 7 处调用，是 camelCase 映射唯一落点（红线 1）；useArticleContentView.ts mergedArticle(:110-124) 固定字段集、文章切换重置清单(:344-365) 必须把译文状态加进去，否则串文。

**引用**：front/app/features/articles/components/ArticleStatusMenu.vue、front/app/features/articles/components/ArticleContentToolbar.vue、front/app/features/articles/components/ArticleContentPreviewPanel.vue、front/app/features/articles/components/ArticleContentPreviewPanel.test.ts、front/app/features/articles/composables/useArticleContentView.ts、front/app/api/normalizers/article.ts、openspec/specs/reading-article-pane/spec.md

<!-- pinned 2026-12-09T14:32:21Z -->

## airouter 调用契约：summary 信号量共享 3 位、无超时、thinking 继承、截断算成功
<!-- goal: none -->

翻译复用 summary capability（D3）时要盯的代码事实（backend-go/internal/platform/airouter/）：

- Router.Chat(ctx, ChatRequest)（router.go:213）；ChatRequest（openai_compatible.go:45-60）含 Capability/Operation/Messages/Temperature/MaxTokens/Metadata/JSONMode/JSONSchema/ThinkingLevel；ChatResult（:64-73）含 Content/Usage/AttemptCount 等，**不含 finish_reason**。
- Operation 只校验非空（router.go:214-217），无命名正则/allowlist；ai_call_logs.operation varchar(80)。惯例 `<域>.<snake_case 动作>`：reader.content_completion、tagmanagement.ai_detection、discovery.recommendation_rerank。翻译建议 `reader.article_translate`。「复用 capability + 新 operation、不新增枚举」有红线级先例（ai-summary 约束 19）。全仓无翻译先例。
- 信号量按 capability 存 sync.Map（router.go:158-162），默认表（:28-38）无 summary → 回退 **3**（:148-156）；ai_routes.max_concurrency 默认 0。翻译用 CapabilitySummary 就与摘要共用 3 个位；acquireSem 只认 ctx 无超时（:164-172），content_completion 用 context.Background()（content_completion_service.go:407）——翻译占满会让摘要 job 悬挂（不是失败）。桶容量进程内首次调用固定（LoadOrStore），改配置需重启。缓解：翻译 worker 自限并发 1 + 每次 Chat 带 context.WithTimeout。
- ThinkingLevel 四级解析 请求级优先（thinking.go:36-48）；不设则继承 qwen 的 enable_thinking=true（:74+）——翻译应显式传 off（红线 17 要求显式评估）。
- JSONMode 需 JSONMode && JSONSchema 才启用（router.go:245）；不开即纯文本。译文走纯文本，参考 cleanSummaryMarkdown 剥代码围栏容错（fallback.go:137-144），别开 JSONMode（触发 4xx 三档降级链）。
- max_tokens 默认 16384（openai_compatible.go:390-394），content completion 传 16000；Router 只把**空**响应当失败（router.go:143-147）——被 max_tokens 截断的非空译文会以 success 落库。长文必须分段 + 完整性校验（可用 Usage.completion_tokens ≥ maxTokens 判截断）。
- vendor 超时默认 600s（store_vendor.go:229-233）。
- 摘要调用样板：content_completion_service.go:396-420（MaxTokens 16000、Operation reader.content_completion、CapabilitySummary）。router 注入接口先例：reader/service/ai_detection_service.go:84-90 AIDetectionChatRouter + lazy resolveRouter()(:120-130) + fakeAIDetectionRouter（ai_detection_service_test.go:26-48）——翻译服务单测照抄，别绑具体 *airouter.Router，也别复用 content_completion_handler 的包级单例/legacy AIService 回退路径（content_completion_handler.go:31-61），与 D3「只走 airouter」不一致。
- 审计：每次尝试写 ai_call_logs（models/ai_models.go:155-174），prompt 截 20000 / snippet 截 10000 runes，7 天清理。

**引用**：backend-go/internal/platform/airouter/router.go、backend-go/internal/platform/airouter/openai_compatible.go、backend-go/internal/platform/airouter/thinking.go、backend-go/internal/reader/service/content_completion_service.go、backend-go/internal/reader/service/ai_detection_service.go

<!-- pinned 2026-12-09T14:32:21Z -->

## Article 序列化面：列表窄投影安全，ToDict 被详情/PUT/版块列表三处共用
<!-- goal: none -->

新增 articles.translated_* 列的传播面（backend-go/internal/reader）：

- 列表 GET /api/articles 用显式窄投影常量 articleListColumns（handler/article_handler.go:26-32）+ 逐行 ToListDict(excerpt)（:308；models/article.go:130-153）——新列不加就不出现。reading 红线 9：列表行字段集不变是回归红线；translation_status 若要进列表须显式加列（ai_detection_status 先例），译文正文永不进列表。
- 搜索 GET /api/search 独立 ArticleSearchRow + camelCase map（search/repository.go:44-72、handler.go:329-350），按 title/description LIKE——**译文不可搜**。
- 唯一共享放大器是 Article.ToDict()（models/article.go:90-124），被三处共用：详情 GET /api/articles/:id（article_handler.go:395,421）、PUT /api/articles/:id（:495,566，每次点已读/收藏整包返回）、版块文章列表 GET /api/semantic-boards/:id/articles（board_match_handler.go:225-233,329）。把 translated_content 加进 ToDict 会让版块列表与 PUT 响应都带上整篇译文。建议：translated_content 只进详情响应独立分支（ToDictWithTranslation 或详情 handler 追加）；小字段 translated_title/translation_status/translation_error/translated_at 可进 ToDict。
- 详情响应是显式 map、snake_case、时间 FormatDatetimeCSTPtr（models/utils.go:9-19）；查询 loadArticleWithTagCount（article_handler.go:38-47）取 articles.*。
- excerpt 算法（handler/article_excerpt.go）不看译文。WS 推送全是窄 DTO（platform/ws/hub.go:41-102）；日报/信号抽取显式列，不受影响。
- 归档：CleanupOldArticles（service/feed_service.go:349-385）只置 archived=true，文本字段永久保留；refreshExistingArticle 对归档行直接 return（:247-252）——译文无需清理逻辑，归档行不会被自动翻译（扫描应过滤 archived=false），手动翻译按 ID 不受归档过滤。
- cmd/dump-sanitizer/tables.go:101-114 的 articles 列白名单不会自动含新列。

**引用**：backend-go/internal/reader/handler/article_handler.go、backend-go/internal/models/article.go、backend-go/internal/reader/handler/board_match_handler.go、backend-go/internal/search/repository.go

<!-- pinned 2026-12-09T14:32:21Z -->

## 正文就绪路径与自动翻译闸门：扫描式 1 job 即可，但缺「开关开启时刻」与 lease
<!-- goal: none -->

自动翻译触发（design D4）落地事实（backend-go/internal/reader/service、internal/app/runtime.go）：

- 「正文就绪」全路径 6 条：① 无 firecrawl 的 RSS 入库 buildArticleFromEntry 直接 FirecrawlStatus=completed（feed_service.go:404-431）；② firecrawl 成功 → completed + summary_status=incomplete（job_firecrawl.go:226-240）；③ firecrawl 终态失败 → failed（:194-198）；④ 手动抓全文 POST /api/firecrawl/article/:id（firecrawl_handler.go:74-118）；⑤ 手动补全 POST /api/content-completion/articles/:id/complete 同步执行（content_completion_handler.go:63-99）；⑥ refreshExistingArticle 内容变更重走 ①②③（feed_service.go:220-300）。
- 代码口径的正文就绪 = firecrawl_status IN (completed, failed)（content_completion_service.go:127-130、ListReadyArticles :228-250）；文档 content-enrichment 约束 2 仍写「只 completed」，已落后于代码。
- 扫描式（D4 字面）：1 个 job + 1 条查询（auto_translate=true AND firecrawl_status IN (completed,failed) AND archived=false AND 无有效译文）即可覆盖 ①–⑥，无需碰 4 个标记点；标记式（像 AI 判定 content-enrichment 约束 16）需 4 处写入点。design 必须钉死一种。
- 扫描式缺口 A：feeds 无 updated_at、无「开关开启时刻」列（models/feed.go:9-38 只有 created_at）→ 纯扫描 = 开开关即全量回填历史文章，违背「仅开关后新文章自动」。需加 auto_translate_enabled_at（扫描条件 articles.created_at >= 它）或改标记式。
- 扫描式缺口 B：不能照抄 ListReadyArticles 的双开关（article_summary_enabled && completion_on_refresh），翻译只看 auto_translate。
- 缺口 C：design 只有 translated_at，无 started/lease；队列 worker 崩溃会留永久 pending/processing。summary 有 summary_processing_started_at + 32min stale 重领（claimArticleForCompletion :455-486 乐观锁条件 UPDATE）+ 启动收敛 runtime.go:69-105。
- 缺口 D：翻译是 LLM 分析类 job，须 PauseAware（analysispause.IsPaused，platform/scheduler/pause.go:20-33）；content_completion job 先例 runtime.go:256-265（Interval 60s、串行 ≤50 篇）；AI 判定 worker 先例 ai_detection_worker.go:30-36（2s 轮询、batch 8、lease 10min、暂停跳过）。
- 状态枚举无常量、全字面量：summary_status complete(default)/incomplete/pending/failed（models/article.go:55）；firecrawl_status pending/processing/completed/failed（:76）。翻译状态常量放 models（AIDetectionStatus* 先例 article.go:11-20），词表建议对齐 incomplete→pending→complete|failed，别自造 done/processing。
- 补全重试：max_completion_retries 默认 1、按 feed 覆盖、force 跳上限（content-enrichment 约束 4）——翻译重试上限对齐。
- 展示正文优先级 ai_content_summary → firecrawl_content → content → description（约束 1）；补全内容优先级 firecrawl_content → PlainTextAll(content) → description（:172-189）。翻译源取哪一条须在 design 写死，并与摘要完成时机/内容变更失效联动（约束 11：内容未变不得触发处理链）。
- 测试基建：handler 与 service 测试用 glebarez/sqlite 内存库 + AutoMigrate（feed_handler_refresh_interval_test.go:18-27、content_completion_service_test.go:18-72 含 seedSummaryRouteFixture 指向 httptest 假 OpenAI 服务）；PG 专属走 testutil.SetupTestDB（testcontainers，-short 跳过）。

**引用**：backend-go/internal/reader/service/content_completion_service.go、backend-go/internal/reader/service/feed_service.go、backend-go/internal/reader/service/job_firecrawl.go、backend-go/internal/app/runtime.go、backend-go/internal/models/feed.go、backend-go/internal/models/article.go

<!-- pinned 2026-12-09T14:32:21Z -->

## feed 自动翻译开关前端四处落点 + 图标子集必须重生成
<!-- goal: none -->

前端 feed 开关（tasks 4.1）落地事实：

- toggle 逐个手写在 front/app/features/settings/components/FeedDetailEditor.vue:281-358（非配置数组），每行「图标 + label + 描述 + AppToggle」，现有 5 个：AI 总结(mdi:brain, article_summary_enabled) / 刷新后自动总结(mdi:refresh-auto, completion_on_refresh) / 全文抓取(mdi:web, firecrawl_enabled) / AI 打标签(mdi:tag-multiple, tagging_enabled) / AI 生成检测(mdi:robot-outline, ai_detection_enabled, data-testid="feed-toggle-ai-detection")。容器 .feed-detail__toggles 纵向 flex 单列（:574-590），外层 .feeds-detail overflow-y:auto——加第 6 行无布局风险。
- 写法：`<AppToggle :model-value="!!feed.articleSummaryEnabled" aria-label="AI 总结" @update:model-value="emit('update-feed', feed.id, 'article_summary_enabled', $event)" />`。
- 即时保存链：SettingsSectionFeeds.vue:217 @update-feed → composables/useGlobalSettings.ts:65-93 updateFeedSetting → stores/api.ts:199 updateFeed → 成功后 fetchFeeds({per_page:10000}) 重映射；失败只 feedSaveError + notify.error。**受控、无乐观写**：请求返回前开关保持旧态——所谓「失败回退」实际是「值压根没动」，ui-design/spec 措辞应写「受控、保存失败保持旧态并提示」。
- 新 key autoTranslate 四处缺一不可：types/feed.ts UpdateFeedData（:149-154 附近）与 RssFeed 布尔字段（:36-60）、stores/api.ts FeedPayload + updateFeed 参数 + fetchFeeds 映射（:132-155）、useGlobalSettings.ts:65 setting 联合类型。api/feeds.ts 不做 snake→camel 映射，映射在 stores/api.ts。
- 图标：iconify-subset.json（front/app/assets/）186 个 mdi 图标；**mdi:translate / mdi:language / mdi:translate-off 均不在子集**。新增图标名必须跑 `pnpm generate:icons`（scripts/generate-icon-subset.mjs）并把 iconify-subset.json 一起提交，否则 app/assets/iconify-subset.test.ts 变红且运行时回退联网（reading 红线 5）。
- 现有测试：FeedDetailEditor.test.ts、FeedMasterList.test.ts、FeedSourceQualityBlock.test.ts（同目录）——toggle 测试扩 FeedDetailEditor.test.ts；tasks 5.2 的过滤词 `features/feeds` 打不到这些文件。
- 文案：无 i18n，全仓硬编码中文，短句无科普（interaction.md 界面文字三类职责）。

**引用**：front/app/features/settings/components/FeedDetailEditor.vue、front/app/features/settings/components/SettingsSectionFeeds.vue、front/app/stores/api.ts、front/app/types/feed.ts、front/app/assets/iconify-subset.json

<!-- pinned 2026-12-09T14:32:21Z -->

## tag_jobs 表结构 + 部分唯一索引 + claim 机制
<!-- goal: none -->

TagJob 模型：backend-go/internal/models/job_queue.go:35-57（TagJob）/ :60-83（DetectionJob，注释称「骨架与 TagJob 同构」）。
列：id, article_id(index), status(size20,index,default pending), priority(default0,index), attempt_count, max_attempts(default5), available_at(index), leased_at, lease_expires_at(index), last_error(text), feed_name_snapshot(200), category_name_snapshot(100), force_retag, reason(50), created_at(index), updated_at, Article FK OnDelete:CASCADE。
状态枚举 models.JobStatus*：job_queue.go:5-10 pending/leased/completed/failed。
AutoMigrate 注册：internal/platform/database/migrator.go:91。
唯一性不靠 Go tag，靠版本迁移建部分唯一索引：internal/platform/database/tag_job_unique_migration.go:85 `CREATE UNIQUE INDEX IF NOT EXISTS uq_tag_jobs_article_active ON tag_jobs (article_id) WHERE status IN ('pending','leased')`（迁移版本 20261120_0002，建前先合并删重复行 :55-80；非 postgres 直接跳过）。
Claim（repository/tag_job_queue.go:161-231）：单事务三步 —— ①租约过期 leased→pending(清 leased_at/lease_expires_at)；②attempt_count>=max_attempts 的 pending→failed；③`WHERE status=pending AND available_at<=now ORDER BY priority DESC, created_at DESC LIMIT n` 取候选，再逐条条件 UPDATE `WHERE id=? AND status=pending`（attempt_count+1、写租约），RowsAffected==0 即被抢，跳过。无 SKIP LOCKED。
Enqueue（:39）事务内先查活动作业（:125 status IN pending/leased ORDER BY id DESC LIMIT 1），命中则 applyTagJobUpdates（:141：force_retag 只升不降、快照非空才覆盖、reason 以新值为准、priority 不更新），未命中则 insertTagJob（:60）带 ON CONFLICT DO NOTHING + rideTagJobConflict（:101）两试兜底，冲突时按复用处理不报错。
MarkCompleted :232；MarkFailed :243（attempt>=max 才转 failed，否则回 pending 并写 available_at=now+backoff）；Stats :260。

**引用**：backend-go/internal/models/job_queue.go:35、backend-go/internal/tagmanagement/repository/tag_job_queue.go:39、backend-go/internal/tagmanagement/repository/tag_job_queue.go:161、backend-go/internal/platform/database/tag_job_unique_migration.go:85

<!-- pinned 2026-12-09T14:47:22Z -->

## TagQueue worker 生命周期/参数/暂停闸门
<!-- goal: none -->

实现：backend-go/internal/tagmanagement/service/core/tag_queue.go。
单例 GetTagQueue :40，参数 :44-48 —— pollInterval 1s / lease 10min / batchSize 20 / concurrency 10（进程内 semaphore 并发，不是每 job 一个 AI 并发；AI 侧另有 capability 信号量默认 3）。
启动：Start :78 → tryStart :99（DB ping 后 go worker，立即返回）→ 失败时 backgroundRetry :121（30s × 10 次）。注册点：core/workers.go:9 StartAllWorkers ← internal/app/runtime.go:156（StopAllWorkers runtime.go:463）。
主循环 worker :177 —— ticker(1s)；`analysispause.IsPaused()`（:189）为真时 sleep 一个 pollInterval 后 continue，**不 Claim**；否则 processAvailableJobs :243（Claim + 每批 goroutine 池，jobWg.Wait 后再等下一 tick，串行批次）。
processJob :267 —— 取 article → ForceRetag ? RetagArticle : TagArticle → 失败 MarkFailed + failureBackoff(:326：attempt<=1→1min，否则 2^(attempt-1) 分钟封顶 4→16min，再 cap 30min) + broadcastTagFailed；成功 MarkCompleted 后查标签并 broadcastTagCompleted。panic 走 recover → MarkFailed。
优雅停机 Stop :152：close(stopChan) → wg.Wait；worker 收到 stop 后调用 drainRemaining :202（drainTimeout=10s，:23）：**不看 IsPaused**，继续 Claim 并处理，超时把剩余留给下次启动。
启动收敛：internal/app/runtime.go:44 resetStaleStates → :90-99 把 tag_jobs 中 status=leased 全部改回 pending 并清租约（同款还有 firecrawl_jobs :80、detection_jobs :101）；只在 StartRuntime 里跑。

**引用**：backend-go/internal/tagmanagement/service/core/tag_queue.go:40、backend-go/internal/tagmanagement/service/core/tag_queue.go:177、backend-go/internal/tagmanagement/service/core/workers.go:9、backend-go/internal/app/runtime.go:90

<!-- pinned 2026-12-09T14:47:22Z -->

## tag_jobs 入队点全清单与闸门条件
<!-- goal: none -->

全部写 tag_jobs 的入口（除 Enqueue 复用/重试 SQL）：
1) 普通 refresh 新文章：reader/service/feed_service.go:138 → enqueueArticleProcessing :178；:179 FirecrawlEnabled 时改入 firecrawl_jobs 直接返回（不入 tag job）；:190 `if !feed.TaggingEnabled return nil`；:194 Enqueue reason=article_created。
2) 同 link 内容变更（refreshExistingArticle :212）：比对 title/summary/body 有变才更新，:290-298 删旧 article_topic_tags + CleanupOrphanedTags + 重算 tag_count，:310 再走 enqueueArticleProcessing（同一闸门）。
3) Firecrawl 抓取成功（scheduler）：admin/scheduler/job_firecrawl.go:243 `if feed.TaggingEnabled` → :244 Enqueue ForceRetag=true reason=firecrawl_completed；:232 若 ArticleSummaryEnabled&&CompletionOnRefresh 同时把 summary_status 置 incomplete。
4) Firecrawl 终态失败（terminal=attempt>=max）：job_firecrawl.go:195-197 先把 summary_status 置 incomplete 兜底摘要，:199 `if feed.TaggingEnabled` → :200 Enqueue ForceRetag=true reason=firecrawl_failed_fallback。
5) 手动抓取端点：reader/handler/firecrawl_handler.go:98 `if feed.TaggingEnabled` → :99 Enqueue ForceRetag=true reason=manual_firecrawl_completed（且无条件 summary_status=incomplete :93）。
6) 摘要完成：reader/service/content_completion_service.go:213 `if feed.TaggingEnabled` → :214 Enqueue ForceRetag=false reason=summary_completed；此处 Enqueue 失败会 return error（其他入队点多为 warn）。
7) 手动打标端点 POST /api/articles/:article_id/tags：reader/handler/article_handler.go:438 RetagArticleHandler → :462 Enqueue ForceRetag=true reason=manual_api_trigger，**不校验 feed.TaggingEnabled**。
8) 批量重打今日：tagmanagement/handler/tag_queue_handler.go:246 RetagTodayArticles → :265 Enqueue ForceRetag=true reason=retag_today，**不校验 feed 开关**。
9) 队列重试：tag_queue_handler.go:195 RetryTagQueueFailed —— 纯 UPDATE failed→pending（attempt_count 归零），挑每篇 MAX(id) 且该篇无活动作业的行。
10) service 层 TagQueue.Enqueue/EnqueueAsync（core/tag_queue.go:57/:73，reason=article_created）在生产代码里没有调用方，且要求 started=true；实际入队全部绕过它直连 repository.NewTagJobQueue(DB)。
「含摘要先等正文」是软约束而非硬闸门：摘要完成后的入队是 ForceRetag=false，而 tagArticle 在已有标签时直接 return（article_tagger.go:151-156），所以若 firecrawl_completed 那轮已打过标签，summary_completed 这轮是 no-op；只有首轮 job 仍 pending/leased 时 Enqueue 会原地复用（force_retag 保持 true、reason 改写成 summary_completed），才可能延迟到摘要后执行。

**引用**：backend-go/internal/reader/service/feed_service.go:178、backend-go/internal/reader/service/feed_service.go:310、backend-go/internal/admin/scheduler/job_firecrawl.go:199、backend-go/internal/admin/scheduler/job_firecrawl.go:243、backend-go/internal/reader/service/content_completion_service.go:213、backend-go/internal/reader/handler/article_handler.go:438、backend-go/internal/reader/handler/firecrawl_handler.go:98、backend-go/internal/tagmanagement/handler/tag_queue_handler.go:265

<!-- pinned 2026-12-09T14:47:36Z -->

## 健康门/暂停语义 + topic_tagging 调用点与 WS 样板
<!-- goal: none -->

健康门与暂停：internal/platform/analysispause/gate.go:55 `IsPaused() = UserPaused() || !aihealth.Healthy()`；PauseReason :63 三值 user_paused / model_unhealthy / user_paused+model_unhealthy；UserPaused 读 ai_settings.analysis_paused（fail-open），健康维度 fail-closed（首探未完成 Healthy()==false）。aihealth.Healthy 在 aihealth.go:130-137（CheckedAt==nil 或 !Healthy 都返回 false）；健康判据只看 coreHealthCapabilities = {embedding, topic_tagging}（aihealth.go:74-78），要求每个 capability 至少一条路由的首位模型 vendor 可达（hasReachableCapability :429）；summary/digest_polish/feed_discovery/ai_detection 等不参与判定。探针启动 runtime.go:145 RunStartupProbe（异步，autoStart）+ :151 StartPeriodicReprobe（默认 60s，degradeFailures=2 去抖）。HTTP 视图 GET /api/ai/health：admin/routes.go:34 → admin/handler/ai_health_handler.go:34（返回 healthy/checked_at/auto_start_models/routes[]，字段 snake_case）；ResolvePrimaryModel 在 airouter/store_vendor.go:196。scheduler.PauseAware（platform/scheduler/pause.go:20）是 JobFunc 版闸门（auto_refresh 不包它，分析类定时任务 runtime.go:241/263/274/300 等才包）。

topic_tagging 调用点与 Operation：
- tagmanagement/service/core/extractor_enhanced.go:148 `tagmanagement.extractor_enhanced`（mono 提取）
- tagmanagement/service/core/extractor_section.go:260 `tagmanagement.extractor_section`（aggregate 分片提取）
- tagmanagement/service/core/tagger.go:397 `tagmanagement.tag_description`
- tagmanagement/service/core/person_metadata_backfill.go:59 `tagmanagement.person_metadata_backfill`
- tagmanagement/service/board/default_llm.go:31 `tagmanagement.board_upgrade_suggest`
- tagmanagement/service/boardhealth/llm.go:104 `tagmanagement.board_health_checkup`
- tagmanagement/service/merge/tag_merge_suggest.go:408 `tagmanagement.tag_merge_suggest`
- tagmanagement/service/entity/resolver.go:326 `tagmanagement.entity_subject.resolve`（常量 secondRoundOperation :78）
- topicgraph/service/story_assign_llm.go:41 `topicgraph.story_assign_classify`
- reader/search/expand.go:81 `article_search_expand`（常量 :30）
- cmd/backfill-fingerprints/main.go:274 `topicgraph.backfill_fingerprint`；cmd/entity-backfill/main.go:254 `tagmanagement.entity_subject.desc`
并发默认值：airouter/router.go:29 `CapabilityTopicTagging: 3`（route.max_concurrency>0 时覆盖，router.go:149）；列默认 0=用默认（models/ai_models.go:58，迁移 postgres_migrations.go:1528 default '0'）。仓库内**没有** topic_tagging 路由的 seed 迁移（无 AIRoute 默认行），最新 Db 绑定是运行时数据。

WS 样板：platform/ws/hub.go:72-77 TagCompletedMessage{type,article_id,job_id,tags[]}、:80-86 TagCompletedItem{slug,label,category,score,icon}、:89-94 TagFailedMessage{type,article_id,job_id,error}；发送 core/tag_queue.go:337-364（json.Marshal → hub.BroadcastRaw，hub.go:185）。

feed 侧开关字段：models/feed.go:24-31 —— article_summary_enabled(default false)/completion_on_refresh(default false)/max_completion_retries(3)/firecrawl_enabled(false)/tagging_enabled(**default true**)/ai_detection_enabled(false)。

**引用**：backend-go/internal/platform/analysispause/gate.go:55、backend-go/internal/platform/aihealth/aihealth.go:74、backend-go/internal/platform/airouter/router.go:29、backend-go/internal/platform/ws/hub.go:72、backend-go/internal/tagmanagement/service/core/tag_queue.go:337、backend-go/internal/models/feed.go:28

<!-- pinned 2026-12-09T14:47:36Z -->

## 打标签控制链路全貌（翻译队列照抄的模板）：入队点、claim、worker、暂停判据、WS、路由说明
<!-- goal: none -->

用户拍板：翻译复用打标签的 AI 路由与控制逻辑（capability=topic_tagging；健康门就绪且分析未暂停才执行）。打标签控制链路事实：

入队点（全部直连 repository.NewTagJobQueue(DB)，service 层 TagQueue.Enqueue 无生产调用方）：① 普通 refresh 入库 FeedService.enqueueArticleProcessing（reader/service/feed_service.go:178；:179 feed.FirecrawlEnabled → 改入 firecrawl_jobs 并 return；:190 !feed.TaggingEnabled → return；reason=article_created）；② 同 link 内容变更 refreshExistingArticle（:212；:290-298 删边重建；:310 再走 ①）；③ firecrawl 成功 admin/scheduler/job_firecrawl.go:243（if feed.TaggingEnabled，ForceRetag=true，reason=firecrawl_completed）；④ firecrawl 终态失败 :195-200（reason=firecrawl_failed_fallback，失败只 Warn）；⑤ 手动抓全文 reader/handler/firecrawl_handler.go:98（reason=manual_firecrawl_completed）；⑥ 摘要完成 content_completion_service.go:213（ForceRetag=false，reason=summary_completed；入队失败 return error）；⑦ 手动打标 POST /api/articles/:article_id/tags（reader/handler/article_handler.go:438-492；不校验 feed 开关；ForceRetag=true；入队后再查 status IN (pending,leased) 取 job_id；返回 {success,message,data:{job_id,article_id,status}}）；⑧ 批量 retag_today；⑨ RetryTagQueueFailed（tag_queue_handler.go:195，failed→pending 纯 UPDATE）。「等整理稿」是软的：summary_completed 轮已有标签即 no-op。

表 models/job_queue.go:35-57 TagJob{ID, ArticleID(index), Status(pending/leased/completed/failed), Priority, AttemptCount, MaxAttempts(5), AvailableAt(index), LeasedAt, LeaseExpiresAt(index), LastError, FeedNameSnapshot, CategoryNameSnapshot, ForceRetag, Reason(size 50), Created/Updated; Article FK OnDelete CASCADE}。活跃唯一靠版本迁移部分唯一索引 uq_tag_jobs_article_active ON tag_jobs(article_id) WHERE status IN ('pending','leased')（platform/database/tag_job_unique_migration.go:85，版本 20261120_0002，非 postgres 跳过）。AutoMigrate 注册 platform/database/migrator.go:91。

worker internal/tagmanagement/service/core/tag_queue.go：单例 GetTagQueue(:40)，参数 :44-48 poll 1s / lease 10min / batch 20 / concurrency 10；Start :78 → tryStart :99，失败 backgroundRetry :121（30s×10）；注册 core/workers.go:9 StartAllWorkers ← app/runtime.go:156；主循环 worker :177，**analysispause.IsPaused() 在 :189**（真则 sleep 一 tick 不 Claim）；processAvailableJobs :243；processJob :267（失败 MarkFailed + failureBackoff :326：attempt≤1→1min，否则 2^(attempt-1) 分钟，cap 30min + broadcastTagFailed；成功 MarkCompleted + broadcastTagCompleted）；停机 Stop :152 + drainRemaining :202（10s，不看 IsPaused）。启动收敛 app/runtime.go:44 resetStaleStates（:90-99 tag_jobs leased→pending 清租约）。

claim repository/tag_job_queue.go:161-231 单事务三步无 SKIP LOCKED：租约过期 leased→pending → attempt_count>=max_attempts 的 pending→failed → 选 pending AND available_at<=now ORDER BY priority DESC, created_at DESC LIMIT n → 逐行条件 UPDATE WHERE id=? AND status=pending，RowsAffected==0 即被抢先跳过。

暂停判据 platform/analysispause/gate.go:55 `IsPaused() = UserPaused() || !aihealth.Healthy()`（用户暂停读 ai_settings.analysis_paused fail-open；健康维度 fail-closed：首探未完成或 !Healthy 视为暂停）。健康硬条件只两类 capability：embedding + topic_tagging（aihealth.go:74-78 coreHealthCapabilities），各需至少一条路由首位模型 vendor 可达；summary 等不参与。调度任务版闸门 scheduler.PauseAware（platform/scheduler/pause.go:20）。

WS 先例 platform/ws/hub.go:72-94 TagCompletedMessage{type:"tag_completed",article_id,job_id,tags[]} / TagFailedMessage{type:"tag_failed",article_id,job_id,error}；发送 core/tag_queue.go:337-381（json.Marshal → hub.BroadcastRaw）。

topic_tagging 现有 operation：tagmanagement.extractor_enhanced / extractor_section / tag_description / person_metadata_backfill / board_upgrade_suggest / board_health_checkup / tag_merge_suggest / entity_subject.resolve、topicgraph.story_assign_classify、article_search_expand 等；并发默认 3（airouter/router.go:29）；无 seed 迁移，绑定属运行期数据。

路由「能力业务用途说明」是前端硬编码：front/app/features/ai/composables/useAIRoutes.ts routeLabels（topic_tagging='主题提取'）与 routeDescriptions（topic_tagging='标签提取与语义操作（含版块体检评分）'）；后端 ai_routes.description 只是用户可编辑回显字段，无 capability→中文映射。主 spec openspec/specs/ai-capability-routing/spec.md「能力与业务用途绑定」「能力路由 UI 展示业务用途说明」要求文案与后端实际调用方一致——翻译接入需加 delta 并改 useAIRoutes.ts + AIRouterCapabilityRoutes.test.ts。

照抄做翻译队列的坑：① 部分唯一索引按 article_id，多语言并存需含 lang；② tag_jobs 无 feed_id（只有名字快照，RefreshFeed 会覆盖 feed.Title）——翻译作业建议存 feed_id；③ 想确定性地等整理稿须自己加硬判据；④ 内容变更失效语义要自己定（打标靠删边+ForceRetag）；⑤ 空结果语义不同（打标 0 标签算成功，译文空/原样回显必须算失败）；⑥ 重试只有 job 级（max_attempts 5 + 退避），新表必须登记 admin/scheduler/job_log_cleanup.go:57-79 cleanQueueJobsStatus（failed 30 天/完成 24h）与 reader/repository/repository.go:349-357 articleDependents；⑦ 与打标共享 topic_tagging 3 并发桶；⑧ 手动/批量端点不校验 feed 开关是既有不一致，翻译端点要显式定。

**引用**：backend-go/internal/reader/service/feed_service.go、backend-go/internal/models/job_queue.go、backend-go/internal/tagmanagement/service/core/tag_queue.go、backend-go/internal/reader/repository/tag_job_queue.go、backend-go/internal/platform/analysispause/gate.go、backend-go/internal/platform/database/tag_job_unique_migration.go、front/app/features/ai/composables/useAIRoutes.ts

<!-- pinned 2026-12-09T14:53:34Z -->
