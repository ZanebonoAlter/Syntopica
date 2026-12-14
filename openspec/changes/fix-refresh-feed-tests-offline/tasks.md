## 1. 夹具修复 → G1

- [x] 1.1 修改 `backend-go/internal/reader/service/feed_service_test.go`：`rssItemBody` 的频道 `<link>` 改为参数，7 个 `TestRefreshFeed*` 用例（DedupesByBaseLink、DedupesByLinkWithinFeed、KeepsCrossFeedCopies、SkipsUnchangedEntry、UpdatesChangedEntryAndClearsDerivedState、DedupesRepeatedLinkWithinDocument、FreezesArchivedRowButUpdatesFeedMetadata）与各自的 `rssBody` 全部指向同测试的 httptest 服务地址；不改生产代码、不删不减用例。验证：`cd backend-go && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/reader/service` 全过。
- [x] 1.2 对照验证：`GOMAXPROCS=2 go test -short -json -count=1 -p 2 ./internal/reader/service -run TestRefreshFeed` 包级 Elapsed < 2 s；`unshare -rn sh -c 'ip link set lo up && exec env GOMAXPROCS=2 go test -short -json -count=1 -p 2 ./internal/reader/service -run TestRefreshFeed'` 通过集合与耗时一致。

## 2. 测试 → G1

- [x] 2.1 `cd backend-go && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/reader/...` 全过（与门禁域级命令同口径）；`golangci-lint run ./internal/reader/service/...` 零告警。

## 3. 文档 → G1

<!-- doc-impact: standard -->
- [x] 3.1 `docs/reference/standard/shared/test-design.md` 或 `standard/backend/testing.md`（以现有「测试夹具」相关节的位置为准）增加一句「测试夹具不得让被测代码访问真实外网；需要 HTTP 的用例用 httptest，含被测代码内部的二次请求（图标探测、favicon 下载等）」，并引用本次案例。

## 4. 验证 → G1

- [x] 4.1 把 1.2 两条命令的实际输出（联网 Elapsed / 断网 Elapsed）记入本 change 的验证记录；`git diff --stat` 只含 `feed_service_test.go` 与该文档。
