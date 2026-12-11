<!-- domain: harness -->

# gate-command-config Specification

## Purpose

TBD - created by archiving change externalize-toolchain-commands. Update Purpose after archive.

## Requirements

### Requirement: 配置化路径的执行

配置化路径 SHALL 先在 PATH 上解析 `argv[0]`（win32 按 PATHEXT；非 win32 先找同名文件，找不到且 `cmd.exe` 可达时再按 PATHEXT），工具链探测与执行 MUST 共用同一解析结果。执行方式 SHALL 由解析到的文件类型与运行平台决定：普通可执行文件以直接参数方式执行（`argv[0]`、其余参数、`cwd` = `<repoRoot>/<cwd>`、超时 `timeoutMs`）；win32 原生下的 `.exe` / `.com` 在侧 `env` 为空时以绝对路径直接执行（`env` 非空时同 `.cmd` 经 cmd.exe `set`）；`.cmd` / `.bat`，以及 WSL（非 win32 且 `cmd.exe` 可达）下的 `.exe` / `.com` / `.cmd` / `.bat`，SHALL 经 `cmd.exe /d /c` 执行，命令 MUST 以独立参数传入（`cd /d <cwd>`、`&&`、`set K=V`、可执行文件、各参数各为一项，任何一项 MUST NOT 含引号），`cwd` 经 `cd /d` 设置。环境变量 MUST 以不依赖执行通道 env 支持的方式施加：直接参数形态用 `env K=V … <argv>` 前缀，cmd.exe 形态用 `set K=V &&`。拼入 cmd.exe 的每一项 MUST 做保守校验：含 `"` `^` `&` `|` `<` `>` `%` `!` `(` `)` 或换行的项 MUST 导致该命令被拒绝，MUST NOT 执行。被拒绝的命令 MUST 不落 `gate.check`、不计粘性，其提示 MUST 在会话内可见且记入事实账本（按 label 每会话一次）。执行前 MUST 先解析 `argv[0]`，解析失败时 MUST 按环境故障处理（不执行、不落账、不计粘性）并提示一次；执行结果含 `spawn … ENOENT` 形态 MUST 归因为环境故障。`selector` 产生的 target 例外：始终以 `bash -c` 执行。工具链探测 SHALL 对该侧 `requires` 逐个做文件可达性检查，任一不可达则该侧整体跳过（fail-open）并按既有 `toolchain-down` 口径记账提示；`requires` 为空或省略时不探测。调度、锁、采样、归属及账本 payload 字段集 SHALL 遵循各自的门禁契约（见 `gate-concurrency-control` 与 `harness-fact-log`）。门禁 MUST NOT 做每回合链路预探；WSL interop 故障 SHALL 由执行输出中的环境特征识别（见 `gate-interop-health`）。

#### Scenario: 直接参数执行
- **WHEN** 后端命中且命令 `argv` 为 `["go","vet","./..."]`、侧 `env` 为 `{"GOMAXPROCS":"2"}`
- **THEN** 以可执行文件 `env`、参数 `["GOMAXPROCS=2","go","vet","./..."]`、`cwd` = `<repoRoot>/<backend.root>` 执行一次；侧 `env` 为空时直接以 `go` 为可执行文件

#### Scenario: 工具链缺失整侧短路
- **WHEN** `requires` 为 `["mvn","java"]` 且 `mvn` 不在 PATH
- **THEN** 本轮后端命令均不执行，记一条 `toolchain-down`（`target: "backend"`）并提示环境问题；前端照常

#### Scenario: Windows 下 .cmd 垫片经 cmd.exe
- **WHEN** win32 原生，命令 `argv` 为 `["mvn","-B","-DskipTests","compile"]` 且解析到 `mvn.cmd`
- **THEN** 以 `cmd.exe`、参数 `["/d","/c","cd","/d","<cwd>","&&","<mvn.cmd 绝对路径>","-B","-DskipTests","compile"]`、`cwd` = `<repoRoot>/<cwd>` 执行一次；各项不含引号，含空格的项由执行通道加引号

