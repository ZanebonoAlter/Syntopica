# verify.md — move-topic-tag-maintenance-to-tagmanagement

日期：2026-12-16 · 机器：树莓派 4 核（load 全程 < 2.5，每次命令前 `uptime` 已核）

## 1. 任务 1.1：三段 SQL 逐字符对照（搬家前后）

搬家前先留档：`git show HEAD:backend-go/internal/admin/scheduler/job_topic_tag_maintenance.go > /tmp/syntopica-b1-old.go`（用完已删）。
对照对象：`backend-go/internal/tagmanagement/repository/tag_maintenance.go`。

```sh
OLD=/tmp/syntopica-b1-old.go; NEW=backend-go/internal/tagmanagement/repository/tag_maintenance.go
diff <(sed -n '29,37p' $OLD) <(sed -n '20,28p' $NEW)   # ref_count 重算
diff <(sed -n '70,77p' $OLD) <(sed -n '40,47p' $NEW)   # feed_count 重算（有文章）
diff <(sed -n '84,89p' $OLD) <(sed -n '54,59p' $NEW)   # feed_count 归零（无文章）
diff <(sed -n '51p' $OLD) <(sed -n '68p' $NEW)         # 孤儿清理 WHERE 子句
diff <(sed -n '49p' $OLD) <(sed -n '66p' $NEW)         # cutoff := time.Now().AddDate(0, 0, -1)
```

输出（diff 均为空 = 逐字符一致）：

```
== SQL block 1 (ref_count) diff ==
IDENTICAL
== SQL block 2 (feed_count set) diff ==
IDENTICAL
== SQL block 3 (feed_count reset) diff ==
IDENTICAL
== WHERE clause (orphan delete) diff ==
IDENTICAL
== cutoff diff ==
IDENTICAL
== sha256 of each SQL block (old vs new) ==
29,37 vs 20,28: ca017911818321fb / ca017911818321fb  MATCH
70,77 vs 40,47: 86ff96ccdcf6c15d / 86ff96ccdcf6c15d  MATCH
84,89 vs 54,59: 29df5abb86b1cf8a / 29df5abb86b1cf8a  MATCH
```

额外校验（任务 1.3 验收）：`grep -cE 'Exec\(|\.Where\(|UPDATE' backend-go/internal/admin/scheduler/job_topic_tag_maintenance.go` → `0`；
`grep -rnE 'UPDATE semantic_labels|UPDATE topic_tags|\.Delete\(&models\.SemanticLabel' backend-go/internal/admin/ --include='*.go' | grep -v _test.go | wc -l` → `0`（spec Scenario「admin 侧零 SQL」）。

## 2. 改动文件与 `git diff --stat`

本 change 涉及（tracked）：

```
 .../admin/scheduler/job_topic_tag_maintenance.go   |  91 ++++-------
 .../scheduler/job_topic_tag_maintenance_test.go    | 174 +++------------------
 docs/reference/architecture/coupling-map.md        |  17 ++
 docs/reference/flow/scheduler.md                   |   1 +
 4 files changed, 66 insertions(+), 217 deletions(-)
```

新增（untracked）：

```
   40 backend-go/internal/tagmanagement/maintenance.go
   72 backend-go/internal/tagmanagement/repository/tag_maintenance.go
  166 backend-go/internal/tagmanagement/repository/tag_maintenance_test.go
```

- `backend-go/internal/app/runtime.go`：`git diff` 0 行（未动；`runtime.go:260` 注册不变）。
- `backend-go/internal/admin/wire.go`：工作树里仅有其他会话的 AI 模型改动（新增 `TestAIModel` / `LookupModelMetadata` 两行别名），本 change 未碰；`wire.go:147` 的 `TopicTagMaintenanceJob = scheduler.TopicTagMaintenanceJob` 原地未动。
- 其他会话脏文件（admin/handler、admin/routes.go、models/ai_models.go、airouter、postgres_migrations.go、前端等）未还原、未格式化、未触碰。

