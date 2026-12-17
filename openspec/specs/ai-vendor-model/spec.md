<!-- domain: ai-summary -->

# ai-vendor-model Specification

## Purpose
AI 供应商与模型两层注册表：vendor 承载协议/认证/端点/进程拉起配置，model 承载模型身份/类别/思考默认档/启用状态与清单刷新，取代原 ai_providers 单层实体。

## Requirements

### Requirement: Vendor 与 Model 两层实体

系统 SHALL 以两层实体管理 AI 接入：`ai_vendors`（供应商）承载 provider_type（openai_compatible / ollama）、base_url、api_key、timeout、思考方言（thinking_dialect）、结构化输出档位（structured_output）与本地启动命令（start_command）；`ai_models`（模型）挂属于唯一 vendor，承载模型名、model_kind（llm / embedding）、默认思考档（thinking_level，可空=用全局默认）、启用状态（enabled）与清单时间戳（last_seen_at）。系统 SHALL NOT 再以 `ai_providers` 单层实体承接新写入（存量迁移后该表停写废弃）。

#### Scenario: vendor 承载协议与端点

- **WHEN** 用户创建一个 llama.cpp 供应商（provider_type=openai_compatible、base_url=http://10.11.12.111:8080/v1）
- **THEN** 系统 SHALL 保存为一条 ai_vendors 记录，协议/端点/超时/方言/结构化输出档位均落在 vendor 上

#### Scenario: model 挂属 vendor 并声明类别

- **WHEN** 用户在该 vendor 下启用模型 qwythos（model_kind=llm、默认思考档=medium）
- **THEN** 系统 SHALL 保存为一条 ai_models 记录，携带 vendor 外键、类别与默认档

### Requirement: Vendor API Key 可空与显式清除

`openai_compatible` 类型的 vendor SHALL 允许空 API Key 配置并保存（支持 llama.cpp / vLLM 等无认证本地服务），SHALL NOT 强制要求非空；`ollama` 类型本就无需 key。client 层 SHALL 在 API Key 为空时省略 `Authorization` 请求头。系统 SHALL 以 `clear_api_key` 布尔字段支持显式清除已存 key：`clear_api_key=true` 时置空；缺省或为假且请求 `api_key` 为空时沿用已存值。

#### Scenario: 无 key vendor 创建成功

- **WHEN** 用户创建 provider_type=openai_compatible、api_key 为空的 vendor
- **THEN** 系统 SHALL 成功保存，SHALL NOT 返回「api_key is required」错误

#### Scenario: 无 key vendor 调用不带认证头

- **WHEN** 路由对某 api_key 为空的 vendor 发起 chat 请求
- **THEN** 发往该 vendor BaseURL 的 HTTP 请求 SHALL NOT 包含 `Authorization` 头

#### Scenario: 清除已存 key

- **WHEN** 更新已存 vendor，携带 clear_api_key=true
- **THEN** 系统 SHALL 将该 vendor 的 APIKey 置空；未携带清除标记且 api_key 为空时 SHALL 沿用原值

### Requirement: Vendor 本地启动命令（start_command）

vendor MAY 声明可选的 `start_command`（文本，可空）：有值 SHALL 表达「该 vendor 是需被托管的本地进程」（如 llama-server 启动行）；为空 SHALL 表达「外部已托管服务，不尝试拉起」。vendor 列表 API SHALL 返回 start_command 是否已配置（原文或 configured 布尔）；创建/更新 SHALL 接受并持久化该字段。拉起/探测/冷却语义由 ai-model-health 能力约束。

#### Scenario: 配置本地启动命令

- **WHEN** 用户为 llama.cpp vendor 填写 start_command=`llama-server -m qwythos.gguf --port 8080`
- **THEN** 系统 SHALL 保存该命令，该 vendor 被视为可托管本地进程

#### Scenario: 云端供应商留空

- **WHEN** 用户创建 DeepSeek 云端 vendor，不填 start_command
- **THEN** 系统 SHALL 保存空值，该 vendor 不被视为本地进程

### Requirement: 模型清单接口刷新与 stale 标记

系统 SHALL 提供按 vendor 触发的模型清单刷新：调用该 vendor 的 `GET {base_url}/models`，将返回的模型清单与库内该 vendor 的模型对账——新出现的模型 SHALL 新增入库（标记 last_seen_at，默认未启用）；已存在且再次可见的 SHALL 更新 last_seen_at；库内存在但清单未返回的 SHALL 标记 stale，SHALL NOT 静默删除。刷新失败（网络/超时/非 2xx）SHALL 保留旧清单不变并返回错误。

