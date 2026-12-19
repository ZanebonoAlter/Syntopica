## Context

动机见 proposal.md「Why」。与方案直接相关的现状与约束：

- **写路径**：`backend-go/internal/platform/airouter/store.go:LogCall` 同步 `db.Create`；`router.go` 9 处调用点都传调用方的 ctx，但 ctx 只用于起 span / 取 trace_id（从未 `WithContext`），连接也没设全局 `statement_timeout`——这条 INSERT 没有任何上限。错误被 `_ =` 吞掉（失败无日志）。`token_usage` 为空时走 `Omit("token_usage")` 让 DB 置 SQL NULL——空串不是合法 JSONB。
- **行粒度**：每次 HTTP 尝试 1 行（结构化降级链每档 1 行失败），最终成功再 1 行；embedding 缓存命中也写 `success=true` 行（`request_meta.cache_hit=true`，共 3 处）；同一逻辑调用共享 `trace_id`。`is_fallback` 只在供应商顺位迁移后成功时为 true（`idx > 0`），**同一供应商上的结构化降级（json_schema→json_object）成功行 `is_fallback=false`**，只靠 `request_meta.structured_stage` 区分。
- **Store / Router 都不唯一**：`runtime.go:114/120` 为健康探测另建 `airouter.NewStore(database.DB)`；`NewRouter()` 也按服务各建一个（extractor / 标签描述 / embedding 服务），并发信号量因此是实例级的。写入器不能挂在单个 Store / Router 实例上。
- **读方只有三个**：`admin/handler/ai_call_log_handler.go`（列表）、`admin/handler/session_handler.go`（按 session 聚合 `total_tokens`）、`airouter/observability.go`（降级统计 + 事件流，喂设置页观测块与能力行健康点）。业务代码只写不读，前端没有直接消费 call-logs 的页面。观测统计按 `trace_id` 分组：`calls`＝组数；一组里找不到成功行就判「全链失败」；结构化 / 顺位迁移事件都要读成功行——所以「只记失败」会把每次降级误判成全链失败，必须把「非首次尝试即成功」的成功行一起留下。
- **关停链**：`runtime.go` 分三段有界关停（http 5s → registry 30s → workers 10s），之后走 defer 链（含 `logging.Close`）。
- **迁移机制**：`migrator.go:runMigrationsList` 默认在事务内跑，`Migration.RunOutsideTx=true` 才在裸 db 上执行；`database/_conventions.md` 要求版本迁移 + 四段 Description + 台账行 + 双向跨版本说明。
- **运行环境**：树莓派 SD 卡，Postgres 在 Docker；`ai_call_logs` 148 MB / 7 个索引 / 7 天保留（`job_log_cleanup.go`）。索引里 `idx_ai_call_logs_success` 没有任何查询使用（死索引），且由 GORM tag 声明、AutoMigrate 维护——删它必须同时去 tag。
- **规范约束**：`standard/backend/ai-logging.md` 现为 MUST 全量记录（本 change 按用户拍板降级为可配）；`flow/ai-summary.md`「业务约束与不变量」#7（每次尝试必写审计）与 #15（降级观测是对 ai_call_logs 的纯读聚合）是约束注入的顶层红线句，#14 细节写明缓存命中也落行；`ai-route-observability` spec 要求观测块无写操作。

## Goals / Non-Goals

**Goals:**

- AI 调用主路径上不再有 `ai_call_logs` 的同步写；刷批失败或缓冲满都只影响日志本身，不影响调用结果与耗时。
- 默认模式下每天落行数从 1.3～1.5 万降到几百（失败 + 降级），WAL 写入归零。
- 观测面板的三个统计数字在默认模式下仍等于真实值。
- 开关可逆：切回 `all` 即恢复变更前的全量回放能力，不需要改代码。

**Non-Goals:**

- 不改 `router.go` 日志调用点的落库字段与调用逻辑（只多传一个不入库的「必记」标记）；不改 `ai_call_logs` 列结构与保留期。
- 不做成功调用的逐条 token 账目（只有小时汇总）；不暴露小时计数表的独立 UI / API。
- 不处理打标队列并发、模型健康门（见 intent N1）。

## Decisions

### D1. 写入器是进程级单例，不挂在 Store 实例上

