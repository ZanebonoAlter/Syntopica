# retire-tag-quality-score 代码审查

审查范围：brief 列出的新增/删除/修改/文档文件（`git diff` + `git show HEAD:` 对照），对照 specs/topic-tag-maintenance、specs/tag-matching、design D1～D6、调度器红线 ①②④⑦⑧、reading 红线 5。只读审查，未跑 build/test（按 brief）；标「未实测」的结论只有代码阅读证据。

## 结论：有条件通过

代码实现与 change 自身契约一致，三件维护条件逐字原样，死代码删除无误伤。放行条件：R-1 归档前补齐主规范 delta；R-2 由主线程实跑一次 PG 用例或用 7.1 部署前后逐行对账兜底。

## 问题表

| 编号 | 级别 | 标题 | 位置 |
| --- | --- | --- | --- |
| R-1 | High | 6 份主规范仍把 `tag_quality_score` / `TagQualityScoreJob` 全量对账写成现行契约，本 change 无对应 delta | `openspec/specs/{tagging,analysis-pause-control,architecture-docs,scheduler-observability,api-docs,database-docs}/spec.md` |
| R-2 | Medium | 新任务唯一测试（PG）从未实跑，等价性只有阅读结论 | `job_topic_tag_maintenance_test.go:13,91` |
| R-3 | Medium | 「某步失败不中断」场景零覆盖（job 函数本体无测试） | `job_topic_tag_maintenance.go:23-26` |
| R-4 | Medium | 取消 PauseAware 是行为变化，未进部署影响说明 | `runtime.go:256-263` |
| R-5 | Low | NULL 分支无用例；孤儿清理成功不再打 Info 日志 | `job_topic_tag_maintenance.go:44-52` |
| R-6 | Low | 遗留死配置/死字段/文档小偏差 | 见下 |

### R-1 2026-12-15【High】主规范残留旧契约，缺 MODIFIED delta
- **状态**：待处理
- **位置**：`openspec/specs/tagging/spec.md:82,86`；`analysis-pause-control/spec.md:50`；`architecture-docs/spec.md:45-49`；`scheduler-observability/spec.md:10`；`api-docs/spec.md:24`；`database-docs/spec.md:19`
- **问题**：tagging 仍写「SHALL 在 TagQualityScoreJob 中全量对账 feed_count」，与新 spec「只更新变化行 + 任务更名」直接矛盾；analysis-pause-control 的 SHALL 覆盖清单仍含 `tag_quality_score`；architecture-docs 场景要求文档「exactly these 9 … tag_quality_score」，本 change 改完文档后该场景字面为假。proposal「Modified Capabilities」只列了 tag-matching。
- **证据**：`git grep -n -w -e TagQualityScoreJob -e tag_quality_score -- openspec/specs/` 命中上述 8 行；历史文档（`docs/v1.*`、`flow/scheduler.md:138` 变更溯源行）不算。
- **建议**：归档前补 delta：tagging（改名 + 只写变化行 + 归零分支）、analysis-pause-control（清单去掉旧任务，注明 `topic_tag_maintenance` 属维护类）、architecture-docs / scheduler-observability / api-docs / database-docs 同步名称；architecture-docs 顺手把清单对齐 `runtime.go` 实际注册项。

### R-2 2026-12-15【Medium】新任务的 PG 用例未实跑
- **状态**：待处理
- **位置**：`backend-go/internal/admin/scheduler/job_topic_tag_maintenance_test.go:13-15,91-93`；`internal/platform/testutil/testutil.go:220`
- **问题**：两个用例都依赖 testcontainers，`-short` 下 `SetupTestDB` 直接 skip；verify.md 自述「未跑非短测 PG 用例」，4.2 只跑了 `-short`。feed_count「变化行 + 归零」与原全量重算逐行等价目前**未实测**（我的阅读结论是等价，见重点看 2）。
- **证据**：quality-gate 与 design D5 命令都带 `-short`；verify.md 验证表「未跑全量测试、前端构建、非短测 PG 用例」。
- **建议**：负载 < 2.5 时跑一次 `GOMAXPROCS=2 go test -count=1 -run TestTopicTagMaintenance ./internal/admin/scheduler`（需 Docker），结果补进 verify.md；7.1 的部署前后导出对账仍是最终口径。

