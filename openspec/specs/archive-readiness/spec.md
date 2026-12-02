<!-- domain: harness, dev -->

# archive-readiness Specification

## Purpose
归档就绪自查：提供与 spec-gate 归档门禁同口径的四项聚合只读自查入口，让 agent 在 `openspec archive` 前一次看清全部缺口并补齐，消除「被拦 → 补一格 → 再试」的试探式归档重试（2026-09-19 体检：`m7.block_recur_groups=5`，单 change 83 分钟 7 连试）。

## Requirements

### Requirement: 归档就绪聚合自查脚本

系统 SHALL 提供 `archive-readiness.sh <change>`（缺省入口 `scripts/harness/archive-readiness.sh`，change 为 openspec change 名，kebab-case），执行与 spec-gate 归档门禁完全相同口径的适用检查：doc-impact verify、check-standards、tasks.md 尾三节与 doc-impact 声明标记、review-trace 痕迹对账，并保留其他已启用检查。不运行 Scenario 映射对账。各聚合项的脚本引用 SHALL 按 `harness-hook-resolution` 解析，聚合脚本 SHALL 接受调用方传入的已解析路径；MUST NOT 由聚合脚本拼写死的 `scripts/harness/` 前缀。缺省布局下，原有只传 `<change>` 的调用形式 SHALL 保持可用。各项判定 SHALL 复用与门禁相同的脚本与判定实现（同一事实源），不得另立第二份判定逻辑。

脚本 SHALL 逐项输出绿/红与失败原因摘要，任一必过项红则退出码 1，必过项全绿则退出码 0。适用的必过检查若解析不到脚本或预检发现缺失，SHALL 显式列为红项并指出脚本和失败原因，不将该项标为通过，也不因此停止汇总其他检查。脚本 SHALL 只读判定，不修改仓库文件、不执行测试或编译命令。human-feedback 处置对账提醒层（add-change-lifecycle-retro）保持不阻断语义，展示编号顺延；提醒脚本缺席时显式注明，不标为通过。

#### Scenario: 全绿通过

- **WHEN** 适用检查全部通过
- **THEN** 脚本退出码 0，输出逐项 ✓ 与总通过语

#### Scenario: 多项红一次性汇总

- **WHEN** 各项中存在至少一项红
- **THEN** 脚本退出码 1，一次性列出全部红项（非仅首个）及各自的失败原因摘要

#### Scenario: change 不存在

- **WHEN** 给定的 change 目录不存在
- **THEN** 脚本退出码非 0，输出明确指明 change 目录不存在

#### Scenario: 只读安全

- **WHEN** 脚本对任意 change 执行
- **THEN** 仓库文件零修改，且全程不执行测试或编译命令

#### Scenario: review 痕迹红项聚合

- **WHEN** 各项中仅 review-trace 红（review.md 与 waived 声明皆无）
- **THEN** 脚本退出码 1，该项红项输出透传 review-trace.sh 的失败原因与修复路径指引

#### Scenario: 单个检查脚本缺失时显式列红

- **WHEN** 适用的 `review-trace.sh` 在按配置得到的位置不存在，其余检查均可运行
- **THEN** 聚合结果列出该脚本缺失并将对应项标红，不以 `exit 127` 代替原因；继续检查其余项并汇总，最终退出码 1

#### Scenario: 聚合检查使用传入的覆盖路径

- **WHEN** `doc-impact.sh` 由配置覆盖到消费方仓库，聚合脚本收到该项的已解析路径
- **THEN** 聚合只用传入的路径执行 doc-impact verify，不在聚合脚本所在目录另找一份

### Requirement: 门禁 block 指引联动

spec-gate 归档阻断文案 SHALL 包含归档就绪自查指引：提示先运行由 `harness.commands` 模板渲染的自查命令，确认自查全绿后再归档，勿以 block 消息为增量清单逐项试探重试。缺省脚本布局和模板下，命令为 `bash scripts/harness/archive-readiness.sh <change>`。指引为文案增强，不改变门禁判定逻辑与豁免机制。

#### Scenario: block 文案含自查指引

- **WHEN** 任一归档检查失败导致 openspec archive 被阻断
- **THEN** block reason 文案中包含由有效模板渲染的归档就绪自查指引

### Requirement: 归档自查汇总目标对账

归档就绪自查 SHALL 新增「目标对账」检查项，与 spec-gate 一样调用经 `harness-hook-resolution` 解析的同一 `intent-check.sh`，用 `--phase propose` 复查建档、用 `--phase archive` 查对账，不自写规则。自查 SHALL 保留两个阶段的原因和补法：全部通过则显示绿；仅有 `intent-legacy` 提醒则显式显示提醒、不计失败；拦截、脚本缺失或无法判定时列为红项，仍继续汇总其他适用检查。此项只读，不执行测试，不追加裁决事件，不改变其他自查项。

#### Scenario: 一次看到意图与其他归档缺口

- **WHEN** 新 change 的归档对账有一条「没到」但未写理由，且另一个归档自查项也失败
- **THEN** 自查继续汇总，输出「目标对账」红项和 `intent-unmet` 补法，以及另一项失败原因，最终退出 1

#### Scenario: 旧 change 提醒与无法判定分开显示

- **WHEN** 一次自查只有 `intent-legacy` 提醒，另一次自查的适用意图检查脚本不可用或返回 2
- **THEN** 前者显示提醒且其余项全绿时退出 0；后者显式列红并继续检查其他项，不把无法判定当通过
