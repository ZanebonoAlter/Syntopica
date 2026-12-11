<!-- 2026-12-09 暂缓：本轮按「纸雕灯箱」重写的内容前提错误（真实场景是有厚度的低多边形微缩，不是纸箱），已作废；用户判定光影不是主因（U6：地形高低排布 + 建筑间距），先做布局 change（U7），本 change 待布局定后重评。 -->
<!-- 业务结构见 `design-diagram.md`；动机见 `proposal.md`；视觉与交互契约见 `ui-design.md`。 -->
<!-- 2026-12-09 方向修订：本文件取代 2026-12-08 版。第一轮 D1–D6 的方向光 / 光比 / 轮廓光 / 动件受光 / 纸纹注入已撤销（intent U3–U5、N5）；文末「撤销映射」保留可追溯性。 -->

## Context

首页 3D 场景是**平面插画式的纸艺地图**：平涂色板 + 逐面 `faceFactor` 明度档（`geometry.ts:141-151`）+ `EdgesGeometry(g, 28)` 墨线 + 零贴图。线上实际跑的是 `style 'B'`（`buildCity.ts:256` 硬编码）：静态面是 `MeshLambertMaterial`（`flush.ts:82-91` / `stationLambert` `geometry.ts:364-380`），配两盏**全天静态**的灯（`flush.ts:121-131`：key `#fff2d8` 0.72π 仰角 50.8°、ambient `#b9c8df` 0.38π）；`PAL_B`（`palette.ts:105-127`）是「顶点色 × Lambert」双重变暗的提亮补偿。昼夜靠 `dayNight.ts` 三张关键帧表 + `applyHour()`（`dayNight.ts:277-392`）每帧改材质色与假影实现。

第一轮（方向光 + 光比 + 轮廓光 + 纸纹注入 + 暗角 / 颗粒 / 色调）与第二轮（阶梯受光 + 细纸纹 + 去橙透光 + 轮廓影）**都被用户否掉**（intent U3「风格割裂太严重」、U4「效果我看没啥差别」）。本 change 改走**纸雕灯箱**：平涂不变、不做方向光，靠纸层错位投影 + 背光透光 + 窗灯柔光 + 整屏调色。

**已核实的现状事实**（`explore-findings.md`，实现期不必重探）：

- 落地影**只有 22 块**，全部落在静态站体 / 门架 / 烟囱上（`GeoKit.shadow(x,z,w,d,h)` `geometry.ts:870`，只存轴对齐矩形 + 高度 h，**无轮廓、无旋转**）；`flushKit`（`flush.ts:134-155`）给每块建**独立 mesh**（22 draw call，共用 `shadowMat` + 单位平面）；`applyHour`（`dayNight.ts:377-388`）每帧只改 scale / position，**不写 rotation** → 影子只会沿世界轴伸缩，方向是错的。
- **树全部无影**（`tree()` `terrain.ts:487-496` 无 shadow 调用，14 处调用点、数十棵）；**流动体只有 `makeSearchBranch` 一个自带椭圆影**（`movers.ts:413-431`），船 / 车 / 吊厢 / 小人 / 站内机构全无影。
- 全场景**零 UV**；发光体**零 emissive**（窗灯 / 路灯 / 炉火 / 霓虹 / 信标全是材质 color lerp，`dayNight.ts:329-336`）；存量 **47 个加色光晕贴片**（`flush.ts:141-164`，47 draw call）。
- `applyHour` **无内部 diff 守卫**、被调就全量写；真正的守卫在外层 `sceneRuntime.applyClockHour`（`sceneRuntime.ts:161-166`，`clock.hour !== appliedHour` 才调）。
- `dayNight.test.ts` 只测纯函数（锁 12:00 / 0:00 / 15:00 / 17:30 / 21:30 / 13.8 / 10.0 / 24h 回绕 / `sunDirection` / `nightFactor`）；仓内**无任何测试断言材质 / 灯 / 假影几何**。

## Goals / Non-Goals

**Goals**

