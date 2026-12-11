## MODIFIED Requirements

### Requirement: 改动范围→验证命令判定（change-scope 脚本）

系统 SHALL 提供 `change-scope.sh`（缺省路径 `scripts/harness/change-scope.sh`），对给定 base ref（默认 `HEAD`）收集改动文件集合（committed/staged/unstaged/untracked，与 doc-impact.sh `changed_files()` 同口径），并按路径映射表输出建议执行的最小验证命令清单。脚本 SHALL 在 POSIX bash 环境（Linux / macOS / WSL）可运行且不触发任何编译命令的执行（只输出命令文本，不代替执行）。

脚本的路径触发、排除映射与 tier→cwd SHALL 使用由调用方通过 argv 提供的有效 `stack.backend.root`、`stack.frontend.root`，以下记为 `<backend>`、`<frontend>`。路径匹配 MUST 按仓库相对的目录边界；每侧没有有效根时 SHALL 跳过该侧的映射，MUST NOT 假定根为 `backend-go` 或 `front`。映射表 SHALL 按目录结构自动发现 domain 档位，无需硬编码白名单维护：

| 改动路径 | 输出 |
|---|---|
| `<backend>/internal/<domain>/**`（domain = 该侧 internal/ 下除 app/models/platform 外的目录，运行时发现） | `go test -short ./internal/<domain>/...`（递归；DB 集成测试在 -short 下自动 skip，无需 Docker） |
| `<backend>/internal/platform/<pkg>/**` | `go vet ./...`（`tier=platform`；不跑单包 test，也不发升级提示） |
| `<backend>/internal/{app,models}/**` 或 `<backend>/cmd/**` | `go build ./...` 与 `go vet ./...`（`tier=skeleton`，不自动 test） |
| `<backend>/go.mod` 或 `<backend>/go.sum` | 不出命令，只发一条提示：建议全量 `go test ./...`（不自动执行） |
| `<frontend>/**`（非 .md） | `pnpm lint`（`tier=frontend`）+ 一条固定提示：typecheck/test:unit/build 不属本条门禁范围，留给人工与归档门禁 |
| 其余后端路径 `<backend>/*`（未被上面映射命中） | 不出命令，发「无法判定（后端非映射路径）」提示 |
| 非代码路径（`*.md`、`docs/`、`scripts/`、`.pi/`、`openspec/`、`.agents/`、`.gitignore`、`LICENSE`、`artifacts/`、`tests/`、`data/`、图片/音视频/字体/日志/压缩包后缀） | 静默跳过：既不产出命令也不告警（只防代码路径漏判，不拿产物刷屏） |

每类命令按 `tier` 聚合去重（同一 tier 同一命令文本只出一次），提示也去重。

#### Scenario: domain 包改动

- **WHEN** 后端根配置为 `server`，工作区改动含 `server/internal/daily_report/service/foo.go`
- **THEN** 脚本输出含 `go test -short ./internal/daily_report/...`（带 `-short` 与递归 `/...`，`tier=domain`、`cwd=server`）

#### Scenario: 新增 domain 零维护

- **WHEN** 已配置的后端侧根的 `internal/` 下新增目录 `newdomain`，且改动含该目录下的 `x.go`
- **THEN** 脚本无需修改即输出 `go test -short ./internal/newdomain/...`

#### Scenario: 骨架变更不自动 test

- **WHEN** 后端根配置为 `server`，改动仅含 `server/internal/app/router.go`
- **THEN** 脚本输出 `go build ./...` 与 `go vet ./...`，且不输出任何 `go test` 命令

#### Scenario: platform 档只跑 vet

- **WHEN** 后端根配置为 `server`，改动仅含 `server/internal/platform/logger/log.go`
- **THEN** 脚本输出 `go vet ./...`（`tier=platform`），不输出任何 `go test ./internal/platform/<pkg>`，也不发「升级到全量测试」类提示

#### Scenario: 前端命令标注跨平台限制

- **WHEN** 前端根配置为 `web`，改动含 `web/app/components/Foo.vue`
- **THEN** 脚本输出的 `pnpm lint`（`tier=frontend`、`cwd=web`）可直接在 POSIX bash 执行；`notices` 只含一条固定范围说明——typecheck/test:unit/build 不属本条门禁范围，留给人工与归档门禁——不按平台区分、不声称按平台标注

#### Scenario: 非代码路径不告警

- **WHEN** 改动仅含 `docs/reference/flow/reading.md` 与 `.pi/project.json`
- **THEN** 脚本不输出任何 target，`notices` 也为空（非代码路径不在「无法判定」口径内）

#### Scenario: 未命中路径不猜测

- **WHEN** 改动含映射表未覆盖的代码路径（如仓库根新建 `tool.exe`）
- **THEN** 脚本输出「无法判定（未知路径）— 请手动选择验证命令」类提示，不输出任何猜测性测试命令

#### Scenario: 依赖文件按后端根识别

- **WHEN** 后端根为 `server`，改动仅含 `server/go.mod` 与 `server/go.sum`
- **THEN** 不输出 target，仅输出一条建议手动执行全量 `go test ./...` 的提示

#### Scenario: 侧根缺失时不猜原项目目录

- **WHEN** `stack` 未配置，改动含看似可以匹配旧布局的 `backend-go/internal/example/x.go` 与 `front/app/components/Foo.vue`
- **THEN** 不把路径归入任何侧，不输出后端或前端 target

### Requirement: 机器可读输出（--json）

`change-scope.sh --json` SHALL 输出合法 JSON（单行或多行均可），包含字段：

- `base`：实际使用的 base ref
- `paths`：改动文件路径数组
- `targets`：判定出的可执行目标数组，每项 MUST 含 `cmd` 命令文本、`tier` 档位及仓库相对的 `cwd`。`domain` / `platform` / `skeleton` 的 `cwd` 为有效的 `stack.backend.root`，`frontend` 的 `cwd` 为有效的 `stack.frontend.root`。**这是本脚本自己的输出纪律**：通用 selector 协议里 `targets[].cwd` 是可选的（缺省 = 声明该 selector 的命令所在侧根，见 main spec `gate-command-config` 的 `cwd?`），引擎 MUST NOT 把「本脚本必带」升格成协议硬要求，也不能因为缺省而把 target 跑错目录
- `notices`：提示文本数组（依赖变更提示、前端范围固定说明、无法判定警告），门禁引擎不消费该字段；脚本不探测宿主，`notices` 不随平台变化

#### Scenario: quality-gate 消费

- **WHEN** 门禁的 `tier: "domain"` 选择器以 `--json` 运行脚本，后端根为 `server`，且改动含 `server/internal/topicgraph/` 下的路径
- **THEN** 输出可被 `JSON.parse` 解析，且 `targets` 含 `{"cmd":"go test -short ./internal/topicgraph/...","tier":"domain","cwd":"server"}`；选择器按 `tier` 选中该目标，在 `server` 执行，账本 `$.cmd` 为 `cmd` 原文

#### Scenario: 平台标注随宿主变化

- **WHEN** 在不同 POSIX bash 宿主上，使用相同的侧根、改动集和 base ref 以 `--json` 运行
- **THEN** 输出不再有任何宿主相关的执行前置标注：`targets` 与 `notices` 逐字一致（`cmd`、`tier`、`cwd` 都不变）；脚本不探测宿主，执行差异由门禁执行器处理，不由脚本表达
