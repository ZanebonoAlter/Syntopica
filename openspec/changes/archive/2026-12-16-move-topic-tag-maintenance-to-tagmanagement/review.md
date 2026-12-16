# review.md — move-topic-tag-maintenance-to-tagmanagement（code-review）

日期：2026-12-16 · 档位：code-review · 范围：代码实现是否兑现 `specs/topic-tag-maintenance/spec.md`（2 Requirement / 6 Scenario）与 design D1～D4
结论：**阻断 0 / 应修 2 / 建议 3**。SQL、键名、Summary、注册、失败语义五项「零变化」全部实测兑现；问题集中在「契约场景没有被提交的测试钉住」和「文档把不存在的东西写成了守卫」。

## 实测记录（本审自跑，未改仓库任何文件）

| 命令 | 结果 |
| --- | --- |
| `uptime` → load1 2.84 等 → 1.50 后跑 `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/admin/scheduler/ ./internal/tagmanagement/...` | 16 包全 `ok`（`service`/`watched` 无测试文件） |
| `gofmt -l` 5 个改动 Go 文件 / `go vet` admin/scheduler + tagmanagement + tagmanagement/repository | 空 / 0 |
| SQL 字面对照脚本（`git show HEAD:…job_topic_tag_maintenance.go` vs `repository/tag_maintenance.go`，提取反引号块逐字节比） | 3 块 `raw_identical=True`；Where 串 + `"auxiliary","active",cutoff` 绑定 + `cutoff := time.Now().AddDate(0, 0, -1)` + `Delete(&models.SemanticLabel{})` 均一致 |
| 键名/文案对照脚本（旧 job vs 新 job + 门面） | data 键及顺序、step 名（`ref_count`/`feed_count`/`orphan_aux`）、Summary 串、两条日志串、`database unavailable` 串全部 IDENTICAL |
| `go test -overlay`（临时测试挂 `mktemp -d /tmp/syntopica-review-movetag.XXXXXX`，跑完已 `rm -rf`，`ls` 对账 0 残留；`git status` 仓库无新增文件） | 8 条全 PASS，见下 |

overlay 8 条（包内可见、仓库外落盘）：
`tagmanagement`：① `Repo==nil` 与 `Repo.DB()==nil` → 返回 `database unavailable` + 零值 Stats；② sqlite 只建 `semantic_labels`+`board_composition`（缺另两张表）→ 真 SQL 失败：`RefCountErr`/`FeedCountErr` 有值、`OrphanAuxErr==nil`、`OrphanAuxDeleted==1`、门面 err==nil；③ 预取消 ctx → 三段 Err 均 `ErrorIs(context.Canceled)`、0 行被删、行仍在。
`admin/scheduler`：④ 缝返回三段全错 → job err==nil、三个 `<step>_error` 键齐、Summary=`tag maintenance (feed_count_updated=0, orphan_aux_deleted=0)`；⑤ 缝返回 3/1/7 → Data 五个键值逐一相等、值类型仍 `int64`/`string`、无 `_error` 键；⑥ 缝返回 error → `(nil, 同一 err)`；⑦ 真门面端到端复刻**旧版 sqlite 用例的原断言**（`ref_count_error`/`feed_count_error` 非空、无 `orphan_aux_error`、`orphan_aux_deleted==1`）PASS；⑧ 真门面 + 预取消 ctx → job nil error、三个 `_error` 值均含 `context canceled`。
（overlay 里我另写的一条「sqlite 正常路径」FAIL 是我自己的错：sqlite 不支持 PG 的 `UPDATE … FROM`，与实现无关，已删；PG 正常路径按红线未跑，采信 verify.md §4 的 4 PASS。）

---

## 应修

