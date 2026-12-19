# verify.md — align-architecture-docs

日期：2026-12-17 · docs-only（未跑 Go/前端测试，无部署动作）

## 改动文件（4 份）

| 文件 | 改动要点 |
|---|---|
| `docs/reference/architecture/overview.md` | 技术栈/调度器归属与 17 任务实表/两容器+5100 同源托管/Otel 已退役/三新域章节（dataenrichment、discovery、datasources）/internal 11 目录/platform 25 子包/docs 树/当前真实 API 路由组/§4.5 版块控制台现状/修死链；`TopicTagMaintenance` 行保留 |
| `docs/reference/architecture/map.md` | 表格加「归属」列；AI 路由与定时任务标明横切基础设施并保留 flow 索引；删已删方法卡引用；修 firecrawl 入口、scheduler dataenrichment 来源、tagmanagement repository/maintenance/stale_reset、discovery handler 名、不存在的 e2e 文件 |
| `docs/reference/standard/backend/package-layout.md` | 澄清 L1 白名单由 flow 头 `doc-impact-applies` 推导；存量例外登记（三层与根包文件）；platform 25 子包 + `internal/archtest/`；B1/B2 措辞改待 C2；**未动** `## Domain 三层结构（统一约束）` 标题与守门数字 |
| `docs/srs/architecture-evolution/ARCHITECTURE.md` | 仅把 `establish-performance-baseline` 状态「拟定」→「已立项，implement 中」；九域目标表/候选未动。该文件位于 gitignored 的 `docs/srs/`，不随 git 提交但工作树已更新 |

事实基线现场复核：`ls backend-go/internal`（11 目录）、`ls backend-go/internal/platform`（25 子包）、`runtime.go` 17 注册（`lifeline_weekly` 注释保留）、depguard nolint 6 处、handler DB baseline 11、shared model whitelist 24；与 design 的「job 文件 14 / dataenrichment 3 JobFunc」差异按实查记录：admin/scheduler 12 job 文件 + 1 辅助文件供 14 注册项，dataenrichment 定义 4 JobFunc 其中 weekly 未注册。

## 验证输出

| 手段 | 结果 |
|---|---|
| `bash scripts/harness/check-standards.sh --change align-architecture-docs` | 通过 425 / 失败 0 / 警告 4（J 项 warn：归档合并后给新 capability 补 domain） |
| `bash scripts/harness/doc-impact.sh verify openspec/changes/align-architecture-docs` | 通过（声明: architecture, standard；文件 4 个） |
| 四份文档相对 MD 链接存在性脚本 | broken links: 0 |
| `git diff --name-only`（本 change 范围） | 仅 `overview.md` / `map.md` / `package-layout.md` + 本 change 制品（ARCHITECTURE.md 被 gitignore） |
| 其它会话脏文档 | 未触碰（`docs/README.md`、`flow/{ai-summary,reading}.md`、`deployment.md`、`ai-admin.md`、前端 layout/theming 等保持原样） |

## 外围漂移（未纳入，留 follow-up）

- `docs/reference/flow/scheduler.md` 仍写「共 15 个」且清单与 runtime 17 注册不完全一致；`docs/reference/architecture/runtime.md` 调度器数量描述同样滞后。
- 本次不改 flow/runtime/API/coupling-map 与 `.pi/project.json` 死链扫描配置（人工已查 overview 两死链并修复）。

## 部署与手动操作

docs-only：不需要重启后端、不需要测试或迁移；用户打开四份文档读到与代码一致的现状即可。
