<!-- stage: design -->
<!-- constraint-domains: home-pipeline -->

# Stage · rework-home-scene-cinematic-lighting

- 当前阶段：**暂缓（2026-12-09）**——用户看真实首页场景后判定「怪」的主因是**地形高低排布 + 建筑间距把控**（intent U6），不是光影；已拍板**先开布局 change**（intent U7）。本 change 的实现**一行未动**，`ui-approval` 仍 `pending`。
- **本轮按「纸雕灯箱」重写的制品全部作废**（前提错误：真实场景是有厚度的低多边形微缩景观——锥冠树 / 窗洞进深 / 檐口 / 路缘，不是纸箱）：`proposal.md` / `design.md` / `design-diagram.md` / `ui-design.md` / `tasks.md` / `specs` 顶部已加作废横幅。**待布局 change 定后重评**（真实场景上的证据：无落地影、无方向感、黄昏整屏染橙且暗面死黑；这些在布局定后重新判断还成不成立）。
- 下一步：等布局 change（地形高低 + 建筑间距）落地 → 回到本 change 重定方向与制品 → 用户批准 `ui-design.md` → 才可派实现子线程。

| 时间 | 阶段 | 说明 |
| --- | --- | --- |
| 2026-12-08 | propose | 用户提出光影 / 粗糙度 / 法线讨论 + 拍板三档决策；intent + proposal 落盘 |
| 2026-12-08 | design | design.md（D1–D10 + 伪代码）、design-diagram.md、ui-design.md 落盘；原型 16 张对照截图 |
| 2026-12-08 | approved | 用户拍板「通过了」→ `ui-approval: approved`；原型 4 处出入回写（D4 轮廓光降级 / D6 emissive / D7 全分辨率 / D8 改时间映射） |
| 2026-12-08 | implement | specs（home-pipeline-map delta）+ tasks.md 落盘；门禁全绿；实现未启动 |
| 2026-12-09 | design（方向修订） | 用户判「风格割裂太严重」「效果我没看出差别」→ 拍板**纸雕灯箱 + 真实场景上试**；重写 intent / proposal / design / design-diagram / ui-design / specs / tasks；`ui-approval` 重置 pending |
| 2026-12-09 | **暂缓** | 真实场景截图取证后发现前提错误（场景是有厚度的低多边形微缩，不是纸箱）→ 纸雕灯箱那套作废；用户判定主因是**地形高低排布 + 建筑间距**（U6）→ 拍板**先开布局 change**（U7）；本 change 暂缓待重评 |
