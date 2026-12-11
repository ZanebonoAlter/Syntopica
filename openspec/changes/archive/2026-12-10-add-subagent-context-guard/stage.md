<!-- stage: implement -->
<!-- constraint-domains: dev -->

# add-subagent-context-guard 阶段

| 时间 | 阶段 | 说明 |
| --- | --- | --- |
| 2026-12-10 20:54 | explore | 用户要求给子线程加上下文用量 hook（>300k 提醒、剩余工作多则交接）。主线程快速定位：pi 扩展 API 有 `ctx.getContextUsage()`（返回 `tokens / contextWindow / percent`）与 `turn_end` 边界（可回填 `custom_message` 条目），子线程判定复用 `lib/child-session.ts` 的 `isChildSession`；按准入总则非豁免，开 change。探路线程后台映射注入范式 / 配置读取 / 记账 API / smoke 结构 / 文档登记位。 |
| 2026-12-10 20:58 | propose | `intent.md` 定 G1/G2 + N1–N4；`proposal.md` 只落头部 marker（`intent: pinned` / `complexity: simple` / `ui-impact: none` / `constraint-domains: dev`），等用户说 continue 再起草正文。 |
| 2026-12-10 21:15 | explore（完成） | 探路线程交付 10 项事实，pin_finding 落 `explore-findings.md`：注入/去重/记账范式（router-discipline 骨架）、`ContextUsage {tokens, contextWindow, percent}` 与自动 compaction 触发线（`contextWindow − reserveTokens 16384`，故固定 300k 对小窗口模型永远等不到，有效阈值取 `min(配置值, 窗口/2)`）、`harness.json` 读取 + `policy.decision` 记账口径（不新增 kind）、smoke 登记三处 + stub 范式、文档登记位 + 交接模板位置（开发执行规范 §0.6「主线程纪律」`:203-214`）。 |
| 2026-12-10 21:18 | propose | 用户追加硬约束 U2「注意只要发一次，不要出现 steer 风暴」，推翻原稿的「compaction 后重新武装」：改为一个子线程整条命只发一次。读 pi 1.7.0 运行时源码核实三件事——扩展 turn_end 跑在 `agent.finishTurn` 里、steer 队列在其后下一次模型调用前排空、steer 消息进上下文时即落盘为 `custom_message` 条目（会话条目 append-only）。据此把「已提醒」做成**会话历史为凭**（不依赖内存状态）+ 进程内先标记后投递 + 熔断 3 条三道闩；配置改为不缓存（探针不必重启）。intent.md 补 U2、改 N4。 |
| 2026-12-10 21:40 | propose（完成） | proposal 正文、ui-design（none / N/A）、`specs/subagent-context-guard/spec.md`（5 条 Requirement、20 个 Scenario）、design（D1–D7 + 伪代码）、design-diagram（3 张 mermaid）、tasks（10 节，尾三节齐全）全部落盘；`openspec validate --strict` 通过，`check-tasks-tail` / `diagrams-trace` 绿。 |
| 2026-12-10 21:45 | implement | 进 apply：intent-check 三相位 + doc-impact suggest 后派 `impl-medium` 按 tasks 1–4 实现（扩展 / smoke / 配置与 retro 白名单 / 文档）。 |
