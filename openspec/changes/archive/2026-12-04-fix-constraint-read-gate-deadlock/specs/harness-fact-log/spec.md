## ADDED Requirements

### Requirement: 约束文档读取记账的幂等与补记

同一（会话, change, 文档）的 `constraint.read` 记账 SHALL 保持幂等去重：命中既有行时 MUST NOT 追加重复行（避免事实库按回合膨胀）。

**窗外补记**：当既有记账行的 ts 早于该 change 的实现期窗起点时，再次成功 `read` 同一文档 SHALL **追加**一条新的 `constraint.read` 事件，使「按门禁提示重读」成为可生效的补救动作。既有行 MUST NOT 被修改（ts 不刷新）或删除——事实库除 TTL 清扫与保险丝外不改既有事件的约束仍然成立。

补记判据 SHALL 与归档对账的窗口起点**同口径**（同一实例边界、同一精确阶段枚举、同一 `implement` 档收窄条件），MUST NOT 出现「写侧补记了、读侧仍判窗外」的错位。该 change 无 `implement` 档记录、或读取未绑定 change（change 列为空）时，MUST NOT 触发补记（无窗口概念，维持原幂等）。

#### Scenario: 同会话同文档同 change 只记一条

- **WHEN** 某会话对同一 change 的同一 flow 文档连续成功 `read` 两次，且既有行的 ts 落在实现期窗内
- **THEN** 事实库该（会话, change, 文档）仍只有一条 `constraint.read` 事件

#### Scenario: 窗外重读追加新行且不改既有行

- **WHEN** 某 change 存在 stage 值为 `implement` 的 `stage.set` 记录，某会话曾成功 `read` 某 flow 文档（既有行 ts 早于该 change 的实现期窗起点），随后再次成功 `read` 同一文档
- **THEN** 事实库追加一条新的 `constraint.read` 事件（新行 ts 为追加时刻）
- **AND** 既有行的 ts 与 payload MUST NOT 被改写，既有行 MUST NOT 被删除

#### Scenario: 未绑定 change 或无 implement 档标记时不补记

- **WHEN** 某次 `read` 的 boundChange 为空，或该 change 没有任何 stage 值为 `implement` 的 `stage.set` 记录（只有 `verify`/`archive` 或没有 implementation 族记录），且同（会话, change, 文档）已有记账行
- **THEN** 事实库不新增该文档的 `constraint.read` 事件（维持原幂等）

#### Scenario: 同名 change 复用时按本实例判断补记

- **WHEN** 某 change 名有归档记录，归档后同名 change 重新开工；本会话在本实例内曾 `read` 某 flow 文档，既有行 ts 早于本实例的实现期窗起点
- **THEN** 再次 `read` 同一文档时事实库追加一条新行；旧实例的阶段标记 MUST NOT 参与起点判定
