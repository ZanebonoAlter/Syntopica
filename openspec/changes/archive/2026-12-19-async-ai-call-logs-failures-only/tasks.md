## 1. 后端：开关与异步写入器 → G1 G2

- [x] 1.1 `aisettings` 新增 `ai_call_log_success_mode` 的 Load/Save（取值 `off|sampled|all`，缺省 `off`，非法值返回 error 不写库）与进程内缓存（保存即刷新；写入器每 30s 兜底刷新）；验证：`cd backend-go && go test -short -count=1 ./internal/platform/aisettings/...` 新增用例覆盖「缺省 off / 非法值被拒 / 保存后读到新值」且全绿。
- [x] 1.2 新建 `backend-go/internal/platform/airouter/call_log_writer.go`：进程级单例（有界 channel 2048 + 单 goroutine），满 50 条或每 1s 刷批；刷批用带 10s 超时的后台 ctx；批内按 `token_usage` 是否为空分两组多行 INSERT（空组 `Omit("token_usage")` 保 SQL NULL）；channel 满或刷批失败 → `dropped` 计数 + 带数量的 WARN，不阻塞不重试；验证：`go test -short -count=1 ./internal/platform/airouter/...` 新增用例「缓冲满时 Submit 立即返回」「空 token_usage 组落库为 NULL」「刷批出错只告警一次」全绿。
- [x] 1.3 小时计数器（逻辑调用级）：`Router.Chat` / `Router.Embed` 入口 `defer` 记一次（含缓存命中返回与本地判定失败），各返回路径把结果填进同一结构；按 `bucket_start × capability × route_name × 起决定作用的 provider_name/model` 累加 `calls/failures（全链失败）/degraded（非首次尝试即成功）/latency_sum_ms/prompt_tokens/completion_tokens（各次尝试 usage 之和）/unlogged` 与行级 `dropped`，随每次刷批对脏桶 UPSERT 到 `ai_call_stats_hourly`；验证：单测「100 次逻辑调用、3 次全链失败、2 次降级后成功、模式 off」→ `calls=100 failures=3 degraded=2 unlogged=95`，且同一逻辑调用多次尝试不重复计数。
- [x] 1.4 `store.go:LogCall` 改为补 TraceID 后 `Submit`：`success=false` 或带「必记」标记的行无条件入队，其余成功行按缓存模式（off 丢弃计入 unlogged / sampled 每 10 条取 1 / all 入队）判定；`router.go` 成功分支在 `idx > 0 || len(attempts) > 0` 时给行打不入库的「必记」标记（`gorm:"-"` 字段），覆盖顺位迁移与结构化降级两种成功行；验证：`go test -short -count=1 ./internal/platform/airouter/...` 现有用例全绿，新增用例覆盖「off 模式下结构化降级成功行仍入队」与三种模式的入队结果。
- [x] 1.5 `runtime.go` 关停链在 workers 段结束后、`logging.Close` 之前调用 `airouter.FlushCallLogs(ctx)`（5s 超时：停收 → 排空 → 末次刷批含计数）；验证：`bash scripts/dev/start-dev.sh --restart` 的关停日志出现一次 flush 行数记录，进程在超时内退出、`/health` 重新 200。

- [x] 1.6 数据增强域调用必记（D13）：`call_log_writer.go:Submit` 对 operation 前缀 `data_enrichment.` 的成功行跳过模式过滤直接入队（不走 `MustLog`，避免污染 `degraded`）；验证：`cd backend-go && go test -short -count=1 ./internal/platform/airouter/...` 新增用例「off 模式下 data_enrichment.* 首次成功行入队、unlogged 与 degraded 均不增」全绿。

## 2. 迁移与数据 → G3

