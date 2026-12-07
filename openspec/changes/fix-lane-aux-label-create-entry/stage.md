<!-- stage: archive -->
<!-- constraint-domains: topic-graph -->

# fix-lane-aux-label-create-entry 阶段

| 时间 | 阶段 | 说明 |
| --- | --- | --- |
| 2026-12-07 | propose | 用户反馈泳道辅助标签弹窗「实现歪了」：有匹配标签时必须点选、「直接创建」只在零结果时出现。两问确认（U2 歪在弹窗创建入口；U3 形态=列表末项常驻）后建档：simple / ui-impact minor / 域 topic-graph；反馈建账 FB-1【产品|frontend】。来源说明：缺口出在 `topic-lane-subject-evidence` 把弹窗改成「先搜现有标签、零结果才可创建」之后（不是该 change 某条 G<n> 的续作）。制品五件齐（proposal / ui-design / specs REMOVED+2 ADDED / design D1–D4+伪代码 / tasks），`openspec validate --strict` 通过 |
| 2026-12-08 | implement | impl-light 改 `LaneConstraintDialog.vue` + 两份测试；code-review 4 条（High×2：点「添加」失焦清结果致同名错标、搜索中高亮换位；Medium×2：工作面测试辅助函数失真、制品漏回车高亮前提）全部修复 |
| 2026-12-08 | verify | 主线程复跑：单测 67/68（唯一红为域外红已记账）、lint 0 error、typecheck exit 0；待部署 + 浏览器实跑 + 归档 |
| 2026-12-08 | archive | 浏览器实跑首轮 A-1 fail（下拉展开时单击「添加」丢一击）→ review R-5 → 表单按钮 `@mousedown.prevent` → 重新铺盘复验 pass 3/0；最终复跑单测 73/73、lint 0 error、typecheck exit 0；`ui-verification-trace.sh` / `review-trace.sh` 通过；待归档 + flow 变更溯源 |
