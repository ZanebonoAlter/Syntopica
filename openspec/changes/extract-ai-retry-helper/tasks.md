<!-- doc-impact: flow -->

# tasks.md — extract-ai-retry-helper

## 1. 新增公共重试执行器 `platform/airouter/retry.go` → G1

- [x] 1.1 新增 `backend-go/internal/platform/airouter/retry.go`（不改 `openai_compatible.go`/`router.go`）：`ChatCaller`、`RetryAttempt`、`RetryOptions[T]{MaxAttempts, WrapChatError, Decode, Rewrite}`、`RetryOutcome[T]{Value, Chat, Attempts, FirstFailure, LastFailure}`、原因码常量（chat_error/parse_error/invalid_structure）与 `DoChat[T]`。
- [x] 1.2 实现语义按 design D1：首轮原样发 `base`；每轮复制 `Messages`/`Metadata` 后传 `Rewrite`（仅 attempt>1，使用上一轮失败）；每轮恰好调一次 `chat.Chat`；Chat 错不调 Decode、按可选 `WrapChatError` 包裹后记 `chat_error`；Decode 失败空的 reason 归一 `parse_error`，保留 `Result=res`/自定义 reason；耗尽返回最后原始 Err 与带 `Attempts/FirstFailure/LastFailure` 的 Outcome；不写日志/DB/sleep。
- [x] 1.3 新增 `backend-go/internal/platform/airouter/retry_test.go` 纯内存 fake：首次成功、chat 错→成功（含 base.Messages 不被污染、其它字段透传）、Decode 错→成功（自定义 reason/空 reason/Result 保留、chat 错不调 Decode）、耗尽（次数准确/最后原始 Err/零值 Outcome）、Rewrite=nil、MaxAttempts=1/<=0、Decode nil 报错不 panic。

## 2. 五处 dataenrichment 接入 → G1

- [x] 2.1 `dataenrichment/service/board_brief.go` `generateBoardBrief`：循环改 `DoChat`（2 次 + 原 `boardBriefRetryNote` 回注 + 原 `ParseJSONResponse`/`parseBoardBrief`/校验）；保留机械降级 `mechanicalBoardBrief`、`meta.Degraded/DegradedWhy/RetryReason`、`brief.RetryReason` 与日志文案。
- [x] 2.2 `dataenrichment/service/board_interpret.go` `boardInterpret`：接受 `boardInterpret` 结果/错误包，保留 `degradedBoardInterpret` 出口与原 meta。
- [x] 2.3 `dataenrichment/service/board_investigation.go` `generateBoardHypotheses`：保留 2 次预算、第 1 次 `chat_error/parse_error/invalid_structure/no_null_hypothesis` 映射、第 2 次缺 H0 在 Decode 内机械补 H0/截断/`H0Injected`/Warnf；保留 `boardHypothesizeRetryNote` 与 `Attempts/RetryReason` 快照、无第 3 次。
- [x] 2.4 `dataenrichment/service/board_investigation_synthesis.go` `synthesizeBoardInvestigation`：保留 2 次预算、`boardSynthesizeRetryNote`、坏 JSON 修复/`RepairReason`/`repaired` 语义与日志、稳定码、失败 `return nil, meta, fmt.Errorf("board synthesize: %w", ...)` 零落库。
- [x] 2.5 `dataenrichment/service/orchestrator.go` `analyze`：内联 2 次重试改 `DoChat`，保留硬编码 retryPrompt 文案、`parseAnalyzeOutput`/`validateDepth`、`analyze (after retry): %w` 包裹；确认 `callAndParseAnalyze` 无其它引用后删除或正常保留。
- [x] 2.6 不改 `signal_detect.go`/`signal_compose.go`/`daily_report_llm.go`/`daily_report_story_highlights.go`/`json_parser.go`/`jsonutil`/`airouter` 其它文件/tagmanagement/entity/Embed/单次 Chat。

## 3. 测试 → G1 G2

- [x] 3.1 运行 `gofmt -l`（改动文件为空）；`GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/airouter/ ./internal/dataenrichment/service/`（跑前 load1<2.5；禁真库写/禁真模型/禁全量）全绿。
- [x] 3.2 对照既有测试断言逐项确认：精确调用次数、请求字段（Operation/Session/Schema/Metadata/Capability）、纠错 lead/文案、稳定原因码、降级文案/值、快照 attempts/retry_reason/RepairReason、`errors.Is`/错误包裹；不删弱断言凑绿。
- [x] 3.3 补必要回归测试（若既有测试未钉住某分支如 Decode 第 2 次补 H0 / analyze 两次），只补不改弱；核查 5 个函数不再含手写重试 `for` 循环。

## 4. 文档 → G2

- [ ] 4.1 归档后按归档规范在 `docs/reference/flow/data-enrichment.md` 补一条本 change 变更溯源（行为契约不变）；不改 `docs/reference/flow/ai-summary.md` 等无关文档。

## 5. 验证 → G1 G2

- [x] 5.1 受影响包 `golangci-lint`/`go vet` 0 issues，`go build ./...` 通过；`git diff --name-only` 仅含新 helper/测试 + 5 个 dataenrichment 文件/测试 + 本 change 文档，未动清单零变化。
- [ ] 5.2 部署验证（用户回「部署」后重启后端，核对 `/health` 200/首页 200/启动日志无新增 ERROR）；纯内部重构无手动操作；归档门禁全绿后 `openspec archive`。
