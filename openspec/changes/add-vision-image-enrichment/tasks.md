## 1. 数据模型与 feed 视觉开关 API

- [ ] 1.1 在 `backend-go/internal/models/feed.go` 的 `Feed` 增加 `VisionEnrichmentEnabled bool`（`vision_enrichment_enabled`，default false）；在 `article.go` 增加视觉处理状态/错误/时间等可空字段，并新增图片文本结果模型（article_id、图片标识/url、OCR/描述/表格文本、模型、状态、时间，article+图片标识唯一）与注册/AutoMigrate；验证 `go build ./...` 通过、空库与存量库迁移成功且开关默认 false、新表/可空列不影响旧数据。
- [ ] 1.2 在 `backend-go/internal/reader/handler/feed_handler.go` 的创建/更新请求、`feed_create_service.go` opts 透传与 `bodyMap`/`updates` 部分更新中加入 `vision_enrichment_enabled`（指针 `*bool` + exists，对齐 `tagging_enabled`），更新 feed 响应字典；扩展 `feed_handler_refresh_interval_test.go` 覆盖 PATCH 持久化、默认 false、与其它开关部分更新互不影响，验证 `go test ./internal/reader/...` 通过。

## 2. 多模态通道、图片下载与视觉富化服务

- [ ] 2.1 在 `backend-go/internal/platform/airouter/openai_compatible.go`（及 wire 侧 `fallback.go`）向后兼容地支持多模态图片消息部分：保留 `Message.Content string` 纯文本用法，新增可选图片内容（image_url/base64）与兼容序列化，纯文本请求/响应与现有测试不变；新增多模态消息构造与序列化单测，验证 `go test ./internal/platform/airouter/...` 通过。
- [ ] 2.2 新增正文图片提取与规范化：从正文 HTML/Markdown 解析 `<img>`/data-src/srcset/相对地址，过滤 icon/头像/占位/重复并按数量/大小上限截断；下载复用 `backend-go/internal/platform/safefetch/safefetch.go` 的 `Fetch`（SSRF/私网/超时/代理/ContentType/防盗链）；验证提取/过滤/限量与危险目标拒绝的服务级测试通过。
- [ ] 2.3 新增视觉富化服务：以 `CapabilityTopicTagging` 经 `Router.Chat` 调用本地 VL（参考 `internal/tagmanagement/service/board/default_llm.go`），构造文本+图片消息，产出 OCR/表格/描述并写图片文本结果与文章视觉状态；实现视觉能力前置判定、按图/文章缓存幂等、失败与不可用状态、重试/重算；单测覆盖 VL 可用回灌、纯文本端点跳过、坏图/模型错误降级、缓存命中，验证受影响包测试通过。

## 3. tagging 前置闸门与回调接线

- [ ] 3.1 在 `backend-go/internal/reader/service/feed_service.go` 的 `enqueueArticleProcessing` 与文章处理/入队一线接入视觉前置：仅当 `vision_enrichment_enabled` + `tagging_enabled` + 视觉能力可用时先跑视觉并把图片文本纳入 tagging 输入；视觉关闭/不可用/失败时 tagging 走原纯文本路径，`tagging_enabled=false` 时不入队视觉/tagging；验证 `go test ./internal/reader/service/...` 通过。
- [ ] 3.2 在 firecrawl 全文回调（`handler/firecrawl_handler.go`）与正文补全回调（`content_completion_service.go`）的 `TaggingEnabled` 检查处保持同一闸门与降级语义，确保全文就绪后的视觉+tagging 路径与普通抓取一致、失败不阻断回调；扩展/新增回调与降级测试，验证受影响包通过。

## 4. 前端视觉开关与状态

