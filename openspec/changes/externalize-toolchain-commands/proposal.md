<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- diagrams: full(命令集配置化后一条门禁命令要经过「取配置 → 校验 → 探测 → 抢锁 → 执行 → 解析 → 归属 → 落账」多段分支，而且新旧两条路径并存，哪一段走错都会静默改变账本口径，纯文字容易漏，画出来能看清) -->

## Why

上一步（externalize-project-profile）只把「项目长什么样」（路径）外置了；**工具链命令本身仍写死在引擎里**——quality-gate 执行 `golangci-lint` / `go vet` / `go build` / `pnpm exec eslint`、探测 `go` / `golangci-lint` / `pnpm`、粘性失败靠「不是 `pnpm lint` 就是后端」判侧；test-scope-guard 只认 `go test ./...`；failure-classify 只认 Go 包锚点。换一个 Java + Vue 3 项目，这些一个都用不上，而它们正是「把 harness 抽成可复用 pi package」路上最后一块写死的项目事实。

本 change 在 Syntopica 原地把**命令集**外置成配置：`.pi/project.json` 新增可选节 `qualityGate`（两侧各一组结构化命令）与 `testScopeGuard`（守卫适配器）。走**绞杀者**路线——没有 `qualityGate` 时走现有代码路径（一行不动，现有 smoke 全绿即零行为变化），有时走新的配置化执行路径。Syntopica 本 change 内**不加** `qualityGate`；迁移到配置化路径留给下一个 change（那次是有意、受审的行为差异）。

## What Changes

- `.pi/project.json` 新增可选节 `qualityGate`：`sides.backend` / `sides.frontend` 各含 `commands[]`（顺序即执行顺序；每条 `id` / `kind` / `label` / `argv` 或 `selector` / `cwd` / `timeoutMs`）、可选 `trigger`（触发后缀 / 文件名）、`requires`（工具链可执行文件）、`env`、`parser`。
- `.pi/project.json` 新增可选节 `testScopeGuard.adapter`：`go-test`（缺省，现行为）或 `off`。
- quality-gate：`qualityGate` 存在时，命令来源、触发判定、工具链探测、执行方式、粘性失败的侧归属全部改读配置；调度 / 锁 / 采样 / 归属 / 账本协议等共享骨架复用不动。**命令身份四分离**：`id`（侧内稳定键）、所属侧（所在容器）、`label`（账本 `$.cmd` 与提示名，缺省 `<side>.<id>`）、`argv`（实际执行）。粘性失败的侧路由从「label 字面量排除」改为查「label → 侧」登记表；legacy 路径的登记表等价于旧规则。
- 配置化路径按「`argv[0]` 解析到的文件类型 × 运行平台」选执行方式：Linux / macOS 直接参数；Windows 原生 `.cmd` 垫片经 `cmd.exe`；WSL 下经 `cmd.exe` + `cd /d`（沿用 legacy 组合）；探测与执行共用同一解析结果；参数保守引号，含元字符拒绝。
- `selector` 适配器：执行项目脚本并消费「选择器 JSON 协议」`{targets:[{cmd,tier,cwd?}]}`（Syntopica `change-scope.sh --json` 的现有输出升格为通用协议），按 `tier` 过滤后串行执行。
- failure-classify：`extractFailurePaths` 新增可选 `parser`——`legacy-gate`（缺省，现规则）/ `generic-path`（通用文件定位 + 整行裸路径 + `file:[L]` / `file:[L,C]` 方括号形式，不走 Go 包锚点）。
- 新增 smoke `quality-gate.configured.smoke.cjs`；现有 smoke 断言一字不改。

**不在本 change**：Syntopica 迁移到配置化路径；legacy 路径删除；Maven / Gradle / pytest / vitest 专用解析器与守卫适配器；`change-scope.sh` 模板化；`test-patrol.sh` / `check-standards.sh` / `dev-process-scan.ts` 里的栈耦合；搬 package。

## Capabilities

### New Capabilities

- `gate-command-config`: 配置化门禁命令集的契约——字段集与校验降级、命令身份分离、配置化路径的执行与侧归属、选择器 JSON 协议、解析器与守卫适配器选择、节缺失时回落 legacy。

### Modified Capabilities

- `harness-project-profile`: `.pi/project.json` 字段集从三个扩展为含可选 `qualityGate` / `testScopeGuard`；可推导事实清单不变。
- `gate-toolchain-health`: 「该侧所需工具链」从写死的 go / golangci-lint / pnpm 改为 legacy 命令集写死、配置化路径取 `requires`。

## Impact

- 代码：`.pi/extensions/quality-gate.ts`（legacy / 配置化分流 + 侧路由登记表）、`test-scope-guard.ts`（adapter 开关）、`lib/project-profile.ts`（白名单 + 命令集校验求值）、`lib/failure-classify.ts`（`parser` 参数 + `generic-path`）；预计新增 `lib/gate-commands.ts`（配置化命令集的触发匹配 / spawn / 选择器，纯函数优先）。
- 配置：Syntopica 的 `.pi/project.json` **不改**（无 `qualityGate` = legacy）。
- 文档：`docs/reference/harness/pi-extensions.md` 新增「工具链命令集配置」节 + 变更记录一行。
- 无用户可见界面变化；无 API / 数据 / 依赖变化（引擎仍零第三方 npm 依赖）。
- 部署后无需任何手动操作：没有 `qualityGate` 时引擎行为与现在逐字节一致。