- [x] 2.1 新增迁移 `20261219_0001`（`RunOutsideTx: true`，四段 Description「alter-table + drop-index + create-table | ai_call_logs / ai_call_stats_hourly / idx_ai_call_logs_success | 原因 async-ai-call-logs-failures-only：日志表改 UNLOGGED 省 WAL、删无查询使用的死索引、计数表喂观测统计 | 回退：SET LOGGED + 重建索引 + DROP TABLE ai_call_stats_hourly」）：`ALTER TABLE ai_call_logs SET UNLOGGED`、`DROP INDEX IF EXISTS idx_ai_call_logs_success`、`CREATE TABLE IF NOT EXISTS ai_call_stats_hourly`（主键 `bucket_start, capability, route_name, provider_name, model`，`calls/failures/degraded/latency_sum_ms/prompt_tokens/completion_tokens/unlogged/dropped` 均 `NOT NULL DEFAULT 0`）；验证：迁移测试（或一次性临时库）连跑两遍不报错，第二遍无操作。
- [x] 2.2 `models/ai_models.go`：新增 `AICallStatsHourly` GORM 模型（只用于读写，不注册 AutoMigrate）；`AICallLog` 新增不入库的「必记」标记字段（`gorm:"-"`）；去掉 `Success` 字段上的 `index:idx_ai_call_logs_success` tag；验证：`cd backend-go && go build ./...` 通过。
- [x] 2.3 `docs/reference/database/SCHEMA_CHANGELOG.md` 表尾追加一行（日期 / change / `20261219_0001` / ALTER-TABLE + DROP-INDEX + CREATE-TABLE / 对象 / 可逆性：`SET LOGGED` 与重建索引可逆，但崩溃后已清空的日志不可恢复 / 跨版本两向：旧应用连新库照常同步写（旧模型 tag 会在启动时把死索引建回来，无害）、新应用连未迁移库计数 UPSERT 仅告警 / 回退语句）；验证：表尾可见新行且列数与表头一致。

## 3. 查询接口 → G2 G3

- [x] 3.1 `GET /api/ai/call-logs`（`ai_call_log_handler.go`）与 `GET /api/ai/sessions/:session_id`（`session_handler.go`）响应顶层加 `success_mode`；off 模式下全成功的 session 返回 `success=true` + 空数组 + `success_mode:"off"`（不是 404）；验证：handler 测试断言 off 模式下两个接口的 `success_mode=="off"` 且全成功 session 为空态。
- [x] 3.2 `observability.go` 降级统计：`stats.calls/failures/degradations` 优先对窗口内 `ai_call_stats_hourly` 桶求和（逻辑调用口径），无桶小时回退按 `ai_call_logs` 行按 `trace_id` 分组计；响应加 `success_mode`；验证：单测覆盖「全有桶 / 全无桶回退 / 桶与无桶混合」三例 + 「结构化降级成功行存在时不判全链失败」，数值与 spec 场景一致。
- [x] 3.3 `ai_handler.go` settings：GET 响应带 `ai_call_log_success_mode`，POST 接受同名字段、非法值 400 且不改现值、合法值保存后刷新缓存；验证：handler 测试「非法值 400 / 合法值 200 并生效」。

## 4. 前端 → G2

- [x] 4.1 `front/app/api/aiAdmin.ts`：`saveSettings` 参数与 settings 返回类型加 `ai_call_log_success_mode`；验证：`cd front && pnpm exec nuxi typecheck` 0 错误。
- [x] 4.2 `SettingsSectionAiHealth.vue` 在 `<DegradationPanel>` 后新增「调用日志记录」小节（`AppSectionHeader` + 一行说明 + `AppSelect` 三项「仅失败与降级 / 抽样记录成功 / 全部记录」），改选即保存，加载时下拉禁用 + `AppSkeleton`，保存失败回滚并 `useNotify().error` 提示「保存失败，已恢复为 ××」（成功不提示，遵循 theming.md 即时保存规则）；验证：`cd front && pnpm test:unit SettingsSectionAiHealth --maxWorkers=2` 新增三例（显示当前模式 / 改选调用 saveSettings / 失败回滚）全绿。

## 5. 测试 → G1 G2 G3

- [x] 5.1 影响包回归：`cd backend-go && golangci-lint run ./internal/platform/airouter/... ./internal/platform/aisettings/... ./internal/platform/database/... ./internal/admin/... ./internal/app/... && go vet ./internal/platform/airouter/... ./internal/platform/aisettings/... ./internal/platform/database/... ./internal/admin/... ./internal/app/... && go test -short -count=1 -p 2 ./internal/platform/airouter/... ./internal/platform/aisettings/... ./internal/platform/database/... ./internal/admin/...`；验证：lint 0 问题、vet 通过、测试全绿。
- [x] 5.2 真库行为验证（部署后本机，只读查询）：见 8.4。

## 6. Review → G1 G3

- [x] 6.1 派 `code-review` 子线程对照本 change 的 specs / design 审 diff，重点：缓冲满与刷批失败绝不阻塞调用方、分两组插入的 NULL 语义、停服排空上限、「必记」标记覆盖顺位迁移与结构化降级两种成功行、`data_enrichment.` 前缀必记在 `Submit` 内判定且不计入 `degraded`、逻辑调用计数恰好一次（多尝试 / 缓存命中 / 本地失败返回路径）、stats 无桶回退、AutoMigrate 不重建死索引；意见逐条处理并回写 review.md。
- [x] 6.2 派 `ui-review` 子线程审「调用日志记录」小节四态与 ui-design.md 契约（入口位置 / 改选即保存 / 失败回滚 / 双视口）；截图证据由 `impl-light` 产出到 `openspec/changes/async-ai-call-logs-failures-only/ui-verification/report.md`（1440×900 与 1920×1080）。

