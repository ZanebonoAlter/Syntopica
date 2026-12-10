
## 路段 × 流动体现状全表
<!-- goal: none -->

站点坐标 stations.ts:35-44：①信源港(-38,9.6) ②抓取码头(-5,7.2) ③打标车间(22,-6) ④向量炉(46,-6) ⑤标签库(66,-6) ⑥文章搜索(26,-74) ⑦叙事工坊(105.8,-22.1) ⑧日报(86,-45.5) ⑨发现订阅源(22,-45.5) ⑩读日报(42,-45.5)；DECK_Y=4.0 / TOWN_Y=6.0 / QUAY_Y=1.6（terrain.ts:14-16）。

路段（载体 / 现有流动体 / 归属）：
- harbor ①→②→返航：海面闭合航线 / 货船×3（movers.ts:199）/ stage1
- port-road ②↔③：港后道路 R3 / 货车×3（movers.ts:227）/ stage2
- trunk-tag ③→④：架空管道 y=7.4（city.ts:25）/ 料环×2 / stage2（接收站 ④）
- furnace-feed ④自环：高位斜管 y=13.5、hang:true 无门形架（city.ts:27）/ 料环×2
- trunk-embedding ④→⑤：架空管道 y=7.4（city.ts:26）/ 料环×2 / stage3
- board-cable ⑤→⑦：索道 y=9.2（city.ts:28）/ 吊厢×2 / stage3
- report-cable ⑦→⑧：索道 y=11.4（city.ts:29）/ 吊厢×2 / stage4
- paper ⑧→⑩：道路 / 送报车×1（按需发车，state 机）/ stage4
- 回流 trunk ⑩意见箱→⑨南→北上西主街→①：TRUNK_POLYLINE（routes.ts:1-7，起点 [35.6,-40.6] 正好穿过 ⑨⑩ 之间）/ token 立方×6（0.72，movers.ts:319）/ stage4 —— 用户截图里「神秘大方块」就是它
- 读者小径 ⑩→⑨：小人×2（animate.ts:95-99 硬编码 x 34.2→26.9, z=-46.2），不在 route 池

语义缺口：所有流动体形状统一（立方体 / 圆柱环），颜色按索引轮转（movers.ts:269 `['flowA','flowB','flowC'][(fi+i)%3]`、:280 `CRATES[(fi+i)%3]`、:319 `CRATES[i%3]`），零贴图；movers.ts:4 文件头自述「数量只是风格化示意，不按真实队列换算」。全场景唯一 CanvasTexture 是灯晕（flush.ts:191-204）。
ROUTE_TARGET 表 movers.ts:61-72 是「路段按接收站归属」的唯一映射。

**引用**：front/app/features/home/scene/movers.ts:61、front/app/features/home/scene/movers.ts:269、front/app/features/home/scene/city.ts:24、front/app/features/home/scene/routes.ts:1、front/app/features/home/scene/animate.ts:95

<!-- pinned 2026-12-07T16:44:17Z -->

## 停产仍在跑的三处根因
<!-- goal: none -->

现象：确认停机 / 确认阶段卡住时 ③→④（trunk-tag）仍满速送料。三处叠加：

1. 密度下限 0.4：movers.ts:99-101 `load=clamp01(pending/300)`、`setDensity(segment, 0.4+0.6*load)`、`setSpeed(segment, 1-0.5*load)` → pending=0 时 density=0.4，round(2×0.4)=1 仍留 1 个且满速（movers.ts:382-384）。
2. stageCut 按接收站剪：HomeMap.vue:77-84 算 stageCut（只认 level==='halted' 的阶段，stage2 还要 hasHealthRoutes 或 hasAnalysisState&&analysisPaused）；movers.ts:337-343 判据 `pool.stage > stageCut` → trunk-tag 接收站是 ④（movers.ts:64）属 stage2，stageCut=2 时 `2>2` 不成立，剪不掉；被剪的是 trunk-embedding(⑤)/board-cable(⑦)/report-cable(⑧)/paper(⑩)。
3. halted 只冻站内机构：HALT_STATIONS=[3,4,9]（stations.ts:13），animate.ts 只有三处门控（:68 ⑨发现、:73 ③打标线、:101 ④烟）；管道料环(:45-48)、索道吊厢(:49-53)、货船/货车/回流 token/小人(:17-26,:36-43,:59-65,:95-99)、⑦流水线(:72，且 ⑦ 不在 HALT_STATIONS) 全吃全局 d.anim，唯一暂停开关是昼夜时钟播放键（sceneRuntime.ts:165）。

补充：poll 失败时 applyThroughput 直接 return（movers.ts:97-98 / useHomeScene.ts:127-131），保持旧密度继续跑 —— 这是红线 11 要求的行为（保留上次节奏），不是 bug。

合规边界：停机判定 isPipelineHalted() = pollReconciled && (analysisPaused || !aiHealthy)（deriveHomeMap.ts:127-130），注释明写「与诊断归属 MUST NOT 混用」；卡面「打标引擎连不上」= capabilityState(topic_tagging)==='unreachable'（deriveHomeMap.ts:101,219），属诊断不是停机。

**引用**：front/app/features/home/scene/movers.ts:99、front/app/features/home/scene/movers.ts:337、front/app/features/home/components/HomeMap.vue:77、front/app/features/home/composables/deriveHomeMap.ts:127、front/app/features/home/scene/animate.ts:45

<!-- pinned 2026-12-07T16:44:17Z -->

## 几何穿帮根因（道路折叠 / 90° 硬拼 / 索道悬空）
<!-- goal: none -->

