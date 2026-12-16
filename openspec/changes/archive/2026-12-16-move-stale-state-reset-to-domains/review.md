# move-stale-state-reset-to-domains 代码审查（B2）

审查范围：commit `c4d37d2a`（HEAD，相对父 `e4c44d9a`）的 13 个文件——`backend-go/internal/app/runtime.go`、`platform/scheduler/{stale_reset.go,stale_reset_test.go}`、`reader/stale_reset.go`、`reader/repository/{stale_reset.go,stale_reset_test.go}`、`tagmanagement/stale_reset.go`、`tagmanagement/repository/{stale_reset.go,stale_reset_test.go}`、`archtest/app_no_sql_test.go`、`docs/reference/database/DATA_LIFECYCLE.md`、`docs/reference/flow/scheduler.md`、本 change `tasks.md`。对照：`specs/startup-stale-state-reset/spec.md` 6 个 Scenario、design D1～D4、intent G1/G2/N1～N4、scheduler / reading / content-enrichment / semantic-board 四域红线。13 个文件工作区无未提交改动，commit 内容即工作区。

## 结论：阻断 0 / 应修 2 / 建议 2

实现兑现了 spec 六个 Scenario 与 G1/G2：7 段 SQL 机械对照逐字一致，7 条日志文案、`RowsAffected>0` 才打、调用顺序、`StartRuntime()` 第一行且在 `HealSequenceDrift` 之前、translation 出错只 Warn 不阻断——全部实测零变化；app 目录零写 SQL、零 `models` 引用。两条应修都在「守卫与制品」层，不在运行时行为：R-1 archtest 守卫逐行匹配且要求方法名前有 `.`，漏掉一半常见 GORM 写库形态（本仓库旧代码的尾点换行排版本身就绕过它）；R-2 实现为保顺序改调 5 个单步门面（判断正确），但 design D1 / proposal / tasks 1.2 仍写聚合门面 `reader.ResetStaleState`，该聚合门面零调用方、零测试、注释仍自称启动入口，属契约漂移 + 死代码。归档前修掉这两条即可。

**修复状态（同日）**：R-1～R-4 已全部修复——守卫改方法名集合 + 合成字符串自检（改前 `runtime.go` 命中从 7 行升到 14 行，当前 app 目录仍 0 命中）、聚合门面删除且 design/proposal/tasks 回写、reader 门面 nil-Repo 改为报错、app 层探针转正为 `internal/app/reset_stale_states_test.go`。各条「修复」行有改法与验证命令。

## 实测记录

