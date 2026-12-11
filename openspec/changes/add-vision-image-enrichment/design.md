## Context

见 proposal.md 的 Why 与 specs/image-vision-enrichment/spec.md、specs/feed-tagging-control/spec.md 的行为契约。已核实的现状：

- feed 处理开关与部分更新模式成熟：`backend-go/internal/reader/handler/feed_handler.go` 中 `TaggingEnabled` 等字段有创建值类型、更新指针 `*bool`、`bodyMap` exists 判定与 `updates` 写入（`tagging_enabled` 见请求结构与更新分支），`feed_create_service.go` 经 opts 透传。新增视觉开关同构。
- 打标签入口与闸门：`backend-go/internal/reader/service/feed_service.go` 的 `enqueueArticleProcessing` 在 `!feed.TaggingEnabled` 时跳过；firecrawl 全文回调（`backend-go/internal/reader/handler/firecrawl_handler.go`）与正文补全（`content_completion_service.go`）也各有 `TaggingEnabled` 检查。视觉富化作为 tagging 前置，闸门与降级接在这一层。
- AI 调用统一走 airouter：`backend-go/internal/platform/airouter/router.go` 的 `Router.Chat(ctx, ChatRequest)` 按 `Capability` 解析路由/供应商/降级/记账；tagging 调用范例见 `backend-go/internal/tagmanagement/service/board/default_llm.go`（`CapabilityTopicTagging` + `[]airouter.Message{{Role,Content}}`）。当前消息为纯文本：`openai_compatible.go` 的 `Message.Content string`、`ChatRequest.Messages []Message`，wire 侧 `fallback.go` 的 `openAIMessage.Content string`。
- 图片安全下载可复用 `backend-go/internal/platform/safefetch/safefetch.go` 的 `Fetch(ctx, rawURL, Options) (*Result, error)`（SSRF/IP 策略、私网拦截、超时、代理通道、ContentType）；正文图片地址来自 RSS/正文 HTML（`rss_parser.go` 的 `extractContent`/`extractItemImage` 与懒加载/相对路径需规范化），前端已有图片代理与 `Base64-Image-Removed` 处理。
- 本地模型：topic_tagging 路由当前绑定本地 qwen 供应商（`10.11.12.111` llama.cpp OpenAI 兼容端点），该端点现为纯文本构建（无视觉投影）；视觉需本地 VL 承载，属用户手动部署前置。

约束：视觉只走本地 VL、不接云端/DeepSeek；feed 级默认关；复用打标签同款本地模型路由与供应商；视觉不可用或失败必须降级为纯文本，不阻断 tagging/摘要/阅读；图片不出本地。

## Goals / Non-Goals

**Goals:**

- feed 级 `vision_enrichment_enabled` 开关，默认 false，复用现有 toggle/部分更新/即时保存。
- 开启且本地 VL 可用时，在 tagging 前把正文图片经本地 VL 转成文字并回灌 tagging（及可复用的摘要/增强）输入；图片文本独立存储、按图缓存。
- 多模态消息向后兼容扩展 airouter；视觉调用复用 topic_tagging 本地路由、供应商、记账与降级。
- 三重闸门（视觉开关、tagging_enabled、视觉能力）+ 失败/不可用纯文本降级；safefetch 安全下载与限量。

**Non-Goals:**

- 不接 DeepSeek/云端视觉、不新增云端 key；不做图片生成/编辑/浏览器截图。
- 不改变纯文本 tagging 默认链路与 `tagging_enabled` 语义；不默认开启、不批量回填历史。
- 不自动在模型机部署 VL；不做翻译（属 `add-feed-auto-translate`）。
- 首版不覆盖已被前端/清洗移除的 base64 内嵌图（以外链 http(s) 正文图为主）。

## Decisions

### D1. 视觉开关作为 feed 独立布尔字段，复用部分更新契约

- **结论**：`feeds` 新增 `vision_enrichment_enabled`（bool，默认 false），加入创建/更新请求、opts 透传与 `bodyMap`/`updates`，前端复用设置 toggle。
- **落点**：backend-go/internal/reader/handler/feed_handler.go
- **取舍**：被否的"复用 tagging_enabled 兼作视觉开关"会把"是否打标签"和"是否做昂贵视觉识别"耦合，无法单独关闭视觉；独立字段与 firecrawl/ai_detection 等增强开关一致。

### D2. 图片文本独立存储并按图缓存，文章保留视觉处理状态

- **结论**：新增图片文本结果（按 article + 图片标识唯一，存 url、OCR/表格/描述、模型、状态、时间）与文章视觉状态/错误字段；多图与幂等缓存用独立结果存储，参考现有作业/结果仓储模式，而不是把所有图片文本塞进单个大文本列。
- **落点**：backend-go/internal/models/article.go
- **取舍**：被否的"全部拼进 articles 单个 text 字段"难以按图去重/缓存/重算与失败重试；独立结果 + 状态字段与 firecrawl_content、detection/firecrawl 作业队列的既有状态模式一致，且不写回原文 content/description。

### D3. airouter 消息支持可选多模态部分，纯文本路径保持不变

- **结论**：扩展消息结构以支持 `image_url`/图片 base64 等内容部分（OpenAI 兼容多模态 wire），保留 `Content string` 纯文本用法与现有序列化；wire（含 fallback 通道）同步支持，纯文本调用方零改动。
- **落点**：backend-go/internal/platform/airouter/openai_compatible.go
- **取舍**：被否的"把 Content 直接改成 interface{} 全量重构"会触及所有调用方与测试、风险大；可选多模态部分 + 向后兼容 marshal 只在视觉请求带图片，普通 Chat/Embed 路径不变。

