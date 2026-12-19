# rework-ai-model-manager-and-nav-badges · Review 记录

> 来源：`code-review` 子线程（2026-12-14，审 change 制品 + 后端/前端未提交实现）与 `impl-light` 实机取证（`ui-verification/report.md`）的顺带发现。
> 处置纪律：规范内（spec / design / ui-design 已写）的直接修；**超出规范的建议不自行改代码**，先经 `openspec update` 补决策或留后续 change——主线程曾自加的 4 处改动已全部退回子线程实现原样（见「已撤回」）。

## 结论（一句话）

契约兑现、无阻断项；用户拍板「只做规范内」：R-1 / R-6 / R-7 / R-14 / U-1 / U-2 已处理，其余建议留后续 change。主线程曾自加的 4 处改动已全部退回子线程实现原样（见「已撤回」）。

## 阻断（必须修才能归档）

无。

## 回归（行为与 spec / 既有语义不一致）

### R-1 2026-12-14【High】`TestTestAIModelTimesOutAtVendorTimeout` 偶发失败：断言绑死了一句竞态文案

- **状态**：已修复

- **位置**：`backend-go/internal/admin/handler/ai_model_test.go:180`（vendor 超时设 1 秒，ctx 与 `http.Client.Timeout` 同时 1 秒，文案在 `context deadline exceeded` 与 `Client.Timeout exceeded…` 间竞态）
- **处置**：已处理（2026-12-14）——断言改为耗时 < 5s + `success=false` + 文案含 timeout/deadline，产品行为不变。

### R-2 2026-12-14【Medium】`client.ts` 改了全局行为（HTTP 200 + `success=false` 透传为失败），tasks / design 没记录

- **状态**：已采纳

- **位置**：`front/app/api/client.ts:73-85`
- **处置**：已记录——`design.md` 新增 D0、`tasks.md` 2.4 补条目。该改动是 spec「上游失败 200 + success=false」在既有 client 语义下生效的前提，保留实现。

### R-3 2026-12-14【Medium】models.dev 并发合并绑在首个请求的 ctx 上

- **状态**：已驳回（超出 design D12 字面，用户拍板留后续 change）

- **位置**：`backend-go/internal/platform/modelcatalog/modelsdev.go:snapshotFor`
- **问题**：首个调用方中途取消会中断其他等待同一次拉取的请求。
- **处置**：超出 design D12 字面（「并发只拉一次」未规定取消语义）。主线程曾试加 `context.WithoutCancel`，**已撤回**；用户拍板留后续 change。

### R-4 2026-12-14【Medium】缓存过期且上游挂起时，每次查询都要等满 30 秒才回退旧缓存

- **状态**：已驳回（同 R-3，留后续 change）

- **位置**：同上
- **处置**：超出 design D12（已明确「过期后每次重试」）。主线程曾试加 2 分钟负缓存并改了既有测试断言，**已撤回**；用户拍板留后续 change。

### R-5 2026-12-14【Medium】跨供应商同名模型消歧用的是用户可改的供应商名

- **状态**：已驳回（design 已接受同名歧义风险，留后续 change）

- **位置**：`AIModelDetail.vue` 调 `lookupModelMetadata(model, vendor.name)`
- **处置**：design D12 已把「同名歧义」列为接受的风险（可手改兜底）。建议优先传 `preset_id`，属优化；用户拍板留后续 change。

### R-6 2026-12-14【Low】红线 7「每次调用必写 ai_call_logs」的「模型测试不写审计」例外未写进 flow 文档

- **状态**：已采纳

- **处置**：已处理——`flow/ai-summary.md` 约束 7 补「唯一例外」说明并加变更溯源行。

### R-7 2026-12-14【Low】tasks.md 全部未勾选

- **状态**：已采纳

- **处置**：已按实际完成度勾选。

### R-14 2026-12-14【Low】`supports_vision`「缺失值为 null」口径 spec 与实现有出入

- **状态**：已修复

- **问题**：spec 场景写「缺失值为 null」，实现是无图片信息即 `false`；「填入模型信息」命中时会把用户手填的「图片输入=开」覆盖成关（design 伪代码与 `modelsdev_test.go` 都有意选了 false）。
- **处置**：已处理（用户拍板按 spec）——后端 `SupportsVision *bool`（无图片模态信息 → JSON null），前端 null 不覆盖草稿开关，类型 `boolean | null`，API 文档措辞同步；A-11 取证仍有效。

## 建议（不阻断）——用户拍板全部留后续 change

