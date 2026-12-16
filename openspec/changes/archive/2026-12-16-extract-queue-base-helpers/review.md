# code-review · extract-queue-base-helpers · commit `8b1cf688`

> 审查档 `code-review`，2026-12-16。只读审查：本文件是唯一写入物，未 git 提交；探针/变异测试用 `go test -overlay` 注入（文件放 `/tmp/syntopica-extract-queue-base-helpers-review.*`，跑完已删），仓库零改动。

## 审查范围与结论

- **审什么**：commit `8b1cf688`（`refactor(queueutil)`，9 文件 +263/−100）——新包 `backend-go/internal/platform/queueutil/queue.go`、测试 `queue_test.go`、6 个改调点（detection / firecrawl / tag_job 三队列 `Claim` + firecrawl / tag_job `Stats` + 三处 backoff 包装）、`docs/reference/standard/backend/package-layout.md`。
- **对照什么**：`specs/queue-helper-kit/spec.md` 五个场景、design D1~D4、tasks §1~§4。
- **往哪看**：SQL 逐字等价（含 nil→NULL）、backoff 边界、Stats 文案、未动清单、测试钉不钉得住。

**一句话结论**：代码与改前逐字等价，六包测试 / vet / build / lint 全绿，未动清单确实零变化。唯一要处理的是「现有测试钉不住调用点接线，tasks 3.2 那句『有既有测试覆盖』不属实」，等级 Low、不阻断；归档前把措辞改实并决定要不要补两条队列级测试即可。

## 实测记录

负载闸：每次跑前 `awk '$1>=2.5{exit 2}' /proc/loadavg`，当时 load 0.35~0.43。未跑 `go test ./...`、未跑前端命令、未碰真库。

| 项 | 命令（均在 `backend-go/`） | 结果 |
| --- | --- | --- |
| 影响包测试 | `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/queueutil/ ./internal/reader/repository/ ./internal/reader/service/ ./internal/tagmanagement/repository/ ./internal/tagmanagement/service/core/ ./internal/admin/scheduler/` | 六包全 `ok`（0.009s / 0.125s / 4.097s / 0.055s / 0.172s / 1.320s） |
| queueutil 逐条 | `go test -count=1 -v ./internal/platform/queueutil/` | 4 个测试全部 RUN + PASS，无 skip |
| vet / build / lint | `go vet` 六包；`go build ./...`；`golangci-lint run -j 2` 六包 | 全部 exit 0，lint `0 issues` |
| SQL 文本等价探针 | postgres dialector + `DryRun` + `SkipDefaultTransaction` + 固定 `NowFunc`，用记录型 logger 抓 SQL，旧内联写法 vs 新 helper 逐字比对（真实 models，`-overlay` 注入） | 三模型 × 回收/耗尽两条 UPDATE + firecrawl/tag 两模型 Stats 三条 count **全部逐字相同** |
| backoff 等价探针 | `BackoffMinute` vs 旧公式（builtin `min` 版与 `minInt` 版各一份），输入 `MinInt/−100/−1/0/1/2/3/4/5/6/7/30/31/32/100/MaxInt` | 16 个输入三份实现结果全等 |

探针抓到的 SQL 样例（旧=新）：回收 `UPDATE "detection_jobs" SET "lease_expires_at"=NULL,"leased_at"=NULL,"status"='pending',"updated_at"='…' WHERE status = 'leased' AND lease_expires_at IS NOT NULL AND lease_expires_at <= '…'`；耗尽 `UPDATE "detection_jobs" SET "available_at"='…',"status"='failed',"updated_at"='…' WHERE status = 'pending' AND attempt_count >= max_attempts`；Stats `SELECT count(*) FROM "firecrawl_jobs" WHERE status = 'pending' | 'leased' | 'failed'`（三条，集合相同）。

## 逐点核对（对应 brief 六点）

1. **SQL 等价性 ✔**
   - WHERE 与 Updates map 逐字一致（见上）。`Updates` 用 map，`nil` 在 PG 与 sqlite 都写成 NULL（探针 SQL 里是 `"lease_expires_at"=NULL`；`TestReclaimExpiredLeases` 断言重读后两指针为 nil）。
   - `now` 仍是事务前那一个变量贯穿回收/耗尽/选取/租约写入：`reader/repository/detection_job_queue.go:214`（helper 调用在 :218 / :222，排序 :227-229，租约 :244）、`reader/repository/firecrawl_job_queue.go:55`（:58 / :62，排序 :67-70，租约 :85）、`tagmanagement/repository/tag_job_queue.go:166`（:169 / :173，排序 :184-186，租约 :201）。
   - `git diff -U0` 三个 repository 文件只有 import + 两处 helper 调用 + `Stats` 函数体三段，排序键 / limit / 逐条 CAS / `limit<=0` 与 `q==nil` 守卫零改动。