- G1 方向感与层次**不靠方向光**：纸层错位投影给出方向与层叠，物体从背景里剥得出来，车和船不再是贴在城上的色块。
- G2 纸雕质感：平涂保持干净 + 投影分层 + 背光透光 + 窗灯柔光，零贴图。
- G3 黄金时刻：黄昏 / 黎明在一天里占足够时长。

**Non-Goals**

- 不做方向光 / 光比 / 冷暖分离 / 轮廓光 / 动件改受光 / 纸纹噪声注入 / 背光换色相（intent N5）。
- 不做暗角 / 颗粒 / 色调曲线（2026-12-09 用户拍板：后期只留 bloom）。
- 不在 `ui-prototype/` 继续迭代（intent N6）。
- 不上 shadow map / PBR / SSAO（intent N1）；不改场景配色归属（N2）；不承诺树莓派帧率（N3）；不动流动体造型与路段语义（N4）。
- 不改 `isPipelineHalted()` 等任何业务判据；本 change **不读任何接口**。

## Decisions

### D1. 撤掉方向光：style 切回 `'A'`（unlit），不新增灯句柄

- **结论**：`buildCity.ts:256` 的硬编码 `style` 从 `'B'` 改为 `'A'` → `flush.ts:121-131` 不再创建 key / ambient，全场景回到 unlit 平涂。**不扩** `FlushResult` / `DayNightCtx` 的灯句柄（第一轮 D1 撤销）。
- **影响面**（必须核）：① `PAL` 生效、`PAL_B` 不再参与 → 整体明度变化（`PAL_B` 是双重变暗的提亮补偿）；② `setQuayFill`（`flush.ts:34-45`，只挂 quayWall 的 Lambert 桶）失效 → 远景岸壁暗面掉一档亮度；③ polygonOffset、墨线、站级停机补丁 `bindStationBody`（`geometry.ts:337-349`）**不受影响**（今天 `stationMat` 本就是 Basic）。
- **取舍**：`styles` / `setStyle` / `stationLambert` / `PAL_B` **保留不动**（`setStyle` 全仓无调用方，切 A 后 B 成死路径，清理另议）——避免本 change 变成大范围删代码、也便于回滚。

### D2. 纸层错位投影：按轮廓 + 旋转 + 柔边，走 InstancedMesh

- **契约扩展**：`GeoKit.shadow(x, z, w, d, h, shape?: 'rect' | 'circle', ry?: number)`（`geometry.ts:870`；`ShadowSeed` `geometry.ts:39-45` / `ShadowDef` `dayNight.ts:191-199` 同步扩字段）。
- **形状判定**（探索已核）：`circle` = ⑩八角报刊亭（`stationsTown.ts:247`）、①灯塔（`stationsHarbor.ts:83`）、④烟囱（`stationsHarbor.ts:181`）、⑥台地（`stationTower.ts:95`）；`ry` = 跨街索道 span（`city.ts:187`，`ry = ang`）；其余 17 处几何确实轴对齐 → `rect` / `ry = 0`。
- **覆盖扩展**（探索已核：树与流动体全无影）：`tree()`（`terrain.ts:487-496`）内加一次 `k.shadow(..., 'circle')` 覆盖全部树；流动体（`makeShip` / `makeTruck` / `makeCabin` / `walkers` / `boats` / 站内机构）各补一个**动态**影实例（形状按类型：船 = 椭圆、车 = 圆角矩形、吊厢 / 小人 = 圆）。
- **承载**：静态投影与动态投影各走 `InstancedMesh`，按形状分 `rect` / `circle` → 最多 4 个 draw call（现状是 22 个独立 mesh）。每帧只写 instance matrix（transform 写，与现状口径一致）+ 1 个 `shadowMat.opacity`（现状已写）。
- **方向**：instance matrix 带 `rotation.y` = 光方位角（+ caster 自身 `ry`）。`applyHour` 的伸长算法 MUST 改为**在本地轴上投影**（探索警告：现算法沿世界轴算 `ex = dx*h, ez = dz*h` 并 `scale.set(w+|ex|, d+|ez|)`，带 `ry` 的条状影会朝错方向拉长）。
- **柔边**：几何带**顶点 alpha 渐隐环**（内圈 1 → 外圈 0；`color` 属性 itemSize 4 → `USE_COLOR_ALPHA`），`shadowMat` 加 `vertexColors: true`；**零贴图**，材质仍 1 份。
- **分层**：按 caster 高度 `h` 分档偏移（沿用现状 `h` 乘子）。**不做「越高越淡」**——per-seed 材质会新增 22 次 / 帧材质写，撞预算口径。
- **接触阴影**（`flush.ts:148-158`，外扩 0.3 的合并方片）：`circle` 形状跳过、`ry` 形状同步旋转（否则方片会从圆影四角露出来）。
- **取舍**：不上 shadow map（预算 + arm64）；柔边不用贴图、不用 shader（顶点 alpha 足够）。

