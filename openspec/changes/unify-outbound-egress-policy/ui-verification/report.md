# UI 验证记录 · unify-outbound-egress-policy

环境：本机静态托管 `http://localhost:5100/`（`deploy-frontend.sh` 部署后），数据为真实本地库（2026-12-03 深夜）。
代理原始状态：`http_proxy_url = http://127.0.0.1:7890`（用户既有 mihomo，验证结束已恢复原值）。
工具：curl（`--noproxy '*'` 绕本机代理）+ 一个临时 CONNECT 记录代理（127.0.0.1:7891，验证后已停止并删除）。

### A-1 代理环境下添加订阅源成功【pass】

- 此前同一台机器、同一地址（`https://github.com/octocat/Hello-World/releases.atom`）在旧代码下必失败：`feed verification failed: safefetch: request timed out (after 10s)`（2026-12-03 22:06 的走查记录）。
- 本次（代理仍为 7890）`POST /api/feeds` **成功，耗时 0.34s**，返回 201，`title = "Release notes from Hello-World"`（探测回填），随后 `refresh_status=success`、`last_refresh_at` 已写入（首刷完成）。
- 依据：响应体 `{"id":43,...,"refresh_status":"success","last_refresh_at":"2026-12-04T00:03:34+08:00"}`。

### A-2 预览与添加结论一致【pass】

- 预览 `POST /api/feeds/fetch` 返回 `{"title":"Release notes from Hello-World"}`，添加同一地址返回 201 且标题相同；两者现在共用策略层与通道（`feed_create_service.go` / `feed_service.go` 同一抓取实现）。
- 依据：两条响应体；单测 `TestFeedPreviewAndCreateShareCrawlPolicy`、`TestFeedPreviewAndCreateRejectPrivateTargetsWithoutLeaking`。

### A-3 代理通道确实被使用【pass】

- 为排除「看起来成功但其实走了直连」，临时把 `http_proxy_url` 指向自建 CONNECT 记录代理（127.0.0.1:7891），添加 `https://simonwillison.net/atom/everything/`。
- 记录代理日志出现 `00:05:01 CONNECT simonwillison.net:443` —— 建源校验的抓取确实经代理出站。
- 该地址在记录代理（无上游）下不可达，接口返回 `error_code=target_unreachable` 与可行动文案，未出现 500。
- 依据：记录代理日志行；接口响应。

### A-4 代理不可达时分类正确【pass】

- 把 `http_proxy_url` 指向死端口 `http://127.0.0.1:7899`，添加 `https://github.com/octocat/Spoon-Knife/releases.atom`。
- 响应 `error_code=proxy_unreachable`，文案「…请检查设置 → 代理中的地址和代理服务状态」，HTTP 400；未 500、未挂起。
- 依据：响应体；单测 `TestFetchProxyDialFailureFallsBackToValidatedDirectAndOpensBreaker`（回退直连 + 熔断）。

### A-5 失败分类可区分且脱敏【pass】

| 输入 | error_code | 文案 |
| --- | --- | --- |
| `http://no-such-host.invalid/feed` | `target_unreachable` | 无法访问订阅站点，请检查地址是否有效、站点是否可从本机访问。 |
| `https://example.com/` | `not_a_feed` | 返回内容不是 RSS 或 Atom 订阅源，请填写订阅源链接而不是网页地址。 |
| `http://192.168.5.1/feed` | `internal_address_forbidden` | 订阅地址指向内网，未经授权不允许访问。 |

- 三条均 HTTP 400，响应体不含解析到的 IP、不含内网 URL 原文、不含凭据。
- 依据：三条响应体；单测 `TestFeedPreviewAndCreateReturnFiveSafeErrorCodes`。

### A-6 拨号竞速（IPv6 黑洞不再吃满预算）【pass】

- 清空代理后用此前必失败的地址 `https://gh-proxy.com/https://github.com/octocat/Hello-World/releases.atom`（双栈域名，本机 IPv6 无出口）。
- 旧代码：固定 10 秒超时（2026-12-03 22:12 走查记录，`safefetch: request timed out (after 10s)`）。
- 新代码：**直连 3.6 秒成功，返回 201**。
- 依据：curl `real 0m3.600s` + 201 响应；单测 `TestFetchHappyEyeballsRacesStalledIPv6Connection`。

### A-7 设置页只有只读作用域说明、无开关【pass】

- `SettingsSectionProxy.vue` 新增 `data-testid="proxy-scope-note"`：已配置时列出「经代理：feed 拉取 · 正文提取 · 文章外链图 · 添加订阅源校验 · 发现页用例检测」与「始终直连：AI 调用 · 数据增强 · 订阅目录同步 · 内网地址」；未配置时显示「当前未配置代理，全部出站直连」。
- 页面无任何作用域勾选框，不出现「白名单」概念。
- 依据：`SettingsSectionProxy.test.ts` 新增 3 例（两态文案 / `input[type=checkbox]` 数量为 0 / 不含「白名单」「允许的 IP」），共 10 例通过；前置检查修正了原文案（原为「feed 抓取、Firecrawl、LLM 等所有外部请求经此代理转发」，与实际作用域不符）。

### 清理

- 删除测试源 3 个（id 43 Hello-World / 44 blog.cloudflare / 45 gh-proxy 镜像），删除后 **feeds=28、无 Untitled Feed、categories=5**（ai新闻/技术/新闻/游戏相关/论坛）。
- `http_proxy_url` 已恢复为验证前的 `http://127.0.0.1:7890`；`GET /api/settings/proxy` 复核 `configured=true`。
- 临时 CONNECT 记录代理进程已停止、7891 端口已释放、脚本与日志已删除。
