## ADDED Requirements

### Requirement: 归档自查汇总目标对账

归档就绪自查 SHALL 新增「目标对账」检查项，与 spec-gate 一样调用经 `harness-hook-resolution` 解析的同一 `intent-check.sh`，用 `--phase propose` 复查建档、用 `--phase archive` 查对账，不自写规则。自查 SHALL 保留两个阶段的原因和补法：全部通过则显示绿；仅有 `intent-legacy` 提醒则显式显示提醒、不计失败；拦截、脚本缺失或无法判定时列为红项，仍继续汇总其他适用检查。此项只读，不执行测试，不追加裁决事件，不改变其他自查项。

#### Scenario: 一次看到意图与其他归档缺口

- **WHEN** 新 change 的归档对账有一条「没到」但未写理由，且另一个归档自查项也失败
- **THEN** 自查继续汇总，输出「目标对账」红项和 `intent-unmet` 补法，以及另一项失败原因，最终退出 1

#### Scenario: 旧 change 提醒与无法判定分开显示

- **WHEN** 一次自查只有 `intent-legacy` 提醒，另一次自查的适用意图检查脚本不可用或返回 2
- **THEN** 前者显示提醒且其余项全绿时退出 0；后者显式列红并继续检查其他项，不把无法判定当通过
