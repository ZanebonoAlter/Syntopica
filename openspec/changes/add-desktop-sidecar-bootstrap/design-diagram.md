# add-desktop-sidecar-bootstrap 设计图

> 回答的问题：壳拉起后端这条链上，谁先谁后、每一步失败走哪。决策正文见 `design.md`，图不替代 Decision 三行。

## 图 1：本地模式启动与关窗时序

这张图回答什么问题：壳 spawn sidecar 之后，窗口什么时候显示、关窗时谁先退。

```mermaid
sequenceDiagram
    autonumber
    participant U as 用户
    participant S as 壳（Tauri）
    participant B as sidecar（Go server）
    participant PG as PostgreSQL
    U->>S: 启动壳（--local）
    S->>S: 建隐藏窗口（主题底色）
    S->>B: spawn（SERVER_LISTEN_ADDR=127.0.0.1:0，SYNTOPICA_PARENT_PID=壳pid）
    B->>PG: 连接数据库（失败则非零退出）
    B->>B: net.Listen + Serve（就绪门：只放行 /health 与 /admin/shutdown）
    B-->>S: stdout {"event":"listening","port":N}
    B->>PG: 迁移（版本化 + AutoMigrate）
    B->>B: 域初始化 → StartRuntime（注册 job、起 worker）
    B->>B: 置 ready（撤销就绪门）
    B-->>S: stdout {"event":"ready","port":N,"stages":{...}}
    S->>S: navigate(http://127.0.0.1:N/) → show
    U->>S: 关窗
    S->>S: prevent_close + 隐藏窗口
    S->>B: POST /admin/shutdown（环回 + JSON）
    B-->>S: 200 {"accepted":true}
    B->>B: 四步关停序列（once）→ 退出码 0
    S->>S: 等子进程 ≤20s，超时 SIGKILL 进程组 → app.exit
```

图不表达的约束：就绪门对业务路径的 503 细节、stdout 非事件行的处理、父进程监视的触发路径（见图 3）。

## 图 2：壳侧失败分支

这张图回答什么问题：sidecar 启动超时、提前退出、运行中退出分别走哪条路。

```mermaid
flowchart TD
    A[spawn sidecar] --> B{stdout 事件流}
    B -- listening --> C[记端口，继续等 ready]
    C --> D{60 秒内 ready？}
    D -- 是 --> E[navigate + 显示窗口]
    D -- 超时 --> F[失败页：启动超时]
    D -- 进程提前退出 --> G[失败页：启动失败，退出码 N]
    E --> H{sidecar 之后退出？}
    H -- 否 --> I[正常使用]
    H -- 是 --> J[失败页：本地服务已退出]
    F --> K[「重试」= 重新 spawn]
    G --> K
    J --> K
    K --> A
```

图不表达的约束：失败页复用既有 `error.html` 一字不改；「重试」在本地模式的重拉语义由壳的 `probe_server` 命令承担（design D7）。

## 图 3：sidecar 进程状态

这张图回答什么问题：服务端什么时候算 degraded、什么时候算 ready、什么时候开始关停。

```mermaid
stateDiagram-v2
    [*] --> Connecting: 进程启动
    Connecting --> Degraded: net.Listen 成功（/health 503）
    Connecting --> [*]: 数据库连不上（非零退出）
    Degraded --> Ready: 迁移 + 域初始化 + StartRuntime 完成（/health 200）
    Degraded --> [*]: 迁移失败（非零退出）
    Degraded --> Stopping: POST /admin/shutdown 或 父进程消失
    Ready --> Stopping: POST /admin/shutdown / SIGTERM / 父进程消失
    Stopping --> [*]: 四步关停序列（once）退出码 0
```

图不表达的约束：就绪门只放行 `/health` 与 `/admin/shutdown` 两条路径（design D1）；父进程监视仅在 `SYNTOPICA_PARENT_PID` 设置时启用（design D5）。
