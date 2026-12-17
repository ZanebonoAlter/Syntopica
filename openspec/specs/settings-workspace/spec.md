<!-- domain: ui -->

# settings-workspace Specification

## Purpose

独立设置工作区，替代超长 `GlobalSettingsDialog`：领域导航组织设置模块，支持 URL 定位、主从编辑、长列表治理和响应式布局。设计细节见下方 Capability 节与 `front/app/features/settings/` 实现。

## Requirements

### Requirement: 独立设置工作区承载全局设置

全局设置 SHALL 由独立工作区承载，壳体 SHALL 走 `AppPageShell` 的全高 split 模式（从栏 = 三区导航侧栏，主栏 = 内容区），SHALL NOT 回退为单一超长全局对话框，SHALL NOT 恢复无分组的平铺导航，SHALL NOT 在业务组件自写居中限宽或自建全高 flex 壳。侧栏宽度 SHALL 随容器自适应，SHALL NOT 固定为固定像素宽度。参考角色与分析方法卡相关的设置入口 SHALL NOT 存在。

#### Scenario: 设置入口进入工作区

- **WHEN** 用户从入口打开设置
- **THEN** 进入独立设置工作区，壳体为全高 split（侧栏与内容区各自独立滚动、页面本身不出现纵向滚动），按三区导航展示全部设置项（非全局弹窗、非平铺列表）

#### Scenario: URL 定位设置分区

- **WHEN** 设置工作区处于某领域分区
- **THEN** 该状态 SHALL 可通过 URL 定位（刷新/分享后还原到同一分区；复合 section 的子 tab 由 `tab` 参数承载；能力路由的选中能力由 `capability` 参数承载）

### Requirement: 设置导航分组与复合 section

设置导航 SHALL 由三个分区标题与区内导航项构成：**内容**（订阅源 / 兴趣画像 / 页边注）、**配置**（AI 模型 / 能力路由 / 数据源与网络 / 定时与自动化）、**诊断**（运行状态）。分区标题 SHALL 不可点击。

「数据源与网络」为复合 section，子 tab SHALL 为：Firecrawl / 博查 / 网页搜索 / RSSHub / 出站代理 / 研究数据源（仅订阅 Key 配置）。
「运行状态」为复合 section，子 tab SHALL 为：AI 健康 / 队列 / 调度器状态 / 数据源连通状态。

#### Scenario: 分组导航渲染

- **WHEN** 用户打开设置工作区
- **THEN** 侧栏按「内容 / 配置 / 诊断」三个分区标题渲染全部 8 个导航项

#### Scenario: 复合 section 子 tab 切换与 URL 承载

- **WHEN** 用户在「数据源与网络」内从 Firecrawl 切到出站代理子 tab
- **THEN** URL 查询参数更新为 `section=datasources-network&tab=proxy`，刷新后仍停留在该子 tab

#### Scenario: 旧 section 键深链重定向

- **GIVEN** URL 指向旧键 `?section=proxy`（或 firecrawl/bocha/rsshub/ai-health/queues/schedulers 任一）
- **WHEN** 页面加载
- **THEN** 工作区 SHALL 重定向到对应新键并携带 `tab=<旧键>`（`proxy`/`firecrawl`/`bocha`/`rsshub` → `datasources-network`；`ai-health`/`queues`/`schedulers` → `runtime-status`），不出现 404 或空白

#### Scenario: 已下线面板的旧键重定向到替代 tab

- **GIVEN** URL 指向 `?section=searxng`，或 `?section=datasources-network&tab=searxng`（SearXNG 面板已下线，由「网页搜索」tab 承接）
- **WHEN** 页面加载
- **THEN** 工作区 SHALL 重定向到 `section=datasources-network&tab=web-search`，不出现 404、空白或落回默认子 tab；非「数据源与网络」分区携带 `tab=searxng` 时 SHALL NOT 触发该 tab 级重定向

#### Scenario: 非法 tab 值回退

- **GIVEN** URL 含 `section=datasources-network&tab=不存在值`
- **WHEN** 页面加载
- **THEN** 回退到该复合 section 的默认子 tab（Firecrawl）并清除非法 tab 参数

#### Scenario: 复合 section 进入默认子 tab

- **WHEN** 用户分别进入「数据源与网络」与「运行状态」
- **THEN** 默认分别落在 Firecrawl 与 AI 健康子 tab，不跨 section 记忆上次子 tab

### Requirement: 日报生成时刻设置可用