### R-3 2026-12-15【Medium】「某步失败不中断其余步骤」零覆盖
- **状态**：待处理
- **位置**：`job_topic_tag_maintenance.go:23-26,38-42,49-51`
- **问题**：spec 场景三没有自动化用例，verify.md 也没有手工验证记录；`TopicTagMaintenanceJob` 本体（recordError、继续下一步、Summary、Data 键名）完全没测到。
- **证据**：测试文件只调用 `reconcileTopicTagFeedCounts`；全仓无对 `TopicTagMaintenanceJob` 的引用（除 wire/runtime）。
- **建议**：补一个 PG 用例：`repository.Repo` 指向测试库，事务内 `DROP TABLE board_composition` 让第三步失败，断言 Data 含 `orphan_aux_error`、`feed_count_updated` 已写、返回 error 为 nil。

### R-4 2026-12-15【Medium】取消 PauseAware 是部署后行为变化
- **状态**：待处理
- **位置**：`backend-go/internal/app/runtime.go:256-263`（旧：`psched.PauseAware(admin.TagQualityScoreJob)`）
- **问题**：以前 analysis_paused 开启时三件维护整轮跳过（`pause.go:22-31` 直接返回 skipped），现在暂停期间照常跑。符合红线 7 与 D2，但 proposal「Impact / 部署」与 verify.md 都没写进「部署后影响」，用户看不到这条变化。
- **证据**：`git diff -- backend-go/internal/app/runtime.go` 第 260 行由 PauseAware 改为裸函数。
- **建议**：完工汇报「部署后影响」明示「暂停分析期间标签维护照常运行」；若用户希望暂停时连维护也停，需回到 PauseAware（方案分歧，交主线程确认）。

### R-5 2026-12-15【Low】NULL 分支无用例；孤儿清理成功不再打 Info
- **状态**：待处理
- **位置**：`job_topic_tag_maintenance.go:44-52,76-82`；`internal/platform/database/constraints_test.go:74`
- **问题**：`topic_tags.feed_count` 可空（notNull=false，默认 0），两条 SQL 的 `IS DISTINCT FROM` 能把 NULL 写成正确值，但夹具没有 NULL 用例。原实现清理成功时有 `Infof("cleaned up %d orphan auxiliary labels")`，新实现只剩 Summary。
- **证据**：`git show HEAD:…/job_tag_quality_score.go:52-55`；测试夹具 `FeedCount: 99/5/7` 无 NULL。
- **建议**：夹具加一行 `feed_count=NULL` 的 tag；恢复一行 Info 日志。

### R-6 2026-12-15【Low】遗留死配置 / 死字段 / 文档小偏差
- **状态**：待处理
- **位置**：`postgres_migrations.go:346-347`；`docs/reference/database/tables/embeddings.md:18`；`service/core/types.go:63`；`docs/reference/architecture/backend.md:254`；`proposal.md:30`
- **问题**：① `LoadClusterConfig` 删后，seed 键 `event_cluster_kw_min_overlap` / `event_cluster_sem_threshold` 无消费方，embeddings.md 仍写「当前仍 seed 的键」；② `core.TopicTag.IsLowQuality` HEAD 起就无人赋值、前端零引用，属同概念死字段；③ backend.md:254 同一行仍列已废弃 `preference_update`、缺 `preference_profile_update` / `rsshub_catalog_sync`，与 runtime.md「10 个调度器」不一致；④ proposal 写「接口响应少一个 quality_score 字段」——旧 DTO 字段从未赋值且带 omitempty，响应本来就不含。
- **证据**：`git grep -n IsLowQuality HEAD -- backend-go` 仅 types.go；`git grep -n QualityScore HEAD -- internal/tagmanagement` 无 DTO 赋值点。
- **建议**：① 只改文档标注「无消费方」，历史迁移不动；② 可顺手删字段或留档；③④ 改措辞。

## 重点看八项逐项结论