#### Scenario: 刷新发现新模型

- **WHEN** 用户对 DeepSeek vendor 点击刷新，上游 /models 返回了库内没有的 deepseek-chat
- **THEN** 系统 SHALL 新增该模型（默认未启用），界面清单出现带「新」标记的条目

#### Scenario: 上游消失的模型标 stale 不删除

- **WHEN** 刷新后上游清单不再包含已启用的 deepseek-reasoner
- **THEN** 系统 SHALL 将其标记 stale，SHALL NOT 删除该记录及其路由绑定；stale 模型 SHALL NOT 出现在绑定候选中

#### Scenario: 刷新失败保留旧清单

- **WHEN** 刷新请求超时或返回非 2xx
- **THEN** 系统 SHALL 返回明确错误，库内该 vendor 的模型清单（含 stale 标记）SHALL 保持刷新前状态

### Requirement: 模型配置约束

每个 model SHALL 声明 model_kind ∈ {llm, embedding}，与所属 vendor 的 provider_type 正交。仅本地服务类 vendor MAY 配置 embedding 模型（云端 vendor 的模型 SHALL 为 llm）。llm 模型 MAY 配置默认思考档（七档值之一）；embedding 模型 SHALL NOT 携带思考档。vendor 创建时按预设清单拉入的模型 SHALL 默认未启用，用户显式勾选后生效。

#### Scenario: 云端 vendor 不能配 embedding 模型

- **WHEN** 用户试图为云端 DeepSeek vendor 添加 model_kind=embedding 的模型
- **THEN** 系统 SHALL 拒绝并返回明确错误

#### Scenario: 新拉取模型默认未启用

- **WHEN** 新增 vendor 保存后自动拉取模型清单成功
- **THEN** 拉入的模型 SHALL 全部处于未启用状态，直至用户勾选启用

### Requirement: Vendor 删除级联与界面契约

系统 SHALL 允许删除被能力路由绑定的 vendor：删除 SHALL 在同一事务内解除其全部模型的路由绑定（ai_route_model 关联）、删除其全部模型、再删除 vendor 本身，SHALL NOT 因仍被路由引用而拒绝；删除响应 SHALL 告知解除的绑定数与删除的模型数。管理界面 SHALL NOT 因引用状态禁用删除入口，确认弹窗 SHALL 列明级联影响（N 模型 / M 绑定）。

#### Scenario: 删除被路由引用的 vendor

- **WHEN** 用户删除一个模型被 7 条能力路由绑定的 vendor
- **THEN** 系统 SHALL 事务内解除全部绑定、删除其模型与 vendor 本身，响应告知「删除 N 模型、解除 M 绑定」

#### Scenario: 删除确认弹窗列明级联

- **WHEN** 用户点击某 vendor 的删除按钮
- **THEN** 系统 SHALL 弹出统一确认弹窗，正文列明将一并删除的模型数与解除的绑定数，确认后才执行

### Requirement: 存量配置拆解迁移

系统 SHALL 以版本化迁移将存量 `ai_providers` 拆解为 vendor+model 两层：每行 provider 生成一条 vendor（携带协议/端点/key/超时/启动命令）与其单条 model（名称=provider.model，model_kind 与启用状态沿用）；`ai_route_providers` 绑定 SHALL 改挂对应 model_id。历史死字段（`ai_providers.metadata`、`ai_routes.strategy`、`ai_routes.priority`）SHALL NOT 迁移。存量 `enable_thinking` 布尔 SHALL 按 true→high / false→off 写入该模型的默认思考档。迁移 SHALL 幂等（重复执行不产生重复 vendor/model）。

#### Scenario: 三行存量拆解为两层

- **WHEN** 迁移执行时 ai_providers 存在 qwen（:8080）、qwen3-embedding（:8081）、deepseek-flash（云端）三行
- **THEN** 迁移后 SHALL 存在 3 条 vendor 与 3 条 model，原 10 条 ai_route_providers 绑定全部改挂到对应 model_id 且顺序保持

#### Scenario: 死字段不迁移

- **WHEN** 迁移完成
- **THEN** 新层表 SHALL NOT 存在 metadata / strategy / priority 对应字段或数据

#### Scenario: enable_thinking 布尔映射默认档

