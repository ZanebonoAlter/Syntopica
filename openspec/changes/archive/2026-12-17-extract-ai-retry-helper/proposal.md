<!-- intent: pinned -->
<!-- ui-impact: none -->
<!-- diagrams: none(纯内部重试 helper 抽取，无状态机/数据流/表关系变更) -->
<!-- constraint-domains: ai-summary, data-enrichment -->

# extract-ai-retry-helper · proposal

## Why

架构整改 B5（`arch-remediation.md`）指出业务层 AI 调用把「调 Router.Chat → 解析/校验 → 失败了再问一次 → 记原因码/降级」各自手写。2026-12-16 实查：生产调用 63 处（Chat 43 / Embed 20），真正带业务层重试循环 12 文件 + 1 处内联；但逐处核对预算、纠错文案、稳定原因码、失败出口与测试接缝后，**只有 5 处能靠公共 helper 真正变薄且不扭曲语义**：

- `board_brief.go` generateBoardBrief（2 次 + 上轮错误回注 + 机械降级）
- `board_interpret.go` boardInterpret（2 次 + 降级）
- `board_investigation.go` generateBoardHypotheses（2 次 + 缺 H0 分类/第 2 次机械补 H0）
- `board_investigation_synthesis.go` synthesizeBoardInvestigation（2 次 + 坏 JSON 修复 + 稳定码）
- `orchestrator.go` analyze（内联 2 次 + 硬编码纠正提示）

其余重试点经评估不迁：`signal_detect`／`signal_compose`（闭包状态/失败优先级会导致代码反而变长）、`daily_report` 两处 highlights（测试钩子返回 string 且涉及 14 处 fake 赋值，收益为负）、tagmanagement/entity（B5b 另议）。本 change 不承诺原估的 150～250 行净删；目标是统一重试语义与后续新调用不再抄循环。

## What Changes

- 新增 `backend-go/internal/platform/airouter/retry.go`（新文件，不动 `openai_compatible.go`）：
  - `ChatCaller` 接口（`Chat(context.Context, ChatRequest) (*ChatResult, error)`）
  - 稳定原因码常量 `RetryChatError = "chat_error"`、`RetryParseError = "parse_error"`、`RetryInvalidStructure = "invalid_structure"`（其余自定义码由调用方原样返回）
  - `RetryAttempt{N, Result, Reason, Err}`、`RetryOptions[T]{MaxAttempts, Decode, Rewrite}`、`RetryOutcome[T]{Value, Chat, Attempts, FirstFailure, LastFailure}`
  - `DoChat[T](ctx, chat, base, opts) (RetryOutcome[T], error)`：最多 `MaxAttempts` 次，每次都调 `chat.Chat`；首轮原样发 `base`；重试前可经 `Rewrite` 生成新请求（只改消息文案，其余字段不变）；`Decode(res, attempt)` 做解析/校验并返回自定义原因码；耗尽返回最后原始错误，同时带回尝试次数与首/末失败信息。
- 5 处调用改为装配 `RetryOptions` + 处理 `RetryOutcome`：聊天调用、预算（2 次）、重试文案、稳定原因码、降级值、错误包裹、`Attempts/RetryReason/Degraded` 快照字段与写入时机逐处保持原样。
- 新增 `airouter/retry_test.go`：纯 fake `ChatCaller`（不连网/不碰 DB/不跑真模型）。
- 文档：`docs/reference/flow/data-enrichment.md` 归档后补本 change 变更溯源（行为契约不变）。

## Capability

`ai-retry-helper`：业务层可复用的 Chat 重试/校验执行器与 5 处接入契约。

## Impact

- 生产行为零变化：接口、表结构、迁移、配置、前端、模型选择/降级/审计（`ai_call_logs` 每次尝试一行）均不变。
- 只改 `internal/platform/airouter/retry.go`（新）+ `retry_test.go`（新）+ 5 个 dataenrichment service 文件及其测试（如需）。
- 不碰 `signal_detect.go` / `signal_compose.go` / `daily_report_llm.go` / `daily_report_story_highlights.go` / `json_parser.go` / `jsonutil` / `openai_compatible.go`。
- 部署只需重启后端（纯内部重构）；用户无需手动操作。
