# verify · async-ai-call-logs-failures-only

> 验证日期 2026-12-19。机器：树莓派 5 / Debian 13 / SD 卡；当日 12:19 与 12:46 两次硬重启（无正常关机记录），其后所有重命令改为串行执行。

## 结论

实现与 spec / design 一致，门禁全绿，已部署到本机静态托管并在真库核验。两条 High review 意见与一条 High UI 意见均已修复。遗留三项已知、不阻断归档（见文末）。

## 后端门禁（8.1 / 5.1）

| 命令 | 结果 |
| --- | --- |
| `cd backend-go && golangci-lint run ./...` | `0 issues.`（22s） |
| `cd backend-go && go vet ./...` / `go build ./...` | exit 0 |
| `go test -short -count=1` 覆盖 `platform/airouter`、`platform/aisettings`、`platform/database`、`platform/aihealth`、`models`、`admin/...`、`reader/...`、`topicgraph/...`、`app`、`dataenrichment/service` | 20 个有测试的包全部 `ok`，exit 0 |

机械范围由 `bash scripts/harness/change-scope.sh --json` 判定（`go test -short ./internal/admin/... ./internal/reader/... ./internal/topicgraph/...` + vet + build），另加影响包。

中途回归：异步写之后 `reader/service` 4 个直接查 `ai_call_logs` 的测试变红（假设同步落库、且默认 `off` 会滤掉成功行）——已加测试接缝（`StartCallLogs` 换库重绑 / `StopCallLogs` / `FlushCallLogsNow`）并修到绿，原断言保留。

**未做**：`go test -race` 在本机不可用（`FATAL: ThreadSanitizer: unsupported VMA range`），写入器并发改动没有经过竞态检测。

## 前端门禁（8.2）

| 命令 | 结果 |
| --- | --- |
| `cd front && pnpm lint` | 0 errors（5 条既有 warning，在无关文件） |
| `NODE_OPTIONS=--max-old-space-size=3072 pnpm exec nuxi typecheck` | 本 change 的 3 个文件 0 错误；**全树有 1 条红在别的 change 的未跟踪文件** `app/features/home/components/HomeBoardBaysLayer.test.ts(118,50)`（rework-home-transport-and-board-bays），非本 change 引起 |
| `pnpm test:unit SettingsSectionAiHealth --maxWorkers=2` | 9 passed |
| `pnpm test:unit primitives-contract --maxWorkers=2` | 27 passed（控件守卫基线未升） |
| `pnpm test:unit iconify-subset --maxWorkers=2` | 1 passed（ui-review U-1 后补跑） |

## 迁移幂等（8.3）

一次性容器 `syntopica-mig-probe`（`pgvector/pgvector:pg18-trixie`，127.0.0.1:55432，库 `probe`），从 `ai_call_stats_migration.go` 源码里取出三条语句原样执行两遍：

```
run1 exit=0   (ALTER TABLE / DROP INDEX / CREATE TABLE)
run2 exit=0   (NOTICE: already exists, skipping ×3)
relpersistence=u   success index present=0
stats table=1  persistence=p  pk=PRIMARY KEY (bucket_start, capability, route_name, provider_name, model)  notnull-default0 cols=8
```

容器已删。**与原计划的出入**：没有起两遍完整 server（空库全量迁移两遍正是上午与硬重启撞上的那类重活）；「第二遍不报错」另以 13:23 / 14:57 两次真库重启（迁移已应用）作证据。第一次探针尝试被 12:46 的硬重启打断，未产出。

## 部署后核验（8.4）

`bash scripts/dev/start-dev.sh --restart`（14:57）：

```
ai_call_logs: shutdown flush rows=0      ← 关停排空日志出现一次
/health → 200
```

真库只读查询：

```
relpersistence=u
ai_call_logs 索引数=6（ai_call_logs_pkey idx_ai_call_logs_capability idx_ai_call_logs_created_at idx_call_logs_op_time idx_call_logs_session idx_call_logs_trace；idx_ai_call_logs_success 已无）
ai_call_stats_hourly 列=bucket_start,capability,route_name,provider_name,model,calls,failures,degraded,latency_sum_ms,prompt_tokens,completion_tokens,unlogged,dropped
样例桶：13 点 calls=69 failures=17 unlogged=52（69 = 17 + 52）
```

接口：

