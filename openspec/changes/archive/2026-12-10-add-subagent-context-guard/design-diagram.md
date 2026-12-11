# 决策图

> 事实来源：本 change 的 `proposal.md`、`design.md` D1–D7、`specs/subagent-context-guard/spec.md`。

## 1. 一轮结束时提醒投不投

这张图回答：**子线程某一轮结束时，这条提醒为什么投、为什么不投**。它不表达阈值的具体数值与文案内容。

```mermaid
flowchart TD
    A["子线程 turn_end"] --> B{"是子线程会话?"}
    B -- 否：主线程 --> X0["不处理"]
    B -- 是 --> ID{"拿得到会话 id?"}
    ID -- 否 --> X0
    ID -- 是 --> DN{"本进程已处理过<br/>这个会话?"}
    DN -- 是 --> X0
    DN -- 否 --> D{"本轮有工具结果?"}
    D -- 否：正在收工 --> X1["不打扰<br/>（也不多起一轮）"]
    D -- 是 --> E{"阈值已关闭?<br/>（配置 ≤ 0 / 环境开关）"}
    E -- 是 --> X0
    E -- 否 --> F{"token 数可得?<br/>且 > 有效阈值?"}
    F -- 否 --> X0
    F -- 是 --> H{"会话历史里<br/>已有本提醒?"}
    H -- 是 --> X2["标记处理完<br/>熔断计数归零"]
    H -- 读不到 / 否 --> FU{"已发未落盘的条数<br/>达到熔断上限 3?"}
    FU -- 是 --> X0
    FU -- 否 --> M["先标记本会话处理完"]
    M --> I["steer 一条提醒<br/>+ 记一条 policy.decision"]
    I --> P["下一轮开始前落盘为会话条目"]

    style I fill:#fff3cd
    style X1 fill:#d4edda
    style X2 fill:#d4edda
```

**图不表达的约束**：提醒绝不阻断或中断子线程；扩展任一环节异常都不改变子线程的执行结果。

## 2. 为什么不会变成 steer 风暴

这张图回答：**哪些情况会让「只发一次」失守，三道闩各挡哪一种**。它不表达熔断上限的具体数值是怎么选的。

```mermaid
flowchart LR
    subgraph 失守途径
        S1["压缩之后<br/>旧提醒离开模型上下文"]
        S2["扩展 reload / 会话 resume<br/>进程内标记清空"]
        S3["会话 id 每轮都变<br/>进程内标记对不上"]
        S4["提醒没落盘<br/>或历史读不到"]
    end
    subgraph 三道闩
        L1["① 会话历史里有提醒条目<br/>（只增不删，整条命有效）"]
        L2["② 进程内：先标记后投递<br/>（同一会话不再发）"]
        L3["③ 熔断：同时未确认的投递<br/>满 3 条即停手<br/>（按会话计，互不串味）"]
    end
    S1 --> L1
    S2 --> L1
    S3 --> L1
    S4 --> L2
    S4 --> L3

    style L1 fill:#d4edda
    style L2 fill:#d4edda
    style L3 fill:#fff3cd
```

**图不表达的约束**：拿不到会话 id 时直接不发；三道闩任一说「不发」就不发；熔断额度随会话确认落盘或该会话 run 结束而释放（review R-3 已把进程级单一计数改成按会话计）。

## 3. 提醒到达子线程的时序

这张图回答：**在 `turn_end` 里发的 steer，为什么能赶在下一次模型调用之前被读到**。它不表达 pi 内部其余的生命周期事件。

```mermaid
sequenceDiagram
    participant L as agent 循环
    participant E as subagent-context-guard
    participant S as 会话历史
    participant M as 模型
    L->>L: 本轮工具结果写入会话
    L->>E: finishTurn → turn_end 边界
    E->>S: 查历史里有没有本提醒
    S-->>E: 没有（首次）
    E->>E: 标记 + 熔断计数 +1
    E-->>L: sendMessage(deliverAs=steer)
    L->>L: 排空 steer 队列（紧接着 finishTurn）
    L->>S: 提醒落盘为 custom_message 条目
    L->>M: 下一次模型调用（提醒已在上下文里）
    L->>E: 下一轮 turn_end
    E->>S: 查历史
    S-->>E: 有 → 不再发
    Note over L,E: 依据 pi-coding-agent 1.8.0：agent-session.js 挂边界于 finishTurn 并在 message_end 落盘，agent-loop.js 其后取 steer
```

**图不表达的约束**：升级 pi 后这段顺序需重新核实一次。
