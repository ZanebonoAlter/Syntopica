# review.md — backend-architecture-gates（code-review）

> 审查日期 2026-12-16。范围：`.golangci.yml` / `internal/archtest/` / `internal/models/whitelist_test.go` / `check-standards.sh` / 两份文档 / A3 的 18 条测试 lint 修复 / 6 处 `//nolint:depguard`。对照：`specs/backend-architecture-gates/spec.md`（5 Requirement / 15 Scenario）+ design D1～D6。
> 实测手段：9 个单包 `golangci-lint run --max-same-issues 0`（全 0 issues）、`GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/archtest/ ./internal/models/`（双 ok）、A2/A4 负向在 `/tmp` 副本重跑、A5 第 3 段逐字抽出配桩跑三组、行级 nolint 在 `/tmp` 副本实测。副本与临时文件已清，仓库零写入。

## 结论一句话

五条规则都真有门、存量基线数与 design 一致、18 条测试修复不改语义；**阻断 1 条**：6 处豁免写成了「文件级」nolint，实测行级就够用——现在这 6 个文件里再 import 任何深路径都不会红，G2「故意加一处变红」在这 6 个文件不成立。另有 4 条应修（最重的是 A2 门禁只认 3 种写法，另有 21 个 handler 文件直接拿 DB 它看不见）。

---

## 阻断

### R-1 2026-12-16【High】A1 六处豁免用了文件级 `//nolint:depguard`，整文件 depguard 被关掉；行级实测有效，应收窄
- **状态**：已处理（2026-12-16 整改，见 verify.md「审查整改」）
- **位置**：`backend-go/internal/admin/handler/comtrade_settings_handler.go:1`（违规 import 在 :11）、`admin/handler/fred_settings_handler.go:1`（:11）、`dataenrichment/wire.go:1`（:14）、`tagmanagement/service/core/article_tagger.go:1`（:18）、`tagmanagement/service/core/hard_merge.go:1`（:10）、`tagmanagement/service/core/tagger.go:1`（:16）；连带措辞 `docs/reference/architecture/coupling-map.md:69,71`、`docs/reference/standard/backend/package-layout.md:62`、`verify.md`「A1 基线清单」标题都写了「文件级」
- **问题**：nolint 放在 `package` 行上方 = 作用于整个文件。这 6 个文件以后再 import 任何他域深路径（四层或自定义子包）depguard 都不报——G2「基线只降不升：新代码违规立刻红」在这 6 个文件不成立，且 design/注释都没写「本文件整体豁免、新 import 需人工核对」。违反 spec Scenario「跨域深路径 import 全覆盖」的意图 + intent G2 的验收（「再故意加一处看它变红」）。`verify.md` 只用「全仓 lint 不报这 6 处」证明了文件级有效，没验证行级。
- **证据**：`/tmp` 副本 `internal/reader/service/` 下两份探针，`golangci-lint run ./internal/reader/service/`：
  - 探针 A：`_ "…/discovery/models" //nolint:depguard` + 同文件另一行 `_ "…/tagmanagement/repository"`（不加 nolint）→ 只报 `tagmanagement/repository` 1 条（**行级 nolint 对 depguard 生效**）。
  - 探针 B：文件级 `//nolint:depguard` + 两条无关深路径 `topicgraph/repository`、`tagmanagement/models` → depguard **0 条**（整文件被关，实锤副作用）。
  - 今天这 6 个文件各只有 1 条深路径 import（已逐个 grep），所以现在没有违规被顺手掩盖，问题是「以后」。
- **建议**：把 `//nolint:depguard // backend-architecture-gates: …` 从第 1 行挪到对应 import 行尾（`dataenrichment/wire.go` 的别名 import 同样可挂行尾），说明文字太长可留在 import 上一行做普通注释、行尾只留 `//nolint:depguard // backend-architecture-gates`。同步把 coupling-map / package-layout / verify.md 的「文件级」改成「行级（import 行尾）」。改完复跑一次 A1 负向 2 确认仍红即可。

