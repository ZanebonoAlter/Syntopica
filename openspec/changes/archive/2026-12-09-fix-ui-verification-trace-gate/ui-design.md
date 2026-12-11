<!-- ui-impact: none -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## N/A Reason

本 change 只改 harness 工具链的两个 shell 脚本及其自测（`scripts/harness/ui-verification-trace.sh` 的 fail 阻断判定、`scripts/harness/ui-verification-trace.smoke.sh` 的 v1 测试隔离），不新增/修改任何页面、组件、文案、样式或交互；前端 `front/` 与后端产品代码零改动，无 ui-prototype 可交付。依据 proposal 头部 `ui-impact: none` 声明。

## Acceptance

无需 UI 验收；验收方式是脚本自测：`bash scripts/harness/ui-verification-trace.smoke.sh` 默认全绿、`bash -n` 语法通过、`.pi/extensions/tests/run-smoke.sh` 不回归。
