# subagent-roles Specification

<!-- domain: harness -->

## Purpose

TBD - created by archiving change rework-subagent-roles. Update Purpose after archive.

## Requirements

### Requirement: 审查档模型按降级链切换

系统 SHALL 在 `.pi/model-chains.json` 为 `code-review` 与 `ui-review` 各自维护模型优先顺序链，主线程在派发返回额度类错误（429/401/403 `real_name_required`）时 SHALL 按链切换到下一个模型重派。

#### Scenario: 首选模型可用

- **WHEN** 链首模型派发成功
- **THEN** 本次审查使用该模型

#### Scenario: 首选不可用则降级

- **WHEN** 链首模型返回 429 / 401 / 403 `real_name_required`
- **THEN** 主线程改用该档链中的下一个模型重派
- **AND** 向用户说明降级原因

#### Scenario: 整条链耗尽

- **WHEN** 链中所有模型都返回额度类错误
- **THEN** 主线程如实报错并停止重派，不静默改用其他模型

#### Scenario: 链可自行调整

- **WHEN** 用户修改 `.pi/model-chains.json` 中 `code-review` / `ui-review` 数组的顺序或内容
- **THEN** 后续派发按新链执行，无需改代码

### Requirement: 子线程默认不注入 AGENTS.md 全文

派发子线程时 SHALL NOT 把 `AGENTS.md` 全文作为必读塞进 brief；SHALL 只给该角色真正需要的最小集。

#### Scenario: 审查档的最小集

- **WHEN** 派发 `code-review`
- **THEN** brief 包含待审对象（spec 条款 / diff / 测试命令）
- **AND** 不包含 `AGENTS.md` 全文，也不要求该档「先自读 AGENTS.md」
- **WHEN** 派发 `ui-review`
- **THEN** brief 包含待审页面/组件/原型路径、`ui-design.md` 对应契约节、`impl-light` 产出的截图证据路径（或声明「无实机证据」）
- **AND** 同样不包含 `AGENTS.md` 全文

#### Scenario: 实现档的最小集

- **WHEN** 派发 `impl-heavy` / `impl-medium` / `impl-light`
- **THEN** brief 包含相关域的红线摘要（`constraint-digest.sh --brief --paths` 的输出原样）
- **AND** 包含该模块的 tasks 条目与验收命令

#### Scenario: 原型档的最小集

- **WHEN** 派发 `ui-design`
- **THEN** brief 包含 datamap 相关节与 `standard/frontend/{layout,prototype-content}.md` 的要求
- **AND** 不包含流程类约束（openspec 编排、归档门禁）

### Requirement: 档位改名受门禁约束

`ui-design` / `code-review` / `ui-review` 三个档名 SHALL 与 `ui-design-gate` 的 `UI_DISPATCH_ALLOWED_AGENTS` 常量保持同步，因为白名单按档名匹配。

#### Scenario: 改名会破门禁

- **WHEN** 有人把审查档或原型档改名为其他名字
- **THEN** `UI_DISPATCH_ALLOWED_AGENTS` 必须同步修改，否则该档派发会被合同门禁阻断
- **AND** smoke 的 B10/E1c（用真实常量匹配档名）会以失败暴露常量侧漂移；E5/E6 只验夹具解析，不读 `.pi/agents/` 实物

### Requirement: 实现档模型钉死与降级链

系统 SHALL 在 `.pi/model-chains.json` 为 `impl-medium` 维护模型优先顺序链，并将该档的默认模型钉死在 `.pi/agents/impl-medium.md` 的 frontmatter（`model` + `thinking`），以使该档不随主会话切换供应商而改变模型。

系统 SHALL NOT 依赖 `.pi/settings.json` 的 `agentOverrides` / `agentOverridesByProvider` 作为生效层——当期 pi-web 运行时不读取该配置（2026-12-01 review R-3 实测整包零引用）。

#### Scenario: 主会话切供应商

- **WHEN** 主会话从一家供应商切到另一家（不改动档位文件）
- **THEN** `impl-heavy` / `impl-light` 的模型随新供应商变化
- **AND** `impl-medium` 仍为 `step-5/step-5`

#### Scenario: 首选模型额度耗尽

- **WHEN** `step-5/step-5` 返回 429 / 401，或返回 403 `real_name_required`（账号未实名）
- **THEN** 主线程按 `impl-medium` 链切到 `commandcode/deepseek/deepseek-v4.1-flash:max` 重派，并说明降级原因
- **AND** 该链耗尽时照实报错，不静默改用链外模型

#### Scenario: heavy 额度耗尽时 medium 接棒