| # | 项 | 命令 / 做法 | 结果 |
| --- | --- | --- | --- |
| 1 | 7 段 SQL 一字不差 | `python3 cmp_sql.py`：从 `git show c4d37d2a^:…/runtime.go` 与三个域文件各抽 `Where` + `Updates` 块，只归一化接收者前缀（`database.DB.` / `database.DB.WithContext(ctx).` / `db.WithContext(ctx).`）、`psched.` 别名、`interface{}`↔`any`、空白后比对 | 7/7 SAME（scheduler_tasks / feeds / articles / firecrawl_jobs / tag_jobs / detection_jobs / translation_jobs）；枚举 `TranslationJobStatusLeased/Pending` = `"leased"/"pending"`（`models/job_queue.go:60-61`） |
| 2 | 8 条日志文案与顺序 | 旧文件前 8 条 `Infof/Warnf` vs 新 `resetStaleStates()` 内 8 条 `diff`；`grep -oE '(psched\|content\|tagging)\.Reset[A-Za-z]+\('` 看调用顺序 | 逐字相同；顺序 scheduler_tasks → feeds → articles → firecrawl_jobs → tag_jobs → detection_jobs → translation_jobs；调用点 `runtime.go:85`，`HealSequenceDrift` 在 `:93` |
| 3 | app 零 SQL / 零 models | `grep -rn 'models\.' internal/app/*.go`（去 `_test`）；`TestAppDoesNotWriteSQLDirectly` | 0 / PASS |
| 4 | 受影响包短测 | `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/app/ ./internal/platform/scheduler/ ./internal/reader/... ./internal/tagmanagement/... ./internal/archtest/` | 23 包全 ok（`internal/reader`、`tagmanagement/service`、`watched` 无测试文件） |
| 5 | PG 隔离库逐表用例 | `GOMAXPROCS=2 go test -count=1 -p 2 -run StaleReset ./internal/reader/repository/ ./internal/tagmanagement/repository/` | 6 PASS（Feeds / ArticlesFirecrawl / FirecrawlJobs / DetectionJobs / TranslationJobs / TagJobs）；`docker ps -aq \| wc -l` 跑前跑后均 1 |
| 6 | app 层端到端探针（仓库外，`go test -overlay` 注入，未落仓库文件） | PG 隔离库 + `logging.SetWriters` 捕获；7 表各插一行残留 + 非目标行，调真实 `resetStaleStates()` | 2 PASS：7 行 INFO 顺序与文案逐字、count 全为 1、7 表终态与租约列 NULL、非目标行不动、二调静默；translation 表改名后 `WARN: Reset translation job leases: ERROR: relation "translation_jobs" does not exist (SQLSTATE 42P01)` 且不 panic（代码见附录 A） |
| 7 | 守卫盲区探针 | 运行时从 `app_no_sql_test.go` 读出真实 `appNoSQLPattern`，按守卫同样的逐行 `MatchString` 喂 24 条样本（`go build` 到 `/tmp` 后跑） | 应拦 19 条漏 15（见 R-1）；误报 4（`os.Create(`、`cache.Delete(`、`.Raw(` 读、`.Model().Find` 读，fail-closed 方向）；改前 `runtime.go` 只命中 7 行（全是 `.Model(`，7 行 `Updates(` 全漏） |
| 8 | vet / lint | `go vet` 与 `golangci-lint run` 各限 7 个受影响包 | exit 0 / 0 issues |
| 9 | 负载与容器对账 | 每次跑前 `awk '$1>=2.5{exit 2}' /proc/loadavg`，不满足等 30s 重查；无全量 `go test ./...` | PG 容器启动峰值 9.74，各命令均在 <2.5 起跑；收尾 `docker ps -aq \| wc -l` = 1，临时目录 `/tmp/syntopica-review-b2.*` 已删 |

## 问题表

| 编号 | 级别 | 标题 | 位置 |
| --- | --- | --- | --- |
| R-1 | Medium | archtest 守卫漏一半常见写库形态，尾点换行排版整体绕过 | `backend-go/internal/archtest/app_no_sql_test.go:15,47` |
| R-2 | Medium | 实现偏离 design D1 未回写；聚合门面 `reader.ResetStaleState` 零调用零测试且注释自称启动入口 | `backend-go/internal/reader/stale_reset.go:13-19,76-87`；`design.md:33`；`proposal.md:15`；`tasks.md:4` |
| R-3 | Low | reader 根门面 nil-Repo 静默返回 `0, nil`，与同 commit 的 tagging、scheduler 门面语义不一致 | `backend-go/internal/reader/stale_reset.go:22-26,33,43,52,61,71` |
| R-4 | Low | 「顺序 / 日志文案与触发条件 / 翻译失败不阻断」三个 Scenario 仓库内零自动化，只靠读码 | `backend-go/internal/app/runtime.go:43-82` |

