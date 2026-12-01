# bring-harness-back-in-repo · Review

## 审查范围与结论

- **制品**：`proposal.md`、`intent.md`、`design.md`、`design-diagram.md`、`tasks.md`、`specs/harness-package/spec.md`、`specs/harness-hook-resolution/spec.md`、`specs/harness-project-profile/spec.md`；事实来源对照 `migration-plan.md`、`baseline.md`。
- **实现**：仅审 `.pi/extensions/**`、`scripts/harness/**`、`.pi/project.json`、`AGENTS.md`、`docs/reference/开发执行规范.md`、`docs/reference/harness/pi-extensions.md` 的本次 diff / 未跟踪文件。
- **结论**：**可以提交**。未发现 High / Medium 问题；桩清理、退役引用、项目专属事实、配置与失败语义均通过静态核查。发现 1 条 Low 级文档过期说明，不阻塞提交，建议同批修正。
- **实测边界**：按 brief 未重跑 smoke 或业务测试；扩展 smoke 全绿采用主线程已执行结果。已知 `ui-verification-trace.smoke`、`test-patrol.smoke` 两项既有红未计为本次问题。

## 核查摘要

- 原 21 个转发入口及 `lib/config.sh` shim 均已换成真实现；全量扫描未发现 `pi_harness_pkg`、`PKG_ROOT`、`lib/pkg.sh`、`stub.smoke.sh` 的存活引用。
- `.pi/extensions/` 数量对账为 12 个扩展、18 个 lib、27 个 tests 文件；`scripts/harness/` 为 43 个顶层 shell，其中 19 个 smoke。新增 18 个脚本 smoke，退役 `stub.smoke.sh`，与迁移清单一致。
- 包版路径假设仅剩通用 `from: "package"` 兼容分支及其测试；未发现 `../extensions/`、`../../tests/`、`PI_HARNESS_PKG` 或外包绝对路径残留。
- `test-patrol{,.smoke}.sh`、`constraint-coverage.sh`、`merge-spec-family.sh` 保留项目版；`test-assets.sh`、`browser-leak-guard.sh` 的真实现保留 Syntopica 路径、状态目录与 systemd 单元合约；`lib/config.sh` 同时保留包版三参数映射与项目两参数回退。
- `.pi/project.json` 已切到 `from: repo`，三个 overrides 与 selector 的 `from: package` 已删除；两个巡检命令和完整 `harness.checks` 保留。
- 归档侧脚本解析失败仍 fail-closed；selector 预检/执行失败仍 fail-open。三份 delta 与代码行为一致；`harness-package` 四条 REMOVED 有对应退役范围，通用 package 兼容未被误删。
- 三处文档的注入通道、门禁分层、fail-open、`policy.decision`、保留期与事件库机制描述未见本次误改；发现钩子表仍残留一条旧的包根推导说明，见 R-1。

### R-1 2026-12-02【Low】钩子解析表仍残留由 import.meta.url 推导包根的过期说明

- **状态**：待处理
- **位置**：docs/reference/harness/pi-extensions.md:116
- **现象**：文档仍写 `package = 扩展包根（由 import.meta.url 推导）`，与本次实现及同文件开头“本仓不再从扩展位置推导包根”的说明冲突。运行代码正确，但后续维护者可能据表格恢复已退役的包布局假设。
- **依据（文件:行）**：
  - `docs/reference/harness/pi-extensions.md:116` 仍保留 `由 import.meta.url 推导`。
  - `.pi/extensions/lib/hook-scripts.ts:170-176` 的 `resolveHookScript` 以 `resolveRepoRoot(cwd)` 求仓根，未传 `packageRoot` 时兼容根也取同一仓根；模块内无 `import.meta.url` / `fileURLToPath` 推导。
  - `.pi/extensions/lib/gate-commands.ts:380-388` 的 selector 两种来源均显式使用 `{ repoRoot, packageRoot: repoRoot }`。
- **建议修法**：将该行改为“`package` = 调用方传入的兼容基准根；本仓缺省与 `repo` 同为仓根”，并明确“不再从扩展位置推导”。

## 应保留的兼容分支（不要误删）

- `.pi/extensions/lib/hook-scripts.ts:127-160`、`:170-176`：`from: "package"` 的路径解析、真实路径防逃逸与显式 `packageRoot` 注入，是通用协议兼容，不是外包运行依赖。
- `.pi/extensions/lib/gate-commands.ts:380-388`：selector 的 `selector.from ?? "repo"` 及 `{ repoRoot, packageRoot: repoRoot }`，用于旧配置兼容。
- `.pi/extensions/tests/hook-scripts.smoke.ts:118-124`：显式兼容根与 override 切回 repo 的断言，应继续保留。
- `.pi/extensions/tests/quality-gate.configured.smoke.cjs:1152`：`from: 'package'` selector 仍从调用仓根解析的回归断言，应保留。
- `scripts/harness/check-standards.sh:303`：内部 doc-impact resolver 的 `repo | package` 同归本仓路径分支，符合 delta 的“兼容来源使用本仓基准根”。
