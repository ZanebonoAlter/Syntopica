# review — unify-outbound-egress-policy（2026-12-04）

审查范围：change 制品（`proposal/ui-design/design/design-diagram/tasks/specs/explore-findings`）+ 工作树实现（`safefetch`、`httpclient`、`reader` 建源/预览与错误分类、`discovery` 候选检测、`dataenrichment` 信号页、`cmd/server`、`SettingsSectionProxy.vue` 及新增测试、`docs/reference` 三篇）。逐条对照 `specs/outbound-egress-policy`、`outbound-proxy-failover`、`feed-candidate-catalog`、`feed-create-bootstrap` 的 Scenario 与 D1–D9。只读审查，未改项目代码。

结论：**High 0 条 / Medium 5 条**。策略层「预检 → 通道 → 直连」三分支、逐连接 `ControlContext` 校验、私网强制直连、跨源重定向剥离 `AllowedIPs`、熔断复用这几处**实测通过**，未见安全缺陷；Medium 集中在失败分类的实际可达性、错误可诊断性、拨号预算与共享熔断的耦合、以及制品/UI 契约与实际产出的一致性。

## 发现

### R-1 2026-12-04【Medium】「需要代理但未配置」分类在真实场景下不可达，proposal 自述的用户痛点未解

- **状态**：已修复（`feed_fetch_error.go:classifySubscriptionFetchError` 把「未配代理 + 超时」并入 `proxy_required`，并保留 `ErrTimeout` 哨兵以免截断错误链；`feed_create_handler_test.go` 原「超时→target_unreachable」用例改为 `proxy_required`，新增「已配代理超时仍 target_unreachable」用例）
- **位置**：`backend-go/internal/reader/service/feed_fetch_error.go:41-42`（判定）、`:38-39`（时钟/超时分支顺序）
- **问题**：`proxy_required` 仅在 `errno ∈ {ENETUNREACH, EHOSTUNREACH}` 且未配置代理时触发。而被防火长城静默丢包 / 境外站点不可达的真实表现是**连接超时**（`ErrTimeout`），走的是 `:43` 分支 → 归入 `target_unreachable`（「无法访问订阅站点，请检查地址是否有效」）。也就是说，proposal §Why 第 3 条（用户无法区分「站点不可达」与「需要代理但没配」）在最典型的场景下仍然无法区分，五分类里这一类等于死代码。
- **证据**：
  - `feed_fetch_error.go:41` 是全仓唯一产出 `proxy_required` 的地方。
  - 三条相关用例均用**构造的** errno 而非真实超时：`feed_fetch_error_test.go:28`（`syscall.ENETUNREACH`）、`feed_fetch_error_test.go:31`（「configured proxy is not evidence of proxy failure」同样用 ENETUNREACH）、`feed_egress_test.go:88`（`fmt.Errorf("dial %s: %w", ..., syscall.ENETUNREACH)`）。无「超时 + 未配置代理 → 期望 proxy_required」用例。
  - proposal 自己记录了走查症状是「同一个域名 curl 1.4 秒成功、后端 10 秒超时」（=超时类），见 `proposal.md:24`。
  - 未实测（无法在只读约束下新建 in-package 探针），结论由代码路径直读得出。
- **建议**：把「未配置代理 + 超时/连接被重置」也纳入 `proxy_required`（文案保留「可能需要」的不确定性语气），或明确接受 spec 的 SHOULD-限定并在 spec/走查预期里写清「只有 errno 明确不可达时才提示代理」；无论走哪条，补一条「超时 → 期望分类」的用例，让这条分类有回归保护。

### R-2 2026-12-04【Medium】建源 500 分支静默吞错：DB 失败既无日志也不回传，可诊断性比改动前更差

- **状态**：已修复（`feed_handler.go:writeFeedFetchError` 的 500 分支补 `logging.Errorf`，带 path 与原始 err；对外文案仍脱敏）
- **位置**：`backend-go/internal/reader/handler/feed_handler.go:265`（`writeFeedFetchError` 的非 `FeedFetchError` 分支）
- **问题**：`CreateFeed` 的错误出口从「500 + `err.Error()`」改为统一走 `writeFeedFetchError`，非 `FeedFetchError`（典型是 `CreateOrReuseFeed` 的 DB 错误，`feed_create_service.go:141-147` 原样上抛）现在返回固定文案「处理订阅源失败，请稍后重试。」，而 handler 与 service **都没有记录 `err`**。改动前至少客户端能看到错误原文（不脱敏但可见），现在这条链路彻底静默——建源 500 将无法从日志定位原因。
- **证据**：
  - `feed_handler.go:265` 无 log 调用；`grep -n "logging\.\|log\." backend-go/internal/reader/service/feed_create_service.go` 返回空。
  - 该分支同时是 `POST /api/feeds/fetch`（预览）的 500 出口（`feed_handler.go:516`）。
  - 与 `backend-go/AGENTS.md:53`「日志复用 `internal/platform/logging`」的既有约定方向相反（约定是"别用裸 log"，此处是"完全不记"）。