- **结论**：新增包级 `callLogWriter`（有界 channel + 单 goroutine + 计数器），`Store.LogCall` 只负责补 TraceID 后 `Submit`；由 `airouter.StartCallLogs(db)` 显式启动（server 在 `runtime.go`，五个 `cmd/*` 独立入口各自启动并在退出前 `FlushCallLogs`），不做懒初始化——测试里大量临时库会反复重绑；未启动就 `Submit` 时进程内 WARN 一次，不静默丢。
- **落点**：`backend-go/internal/platform/airouter/call_log_writer.go:StartCallLogs`、`backend-go/internal/platform/airouter/store.go:LogCall`
- **取舍**：按 Store 实例各建一个写入器——`NewStore` 在 runtime 里被多次调用（健康探测），会出现多个 goroutine / 多个缓冲，丢行计数与排空都要乘倍数，否决。

### D2. 开关判定在入队时做，模式值用进程内缓存

- **结论**：`Submit` 读一个 atomic 缓存的模式值决定成功行是否入队（失败行、降级行无条件入队）；缓存由 settings 保存路径即时刷新，写入器每 30 秒兜底刷新一次。
- **落点**：Scenario「关闭成功记录时普通成功行不落库」
- **取舍**：每次调用读 `ai_settings`——在热路径上新增一次 DB 读，正是本 change 要拿掉的东西；推到刷批时再判——被丢的成功行仍占缓冲，且模式值仍要读；均否决。

### D3. 批内按 `token_usage` 是否为空分两组插入

- **结论**：一批行拆成「有 usage」与「无 usage」两组，各自一条多行 INSERT；无 usage 组 `Omit("token_usage")`，保持 SQL NULL 语义不变。
- **落点**：`backend-go/internal/platform/airouter/call_log_writer.go:flushRows`
- **取舍**：把空值写成 JSONB `null` 字符串——违反 spec「 SHALL 为 NULL」且改变消费方的 NULL 判断；每行单独 Create——回到 N 次 fsync；均否决。

### D4. 缓冲满时丢行不阻塞

- **结论**：channel 容量 2048；满则 `select default` 丢弃、`dropped` 计数 +1，下一次刷批打一条带数量的 WARN；刷批用带 10 秒超时的后台 ctx（数据库没有全局语句超时，不能再出现无上限等待），刷批失败同样计入 `dropped` 并 WARN，不做无限重试；关停信号发出后迟到的行同样计入 `dropped`，`FlushAndStop` 返回前打一条关停丢行汇总。
- **落点**：Scenario「缓冲区满不阻塞调用方」
- **取舍**：阻塞调用方——把 DB 背压重新接回 AI 调用（就是这次事故）；无界切片——8 GB 的机器上风暴时有内存风险；均否决。

### D5. 失败行与「非首次尝试即成功」的成功行必记，不是纯「只记失败」

- **结论**：`success=false` 的行在所有模式下落库；Router 在成功分支给日志行打一个不入库的「必记」标记（`idx > 0` 顺位迁移，或 `len(attempts) > 0` 结构化降级），写入器对标记者无条件入队。只看 `is_fallback` 不够——同一供应商上的结构化降级成功行 `is_fallback=false`。
- **落点**：`backend-go/internal/platform/airouter/router.go`
- **取舍**：纯「只记失败」——观测面板最有价值的「主模型挂了、备胎撑住」「json_schema 挂了、json_object 撑住」事件会消失，且每个有过失败尝试的调用都会被 `restoreGroup` 判成全链失败，`Failures` 虚高；只按 `is_fallback` 必记——结构化降级的成功行被丢，同样误判全链失败；均否决。

### D6. 新增小时计数表，按逻辑调用计数，供观测统计