1. **三件维护原样**：通过。ref_count SQL（L28-34）、孤儿清理 WHERE 与参数（L45-48）与 HEAD 版逐字相同，顺序不变；feed_count 口径 `COUNT(DISTINCT a.feed_id)` + JOIN articles 不变。
2. **feed_count 只写变化行 + 归零**：阅读结论等价（未实测）。有联合集值变→语句 A 写；有关联值不变→跳过；无关联原值非 0 或 NULL→语句 B 归零；无关联原值 0→不动。原 SQL 对无关联行恒得 0，NULL 经 `IS DISTINCT FROM` 两边都归 0/写 c。列可空。测试覆盖前两态与「摘光归零」，缺 NULL。
3. **失败语义**：通过。单步失败 `Warnf` + `Data[<step>_error]` 后继续；JobResult 恒返 nil error（仅 DB 不可用返 error），与原实现一致、符合「松耦合 job 吞 error 记日志」；Summary/日志前缀已无 quality。注意：单步失败时任务状态仍是成功，只在 Data 可见——spec 选的就是「标明」，不算问题。
4. **注册**：通过。`runtime.go:256-263` 只注册 `topic_tag_maintenance`、3600s、无 PauseAware；`wire.go:147` 与 runtime 引用一致；全仓代码零 `tag_quality_score` / `TagQualityScoreJob`，残留只在 R-1 的主规范与历史文档；状态端点按 Registry 列任务（`scheduler_handler.go:141-143`），旧 `scheduler_tasks` 行不显示。
5. **死代码删除**：通过。`tag_clustering.go` 导出 `FindSimilarTagsByKeywordOverlap` / `ClusterUnclassifiedTags` / `ClusterUnclassifiedTagsWithConfig` / `ClusteringResult`，连同 `ClusterConfig` / `DefaultClusterConfig` / `LoadClusterConfig` / `FindSimilarTagsAmongSet` / `SimilarityEdge` 当前工作树零代码引用（只剩 docs/v1.x 历史）；四份被删测试只测被删函数；`models.TopicTag.QualityScore` 与列保留；DTO 去字段无序列化不对称（HEAD 起无赋值点，前端零 `quality_score`）。
6. **前端**：通过。`schedulerMeta.ts` 三处键一致，图标沿用 `mdi:tag-outline`（已在 `iconify-subset.json`），无新增图标；`abstractTags` / `types/topicTag` / `qualityScore` 全前端零引用；测试断言了新键的名称/图标/配色。
7. **文档**：通过。8 份文档改动只涉更名与「已冻结」；无「按频率、共现…计算质量分」现行描述残留；`topic-tags.md:24` 已标冻结；未带入其它会话内容（`ai-admin.md` 不在本 change 清单）。小偏差见 R-6③。
8. **写了但没生效**：未发现。wire 别名、Data 键名（`ref_count_error` / `feed_count_error` / `orphan_aux_error` / `feed_count_updated` / `orphan_aux_deleted`）与 verify.md 一致；两个用例均需 PG，`-short` 下本文件零执行（见 R-2）。

- 移交 ui-review：无。

## 整改处置

| 项 | 处置 |
| --- | --- |
| R-1 | 已补六份 MODIFIED delta。主规范命中 7 处能力，其中 tag-matching 是测试清单，已有 delta；另 6 项见下。 |
| R-2 | 已实跑临时 PG，4 项通过，Ryuk 自动回收。 |
| R-3 | 已补短测：SQLite 内存库缺两组计数表，调用 Job 本体，断言两个错误均记入 Data，最后仍删除 1 个孤儿。 |
| R-4 | 部署影响已记入 verify；proposal 已同步暂停行为变化。 |
| R-5 | PG 夹具将有关联的 feed_count 置 NULL，验证重算为 1；仅成功且删除数大于 0 时记 Info。 |
| R-6 | 删除唯一声明 IsLowQuality；embeddings.md 标明两项历史 seed 无读者，backend.md 改正任务名并补 RSSHub。proposal 已更正 DTO 措辞，说明见 verify，proposal 待同步。 |

待同步的 MODIFIED Requirements（本轮权限不含规划制品）：

- tagging / topic_tags.feed_count 周期对账：替换正文及场景中的旧 Job，保留去重和容错，注明只写变化行。
- analysis-pause-control / 暂停生效范围——分析类：移除质量分，明确标签维护不受暂停影响。
- architecture-docs / backend.md SHALL list all registered schedulers、api-docs / schedulers.md SHALL list all registered schedulers、scheduler-observability / 所有调度器持久化执行结果：按 Registry 更新清单和数量，替换旧任务为 topic_tag_maintenance。
- database-docs / DATA_LIFECYCLE.md SHALL NOT reference removed schedulers：保留手动 HardMergeTags，去掉质量分重算，列冻结、无消费方。
- proposal 的 Modified Capabilities 补上这六项。design D2/D3 与 topic-tag-maintenance 同步 ref_count 只写变化行和 ref_count_updated；场景：给定关联和计数均未变，再执行一次，对账更新 0 行。
