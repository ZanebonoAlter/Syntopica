# verify.md — extract-ai-retry-helper

日期：2026-12-16/17 · 机器：树莓派 4 核（每次重活前 load1 < 2.5；期间一次 lint 增量门禁 exit 143 为中断重试，重跑 0 issues）

提交链：`48d45842`（实现）→ `b99b652f`（收 review 建议）

## 1. 实现了什么（G1）

- 新增 `backend-go/internal/platform/airouter/retry.go`（119 行，不动 `openai_compatible.go`/`router.go`）：
  - `ChatCaller` 接口（`Chat(ctx, ChatRequest) (*ChatResult, error)`）
  - `RetryAttempt{N, Result, Reason, Err}`、`RetryOptions[T]{MaxAttempts, WrapChatError, Decode, Rewrite}`、`RetryOutcome[T]{Value, Chat, Attempts, FirstFailure, LastFailure}`
  - 稳定原因码常量 `RetryChatError="chat_error"`、`RetryParseError="parse_error"`、`RetryInvalidStructure="invalid_structure"`
  - `DoChat[T]`：最多 `MaxAttempts` 次；每轮克隆 `Messages` 与 `Metadata` 后交 `Rewrite`（仅 attempt>1，收到上一轮失败）；每轮恰好一次 `chat.Chat`；chat 错可经 `WrapChatError` 包裹、不调 `Decode`；`Decode` 失败保留 `Result`/自定义 reason（空归一 `parse_error`）；耗尽返回最后原始错误与带 `Attempts/FirstFailure/LastFailure` 的 Outcome；helper 自身不写日志/DB、不 sleep。
- 5 处迁移（全部保持原函数签名与契约）：
  | 函数 | 原重试写法 | 改后 | 保留的关键语义 |
  |---|---|---|---|
  | `dataenrichment/service/board_brief.go:generateBoardBrief` | 手写 for 2 次 | `DoChat` + `WrapChatError("board brief chat: %w")` + `Decode` + `Rewrite(boardBriefRetryNote)` | 2 次、错误串/RetryReason 逐字、`mechanicalBoardBrief` 机械降级、meta.Degraded/DegradedWhy/brief.RetryReason/Warnf |
  | `board_interpret.go:boardInterpret` | 手写 for 2 次 | 同上（`board interpret chat` 前缀 + 原 Decode） | 2 次、校验失败重试、`degradedBoardInterpret` 降级、AllSparse 回填 |
  | `board_investigation.go:generateBoardHypotheses` | 手写 for 2 次 | 同上（`board hypothesize chat` + attempt-aware Decode） | 2 次无第 3 次、`chat_error/parse_error/invalid_structure/no_null_hypothesis`、第 2 次缺 H0 在 Decode 内机械补 H0/截断/`H0Injected`/Warnf、`Attempts/RetryReason` 只记首败 |
  | `board_investigation_synthesis.go:synthesizeBoardInvestigation` | 手写 for 2 次 | 同上（`board synthesize chat` + 局部 `synthesisDecoded`） | 2 次、`boardSynthesizeRetryNote`、坏 JSON 修复 `RepairReason`/`repaired` 日志时机、稳定码、失败 `fmt.Errorf("board synthesize: %w")` 零落库 |
  | `orchestrator.go:analyze` | 内联 2 次 + `callAndParseAnalyze` 单次壳 | `DoChat`（`analyze chat` + 原硬编码 retryPrompt） | 总预算 2、`parseAnalyzeOutput`/`validateDepth`、`analyze (after retry): %w`；删除无引用的 `callAndParseAnalyze` |
- `hypothesisRetry*`/`synthesisRetry*` 与 `airouter.Retry*` 常量统一为别名，消除字面量漂移。

## 2. 未动清单（G2）

`git diff --name-only 48d45842^ HEAD` 恰 9 个文件（上表 5 个 service + 2 个测试 + 新 retry.go/retry_test.go）。
未动：`signal_detect.go`、`signal_compose.go`、`daily_report_llm.go`、`daily_report_story_highlights.go`、`json_parser.go`、`jsonutil`、`tagmanagement/*`、`entity/resolver.go`、Embed/单次 Chat、`airouter` 其它文件（`router.go`/`openai_compatible.go` 等）以及其它会话脏文件（`ai_handler.go`、`models/ai_models.go`、`admin/routes.go`、前端/文档脏文件）。schema/迁移/配置/接口/前端零变化；无新依赖。

## 3. 测试与验证（G1 G2）

| 命令 | 结果 |
|---|---|
| `gofmt -l` 改动文件 | 空 |
| `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/airouter/ ./internal/dataenrichment/service/` | 两包全 `ok`（1.1s / 6.9s） |
| `go vet` 同两包 / `golangci-lint run` 同两包 | 通过 / 0 issues |
| `go build ./...` | 通过 |
| 审查补充验证（干净导出树 `go test -shuffle=on`） | 38 用例 + 8 子测试全过；旧测试断言零删弱 |
| `grep 'for attempt'` 5 个迁移函数 | 0 命中（循环样板已消失） |

新增测试：
- `airouter/retry_test.go`（449 行，纯 fake 无网络/DB）：首试成功、chat 错→成功（Messages 不被改写、字段透传、`WrapChatError` 包裹）、Decode 错→成功（自定义/空 reason、Result 保留、chat 错不调 Decode）、耗尽（不第 3 次、最后原始 err、零 Value）、Rewrite=nil、MaxAttempts=1/<=0、Decode=nil、Metadata 隔离。
- `board_brief_test.go` +28（chat 错误重试保留原 `board brief chat:` 前缀）、`orchestrator_internal_test.go` +97（analyze 两次重试/chat 错误/耗尽包裹）。

## 4. Review（任务 R）

`review.md`：阻断 0 / 应修 0 / 建议 3 Low，均**已修复**：
- R-1 `Rewrite` 原地改 `Metadata` 会污染 base → helper 每轮 `maps.Clone(base.Metadata)` + 新测试确认。
- R-2 4 处 `wrapErr` 闭包同构 → 新增可选 `WrapChatError`，5 处删本地闭包，`FirstFailure/LastFailure.Err` 与旧错误串逐字一致；设计/规格同步。
- R-3 稳定码三处字面量 → 统一别名到 `airouter.Retry*`。
审查实测逐函数对照：预算/请求字段/纠错文案/原因码/降级/快照/错误链与旧实现等价；审计红线（每轮经原 `router.Chat`）保留。
**工程判断（必须诚实记录）**：实际生产代码由 193 删/880 增（其中 helper +119、测试 +574）——5 处迁移净增 +113 行，与架构文档 B5 预期「删 150～250 行」相反；旧循环本身紧凑，收益在统一重试控制与错误包裹、新调用可复用，不是省行。已记入 review/verify，不改写成省行成果。

## 5. 部署验证（待用户许可）

纯内部重构，无接口/表/配置/前端/审计格式变化；获批后重启后端核对 `/health` 200、首页 200、启动日志无新增 ERROR，再由用户决定是否归档。

实际部署（2026-12-17 09:38:32）：load1 0.75（< 2.5，无 go test/vitest/nuxi，容器数 1）→ `env -u GOMAXPROCS -u GOFLAGS bash scripts/dev/start-dev.sh back --restart` 重启成功（后端 PID 777479，`/health` 200、首页 200、`Server listening on :5100` 09:38:32.224）。启动后日志 0 条 `level=ERROR`；纯内部重构，无可见/接口/表/配置/前端变化。
