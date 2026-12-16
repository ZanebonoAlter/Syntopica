# design.md — extract-ai-retry-helper

## Context

`DoChat` 只包业务层「最多 N 次尝试」；provider 降级、结构化降级（json_schema→json_object→plain）与逐次 `ai_call_logs` 仍由 `Router.Chat` 负责。所有迁移点都在 `dataenrichment/service`，已通过既有 fake `airouter` 测试钉住调用次数和请求内容；helper 只收拢循环控制，不收拢各域 schema/校验/降级策略。

## D1. Helper（新文件 `internal/platform/airouter/retry.go`，package `airouter`）

```go
const (
    RetryChatError        = "chat_error"
    RetryParseError       = "parse_error"
    RetryInvalidStructure = "invalid_structure"
)

type ChatCaller interface {
    Chat(ctx context.Context, req ChatRequest) (*ChatResult, error)
}

type RetryAttempt struct {
    N      int          // 1-based attempt number
    Result *ChatResult  // non-nil when Chat succeeded but Decode failed
    Reason string       // stable reason code
    Err    error        // raw error, never nil
}

type RetryOptions[T any] struct {
    MaxAttempts   int
    WrapChatError func(error) error // optional; wraps transport errors before recording/returning
    Decode        func(res *ChatResult, attempt int) (value T, reason string, err error)
    Rewrite       func(base ChatRequest, prev RetryAttempt) ChatRequest // nil = resend base
}

type RetryOutcome[T any] struct {
    Value        T
    Chat         *ChatResult // successful attempt result
    Attempts     int
    FirstFailure *RetryAttempt
    LastFailure  *RetryAttempt
}

func DoChat[T any](ctx context.Context, chat ChatCaller, base ChatRequest, opts RetryOptions[T]) (RetryOutcome[T], error)
```

行为约定：

1. `MaxAttempts <= 0` 按 1 次处理；`Decode == nil` 视配置错误（返回稳定错误，不 panic）。调用方均传 2。
2. 每轮构造给 `Chat`/`Rewrite` 的请求从 `base` 浅拷贝并复制 `Messages` 切片（`append([]Message(nil), base.Messages...)`）与 `Metadata`（`maps.Clone`），保证 `Rewrite` 原地改写消息/元数据不会改坏 `base`；其它字段（`Operation/Capability/SessionID/JSONMode/JSONSchema/Temperature/MaxTokens/Metadata/ThinkingLevel`）逐字透传。`Rewrite` 只在 attempt>1 时调用，收到上一轮失败（`RetryAttempt` 值拷贝）。
3. 每轮恰好一次 `chat.Chat(ctx, req)`。
   - `Chat` 返回 err：若配置 `WrapChatError` 则先包裹（调用方用于保持旧 `chat: %w` 前缀/错误链），记 `RetryAttempt{N, Reason: RetryChatError, Err: 包裹后的 err}`，**不调 `Decode`**。
   - `Chat` 成功：调 `Decode(res, attempt)`；成功则返回 `RetryOutcome{Value, Chat: res, Attempts: n, FirstFailure, LastFailure}` 与 nil；失败则 `reason=="" → RetryParseError`，记 `RetryAttempt{N, Result: res, Reason: reason, Err: err}`。
   - 每轮失败时：首败写 `FirstFailure`（一份拷贝）；`LastFailure` 指向本轮拷贝。
4. 耗尽：返回当前 `Outcome`（`Attempts=MaxAttempts`，`FirstFailure/LastFailure` 已填，`Value` 零值、`Chat` 为最后一次成功 Chat 的 Result 或 nil）和**最后一次失败的原始 Err**（不额外包裹）；调用方按原样加自己的前缀/降级。
5. helper **不写日志、不写库、不 sleep/metric、不打印 prompt**；每次尝试仍由传入的 `Router` 写 `ai_call_logs`。不调用 `router.Embed`，不涉及 `Router.Chat` 内部逻辑。
6. 不改 `openai_compatible.go`（工作树有其它会话未提交改动），即使 `ChatRequest`/`ChatResult` 在同包。

## D2. 五处迁移（只动 `dataenrichment/service`）

逐个实施前先读原函数与对应测试，以下为共同约束与各点关键差异（以原代码为准，逐字保留）：

