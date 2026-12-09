<!-- domain: harness, ui -->

# ui-acceptance-round-budget Specification

## Purpose

实机 UI 验收轮的成本约束：单轮批次结构与停手判据（每批 ≤4 项、60 次工具调用 / 25 分钟先到者）、证据批量采集与读图收敛、增量复验最小集与终版收敛依据，以及 `ui-verification/report.md` 轮次账（`### R-<N>`）的字段语义与零轮次账的存量 fail-open 兼容。

## Requirements

### Requirement: 实机验收轮必须受单轮预算约束

一轮实机验收（一个取证或复验子线程会话）MUST 以「批次结构 + 停手判据」双重约束：派发 brief MUST 把本轮拆成**批次**（每批 ≤4 个验收项 × 该批所需视口，一批一次取证调用），并声明本轮**停手判据 = 60 次工具调用或 25 分钟，先到者为准**。触界 MUST 停手并输出「已完成项 / 剩余项 / 下一批 brief」，SHALL NOT 在同一轮继续堆步骤。轮次账 MUST 声明本轮 `budget: ok|hit`。

#### Scenario: 预算内完成一轮

- **WHEN** 一轮取证在 ≤60 次工具调用且 ≤25 分钟内完成其声明的批次
- **THEN** 轮次账记 `budget: ok`，remaining 项进入下一轮 brief

#### Scenario: 触界停手并留待下一轮

- **WHEN** 一轮达到 60 步或 25 分钟仍有未取证项
- **THEN** MUST 停手输出已完成/剩余/下一批计划，轮次账记 `budget: hit`，且 SHALL NOT 在同一轮继续采集或修复

#### Scenario: 触界不算验收失败

- **WHEN** 一轮因触界停手
- **THEN** MUST NOT 判定 UI 验收失败、MUST NOT 因此阻断归档；未覆盖项由后续轮次补齐

### Requirement: 验收证据必须批量采集且读图收敛

一轮验收的浏览器取证 MUST **每批一次工具调用**批量完成（同一 `agent-browser` 会话内按该批「项 × 视口」循环），MUST NOT 每项单独起一次会话往返；一轮可以包含多批。每项每视口至多 1 张判据图，另每轮 ≥1 张同视口全量抽检；MUST NOT 重复拍同形证据。读图 MAY 只对「判定依赖视觉」的关键判据图逐张判读，其余证据 MUST 只落盘并在轮次账的截图清单里按文件名引用。

#### Scenario: 批量采集落盘

- **WHEN** 一轮需采集 A-1…A-12 × 1440×900 / 1920×1080 两档
- **THEN** 取证按每批一次调用、共 3 批 3 次调用完成并落盘全部判据图，轮次账 `shots` 列出本轮文件名清单

#### Scenario: 同形重复件不入账

- **WHEN** 同一判据项同一视口出现第二张同形截图
- **THEN** 只保留 1 张计入本轮 `shots`，其余不入账（避免证据体积与读图成本翻倍）

### Requirement: 复验必须走增量最小集，终版必须有收敛依据

修复后的复验轮 MUST 声明 `mode: delta`，`items` 只列受影响的 A 项（由修复触及的文件 → 组件 → A-N 映射推导，推导依据写进轮次账），并对每个受影响项重拍；另 MUST 附 ≥1 张同视口全量抽检图。`mode: full`（全量重拍）MUST 写明理由（布局模式 / 信息架构 / 主题基线变更等）。终版全量轮 MUST 声明收敛依据：上一轮 `delta` 无新增 `fail` 项；存在新增 `fail` 时 MUST 先以 `delta` 修到绿再出终版。

#### Scenario: 修一处只复验一处

- **WHEN** 修复只触及单个组件
- **THEN** 复验轮 `mode: delta`、`items` 只含该组件对应的 A 项，附 ≥1 张同视口全量抽检

#### Scenario: 全量重拍需理由

- **WHEN** 复验轮写 `mode: full`
- **THEN** MUST 写明 `reason:`，缺失理由的全量轮不算合法轮次账

#### Scenario: 终版收敛依据

- **WHEN** 出终版全量轮
- **THEN** MUST 声明 `convergence:`（上一轮 delta 无新增 fail）；否则 MUST 先跑 delta 到绿

### Requirement: report.md 轮次账语义

`ui-verification/report.md` MUST 在既有 `### A-<N>` 判定条目之外维护轮次账：每轮一个 `### R-<N>` 块（N 自 1 自增），至少含 `- mode: full|delta`、`- items: A-<x>,A-<y>`（非空）、`- budget: ok|hit`、`- shots: <文件名列表>`；`mode: delta` 的块 MUST 另含 `- parent: R-<M>`（M < N）与 `- derived-from: <触达文件 → A 项>` 一行；`mode: full` 的块 MUST 另含 `- reason:` 与 `- convergence:`。轮次账与原判定条目并存，判定词表不变（`pass|fail|未覆盖`）。

#### Scenario: delta 轮记账

- **WHEN** 修 `DockTile.vue` 后复验
- **THEN** 追加 `### R-7` 块：`mode: delta`、`parent: R-6`、`items: A-3,A-5`、`derived-from: DockTile.vue → A-3,A-5`、`budget: ok`、`shots: r7-a3-1440.png,r7-a5-1440.png,r7-full-1440.png`

#### Scenario: 存量 report 无轮次账不阻断

- **WHEN** 归档的是本机制落地前的 change，report.md 只有 A 条目、零 `### R-` 块
- **THEN** 轮次账判定 MUST fail-open（不阻断归档），既有条目/截图对账照常执行