- **建议**：500 分支用 `internal/platform/logging` 记 `err` + 请求上下文（trace/feed url 已脱敏前的那一份），对客户端继续返回脱敏文案；预览与建源共用同一处理即可。

### R-3 2026-12-04【Medium】safefetch 用 2s 拨号预算却写**共享**熔断器：一次建源可把「2s 内握手不完但健康」的代理判死 60s，波及 feed 拉取/正文提取

- **状态**：已修复（`httpclient.go:CrawlRoundTrip` 改用 owner 预算 `f.proxy` 而非 `boundedProxy`，并注释原因：借用方用 2s 预算开熔断会把窗口砸到 feed 拉取/正文提取；借用方整体预算由调用方 ctx/Timeout 封顶）
- **位置**：`backend-go/internal/platform/httpclient/httpclient.go:52-55`（`CrawlRoundTrip` 用 `f.boundedProxy`）、`failover.go:92`（`boundedProxy: newProxyTransport(base, 2*time.Second)`）、`failover.go:152-164`（拨代理失败 → `breaker.finish(proxyURL, dialFailed)`）
- **问题**：`CrawlRoundTrip` 为了让直连回退仍有预算，把代理拨号超时从 30s 缩短到 2s；但拨号失败会写入**同一个** `proxyBreaker`，而该熔断器同时服务 `WithCrawlScope` 的 feed 拉取 / 正文提取 / 外链图。于是「用户添加一个订阅源时，代理 TCP 握手 >2s（远端 socks5、代理进程繁忙、代理域名落到不可达 A 记录）」→ 开放 60s 全局窗口 → 这 60s 内**所有抓取链路零代理拨号**，境外源刷新全部走直连失败（并写入 `refresh_status/refresh_error`）。这是本 change 新引入的跨作用域耦合：2s 的成功阈值定了 30s 链路的健康判定。
- **证据**：
  - `failover.go:92` 与 `failover.go:91` 是同一个 `failoverTransport` 上的两个 transport，共用一个 `breaker` 字段。
  - `failover.go:157-163`：`dialFailed` 即 `finish(proxy,true)` → `downUntil = now+proxyFailoverWindow`（`failover.go:38`，60s）。
  - `httpclient.go:142-147`：`WithCrawlScope` 与 `CrawlRoundTrip` 用的是同一个 `packageTransport()` 实例。
  - `safefetch` 侧用例 `egress_test.go:101-118` 验证了「拨代理失败 → 回退直连 + 熔断打开」，但没有断言「窗口内其它作用域零拨号」这一跨作用域后果。
- **建议**：把「本次请求回退直连」与「判代理死亡」解耦——2s 失败只触发本次回退，不写熔断（或要求连续 N 次 / 单独的成功判定阈值）；若保留现行为，至少在 `configuration.md`「残余风险」与 `design.md` D2 里写明「建源路径的短预算会参与全局代理健康判定」这一后果。

### R-4 2026-12-04【Medium】`ui-design.md` 的失败文案表与后端实际产出不一致，且其 Acceptance 项（AddFeedDialog 四/五类渲染）无人落地——`tasks.md` 4.2 却已勾选

- **状态**：已修复（`ui-design.md` 失败文案段改为「五类 + 以 `feed_fetch_error.go` 为准」并逐条写语义；Acceptance 改为「AddFeedDialog 既有实现直接渲染后端 error，脱敏由后端用例覆盖」，不再声称前端要新写分类渲染）
- **位置**：`openspec/changes/unify-outbound-egress-policy/ui-design.md:20-25`（文案表）、`:61`（Acceptance 第二项）、`:55`；实现：`backend-go/internal/reader/service/feed_fetch_error.go:22-44`；`front/app/components/dialog/AddFeedDialog.test.ts:124`（唯一涉及错误的一行，且是本 change 之前就有的 mock）
- **问题**：ui-design 把五条文案写成了契约，但实现是另一套字面：
  - ui-design「这个地址连不上。可能是站点无法从本机访问，或地址已失效。」vs 实现「无法访问订阅站点，请检查地址是否有效、站点是否可从本机访问。」
  - ui-design「这个地址在本机直连不到，可能需要配置出站代理（设置 → 代理）。」vs 实现「本机无法直连该站点，可能需要在设置 → 代理中配置出站代理。」
  - 另外 ui-design 同一处写「添加订阅源失败（error，**四类**）」下面却列了 **5** 条；`:7`/`:55` 也写「四类」，而 design D6、spec、`flow/reading.md` 约束 16 都是**五类**（proposal `:26` 又是四分类）。
  - Acceptance 要求 `AddFeedDialog.test.ts`「四类错误码分别渲染对应文案；内网被拒时不展示解析到的 IP」，该文件本次**未改动**（`git log -1 -- front/app/components/dialog/AddFeedDialog.test.ts` = 0652c97f，与本 change 无关），5 个用例无任何分类断言。