| 站点 | MaxAttempts | 原重试触发 → Decode/helper 映射 | Rewrite / 纠正 | 耗尽出口 |
|---|---|---|---|---|
| `board_brief.go:generateBoardBrief` | 2 | `Chat` 错→helper 记 `chat_error`；`ParseJSONResponse`/`parseBoardBrief` 校验错→Decode 返回 err（默认 `parse_error`） | 第 2 次 `prompt + fmt.Sprintf(boardBriefRetryNote, prev.Err.Error())`（note 常量/lead 原样） | 不返回 error：`mechanicalBoardBrief`，`meta.Degraded=true`、`DegradedWhy=lastErr.Error()`、`RetryReason` 原样赋值规则、`brief.RetryReason` 镜像与 `Warnf` 全部原样 |
| `board_interpret.go:boardInterpret` | 2 | `Chat` 错/解析或 `validateBoardInterpret` 错均重试 | 无（同一请求） | `degradedBoardInterpret(..., lastErr)`（原 meta 字段照旧），决策/返回结构不变 |
| `board_investigation.go:generateBoardHypotheses` | 2 | 第 1 次：chat→`chat_error`、parse→`parse_error`、结构校验→`invalid_structure`、合法解析但缺 H0→`no_null_hypothesis`；第 2 次合法结构缺 H0 不算失败，在 `Decode(res, 2)` 里做机械补 H0 + 截断 + `H0Injected=true` + 原 `Warnf` 并返回成功值 | 第 2 次 `prompt + fmt.Sprintf(boardHypothesizeRetryNote, prev.Err.Error())` | `nil, lastErr`（与原错误文案/包裹一致）；`RetryReason` 仅首败的原因码与 `Attempts` 快照值按原逻辑回填；无第 3 次调用 |
| `board_investigation_synthesis.go:synthesizeBoardInvestigation` | 2 | 第 1/2 次：chat→`chat_error`；parse→`parse_error`；结构校验→`invalid_structure`；原坏 JSON 修复路径与 attempt 序号相关逻辑保持（如 `RepairReason`/`repaired` 状态、仅允许的修复、`Warnf` 文案与时机） | 第 2 次 `prompt + fmt.Sprintf(boardSynthesizeRetryNote, prev.Err.Error())` | `nil, meta, fmt.Errorf("board synthesize: %w", lastErr)`（原包裹）；失败整次不落库；meta `Attempts/RetryReason/RepairReason` 与 `payload.RetryReason` 镜像原样 |
| `orchestrator.go:analyze` | 2（原内联循环总预算 2） | `callAndParseAnalyze` 等价：chat 错→`chat_error`；解析/`validateDepth` 错→decode err（reason 需与原行为匹配，原无稳定码暴露给外部） | 第 2 次在 prompt 后拼原硬编码 `"\n\n---\n上次输出解析失败：" + prev.Err.Error() + "。请按上述 schema 重新输出完整 JSON（非 sparse 形态必须含完整 depth 块：...），不要输出 markdown 包裹。"`；注意原代码 chat 错同样拼此段（helper 传 prev.Err 即可，不改文案条件） | `nil, fmt.Errorf("analyze (after retry): %w", lastErr)`；`parseAnalyzeOutput` 与 depth 校验保持原函数；若 `callAndParseAnalyze` 改后无其它调用者则删除，否则保留只做单次 parse/call（不要留死代码，确认引用后决定） |

通用：
- 各站 chat 错误前缀用 `RetryOptions.WrapChatError` 统一在 helper 记录前包裹（不再写本地 `wrapErr` 闭包），确保 `FirstFailure/LastFailure.Err`、纠正文案与最终出口的错误字符串与旧实现逐字一致。
- 保持原函数签名与返回结构，调用方/上层不改。
- 不改任何 prompt 的 system 文案、字段、JSON schema、Metadata、SessionID、Temperature/MaxTokens/Capability/Operation。
- 每次重试仍走原 `router.Chat` 路径（若原函数通过测试可替换的 `chatFn` 字段/包变量调用，则 `rewrite` / helper 仍使用该注入点，不得绕开测试钩子）。
- 稳定原因码必须与原快照/日志一致；原代码若在错误外层加了前缀（如 `fmt.Errorf("... attempt %d: %w")`），迁移后在最终返回处复现原前缀与错误链。

## D3. 不迁清单与零变化边界

以下明确不动（本 change 内禁止顺手改）：
- `signal_detect.go`（无纠错无快照，包装收益≈0）
- `signal_compose.go`（校验错才回注、失败错误优先级 `lastValidationErr` 先于 `lastChatErr`、`buildSignalReportPayload` 需 attempt 写 meta）
- `topicgraph/service/daily_report_llm.go` + `daily_report_story_highlights.go`（`highlightsChatFn` 返回 string 且牵连 3 个测试文件 14 处 fake 赋值）
- `tagmanagement/*`、`entity/resolver.go`、所有 `Embed` 调用、单次 Chat 调用
- `json_parser.go` / `jsonutil` 的解析语义、`airouter` 内部 `router.go`/`openai_compatible.go`（工作树有其它会话未提交改动）、`router.Chat` 的日志/降级

## D4. 测试

新增 `internal/platform/airouter/retry_test.go`（纯内存 fake，无网络/DB）：
1. 首次成功：1 次调用、`Value/Chat/Attempts=1`、无 failure。
2. chat 错→成功：2 次调用、`FirstFailure.Reason=chat_error` 且 `Err` 原样、Rewrite 生效、`base.Messages` 未被修改、其它字段逐项等于原请求。
3. Decode 错→成功：`Result` 保留、自定义 reason 原样、空 reason 归一化 `parse_error`；chat 错时不调 Decode。
4. 耗尽：恰好 `MaxAttempts` 次、不第 3 次、返回最后原始 Err（`errors.Is`）、`Attempts/First/LastFailure/零值` 正确。
5. `Rewrite=nil` 重发原请求；`MaxAttempts=1` 只调 1 次；`MaxAttempts<=0` 按 1 次；Decode nil 返回错误不 panic。

回归：`dataenrichment/service` 既有相关单测（board_brief、board_interpret、board_investigation、board_investigation_synthesis、orchestrator/analyze 及 chainresilience 等）必须保持全绿，必要时只补不断言削弱的新用例；`topicgraph/service` 未改不需全量跑（如 `daily_report` 包受影响则不碰）。命令一律树莓派纪律：先查 load1 < 2.5，`GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/airouter/ ./internal/dataenrichment/service/`；lint/vet 只跑受影响包，`go build ./...`；禁 `go test ./...`、禁前端命令、禁真库写、禁真模型。

## 风险

- 最大风险是迁移时把「失败返回原错误/优先校验错/错误包裹文案」改掉：每个站点逐条对照原函数与测试，改动面保持无行为变化。
- 工作树中 `openai_compatible.go` 等属其它会话语义改动，绝不 `git add`；本 change 新文件别与其它会话同文件冲突。
- 预计净行数可能持平或小幅上升（helper ~70 行，5 处共省 ~40～55 行）；验收以行为等价与新调用可复用为准，不硬凑删行。