## 7. 文档 → G2 G3

<!-- doc-impact: standard api database flow -->
- [x] 7.1 `bash scripts/harness/doc-impact.sh suggest` 后逐处更新：① `docs/reference/flow/ai-summary.md`「业务约束与不变量」——#7 加粗句改为「失败尝试与非首次尝试即成功的成功行必须写 ai_call_logs 审计，首次即成功按 ai_call_log_success_mode（off/sampled/all），每次逻辑调用计入 ai_call_stats_hourly」并补异步批量 / 刷批超时 / 丢行计数细节；#15 加粗句改为「降级观测必须是对 ai_call_logs 与 ai_call_stats_hourly 的纯读聚合」，细节补 stats 取桶与无桶回退；#10 补「表为 UNLOGGED，崩溃恢复后清空，小时计数不受影响」；#14 补「缓存命中行在 off 模式不落行、只计数」；⑤ `docs/reference/flow/data-enrichment.md` #7 细节补「数据增强域调用属必记行，不受开关影响（async-ai-call-logs-failures-only D13）」，`docs/reference/standard/backend/ai-logging.md` 与 `api/ai-call-logs.md` 落行规则同步补这一条；② `docs/reference/standard/backend/ai-logging.md`（MUST「每次调用完整记录」改为「失败与非首次尝试即成功必记、成功按开关」，补异步批量 / UNLOGGED 崩溃语义 / 响应 `success_mode` 字段 / 查询入口口径）；③ `docs/reference/api/` 中 AI settings、call-logs、sessions、observability 的响应字段；④ `docs/reference/database/tables/ai-routing.md`（`ai_call_logs` 标 UNLOGGED + 索引 6 个 + 新表 `ai_call_stats_hourly`）；验证：`bash scripts/harness/doc-impact.sh verify` 无遗漏项，`bash scripts/harness/constraint-digest.sh --brief --domains ai-summary` 输出的 #7 / #15 已是新句。

## 8. 验证 → G1 G2 G3

- [x] 8.1 后端门禁：`cd backend-go && golangci-lint run ./... && go vet ./... && go build ./...`；验证：期望 0 lint 问题、vet 与 build 通过。
- [x] 8.2 前端门禁：`cd front && pnpm lint && pnpm exec nuxi typecheck && pnpm test:unit SettingsSectionAiHealth DegradationPanel --maxWorkers=2`；验证：期望 lint / typecheck 0 错误、测试全绿。
- [x] 8.3 迁移幂等（一次性临时容器库，不碰真库）：`docker run --rm -d --name syntopica-mig-probe -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=probe pgvector/pgvector:pg18-trixie` 起库后，用该库跑一次 `go run ./cmd/server`（或迁移测试入口）再跑第二次；验证：第二次启动日志无迁移报错，`docker exec syntopica-mig-probe psql -U postgres -d probe -Atc "select relpersistence from pg_class where relname='ai_call_logs'"` 输出 `u`；用完 `docker rm -f syntopica-mig-probe`。
- [x] 8.4 部署后本机（`bash scripts/dev/start-dev.sh --restart`，等 10 分钟）：`docker exec syntopica-postgres psql -U postgres -d syntopica -Atc "select relpersistence from pg_class where relname='ai_call_logs'"` → `u`；`docker exec syntopica-postgres psql -U postgres -d syntopica -Atc "select count(*) from ai_call_logs where success and not is_fallback and created_at > now() - interval '10 minutes'"` → `0`（默认 off）；`docker exec syntopica-postgres psql -U postgres -d syntopica -Atc "select bucket_start, calls, failures, degraded, unlogged from ai_call_stats_hourly order by bucket_start desc limit 3"` → 有 `calls>0` 的行；`docker exec syntopica-postgres psql -U postgres -d syntopica -Atc "select count(*) from pg_indexes where tablename='ai_call_logs'"` → `6`；`curl --noproxy '*' -s 'http://localhost:5100/api/ai/observability/degradations?window=24h'` → `stats.calls` 大于失败行数且含 `success_mode:"off"`。
- [x] 8.5 verify.md：构建 / vet / lint / 测试输出、迁移输出、文档改动清单、`git diff --stat`、部署后影响与需要用户操作的三点（默认 off、开关位置、崩溃后日志清空）由主线程补记。
