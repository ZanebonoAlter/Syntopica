## ADDED Requirements

### Requirement: 标签维护任务承载三件周期维护

系统 SHALL 注册调度任务 `topic_tag_maintenance`（间隔 3600 s，由 scheduler.Registry 自动发现），按固定顺序执行：① auxiliary 标签 `semantic_labels.ref_count` 对账；② `topic_tags.feed_count` 重算；③ 清理孤儿 auxiliary 标签（条件与原实现一致）。ref_count 对账与 feed_count 重算 MUST 只更新值发生变化的行（无任何关联的标签 feed_count 归零）。任务 MUST NOT 调用 LLM，MUST 受 analysis_paused 总闸之外（维护类不受影响）。某一步失败 SHALL 记日志并在任务结果中标明，不吞掉也不中断其余步骤；`feed_count` 重算 MUST 只更新值发生变化的行。任务清单 MUST NOT 在 handler 维护第二份 descriptor。

#### Scenario: 三件维护结果与原实现一致

- **WHEN** 在同一数据上先后运行原 `tag_quality_score` 的三件维护与新任务
- **THEN** 每个标签的 `feed_count`、每个 auxiliary 标签的 `ref_count`、孤儿标签删除集合逐一相同

#### Scenario: 未变化的行不写盘

- **WHEN** 两次运行之间没有新增文章与标签关联
- **THEN** 第二次运行对 `topic_tags` 更新 0 行，`updated_at` 不变

#### Scenario: ref_count 未变化则不写

- **WHEN** 两次运行之间 `topic_tag_semantic_labels` 没有变化
- **THEN** 第二次运行 `ref_count_updated=0`，`semantic_labels` 没有行被重写

#### Scenario: 某一步失败不中断其余步骤

- **WHEN** ref_count 对账出错
- **THEN** 任务结果标明该步失败、继续执行 feed_count 重算与孤儿清理，日志有 WARN

### Requirement: 标签质量分不再计算

系统 SHALL NOT 再计算或写入 `topic_tags.quality_score`；列与历史值保留不动，文档标明「已冻结、无消费方」。代码库 MUST NOT 保留只服务于质量分的死代码（无调用方的聚类入口、无调用方的前端映射）。

#### Scenario: 调度器不再注册质量分任务

- **WHEN** 服务启动
- **THEN** Registry 中没有 `tag_quality_score`，存在 `topic_tag_maintenance`

#### Scenario: 冻结不影响用户可见行为

- **WHEN** 部署后浏览标签、版块、日报等页面
- **THEN** 与部署前一致（没有任何页面读取 `quality_score`）
