<!-- domain: ai-summary -->

# embedding-dimension-visibility Specification

## Purpose

让用户在界面上看到当前实际生效的向量维度与来源模型，并在更换向量模型时知道需要全量重算，避免维度不一致导致新内容静默写不进向量、向量索引失效而用户毫不知情。

## Requirements

### Requirement: 当前生效向量维度可查询

系统 SHALL 提供只读查询能力（`GET /api/ai/embedding-dimension`），返回当前实际生效的向量维度与产生该维度的模型。维度 SHALL 从既有向量存量数据聚合得出，SHALL NOT 为此发起真实的向量模型调用。

响应 SHALL 至少包含：维度数值、来源模型名、该维度的存量行数。当向量存量为空（尚未产生任何向量）时，SHALL 返回「无存量」状态而非错误。

#### Scenario: 返回存量维度

- **WHEN** 客户端请求当前生效维度
- **THEN** 系统 SHALL 返回存量向量中占主导的维度数值、来源模型名与存量行数

#### Scenario: 存量为空时返回无存量状态

- **WHEN** 系统中尚无任何向量数据
- **THEN** 系统 SHALL 返回「无存量」状态，SHALL NOT 返回错误码

#### Scenario: 查询不触发模型调用

- **WHEN** 客户端请求当前生效维度
- **THEN** 系统 SHALL 仅读取既有存量数据，SHALL NOT 发起向量模型调用

### Requirement: 维度在 AI 模型页只读展示

配置区「AI 模型」section SHALL 展示当前生效向量维度与来源模型，并 SHALL 标明维度由向量模型的实际输出决定、此处只读不可配置。

维度展示 SHALL NOT 提供任何输入控件（下拉、输入框、滑块），系统 SHALL NOT 因界面展示而新增任何指定向量维度的配置键。

#### Scenario: 维度可见

- **WHEN** 用户打开配置区「AI 模型」section
- **THEN** 页面 SHALL 显示当前生效维度数值、来源模型，以及「只读、不可配置」的说明

#### Scenario: 存量为空时显示空态

- **WHEN** 系统尚无向量存量
- **THEN** 页面 SHALL 显示「尚未产生向量」空态说明，SHALL NOT 显示为错误

#### Scenario: 查询失败不阻塞页面

- **WHEN** 维度查询失败
- **THEN** 维度区域 SHALL 显示不可用说明与重试入口，页面其余部分 SHALL 正常可用

#### Scenario: 无维度配置入口

- **WHEN** 用户查看 AI 模型页的维度区域
- **THEN** SHALL NOT 出现任何可编辑维度值的控件

### Requirement: 换绑向量模型时提示重算

用户更换 `embedding` 能力绑定的模型时，界面 SHALL 明确提示：维度可能变化、已有向量需要全量重算、向量索引需要重建。提示 SHALL 说明新模型的输出维度在首次调用前无法预知，SHALL NOT 声称具体的目标维度数值。

维度变化后的后果 SHALL 被如实告知：新向量写入会因维度不一致被拒绝、向量索引需按新维度重建，否则语义检索会退化为精确扫描。

#### Scenario: 换绑时出现重算提示

- **WHEN** 用户更换 `embedding` 能力绑定的模型
- **THEN** 界面 SHALL 提示维度可能变化、需全量重算、索引需重建

#### Scenario: 提示不声称具体维度

- **WHEN** 界面呈现换绑提示
- **THEN** 提示 SHALL 说明新模型维度在首次调用前无法预知，SHALL NOT 给出具体的目标维度数值

#### Scenario: 提示说明不一致的后果

- **WHEN** 用户阅读换绑提示
- **THEN** 提示 SHALL 说明维度不一致时新向量写入会被拒绝、索引需重建否则检索退化为精确扫描
