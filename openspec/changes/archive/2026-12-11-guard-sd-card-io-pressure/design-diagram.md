# design-diagram — guard-sd-card-io-pressure

这张图回答什么问题：**这次僵死是怎么发生的，以及本 change 在哪几个环节打断了它。**（左列是事故链，右列是本 change 的动作）

```mermaid
flowchart TD
    subgraph 事故链["2026-12-10 事故链（已取证）"]
        A1["某个写者：16 分钟内改掉 1.1GB 页<br/>（autovacuum 最强候选，未定案）"] --> A2["WAL 洪峰 1.8GB / 16 分钟<br/>1.46→2.72 MB/s（常态 8.8 KB/s 的 218 倍）"]
        A2 --> A3["checkpoint 被迫连续两轮<br/>各写 ~550MB 脏页"]
        A3 --> A4["fsync 慢（历史样本：712KB/11 文件却 10.66s）<br/>本次事故 sync=9.46s（98.6 分位）"]
        A4 --> A5["SD 卡每次 IO 12ms → 143ms"]
        A5 --> A6["D 状态进程堆积 9.8 个"]
        A6 --> A7["整机僵死 8 分钟<br/>journald 未持久化 → 现场全丢"]
    end

    subgraph 本change["本 change 的动作"]
        B1["补归因：track_io_timing<br/>log_autovacuum_min_duration<br/>pg_stat_statements"] -.->|下次能查出写者| A1
        B2["otel_spans 瘦身<br/>SQL 截断 + 保留 7→3 天 + 分批删"] -.->|减少脏页与 fsync| A3
        B3["表卫生：三表 VACUUM<br/>消除 1.8x 膨胀"] -.->|降低页数与随机读| A4
        B4["巡检：每次 IO 服务时间作红线<br/>越线留现场快照"] -.->|不再靠事后手算| A5
        B5["journald drop-in 真修<br/>99-persistent-storage.conf"] -.->|下次现场不再丢| A7
    end
```

图不表达的约束：**本 change 不打算切断 A1→A2（写者身份未定，贸然动参数可能反噬）**，只补「查得清」与「扛得住」；`max_wal_size` 调小被否决的理由是「常态下作用有限 + 机制风险」，见 `design.md` D3 取舍。

> **这张图里哪些是实测、哪些是假设**：A2（1.8GB/16min）、A3（两轮各 ~550MB）、A6（D 状态 9.8）、A7（journald 未持久化）是实测；**A1 是未定案的候选**（图中已标「未定案」）；**A5 的「143ms」是实测，「12ms→」是对照窗与现测量级**；**A4 的「≈970ms/fsync」是 12-01 历史样本（712KB / 11 个文件 / sync=10.66s），不是本次事故实测**（本次事故的 `sync=` 是 9.46s）。

---

这张图回答什么问题：**巡检脚本一次运行怎么走，哪些分支会动手清理、哪些只报告。**

```mermaid
flowchart TD
    S["每日 timer 触发"] --> C1["采 IO：每次 IO 服务时间 + IOPS"]
    C1 --> D1{"服务时间 > 阻断阈值?"}
    D1 -- 是 --> SNAP["写现场快照<br/>load/内存/diskstats/pg_stat_wal<br/>pg_stat_activity/D 状态/autovacuum"]
    D1 -- 否 --> C2
    SNAP --> C2["采磁盘水位 / WAL 目录体积 / 表膨胀率"]
    C2 --> R1{"任一越线?"}
    R1 -- 是 --> WARN["报告越线项 + 具体数值"]
    R1 -- 否 --> C3
    WARN --> C3["枚举 testcontainers 容器"]
    C3 --> K1{"带 testcontainers 标签?"}
    K1 -- 否 --> SKIP["永不触碰<br/>（含 syntopica-postgres）"]
    K1 -- 是 --> K2{"exited / created /<br/>running 且超龄?"}
    K2 -- 否 --> KEEP["运行中且年轻：留着<br/>可能有测试在管"]
    K2 -- 是 --> DEL["纳入待清理清单"]
    DEL --> J1{"journald 合并后末值<br/>= persistent?"}
    KEEP --> J1
    SKIP --> J1
    J1 -- 否 --> JWARN["报告持久化失效<br/>（不自动改配置，需 sudo）"]
    J1 -- 是 --> END["汇总输出，非零退出码仅在越线时"]
    JWARN --> END
```

图不表达的约束：脚本清理容器**只在显式 `--apply` 时动手**，默认 dry-run；`journald` 修复需 sudo 所以脚本只断言不修；表膨胀只报告不自动 vacuum（`VACUUM FULL` 会锁表，必须人工挑时间）。
