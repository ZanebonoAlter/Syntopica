
## ai_call_logs 写路径与 success 行消费面
<!-- goal: G1 -->

## 写路径
- 唯一写入口 `backend-go/internal/platform/airouter/store.go:LogCall`（52-67）：同步 `s.db.Create`；ctx 只用于起 OTel span + 取 trace_id（从未 `WithContext`），连接也没设全局 statement_timeout → 这条 INSERT 无上限；错误 `_ =` 吞掉无日志。`token_usage` 为空时 `Omit("token_usage")` 让 DB 置 SQL NULL（空串不是合法 JSONB）。
- `router.go` 调用点：Chat 失败行 271/395/402、成功行 347、`LogLocalFailure` 446-476；Embed 缓存命中成功行 604/665/739（`request_meta.cache_hit=true`，`IsFallback:false`）、provider 成功 824、失败 848/855。**粒度 = 每次 HTTP 尝试 1 行 + 最终成功 1 行**，同一逻辑调用共享 trace_id。
- `IsFallback: idx > 0`（仅供应商顺位迁移）；**同一供应商上的结构化降级（json_schema→json_object）成功行 `is_fallback=false`**，只靠 `request_meta.structured_stage` 区分（`structuredStageMeta` router.go:188-195）。实现「必记」标记时必须同时看 `idx > 0 || len(attempts) > 0`。
- 载荷：prompt 只在 Chat 路径写（截 18000+2000 runes），embedding 行从不写 prompt；response_snippet ≤ 10000 runes；embed 失败行不写 TokenUsage（NULL）。
- `airouter.NewStore` 在 `runtime.go:114/120` 被另建（健康探测），`NewRouter()` 按服务各建一个（extractor / 标签描述 / embedding 服务，semMap 是实例级）→ 写入器必须做成进程级单例。

## 读方（success 行消费面）
- `admin/handler/ai_call_log_handler.go:39-99` 列表（operation/session/capability/from-to 过滤）。
- `admin/handler/session_handler.go:46-104` 按 session 聚合 call_count / total_tokens；**未知 session 本就返回 success=true + 空数组**（33 行注释）。
- `platform/airouter/observability.go:85-223` `restoreGroup`：按 trace_id 分组，`Stats.Calls=len(groups)`；组内找不到成功行 → 判「全链失败」；structured / fallback 事件都读 `rows[firstSuccess]` → 只记失败会把每次降级误判成全链失败。查询整窗按 created_at 拉回内存（179-183）。
- `admin/scheduler/job_log_cleanup.go:195-203`：ai_call_logs 7 天、batch 5000、批间 2s、每日跑（runtime.go:156-165）。
- 前端消费链：`front/app/features/ai/composables/useRouteHealth.ts` → `settings/components/DegradationPanel.vue`（观测块，spec 规定无写操作）+ 能力行健康点；无页面直接消费 call-logs / sessions API。

## 开关与索引
- 无任何现成的关闭/采样开关；settings 接口 `admin/handler/ai_handler.go:707 SaveSettingsRequest`（现仅 daily_report_time）+ `GET /api/ai/settings`；前端 `front/app/api/aiAdmin.ts:33-45` getSettings/saveSettings；UI 落点 `settings/components/SettingsSectionAiHealth.vue:142`（`<DegradationPanel>` 之后）。
- 7 个索引：`idx_ai_call_logs_success` 由 GORM tag `internal/models/ai_models.go:167` 声明、**无任何查询使用**，AutoMigrate 维护 → 删索引必须同时去 tag；`idx_call_logs_trace` 来自迁移 `postgres_migrations.go:3883`；其余 5 个各有查询在用。
- 迁移机制：`migrator.go:19-27` 的 `Migration.RunOutsideTx`（`ALTER TABLE … SET UNLOGGED` 不能进事务块），范例 `articles_created_at_index_migration.go:16-28`。

## 规范红线（需同步改写）
- `docs/reference/flow/ai-summary.md`「业务约束与不变量」#7（每次尝试必写审计）、#15（降级观测是对 ai_call_logs 的纯读聚合）是约束注入的顶层加粗句；#10 保留期、#14 缓存命中落行细节；`standard/backend/ai-logging.md` MUST 全量记录。

**引用**：backend-go/internal/platform/airouter/store.go:LogCall、backend-go/internal/platform/airouter/router.go、backend-go/internal/platform/airouter/observability.go:restoreGroup、backend-go/internal/admin/handler/session_handler.go:GetSession、backend-go/internal/admin/handler/ai_call_log_handler.go:ListCallLogs、backend-go/internal/admin/handler/ai_handler.go:SaveSettingsRequest、backend-go/internal/models/ai_models.go:AICallLog、backend-go/internal/platform/database/migrator.go:runMigrationsList、backend-go/internal/platform/aisettings/config_store.go、front/app/features/settings/components/SettingsSectionAiHealth.vue、front/app/api/aiAdmin.ts:saveSettings

<!-- pinned 2026-12-19T03:17:48Z -->