### D3. 背光透光：unlit 材质注入透光项（只加不减，不等于方向光）

- **结论**：给共享 Basic 材质（`matOf`，`geometry.ts:282-320`）挂 `onBeforeCompile`，用几何已有的逐面 `normal` 属性算 `max(0, dot(-N, uSunDir)) × uTransmit × uTransmitColor`，加到片元颜色上。`uSunDir` 每帧写（**带 diff 守卫、单独记账**），其余 uniform 静态。
- **约束**：**只提亮背光面，不改变受光面**——不产生明暗交界，因此不等于方向光；强度 ≤ 0.08；色为纸色略提饱和的暖白；**MUST NOT 换色相**（橙 / 紫两轮都试过，破坏平涂）。
- **坑（探索已核）**：`win` / `winLit` 材质已挂 `bindStationBody` 的 `onBeforeCompile` + `customProgramCacheKey`（`geometry.ts:337-349`）。**第二条赋值会覆盖站级停机逻辑** → MUST 在 `patchStation` 的注入串插槽里追加，并同步扩展 `customProgramCacheKey`。

### D4. 灯会亮：不需要 emissive，用材质色过 bloom 阈值

- **结论**：第一轮「自发光必须走 `emissive`」的前提（受光材质夜里跟着主光变暗、bloom 抓不到）**随 Lambert 一起消失**——unlit 下窗灯 / 路灯 / 炉火 / 霓虹 / 信标本来就是改材质色（`dayNight.ts:329-336` 等），灯本来就亮。
- **过阈值**：夜间把这些角色的色值乘 boost（线性值可 > 1，由 composer 的 `HalfFloatType` 承接）；起点用原型的 2.6，实现期在真实场景定。写入仍走 `applyHour` 既有材质色写入口径（**不新增写**）。
- **不动物**：存量 47 个加色光晕贴片（`flush.ts:141-164`）沿用（spec：光晕贴片只减不增）。

### D5. 窗灯柔边：多圈四边形 + 新调色板角色（零 shader）

- **结论**（探索已核：全场景零 UV）：玻璃 quad 拆成**中心 quad**（role 不变）+ 1~2 圈**边框 quad**（新 role `winLitEdge`，`PAL` 给更暗值、kind 仍登记 `'winLit'` 让 `applyHour` 照旧动画）。零 shader、不碰 `pushTri` / `quad` / `pushQuadFacing` 的绕序、不与停机注入冲突。
- **取舍**：边是 2~3 档台阶而不是渐变——纸雕本来就没有渐变；代价是每窗多 6~18 顶点（数百扇窗，在 12 万三角形预算内）。
- **记账**：新 role 会让 `applyHour` 多写 1~2 个材质色 → 属预算口径的**新增写**，MUST 记入 `review.md`；**若记账口径不允许，退回路线 1**（`Bucket` 加 `aux` 属性 + 在 `patchStation` 注入串追加柔边 shader）。

### D6. 后期只留 bloom（暗角 / 颗粒 / 色调曲线不实现）