- [ ] 4.1 在 `front/app/features/settings/components/SettingsSectionFeeds.vue` / `FeedDetailEditor.vue` 一线用 `AppToggle` 增加「图片视觉富化」开关与不可用/失败内联提示，接入 `front/app/api/feeds.ts` 的 PATCH 字段与即时保存/回退；验证设置组件测试通过（若该区域无既有测试文件则按现有测试模式新增最小测试）。
- [ ] 4.2 在 `front/app/features/articles/components/ArticleContentPreviewPanel.vue` 与现有文章处理状态 composable 增加视觉处理中/不可用/失败/成功状态与图片文本展示（复用 markdown 渲染与图片代理，不新增弹窗/页面），接入文章详情/视觉状态 API；扩展 `ArticleContentPreviewPanel.test.ts` 覆盖状态展示、失败仍可读原文与纯文本标签，验证 `pnpm test:unit features/articles/components/ArticleContentPreviewPanel.test.ts --maxWorkers=2` 通过。

## 5. 测试

- [ ] 5.1 后端按 `bash scripts/harness/change-scope.sh`（实际改动包：reader/handler、reader/service、reader/repository、models、platform/airouter、platform/safefetch、tagmanagement 接线、app 装配）运行受影响包 `go test`、`go vet`、`golangci-lint run`，期望 ok、无新增 lint；不跑全量 `go test ./...`。
- [ ] 5.2 前端运行 `cd front && pnpm test:unit features/articles/components/ArticleContentPreviewPanel.test.ts features/feeds --maxWorkers=2`（参数不带 `--`）及设置区新增测试，并跑 `pnpm exec nuxi typecheck`、`pnpm lint`，期望通过；不与 build/浏览器自动化并行。

## 6. 文档

<!-- doc-impact: content-enrichment, ai-summary, reading -->

- [ ] 6.1 更新 `docs/reference/flow/content-enrichment.md`（正文图片提取/安全下载/视觉富化与缓存降级）、`docs/reference/flow/ai-summary.md`（多模态消息、复用 topic_tagging 本地路由、视觉能力前置、失败降级与记账）、`docs/reference/flow/reading.md`（feed 视觉开关、预览状态与本地 VL 前置），按 `bash scripts/harness/doc-impact.sh suggest` 预勾选并 `context` 注入的域核对。
- [ ] 6.2 更新数据库表/API 文档（feeds.vision_enrichment_enabled、article_image_texts 与文章视觉状态字段、feed PATCH 字段、视觉状态/重试端点）与本地 VL 部署说明（llama.cpp `--mmproj` 或 Ollama VL、模型清单与 topic_tagging 路由绑定）；实现后 `bash scripts/harness/doc-impact.sh verify` 与 `check-standards.sh` 对账通过。
- [ ] 6.3 归档阶段在 content-enrichment/ai-summary/reading flow 文档补本 change 变更溯源链接（archive 后），并在 `openspec/changes/add-vision-image-enrichment/ui-verification/report.md` 建账人工/agent-browser 验证（含 VL 未部署降级与 VL 就绪回灌两组证据）。

## 7. 验证

- [ ] 7.1 `openspec validate add-vision-image-enrichment --strict`（仓库根）期望 change 校验通过、无 zero-delta/marker/RFC2119 错误。
- [ ] 7.2 后端受影响包 `go test` 与前端受影响 vitest/typecheck/lint 均通过（命令与期望见 5.1/5.2）。
- [ ] 7.3 `cd front && pnpm build` 成功后 `bash scripts/dev/deploy-frontend.sh` 静态部署并健康检查通过；人工/agent-browser 走查：VL 未部署时开开关提示不可用且 tagging 纯文本成功、开关关闭无视觉调用、VL 就绪后含图文章图片文本回灌标签、失败可重试且原文可读，证据记入 `ui-verification/report.md`。
- [ ] 7.4 部署影响核对与汇报：默认关闭、无云端视觉费用、图片不出本地；用户需逐 feed 开开关，要用视觉须在 Windows 模型机手动部署本地 VL；新增表/字段不覆盖原文、可重算清空、旧数据与旧二进制回滚安全。
