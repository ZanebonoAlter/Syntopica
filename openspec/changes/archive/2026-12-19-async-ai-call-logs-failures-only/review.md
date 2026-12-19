# review · async-ai-call-logs-failures-only

## 范围

**对照的契约**：`specs/ai-logging/spec.md`（落行规则 / 异步写入 / UNLOGGED / 开关 / 小时聚合 / 查询 API）、`specs/ai-route-observability/spec.md`、`design.md` D1–D13 + 伪代码、`design-diagram.md`（数值抽查）、`ui-design.md`、`tasks.md`、`docs/reference/flow/ai-summary.md`「业务约束与不变量」#7/#8/#10/#14/#15/#18。

**审了什么**（读代码 + `rg` / `git diff` 取证，未跑任何命令）：
- 后端新增：`call_log_writer.go`、`call_stats.go`、`aisettings/call_log_mode.go`、`database/ai_call_stats_migration.go`；测试 `call_log_writer_test.go`、`call_log_mode_test.go`
- 后端修改：`router.go`（Chat / LogLocalFailure / Embed / embedBatch / embedViaBindings 全路径）、`store.go:LogCall`、`openai_compatible.go`、`observability.go`、`admin/handler/{ai,ai_call_log,session}_handler.go`、`app/runtime.go`、`models/ai_models.go`、`postgres_migrations.go`、各 `*_test.go` diff
- 前端：`aiAdmin.ts`、`SettingsSectionAiHealth.vue`（脚本 + 模板）、`SettingsSectionAiHealth.test.ts` 用例清单
- 文档：`flow/ai-summary.md` #7/#10/#14/#15 现文、`flow/data-enrichment.md` #7、`api/{ai-admin,ai-call-logs,ai-sessions,_index}.md`、`database/{_index,SCHEMA_CHANGELOG}.md`、`database/tables/ai-routing.md`、`standard/backend/ai-logging.md`（数值与口径段）

**没审 / 没做**：按 brief 未跑测试、build、lint、typecheck；UNLOGGED 属性、索引个数、UPSERT 实际 SQL 未实测（只读代码推断）；工作树里其它 change 的脏文件忽略；`proposal.md` / `intent.md` / `explore-findings.md` 只做关键词核对。

## 意见

### R-1 2026-12-19【High】`LogLocalFailure` 自带 `beginCall/RecordCall`，一次逻辑调用计两次（`calls`/`failures` 虚高）
- **状态**：已修复
- **位置**：`backend-go/internal/platform/airouter/router.go:458-459`（对照 `router.go:214-215` `Chat` 入口已 `defer callLogs.RecordCall(out)`）
- **问题**：`Router.Chat` 在入口已经把这次逻辑调用记了一次（design 伪代码 `design.md:249`「`Router.Chat`：唯一计数点」）。服务层在 Chat 返回**之后**调 `LogLocalFailure`（路由缺失 / provider 200 但结论不可解析），该方法又 `beginCall` + `defer RecordCall` 一次。结果同一次 `Router.Chat` 在 `ai_call_stats_hourly` 里：
  - route_not_found / no_providers：Chat 早退记 `calls=1 failures=1`，LogLocalFailure 再记 `calls=1 failures=1` → **`calls=2 failures=2`**；
  - Chat 成功 + 本地解析失败（off 模式）：Chat 记 `calls=1 unlogged=1`，LogLocalFailure 记 `calls=1 failures=1` → **`calls=2 failures=1 unlogged=1`**（变更前按 trace_id 分组是 1 组且含成功行不计失败）。
  
  两条都是真实业务路径（疑似 AI 判定每篇文章都走 `ParseAIDetectionScore`；翻译输出校验），观测面板 `stats.calls` / `stats.failures` 会系统性偏大，违背 spec「每次逻辑调用 SHALL 恰好计入一次」（`specs/ai-logging/spec.md:219`）、tasks 1.3「同一逻辑调用多次尝试不重复计数」。
