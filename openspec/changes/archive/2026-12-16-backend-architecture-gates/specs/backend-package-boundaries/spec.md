# backend-package-boundaries Delta

## MODIFIED Requirements

### Requirement: 共享模型白名单
`internal/models` SHALL 只保留被 2 个及以上业务域引用的共享模型；单一业务域独占的模型 MUST 位于所属域包内。共享模型白名单由 `internal/models/whitelist_test.go` 守，条目以测试表为准（`sharedModelWhitelist`：模型名 | 消费域 | 理由；`go test ./internal/models/` 双向校验未登记的导出 struct 与幽灵条目），清单外模型落回 models 时 MUST 在同 change 内更新白名单与理由。

#### Scenario: 单域模型不落在 models
- **WHEN** 新增 GORM 模型仅一个业务域使用
- **THEN** 该模型 MUST 定义在所属域包内，`internal/models` 不得新增该模型

#### Scenario: 白名单模型新增需登记
- **WHEN** 一个域内模型出现第二个业务域消费者
- **THEN** 迁回 `internal/models` 时 MUST 同步更新白名单表（模型名 | 消费域 | 理由）
