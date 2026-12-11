<!-- 2026-12-09 终止归档（最终决定，取代下方「暂缓待重评」）：经两轮光影小样 + 地形间距调研（姊妹 change rework-home-scene-terrain-and-spacing 同日一并终止），用户判定本轮首页场景整改方向整体无必要、投入产出低，决定不再实施，作为历史调研归档至 openspec/changes/archive/2026-12-09-rework-home-scene-cinematic-lighting/。本 change 零代码实现（tasks 0/44），specs/home-pipeline-map 的 MODIFIED delta 未生效、未同步主规格（openspec/specs/home-pipeline-map/spec.md 保持现状），仅作历史记录，勿据此开发。原「先做布局 change、布局定后重评光影」的前提，随 terrain-and-spacing 同步终止而失效。ui-prototype/shots 16 张截图已于归档前清理，仅留文字小样记录（见 ui-design.md）与可运行原型代码。 -->
<!-- 2026-12-09 暂缓：本轮按「纸雕灯箱」重写的内容前提错误（真实场景是有厚度的低多边形微缩，不是纸箱），已作废；用户判定光影不是主因（U6：地形高低排布 + 建筑间距），先做布局 change（U7），本 change 待布局定后重评。 -->
<!-- complexity: complex -->
<!-- ui-impact: major -->
<!-- constraint-domains: home-pipeline -->
<!-- intent: pinned -->
<!-- diagrams: full(纸雕灯箱的光影分层（纸层投影 / 透光 / 灯 / 整屏调色）与昼夜关键帧扇出到十几个渲染量；「哪个量每帧写、哪个量只在状态翻转时写」是预算红线的判据，光看文字容易漏掉，画出来才看得清) -->
<!-- ui-prototype-kind: historical(2026-12-09 用户拍板：视觉探索改在真实首页场景上做；ui-prototype/ 仅保留两轮小样作历史记录，不再迭代) -->

## Why

场景现在只有两盏**全天不动**的灯（key `#fff2d8` 0.72π 仰角 50.8°、ambient `#b9c8df` 0.38π，光比约 1.9:1），昼夜靠 `dayNight.ts` 三张关键帧表 + `applyHour()` 每帧改材质色与假影贴片实现。两个结构性问题：

- **昼夜分布**：关键帧表让深夜占 48%、白天 46%，**黄昏 / 黎明只有 2%**，最出片的时刻几乎看不到。
- **光影打架**：假落地影跟着太阳方向平移伸缩，Lambert 光照却固定从 `-x` 打过来 → 早晨 6:00–11:00 亮面与影向互相矛盾。

第一轮（方向光 + 光比 + 轮廓光 + 纸纹注入 + 轻量后期）与第二轮（阶梯受光 + 细纸纹 + 去橙透光 + 轮廓影）**都被用户否掉**（intent U3「风格割裂太严重」、U4「效果我看没啥差别」）。根因不是参数：

- 观感大头是**色板 + 构图 + 海天关系**，光照模型只改几个面的明度 / 色相，改不动整体印象；
- 两轮都只改**建筑与动件材质**，天 / 海 / 远山 / 墨线 / 假影还是平涂底子 → 局部风格不一致；
- 受光面与背光面**换色相**（橙 vs 紫）破坏平涂，纸模看着像塑料渲染。

用户拍板（intent U5）：场景定位 **「纸雕灯箱」**——平涂不变，**不靠方向光**，靠纸层错位投影 + 背光透光 + 窗灯柔光，昼夜走整屏调色；视觉探索**改在真实首页场景上做**。

## What Changes

**撤销**（第一轮 `design.md` D2 / D3 / D4 / D5 / D6 前半）

- 主光接太阳 / 月亮方向、仰角压到 25–30°；光比拉开与冷暖分离（新增 `LIGHTS` 表）；轮廓光；动件从 `MeshBasicMaterial` 改受光材质；纸纤维噪声 + 透光 + 半兰伯特的 Lambert 注入。

