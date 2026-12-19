# review.md — extract-ai-retry-helper（代码审查 · commit `48d45842`）

- 审查对象：`48d45842` `refactor(airouter)` 9 文件 +847/−183（新增 `platform/airouter/retry.go` + `retry_test.go`；迁移 dataenrichment 5 处；`board_brief_test.go` +28、`orchestrator_internal_test.go` +97）
- 对照：`specs/ai-retry-helper/spec.md` Requirement 1～3、design D1/D2/D4、tasks 1.1～3.3；ai-summary 红线 7（每次尝试写 `ai_call_logs`）、data-enrichment 红线 22/23/33（简报纯事实机械降级 / 调查挂父简报 / 信号报告零变化）
- 方法：旧实现（`git show 48d45842^:<file>`）与新实现逐函数对照；验证命令在工作树与「提交纯净导出」（`git archive 48d45842 backend-go`，隔离其它会话脏文件）各跑一遍；helper 污染边界用一次性探针测试实测（探针文件已删，未进仓库）
- 结论速览：**阻断 0 / 应修 0 / 建议 3（均 Low）**；5 处语义逐项等价、测试未删弱、范围收敛；**建议保持当前范围，不回退**（工程判断见文末）

## 发现

### R-1 2026-12-17【Low】`Rewrite` 原地改 `Metadata` 会污染调用方 `base`，浅拷贝边界未在 API 注释写明
- **状态**：已修复
- **修复说明**：已修复 —— `retry.go` 每轮 `maps.Clone(base.Metadata)` 并同步 API 注释/design/spec；`retry_test.go` 新增 `TestDoChat_IsolatesMetadataAndWrapsChatError` 探针确认 `base.Metadata` 不被污染。
- **位置**：`backend-go/internal/platform/airouter/retry.go:79-84`（每轮 `req := base` + 仅克隆 `Messages`）；`specs/ai-retry-helper/spec.md` Requirement 1「其余字段与原始 `base`、其余调用方状态 MUST NOT 被污染」
- **问题**：`ChatRequest` 含引用类型字段（`Metadata map[string]any`、`JSONSchema *JSONSchema`、`Temperature/MaxTokens` 指针），helper 只复制 `Messages` 切片；`Rewrite` 若原地写 `req.Metadata[...]`（给重试打标是很自然的写法），调用方的 `base.Metadata` 一起被改，违反 spec 字面 MUST。当前 4 处 `Rewrite` 都只重新赋值 `base.Messages`（`board_brief.go:564`、`board_investigation.go:356`、`board_investigation_synthesis.go:1199`、`orchestrator.go:1150`），**现网无影响**，属后续复用时的隐性坑（helper 的卖点正是「后续新调用不再抄循环」）。
- **证据**：一次性探针（`git archive` 导出目录内，跑完即删）：`Rewrite` 内 `req.Metadata["retry"] = prev.N` → `base.Metadata after DoChat = map[k:v retry:1] (polluted=true)`；`retry.go` 仅 `context`/`errors` 两个 import，无任何深拷贝；`Router.Chat`/`openai_compatible.go` 对 `req.Temperature` 只读（`openai_compatible.go:388-394`），故指针字段共享暂无副作用。
- **建议**：二选一（推荐 a+b 都做，共约 5 行）：a) `RetryOptions.Rewrite` 字段注释补一句「只能重新赋值字段（如 `base.Messages = ...`），不得原地改 `Metadata`/解引用改指针，否则会污染调用方 `base`」；b) 每轮顺手 `req.Metadata = maps.Clone(base.Metadata)`（nil 保持 nil）。归档同步 spec 时把 MUST 收紧为「helper 保证 Messages 不污染，其余字段由 Rewrite 自律」或改为 helper 全量克隆，二选一写死。