配置区「定时与自动化」section 的日报生成时刻 SHALL 可读取真实配置并保存成功（读写走 `/api/ai/settings` 端点），保存后调度器 SHALL 在下一轮配置读取（分钟级）生效。该设置 SHALL NOT 出现在诊断区任何面板内。

#### Scenario: 打开定时任务设置显示真实值

- **WHEN** 用户打开配置区「定时与自动化」section
- **THEN** 日报时刻输入框显示库中 `daily_report_time` 的真实值（非硬编码默认值）

#### Scenario: 保存后生效

- **WHEN** 用户修改日报时刻并保存成功
- **THEN** 出现成功反馈，且后端日志无 404；下一轮调度窗口读取使用新时刻

### Requirement: 数据源连通性探测

设置工作台「数据源与网络」分区的网页搜索配置 SHALL 提供连通性主动探测（`GET /api/settings/web-search/health`）：复用问答联网链路同一凭据解析（AI 供应商注册表中 DeepSeek 供应商密钥，现读现生效）与同一搜索客户端，发起一次真实探针搜索后返回 `{status, latency_ms, detail, error_kind}`。status 枚举：`disabled`（未配置）｜`unreachable`（含超时、网络不可达、鉴权失败、额度不足、限速，具体类别见 `error_kind`）｜`degraded`（HTTP 可达但搜索结果为空）｜`ok`（可达且结果非空）。探测 SHALL 为按需触发（面板操作），不引入后台轮询。

面板 SHALL 提供「测试连接」按钮展示探测结果四态标记（含耗时），并按 `error_kind` 展示针对性文案（鉴权失败 / 余额或额度不足 / 请求超时 / 搜索服务暂不可用）。SHALL NOT 提供可编辑的 endpoint 或密钥字段——密钥由 AI 模型的供应商配置统一管理，面板 SHALL 显示「已关联供应商 / 未关联」状态并在未关联时给出前往 AI 模型的指引。探测失败 SHALL NOT 阻塞任何操作。

原 SearXNG 配置与探测 SHALL 随本变更整体退役：`searxng_config` 配置键、可编辑的 endpoint / enabled 字段、`SEARXNG_URL` 环境变量与 `config.yaml` 的 `searxng.endpoint` 均不再被任何面板或接口读写；`GET|POST /api/settings/searxng` 与 `GET /api/settings/searxng/health` 路由下线（调用方得到 404），由上述两个 GET 路由承接。旧深链 `tab=searxng` 重定向到 `tab=web-search`。

#### Scenario: 点击测试连接获得四态结果

- **WHEN** 用户在网页搜索配置面板点击「测试连接」
- **THEN** 按钮进入加载态，探测完成后展示 status 对应的状态标记与耗时，不重复提交

#### Scenario: 引擎全挂时探测显示 degraded

- **WHEN** 搜索服务可达但探针搜索返回空结果（服务商侧无匹配）
- **THEN** 探测返回 `degraded`（而非 ok/unreachable），面板提示「服务可达但搜索无结果」

#### Scenario: 未配置时探测显示 disabled

- **WHEN** AI 供应商注册表中无可用 DeepSeek 供应商密钥
- **THEN** 探测返回 `disabled`，面板显示中性提示与前往 AI 模型的指引，SHALL NOT 返回错误码

#### Scenario: 密钥失效时探测指向鉴权

- **WHEN** 供应商密钥无效，用户点击「测试连接」
- **THEN** 探测返回 `unreachable` 且 `error_kind=auth`，面板展示「鉴权失败」

#### Scenario: 保存后自动探测

- **WHEN** 用户在网页搜索面板触发探测（无独立保存动作，探测入口即操作）
- **THEN** 面板执行一次连通性探测并展示结果；探测异常不弹出阻断式错误

### Requirement: 混合型面板的配置项归位

可编辑配置项 SHALL 只出现在配置区面板内，诊断区面板 SHALL NOT 含任何可编辑配置控件。具体归位：

- 「自动拉起本地模型」开关 SHALL 位于配置区「AI 模型」section，SHALL NOT 出现在诊断区「AI 健康」面板。
- 日报生成时刻 SHALL 位于配置区「定时与自动化」section，SHALL NOT 出现在诊断区「调度器状态」tab。
- 研究数据源的订阅 Key 配置 SHALL 位于配置区「数据源与网络」的研究数据源 tab，连通状态卡 SHALL 位于诊断区「数据源连通状态」tab，两者 SHALL NOT 同面板混放。

