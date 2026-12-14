## 1. 修复 → G1

- [x] 1.1 `backend-go/internal/platform/testutil/testutil.go`：在首次启动容器前（`sync.Once`）若 `TESTCONTAINERS_HOST_OVERRIDE` 未设置则设为 `127.0.0.1`；更新头部「Safety contract」注释，写明回收依赖 Ryuk 握手成功、本次根因（IPv6 回环握手被重置）与固定 IPv4 的理由。验证：`cd backend-go && go vet ./internal/platform/testutil/ && golangci-lint run ./internal/platform/testutil/`。
- [x] 1.2 真实验证三次（每次前确认无其他 go test 在跑、1 分钟负载 < 3）：① 正常退出：`GOMAXPROCS=2 go test -count=1 -run TestDataSourcesKeyResolverChain ./internal/datasources/wiring` 退出后 60 s 内 `docker ps -aq --filter label=org.testcontainers=true` 为空；② 运行中 `kill -9` 测试进程，60 s 内同样为空且 `syntopica-postgres` 仍在；③ `-short` 跑同包不创建容器。记录 Ryuk 日志含 `adding filter`。

## 2. 测试 → G1

- [x] 2.1 `cd backend-go && go test -short -count=1 ./internal/platform/testutil/... ./internal/datasources/wiring/...`（-short 不拉容器）全过。

## 3. Review → G1

- [x] 3.1 主线程对 diff 聚焦 review（握手机制、环境变量覆盖边界、注释与文档准确性），意见处置后在 review.md 建账。

## 4. 文档 → G1

<!-- doc-impact: standard -->
- [x] 4.1 `docs/reference/standard/backend/testing.md` 的 Ryuk/容器清理节：写明回收依赖握手、`testutil` 固定 IPv4 主机覆盖、验证命令与泄漏排查命令。

## 5. 验证 → G1

- [x] 5.1 贴出 1.2 三次验证的实际输出；`git diff --stat` 只含 `testutil.go` 与该文档。