### R-1 2026-12-16【Medium】「单步失败继续」契约搬了家，但新家零测试，提交的测试也没钉住 spec 场景
- **状态**：已修复
- **位置**：`backend-go/internal/tagmanagement/maintenance.go:28-40`（无任何测试直接调用）；`backend-go/internal/admin/scheduler/job_topic_tag_maintenance_test.go:14-35`
- **问题**：违反 spec `topic-tag-maintenance`「单步失败继续」（spec.md:15-17：WHEN **第二步** `feed_count` 出错 → THEN job nil error、Data 含 `feed_count_error`、第一/三步照常执行**并各有计数**）。三点：① 「失败继续」的逻辑现在住在 `RunTopicTagMaintenance`（L35-37 三次赋值），该函数及其 DB-nil 分支（tasks 1.2「nil 时返回 error」）没有任何提交的测试；② admin 测试把缝换成 mock，打的是**第一步** `ref_count`（L20），不是 spec 写的第二步；③ 三个计数键只 `require.Contains`（L30-32）——键是无条件写入的，断言恒真，把 `FeedCountUpdated` 映射到 `ref_count_updated` 这种调换测不出来。搬家前的同名用例是用 sqlite 真 SQL 失败做的端到端回归，覆盖面实际倒退。
- **证据**：`grep -rnE 'RunTopicTagMaintenance|TagMaintenanceStats|ReconcileTopicTagFeedCounts' --include='*_test.go'` 只命中 admin 测试的 mock（L15-16）。本审 overlay ②③⑤⑦ 证明行为本身正确、且用 sqlite 补一条门面级用例约 25 行即可通过（依赖 `glebarez/sqlite` 已是 `tagmanagement/repository` 测试在用的，如 `tag_job_queue_test.go`）。
- **建议**：(a) 在 `tagmanagement` 加一条 sqlite 门面用例：只建 `semantic_labels`+`board_composition`、插一行孤儿，`repository.InitRepository(db)` + `t.Cleanup` 还原，断言 err==nil、`RefCountErr`/`FeedCountErr` 非空、`OrphanAuxErr`==nil、`OrphanAuxDeleted==1`；再加一条 `Repo=nil` → `ErrorContains("database unavailable")`。(b) admin 测试改成打 `FeedCountErr`（对齐 spec 场景），三个计数键改 `require.EqualValues` 比 3/1/0。

### R-2 2026-12-16【Medium】coupling-map 把「admin 侧零 SQL」写成守卫测试，仓库里并不存在这个自动守卫
- **状态**：已修复
- **位置**：`docs/reference/architecture/coupling-map.md:87`（守卫测试行）；对照 `backend-go/internal/archtest/handler_db_test.go:62`、`backend-go/.golangci.yml:49-52`
- **问题**：违反 spec「admin 侧零 SQL」的可验证性意图 + 活文档准确性。耦合地图 §4「守卫测试」写的是「spec…零命中 + depguard `admin-boundary`」，但：`archtest` 只扫 `<域>/handler/*.go`（`parts[1] != "handler"` 直接跳过，`admin/scheduler` 不在范围）；depguard 只拦 import 路径，拦不住 `db.Exec("UPDATE semantic_labels …")`。也就是说将来有人把这三段 SQL 加回 admin，**没有任何测试会红**，而文档告诉读者有守卫。当前只有 verify.md §1 的一次人工 grep。
- **证据**：`grep -rnE 'UPDATE semantic_labels|UPDATE topic_tags|\.Delete\(&models\.SemanticLabel' --include='*.go' internal/admin | grep -v _test.go` → 0 命中（现状合规，实测）；`ls backend-go/internal/archtest/` 只有 `handler_db_test.go`。
- **建议**：二选一。优选补守卫：在 `internal/archtest` 加一条走 `internal/admin`（排除 `_test.go`）匹配上述三个模式的用例，与 `TestHandlersDoNotAccessDatabaseDirectly` 同款基线写法；否则把 L87 改成「人工 grep 验证（见 change verify.md §1）+ depguard」，别叫守卫测试。

## 建议

### R-3 2026-12-16【Low】`ReconcileTopicTagFeedCounts` 导出包装 + 未导出实现 = 同包同签名两个名字
- **状态**：已修复
- **位置**：`backend-go/internal/tagmanagement/repository/tag_maintenance.go:32-38`
- **问题**：tasks 1.1 要求「`reconcileTopicTagFeedCounts`（保持未导出）」，同时门面在 root 包（`maintenance.go:36`）必须跨包调用——两条约束在 Go 里本来就不能同时成立，包装是它的必然产物，不算错；但结果是同一包里两个名字指向同一函数，注释「same package tests call the implementation」也不是保留未导出的理由（测试调导出名一样方便）。三个 repository 函数本应是同一层的 API，现在一个不对称。
- **证据**：`grep -rnE '\bReconcileTopicTagFeedCounts\('` 非测试调用方只有门面一处（`maintenance.go:36`）；`reconcileTopicTagFeedCounts` 调用方只有包装一处 + 测试三处。
- **建议**：直接把实现导出为 `ReconcileTopicTagFeedCounts`，删掉未导出名与包装，测试改调导出名；同步改 tasks 1.1 / design D1 的「保持未导出」措辞和 `flow/scheduler.md:116` 的函数名。

