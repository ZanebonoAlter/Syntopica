# verify.md — backend-architecture-gates

> 纯静态 change（lint 配置 + 架构测试 + 文档/脚本），不改业务行为，**无需部署**。

## A3 存量数字与处置

打开 `run.tests: true` 后首次跑 `golangci-lint run ./...`：

- `golangci-lint run ./... 2>&1 | grep -c _test.go` = **18**（≤ 50 阈值）
- 总 issue 21 条：`ineffassign` 7 + `unused` 11（共 18 条在 `_test.go`）+ `gosec` 3 条（G602 误报，落在非测试文件 `internal/tagmanagement/service/boardhealth/metrics.go`）
- 处置决定：**全部修，不加 `_test.go` exclude-rules**（原有 `_test.go` 对 gosec/errcheck/staticcheck/gocritic/govet 的历史豁免保持不变）。
  - 7 条 ineffassign 改掉无效赋值（保持副作用调用/行为不变）
  - 11 条 unused 删除未使用的测试 helper / 字段 / 局部类型
  - G602 均为 gosec 误报（range 循环索引/已有边界检查），用行内 `//nolint:gosec // 误报：...` 留痕；后续 `--enable-only gosec --max-same-issues 0` 复扫再发现 topicgraph 3 处同类误报，一并处理。当前全仓 gosec G602 清零。

## lint 耗时前后

| 状态 | 命令 | real 耗时 | issue |
|------|------|-----------:|-------|
| 改前（`run.tests: false`，缓存热） | `golangci-lint run ./...` | 3.493s | 0 |
| 改后首次（`run.tests: true`，冷） | `golangci-lint run ./...` | 1m40.267s | 21 |
| 改后修完（热） | `golangci-lint run ./...` | 10.332s | 0 |
| final 复扫（yml 去重后重跑） | `golangci-lint run ./...` | 44.759s | 0 |

> 开启测试 lint 后扫描量翻倍，冷跑 >2 倍；热跑约 10s（10.332s vs 改前 3.493s ≈ 3.0 倍，> 1.5 倍）。审查整改（R-4）：已触发缓解——`.pi/extensions/quality-gate.ts` 的增量 lint 路径对纯 `_test.go` 改动给后端 golangci-lint 追加 `--fast-only`（behavior smoke E2a/E2b 覆盖，`run-smoke.sh` 通过）。

## 五条负向验证（全部恢复后复跑绿）

### A1 depguard 补漏

- 负向 1：临时在 `internal/reader/service/` 放 `zz_arch_gate_negative.go` import `tagmanagement/service/core` → exit=1：

```text
internal/reader/service/zz_arch_gate_negative.go:3:8: import 'syntopica-backend/internal/tagmanagement/service/core' is not allowed from list 'reader-boundary': 跨域深路径 import 禁止：只许 import 对方 root 门面包（如 syntopica-backend/internal/tagmanagement）；模型引用经 root re-export。见 spec backend-package-boundaries / change decouple-backend-domains。 (depguard)
1 issues:
* depguard: 1
```

- 负向 2：同文件改 import `discovery/models`（自定义子包已覆盖）→ exit=1：

```text
internal/reader/service/zz_arch_gate_negative.go:3:8: import 'syntopica-backend/internal/discovery/models' is not allowed from list 'reader-boundary': 跨域深路径 import 禁止：只许 import 对方 root 门面包（如 syntopica-backend/internal/tagmanagement）；模型引用经 root re-export。见 spec backend-package-boundaries / change decouple-backend-domains。 (depguard)
1 issues:
* depguard: 1
```

- 主线程独立复核（09:3x，独立于实现子线程）：`reader/service` import `tagmanagement/repository` 红；`tagmanagement/core` import `reader/search` 红。
- 恢复后全仓 `golangci-lint run ./...` → `0 issues.`（exit 0）。
- 配置补充：7 条 boundary 规则共 24 条自定义子包 deny 项（`admin/scheduler`、`reader/search`、`datasources/wiring` 各 6 域覆盖 + `discovery/models` 原有四层条目；已去重），另有 6 处调用方行级（import 行尾）`//nolint:depguard` 注释（review R-1 实测行级生效；已从文件头收窄到对应 import 行尾）。