- **WHEN** 迁移时某 provider enable_thinking=true
- **THEN** 其拆出的模型默认思考档 SHALL 为 high；false 的 SHALL 为 off

### Requirement: 模型规格与能力字段读写

系统 SHALL 在 `ai_models` 上提供 `display_name`、`context_window`、`max_output_tokens`、`supports_vision`（布尔，默认 false）与元数据来源 `metadata_source`（`manual` / `models_dev`，默认 `manual`），并通过模型接口读写；这些字段本轮只落库与展示，SHALL NOT 影响模型启用条件、绑定候选或 AI 调用请求参数。

#### Scenario: 读取模型包含新字段

- **WHEN** 客户端请求 `GET /api/ai/models`
- **THEN** 每个模型对象 SHALL 携带 `display_name`、`context_window`、`max_output_tokens`、`supports_vision` 与 `metadata_source`，未设置的规格字段为 null 或 false，`metadata_source` 默认为 `manual`

#### Scenario: 更新模型规格字段成功

- **WHEN** 客户端调用 `PUT /api/ai/models/:id`，携带 `display_name="主模型"`、`context_window=32768`、`max_output_tokens=8192`、`supports_vision=true`、`metadata_source="models_dev"`
- **THEN** 系统 SHALL 保存这些值，再次读取该模型时字段值与写入一致；不传 `metadata_source` 或传空串时保持当前值

#### Scenario: 非法 metadata_source 被拒绝

- **WHEN** 客户端调用 `PUT /api/ai/models/:id`，携带 `metadata_source="foo"`
- **THEN** 系统 SHALL 返回 400 且不修改该模型来源

#### Scenario: 清除可空字段

- **WHEN** 客户端调用 `PUT /api/ai/models/:id`，携带 `display_name=""`、`context_window=0`、`max_output_tokens=0`
- **THEN** 系统 SHALL 将对应字段归一为 null（清除），不报错

### Requirement: 模型规格校验

模型保存 SHALL 校验规格字段合法性，非法值 SHALL 返回 400 且保持原值不变：`context_window` 与 `max_output_tokens` 不得为负数；两者同时为正数时 `max_output_tokens` 不得大于 `context_window`；`display_name` 去空白后不得超过 200 字符。

#### Scenario: 最大输出大于上下文被拒绝

- **WHEN** 客户端调用 `PUT /api/ai/models/:id`，携带 `context_window=4096`、`max_output_tokens=8192`
- **THEN** 系统 SHALL 返回 400 与明确错误（最大输出不能大于上下文窗口），且该模型的原值保持不变

#### Scenario: 负规格值被拒绝

- **WHEN** 客户端调用 `PUT /api/ai/models/:id`，携带 `context_window=-1` 或 `max_output_tokens=-1`
- **THEN** 系统 SHALL 返回 400 与明确错误，且不写入该值

#### Scenario: 显示名称超长被拒绝

- **WHEN** 客户端调用 `PUT /api/ai/models/:id`，携带去空白后超过 200 字符的 `display_name`
- **THEN** 系统 SHALL 返回 400 与明确错误，且不写入该值

### Requirement: 刷新模型清单保留用户手填字段

模型清单刷新（`POST /api/ai/vendors/:id/models/refresh`）SHALL 保留已存在模型上的用户编辑字段：`display_name`、`context_window`、`max_output_tokens`、`supports_vision`、`metadata_source`、`enabled`、`thinking_level`、`supports_xhigh_max`；刷新只更新 `last_seen_at` 与 `status`（stale 复活为 ok）。新拉入的模型 SHALL 默认未启用，且未设置字段为空 / false、`metadata_source=manual`。

#### Scenario: 刷新不重置手填规格

- **WHEN** 某模型已填 `context_window=32768`、`display_name="主模型"`，用户对其供应商执行刷新模型列表且该模型仍在上游清单中
- **THEN** 刷新后该模型的 `context_window`、`display_name` 及启用 / 思考配置 SHALL 保持不变

#### Scenario: 新拉入模型默认空白

- **WHEN** 刷新时上游清单出现库内没有的新模型
- **THEN** 新模型 SHALL 以 `enabled=false`、`display_name=null`、`context_window=null`、`max_output_tokens=null`、`supports_vision=false`、`metadata_source=manual` 创建

### Requirement: models.dev 元数据查询与填入