### R-1 2026-12-16【Medium】archtest 守卫漏一半常见写库形态，尾点换行排版整体绕过
- **状态**：已修复
- **修复**：`app_no_sql_test.go` 改成方法名集合（`appNoSQLMethods`：`Model` / `Save` / `Create(InBatches)` / `FirstOr(Create|Init)` / `Update(s|Column|Columns)` / `Delete` / `Exec(Context)` / `Raw(Context)` / `AutoMigrate`），去掉前导 `.` 要求，链式换行排版不再漏；逐行匹配保行号，整文件空白归一兜底方法名与括号被换行拆开的形态（`appNoSQLHits`）；新增 `TestAppNoSQLGuardCatchesChainOnNextLine` 用合成字符串钉住「跨行链式必须命中 `Model(` + `Updates(`」+ 10 种单行写形态 + 4 条合法装配代码不误伤。验证：新模式对改前 `runtime.go` 命中 14 行（7 `Model(` + 7 `Updates(`，旧模式 7 行），当前 `internal/app` 仍 0 命中（`TestAppDoesNotWriteSQLDirectly` PASS）。
- **位置**：`backend-go/internal/archtest/app_no_sql_test.go:15`（`appNoSQLPattern`）、`:47`（逐行 `re.MatchString(line)`）
- **问题**：守卫是 spec「app 侧零 SQL」场景的唯一自动化，但正则要求方法名前紧跟 `.` 且逐行匹配。(1) 漏写方法：`Save(`、`UpdateColumn(`、`UpdateColumns(`、`CreateInBatches(`、`FirstOrCreate(`、`ExecContext(`、`Association().Append/Replace`、`AutoMigrate(` 全不命中。(2) 排版盲区：链式调用把 `.` 留在上一行尾（`database.DB.` 换行 `Model(&x).` 换行 `Where(...).` 换行 `Updates(...)`，gofmt 合法，本仓库旧 `resetStaleStates` 就是这种排版），`Model(` / `Updates(` 行首无点，整条语句零命中。改前 `runtime.go` 7 条 UPDATE 共 14 行写语句只命中 7 行、`Updates(` 七行全漏，靠 `.Model(` 恰好与接收者同行才红。现状是绊线不是门：守卫绿不等于 app 零写 SQL。
- **证据**：探针对真实 pattern 逐行匹配——`database.DB.Save(&feed)`、`db.Table("feeds").Where(...).UpdateColumn(...)`、`...UpdateColumns(map...)`、`db.CreateInBatches(&jobs, 100)`、`db.FirstOrCreate(&job, ...)`、`db.ExecContext(ctx, "UPDATE feeds ...")`、`db.ConnPool.ExecContext(...)`、`db.AutoMigrate(...)`、`tx.Association("jobs").Append/Replace(...)`、尾点链四行，均 `got=false`；仅 `…Model(&…).UpdateColumn(…)`（靠 `.Model(`）、`Unscoped().Delete(`、`Model+Updates`、与接收者同行的 `.Model(` 四条 `got=true`。误报 4 条（`os.Create(`、`cache.Delete(`、`.Raw(` 读、`.Model().Find` 读）。同一 pattern 扫改前 `runtime.go`：`pre-commit runtime.go line hits: 7`。
- **建议**：最小改法——去掉强制前导点、按写方法集合匹配：`(^|[^A-Za-z0-9_])(Model|Updates?|UpdateColumns?|Save|Delete|Create|CreateInBatches|FirstOrCreate|FirstOrInit|Exec|ExecContext|Raw|RawContext)\(`，基线仍空；改完对改前 `runtime.go` 复跑应命中 14 行。彻底改法——`go/parser` 解析非测试文件，遍历 `*ast.CallExpr`，`SelectorExpr.Sel.Name` 落在写方法集合即命中（对排版免疫，约 40 行；`archtest/` 三个守卫目前全是正则，可一并换）。顺手补一条：`internal/app` 非测试文件禁 import `internal/models`（spec 原文「或 `models` 状态重置引用」），当前零引用、基线空。

