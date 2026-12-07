# 设计图

> `diagrams: full` —— 停 / 脉搏 / 日程三种效果各由哪个信号触发、落到哪个站的哪个部件，加上美术做厚与预算改写的先后，画出来才看得清对应关系。

## 1. 站级四态：停机朝灰、夜间朝蓝

```mermaid
stateDiagram-v2
    [*] --> 在流_白天
    在流_白天 --> 在流_夜间: 场景时刻进入夜（tint 偏蓝 + 窗灯亮 + 光晕开）
    在流_夜间 --> 在流_白天: 场景时刻回到昼

    在流_白天 --> 停机_白天: isPipelineHalted()=true（③④）<br/>或 capabilityState(feed_discovery)=unreachable（⑨）
    在流_夜间 --> 停机_夜间: 同上
    停机_白天 --> 在流_白天: 判据恢复（机构从停表处继续，不跳相位）
    停机_夜间 --> 在流_夜间: 判据恢复

    停机_白天 --> 停机_夜间: 场景时刻进入夜（灯仍灭、色仍去饱和）
    停机_夜间 --> 停机_白天: 场景时刻回到昼

    note right of 停机_白天
        停机 = 机构冻住 + 窗灯全灭（主信号）+ 去饱和 / 墨线转灰（辅）
        夜间 = 全场压暗 + 窗灯亮
        B 下夜间停机靠「灯灭」读，不靠褪色
    end note
```

## 2. 信号 → 站状态 → 部件（含四类降级旁路）

```mermaid
flowchart TD
    subgraph 输入["输入（既有，不新开端点）"]
        P["/api/poll 快照<br/>analysisPaused / aiHealthy / aiHealthRoutes<br/>tagQueue / embeddingQueue"]
        E["端点段<br/>ingestStats（近 24h 滚动）"]
    end

    P --> H{"isPipelineHalted()"}
    P --> D{"capabilityState(feed_discovery)"}
    P --> RT["deltaOf(completedToday)"]
    E --> RI["deltaOf(ingestStats.total)"]

    RT --> DG{"四类降级"}
    RI --> DG
    DG -->|"段缺失 / stale / 跨日清零 / 间隔过短"| KEEP["rate = null<br/>保持上一次倍率<br/>MUST NOT 判 0 速率或已清空"]
    DG -->|"正常"| RATE["速率 → 周期倍率<br/>clamp + EMA + 最小阈值"]

    H -->|"true"| STOP["停机态<br/>motion=halted / lamps=off / tone=desaturated"]
    H -->|"false"| RUN["在流态"]
    D -->|"unreachable"| STOP
    D -->|"reachable / unknown"| RUN
    KEEP --> RUN
    RATE --> RUN

    subgraph 站["逐站装配（十站矩阵）"]
        S34["③④ 打标车间 / 向量炉<br/>停机 + 脉搏"]
        S9["⑨ 订阅咨询处<br/>只有停机"]
        S2["② 抓取码头<br/>只有脉搏（入库速率）"]
        S1810["①⑧⑩ 阶段通断<br/>只清空下游（段二）"]
        S567["⑤⑥⑦ 无业务信号<br/>不动、不加动件"]
    end

    STOP --> S34
    STOP --> S9
    RUN --> S34
    RUN --> S9
    RUN --> S2
    RUN --> S1810
    RUN --> S567

    subgraph 部件["部件通道（只在状态翻转时写，每帧零写）"]
        C1["站级色系数<br/>顶点色 / 材质 uniform"]
        C2["窗灯 + 该站光晕开关位"]
        C3["机构 halt 位<br/>停表保留相位"]
        C4["机构周期参数"]
        C5["movers.setDensity(下游段)"]
    end

    S34 --> C1 & C2 & C3 & C4
    S9 --> C1 & C2 & C3
    S2 --> C4
    S1810 --> C5
```

## 3. 分段与依赖先后

```mermaid
flowchart LR
    subgraph 段一["段一（零依赖，可立即做）"]
        A1["美术做厚<br/>道路截面 / 树 / 窗进深 / 檐口 / 岸线"]
        A2["停机通道<br/>吃 isPipelineHalted() + capabilityState(feed_discovery)"]
        A3["脉搏机制<br/>吃 completedToday / ingestStats 增量"]
        A4["预算改写<br/>按站拆桶 + 动态件实例化 + 实测校准"]
    end

    subgraph 段二["段二（依赖 rework-home-flow-status 归档）"]
        B1["接阶段状态 → 弱表达（清空下游）"]
        B2["日程效果（⑧ next_run / isExecuting）"]
        B3["throughput_per_min 归一<br/>替换向量速率信号"]
    end

    A1 --> A4
    A2 --> A4
    A3 --> A4
    A4 --> B1
    B1 --> B2
    B1 --> B3

    F["rework-home-flow-status<br/>阶段状态真源"] -.->|"归档后"| B1
    G["R0 裁风格<br/>纸模加强 vs 半光照"] -.->|"只影响立体感与色板<br/>不影响信号→状态映射"| A1
```
