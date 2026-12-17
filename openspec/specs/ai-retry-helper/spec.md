# ai-retry-helper Specification

## Purpose

TBD - created by archiving change extract-ai-retry-helper. Update Purpose after archive.

## Requirements

### Requirement: 公共重试执行器保持每次尝试可审计

`internal/platform/airouter` SHALL 提供 `DoChat[T]`（及 `ChatCaller`、`RetryAttempt`、`RetryOptions[T]`（含可选 `WrapChatError`）、`RetryOutcome[T]`、三个稳定原因码常量），对同一请求最多执行 `MaxAttempts` 次业务级尝试。每次尝试 SHALL 恰好调用一次 `chat.Chat(ctx, req)`，生产调用传入经 `Router` 的 caller，因此每次尝试（含失败）继续由 `Router` 各自写 `ai_call_logs`；helper 自身 MUST NOT 写库、打日志、sleep 或绕过 Router。首轮 MUST 原样发送 `base` 的 `Operation/Capability/Messages/JSONMode/JSONSchema/Temperature/MaxTokens/SessionID/Metadata/ThinkingLevel`；仅重试可经 `Rewrite` 改写消息文案，其余字段与原始 `base`（含 `Messages`/`Metadata` 副本）、其余调用方状态 MUST NOT 被污染；`WrapChatError` 设置时，`Chat` 错误 SHALL 在记录/返回前经其包裹且保留 `errors.Is` 链。

#### Scenario: 首次成功

- **WHEN** `Decode` 在第 1 次调用返回 `(value, "", nil)`
- **THEN** `chat.Chat` 只被调用 1 次；返回 `Outcome.Value=value`、`Outcome.Attempts=1`、`Outcome.Chat` 保留该次 `ChatResult`（含 `Usage`/`FinishReason`），`FirstFailure` 与 `LastFailure` 均为 nil

#### Scenario: 失败后重试成功

- **WHEN** 第 1 次 `Chat` 或 `Decode` 失败、第 2 次成功且 `MaxAttempts>=2`
- **THEN** `chat.Chat` 恰好被调用 2 次；第 2 次请求由 `Rewrite(base, prevFailure)` 生成且只改消息；返回成功值与第 2 次 `ChatResult`，`Attempts=2`，`FirstFailure.Reason` 为 `chat_error` 或 `Decode` 返回的稳定码（空则 `parse_error`），`FirstFailure.Err` 为原始错误

#### Scenario: 耗尽返回最后原始错误

- **WHEN** 第 1..`MaxAttempts` 次均失败
- **THEN** `chat.Chat` 恰好被调用 `MaxAttempts` 次且不再多调；helper 返回最后一次失败的原始 `Err`（调用方可 `%w` 包裹并保持原 `errors.Is`）、`Outcome.Attempts=MaxAttempts`、`Value` 为零值、`FirstFailure` 保留第 1 次失败、`LastFailure` 保留最后一次失败；`Rewrite==nil` 时后续尝试重发原请求，`MaxAttempts=1` 时不重试

#### Scenario: Decode 失败也保留 ChatResult 与自定义原因码

- **WHEN** `Chat` 成功但 `Decode(res, attempt)` 返回错误与自定义稳定码（如 `invalid_structure`、`no_null_hypothesis`）
- **THEN** 该次失败记录 `Result=res`（可用 `Usage`/`FinishReason`）与原样 `Reason`，不吞错因；`Decode` 返回空 reason 时归一化为 `parse_error`；`Chat` 失败时 MUST NOT 调用 `Decode`

### Requirement: 五处 dataenrichment 调用接入后行为逐项不变

以下 5 处 SHALL 改由 `DoChat` 执行相同预算与校验：`board_brief.go` `generateBoardBrief`、`board_interpret.go` `boardInterpret`、`board_investigation.go` `generateBoardHypotheses`、`board_investigation_synthesis.go` `synthesizeBoardInvestigation`、`orchestrator.go` `analyze`。每处 MUST 保持原有：总预算（均 2 次）、首轮/次轮请求与纠错文案、解析器/校验函数、重试触发集合、失败出口（机械降级/`degradedBoardInterpret`/`return nil, lastErr`/`return nil, meta, error`/`analyze (after retry): %w`）、稳定原因码与快照字段（`Attempts/RetryReason/Degraded/DegradedWhy/H0Injected/RepairReason`）及写入值；`board_investigation` 第 2 次缺 H0 的机械补 H0 与 `H0Injected` 语义 MUST 保留，`synthesis` 的修复原因/坏 JSON 重试与零落库语义 MUST 保留。改后各函数 MUST NOT 自行保留手写重试 `for` 循环。

#### Scenario: 既有回归断言全绿

- **WHEN** 运行 `dataenrichment/service` 与 `platform/airouter` 受影响测试
- **THEN** 原有关于精确调用次数（2 次/1 次/不第 3 次）、请求 operation/session/schema、纠正文案、稳定原因码、降级文案、快照 attempts/retry_reason、错误包裹与 `errors.Is` 的断言全部保持通过；不得靠删弱测试通过

### Requirement: 未纳入的调用与底层逻辑零变化

`signal_detect.go`、`signal_compose.go`、`daily_report_llm.go`、`daily_report_story_highlights.go` 的重试实现，`json_parser.go`/`jsonutil` 的解析行为，`airouter` 内部 provider 降级/路由/审计/`openai_compatible.go`（含其它会话未提交改动），以及 tagmanagement/entity 等其它重试点 MUST NOT 被修改。工作区其它会话的脏文件 MUST NOT 被纳入本 change。

#### Scenario: 变更面收敛

- **WHEN** 核对本 change 提交的 `git diff --name-only`
- **THEN** 只包含新增 `platform/airouter/retry.go` 与 `retry_test.go`、5 个 dataenrichment service 文件及其必要测试、本 change 文档；其它文件零改动；未迁文件对应测试仍全绿
