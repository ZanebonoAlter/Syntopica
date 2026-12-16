<!-- complexity: medium -->
<!-- ui-impact: none -->
<!-- diagrams: none(纯 lint 配置与架构测试，无数据流/链路变化) -->
<!-- constraint-domains: scheduler -->

## Why

架构调研（arch-gap.md §4）发现后端「域边界」规矩只有一条有机器守（depguard 拦跨域 handler/service/repository/models 四层子包），其余全靠自觉：handler 直接用 `database.DB` 有 9～11 个文件、自定义子包（`datasources/wiring`、`reader/search`）漏在 depguard 之外有 6 处、`run.tests: false` 让测试文件完全不过 lint、共享模型白名单是注释（写 18+1 实际 24）、`check-standards` 不查 service/repository。规矩没有机器守 = 规矩不存在。本 change 把五条规则全部机器化，存量用基线豁免。

## What Changes

- **A1 depguard 补漏**：每条 boundary 规则的 deny 列表追加对方的自定义子包（`datasources/wiring`、`reader/search`、`discovery/models`、`admin/scheduler`），6 处现有漏网 import 加带注释豁免（change 名 + 解除条件）。
- **A2 handler 不碰 DB**：新增架构测试 `backend-go/internal/archtest/boundary_test.go`，扫 `internal/*/handler/**/*.go`（非 `_test`）里的 `database.DB` / `.Raw(` / `.Exec(`，对照基线清单，新增即 fail。基线清单写在测试文件内的常量里（和前端 `primitives-contract.test.ts` 同款做法）。
- **A3 测试文件参与 lint**：`.golangci.yml` `run.tests: true`。存量问题先跑一次量数，≤50 个本 change 修完，>50 个按 linter 用 `exclude-rules` 对 `_test.go` 临时关掉最吵的几条并留 TODO，其余修完。
- **A4 共享模型白名单机器化**：把 `.golangci.yml:431-468` 注释里的 18+1 抽成 `internal/models/whitelist_test.go` 的一张表，测试用 `go/types` 或 `go/parser` 扫 `internal/models` 的导出 struct，不在表里即 fail；表里每个条目写「模型名 | 消费域数 | 理由」。现有 24 个 struct 全部登记，不判断该不该下沉。
- **A5 check-standards 补查三层**：`check-standards.sh` 第 2 段加「白名单域必须有 `service/` 和 `repository/`」，存量缺失（admin 无 service、discovery 无 repository、datasources 平铺）走 `flowPackageExcludes` 同款豁免清单并打印 WARN。

## Capabilities

### 新增

- `backend-architecture-gates`：五条守门规则的契约（规则、基线、豁免留痕、只降不升）。

### 修改

- 无（`backend-package-boundaries` 的 depguard 部分被 A1 扩展，但 spec 本身描述的是行为不是规则列表，不改）。

## Impact

- 代码：`backend-go/.golangci.yml`、新增 `internal/archtest/`、新增 `internal/models/whitelist_test.go`、`scripts/harness/check-standards.sh`。
- 测试：新增 2 个架构测试包（纯静态扫描，不连库，秒级）；A3 可能带来一批存量 lint 修复。
- 零运行时影响：不改任何业务函数体、不碰数据库、不改前端。
- 文档：`docs/reference/standard/backend/package-layout.md` 补「机器守门」节；`coupling-map.md` §3「深路径 = 0」改为准确描述；`constraints-index.md` 不动。

## 非目标

见 intent.md N1～N3。
