## ADDED Requirements

### Requirement: 视觉富化前置开关与纯文本降级闸门

图片视觉富化 SHALL 作为打标签的可选前置步骤，受 feed 视觉富化开关、`tagging_enabled` 与视觉端点能力三重闸门控制。视觉开关开启、`tagging_enabled` 开启且本地 VL 能力可用时，打标签入队/处理 SHALL 先完成正文图片文本化并把图片文本纳入 tagging 输入；视觉开关关闭、端点不可用或视觉步骤失败时，系统 MUST 让打标签沿原纯文本路径执行，现有 `tagging_enabled` 字段、`enqueueArticleProcessing` 闸门与 firecrawl/正文补全完成回调中的 tagging 检查语义保持不变。`tagging_enabled` 关闭时，系统 MUST NOT 仅为视觉富化而入队视觉处理或打标签。

#### Scenario: 视觉开启且可用时标签使用图片文本

- **WHEN** feed 开启视觉富化与打标签、本地 VL 可用，文章正文就绪（含 firecrawl/readability 全文回调）
- **THEN** 打标签处理前先得到图片 OCR/描述文本，并将其作为 tagging 输入的一部分

#### Scenario: 视觉关闭不可用或失败时纯文本打标签

- **WHEN** 视觉开关关闭、本地端点不支持图片，或图片下载/识别出错
- **THEN** `enqueueArticleProcessing` 与 firecrawl 完成回调后的 tagging 仍按 `tagging_enabled` 以原纯文本输入执行，不回滚、不阻断、不使文章处理失败

#### Scenario: 关闭打标签时不跑视觉

- **WHEN** 某 feed 的 `tagging_enabled` 为 false
- **THEN** 系统不为该 feed 入队打标签，也不强制运行视觉富化，视觉开关不产生独立的标签或视觉作业
