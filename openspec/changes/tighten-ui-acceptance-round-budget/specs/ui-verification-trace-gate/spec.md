## ADDED Requirements

### Requirement: 轮次账对账（预算与增量复验的可查痕迹）

`scripts/harness/ui-verification-trace.sh` 在既有实物对账（目录、合法判定条目、点名截图、未覆盖原因）之外 MUST 对账 `report.md` 的轮次账：解析 `### R-<N>` 块并要求 `mode ∈ {full, delta}`、`budget ∈ {ok, hit}`、`items` 非空、`shots` 点名的文件在 `ui-verification/` 真实存在；`mode: delta` 块 MUST 有合法 `parent: R-<M>`（M < N 且该轮存在）与 `derived-from:` 行；`mode: full` 块 MUST 有 `reason:` 与 `convergence:` 行。任一不符 MUST 退出码 1 并输出中文修复指引（指明缺哪一行、按轮次账格式补齐）。**零 `### R-` 块的 report MUST fail-open**（存量兼容，不阻断归档）；一旦存在任一 R 块，全部 R 块按上述判定。

#### Scenario: delta 轮缺 parent 阻断

- **WHEN** report.md 有 `### R-3` 且 `mode: delta`，但无 `parent: R-<M>` 或其指向不存在的轮次
- **THEN** 脚本退出码 1，指出该轮缺合法 parent 引用

#### Scenario: full 轮缺理由或收敛依据阻断

- **WHEN** `mode: full` 的轮次块缺 `reason:` 或 `convergence:` 行
- **THEN** 脚本退出码 1，指出缺哪一行并给出格式示例

#### Scenario: 轮次点名截图缺失阻断

- **WHEN** 某 R 块 `shots:` 列出 `r7-a3-1440.png`，但 `ui-verification/` 内无此文件
- **THEN** 脚本退出码 1，列出缺失文件清单

#### Scenario: 存量零轮次账不阻断

- **WHEN** report.md 只有既有 `### A-<N>` 判定条目、零 `### R-` 块，且条目与截图对账通过
- **THEN** 脚本退出码 0（轮次账 fail-open，不因新机制卡死存量 change）

#### Scenario: 合法轮次账与既有判定同时通过

- **WHEN** report.md 含合法 A 条目与合法 R 轮次账（delta 有 parent/derived-from、full 有 reason/convergence、点名截图在盘、无 `fail`）
- **THEN** 脚本退出码 0，输出条目计数、轮次计数与截图对账结果