## 应修

### R-2 2026-12-16【High】A2 门禁只认 `database.DB` / `.Raw(` / `.Exec(` 三种写法，21 个 handler 文件经 `repository.Repo.DB()` / 注入 `*gorm.DB` 直接查库它看不见，但文档写成「已守门」
- **状态**：已登记盲区（2026-12-16 整改，见 verify.md「A2 已知盲区」；盲区本身留 B 档）
- **位置**：`backend-go/internal/archtest/handler_db_test.go:16`（正则）、`:20-32`（基线 11 文件）；`docs/reference/standard/backend/package-layout.md:63`（「handler 不直接访问 DB … 基线 11 文件」）；`verify.md`「A2：11 个 handler 直接 DB 文件」；design Context「A2 handler 直接 DB 11 文件」
- **问题**：先回答 brief 两问：① `db.Raw(` **不会漏**——`\.Raw\(` 不看接收者；② `*gorm.DB` 参数后 `db.Exec(` 也**不会漏**。真正的盲区是 gorm 查询链：`repository.Repo.DB().Model/Where/Find/Create/First/Updates/Transaction(...)`、`h.db.WithContext(...).Table(...)`、`reader.db.Preload(...)`，这些行三个 token 一个都不含。按「handler 文件里出现 DB 句柄」这个口径（基线里 `service.NewXxxService(database.DB)` 就是这么算的），真实是 **11 + 21 = 32 / 61 个 handler 文件**，基线只登记了 11。spec 条款字面是三个 token，所以实现没违约；但「机器守门」表和 verify.md 让人以为 handler 碰 DB 已经守住了，这是「守门过窄 + 文档过宽」。按 brief 不要求本 change 修代码，要求登记。
- **证据**：非基线 handler 文件（非 `_test.go`）里含 `Repo.DB()` / `X.db.` 查询链的共 21 个、约 260 行：admin `ai_call_log_handler.go`(11) `ai_handler.go`(20，HEAD 已有 18) `preferences_handler.go`(10) `scheduler_handler.go`(3) `session_handler.go`(2)；dataenrichment `handler.go`(1)；reader `article_handler.go`(54) `feed_handler.go`(23) `firecrawl_handler.go`(10) `opml.go`(6) `article_excerpt.go`(1) `feed_board_stats_handler.go`(1)；tagmanagement `board_crud_handler.go`(38) `board_match_handler.go`(25) `tag_queue_handler.go`(14) `tag_merge_preview_handler.go`(15) `board_upgrade_handler.go`(8) `tag_management_handler.go`(5) `composite_label_handler.go`(1)；topicgraph `daily_report_handler.go`(9) `key_event_handler.go`(2)。样例：`reader/handler/opml.go:132 repository.Repo.DB().Create(&category)`、`admin/handler/preferences_handler.go:57 repository.Repo.DB().Create(&behavior)`、`tagmanagement/handler/board_upgrade_handler.go:249 h.db.WithContext(ctx).Where("id IN ?", ids)…Find(&labels)`。`/tmp` 副本实证：`reader/handler/` 放一份 `repository.Repo.DB().Where("id = ?", 1).Find(&rows)` 的文件，`go test ./internal/archtest/` **PASS**；同目录放 `database.DB.Raw("select 1")` 才 FAIL。
- **建议**：① `verify.md` 加「已知盲区」节，写清 21 文件 / 约 260 行与口径；design Risks 补一条；`package-layout.md:63` 该行「工具」列加一句「只认三种 token，`Repo.DB()`/`*gorm.DB` 查询链不在内，21 文件未登记」。② 不在本 change 修；要修的话正则加 `\.DB\(\)` 与 `\*gorm\.DB`（或 handler 文件 import `gorm.io/gorm` 即命中）并补 21 条基线，那是 B 档的活。③ 若主线程决定把 21 个文件现在就登进基线，请同步改 spec 的「11 个文件」。