- **结论**：`ai_call_stats_hourly`（logged 表）按小时 × capability × route × 起决定作用的 provider/model 累加 `calls / failures（全链失败）/ degraded（非首次尝试即成功）/ latency_sum / tokens / unlogged` 与行级 `dropped`；`Router.Chat` / `Router.Embed` 入口 `defer` 记一次（各返回路径把结果填进同一个结构，含缓存命中返回），随刷批 UPSERT；`observability.go` 的 `stats` 优先取桶，无桶小时回退按日志行分组——口径与变更前按 `trace_id` 分组一致。
- **落点**：`backend-go/internal/platform/airouter/call_stats.go`、`backend-go/internal/platform/airouter/router.go`（`Chat` / `Embed` 入口的 `defer RecordCall`）、`backend-go/internal/platform/airouter/observability.go`（读侧）
- **取舍**：stats 只数日志行——off 模式下「调用总数」塌缩成失败数，面板失真；按行（每次尝试）计数——`calls` 会变成尝试数，与面板原来的「逻辑调用数」口径对不上；纯内存计数——重启即丢，7 天窗口永远不准；均否决。

### D7. UNLOGGED 用 `RunOutsideTx` 迁移执行

- **结论**：迁移 `20261219_0001`（`RunOutsideTx: true`）：`ALTER TABLE ai_call_logs SET UNLOGGED` + `CREATE TABLE IF NOT EXISTS ai_call_stats_hourly (...)` + 主键；幂等，可重跑。
- **落点**：`backend-go/internal/platform/database/migrator.go:runMigrationsList`
- **取舍**：事务内迁移——Postgres 不允许 `SET UNLOGGED` 在事务块内执行，会直接报错；会话级 `synchronous_commit=off`——仍写 WAL，且影响面是整个连接；重建表——丢现存日志行、重建 7 个索引；均否决。

### D8. 开关放既有 settings API，UI 放 AI 健康 tab 的新小节而非观测块内

- **结论**：`ai_settings.ai_call_log_success_mode` 经既有 `GET/POST /api/ai/settings` 读写；前端在 `SettingsSectionAiHealth.vue` 的 `<DegradationPanel>` 之后新增「调用日志记录」小节（`AppSelect` 改选即保存、失败回滚）。`DegradationPanel.vue` 不改。
- **落点**：`front/app/features/settings/components/SettingsSectionAiHealth.vue`
- **取舍**：放进观测块——违反 spec「观测块 SHALL NOT 提供任何写操作」；只做 API 不做 UI——用户要的是「需要回放时一开就有」的开关，让他 curl 不合预期；放定时任务面板——语境不相关；均否决。

### D9. `sampled` = 进程内顺序计数每 10 条取 1 条

- **结论**：写入器维护成功行计数器，`count % 10 == 0` 的行入队，其余计入 `unlogged`。
- **落点**：Scenario「抽样模式每十条一条」
- **取舍**：随机数——测试不可确定、小样本下忽多忽少；按 trace_id 哈希——非编排调用 trace_id 可能为空，且会让整个 session 全进或全不出，抽样失去「看延迟趋势」的意义；均否决。

### D10. 关停排空挂在 workers 停止之后、`logging.Close` 之前，5 秒上限

- **结论**：`runtime.go` 关停链在 workers 段结束后调用 `airouter.FlushCallLogs(ctx)`（5s 超时）：停止接收、排空 channel、最后一次刷批（含计数 UPSERT）。
- **落点**：`backend-go/internal/app/runtime.go`
- **取舍**：不排空——每次部署丢最多 1 秒的行；无上限等待——DB 卡住时关停挂死；均否决。

### D11. 顺手删掉死索引 `idx_ai_call_logs_success`，并去掉模型上的声明

- **结论**：同一迁移 `DROP INDEX IF EXISTS idx_ai_call_logs_success`，同时删掉 `AICallLog.Success` 字段上的 `index:idx_ai_call_logs_success` tag——该索引由 AutoMigrate 按 tag 维护，不去 tag 重启就会建回来。其余 6 个索引各有查询在用，不动。
- **落点**：`backend-go/internal/models/ai_models.go:AICallLog`
- **取舍**：只删索引不去 tag——下次启动 AutoMigrate 重建，等于没删；把 `capability` / `trace` 索引也一起删——`ListCallLogs` 按 capability 过滤在用，trace 索引虽无定点查询但属于回放排障的既有能力，本 change 不扩大战线；否决。

### D12. 注入红线随行为一起改写，不留「文档说必记、代码按开关」的缝