### A2 handler 不碰 DB

临时在 `internal/reader/handler/zz_arch_gate_negative.go` 写 `database.DB.Raw("select 1")`：

```text
--- FAIL: TestHandlersDoNotAccessDatabaseDirectly (0.03s)
    handler_db_test.go:96: handler 不得直接访问数据库（database.DB / .Raw( / .Exec(），发现基线外文件:
          reader/handler/zz_arch_gate_negative.go（基线外新增，命中 1 处）
FAIL	syntopica-backend/internal/archtest	0.033s
```

恢复后 `go test ./internal/archtest/` → `ok syntopica-backend/internal/archtest 0.032s`。

### A3 测试文件参与 lint

临时在 `internal/models/zz_arch_gate_negative_test.go` 加未使用函数：

```text
internal/models/zz_arch_gate_negative_test.go:3:6: func zzArchGateNegativeUnused is unused (unused)
1 issues:
* unused: 1
```

删掉后 `golangci-lint run ./internal/models/` → `0 issues.`（exit 0）。

### A4 共享模型白名单双向断言

- 新增未登记 struct `ZZArchGateNegative`：

```text
--- FAIL: TestSharedModelWhitelistMatchesPackage (0.00s)
    whitelist_test.go:121: internal/models 存在未登记的导出 struct:
          ZZArchGateNegative（zz_arch_gate_negative.go）
FAIL	syntopica-backend/internal/models	0.007s
```

- 白名单加幽灵条目 `ZZGhostModel`：

```text
--- FAIL: TestSharedModelWhitelistMatchesPackage (0.00s)
    whitelist_test.go:133: 白名单存在不存在的 struct（幽灵条目）:
          ZZGhostModel
FAIL	syntopica-backend/internal/models	0.007s
```

两处均恢复后 `go test ./internal/models/ ./internal/archtest/` 双 ok。

### A5 check-standards 三层齐全

临时从 `THREE_TIER_EXEMPT` 删掉 `admin`：

```text
exit=1
  [FAIL] admin 缺 service/（不在 THREE_TIER_EXEMPT 豁免列表内）
  通过 430 / 失败 1 / 警告 3
```

恢复后：exit=0，`通过 430 / 失败 0 / 警告 4`（3 条新 WARN = admin/discovery/datasources 各一条，另 1 条是既有全仓 spec domain marker WARN）。

## 基线清单

### A1：6 处存量漏网 import（行级 `//nolint:depguard`（import 行尾），带 `backend-architecture-gates` + 解除条件）

1. `internal/admin/handler/comtrade_settings_handler.go` → `datasources/wiring`
2. `internal/admin/handler/fred_settings_handler.go` → `datasources/wiring`
3. `internal/dataenrichment/wire.go` → `datasources/wiring`
4. `internal/tagmanagement/service/core/article_tagger.go` → `reader/search`
5. `internal/tagmanagement/service/core/hard_merge.go` → `reader/search`
6. `internal/tagmanagement/service/core/tagger.go` → `reader/search`

（domain 内深路径如 `reader/routes.go`→`reader/search`、`discovery/service`→`discovery/models`、`admin/wire.go`→`admin/scheduler`、`app/*` 装配层不在 boundary 规则内，不登记。）

### A2：11 个 handler 直接 DB 文件（`internal/archtest/handler_db_test.go` `handlerDBBaseline`）

- `admin/handler/ai_health_handler.go`
- `admin/handler/analysis_pause_handler.go`
- `admin/handler/comtrade_settings_handler.go`
- `admin/handler/fred_settings_handler.go`
- `discovery/handler/candidate_catalog_handler.go`
- `discovery/handler/discovery_handler.go`
- `discovery/handler/preference_profile_handler.go`
- `discovery/handler/route_param_option_handler.go`
- `tagmanagement/handler/board_article_daily_counts_handler.go`
- `tagmanagement/handler/embedding_queue_status.go`
- `tagmanagement/handler/watched_tags_handler.go`

