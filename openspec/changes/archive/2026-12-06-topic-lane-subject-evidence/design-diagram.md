# 设计图

本文件为 `topic-lane-subject-evidence` 的结构图集合，非 schema 制品。

## 图 1：现状归属链路与三个漏点

图中的问题是：一条新闻从「当天标签池」到「落进某条泳道的日报段落」，中间经过哪些放行点，哪些放行点没有复核？

```mermaid
flowchart TD
    A["当天全部 event 标签<br/>（不限版块）"] --> B["collectBoardTags<br/>按本版块挂载取候选"]
    A --> C["collectLaneRecalledTags<br/>全量标签池召回"]

    B --> D["标签质量筛选"]
    C --> D

    D --> E["BucketTagsByCentroid<br/>按到最近泳道质心的距离分桶"]

    E -->|"d < 0.18"| L1["L1 直挂<br/>不调 LLM"]
    E -->|"0.18 - 0.30"| L2["L2 交 LLM 裁决"]
    E -->|"d > 0.30"| L3["L3 新叙事"]

    L1 --> G["assembleLaneGroups<br/>标签级分组 → 段落"]
    L2 --> G
    L3 --> G

    G --> H{"存在 required 约束?"}
    H -->|"有"| I["ApplyLaneConstraintGate<br/>AND 全腿覆盖"]
    H -->|"无"| J["通过"]
    I -->|"违例"| K["降级 / 丢弃"]
    I -->|"满足"| J

    J --> P["planTopicAssignments<br/>信任 MatchedTopicID"]
    P --> Q["SaveReport"]
    Q --> R["RefreshBoardCentroids<br/>质心 = 0.5×首义 + 0.5×最近30段均值"]
    R -.->|"次日反馈"| E

    style C fill:#ffe9e9,stroke:#c00
    style L1 fill:#ffe9e9,stroke:#c00
    style P fill:#ffe9e9,stroke:#c00
```

图不表达的约束：图中阈值 0.18 / 0.30 与 α=0.5 是当前默认值，可按泳道或配置覆盖；跨版块排他判定（`bestOther - own < 0.3`）未画出，它在标签质量筛选之后、分桶之前生效。

## 图 2：一个标签如何把整段拖进泳道

图中的问题是：段落自身与泳道质心的距离，在归属判定中是否被使用？

```mermaid
flowchart LR
    subgraph TAGS["某天的段：泛 AI 工具动态（24 个标签）"]
        t1["OpenAI 新模型<br/>d = 0.108"]
        t2["Codex Remote<br/>d = 0.136"]
        t3["T3 Code<br/>d = 0.31"]
        t4["Spring AI 维护<br/>d = 0.38"]
        t5["其余 20 个标签<br/>d 均 > 0.2"]
    end

    t1 -->|"d < 0.18 命中 L1"| M["段落获得<br/>MatchedTopicID = 2888"]
    t2 --> M
    t3 --> M
    t4 --> M
    t5 --> M

    M --> R{"读取段落自身<br/>到质心距离"}
    R -->|"0.072：无人读取"| OUT["整段 24 标签<br/>一起进泳道"]

    style t1 fill:#fff3cd,stroke:#c90
    style R fill:#ffe9e9,stroke:#c00
    style OUT fill:#ffe9e9,stroke:#c00
```

图不表达的约束：距离数值取自本机生产数据（section 10192），不同日期的段落分布不同；图中未画出 L2 裁决分支，L2 命中同样会把 `MatchedTopicID` 写到段上。

## 图 3：建议的证据分层与降级落点

图中的问题是：如果归属需要同时回答「像不像」和「讲的是谁」，两类证据如何合并，判定不通过的内容去哪里？

```mermaid
flowchart TD
    A["候选段（N 个标签）"] --> V["证据一：向量距离<br/>圈定范围"]
    A --> S["证据二：标签文字主体占比<br/>认主角"]

    V --> V1{"最近标签 d<br/>< 该泳道阈值"}
    S --> S1{"提到主体的标签占比"}

    S1 -->|">= 高阈值"| OK1["主体成立"]
    S1 -->|"0 < 占比 < 高阈值"| OK2["主体弱：看段标题是否点名"]
    S1 -->|"= 0"| NO1["不是本泳道的新闻"]

    OK1 --> DEC{"两路合并"}
    OK2 --> DEC
    NO1 --> DEC
    V1 --> DEC

    DEC -->|"向量像 + 主体成立"| IN["进泳道"]
    DEC -->|"向量像 + 主体弱但标题点名"| IN
    DEC -->|"向量像 + 主体为 0"| L3["转 L3 新叙事<br/>（离泳道，但不丢）"]
    DEC -->|"向量不像"| L3

    IN --> EX{"段落级复核"}
    EX -->|"通过"| SAVE["落库"]
    EX -->|"不通过"| L3

    style S fill:#e7f7e7,stroke:#2a2
    style S1 fill:#e7f7e7,stroke:#2a2
    style L3 fill:#eef,stroke:#66a
```

图不表达的约束：主体占比阈值与向量阈值都需在真实数据上扫定，图中不写具体数值；不可判情况（跨向量空间、无标签）一律放行，该规则未画进分支；别名表（中文别称、型号前缀）如何生成也未画。
