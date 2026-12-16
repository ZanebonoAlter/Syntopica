## 1. 搬家 → G1 G2

- [x] 1.1 新建 `tagmanagement/repository/tag_maintenance.go`：三个函数 `ReconcileAuxRefCounts` / `reconcileTopicTagFeedCounts`（保持未导出）/ `DeleteOrphanAuxLabels`，SQL 与条件字面从 admin 文件原样搬，`cutoff := time.Now().AddDate(0,0,-1)` 放在 `DeleteOrphanAuxLabels` 内。验证：`git diff` 对照两份 SQL 逐字符一致（用 `diff <(sed -n ... old) <(sed -n ... new)` 记进 verify.md）。
- [x] 1.2 新建 `tagmanagement/maintenance.go`：`TagMaintenanceStats` 结构 + `RunTopicTagMaintenance(ctx)`，取 `InitRepository` 的 DB（nil 时返回 error），三步顺序调用，单步 err 记进 Stats 继续。验证：`go build`；`go vet`。
- [x] 1.3 瘦化 `admin/scheduler/job_topic_tag_maintenance.go`：删三段 SQL 与 `gorm` import，加 `var runMaintenance = tagmanagement.RunTopicTagMaintenance` 缝，job 体 = 调缝 → 映射 Stats 到原 data 键 → Summary 不变。验证：`grep -cE 'Exec\(|\.Where\(|UPDATE' ` 该文件 = 0；`app/runtime.go` / `admin/wire.go` 零改动。

## 2. 测试搬家 → G1 G2

- [x] 2.1 三个 PG 用例搬到 `tagmanagement/repository/tag_maintenance_test.go`，直接调 repository 函数，断言与原用例一致；`-short` 仍 Skip。
- [x] 2.2 admin 侧 `TestTopicTagMaintenanceContinuesAfterFailure` 改为替换 `runMaintenance` 缝返回带 `RefCountErr` 的 Stats，断言 job 返回 `nil` error、Data 含 `ref_count_error` 与三个计数键、Summary 格式不变。不再需要 sqlite。

## 3. 测试 → G1 G2

- [x] 3.1 `GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/admin/scheduler/ ./internal/tagmanagement/`（含新测试）；先 `uptime`，load1 ≥ 2.5 等。
- [x] 3.2 隔离 PG（testcontainers，用完即删并 `docker ps -aq` 对账）：`GOMAXPROCS=2 go test -count=1 -p 2 -run 'TopicTagMaintenance|ReconcileAux|DeleteOrphanAux' ./internal/tagmanagement/repository/` 三个 PG 用例全绿。**不在树莓派跑恢复演练类操作**，这只是三个单测。

## 4. 文档 → G1

<!-- doc-impact: flow/scheduler.md architecture/coupling-map.md -->
- [x] 4.1 `flow/scheduler.md` 代码入口节 `topic_tag_maintenance` 行：代码位置改指 `tagmanagement/maintenance.go` + `repository/tag_maintenance.go`，注明 admin 只编排；`coupling-map.md` 加一行「admin/scheduler → tagmanagement.RunTopicTagMaintenance（维护写入权归 tagmanagement，B1）」。约束节不动。

## 5. Review → G1 G2

- [ ] 5.1 派 code-review：对照 spec 增量与 D1～D4，重点审「SQL 是否一字不差」「data 键名与 Summary 是否零变化」「缝的替换在测试里是否恢复」。review.md 建账。

## 6. 验证 → G1 G2

- [x] 6.1 verify.md：SQL 对照输出、`git diff --stat`、测试输出、基线对账。**部署另征许可**；部署后等一次自然周期（每小时），读 `scheduler_tasks` 里 `topic_tag_maintenance` 的 `last_execution_result` 与 `last_execution_duration`，三个计数与改前同量级、耗时 2～3 秒，记进 verify.md 并补 §变更溯源。（verify.md 已写；部署与自然周期观测待用户许可后由主线程执行）