（实测 grep 命中 = 11 文件，与基线一一对应；另 1 个命中文件数复核 `cut|sort -u|wc -l` = 11。）

## A2 已知盲区

review R-2 登记（本 change 不修，B 档收口）：

- 架构测试正则只认 `database.DB` / `.Raw(` / `.Exec(` 三种 token；经 `repository.Repo.DB()` 或注入的 `*gorm.DB` 走 gorm 查询链（`.Model/.Where/.Find/.Create/.First/.Updates/.Transaction(...)`、`h.db.WithContext(...).Table(...)`、`reader.db.Preload(...)`）不命中。
- 按「handler 文件里出现 DB 句柄」口径（与基线 `service.NewXxxService(database.DB)` 同口径）共 21 个未入基线 handler 文件、约 260 行：
  - admin/handler：`ai_call_log_handler.go`(11)、`ai_handler.go`(20)、`preferences_handler.go`(10)、`scheduler_handler.go`(3)、`session_handler.go`(2)
  - dataenrichment/handler：`handler.go`(1)
  - reader/handler：`article_handler.go`(54)、`feed_handler.go`(23)、`firecrawl_handler.go`(10)、`opml.go`(6)、`article_excerpt.go`(1)、`feed_board_stats_handler.go`(1)
  - tagmanagement/handler：`board_crud_handler.go`(38)、`board_match_handler.go`(25)、`tag_queue_handler.go`(14)、`tag_merge_preview_handler.go`(15)、`board_upgrade_handler.go`(8)、`tag_management_handler.go`(5)、`composite_label_handler.go`(1)
  - topicgraph/handler：`daily_report_handler.go`(9)、`key_event_handler.go`(2)
- 样例：`reader/handler/opml.go:132` `repository.Repo.DB().Create(&category)`、`admin/handler/preferences_handler.go:57` `repository.Repo.DB().Create(&behavior)`、`tagmanagement/handler/board_upgrade_handler.go:249` `h.db.WithContext(ctx).Where("id IN ?", ids)…Find(&labels)`。
- 口径依据：spec「handler 不直接访问数据库」字面只列 `database.DB`/`.Raw(`/`.Exec(` 三种 token；要修需扩正则（`\.DB\(\)`、`\*gorm\.DB` 或 handler import `gorm.io/gorm` 即命中）并补 21 条基线，属 B 档。

### A4：共享模型白名单 24 条

`internal/models/whitelist_test.go` `sharedModelWhitelist` 共 24 条，与当前工作树 `internal/models` 24 个导出 struct 双向相等（含他人工作树里 `ai_models.go` 的字段改动；当前 struct 数 24）。

### A5：3 个三层缺失域（`check-standards.sh` `THREE_TIER_EXEMPT`）

- `admin` — 缺 `service/`
- `discovery` — 缺 `repository/`
- `datasources` — 缺 `handler/, service/, repository/`（平铺 `sources/`+`wiring/`）

## 3.2 正向验证

```text
golangci-lint run ./...          → 0 issues. (exit 0)
go vet ./...                     → exit 0
go build ./...                   → exit 0
GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/archtest/ ./internal/models/
  ok syntopica-backend/internal/archtest 0.034s
  ok syntopica-backend/internal/models   0.006s
bash scripts/harness/check-standards.sh → 通过 430 / 失败 0 / 警告 4 (exit 0)
```

## git diff --stat（本 change 相关文件）