#### Scenario: WSL 下经 cmd.exe 并以 cd /d 设 cwd
- **WHEN** 进程为 Linux、`cmd.exe` 可达，仓库在 `/mnt/c/work/proj`，命令解析到 `/mnt/c/.../mvn.cmd`
- **THEN** 以 `cmd.exe`、参数 `["/d","/c","cd","/d","C:/work/proj/<cwd>","&&","C:/.../mvn.cmd","-B","-DskipTests","compile"]` 执行；仓库不在 `/mnt/<盘符>/` 下时该命令被拒绝并提示

#### Scenario: cmd.exe 形态下的环境变量
- **WHEN** 命令走 cmd.exe 形态且侧 `env` 为 `{"JAVA_TOOL_OPTIONS":"-Xmx2g -Dfile.encoding=UTF-8"}`
- **THEN** `&&` 之后多出 `set`、`JAVA_TOOL_OPTIONS=-Xmx2g -Dfile.encoding=UTF-8`、`&&` 三项，执行通道给含空格的那项加引号后恰为 cmd 的 `set "K=V"` 形态

#### Scenario: 参数含 CMD 元字符被拒绝
- **WHEN** 命令走 cmd.exe 形态且某参数含 `&` 或 `"` 或 `%` 或 `(`
- **THEN** 该命令不执行、不落 `gate.check`、提示一次（会话内可见且落账），同侧其余命令照常

#### Scenario: 可执行文件解析失败按环境故障
- **WHEN** 配置化命令的 `argv[0]` 在 PATH 上解析不到且 `requires` 未声明
- **THEN** 该命令不执行、不落 `gate.check`、不计粘性，提示一次为环境问题；同侧其余命令照常

#### Scenario: 探测与执行解析一致
- **WHEN** `requires` 为 `["mvn"]` 且 PATH 上只有 `mvn.cmd`（没有名为 `mvn` 的文件）
- **THEN** 非 win32 且 `cmd.exe` 不可达时判不可达（整侧 `toolchain-down`）；win32 或 `cmd.exe` 可达时判可达，且执行用的就是那个 `mvn.cmd`

#### Scenario: 超时上限
- **WHEN** 某命令 `timeoutMs` 声明为 180000
- **THEN** 接受；声明 180001 则该命令被丢弃并提示

### Requirement: 选择器 JSON 协议

命令可声明 `selector` 代替 `argv`：`{adapter:"json-script", script, from?, args?, tier?, timeoutMs?, budgetMs?}`。`script` 为 `from` 指定基准根内的相对路径，`from` 仅取 `repo` 或 `package`，缺省 `repo`，不继承 `harness.scripts.from`。`script` 已带从其基准根起的相对路径，不再拼接 `harness.scripts.root`。引擎 SHALL 复用 `harness-hook-resolution` 的基准根、路径校验与存在性预检协议，以 `bash <解析出的脚本路径> <args...>` 执行，显式传仓库根 cwd（15 秒超时，上限 30000）。`args` 缺省空数组，`tier` 缺省不筛选。

引擎 SHALL 解析标准输出的 JSON `{targets:[{cmd, tier, cwd?}]}`，取 `tier` 匹配项按顺序串行执行；每条 target 以 `bash -c <cmd>` 在 `<repoRoot>/<cwd ?? 侧根>` 执行，其 `label` 为 `cmd` 原文，所属侧为声明它的命令的侧；每条开始前 SHALL 比较 `budgetMs`（缺省 300000）预算，超预算的 target 跳过并提示、不落账。target SHALL 继承所属侧的 `env`；target 的 `cmd` 与任一侧静态 `label` 相同时 MUST 拒绝执行该 target 并提示一次。

选择器路径解析或存在性预检失败、脚本非零退出或 JSON 非法时，SHALL 按 `selector-failed` 提示一次、跳过该命令且不写该命令的 `gate.check`，MUST NOT 回落为任何静态命令或硬阻断 agent。选择器被超时或中止（如 abort）时 SHALL 静默跳过，不记为选择器失败。

#### Scenario: 按 tier 过滤执行
- **WHEN** selector 脚本输出 `{"targets":[{"cmd":"go test -short ./internal/a/...","tier":"domain"},{"cmd":"pnpm lint","tier":"frontend"}]}` 且 `tier` 为 `domain`
- **THEN** 只执行第一条，账本 `$.cmd` 为该 `cmd` 原文，所属侧为后端

#### Scenario: target 撞名被拒绝
- **WHEN** selector 输出的某 target `cmd` 与同侧某静态命令的 `label` 相同
- **THEN** 该 target 不执行、不落 `gate.check`、提示一次；其余 target 照常