诊断区保留既有运维操作：调度器状态 tab 每条调度器的手动触发入口 SHALL 保留（属运维操作，不属可编辑配置项）。

#### Scenario: 诊断面板内无可编辑配置控件

- **WHEN** 用户打开诊断区「运行状态」的任一子 tab
- **THEN** 面板内 SHALL NOT 出现文本输入框、下拉选择、开关等可编辑配置控件（调度器手动触发按钮除外）

#### Scenario: 自动拉起开关位于 AI 模型页

- **WHEN** 用户打开配置区「AI 模型」section
- **THEN** 「自动拉起本地模型」开关 SHALL 可见且可切换；诊断区「AI 健康」面板 SHALL NOT 再出现该开关

#### Scenario: 研究数据源配置与状态分离

- **WHEN** 用户查看研究数据源
- **THEN** 订阅 Key 的填写入口 SHALL 在配置区，连通状态与「测试连通」SHALL 在诊断区，两者不共处同一面板

### Requirement: 研究数据源旧键重定向到诊断区

研究数据源面板拆分为配置区（订阅 Key）与诊断区（连通状态）后，旧深链 SHALL 重定向到诊断区子 tab（该面板原主体为连通状态卡）。

#### Scenario: 研究数据源旧键重定向到诊断区

- **GIVEN** URL 指向 `?section=datasources-network&tab=datasources`（或 `?section=datasources`）
- **WHEN** 页面加载
- **THEN** 工作区 SHALL 重定向到 `section=runtime-status&tab=datasource-status`，不出现 404、空白或落回默认子 tab

### Requirement: 配置区新增定时与自动化 section

配置区 SHALL 提供「定时与自动化」section（`section=schedule-settings`），承载日报生成时刻等定时相关可编辑配置。该 section 的默认落点与深链行为 SHALL 与其他 section 一致。

#### Scenario: 定时与自动化可深链直达

- **WHEN** 用户访问 `/settings?section=schedule-settings`
- **THEN** 工作区 SHALL 打开配置区「定时与自动化」section，不出现 404 或空白

### Requirement: AI 模型页主从分栏布局

设置工作区「AI 模型」section（`section=ai-providers`）SHALL 改为全高 split 主从分栏：左侧供应商 / 模型树（分组、启用计数、模型行与选中态、状态标记、供应商 popover 菜单），右侧选中模型详情表单。桌面视口下两栏 SHALL 同时可见，SHALL NOT 再渲染旧供应商卡片；「自动拉起本地模型」开关、向量维度只读块与「新增供应商」入口 SHALL 保留。

#### Scenario: AI 模型页渲染主从分栏

- **WHEN** 用户打开 `/settings?section=ai-providers` 且已有供应商与模型
- **THEN** 页面 SHALL 显示左侧供应商 / 模型树（含分组、计数、模型状态标与选中态）与右侧选中模型的详情表单；SHALL NOT 出现旧供应商卡片展开表格

#### Scenario: 供应商 popover 菜单承载既有操作

- **WHEN** 用户点击某个供应商行的「更多操作」按钮
- **THEN** 弹出 popover 菜单，含刷新模型列表 / 测试连接 / 编辑 / 删除；点击编辑打开既有 `VendorDialog`；点击删除打开既有确认对话框（列明将删除的模型数与解除的绑定数）

#### Scenario: 新增供应商与既有入口保留

- **WHEN** 用户打开 AI 模型页
- **THEN** 页面 SHALL 保留自动拉起本地模型开关、向量维度只读块与「新增供应商」按钮，点击后打开既有 `VendorDialog`

### Requirement: AI 模型页选择态与窄屏

选中模型 SHALL 由 URL 查询参数 `model=<id>` 承载（`/settings?section=ai-providers&model=<id>`）；刷新或深链打开后可还原同一模型；缺省或非法值 SHALL 回退到模型树排序（供应商顺序 → 模型名）后的首个模型，并把 URL 改写为该模型的 id。窄屏（<768px）下模型管理 SHALL 线性化为列表与详情互斥切换，详情提供「返回模型列表」入口，SHALL NOT 出现横向溢出。

#### Scenario: 选中模型由 URL 承载并在刷新后还原

- **WHEN** 用户在左侧点击另一个模型
- **THEN** URL SHALL 更新为携带 `model=<该模型 id>`，右侧详情切换为该模型；刷新页面后仍选中同一模型

#### Scenario: 非法 model 参数回退首模型