系统 SHALL 提供 `GET /api/ai/model-catalog/lookup?model=<模型名>&vendor=<供应商名>`，由后端代理并缓存 models.dev 目录，按模型名（去空白、不区分大小写）精确匹配返回规格元数据；缺 `model` 参数返回 400。命中返回 HTTP 200 `{found:true, data:{source:"models.dev", provider_id, provider_name, model_id, model_name, context_window, max_output_tokens, supports_vision}}`；未命中返回 HTTP 200 `{found:false, reason:"not_found", message}`；上游不可达且无缓存返回 HTTP 200 `{found:false, reason:"upstream_unavailable", message}`。查询 SHALL NOT 修改模型字段或落库。

#### Scenario: 按模型名命中 models.dev

- **WHEN** 客户端查询 `model=MiniMax-M4` 且 models.dev 目录中存在该模型
- **THEN** 系统 SHALL 返回 `found=true` 及 `source="models.dev"`、`context_window`（catalog `limit.context`）、`max_output_tokens`（`limit.output`）、`supports_vision`（输入模态含 `image` 或 `attachment=true`，缺失值为 null）与匹配的供应商/模型名；多供应商命中时优先供应商 id/名称与 `vendor` 参数匹配者

#### Scenario: 模型名未命中

- **WHEN** 查询的模型名在 models.dev 目录中不存在
- **THEN** 系统 SHALL 返回 HTTP 200 与 `found=false, reason="not_found"` 及说明文案，不报 5xx

#### Scenario: models.dev 不可达时降级

- **WHEN** 上游目录请求失败、超时且无可用缓存
- **THEN** 系统 SHALL 返回 HTTP 200 与 `found=false, reason="upstream_unavailable"` 及说明文案，不阻断模型页其它功能

### Requirement: 模型级测试接口

系统 SHALL 提供 `POST /api/ai/models/:id/test` 对单个模型执行最小真实连通性测试：`model_kind=llm` 发送一次最小 chat 请求（`max_tokens=1`），`model_kind=embedding` 发送一次单文本 embedding 请求。响应 SHALL 为 `{success, message, data:{latency_ms, model_kind}}`；上游失败 SHALL 返回 HTTP 200 + `success=false` 与错误信息（与供应商连接测试同语义）；模型或所属供应商不存在 SHALL 返回 404。测试请求超时 SHALL 取 30 秒与供应商 `timeout_seconds` 的较小值。测试 SHALL NOT 写入 `ai_call_logs`、SHALL NOT 修改模型字段或路由绑定。

#### Scenario: llm 模型测试成功

- **WHEN** 用户对可连通供应商下的 llm 模型调用测试接口
- **THEN** 接口 SHALL 返回 `success=true` 与 `latency_ms`（毫秒）及 `model_kind="llm"`

#### Scenario: embedding 模型测试成功

- **WHEN** 用户对可连通供应商下的 embedding 模型调用测试接口
- **THEN** 接口 SHALL 返回 `success=true` 与 `latency_ms` 及 `model_kind="embedding"`

#### Scenario: 上游不可达时返回业务失败

- **WHEN** 上游模型服务不可达或返回错误
- **THEN** 接口 SHALL 返回 HTTP 200 与 `success=false` 及明确错误信息，不返回 5xx

#### Scenario: 上游挂起时测试在短超时内返回

- **WHEN** 上游模型服务挂起不响应
- **THEN** 测试接口 SHALL 在 30 秒（或供应商更小的 timeout 值）内返回 `success=false` 的超时错误，而不是等待供应商默认 600 秒

#### Scenario: 模型不存在返回 404

- **WHEN** 客户端请求不存在的模型 id 的测试接口
- **THEN** 系统 SHALL 返回 404 与错误信息

### Requirement: 模型详情表单字段契约

模型详情界面 SHALL 展示以下模型级字段：模型 ID（只读）、显示名称、启用、模型类型（llm / embedding）、图片输入、默认思考档（仅 llm）、支持 xhigh / max、上下文窗口（tokens）、最大输出 tokens、数据来源（只读，`models.dev` / 手工填写）与供应商超时（只读，来自所属供应商 `timeout_seconds`，缺省按 600 秒展示）及「测试」「保存」「填入模型信息」入口；SHALL NOT 展示价格字段（输入 / 输出 / 缓存读 / 缓存写）。所有可编辑字段（含启用开关与来源） SHALL 由同一个「保存」动作提交整表单；保存成功 SHALL 刷新模型列表，保存失败 SHALL 保留草稿并显示可重试错误。

#### Scenario: 模型详情展示必备字段

