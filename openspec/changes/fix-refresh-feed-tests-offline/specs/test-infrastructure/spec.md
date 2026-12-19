## ADDED Requirements

### Requirement: 测试夹具不得访问真实外网

测试夹具 SHALL NOT 让被测代码对真实外部主机发请求；需要 HTTP 的用例 MUST 使用本地 httptest 服务，包括被测代码内部的二次请求（如图标探测、favicon 下载）。断网与联网运行的用例集合与结果 MUST 一致，耗时差异 MUST 仅来自网络本身。

#### Scenario: 刷新用例使用本地站点

- **WHEN** 运行 `TestRefreshFeed*` 用例
- **THEN** 频道链接指向本地 httptest 服务，不产生对外部主机的请求；联网与断网的通过集合一致，包级耗时不随外网状况波动

#### Scenario: 图标管线仍被覆盖

- **WHEN** 夹具的频道链接指向本地服务且该服务不返回图片
- **THEN** `ProbeFaviconCandidates` 与 `SaveFeedIcon` 仍被调用并落到 fallback，用例断言不变

#### Scenario: 回归守卫

- **WHEN** 评审发现夹具把被测代码的内部请求地址写成外部域名
- **THEN** 按本要求退回，改为本地地址或注入假实现