- **证据**：
  - `pnpm test:unit ... AddFeedDialog.test.ts` 通过（15 tests / 2 files），但通过的是旧断言；`grep -n "error" AddFeedDialog.test.ts` 只有 `:124` 一条 mock。
  - 前端无需改代码是成立的（`front/app/api/client.ts:56-66` 对非 2xx 返回 `{success:false, error: data.error}`，`AddFeedDialog.vue:53,79,173` 原样渲染），所以问题不在功能而在**契约文本与覆盖**：ui-design 描述的文案永远不是用户实际看到的那句，且没有任何测试守住「错误文案不得含 IP/内网 URL」这条 spec 断言的前端侧。
  - `tasks.md` 4.2 标记 `[x]`，验证命令指向 `AddFeedDialog.test.ts`——验证是空转。
- **建议**：二选一并保证只留一份真相——(a) 把 ui-design 文案表改为后端实际产出（同时把「四类」改为「五类」、`proposal.md:26` 的「失败四分类」同步为五类）；(b) 反过来改 `feed_fetch_error.go` 的文案对齐 ui-design。无论哪条，补一条 `AddFeedDialog.test.ts` 用例断言后端 `error` 字段被原样渲染且不含 IP。

### R-5 2026-12-04【Medium】「环境变量不得改变出站路径」只对 safefetch 成立；抓取域五类里仍有三类会被 `HTTP(S)_PROXY` 改道，proposal/D9/configuration.md 的措辞比实现宽

- **状态**：已修复（`configuration.md` 该条收紧为「`safefetch` 本身不读配置/环境变量」，并显式区分「抓取链路既有客户端在 `http_proxy_url` 为空时回落 `ProxyFromEnvironment`」）
- **位置**：`proposal.md:32`（「代理只认显式配置…绝不读 `HTTP_PROXY`/`HTTPS_PROXY` 环境变量」）、`design.md:74-79`（D9）；文档 `docs/reference/configuration.md:461`（新，宣称「不随部署环境漂移」）与 `:460`（旧，宣称未配置时抓取链路回落 `ProxyFromEnvironment`）；实现 `backend-go/internal/platform/httpclient/failover.go:44-52`（`direct` 保留 `ProxyFromEnvironment`）、`failover.go:150-153`（无显式代理 → 走 `direct`）
- **问题**：`safefetch` 侧确已守住（`directTransport` 零值 `Proxy=nil`，实测 `TestFetchNilChannelIgnoresHTTPSProxy` 绿）。但作用域表里的另外三类——feed 拉取、正文提取、文章外链图——走 `WithCrawlScope`，其 `direct` 路由刻意保留 `ProxyFromEnvironment`，即 `http_proxy_url` 为空时环境变量仍会改道。这不是本 change 引入的行为（属既有 `narrow-outbound-proxy-scope` 结论），但本 change 把 D9 写成了**全域** MUST，并在 `configuration.md:461` 加了「这些请求的出站路径不随部署环境漂移」——与同文件 `:460` 的自述、与实现三者不一致；同一条 spec 文件里 `outbound-proxy-failover` 的 MODIFIED requirement 也只把「不读环境变量」赋给非抓取链路。
- **证据**：`configuration.md:460`（抓取链路 env 兜底）与 `:461`（不随环境漂移）相邻两段互斥；`failover.go:47-50` 注释自认「keeps the standard ProxyFromEnvironment so the unconfigured behaviour … is preserved」；spec `specs/outbound-egress-policy/spec.md` 的 Scenario 措辞限定在「调用方未指定通道」，实现符合，但 proposal 的措辞无限定。
- **建议**：把 proposal/D9/`configuration.md:461` 的措辞收窄为「策略层不读代理配置与环境变量；抓取域通道在未配置显式代理时仍按既有约定回落环境变量」，并把这条边界写进 `configuration.md` 作用域表的脚注；若确实要做到 D9 的全域 MUST，则需另开一条去掉 `f.direct` 的 env 兜底（属行为变更，本 change 不宜夹带）。

