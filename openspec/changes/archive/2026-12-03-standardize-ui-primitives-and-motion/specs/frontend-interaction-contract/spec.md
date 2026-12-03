## MODIFIED Requirements

### Requirement: 交互模式必须从固定词表显式选择

每一处需要用户操作的位置 MUST 从固定词表显式指定模式，词表为：`page`、`panel`、`drawer`、`dialog`、`inline-edit`、`canvas`、`command`、`popover`。SHALL NOT 在 change 内临时发明模式名（如「轻量面板」「侧边浮窗」）；需要新模式时 MUST 先在 `docs/reference/standard/frontend/interaction.md` 扩充词表并给出判据。

模式选择 MUST 能被一条判据支持，SHALL NOT 以「实现方便」「组件已有」为理由。以下判据为强制：

- 操作依赖**多个对象的空间关系或相对位置**（拖动、编排、连线、区域框选）→ MUST 用 `canvas`，SHALL NOT 用 `dialog`；
- 修改**单个字段且修改时需要看见上下文**（名称、标题、少量属性）→ MUST 用 `inline-edit`，SHALL NOT 用 `dialog`；
- 操作**破坏性**且不可逆或需二次确认 → MUST 用 `dialog`（`sm`/`md` 档）；
- 需要在**保留列表上下文**的前提下多选或批量操作 → MUST 用 `panel` 或 `inline-edit`，SHALL NOT 用 `dialog`；
- 操作对象**超过一个且需并列比较** → SHALL NOT 用 `dialog`；
- 在触发控件旁**就地呈现一组候选项或状态细节**（菜单、下拉、气泡面板、日期选择），且不需要与主区并列停留 → MUST 用 `popover`，SHALL NOT 用 `dialog`；`popover` MUST 非模态，点外部或 Esc 即关，关闭后焦点 MUST 回到触发控件。

#### Scenario: 并列比较不得塞进弹窗
- **WHEN** 用户需要同时看多个候选并逐一比较后选一个
- **THEN** 设计 MUST 选择 `panel` 或 `canvas`，把候选并列呈现；MUST NOT 用串行弹窗逐个呈现

#### Scenario: 单字段修改不得弹窗
- **WHEN** 用户只改一个名称或标题，且该字段在页面上已有可见位置
- **THEN** 设计 MUST 采用 `inline-edit` 就地修改

#### Scenario: 自创模式名被拒
- **WHEN** `ui-design.md` 的决策台账里出现 `模式: 轻量面板`
- **THEN** 该行 MUST 被要求改写为词表取值

#### Scenario: 行内菜单不得做成弹窗
- **WHEN** 用户点击列表行的「更多操作」，只需看到几个动作项
- **THEN** 设计 MUST 用 `popover` 承载，SHALL NOT 弹 `dialog`；按 Esc 后焦点回到「更多操作」按钮

#### Scenario: 需要停留的筛选不得做成浮层
- **WHEN** 用户需要一边看列表一边反复调整一组筛选，且两者必须并列可见
- **THEN** 设计 MUST 用 `panel`，SHALL NOT 用 `popover`