### R-2 2026-12-16【Medium】实现偏离 design D1 未回写；聚合门面零调用零测试且注释自称启动入口
- **状态**：已修复
- **修复**：删 `StaleResetStats` 与 `ResetStaleState`（app 只用 5 个单步门面，聚合门面零调用方）；`design.md` D1 改成「app 按原顺序调 5 个单步门面，`tagging.ResetStaleTagJobs` 插在 firecrawl 与 detection 之间」并说明为何不提供聚合门面，D3 同步守卫与 app 用例；`proposal.md` 的 `reader` 条目改成 5 个单步门面（类型名 `ReaderStaleResetStats` 随之消失）；`tasks.md` 1.2 同步。验证：`grep -rn 'ResetStaleState\b\|StaleResetStats' backend-go` 零命中。
- **位置**：`backend-go/internal/reader/stale_reset.go:13-19`（`StaleResetStats`）、`:76-87`（`ResetStaleState`）；`design.md:33`（D1）；`proposal.md:15`；`tasks.md:4`（1.2）
- **问题**：design D1 / proposal / tasks 1.2 都写「app 调 `reader.ResetStaleState(ctx)` 聚合门面」，实现是 app 调 5 个单步门面（`runtime.go:51-76`），聚合门面保留但无人用。**偏离本身正确**：D2 要求顺序 `firecrawl_jobs → tag_jobs → detection_jobs → translation_jobs`，tag_jobs 归 tagmanagement，聚合门面一旦调用就无法把 tag_jobs 插在中间——D1 与 D2 原本打架，实现按 G2 取 D2，判断对。问题在三处没回写：(a) 制品与代码不一致（proposal:15 类型名还写成 `ReaderStaleResetStats`，代码是 `StaleResetStats`）；(b) `ResetStaleState` / `StaleResetStats` 导出但零调用方、零测试（`internal/reader` 无测试文件，5 个单步根门面同样零测试）；(c) `StaleResetStats.TranslationErr` 注释「the only step whose error the startup caller logs」描述的启动调用方已不存在。后来者往 `ResetStaleState` 加新表会以为启动会跑——实际不跑，正是「写了但没生效」的坑。
- **证据**：`grep -rn "ResetStaleState\b\|StaleResetStats" --include=*.go backend-go | grep -v reader/stale_reset.go` 零命中；`go test -short ./internal/reader/` → `[no test files]`；`design.md:33` 原文「`func ResetStaleState(ctx context.Context) StaleResetStats`——从 `repository.Repo.DB()` 取 DB（nil 时返回零值，不 panic…）」。
- **建议**：二选一并回写。(a) 删 `ResetStaleState` / `StaleResetStats`（YAGNI，启动路径只剩 7 个单步门面）；(b) 保留为域内「一次清全部 reader 残留状态」API，补一个 PG 用例经 `reader.InitRepository(db)` 走一遍断言 5 个计数，并改注释为「域内聚合，启动路径不用它（顺序里要插 tag_jobs）」。无论哪种：design D1 改成「app 调 5 个单步门面」、tasks 1.2 补「5 个单步根门面」、proposal:15 类型名对齐。

### R-3 2026-12-16【Low】reader 根门面 nil-Repo 静默返回 `0, nil`，与同 commit 的另两个门面语义不一致
- **状态**：已修复
- **修复**：`staleResetDB()` 改成返回 `(*gorm.DB, error)`，`repository.Repo == nil || Repo.DB() == nil` 时返回 `stale reset: database unavailable`（口径同 tagging 门面），5 个门面原样上抛。app 侧零行为变化：其余 6 步本就不看 err，translation 步错误照旧走 `Warnf("Reset translation job leases: %v")`。
- **位置**：`backend-go/internal/reader/stale_reset.go:22-26`（`staleResetDB`）、`:33,43,52,61,71`（`return 0, nil`）；对照 `tagmanagement/stale_reset.go:14`、`platform/scheduler/stale_reset.go:12`
- **问题**：`repository.Repo == nil` 时 5 个 reader 门面返回 `(0, nil)`，不打日志不报错；同一 commit 里 tagging 门面返回 `database unavailable` 错误、scheduler 门面直接用 `database.DB`（nil 会 panic）。改前 7 段都用 `database.DB`，Repo 没初始化照样重置。当前 `main.go:202-205` 在 `StartRuntime` 前已 `InitRepository`，分支不可达（读码结论，未实测 nil 分支）；但若将来第二个二进制漏调 `reader.InitRepository`，5 张表静默不重置、零信号，translation 那一步的 Warn（spec「返回错误 → Warn」）也被吞。
- **证据**：`reader/stale_reset.go:33,43,52,61,71` 五处 `return 0, nil`；`tagging/stale_reset.go:14` `return 0, fmt.Errorf("stale tag job reset: database unavailable")`。
- **建议**：对齐 tagging：`return 0, fmt.Errorf("stale reset: database unavailable")`。translation 的 Warn 照常打，其余 6 步 app 本就不看 err，零行为变化。

