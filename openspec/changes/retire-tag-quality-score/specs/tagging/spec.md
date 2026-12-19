## MODIFIED Requirements

### Requirement: topic_tags.feed_count 周期对账

<!-- from: tagging-domain (2026-05-13 backend-package-restructure) -->

系统 SHALL 在 `topic_tag_maintenance`（周期调度）中对 `topic_tags.feed_count` 执行对账：将 feed_count 重算为 `COUNT(DISTINCT articles.feed_id)`（经 `article_topic_tags` 关联），**只更新值发生变化的行**；已无任何文章关联的标签 SHALL 归零。对账失败 SHALL 记录 warning 日志、在任务结果中标明且不中断 job 其余步骤，与同任务内 auxiliary ref_count 对账的容错模式一致（ref_count 对账同样只写变化行）。

#### Scenario: 打标漂移后被对账修正
- **WHEN** 新文章打标使某 tag 实际 distinct feed 引用数为 5，而 `topic_tags.feed_count` 仍为旧值 3
- **THEN** 下一次 `topic_tag_maintenance` 运行后该 tag 的 `feed_count` 为 5

#### Scenario: 无引用标签对账为零
- **WHEN** 某 tag 的所有 article 关联被清除（如 hard merge 后残留）
- **THEN** 对账后该 tag 的 `feed_count` 为 0

#### Scenario: 对账失败不中断 job
- **WHEN** feed_count 对账 SQL 执行失败
- **THEN** job 记录 warning 日志、在 Data 中写入 `feed_count_error`，并继续执行后续步骤（孤儿 auxiliary 清理等），job 不返回失败

#### Scenario: 未变化的行不写盘
- **WHEN** 两次 `topic_tag_maintenance` 运行之间没有新增文章与标签关联
- **THEN** 第二次运行 `feed_count_updated=0`、`ref_count_updated=0`，`topic_tags` 与 `semantic_labels` 没有行被重写