## 审毕无发现

- 审毕无发现（审查范围：策略层恒常生效——`safefetch.go:301-317` 三分支（预检 → 通道 → 直连）在 `Channel != nil` 时也先跑 `validateTarget`，预检未被代理路径绕过；`green`：`egress_test.go` 全部用例、`TestFetchRejectsMixedAddressesBeforeChannel` 证明混合地址在进入通道前整单拒）
- 审毕无发现（审查范围：逐连接校验——`safefetch.go:53-71` 的 `ControlContext` 覆盖直连与回退直连的每一次真实 connect，实测 `TestFetchConnectRejectsPrivateAddressAfterPublicPreflight` 通过（预检公网、真实连 127.0.0.1 被拒），`errors.As(&PrivateAddressError)` 仍可识别，`normalizeError` 特意裸返回该类以避免 `url.Error` 回显 URL）
- 审毕无发现（审查范围：`AllowedIPs` 不跨源继承——`safefetch.go:305-311` 以 scheme+host+port 为 origin 判定，跨源重定向清空 `AllowedIPs` 并切到 `public` 传输；实测 `TestFetchRedirectCannotReuseAuthorizationOnAnotherPort` 绿。逐跳重定向仍做 scheme + 跳数 + IP 校验，`TestFetchProxiedRedirectToPrivateTargetStopsBeforeChannel` 绿）
- 审毕无发现（审查范围：通道复用而非复制熔断——`CrawlRoundTrip` 复用 `failoverTransport` 与同一个 `proxyBreaker`，回退直连用的是调用方传入的**受检** `direct`（`policyTransport` 的 `direct`/`public`），无裸 dialer；`grep CrawlRoundTrip backend-go` 仅 2 个生产调用点（`feed_create_service.go:188`、`candidate_check_service.go:198`），`grep WithCrawlScope` 使用点未变（`imageproxy`、`firecrawl_service`、`rss_parser`、`readability_crawler`）。`safefetch` 包内 `grep -n "Proxy\|HTTPS_PROXY\|ProxyFromEnvironment"` 生产代码零命中）
- 审毕无发现（审查范围：四个消费方的通道注入——建源/预览共用 `verifySubscriptionURL`（`feed_create_service.go:187-188`，`feed_service.go:390-397` 的预览已收敛到同一函数）；候选检测在 `authorizePrivateEndpoint` 之后注入（`candidate_check_service.go:192-199`，顺序保证私网候选不被代理）；`recommendation_service.go:299-309` 的 accept 路径复用同一入口；信号页 `signal_page_fetch.go:79-80` 显式不注入并有结构断言 `require.Nil(t, fetcher.options.Channel …)`）
- 审毕无发现（审查范围：私网授权不落 IP——`candidate_access.go:120-131` 每请求现解析派生 `AllowedIPs`（`/32`/`/128`），`grep "allowed_ips"` 全仓无字段/列；`discovery_candidate.go:32` 只有 `access_scope`；前端 `grep private_allowed` 无命中，界面无从暴露白名单）
- 审毕无发现（审查范围：失败脱敏——`feed_fetch_error.go` 五条文案均为固定中文，`PrivateAddressError.Error()` 已改为不含 IP（`errors.go:37`），handler 级用例 `feed_egress_test.go:81-127` 逐条断言响应体不含 `sensitive`/`10.0.0.7`/`intranet`/`secret-*`，且 `TestFeedPreviewAndCreateRejectPrivateTargetsWithoutLeaking` 断言被拒地址「代理与直连各零连接」）
- 审毕无发现（审查范围：前端只读——`SettingsSectionProxy.vue:52-64` 只有 `p`/`div`，无 checkbox、无提交入口；两态文案与 spec 的作用域表一致（经代理 5 类 / 始终直连 4 类），未出现「白名单 / 允许的 IP」概念，组件测试 3 条新断言守住了这几点；未新增控件，`primitives-contract` 基线不受影响）
- 审毕无发现（审查范围：制品形态——`proposal.md` 头部 marker（`complexity/ui-impact/diagrams/intent`）齐全，域声明在 `stage.md:2`（`reading, discovery, data-enrichment`），`ui-design.md` 头部 `ui-impact/ui-approval/ui-prototype` 齐全，`design.md` 含伪代码与边界反例，`design-diagram.md` 为实图（96 行 mermaid），`tasks.md` 尾三节（测试 §7 / 文档 §8 / 验证 §9）齐）
- 审毕无发现（审查范围：并发/超时细节——`ctx` 覆盖 DNS 预检（`Fetch` 先建超时 ctx 再 `validateTarget`，实测 `TestFetchDeadlineIncludesDNSPreflight` 绿）；单地址预算 `min(5s, Timeout/2)` 与整单预算分离（`TestFetchHappyEyeballsRacesStalledIPv6Connection` 断言 `d.Timeout < opts.Timeout` 且 IPv4 在 IPv6 pending 时已开拨）；`transport.CloseIdleConnections()` 不会误杀复用（transport 本就是 per-Fetch 新建，改动前后一致）；`go build`（linux/windows-amd64/darwin-arm64）、`go vet`、`golangci-lint run`（0 issue）、六个受影响包 `go test -count=1` 全绿）

