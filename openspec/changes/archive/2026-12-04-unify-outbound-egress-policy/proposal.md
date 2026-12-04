<!-- complexity: complex -->
<!-- ui-impact: minor -->
<!-- diagrams: full(出站有两条通道、目标按公私分流、代理失败还要回退直连，再加一条熔断状态；光看文字很难确认「什么情况下走哪条路」以及失败了会不会扩大爆炸半径，画出来一次看清) -->
<!-- intent: pinned -->

## Why

出站策略现在是两套互不知情的东西，叠出三个真实故障：

1. **同一次「添加订阅源」，预览和添加走不同的出站规则。** 预览走抓取域客户端（跟随全局代理），添加走 `safefetch` 加固栈（写死直连）。代理环境下必然「预览显示标题、添加十秒超时」——2026-12-03 建源修复的真机走查就是这么卡住的。
2. **加固栈的拨号顺序把自己拖死。** 它为了防 DNS rebinding 故意拨「已校验的字面 IP」，但也因此放弃标准库的 Happy Eyeballs：解析结果里第一个 IPv6 地址若被防火墙静默丢弃（本机就是），单地址拨号超时等于整单预算 10 秒，排在后面的可用 IPv4 一次机会都没有。同一个域名 curl 1.4 秒成功、后端 10 秒超时。
3. **失败不可解释。** 用户看到 `safefetch: request timed out (after 10s)`，无法区分「站点不可达」「需要代理但没配」「代理也不通」「这压根不是 RSS」。

同时还有一处**安全债**：`safefetch` 用 290 行做 IP 白名单（私网/回环/metadata 全拒），而功能等价的预览接口 `POST /feeds/fetch` 用的是抓取域客户端——**不校验 IP**。于是「安全的那条不可用、不安全的那条随便用」，等于把用户往不安全的路推。

根因不是三个 bug，是一个概念被压平了：**「加固策略」和「出站通道」是两个维度，却都塞在 `safefetch` 一个包里**。策略层回答「允许连谁 / 连多大 / 连多久」，通道层回答「从哪出去」。前者必须永远生效，后者该由作用域决定。

## What Changes

- **拆成策略层 + 通道层**：`safefetch` 保留「谁能连 / 连多大 / 连多久」，不再自己决定出站通道；通道由调用方按其作用域注入。
- **作用域表扩两行**：建源校验、发现页候选可用性检测归入「外部内容抓取」，可用代理通道；**数据增强信号页抓取显式排除**（维持直连）；AI 调用与目录同步零接触（物理隔离，结构上不可能被代理碰到）。
- **代理只认显式配置**：`http_proxy_url`，绝不读 `HTTP_PROXY`/`HTTPS_PROXY` 环境变量；通道层复用既有失败域治理（拨代理失败 → 熔断 60s + 直连重试 + 单飞试探），不把 mihomo 变成建源的新单点。
- **私有目标一律直连**：代理在另一个网络位置，够不到 LAN。用户已授权的内网端点走直连，公网目标才考虑代理。
- **拨号改「拨 hostname + 逐连接校验」**：保留「任一所解析 IP 属于封禁段即拒绝」的严格预检，同时用拨号钩子在每次真正 connect 前再校验真实 IP（比现状更严），并因此白拿标准库的 Happy Eyeballs（并行竞速、单地址独立超时）。
- **预览收敛到策略层**：`POST /feeds/fetch` 关闭 SSRF 缺口，与建源同一套策略与通道，不再出现「预览成功、添加失败」。
- **失败四分类**：目标不可达 / 需要代理但未配置 / 代理不可达（已回退直连仍失败）/ 目标不是合法订阅源；凭据与内网地址照旧脱敏。
- **界面只加可解释性，不加策略自由度**：代理设置区加只读作用域说明；MUST NOT 出现「AI 调用走代理」这类开关。
- **内网授权不变量落文档**：授权只以端点粒度持久化，IP 清单永不落库、不可编辑、每次请求现解析派生；解析变化不继承历史授权。写进 flow 红线与 spec，**不出现在界面**。

## Capabilities

### New Capabilities

- `outbound-egress-policy`: 出站的两层契约——策略层（URL scheme、DNS 解析与 IP 策略、响应上限、超时、重定向逐跳校验）恒定生效；通道层（直连 / 代理，私有目标强制直连，代理失败回退直连）；拨号必须并行竞速且逐连接校验，不得因单个地址不可达耗尽整单预算。

### Modified Capabilities

- `outbound-proxy-failover`: 代理作用域从「feed 拉取 / 正文提取 / 外链图片」扩为「外部内容抓取（含建源校验、预览、候选可用性检测）」；新增私有目标强制直连；新增「界面只读说明作用域、不得提供作用域开关」。
- `feed-candidate-catalog`: 私网访问授权的粒度与派生规则——只持久化端点级授权状态，IP 清单不落库、不可编辑、每次现解析；解析到公网即不再需要授权，解析回私网不继承历史放行。
- `feed-create-bootstrap`: 建源与预览的失败分类契约（四类 + 脱敏），以及预览与建源共用同一策略层与通道。

## Impact

- 后端：`internal/platform/safefetch/`（策略/通道拆分、拨号竞速、错误分类）、`internal/platform/httpclient/`（通道注入复用 failover）、`internal/reader/service/feed_create_service.go` 与 `feed_service.go`（建源与预览接线、错误映射）、`internal/discovery/service/candidate_check_service.go` 与 `candidate_access.go`（候选检测接线、内网直连）、`internal/dataenrichment/service/signal_page_fetch.go`（显式维持直连）、`cmd/server/main.go`（配置注入）。
- 前端：`front/app/features/settings/components/SettingsSectionProxy.vue`（只读作用域说明）、`front/app/components/dialog/AddFeedDialog.vue`（失败分类文案展示）。
- 行为变化（用户可感知）：配了代理的机器上建源/预览可用；预览内网地址会被拒（此前可以，属 SSRF 缺口，`BREAKING` 级别的安全收紧）；建源失败文案从技术错误变为可行动说明。
- 文档：`docs/reference/configuration.md`（出站代理作用域表）、`docs/reference/flow/discovery.md`（约束 22 补内网授权粒度与 IP 派生不变量）、`docs/reference/flow/reading.md`（建源/预览出站与失败分类）。
- 不做：不读环境变量代理、不做每源代理覆盖、不做代理连通性自检按钮、不改 mihomo 规则。
