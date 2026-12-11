# router-discipline

<!-- domain: harness -->

## MODIFIED Requirements

### Requirement: 主线程工作外包的行为信号提醒

当主线程出现下列可观测行为时，系统 SHALL 在当下上下文里提醒一次（`steer`，不打断回合）：

| 信号 | 阈值 |
| --- | --- |
| 单次 `read` 的目标行数 | > 200 行（未指定 limit 视作读全文） |
| 同一文件连续 `edit` 次数 | ≥ 3 次（仅限非制品路径，见「制品路径不计入」） |

提醒 SHALL 说明该派哪类子线程（探索 → `explore`/`plan`；实现与调试 → `impl-light`/`impl-heavy`）以及主线程与子线程的成本差。

提醒 MUST NOT 阻断工具执行，MUST NOT 改变任何门禁裁决。同一会话内每类信号 SHALL 至多提醒一次。

#### Scenario: 读大文件触发提醒

- **WHEN** 主线程调用 `read` 且目标超过 200 行（含未指定 `limit`）
- **THEN** 系统 SHALL 投递一条提醒，建议派 explore 子线程并把结论 `pin_finding` 落盘

#### Scenario: 连续 edit 触发提醒

- **WHEN** 主线程对同一源码文件连续第 3 次 `edit`
- **THEN** 系统 SHALL 投递一条提醒，指出这是调试循环、该派实现子线程

#### Scenario: 换文件重置计数

- **WHEN** 主线程编辑了另一个文件
- **THEN** 前一文件的连续 edit 计数 SHALL 重置

#### Scenario: 不阻断

- **WHEN** 任一信号触发
- **THEN** 对应的 `read` / `edit` SHALL 正常执行，MUST NOT 因提醒被拒绝

## ADDED Requirements

### Requirement: 制品路径不计入 edit streak

下列路径的连续 `edit` 是主线程的本职工作（写制品、改规范、调配置），不是调试循环，SHALL NOT 计数、SHALL NOT 提醒、SHALL NOT 记账：

- `openspec/changes/**/*.md`，**但 `ui-prototype/` 目录下的除外**
- `docs/**/*.md`
- 仓库根的 `AGENTS.md`
- `.pi/settings.json`、`.pi/model-chains.json`

制品 edit SHALL 对进行中的源码 streak 透明：既不计数，也不重置。

#### Scenario: tasks.md 逐项打勾不触发

- **WHEN** 主线程对 `openspec/changes/<name>/tasks.md` 连续 5 次 `edit`
- **THEN** 系统 SHALL NOT 投递提醒
- **AND** 事实库 SHALL NOT 新增 `router-edit-streak` 记录

#### Scenario: 原型文件仍计数

- **WHEN** 主线程对 `openspec/changes/<name>/ui-prototype/index.html` 连续第 3 次 `edit`
- **THEN** 系统 SHALL 投递提醒

#### Scenario: 原型目录下的 md 仍计数

- **WHEN** 主线程对 `openspec/changes/<name>/ui-prototype/<sub>/city-rules.md` 连续第 3 次 `edit`
- **THEN** 系统 SHALL 投递提醒（原型目录的 md 是原型的一部分，不在制品排除内）

#### Scenario: 制品 edit 不重置源码 streak

- **WHEN** 主线程对源码 `a.go` edit 2 次，中间 edit 一次 `tasks.md`，再 edit `a.go` 1 次
- **THEN** 系统 SHALL 在第 3 次 `a.go` 时投递提醒

### Requirement: 排除仅限列出的路径，其它一律计数

排除 SHALL 仅限上一条列出的路径。`openspec/changes/<name>/ui-prototype/` 下的全部文件、`openspec/specs/**`、子目录的 `AGENTS.md`（如 `front/AGENTS.md`）、源码、测试、脚本、`.pi/` 下其它文件 SHALL 按原规则计数——主线程反复改原型正是该派 `ui-design` 的信号。

#### Scenario: main spec 仍计数

- **WHEN** 主线程对 `openspec/specs/<name>/spec.md` 连续第 3 次 `edit`
- **THEN** 系统 SHALL 投递提醒

#### Scenario: 扩展源码仍计数

- **WHEN** 主线程对 `.pi/extensions/<name>.ts` 连续第 3 次 `edit`
- **THEN** 系统 SHALL 投递提醒

#### Scenario: 子目录 AGENTS.md 仍计数

- **WHEN** 主线程对 `front/AGENTS.md` 连续第 3 次 `edit`
- **THEN** 系统 SHALL 投递提醒（只排除仓库根的 `AGENTS.md`）

### Requirement: 路径先归一化再匹配

路径判定 SHALL 先归一化：绝对路径剥 cwd（cwd 带不带尾斜杠都认）、`./` 前缀去掉、`..` 回退一层。逃出 cwd 的 `..` SHALL NOT 匹配任何制品 glob（照常计数，fail-safe）。

#### Scenario: 绝对路径的制品不计数

- **WHEN** 主线程以绝对路径 `<cwd>/openspec/changes/<name>/tasks.md` 连续 4 次 `edit`
- **THEN** 系统 SHALL NOT 投递提醒

#### Scenario: ./ 与 ../ 归一化

- **WHEN** 主线程分别以 `./openspec/changes/<name>/tasks.md`、`openspec/changes/<name>/ui-prototype/../tasks.md`、`docs/reference/../reference/<file>.md` 连续 `edit`
- **THEN** 系统 SHALL NOT 投递提醒（归一化后都是制品）

### Requirement: 记账与提醒同步

`policy.decision`（`policy=router-discipline`，`action=warn`，`reasonCode=router-edit-streak`）SHALL 仅在真正投递 steer 时写入，每次投递写一条；streak 继续增长时 MUST NOT 重复记账。

#### Scenario: 首次触发记一条

- **WHEN** 主线程对同一源码文件第 3 次 `edit`（提醒投递）
- **THEN** 事实库 SHALL 新增恰好 1 条 `router-edit-streak` 记录

#### Scenario: 之后不重复

- **WHEN** 同一会话对同一源码文件第 4、5 次 `edit`
- **THEN** 事实库 SHALL 仍只有该会话的 1 条 `router-edit-streak` 记录