```text
 backend-go/.golangci.yml                           | 74 ++++++++++++----------
 .../admin/handler/comtrade_settings_handler.go     |  1 +
 .../admin/handler/fred_settings_handler.go         |  1 +
 .../handler/signal_discovery_test.go               |  1 -
 .../board_investigation_dynamic_grant_test.go      |  3 +-
 .../service/board_investigation_persist_test.go    | 11 ----
 .../dataenrichment/service/debate_distill_test.go  |  6 --
 .../service/lifeline_context_test.go               | 22 -------
 .../dataenrichment/service/relation_auto_trigger_test.go | 1 -
 .../dataenrichment/service/signal_research_test.go |  3 +-
 backend-go/internal/dataenrichment/wire.go         |  1 +
 .../service/candidate_catalog_transfer_test.go     |  4 +-
 .../internal/discovery/service/seed_policy_test.go |  2 +-
 .../internal/platform/articlerefs/helpers_test.go  | 17 -----
 .../internal/platform/database/db_unit_test.go     |  9 ---
 .../service/feed_service_batch_refresh_test.go     |  6 +-
 .../description_repair_wiring_test.go              |  6 --
 .../service/auxrepair/embedding_pg_test.go         |  9 ---
 .../tagmanagement/service/boardhealth/metrics.go   |  8 +--
 .../tagmanagement/service/core/article_tagger.go   |  1 +
 .../tagmanagement/service/core/hard_merge.go       |  1 +
 .../tagmanagement/service/core/tagger.go           |  1 +
 .../repository/lane_test_helpers_test.go           | 22 -------
 .../topicgraph/service/daily_report_dedup.go       |  2 +-
 .../topicgraph/service/daily_report_merge.go       |  2 +-
 .../topicgraph/service/daily_report_thread_fit.go  |  2 +-
 docs/reference/architecture/coupling-map.md        | 10 +--
 docs/reference/standard/backend/package-layout.md  | 12 ++++
 scripts/harness/check-standards.sh                 | 34 ++++++++++
 29 files changed, 111 insertions(+), 161 deletions(-)
```

新增未跟踪文件（本 change）：

- `backend-go/internal/archtest/handler_db_test.go`
- `backend-go/internal/models/whitelist_test.go`
- `openspec/changes/backend-architecture-gates/verify.md`
- `openspec/changes/backend-architecture-gates/ui-design.md` 补齐 `ui-approval: not-required` / `ui-prototype: none` 两条 marker（ui-design-gate 要求，`ui-impact: none` 未变）

工作树中其他会话的脏改动（`admin/handler/ai_handler*`、`admin/routes.go`、`admin/wire.go`、`models/ai_models.go`、`airouter/openai_compatible.go`、`store_vendor.go`、前端等）未动、未格式化。

## 审查整改（2026-12-16，review.md R-1～R-4）

- **R-1（阻断，已修）**：6 处 `//nolint:depguard` 从 `package` 行上方挪到对应 import 行尾并删除文件头行（`tagmanagement/service/core/{article_tagger,hard_merge,tagger}.go` → `reader/search` 行；`dataenrichment/wire.go` → `datasources/wiring` 别名行；`admin/handler/{comtrade_settings_handler,fred_settings_handler}.go` → `datasources/wiring` 行）；每条保留 `backend-architecture-gates: 临时豁免，解除条件=…`。design D1 / coupling-map / package-layout / 本文件「文件级」措辞同步改为「行级（import 行尾）」，design D1 注明「行级生效，review 实测」。
  - 包级 lint：`GOMAXPROCS=2 golangci-lint run --allow-parallel-runners --concurrency=2 --max-same-issues 0 ./internal/tagmanagement/service/core ./internal/dataenrichment ./internal/admin/handler` → `0 issues.`（exit 0）。
  - 负向探针：在 `internal/dataenrichment/wire.go` 临时追加 `_ "syntopica-backend/internal/topicgraph/repository"`（备份后恢复）→ 报 `wire.go:14:2: import '.../topicgraph/repository' is not allowed from list 'dataenrichment-boundary' ... (depguard)`，exit 1；恢复后同包 lint 0 issues。
