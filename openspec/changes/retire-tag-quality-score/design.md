## D1 列保留、值冻结

`topic_tags.quality_score` 列与 GORM 模型字段保留，不再写入（不做 DDL，可随时回退）。API DTO（`tagmanagement/service/core/types.go`）与前端删除该字段映射；`cmd/dump-sanitizer` 的列清单不动。

## D2 新任务：topic_tag_maintenance

- 文件：`backend-go/internal/admin/scheduler/job_topic_tag_maintenance.go`（由 `job_tag_quality_score.go` 改写），`runtime.go` 注册名 `topic_tag_maintenance`，Interval 3600 s，**不包 PauseAware**（纯维护零 LLM，符合 scheduler 红线 7「维护类不受 analysis_paused 影响」）。
- 顺序（2026-12-15 整改：ref_count 对账也改为只写变化行——首版实测 92.98 s，28.5 万 auxiliary 标签的全量 UPDATE 是大头）：ref_count 对账（`UPDATE semantic_labels s SET ref_count = c.cnt FROM (LEFT JOIN 聚合) c WHERE c.id = s.id AND s.ref_count IS DISTINCT FROM c.cnt`，RowsAffected 记 `ref_count_updated`）→ feed_count 重算（`UPDATE ... FROM (子查询) ... WHERE t.feed_count IS DISTINCT FROM s.c`）→ 孤儿 auxiliary 清理（条件原样：label_type auxiliary、ref_count 0、未 protected、active、创建超 1 天、未被版块引用）。
- 失败语义沿用原实现并补观测：单步失败记 WARN 并在 `JobResult.Data` 写 `<step>_error`，不 return error；只有 DB 不可用才返回 error。

## D3 核心逻辑（伪代码）

```
job(ctx):
  t0 = now
  step1: 对全部 auxiliary 标签 LEFT JOIN 关联表按标签计数，无关联为 0
         -> 只更新 ref_count IS DISTINCT FROM 计数的行，记录 data.ref_count_updated；失败记 WARN + data.ref_count_error
  step2: exec(UPDATE topic_tags t SET feed_count = s.c FROM (SELECT att.topic_tag_id id, COUNT(DISTINCT a.feed_id) c ...) s
              WHERE s.id = t.id AND t.feed_count IS DISTINCT FROM s.c)
         -> rows_affected = data.feed_count_updated; err? warn + data.feed_count_error
  step3: delete orphan auxiliary labels (原条件) -> data.orphan_aux_deleted
  return JobResult{Data: {...step 成本/结果, started_at, finished_at}, Summary: "tag maintenance (feed_count_updated=N, orphan_aux_deleted=M)"}
```

注意：`feed_count` 只写变化行后，标签被摘除全部关联时子查询无行 → 需要单独把「不在子查询结果里且 feed_count <> 0」的行归零（一条 UPDATE ... WHERE id NOT IN (子查询) AND feed_count <> 0），否则摘干净的标签 feed_count 不归零。与原实现结果逐行一致是验收口径。

## D4 历史 scheduler_tasks 行

不删数据。若状态接口只列 Registry 任务，旧行自然不显示；若会显示为 idle/未知，在 verify.md 写明并提示用户可在调度器页面自行清理。

## D5 验证与回退

- 单测：新任务的 feed_count 变化行逻辑（沿用 `job_tag_quality_score_feed_count_test.go` 的夹具改造）；删除质量分的两份测试。
- 行为变化（R-4）：新任务不包 PauseAware——analysis_paused 开启时三件维护照常跑（原先随旧任务整轮跳过），有意为之，符合 scheduler 红线 7「维护类不受影响」。
- 命令：`cd backend-go && go build ./... && go vet ./internal/tagmanagement/... ./internal/admin/... ./internal/app/... && golangci-lint run ./internal/tagmanagement/... ./internal/admin/... ./internal/app/... && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/tagmanagement/... ./internal/admin/... ./internal/app/...`；前端 `pnpm exec eslint` 改动文件 + `pnpm test:unit app/utils/schedulerMeta.test.ts --maxWorkers=2` + `pnpm exec nuxi typecheck`。
- 部署前后由主线程只读导出三件维护结果逐行对账，并观察下一个整点负载。
- 回退：revert 提交并重启，旧任务与旧值恢复；列从未被改。

## D6 不做

不删列、不删调度器历史行、不改其它任务、不重算/清理历史 quality_score 值。