### R-4 2026-12-16【Low】三个 Scenario 仓库内零自动化，只靠读码
- **状态**：已修复
- **修复**：附录 A 两个探针转正为 `backend-go/internal/app/reset_stale_states_test.go`：`TestResetStaleStatesOrderAndLogs`（7 步顺序 + 7 条日志文案逐字 + 目标行/非目标行终态 + 租约列 NULL + 二调静默）、`TestResetStaleStatesTranslationErrorNotFatal`（改走 `translation_jobs` 表 → 只有一条 Warn，不 panic）；helper 改名 `staleResetWireGlobals` / `staleResetLogMsgs`，去掉 `ReviewProbe` 字样；`testing.Short()` skip + `testutil.SetupTestDB(t).Begin()` + `t.Cleanup` 回滚。验证：`GOMAXPROCS=2 go test -count=1 -p 2 -run 'ResetStaleStates' ./internal/app/` 两条 PASS（22.8s，容器池基线 1）。
- **位置**：`backend-go/internal/app/runtime.go:43-82`；spec「调用时点与顺序不变」「日志文案与触发条件不变」「翻译队列失败只告警不阻断」
- **问题**：仓库内测试只覆盖 repository 函数（逐表映射、非目标行、幂等），app 层 `resetStaleStates()` 的顺序、文案、`RowsAffected=0` 静默、translation 失败不阻断没有用例钉住；下次有人在 app 层重排或改条件，测试全绿。本次用 overlay 探针实测三条全过（记录 #6），说明用例可写且不贵（一个容器两条用例、各约 25s）。
- **证据**：`go test -overlay=… -count=1 -run TestReviewProbe ./internal/app/`（仓库零文件）→ `--- PASS: TestReviewProbe_ResetStaleStates_OrderAndLogs (26.61s)`、`--- PASS: TestReviewProbe_ResetStaleStates_TranslationErrorNotFatal (23.24s)`。
- **建议**：把附录 A 转正为 `internal/app/reset_stale_states_test.go`（`-short` skip，照 `reader/repository/stale_reset_test.go` 口径；转正时去掉 `ReviewProbe` 字样）。是否转正按 §2 测试准入由主线程定；不转正的话 verify.md 至少把本次探针结果记上。

## 移交 / 观察（不算问题）