### R-8 2026-12-14【Low】`AIModelDetail` 的 `watch(() => props.model.id)` 是死代码（父组件 `:key` 强制重建）

- **状态**：已驳回（低风险建议，用户拍板留后续 change）

- **处置**：待用户拍板是否纳入。

### R-9 2026-12-14【Low】上下文 / 输出填小数会把 Go JSON 原始报错甩给用户

- **状态**：已驳回（低风险建议，用户拍板留后续 change）

- **处置**：待用户拍板（前端 `Math.trunc` 或拦截）。

### R-10 2026-12-14【Low】`store_vendor_test.go` 一条 W8-8 注释归属错位

- **状态**：已驳回（低风险建议，用户拍板留后续 change）

- **处置**：待用户拍板。

### R-11 2026-12-14【Low】`AIModelDetail.vue` 未纳入 z-index 字面量守卫 `PILOT_FILES`

- **状态**：已驳回（低风险建议，用户拍板留后续 change）

- **处置**：待用户拍板。

### R-12 2026-12-14【Low】`@changed` 挂在所有 section 组件上（只有两个会发）

- **状态**：已驳回（低风险建议，用户拍板留后续 change）

- **处置**：接受现状或收窄，待用户拍板。

### R-13 2026-12-14【Low】模型测试接口把所有 DB 错误都当 404

- **状态**：已驳回（低风险建议，用户拍板留后续 change）

- **处置**：待用户拍板（`errors.Is(err, gorm.ErrRecordNotFound)` 区分 404/500）。

### R-15 2026-12-14【Low】测试分支缺口（vendor 超时 ≤0 用 30s 全无覆盖、`upstream_unavailable` 组件层只测了 `success:false`）

- **状态**：已驳回（低风险建议，用户拍板留后续 change）

- **处置**：待用户拍板。

## UI 实机取证顺带发现

### U-1 2026-12-14【Low】`VendorDialog` 关闭再打开带着上次的预设搜索词

- **状态**：已修复

- **处置**：已处理——契约补进 ui-design（弹窗节 / D13 / A-12）与 spec，实现把 `presetQuery` 声明挪到 `watch(modelValue)` 之前并在打开时清空，补单测，重拍 `a12-reopen-search-cleared-1440x900.png`。

### U-2 2026-12-14【Low】非法 `?model=999999` 回退首模型时地址栏保留原值（原型会改写 URL）

- **状态**：已修复

- **处置**：已处理——契约补进 ui-design（交互契约 / D7 / A-2）与 spec（回退时 URL 改写为实际选中 id），实现加带 section 守卫的回写 watch（跳其它 section 不携带 `model`），补单测，重拍 `a2-model-invalid-url-rewritten-1440x900.png`。

## 已撤回（主线程自加、不在规范内的改动）

| 文件 | 撤回内容 | 对应 |
| --- | --- | --- |
| `backend-go/internal/platform/modelcatalog/modelsdev.go` | `staleRetryBackoff` 负缓存 + `lastFailure`；`context.WithoutCancel` | R-3 / R-4 |
| `backend-go/internal/platform/modelcatalog/modelsdev_test.go` | 被改掉的「过期后每次查询都重试上游」断言 | R-4 |
| `front/app/features/ai/components/VendorDialog.vue` | 打开弹窗时清空 `presetQuery` | U-1 |
| `front/app/features/ai/components/AIProviderManagement.vue` | 非法 model 回退时回写 URL 的 watch | U-2 |
| `front/app/api/client.ts` | 对子线程实现的无行为重构 | — |

撤回后复验：`go test ./internal/platform/modelcatalog` 通过、`golangci-lint` 0 issues；前端受影响 11 个测试文件 145 用例全绿、`nuxi typecheck` 与 `pnpm lint` 0 error。

## 覆盖确认（审查员结论摘录）

- 五个新字段从迁移到接口到表单贯通；GORM/json tag 正确；`UpsertModel` 校验闸门对所有写路径生效；刷新只更新 `last_seen_at/status`，手填字段与来源保留。
- 模型测试直接调 client，不写 `ai_call_logs`（断言日志计数 0）、不改模型/路由；超时 `min(30s, vendor.timeout_seconds)` 经 `ctx` 生效。
- models.dev：精确匹配、vendor 优先、文档顺序首个、并发合并、过期缓存兜底；响应字段与前端类型一一对应。
- 前端：左树右详情、URL 选中与回退、窄屏互斥、保存失败保留草稿、测试内联、填入三态、信息卡两栏/单栏、VendorDialog 锁定与校验、红点两项 fail-open + changed 即时刷新均有测试；`primitives-contract` 基线未升。