- **WHEN** 用户选中一个 llm 模型
- **THEN** 右侧详情 SHALL 展示模型 ID、显示名称、启用、模型类型、图片输入、默认思考档、支持 xhigh / max、上下文窗口、最大输出 tokens、数据来源、供应商超时及测试 / 保存 / 填入模型信息入口；SHALL NOT 出现价格字段

#### Scenario: embedding 模型不显示思考字段

- **WHEN** 用户选中一个 `model_kind=embedding` 的模型
- **THEN** 详情 SHALL NOT 渲染默认思考档与 xhigh / max 字段

#### Scenario: 保存失败保留草稿

- **WHEN** 用户修改模型字段后点保存且请求失败
- **THEN** 界面 SHALL 显示错误状态并保留已填草稿，用户可重试

#### Scenario: 模型测试结果内联展示

- **WHEN** 用户在模型详情点击「测试」
- **THEN** 按钮进入加载态，完成后在按钮旁内联展示成功（含耗时）或失败原因，SHALL NOT 弹窗或以仅 toast 呈现

### Requirement: 模型元数据填入与来源展示

模型规格区 SHALL 提供「填入模型信息」按钮：点击后调用 models.dev 查询接口，命中则把 `context_window` / `max_output_tokens` / `supports_vision` 写入表单草稿（不自动保存）并把 `metadata_source` 置为 `models_dev`，按钮旁内联展示结果（已从 models.dev 填入 / 未找到匹配 / models.dev 暂时不可用）；用户手工修改上下文窗口 / 最大输出 tokens / 图片输入任一字段时 SHALL 将 `metadata_source` 重置为 `manual`。

#### Scenario: 从 models.dev 填入模型信息

- **WHEN** 用户点击「填入模型信息」且 models.dev 查询命中
- **THEN** 表单的上下文窗口、最大输出 tokens、图片输入 SHALL 被填入返回数值（null 不覆盖），来源变为 `models.dev`，按钮旁内联提示已填入；不自动保存，保存前显示「未保存」

#### Scenario: 手工修改元数据字段重置来源

- **WHEN** 用户先由 models.dev 填入，随后手工修改上下文窗口、最大输出 tokens 或图片输入任一字段
- **THEN** 数据来源 SHALL 重置为 `manual`（手工填写），保存后仍保持

#### Scenario: 填入未匹配或上游不可用

- **WHEN** 用户点击「填入模型信息」但未匹配到模型或 models.dev 不可达
- **THEN** 按钮旁内联展示对应原因（未找到匹配 / 暂时不可用），表单字段与来源保持不变

### Requirement: 供应商新增/编辑弹窗契约

供应商新增与编辑 SHALL 复用 `AppDialog`（尺寸档 `lg`）两段式弹窗，每次打开时预设搜索框 SHALL 清空：第 1 段可搜索分组预设卡片网格（含自定义 OpenAI 兼容，无匹配提示）；第 2 段接入配置（名称 *、Base URL *、仅自定义显示类型、API Key 保留/清除、启动命令可选、高级折叠含超时（秒）默认 600 且需 ≥ 1、思考方言、结构化输出）；底部提供测试连接内联结果、保存状态、取消/关闭与主按钮（新增「保存并拉取模型」/ 编辑「保存」）。超时编辑仅在此弹窗内（供应商级）。

#### Scenario: 新增供应商选择预设并保存

- **WHEN** 用户打开新增供应商弹窗（搜索框为空），搜索并选择一个预设（或自定义），填写名称与 Base URL，展开高级确认超时默认 600 后点保存
- **THEN** 弹窗 SHALL 提交供应商（新弹窗主按钮为「保存并拉取模型」）；保存成功显示保存备注且主按钮变「关闭」；空白名称 / Base URL 或超时 < 1 时内联报错不提交

#### Scenario: 编辑供应商预填与密钥处理

- **WHEN** 用户从供应商菜单点编辑
- **THEN** 弹窗 SHALL 预填供应商名称、Base URL、超时与方言等，直接展示第 2 段；已有密钥仅显示「已配置」提示与清除开关（不展示明文），留空保持不变、打开清除才清除

#### Scenario: 测试连接与保存中锁定

- **WHEN** 用户在弹窗内点「测试连接」或保存请求进行中
- **THEN** 测试结果 SHALL 内联在底部按钮旁且不关闭弹窗；保存中 SHALL 禁用表单与关闭（取消/关闭/遮罩/Esc）；保存失败 SHALL 保留输入并显示可重试错误
