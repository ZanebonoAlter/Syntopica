# Design Diagram · 失效引用的自愈

## 图 1 · 一条留痕怎么变成「看不见也剔不掉」的雷

这张图回答什么问题：为什么「日报重跑」和「改首义」这两件各自正常的事凑在一起，会让用户在泳道工作面里卡死。

```mermaid
sequenceDiagram
    autonumber
    participant D as 日报生成（SaveReport）
    participant DB as daily_report_sections
    participant T as topic_anchor_overrides（留痕）
    participant R as GET /topics/:id/anchor
    participant F as 前端工作面（useLaneCorrection）
    participant W as PATCH /topics/:id/anchor

    D->>DB: 同日重跑：DELETE 旧小节（9931…）
    D->>DB: INSERT 新小节（新 id 10070…）
    Note over D,DB: 小节 id 不稳定：旧 id 永久作废

    F->>R: 读首义基线
    R->>T: 取最新留痕 input_summary（含 9931）
    R-->>F: section_ids 含 9931（未剔除）
    Note over R,F: 现状：读端点不识别失效引用

    F->>F: anchorNodes 渲染：查不到标题 → continue
    Note over F: 失效节点在界面上隐形，预勾集里却还在

    F->>W: 提交草稿（section_ids 原样含 9931）
    W->>DB: WHERE id IN (…, 9931)
    DB-->>W: 查不到 9931
    W-->>F: 400「节点 9931 不存在」
    Note over F: 失败项留在草稿里，永远重试同一个死 id
```

图不表达的约束：图只画首义一条路；归属变更（单节点 `PATCH /sections/:id/assignment`）走的是另一条 4xx 路径，图 2 里单独画它的分支；表结构与外键情况见 design.md 的 Context。

## 图 2 · 一个 section id 进来之后，系统怎么判它是什么

这张图回答什么问题：修复后，「引用老化」与「用户选错」在读、写、界面三层分别怎么分流。

```mermaid
flowchart TD
    A[section id 进入系统] --> B{小节行现在还在吗}

    B -- 还在 --> C{属于本版块吗}
    C -- 是 --> D{有可用向量吗}
    D -- 是 --> E[参与聚合 · 写入首义]
    D -- 否 --> F[致命：无可用向量 · 整单拒绝 4xx]
    C -- 否 --> G[致命：不属于当前版块 · 整单拒绝 4xx]

    B -- 不在了 --> H[失效引用 · 剔除并回报]
    H --> I{剔除后还有样本吗}
    I -- 有 --> E
    I -- 没有 --> J[致命：所选节点已全部失效 · 4xx 可读拒绝]

    H -. 回报 .-> K[dropped_section_ids]
    K -. 读端点也剔除 .-> L[section_ids 只含有效节点]
    L -. 界面可见 .-> M[弹窗失效节点区 + 一键剔除]
    M -. 草稿 .-> N[保存时不再提交失效 id]
    K -. 留痕 .-> O[新留痕只记实际参与聚合的 id]
```

图不表达的约束：图不画向量维度不一致的分支（与「无可用向量」同样致命）；不画手动建泳道复用同一校验的路径（行为一致，见 design.md 的 D10）；不画前端「已读到的节点清单」这类启发式依据（已明确否决，见 design.md 的 D7）。
