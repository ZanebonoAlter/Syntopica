## MODIFIED Requirements

### Requirement: 改动范围→验证命令判定（change-scope 脚本）

系统 SHALL 提供 `scripts/harness/change-scope.sh`，对给定 base ref（默认 `HEAD`）收集改动文件集合（committed/staged/unstaged/untracked，与 doc-impact.sh `changed_files()` 同口径），并按路径映射表输出建议执行的最小验证命令清单。脚本 SHALL 在 POSIX bash 环境（Linux / macOS / WSL）可运行且不触发任何编译命令的执行（只输出命令文本，不代替执行）。

映射表 SHALL 按目录结构自动发现 domain 档位，无需硬编码白名单维护：

| 改动路径 | 输出 |
|---|---|
| `backend-go/internal/<domain>/**`（domain = internal/ 下除 app/models/platform 外的目录，运行时发现） | `go test -short ./internal/<domain>/...`（递归；DB 集成测试在 -short 下自动 skip，无需 Docker） |
| `backend-go/internal/platform/<pkg>/**` | `go test ./internal/platform/<pkg>` + 升级提示（`go vet ./...`） |
| `backend-go/internal/{app,models}/**` 或 `backend-go/cmd/**` | `go build ./...` + `go vet ./...`（不自动 test） |
| `backend-go/go.mod` 或 `go.sum` | 提示全量 `go test ./...` |
| `front/**`（非 .md） | `pnpm lint`；typecheck/test:unit/build 的执行前置按平台提示 |
| `docs/**`、`*.md`、`scripts/**`、`.pi/**` | 无测试命令，提示文档/规范一致性检查 |

#### Scenario: domain 包改动

- **WHEN** 工作区改动含 `backend-go/internal/daily_report/service/foo.go`
- **THEN** 脚本输出含 `go test ./internal/daily_report`

#### Scenario: 新增 domain 零维护

- **WHEN** `backend-go/internal/` 下新增目录 `newdomain` 且改动含 `backend-go/internal/newdomain/x.go`
- **THEN** 脚本无需修改即输出 `go test ./internal/newdomain`

#### Scenario: 骨架变更不自动 test

- **WHEN** 改动仅含 `backend-go/internal/app/router.go`
- **THEN** 脚本输出 `go build ./...` 与 `go vet ./...`，且不输出任何 `go test` 命令

#### Scenario: 前端命令标注跨平台限制

- **WHEN** 改动含 `front/app/components/Foo.vue`
- **THEN** 脚本输出的 `pnpm lint` 可直接在 POSIX bash 执行，typecheck/test:unit/build 命令附带按平台区分的执行前置标注，不暗示这些命令在所有平台都受限

#### Scenario: 未命中路径不猜测

- **WHEN** 改动含映射表未覆盖的路径（如仓库根新建 `tool.exe`）
- **THEN** 脚本输出「无法判定，请手动选择验证命令」，不输出任何猜测性测试命令

### Requirement: 机器可读输出（--json）

`scripts/harness/change-scope.sh --json` SHALL 输出合法 JSON（单行或多行均可），包含字段：

- `base`：实际使用的 base ref
- `paths`：改动文件路径数组
- `targets`：判定出的可执行目标数组，每项 MUST 含 `cmd` 命令文本、`tier` 档位及仓库相对的 `cwd`。`domain` / `platform` / `skeleton` 的 `cwd` 为后端根 `backend-go`，`frontend` 的 `cwd` 为前端根 `front`
- `notices`：提示文本数组（升级提示、平台执行前置标注、无法判定警告），门禁引擎不消费该字段

#### Scenario: quality-gate 消费

- **WHEN** 门禁的 `tier: "domain"` 选择器以 `--json` 运行脚本，且改动含 `backend-go/internal/topicgraph/` 下的路径
- **THEN** 输出可被 `JSON.parse` 解析，且 `targets` 含 `{"cmd":"go test -short ./internal/topicgraph/...","tier":"domain","cwd":"backend-go"}`；选择器按 `tier` 选中该目标，在 `backend-go` 执行，账本 `$.cmd` 为 `cmd` 原文