- **结论**：`flow/ai-summary.md`「业务约束与不变量」#7、#15 的**加粗顶层句**与细节同步改写（#7：失败尝试与非首次尝试即成功的成功行必写、首次即成功按开关、异步批量、每次逻辑调用计入小时计数；#15：stats 取小时计数、无桶小时回退按行分组，events 仍来自 ai_call_logs；#10 补 UNLOGGED 崩溃语义；#14 补缓存命中行在 off 模式只计数），`standard/backend/ai-logging.md` 的 MUST 同步降级。
- **落点**：无代码落点：`docs/reference/flow/ai-summary.md`「业务约束与不变量」#7 / #15 加粗句与 #10 / #14 细节，因为 约束注入的数据源就是这一节的顶层加粗句，只改代码不改它，后续会话仍会按旧红线拦截本行为
- **取舍**：只改 `standard/backend/ai-logging.md`——注入的是 flow 红线句，规范文档改了也拦不住后续会话按 #7 判违规；保留旧红线并在 change 里标「经用户授权绕过」——每次相关改动都要重新解释一遍，红线形同虚设；均否决。

### D13. 数据增强域调用始终全记（用户 2026-12-19 拍板）

- **结论**：operation 以 `data_enrichment.` 开头的调用视为必记——成功行也无条件落库，不受 `ai_call_log_success_mode` 影响。判定放在写入器 `Submit` 里按 operation 前缀做，**不**通过给行打 `MustLog` 标记实现（`MustLog` 同时承担「非首次尝试即成功」的 `degraded` 计数语义，混用会把每次数据增强调用都算成降级）。
- **落点**：`backend-go/internal/platform/airouter/call_log_writer.go:Submit`
- **取舍**：改写 `flow/data-enrichment.md` #7「每次切片的输入输出必须可经 ai_call_logs 与 result jsonb 全链路重建」为「需要时切全量」——版块调查 agent 链路靠日志里的 prompt 回放纠错过程，默认模式下查不出一次成功切片为什么这么输出，且该域一天调用次数很少、保留全记对写入压力影响可忽略；用 `MustLog` 标记实现——污染 `degraded` 计数；均否决。

## Risks / Trade-offs

- [UNLOGGED：崩溃恢复后 `ai_call_logs` 清空] → 用户已接受；小时计数是 logged 表不受影响；`pg_dump` 备份含 unlogged 表；写进规范与台账的「跨版本注意」。
- [风暴期缓冲满丢行（含失败行）] → 2048 容量远大于观测到的峰值（约 5 次/秒）；丢弃计入 `dropped` 并 WARN；计数始终准确。
- [off 模式下有过失败尝试的调用被观测误判为全链失败] → D5 的「必记」标记覆盖顺位迁移与结构化降级两种成功行；spec 场景「结构化降级后成功也落库」「结构化降级事件不丢」可验。
- [观测统计在部署时刻有接缝：部署前小时无桶] → 回退按行数，spec 场景「部署前的历史小时回退按行数」覆盖。部署当小时「最早桶整点 → 部署时刻」之间的旧行既不回退也无桶，该小时会少算，窗口滚出自愈（R-7，知悉不改）。
- [off 模式下 session 的 token 汇总变成下界] → 响应带 `success_mode`；规范与 API 文档写明；需要精确账目时切 `all`。
- [刷批错误不再出现在调用点] → 每次刷批失败 WARN 带行数并计入 `dropped`，不会静默。
- [关停多花 ≤5 秒] → 有界超时；正常情况缓冲 1 秒内已刷空。
- [开关缓存最长 30 秒过期] → 保存路径即时刷新同进程缓存，只有「绕过 API 直接改库」才依赖 30 秒兜底。

## Migration Plan

1. 部署新二进制 → 启动时跑迁移 `20261219_0001`（事务外、幂等）：`ai_call_logs` 转 UNLOGGED、建 `ai_call_stats_hourly`。
2. 写入器懒启动；开关缺省 `off`，立即生效：此后只有失败与降级行落库。
3. 回退：回滚代码即可——旧代码对 UNLOGGED 表照常同步写，列结构未变；若要恢复 WAL，用一条 revert 迁移 `ALTER TABLE ai_call_logs SET LOGGED`；`ai_call_stats_hourly` 与 settings 键留着无害，旧代码不读。
4. 跨版本：旧应用连新库正常；新应用连未迁移的库 → 计数 UPSERT 报错只 WARN，日志行照常异步写。

## Open Questions