2. **BackoffMinute ✔**：探针 16 个输入与旧公式全等（`<=1` 含负数、`MinInt` 都归 1m；2/3/4/5 → 2/4/8/16m；6 及以上到 `MaxInt` 恒 16m；`>30m` 分支两边都不可达，按 design D4 原样保留）。三个包装仍是一行委托：`reader/service/ai_detection_worker.go:225-227`、`admin/scheduler/job_firecrawl.go:293-295`、`tagmanagement/service/core/tag_queue.go:327-329`；调用点未动（`ai_detection_worker.go:171,177,186,210`、`job_firecrawl.go:185,240`、`tag_queue.go:273,294,307`）。
3. **CountJobStatuses ✔**：键来自两处字面 map（`firecrawl_job_queue.go:135-139`、`tag_job_queue.go:250-254`）都是 pending / leased / failed；报错 `fmt.Errorf("count %s %s: %w", key, label, err)` 配 label `"firecrawl jobs"` / `"tag jobs"`，与旧文案 `count %s firecrawl jobs:` / `count %s tag jobs:` 逐字相同。迭代顺序改前改后都是 Go map 随机序，出错都是 `return nil, err`，没引入新行为。
4. **未动项 ✔**：`git diff --name-only 8b1cf688^..8b1cf688` 恰好 9 文件；对 diff 全文 grep `ResetStale|translation|embedding|merge_reembedding|retention|migrat|\.sql|CREATE INDEX|ALTER TABLE`，唯一命中是测试里的 `db.AutoMigrate(&testJob{})`（sqlite 内存库建测试表）。`go.mod` / `go.sum` 无变化，`glebarez/sqlite v1.11.0` 本来就是直接依赖。
5. **测试质量**：见 R-1。另外确认：sqlite DSN 是 `file:<用例名>-<纳秒>?mode=memory&cache=shared`，与既有 repository 测试同一写法，**不会误跑真库**；`lease_expires_at == now` 边界（`<=`）测试没钉、探针实测会被回收；`max_attempts=0` 且 `attempt_count=0` 会被置 failed（SQL 改前改后一样，仅记录）；测试把 `now` 截到秒，亚秒精度没钉，但 `now` 是原样透传、不影响等价。
6. **顺手看 ✔**：`minInt`（scheduler）与本地 `min`（core）删除后全仓库 `grep '\bminInt\b'` 零命中，两个包里没有裸 `min(` 残留，`go vet`（会编译测试）与 `go build ./...` 均过；`queueutil/queue.go` 只 import `fmt` / `time` / `gorm.io/gorm`。

## 发现