- **证据**：
  ```go
  // router.go:457-459
  func (r *Router) LogLocalFailure(ctx context.Context, req ChatRequest, failure LocalFailure) {
      ctx, out := beginCall(ctx, req.Capability)
      defer callLogs.RecordCall(out)
  ```
  调用点：`internal/reader/service/ai_detection_service.go:253-284`（`router.Chat` 返回后按 `ErrRouteNotFound/ErrNoProviders` 与 `ParseAIDetectionScore` 失败各调一次）、`internal/reader/service/article_translation_service.go:192-218（Chat 在 :192，LogLocalFailure 在 :207/:218）`（`chat_unavailable/route_not_found/no_providers` 与 `checkTranslationOutput` 失败）。`call_stats.go:41-50` `RecordCall` 无去重，`!o.success` 即 `Failures=1`。
- **建议**：删掉 `router.go:458-459`，`LogLocalFailure` 只写审计行不计数——Chat 入口的 defer 已覆盖 route_not_found（`calls=1 failures=1`，桶键 provider/model 为空，见 R-4）；这样与变更前「组内有成功行不计失败」的口径一致。若主线程希望「provider 200 但本地判不出」也算失败，应由 Chat 的同一个 `callOutcome` 承接（如 Chat 把 outcome 交给调用方 / 提供 `MarkLocalFailure`），不得新增计数点。补一条单测：Chat 成功后调 LogLocalFailure → 桶里 `calls=1`。

### R-2 2026-12-19【High】未调 `StartCallLogs` 的进程（5 个 `cmd/*` 入口）审计行全部静默丢弃——D1「首次 Submit 懒初始化」无承接
- **状态**：已修复（显式启动五个 cmd 入口 + 未启动 WARN 一次，不做懒初始化）
- **位置**：`backend-go/internal/platform/airouter/call_log_writer.go:27-29, 48-63, 135-139`；`store.go:61-63`；`internal/app/runtime.go:85`
- **问题**：全局 `callLogs` 初值是 `newCallLogWriter(nil)`，`Submit` 遇 `db==nil` 直接 `return false`（无 WARN，design 写明「停用态」）。生产只有 `StartRuntime` 调一次 `StartCallLogs(database.DB)`；但仓库里还有 5 个独立 `main` 自建 Router 调 `Chat`/`Embed`，从不调 `StartCallLogs`——变更前 `Store.LogCall` 只要 `s.db != nil` 就同步写行，这些工具的调用（含失败行）都进 `ai_call_logs`；变更后**一行都不写**，`RecordCall` 只往一个永不 flush 的内存 map 里累加。违背 spec「`success=false` 的失败行 SHALL **无条件落库**」（`specs/ai-logging/spec.md:117`）与红线 #7「失败尝试…必须写 ai_call_logs 审计」。design D1 明写「首次 Submit 懒初始化」、伪代码「进程级单例（sync.Once）」（`design.md:33, 140`），实现改成了显式启动且没覆盖非 server 入口，Migration Plan / Non-Goals 也没声明「CLI 工具不再写审计」。
- **证据**：
  ```
  cmd/entity-backfill/main.go:265:            result, err := airouter.NewRouter().Chat(ctx, req)
  cmd/entity-resolve-eval/runner.go:49-61:  router := airouter.NewRouterWithStore(airouter.NewStore(db)) … router.Chat / router.Embed
  cmd/backfill-stories/fill_thread_embeddings.go:38: airouter.NewRouter().Embed(…
  cmd/backfill-fingerprints/main.go:289:   airouter.NewRouter().Chat(ctx, request)
  cmd/verify-lane-bucketing/main.go:349:   airouter.NewRouter().Chat(ctx, …
  ```
  `/rg "StartCallLogs\(" --glob '!*_test.go'` 只命中 `runtime.go:85` 与定义处。`call_log_writer.go:137-139` `if w.db == nil || row == nil { return false }`。