#### Scenario: 选择器被中止不记失败
- **WHEN** selector 脚本因 abort 以 143 退出
- **THEN** 跳过该命令，不记 `selector-failed`、不提示

#### Scenario: 选择器失败不猜
- **WHEN** selector 脚本退出码非零或输出不是合法 JSON
- **THEN** 该命令本轮跳过并提示一次，不执行任何替代命令

#### Scenario: 未声明来源仍为仓库相对
- **WHEN** selector 的 `script` 为 `scripts/harness/change-scope.sh`、省略 `from`，即使 `harness.scripts.from` 为 `package`
- **THEN** 仍从仓库根解析该相对路径并预检，显式以仓库根为 cwd 执行，不追加通用钩子的脚本目录前缀

#### Scenario: 包来源脚本在仓库根执行
- **WHEN** selector 声明 `{script:"hooks/change-scope.sh", from:"package"}` 且脚本存在于包内
- **THEN** 执行包根下的脚本，selector cwd 仍为仓库根；它产出的 target cwd 仍按 JSON 协议解释

#### Scenario: 预检失败不阻断选择器所在侧
- **WHEN** selector 声明的脚本在所选基准根下不存在
- **THEN** 不启动脚本，本轮按 `selector-failed` 跳过该命令、提示一次、不写该命令的 `gate.check`，同侧其他命令不受影响

### Requirement: 解析器与守卫按配置选择

`parser` 取 `go-toolchain`（缺省）或 `generic-path`（只保留通用 `path.ext:LINE[:COL]` 与整行裸路径规则，另认 `file:[LINE]` / `file:[LINE,COL]` 方括号形式；MUST NOT 走 Go 包锚点，MUST NOT 因非 Go 输出发出 go.mod 相关提示）。`go-toolchain`（原 `legacy-gate`）的规则包括 Go 包锚点、golangci/vet 文件定位、eslint stylish 与通用路径。`extractFailurePaths` SHALL 接受可选 `parser` 参数，省略时行为不变。`.pi/project.json` 的可选节 `testScopeGuard.adapter` 取 `go-test`（缺省，现有分类器）或 `off`（入口放行、不记账、不提示）；其它取值视同 `go-test` 并提示一次。

#### Scenario: 方括号行号被归因
- **WHEN** `parser` 为 `generic-path`，输出含 `[ERROR] src/main/java/Foo.java:[12,5] cannot find symbol`
- **THEN** 归因候选路径含侧相对的 `src/main/java/Foo.java`（经既有的侧形态展开后与 `<backend.root>/src/main/java/Foo.java` 匹配）

#### Scenario: 非 Go 输出不触发 go.mod 提示
- **WHEN** `parser` 为 `generic-path`，输出含 `FAIL src/test/java/FooTest.java`
- **THEN** 不读取 go.mod、不发出 `go-mod-missing` 提示

#### Scenario: 守卫关闭
- **WHEN** `testScopeGuard.adapter` 为 `off` 且工具调用含 `cd <backend.root> && mvn test`
- **THEN** 调用放行，无 `policy.decision`，无提示

#### Scenario: 守卫缺省不变
- **WHEN** 无 `testScopeGuard` 节
- **THEN** test-scope-guard 的分类、豁免、`soft` / `hard` / `off` 配置与外置前完全一致

### Requirement: 同侧命令短路

声明了 `shortCircuit` 的命令非零退出，且输出（stdout+stderr）含 `onOutputIncludes` 中任一子串时，quality-gate SHALL 跳过同侧其后的命令以及该侧 selector 的后续 target：本回合不执行、不落 `gate.check`、不提示，另一侧不受影响。短路只在本回合生效，下回合该侧入选时 SHALL 照常从第一条命令开始。命令成功退出，或非零退出但输出未命中任何子串时，MUST NOT 短路。selector 的 target MUST NOT 继承声明它的命令的 `shortCircuit`。

#### Scenario: lint 编译错误短路同侧
- **WHEN** 后端 lint 声明 `shortCircuit.onOutputIncludes: ["typechecking error"]`、`scope: "rest-of-side"`，非零退出且输出含 `typechecking error`，其后配置了 vet、build 与 selector
- **THEN** 本回合 vet、build 与 selector 均不执行，未展开任何后续 target，不落它们的 `gate.check`，也不提示跳过；下回合该侧入选时重新从 lint 开始

