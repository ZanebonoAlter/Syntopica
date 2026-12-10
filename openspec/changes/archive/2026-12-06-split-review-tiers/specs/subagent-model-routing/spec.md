# subagent-model-routing

<!-- domain: harness -->

## MODIFIED Requirements

### Requirement: 主力档跟随 provider，判断密集档固定

`general-purpose`（执行）/ `explore` / `plan` SHALL 按 provider 分层跟随主会话。

`code-review` / `ui-review` / `ui-design` SHALL 固定在强模型档（不随 provider 变），理由是「审得动」优先于「审得便宜」。

#### Scenario: review 不跟着换

- **WHEN** 主会话切到 `minimax-cn`
- **THEN** `code-review` / `ui-review` / `ui-design` 仍 SHALL 使用各自 frontmatter 里钉死的强模型

#### Scenario: 执行档跟随

- **WHEN** 主会话切到 `zai-coding-cn`
- **THEN** `general-purpose` SHALL 使用 `agentOverridesByProvider.zai-coding-cn` 的模型
