<!-- domain: harness -->

# harness-project-profile Specification

## Purpose

定义 pi harness 引擎读取「项目布局」配置的契约：哪些事实由项目声明、缺省如何回落、前端侧为空意味着什么、哪些事实必须从仓库推导而不得声明——供引擎各门禁与后续 init 脚手架共同遵守。

## Requirements

### Requirement: 项目布局配置的读取与回落

引擎 SHALL 从仓库根 `.pi/project.json` 读取项目布局配置，字段集限定为 `stack.backend.root`、`stack.frontend.root`、`ignorePaths`（可选）、`qualityGate`（可选，门禁命令集，契约见 `gate-command-config`）、`testScopeGuard`（可选，全量测试守卫适配器，契约见 `gate-command-config`）。文件缺失、JSON 非法、字段类型不符或取值为绝对路径 / 含 `..` 时，该字段 SHALL 视同缺失并回落到内置缺省值；`ignorePaths` 的校验 SHALL 逐元素进行（非字符串、绝对路径、含 `..` 的元素被丢弃并提示，其余合法元素保留），且 MUST 先校验再规范化斜杠——MUST NOT 把绝对路径剥成相对路径后当作合法前缀启用。每类缺失 SHALL 只提示一次（去重范围限于同一扩展模块实例），提示 MUST NOT 阻断任何工具调用；去重 MUST NOT 先占去重位再放弃落账（否则既无账也无提示）。除 `ignorePaths` 与 `qualityGate` 外，内置缺省值 MUST 等于外置前各门禁的硬编码取值；`ignorePaths` 缺省为空数组（通用缺省，不含任何项目特例）；`qualityGate` 不在本规格内置任何命令——文件缺失 / JSON 非法 / 节缺失 / 整节非法时 SHALL 进入空命令集（无自动门禁，见 `gate-command-config`），布局缺省照旧生效。

#### Scenario: 配置文件缺失时的回落
- **WHEN** 仓库中不存在 `.pi/project.json`
- **THEN** **布局侧**照旧：`stack` 根回落内置缺省、`ignorePaths` 为空，`testScopeGuard` / `failure-classify` / `ui-design-gate` 的判定与外置前一致，edit-map 仍按 git 忽略语义判定，仅项目特有的补充前缀失效（不内置任何项目特例）；**门禁侧**与「文件存在但缺节」同形——进入空命令集，即无自动门禁（零命令、零探测、零记账、零锁），MUST NOT 再声称与外置前的门禁命令集等价；会话内收到一次「使用缺省项目布局」提示（`missing-file`），仓库有 `.pi` 目录时另记一条 `missing-quality-gate`，无 `.pi` 目录时按 `gate-command-config` 的例外不落账

#### Scenario: 非法取值视同缺失
- **WHEN** `.pi/project.json` 中 `stack.backend.root` 为 `../elsewhere` 或 `/abs/path`
- **THEN** 该字段按缺省值处理并提示一次，引擎不崩溃、不阻断任何工具调用

#### Scenario: 忽略路径逐元素校验
- **WHEN** `ignorePaths` 为 `["/cache", "../outside", 17, "ok/"]`
- **THEN** 结果为 `["ok"]`，`/cache` 不被剥成 `cache` 后启用，非法元素触发一次提示

#### Scenario: 相对目录写法被规范化
- **WHEN** `stack.backend.root` 为 `./server`
- **THEN** 所有消费方（路径归一、触发判定、Git 路径、约束记账）都使用同一的规范化形式 `server`，不出现「读盘成功但前缀匹配失败」

#### Scenario: 命令集节缺失时只有布局生效
- **WHEN** `.pi/project.json` 只含 `stack` 与 `ignorePaths`
- **THEN** 引擎按声明的布局运行，自动门禁为空（零命令、零探测、零记账、零锁），会话内收到一次「未配置自动门禁」提示；不把两个可选节当作未知键

### Requirement: 前端侧为空的语义

`stack.frontend.root` 为 `null` 或空串 SHALL 表示项目无前端侧：前端路径归一、前端触发判定、前端路径前缀匹配 SHALL 直接跳过（不提示、不阻断）。`stack.backend.root` 不提供空值语义，为空按缺省处理。

#### Scenario: 无前端项目不触发前端门禁
- **WHEN** `stack.frontend.root` 为 `null` 且编辑了任意文件
- **THEN** quality-gate 的前端触发判定为 false，不派发任何前端命令；ui-design-gate 的前端路径前缀匹配不命中