- **结论**：用已在依赖里的 `postprocessing` 建 composer，**只挂 `BloomEffect`**（高 `luminanceThreshold`，只抓灯，不抓平涂墙面）；composer **全分辨率** + `HalfFloatType` + `multisampling 0`，bloom 自身 `mipmapBlur`（半分辨率会糊掉 1px 墨线）。
- **自适应降级**（实现期按 Windows 实测校准）：`SLOW_MS 22` / `FAST_MS 15` / 窗口 45 帧；顺序 bloom 淡出 → DPR 2 → 1.5 → 1，每级至少隔一个窗口；恢复需连续 2 个窗口达标；300ms 淡入淡出；只在 composer 开着、页面可见、时钟播放时累计样本。**降级只动后期，不动场景**。
- **落点**：`sceneRuntime.ts:171`（`renderer.render` → `composer.render`）、`sceneRuntime.ts:140`（resize 同步 composer）、新增 `front/app/features/home/scene/post.ts`；范本 `front/app/features/tags/components/detective-wall/WallPostProcessing.ts`。WebGL 上下文恢复 MUST 重建 composer，不缓存旧 FBO。

### D7. 黄金时刻：保留第一轮 D8（时间映射 + 表重标 + 测试同步）

- **结论**：黄昏 / 黎明占比从约 2% 拉到 ≥ 15%，靠改 `sunDirection()`（`dayNight.ts:132`）的时间映射（地平线附近约 6:00–8:53 / 15:07–18:00 以 1/9 斜率慢走，其余段补回；6:00 / 18:00 仍是地平线、正午仍最高）；`SKY` / `TINT` / `WATER` 按新映射重标色值。`clock.ts` 的 live / demo / frozen 三模式不动。
- **代价（已接受）**：8:53–9:30 太阳从 6° 跳到 28.7°；全夜从 21:00 才开始（现状 19:00）。实现期若跳变在演示模式下肉眼可察，可把慢走段再切细一档，但 MUST NOT 回到 2%。
- **必红测试**：`dayNight.test.ts:12-96`（锁 tint 0.25/0.32/0.54、15:00 / 17:30 / 21:30 三态、`-0.10/0.16` 阈值、13.8 中点插值、10.0 = 9→12 段 1/3、24h 回绕、`sunDirection` 归一化）MUST 同步更新。

### D8. 每帧写护栏：三类写分开记账

- **材质 / 顶点色写**：保持 **0 增量**（唯一例外是 D5 的 `winLitEdge` +1~2，记入 review；若不允许走 D5 的退回路线）。
- **uniform 写**（透光 `uSunDir`、bloom 参数）：MUST 带 diff 守卫（时刻变化 < 阈值或状态未翻转则不写），单独记账。
- **实例矩阵写**（投影 InstancedMesh）：本 change **会超过**原独立 mesh 的更新数（22 → 22 + 树 + 流动体），属 spec「实例矩阵缓冲写」口径需要**显式开口**的例外：每帧更新实例数、上传次数与字节数 MUST 记入 `review.md`；停机与脉搏 MUST NOT 新增实例矩阵写。

### D9. 墨线、合批、几何语义、流动体造型不动

- **结论**：墨线（`EdgesGeometry(g, 28)` + 单条 `LineSegments`）、按 `role|station` 的合批桶、流动体造型与路段语义全部保持现状。**假影几何重做**（D2），但 MUST 保持零贴图、不上 shadow map。

### D10. 切 A 后的色板与明度复核

- **结论**：切 `'A'` 后 `PAL` 生效、不再用 `PAL_B` → 整体明度会变。实现期 MUST 在**真实首页场景**上核三条既有美术底线（夜景明度分层、黄昏 17:30–18:30 山与天空 |ΔL| ≥ 40、晨昏可分辨）与整体观感；必要时在 `scene/palette.ts` 内微调（场景色留在场景内，MUST NOT 进 `standard/frontend/theming.md`）。
- **取舍**：不在原型里判——两轮都栽在「原型只有几栋楼、看不出海 / 天 / 远山 / 墨线的整体关系」。

## 核心逻辑（伪代码）

