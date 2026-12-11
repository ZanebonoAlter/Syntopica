# subagent-roles

<!-- domain: harness -->

## REMOVED Requirements

### Requirement: 子线程档位按角色划分而非开发阶段

**Reason**: 实现档从两档（heavy / light）扩到三档（heavy / medium / light），原 requirement 的「两档」断言、以及按该断言命名的两个 scenario（`五个角色档存在`、`实现档按复杂度二选一`）与新模型冲突；scenario 标题无法原地改名（MODIFIED 整条替换时不允许改名），故整条移除后用 `子线程档位按角色划分（四角色六档）` 重写。

**Migration**: 无运行时迁移——档位定义在 `.pi/agents/`，模型路由在 `.pi/settings.json`。新增 `impl-medium` 后，旧的 `impl-heavy` / `impl-light` 派发方式继续有效，只是多了一个可选档。

## ADDED Requirements

### Requirement: 子线程档位按角色划分（四角色六档）

系统 SHALL 提供四个子线程角色、六个档：`explore`（探路）、`ui-design`（原型制作与修改）、`impl-heavy` / `impl-medium` / `impl-light`（实现，按错误的可发现性分三档）、`change-review`（审查，按 brief 分流）。

系统 SHALL NOT 提供按开发阶段命名的档位（`stage-propose` / `stage-design` / `stage-verify` / `stage-archive` / `stage-explore` / `stage-implement`）。

#### Scenario: 六个角色档存在

- **WHEN** 列举 `.pi/agents/` 下的文件
- **THEN** 存在 `explore.md` / `ui-design.md` / `impl-heavy.md` / `impl-medium.md` / `impl-light.md` / `change-review.md`
- **AND** 每个文件的 frontmatter 含 `name`（等于文件名去扩展名）与 `description`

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

## MODIFIED Requirements

### Requirement: 子线程默认不注入 AGENTS.md 全文

派发子线程时 SHALL NOT 把 `AGENTS.md` 全文作为必读塞进 brief；SHALL 只给该角色真正需要的最小集。

#### Scenario: 审查档的最小集

- **WHEN** 派发 `change-review`
- **THEN** brief 包含待审对象（spec 条款 / diff / 测试命令）
- **AND** 不包含 `AGENTS.md` 全文，也不要求该档「先自读 AGENTS.md」

#### Scenario: 实现档的最小集

- **WHEN** 派发 `impl-heavy` / `impl-medium` / `impl-light`
- **THEN** brief 包含相关域的红线摘要（`constraint-digest.sh --brief --paths` 的输出原样）
- **AND** 包含该模块的 tasks 条目与验收命令

#### Scenario: 原型档的最小集

- **WHEN** 派发 `ui-design`
- **THEN** brief 包含 datamap 相关节与 `standard/frontend/{layout,prototype-content}.md` 的要求
- **AND** 不包含流程类约束（openspec 编排、归档门禁）
