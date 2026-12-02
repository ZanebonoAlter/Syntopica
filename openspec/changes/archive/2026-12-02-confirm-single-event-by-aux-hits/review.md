# Review — confirm-single-event-by-aux-hits

> 审查范围：制品（proposal / design / intent / ui-design / tasks / specs/tag-matching delta / stage）+ 实现 diff（`archive.go` `DeriveConfirmed` / `confirmedPairsSubquery`）+ 测试（`archive_test.go`、`collect_board_tags_test.go` 两个新 PG 用例）+ 文档（flow/semantic-board 条件表 ④ / 红线 40 / aux_hits 段、flow/daily-report 73、api/semantic-boards `aux_hits`）。实测：`go test` 四包（board / topicgraph service / handler / topicgraph repository）全绿；`go build` / `go vet` / `golangci-lint` 0 issue；`openspec validate` 通过；`check-tasks-tail` ✓；`check-standards` 374/0/0；真库只读 `psql`（`docker exec syntopica-postgres`）复算新旧口径差集；`go test -overlay` 四种变异（只改 Go / 只改 SQL / 同改 / SQL 去掉 event 限定）验证测试敏感性。**未发现 High / Medium 问题**，以下均为 Low。

### R-1 2026-12-02【Low】`TestCollectBoardTags_EventAuxHitsTwoConfirms` 的两条 `NotContains` 是空断言，keyword 排除的归因写错
- **状态**：已修复（展平全部分区的文章集后再断言；keyword 归因改为「主查询 category=event 过滤」，条件④的 keyword 边界由等价性用例守护）
- **位置**：`backend-go/internal/topicgraph/service/collect_board_tags_test.go:195-201`（注释 `:170-175`）；对照 `backend-go/internal/topicgraph/service/daily_report_orchestrator.go:631`
- **问题**：`articleIDSets[0]` 是 `tags[0]`（= `tagTwoHits`）那一条标签的文章集，`artOneHit` 只挂 `tagOneHit`、`artKeyword` 只挂 `tagKeyword`，二者从数据上就不可能出现在 `articleIDSets[0]` 里——两条 `assert.NotContains` 无论确认口径怎么改都不会失败，属于「写了但没生效」。其中 keyword 那条的注释「keyword 的 aux_hits = 2 不算互证，同样排除」归因也不对：`collectBoardTags` 主查询先有 `topic_tags.category = event` 过滤（orchestrator `:631`），keyword 标签根本到不了 confirmed JOIN，排除它的是类别过滤而不是条件 ④。该用例真正起作用的断言只有 `require.Len(tags, 1)` + `tags[0].ID == tagTwoHits`（证明 aux_hits=1 的 event 被折叠），keyword 的 ④ 排除实际由 `TestConfirmedPairsSubquery_MatchesDeriveConfirmed` 的 `keyword max_sim aux2` / `keyword weighted aux2` 用例在 SQL 层覆盖——覆盖面没有缺口，但这条用例的声明与它证明的事不一致。
- **证据**：`:187` `tagKeyword := seedBoardMount(... TagCategoryKeyword, "max_sim", 2 ...)`；`:200-201` 两条 `assert.NotContains(t, articleIDSets[0], ...)`；`daily_report_orchestrator.go:631` `Where("topic_tags.status = ? AND topic_tags.category = ?", "active", models.TagCategoryEvent)`。
- **建议**：删掉两条 `NotContains`，改成对全部 `articleIDSets` 展平后的集合断言 `NotContains(artOneHit)`；keyword 那条要么删、要么把注释改为「keyword 由主查询类别过滤排除，④ 的 keyword 边界见 `TestConfirmedPairsSubquery_MatchesDeriveConfirmed`」。