```ts
// ── 投影契约（扩 GeoKit.shadow）──
type ShadowShape = 'rect' | 'circle'
interface ShadowSeed { x: number; z: number; w: number; d: number; h: number; shape: ShadowShape; ry: number }

// ── 1. 每帧算投影实例矩阵（只写 instance matrix + 1 个 opacity）──
function updateShadowInstances(seeds: ShadowSeed[], sunDir: Vec3, night: number) {
  const l = Math.hypot(sunDir.x, sunDir.z) || 1
  const reach = lerp(0.16, lerp(1.02, 0.42, smoothstep(0, 0.8, sunDir.y)), smoothstep(-0.19, 0, sunDir.y)) / l
  const az = Math.atan2(-sunDir.x, -sunDir.z)        // 影子的方位角（背光方向）
  for (const s of seeds) {
    const len = reach * s.h                           // 分层：越高偏移越大（沿用 h 乘子）
    // 本地轴投影：带 ry 的条状影不能沿世界轴伸长
    const m = composeMatrix(
      position(s.x - Math.sin(az) * len / 2, groundY(s.x, s.z) + 0.11, s.z - Math.cos(az) * len / 2),
      rotationY(az + s.ry),
      scale(s.w, 1, s.d + len)                        // 沿影方向拉长
    )
    shadowMesh[s.shape].setMatrixAt(s.index, m)
  }
  shadowMesh.rect.instanceMatrix.needsUpdate = true
  shadowMesh.circle.instanceMatrix.needsUpdate = true
  shadowMat.opacity = lerp(0.11, 0.46, night)         // 现状已有的一处写
}

// ── 2. 背光透光（只加不减，不是方向光）──
// Basic 材质的 onBeforeCompile：win/winLit MUST 走 patchStation 的注入插槽追加，不新挂第二条
// fragment: float back = max(0.0, dot(-normalize(vNormal), uSunDir));
//           diffuseColor.rgb += back * uTransmit * uTransmitColor;   // uTransmit ≤ 0.08，暖白

// ── 3. 灯过 bloom 阈值（不需要 emissive）──
// applyHour 既有写入口径：winLit / lamp / ember / neon / screen / beacon 夜间色值 × boost（>1）
// composer: HalfFloatType + 全分辨率 + 只挂 BloomEffect（mipmapBlur，高阈值）
```

## 可量化断言

| 断言 | 判据 |
| --- | --- |
| 全场景**无方向光**（`scene` 里 0 个 DirectionalLight / AmbientLight / PointLight） | 运行时读 `scene.children` |
| 平涂保持干净：墙面无噪声斑驳、受光 / 背光面**不换色相** | 近景截图 + 用户看图判词 |
| 投影方向与时刻一致、**带旋转**（不再只沿世界轴伸缩） | 8:00 / 12:00 / 17:30 三时刻截图：影朝背光方向 |
| 树与流动体**有落地影** | 同机位截图：树 / 车 / 船脚下有影 |
| 投影柔边 + 零贴图 | 近景截图 + 材质无 `map` |
| 透光 ≤ 0.08 且只提亮背光面 | 注入 uniform 读数 + 截图 |
| 灯会亮且柔：窗灯 / 路灯 / 炉火过 bloom 阈值，平涂墙面不进阈值区 | 21:30 与 12:00 对照截图 |
| 后期只有 bloom（无暗角 / 颗粒 / 色调曲线） | `post.ts` 效果列表 + 截图 |
| 黄昏 / 黎明占比 ≥ 15% | 48 个半点采样按 `nightFactor` 0.1–0.5 分档（第一轮原型实测 16.7%，需在真实场景重测） |
| 夜景明度分层：城镇带 > 海面 > 天空 > 远山 | 21:30 截图像素取样 |
| 黄昏 17:30–18:30 山与天空 \|ΔL\| ≥ 40（hillFar ≥ 30） | 截图像素取样（切 A 后 MUST 重测） |
| 6:00 与 18:00 可分辨 | 表算 L* + 截图 |
| draw call ≤ 600（含 composer 全屏 pass）、三角形 ≤ 120k | Windows 实机 `renderer.info` 读数 |
| 每帧材质 / 顶点色写 0 增量（例外：D5 的 +1~2 记入 review） | 写计数 |
| uniform 写仅在时刻变化 ≥ 阈值或状态翻转时发生 | diff 守卫计数 |
| 实例矩阵写单列记账 | `review.md` 记实例数 / 上传次数 / 字节数 |
| 4K 帧时间中位数 ≤ 16.7ms，且无持续 > 50ms | **MUST 在 Windows 实机测**（不变量 15） |

## Risks / Trade-offs

