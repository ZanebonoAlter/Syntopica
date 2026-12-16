## 原话

- U1 「开B1」（2026-12-16，对 B1 改动打算的批准）
- U2 「讲一下B1的改动打算」→ 主线程给出：三段 SQL 原样搬进 tagmanagement，admin 只调一个函数；不改 SQL、不拆调用、不碰 hard_merge、不碰 gcCleanup

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | `topic_tags` 与 `semantic_labels` 的全量维护写入（ref_count 重算、feed_count 重算、孤儿辅助标签清理）归 tagmanagement 域，admin 调度只编排不写 SQL | 让主线程搜给你看：admin 调度目录下不再有改标签表的 SQL；tagmanagement 下能找到那三段 SQL 原文 | U1、U2 |
| G2 | 运行时行为零变化：同一个 job 名、同一小时周期、同一段 SQL、同一个库、同样的「单步失败继续下一步」语义 | 部署后等一次自然周期（每小时一次），让主线程打开设置页调度器列表，读 topic_tag_maintenance 最近一次结果给你看：三个计数和改前同量级，耗时 2～3 秒 | U2 |

## 不做

- N1 不改三段 SQL 的语义、顺序、条件（U2）。
- N2 不合并 `gcCleanup`（auxlabel service 里另一条孤儿清理路径）与本次搬过去的清理——两条路径语义不同，留 B 档以后。（U2）
- N3 不碰 `hard_merge.go:87` 对 `feed_count` 的局部更新；不把 `feed_count` 改成现算。
- N4 不动 `app/runtime.go:260` 的注册与 `admin/wire.go:147` 的别名（job 名、注册顺序不变）。

## 来源

来自 `establish-performance-baseline` 的 `G3`（arch-remediation.md B1）