- **建议**：按 D1 补懒初始化——`Store.LogCall` 里 `callLogs.db == nil && s.db != nil` 时 `StartCallLogs(s.db)`（只在首次进互斥锁，热路径仍是读一个全局）；或至少在这 5 个 `main` 首次调用前加 `airouter.StartCallLogs(database.DB)`。若主线程判定 CLI 工具本就不该写审计，则：在 `Submit` 的 nil-db 分支 `sync.Once` 打一条 WARN，并写进 design「Non-Goals」与 Migration Plan，再降级本条。注意懒初始化会让「用真 Router 但没建 `ai_call_stats_hourly` 的测试库」每秒多一条 stats UPSERT 告警，需顺手给那些测试补 AutoMigrate 或 `StopCallLogs`。

### R-3 2026-12-19【Medium】关停窗口内迟到的 `Submit` 直接丢弃：不计 `dropped`、无 WARN；排空超时后的残余行同样不计数
- **状态**：已修复
- **位置**：`call_log_writer.go:139-143`（stop 早退）、`:159-163`（对照：溢出分支有计数）、`:121-131`（`FlushAndStop`）；`runtime.go:636-640`
- **问题**：
  1. `stop` 关闭后 `Submit` 在 `case <-w.stop: return false` 早退——既不落库也不 `stats.drop`、不进 `overflow`，而缓冲满分支是 `stats.drop + overflow`。design 明文「晚到的行落进 `default` 分支被丢弃并计数」（`design.md:280`）；spec「缓冲区满或刷批失败时系统 SHALL 丢弃受影响的行并计数…记录含丢弃数量的 WARN」（`specs/ai-logging/spec.md:146`）。另外 `:140` 判 stop 与 `:160` 发送是两步，中间 `run` 退出的话行会留在 channel 里同样无人计数。
  2. `FlushAndStop` 的 5s 是调用方 ctx（`runtime.go:636`），刷批 ctx 是 10s（`:233`）：单批耗时 5–10s 时 `FlushCallLogs` 先返回 `context deadline exceeded`（有 WARN），`run` 还在排空，紧接着 `stopLocalDB` 关池 → 在途 INSERT 失败才打「insert failed, dropped=N」；若进程先退出，这批行**既没落库也没 WARN**，内存里的 `dropped` 增量也随进程消失。
  
  现实触发面：workers 段 10s 超时后仍在跑的 AI 调用、未被 worker Stop 覆盖的零散 goroutine、DB 慢时的末批。量不大，但 design 把「关停丢行必计数」写成了契约。
- **证据**：
  ```go
  // call_log_writer.go:139-144
  select {
  case <-w.stop:
      return false          // 无 stats.drop / overflow / WARN
  default:
  }
  // :159-163
  select {
  case w.ch <- entry:
  default:
      w.stats.drop(entry)
      w.overflow.Add(1)
  }
  ```
- **建议**：stop 分支改为 `w.stats.drop(*row); w.overflow.Add(1)` 并在 `FlushAndStop` 返回前（`<w.done` 与 `ctx.Done()` 两条路径）把 `overflow` 与 `len(w.ch)` 打一条「shutdown: rows dropped=N」WARN；`runtime.go` 的 flush ctx 与单批 10s 对齐（或把 shutdown 用例的单批 ctx 收到 5s 内），避免「先报超时再无声丢批」。

### R-4 2026-12-19【Medium】零尝试路径计为 `failures`，桶键 provider/model 为空串——口径 spec 未定义、变更前不可见
- **状态**：已采纳（收窄：仅信号量排队取消不计数，其余零尝试失败照计）
- **位置**：`router.go:216-218`（Operation 空）、`:239-242`（路由加载失败）、`:246-249`（`acquireSem` 等 ctx 取消）、`:254-257`（provider 类型不支持 `continue`）；`call_stats.go:28-32, 41-50`
- **问题**：`beginCall` 只填 hour+capability，这些路径一行日志都没写，`RecordCall` 看到 `success=false` 就记 `Failures=1`，`route/provider/model` 全空串（信号量取消连 route 都没填）。spec 对 `failures` 的定义是「全链失败＝最后尝试的那次」「没有任何成功尝试」，零次尝试的调用没有「最后尝试」；变更前这些调用无行、在观测里根本不出现，现在会以 `provider_name='' model=''` 的桶进 `stats.calls/failures`。`max_concurrency` 打满 + 请求方超时/取消时，面板 `failures` 会被「排队被取消」抬高，且与 events（无行即无事件）对不上。Operation 为空属编程错误（红线 #1），算失败倒无妨；排队取消 / 路由缺失算「供应商全链失败」口径含糊。
- **证据**：
  ```go
  // call_stats.go:41-50
  delta := models.AICallStatsHourly{Calls: 1, LatencySumMs: …}
  switch {
  case !o.success:
      delta.Failures = 1
  ```
  `router.go:246-249` `if err := r.acquireSem(ctx, sem); err != nil { return nil, err }` 之前无任何 `LogCall`。
