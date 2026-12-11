<!-- complexity: complex -->
<!-- ui-impact: minor -->
<!-- constraint-domains: content-enrichment, ai-summary, reading -->

## Why

订阅源文章常把关键信息放在图片里——模型价格/额度表、配置与报错截图、图表、公告配图中的文字等。现有抓取与 AI 打标签、摘要、新闻增强只消费纯文本与正文 HTML，图片内的文字和数据不会进入 tagger/summary 输入，导致标签漏判、摘要缺信息（用户原话：「有些信息在图片里，就会导致没法被打标签」）。

本地 qwen 系列与统一 AI 路由已经就绪，但当前本地文本端点是纯文本构建、不具备图片输入能力。本 change 把「图片 → 文本」做成**feed 级可选、默认关闭**的视觉富化前置，模型/供应商**复用打标签（topic_tagging）同款本地路由**，不接 DeepSeek 等云端视觉、不新增云端密钥；视觉模型由本地 VL 多模态构建承载（部署前置见 Impact 与 design）。

## What Changes

- 每个 feed 新增「图片视觉富化」开关，**默认关闭**，沿用现有 feed toggle 即时保存模式；关闭时打标签、摘要、增强与抓取路径和现在完全一致（纯文本）。
- 开关开启后，在打标签/摘要之前，对正文图片做筛选与安全下载，调用与 topic_tagging 相同的本地供应商/模型路由通道，由 VL 多模态模型把图片转成可被文本管线消费的文字（OCR、表格、截图与配图描述）。
- 图片解析文本独立存储并按图缓存，拼入打标签、AI 摘要、新闻增强的输入；**不覆盖、不删除原文与图片**。
- 闸门与降级：视觉富化受 feed 开关、图片数量/大小上限、端点视觉能力三重闸门控制；端点未部署 VL、不支持图片、下载失败或模型报错时，该篇跳过视觉步骤，打标签/摘要/增强按原纯文本路径继续，**不阻断、不静默吞错**（记录可观测状态与失败原因）。
- 图片下载复用现有 safefetch 出站/SSRF/代理与防盗链处理；不做任意网页截图、不做图片生成、不默认开启、不接云端视觉。
- 非目标：不替换或改造现有纯文本 tagging 默认链路；不做图片生成/编辑；不做浏览器实时截图；不强制批量回填历史文章（开关只影响开启后的新处理，历史可按需重跑）。

## Capabilities

### New Capabilities

- `image-vision-enrichment`: 图片视觉文本化富化能力——feed 开关语义与默认关闭、复用打标签同款本地模型通道与视觉能力前置、正文图片筛选/安全下载、VL OCR/表格/描述文本、独立存储与按图缓存、向 tagger/summary/新闻增强输入的回灌、失败降级与可观测、本地 VL 部署与能力匹配约束。

### Modified Capabilities

- `feed-tagging-control`: 新增一项 requirement——视觉富化作为打标签的可选前置步骤，受独立 feed 开关与端点视觉能力闸门控制；关闭、端点不可用或视觉步骤失败时，`enqueueArticleProcessing` 与 firecrawl 完成回调中的 tagging 仍走原纯文本路径，现有 `tagging_enabled` 字段与语义不变。

## Impact

- 后端：`feeds` 新增视觉富化布尔字段（默认 false）；文章侧新增图片解析文本与视觉处理状态/错误字段（或独立图片文本表 + 状态机，参考现有 firecrawl/summary 状态模式）；在 `reader` 抓取完成与 `tagmanagement` 打标签/摘要/增强之间插入可选 vision 富化步骤；`internal/platform/airouter` 与 openai_compatible 通道支持多模态图片消息与视觉能力判定；图片下载复用 safefetch/出站代理与防盗链；feed 更新 API、队列/并发、缓存与 `ai_call_logs` 记账、降级与重试。
- 前端：订阅源设置新增视觉富化 toggle 与不可用/失败状态提示（复用现有 toggle 与设置工作区，无新页面/导航）；文章预览可展示图片解析文本或处理状态（复用 `ArticleContentPreviewPanel` 一线，minor）。
- 部署与手动操作（重要）：当前本地 `10.11.12.111:8080` llama.cpp 为纯文本构建（未挂视觉投影），**需要用户在该 Windows 模型机部署 VL 多模态模型**（llama.cpp 挂 `--mmproj` 的 Qwen VL 构建，或 Ollama 跑 VL tag），base_url 仍指向同一本地供应商；VL 未就绪前开关开启会走明确的不可用/降级路径，不会让纯文本 tagging 失败。
- 数据与迁移：纯新增字段/表，默认关闭，存量 feed、文章与标签行为不变；图片文本可重算/清空，不影响原文与旧数据降级。
- 文档：`docs/reference/flow/content-enrichment.md`、`docs/reference/flow/ai-summary.md`、`docs/reference/flow/reading.md` 变更溯源，数据库表文档、本地 VL 部署说明与 doc-impact 对账。