### R-2 2026-12-02【Low】归档列表 handler 层没有条件 ④ 的回归用例（Go 行内 `tentative` 与 SQL 过滤/计数两路派生同请求并存）
- **状态**：已修复（`TestBoardArticlesTentativeFilter` 补 event max_sim aux=2 与 keyword max_sim aux=2 两篇，断言默认列表、行内 tentative 与 tentative_count）
- **位置**：`backend-go/internal/tagmanagement/handler/board_match_handler.go:266,295`（`AuxHits` 扫描 → DTO）、`:321`（`DeriveConfirmed(mountLinksFromDTO(...))` 决定行内 `tentative`）、`:204` / `:562-568`（`tentativeQuery` / `applyTentativeFilter` 走 SQL）；既有用例 `board_match_handler_test.go:33`
- **问题**：归档列表接口对同一篇文章用两份派生：行内 `tentative` 标记走 Go（`tagMap` → `mountLinksFromDTO` → `DeriveConfirmed`），默认过滤与 `tentative_count` 走 SQL（`ConfirmedPairsSubquery`）。proposal 写「SQL 派生沿用既有 handler / service 用例」，但既有 `TestBoardArticlesTentativeFilter` 只 seed 了 `event max_sim aux_hits=1`（tentative）与双标签文章（confirmed），没有任何一篇「单 event `max_sim` / `weighted` 且 `aux_hits=2`」的文章——新分支在 handler 这条链路上（含 `AuxHits` 字段从 SQL 行到 DTO 到 `MountLink` 的接线）没有被守护。`TestConfirmedPairsSubquery_MatchesDeriveConfirmed` 守的是两个纯函数之间的等价，守不到 handler 的接线；本次实现在 handler 层是对的（真库 12-01 中东三条伊朗稿已回到正常列表），但这是实测结论而非用例结论。
- **证据**：`board_match_handler_test.go:33` `INSERT INTO topic_tag_board_labels VALUES (1,10,0.9,'max_sim',0,1),(2,10,0.9,'direct_hit',0,2)`——唯一 `max_sim` 行 aux_hits=1；`grep -n "AuxHits:\s*2" handler/*_test.go` 命中的都是 `direct_hit` / `hit_rate`。
- **建议**：在 `TestBoardArticlesTentativeFilter` 夹具补一篇只挂 `event max_sim aux_hits=2` 的文章，断言默认列表含它、行内 `tentative=false`、`tentative_count` 不计它；再加一篇 `keyword max_sim aux_hits=2` 断言仍折叠。sqlite 即可（CASE / IN / COALESCE 已在现有 SQL 里）。

### R-3 2026-12-02【Low】flow 文档 person 括注与 spec / 代码 / 真库相左（既有问题，本次改了同一段落）
- **状态**：已修复（改为「person 不参与 ①④；若以多锚点规则挂载仍按 ② 确认」）
- **位置**：`docs/reference/flow/semantic-board.md:181`「② 不限类别但 person 标签不走多锚点规则」；对照 delta spec「`person` 类标签只计入条件 3，不参与条件 1 与条件 4」与 `archive.go:157-159`（② 的判断在类别 switch 之前，不限类别）
- **问题**：这句括注是上一轮 change 留下的（`git show HEAD` 已有），不是本次引入；但本次改写了同一 bullet 块与 spec 的 person 句，而它与三处事实都矛盾：spec 条件 2 写「不限标签类别」；代码里 `composite_hit` / `direct_hit` / `hit_rate` 的判断在类别分支之前，person 标签命中即 confirmed；真库 person 标签确有 `composite_hit` ×3、`hit_rate` ×1 的挂载。读者按这句会得出「person 永远只靠 ③」的错误结论。
- **证据**：`docker exec syntopica-postgres psql ... SELECT match_reason, COUNT(*) FROM topic_tag_board_labels tbl JOIN topic_tags tt ... WHERE tt.category='person'` → `composite_hit|3`、`hit_rate|1`、`weighted|8`；`archive.go:157` 条件 ② 判断先于 `:167` 的 `switch link.Category`。
- **建议**：括注改为「person 不参与 ① 与 ④；若以多锚点规则挂载仍按 ② 确认」，与 spec 句对齐。顺手改，不必单开 change。

