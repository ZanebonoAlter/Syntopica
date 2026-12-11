## ADDED Requirements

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