- **R-2（应修，已登记盲区，不修盲区本身）**：本文件新增「A2 已知盲区」节（21 文件 / 约 260 行）；design.md Risks 补一条；`package-layout.md` 机器守门 A2 行工具列补「盲区：经 repository 暴露的 DB 句柄（`Repo.DB()` / `*gorm.DB` 查询链）查库不拦，21 文件见 arch-boundaries」。修盲区留 B 档。
- **R-3（应修，已修）**：新增 `openspec/changes/backend-architecture-gates/specs/backend-package-boundaries/spec.md`（`## MODIFIED Requirements`：共享模型白名单改为由 `internal/models/whitelist_test.go` 守、条目以测试表为准，Scenario「白名单模型新增需登记」THEN 同步为更新白名单表）。`openspec validate backend-architecture-gates --strict` → `Change 'backend-architecture-gates' is valid`（exit 0）。
- **R-4（应修，已修）**：改前 3.493s → 改后热跑 10.332s（≈3.0 倍 > 1.5 倍）触发缓解：`.pi/extensions/quality-gate.ts` 新增 `isTestOnlyGoChange` / `withFastOnlyLintArgv`，`runConfiguredGate` 在触发集仅含 `_test.go`（Go 文件非空且全为测试）时给后端 `golangci-lint` argv 追加 `--fast-only`（非纯测试改动/粘性重跑不加）。`.pi/extensions/tests/quality-gate.behavior.smoke.cjs` 新增 E2a/E2b；`bash .pi/extensions/tests/run-smoke.sh` → exit 0。
  - 另：A5 新三层检查使 canary 夹具（alpha/beta 无 service/repository）在 `canary-consumer.smoke.cjs` 报 2 条 FAIL；已给夹具补 alpha/repository、beta/service、beta/repository 目录文件（保持 check-standards 规则不变），canary smoke 与全套 run-smoke 通过。
- **建议项（只做两条）**：① 主线程独立复核 A1 两条负向的记录已补在本文件 A1 负向验证节（`reader/service→tagmanagement/repository` 红、`tagmanagement/core→reader/search` 红，主线程 09:3x 跑过）。② `ui-design.md` 的 `<!-- ui-impact: none -->` / `<!-- ui-approval: not-required -->` / `<!-- ui-prototype: none -->` 三条 marker 格式已核对：与 `docs/reference/开发执行规范.md` §0.6「UI 设计工作流」（none 档最小 N/A；`ui-design-gate` 对 none 档要求 `ui-approval: not-required` 与 `ui-prototype: none`，每条 marker 恰一条）一致，无需改动。
- 收尾验证（2026-12-16）：`gofmt -l`（6 个改动 Go 文件）无输出；受影响 3 包 `golangci-lint run ... --max-same-issues 0` → `0 issues.`；`GOMAXPROCS=2 go vet ./...` → exit 0；`GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/archtest/ ./internal/models/` → 双 `ok`（archtest 0.041s / models 0.006s）；`openspec validate backend-architecture-gates --strict` → valid；`bash .pi/extensions/tests/run-smoke.sh` → exit 0。

## 已知、不处理（review S-1～S-6，本 change 范围外/B 档）

- S-1 A5 EXEMPT 过期后无「可从列表删」提示：不改，B 档收口时清理。
- S-2 A5 第 3 段对白名单内非三层包无 `[跳过]` 兜底：不改，当前白名单 6 域均为真实三层域。
- S-3 A1 `datasources/sources` 自定义子包未入 deny 列表：不改，spec 只点名 4 个自定义子包（review 确认不违约）。
- S-4 A4 `Consumers` 列与代码不完全一致、`Reason` 复述名字、收尾日志失败也打印「一一对应」：不改，design D4 明说消费域核实不在本 change（N1），留 B 档。
- S-5 A2/A4 门禁不在 `change-scope.sh` 增量路径里（只在归档/pre-push 全量跑）：不改，归 B 档顺手做。
- S-6 verify/package-layout 记账小出入（G602 少记 1 处为 7 处；`datasources-boundary` exclude-rules 表述）：不改，随 B 档整理；其中「文件级」措辞已随 R-1 同步为「行级（import 行尾）」。

## D7 用户拍板（2026-12-16 09:5x）

- 三选一（保留 --fast-only / 去掉降级全量跑 / 对测试文件单独减 linter），用户选**保留 --fast-only 降级**。
- 已知代价：`--fast-only` 只激活 depguard / gofmt / ineffassign 3 个 linter（实测 `--verbose` 输出），纯测试回合 errcheck / govet / unused / staticcheck 跳过，归档门禁补跑。
