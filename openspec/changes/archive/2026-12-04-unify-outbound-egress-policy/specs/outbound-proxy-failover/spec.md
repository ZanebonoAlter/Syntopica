## MODIFIED Requirements

### Requirement: 非抓取出站强制直连

<!-- from: outbound-proxy-failover（2026-11-20 narrow-outbound-proxy-scope）；本 change 把代理作用域扩到「外部内容抓取」全链路 -->

AI 能力调用（打标签、embedding、摘要等 airouter 链路）、数据增强（fingenius、web 搜索、工具注册表、datasources 研究数据源拉取、信号页抓取）、订阅目录同步（自建 RSSHub）、站点 icon 抓取、内网搜索服务 SHALL 一律直连：MUST NOT 经全局出站代理转发，MUST NOT 读取 `HTTP_PROXY`/`HTTPS_PROXY` 环境变量。

全局出站代理（`http_proxy_url`）的作用域 SHALL 限定为外部内容抓取，恰为五类：RSS feed 拉取、正文提取（readability 主通道与 firecrawl 降级通道）、文章外链图片、订阅源创建校验与预览、发现页候选可用性检测。作用域外一律直连。

#### Scenario: 配置代理与环境变量时 AI 调用仍直连

- **WHEN** 全局代理 `http_proxy_url` 已配置且进程环境存在 `HTTPS_PROXY`，触发 AI 能力调用（如打标签、embedding）
- **THEN** 该请求 SHALL 直连目标供应商（代理地址收不到任何连接），行为与代理未配置时一致

#### Scenario: 目录同步直连自建 RSSHub

- **WHEN** 全局代理已配置，discovery 订阅目录同步访问自建 RSSHub
- **THEN** 该请求 SHALL 直连（不经代理拨号），不因代理故障受影响

#### Scenario: 数据增强信号页抓取维持直连

- **WHEN** 全局代理已配置，数据增强链路抓取信号页
- **THEN** 该请求 SHALL 直连，不经代理拨号

#### Scenario: 代理进程故障不影响 AI 调用

- **WHEN** 全局代理已配置且代理进程不可达，AI 能力调用并发到达
- **THEN** AI 请求 SHALL 全部直连成功，既不经历代理拨号等待，也不触发或依赖熔断状态

#### Scenario: 建源校验走抓取域通道

- **WHEN** 全局代理已配置，用户添加一个公网订阅源
- **THEN** 建源校验 SHALL 经代理通道（与 feed 拉取同一作用域）

## ADDED Requirements

### Requirement: 代理通道复用既有失败域治理

作用域内的代理通道 SHALL 复用既有失败域治理：拨代理失败时该请求回退直连、打开熔断窗口、窗口内零代理拨号、到期单飞试探。MUST NOT 为外部 URL 抓取另建一套熔断状态机，也 MUST NOT 让建源与候选检测在代理进程故障时变成新的单点。

#### Scenario: 代理进程故障时建源仍可直连可达源

- **WHEN** 全局代理已配置但代理进程不可达，用户添加一个直连可达的订阅源
- **THEN** 建源校验 SHALL 回退直连并成功，不因代理故障失败

#### Scenario: 熔断窗口内建源零代理拨号

- **GIVEN** 代理拨号失败已打开熔断窗口
- **WHEN** 用户在此窗口内添加新的订阅源
- **THEN** 校验 SHALL 直接走直连，不产生代理拨号

### Requirement: 私有目标强制直连

作用域内目标 host 的解析结果全部落在私网/环回/链路本地等封禁网段时（仅可能因端点显式授权而放行），该请求 SHALL 直连，MUST NOT 交给代理——代理位于另一网络位置，无法到达本机局域网。

#### Scenario: 已授权内网端点不走代理

- **GIVEN** 某候选端点已被用户显式授权访问私网
- **WHEN** 系统在已配置代理的机器上对其执行可用性检测
- **THEN** 该请求 SHALL 直连，代理 MUST NOT 参与

#### Scenario: 公网目标才考虑代理

- **WHEN** 目标解析结果全部为公网地址且已配置代理
- **THEN** 请求 MAY 经代理

### Requirement: 代理作用域对用户只读可见、不可编辑

设置页代理区 SHALL 展示一段只读的作用域说明：哪些链路经代理（外部内容抓取五类）、哪些强制直连（AI 调用、数据增强、目录同步、内网地址）。

界面 MUST NOT 提供「让 AI 调用 / 数据增强走代理」这类作用域开关，MUST NOT 提供按订阅源覆盖代理的配置项，MUST NOT 展示 IP 白名单或内网授权清单。作用域是可审计的架构决策，不是用户偏好。

#### Scenario: 代理区只有地址与只读说明

- **WHEN** 用户打开设置页代理区
- **THEN** 界面 SHALL 只含地址输入、保存/清除、启用状态与只读作用域说明，MUST NOT 出现作用域勾选框

#### Scenario: 未配置代理时说明全部直连

- **WHEN** 全局代理未配置
- **THEN** 说明文案 SHALL 表明当前全部出站直连，且不出现警告色