### R-3 2026-12-16【Medium】主规范 `backend-package-boundaries`「共享模型白名单」还写着「depguard 配置旁的白名单注释为唯一权威登记处（18 项）」，与本 change「唯一权威登记处 = whitelist_test.go（24 条）」打架
- **状态**：已处理（2026-12-16 补 delta spec，见 verify.md「审查整改」）
- **位置**：`openspec/specs/backend-package-boundaries/spec.md:41-49`；对照 `backend-go/.golangci.yml:468`、`internal/models/whitelist_test.go:21-23`、`package-layout.md:65`、`coupling-map.md:76`
- **问题**：本 change 把登记处搬到了测试表，但 specs 目录只有 ADDED，没有对旧 Requirement 的 MODIFIED。归档 sync 之后主规范会继续要求「迁回 models 时 MUST 在白名单**注释**登记」「当前 18 项」，下一个 change 照旧规范做就会改错地方。属于跨制品一致性问题（C 类）。
- **证据**：spec.md:41 原文「SHALL 以 depguard 配置旁的白名单注释为唯一权威登记处（当前 18 项 = …）」；:47-49 Scenario「MUST 同步在白名单注释登记模型名与消费域」；而 `.golangci.yml:468` 只剩一行指针、`whitelist_test.go:23` 自称唯一权威登记处、实际 24 个 struct。
- **建议**：在本 change 的 `specs/backend-package-boundaries/spec.md` 补一段 `## MODIFIED Requirements`：「共享模型白名单」改为「唯一权威登记处 = `internal/models/whitelist_test.go` 的 `sharedModelWhitelist` 表，由 `go test ./internal/models/` 双向校验；当前 24 项」，Scenario「白名单模型新增需登记」的 THEN 改成「同步更新白名单表（模型名 | 消费域 | 理由）」。tasks 2.1 的 doc-impact 加上这份 spec。

### R-4 2026-12-16【Low】design Risks 的 A3 耗时缓解条件已触发却没执行也没写决策
- **状态**：已处理（2026-12-16 已实装 `--fast-only` 缓解，见 verify.md「审查整改」）
- **位置**：`design.md` Risks 第 1 条（「若 >2 倍则在 quality-gate 的增量路径里对 `_test.go` 走 `--fast-only`」）；`verify.md`「lint 耗时前后」表末句「未动 quality-gate」
- **问题**：实测热跑 3.5s→10.3s（约 3×）、冷跑 1m40s，已经过了 design 自己定的 2× 阈值；quality-gate 后端侧每个回合末跑的就是全仓 `golangci-lint run --concurrency=2 ./...`（`.pi/project.json` `qualityGate.sides.backend.commands[0]`），树莓派上冷缓存回合会多等一分半。verify.md 只说「未动」，没说「为什么不按 Risks 做」，下个人读 design 会以为做了。
- **证据**：`verify.md` 耗时表 4 行；`.pi/project.json` lint 命令 argv 为 `./...`；`quality-gate.ts:13` 注释「turn_end 增量门禁」但 lint 命令本身是全仓。
- **建议**：二选一写进 verify.md（和 design Risks 打个勾）：「不做 `--fast-only`，理由：全仓热跑 10s 可接受、冷跑只在缓存失效时出现、`--fast-only` 会丢掉部分 linter 覆盖」；或者真做缓解（改 `.pi/project.json` lint argv）。不写就是账不平。

## 建议

### S-1 2026-12-16【Low】A5：EXEMPT 条目在域补齐后只是静默变 OK，没有「可从列表删」提示（A2 有）
- **位置**：`scripts/harness/check-standards.sh:192-196`
- **证据**：逐字抽出第 3 段配桩：`fulldomain` 三层齐 + 仍在 EXEMPT → 打 `[OK] fulldomain 三层齐全`，无任何「EXEMPT 里这项已过期」字样；对照 `handler_db_test.go:106` 的「可从基线移除」。
- **建议**：`ok` 分支里判断该域是否在 `THREE_TIER_EXEMPT`，在的话改打 `ok "$name 三层齐全（THREE_TIER_EXEMPT 条目可删）"`，与 A2 对称。

