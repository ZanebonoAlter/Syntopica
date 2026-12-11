<!-- stage: propose -->
<!-- constraint-domains: daily-report, topic-graph -->

# Stage · add-lane-subject-terms-entry

- 当前阶段：**implement**（`fix-single-constraint-literal-coverage` 已于 2026-12-10 并入本 change 后登记放弃；开始按 tasks.md 实现）
- 业务域：`daily-report`（日报归属：主体证据、lane group 级约束闸门）、`topic-graph`（泳道：手动建泳道、主体词与约束配置、约束覆盖判定）
- UI 档位：**minor**（`ui-approval: not-required`，不出原型；在既有弹窗与面板内加一组表单、tooltip 与一处改名）
- 复杂度：**complex**（约束判定口径 + 前后端接口契约；方案对比见 `design.md`，用户已确认方向）
- 图：`design-diagram.md` 三张（主体词写入路径时序图 + 约束判定路径 flowchart + 落点状态机）

> 阶段推进：进入实现时把 `stage` 改为 `implement`；验证完成改 `verify`；归档改 `archive`。
