<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- diagrams: full(一条消费者→包的解析路径；单路径，第二张图无信息量) -->

## Why

3a/3b 已经把项目事实全部外置成配置，扩展与脚本里不再有 Syntopica 的目录名、工具链和文档路径。现在轮到「东西放哪」：这些扩展和脚本还长在 Syntopica 的 `.pi/extensions` 与 `scripts/harness` 里，只有这个仓库用得到。

搬成独立 pi package 之后：① 用户的另一个项目（Java + Vue 3 monorepo）能直接 `pi install git:<repo>@tag` 装；② Syntopica 自己也变成普通消费者，谁改坏包都要在两边过测试；③ 包可以单独打 tag 回滚。

## What Changes

- **新仓库 `~/software/pi-harness`**（已建骨架，提交 `9c57364`）：`extensions/`（12 扩展 + `lib/` 18 模块）、`scripts/harness/`（21 个通用脚本 + 16 smoke）、`tests/`（23 smoke）。不带任何项目事实。
- **包侧布局适配**：`lib/hook-scripts.ts` 的 `packageRoot()` 从「`lib/` 的上一级」改为「上两级」（包根）——骨架里 extensions 在 `<pkg>/extensions/`，脚本在 `<pkg>/scripts/harness/`。
- **测试解耦**：`project-profile.smoke.cjs` / `quality-gate.configured.smoke.cjs` 通过 `REAL_REPO` 读**消费方真实仓**的配置；搬包后包内没有消费方配置 → 改为「有配置就用真配置，没有就用夹具」（或 skip 并打印原因）。
- **Syntopica 转消费者**：`pi install /home/zanebono/software/pi-harness`（先本地路径，稳定后改 `git:<repo>@v0.1.0`）；删除 `.pi/extensions/**`；`.pi/project.json` 的 `harness.scripts` 改 `{root:"scripts/harness", from:"package"}`。
- **消费方专有脚本用 `overrides` 指回 repo**：`doc-impact.sh`、`check-standards.sh`、`test-patrol.sh`、`constraint-coverage.sh` 留在 Syntopica（它们断言的是项目结构，不是路径）。
- **Syntopica 的回归入口改指向包**：`.pi/extensions/tests/run-smoke.sh` 随包迁走，Syntopica 侧保留一条「跑包的测试」的说明/脚本，不再持有副本。
- 文档：`docs/reference/harness/pi-extensions.md` 的路径表改为「包内 / 消费方」两栏；`AGENTS.md` 的扩展入口路径同步。

**不在本 change**：init skill 与模板生成（3d）；把包发到 npm；包内 CI。

## Capabilities

### New Capabilities

- `harness-package`: 包与消费方的边界——包里放什么、不放进什么、`from:"package"` 的包根定义、消费方 `overrides` 的用法、版本与升级。

### Modified Capabilities

- `harness-hook-resolution`: `packageRoot()` 的定义改为「包根」（`extensions/lib/` 上两级），并明确包内布局（`extensions/` + `scripts/harness/`）。
- `harness-project-profile`: `harness.scripts.from:"package"` 在真实包布局下的解析示例与 `overrides` 组合。

### Removed Capabilities

- 无。

## Impact

- 新仓库：`package.json` / `README.md` / 三个资源目录 + 首个 tag `v0.1.0`。
- Syntopica：删除 `.pi/extensions/**`（12 + 18 + 23 个文件）、`scripts/harness` 里 21 个随包脚本及其 smoke 删除、`.pi/project.json`、`docs/reference/harness/pi-extensions.md`、`AGENTS.md`。
- pi 配置：`.pi/settings.json` 若列出扩展路径需同步（当前未列出，只依赖约定目录）。
- **部署后**：Syntopica 的扩展改由包提供，`harness.scripts.from:"package"` 让脚本从包目录解析；`doc-impact` / `check-standards` / `test-patrol` 仍从本仓解析。需要重启 pi 让新包生效。
