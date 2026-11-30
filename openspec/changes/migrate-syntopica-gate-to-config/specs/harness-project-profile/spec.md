## MODIFIED Requirements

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