### R-2 2026-12-17【Low】4 处 `wrapErr` 闭包重复「chat_error 才加前缀」判断——helper 增一个可选 `WrapChatError` 可删约 26 行并消掉复制粘贴点
- **状态**：已修复
- **修复说明**：已采纳并修复 —— `RetryOptions` 新增可选 `WrapChatError`；5 处删除本地 `wrapErr` 闭包（4 处 chat 前缀统一经 helper、board_interpret 只保留 outcome 透传），`FirstFailure/LastFailure.Err` 与旧前缀逐字一致；design/spec/tasks 同步。
- **位置**：`board_brief.go:552-560`、`board_investigation.go:347-352`、`board_investigation_synthesis.go:1186-1191`、`orchestrator.go:1137-1142`；根因 `design.md` D1 第 4 条「耗尽返回最后一次失败的原始 Err（不额外包裹）」
- **问题**：旧代码在失败当场包前缀（`fmt.Errorf("board brief chat: %w", err)`），同一份包裹既进纠错 prompt 也进最终 error。helper 只记原始 err，于是每个站点要自己写 `wrapErr`，并在 `Rewrite` 与耗尽出口各调一次（`board_brief.go:564/581/592`、`board_investigation.go:356/395`、`..._synthesis.go:1199/1219`、`orchestrator.go:1148/1166`）。逻辑正确，但同一段 `if a.Reason == <chat_error> { return fmt.Errorf("<site> chat: %w", a.Err) }; return a.Err` 抄了 4 遍，是「下一个接入点忘写前缀」的温床，也是 5 处没瘦下来的主因之一（见文末工程判断）。
- **证据**：4 处闭包逐字同构（仅前缀文案与常量名不同）；`board_interpret.go:107-110` 没抽闭包、直接在耗尽处 if 一次，说明同一语义有两种写法并存。
- **建议**：`RetryOptions[T]` 增 `WrapChatError func(err error) error`（nil = 原样），helper 在记 `RetryChatError` 失败时先经它包裹再存 `RetryAttempt.Err`；站点删 `wrapErr`，`Rewrite` 直接 `prev.Err.Error()`，耗尽直接 `outcome.LastFailure.Err`。这是 D1/spec 的契约微调（「不额外包裹」→「不额外包裹，但应用调用方的 chat 错误包裹」），需同步 design D1 与 spec Requirement 1 文案；不阻断本次归档，可作为同一 change 内的小修或 B5 后续条目。

### R-3 2026-12-17【Low】稳定原因码常量三处重复定义，建议改为别名防漂移
- **状态**：已修复
- **修复说明**：已修复 —— `hypothesisRetry*`/`synthesisRetry*` 稳定码统一改为 `airouter.Retry*` 常量别名；自定义 `no_null_hypothesis` 保留。
- **位置**：`platform/airouter/retry.go:10-14`（`RetryChatError/RetryParseError/RetryInvalidStructure`）；`dataenrichment/service/board_investigation.go:59-64`（`hypothesisRetry*`）；`board_investigation_synthesis.go:94-96`（`synthesisRetry*`）
- **问题**：同一组稳定码（`chat_error/parse_error/invalid_structure`）在三个文件各自写字面量。当前值一致，但 `wrapErr` 一侧用 `airouter.RetryChatError`、另一侧用 `hypothesisRetryChat` 比较同一含义，日后改一处漏两处不会报错。
- **证据**：三处常量值相同；`TestBoardHypothesis_RetryReasonStableCodeNoLeak`、`TestBoardSynthesis_MetaStableReasonCodeNoLeak` 只钉站点自己的常量，钉不住跨文件一致性。
- **建议**：站点常量改为别名（`hypothesisRetryChat = airouter.RetryChatError` 等三行，synthesis 同理），`no_null_hypothesis` 与 `terminal_root_delimiter` 保持站点私有。零行为变化，顺手可做。

## 逐项核对（无发现，留证据）

