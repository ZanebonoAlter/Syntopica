<!-- domain: harness, ui -->

# ui-verification-trace-gate Specification

## Purpose
UI 验收证据实物对账门禁：major/minor UI change 归档时，验收证据（`ui-verification/` 目录、`report.md` 建账、截图实物、minor 指名道姓映射）由独立脚本只读对账，取代 spec-gate 内的关键词字样匹配，堵住「tasks 写一句含 opencli/1440 字样即过」的空转通道。同构 review-trace-gate 的脚本—契约—豁免三段式。

## Requirements

### Requirement: UI 验收痕迹对账脚本

`scripts/harness/ui-verification-trace.sh <change-dir>` MUST 只读对账（不执行测试/构建、不修改仓库文件），按 change 的 `ui-impact` 声明分档判定，退出码 0（通过）/ 1（有失败，中文输出修复路径指引）。判定优先级：none 一致性 → minor 指名映射 → major 实物对账。旧 schema（spec-driven）change MUST 零检查不硬阻断。

#### Scenario: major 档实物齐全通过

- **WHEN** major change 的 `ui-verification/` 目录存在，`report.md` 含 ≥1 条合法判定条目，条目点名引用的截图文件均真实存在，且所有「未覆盖」条目显式写明原因
- **THEN** 脚本退出码 0 并输出条目计数与截图对账结果

#### Scenario: major 档零痕迹阻断

- **WHEN** major change 无 `ui-verification/` 目录或无 `report.md`
- **THEN** 脚本退出码 1 并输出两条修复路径（补做验收建账 / 显式降档理由）

#### Scenario: major 档空壳建账阻断

- **WHEN** `report.md` 存在但全文件零条合法判定条目（空壳文件）
- **THEN** 脚本退出码 1 并指出建账格式契约

#### Scenario: major 档点名截图缺失阻断

- **WHEN** 判定条目点名引用 `ke-xxx.png` 等截图文件，但目录内无此文件
- **THEN** 脚本退出码 1 并列出缺失文件清单

#### Scenario: 未覆盖场景无原因阻断

- **WHEN** 判定条目为「未覆盖」但其依据行未写明原因（如数据条件不满足）
- **THEN** 该条目不计入合法条目，若全文件无其他合法条目则对账失败

#### Scenario: minor 档指名道姓通过

- **WHEN** minor change 的 ui-design.md 验收节映射到组件测试且写出测试文件路径、该文件真实存在；或映射到 agent-browser/人工验证且 `ui-verification/report.md` 含 ≥1 条合法判定条目
- **THEN** 脚本退出码 0

#### Scenario: minor 档裸关键词阻断

- **WHEN** 验收节仅出现「组件测试/opencli/人工」等关键词字样，未挂任何实物（无测试文件路径或无 report.md 记录）
- **THEN** 脚本退出码 1 并给出指名道姓格式指引

#### Scenario: none 档一致性维持

- **WHEN** none change 的 ui-design.md 含 `## N/A Reason` 节且无影响等级不一致
- **THEN** 脚本退出码 0（不要求 `ui-verification/` 目录）

#### Scenario: 旧 schema change 不硬阻断

- **WHEN** change 绑定旧 `spec-driven` schema
- **THEN** 脚本零检查退出码 0（fail-open 兼容，不因本机制卡死存量）

### Requirement: report.md 建账格式契约

`ui-verification/report.md` 判定条目 MUST 采用一行标题 + 紧随依据行的结构：`### A-<N> <场景标题>【pass|fail|未覆盖】`（编号自 A-1 自增，判定词表封闭三值），下一行依据行说明断言依据；`未覆盖` 条目的依据行 MUST 含原因说明；截图证据以文件名形式出现在条目或截图清单中并参与实物对账。词表外判定/状态 → 该条目不计入合法条目。

#### Scenario: 标准条目解析

