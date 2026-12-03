## Context

出站现在有两套互不知情的规则：抓取域客户端跟随全局代理（`httpclient` 的 crawl scope），外部 URL 加固栈 `safefetch` 写死直连并自己做 IP 白名单。三个故障由此而来（详见 `proposal.md`）：预览与建源走不同通道、加固栈串行拨号耗尽预算、失败不可解释；另有一处安全债——预览接口绕过了 IP 策略。

根因是一个概念被压平：**「加固策略」与「出站通道」是两个维度**。前者回答「允许连谁 / 连多大 / 连多久」，必须恒常生效；后者回答「从哪出去」，应随作用域变化。现在两者都在 `safefetch` 里，于是「加代理」这个动作天然带上「改安全策略」的副作用。

## Goals / Non-Goals

**Goals**

- G1 建源校验、预览、候选可用性检测统一走「外部内容抓取」通道，代理环境下可用且与预览结论一致。
- G2 多地址解析时并行竞速，单地址不可达不耗尽整单预算。
- G3 失败分五类且脱敏，界面给出可行动文案。
- G4 作用域不变宽：AI、数据增强、目录同步维持直连；内网目标强制直连；界面不提供策略开关。
- G5 内网授权粒度 = 端点，IP 清单永不落库（写入 flow 红线与 spec，界面不出现）。

**Non-Goals**

- 不做每源代理覆盖；不做代理连通性自检端点；不读环境变量代理；不改 mihomo 规则；不动 `narrow-outbound-proxy-scope` 里「AI/数据增强直连」的结论。

## Decisions

### D1. 拆成策略层与通道层，策略层不再持有通道决策

- **结论**：`safefetch` 保留 URL scheme、DNS 解析与 IP 策略、响应上限、整体超时、重定向逐跳校验；出站通道由 `Options.Channel` 注入（零值 = 直连，与现状等价）。`safefetch` MUST NOT 读取 `http_proxy_url` 或任何环境变量。
- **落点**：`backend-go/internal/platform/safefetch/safefetch.go:Fetch`
- **取舍**：否「在 safefetch 内部读全局代理」——那样作用域就藏进包里，无法审计，也复现了 2026-11-20 被收窄掉的问题；否「把 safefetch 整体并进 httpclient」——加固策略会被抓取域的可选项稀释，且 httpclient 不承担 SSRF 责任。

### D2. 代理通道复用 httpclient 既有 failover，不新造熔断

- **结论**：通道实现直接复用 `httpclient` 的 crawl-scope 传输（`SetProxy` 即时生效、拨代理失败熔断 60s、单飞试探、失败回退直连）。`safefetch` 只负责在通道之上保留策略层校验。
- **落点**：`backend-go/internal/platform/httpclient/httpclient.go:WithCrawlScope`
- **取舍**：否「在 safefetch 里自己写代理 + 熔断」——两套熔断状态机必然分叉，且失败语义会不一致；否「给 safefetch 一个裸 `*url.URL` 代理」——那会把熔断与回退漏掉，等于把 mihomo 变成建源的新单点。

### D3. 私有目标强制直连，判定沿用同一 IP 策略

- **结论**：通道选择前先解析目标；解析结果全部落在封禁网段（说明只能靠端点授权放行）时强制直连；公网目标才交给代理。
- **落点**：Scenario「已授权内网端点走直连」
- **取舍**：否「一律走代理、失败再直连」——已授权的内网端点经代理必然先失败一次，等于给每次检测加一个无意义超时；否「按 URL 字符串判断是否内网」——域名解析到私网同样必须识别（见 `feed-candidate-catalog` 的 Scenario）。

### D4. 拨号：严格预检 + 逐连接校验 + 拨 hostname 拿 Happy Eyeballs