### S-2 2026-12-16【Low】A5：第 3 段对「白名单里的非三层包」没有第 2 段的 `[跳过]` 兜底
- **位置**：`check-standards.sh:186-204` vs 第 2 段 `:162-166`
- **证据**：第 2 段对「无三层结构签名且未配置 flowPackageExcludes」的包打 `[跳过]`；第 3 段对同样情况直接 `fail "$name 缺 handler/, service/, repository/"`。今天白名单只有 6 个真域（实跑输出 L42-47），所以没炸；哪天 flow 映射带进 `models`/`platform/xxx` 就会硬红。
- **建议**：第 3 段沿用第 2 段的跳过条件，或只对「有 routes.go+handler/ 签名」的域查三层。

### S-3 2026-12-16【Low】A1：`datasources/sources` 是磁盘上的自定义子包，不在 4 个枚举里、不在任何 deny 列表
- **位置**：`backend-go/.golangci.yml` 7 条 boundary 规则（:49-461）；`backend-go/internal/datasources/sources/`
- **证据**：`find internal -mindepth 2 -maxdepth 2 -type d` 列出 `datasources: sources wiring`；`grep -rl '"syntopica-backend/internal/datasources/sources"'` 只有同域 `datasources/wiring/{register,tools,tools_test}.go`。spec 与 arch-gap §3 都只点名 `datasources/wiring`，所以不算违约；但按「跨域深路径全覆盖」的意图它和 `wiring` 是一类，现在加是零基线成本。
- **建议**：其余 6 条规则各加一行 `- pkg: syntopica-backend/internal/datasources/sources`；spec 的自定义子包括号列表补上。

### S-4 2026-12-16【Low】A4：`Consumers` 列 16/24 与代码不符，4 条只有 platform 引用；`Reason` 4 条只复述名字；失败时仍打印「一一对应」
- **位置**：`backend-go/internal/models/whitelist_test.go:23-48`（表）、`:135`（收尾日志）
- **证据**：按非测试代码的 `models.X` / 别名选择器引用统计（排除 `internal/models` 自身）：`AISettings` 登记 admin/dataenrichment/topicgraph，实际 admin/cmd/discovery/platform/reader/tagmanagement/topicgraph；`FirecrawlJob` 登记 admin/dataenrichment/reader，实际 admin/app/platform/reader（dataenrichment 无引用）；`AIProvider`/`AIRouteProvider` 登记 admin/platform，实际只有 platform；`AIEmbeddingCache` 登记 platform/tagmanagement，实际只有 platform；`AIRouteModel` 登记 platform，实际也只有 platform（0 个业务域，与主规范「≥2 业务域」准入规则不符，又没像 `FeedStats` 那样登记为例外）。`Reason` 纯复述名字的 4 条：`SemanticLabel`「语义标签」、`TopicTagRelation`「标签关系」、`Notification`「通知」、`ReadingBehavior`「阅读行为」。`:135` 的 `t.Logf("… %d 个导出 struct 与白名单表一一对应")` 在失败路径也打印（实测 25≠24 时照打「一一对应」）。design D4 明说消费域核实本 change 不做，所以只列建议。
- **建议**：表头注释加「Consumers 为迁移登记值，未机检」；4 条 platform-only 标注「B/C 档下沉候选」；`Reason` 补表名（`TableName()`）；`:135` 改成只在 `len(unregistered)==0 && len(ghosts)==0` 时打印，或文案改「实际 N / 登记 M」。

