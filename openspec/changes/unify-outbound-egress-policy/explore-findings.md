
## 出站两条栈的现状与四个消费方归属
<!-- goal: G1 -->

## 出站两条栈的事实（本次要合并的对象）

**栈 A：`internal/platform/httpclient`（抓取域/常规栈）**
- `New()` 默认 unscoped transport：`Proxy = nil`（`httpclient.go:100`），**强制直连、不读环境变量**。
- `New(WithCrawlScope())`：包级 failover transport（`failover.go`），读原子存储的代理 URL（`SetProxy`，`httpclient.go:58`），未配置时代理路由回落 `ProxyFromEnvironment`；拨代理失败 → 熔断 60s + 直连重试 + 到期单飞试探。**唯一带代理与熔断的实现。**
- 当前 crawl-scope 使用点仅 4 处：`rss_parser.go:28`（feed 拉取）、`readability_crawler.go:71`、`firecrawl_service.go:60`、`imageproxy/handler.go:71`。
- `isLoopbackHost`（`httpclient.go:82`）在路由函数内做回环直连豁免。

**栈 B：`internal/platform/safefetch`（外部 URL 加固栈）**
- `Options{Timeout, MaxBytes, MaxRedirects, AllowedIPs, TLSClientConfig}`（`safefetch.go:31-56`）；默认 10s / 2MiB / 3 跳。
- `Fetch`：parse → transport{`Proxy: nil`, `DialContext: dialValidated`, TLSClientConfig} → client{Timeout} → redirect 逐跳 scheme + 跳数。
- `dialValidated`（`:216-227`）：解析 host → **任一 IP `!IsAllowed` 即返回 `PrivateAddressError`**（整单拒绝）→ 再 `for` 串行拨字面 IP，`dialer.Timeout = cfg.Timeout`（= 整单 10s）→ 单地址黑洞吃掉全部预算（无 Happy Eyeballs）。
- `IsAllowed`（`:73-152`）：拒 loopback / RFC1918 / ULA / link-local（含 169.254.169.254）/ multicast / unspecified / 0.0.0.0/8 / 100.64.0.0/10 / 240.0.0.0/4；`AllowedIPs` 为按请求例外。
- `normalizeError`（`:244+`）已把 `PrivateAddressError` 裸返回（避免 url.Error 泄露 URL）、`ErrTimeout` 带 `(after Xs)` 后缀。

**safefetch 的四个消费方（作用域分属两域）**
| 消费方 | 位置 | 归属域 |
|---|---|---|
| 建源校验 | `feed_create_service.go:117` | 外部内容抓取 |
| 发现页候选检测 | `candidate_check_service.go:138`（`job_discovery_v2.go:42` 调度，`CandidateCheckDefaultBatchSize=50`，单候选 `DefaultCheckInterval=7d`） | 外部内容抓取 |
| 数据增强信号页 | `signal_page_fetch.go:102`（`wire.go:172` 构造） | **数据增强（须维持直连）** |
| （预览此前**未**用 safefetch） | `feed_service.go:391 FetchFeedPreview` → `rss_parser.go:56 ParseFeedURL` → `p.client` = crawl-scope（**走代理但不校验 IP，SSRF 缺口**） | 应归抓取域 |

**私网授权链路（本次只改持久化粒度表述，不改状态机）**
- `candidate_access.go:120 authorizePrivateEndpoint`：`scope == "private_allowed"` 时解析端点全部 IP → `opts.AllowedIPs = ips`，**按请求生效、无持久化**（`repositories` 里只存 `private_pending/private_allowed` 状态）。
- 导入时仅对 IP 字面量与带凭据 URL 预判（`candidate_catalog_transfer.go:187,432`），域名类私网留到探测时解析判定。

**配置注入**：`cmd/server/main.go:237` 从 aisettings 读 `http_proxy_url` → `httpclient.SetProxy`；`discovery_handler.go:517-551` 提供读写接口（运行期即时生效）。

**引用**：backend-go/internal/platform/safefetch/safefetch.go:Fetch、backend-go/internal/platform/safefetch/safefetch.go:dialValidated、backend-go/internal/platform/httpclient/httpclient.go:WithCrawlScope、backend-go/internal/platform/httpclient/failover.go、backend-go/internal/reader/service/rss_parser.go:NewRSSParser、backend-go/internal/reader/service/feed_service.go:FetchFeedPreview、backend-go/internal/reader/service/feed_create_service.go:VerifySubscriptionURLWithOptions、backend-go/internal/discovery/service/candidate_check_service.go:CheckCandidate、backend-go/internal/discovery/service/candidate_access.go:authorizePrivateEndpoint、backend-go/internal/dataenrichment/service/signal_page_fetch.go

<!-- pinned 2026-12-03T15:12:07Z -->
