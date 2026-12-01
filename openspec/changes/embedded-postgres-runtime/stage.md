<!-- stage: propose -->

# embedded-postgres-runtime 阶段

| 时间 | 阶段 | 说明 |
| --- | --- | --- |
| 2026-11-30 | explore | 用户否决 S0 冒烟包的「手输数据库 IP」：一键启动不该问这个（设计以用户体验为主）。拍板把 S1 提前开工——包自带 PostgreSQL + pgvector。两路子线程并行：① 供应链（PG 二进制 + pgvector 怎么进包，含 Windows 编译路）；② 代码接缝（DSN 解析 / Connect / 迁移 / 启动关停 / testutil / start-dev）。 |
| 2026-11-30 | propose | 两路调研落地（explore-findings 两条 pin）：PG 走 theseus 18.7.0（带 MSVC/头文件/PGXS），pgvector 0.8.7 由 CI 编译（官方无预编译）；Windows 缺 VC 运行库是要补的 P0。制品：proposal（complex / ui-impact minor / diagrams full / 域 scheduler）→ ui-design（复用契约）→ 2 份 delta spec（新 capability embedded-postgres-runtime 8 条 + desktop-shell 2 ADDED / 2 MODIFIED）→ design（D1–D14、风险 R1–R7、量化声明待实测）→ tasks（9 节）。|
| 2026-12-01 | implement | Go 侧 localpg（initdb/端口/建库/扩展/残留/停库）+ database.mode + 启动关停接线 + /health 阶段；壳超时续期与关窗 30s；启动脚本去数据库化；前端启动屏。CI 打包内嵌 PG 18.7 + pgvector 0.8.7（MSVC 编译），整包 129.1MB。 |
| 2026-12-01 | verify | 树莓派真机首启 32.1s / 日常 8.5s / pgdata 48MiB / 关停 5.6s；Windows CI e2e（pg=embedded → 关停 → 无残留）run 46638131852 全绿。实现期抓 4 个问题：R-17 vector 扩展缺失（High）、R-18 Windows 管理员令牌下不能直连 postgres（High）、R-19 未就绪期页面被拦（Medium）、R-20 外部库误显示本地库文案（Low），全部已修。剩：Windows 双击人工冒烟（6.4）。 |