### R-4 2026-12-16【Low】新增 `DeleteOrphanAuxLabels` 用例只把 cutoff 夹在 (0h, 48h]，钉不住「一天」
- **状态**：已修复
- **位置**：`backend-go/internal/tagmanagement/repository/tag_maintenance_test.go:141`（`old` = 48h 前）、`:145`（`recent` = 现在）
- **问题**：违反 spec「SQL 原样搬家」里 cutoff 一天的回归意图（不是当前实现错）。把 `AddDate(0,0,-1)` 改成 `-2` 天，这条用例照样过。`board_composition` 排除验证是到位的：`composed` 与 `orphan` 只差一条 `board_composition`，末尾剩余 slug 列表（L160-166）精确钉住只删了 `del-orphan-aux`。
- **证据**：L141/L145 两个时间点；L157 `EqualValues(1, deleted)`。
- **建议**：再加两行——23h 前（应删，`deleted` 变 2）与 25h 前（不应删），把边界夹到 1 小时内。

### R-5 2026-12-16【Low】制品与文档四处措辞与实现对不上
- **状态**：已修复
- **位置**：`openspec/changes/move-topic-tag-maintenance-to-tagmanagement/design.md:16`（D1 `Stats.Errors[step]`）、`:40`（Risks）；`docs/reference/flow/scheduler.md:116`；`docs/reference/architecture/coupling-map.md:89`、`:97`
- **问题**：① D1 写 map `Stats.Errors[step]`，D2 写具名结构体，实现按 D2——D1 没同步；② D1 Risks 说先例 `RunBoardHealthCheckupWrapped`「同样依赖 InitRepository」，实际它收 `db` 参数（`wire.go:245`），不依赖 `repository.Repo`；仓库里真正读包级 repo 的先例是 `service/merge/tag_merge_suggest.go:111`；③ `flow/scheduler.md:116` 列的三个函数名漏了门面实际调用的 `ReconcileTopicTagFeedCounts`（采纳 R-3 后自然消失）；④ `coupling-map.md:89` 说 `last_execution_result` 的键「设置页调度器列表消费」——前端对这三个键零读取（`front/app` grep 0 命中；`schedulerMeta.ts:50/75/99` 只映射显示名/图标/色，`formatLastRunSummary` 无 `topic_tag_maintenance` 分支走 default；后端 `scheduler_handler.go:525-528` 只是把原始 JSON 透传成 `last_run_summary`）；⑤ `coupling-map.md:97` 模板注释「后续耦合点按 §4、§5…」——§4 已被占，应从 §5 起。
- **证据**：各 file:line 如上；前端 grep：`grep -rnE 'ref_count_updated|feed_count_updated|orphan_aux_deleted' front/app` → 0。
- **建议**：D1 改成具名结构体；Risks 换成 `tag_merge_suggest.go:111` 这个真先例；L89 改成「经 `last_run_summary` 原样透传，前端目前不解析这三个键」；L97 改 §5。

---

## 逐条依据（brief 9 项，无发现部分）

