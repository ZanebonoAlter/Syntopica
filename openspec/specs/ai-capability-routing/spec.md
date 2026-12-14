<!-- domain: ai-summary -->

## Purpose

AI 能力路由系统：为每个 AI capability（summary、digest_polish、topic_tagging、embedding 等）维护独立的路由配置、provider 绑定与并发配额，使各业务流程通过其绑定的 capability 加载路由与 provider，互不干扰。

## Requirements

### Requirement: 能力与业务用途绑定

系统 SHALL 为每个 AI capability 维护与业务用途的唯一绑定：`summary` SHALL 驱动文章自动总结；`digest_polish` SHALL 驱动日报生成；`topic_tagging` SHALL 驱动事件标签提取、标签相关的语义操作与文章翻译（译文生成，operation 固定为 `reader.article_translate`）；`embedding` SHALL 驱动向量嵌入；`open_notebook` SHALL 驱动日报页边注问答（margin notes QA，通用概念 + 当天文章上下文 RAG 作答与术语抽取）；`ai_detection` SHALL 驱动文章级 AI 生成疑似度判定。每个业务流程 SHALL 仅通过其绑定的 capability 加载路由与 provider。

#### Scenario: 文章总结使用 summary 路由

- **WHEN** 文章自动总结流程（`summarizeContent`）调用 LLM
- **THEN** 系统 SHALL 通过 `summary` capability 加载路由与 provider

#### Scenario: 日报生成使用 digest_polish 路由

- **WHEN** 日报生成流程的任一 LLM 调用（聚类、要闻、叙事）执行
- **THEN** 系统 SHALL 通过 `digest_polish` capability 加载路由与 provider

#### Scenario: 页边注问答使用 open_notebook 路由

- **WHEN** 日报页边注批注的问答流程（回答生成与术语抽取）调用 LLM
- **THEN** 系统 SHALL 通过 `open_notebook` capability 加载路由与 provider，并按该 capability 的并发配额限流

#### Scenario: AI 生成判定使用 ai_detection 路由

- **WHEN** 文章级 AI 生成疑似度判定流程调用 LLM
- **THEN** 系统 SHALL 通过 `ai_detection` capability 加载路由与 provider，并按该 capability 的并发配额限流

#### Scenario: 文章翻译使用 topic_tagging 路由

- **WHEN** 文章翻译流程（自动入队或手动触发）调用 LLM
- **THEN** 系统 SHALL 通过 `topic_tagging` capability 加载路由与 provider，按该 capability 的并发配额限流，并以 operation `reader.article_translate` 写审计；SHALL NOT 新增独立 capability

### Requirement: 默认并发配额独立
系统 SHALL 为每个 capability 提供独立的默认并发上限信号量，可被路由级 `MaxConcurrency` 覆盖。不同 capability 的并发配额 SHALL 互不挤占。

#### Scenario: digest_polish 与 topic_tagging 并发隔离
- **WHEN** 日报生成与标签提取同时进行
- **THEN** `digest_polish` 与 `topic_tagging` SHALL 使用各自独立的信号量，一方占满配额时 SHALL NOT 阻塞另一方

### Requirement: 废弃的 article_completion
系统 SHALL NOT 定义 `article_completion` capability 常量，SHALL NOT 在任何 LLM 调用中使用 `article_completion` 作为 capability。

#### Scenario: 无 article_completion 调用
- **WHEN** 系统发起任何 LLM 调用
- **THEN** 该调用的 capability SHALL NOT 为 `article_completion`

### Requirement: Provider 模型类型区分（model_kind）

每个模型（ai_models）SHALL 声明其功能类型 `model_kind`，取值 `llm` 或 `embedding`，默认 `llm`。`model_kind` 表达模型功能（LLM 推理 / 向量嵌入），与表达协议的 vendor `provider_type`（openai_compatible / ollama）正交，互不替代。vendor 模型清单 API SHALL 返回每个模型的 `model_kind`；模型创建/更新 SHALL 接受并持久化 `model_kind`，缺省按 `llm`（约束细则见 ai-vendor-model「模型配置约束」）。

#### Scenario: 新建 provider 默认 llm

- **WHEN** 刷新或新建一个模型，未指定 model_kind
- **THEN** 系统 SHALL 保存 model_kind=llm

#### Scenario: 列表返回 model_kind

- **WHEN** 调用 vendor 模型清单 API（列表/刷新结果）
- **THEN** 每个模型对象 SHALL 包含 model_kind 字段（llm 或 embedding）

#### Scenario: 显式声明 embedding 类型

- **WHEN** 用户为本地 vendor 的模型选择 model_kind=embedding
- **THEN** 系统 SHALL 保存 model_kind=embedding

