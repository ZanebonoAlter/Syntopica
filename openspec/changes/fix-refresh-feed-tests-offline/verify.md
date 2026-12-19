# 验证记录 — fix-refresh-feed-tests-offline

日期：2026-12-14（树莓派本机，GOMAXPROCS=2 / `-p 2`）

## 改动范围

- `backend-go/internal/reader/service/feed_service_test.go`：`rssItemBody` 增加站点链接参数（频道 `<link>` 不再写死 `https://example.com`），7 个 `TestRefreshFeed*` 用例与 `rssBody` 闭包均改为指向同测试的 httptest 服务地址（先起 server，再按 `server.URL` 生成 body；`startSwitchableRSSServer` 的 handler 每次请求读 `*body`）。
- `docs/reference/standard/backend/testing.md`：测试分层节新增一句「夹具不得访问真实外网」（引用本 change 名）。
- 生产代码零改动；用例数量不减。

## 1.2 对照验证（`-run TestRefreshFeed`，JSON 取包级 Elapsed）

### 联网

```
$ GOMAXPROCS=2 go test -short -json -count=1 -p 2 ./internal/reader/service -run TestRefreshFeed
pass_count: 14            # 10 个顶层用例 + 4 个子用例，全部 pass
package: pass  syntopica-backend/internal/reader/service  elapsed 0.311s
```

### 断网（unshare -rn，仅 lo）

```
$ unshare -rn sh -c 'ip link set lo up && exec env GOMAXPROCS=2 go test -short -json -count=1 -p 2 ./internal/reader/service -run TestRefreshFeed'
pass_count: 14            # 与联网集合一字不差（same_set: True）
package: pass  syntopica-backend/internal/reader/service  elapsed 0.162s
```

改前基线（establish-performance-baseline 实测）：包级 10.9～20.2 s，且随外网波动；改后 0.16～0.31 s，联网/断网一致。

## 1.1 包级全过

```
$ cd backend-go && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/reader/service
ok  	syntopica-backend/internal/reader/service	1.588s
```

## 2.1 域级包 + lint

```
$ GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/reader/...
?   	syntopica-backend/internal/reader	[no test files]
ok  	syntopica-backend/internal/reader/handler	0.765s
ok  	syntopica-backend/internal/reader/repository	0.133s
ok  	syntopica-backend/internal/reader/search	0.272s
ok  	syntopica-backend/internal/reader/service	1.002s

$ golangci-lint run ./internal/reader/service/...
0 issues.
```

## 4.1 git diff --stat（仅本 change 涉及文件）

```
 backend-go/internal/reader/service/feed_service_test.go | 42 +++++++++++++---------
 docs/reference/standard/backend/testing.md              | 35 ++++++++++++++++++
 2 files changed, 61 insertions(+), 16 deletions(-)
```

> 说明：`docs/reference/standard/backend/testing.md` 的 35 行新增里，33 行是其它会话未提交的 Ryuk 回收章节（非本 change 改动，未触碰）；本 change 只加了 2 行（夹具不得访问真实外网一段）。`feed_service_test.go` 全部为本 change 改动，无其它文件被改。

`gofmt -l` 该测试文件：无输出（格式干净）。

## 容器核对

```
$ docker ps -a --format '{{.Names}}\t{{.Label "org.testcontainers"}}\t{{.Status}}'
syntopica-ui-verify-pg		Up 2 hours
syntopica-postgres		Up 25 hours (healthy)
```

`-short` 下 reader 各包走内存 SQLite，未拉起任何 testcontainers 容器；列出的两个容器全是既有容器（后者是别的会话的），无新增、无需清理。
