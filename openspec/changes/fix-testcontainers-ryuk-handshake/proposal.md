<!-- complexity: simple -->
<!-- ui-impact: none -->
<!-- intent: pinned -->

## Why

I0 基线期间两轮清理共删掉 11 个泄漏的 testcontainers Postgres 容器（均来自普通 `go test`）。根因实测：Ryuk 容器能启动，但 testcontainers-go v0.42 通过 `[::1]` 与 Ryuk 握手时收到 connection reset，握手在 goroutine 里失败只打一行日志；Ryuk 从未登记过滤器，测试进程退出后容器不回收。实验证明设置 `TESTCONTAINERS_HOST_OVERRIDE=127.0.0.1` 后 Ryuk 日志出现 `adding filter`，进程退出约 30 s 内容器与 Ryuk 自身都被回收。

## What Changes

- `testutil` 在首次启动容器前固定 `TESTCONTAINERS_HOST_OVERRIDE=127.0.0.1`（仅测试进程内生效；用户已设置则不覆盖），更新头注释。
- 规范新增「testcontainers 容器回收必须生效」要求与验证办法。
- 文档更新容器生命周期与泄漏排查说明。

## Capabilities

### New Capabilities

无

### Modified Capabilities

- `test-infrastructure`：新增「testcontainers 容器回收必须生效」要求。

## Impact

- 代码：`backend-go/internal/platform/testutil/testutil.go`（仅测试基础设施）。
- 行为：集成测试进程退出后约 30 s 内临时容器被 Ryuk 回收；运行期间与测试结果不变。
- 部署与数据：无变化；日常库与 `syntopica-postgres` 不受影响。
