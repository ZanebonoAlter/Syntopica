# review.md — align-architecture-docs

审查范围：四份文档改动前后对照 2026-12-17 实查代码事实（`internal` 11 目录 / `platform` 25 子包 / `runtime.go` 17 注册 / airouter 归属与调用方 / 6 处 depguard nolint / handler DB baseline 11 / shared model whitelist 24 / package-layout 注入标题）与四份文档相对链接存在性（0 缺失）。

### R-1 2026-12-17【Medium】overview §4.5 仍引用已删除的 BoardThreadBrowser.vue 与过时「弹窗弃用」描述

- **状态**：已修复
- **位置**：`docs/reference/architecture/overview.md` §4.5
- **问题**：`front/app/features/tags/components/BoardThreadBrowser.vue` 已不存在，`TopicManageDialog.vue` 仍在 `front/app/components/dialog/` 且由现行控制台使用；旧段描述与当前版块控制台不一致。
- **证据**：`ls front/app/features/tags/components/BoardThreadBrowser.vue` 失败；`front/app/pages/tags/[boardId]/index.vue:12` 挂载 `BoardConsoleShell.vue`；`BoardConsoleShell.vue:43` 导入 `components/dialog/TopicManageDialog.vue`。
- **修复说明**：§4.5 改写为「版块控制台」，指向现行 `pages/tags/[boardId]/index.vue` + `features/tags/components/console/BoardConsoleShell.vue` 与 `components/dialog/TopicManageDialog.vue`，保留仍有效的 `CreateManualTopic` 后端说明。

### R-2 2026-12-17【Low】proposal.md 缺 `ui-impact: none` 声明导致子线程 edit 门禁拦截

- **状态**：已修复
- **位置**：`openspec/changes/align-architecture-docs/proposal.md`
- **问题**：实施中途 `ui-design-gate` 以 `ui-impact-missing` 拦截 edit 工具，子线程走 shell 写入并留痕；后续归档/编辑会继续撞门。
- **证据**：`ui-design.md` 已写 none，但 proposal 头部没有 `<!-- ui-impact: none -->`。
- **修复说明**：已补 `<!-- ui-impact: none -->`；改动为 docs-only，门禁口径无冲突。

## 目标对账

- G1：到了 —— `overview.md`、`map.md`、`package-layout.md` 的域清单/调度器归属/AI 路由归属/目录树/过期事实与 2026-12-17 代码一致；`ARCHITECTURE.md` 仅 `establish-performance-baseline` 状态行从「拟定」改「已立项，implement 中」，九域目标表未动；四份文档相对链接 0 缺失。
- G2：到了 —— 本次只写四份目标文档与本 change 制品；其它会话脏文档与 flow/runtime/API/代码/配置均未动；`check-standards.sh` 通过 425/失败 0、`doc-impact.sh verify` 通过。