### S-5 2026-12-16【Low】A2/A4 门禁在回合末增量路径不跑，只在归档/pre-push 全量才红
- **位置**：`scripts/harness/change-scope.sh:143-147`（域内任意路径 → 只跑 `go test -short ./internal/<域>/...`）、`:155-158` + `:182-185`（`internal/models/*` → 只触发 `go build ./...` + `go vet ./...`）
- **证据**：改 `internal/reader/handler/x.go` 的目标命令是 `./internal/reader/...`，不含 `./internal/archtest/`；给 `internal/models/foo.go` 加 struct 不会触发 `go test ./internal/models/`。spec 只要求「运行 `go test ./internal/archtest/` 失败」，所以门是真的，只是「立刻红」要等全量。
- **建议**：`change-scope.sh` 给命中 `internal/<域>/handler/**` 的路径追加 `go test -short ./internal/archtest/`；`SEEN_SKELETON` 里的 `internal/models/*` 非测试文件追加 `go test ./internal/models/`。两行改动，归 B 档之外顺手做即可。

### S-6 2026-12-16【Low】verify.md / package-layout 两处记账小出入
- **位置**：`verify.md`「A3 存量数字与处置」；`package-layout.md:62`；`coupling-map.md:71`
- **证据**：① G602 实际加了 7 处 `//nolint:gosec`（`metrics.go` 4 处 + topicgraph 3 处，`git diff | grep -c 'nolint:gosec'` = 7），verify.md 写「gosec 3 条 + 复扫 topicgraph 3 处」= 6——`metrics.go` 第 4 处被默认 `--max-same-issues 3` 截掉后没记账。② `package-layout.md:62`「`datasources-boundary` 的 exclude-rules 历史豁免」：`.golangci.yml:29-30` 那条是 `linters.exclusions.rules` 的全局路径规则，对所有 depguard 规则生效，不专属 `datasources-boundary`。③ `coupling-map.md:71`「6 处文件级」随 R-1 一起改。
- **建议**：三处文字改一下即可。

---

## 逐项核对（无问题项与依据）

**A1 depguard（spec Requirement 1，4 Scenario）**
- deny 完整性——7 条规则逐条数过（不止抽 2 条）：admin 27 / reader 27 / tagmanagement 28 / topicgraph 28 / dataenrichment 28 / datasources 27 / discovery 27 项 = 其余 6 域四层 24 + 他域自定义子包；`discovery/models` 原本就按四层名字在列。自己域的子包都没误 deny：admin-boundary 无 `admin/scheduler`、reader-boundary 无 `reader/search`、datasources-boundary 无 `datasources/wiring`、discovery-boundary 无 `discovery/models`。`internal/app|platform|models` 在 deny 段零命中（grep）。
- `!$test`：7 条规则 `files` 各带一行（`.golangci.yml:52,109,166,225,284,343,406`），Scenario「测试文件仍豁免」成立。
- 豁免留痕：6 处注释都含 `backend-architecture-gates` 与「解除条件=…」，与 arch-gap §3 列的 6 处一一对应。
- A1 负向：按 brief 不重跑；verify.md 两条输出的格式与我实测的 depguard 报文一致（`is not allowed from list 'reader-boundary'`），可信。
- 唯一问题见 R-1（文件级过宽）、S-3（`datasources/sources`）。

**A2 架构测试（Requirement 2，3 Scenario）**
- 扫描范围 `internal/*/handler/**` 非 `_test.go`（`handler_db_test.go:62`），嵌套子目录也覆盖；基线 11 文件 = 正则实际命中的 11 文件（`grep -rlE` 复核），18 行命中全是真代码（无字符串/注释误报，逐行看过）。
- 负向重跑：`database.DB.Raw("select 1")` 探针 → FAIL 且打印 `reader/handler/zz_probe_a2_raw.go（基线外新增，命中 1 处）`，与 verify.md 记录一致；删探针后 PASS。
- 「只降不升」：基线内文件不再命中打 `可从基线移除` 不 fail（`:106`），本次实跑无该提示（11 条都仍命中）。
- 盲区见 R-2。

