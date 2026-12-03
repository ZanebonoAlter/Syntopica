# feed-create-bootstrap Specification

## Purpose

约束「创建订阅源」这一刻的后端行为：新订阅源在用户眼中不应该是「一条还没命名、还没内容的空壳」。创建接口为了验证可订阅已经抓取并解析过 feed，这些信息 SHALL 落到新订阅源上；创建落库后 SHALL 立刻触发一次首刷，与 OPML 导入路径对齐。适用于所有走 `POST /api/feeds` 的入口（设置页添加、首页空态引导、订阅发现订阅）。

## Requirements

### Requirement: 创建订阅源时回填探测元数据

`POST /api/feeds` 在验证阶段抓取并解析 feed 后，SHALL 把解析到的标题与描述写入新订阅源，MUST NOT 在已解析到标题的情况下仍写入默认标题 `Untitled Feed`。

- 请求显式携带非空 `title` 时 SHALL 以请求值为准（指创建响应与落库初值；此后的刷新沿用既有行为以源标题覆盖，不在本 requirement 范围）；`description` 同理。
- 回填的 `title` MUST 按 `feeds.title` 列宽（200 字符）做 rune 安全截断，超长标题 MUST NOT 让创建失败；`description` 为 text 列不截断。
- 解析到的标题为空（或验证阶段拿不到标题）时才落默认值 `Untitled Feed`。
- 图标不在创建时回填：仍沿用默认 `mdi:rss` + `icon_source=fallback`，由首刷 / 刷新的既有图标解析逻辑接管。

#### Scenario: 探测标题回填

- **WHEN** 用户以某个 RSS 地址创建订阅源，且请求未携带 `title`
- **THEN** 响应中的 `title` SHALL 为该 feed 自身的标题，`description` SHALL 为 feed 自身描述（若存在）；SHALL NOT 为 `Untitled Feed`

#### Scenario: 用户显式标题优先

- **WHEN** 用户创建订阅源时请求携带 `title: "我的博客"`
- **THEN** 响应中的 `title` SHALL 为 `我的博客`，不被探测到的标题覆盖

#### Scenario: 探测不到标题才落默认

- **WHEN** 验证阶段解析成功但 feed 标题为空，且请求未携带 `title`
- **THEN** 响应中的 `title` SHALL 为 `Untitled Feed`

#### Scenario: 超长标题截断后建源成功

- **WHEN** feed 自身标题超过 200 字符，且请求未携带 `title`
- **THEN** 创建 SHALL 成功（`201`），`title` 为前 200 个字符（按字符而非字节截，不切出半个汉字）

#### Scenario: 验证失败不创建

- **WHEN** 验证阶段抓取失败或响应不是可解析的 feed
- **THEN** 接口 SHALL 返回既有验证错误，MUST NOT 创建订阅源

### Requirement: 创建订阅源后触发异步首刷

`POST /api/feeds` 在订阅源落库成功后 SHALL 异步触发一次与手动刷新等价的首刷（复用既有刷新 worker：写回标题/描述、解析图标、拉取首批文章、更新 `last_refresh_at` 与 `refresh_status`），MUST NOT 把首刷结果阻塞进创建响应。

- 创建响应 SHALL 保持同步返回 `201` + 订阅源对象，响应结构与既有契约一致；首刷是创建成功后的附带动作。
- 首刷失败 SHALL NOT 撤销创建、MUST NOT 改变创建响应；失败信息 SHALL 沿用既有 `refresh_status` / `refresh_error` 字段。
- 首刷期间订阅源 `refresh_status` SHALL 反映刷新中状态（与手动刷新一致），供列表展示。

#### Scenario: 创建后立刻可见刷新中

- **WHEN** 创建返回 `201` 后立刻拉取订阅源列表
- **THEN** 该订阅源 `refresh_status` SHALL 为 `refreshing`；首刷结束后再拉取 SHALL 变为 `success` 或 `error`

#### Scenario: 创建后自动有内容

- **WHEN** 用户创建一个有效订阅源，创建返回 `201` 后不做任何手动刷新
- **THEN** 后端 SHALL 在创建后自行完成一次首刷，该订阅源随后具备真实图标与首批文章，无需等下一轮定时刷新

#### Scenario: 首刷失败不影响创建

- **WHEN** 创建成功但首刷过程出错
- **THEN** 订阅源 SHALL 仍存在，创建响应 SHALL 仍为 `201`；`refresh_status` / `refresh_error` SHALL 反映该失败

#### Scenario: URL 重复不触发首刷

- **WHEN** 用户以已存在的 URL 创建订阅源
- **THEN** 接口 SHALL 返回既有 `409`，MUST NOT 对既有订阅源触发首刷