- 小时计数里的 token 汇总要不要暴露到 API / 面板（例如显示「今日 token」）？列已埋，暂无消费方，不影响本 change 的 specs 与任务拆分。
- `sampled` 的比例是否需要可配？当前固定 1/10，有需要再加一个 settings 键，不影响现有契约。

## 核心逻辑（伪代码）

### 关键数据结构（签名级）

```go
// 存 ai_settings.ai_call_log_success_mode；缺省 "off"；非法值在 API 层拒绝（400），读到库里的历史脏值按 "off" 处理并 WARN 一次
type SuccessMode string // "off" | "sampled" | "all"

// 进程级单例（sync.Once）；NewStore / NewRouter 建多少个实例都共用同一个
type CallLogWriter struct {
    db     *gorm.DB                 // nil = 停用态：Submit 丢弃并进程内 WARN 一次，RecordCall 仍更新内存计数
    ch     chan *models.AICallLog   // 有界 2048
    stop   chan struct{}
    wg     sync.WaitGroup
    mode   atomic.Value             // SuccessMode；保存设置时立即刷新 + 每 30s 兜底刷新；Submit 不读库
    seq    atomic.Uint64            // sampled 模式的进程内顺序号
    stats  *callStats
}

// 既有列一个不动，只多一个不入库的标记
// MustLog 在 router.go 成功分支置位：idx > 0（供应商顺位迁移后成功）或 走了结构化降级链（最终档位 ≠ vendor 声明档位）
type AICallLog struct { /* …既有字段… */; MustLog bool `gorm:"-"` }

// 小时计数器：累计值放内存，刷批时只写「增量」
type callStats struct {
    mu      sync.Mutex
    buckets map[statsKey]*statsVal // 本进程累计
    flushed map[statsKey]*statsVal // 已 UPSERT 进库的累计；增量 = buckets − flushed
    dirty   map[statsKey]struct{}
}
type statsKey  struct { Hour time.Time /* 逻辑调用开始时间取整点 */; Capability, Route, Provider, Model string }
type statsVal  struct { Calls, Failures, Degraded, LatencySumMs, PromptTokens, CompletionTokens, Unlogged, Dropped int64 }

// Chat / Embed 入口建一个，各返回路径往里填，defer 记一次
type callOutcome struct {
    key             statsKey
    start           time.Time
    success         bool
    degraded        bool // 非首次尝试即成功
    promptTok, completionTok int // 各次尝试 usage 之和
}
```

### 主流程