- **WHEN** 用户打开 `/settings?section=ai-providers&model=不存在` 或省略 `model`
- **THEN** 工作区 SHALL 选中模型树排序（供应商顺序 → 模型名）后的首个模型，不出现空白或错误，且地址栏改写为 `model=<首模型 id>`

#### Scenario: 窄屏模型列表与详情互斥切换

- **WHEN** 视口宽度小于 768px 且用户点击某个模型
- **THEN** 页面 SHALL 从列表切换到该模型详情并显示「返回模型列表」，点击后返回列表；页面无横向溢出

### Requirement: AI 模型页详情信息卡

模型详情区 SHALL 在详情内容宽度 ≥1080px 时显示为两栏：左可编辑表单 + 右只读信息卡（模型概览（含数据来源：models.dev / 手工填写）、使用此模型的能力路由、供应商与端点（含供应商超时只读，缺省按 600 秒））；窄容器 SHALL 折为单栏并把信息卡排在表单下方。信息卡 SHALL 只读、不含可编辑控件，且 SHALL NOT 显示最近调用 / 延迟 / 用量数据。

#### Scenario: 宽容器详情区显示右侧信息卡

- **WHEN** 用户在 1920 宽桌面打开 AI 模型页并选中模型
- **THEN** 详情区 SHALL 为两栏：左表单 + 右只读信息卡（模型概览（含数据来源）/ 使用此模型的能力路由 / 供应商与端点（含供应商超时只读））

#### Scenario: 能力路由依赖列出绑定能力并可跳转

- **WHEN** 选中模型被 `embedding` 与 `topic_tagging` 能力路由绑定，用户点击其中一条
- **THEN** 信息卡 SHALL 列出这两条能力的中文名，点击后跳转到 `/settings?section=capability-routes&capability=<该能力 key>`；模型未被任何能力路由绑定时显示「未被任何能力路由使用」

#### Scenario: 窄容器信息卡折到表单下方

- **WHEN** 视口宽度使详情区内容宽度小于 1080px（如 1440 宽桌面）
- **THEN** 详情区 SHALL 为单栏，信息卡排在表单下方且无横向溢出

### Requirement: 设置导航未配置红点

设置页左导航（桌面侧栏与移动抽屉同构）SHALL 在导航项上渲染未配置红点，仅限「配置 · AI 模型」与「配置 · 能力路由」两项：

- **AI 模型**：`GET /api/ai/models` 中没有任何 `usable=true` 的模型时显示红点。
- **能力路由**：必填能力（`embedding`、`topic_tagging`）或关键能力（`digest_polish`）任一在 `GET /api/ai/routes` 中的绑定链表为空时显示红点。
- 判定 SHALL 为静态未配置口径（只看接口返回的数据库派生状态），SHALL NOT 主动探测模型可达性或调用健康接口。
- 数据加载中或任一接口请求失败时 SHALL NOT 显示红点（fail-open，避免误报）。
- 红点 SHALL 为无数字的小圆点，带「未配置」语义（`title` 与无障碍文本）；其它导航项（含可选能力、数据源等）SHALL NOT 显示红点。
- 在模型页保存模型 / 启用开关，或在能力路由页保存路由后，左导航红点 SHALL 即时更新，无需手动刷新整个页面。

#### Scenario: 无可用模型时 AI 模型亮红点

- **WHEN** `GET /api/ai/models` 返回空，或没有任何模型同时满足启用、状态 ok 且所属供应商启用
- **THEN** 设置导航「AI 模型」条目 SHALL 显示红点；配置出可用模型后红点消失

#### Scenario: 必填或关键能力路由未配时亮红点

- **WHEN** `GET /api/ai/routes` 中 `embedding`、`topic_tagging`、`digest_polish` 任一能力没有任何绑定
- **THEN** 设置导航「能力路由」条目 SHALL 显示红点；三者补齐绑定后红点消失

#### Scenario: 可选能力未配不亮红点

- **WHEN** 仅可选能力（如 `summary`）没有绑定，必填与关键能力均已配齐
- **THEN** 设置导航「能力路由」条目 SHALL NOT 显示红点

#### Scenario: 红点不因加载失败或网络波动误报

- **WHEN** 红点数据请求仍在加载或请求失败
- **THEN** 两个条目 SHALL NOT 显示红点；数据成功返回后按静态规则显示

#### Scenario: 保存后红点即时更新

- **WHEN** 用户在 AI 模型页启用一个可用模型并保存成功，或在能力路由页补齐必填 / 关键绑定并保存成功
- **THEN** 设置导航对应条目的红点 SHALL 立即消失，无需手动刷新页面