**A3 测试文件参与 lint（Requirement 3，2 Scenario）**
- `run.tests: true`（`.golangci.yml:471`）；`_test.go` 的 exclusion 仍是历史 5 个 linter，`unused`/`ineffassign`/`depguard` 不在内。
- 11 条 `unused` 逐条确认：`debate_distill_test.go` 局部类型 `agent`、`lifeline_context_test.go` 的 `(*mockAirouter).add` / `weekBoundaries` / `weekRange`、`relation_auto_trigger_test.go` 字段 `autoExecRecorder.err`、`board_investigation_persist_test.go` `addInvChainWithSelector`、`articlerefs/helpers_test.go` `refsXMins`、`platform/database/db_unit_test.go` `mustNotContainAny`、`tagmanagement/description_repair_wiring_test.go` `(*wiringFailMatcher).callCount`、`auxrepair/embedding_pg_test.go` `auxRepairTestVectorFloats`、`topicgraph/repository/lane_test_helpers_test.go` `seedLandscapeTopic`（连带删 `"time"` import）。全是删「没人用」的声明，没有断言被删；`unused` 在 `tests: true` 下是按整包含测试文件判的，加上 `go vet`/编译通过，就是「真没人用」的双重证据。
- 7 条 `ineffassign` 逐条确认语义不变：`signal_research_test.go` 首个 `svc :=` 被 `svc =` 覆盖后才用；`candidate_catalog_transfer_test.go` 首个 `rsshubEntry :=` 被覆盖，三条 `require.Equal` 原样保留；`seed_policy_test.go` `skipped` 末次赋值改 `_`，`id` 仍被 `require.NotNil`；`feed_service_batch_refresh_test.go` 两处 `base := "http://127.0.0.1:0"` 紧接 `base = server.URL`，合并成一句；`signal_discovery_test.go` 删的 `r, _ := newSignalRouter(...)` 里 `r` 后来被 `r, h := newSignalRouter(...)` 覆盖，`newSignalRouter` 的副作用只有 `gin.SetMode(TestMode)`（第二次调用照样设）和新对象构造；`board_investigation_dynamic_grant_test.go` 删的 `researchRegistry(lane, …)` 是纯构造函数、返回值立刻被 `NewRegistry(...)` 覆盖。
- G602 7 处 nolint 都是行级、只在命中行；逐处看过都是误报：`metrics.go` 4 处 `labels[i]` 的 `i` 来自 `for i := range labels`（:171）；`daily_report_dedup.go` `tags[i]` 的 `alive` 是 `make([]bool, n)` 与 `tags` 等长（:116）；`daily_report_merge.go` `threads[i]` 来自 `for i := range threads`（:25）；`daily_report_thread_fit.go` 上两行就有 `if i >= len(threadBatches) { continue }`（:41-43）。四份文件除注释外零改动，符合 N2。
- 复跑：9 个单包 `golangci-lint run --max-same-issues 0`（archtest / models / tagmanagement/service/core / dataenrichment / topicgraph/service / boardhealth / dataenrichment/service / articlerefs / topicgraph/repository）全部 `0 issues`。

**A4 白名单（Requirement 4，3 Scenario）**
- `go/parser` 扫 `internal/models` 非 `_test.go` 的 `type X struct`：`GenDecl.Specs` 循环覆盖 `type ( … )` 括号分组（`:74-86`），跳过别名（`ts.Assign.IsValid()`）与非 struct、非导出。副本实证：`type ( ZZProbeGrouped struct{}; zzProbeUnexported struct{}; ZZProbeAlias = ZZProbeGrouped )` → 只报 `ZZProbeGrouped（zz_probe_a4.go）`，未登记路径 `:121` 输出与 verify.md 一致。幽灵条目路径 `:132` 的 `ZZGhostModel` 场景与 verify.md 一致（代码分支读过）。今天 `internal/models` 无分组声明、无别名（grep）。
- 双向：多→`未登记` fail，少→`幽灵` fail，空名/重复/缺消费域/缺理由都 fail；实跑 `24 个导出 struct 与白名单表一一对应`。
- 内容质量问题见 S-4、主规范冲突见 R-3。

