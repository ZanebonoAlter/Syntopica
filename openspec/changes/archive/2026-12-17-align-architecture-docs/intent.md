<!-- intent: pinned -->
<!-- pinned 2026-12-17T02:25:14.160Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# align-architecture-docs · 用户意图

## 原话

- U1 「C4 吧，先说下要干那些活」（2026-12-17T02:00:35.778Z）
- U2 「开工」（2026-12-17T02:24:47.382Z）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 让四份架构文档（overview、map、package-layout、ARCHITECTURE 目标架构）在业务域清单、调度器归属、AI 路由归属及明显过期事实上与当前代码一致；ARCHITECTURE 仅改 baseline 状态行 | 主线程把四份文档改动前后片段给你看，并附门禁与死链检查全绿的输出 | U1、U2 |
| G2 | 文档改动范围收敛，不碰其它会话正在修改的脏文档，不改代码、配置、数据库与 flow 行为契约 | 主线程把变更文件清单和未动清单搜给你看 | U1、U2 |

## 不做

- N1 不重写 `ARCHITECTURE.md` 的目标架构九域表与候选方案，只更新 `establish-performance-baseline` 的状态一行（U1、U2）。
- N2 不顺手改 `flow/scheduler.md`、`runtime.md`、API 文档、coupling-map 等外围漂移（另记 follow-up）（U1、U2）。
- N3 不碰其它会话脏文件（`docs/README.md`、`ai-summary.md`、`reading.md`、`deployment.md`、`ai-admin.md`、前端 layout/theming 等），不改代码或测试（U1、U2）。
- N4 不改 `package-layout.md` 的约束注入章节标题「Domain 三层结构（统一约束）」，不写没有实查的事实（U1、U2）。

## 来源

无