## 3. 构建 / 静态检查

```
$ GOMAXPROCS=2 go build ./internal/admin/scheduler/ ./internal/tagmanagement/...
BUILD_OK
$ GOMAXPROCS=2 go vet ./internal/admin/scheduler/ ./internal/tagmanagement/...
VET_OK
$ GOMAXPROCS=2 golangci-lint run ./internal/admin/scheduler/ ./internal/tagmanagement/...
0 issues.
```

## 4. 测试输出

### 3.1 短测（`-short`）

```
$ GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/admin/scheduler/ ./internal/tagmanagement/
ok  	syntopica-backend/internal/admin/scheduler	1.256s
ok  	syntopica-backend/internal/tagmanagement	0.030s
```

加跑同域全包（change-scope 建议的同域范围，仍 `-short`、`-p 2`）：

```
$ GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/admin/scheduler/ ./internal/tagmanagement/...
ok  	syntopica-backend/internal/admin/scheduler	1.352s
ok  	syntopica-backend/internal/tagmanagement	0.032s
ok  	syntopica-backend/internal/tagmanagement/handler	0.484s
ok  	syntopica-backend/internal/tagmanagement/models	0.025s
ok  	syntopica-backend/internal/tagmanagement/repository	0.045s
?   	syntopica-backend/internal/tagmanagement/service	[no test files]
ok  	syntopica-backend/internal/tagmanagement/service/auxlabel	0.070s
ok  	syntopica-backend/internal/tagmanagement/service/auxrepair	0.029s
ok  	syntopica-backend/internal/tagmanagement/service/board	0.063s
ok  	syntopica-backend/internal/tagmanagement/service/boardhealth	0.035s
ok  	syntopica-backend/internal/tagmanagement/service/core	0.196s
ok  	syntopica-backend/internal/tagmanagement/service/entity	0.026s
ok  	syntopica-backend/internal/tagmanagement/service/merge	0.009s
ok  	syntopica-backend/internal/tagmanagement/service/related	0.026s
ok  	syntopica-backend/internal/tagmanagement/service/sourcestats	0.192s
?   	syntopica-backend/internal/tagmanagement/service/watched	[no test files]
```

### 3.2 隔离 PG（testcontainers，临时容器用完即删）

```
$ GOMAXPROCS=2 go test -count=1 -p 2 -v -run 'TopicTagMaintenance|ReconcileAux|DeleteOrphanAux' ./internal/tagmanagement/repository/
--- PASS: TestTopicTagMaintenanceRefCounts (19.00s)
--- PASS: TestTopicTagMaintenanceFeedCounts (0.11s)
--- PASS: TestTopicTagMaintenanceFeedCountsFailure (0.10s)
--- PASS: TestTopicTagMaintenanceDeleteOrphanAuxLabels (0.12s)
PASS
ok  	syntopica-backend/internal/tagmanagement/repository	19.348s
EXIT=0
```

用例对应（任务 2.1）：`RefCounts` → `ReconcileAuxRefCounts`（断言不变：`{3,0}` + 归零结果）；
`FeedCounts` / `FeedCountsFailure` → `reconcileTopicTagFeedCounts`（保持未导出，断言不变）；
`DeleteOrphanAuxLabels` 为新增补充用例：孤儿/受保护/已引用/未满一天/disabled/入 `board_composition` 七种行，只有「auxiliary + ref_count=0 + unprotected + active + 建行 > 1 天 + 不在 board_composition」那一行被删（`deleted=1`），直接守 WHERE 子句与 cutoff。
任务 2.2：admin 侧 `TestTopicTagMaintenanceContinuesAfterFailure` 改走 `runMaintenance` 缝（`t.Cleanup` 恢复），断言 `err == nil`、`Data["ref_count_error"]` 存在、三个计数键与 `started_at`/`finished_at` 存在、无 `feed_count_error`/`orphan_aux_error`、Summary 仍为 `tag maintenance (feed_count_updated=1, orphan_aux_deleted=0)`；sqlite 依赖已删除。