- 文档核对通过：`DATA_LIFECYCLE.md:248-258` 七张表、顺序、域门面名全对，`detection_jobs` 已补；`flow/scheduler.md:117` 与 `database/tables/job-queues.md:96` 说法仍准确。小差异：DATA_LIFECYCLE 写 `tagmanagement — ResetStaleTagJobs`（import 路径），scheduler.md 写 `tagging.ResetStaleTagJobs`（Go 包名），同一对象两种叫法，沿既有文档习惯，不动也行。
- 红线核对通过：四域「业务约束与不变量」没有一条直接约束启动重置（最近的 scheduler #5 `refreshing` 标记、content-enrichment #7 `firecrawl_status=pending` 扫描只是重置的下游消费方）；SQL 逐字一致 → 状态机、开关耦合、采集链路语义零变化。
- N1～N4 守住：未动表结构 / 迁移 / 索引；未碰 `HealSequenceDrift`、`registerDiscoveryV2Jobs`；`StartRuntime` 仍在 `DEMO_READ_ONLY!=1` 下才调（`main.go:274-275`，本 commit 未触 main.go）。
- `docs/srs/architecture-evolution/i0-evidence/2026-12-14-b05/arch-remediation.md:33`（B2 行）与 `arch-gap.md:8,103` 仍把 app 直写 7 张表写成缺口——归档后 §12 溯源时顺手标「已解决（本 change）」。
- `tasks.md` 2.4 写「改前 7 处命中 FAIL」属实（7 行 `.Model(`）。
- 7 步在 `context.Background()` 下执行，`.WithContext(ctx)` 与改前裸 `database.DB` 生成同一 SQL（探针抓到 GORM 日志：`UPDATE "translation_jobs" SET "lease_expires_at"=NULL,"leased_at"=NULL,"status"='pending',"updated_at"=… WHERE status = 'leased'`，`updated_at` 自动追踪改前同样有）。translation 步出错时 GORM 自身还会多打一行 `level=ERROR msg="[SQL] …"`，改前同样有，不是本 change 引入。

## 附录 A：app 层探针用例（审查时 `go test -overlay` 注入跑通，未落仓库；R-4 转正后已落为 `backend-go/internal/app/reset_stale_states_test.go`，下面为审查期原样存档）

```go
package app

// Review probe (code-review of c4d37d2a). Injected via `go test -overlay`, never
// written into the repo. Exercises the real app-level resetStaleStates() against
// an isolated PostgreSQL (testcontainers) to pin the three spec scenarios that
// have no automated test: call order, log text + RowsAffected>0 trigger, and
// translation failure -> Warn only, no abort.

import (
	"bytes"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"syntopica-backend/internal/models"
	"syntopica-backend/internal/platform/database"
	"syntopica-backend/internal/platform/logging"
	psched "syntopica-backend/internal/platform/scheduler"
	"syntopica-backend/internal/platform/testutil"
	"syntopica-backend/internal/reader"
	readerrepo "syntopica-backend/internal/reader/repository"
	taggingdomain "syntopica-backend/internal/tagmanagement"
	tagrepo "syntopica-backend/internal/tagmanagement/repository"
)

func probeWireGlobals(t *testing.T, db *gorm.DB) {
	t.Helper()
	prevDB, prevReader, prevTag := database.DB, readerrepo.Repo, tagrepo.Repo
	t.Cleanup(func() {
		database.DB = prevDB
		readerrepo.Repo = prevReader
		tagrepo.Repo = prevTag
	})
	database.DB = db
	reader.InitRepository(db)
	taggingdomain.InitRepository(db)
}

var probeLogLine = regexp.MustCompile(`level=(\w+) msg="((?:[^"\\]|\\.)*)"`)

// probeMsgs returns "LEVEL: msg" in emission order.
func probeMsgs(out string) []string {
	var msgs []string
	for _, m := range probeLogLine.FindAllStringSubmatch(out, -1) {
		msgs = append(msgs, m[1]+": "+strings.ReplaceAll(m[2], `\"`, `"`))
	}
	return msgs
}