#### Scenario: model_kind 与 provider_type 正交

- **WHEN** 一个 provider_type=openai_compatible 的本地 vendor 下存在 model_kind=embedding 的模型（llama.cpp embedding 服务）
- **THEN** 系统 SHALL 接受该组合，两者互不冲突

### Requirement: 路由绑定的模型类型约束

能力路由的绑定对象 SHALL 为模型（ai_models），绑定关系由 `ai_route_model` 关联承载，并维护顺位顺序。系统 SHALL 在路由保存（UpsertRoute）时按 capability 类别校验绑定模型的 `model_kind`：`embedding` capability 路由 SHALL 只绑定 `model_kind=embedding` 的模型；其余（llm 类）capability 路由 SHALL 只绑定 `model_kind=llm` 的模型。违反时系统 SHALL 拒绝保存并返回明确错误（指明冲突的模型名与期望类型）。未启用（enabled=false）与 stale 的模型 SHALL NOT 出现在绑定候选中。

#### Scenario: embedding 路由拒绝 llm provider

- **WHEN** 保存 embedding capability 路由，绑定的某模型 model_kind=llm
- **THEN** 系统 SHALL 拒绝保存，返回错误（如「embedding 路由不能挂 llm 模型『X』」），路由绑定不变

#### Scenario: llm 路由拒绝 embedding provider

- **WHEN** 保存 summary capability 路由，绑定的某模型 model_kind=embedding
- **THEN** 系统 SHALL 拒绝保存并返回错误

#### Scenario: 同类绑定放行

- **WHEN** 保存 embedding 路由绑定 model_kind=embedding 的模型，或 summary 路由绑定 model_kind=llm 的模型
- **THEN** 系统 SHALL 接受保存

#### Scenario: 存量迁移后冲突告警

- **WHEN** 版本化迁移执行后，存在「同一模型同时绑定在 embedding 路由与 llm 路由」的存量数据
- **THEN** 迁移 SHALL 以日志告警列出冲突模型，且后续任何一次该路由的保存 SHALL 被类型校验拦截，直至用户手动修正

#### Scenario: stale 与未启用模型不可绑定

- **WHEN** 路由绑定候选列表加载，某模型处于 stale 或 enabled=false
- **THEN** 该模型 SHALL NOT 出现在候选中；直接提交绑定该模型的保存请求 SHALL 被拒绝

### Requirement: 被摘空的线路允许存在

线路因模型随 vendor 删除（级联解绑）或模型单独停用/摘除而不再持有任何绑定时，系统 SHALL 保留该线路及其配置。后续调用该能力的 LLM/嵌入时，系统 SHALL 走既有的「无可用模型」错误路径，SHALL NOT 因线路为空而 panic 或产生不一致状态。

#### Scenario: 线路被摘空后调用该能力

- **WHEN** 某能力的全部绑定均被删除（线路被摘空）后，业务流程调用该能力
- **THEN** 系统 SHALL 返回既有的无可用模型错误，错误信息可预期

### Requirement: 绑定项可携带思考档覆盖

`ai_route_model` 绑定项 MAY 携带 `thinking_level` 覆盖值（空=继承模型默认档），实现按场景分配思考等级；覆盖语义与解析优先级由 ai-thinking-levels 能力约束。绑定项的保存（增删、顺位调整、覆盖档设置）SHALL 在同一路由保存操作内原子完成。

#### Scenario: 顺位调整与覆盖档同时保存

- **WHEN** 用户在能力路由界面调整某能力绑定顺序并把首位的覆盖档设为 high 后点击保存
- **THEN** 系统 SHALL 在一次 UpsertRoute 中同时持久化新顺序与覆盖值

### Requirement: 能力路由 UI 展示业务用途说明

设置页「能力路由」SHALL 在**选中能力的详情区**展示一段「供血对象」说明，说明该 capability 的真实 LLM 调用方与对应用户可见功能。全部在册能力（`summary` / `topic_tagging` / `digest_polish` / `embedding` / `open_notebook` / `feed_discovery` / `ai_detection` / `data_enrichment_news` / `data_enrichment_analysis`）SHALL 均有非空说明，且文案 SHALL 与该 capability 在后端的实际调用方一致，SHALL NOT 与真实供血关系矛盾。

#### Scenario: 九条能力均有供血说明

- **WHEN** 用户依次选中九条在册能力
- **THEN** 每条能力的详情区 SHALL 各渲染一段非空供血说明文案

#### Scenario: 供血文案与后端实际调用方一致

