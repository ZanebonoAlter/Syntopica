<!-- domain: discovery, ui -->

# Feed Settings UI

## Purpose

TBD

## Requirements

### Requirement: Feed 卡片展示完整处理管线 toggle
每个 feed 卡片 SHALL 展示 4 个 toggle 开关，按管线执行顺序排列：Firecrawl 全文抓取、打标签、AI 摘要、内容补全。

#### Scenario: 展示所有 toggle
- **WHEN** 用户打开全局设置的订阅源配置 tab
- **THEN** 每个 feed 卡片底部显示 4 个 toggle：Firecrawl、打标签、AI 摘要、内容补全

#### Scenario: Toggle 状态与后端数据一致
- **WHEN** feed 的 firecrawl_enabled = true, tagging_enabled = false, article_summary_enabled = true, completion_on_refresh = true
- **THEN** 对应 toggle 分别为 开/关/开/开

### Requirement: Toggle 变更即时保存
用户切换 toggle SHALL 立即调用 feed update API 保存到后端，无需额外提交按钮。

#### Scenario: 切换 toggle
- **WHEN** 用户点击某 feed 的"打标签" toggle
- **THEN** 前端调用 PATCH /api/feeds/:id 更新 tagging_enabled，并刷新 feed 列表

### Requirement: 分类标题可折叠
订阅源配置 tab 中的分类标题 SHALL 支持点击折叠/展开。默认展开。折叠状态在当前页面生命周期内保持。

#### Scenario: 折叠分类
- **WHEN** 用户点击某分类标题
- **THEN** 该分类下的 feed 列表收起，标题显示折叠图标（▶）

#### Scenario: 展开分类
- **WHEN** 用户点击已折叠的分类标题
- **THEN** 该分类下的 feed 列表展开，标题显示展开图标（▼）

#### Scenario: 刷新页面后恢复默认
- **WHEN** 用户关闭并重新打开全局设置对话框
- **THEN** 所有分类恢复为展开状态

### Requirement: 最大文章数"无限制"语义正确
最大文章数选项 SHALL 使用 `0` 表示无限制。后端 `CleanupOldArticles` SHALL 将 `maxArticles <= 0` 视为不限制。超出上限的行为语义为归档降级（保留原文、清除衍生数据），而非物理删除，详见 `article-retention` capability。

#### Scenario: 选择无限制
- **WHEN** 用户选择"无限制"选项
- **THEN** 前端发送 `max_articles: 0` 到后端

#### Scenario: 后端不清理 max_articles=0 的 feed
- **WHEN** feed.MaxArticles = 0 且文章数超过任意值
- **THEN** CleanupOldArticles 不归档任何文章

#### Scenario: 兼容旧的 9999 值
- **WHEN** feed.MaxArticles = 9999
- **THEN** 前端显示"无限制"，后端行为与 max_articles=0 一致（不归档）

### Requirement: Feed 卡片展示 firecrawl 和补全 toggle

Feed 详情编辑器 SHALL 展示统一词汇表的处理管线开关集合：「AI 总结」（`article_summary_enabled`，说明文案"为文章生成 AI 整理稿；开启后文章页可手动生成"）、「刷新后自动总结」（`completion_on_refresh`，说明文案"新文章自动排队总结；关闭后仅手动生成"）、「全文抓取」（`firecrawl_enabled`，说明文案"用 Firecrawl 抓取完整正文供阅读，与总结独立"）、「AI 打标签」（`tagging_enabled`，说明文案"自动为文章生成主题标签"）。MUST NOT 再出现"内容补全"等旧名。各 toggle 切换 SHALL 即时调用 PATCH /api/feeds/:id 更新对应单字段。Feed 详情编辑器 SHALL 同时提供最大重试次数（`max_completion_retries`）与 RSS 地址编辑。

#### Scenario: 切换 Firecrawl toggle
- **WHEN** 用户点击「全文抓取」（Firecrawl）toggle
- **THEN** 前端调用 PATCH /api/feeds/:id 更新 firecrawl_enabled

#### Scenario: 切换内容补全 toggle
- **WHEN** 用户点击「刷新后自动总结」toggle（原"内容补全"改名）
- **THEN** 前端调用 PATCH /api/feeds/:id 更新 completion_on_refresh

#### Scenario: 切换 AI 总结主开关
- **WHEN** 用户点击「AI 总结」toggle
- **THEN** 前端调用 PATCH /api/feeds/:id 更新 article_summary_enabled