1. **SQL 一字不差 + WithContext 挪位**：三段反引号块字节一致；Where 串、三个绑定参数、cutoff 表达式、`Delete(&models.SemanticLabel{})` 一致。旧版 L21 在顶部绑一次 ctx 再给 3×`Exec` + `Where().Delete` 用；新版每次调用 `db.WithContext(ctx)`（`tag_maintenance.go:19/39/53/67`）。GORM 的 `WithContext` 是 `Session{Context}`，链式调用各自拿带 Context 的新 Statement，两种写法等价；**实测**：预取消 ctx 下三段都返回 `context.Canceled`、清理段没有真的删行（overlay ③⑧）。
2. **data 键 / step 名 / Summary 零变化**：脚本比对 IDENTICAL（键及顺序、step 名、Summary 串、`TopicTagMaintenance: %s failed: %v`、cleaned up 日志串、`database unavailable` 串）。Summary 两个实参旧 `updated, result.RowsAffected` ↔ 新 `stats.FeedCountUpdated, stats.OrphanAuxDeleted`（`job_topic_tag_maintenance.go:52`）。失败时 `RowsAffected` 旧新都是 0。前端不读这三个键（见 R-5④）；`platform/scheduler/persistence.go:109-153` 把 `Data` 原样 JSON 入 `last_execution_result`，`last_error` 取自返回的 error（仍是 nil）。
3. **单步失败继续 / DB nil**：job 只在缝返回 error 时返回 error（L23-26），不对错误个数分支——三步全败仍 nil（overlay ④）。DB nil：旧 L18-20 `admin/repository.Repo==nil||DB()==nil` → `nil, fmt.Errorf(...)`；新 `maintenance.go:30-32` 同一串 → job L23-26 `return nil, err`，形状一致（nil 结果 + error → 调度器记 `last_error` 标 failed）。
4. **门面取 DB**：读的是 `tagmanagement/repository` 包级 `Repo`（`repository/repository.go:9`），由 `tagging.InitRepository`（`wire.go:77-80`）赋值。`cmd/server/main.go:204` `taggingdomain.InitRepository(database.DB)` 在 `stage("domain")`（L200），早于 `stage("runtime")`（L273 → `StartRuntime`，注册在 `runtime.go:256`）。两个 repo 存的是同一个 `database.DB` 指针、`DB()` 原样返回（`tagmanagement/repository/repository.go:20-25`、`admin/repository/repository.go:28-33`）→ 同库同池。`cmd/admin` 二进制不注册调度 job（grep 0）；没有别的测试会真跑这个 job。admin 侧不需要额外初始化。
5. **导出包装**：见 R-3。
6. **缝的测试**：`t.Cleanup` 还原在 L23 ✓；L26 `require.NoError(t, err)` 是真断言 ✓。值断言与场景对齐的缺口见 R-1。
7. **PG 用例搬家**：三个用例断言逐条一致——`RefCounts`：`{3,0}` + `[]int{1,1,0,0,0,7}`；`FeedCounts`：3 / `[]int{2,1,0}` / Zero+时间戳不变 / 1 / `[]int{2,0,0}`；`FeedCountsFailure`：`Error`。唯一改动是调用目标 + `t.Context()`；旧 `NotContains(Data,"ref_count_error")` ⇔ 新 `NoError(err)`。新增 `DeleteOrphanAuxLabels` 用例 7 行、`deleted==1`、剩余列表精确——`board_composition` 排除验证到位；cutoff 精度见 R-4。PG 用例按红线未重跑，采信 verify.md §4。
8. **文档**：`flow/scheduler.md` 只 +1 行（L116，代码入口节），位置 + 「admin 只编排」与 tasks 4.1 一致，约束节未动 ✓；`coupling-map.md` §4 源/目标/传导链与代码一致 ✓；措辞问题见 R-2、R-5。
9. **A1 depguard**：admin job 只 import root `tagging "syntopica-backend/internal/tagmanagement"`（L10），`gorm`/`models` import 已消失；admin 非测试代码对 `tagmanagement/{repository,service,handler,models}` 零 import（grep 0）；`.golangci.yml` `admin-boundary` 只拦深路径，root 合法。tasks 1.3 验收 grep（`Exec\(|\.Where\(|UPDATE`）= 0。

## 移交

- 无（本次未涉及 UI 制品）。

## 目标对账

- G1：到了 — admin 非测试代码对 `semantic_labels`/`topic_tags` 的写 SQL 与 `Delete(&models.SemanticLabel` 实测 0 命中；三段 SQL 原文在 `tagmanagement/repository/tag_maintenance.go:19-28/39-47/53-59`，Where 在 `:67-70`；admin 只经 root 门面调用（depguard 合法）。遗留是 R-2（这条不变量目前没有自动守卫）。
- G2：到了 — 代码与测试层五项全兑现：job 名 `topic_tag_maintenance` / `Interval: 3600 * time.Second` / 注册位置 `runtime.go:256` / 别名 `admin/wire.go` 均零改动（`git diff` 核过）；SQL 字节一致；同一个 `database.DB`；「单步失败继续」实测（overlay ②④⑦）。**未闭环的是 G2 自己写的复核动作**：部署后等一次自然周期读 `last_execution_result` 的三个计数与耗时（verify.md §5 自述待用户许可），归档前须由主线程补记。