### R-4 2026-12-02【Low】tasks.md 两条验证命令写错，勾选结果不诚实
- **状态**：已修复（1.2 改为 `grep -nE "AuxHits >= 2|aux_hits >= 2"`；5.6 改为 `doc-impact.sh verify openspec/changes/confirm-single-event-by-aux-hits`，实跑通过）
- **位置**：`openspec/changes/confirm-single-event-by-aux-hits/tasks.md:4`（1.2 验证）、`:33`（5.6 验证）
- **问题**：(a) 1.2 写 `grep -n "aux_hits >= 2" archive.go` 应「命中 Go 与 SQL 两处」，但 Go 侧写的是 `link.AuxHits >= 2`，该命令只命中 SQL 一行（`:205`）；(b) 5.6 写 `doc-impact.sh verify --change <name>`，脚本实际用法是 `verify <change-dir>`，原命令直接打印 usage 并 FAIL。两条按正确方式执行都是通过的，问题只在命令本身——留着会让「验证」栏与实际做的事对不上。
- **证据**：`grep -n "aux_hits >= 2" backend-go/internal/tagmanagement/service/board/archive.go` → 仅 `205:`；`bash scripts/harness/doc-impact.sh verify --change confirm-single-event-by-aux-hits` → `用法: doc-impact.sh verify <change-dir> [--base <ref>]` / `FAIL: change 目录无效`；`bash scripts/harness/doc-impact.sh verify openspec/changes/confirm-single-event-by-aux-hits` → `通过（声明: flow, api 文件:3 个）`。
- **建议**：1.2 改为 `grep -n "AuxHits >= 2\|aux_hits >= 2"`；5.6 改为 `doc-impact.sh verify openspec/changes/confirm-single-event-by-aux-hits`。

### R-5 2026-12-02【Low】子线程报告「两个 PG 用例会 FAIL」——本机未复现，且用例对实现敏感
- **状态**：误报丢弃
- **位置**：`backend-go/internal/topicgraph/service/collect_board_tags_test.go:176`（`TestCollectBoardTags_EventAuxHitsTwoConfirms`）、`:210`（`TestConfirmedPairsSubquery_MatchesDeriveConfirmed`）
- **问题**：复核实现方式：两用例都走 `testutil.SetupTestDB(t)`（testcontainers `pgvector/pgvector:pg18-trixie`，跑真实迁移），`aux_hits` 经 `tagmodels.TopicTagBoardLabel{AuxHits:}` 写入迁移 `20261201_0001` 建的 `aux_hits integer NOT NULL DEFAULT 0` 列，不是只测纯函数。本机实跑均 PASS；敏感性用 `go test -overlay`（不改仓库文件）做了四种变异，全部被抓住。
- **证据**：`go test ./internal/topicgraph/service -run 'TestCollectBoardTags_EventAuxHitsTwoConfirms|TestConfirmedPairsSubquery_MatchesDeriveConfirmed' -count=1 -v` → `--- PASS`（8.93s / 0.15s，日志可见 `Creating container for image pgvector/pgvector:pg18-trixie`）；变异结果：只改 Go（`AuxHits >= 99`）→ `TestDeriveConfirmed` FAIL + 等价用例 FAIL；只改 SQL（`tbl.aux_hits >= 99`）→ `EventAuxHitsTwoConfirms` FAIL（`"[]" should have 1 item(s)`）+ 等价用例 7 条 `SQL ... must agree with Go`；两边同改 → 三用例全 FAIL；SQL 去掉 `tt.category = 'event'` → 等价用例在 `keyword max_sim aux2` / `keyword weighted aux2` / `person max_sim aux2` 上 FAIL。子线程的 FAIL 很可能是其沙箱无 Docker 或 `-short` 跳过后误读，未提供输出，无法进一步归因。
- **建议**：无需处置；记录在案供主线程核对子线程报告。