#### Scenario: 编辑 RSS 地址
- **WHEN** 用户在 feed 详情编辑器修改 RSS 地址并保存
- **THEN** 前端调用 PATCH /api/feeds/:id 更新 url，保存成功后列表与详情反映新地址

### Requirement: 订阅源管理区聚合全部 feed 管理入口
设置工作区「订阅源」section SHALL 提供 4 个管理入口：添加订阅源、添加分类、导入 OPML、导出 OPML，入口与订阅源主列表同处一屏可见位置。首页顶栏 MUST NOT 再出现这 4 个按钮。

#### Scenario: 设置页可见全部管理入口
- **WHEN** 用户打开 `/settings?section=feeds`
- **THEN** 订阅源管理区显示「添加订阅源」「添加分类」「导入」「导出」4 个入口

#### Scenario: 添加订阅源
- **WHEN** 用户点击「添加订阅源」入口
- **THEN** 打开 `AddFeedDialog` 对话框，行为与迁移前首页顶栏一致

#### Scenario: 添加分类
- **WHEN** 用户点击「添加分类」入口
- **THEN** 打开 `AddCategoryDialog` 对话框，行为与迁移前首页顶栏一致

#### Scenario: 导入 OPML
- **WHEN** 用户点击「导入」入口
- **THEN** 打开 `ImportOpmlDialog` 对话框，行为与迁移前首页顶栏一致

#### Scenario: 导出 OPML
- **WHEN** 用户点击「导出」入口
- **THEN** 浏览器下载 `feeds-export-<date>.opml` 文件，行为与迁移前首页顶栏一致

#### Scenario: 首页顶栏不再出现管理按钮
- **WHEN** 用户打开首页 `/`
- **THEN** 顶栏仅显示：暂停分析、AI 健康、刷新、全部已读、设置、新手引导、主题切换共 7 个按钮
- **AND** 不存在添加订阅、添加分类、导入、导出按钮

#### Scenario: 空状态引导入口保留
- **GIVEN** 用户没有任何订阅源和分类
- **WHEN** 用户打开首页 `/`
- **THEN** `FeedEmptyGuide` 空状态引导仍提供「添加订阅」按钮并可正常打开 `AddFeedDialog`

### Requirement: 最大文章数控件文案反映归档语义
Feed 设置中最大文章数控件的辅助说明 SHALL 表达"超出后归档保留原文"语义，MUST NOT 出现"删除"措辞。

#### Scenario: 文案展示归档语义
- **WHEN** 用户查看 feed 卡片的最大文章数控件
- **THEN** 辅助说明表述为超出上限的文章将被归档（原文保留、不再出现在列表中）

### Requirement: AI 摘要开关状态字段名契约
前端读取 feed AI 摘要开关时 SHALL 使用后端 `ToDict` 返回的 `article_summary_enabled` 字段（snake_case），不得使用 `ai_summary_enabled`（后端从不返回该键）。字段缺省（undefined/null）时前端 SHALL 按后端 gorm 默认值 `false` 处理，不得回退为 `true`。`aiSummaryEnabled`/`ai_summary_enabled` 相关死字段与死 key SHALL 从前端类型定义中移除。

#### Scenario: feed 开关状态真实反映后端值
- **WHEN** 后端返回 feed 的 `article_summary_enabled: false`
- **THEN** 前端该 feed 的 AI 摘要开关状态为关闭（旧行为因读错键恒为 true）

#### Scenario: 字段缺省时按后端默认处理
- **WHEN** 后端返回的 feed 数据中 `article_summary_enabled` 缺失或为 null
- **THEN** 前端该 feed 的 AI 摘要开关状态为关闭（false），与 gorm default:false 一致

#### Scenario: 死字段不再存在于类型定义
- **WHEN** 检查 `front/app/types/feed.ts` 与 `front/app/stores/api.ts` 的响应/更新接口
- **THEN** 不存在 `aiSummaryEnabled` / `ai_summary_enabled` 字段定义

### Requirement: 订阅源列表展示来源质量指标

设置工作区（`/settings?section=feeds`）订阅源列表的每一项 SHALL 展示该源在当前统计窗口内的入板块率与篇数：

- 列表项 meta 行 SHALL 显示「N 天内 X 篇 · 入板块 Y」；
- 行右端 SHALL 显示入板块率指标 pill，三档配色：≥60% 高、30%–60% 中、<30% 低；
- 窗口内文章数 < 5 时，pill SHALL 显示「样本少」而不展示百分比（避免小样本误判）；
- 窗口内文章数为 0 时，pill SHALL 显示「无新文」；
- `tagging_enabled = false` 的源 SHALL 显示灰底「打标关闭」，MUST NOT 显示 0% 命中率（该 0% 是配置结果而非内容质量）。