**A5 check-standards（Requirement 5，3 Scenario）**
- `warn()` 只加 `WARN` 计数（`check-standards.sh:71-74`），退出码只看 `FAIL`（`:530`）→ WARN 路径 exit 0 ✓。实跑：exit=0，`通过 430 / 失败 0 / 警告 4`，三条新 WARN 原文 `admin 缺 service/…`、`discovery 缺 repository/…`、`datasources 缺 handler/, service/, repository/…`。
- datasources 三层均无只打**一条**聚合 WARN（`missing` 拼接），与 spec「各输出一条」一致。
- 补齐后自动从 WARN 消失：逐字抽第 3 段配桩跑三组——在 EXEMPT 内缺子包 → WARN/exit 0；从 EXEMPT 删掉 admin → `[FAIL] admin 缺 service/（不在 THREE_TIER_EXEMPT 豁免列表内）`/exit 1（与 verify.md 记录一致）；域补齐仍在 EXEMPT → `[OK] 三层齐全`。
- 豁免留痕：`:136-138` 三行各带 change 名 + 解除条件 ✓。
- 另注：`datasources` 本身不在 flow 白名单（实跑第 2 段只列 6 域），是靠 EXEMPT 并集才被查到的，比 spec 要求多查一个域，无害。见 S-1/S-2。

**2.1 文档**
- `package-layout.md:62-66` 五行：工具名、基线位置、解除条件与实际一致（A1 六处 + L29 历史排除；A2 11 文件；A3 无新排除；A4 24 条；A5 3 域）。B1/B2/B6/C2 在 `arch-remediation.md:32-45` 都能找到。`.golangci.yml:1-2` 头注释指向该节 ✓。两处措辞问题见 R-2（A2 行需写盲区）、S-6。
- `coupling-map.md:65-76`：自定义子包四项、6 处豁免分布（admin→datasources/wiring 2、dataenrichment→datasources/wiring 1、tagmanagement→reader/search 3）与 arch-gap §3 的 6 处逐一对上；白名单登记处改指测试表 ✓。

**负向验证复核（verify.md 五条）**
- A2、A4：副本重跑，输出行号与文案与 verify.md 完全一致；A5：逻辑配桩复现 FAIL/WARN 两路；A1：按 brief 不重跑，报文格式与实测 depguard 输出一致；A3：`unused` 命中路径无需复核（单包 lint 已 0）。
- 恢复后状态：`git status` 无 `zz_*`/`*negative*` 残留，`find backend-go -name 'zz_*'` 为空。

## 移交

- 无 UI 类发现（纯后端/脚本/文档 change）。

## 观察（不算问题，给主线程）

- 本会话 constraint-injection 绑定的活跃 change 是 `establish-performance-baseline`，而被审的是 `backend-architecture-gates`（它自己的 `stage.md` 已标 `implement`）。归档对账 `constraint.read` 时可能把本次读的规范记到别的 change 头上。
- A3 的 7 处 G602 所在文件最近一次改动在 2026-07～12-10，之前归档门禁没报，大概率是 golangci-lint 2.13 / gosec 规则变严带出来的存量，不是本 change 引入；本 change 用行级 nolint 处置得当，但 verify.md 的「3+3」少记 1 处（S-6）。

## 目标对账

- G1：到了（有保留）——五条规则各有真实机器检查且故意写坏必红（A1 两条主线程已验、A2/A4 本次副本复现、A3 单包 lint 0、A5 配桩复现）；保留项：A2 只覆盖 spec 点名的三种写法，`Repo.DB()`/`*gorm.DB` 查询链共 21 个 handler 文件在门外（R-2），spec 口径内算到了、按用户原话「handler 不直接碰 DB」只算守了一半。
- G2：到了——基线数对得上（A1 6 / A2 11 / A5 3，均带注释），老代码不改不红也成立；R-1 整改后 6 处 nolint 收窄为 import 行尾行级（review 实测行级生效），「新代码违规立刻红」成立（dataenrichment/wire.go 追加 `topicgraph/repository` 探针红，见 verify.md「审查整改」）。
