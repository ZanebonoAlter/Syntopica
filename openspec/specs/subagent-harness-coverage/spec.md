<!-- domain: harness -->

# subagent-harness-coverage Specification

## Purpose
TBD - created by archiving change harden-subagent-constraint-channel. Update Purpose after archive.

## Requirements

### Requirement: 子线程扩展加载配置

仓库 SHALL 在 `.pi/agents/` 维护项目侧 agent profile 声明，子线程的扩展加载配置 SHALL 全部落于仓库侧文件（MUST NOT 依赖修改 pi-web 包产物）：

- **实现类 profile**（供 §0.6 步骤3 派发实现/验证任务使用）SHALL 声明 `load_extensions: true`，使子线程加载 `.pi/extensions/` ambient 扩展，harness 约束（注入与记账）对子线程可达；
- **原型编辑类 profile**（仅在当前 change 的 `ui-prototype/**` 与 UI 规划制品内写入）SHALL 声明 `load_extensions: true`，使子线程受 UI 门禁的写入侧校验逐个裁决；其经 `edit`/`write` 工具的写入 MUST NOT 越出当前 change 目录；shell 类通道不在本门禁覆盖范围（既有边界，见 design D4）；
- **只读探索/计划类 profile**（explore/plan 等价物）MAY 声明加载扩展——项目覆盖档自 2026-10-13 起已声明 `load_extensions: true`（约束注入对只读档同样有价值，且实测 `<skills>` 节与约束注入块可达），保持现状不变；
- pi-subagents 通道的前台派发 agent 定义（如存在）SHALL 以 frontmatter `extensions:` 显式挂载所需扩展；后台派发默认加载 ambient 扩展，SHALL NOT 被 `extensions: []` 覆盖。

profile 字段名 MUST 遵循 pi-web 的解析白名单（snake_case：`load_extensions` / `load_skills` / `tools` / `model` 等）；字段名漂移导致配置失效 SHALL 在本 change 的验证节以实测暴露而非静默。

#### Scenario: 实现档带扩展派发后约束可达

- **WHEN** 用实现类 profile（`load_extensions: true`）经 pi-web Agent 工具派发子线程，父会话已绑定活跃 change X
- **THEN** 子线程会话加载 constraint-injection 扩展，注入带 X 的完整约束块（档位基础块 + X 声明的域）
- **AND** 事实库出现该子会话的 `session.start`、`constraint.inject` 与 `mode.set source=inherit` 事件

#### Scenario: 只读探索档保持轻量

- **WHEN** 用探索类 profile 派发子线程
- **THEN** 该 profile 的扩展加载配置以仓库侧文件为准；未声明 `load_extensions` 的探索类 profile 不加载任何 `.pi/extensions/` 扩展，零 harness 事件产生
- **AND** 未加载扩展的盲区由编排层兜底（派发任务文本带红线摘要）

#### Scenario: 原型编辑档带扩展派发后写入受门禁校验

- **WHEN** 用原型编辑类 profile（`load_extensions: true`）派发子线程，父会话绑定 UI 合同未就绪的 change X
- **THEN** 子线程加载 UI 门禁扩展，其写入目标越出 `openspec/changes/X/` 时被阻止并记 block

### Requirement: 子线程门禁降载

quality-gate SHALL 感知子线程会话（父子关系可证：会话文件 header 带 `parentSession` 或 fork 路径可解），子线程的 turn_end 门禁 SHALL 降载执行：

- 子线程 turn_end MUST NOT 执行与主会话同额度的重命令（golangci-lint / go test / pnpm 全家桶等），默认整体跳过；
- 降载裁决 MUST 向事实库记 `policy.decision`（policy=quality-gate、action=bypass、reasonCode=child-session），MUST NOT 静默跳过；记账粒度 SHALL 为**每会话至多一条**——该会话首个降载回合写入，后续回合 MUST NOT 重复写；跨 `/reload` 与进程重启的判重 MUST 以事实库既有记录为准，MUST NOT 只依赖进程内状态；
- 主会话的 turn_end 门禁行为 MUST 保持现状（不受本降载逻辑影响）；
- 子线程代码改动的质量欠账由既有机制兜底：共享工作树的增量门禁由主会话 turn_end 承担，交付验收由 §0.6 步骤4/5 收口。

#### Scenario: 子线程 turn_end 降载并记账

- **WHEN** 带扩展子线程完成一个 turn 触发 turn_end，该会话父子关系可证，且事实库中该会话尚无 child-session 记账
- **THEN** 本轮 lint/test 等重命令不执行，回合正常结束
- **AND** 事实库记录一条 `policy.decision`（policy=quality-gate、action=bypass、reasonCode=child-session）

#### Scenario: 同会话后续回合不重复记账

- **WHEN** 同一子线程会话已有 child-session 记账后继续完成更多 turn
- **THEN** 后续 turn_end 仍整体降载（重命令不执行），但 MUST NOT 追加新的 child-session 记账行

#### Scenario: reload 后不重复记账

- **WHEN** 子线程会话期间执行 `/reload`（扩展模块状态重建）后再次触发 turn_end
- **THEN** 判重仍以事实库既有记录为准，MUST NOT 追加第二条 child-session 记账

#### Scenario: 主会话门禁行为不变

- **WHEN** 主会话（无父子关系）turn_end 触发
- **THEN** 门禁命令照常执行，MUST NOT 出现 child-session 降载记账

### Requirement: 通道行为矩阵文档化

`docs/reference/harness/pi-extensions.md` SHALL 记录子线程通道行为矩阵，覆盖四象限：pi-web × 前台/后台、pi-subagents × 前台/后台，每格注明「扩展是否加载 / 约束是否可达 / 门禁行为」，并登记已知限制（pi-web 子线程 `noContextFiles` 恒真——AGENTS.md 不自动加载，靠派发任务文本兜底；pi-subagents 前台默认盲区）。矩阵 MUST 附本 change 的实测依据（事件库/转录证据）。

#### Scenario: 矩阵文档可检索

- **WHEN** 在 `docs/reference/harness/pi-extensions.md` 中检索「子线程」通道矩阵
- **THEN** 存在四象限矩阵小节，含 pi-web 与 pi-subagents 两通道前后台行为与已知限制条目
