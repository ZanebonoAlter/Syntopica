## 原话

- U1 「那就开B2吧」（2026-12-16，对 B2 改动打算的批准）
- U2 主线程开派前讲清来龙去脉：7 段启动重置从 `app/runtime.go` 下放到表所属域（platform/scheduler / reader / tagmanagement），app 只保留调用与原文案日志；不改 SQL 语义、状态映射、错误文案与启动时点；不改表结构；不顺手合队列；不碰 `HealSequenceDrift` 与 `registerDiscoveryV2Jobs`

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 7 张表的启动期残留状态重置归表所属域，app 只做装配调用不写 SQL | 让主线程搜给你看：app 目录下不再有改这 7 张表的 SQL；三个域包里能找到对应重置函数 | U1、U2 |
| G2 | 运行时行为零变化：状态映射、错误文案、日志文案与触发条件、启动时点、调用顺序、翻译失败不阻断都逐字一致 | 用户许可后重启后端，让主线程看启动日志与库里的状态；隔离库对照测试逐表跑给你看 | U2 |

## 不做

- N1 不改 7 段 SQL 的状态映射、WHERE 条件、错误文案、清空的列（U2）。
- N2 不改表结构、不加迁移、不动索引。
- N3 不顺手统一 7 套队列的 claim/租约基座（留 B4）、不改 `HealSequenceDrift`、不碰 `app/runtime.go` 的 `registerDiscoveryV2Jobs` 与其余编排（留 C 档）。
- N4 不把重置时点挪出 `StartRuntime()` 开头、不改 `DEMO_READ_ONLY` 路径行为。

## 来源

来自 `establish-performance-baseline` 的 `G3`（arch-remediation.md B2）
