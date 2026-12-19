# fix-section-embedding-unmatched-lanes · 设计图

## 1. section 向量失败后的重试与降级路径

这张图回答：向量服务抖动时，日报生成「重试几次、等多久、什么时候放弃」，放弃后泳道归属和页面各自怎么走。

```mermaid
flowchart TD
  A[日报生成：逐 section 组装内容化文本] --> B[整份日报一次批量调用向量服务]
  B -->|成功且向量数齐全| C[写回 section 向量]
  C --> D[SaveReport 事务内泳道归属 L1 / L2 / L3]
  B -->|可重试错误 或 向量数不足| E{重试额度还有?}
  E -->|有| F[等待 2s / 6s<br/>上下文已取消则立即退出] --> B
  E -->|没有| G[error 日志：版块 / 尝试次数 / 受影响分区数]
  B -->|不可重试错误| H[warn 日志，不重试]
  G --> I[section 无向量 → unmatched → persistent_topic_id 为空]
  H --> I
  I --> J[阅读台：这些分区落「其他动态」]
  J --> K[正文顶部一条报告级提示 + 重新生成这天]
  J --> L[线索行：标记按钮禁用，title 说明；不再逐条写说明]
  K -->|用户确认重新生成| A
```

图不表达的约束：重试节奏的常量、`ProviderError.Retryable` 的判定实现、提示的具体文案与 token 取值——分别在 `design.md` D2 / D7 与 `ui-design.md`。

## 2. 无向量的分区为什么必然 unmatched（现状，不改）

这张图回答：为什么「向量一批失败」会直接变成「整份日报没有关心的话题」。

```mermaid
sequenceDiagram
  participant O as 日报 orchestrator
  participant V as 向量服务
  participant S as SaveReport 事务
  participant R as 阅读台
  O->>V: 批量 embed（全部 section）
  V--xO: 失败
  Note over O: 仅告警，section 向量保持为空
  O->>S: 保存 sections + 归属
  Note over S: 无向量 → planUnanchoredSection<br/>confidence = unmatched，topic = NULL
  S-->>R: 日报详情（分区无话题）
  Note over R: topic_status_at_report 为空 → 全部落「其他动态」<br/>线索行 topicId 为空 → 标记禁用
```

图不表达的约束：这一段是既有行为，本 change 不修改；本 change 只在上图的「失败」处加入重试，并在阅读台加一条报告级提示。
