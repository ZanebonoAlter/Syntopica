## Context

`backend-go/.golangci.yml` 有 7 条 depguard boundary 规则，只 deny 对方的 `handler/service/repository/models` 四层；自定义子包不在列。`run.tests: false`。`scripts/harness/check-standards.sh:142-171` 只查 `handler/`。共享模型白名单在 `.golangci.yml:431-468` 注释里。

存量（2026-12-16 实测）：
- A1 漏网 import 6 处：`admin/handler→datasources/wiring` 2、`dataenrichment→datasources/wiring` 1、`app→datasources/wiring` 1、`tagmanagement→reader/search` 3。
- A2 handler 直接 DB 11 文件（admin 4 / discovery 4 / tagmanagement 1 / 其余 2，含 `.Raw(` / `.Exec(`）。
- A3 存量未知，实现时先跑一次量数。
- A4 `internal/models` 24 个导出 struct，注释登记 18+1。
- A5 admin 无 `service/`、discovery 无 `repository/`、datasources 无三层子包。

## Goals / Non-Goals

- G1 五条规则有机器检查。G2 存量基线豁免、只降不升。
- N1 不修存量违规本身。N2 不改业务函数体。N3 不加新 linter 插件。

## Decisions

### D1. A1 用 depguard 前缀匹配补子包，不用新 linter → G1

- **结论**：每条 boundary 规则的 deny 列表追加 `syntopica-backend/internal/<域>/<自定义子包>`。depguard 的 `pkg:` 是前缀匹配，所以 `reader/search` 一条就覆盖 `reader/search/*`。6 处存量在**调用方文件对应 import 行尾**加 `//nolint:depguard // backend-architecture-gates: 临时豁免，解除条件=<B 档哪一项>`（行级生效，review 实测；不放文件头以免整文件被豁免）。
- **落点**：backend-go/.golangci.yml
- **取舍**：另一种做法是把所有子包都改成四层命名——要动目录，违反 N2。前缀匹配零目录改动。

### D2. A2 用 Go 架构测试而不是 depguard → G1

- **结论**：新增 `internal/archtest/handler_db_test.go`：遍历 `internal/*/handler/**` 非 `_test` 文件，正则匹配 `database\.DB\b|\.Raw\(|\.Exec\(`，命中文件集合必须 ⊆ 基线集合（常量），差集非空即 fail 并打印新文件。基线只降不升：若基线里有文件已不再命中，测试打印提醒（不 fail），由人删掉基线条目。
- **落点**：backend-go/internal/archtest/handler_db_test.go
- **取舍**：depguard 拦不了「用哪个符号」，只能拦 import；`database.DB` 是包级变量，import 了 `platform/database` 不代表碰 DB。架构测试能用正则精确到符号。和前端 `primitives-contract.test.ts` 同款做法，用户已熟悉。

### D3. A3 先量后定 → G1

- **结论**：`run.tests: true` 后跑一次 `golangci-lint run ./...`，按 linter 分组统计存量问题数。≤50 条全部修；>50 条对 `_test.go` 加 `exclude-rules` 临时关闭最吵的 ≤3 个 linter，每条写 `# TODO(backend-architecture-gates): 存量 N 条，解除条件=...`。不关 `depguard`、`go vet` 类。
- **落点**：backend-go/.golangci.yml
- **取舍**：直接全修可能改几百个测试文件，违反「最小改动」；直接全关等于没守。先量再定是唯一诚实的做法。

### D4. A4 白名单用测试守，表放 models 包 → G1

- **结论**：`internal/models/whitelist_test.go` 用 `go/parser` 扫本包所有非 `_test` 文件的 `type X struct`，导出名集合必须 == 白名单集合（双向：多了 fail、少了也 fail）。白名单是同文件的 `[]struct{Name, Consumers, Reason}`，从现有注释 18+1 迁移并补齐到 24。额外一条：每个 Name 的 Consumers 用 `go/packages` 或 grep 核实 ≥2 个业务域 import——**本 change 不做**（N1），只登记。
- **落点**：backend-go/internal/models/whitelist_test.go
- **取舍**：放 depguard 做不到（depguard 是 import 维度不是 struct 维度）。放 check-standards 要解析 Go，不如 Go 自己解析自己。