#### Scenario: 高命中源显示高指标
- **WHEN** 某源近 7 天 67 篇、命中 56 篇
- **THEN** 列表项 SHALL 显示「7 天内 67 篇 · 入板块 56」与高指标 pill「84%」

#### Scenario: 高流量低命中源显示低指标
- **WHEN** 某源近 7 天 1662 篇、命中 437 篇
- **THEN** 列表项 SHALL 显示「7 天内 1662 篇 · 入板块 437」与低指标 pill「26%」

#### Scenario: 样本不足不显示百分比
- **WHEN** 某源近 7 天仅 3 篇
- **THEN** pill SHALL 显示「样本少」，MUST NOT 显示任何百分比

#### Scenario: 打标关闭的源不显示 0%
- **WHEN** 某源 `tagging_enabled=false` 且窗口内有 1 篇无标签文章
- **THEN** pill SHALL 显示「打标关闭」

### Requirement: 订阅源列表窗口选择与排序筛选

订阅源列表 SHALL 提供窗口分段控件（7 天默认 / 30 天 / 90 天）、排序选择器与「只看低命中」筛选：

- 窗口切换 SHALL 同步到订阅源详情内的来源质量块（二者共享同一窗口状态，任一处切换两处一致）；
- 排序选项 SHALL 包含：默认（分类内标题）、分类内 · 入板块率升序、分类内 · 篇数降序、分类内 · 杂音量降序（杂音量 = 窗口内文章数 − 命中数）；排序 SHALL 在既有分类分组内生效，MUST NOT 打乱分类结构；
- 「只看低命中」筛选条件 SHALL 为：窗口内 ≥ 5 篇 **且** 入板块率 < 30%；`tagging_enabled=false` 的源 MUST NOT 参与该筛选；筛选后无匹配项时 SHALL 显示空结果提示与复位入口；**「筛选后为空的分类不显示」仅适用于「只看低命中」开启期间**，筛选关闭时空分类照常显示（见「订阅源主列表按全量分类建组」）；
- 无样本源（窗口内 0 篇）在按率排序时 SHALL 排在样本充足项之后。

#### Scenario: 排序在分类内生效
- **WHEN** 用户选择「分类内 · 入板块率升序」
- **THEN** 每个分类内部的订阅源 SHALL 按入板块率升序排列，分类顺序与分组结构保持不变

#### Scenario: 窗口切换双向同步
- **WHEN** 用户在列表工具栏切到 30 天，随后选中一个源查看详情
- **THEN** 详情来源质量块 SHALL 同样处于 30 天窗口

#### Scenario: 筛出杂音源
- **WHEN** 用户开启「只看低命中」，某源窗口内 1662 篇、命中 437 篇（26%）
- **THEN** 该源 SHALL 保留在列表中；窗口内 67 篇、命中 56 篇（84%）的源 SHALL 被筛除

#### Scenario: 打标关闭源不被判为杂音
- **WHEN** 用户开启「只看低命中」，某源 `tagging_enabled=false`
- **THEN** 该源 SHALL NOT 出现在筛选结果中

#### Scenario: 筛选无结果可复位
- **WHEN** 开启「只看低命中」后没有任何源满足条件
- **THEN** 列表区 SHALL 显示空结果提示并提供复位（清除筛选）入口

### Requirement: 订阅源详情展示来源质量块

订阅源详情（右栏）SHALL 在状态条之后、设置表单之前展示只读「来源质量」块，内容 SHALL 包含：窗口分段控件（与列表共享状态）、四分解堆叠条与图例（入板块 / 有标签无板块 / 打标排队中 / 已处理无标签，含各自篇数）、入板块率数值（含分子分母）、命中板块分布 chips（Top 6 + 「其他 N 个板块」）。

- 窗口内 0 篇时 SHALL 显示「近 N 天没有新文章」；< 5 篇时 SHALL 显示「样本不足（N 篇）」；
- `tagging_enabled=false` 时 SHALL 明示该源已关闭打标、不参与板块归属，MUST NOT 显示 0% 命中率；
- 统计加载失败时 SHALL 在块内显示失败提示与「重试」入口，MUST NOT 影响下方设置项的可用性；
- 块内 MUST NOT 承载任何写操作（配置项仍在既有设置表单中）。

#### Scenario: 展示三分解与率
- **WHEN** 用户选中某源，近 7 天 1662 篇：命中 437、有标签无板块 739、打标排队中 486
- **THEN** 块 SHALL 显示对应堆叠条与图例篇数，并显示「入板块率 26.3%（437 / 1662）」