- **建议**：二选一并写进 spec/`ai-routing.md`：① 至少发生过一次 provider 尝试才计 `failures`（`out.key.provider != ""`），零尝试只计 `calls`（或不计）；② 保留现状但把零尝试归到可识别的合成键（如 `provider_name='(none)'`），让面板能区分「排队取消」与「模型挂了」。补一条信号量取消的单测锁定口径。

### R-5 2026-12-19【Medium】测试覆盖缺口：关停超时 / 迟到 Submit / 零尝试与 LogLocalFailure 计数都没用例
- **状态**：已修复
- **位置**：`call_log_writer_test.go:12, 42, 62, 90`；`router_test.go`（无信号量取消 / LogLocalFailure 计数用例）
- **问题**：`call_log_writer_test.go` 四例覆盖了 off/sampled/all、队列满、插失败、D13 与 100 次计数，但 R-1 / R-3 / R-4 三条恰好都是没覆盖的路径：没有「`FlushAndStop` ctx 超时后 `run` 仍在排空、残余行有 WARN」；没有「stop 后 `Submit`」；`TestChatHourlyAccounting` 只走「主失败→备成功」一种形态。另 `TestCallLogModesAndShutdown` 用 `w.FlushAndStop(ctx)` 的 `ctx := t.Context()` 无 deadline（`:55`），`run` 若挂住只能等 go test 全局超时。
- **证据**：`call_log_writer_test.go` 全文 4 个 `func Test…`；`rg "LogLocalFailure|acquireSem|FlushAndStop" *_test.go` 无对应用例。
- **建议**：随 R-1/R-3/R-4 修复各补一例；`FlushAndStop` 用 `context.WithTimeout(t.Context(), 5*time.Second)`。

### R-6 2026-12-19【Medium】design「落点」漂移与无承接（D1 / D3 / D6）
- **状态**：已修复（design 落点已改）
- **位置**：`design.md:33-34`（D1）、`:43-46`（D3）、`:61-64`（D6）
- **问题**：
  - D1「首次 Submit 懒初始化」无承接（见 R-2）；实现是 `StartCallLogs` 显式启动 + `runtime.go:85`。
  - D3 落点写 `store.go:LogCall`，但分组插入实际在 `call_log_writer.go:240-264 flushRows`，`LogCall` 已不碰 SQL。
  - D6 落点只写 `observability.go`，计数器本体在 `call_stats.go` + `router.go:214/558`（+ `:458` 见 R-1），`observability.go` 只是读侧。
  
  D2 / D4 / D9 的落点是 Scenario 引用（可解析到 spec），D5/D7/D8/D10/D11/D13 落点与代码一致。
- **证据**：`design.md:46`「落点：`backend-go/internal/platform/airouter/store.go:LogCall`」 vs `call_log_writer.go:240` `func (w *CallLogWriter) flushRows`。
- **建议**：改 design 落点（D3→`call_log_writer.go:flushRows`，D6→`call_stats.go` + `router.go` + `observability.go`），D1 结论按最终方案改写（懒初始化或「显式启动 + 非 server 入口清单」）。