### D4. 视觉调用复用 topic_tagging 本地路由，能力前置 + 纯文本降级

- **结论**：视觉富化服务以 `CapabilityTopicTagging` 调 `Router.Chat`（与 default_llm.go tagging 调用同款路由/供应商/记账/并发），消息在文本外带图片部分；发送前判定端点视觉能力，纯文本/未部署 VL 或模型报错时跳过视觉并让 tagging 走原纯文本输入。
- **落点**：backend-go/internal/tagmanagement/service/board/default_llm.go
- **取舍**：被用户明确否决的"新增独立 vision 云端路由/DeepSeek 视觉"带来云端费用与 key、数据外发；复用打标签本地模型通道最符合"走打标签一样的模型"，唯一前置是该本地端点由 VL 构建承载（见 Migration），应用层不新增供应商。

### D5. 视觉作为异步前置增强与三重闸门，不在抓取同步链路内联

- **结论**：在文章正文就绪后的处理/入队层（`enqueueArticleProcessing`、firecrawl 全文回调、正文补全回调一线）按 `vision_enrichment_enabled` + `tagging_enabled` + 视觉能力决定是否先跑视觉；视觉失败/不可用不阻断 tagging 与文章处理，状态可见、可重试。
- **落点**：backend-go/internal/reader/service/feed_service.go
- **取舍**：被否的"RSS 抓取同步内联逐图识别"会因本地 VL 耗时/超时拖慢入库，且在纯文本端点上必然失败；异步前置 + 闸门 + 降级与现有 firecrawl/completion/detection 作业模式一致，失败面被限制在增强步骤。

### D6. 图片提取规范化与 safefetch 安全下载

- **结论**：从正文 HTML/Markdown 提取内容图片，还原 data-src/srcset 与相对地址、过滤 icon/头像/占位/重复并限量；下载统一走 `safefetch.Fetch` 的 IP/SSRF/私网/超时/代理/ContentType 策略与防盗链处理。
- **落点**：backend-go/internal/platform/safefetch/safefetch.go
- **取舍**：被否的"无校验 http.Get 或直接用前端图片代理地址"缺少 SSRF/私网/防盗链/大小与超时防护；复用出站策略与候选可用性检测同一通道（unify-outbound-egress），安全边界一致。

### D7. 迁移默认关闭、不回填，VL 部署为用户手动前置

- **结论**：新增列/表默认关闭且可空，AutoMigrate 不回填历史、不默认开启；本地 VL 模型由用户在模型机部署，系统不自动安装。
- **落点**：backend-go/internal/models/feed.go
- **取舍**：被否的"迁移后默认开启/批量回填/自动拉取 VL"会在 VL 未就绪时产生失败与本地算力突增，并替用户做模型部署决定；默认关 + 手动 VL 前置 + 降级提示把部署时机与算力交给用户。

## Risks / Trade-offs

- [纯文本端点收到图片消息返回 400] → 发送前视觉能力判定 + 失败降级；VL 就绪前视觉不生效但 tagging 纯文本成功，状态明确提示不可用。
- [本地 VL 显存/速度有限、多图耗时] → 每篇图片数/大小/超时上限、异步作业、按图缓存、复用 airouter 每能力并发信号量与调度暂停。
- [防盗链/大图/格式差异与 base64 内嵌图] → safefetch 带 Referer/UA、ContentType 与大小校验；懒加载/相对地址规范化；base64 图当前被 `Base64-Image-Removed` 清理，首版覆盖外链正文图（commandcode/opencode 等均为 http(s) 图床），base64 支持留待后续。
- [多模态消息改造影响纯文本 airouter] → 可选内容部分 + 兼容序列化，现有 Message/ChatRequest 调用与测试不变，新增多模态单测。
- [图片文本回灌改变标签结果] → 仅在开关 + VL 可用时生效，结果缓存可重算，视觉失败自动回退原纯文本 prompt，不污染原文。
- ["同款 tagging 模型"当前为纯文本与 VL 的矛盾] → 复用同一本地供应商/路由/通道与记账，实际承载模型需为 VL 构建（部署前置）；不新增云端，不改变路由选择代码路径。

## Migration Plan

1. 后端发布：AutoMigrate 增加 `feeds.vision_enrichment_enabled`（默认 false）、图片文本结果表与 articles 视觉状态可空列；不回填历史、不默认开启；旧二进制不读新列，回滚安全。
2. **用户手动部署本地 VL（关键前置）**：在模型机（`10.11.12.111` Windows）以 VL 多模态构建提供 OpenAI 兼容端点，二选一——① llama.cpp 加载 Qwen VL GGUF 并挂 `--mmproj`（可沿用 8080 端口/`--host 0.0.0.0`，base_url 不变，刷新模型清单启用 VL 模型）；② 同机另起 VL 运行时（Ollama VL tag 等）新端口，在 AI 供应商/模型清单启用并把 topic_tagging 路由绑定到该 VL 模型。VL 未就绪前开启视觉开关只显示不可用/降级，纯文本 tagging/摘要/阅读不受影响。
3. 前端构建并静态部署（`bash scripts/dev/deploy-frontend.sh`）。
4. 回滚：关闭视觉开关即可停止新作业；新增表/列保留不影响旧版；VL 端点可继续作为纯文本模型使用（视觉自动跳过）。
5. 汇报：默认关闭、图片不出本地、无云端费用；需要用户做的只有"逐 feed 开开关"与（要用视觉时）部署本地 VL；图片文本可重算/清空，不影响原文与旧数据。

## Open Questions

无。VL 在模型机的具体承载拓扑（同端口替换或独立端口/运行时）是部署期二选一，不改变本 change 的 spec 契约、方案边界或任务拆分。
