<!-- intent: pinned -->
<!-- complexity: complex -->
<!-- ui-impact: major -->
<!-- constraint-domains: home-pipeline -->
<!-- diagrams: full(气泡的数据从轮询快照流到场景再变成浮层，工位个数从板块数据流到几何体，各跨了两三层，画出来能看清先后) -->

## Why

⑤→⑥ 那条线现在既没有流量含义（`driver: null`、走完瞬移回起点），点开 ⑥ 也不经过它，看起来像硬接的；运输物件上没有任何信息，从抓取码头到打标车间这段看不出在运什么；⑦ 的工位数量是写死的 12、泳道牌数也是同长度的写死数组，代码注释明写「风格化示意，不绑数据」，跟实际板块数无关。

## What Changes

- ⑤→⑥ 支线改成**空中运输**（折纸滑翔机 + 3D 航线：⑤ 屋顶上方起飞 → 原走廊上空 → ⑥ 塔身一侧），承载实体仍是「标签 + 向量一组」挂在翼下（MUST NOT 新增第 9 类实体）；⑥ 仍是只读检索支线，MUST NOT 表达成把物料搬回主环；点滑翔机冒一条只读说明气泡（不开弹窗、不发请求）。**BREAKING**（spec 契约：路段表把 ⑤→⑥ 的载体写死为「只读支线（步行小径）」）
- 运输物件气泡：②→③ 货运卡车上零星冒出**只读**气泡，内容 = `<源名> · <文章标题>`（真实入站文章，长标题自动换行不截断），低频（约 7s 一条、同时 1 条）、有生命周期、不铺满；拿不到数据时 MUST NOT 冒泡，MUST NOT 写占位或填 0；气泡不可点。
- 气泡数据：合并对账端点 `/api/poll` 顺带下发最近 N 篇入站文章的 `{id, feed_id, created_at}`（走既有 `articles.created_at` 索引），不新开端点、不新开定时器、不进首屏贵端点清单；N 取小值（5–10）。
- 板块工位：⑦ 工位个数跟实际活跃板块数挂钩（预建 12 跨 + 显隐，**厂房整段缩到 N 跨**，不重建整城）；每跨泳道牌数 = 该板块泳道数（0–3，删写死数组）；工位悬停出**只读**泳道汇总卡（复用底栏版块卡字段：档位 / 关注度 / 环比 / 挂标签数 / 近 14 日线索 / 热度最高 3 条泳道 / 最新日报标题），零新请求，卡上无 `—` 占位；**点击工位才展示文章**（打开三栏阅读层并按该板块筛选）。
- 路网收口（用户 2026-12-18 拍板）：删 V3 纵街（不再穿 ⑧ 日报社）与 R8 北后场道；北延路南延接进 R5 成路口、北端收口 + 3 户村口；R3 东端收到 x=78 收口；删 ⑧ 楼内那根路灯；全部平面路口改「净接」（干路让口、支路止于干路路面边缘，不再两条带子硬叠）。④ 烟囱保持现状。
- 明确不做：工位超出上限后的换行 / 加层扩建；底栏与源图标点击（归 `rework-home-dock-handle-and-source-jump`）；建模穿模与中景密度（归 `rework-home-scene-modeling-and-midground`）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `home-pipeline-map`：
  - 十站城市地图与拓扑 —— ⑤→⑥ 的载体由「只读支线（步行小径）」改为空中载体（承载实体不变）+ 点击说明气泡
  - 三栏阅读层：容器与入口 —— 入口清单 +1（板块工位，带板块筛选）
  - 地面、道具与方向指标的正确渲染 —— 路口净接、路网删改（V3 / R8）、R3 / 北延路收口
  - 新增两条 requirement：「板块工位与实际板块数挂钩 + 悬停泳道汇总 + 点击出文章」「运输物件气泡（源名 · 文章标题）」
- `client-poll-budget`：新增「合并端点下发最近入站文章信号」（参照既有「合并端点下发日报双队列计数」的做法）

## Impact

- 场景：`flowSemantics.ts`（载体枚举 + ⑤→⑥ 语义）、`routes.ts`（`AIR_ROUTE`）、`movers.ts`（空中曲线 / 滑翔机 / 卡车锚点）、`animate.ts`、`stationHall.ts`（每跨可显隐组 + 泳道牌数据驱动）、`instanceBatches.ts`、`buildCity.ts`（`setBoardBays` / `pickBay` / `pickGlider` / 锚点投影）、`sceneRuntime.ts` + `types.ts`（`FrameView.anchors`）、`city.ts`（删 V3 / R8 / 路灯、R3 与北延路收口、村落、路口 mouths）、`terrain.ts`（`road(mouths)`）
- 前端：新增 `HomeBoardBaysLayer.vue`（工位热区 + 悬停卡，订阅 `scene.onFrame` 的 `anchors` 直接定位，MUST NOT 复用徽章那套 46 偏移 + 网格兜底）与 `HomeMoverBubbles.vue`（只读气泡层）；复用 `HomeBoardHoverCard.vue`（清 `—`）、`FeedLayoutShell.vue`（`openReading` 收 `boardId`）、`HomeMap.vue` / `pages/index.vue`（payload 透传）；`api/poll.ts` / `usePollBundle.ts` / `useHomeMapData.ts` 消费 `recent_ingests`
- 后端：`poll_handler.go` 增加最近入站文章查询与字段；前端 `api/poll.ts` / `usePollBundle` / normalizer 消费
- 风险：① ⑦ 改每跨 `k.dyn` 后 draw call 预估 +~115（600 上限内，超了改 `instanceBatches` 合批）；② 泳道牌改「每档 1 块」统一几何，桶 key 回到 tier；③ 工位 / 卡车 / 滑翔机锚点每帧投影 ~16 点无碍，但 MUST NOT 抄徽章避让算法；④ poll 加段沿用「任一段失败整包 500」既有口径（客户端保旧值）；⑤ 删 V3 / R8 不改行道树 predicate（`k.rnd()` 序列不变）；⑥ 预算 600 draw call / 12 万三角，增量记入 review。
- 顺序：本 change 定下工位上限后，`rework-home-scene-modeling-and-midground` 的东侧中景才能落。