### R-7 2026-12-19【Low】部署当小时的接缝：最早桶到部署时刻之间的旧行既不回退也无桶
- **状态**：已驳回（机制固有，窗口滚出自愈；已记入 design Risks）
- **位置**：`observability.go:186-187, 238`
- **问题**：`until` 取窗口内最早桶的整点。部署在 10:30 时 `until=10:00`，10:00–10:30 由旧代码同步写的行 `created_at >= until` 不算 legacy，又没有桶覆盖（旧代码不写计数）→ 该小时 `calls/failures` 少算，随窗口滚出自愈（≤24h/7d）。spec 场景只约束「没有计数桶的小时」，字面不违反，但 design「Risks」只写了「部署前小时无桶」一种接缝。
- **证据**：`until = buckets[0].BucketStart`；`legacy := groups[key][0].CreatedAt.Before(until)`。
- **建议**：知悉即可；若想精确，部署后首个桶的小时可同时按行计（会与 R-2 之外的其它来源重复，不推荐），或在 design Risks 补一句。

### R-8 2026-12-19【Low】回退时段 `degradations` 按 `len(events)` 计，桶时段按逻辑调用计
- **状态**：已修复（spec 明确回退时段按迁移事件数）
- **位置**：`observability.go:251-252`
- **问题**：三档连降（json_schema→json_object→plain 成功）在无桶时段算 2 条事件 → `Degradations += 2`；同一情况在有桶时段 `degraded=1`。spec 对回退的表述是「按 `trace_id` 分组后的组数计」，而「与变更前一致」又是 `len(events)`，两者自相矛盾，实现选了后者。
- **证据**：`report.Stats.Degradations += int64(len(events))`；`call_stats.go:45-47` 每逻辑调用 `Degraded=1`。
- **建议**：spec 把回退口径改写成「迁移事件数（与变更前一致）」或把实现改成每组 +1；二选一，别两头都留着。

### R-9 2026-12-19【Low】spec「数据增强调用…不计入 `degraded`」与实现字面冲突
- **状态**：已修复（spec 措辞改为「不因必记而计入」）
- **位置**：`specs/ai-logging/spec.md:117`；`call_log_writer.go:145`；`router.go:363`
- **问题**：Requirement 正文写「它们不计入 `degraded`」是无限定句；实现只保证「首次成功的 data_enrichment 调用不计 degraded」（`alwaysLogged` 只在 `Submit` 判定、不打 `MustLog`），真实发生顺位迁移 / 结构化降级的 data_enrichment 调用照常 `degraded=1`——这符合「degraded＝非首次尝试即成功」的定义，但与那句字面冲突。Scenario 只约束首次成功，与实现一致。
- **证据**：`MustLog: idx > 0 || structuredFallback`（不看 operation）；`Submit` 的 `alwaysLogged` 分支不触碰 `MustLog`。
- **建议**：spec 那句改成「不因『必记』而计入 degraded」，避免后续会话按字面判违规。

### R-10 2026-12-19【Low】`RunOutsideTx` 迁移里包了三条语句，与 migrator 的使用约定不符
- **状态**：已采纳（迁移文件注释说明合并理由）
- **位置**：`ai_call_stats_migration.go:9-23`；对照 `migrator.go:15-28`
- **问题**：`RunOutsideTx` 注释要求「仅用于单条事务不兼容语句；多步需原子性的迁移留在事务内」。三条里只有 `SET UNLOGGED` 事务不兼容，`DROP INDEX` / `CREATE TABLE` 本可事务内跑。三条都幂等、失败不记版本下次重试，**功能上无风险**，只是拆分更干净。
- **证据**：`migrator.go:24-27`「Only use RunOutsideTx=true for a single transaction-incompatible statement」。
- **建议**：可选拆成 `20261219_0001`（SET UNLOGGED，事务外）+ `20261219_0002`（DROP INDEX + CREATE TABLE，事务内）；或不动，在迁移文件注释里说明「三条均幂等故合并」。

