<!-- stage: verify -->

# add-desktop-sidecar-bootstrap 阶段

| 时间 | 阶段 | 说明 |
| --- | --- | --- |
| 2026-11-28 | explore | 三路子线程摸底（启动链路与配置 / RSS 订阅与模型配置现状 / SRS + iter0 切片规划）。用户拍板：面向桌面客户端、内置 OPML + 首启勾选导入、应用内下载推理包；切片 S0~S6，S0 先行 |
| 2026-11-28 | propose | 制品建立：proposal（complex / ui-impact none / diagrams full / 域 scheduler）→ ui-design(N/A) → 2 份 delta spec（sidecar-process-contract 新、desktop-shell 改）→ design（D1~D11 + 伪代码 + 可量化断言）+ design-diagram（3 张图）→ tasks（含 Review 节、doc-impact: api/architecture/configuration/deployment）。`openspec validate --strict` 通过。待续：apply |
| 2026-11-28 | implement | Go 进程契约（1.1–1.6）+ Rust 本地模式（2.1–2.5 代码与单测）+ 进程级测试与 lab 脚本（3.1–3.3）+ 文档 6 项完成；review 两轮 13 条全部已修复（review.md）；门禁：lint/vet 零、进程级 4 PASS、cargo 64 passed、archive-readiness 九项全绿。待办：2.3–2.5 实机窗口验收、部署到 5100 做服务器装法回归、归档 + flow 溯源 |
| 2026-11-28 | verify | 主体提交 1691bd75；部署到 5100 做服务器装法回归时 curl 抓到 R-14（SPA 兜底吞掉 /admin/shutdown，High，自动化盲区）→ 当日修复（白名单 + `c.FullPath()` 结构性放行 + 回归测试）→ 5100 复验 415/403；壳侧补「关停响应校验 accepted」。待办：用户实机窗口验收（2.3–2.5）→ 归档 + flow 溯源 |
