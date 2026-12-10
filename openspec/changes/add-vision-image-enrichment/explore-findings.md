
## vision-image-enrichment 实现落点、本地 VL 前置与降级
<!-- goal: none -->

change add-vision-image-enrichment 已规划完成并 openspec validate --strict 通过（18 tasks，未实现）。用户决策（原话）：视觉走本地 VL、feed 级可选项默认关、"走打标签一样的模型"；明确不做 DeepSeek key 视觉验证（用户确信云端可用但选择本地）。

关键代码事实与矛盾：
- "同款 tagging 模型"= 视觉服务用 airouter.ChatRequest{Capability: CapabilityTopicTagging} 调 Router.Chat，复用 topic_tagging 路由（ROUTE 2→本地 qwen model 7，vendor 2 = http://10.11.12.111:8080/v1 llama.cpp）、供应商、记账、并发与降级；调用范例 internal/tagmanagement/service/board/default_llm.go:30。不新增云端/vision 路由。
- 硬前置：当前 8080 端点 /v1/models 实测为纯文本 Qwen3.5-4B（capabilities=[completion]，llama.cpp 启动无 --mmproj），看不了图。需用户在 Windows 模型机手动部署 VL（llama.cpp 加载 Qwen VL GGUF + --mmproj，或 Ollama VL），同端口替换或新端口+模型清单启用并把 topic_tagging 路由绑到 VL 模型。VL 未就绪：能力前置判定/失败降级，跳过视觉、tagging 纯文本成功，状态提示不可用，绝不阻断。系统不自动部署、不发云端。

实现落点：
- 开关/字段：feeds 加 VisionEnrichmentEnabled `vision_enrichment_enabled` default false，完全同 tagging_enabled 模式（feed_handler.go Create/Update 指针+bodyMap 约 34/50/228/367-368/381；feed_create_service.go opts 100/240；测试 feed_handler_refresh_interval_test.go）。
- 多模态改造：internal/platform/airouter/openai_compatible.go Message struct（:24 Role/Content string，ChatRequest :45 Messages []Message）需向后兼容支持 image_url/base64 parts；wire 侧 internal/platform/airouter/fallback.go openAIMessage（:33 Content string）同步；纯文本调用/测试不变。
- 前置闸门/降级：internal/reader/service/feed_service.go enqueueArticleProcessing（:178，:190 !feed.TaggingEnabled 跳过）与 enqueue 调用 :138/:310；firecrawl 全文回调 internal/reader/handler/firecrawl_handler.go:98 if feed.TaggingEnabled；正文补全回调 content_completion_service.go:213。三重闸门 vision 开关 + tagging_enabled + VL 能力；视觉失败/不可用→原纯文本 tagging，tagging_enabled=false 不跑视觉。
- 图片：正文 HTML/MD 提取 <img>/data-src/srcset/相对地址、过滤 icon/占位/去重/限量（参考 rss_parser.go extractContent/extractItemImage，封面 ImageURL 单图不够）；下载复用 internal/platform/safefetch/safefetch.go Fetch(ctx,url,Options)（:199，SSRF/私网/超时/代理/ContentType/防盗链）。base64 内嵌图当前被前端 Base64-Image-Removed 清理，首版只覆盖外链 http(s) 图。
- 存储：article.go 加视觉状态/错误字段 + 新增 article_image_texts（article+图片标识唯一，url/OCR/描述/模型/状态/时间）按图缓存幂等，不写回原文；参考 detection_job_queue/firecrawl_job 状态模式。
- 前端：SettingsSectionFeeds.vue/FeedDetailEditor.vue AppToggle + api/feeds.ts；ArticleContentPreviewPanel.vue 视觉状态/图片文本（复用 markdown/图片代理）+ ArticleContentPreviewPanel.test.ts。
- 验证：change-scope.sh 定包（reader/handler、reader/service、reader/repository、models、platform/airouter、platform/safefetch、tagmanagement、app）；前端 vitest --maxWorkers=2；openspec validate add-vision-image-enrichment --strict；doc-impact 域 content-enrichment, ai-summary, reading。

**引用**：backend-go/internal/platform/airouter/openai_compatible.go、backend-go/internal/reader/service/feed_service.go、backend-go/internal/tagmanagement/service/board/default_llm.go、backend-go/internal/platform/safefetch/safefetch.go、backend-go/internal/reader/handler/feed_handler.go、backend-go/internal/models/article.go、backend-go/internal/reader/handler/firecrawl_handler.go

<!-- pinned 2026-12-09T10:22:54Z -->
