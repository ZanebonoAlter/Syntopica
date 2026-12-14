## MODIFIED Requirements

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

## ADDED Requirements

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