- **WHEN** `impl-heavy` 链的全部模型都返回 429（额度用完）
- **THEN** 主线程改派 `impl-medium` 接棒，派发时显式传 `model: step-5/step-5:max`（思考档抬到 `max`，覆盖 frontmatter 的 `high`）
- **AND** 向用户说明这是 heavy 满额后的降级接棒

### Requirement: 审查按判据分两档

系统 SHALL 提供两个审查档，各自只承载一类判据：

- `code-review`：change 制品（proposal / specs / tasks 对照 openspec 规范）、代码实现（对照 spec 找「写了但没生效」）、跨模块一致性（同概念在不同文件的说法/字段/枚举）
- `ui-review`：UI 验收（加载/空/错误/正常四态、交互与文案、危险操作确认、双视口）、设计质量四项（设计质感 / 原创性 / 工艺细节 / 功能可用性）、与 `ui-design.md` 原型契约的对照

两档 SHALL NOT 跨类审查：审代码时发现的 UI 问题只写进报告「移交」节，不展开判定；反之亦然。

#### Scenario: 审 change 制品

- **WHEN** brief 指明审查 `proposal.md` / `specs/` / `tasks.md`
- **THEN** 派发 `code-review`，按 openspec 制品规范逐条对照

#### Scenario: 审代码实现

- **WHEN** brief 指明审查某个模块的实现并给出 spec 条款
- **THEN** 派发 `code-review`，逐条对照 WHEN/THEN 与实现，重点找「写了但没生效」

#### Scenario: 审 UI 验收

- **WHEN** brief 指明验收某个页面/组件/原型，并给出 `ui-design.md` 的契约节
- **THEN** 派发 `ui-review`，按四态 + 交互 + 双视口 + 设计质量四项出结论

#### Scenario: UI 实机证据的产出方

- **WHEN** UI 验收需要实机截图
- **THEN** 截图与浏览器操作由主线程派 `impl-light` 产出（或主线程自己做），`ui-review` SHALL NOT 自己开浏览器
- **AND** `ui-review` 只读截图文件核对条目；证据缺失时写「缺实机证据」而不是补拍

#### Scenario: 一次审多个同类模块

- **WHEN** brief 列出多个待审模块（同模块或前后端分开）
- **THEN** 对应审查档可在一次派发中全部审查，逐模块给结论

### Requirement: 子线程档位按角色划分（四角色七档）

系统 SHALL 提供四个子线程角色、七个档：`explore`（探路）、`ui-design`（原型制作与修改）、`impl-heavy` / `impl-medium` / `impl-light`（实现，按错误的可发现性分三档）、`code-review` / `ui-review`（审查，按判据分两档）。

系统 SHALL NOT 提供按开发阶段命名的档位（`stage-propose` / `stage-design` / `stage-verify` / `stage-archive` / `stage-explore` / `stage-implement`）。

#### Scenario: 七个角色档存在

- **WHEN** 列举 `.pi/agents/` 下的文件
- **THEN** 存在 `explore.md` / `ui-design.md` / `impl-heavy.md` / `impl-medium.md` / `impl-light.md` / `code-review.md` / `ui-review.md`
- **AND** 每个文件的 frontmatter 含 `name`（等于文件名去扩展名）与 `description`
- **AND** 不存在 `change-review.md`

#### Scenario: 阶段档已移除

- **WHEN** 列举 `.pi/agents/` 下的文件
- **THEN** 不存在任何 `stage-*.md`

#### Scenario: 实现档按错误的可发现性三选一

- **WHEN** 一个模块需要实现
- **THEN** 涉及事务 / 并发 / 状态机 / 数据迁移 / 跨模块不变量（错了会**静默**出错数据）的用 `impl-heavy`
- **AND** 多文件联动改动、按 spec 逐条落地、按 review 意见批量修（错了 lint / 测试立刻红）的用 `impl-medium`
- **AND** 文案 / 样式 / 字段 / 日志 / 单文件机械改（一眼能看出错的）用 `impl-light`

#### Scenario: 三档的模型互不相同

- **WHEN** 比较三个实现档的实际模型
- **THEN** `impl-heavy` 跟随主会话供应商用强模型
- **AND** `impl-medium` 钉死为 `step-5/step-5`（thinking `high`），不随供应商漂移
- **AND** `impl-light` 跟随主会话供应商用便宜模型

#### Scenario: 审查档按判据二选一

- **WHEN** 需要审一个 change
- **THEN** 类判据（制品 / 代码 / 跨模块）用 `code-review`
- **AND** UI 判据（四态 / 交互 / 双视口 / 设计质量 / 原型契约）用 `ui-review`
