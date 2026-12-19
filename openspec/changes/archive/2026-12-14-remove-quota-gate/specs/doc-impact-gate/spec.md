# doc-impact-gate

<!-- domain: harness -->

## REMOVED Requirements

### Requirement: quota-gate fail-open 落盘可观测

**Reason**: quota-gate 能力整体退役（见 remove-quota-gate proposal），该 requirement 的观测对象不存在了。fail-open 结果仍由 gateway/quality-gate 等的既有记账路径覆盖，本条不属于它们。

**Migration**: 无。历史会话里已落盘的 `quota-gate-warning` custom_message 保留可查。
