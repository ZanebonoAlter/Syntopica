<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- diagrams: full(解析顺序与「谁随包/谁留项目」是这次的核心契约，画出来实现者才不会再发明第二套路径拼接) -->

## Why

3a 已经把门禁命令集搬进 `.pi/project.json`，引擎只剩一条执行路径。但扩展与脚本里还留着最后一批 **Syntopica 专有假设**：`spec-gate.ts` 一处就有 23 个 `scripts/harness` 字面路径、`syntopica-ui` schema 名分散在 3 个脚本、`docs/reference/...` 的 14 条节名表写死在 `lib/stage.ts`、dev 进程靠 8 条 Go/Nuxt 正则认领、缺省侧根还是 `backend-go` / `front`。

下一步（3c）要把 extensions 与通用脚本搬进独立仓库的 pi package。**package 不能带消费方事实**（`RESOURCE_TYPES` 只有 extensions/skills/prompts/themes，连 `project.json` 都只能 init 写入）。所以本 change 先把这些假设全部外置成配置，并把「脚本从哪来」定成一个明确协议——否则 3c 搬完，公司项目一装就指错路径。

## What Changes

- `.pi/project.json` 新增两节：
  - `harness`：`scripts {root, from:"repo"|"package", overrides?}`、`commands`（运行期文案里的命令模板，`{scripts}` 占位）、`docs {standardDir, researchDir, constitutionFile}`。
  - `devProcess`：`patterns`（认领 dev 进程的正则数组）、`pidfiles {dir, names}`、`startCommand`。
- **新增脚本解析协议**（新 capability `harness-hook-resolution`）：基准根由 `from` 决定（`repo` → 仓库根，`package` → 包根，后者 3c 生效）+ 单脚本 `overrides`；解析后**必须预检存在性**（失败显式告警，不静默）+ 执行**显式传 `cwd`**（不再依赖 process cwd）。
- `spec-gate` 的 9 个可执行路径与 4 处运行期命令文案改走解析器；`runScript` 补 `cwd`。
- 文档布局：14 条「路径 → 节名」表迁进 `.pi/constraint-injection.json` 的 `sections`（与其 `indexDoc` / `domainDir` / `stages.docs` 同文件，不新开）；`standardDir` / `researchDir` / `constitutionFile` 进 `harness.docs`；`harness-telemetry` 的 flow 域正则改成与 `domainDir` 同源。
- schema 名走**既有推导源**（`openspec/config.yaml` 顶层 `schema:`）：扩展侧去掉 `UI_SCHEMA` 兜底常量，3 个脚本改收 `--schema` argv。**禁止**在 `.pi/project.json` 新增 `schema` 字段（可推导事实不得声明）。
- dev-process：8 条正则、pidfile 路径、`start-dev.sh` 文案进 `devProcess`；`scripts/dev/start-dev.sh` 与 `lib/dev-process-scan.ts` 的 pidfile 事实改为同源。
- `stack` 缺省改为「无」：`backendRoot` 变 nullable，缺 `stack` → 两侧不跑 + `missing-stack` 提示一次（旧行为是回落 `backend-go` / `front`，那是纯消费方假设）。
- **脚本三分类落地**：随包（17 通用 + 6 可配置）/ 消费方专有（`test-patrol` / `check-standards` / `constraint-coverage` / `doc-impact` / `start-dev`，靠 `overrides` 的 `from:"repo"` 引用，模板 3d 生成）/ init 生成（systemd 单元）。
- 顺手收口**三处已存在的漂移**（域白名单 5 vs 6、`doc-impact` 黑名单与 `edit-map` 不同口径、pidfile 两份硬编码）——只做「同源读取」，不改判定内容。
- 纯标签清理：10 个文件头的 `@Syntopica` 与体内项目名提及改名；`tests/failure-fingerprint.smoke.ts` 的 4 处 fixture 是仓库根剥离规则的回归锚点，**改名必须同步断言**。

**不在本 change**：搬包本身（3c：建仓库、`package.json`、`pi install`、物理移动、import 路径）；init 生成器与模板（3d）；`test-patrol` 分片表与 `check-standards` 五段检查的配置 DSL（本轮让它们留项目侧，避免为项目结构发明通用 DSL）；命令/规则文案里的 `.pi/extensions/lib/*` 目录名（`scripts/harness/*.smoke.sh` 的相对路径随之，搬包时一起处理）。

## Capabilities

### New Capabilities

- `harness-hook-resolution`: 钩子脚本的基准根（仓库 / 包）、单脚本覆盖、解析顺序、存在性预检、执行 cwd、命令模板占位。

### Modified Capabilities

- `harness-project-profile`: 新增 `harness` / `devProcess` 两节与对应 reasonCode；`stack` 缺省改为「无」（`missing-stack`）；未知键白名单同步。
- `gate-command-config`: selector 的 `script` 支持 `from:"repo"|"package"`，解析与预检复用同一协议。
- `constraint-injection`: 文档根（`standardDir` / `researchDir` / 宪法文件）与 14 条节名表由配置提供；遥测的域路径正则与 `domainDir` 同源。
- `dev-process-guard`: 认领正则、pidfile、启动命令由 `devProcess` 提供；缺省与今日逐条等价。
- `archive-readiness`: 聚合清单里的脚本引用按解析协议取路径（不再拼字面量）。
- `change-scope-gate`: 脚本的 tier→cwd 与触发映射改读 `stack`，不再写死 `backend-go` / `front`。

### Removed Capabilities

- 无。

## Impact

- 代码：`.pi/extensions/spec-gate.ts`（9 路径 + 4 文案 + `runScript` 补 cwd）、`constraint-injection.ts`（文档根 / 宪法文件 / 遥测正则）、`lib/stage.ts`（14 条表 → 配置，兜底常量去留）、`lib/ui-design-gate.ts`（去兜底常量）、`lib/dev-process-scan.ts` + `dev-process-guard.ts`、`lib/project-profile.ts`（两节校验 + `stack` nullable + `TOP_KEYS`）、`lib/gate-commands.ts`（selector `from`）、`lib/active-change.ts` 等注释与标签。
- 配置：`.pi/project.json`（`harness` / `devProcess`）、`.pi/constraint-injection.json`（`sections` 14 条）。
- 脚本：`change-scope.sh`（cwd 与触发读 `stack`）、`domain-history.sh`（域列表从 `domainDir` 派生）、`constraint-digest.sh` / `constraint-read-trace.sh`（文档根同源）、`check-tasks-tail.sh` / `ui-prototype-check.sh` / `ui-verification-trace.sh`（`--schema`）、`archive-readiness.sh`（聚合路径入参）、`scripts/dev/start-dev.sh`（pidfile 同源）。
- smoke：`project-profile` / `constraint-injection` / `dev-process-guard` / `spec-gate` / `quality-gate.configured`（selector `from`）新增或改断言；`failure-fingerprint` 的 fixture 与断言同步。
- 部署后：**Syntopica 日常行为不变**（缺省值 = 今天的字面量，逐字节等价）；唯一可见变化是「删掉 `stack` 就两侧不跑」这条更诚实的缺省。需要重启 pi 让扩展代码生效。