1. **helper 语义（`retry.go`）**：`MaxAttempts<=0→1`（:62-65）；`Decode==nil` 不调 Chat 直接返回配置错（:59-61）；每轮 `req := base` + `Messages` 克隆（:80-81），`Rewrite` 仅 `attempt>1` 且收上一轮失败值拷贝（:82-84）；Chat 失败记 `chat_error` 不调 Decode（:87-92）；Decode 失败空 reason→`parse_error`、保留 `Result`/reason（:95-107）；`FirstFailure/LastFailure` 各自独立拷贝、不挂循环变量（:67-74，探针实测两指针地址不同）；耗尽 `Value` 零值、`Chat=lastChat`（最后一次 Chat 成功的 Result 或 nil）、`Attempts=MaxAttempts`、返回 `LastFailure.Err` 原始对象（:110-112；测试 `err != err2` 身份断言钉住「不包裹」）；首轮成功 First/Last 均 nil；无日志/DB/sleep（import 仅 `context`/`errors`）。
2. **5 处逐函数等价（旧 `48d45842^` vs 新）**：
   - `generateBoardBrief`（`board_brief.go:541-`）：预算 2；请求字段 Capability/Operation/SessionID/Messages/Temperature(0.3)/JSONMode 逐字；第 2 次 `prompt + Sprintf(boardBriefRetryNote, wrapErr(prev).Error())` 与旧 `lastErr.Error()` 同串（chat→`board brief chat: `、parse→`board brief parse: `、invalid→裸文案）；`meta.Attempts/RetryReason`（仅首败）与 `brief.RetryReason` 镜像一致；耗尽 `Warnf("board brief: both attempts unusable (%v) — mechanical fallback")` + `mechanicalBoardBrief(..., lastErr.Error())` + `Degraded/DegradedWhy` 原样；`errors.Is` 链不变。
   - `boardInterpret`（`board_interpret.go:80-110`）：无 Rewrite 重发 base；三种失败文案不变；耗尽 `chat_error` 才包 `board interpret chat: %w`，再进 `degradedBoardInterpret`。
   - `generateBoardHypotheses`（`board_investigation.go:336-399`）：第 1 次 `chat_error/parse_error/invalid_structure/no_null_hypothesis` 映射不变；第 2 次合法缺 H0 在 Decode 内机械补 H0 + 截断 ≤4 + `H0Injected=true` + 原 `Warnf` 后返回成功；`gen.Attempts`、`RetryReason=FirstFailure.Reason`（只记首败）；耗尽 `return nil, wrapErr(LastFailure)`，无第 3 次。
   - `synthesizeBoardInvestigation`（`..._synthesis.go:1159-1230`）：坏 JSON 修复经 `parseBoardSynthesisJSONResponse` 原函数；`repaired` 随成功那次 Decode 带回，`RepairReason`/`Warnf` 只在成功后写（旧代码同：结构校验失败时 repaired 被丢弃）；`meta.Attempts/RetryReason`、`payload.RetryReason`、`applyInvestigationQualityGuard` 时机不变；耗尽 `Warnf(... no investigation row)` + `fmt.Errorf("board synthesize: %w", lastErr)`，整次不落库。
   - `analyze`（`orchestrator.go:1129-1168`）：硬编码 retryPrompt 逐字（含「不要输出 markdown 包裹。」）；chat 错同样拼「上次输出解析失败：analyze chat: …」；`parseAnalyzeOutput`/depth 校验原函数；耗尽 `analyze (after retry): %w` 链不变；`callAndParseAnalyze` 删除后 `grep -rn callAndParseAnalyze backend-go/internal` 零残留，编译/测试通过。
3. **审计红线**：5 处均 `airouter.DoChat(ctx, o.airouter, ...)`，`o.airouter` 是 `AirRouter` 接口（`airouter_client.go`），生产由 `wire.go:104-105` 注入 `airouter.NewRouter()`，每轮恰好一次 `Router.Chat` → 每次尝试仍各自写 `ai_call_logs`；测试经 `internalMockRouter`/`chatErrRouter` 注入并断言 `router.calls`，无绕开钩子。`Router.Chat` 不改写 `req` 字段（`router.go:214-445` 只读），`Temperature` 指针跨轮共享无副作用。
4. **测试质量**：`retry_test.go` 覆盖 D4 1～5 全部场景（首次成功 / chat 错→成功含 base 不被污染与非消息字段透传 / Decode 错→成功含自定义 reason·空 reason·Result 保留·chat 错不调 Decode / 耗尽含次数·最后原始 Err·零值·Chat 语义 / Rewrite=nil·MaxAttempts=1·<=0·Decode nil）；断言用 `errors.Is`/身份比较，无脆弱字符串匹配；无删改旧断言（`board_brief_test.go` +28/−0、`orchestrator_internal_test.go` +97/−0），新增 4 个用例补钉此前未测的 chat 错分支（brief 的 `RetryReason` 包裹文案、analyze 的 chat 错回注/耗尽包裹）。
5. **范围**：`git show --name-status 48d45842` 仅 9 个允许文件（7 M + 2 A），5 个 Go 文件各只有 1 个 hunk 且都落在目标函数内；`signal_detect/signal_compose/daily_report_*/json_parser.go/jsonutil/router.go/openai_compatible.go/tagmanagement/entity` 零改动。
6. **验证记录**（树莓派，每次跑前 load1<2.5）：
   - `gofmt -l` 9 文件 → 空
   - 工作树 `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/airouter/ ./internal/dataenrichment/service/` → `ok 1.143s` / `ok 6.926s`
   - 提交纯净导出（隔离其它会话脏文件）同命令 + `-shuffle=on` → `ok 1.025s` / `ok 6.950s`
   - 导出目录 `go vet` 两包 exit 0；`golangci-lint run` 两包 `0 issues.`；`go build ./...` exit 0
   - 定向 38 个顶层用例 + 8 个子测试全 PASS、0 FAIL

