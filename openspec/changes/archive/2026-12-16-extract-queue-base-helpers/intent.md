<!-- intent: pinned -->
<!-- pinned 2026-12-16T12:06:21.659Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# extract-queue-base-helpers · 用户意图

## 原话

- U1 「commit 后继续看 b4」（2026-12-16T11:50:16.471Z）
- U2 「先做A，实际现在firecrawl基本不用了，现在是自带的readablity，名字是不是也可以考虑换」（2026-12-16T12:02:58.950Z）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 抽公共队列 helper 并让 detection、firecrawl、tag_job 三个队列改用，SQL 与行为不变（backoff 值、租约回收与耗尽清零、Stats 计数与报错文案） | 让主线程把改后调用点与测试输出给你看：三个队列 Claim 回收与耗尽及 Stats、三处 backoff 只剩调用 helper，影响包测试全绿 | U1、U2 |
| G2 | 其余队列（translation、embedding、merge_reembedding）、启动残留重置归属、表结构与索引、清理名单全部零变化；firecrawl 命名本次不改（改名另议） | 让主线程搜给你看未动清单与变更文件清单 | U1、U2 |

## 不做

- N1 不做 4 套仓库队列 Claim/Mark 泛型骨架（那是 B4 下一刀），只抽 A 档纯函数/单表 SQL helper/统计。（U1）
- N2 不改 translation_jobs 的 fencing/文章状态联动、embedding/merge 的无租约状态机、任何 schema/索引/迁移。（U1）
- N3 不碰 B2 的启动残留重置归属（各域门面调用点与 SQL 不变），不修 `detection_jobs`/`merge_reembedding_queues` 缺 retention 清理的旧账。（U1）
- N4 本 change 不改 firecrawl 相关表名/列名/字段名/接口名/文件名（用户提出可否换名，但跨 95 个 Go 文件 + 48 个前端文件 + 38 份文档 + 列重命名迁移，另立 change 讨论）。（U2）
- N5 不新增第三方依赖；新包只依赖现有 GORM/time 标准库。

## 来源

无