### Requirement: 可推导事实不得声明

以下事实 SHALL 由引擎自行推导，MUST NOT 作为 `.pi/project.json` 字段：Go module 名（读 `<stack.backend.root>/go.mod` 首个 `module` 指令行，按行解析、不跨行读取）、仓库根路径前缀（运行时仓库根）、openspec schema 名（读 `openspec/config.yaml` 顶层 `schema:` 标量，去引号并忽略引号外的行尾注释）。module 名可含多个 `/` 段，路径匹配 MUST 按 `<module>/` 的完整字面边界截尾。配置中出现这些键 SHALL 被忽略并提示一次。推导源读取失败（无 go.mod / 无 config.yaml）时 SHALL 跳过对应的归一或判定并提示一次，MUST NOT 猜测。

#### Scenario: module 名来自 go.mod
- **WHEN** `<stack.backend.root>/go.mod` 声明 `module example-api`
- **THEN** failure-classify 把 `example-api/internal/foo` 归一为 `<stack.backend.root>/internal/foo`，无需任何配置声明

#### Scenario: 多段 module 名
- **WHEN** `go.mod` 声明 `module example.com/team/api`
- **THEN** `example.com/team/api/internal/foo` 归一为 `<stack.backend.root>/internal/foo`；同前缀但不是 module 边界的路径（如 `example.com/team/apix/...`）不被归一

#### Scenario: schema 名来自 openspec 配置
- **WHEN** `openspec/config.yaml` 的 `schema:` 为 `example-ui`
- **THEN** ui-design-gate 按 `example-ui` 判定新 UI 工作流（非 legacy），无需任何配置声明

#### Scenario: schema 行带行尾注释
- **WHEN** `openspec/config.yaml` 写 `schema: "example-ui" # New UI workflow`
- **THEN** 推导结果为 `example-ui`（去引号、去注释），不把注释当成 schema 值的一部分

#### Scenario: 推导源缺失时不猜
- **WHEN** `<stack.backend.root>/go.mod` 不存在
- **THEN** failure-classify 跳过 module 名归一规则并提示一次，其余归一规则照常生效

### Requirement: 忽略路径以 git 忽略语义为主、声明为辅

edit-map 判定编辑归属时的构建产物忽略 SHALL 采用 git 的忽略语义（`git check-ignore`）：**已被跟踪的文件不受忽略规则影响**，仅未跟踪路径按仓库 .gitignore 模式判定；`.pi/project.json` 的 `ignorePaths` 作为补充，对已跟踪与未跟踪路径一视同仁。批量判定因个别路径无法评估（如越过符号链接）而被 git 中断时 SHALL 退化为逐条判定，无法评估的路径按未忽略处理。git 二进制整体不可用或调用失败时，当前批与后续批 SHALL 一律退化为仅按 `ignorePaths` 忽略（不得沿用失败前的缓存判定）并提示一次。判定缓存 SHALL 在仓库 `.gitignore` 变化时失效。

#### Scenario: 未跟踪的构建产物不计入归属
- **WHEN** 某未跟踪路径命中 .gitignore 规则且不在 `ignorePaths` 中
- **THEN** edit-map 将其判为忽略，与外置前对构建产物目录的处理一致

#### Scenario: 已跟踪文件不因 ignore 规则被排除
- **WHEN** 某已跟踪文件的路径命中 .gitignore 规则（如被宽规则覆盖但已入库的技能、测试、研究目录）
- **THEN** edit-map 不将其判为忽略，仍计入编辑归属——与外置前一致

#### Scenario: 批量判定被个别路径中断
- **WHEN** 一批待判定路径中含 git 无法评估的路径（如位于符号链接之下）导致批量调用以致命错误退出
- **THEN** 该批退化为逐条判定，无法评估的路径按未忽略处理，其余路径的判定结果不受影响；该路径若命中 `ignorePaths` 仍被判为忽略

#### Scenario: git 不可用时的退化
- **WHEN** git 禁止忽略判定调用失败（包括批量整体致命错误与二进制缺失）
- **THEN** 当前批与后续批一律只按 `ignorePaths` 判定（不沿用先前缓存的忽略结果），提示一次，不阻断工具调用

#### Scenario: 判定缓存随规则变化失效
- **WHEN** 同一会话内仓库根的 .gitignore 被修改
- **THEN** 之后的判定重新调用 git，不沿用修改前的缓存结果