- **WHEN** 用户查看任一能力的供血说明
- **THEN** 文案 SHALL 与后端该 capability 的实际调用方一致，并至少覆盖以下已验证分工：`digest_polish` 供血日报生成（聚类/要闻/叙事/关键节点 AI 推荐）及泳道动态与泳道趋势「近 14 天」档（`daily_report.lane_snapshot`、`daily_report.key_event_recommend`）；`topic_tagging` 供血标签提取与语义操作，含版块体检 LLM 评分（`tagmanagement.board_health_checkup`）与文章翻译（`reader.article_translate`，阅读页原文/译文切换的译文来源）；`ai_detection` 供血文章级 AI 生成疑似度判定且与标签打标互不共用模型绑定；`data_enrichment_news` 供血话题生命线周期归档摘要（`data_enrichment.summarize_context`，泳道趋势月/年档，与日报无关）

#### Scenario: 主题提取说明含文章翻译

- **WHEN** 用户选中「主题提取」（`topic_tagging`）能力
- **THEN** 供血说明 SHALL 写明该路由供血文章翻译，并与打标签共用同一条路由绑定

#### Scenario: AI 生成判定能力有供血说明

- **WHEN** 用户选中「AI 生成检测」（`ai_detection`）能力
- **THEN** 供血说明 SHALL 指向文章级 AI 生成疑似度判定，SHALL NOT 暗示其供血日报生成或标签提取

#### Scenario: 新闻总结说明与真实供血一致

- **WHEN** 用户选中「新闻总结」（`data_enrichment_news`）能力
- **THEN** 供血说明 SHALL 指向话题生命线周期归档（泳道趋势月/年档），SHALL NOT 暗示其供血日报

#### Scenario: 日报润色说明覆盖日报与近14天档分工

- **WHEN** 用户选中「日报润色」（`digest_polish`）能力
- **THEN** 供血说明 SHALL 涵盖日报生成与泳道趋势「近 14 天」档两个消费方

#### Scenario: 未收录能力不渲染空说明行

- **WHEN** 选中能力的 capability 不在说明文案表中（如未来新增能力尚未补文案）
- **THEN** 详情区 SHALL NOT 渲染空的供血说明占位（直接不输出该段）

### Requirement: 能力路由页为主从分栏

设置页「能力路由」SHALL 采用主从分栏：左栏为在册九条能力的列表（按档分组，每项含能力名与配置状态），右栏为选中能力的详情（供血说明、缺配后果、降级链、模型添加入口）。SHALL NOT 将九条能力平铺为同屏并列的泳道列表。

左栏列表项 SHALL 至少呈现能力名与配置状态（已绑定模型数 / 未配置）；未配置的能力 SHALL 在列表项上有常驻可见的标记，SHALL NOT 仅靠悬停提示。

#### Scenario: 主从分栏渲染

- **WHEN** 用户打开能力路由页
- **THEN** 左栏渲染九条能力列表（含分档分组），右栏渲染当前选中能力的详情，页面不出现九条能力同屏平铺

#### Scenario: 列表项显示配置状态

- **WHEN** 能力路由页渲染完成
- **THEN** 每个列表项 SHALL 显示该能力当前已绑定模型数或「未配置」状态，未配置项 SHALL 有常驻可见标记

### Requirement: 能力按严重程度分档

在册九条能力 SHALL 按缺配后果的严重程度分为三档，并在列表中按档分组呈现：

- **必填**：`embedding`、`topic_tagging`——缺任一条 SHALL 触发全局暂停（核心健康判定不通过），打标 / 嵌入 / 翻译 / AI 判定 worker 全部停止领作业、定时任务被跳过。
- **关键**：`digest_polish`——缺配 SHALL NOT 触发全局暂停，仅日报生成链路失败（聚类失败导致整份日报生成失败）。
- **可选**：其余六条——缺配 SHALL NOT 阻断路由保存，仅影响对应功能。

分档文案 SHALL 与后端实际行为一致，SHALL NOT 将 `digest_polish` 描述为「缺了全局暂停」。

#### Scenario: 三档分组呈现

- **WHEN** 用户打开能力路由页
- **THEN** 列表 SHALL 按「必填 / 关键 / 可选」三档分组渲染九条能力，每档带档说明

#### Scenario: 必填与关键档文案区分

- **WHEN** 用户查看必填档与关键档的档说明
- **THEN** 必填档 SHALL 说明缺配导致分析流水线整体停摆；关键档 SHALL 说明缺配仅日报生成失败、其余不受影响，SHALL NOT 声称关键档触发全局暂停

### Requirement: 未配置能力展示缺配后果

能力详情区 SHALL 在该能力**未配置**时渲染缺配后果说明，说明用户可见的影响范围（哪条链路失败、降级或停摆）。已配置的能力 SHALL NOT 渲染缺配后果。后果文案 SHALL 与后端实际降级行为一致。