### R-11 2026-12-19【Low】文档措辞与死代码
- **状态**：已修复
- **位置**：`docs/reference/database/tables/ai-routing.md:125`；`admin/handler/ai_handler.go:708-711`；`ai_call_stats_migration.go:8`
- **问题**：
  - `latency_sum_ms` 文档写「各次尝试耗时和」，实现是 `time.Since(o.start)`（`call_stats.go:42`，`beginCall` 在信号量之前）＝含排队等待的逻辑调用总时长；design 伪代码与实现一致，是文档不准。
  - `SaveSettingsRequest` 本就是无人引用的结构体，这次又给它加了 `CallLogSuccessMode` 字段（handler 用的是 `map[string]interface{}`）。
  - 迁移 Description 写「alter-table + drop-index」，台账与 tasks 2.1 写「ALTER-TABLE + DROP-INDEX + CREATE-TABLE」，三处不一致（tasks 指定了前者，属 tasks 自身漏写）。
- **证据**：`rg "SaveSettingsRequest" backend-go/internal` 只命中定义行。
- **建议**：改 `ai-routing.md:125` 为「逻辑调用总时长（含信号量排队）」；删 `SaveSettingsRequest`；Description 补 `+ create-table`（同步 tasks 2.1）。

### R-12 2026-12-19【Low】测试清理用 2s 超时 + `require.NoError`，慢库上可能抖
- **状态**：已修复
- **位置**：`internal/reader/service/ai_detection_service_test.go:84-86`、`content_completion_service_test.go:42-46`
- **问题**：`StopCallLogs` 内部是 `FlushAndStop`（排空 + 末次刷批），这里给 2s 且 `require.NoError`/`t.Errorf`——树莓派 SD 卡上真库偶发 >2s 就红；design 对关停给的是 ≤5s。
- **证据**：`context.WithTimeout(context.Background(), 2*time.Second)` … `require.NoError(t, airouter.StopCallLogs(ctx))`。
- **建议**：放宽到 5s，或超时只 `t.Logf`。

