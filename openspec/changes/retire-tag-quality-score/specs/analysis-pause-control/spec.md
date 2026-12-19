## MODIFIED Requirements

### Requirement: 暂停生效范围——分析类
当 analysis_paused 为 true 时，分析类调度任务的 JobFunc SHALL 在每次 tick 自检并直接返回、不 lease 新任务，覆盖：content_completion、daily_report、board_upgrade_suggest、lifeline_weekly、lifeline_monthly、lifeline_yearly。tag worker 池（TagQueue、EmbeddingQueueWorker、MergeReembeddingQueueWorker）SHALL 不消费各自队列。

firecrawl（正文抓取）SHALL NOT 属于分析类管制（见「入库与维护类不受暂停影响」）；其抓取完成的下游影响 SHALL 仅限于落库 firecrawl 状态位与入队后续任务，下游 LLM 消费方（tag worker、content_completion）在暂停期间 SHALL NOT 被触发发起任何 LLM 调用。

#### Scenario: 暂停时调度任务不 lease
- **WHEN** analysis_paused 为 true 且 content_completion 调度器触发 tick
- **THEN** 该 tick 不从队列 lease 任何任务，直接返回 skipped 结果

#### Scenario: 暂停时 tag worker 不消费
- **WHEN** analysis_paused 为 true
- **THEN** TagQueue 不 lease tag_jobs，EmbeddingQueueWorker 不 lease embedding_queues

#### Scenario: 暂停时 firecrawl 的下游不触发 LLM
- **GIVEN** analysis_paused 为 true，某文章 firecrawl 抓取完成且所属 feed tagging_enabled=true
- **WHEN** 抓取完成事件处理
- **THEN** 该文章 tag_jobs 照常入队（pending 等待），SHALL NOT 因此发起任何 LLM 调用；恢复后由 worker 按消费顺序消化

#### Scenario: 暂停时标签维护照常执行
- **WHEN** analysis_paused 为 true 且 `topic_tag_maintenance` 调度器触发 tick
- **THEN** 三件维护（auxiliary ref_count 对账、`topic_tags.feed_count` 对账、孤儿 auxiliary 标签清理）照常执行并返回成功；该任务不调用任何 LLM，不属于分析类管制
