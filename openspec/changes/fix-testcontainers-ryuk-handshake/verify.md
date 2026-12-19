# fix-testcontainers-ryuk-handshake — 实现验证记录

执行时间：2026-12-15 01:04–01:37 CST（树莓派本机，Linux arm64）。容器标签集合始终只允许带 `org.testcontainers=true` 的临时容器；`syntopica-postgres` 未动。

## 改动

- `backend-go/internal/platform/testutil/testutil.go`：新增 `hostOverrideOnce` 与 `ensureReaperHostOverride()`，在 `startContainerAndConnect()` 调 `tcpostgres.Run` 之前（`startOnce` 路径内）若 `TESTCONTAINERS_HOST_OVERRIDE` 为空则设为 `127.0.0.1`；用户已设置则不覆盖。头注释补充：回收依赖 Ryuk 握手成功、本机 IPv6 回环握手被 peer reset 的根因、固定 IPv4 的理由，并保留「无默认 DSN / 无环境变量可重定向到生产库」的安全契约语义（明确本包唯一设置的环境变量是 `TESTCONTAINERS_HOST_OVERRIDE`，不可能提供 DSN）。
- `docs/reference/standard/backend/testing.md`：Ryuk 节新增「回收依赖 Ryuk 握手成功（`TESTCONTAINERS_HOST_OVERRIDE=127.0.0.1`）」小节，含根因、验证命令与泄漏排查命令；原有「镜像缺失会泄露」内容保留。
- `OpenTestDB` / `SetupTestDB` / 单例 / 单次迁移 / `-short` 跳过 / `ReimportTestDB` 语义未改；未升级 testcontainers-go、未加依赖。

`git diff --stat`（仅本 change 触碰的两个受控文件）：

```
 backend-go/internal/platform/testutil/testutil.go | 46 +++++++++++++++++----
 docs/reference/standard/backend/testing.md        | 33 +++++++++++++++++
 2 files changed, 70 insertions(+), 9 deletions(-)
```

## 静态检查

```
$ cd backend-go && go vet ./internal/platform/testutil/ && golangci-lint run ./internal/platform/testutil/
0 issues.
```

（gofmt 后重跑，同上。）

## 任务 2.1：-short 测试

```
$ cd backend-go && GOMAXPROCS=2 go test -short -count=1 ./internal/platform/testutil/... ./internal/datasources/wiring/...
ok  	syntopica-backend/internal/platform/testutil	0.028s
ok  	syntopica-backend/internal/datasources/wiring	0.029s
```

## 真实验证三次

前置条件：每次前确认无其他 `go test`/vitest/编译进程、1 分钟负载 < 3、标签集合为 0（`docker ps -aq --filter label=org.testcontainers=true | wc -l`）。日志暂存在 `/tmp/syntopica-fix-ryuk.Owydfq/`（收尾已清）。

### ① 正常退出

- 启动：`2026-12-15T01:30:41.828+0800`，load1=2.60，pre_label_count=0
- 命令：`cd backend-go && GOMAXPROCS=2 go test -count=1 -run TestDataSourcesKeyResolverChain ./internal/datasources/wiring`
- 结果：`ok syntopica-backend/internal/datasources/wiring 23.614s`
- 测试退出：`2026-12-15T01:31:07.700+0800`（rc=0, epoch 1797269467.699）
- 退出后标签集合：`01:31:07 2 → 01:31:12 2 → 01:31:17 2 → 01:31:23 0`
- 归零时刻：`2026-12-15T01:31:23.052+0800`，距退出 **15.353 s**（要求 ≤ 60 s）
- Ryuk 日志关键行（容器被回收前抓取）：
  ```
  level=INFO msg=starting connection_timeout=1m0s reconnection_timeout=10s ... port=8080 verbose=false
  17:30:45.888Z level=INFO msg="client connected" address=172.17.0.1:48704
  17:30:46.005Z level=INFO msg="client connected" address=172.17.0.1:48712 clients=1
  17:30:46.005Z level=INFO msg="adding filter" type=label values="[org.testcontainers.version=0.42.0 org.testcontainers.sessionId=eec2...38ee3 org.testcontainers.reap=true org.testcontainers=true org.testcontainers.lang=go]"
  17:31:07.209Z level=INFO msg="client disconnected" address=172.17.0.1:48712 clients=0
  17:31:17.211Z level=INFO msg="prune check" clients=0
  ```
- 收尾：`syntopica-postgres Up 25 hours (healthy)`；标签集合 0。

### ② 异常终止（运行中 `kill -9`）