#### Scenario: Maven 编译失败也可短路
- **WHEN** Maven compile 命令声明 `shortCircuit.onOutputIncludes: ["COMPILATION ERROR"]`、`scope: "rest-of-side"`，非零退出且输出含 `COMPILATION ERROR`
- **THEN** 同侧后续命令与 selector target 不执行、不落 `gate.check`、不提示，短路不依赖 Go 工具链

#### Scenario: 普通 lint 失败不短路
- **WHEN** 声明了 `shortCircuit` 的 lint 命令非零退出，但输出仅含普通 lint 问题，未命中任何子串
- **THEN** 同侧其余命令及 selector target 照常执行

#### Scenario: selector 的 target 失败不短路后续目标
- **WHEN** selector 命令声明了 `shortCircuit`，其中一个 target 非零退出且输出含该命令声明的子串
- **THEN** target 不继承 `shortCircuit`，同侧其余 target 与后续命令照常执行

### Requirement: 门禁命令集的声明与缺失语义

`.pi/project.json` 的可选节 `qualityGate` SHALL 声明两侧各自的自动门禁命令集：`sides.<side>` 含 `commands[]`（顺序即执行顺序）、可选 `trigger`（`includeSuffixes` / `includeNames` / `excludeSuffixes`）、`requires`（可执行文件名数组）、`env`、`parser`。每条命令 SHALL 有侧内唯一的 `id`、`kind`（lint / vet / build / test / typecheck）、`argv` 或 `selector` 之一；`label` 可省（缺省 `<side>.<id>`，MUST 在两侧全部命令中唯一，重复者丢弃并提示），`cwd` 可省（缺省该侧根，取值 MUST 为仓库内相对路径），`timeoutMs` 可省（缺省 120000，MUST NOT 超过 180000）；`shortCircuit` 可省，声明时 MUST 为对象 `{onOutputIncludes, scope}`：`onOutputIncludes` 为非空字符串数组（每项均为非空字符串），`scope` 仅允许 `rest-of-side`。`shortCircuit` 非法时 SHALL 丢弃该命令并提示。该节缺失或整节非法时，该仓 SHALL 无自动门禁（两侧零命令、零探测、零记账、零锁），并在会话内按原因提示一次（落账位不存在的例外见「配置文件缺失」场景）；原因码 SHALL 按情形分开：配置文件或 `qualityGate` 节不存在 → `missing-quality-gate`（文件本身不存在时另有 `missing-file`），JSON 读失败 / 语法非法 → `invalid-json` 且 MUST NOT 附带 `missing-quality-gate`，节存在但整节值非法 → `invalid-quality-gate`。提示去重 MUST NOT 先占位再放弃落账（否则该仓既无账也无提示）；仓库无 `.pi` 目录时记账位不存在（不替他人仓库建 `.pi/harness`），该情形 MUST NOT 占去重位，`.pi` 就绪后仍须落账一次。

#### Scenario: 节缺失时无自动门禁
- **WHEN** `.pi/project.json` 合法且已读到，但没有 `qualityGate` 键
- **THEN** 两侧零命令、零探测、零记账、零锁；会话内收到一次「本仓未配置自动门禁」提示（`missing-quality-gate`）

#### Scenario: 配置文件缺失
- **WHEN** `.pi/project.json` 不存在（`.pi` 目录可能同时不存在）
- **THEN** 布局按内置缺省生效，两侧零命令、零探测、零记账、零锁；会话内按原因给出 `missing-file` 与 `missing-quality-gate` 两条提示，两条互不替代。仓库有 `.pi` 目录时两条 MUST 都写进事实账本（MUST NOT 因去重占位而漏写）；仓库连 `.pi` 目录都没有时不落账（记账需 `mkdir -p .pi/harness`，不替他人仓库造目录）——本契约下 loader 只经 `policy.decision` 提示，不另开 steer / notice 通道，因此该情形 MUST NOT 占去重位（`.pi` 就绪后仍须补落一次），且 MUST NOT 把「未落账」当作「已提示过」而永久静默