- **WHEN** 条目写作 `### A-6 原位详情【pass】` 且下一行为依据说明（含截图文件名）
- **THEN** 计入合法条目，截图文件名进入实物对账清单

#### Scenario: 判定词表外不合法

- **WHEN** 条目写成「搞定」「基本可用」等词表外判定
- **THEN** 该条目不计入合法条目，若全文件无其他合法条目则对账失败

#### Scenario: 格式对齐实战形态

- **WHEN** report.md 采用 add-topic-key-event-markers 4.4 验收报告的条目形态（A-N 场景 + 判定 + 依据 + 截图清单）
- **THEN** 无需改造即通过解析（契约自实战形态归纳，不自创结构）

### Requirement: 判定逻辑单一事实源

归档门禁（spec-gate 检查⑥'）与聚合自查（archive-readiness）的 UI 验收判定结果 MUST 与本脚本输出一致；扩展内不得保留平行的字样匹配判定。脚本缺席或执行失败时按既有 fail-open 语义处理（legacy/异常不硬阻断），且 MUST NOT 改变脚本自身的对账结论。

#### Scenario: 门禁与脚本同源判定

- **WHEN** 同一 change 目录分别由脚本与归档门禁判定
- **THEN** 两者对「UI 验收证据是否齐全」的结论一致（门禁不再因 tasks 含特定字样而放行脚本判失败的 change）

#### Scenario: 扩展内旧字样检查退役

- **WHEN** 实现后 tasks.md 含 `opencli`/`1440`/`1920` 字样但无实物证据
- **THEN** 归档门禁仍按脚本结论阻断（旧的关键词字样匹配逻辑不再单独构成放行条件）

### Requirement: 验收结果 fail 阻断（证据齐备不等于交付合格）

`scripts/harness/ui-verification-trace.sh` 在实物对账（验收目录、合法判定条目、点名截图、未覆盖原因）之外，MUST 判定验收结果：`report.md` 中任一验收锚（A-ID）按文件行序的**最新**合法判定为 `fail` 时，脚本 MUST 退出码 1，并输出当前 fail 锚计数与修复方向（修复问题后重拍，或在同一锚追加终版 pass 复验记录）。判定按 A-ID 归组取最新（标题式 `### A-N …【verdict】` 与表格式 `| A<N> … | **verdict** | 依据 |` 同构，编号经 `canon_anchor` 规范化），MUST NOT 用全局 fail 计数把「历史 fail 标题保留、其后已追加同锚终版 pass 复验」的 report 误判为失败。带原因的 `未覆盖` 条目不单独阻断；旧 schema / 无合法 `ui-impact` 声明 / 脚本 legacy 缺席的 fail-open 与既有退出码 0/1 契约不变。

#### Scenario: 实物齐全但当前判定 fail 阻断

- **WHEN** major 或 minor agent-browser / 人工验证档的 report.md 条目合法、点名截图均在盘、未覆盖均写明原因，但某 A-ID 的最新判定为 `fail`
- **THEN** 脚本退出码 1，输出当前 fail 锚与「修复重拍，或同锚复验转 pass」指引，spec-gate 归档门禁据此阻断（不再「4 fail 照过」）

#### Scenario: 历史 fail 已由同锚终版 pass 复验覆盖不阻断

- **WHEN** report.md 按行序保留某锚的 `fail` 标题，其后在同一 A-ID 追加终版 `pass`（复验）判定与依据、点名新截图
- **THEN** 该锚最新状态为 pass、不计入当前 fail 锚；无其他当前 fail 时脚本退出码 0（全局历史 fail 计数不构成阻断）

#### Scenario: 带原因未覆盖与旧 change fail-open 不回归

- **WHEN** report 为 pass + 带原因未覆盖（无当前 fail），或 change 绑定旧 schema / 无合法 ui-impact 声明
- **THEN** 脚本分别按既有契约退出 0（未覆盖原因要求、旧 change 零检查 fail-open 均不变）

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
