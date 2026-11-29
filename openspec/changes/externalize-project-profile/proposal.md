<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- diagrams: full(配置读取和批量判定都有「先查缓存/再退化重试」的分支顺序，纯文字容易漏掉哪一步在什么时候失效，画出来能看清) -->

## Why

pi 引擎（`.pi/extensions/`）把 Syntopica 的栈布局和约束文档结构写死成了常量——`backend-go` / `front` 两个根目录、Go module 名、仓库根名、openspec schema 名、约束域目录与红线节名——换一个项目就得改代码。为把 harness 抽成可复用的 pi package（后续 change），先在 Syntopica 原地把这些外置成配置：**行为零变化**，现有 smoke 全部保持通过，Syntopica 自己当第一个消费者。

## What Changes

- 新增 `.pi/project.json`，只放无法从仓库推导的事实：`stack.backend.root`、`stack.frontend.root`（允许为空 = 无前端侧，对应门禁跳过）、`ignorePaths`（可选，默认空；构建产物默认靠 .gitignore 兜底）。
- `.pi/constraint-injection.json` 新增 `domainDir`（默认 `docs/reference/flow`）与 `redlineSection`（默认 `业务约束与不变量`）两个键；`stackSignals` 里的两条路径前缀删除，改由 stack roots 派生，避免两处维护。
- 引擎六处改为读配置：quality-gate（路径归一、后端 cwd、触发判定）、test-scope-guard（后端根）、ui-design-gate（schema 名改读 `openspec/config.yaml`；前端路径前缀）、failure-classify（module 名改读 `<backend.root>/go.mod`；仓库根前缀改用运行时 repoRoot）、edit-map（忽略路径 = gitignore + `ignorePaths`）、constraint-injection（域目录、红线节名）。
- 新增共享 loader `lib/project-profile.ts`：读 `.pi/project.json`、带默认值、mtime 缓存；文件缺失或字段非法时回落到当前 Syntopica 值并一次性 warn。
- 明确**能推导的不声明**：Go module 名（读 go.mod）、仓库根名（运行时 repoRoot）、openspec schema（读 `openspec/config.yaml`）。
- smoke：现有引擎 smoke 不改断言、全部保持通过（配置值 = 原硬编码值）；新增三类用例——配置缺失回落默认值、`stack.frontend.root` 为空时前端侧门禁跳过、go.mod / config.yaml 读取。

**不在本 change**：测试与 lint 命令仍假设 Go + pnpm（换栈是另一个量级）；`scripts/harness/` 项目专属脚本不动（下一步 init 模板化时处理）；模型路由不动；不搬 package。

## Capabilities

### New Capabilities

- `harness-project-profile`: 引擎读取项目布局配置的契约——`.pi/project.json` 字段集、默认值与缺失回落、前端侧为空的语义、「可推导不声明」边界。

### Modified Capabilities

- `constraint-injection`: 合法业务域的真相源从写死的 `docs/reference/flow/*.md` 改为 `domainDir` 配置（默认值不变）；声明域红线提取的节名从写死的「业务约束与不变量」改为 `redlineSection` 配置；判栈路径信号改由 stack roots 派生。

## Impact

- 代码：`.pi/extensions/{quality-gate,test-scope-guard,constraint-injection}.ts`、`.pi/extensions/lib/{ui-design-gate,failure-classify,edit-map}.ts`、新增 `.pi/extensions/lib/project-profile.ts`；`.pi/extensions/tests/` 新增 smoke 用例。
- 配置：新增 `.pi/project.json`；`.pi/constraint-injection.json` 加两键、删两条路径前缀。
- 文档：`docs/reference/harness/pi-extensions.md`（新增「项目布局配置」节，constraint-injection / quality-gate 节各改一句）；`docs/reference/开发执行规范.md` §13 若引用了写死路径则同步。
- 无用户可见界面变化；无 API / 数据 / 依赖变化（引擎仍零第三方 npm 依赖）。
- 部署后无需任何手动操作：`.pi/project.json` 缺失时引擎按默认值运行，等同于现状。
