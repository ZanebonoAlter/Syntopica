<!-- stage: propose -->
<!-- constraint-domains: home-pipeline -->

# Stage · rework-home-scene-terrain-and-spacing

- 当前阶段：**propose**——`proposal.md` + `intent.md` 已写（用户判词 U1 + 拍板 U2/U3）。下一步 **ui-design**：布局平面板原型（平面站位图 + 高程剖面 + 前后对照）→ 用户明确批准后才可进实现。
- **实现前置阻塞**：`rework-home-scene-flow-semantics` 在 implement 且拥有 `movers.ts`（实体造型 + 三态门控），而布局必须重算 `movers.ts` 的手写路径点 → **本 change 的实现排到它归档之后**（intent N7）；planning 阶段不碰项目代码。
- **关联**：`rework-home-scene-cinematic-lighting` 暂缓（真实场景取证后前提作废），等本 change 落地后重评。

## 进度

| 日期 | 阶段 | 事件 |
| --- | --- | --- |
| 2026-12-09 | propose | 用户看真实场景后判「主要还是地形高低排布，建筑间的距离把控」；拍板先开布局 change；探索落盘 10 站站位/占地/高程/间距画像与「无参数化入口」结论；用户拍板方向：保留三档台地 + 每站单独垫高 / 按功能分组疏密 / 允许小角度旋转（「按你推荐的来」）；建档并写 proposal + intent |