### 容器对账

```
跑前 docker ps -aq:
52be468d6d8a
跑后立刻（Ryuk 回收前）:
52be468d6d8a
7258d4694a89   (pgvector 临时库)
7fa84fdc86a2   (ryuk)
10 秒后 docker ps -aq:
52be468d6d8a   ← 与跑前完全一致，两个临时容器已被 Ryuk 自动删除
```

未触碰跑前已存在的容器 `52be468d6d8a`；未连日常库 5432。

## 5. 运行时基线对账（待部署后补）

- 静态层面已守住 G2：job 名（`topic_tag_maintenance`）、注册位置（`app/runtime.go:260`）、别名（`admin/wire.go:147`）、周期、SQL 字面、`scheduler_tasks.last_execution_result` 键名、Summary 文案全部零变化；单步 err 仍只记 `Data["<step>_error"]` + WARN，job 返回 `nil` error。
- 部署与自然周期观测（每小时一次后读 `scheduler_tasks` 里 `topic_tag_maintenance` 的 `last_execution_result` / `last_execution_duration`，确认三个计数与改前同量级、耗时 2～3 秒）**未执行**：需用户许可才部署；完成后在本文件与 `docs/reference/flow/scheduler.md` §变更溯源补记。

## 审查整改（2026-12-16）

- **R-1 已修复**：新增 `backend-go/internal/tagmanagement/maintenance_test.go` 两条 sqlite 用例——
  `TestRunTopicTagMaintenanceContinuesAfterStepFailure`（只建 `semantic_labels` + `board_composition`，故意缺
  `topic_tag_semantic_labels` / `topic_tags` 让前两步失败：断言 err==nil、RefCountErr/FeedCountErr 非空、
  OrphanAuxErr nil、OrphanAuxDeleted==1）与 `TestRunTopicTagMaintenanceRequiresInitializedRepository`（Repo nil 报错）。
  admin 测试改为触发**第二步** `FeedCountErr`（对齐 spec 场景）并断言三个计数键的值（3/1/2）、两个未出错 `*_error` 键不存在、Summary 文案。
- **R-2 已修复**：新增 `backend-go/internal/archtest/admin_tag_write_test.go` `TestAdminHasNoTagWriteSQL`
  （admin 非测试代码匹配 `UPDATE\s+semantic_labels|UPDATE\s+topic_tags|Delete\(&models\.SemanticLabel` 即 fail）；
  `docs/reference/architecture/coupling-map.md` 守卫测试行改指向该测试。负向探针实测：临时在 `admin/scheduler/` 加含
  `UPDATE topic_tags` 的文件 → FAIL 并打印文件名；删除后恢复 ok。
- 复测：`go test -short -count=1 -p 2 ./internal/tagmanagement/ ./internal/archtest/ ./internal/admin/scheduler/` 三包全 ok；
  `golangci-lint run ./internal/tagmanagement/ ./internal/archtest/ ./internal/admin/scheduler/` → 0 issues。

## 部署验证（2026-12-16 13:32–13:33）

- 13:32:26 主线程 `start-dev.sh back --restart`（load1 2.30，闸门内）；`/health` 200、页面 200。
- 13:33 手动触发 `POST /api/schedulers/topic_tag_maintenance/trigger` → `accepted=true`，耗时 **2.85s**，
  结果 `feed_count_updated=78 / orphan_aux_deleted=11 / ref_count_updated=0`，JSON 键与 Summary 文案
  （`tag maintenance (feed_count_updated=78, orphan_aux_deleted=11)`）与改前一致（改前 12:44:51 一次：2.28s，99/15/0）。
- 下次自然周期 14:32；已确认调度注册与周期未变（next_execution_time 13:32 重启后为 14:32:31）。
- 提交：`3947f697` + `f4b67477` + `e1fc1976`（fixup 补漏加的 5 个核心文件）。