func TestReviewProbe_ResetStaleStates_OrderAndLogs(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	tx := testutil.SetupTestDB(t).Begin()
	require.NoError(t, tx.Error)
	t.Cleanup(func() { _ = tx.Rollback().Error })
	probeWireGlobals(t, tx)

	now := time.Now()
	exp := now.Add(time.Minute)
	lease := func() (*time.Time, *time.Time) { return &now, &exp }
	la, le := lease()

	// Seed one stale row per table (separate feeds/articles to dodge per-article
	// partial unique indexes on the job tables), plus non-target rows.
	staleFeed := models.Feed{Title: "probe-refreshing", URL: "https://example.com/probe-refreshing", RefreshStatus: "refreshing", RefreshError: "old"}
	keepFeed := models.Feed{Title: "probe-idle", URL: "https://example.com/probe-idle", RefreshStatus: "idle", RefreshError: "keep me"}
	okFeed := models.Feed{Title: "probe-ok", URL: "https://example.com/probe-ok", RefreshStatus: "idle"}
	require.NoError(t, tx.Create(&staleFeed).Error)
	require.NoError(t, tx.Create(&keepFeed).Error)
	require.NoError(t, tx.Create(&okFeed).Error)

	mkArticle := func(feed models.Feed, title, fcStatus string) models.Article {
		a := models.Article{FeedID: feed.ID, Title: title, Link: "https://example.com/" + title, FirecrawlStatus: fcStatus}
		require.NoError(t, tx.Create(&a).Error)
		return a
	}
	processingArt := mkArticle(staleFeed, "probe-processing", "processing")
	pendingArt := mkArticle(staleFeed, "probe-pending", "pending")
	fcArt := mkArticle(okFeed, "probe-fc", "pending")
	tagArt := mkArticle(okFeed, "probe-tag", "pending")
	detArt := mkArticle(okFeed, "probe-det", "pending")
	trArt := mkArticle(okFeed, "probe-tr", "pending")

	task := psched.SchedulerTask{Name: "probe-running", Status: "running", LastError: "old"}
	require.NoError(t, tx.Create(&task).Error)
	fc := models.FirecrawlJob{ArticleID: fcArt.ID, Status: "leased", AvailableAt: now, LeasedAt: la, LeaseExpiresAt: le}
	tag := models.TagJob{ArticleID: tagArt.ID, Status: "leased", AvailableAt: now, LeasedAt: la, LeaseExpiresAt: le}
	det := models.DetectionJob{ArticleID: detArt.ID, Status: "leased", AvailableAt: now, LeasedAt: la, LeaseExpiresAt: le}
	tr := models.TranslationJob{ArticleID: trArt.ID, FeedID: okFeed.ID, Status: models.TranslationJobStatusLeased, MaxAttempts: 3, AvailableAt: now, LeasedAt: la, LeaseExpiresAt: le}
	for _, row := range []any{&fc, &tag, &det, &tr} {
		require.NoError(t, tx.Create(row).Error)
	}

	var buf bytes.Buffer
	logging.SetWriters(&buf, &buf)
	t.Cleanup(logging.ResetWriters)

	resetStaleStates()

	want := []string{
		"INFO: Reset 1 scheduler task(s) stuck in 'running' state",
		"INFO: Reset 1 feed(s) stuck in 'refreshing' state",
		"INFO: Reset 1 article(s) stuck in 'processing' firecrawl state",
		"INFO: Reset 1 firecrawl job(s) stuck in 'leased' state",
		"INFO: Reset 1 tag job(s) stuck in 'leased' state",
		"INFO: Reset 1 detection job(s) stuck in 'leased' state",
		"INFO: Reset 1 translation job(s) stuck in 'leased' state",
	}
	got := probeMsgs(buf.String())
	require.Equal(t, want, got, "log order/text/trigger mismatch\nraw:\n%s", buf.String())

	// DB after: targets reset, non-targets untouched.
	var gotTask psched.SchedulerTask
	require.NoError(t, tx.First(&gotTask, task.ID).Error)
	require.Equal(t, "idle", gotTask.Status)
	require.Equal(t, "reset on startup: previous process terminated unexpectedly", gotTask.LastError)

	var gotFeed models.Feed
	require.NoError(t, tx.First(&gotFeed, staleFeed.ID).Error)
	require.Equal(t, "idle", gotFeed.RefreshStatus)
	require.Equal(t, "reset on startup: previous process terminated unexpectedly", gotFeed.RefreshError)
	var gotKeep models.Feed
	require.NoError(t, tx.First(&gotKeep, keepFeed.ID).Error)
	require.Equal(t, "keep me", gotKeep.RefreshError)

	var gotArt models.Article
	require.NoError(t, tx.First(&gotArt, processingArt.ID).Error)
	require.Equal(t, "pending", gotArt.FirecrawlStatus)
	require.Equal(t, "reset on startup: previous process terminated unexpectedly", gotArt.FirecrawlError)
	var gotPending models.Article
	require.NoError(t, tx.First(&gotPending, pendingArt.ID).Error)
	require.Equal(t, "pending", gotPending.FirecrawlStatus)
	require.Empty(t, gotPending.FirecrawlError)

	type leaseRow struct {
		ID             uint
		Status         string
		LeasedAt       *time.Time
		LeaseExpiresAt *time.Time
	}
	for _, c := range []struct {
		table string
		id    uint
		want  string
	}{
		{"firecrawl_jobs", fc.ID, "pending"},
		{"tag_jobs", tag.ID, "pending"},
		{"detection_jobs", det.ID, "pending"},
		{"translation_jobs", tr.ID, models.TranslationJobStatusPending},
	} {
		var row leaseRow
		require.NoError(t, tx.Table(c.table).Select("id, status, leased_at, lease_expires_at").Where("id = ?", c.id).Scan(&row).Error, c.table)
		require.Equal(t, c.want, row.Status, c.table)
		require.Nil(t, row.LeasedAt, c.table)
		require.Nil(t, row.LeaseExpiresAt, c.table)
	}

	// Second call: nothing left -> RowsAffected == 0 -> silent.
	buf.Reset()
	resetStaleStates()
	require.Empty(t, probeMsgs(buf.String()), "RowsAffected=0 must not log\nraw:\n%s", buf.String())
}

