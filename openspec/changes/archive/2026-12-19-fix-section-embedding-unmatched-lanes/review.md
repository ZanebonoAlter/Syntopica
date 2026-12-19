# fix-section-embedding-unmatched-lanes · review 建账

- 审查日期：2026-12-19
- 审查方式：`code-review` 子线程只读走查（不跑测试 / 构建），范围 = 本 change 3 个后端文件 + 10 个前端文件 + 4 份制品；意见由主线程按 receiving-code-review 纪律**先核实再改**。
- 结论：无 High；4 条 Medium 已修，1 条 Low 已修，2 条 Low 驳回。修复后回归：`go test ./internal/topicgraph/service/ -run 'SectionEmbed|EmbedSectionTexts|RetryableEmbed'` 全 PASS，`golangci-lint` / `go vet` 该包零报告，`pnpm test:unit DailyReportUnmatchedNotice --maxWorkers=2` 全绿。

### R-1 2026-12-19【Medium】多 binding 混合错误时可能漏重试
- **状态**：已修复（`isRetryableEmbedErr` 递归遍历 `Unwrap() []error`，任一 binding 可重试即重试；补「首个不可重试 + 次个可重试」「全不可重试」两条 Join 用例）

### R-2 2026-12-19【Medium】provider 返回 0 个向量没走短结果重试
- **状态**：已修复（`Code=no_response` 在本 helper 内按可重试处理，不动 airouter；spec「向量数不足视同失败」补「含 0 个」与「任一绑定可重试即重试」；补 1 条用例）

### R-3 2026-12-19【Medium】`errors.As` 穿透包装没有回归测试守着
- **状态**：已修复（补 `fmt.Errorf("%s: %w", …)` 与 `errors.Join` 两类穿透用例，断言调用次数与等待列表）

### R-4 2026-12-19【Medium】任务取消被记成 error 级「向量服务失败」
- **状态**：已修复（调用点先判 `context.Canceled` / `DeadlineExceeded` → `Warnf` 记 `cancelled`；spec「等待中上下文取消」补 AND 句；design D3 同步）

### R-5 2026-12-19【Low】backoffs 用切片而非数组、测试辅助多还原一个缝
- **状态**：已驳回（`len()` 对切片与数组等价；多还原一个缝是为将来改 backoffs 的用例兜底，零成本）

### R-6 2026-12-19【Low】span 没记重试次数
- **状态**：已驳回（日志已含 attempts；trace 属性不在本 change 契约内，不扩大改动面）

### R-7 2026-12-19【Low】「不加感叹符号」没有测试守着
- **状态**：已修复（`DailyReportUnmatchedNotice.test.ts` 加 `not.toMatch(/[!！]/)`）

- 审毕无发现（审查范围：重试循环边界与下标、调用点不变量（成功即 `len(Embeddings) >= want`）与日志四要素、测试缝还原与 `t.Parallel` 排查、阅读台接线（首子节点 / `selectedDetail.sections` / 直连 `handleRegenerate` / `blockedReason` 空串）、线索行去重（`hasDetail` 与 `v-if` 同步、禁用与 title 未动、全仓仅一处 `KeyEventMarkerActions`、watch 分区不受影响）、控件与样式红线（无裸 button / 字面色值 / `@keyframes` / `transition-all`，token 双主题有定义）、制品一致性（tasks 1.1–3.2 与 D1–D7 落点符号均存在）——8 项逐项通过）