```go
// 调用方 goroutine 执行；永不阻塞、永不 panic
func (w *CallLogWriter) Submit(row *AICallLog) {
    if w.db == nil { return }
    if row.Success && !row.MustLog && !alwaysLogged(row.Operation) { // 失败行 / 必记行 / data_enrichment.*（D13）不进这段
        switch w.mode.Load() {
        case "off":
            w.stats.addUnlogged(row); return
        case "sampled":
            if w.seq.Add(1)%10 != 0 { w.stats.addUnlogged(row); return }
        }
    }
    select {
    case w.ch <- row:
    default: // 缓冲满：丢这一行，计数 + 合并告警
        w.stats.add(row.key(), dropped: 1); w.noteDropped()
    }
}

// 唯一的写库 goroutine
func (w *CallLogWriter) run() {
    defer w.wg.Done()
    batch, tick, ticks := []*AICallLog{}, time.NewTicker(time.Second), 0
    for {
        select {
        case row := <-w.ch:
            batch = append(batch, row)
            if len(batch) >= 50 { w.flushRows(batch); batch = nil; w.flushStats() }
        case <-tick.C:
            if len(batch) > 0 { w.flushRows(batch); batch = nil }
            w.flushStats()
            if ticks++; ticks%30 == 0 { w.refreshMode() } // 兜底：设置在别处被改也能追上
        case <-w.stop:
            for { // 先把缓冲里剩下的排干
                select { case row := <-w.ch: batch = append(batch, row); default: goto drained }
            }
        drained:
            if len(batch) > 0 { w.flushRows(batch) }
            w.flushStats()
            return
        }
    }
}

func (w *CallLogWriter) flushRows(batch []*AICallLog) {
    ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second); defer cancel()
    noTok, withTok := splitByTokenUsage(batch) // 空组必须 Omit("token_usage") 才是 SQL NULL
    err := errors.Join(
        w.db.WithContext(ctx).Omit("token_usage").CreateInBatches(noTok, min(len(noTok), 500)).Error,
        w.db.WithContext(ctx).CreateInBatches(withTok, min(len(withTok), 500)).Error)
    if err != nil { // 不重试行：计入 dropped + 一条带数量的 WARN
        w.stats.addDropped(batch); w.warnDroppedOnce(err)
    }
}

func (w *CallLogWriter) flushStats() { // 只有写库 goroutine 调用
    delta := w.stats.takeDelta() // buckets − flushed；无脏桶直接返回
    if len(delta) == 0 { return }
    ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second); defer cancel()
    // INSERT … ON CONFLICT (bucket_start, capability, route_name, provider_name, model)
    //   DO UPDATE SET calls = ai_call_stats_hourly.calls + EXCLUDED.calls, …（八列都累加）
    if err := w.upsertAdd(ctx, delta); err != nil { w.stats.putDeltaBack(delta); w.warnStatsOnce(err) }
}

// 停服顺序：HTTP server Shutdown → 后台 worker Stop → FlushAndStop(≤5s) → logging.Close
func (w *CallLogWriter) FlushAndStop(ctx context.Context) error {
    close(w.stop)
    done := make(chan struct{})
    go func() { w.wg.Wait(); close(done) }()
    select { case <-done: return nil; case <-ctx.Done(): return ctx.Err() }
}

// Router.Chat（Embed 同形）：唯一计数点
func (r *Router) Chat(ctx context.Context, req *ChatRequest) (*ChatResult, error) {
    o := newCallOutcome(req.Capability, r.route.Name)
    defer func() { r.writer.RecordCall(o) }() // 成功 / 全链失败 / 本地校验失败 都恰好记一次
    // …既有循环不动：每次尝试结束 o.promptTok += usage.PromptTokens …
    // 成功：o.key.Provider/Model = 应答的那次绑定；o.degraded = idx > 0 || 走了结构化降级链
    // 全链失败：o.key.Provider/Model = 最后尝试的绑定
}
```

### 读侧：观测统计的无桶回退

```go
func (s *Store) QueryDegradations(ctx context.Context, window time.Duration) (*Degradations, error) {
    since := time.Now().Add(-window)
    first := s.firstStatsBucket(ctx, since)        // 计数表里最早的桶；表空 → 零值
    stats := s.sumStats(ctx, since)                // calls / failures / degraded（= degradations）
    if first.IsZero() || since.Before(first) {     // 窗口里有「部署前」时段
        until := min(first, time.Now())
        stats.add(s.statsFromRows(ctx, since, until)) // 既有 restoreGroup 口径：按 trace_id 分组，找不到成功行 = 全链失败
    }
    events := s.degradationEvents(ctx, since)      // 不变：仍从 ai_call_logs 读，失败行与必记成功行一定在
    stats.SuccessMode = s.writer.Mode()
    return stats, events, nil
}
```

### 失败与边界分支

- **空批 / 空增量**：`flushRows` 与 `flushStats` 对空输入直接返回，不发 SQL。
- **两组里有一组为空**：只发另一组的 INSERT；`CreateInBatches` 的批次大小取 `min(组大小, 500)`，避免传 0。
- **Submit 与 FlushAndStop 并发**：`stop` 关闭后调用方已全部停止（HTTP Shutdown 在前）；缓冲排干用非阻塞读，不会因为生产者晚到而卡住；晚到的行落进 `default` 分支被丢弃并计数。
- **flushStats 失败**：增量留在内存（`putDeltaBack`），下个 tick 再试；进程退出前仍没写进去的增量随进程丢失（已写进去的桶不丢）。
- **模式值被改成非法值**：读取侧按 `off` 处理 + WARN 一次；API 侧保存时 400 拒绝，正常路径进不来。
- **重启**：内存计数从 0 开始，UPSERT 用「累加增量」而不是覆盖，所以不会把库里已有的小时桶冲掉。
- **`ai_call_logs` 迁移前崩溃**：表仍是 logged，行为同变更前；迁移后崩溃：日志行清空、计数表不受影响，业务路径不读日志行，不受影响。