## 工程判断（brief 第 4 点，必写结论）

- **事实**：helper 113 行（约 45 行注释）；5 处净 +20（brief +5 / interpret +6 / hypotheses −2 / synthesis +5 / analyze +6）；生产净增 +133，测试 +531。design「风险」节预估 helper ~70 行、5 处省 40～55 行，实际偏差约 +100 行；与 B5 原估「删 150～250 行」方向相反（proposal 已明示不承诺删行）。
- **为什么没瘦**：旧循环本身就很紧凑；新写法每站要加 `base` 装配、`wrapErr` 闭包、`outcome` 后处理三段，`Decode` 体量≈旧内联体。其中 `wrapErr` 是 D1.4「helper 不包裹」逼出来的纯样板（4 站约 26 行）。
- **换到了什么**：一份经 406 行测试钉死的循环实现（克隆/不调 Decode/首末失败/预算），5 站形状统一；hypotheses/synthesis 的 `RetryReason` 改读 `FirstFailure.Reason`，比旧「attempt==1 才写」更直白；`TestBoardHypothesis_RetryReasonStableCodeNoLeak` 等 ~20 个既有用例继续钉住调用次数/纠错文案/稳定码/降级出口。重试写错的风险从 N 处收拢到 1 处。
- **结论：建议保持当前范围，不回退、不删 helper。** 行为等价已实测；回退只多一轮评审、用户零收益；helper 作为 ~110 行基础设施是合格的。但别把它记成「省行」成果——归档或 B5 台账应把预期改成「统一语义、行数持平或小涨」。要再瘦身就走 R-2（删 4 个闭包），R-1/R-3 是顺手项。`RetryOutcome.Chat`、`RetryAttempt.Result` 当前 5 站都没消费，但 spec Scenario 明确要求保留（失败尝试的 Usage/FinishReason），成本极低，不建议动。

## 观察（非发现，主线程自行取舍）

- proposal 头部没有 `<!-- complexity: small|medium -->`（归档 365 个 change 里 269 个有；`check-tasks-tail.sh` 只对 `complex` 硬卡），补一个 `small` 或 `medium` 即可。
- `openspec/changes/extract-ai-retry-helper/` 整目录仍是未跟踪（`??`），spec「变更面收敛」期望 `git diff --name-only` 含本 change 文档——归档前记得随 tasks 4.1/5.1 一起提交。
- `retry_test.go`「Rewrite nil resends base」子测试与「custom reason and Result preserved」子测试都断言 `calls[1]==base`，冗余但无害。
- `DoChat` 轮间不查 `ctx.Err()`（取消后仍会再发一次注定失败的请求），与旧循环一致、属行为保持，不在本次范围。

## 目标对账

- G1：到了 —— `platform/airouter/retry.go` 提供 `DoChat[T]`（预算/解析回调/重试改写/失败原因码/错误包裹 + Metadata 隔离）；5 处 dataenrichment 调用已迁移且手写循环清零；airouter 与 dataenrichment/service 测试全绿，行为逐项等价（verify.md §1/§3）。
- G2：到了 —— `git diff --name-only 48d45842^ HEAD` 恰 9 个允许文件；未动 signal_detect/signal_compose/highlights/tagmanagement/entity/Embed/单次 Chat/airouter 其它文件/其它会话脏文件；schema/接口/前端/配置零变化（verify.md §2）。