func TestReviewProbe_ResetStaleStates_TranslationErrorNotFatal(t *testing.T) {
	if testing.Short() {
		t.Skip("requires PostgreSQL")
	}
	tx := testutil.SetupTestDB(t).Begin()
	require.NoError(t, tx.Error)
	t.Cleanup(func() { _ = tx.Rollback().Error })
	probeWireGlobals(t, tx)

	// Make ONLY the translation step fail: relation disappears (DDL is
	// transactional in PG, rolled back with the tx).
	require.NoError(t, tx.Exec("ALTER TABLE translation_jobs RENAME TO translation_jobs_review_probe_gone").Error)

	var buf bytes.Buffer
	logging.SetWriters(&buf, &buf)
	t.Cleanup(logging.ResetWriters)

	require.NotPanics(t, func() { resetStaleStates() })

	// GORM's own SQL logger also emits an ERROR line for the failed statement
	// (pre-existing behaviour, identical before the move); only the app-level
	// lines are under test here.
	var appLines []string
	for _, m := range probeMsgs(buf.String()) {
		if strings.HasPrefix(m, "WARN: Reset ") || strings.HasPrefix(m, "INFO: Reset ") {
			appLines = append(appLines, m)
		}
	}
	require.Equal(t, 1, len(appLines), "exactly one app-level line expected\nraw:\n%s", buf.String())
	require.True(t, strings.HasPrefix(appLines[0], "WARN: Reset translation job leases: "), appLines[0])
	t.Logf("translation step error surfaced as: %s", appLines[0])
	t.Logf("all emitted lines: %v", probeMsgs(buf.String()))
}
```

## 目标对账

- G1：到了 —— `internal/app/` 零写库 SQL（archtest `TestAppDoesNotWriteSQLDirectly` 基线空 + 自检），7 段重置分居 `platform/scheduler`、`reader`、`tagmanagement` 三个域门面（verify.md §1/§3）。
- G2：到了 —— 7 段 SQL 逐字对照 SAME、8 条日志文案/顺序/时点/失败不阻断实测一致（review.md 实测表 + app 层隔离 PG 用例），16:55 部署重启后 `/health` 200、库内 7 张表无残留态（verify.md §4）。