## Capability

独立设置工作区，替代超长 `GlobalSettingsDialog`。工作区通过领域导航组织设置模块，支持 URL 定位、主从编辑、长列表治理和响应式布局。

## Navigation

设置入口 SHALL 导航到 `/settings`。当前 section SHALL 通过 URL 查询参数或子路由保存。

### Sections

- `feeds`
- `ai-providers`
- `capability-routes`
- `embedding`
- `queues`
- `preferences`
- `firecrawl`
- `schedulers`

### Scenario: Open settings

- **WHEN** 用户点击应用 Header 的设置按钮
- **THEN** 应用导航到设置工作区
- **AND** 默认打开 `feeds`
- **AND** 浏览器返回可回到之前页面

### Scenario: Restore section

- **GIVEN** URL 指向 `section=embedding`
- **WHEN** 页面刷新
- **THEN** 工作区仍显示 Embedding section

## Layout

桌面端 SHALL 使用侧栏导航和独立内容区。窄屏 SHALL 使用适合小宽度的导航，不得把全部 section 挤压为多行横向 tab。

### Scenario: Stable workspace height

- **WHEN** 用户在长内容 section 和 Firecrawl 短表单之间切换
- **THEN** 工作区外框位置和主要高度保持稳定
- **AND** 仅内容区独立滚动

### Scenario: Narrow viewport

- **GIVEN** viewport 宽度为 600px
- **WHEN** 用户打开设置
- **THEN** section 导航可完整访问
- **AND** 不出现水平溢出或被压缩到难以辨识的标签

## Feed Settings

订阅源设置 SHALL 使用主从编辑模式，不得默认同时挂载所有订阅源编辑表单。

### Scenario: Select a feed

- **GIVEN** 订阅源列表已加载
- **WHEN** 用户选择一个订阅源
- **THEN** 仅该订阅源的编辑器显示在详情区
- **AND** 其他订阅源不挂载完整表单

### Scenario: Find a feed

- **WHEN** 用户按名称搜索或展开分类
- **THEN** 列表即时缩小到相关订阅源
- **AND** 分类默认可折叠

## AI and Embedding Settings

AI 提供商、能力路由和 Embedding SHALL 是独立 section，不得继续堆叠在一个“通用设置”长页面中。

### Scenario: Edit provider

- **WHEN** 用户选择一个模型提供商
- **THEN** 工作区展示该提供商详情和局部保存/测试操作
- **AND** 能力路由与 Embedding 配置不同时渲染

### Scenario: Open AI providers section

- **WHEN** 用户进入 `AI 模型` section
- **THEN** 页面只渲染主模型和备用提供商管理
- **AND** 不渲染能力路由编辑器
- **AND** 不渲染板块匹配阈值

## Long Lists

队列、阅读偏好和其他长列表 SHALL 使用分页、窗口化或受限默认条数。

### Scenario: Queue history

- **WHEN** 用户进入队列 section
- **THEN** 首屏显示摘要和有限数量的最近记录
- **AND** 用户可分页或进入完整记录视图

### Scenario: Preference sources

- **WHEN** 阅读偏好包含大量来源
- **THEN** 用户可搜索、排序和分页
- **AND** 统计摘要保持在列表顶部

### Scenario: Bounded initial rendering

- **WHEN** 用户首次进入队列或阅读偏好 section
- **THEN** 页面只挂载当前活动视图和当前页数据
- **AND** 非活动队列列表不得同时保留在 DOM
- **AND** 不能以存在分页控件但仍渲染完整数据集的方式满足本要求

## Theme and Accessibility

工作区及所有 section SHALL 响应 `editorial` / `dark`，并使用语义 token。辅助文字不得通过重复 opacity 降低到难以辨认。

### Scenario: Theme switch

- **WHEN** 用户在设置工作区切换主题
- **THEN** 导航、表单、列表、状态和图表同时更新
- **AND** 当前 section 与未保存输入不丢失

### Scenario: Scheduler labels

- **WHEN** 用户进入定时任务 section
- **THEN** 已知任务和状态使用可读中文文案
- **AND** 技术标识作为次要信息保留
- **AND** 状态文字在 dark 下保持清晰可辨

## Migration

- 复用现有 API 和业务 composable。
- 将 `GlobalSettingsDialog` 入口替换为路由导航。
- 面板组件迁移为 section 组件后，删除 Dialog 专用导航和尺寸逻辑。
- `AppDialog` 继续承载短流程编辑和确认。
