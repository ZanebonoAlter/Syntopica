# 设计图 — externalize-toolchain-commands

## 图 1：一回合门禁的分流与共享骨架

这张图回答：哪些段是 legacy / 配置化各自独有的，哪些段是两条路径共用的（改共用段会同时影响 Syntopica 现状）。

```mermaid
flowchart TD
    A[turn_end] --> B{子线程 / 无代码工具且无粘性?}
    B -- 是 --> Z[返回]
    B -- 否 --> C[拍 git 快照 + 读 profile]
    C --> D{profile 模式或命令集身份变了?}
    D -- 是 --> D1[清 sticky / reports / gateOkStates / toolchain 缓存]
    D1 --> E
    D -- 否 --> E{frontendRoot 为 null?}
    E -- 是 --> E1[清前端侧全部粘性]
    E1 --> F
    E -- 否 --> F{qualityGate 节存在?}
    F -- 否（legacy） --> L1[触发: .go / 非 .md 正则]
    F -- 是（configured） --> G1[触发: trigger 编译匹配]
    L1 --> H
    G1 --> H[侧入选 = 触发命中 或 该侧有粘性<br/>侧归属查 sideOfStickyKey]
    H --> I{两侧都不入选?}
    I -- 是 --> Z
    I -- 否 --> J{requires 可达?<br/>legacy: go+golangci-lint / pnpm}
    J -- 否 --> J1[整侧 fail-open + toolchain-down]
    J1 --> K
    J -- 是 --> K[抢锁 gate:side[+side]]
    K -- 占用 --> K1[policy gate-lock-held] --> Z
    K -- 得锁 --> M
    L2[legacy 执行:<br/>bash -c GOMAXPROCS=2 …<br/>cmd.exe /C cd /d …] -.仅 legacy.-> M
    G2[configured 执行:<br/>argv + cwd + env 直接 spawn<br/>selector 走 bash -c] -.仅 configured.-> M
    M[逐条: 预算检查 → 执行 → extractFailurePaths<br/>→ 归属 mine/foreign/mixed → gateLog] --> N{失败且属于本会话?}
    N -- 是 --> O[sticky.add label]
    N -- 否 --> P
    O --> P[释放锁]
    P --> Z
```

图不表达的约束：`gateLog` 的 `$.cmd` 在两条路径下都是 label，payload 字段集相同；`toolchain-down` 的落账点两条路径复用同一处（源码里 `logPolicyDecision(` 仍恰九处）。

## 图 2：命令身份与三张状态表

这张图回答：`id` / 侧 / `label` / `argv` 各自管什么，为什么改 label 等于断历史、改 argv 不断。

```mermaid
classDiagram
    class GateCommand {
        +side backend|frontend
        +id string
        +kind lint|vet|build|test|typecheck
        +label string
        +argv string[]
        +cwd string
        +timeoutMs number
    }
    class StickyMap {
        key: label
        value: 失败状态
    }
    class ReportMap {
        key: label
        value: fp rounds foreign mixed
    }
    class GateOkStates {
        key: label
        value: 采样状态
    }
    class Ledger {
        kind: gate.check
        payload.cmd: label
        payload.ok ms diag ownership
    }
    class LabelSide {
        label -> side
    }
    GateCommand --> LabelSide : 登记时写入
    LabelSide ..> StickyMap : sideOfStickyKey 查表
    GateCommand ..> StickyMap : 失败时以 label 写入
    GateCommand ..> ReportMap : 外部/混合失败以 label 写入
    GateCommand ..> GateOkStates : 采样以 label 读写
    GateCommand ..> Ledger : gateLog(label)
    Ledger --> Downstream[harness-retro / gate-status 按 cmd 分组]
```

图不表达的约束：legacy 模式下 `LabelSide` 不存在，`sideOfStickyKey` 直接等价旧规则（`pnpm lint` → 前端，其余后端）；配置化模式下跨侧 label 重复者丢弃，未知 label 不唤醒任何侧。
