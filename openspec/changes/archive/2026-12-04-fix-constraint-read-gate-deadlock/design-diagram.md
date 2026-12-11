# design-diagram · fix-constraint-read-gate-deadlock

## 死锁成因（现状）

```mermaid
flowchart TD
    A["agent read 三份 flow 文档<br/>ts = 16:33Z"] --> B["事实库写入 constraint.read<br/>（会话级幂等：同一会话+文档+change 只记一条）"]
    B --> C["归档前 40 秒：stage.md 翻成 verify<br/>→ 产生首条也是唯一一条 implementation 族 stage.set<br/>ts = 01:21:11Z"]
    C --> D["归档门禁跑 constraint-read-trace.sh<br/>窗口起点 = 首条 implementation 族 stage.set 的 ts"]
    D --> E["窗口 = 01:21:11Z ~ 01:21:32Z<br/>（只有 21 秒）"]
    E --> F["三份文档的 ts（16:33Z）落在窗外<br/>→ 判未读 → 归档 block"]
    F --> G["门禁提示：读对应 flow 文档后重跑本脚本"]
    G --> H["agent 照提示重读"]
    H --> I["logConstraintRead 命中已有行<br/>→ return true，不新增、不刷新 ts"]
    I --> J["再跑门禁：窗口更短 → 仍判未读<br/>本会话内永久不可达"]
    J --> K["唯一出路：换会话 / 手改事实库 / --force"]
```

## 修完之后的路径（A 记账补记 + B 窗口起点回退 + D 未读诊断）

```mermaid
flowchart TD
    A["agent read 某 flow 文档"] --> B{"该 (会话, change, 文档)<br/>已有记账行？"}
    B -- "没有" --> C["追加首行 constraint.read"]
    B -- "有，且 ts 在窗内" --> D["维持幂等：return true（不新增）"]
    B -- "有，但 ts 早于实现期窗起点<br/>（该 change 有 implement 档标记）" --> E["追加新行（新 ts 落在窗内）<br/>既有行不动、不改、不删"]
    C --> F["门禁重跑：证据命中 → 放行"]
    E --> F
    D --> F
    B -- "有，但 ts 早于起点<br/>（该 change 无 implement 档标记）" --> G["维持幂等（无窗口概念）<br/>读侧窗口 = 生命周期起点，几乎接受一切读账"]
    G --> F
```

## 窗口起点（D3 / D4 / D8 / D9）

```mermaid
flowchart TD
    S["算实现期窗起点"] --> Z{"实例边界 = 该 change 名最近一次<br/>change.archive 的 ts？"}
    Z -- "有（同名 change 复用）" --> Z1["旧实例的阶段标记与读账行<br/>一律不参与本实例计算"]
    Z -- "无" --> Z2["无边界，全时段参与"]
    Z1 --> A
    Z2 --> A
    A{"本实例内存在 stage 值**精确**等于<br/>implement 的 stage.set？"}
    A -- "有" --> B["起点 = 本实例内 implementation 族<br/>（implement/verify/archive）最早一条的 ts<br/>（窗口收窄，规划期读取不算证据）"]
    A -- "没有（只有 verify/archive，或无 implementation 族）" --> C["起点 = 生命周期起点<br/>created:零点 与 目录 mtime 取更早者<br/>（不收窄：归档前才翻 verify 的 change<br/>窗口不再缩成几十秒）"]
    B --> D["终点 = 当前时刻（按秒比较，同秒内记的行算窗内）"]
    C --> D
```

## 事实库事件形态（补记前后）

```mermaid
erDiagram
    SESSION ||--o{ CONSTRAINT_READ : "会话内去重（窗外时补记）"
    CHANGE ||--o{ CONSTRAINT_READ : "归属 change 才是证据"
    CHANGE ||--o{ STAGE_SET : "implementation 族决定窗口起点"
    CHANGE ||--o{ CHANGE_ARCHIVE : "同名复用的实例边界"
    SESSION {
        string id
    }
    CONSTRAINT_READ {
        int id PK
        string ts
        string session_id FK
        string change FK
        string path
    }
    STAGE_SET {
        int id PK
        string ts
        string change FK
        string stage
    }
    CHANGE_ARCHIVE {
        int id PK
        string ts
        string change FK
    }
```