- **结论**：两层校验并存——① 预检：解析结果中**任一**地址落在封禁段即整单拒绝（严格策略不放松）；② 拨号时的连接钩子：对每次实际 connect 的目标 IP 再校验（比现状更靠后，防 rebinding）。拨号对象改为 **hostname**，由标准库完成双栈并行竞速与单地址独立超时；单地址拨号超时不得等于整单预算。
- **落点**：`backend-go/internal/platform/safefetch/safefetch.go:dialValidated`
- **取舍**：否「保留拨字面 IP + 手写竞速」——要自己实现 RFC 8305 的 250ms 错峰、取消与错误聚合，代码量与原风险都更大，且必然与标准库行为漂移；否「只拨 hostname 不做逐连接校验」——那会重新引入 rebinding 窗口（解析一次、连接时再解析一次）。

### D5. 预览收敛到策略层，关闭 SSRF 缺口

- **结论**：`FetchFeedPreview` 改为「策略层抓取 + 既有 `ParseFeedBody`」，与建源共用策略与通道；不再走不校验 IP 的抓取域客户端。
- **落点**：`backend-go/internal/reader/service/feed_service.go:FetchFeedPreview`
- **取舍**：否「保留预览现状、只修建源」——那等于承认「安全的路不可用、不安全的路可用」，与本次目标相反；否「预览也走代理但保留宽松客户端」——同一地址两个客户端仍会结论不一致。

### D6. 失败五分类，文案由后端产出、前端原样展示

- **结论**：后端把失败归为五类：目标不可达 / 需要代理但未配置 / 代理不可达（已回退直连仍失败）/ 目标内容不是合法订阅源 / 内网地址未经授权。接口同时返回稳定错误码（供测试与前端条件判断）与已脱敏的中文可行动文案；前端不加映射，直接展示文案。
- **落点**：`backend-go/internal/reader/service/feed_create_service.go:VerifySubscriptionURLWithOptions`
- **取舍**：否「只返错误码、前端做文案表」——文案属于产品表达，放前端会让同一错误在两处（如续订与发现页）漂移；否「沿用原始技术错误」——走查实测 `safefetch: request timed out (after 10s)` 对用户零信息量。

### D7. 内网授权只持久化端点级状态，IP 清单永不落库

- **结论**：库中只有 `private_pending`/`private_allowed` 状态与端点 host；每次探测现解析、现派生、用完即弃。解析变化不继承历史放行（公网化即无需例外，私网化须重新授权）。该不变量写入 `feed-candidate-catalog` spec 与 `flow/discovery.md` 红线，**界面不出现任何 IP 清单或白名单概念**。
- **落点**：Scenario「授权后端点换 IP 自动跟随」
- **取舍**：否「缓存解析结果省 DNS」——缓存会把 rebinding 防护与内网换 IP 自愈一起废掉；否「把授权粒度做成 IP 段」——IP 段既填不完也会误放行同段其它主机。

### D8. 界面只加可解释性，不加策略自由度

- **结论**：代理区加一段只读作用域说明（走代理五类 / 强制直连四类），未配置时文案为全部直连；不新增任何作用域开关或每源代理配置。
- **落点**：`front/app/features/settings/components/SettingsSectionProxy.vue`
- **取舍**：否「把作用域做成勾选」——用户必然勾看起来更连通的项，等于把 2026-11-20 的事故重新做成一个选项；否「加代理连通性自检」——需新定目标、超时与判据，另开 change。

### D9. 代理只认显式配置，环境变量永不改变外部 URL 抓取的出站路径

- **结论**：`safefetch` 通道只接受由调用方注入的显式通道（来自 `http_proxy_url`）；进程环境中的 `HTTP_PROXY`/`HTTPS_PROXY` MUST NOT 影响外部 URL 抓取。
- **落点**：Scenario「环境变量不得改变出站路径」
- **取舍**：否「未配置时回落环境变量」——策略随部署环境漂移，同一份代码在不同机器上安全语义不同，且违反了作用域可审计原则。

## 核心逻辑（伪代码）