- 启动：`2026-12-15T01:35:56.589+0800`，load1=0.19，pre_label_count=0
- 触发：`pgrep -x wiring.test` 命中 pid 766384；等到 PG 容器日志出现第 2 次 `database system is ready to accept connections`、标签计数为 2 后，于 `2026-12-15T01:36:03.803+0800` 执行 `kill -9 766384`
- go test 输出：`signal: killed` / `FAIL syntopica-backend/internal/datasources/wiring 5.933s`
- 进程退出：`2026-12-15T01:36:04.520+0800`（rc=1）
- 退出后标签集合：`01:36:04 2 → 01:36:09 2 → 01:36:14 2 → 01:36:19 2 → 01:36:24 2 → 01:36:30 1 → 01:36:35 0`
- 归零时刻：`2026-12-15T01:36:35.144+0800`，距退出 **30.624 s**（要求 ≤ 60 s）
- Ryuk 日志关键行：
  ```
  17:35:59.340Z level=INFO msg=starting connection_timeout=1m0s reconnection_timeout=10s ... port=8080 verbose=false
  17:35:59.465Z level=INFO msg="client connected" address=172.17.0.1:37578 clients=1
  17:35:59.465Z level=INFO msg="adding filter" type=label values="[org.testcontainers=true org.testcontainers.lang=go org.testcontainers.version=0.42.0 org.testcontainers.sessionId=4435...f49 org.testcontainers.reap=true]"
  17:36:04.018Z level=INFO msg="client disconnected" address=172.17.0.1:37578 clients=0
  17:36:14.019Z level=INFO msg="prune check" clients=0
  17:36:24.047Z level=ERROR msg=remove resource=container id=f1b2276e159c... attempt=1 error="... context deadline exceeded"
  17:36:29.922Z level=ERROR msg=remove resource=container id=f1b2276e159c... attempt=2 error="Error response from daemon: removal ... is already in progress"
  ```
  （删除重试后容器被回收；最终标签集合 0。）
- 收尾：`syntopica-postgres Up 25 hours (healthy)` 仍在运行；标签集合 0。

### ③ `-short` 不创建容器

- 起止：`2026-12-15T01:36:49.802+0800` → `01:36:51.262+0800`
- 命令：`cd backend-go && GOMAXPROCS=2 go test -short -count=1 ./internal/datasources/wiring/`
- 输出：`ok syntopica-backend/internal/datasources/wiring 0.028s`（rc=0）
- 标签集合：运行前 0 → 运行后 0；`docker events --since <before> --until <after> --filter label=org.testcontainers=true` 窗口内**零事件**（未创建任何带该标签的容器）
- 收尾：`syntopica-postgres Up 25 hours (healthy)`。

## 异常记录（诚实留档）

1. 正式三次验证之前的一次非正式普通跑（`01:21:52`，START 时 load1=3.55，超过 <3 门槛）出现一次未回收：测试 `01:22:03.046` 正常退出，但 Ryuk 日志只有启动三行（无 `client connected` / `adding filter`），Ryuk 在启动约 60 s（`connection_timeout`）后自行退出，PG 容器残留超过 90 s 未归零。已用 `docker rm -f -v` 只清理带 `org.testcontainers=true` 标签的那一个容器。之后两次带 `-v` 诊断（`01:27`、`01:28`，分别 verbose=true/false）与正式三次验证均看到 `adding filter` 且全部回收。该次复现与「实验一 48 s 未见回收」现象一致：说明当前固定 IPv4 消除了主因，但握手失败仍可能偶发（握手错误被 testcontainers-go 的 goroutine 吞掉、Ryuk 未收到过滤器时只能等自身连接超时退出）。本次未能进一步定位（容器已被残留清理）；建议后续把「握手结果不可观测」作为独立改进项。
2. 第一次 `kill -9` 试点（`01:31:57`）因触发时机过早（在 Docker 创建/启动 Ryuk 容器过程中就杀掉测试进程），Ryuk 尚未被 testcontainers 连接，残留 PG 容器（状态 `created`）。这是进程在握手前死亡的固有边界，不属于「容器 ready 后 kill -9」场景；清理后按 ready 条件重新执行，得到上面的 ② 记录。

## 容器集合核对

- 最终 `docker ps -aq --filter label=org.testcontainers=true | wc -l` → `0`
- 最终 `docker ps --filter name=syntopica-postgres --format '{{.Names}} {{.Status}}'` → `syntopica-postgres Up 25 hours (healthy)`
- 未触碰 `syntopica-postgres`、`syntopica-ui-verify-pg` 及任何非 testcontainers 标签容器；未跑 psql。