### D5. A5 在 check-standards 第 2 段加 service/repository 检查，存量走 WARN → G1

- **结论**：第 2 段现有「必须有 handler/」之后加「必须有 service/ 和 repository/」；缺失且在 `flowPackageExcludes` 或新加的 `THREE_TIER_EXEMPT` 列表里打 WARN 不 fail，不在列表里 fail。`THREE_TIER_EXEMPT` 初始值：admin（无 service）、discovery（无 repository）、datasources（平铺），每项带 change 名注释。
- **落点**：scripts/harness/check-standards.sh
- **取舍**：直接 fail 会让归档门禁立刻红；WARN + 登记是守门「只降不升」的 shell 版。

### D6. 五条规则的基线登记处统一 → G2

- **结论**：A1 的 nolint 注释在调用方文件；A2 基线在测试常量；A3 的 exclude-rules 在 yml；A5 的 EXEMPT 在 sh。**不**再建一个统一基线文件——分散在各规则旁边最不容易过期。但 `package-layout.md` 新增「机器守门」节列一张表：规则 | 工具 | 基线在哪 | 怎么解除。
- **落点**：docs/reference/standard/backend/package-layout.md
- **取舍**：统一基线文件要再写一个同步工具，过度工程。

### D7. A3 lint 耗时缓解：纯测试回合降级 fast-only（用户拍板） → G1

- **结论**：`run.tests: true` 后每回合 lint 3.5s→10.3s（约 3 倍）。`quality-gate.ts` 新增 `isTestOnlyGoChange`：本回合触发集非空且全是 `_test.go` 时，后端 lint 追加 `--fast-only`。实测 `--fast-only` 只激活 3 个 linter（depguard / gofmt / ineffassign），errcheck / govet / unused / staticcheck 在纯测试回合**跳过**。
- **落点**：.pi/extensions/quality-gate.ts、tests/quality-gate.behavior.smoke.cjs（E2a/E2b）
- **取舍**：用户 2026-12-16 在三选一里选「保留降级」。理由：quality-gate 的 lint 只是回合内快速反馈，归档门禁与 pre-push 仍跑全量，问题最晚归档时红；纯测试回合多耗 7 秒换不来对应价值。已知代价：纯测试改动里的 errcheck / unused 类问题会推迟到归档才暴露——接受。非纯测试改动与粘性重跑仍走完整 lint。

## Risks / Trade-offs

- A3 打开测试 lint 可能让 quality-gate 每回合跑的 lint 变慢（扫描文件数翻倍）。实现时量一次 lint 耗时，若 >2 倍则在 quality-gate 的增量路径里对 `_test.go` 走 `--fast-only`。（审查整改：实测热跑 3.493s→10.332s 约 3 倍，已在 quality-gate 增量路径对纯 `_test.go` 改动加 `--fast-only`，见 verify.md「审查整改」。）
- A2 正则可能误报字符串字面量里的 `.Exec(`（如日志文案）。实现时对 11 个基线文件人工核一遍，正则加行首空白约束降低误报。
- A2 已知盲区（review R-2）：正则只认 `database.DB` / `.Raw(` / `.Exec(` 三种 token，经 `repository.Repo.DB()` / 注入 `*gorm.DB` 的 gorm 查询链（`Model/Where/Find/Create/Transaction(...)`）不拦；21 个 handler 文件约 260 行在门外，登记在 verify.md「A2 已知盲区」，留待 B 档收口（arch-boundaries）。
- A4 的「白名单 == 实际」是双向 fail，意味着新增共享模型必须同时改测试表——这是有意的，逼人在 PR 里说清消费域。
- A5 的 WARN 不阻断归档，可能长期挂着。接受：登记可见比假装没有好；B 档收口时逐个清。
- 回退：五个文件各自 revert，互不依赖。
