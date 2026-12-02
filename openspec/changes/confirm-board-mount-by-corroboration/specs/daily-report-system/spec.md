## Purpose

日报 Step1 的 board 通道只收 confirmed 对的 event 标签，使 tentative 文章不进当日日报；lane 召回通道不受影响。

## MODIFIED Requirements

### Requirement: 日报生成编排流水线

系统 SHALL 提供 `GenerateDailyReport(ctx, boardID, date)` 编排函数，按顺序执行：收集板内事件标签 → 质量筛选 → 去重 → LLM 分组(带组数限制) → 查询昨日日报 → 并行生成(Call C×K) → **泳道内主题分桶**（见「泳道内主题分桶」需求；未达阈值或分桶失败时保持单 section） → section 内容化 embedding 生成（文本来源见 section-content-embedding 能力，基于该 section 所聚 tag 的 label/description/代表文章摘录，而非 cluster_label 标题文本；分桶产出的每条 section 以其自身桶内 tag 计算 embedding） → 同日 section 两阶段合并（分桶产出的兄弟 section 之间 SHALL NOT 合并） → **Watch 物化追加**（keyword_topic / sentence_topic 物化轨按 watch-materialized-topic 能力产出追加 section；任一关注的物化失败 SHALL 降级跳过，SHALL NOT 阻断流水线） → section embedding 匹配写入关系表 → 组装 BoardDailyReport + DailyReportSection(含 best_tier/avg_score) → SaveReport → 有界尽力归属 → 跨期去重 → 热度候选 → highlights → 同步写入 title/summary。生成 SHALL 通过 goroutine 异步执行。

Step1 `collectBoardTags` 的 board 通道（`topic_tag_board_labels ⋈ article_topic_tags ⋈ articles`，category=event）SHALL 只计入**confirmed** 对的文章（确认状态口径见 tag-matching「文章级确认状态派生」）：即该 event 标签以多锚点规则（`composite_hit` / `direct_hit` / `hit_rate`）挂载到该版块，**或**该文章另有 ≥1 个标签（任意类别）挂载到同一版块。tentative 对的文章 SHALL NOT 计入 `article_count`。lane 召回通道（不走 `topic_tag_board_labels`）口径不变。

物化追加的 section SHALL NOT 参与同日合并，SHALL NOT 参与 section 关系计算。

流水线 SHALL NOT 执行 thread 级别的 tag 交集匹配或 prev_thread_id 赋值。

#### Scenario: 完整流水线执行

- **WHEN** 触发 SemanticBoard #5 在 2026-05-25 的日报生成
- **THEN** 系统 SHALL 按序执行：收集标签 → 质量筛选 → 去重 → LLM分组 → 查询昨日日报 → 并行生成(Call C×K) → 泳道内主题分桶 → 内容化 embedding 生成 → 同日合并 → Watch 物化追加 → section embedding 匹配写入关系表 → SaveReport → 有界尽力归属 → 跨期去重 → 热度候选 → highlights → title/summary → 既有完成终态

#### Scenario: 物化失败不阻断流水线

- **GIVEN** board #5 有一个 active 的 sentence_topic 关注
- **WHEN** 该关注的辅助标签检索在生成中失败
- **THEN** 系统 SHALL 跳过该关注的当期物化并记录日志，日报 SHALL 正常完成并保存，status SHALL NOT 为 failed

#### Scenario: 生成失败

- **WHEN** 正文关键步骤不可恢复地失败（不含本需求明确的归属/去重/重点降级）
- **THEN** 系统 SHALL 设置 status="failed"，保留已完成的中间结果（raw_clusters 等），WS 广播失败状态

#### Scenario: 分桶失败不阻断流水线

- **GIVEN** 某聚类达到分桶阈值
- **WHEN** 分桶的两个 LLM 阶段任一失败或返回非法 JSON
- **THEN** 系统 SHALL 记录 warn 日志并保持该聚类为单 section（`bucket_index=0`、`bucket_title=NULL`），日报 SHALL 正常完成，status SHALL NOT 为 failed

#### Scenario: 归属失败标签回退仍出报告
- **WHEN** 归属报错，且本期有标签事实、标签模式 LLM 返回合法非空重点
- **THEN** 报告 SHALL 正常完成并保存非空重点，story_id SHALL 为空，title/summary SHALL 取首条重点，SHALL NOT 额外调用故事模式

#### Scenario: 归属超时不迟到写入
- **WHEN** 归属依赖阻塞到 60s 预算耗尽
- **THEN** SHALL 取消归属后继续标签回退，SHALL NOT 在取消后提交新的归属写入，正文 SHALL 保留

#### Scenario: 同板同日重建可重算
- **WHEN** 相同证据、截止时刻与固定模型响应下同板同日重建两次
- **THEN** SHALL 仅保留一份报告、本轮线程及同一候选/重点结果，无累计 signals/旧 highlights，迟到上一轮最终写入 SHALL 被修订条件拒绝

#### Scenario: tentative 文章不进日报

- **WHEN** 版块 B 当日有 event 标签 X 以 max_sim 挂载（aux_hits=1），其 3 篇文章都只有 X 一个标签挂到 B
- **THEN** Step1 board 通道 SHALL 不收 X，`article_count` 不计这 3 篇

#### Scenario: confirmed 文章照常进日报

- **WHEN** event 标签 Y 以 hit_rate 挂载到 B，文章有 5 篇
- **THEN** Step1 board 通道 SHALL 收 Y，`article_count`=5

#### Scenario: 混合文章集

- **WHEN** event 标签 Z 以 max_sim 挂载到 B（aux_hits=1），5 篇文章中 2 篇另有 keyword 标签挂到 B
- **THEN** Step1 SHALL 按 confirmed 对收 Z，`article_count`=2

#### Scenario: lane 召回不受影响

- **WHEN** 标签 W 仅由 lane 召回通道进入 Step1
- **THEN** W 的收录与 `article_count` SHALL 与改动前一致