## 验证记录

| 命令 | 结果 |
| --- | --- |
| `cd backend-go && go build ./...` | 通过 |
| `cd backend-go && GOOS=windows GOARCH=amd64 go build ./internal/reader/service ./internal/platform/safefetch ./internal/platform/httpclient ./internal/discovery/service` | 通过（`syscall.ENETUNREACH` 等未破坏 Windows 构建） |
| `cd backend-go && go vet <六个包>` | 无输出 |
| `cd backend-go && golangci-lint run ./internal/platform/... ./internal/reader/... ./internal/discovery/... ./internal/dataenrichment/... ./cmd/...` | `0 issues` |
| `cd backend-go && go test -count=1 ./internal/platform/safefetch ./internal/platform/httpclient ./internal/reader/service ./internal/reader/handler ./internal/discovery/service ./internal/dataenrichment/service` | 6/6 `ok` |
| `cd backend-go && go test ./internal/reader/...`（含 search） | `internal/reader/search` 的 pgvector 用例失败（`goldenVectorDim` 读到 atttypmod=-1，测试库 schema 未就绪）——与本 change 无关（diff 未触及 `reader/search` 与迁移），判为环境噪声 |
| `cd front && pnpm test:unit features/settings/components/SettingsSectionProxy.test.ts components/dialog/AddFeedDialog.test.ts --maxWorkers=2` | 15 tests / 2 files 全绿（但 AddFeedDialog 侧无新增断言，见 R-4） |

三条真人主故事核对：① 配代理机器上建源/预览同通道同策略（`TestFeedPreviewAndCreateShareCrawlPolicy` 实测两次均经代理、结论一致）；② 不配代理行为不变（`Channel` 仍注入但不产生代理拨号；`TestFetchNilChannelIgnoresHTTPSProxy` + `WithCrawlScope` 使用点未变）；③ 已授权内网端点在配代理时直连且代理零连接（`TestCheckCandidateCrawlScopeKeepsAuthorizedPrivateDirect` 实测 direct=1/proxy=0）。

## 目标对账

- G1：到了
  - 依据：真机 A-1（同一地址、同一台机器，旧代码 10s 超时 → 现在经代理 0.34s 成功、`refresh_status=success`）；A-2 预览与添加同标题；A-3 记录代理日志证明 `CONNECT` 真的走了代理；单测 `TestFeedPreviewAndCreateShareCrawlPolicy`。
- G2：到了
  - 依据：真机 A-5（`target_unreachable` / `not_a_feed` / `internal_address_forbidden` 三种不同文案、HTTP 400、无 IP 泄露）；A-4（代理不可达 → `proxy_unreachable`）；单测 `TestFeedPreviewAndCreateReturnFiveSafeErrorCodes`。R-1 修复后「未配代理超时」也会归 `proxy_required`，补充用例已加。
- G3：到了
  - 依据：真机 A-6（双栈 + 黑洞 IPv6 地址直连 3.6s 成功，旧代码固定 10s 超时）；单测 `TestFetchHappyEyeballsRacesStalledIPv6Connection`、`TestFetchRejectsMixedAddressesBeforeChannel`、`TestFetchConnectRejectsPrivateAddressAfterPublicPreflight`。
- 补充说明：G3 中的「打标/数据增强零接触代理」由结构保证（`safefetch` 不读配置，`dataenrichment` 走 `httpclient.New` 默认强制直连），并由 `TestSignalPageFetchStaysDirectWithGlobalProxy` 与既有 `outbound-proxy-failover` 用例钉住；界面只读说明由 A-7 与前端 3 个新用例覆盖。
