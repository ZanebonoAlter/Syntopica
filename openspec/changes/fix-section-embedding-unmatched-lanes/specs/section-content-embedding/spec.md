## ADDED Requirements

### Requirement: Section embedding 瞬时失败有界重试

日报生成阶段的 section 向量批量调用失败时，系统 SHALL 就地按固定节奏重试，而不是首次失败即放弃。只有「可能自愈」的失败才重试：provider 标记为可重试的错误（网络断连、超时、限流一类），或返回向量数少于输入数（含空结果）；多绑定时任一绑定可重试即重试。路由未配置、provider 类型不支持这类不可重试错误 SHALL NOT 重试。重试 SHALL 为最多 3 次尝试（首次 + 2 次重试），两次重试前分别等待 2 秒、6 秒；等待期间上下文被取消 SHALL 立即停止并返回取消原因，SHALL NOT 继续调用向量服务。

#### Scenario: 首次失败重试后成功

- **GIVEN** 向量服务在日报生成到 section 向量步骤时首次返回可重试错误（连接被对端关闭）
- **WHEN** 系统执行该步骤
- **THEN** 系统等待后重试一次即成功，共 2 次尝试、1 次等待
- **AND** 各 section 按既有规则写入向量，泳道归属照常进行（不出现 unmatched）

#### Scenario: 不可重试错误不重试

- **GIVEN** 向量调用返回的不是可重试错误（如路由未配置任何绑定）
- **WHEN** 系统执行 section 向量步骤
- **THEN** 只有 1 次尝试、0 次等待，按既有降级继续生成日报

#### Scenario: 向量数不足视同失败

- **GIVEN** 向量服务返回成功但向量数少于输入数（含 0 个）
- **WHEN** 系统执行 section 向量步骤
- **THEN** 该次结果不被采用，按可重试失败处理；重试耗尽后同样保持降级并留痕

#### Scenario: 等待中上下文取消

- **GIVEN** 首次调用失败且任务在等待重试期间被取消
- **WHEN** 等待结束条件满足
- **THEN** 系统立即返回取消原因，不再发起后续调用
- **AND** 该取消只记 warn 级日志，不按「向量服务失败」记 error

### Requirement: Section embedding 重试耗尽的降级与留痕

重试成功 SHALL 与首次成功完全等价：各 section 按既有规则写回向量与模型名，后续泳道归属照常进行。重试耗尽 SHALL 保持既有降级：相关 section 无向量、归属 unmatched、日报照常生成；并 SHALL 以 error 级日志记录版块 id、尝试次数、受影响 section 数。重试 SHALL NOT 改变 section embedding 的文本组装、生成时机与「整份日报一次批量」的调用形状。

#### Scenario: 重试耗尽保持降级并留痕

- **GIVEN** 向量服务连续 3 次返回可重试错误
- **WHEN** 系统执行 section 向量步骤
- **THEN** 共 3 次尝试、2 次等待后该步骤以失败结束
- **AND** 相关 section 无向量、归属 unmatched，日报仍正常生成
- **AND** 日志中出现 error 级记录，含版块 id、尝试次数与受影响 section 数