---

## 实测记录（供复核，非发现）

- **Go / SQL 逐条件等价**：`archive.go:152-175` vs `:190-210`。event 限定（Go `Category == "event"` / SQL `tt.category = 'event'`）、`max_sim`/`weighted` 限定、`aux_hits >= 2`（列为 `NOT NULL DEFAULT 0`，无 NULL 分歧）、`direction_mismatch` 两种取值（`includeDirectionMismatch=false` 加 `AND NOT COALESCE(...)`，`true` 去掉；handler `tagQuery` 同步切换）、`tt.status='active'` 在 JOIN、版块作用域（`ConfirmedBoardPairsSubquery` 无过滤、按 `semantic_board_id` 分组）、person 只计 ③——全部对齐。SQL 优先级：AND 高于 OR，`event>0 AND keyword>0` 仍是一个合取项，新分支是括号内第 4 个独立 OR 项且条件全在 `CASE WHEN` 内，不会并进 AND。
- **spec 与代码**：delta 10 个场景逐条对代码核对无反向；旧场景「单 keyword（max_sim 或 direct_hit）→ tentative」改为 `∈ {max_sim, weighted}` 无论 aux_hits（direct_hit 归 ②，正确）；「单 event weighted 无论 aux_hits → tentative」收窄为 aux_hits=1；「单 event 辅助词命中 2 个」限定 max_sim；新增 weighted aux≥2；「重打标后自然转正」补 aux 升至 ≥2 路径。`openspec validate` 通过（仅既有「Requirement 文本过长」警告）。
- **回归面**：消费方全部经共享派生——handler 列表 / `tentative_count` / `ApplyWeakEvidenceFilter`、orchestrator `:501`（LLM 上下文）/ `:633`（`collectBoardTags`）、backfill `:165`（缺口判定，`ConfirmedBoardPairsSubquery(false)`）；前端只读 `tentative` 标记，无客户端派生。无第二份 SQL 判据（`grep "COUNT(DISTINCT CASE WHEN tt.category"` 仅 `archive.go`）。`go test` 四包 ok（89.8s / 89.7s / 65.0s / 193.6s）。
- **真库只读复算**（新旧 SQL 各建临时表对比）：可见对 5095，confirmed 2500→2741（+241），tentative 2595→2354，**0 对回退**；241 对翻正全部且仅是「单个可见挂载、event、max_sim/weighted、aux_hits ≥ 2」形态。12-01 中东（1974）：confirmed 17→20、tentative 11→8，翻正的正是 189419 / 189799 / 190172 三条伊朗稿（design 数字一致）。反重力稿在 6 个版块全部仍 tentative（1974 `weighted 0.657 / aux 1`、1980 与 3030 `max_sim / aux 1`、2197 `weighted 0.733 / aux 1`）。单 event 挂载且 aux_hits≥2 的标签辅助词数最小值 = 4（design「全部 ≥4」前提成立）。
- **文档口径**：flow 条件表 ④、红线 40（「四者任一」+「条件 4 只认 event」）、daily-report 73（引用 ④）、api `filtered_tags[].aux_hits`（「keyword 不单独；event ≥2 参与 ④」）互相一致；三份文档无「一律不作确认依据」残留（api 行命中的是改后 keyword 专属句）。design 边界段已写清报告变长（+20~30 对/天，单版块 +2~8 篇）、「已确认 + 弱证据」并存是 D6 并集既有语义、历史日报不回溯、Go/SQL 漂移、辅助词数量假设。

## 目标对账

- G1：到了（12-01 中东归档 tentative 11→8，伊朗三条回到正常列表；16:41 重生成的报告 1686 正文含 189419 / 189799 / 190172）
- G2：到了（同一份重生成报告 1686 中反重力文章 189979 命中 0 处；归档侧它在所有版块仍为 tentative）
