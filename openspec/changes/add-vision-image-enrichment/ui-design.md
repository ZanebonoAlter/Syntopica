<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 入口与变更

- **订阅源设置**：在现有 feed 处理管线 toggle 组中新增「图片视觉富化」开关，默认关闭，复用 `AppToggle` 行内开关与即时保存；开关旁/详情内对「视觉模型不可用（本地未部署 VL）」给出内联状态提示，不新增页面、弹窗或导航。
- **文章预览**：视觉处理状态与解析出的图片文本在现有文章预览/处理状态区（`ArticleContentPreviewPanel.vue` 一线）以内联状态或可展开文本呈现，复用现有面板、状态组件与 markdown 容器，不新增 dialog/drawer。
- 全部为既有结构内的控件与状态扩展（minor），无信息架构、布局模式或导航变化。

## 受影响状态

- **loading**：视觉富化处理中在文章处理状态区显示进行中（复用现有文章处理状态轮询），不阻塞原文阅读。
- **empty**：feed 开关关闭或文章无正文图片时，不显示视觉状态/图片文本区块。
- **error / 不可用**：本地端点为纯文本或未部署 VL、图片下载/识别失败时，内联提示原因并允许重试；**打标签与摘要仍按纯文本成功**，不出现阻断式错误弹窗或卡死状态。
- **success**：视觉文本生成后在预览可查看，标签/摘要已利用该文本；feed 开关保存沿用现有 toggle saving/saved/失败回退。

## 复用组件与布局模式

- 控件复用 `AppToggle`、`AppButton` 与设置工作区 feed 卡片/详情；布局沿用 workspace/contained 设置区与 reader/content-panel 预览面板，不新增自由宽度或 dialog 尺寸档。
- 视觉状态/文本为预览面板内 `panel` + `inline-edit`，不引入新 layout mode、不新增弹窗/抽屉。
- 图片文本复用现有 markdown 渲染与图片代理；开关字段与保存复用 feed 部分更新（`PATCH /api/feeds/:id`）。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| V1 | 图片视觉富化为 feed 设置行内 toggle，默认关闭、即时保存 | inline-edit | 不默认开启；不新增视觉专属页面/向导弹窗；不接云端视觉供应商选择 | pinned |
| V2 | 视觉不可用/失败只内联提示并降级，打标签纯文本继续 | panel | 不弹阻断错误；不使 tagging/摘要失败；不静默吞掉状态（须可见原因） | pinned |
| V3 | 图片解析状态与文本在现有预览/处理状态区展示 | panel | 不新增 dialog/drawer/导航；不覆盖或删除原文与图片 | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 视觉富化开关 | 表.feeds.vision_enrichment_enabled / api `PATCH /api/feeds/:id` | 新增 bool，默认 false；复用 feed 指针字段 + bodyMap 部分更新 |
| 图片解析文本 | 表.article_image_texts（article_id + 图片标识、url、ocr/描述/表格文本、模型、状态、时间） | 本地 VL 派生结果，独立存储，不写回原文 content/description |
| 视觉处理状态/错误 | 表.articles.vision_status、vision_error（或现有处理状态/作业队列） | 派生状态，供预览 loading/error/success、降级与重试 |
| 视觉模型调用 | 派生 topic_tagging 本地路由（airouter `CapabilityTopicTagging`）/ ai_call_logs | 复用打标签同款本地供应商与记账，不新增云端 key |
| 预览展示数据 | api `GET /api/articles/:id` | 文章详情在现有字段上增加视觉状态/图片文本 |

## 明确不做

- 不接入 DeepSeek 或任何云端视觉模型/API key（视觉只走本地 VL）。
- 不做图片生成、图片编辑或浏览器实时截图。
- 不默认开启视觉富化，不批量回填历史文章。
- 不新增视觉专属页面、弹窗、抽屉或导航。
- 不在本地 VL 不可用时让打标签/摘要失败或阻断阅读。

## State Matrix

minor 只列受影响状态：开关保存中/保存失败回退；视觉处理中；无图/开关关闭的 empty（无视觉区块）；端点不可用或识别失败的 error（内联提示 + 重试，tagging 纯文本成功）；视觉文本就绪 success。原文、标签、摘要既有状态在开关关闭与视觉降级时保持不变。

## Layout Contract

沿用设置工作区与阅读/预览面板现有布局，不新增自由宽度与 dialog 尺寸；视觉状态/文本在预览既有状态与正文区就位，窄屏随现有阅读面板自适应，不改变双视口契约。

## Component Reuse

`AppToggle`（feed 视觉开关）、`AppButton`（重试/展开）、`SettingsSectionFeeds.vue` / `FeedDetailEditor.vue`、`ArticleContentPreviewPanel.vue` 与现有文章处理状态 composable、markdown/图片渲染；不新增基础组件。

## Prototype

无需原型（minor，approval=not-required，prototype=none）：均为既有结构内控件与状态扩展。

## Acceptance

- 后端测试扩展真实文件：`backend-go/internal/reader/handler/feed_handler_refresh_interval_test.go`（`vision_enrichment_enabled` PATCH、默认 false、部分更新）；视觉富化服务、多模态消息构造、降级与缓存测试落在受影响包（`internal/reader/service`、`internal/platform/airouter`、`internal/tagmanagement` 前置接线），用例先行。
- 前端若新增状态展示，扩展 `front/app/features/articles/components/ArticleContentPreviewPanel.test.ts`；开关组件测试随设置区实现补齐。
- 人工/agent-browser 证据在 `openspec/changes/add-vision-image-enrichment/ui-verification/report.md` 建账（实现后创建）：VL 未部署时开启开关的不可用/降级提示且 tagging 纯文本成功；VL 就绪后含图文章图片文本回灌标签；开关关闭无视觉调用。本地 VL 模型部署为用户手动前置（见 design Migration）。