#### Scenario: 展示板块分布
- **WHEN** 该源命中分布在 8 个板块
- **THEN** 块 SHALL 显示 Top 6 板块 chips（含篇数）与「其他 2 个板块」

#### Scenario: 打标关闭不等于零命中
- **WHEN** 某源关闭了 AI 打标
- **THEN** 块 SHALL 说明「该源已关闭打标，不参与板块归属」，MUST NOT 显示 0% 命中率

#### Scenario: 统计失败不阻断设置
- **WHEN** 来源质量聚合请求失败
- **THEN** 块内 SHALL 显示失败提示与「重试」，且分类 / 自动刷新 / 最大文章数 / 管线 toggle 等设置项 SHALL 仍可正常查看与修改

### Requirement: 订阅源列表展示总结开启状态

设置工作区订阅源列表项 SHALL 对 `article_summary_enabled = true` 的 feed 展示可辨识的"AI 总结"标识，使用户无需逐个打开详情即可看出哪些 feed 开了总结；未开启的 feed MUST NOT 展示该标识。

#### Scenario: 开总结的 feed 列表可见标识
- **GIVEN** 某 feed `article_summary_enabled = true`
- **WHEN** 用户查看设置工作区订阅源列表
- **THEN** 该 feed 列表项展示"AI 总结"标识

#### Scenario: 未开的 feed 不展示
- **GIVEN** 某 feed `article_summary_enabled = false`
- **WHEN** 用户查看设置工作区订阅源列表
- **THEN** 该 feed 列表项无"AI 总结"标识

### Requirement: Feed 卡片展示 AI 生成检测 toggle

订阅源卡片与订阅源详情 SHALL 展示「AI 生成检测」开关，SHALL 与既有处理管线开关（AI 总结、刷新后自动总结、全文抓取、AI 打标签）同层呈现。开关默认关闭。

开关 SHALL 就地切换并即时保存，SHALL NOT 弹出确认弹窗。该开关 SHALL 独立于「AI 打标签」开关：开启 AI 生成检测 SHALL NOT 隐含开启打标，开启打标 SHALL NOT 隐含开启检测。

#### Scenario: 默认关闭

- **WHEN** 用户查看一个从未配置过 AI 生成检测的订阅源
- **THEN** 该订阅源的「AI 生成检测」开关 SHALL 呈关闭态

#### Scenario: 切换即时保存

- **WHEN** 用户切换某订阅源的「AI 生成检测」开关
- **THEN** 该状态 SHALL 即时保存到服务端，SHALL NOT 需要额外点击保存按钮

#### Scenario: 与打标开关互不联动

- **WHEN** 用户开启某订阅源的「AI 生成检测」而其「AI 打标签」处于关闭态
- **THEN** 「AI 打标签」开关 SHALL 保持关闭态，两个开关 SHALL 互不联动

#### Scenario: 切换失败有反馈

- **WHEN** 保存开关状态失败
- **THEN** 界面 SHALL 给出失败反馈，SHALL NOT 呈现为已保存态

### Requirement: 订阅源主列表按全量分类建组

<!-- from: feed-settings-ui；来源 change fix-feed-create-untitled-empty-category（2026-12-03）：设置页左栏原按订阅源反推分组，空分类无位置 -->

设置页订阅源主列表 SHALL 按**全量分类**建组：先按分类列表顺序为每个分类建组（该分类下没有订阅源时为空组），再把订阅源按所属分类归入；没有分类的订阅源归入「未分类」组。空分类 SHALL 以分组头（分类名 + 计数 `0`）加一行占位文案「该分类下还没有订阅源」呈现，分组头 SHALL 沿用既有折叠/展开行为。

通过「添加分类」入口新建的分类，在对话框关闭后 SHALL 立即出现在主列表中，MUST NOT 要求用户先挂载订阅源或离开设置页。

整体空态（「还没有订阅源」）SHALL 只在**既没有任何订阅源、也没有任何分类**时出现。

#### Scenario: 新建空分类立即可见

- **GIVEN** 用户没有任何分类和订阅源
- **WHEN** 用户在设置页点击「添加分类」并完成创建
- **THEN** 主列表 SHALL 立即出现该分类的分组头（计数 `0`）与占位行「该分类下还没有订阅源」，SHALL NOT 仍显示整体空态

#### Scenario: 空分类保持分类顺序与折叠

