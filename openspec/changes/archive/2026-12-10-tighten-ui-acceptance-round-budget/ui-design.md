<!-- ui-impact: none -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## N/A Reason

本 change 不改用户可见界面：它约束的是**实机验收的执行方式**（单轮步数/时长预算、证据批量采集、增量复验最小集）与归档门禁脚本的轮次账对账。proposal 头部声明 `ui-impact: none` 的依据即此——没有新页面/面板/交互模式，改动只落在 `docs/reference/` 规范、`.pi/agents/*.md` 派发模板与 `scripts/harness/ui-verification-trace.sh`。验收证据的目录与判定词表不变，仍由既有 `ui-verification-trace-gate` 契约约束（本 change 只在其上增加轮次账格式）。