#### Scenario: 配置文件无法解析
- **WHEN** `.pi/project.json` 存在但读失败 / 不是合法 JSON / 顶层不是对象
- **THEN** 布局按内置缺省生效，两侧零命令、零探测、零记账、零锁；会话内收到一次 `invalid-json` 提示，MUST NOT 同时报 `missing-quality-gate`（「无法判定节是否存在」≠「没有这个节」）

#### Scenario: Java + Vue 3 项目声明命令集
- **WHEN** `sides.backend.commands` 为 `[{id:"compile",kind:"build",argv:["mvn","-B","-DskipTests","compile"]}]`、`requires` 为 `["mvn","java"]`；`sides.frontend.commands` 为 `[{id:"lint",kind:"lint",argv:["pnpm","exec","eslint","."]}]`
- **THEN** 后端命中时在 `<backend.root>` 执行 `mvn -B -DskipTests compile`，账本 `$.cmd` 为 `backend.compile`；前端命中时执行 eslint，`$.cmd` 为 `frontend.lint`

#### Scenario: 自定义 label 落账
- **WHEN** 某命令声明 `label: "mvn compile"`
- **THEN** 账本 `gate.check.payload.cmd` 与转绿 / 外部失败提示都用 `mvn compile`，下游按 `$.cmd` 分组的脚本无需改动

#### Scenario: 触发范围由配置决定
- **WHEN** `sides.backend.trigger` 为 `{includeSuffixes:[".java"], includeNames:["pom.xml"]}`
- **THEN** 本回合新增或变化的 `.java` 或侧根直属 `pom.xml` 命中后端触发，改 `.md` 不命中；未声明 `trigger` 时该侧根下所有路径（含子目录）都命中

#### Scenario: 命令非法被丢弃
- **WHEN** 某命令缺 `id`、或既有 `argv` 又有 `selector`、或 `cwd` 为 `../x`、或 `timeoutMs` 为 300000、或 `shortCircuit.scope` 为 `all`
- **THEN** 该命令被丢弃并提示一次，同侧其余合法命令照常执行

#### Scenario: 整节非法视同缺失
- **WHEN** 配置文件本身合法、`qualityGate` 键能读到，但其值不是对象，或其中 `sides` 不是对象
- **THEN** 视同无 `qualityGate`，两侧零命令、零探测、零记账、零锁；会话内仅提示一次 `invalid-quality-gate`，MUST NOT 同时报 `missing-quality-gate` 或 `invalid-json`

#### Scenario: 命令集为空的侧不跑门禁
- **WHEN** `sides.frontend.commands` 为 `[]` 且本回合改了前端文件
- **THEN** 前端侧不执行任何命令、不探测 `requires`、不抢前端锁；后端不受影响

### Requirement: 命令身份四分离与侧归属

配置化路径下，命令的内部身份 SHALL 为 `(side, id)`，账本与提示 SHALL 用 `label`；粘性失败、失败报告、采样状态 SHALL 仍以 `label` 字符串为键，`label` 在两侧全部命令中重复时后声明的命令 SHALL 被丢弃并提示。会话内该侧生效配置（label 集、`requires`、`env`、`parser`、命令内容）任一变化 SHALL 使该侧的探测缓存与粘性 / 报告 / 采样状态失效并提示一次。粘性失败唤醒哪一侧 SHALL 查「label → 侧」登记表判定，MUST NOT 以「不是某个 label」推断侧；未知 label SHALL 被丢弃（不唤醒任何侧）并提示一次。

#### Scenario: 前端失败不唤醒后端
- **WHEN** 上一回合 `frontend.lint` 失败被粘住，本回合纯对话
- **THEN** 只重跑前端命令，不执行任何后端命令，不探测后端工具链

#### Scenario: 未知 label 不唤醒
- **WHEN** 粘性集合中存在登记表没有的 label（如会话中途配置变更）
- **THEN** 该 label 被丢弃并提示一次，不唤醒任何侧

#### Scenario: 只改 requires 也使缓存失效
- **WHEN** 会话中途把 `sides.backend.requires` 从 `[]` 改为 `["mvn"]` 且 `mvn` 不可达
- **THEN** 下一回合后端整体 `toolchain-down` 短路，不沿用改动前的探测缓存

#### Scenario: 禁用前端清掉该侧全部粘性
- **WHEN** `stack.frontend.root` 为 `null` 且粘性集合含前端 label
- **THEN** 前端侧的粘性 / 报告全部清除，后端粘性保留