- 审毕无发现（重点 1 的 `Submit` 永不阻塞 / 永不 panic：nil-db / nil-row / stop 早退与 `select default` 都不阻塞不抛；`FlushCallLogsNow` 的 ack 等待有 `<-w.done` 兜底，`run` 卡在 10s 刷批时最多多等「10s × 前面排队的批次数」，不会永久挂；`StartCallLogs` 换库重绑先对旧实例 2s `FlushAndStop` 且不与 `callLogsMu`/`modeMu` 形成锁序倒置）
- 审毕无发现（重点 3 必记与 D13：`structuredFallback` 只在出现失败档时置位，`attempts` 首档成功时为 `nil` 或 `ErrorCode==""`，首次成功的结构化调用 `MustLog=false`；`data_enrichment.` 前缀只在 `Submit:145` 判定、不打 `MustLog`，首次成功 `unlogged/degraded` 均不增，`TestDataEnrichmentSuccessAlwaysLoggedInOffMode` 锁定）
- 审毕无发现（重点 4 刷批 SQL：空 `token_usage` 组走 `db.Omit("token_usage")`，空组 `continue` 不发 SQL、批次 `min(len,500)` 不会传 0；UPSERT 用 `gorm.Expr("ai_call_stats_hourly.<col> + EXCLUDED.<col>")` 八列全是增量累加，`ON CONFLICT` 五列与迁移主键、模型 `primaryKey` 三方一致，`pending` 是 map 同批不会撞键；插失败按行 `drop`、计数失败 `add` 并回内存重试，两条口径没混）
- 审毕无发现（重点 5 观测读侧：表空→`until=now` 全走行、窗口早于最早桶→补行段、混合→`TestHourlyStatsAndLegacyEvents` 三组数值 3/1/2 → 901/10/10 → 1000/10/10 与实现一致；桶口径 `degradations=SUM(degraded)` 即逻辑调用数；events 仍从 `ai_call_logs` 读、`capability` 只裁 events；`QueryDegradations` 只有 SELECT，`success_mode` 来自进程缓存）
- 审毕无发现（重点 6 接口：call-logs / sessions / degradations 三处 `success_mode` 在响应顶层（degradations 在 `data` 内与 window/stats/events 同级），settings 在 `data.ai_call_log_success_mode`；POST 非法值 / 非字符串 / null 都 400 且校验先于任何写入；合法值 `SaveCallLogSuccessMode` 落库后立即 `cachedMode.Store`；`ai_call_log_success_mode` 缺失时前端按 `off`，旧调用方只多一个字段）
- 审毕无发现（重点 7 迁移与模型：`RunOutsideTx: true`；`SET UNLOGGED` / `DROP INDEX IF EXISTS` / `CREATE TABLE IF NOT EXISTS` 三条幂等；`RunAutoMigrate` 先于 `RunMigrations` 故新库不会对不存在的表 ALTER；`AICallStatsHourly` 不在 AutoMigrate 列表（`whitelist_test` 已登记）；`AICallLog.Success` tag 已去、其余 4 个 tag 未动，加迁移建的 `idx_call_logs_trace` 与主键 = 删后 6 个，与 spec / 台账一致；台账新行 8 列对齐表头，旧连新 / 新连旧两向说明与 `hourlyStats` 的 `HasTable` 回退相符）
- 审毕无发现（重点 8 关停链：HTTP → repair → registry → workers → `FlushCallLogs(5s)` → `stopLocalDB` → main 的 `defer logging.Close`；`StartCallLogs` 是 `StartRuntime` 首行，早于任何 Router 使用者，`database.DB` 在 main 里先完成 AutoMigrate + 迁移）
- 审毕无发现（重点 9 红线：#8 `truncateSnippet/formatMessages` 及上限常量本次 diff 零改动；#18 Chat 失败行 `encodeTokenUsage(providerErr.Usage)` 保留，这次还把结构化失败档（`at.Usage`）与 embedding 失败行（`providerErr.Usage`）补齐，`no_response`/`parsed.Error`/HTTP≥400 分支把 `parsed.Usage` 挂上 `ProviderError`，4xx/5xx 无 usage 块仍为 NULL；#14 三处缓存命中行 `MustLog=false`，off 模式被过滤 → 只计 `unlogged`，用量 nil 不计 token）
- 审毕无发现（重点 10 测试接缝：`flushReq` 只由 `FlushCallLogsNow` 发送，全仓调用点仅 `_test.go`；接缝走的 `drain` 仍按 50 行切块、同一个 `flush`（10s ctx）、channel 2048 与 ticker 1s 未变；生产路径 `run` 的 `flushReq` 分支不可达）
- 审毕无发现（重点 11 前端：成功无提示；失败 `rollbackLogMode` 回滚 + `notify.error(后端文案)`，后端无文案才用兜底句；在途 `logModeSaving` → `disabled`；首载 `AppSkeleton`；读取失败 `role=alert` + 重试；只新增 `AppSectionHeader/AppSelect/AppButton/AppSkeleton`，`DegradationPanel.vue` 不在本 change 的 `git status` 清单；`aiAdmin.ts` 的 `AICallLogSuccessMode` 联合类型与 settings 载荷字段与后端契约一致）
- 审毕无发现（重点 13 制品一致性：2048 / 满 50 行·每 1s / 刷批 10s / 排空 ≤5s / 索引 7→6 / `unlogged`＝被开关拦下的逻辑调用数 / `dropped`＝行数 / `success_mode` 四个接口位置，在 spec、design、design-diagram、`ai-logging.md`、`ai-routing.md`、`ai-admin.md`、`ai-call-logs.md`、flow #7/#10/#14/#15 之间一致；仅 R-8/R-9/R-11 列的措辞问题）

## 目标对账

- G1：到了——`Store.LogCall` 只投缓冲，后台单 goroutine 攒批落库；关停日志 `ai_call_logs: shutdown flush rows=0` 证明排空链路生效（verify.md「部署后核验」）。
- G2：到了——默认 `off`，设置页 AI 健康 tab 有「调用日志记录」下拉（ui-verification/report.md A1–A5）；`GET /api/ai/settings` 缺省返回 `off`，POST 非法值 400。
- G3：到了——真库 `relpersistence=u`、索引 6 个（verify.md 8.3 / 8.4）；观测统计取自 `ai_call_stats_hourly`（24h `calls=1288 failures=19`，失败事件仍来自 `ai_call_logs`）。
