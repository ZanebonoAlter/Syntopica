<!-- complexity: simple -->
<!-- ui-impact: none -->
<!-- intent: pinned -->
<!-- review: waived -->

## Why

I0 基线实测：`reader/service` 的 7 个 `TestRefreshFeed*` 用例把 RSS 频道 `<link>` 写死为 `https://example.com`，刷新时的图标管线对它发真实 HTTPS 请求（首页探测 5 s × 2、favicon 下载 10 s），包级耗时 10.9～20.2 s 且随网络波动；断网对照 0.23 s、10 个用例照样全过。这些等待不被任何断言使用。详见 `establish-performance-baseline` 的 explore-findings「reader/service 刷新用例 10～20 秒在等真实外网」。

## What Changes

- 只改测试夹具：频道 `<link>` 指向同测试的 httptest 服务，图标管线仍被覆盖但不再出网。
- 生产代码零改动。
- 规范写明「测试夹具不得依赖真实外网」。

## Capabilities

### New Capabilities

无

### Modified Capabilities

- `test-infrastructure`：新增「测试夹具不得访问真实外网」要求。

## Impact

- 代码：`backend-go/internal/reader/service/feed_service_test.go`（仅测试文件）。
- 行为：门禁与手跑 reader 域测试的等待减少约 10～20 s；结果与覆盖面不变。
- 部署与数据：无变化，无需用户操作。