- **切 A 的明度跳变**：`PAL` 生效 + `setQuayFill` 失效 → 整体明度与远景岸壁亮度都变。缓解：D10 强制在真实场景核三条底线，必要时在 `palette.ts` 内微调。
- **投影实例数暴涨**：树（数十棵）+ 流动体全部补影 → instance matrix 每帧写明显增加。缓解：走 InstancedMesh（draw call 不增）；写字节数记入 review；若实测帧时间吃紧，先砍流动体影（保留树与站体）。
- **窗灯柔边撞预算口径**：`winLitEdge` 新 role = +1~2 次 / 帧材质色写。缓解：D5 已备退回路线（aux 属性 + shader）。
- **透光注入撞停机注入**：`win` / `winLit` 已有 `bindStationBody` 的 `onBeforeCompile`，第二条赋值会覆盖停机去饱和。缓解：D3 明确走 `patchStation` 插槽追加 + 同步 `customProgramCacheKey`。
- **bloom 误抓平涂墙面**：阈值定低了整面墙发光 → 实现期在真实场景用 12:00 / 21:30 对照定阈值。
- **树莓派后期开销**：4K 帧时间只在 Windows 验收（不变量 15），但树莓派是日常访问环境 → 自适应降级 + 降级只动后期；不承诺帧率。
- **composer 与上下文恢复**：`sceneRuntime` 已有 WebGL 上下文恢复路径，composer 需随之重建，不能缓存旧 FBO。

## Migration Plan

- 无数据迁移、无后端改动、无配置变更。
- **规格**：`openspec/specs/home-pipeline-map/spec.md` delta 改写三条 MODIFIED——①「渲染栈」的灯随时刻驱动段改为纸层投影随时刻驱动；②「场景美术三尺度底线」的纸感 / 自发光 / 镜头后期三段改写；③「场景美术性能约束」的 bloom 禁令作废（只留 bloom）、实例矩阵记账开口、落地影口径改写。
- **文档**：`docs/reference/flow/home-pipeline.md` 不变量 13 / 14 / 15 措辞（投影与后期 uniform 写入带变更检测、单独记账；实例矩阵写开口；红线 15 不变）。
- **测试**：`dayNight.test.ts` 锁定值同步更新（D7）；其余按影响包跑（仓内无材质 / 灯 / 假影几何断言）。

## Open Questions

- 窗灯柔边的新 role 材质写（+1~2 / 帧）记账是否被接受？不接受就走 D5 退回路线。
- 流动体影的形状：船 = 椭圆、车 = 圆角矩形、吊厢 / 小人 = 圆——是否需要在 `InstancedMesh` 之外单开一个圆角矩形几何？
- 切 A 后是否需要微调 `PAL`（D10）——看真实场景观感再定，不预先改色。
- `style 'B'` 死路径（`styles` / `setStyle` / `stationLambert` / `PAL_B` / `setQuayFill`）的清理：本 change 不动，另议。

## 撤销映射（2026-12-09，可追溯）

| 第一轮决策 | 状态 | 取代者 |
| --- | --- | --- |
| D1 灯句柄出门（`FlushResult` / `DayNightCtx` 扩灯） | 撤销 | D1（切 A，不建灯） |
| D2 主光接太阳 / 月亮方向、仰角 25–30° | 撤销 | D2（投影方向跟太阳） |
| D3 光比拉开 + 冷暖分离（`LIGHTS` 表） | 撤销 | D10（整屏调色复核） |
| D4 轮廓光 | 撤销 | —（纸层投影 + 透光负责剥边） |
| D5 动件改受光（`partMat` → Lambert） | 撤销 | D2（动件补落地影） |
| D6 纸感走 Lambert 注入（噪声 / 透光 / 半兰伯特） | 前半撤销；「自发光走 emissive」的前提消失 | D3（unlit 透光）+ D4（材质色过阈值）+ D5（窗灯柔边） |
| D7 轻量后期（bloom + 暗角 + 颗粒 + 色调） | 收窄 | D6（只留 bloom） |
| D8 黄金时刻时间映射 | **保留** | D7 |
| D9 每帧写护栏 | **保留并细化** | D8 |
| D10 墨线 / 假影贴片 / 合批不动 | 部分撤销（假影重做） | D2 + D9 |