1. 道路折叠（Z 折土堤）：terrain.ts:21 `if (z >= -32) return TOWN_Y + (DECK_Y - TOWN_Y) * smooth((-26 - z) / 6)` 端点写反 —— z=-32 应接 TOWN_Y=6.0 实际给 4.0，z=-26 应接 DECK_Y=4.0 实际给 6.0。实算：z=-33→6.00、z=-32→4.00、z=-27→5.85、z=-26→4.00，即 [-32,-26] 整条带（city.ts:174 单独铺的 grass3 坡带）变成横贯全图的土堤；V1 纵街(city.ts:196)、V3 东脊(city.ts:198)、⑤→⑥ 小径(city.ts:311) 穿过时 6 单位内爬 1.85 再竖直掉 1.85。修法：端点对调。

2. 道路是矩形×三层拼的，没有折线概念：road() 签名只有 x0,x1,z0,z1（terrain.ts:378-391），每条路 3 层 slab（路肩外扩 0.62 顶 0.10 / 路缘外扩 0.26 顶 0.22 / 路面顶 0.34，terrain.ts:29-46）；grow() 对四边外扩含端头 → 垂直相交时端头肩/缘插进对方车道。共面 z-fighting：GROUND_LAYER 里 road/street/shoulder 同为 3（geometry.ts:191-195,298-303），只有 curb 4 / mark 5 / chevron 6；stripIndex*0.005 抬升（terrain.ts:133）只有 V1/V3/RET-x/RET-v 传了，其余为 0。标线不裁剪：dashes 直接横穿路口（city.ts:200-204）。

3. 回流道 90° 硬拼：city.ts:207-210 四段 —— road(-62,30,-57,-53)、road(20,24,-55,-50,1)、road(-64,-60,-55,6,2)、road(-62,-44,6.4,8.4)；第三段 z1=6 与第四段 z0=6.4 差 0.4 缺口；宽度 4→2 突变；stripIndex 2/0 台阶再加 1cm。

4. 索道：city.ts:24-30 端点是写死坐标（board-cable a=[70,-10.8] b=[84.9,-14.6] y=9.2；report-cable a=[104,-29.6] b=[94.5,-40.1] y=11.4），与站心无关；ropeway()（city.ts:122-135）只有两端站房/格构塔，中间直接拉两根 0.09 直线轨，无中塔、无垂度。站房 footprint 2.4×2.0（city.ts:63-79）：board-cable a 端 z∈[-11.8,-9.8] 压进版块街 road(14,108,-14,-10)（city.ts:193，路面顶 4.34）1.8/2.0 进深，底座 gy=4.0 比路面低 0.34；b 端压 0.4。⑤ 端无 dock/gangway（全场只有 3 组，city.ts:296-308 全在 ⑦⑧ 侧），且朝南亮窗 z=-9.74 离 ⑤ 北墙 z=-9.7 只 0.04。
   吊厢脱索：animate.ts:52 吊杆顶随抛物线下坠 `f.y - 0.05 - 0.9*4*u*(1-u)`，两端差 0.07 贴住，中段差 0.97 → 货箱浮在索下约 1 米。

5. 管道料环：管半径 0.5（city.ts:41 CylinderGeometry(0.5,0.5,len,10)），料环半径 0.68（movers.ts:269）→ 0.18 松箍。pipe() 每 3.2 米一组门形架（city.ts:48-53），furnace-feed 是 hang:true 无架。

**引用**：front/app/features/home/scene/terrain.ts:21、front/app/features/home/scene/terrain.ts:378、front/app/features/home/scene/city.ts:207、front/app/features/home/scene/city.ts:122、front/app/features/home/scene/animate.ts:52

<!-- pinned 2026-12-07T16:44:17Z -->

## 段级去饱和的载体登记表（新增载体角色必须进表）
<!-- goal: none -->

段级去饱和（停料「空 + 灰」里的「灰」）落在 `movers.ts` 的 `toneTargets: Map<SegmentId, ToneTarget[]>`：`setSegmentTone(segment,'desaturated'|'normal')` 只在状态翻转时逐个调用登记的 `vertexTone` 回调（恢复用备份原样还原）。载体登记在 `bindCarrierTones`：只扫 `k.scene.children` 里名字以 `|env` 结尾的网格，角色 = 名字前缀，仅认地面角色 road/street/shoulder/curb/mark/chevron/slab3 与空中管道/铁架角色（含 Wave9 加入的玻璃管壁 `pipeGlass`，三段各归 trunk-tag / trunk-embedding / furnace-feed，④ 立管归 furnace-feed）；归属按三角形中点到路段轨迹的最近距离判定。**新增或合并载体网格时若角色不在这张表里，该段去饱和会静默丢失、不报错**（R-14 即此：管壁合并成 `pipeGlass` 后掉表，靠 `HomeMap.test.ts` 4.3 回归转红才发现）。守卫：`HomeMap.test.ts` 4.3（③→④ 管壁变色 + 在流的 ②→③ 路面逐字节不变 + 恢复后全等）与 `movers.test.ts`（④ 独自停料不串主管、重复同态零写）。去饱和幅度由 `vertexTone` 的 `0.18 + 0.82*gray/channel` 决定，对近灰色载体几乎不可见（pipeGlass 风格 A `#a9c0bd→#b8bcbc`，叠 0.26 透明度后更弱）。

**引用**：front/app/features/home/scene/movers.ts:bindCarrierTones、front/app/features/home/scene/movers.ts:setSegmentTone、front/app/features/home/scene/city.ts:pipeGlass

<!-- pinned 2026-12-08T13:27:49Z -->