**保留**（第一轮已验证有效、与纸雕方向不冲突的部分）

- **黄金时刻**：改 `sunDirection()` 的时间映射拉长黄昏 / 黎明（原型实测 2.1% → 16.7%），`SKY` / `TINT` / `WATER` 按新映射重标；`clock.ts` 三模式不动。
- **自发光走材质 `emissive`**：受光材质夜里跟着暗、bloom 抓不到，必须走 `emissive` 灯才「亮」。
- **Bloom 只抓灯**（高阈值，不抓受光墙面）；composer 全分辨率（半分辨率会糊掉 1px 墨线）。
- **假影逐顶点贴地**（跨路缘 / 路肩不悬空）；灯与 uniform 写入带 diff 守卫（守不变量 14）。

**新做（纸雕灯箱）**

- **纸层错位投影**：假影从「包围盒矩形贴片」改成**按物体轮廓的投影**，柔边、按纸层高度分层、方向随时辰转；仍是单个 shadow mesh / 一条 draw call，零贴图。
- **背光透光**：背光面给一点透光（纸色略提饱和的暖白），不是死黑、不是换色相。
- **窗灯 / 路灯柔光**：发光面板做成「纸里透出来的光」（柔边 / 内渐变），不再是死黄方块。
- **整屏调色昼夜**：昼夜仍由关键帧表 + 灯亮起表达；**不做物理打光**。

**待用户确认的取舍**（批准 `ui-design.md` 时一并拍板）

- 暗角 / 颗粒 / 色调曲线是否全撤（它们属"滤镜感"，与平涂纸艺并列时是割裂来源之一；建议撤，只留 bloom）。

**BREAKING（规格级）**：现有 `home-pipeline-map`「场景美术性能约束」明令 **MUST NOT 引入全屏半透明层（雾片 / 霾 / bloom / 镜头光晕）**——本 change 仍需推翻该禁令（保留 bloom），delta spec 中改写并给出新预算口径（composer 全屏 pass 计入 draw call ≤ 600；bloom 高阈值只抓灯；必须可降级）。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `home-pipeline-map`: **场景美术性能约束**（放开 bloom 禁令 + 新增后期预算与降级口径，其余预算项不变）；**场景美术三尺度底线**（光影方向感改为「纸层投影的方向感与层叠」、纸感改为「平涂干净 + 透光 + 分层投影」、昼夜分层不变）；**渲染栈：three.js 动态加载、昼夜循环、自由相机**（太阳时间映射调整 + 整屏调色）

## Impact

- **前端**：`front/app/features/home/scene/**`（`flush.ts` 假影构建处与材质桶、`dayNight.ts` 的 `applyHour` 与关键帧表、`geometry.ts` 的 `faceFactor` / 材质、`buildCity.ts`、`sceneRuntime.ts`、`sky.ts`）+ 新增后期模块
- **依赖**：`postprocessing` 已在 `front/package.json`（侦探墙 `WallPostProcessing.ts` 在用），无需新增
- **规格**：`openspec/specs/home-pipeline-map/spec.md`（delta，含性能约束改写）
- **文档**：`docs/reference/flow/home-pipeline.md`（不变量 13 / 14 / 15 措辞：后期预算记账口径；红线 15「树莓派只验加载完成 + 可交互、不承诺帧率」不变）
- **测试**：`dayNight.test.ts` 锁定值需同步更新（当前锁 tint 0.25/0.32/0.54、15:00 / 17:30 / 21:30 三态、`-0.10/0.16` 阈值）；其余按影响包跑
- **原型**：`ui-prototype/` 两轮小样降级为**历史记录**（不再迭代、不再作为验收基线）；`index.html` 已带 `?look=storybook` 开关、默认仍是第一轮 after
- **预算**：draw call ≤ 600（含 composer 全屏 pass）、三角形 ≤ 120k、每帧材质 / 顶点色写仍为 0（uniform 写入加变更检测）；4K 帧时间在 Windows 实机验收
