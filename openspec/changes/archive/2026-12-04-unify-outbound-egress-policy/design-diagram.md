# 出站策略图 · unify-outbound-egress-policy

## 图 1：一次外部 URL 抓取的出站决策

这张图回答：同一个 `Fetch` 调用，什么情况下走代理、什么情况下直连、哪一步会拒绝。

```mermaid
flowchart TD
    A[外部 URL 抓取] --> B{scheme ∈ http/https?}
    B -- 否 --> R1[拒绝: 不支持的协议]
    B -- 是 --> C[解析 host → 地址列表]
    C --> D{列表为空?}
    D -- 是 --> R2[目标不可达]
    D -- 否 --> E{任一地址落在封禁网段?}
    E -- 是, 且该端点未授权 --> R3[拒绝: 私网地址未经授权<br/>脱敏, 不回显 IP]
    E -- 否 --> F{全部地址均为私网?<br/>仅可能因端点授权放行}
    F -- 是 --> G[通道 = 直连<br/>代理到不了本机局域网]
    F -- 否 --> H{已配置显式代理?}
    H -- 否 --> G
    H -- 是 --> I[通道 = 代理<br/>熔断 + 拨代理失败回退直连]
    G --> J[拨 hostname: 双栈并行竞速<br/>每连接前校验目标 IP]
    I --> K[代理拨号失败?]
    K -- 是 --> L[熔断 60s, 本次回退直连]
    K -- 否 --> M[经代理出站]
    L --> J
    J --> N[响应上限 / 整体超时 / 重定向逐跳校验]
    M --> N
    N --> O[结果 或 分类错误]
```

**图不表达的约束**：策略层与通道层的职责边界由代码结构保证（`safefetch` 不读取任何代理配置与环境变量）；封禁网段清单的权威定义在 `IsAllowed`；「端点已授权」是布尔状态，不含 IP 清单。

## 图 2：代理作用域表与失败域

这张图回答：哪几类出站会碰到代理，以及代理挂掉时谁的失败域会扩大。

```mermaid
flowchart LR
    subgraph Crawl[外部内容抓取 · 走代理通道]
        C1[RSS feed 拉取]
        C2[正文提取 readability/firecrawl]
        C3[文章外链图片]
        C4[建源校验]
        C5[订阅源预览]
        C6[候选可用性检测]
    end
    subgraph Direct[强制直连 · 结构上碰不到代理]
        D1[AI 调用: 打标/embedding/摘要]
        D2[数据增强: 信号页/搜索/研究源]
        D3[订阅目录同步]
        D4[站点 icon / 内网搜索]
        D5[内网目标: 代理到不了]
    end
    P[(全局代理<br/>http_proxy_url)]
    Crawl --> P
    P -. 拨代理失败 .-> B[熔断 60s + 回退直连]
    B --> Crawl
```

**图不表达的约束**：`Direct` 组不经代理不是靠代码里「记得别加」维持，而是 `httpclient` 默认 transport 强制直连、且不读环境变量；`Crawl` 组里的内网目标在通道选择时会改走直连（见「图 1」的 F 分支）。

## 图 3：拨号竞速（现状 vs 目标）

这张图回答：为什么同一个域名 curl 1.4 秒能通、后端 10 秒超时。

```mermaid
sequenceDiagram
    participant S as 后端(现状)
    participant DNS
    participant V6 as 第一个地址(IPv6)
    participant V4 as 第二个地址(IPv4)
    S->>DNS: 解析
    DNS-->>S: [IPv6, IPv4]
    S->>V6: SYN (串行, 超时=整单10s)
    Note over V6: 防火墙静默丢弃
    V6--xS: 无响应，耗满 10s
    Note over S: 整单超时, V4 一次都没试
    S->>V4: (从未发生)
```

```mermaid
sequenceDiagram
    participant S as 后端(目标)
    participant DNS
    participant V6 as 第一个地址(IPv6)
    participant V4 as 第二个地址(IPv4)
    S->>DNS: 解析 + 预检(任一私有即拒)
    DNS-->>S: [IPv6, IPv4]
    S->>V6: SYN
    Note over S,V6: 错峰约 250ms
    S->>V4: SYN (并行)
    V4-->>S: SYN-ACK ✅
    Note over S: 在可用地址上完成, 取消其余尝试
```

**图不表达的约束**：竞速由标准库拨 hostname 提供，因此必须同时保留「逐连接 IP 校验」这一层，否则 rebinding 窗口会重新打开。