### R-1 2026-12-16【Low】现有测试钉不住调用点接线，tasks 3.2「有既有测试覆盖」与事实不符
- **状态**：已采纳
- **位置**：`openspec/changes/extract-queue-base-helpers/tasks.md` 3.2；`backend-go/internal/tagmanagement/repository/tag_job_queue.go:169,173`；`backend-go/internal/reader/repository/detection_job_queue.go:222`、`firecrawl_job_queue.go:62`；`backend-go/internal/reader/service/ai_detection_worker.go:226`、`admin/scheduler/job_firecrawl.go:294`、`tagmanagement/service/core/tag_queue.go:328`
- **问题**：helper 的实参是同类型的 string / int，调用点写反或偏一位都能编译。用 overlay 把调用点故意改坏后跑现有测试：只有 detection 与 firecrawl 的「回收」被 `TestClaim*ReclaimsExpiredLease` 拦住；**tag_jobs 的回收、三处「耗尽置 failed」、三处 backoff 包装全部存活**。tasks 3.2 勾选时写的「三处 `failureBackoff` 包装行为不变（有既有测试覆盖）」不属实——全仓库只有 `TestTranslationFailureBackoff`，而 translation 并未接 helper。
- **证据**：变异实测（`go test -short -count=1 -overlay`，改坏的是 commit 版文件副本）：

  | 改坏点 | 包 | 现有测试 |
  | --- | --- | --- |
  | `tag_job_queue.go:169` 回收实参 leased↔pending 互换 | tagmanagement/repository | 未拦截（ok） |
  | `tag_job_queue.go:173` 耗尽实参 pending↔failed 互换 | tagmanagement/repository | 未拦截 |
  | `detection_job_queue.go:218` 回收实参互换 | reader/repository | 拦截：`TestClaimDetectionJobsReclaimsExpiredLease` FAIL |
  | `detection_job_queue.go:222` 耗尽实参互换 | reader/repository | 未拦截 |
  | `firecrawl_job_queue.go:58` 回收实参互换 | reader/repository | 拦截：`TestClaimFirecrawlJobsReclaimsExpiredLease` FAIL |
  | `firecrawl_job_queue.go:62` 耗尽实参互换 | reader/repository | 未拦截 |
  | `job_firecrawl.go:294` → `BackoffMinute(attempt + 1)` | admin/scheduler | 未拦截 |
  | `ai_detection_worker.go:226` → `BackoffMinute(attempt + 1)` | reader/service | 未拦截 |
  | `tag_queue.go:328` → `BackoffMinute(attempt + 1)` | tagmanagement/service/core | 未拦截 |

  另：`grep -rn -E 'FailureBackoff|failureBackoff|BackoffMinute' --include='*_test.go' backend-go/internal` 只命中 `translation_queue_test.go:261,266` 与新加的 `queue_test.go`。`FirecrawlJobQueue.Stats()` / `TagJobQueue.Stats()` 全后端零调用方、零测试，spec 的 Stats 场景目前只由 `TestCountJobStatuses` 间接覆盖，且 `tag jobs` 这个 label 分支没测。
- **建议**：
  1. **必做（一分钟）**：把 tasks 3.2 的「有既有测试覆盖」改成事实——「三处包装为零测试的一行委托，等价性由 `TestBackoffMinute` + 审查侧 SQL/公式对照证据保证」；verify.md 同样如实写。
  2. **建议补两条队列级测试**（沿用既有 `TestClaim*ReclaimsExpiredLease` 写法，sqlite 内存库）：`tag_job_queue_test.go` 补回收镜像；任一队列补一条「pending 且 `attempt_count >= max_attempts` 在 Claim 时转 failed」。三处耗尽接线若只测一处，其余两处在 verify.md 注明靠审查证据。
  3. 三处 backoff 包装可不为它们单独加测试（一行委托，加了也是白盒）；Stats 死代码去留留给 B4，本 change 按 spec 原样保留即可。

## 观察（不算账，供主线程参考）

- design D1 标题写「只依赖 `time` + `gorm.io/gorm`」，实现与 tasks 1.4 多一个标准库 `fmt`（`CountJobStatuses` 要用）。无害，归档前顺手把标题措辞对齐。
- tasks §6 的 6.1 目前是「写 verify.md」，不是「命令 + 期望结果」形式；写 verify.md 时建议按 影响包测试 / lint / 未动清单 各列一条命令 + 期望。
- 工作区另有与本 commit 无关的未提交改动（`admin/handler/ai_handler*.go`、`admin/routes*.go`、`platform/airouter/*`、`platform/database/postgres_migrations.go`、`platform/modelcatalog/` 等），本 commit 未触碰，9 个被审文件在工作区也无改动；别把它们算到这个 change 头上。
- 部署影响：纯 helper 去重，无迁移、无配置变化、无数据变化；重启后端即生效，看 `/health` 与启动日志即可（与 tasks 6.1 一致）。

## 可归档判断

代码侧可归档。建议归档前做 R-1 的第 1 条（改 tasks/verify 措辞），第 2 条补测试由主线程取舍。
- **处理**：tasks 3.2 文案按事实改写（去掉「有既有测试覆盖」）；design D1 依赖说明补 `fmt`；是否补队列级变异测试留作可选后续。

## 目标对账

- G1：到了 —— 三个队列 Claim 回收/耗尽与 firecrawl/tag_job Stats、三处 backoff 包装均只调 `queueutil` helper；SQL 文本与旧内联逐字一致（review 探针）、backoff 16 输入全等、影响 6 包测试全绿（verify.md §3）。
- G2：到了 —— `git diff --name-only 8b1cf688^..8b1cf688` 恰 9 文件，translation/embedding/merge_reembedding、ResetStale*、schema/索引/迁移、retention 名单、firecrawl 命名零变化（verify.md §2）。
