## 1. 守门规则落地 → G1 G2

- [x] 1.1 **A1** depguard：7 条 boundary 规则的 deny 追加对方自定义子包（`datasources/wiring`、`reader/search`、`discovery/models`、`admin/scheduler`，按 arch-gap §3 矩阵）；6 处存量调用方加 `//nolint:depguard` 带变更名与解除条件。验证：`golangci-lint run` 全仓 0 issues；故意在 `reader/service` import `tagmanagement/repository` 和 `reader/search` 各一处，两次都红。
- [x] 1.2 **A2** 架构测试：新建 `internal/archtest/handler_db_test.go`，基线 11 文件（实测清单见 design Context）；正则 `database\.DB\b|\.Raw\(|\.Exec\(`。验证：`GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/archtest/` 绿；故意在 `reader/handler/feed_handler.go` 加一行 `database.DB.Raw("select 1")`，红且打印文件名。
- [x] 1.3 **A3** 测试文件 lint：`run.tests: true`；先跑一次量数并记录到 verify.md；按 design D3 阈值决定全修或 exclude。验证：`golangci-lint run` 全仓 0 issues；lint 耗时记录（与改前对比）。
- [x] 1.4 **A4** 共享模型白名单：新建 `internal/models/whitelist_test.go`，`go/parser` 扫本包导出 struct，双向相等断言；白名单 24 条从注释迁移并补齐消费域与理由；`.golangci.yml:431-468` 注释改为指向测试文件。验证：`go test ./internal/models/` 绿；故意在 `models/` 加一个 `type Foo struct`，红且提示「未登记」。
- [x] 1.5 **A5** check-standards：第 2 段加 service/repository 检查 + `THREE_TIER_EXEMPT`（admin / discovery / datasources，带 change 名）；存量打 WARN。验证：`bash scripts/harness/check-standards.sh` 退出码 0，输出含 3 条 WARN；故意删掉 EXEMPT 里的 admin，退出码非 0。

## 2. 文档 → G1 G2

<!-- doc-impact: standard/backend/package-layout.md architecture/coupling-map.md -->
- [x] 2.1 `package-layout.md` 新增「机器守门」节：五条规则各一行（规则 | 工具 | 基线在哪 | 怎么解除 | 对应 B 档项）；`coupling-map.md` §3「深路径 = 0」改为「depguard 覆盖四层 + 自定义子包，6 处带注释豁免」；`.golangci.yml` 头部注释指向该节。

## 3. 测试 → G1 G2

- [x] 3.1 负向验证：五条规则各故意写坏一处，确认全红；再恢复，确认全绿。命令与输出记 verify.md。先 `uptime`，load1 ≥ 2.5 等。
- [x] 3.2 正向验证：`golangci-lint run ./...` 0 issues（含 `_test.go`）；`go vet ./...`；`go build ./...`；`GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/archtest/ ./internal/models/`；`bash scripts/harness/check-standards.sh` 0。lint 耗时与改前对比记 verify.md。

## 4. Review → G1 G2

- [x] 4.1 派 code-review：对照 spec 五个 Requirement 与 design D1～D6，重点审「写了但没生效」（规则配置写错、正则漏匹配、nolint 位置不对导致没豁免也没拦）和「基线登记数与实际不符」。review.md 建账。

## 5. 验证 → G1 G2

- [x] 5.1 verify.md：A3 存量数字与处置决定、五条负向验证输出、lint 耗时前后、基线清单（A1 6 处 / A2 11 文件 / A5 3 域）、`git diff --stat`。纯静态 change，**无需部署**。