必填 / 关键档未配置的后果 SHALL 采用警示态呈现，可选档未配置的后果 SHALL 采用中性呈现，两者视觉权重 SHALL 可区分。

#### Scenario: 未配置时渲染后果

- **WHEN** 用户选中一条未配置的能力
- **THEN** 详情区 SHALL 渲染该能力的缺配后果说明

#### Scenario: 已配置时不渲染后果

- **WHEN** 用户选中一条已绑定模型的能力
- **THEN** 详情区 SHALL NOT 渲染缺配后果说明

#### Scenario: 必填与可选的呈现权重可区分

- **WHEN** 用户分别选中未配置的必填能力与未配置的可选能力
- **THEN** 两者的后果呈现 SHALL 在视觉权重上可区分（必填/关键为警示态，可选为中性）

#### Scenario: 未配置不阻断保存

- **WHEN** 用户在存在未配置能力（含必填档）的情况下保存路由
- **THEN** 保存 SHALL 成功，SHALL NOT 因未配置而拦截或报错

### Requirement: 路由配置以点选为主

能力详情的模型绑定编辑 SHALL 以点选为主要入口：详情区 SHALL 提供「添加模型」入口，点开后列出可选模型供点选加入降级链；降级链内 SHALL 提供上移 / 下移与移除操作。拖拽排序 MAY 作为辅助手段，SHALL NOT 是添加模型或调整顺序的唯一入口。

可选模型列表 SHALL 标明不可选原因（已在链中 / 类型不匹配）。

#### Scenario: 点选添加模型

- **WHEN** 用户在详情区打开「添加模型」并点选一个可选模型
- **THEN** 该模型 SHALL 加入当前能力的降级链末尾

#### Scenario: 点选调整顺序与移除

- **WHEN** 用户对降级链中某项执行上移 / 下移 / 移除
- **THEN** 链的顺序或成员 SHALL 相应更新

#### Scenario: 不可选模型标明原因

- **WHEN** 用户打开「添加模型」列表
- **THEN** 已在链中的模型与类型不匹配的模型 SHALL 置灰并标明原因

### Requirement: 模型池收进能力详情

可选模型清单 SHALL 通过详情区的「添加模型」入口呈现，SHALL NOT 作为页面级常驻条与能力列表并列。

#### Scenario: 页面无常驻模型池条

- **WHEN** 用户打开能力路由页
- **THEN** 页面 SHALL NOT 出现与能力列表并列的常驻模型池条；可选模型经由详情区的添加入口呈现

### Requirement: 选中能力可由 URL 承载

能力路由页的选中能力 SHALL 可由 URL 查询参数 `capability` 承载，刷新与深链 SHALL 还原到同一能力。未指定或取值非法时 SHALL 回退到列表首项。

既有 `focus_capability` 深链（观测面板「定位」跳转）SHALL 改为选中对应能力。

#### Scenario: 选中态可还原

- **WHEN** 用户选中某能力后刷新页面
- **THEN** 页面 SHALL 还原到同一能力，URL 携带 `capability=<key>`

#### Scenario: 非法值回退首项

- **WHEN** URL 携带 `capability=不存在值`
- **THEN** 页面 SHALL 回退选中列表首项，不出现空白或错误

#### Scenario: 定位深链改为选中

- **WHEN** 用户从观测面板点击某能力的「定位」入口
- **THEN** 页面 SHALL 选中该能力并展示其详情

### Requirement: 更换向量模型须确认

用户更换 `embedding` 能力绑定的模型并保存时，系统 SHALL 先弹出确认对话框，说明后果（维度可能变化、已有向量需全量重算、向量索引需重建），用户确认后才写入。SHALL NOT 静默通过。

更换指保存前后 `embedding` 绑定列表不同**且**保存后非空；**清空** `embedding` 绑定 SHALL NOT 弹出该确认（走未配置警示、不拦截保存）。用户取消确认时，SHALL NOT 写入变更。

#### Scenario: 更换向量模型弹出确认

- **WHEN** 用户把 `embedding` 的绑定模型换成另一个并保存
- **THEN** 系统 SHALL 弹出确认对话框，说明维度可能变化、需全量重算、索引需重建

#### Scenario: 取消确认不写入

- **WHEN** 用户在确认对话框点取消
- **THEN** 绑定 SHALL 保持保存前状态，变更不写入

#### Scenario: 清空向量绑定不弹确认

- **WHEN** 用户清空 `embedding` 的全部绑定并保存
- **THEN** 系统 SHALL NOT 弹出更换确认，保存成功，能力呈现未配置警示
