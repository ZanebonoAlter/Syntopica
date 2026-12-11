# stage-agent-routing

<!-- domain: harness -->

## MODIFIED Requirements

### Requirement: 旧档保留为无阶段兜底

系统 SHALL 保留 `explore` / `plan` / `general-purpose` / `code-review` / `ui-review` / `ui-design` 六个既有档，并在文档中说明其适用场景为「change 流程外或无 stage.md 的任务」。

#### Scenario: 旧档仍可派发

- **WHEN** 以 `subagent_type: code-review` 或 `subagent_type: ui-review` 派发
- **THEN** 派发成功，行为与拆分前 `change-review` 的对应判据一致

#### Scenario: ui-design 门禁不受影响

- **WHEN** `ui-design-gate` 判定当前档是否为 `ui-design`
- **THEN** 判定逻辑不变（档名未改）