#### Scenario: 平台标注随宿主变化

- **WHEN** 在不同 POSIX bash 宿主上，使用同一改动集和 base ref 以 `--json` 运行
- **THEN** `targets` 的 `cmd`、`tier` 与 `cwd` 保持一致；宿主相关的执行前置说明只出现在 `notices` 中

### Requirement: quality-gate turn_end 跑影响包 go test

`.pi/extensions/quality-gate.ts` 的 turn_end 门禁 SHALL 按「本回合新增变化」增量路由两侧门禁，触发范围与命令集由 `qualityGate` 决定。配置调用 change-scope（`--json`）的 `tier=domain` 选择器时，匹配的目标 SHALL 由该选择器执行。脚本按相对 base ref 的累计 Git 状态产出目标，不只看本回合新增变化。

**增量路由**：门禁 SHALL 维护会话内改动快照——会话边界（session_start）以当时 git 状态（tracked diff + untracked）初始化，每回合 turn_end 门禁判定后更新为当前 git 状态。本回合触发集 = 当前 git 改动中相对快照新增或内容变化的路径。触发集按 `qualityGate` 声明的侧触发规则判定命中；入选侧执行其配置的命令。会话开始前已存在的工作区残留改动 SHALL NOT 触发任何门禁（非本会话 agent 所为，全量验证由归档门禁兜底）；被跳过的一侧 MUST 不产生 gate.check 事件（与「未运行不记账」一致）。

**执行约束**（既有语义保留）：

- 选择器的目标有单条超时保护（约 120s）和总预算保护（约 5min）；超时输出 warn 不计失败。
- `tier=platform` 与 `tier=skeleton` 的目标不由 `tier=domain` 的选择器执行；侧内静态命令仍按配置执行。
- 测试失败与 lint 失败同机制处理（steer 消息回喂，agent 必须修复或显式说明豁免理由）。
- 门禁 SHALL 只执行配置中与平台无关或平台已适配的命令集，MUST NOT 因平台能力变化而扩大门禁范围；未配置为自动门禁的验证留给 agent 手动执行或由归档门禁兜底。

#### Scenario: domain 改动触发自动测试

- **WHEN** 本轮改动命中后端触发规则，且本轮执行的选择器从脚本收到影响包的 `tier=domain` 目标
- **THEN** 选择器执行该目标，失败时以 steer 消息回喂失败输出

#### Scenario: DB 依赖包跳过

- **WHEN** 脚本返回的 `tier=domain` 目标覆盖含 DB 集成测试的包
- **THEN** 选择器按 `cmd` 原文执行该目标，目标按脚本映射表使用短测，DB 集成测试自动跳过

#### Scenario: 前端改动行为不变

- **WHEN** 本轮仅命中前端触发规则，前端命令集只声明一条 `kind: "lint"` 的命令，后端无粘性失败
- **THEN** 门禁仅执行该 lint 命令，按其 `label` 记账，不执行未配置的验证命令

#### Scenario: 残留前端脏文件不触发前端门禁

- **WHEN** 会话开始前工作区已存在前端脏文件（残留 diff/untracked），本回合改动仅命中后端触发规则且前端无粘性失败
- **THEN** 门禁按后端配置执行，前端命令不执行，不产生任何前端命令的 `gate.check` 事件

#### Scenario: 会话前残留改动不触发首轮门禁

- **WHEN** 会话启动时工作区含上个会话遗留的后端+前端脏文件，本回合 agent 未编辑任何代码（纯对话）
- **THEN** 触发集为空，不执行任何门禁命令，本回合零 gate.check 事件

#### Scenario: 修复循环每轮按新变化触发对应侧

- **WHEN** 前一回合某后端命令失败（steer 回喂），本回合 agent 修复命中后端触发规则的文件
- **THEN** 该文件相对快照有新变化，后端按配置重新执行门禁；前端无新命中且无粘性失败时继续跳过