| 请求 | 结果 |
| --- | --- |
| `GET /api/ai/settings` | `ai_call_log_success_mode: "off"` |
| `POST /api/ai/settings {"ai_call_log_success_mode":"bogus"}` | 400 |
| `POST … "all"` → `"off"` | 200 / 200，读回为 `off` |
| `GET /api/ai/call-logs?limit=1` | 响应顶层 `success_mode: "off"` |
| `GET /api/ai/sessions/nope` | `success: true` + 空数组 + `success_mode: "off"`（不是 404） |
| `GET /api/ai/observability/degradations?window=24h` | `success_mode: "off"`，`stats: {calls: 1288, failures: 19, degradations: 0}`，`events` 仍来自 `ai_call_logs`（topic_tagging 的 `parse_error` 失败） |

前端：`bash scripts/dev/deploy-frontend.sh --no-restart` 共跑三次（最后一次 16:06），均铺盘成功、`/health` 200。

## UI 验收

证据在 `ui-verification/`（01–07 共 7 张，1440×900 与 1920×1080 两档）+ `report.md` 台账 + `ui-review.md`。ui-review 结论「有条件通过」：U-1【High】标题图标不在图标子集 → 已改用子集已有的 `mdi:text-box`；U-2 1920 整页与台账 → 已补；U-3 说明文案去机制科普、U-4 抽样比例 → 已改；复拍发现选项文案在 220px 下拉里截断 → 文案收成「抽样记录成功（1/10）」后重拍确认。

## Review（6.1 / 6.2）

`review.md` 12 条：High 2 条（R-1 `LogLocalFailure` 重复计数、R-2 五个 `cmd/*` 入口审计行静默丢弃）已修复；Medium 4 条已修复 3、收窄采纳 1（R-4 仅信号量排队取消不计数）；Low 6 条修复 3、采纳 1、驳回 1（R-7 部署当小时接缝，机制固有，记入 design Risks）。`bash scripts/harness/review-trace.sh` 通过。

## 文档改动

`docs/reference/flow/ai-summary.md`（红线 #7 / #10 / #14 / #15 改写 + 变更溯源）、`flow/data-enrichment.md`（#7 细节 + 溯源）、`standard/backend/ai-logging.md`、`api/ai-admin.md`、`api/ai-call-logs.md`、`api/ai-sessions.md`、`api/_index.md`、`database/tables/ai-routing.md`、`database/_index.md`、`database/SCHEMA_CHANGELOG.md`（新行）、`architecture/tracing.md`。

`bash scripts/harness/doc-impact.sh verify` → 通过（声明 standard api database flow）。`bash scripts/harness/check-standards.sh` 443 通过 / 2 失败，两条 FAIL 均为存量、与本 change 无关。

## 规模

本 change 触及 41 个已跟踪文件（+711 / −83）+ 6 个新增 Go 文件 + change 目录制品。

## 部署后影响与需要你做的事

1. **默认 `off`**：`ai_call_logs` 只记失败与「非首次尝试即成功」的成功行（外加数据增强域调用始终全记）；一天新增行从一万多降到几百。要看成功明细：设置页 →「运行状态 → AI 健康」→「调用日志记录」切「全量记录」，保存即生效。
2. **历史日志已清空**：12:46 硬重启触发 UNLOGGED 表崩溃清空，之前约 7 天的日志行不在了（这是本 change 接受的语义，只是第一天就碰上）。需要翻旧日志只能找 04:00 备份。
3. **观测面板**：调用 / 失败 / 降级三个数字来自新的小时计数表，不再因少记成功而塌缩；部署前的小时按旧日志回退。崩溃恢复后面板的历史事件为空、统计仍在。
4. **独立 CLI 工具**（实体回填 / 故事回填等 5 个）照常写审计，退出前排空；忘记启动写入器的入口会 WARN 一次，不再静默丢。

## 已知遗留（不阻断归档）

- 真库 `ai_call_logs` 索引数、UNLOGGED 属性在 12:20–12:46 那次（非本会话启动的）后端启动时已应用迁移，来源未查明（无对应 systemd unit）。
- `go test -race` 本机不可用。
- 前端全树 typecheck 有 1 条红属于另一个 change 的未跟踪文件。
- 另一个 change 的前端改动（首页版块泊位）随整树构建一起上线了。
- 模型配置错位（路由绑 35B、实际加载 4B）造成的 `topic_tagging parse_error` 不在本 change 范围。