- **GIVEN** 存在分类 A（无订阅源）、分类 B（2 个订阅源）
- **WHEN** 用户查看主列表并点击分类 A 的分组头
- **THEN** 分类 A SHALL 排在分类 B 之前（与分类列表顺序一致），折叠后仅剩分组头，再点击恢复展开

#### Scenario: 完全为空才显示整体空态

- **GIVEN** 用户没有任何分类和订阅源
- **WHEN** 用户打开设置页订阅源区
- **THEN** 主列表 SHALL 显示整体空态「还没有订阅源」

#### Scenario: 筛选开启时空分类仍隐藏

- **GIVEN** 存在空分类 A
- **WHEN** 用户开启「只看低命中」筛选
- **THEN** 分类 A SHALL NOT 出现在筛选结果中（沿用「筛空即隐藏」规则）

### Requirement: 订阅源详情删除按钮使用统一危险控件

设置工作区的订阅源详情 SHALL 通过标准危险 AppButton 展示「删除订阅源」图标入口，保留可访问名称及全局危险确认。刷新请求在途时 SHALL 禁用删除按钮。

#### Scenario: 图标按钮按标准渲染

- **WHEN** 用户打开订阅源详情
- **THEN** 刷新按钮右侧展示图标未被压缩的标准危险按钮，可访问名称为「删除订阅源」

#### Scenario: 刷新中无法发起删除

- **WHEN** 刷新请求在途（详情面板 `loading`）
- **THEN** 删除按钮不可用

### Requirement: 订阅源详情展示自动翻译 toggle

订阅源设置 SHALL 在订阅源详情编辑区现有的处理开关组（AI 总结、刷新后自动总结、全文抓取、AI 打标签、AI 生成检测）末尾新增「自动翻译」开关，字段为 `auto_translate`，默认关闭，入口只在此处。该开关 MUST 复用既有行内 toggle 与受控即时保存：变更 SHALL 通过现有 feed 部分更新接口持久化，保存成功后开关才翻转，保存失败开关保持原状态并提示，刷新或重开设置后状态保持。该开关只控制是否对该 feed 之后入队的文章自动翻译，MUST NOT 改变其它处理开关的既有语义。

#### Scenario: 切换开关即时保存并保持

- **WHEN** 用户在某 feed 详情里打开或关闭「自动翻译」
- **THEN** 界面即时保存（经既有 feed 更新接口提交 `auto_translate` 字段），成功后开关翻转，刷新或重开设置仍显示该状态

#### Scenario: 默认关闭且关闭不产生翻译

- **WHEN** 新建 feed，或用户从未改动该开关
- **THEN** 自动翻译为关闭，且关闭状态下不为该 feed 自动入队翻译

#### Scenario: 保存失败保持原状态

- **WHEN** 开关切换后保存请求失败
- **THEN** 开关保持切换前的状态并显示错误提示，不出现界面显示已开启但服务端未保存的不一致

### Requirement: 订阅源编辑入口统一在设置工作区

编辑订阅源配置的统一入口 SHALL 是设置工作区的订阅源 section（`/settings?section=feeds`，并支持 `?feed=<id>` 深链定位到目标 feed 详情）。主界面（首页阅读层与独立阅读页）左栏的订阅源行 MUST NOT 渲染行尾操作菜单 / 三点按钮，也 MUST NOT 提供「编辑订阅源」或「标记为全部已读」菜单项；行尾空间留给订阅源标题。`EditFeedDialog` 组件 SHALL 保持移除；`/settings?feed=<id>&section=feeds` 深链定位能力 SHALL 保留。

#### Scenario: 左栏订阅源行无行尾操作菜单

- **WHEN** 用户打开首页阅读层或阅读页左栏查看任一订阅源行
- **THEN** 行尾不渲染三点按钮或「编辑订阅源 / 标记为全部已读」菜单，订阅源标题可用宽度增加

#### Scenario: 设置工作区编辑订阅源

- **WHEN** 用户进入设置页订阅源 section 并选中某一订阅源
- **THEN** 该 feed 在列表中被选中、详情编辑器展开，可修改分类 / 刷新间隔 / 最大文章数 / 管线开关等既有配置

#### Scenario: 深链目标不存在时优雅降级

- **WHEN** 深链 `/settings?feed=<id>&section=feeds` 携带的 feed id 在列表中不存在（如已删除）
- **THEN** 落到订阅源管理默认视图（无 feed 选中），不报错

#### Scenario: 删除订阅源能力保留

- **WHEN** 用户在设置工作区 feed 详情点击删除订阅源并确认
- **THEN** feed 及其文章按既有级联规则删除