```go
// 策略层：safefetch.Options
type Options struct {
    Timeout, MaxBytes, MaxRedirects int/duration...
    AllowedIPs []*net.IPNet      // 端点级例外，仅来自用户对私网端点的显式授权
    Channel    Channel           // 零值 = 直连
}
type Channel interface {         // 通道层；实现是 httpclient 的 crawl-scope 传输
    RoundTrip(*http.Request) (*http.Response, error)
}

func Fetch(ctx, rawURL, opts) (*Result, error) {
    u := parse(rawURL); require scheme ∈ {http, https}
    addrs := resolver.LookupIPAddr(u.Host)              // ① 预检
    if len(addrs) == 0                     { return ErrUnreachable }
    for _, a := range addrs {
        if !IsAllowed(a.IP, opts.AllowedIPs) { return &PrivateAddressError{a.IP} }   // 任一私有 → 整单拒
    }
    ch := opts.Channel
    if ch == nil || allPrivate(addrs) { ch = directTransport(opts) }   // ② 内网强制直连
    client := &http.Client{Timeout: opts.Timeout, Transport: ch}
    client.CheckRedirect = 每跳重新 scheme 校验 + 跳数上限      // ③ 逐跳
    resp := client.Do(req)
    body := ReadAll(LimitReader(resp.Body, opts.MaxBytes+1))
    if len(body) > opts.MaxBytes { return ErrBodyTooLarge }
    return &Result{...}
}

// 直连 transport：拨 hostname（拿竞速），连接钩子逐连接校验
directTransport(opts) = &http.Transport{
    Proxy: nil,
    DialContext: (&net.Dialer{
        Timeout: 5 * time.Second,      // 单地址预算，≠ 整单预算
        Control: func(network, address string, _ syscall.RawConn) error {
            if !IsAllowed(ipOf(address), opts.AllowedIPs) { return &PrivateAddressError{...} }
            return nil
        },
    }).DialContext,
}

// 失败分类（建源/预览共用）
classify(err, cfg) -> (code, 已脱敏文案):
    PrivateAddressError          -> internal_address_forbidden
    ErrTimeout / net unreachable -> proxy_configured ? proxy_unreachable : target_unreachable
    ParseFeedBody 失败             -> not_a_feed
    其它                          -> target_unreachable
```

**边界**：

- `LookupIPAddr` 返回空 → 目标不可达（不能落到「不是合法源」）。
- 解析结果全为私网且**未经授权** → 预检直接拒；全为私网**且已授权** → 直连。
- 重定向到封禁网段 → 逐跳校验拒绝；不得因为首跳通过就放行。
- 代理拨号失败 → 通道层回退直连并熔断；若回退后仍失败 → 分类为 `proxy_unreachable`（文案说明已回退）。
- 首个地址 SYN 被丢 → 竞速在错峰后尝试其余地址；整单仍受 `Options.Timeout` 约束。
- `AllowedIPs` 只影响「预检与逐连接校验是否放行」，不影响通道选择；内网目标仍强制直连。

## Risks / Trade-offs

- **走代理时 IP 校验强度降一档**：代理自行解析 DNS，我们只能校验本地解析结果。残余窗口限「运维显式配置了代理」；不配代理则行为与现状一致。写进 `configuration.md` 与 spec。
- **预览行为收紧属有意破坏**：预览内网/环回地址由「可以」变「拒绝」。这是补 SSRF 缺口，需在验收与汇报中明确说明。
- **竞速带来的连接数增加**：双栈目标在最坏情况下会并行拨两个地址，多一个 SYN；对目标站点与代理的负载影响可忽略。
- **通道与策略分层的调用点变多**：新增调用点若忘注入通道，行为退化为直连（安全侧退化，不是安全侧越界），可用测试枚举调用点约束。
- **文案由后端产出**：前端无法独立调整措辞；换取的是同一错误在所有入口一致。

## Migration Plan

无数据迁移、无表结构变更。部署后：

- 未配置代理的部署：行为不变（建源/预览从「直接裸抓」变为「策略层抓取」，但对公网源结果一致）。
- 配置代理的部署：建源校验、预览、候选检测新增可用性；原先直连失败的境外源开始可加。
- 预览内网地址的既有用法（若有）会被拒，属安全收紧。

## Open Questions

无。
