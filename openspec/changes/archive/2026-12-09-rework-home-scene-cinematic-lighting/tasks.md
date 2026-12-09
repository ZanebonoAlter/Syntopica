<!-- 2026-12-09 暂缓：本轮按「纸雕灯箱」重写的内容前提错误（真实场景是有厚度的低多边形微缩，不是纸箱），已作废；用户判定光影不是主因（U6：地形高低排布 + 建筑间距），先做布局 change（U7），本 change 待布局定后重评。 -->
> 权威源 = `design.md` D1–D10 + `ui-design.md`（纸雕灯箱方向）+ `explore-findings.md`（真实场景事实）。实现时直接按本节执行；若发现与 delta / `design.md` 冲突，停下报主线程。
> **方向已修订（2026-12-09）**：第一轮的「方向光 / 光比 / 轮廓光 / 动件受光 / 纸纹注入 / 暗角颗粒色调」全部撤销；本节是纸雕灯箱方向的任务。视觉验证**在真实首页场景上做**（intent U5），不再用 `ui-prototype/`。

## 0. 前置：用户批准后才可开工 → G1 G2 G3

- [ ] 0.1 `ui-design.md` 的 `<!-- ui-approval: pending -->` 由**用户对话明确批准**后改为 `approved`；未批准前 `ui-design-gate` 会硬拦实现派发与项目代码写入（逃生口 `UI_DESIGN_GATE_BYPASS=1` 仅显式留痕使用）—— 验证：marker 值 + 用户批准原话记入 `review.md`。
- [ ] 0.2 取**改造前基线截图**（真实首页场景，`bash scripts/dev/start-dev.sh` 或已部署的静态托管）：21:30 / 17:30 / 12:00 × `r=44` / `r=165` / `r=330` 存 `ui-verification/`，作为后续对照与三条底线回退的基线 —— 验证：截图路径入 `ui-verification/report.md`；基线里记录现状是 `style 'B'`（Lambert + 两盏静态灯 + 22 块不旋转矩形影）。

## 1. 撤方向光：style 切回 `'A'`（unlit）→ G1 G2

- [ ] 1.1 `buildCity.ts:256` 的硬编码 `style` 从 `'B'` 改 `'A'`；确认 `flush.ts:121-131` 不再创建 key / ambient（`scene` 里 DirectionalLight / AmbientLight / PointLight 数为 0）；**不扩** `FlushResult` / `DayNightCtx` 的灯句柄 —— 验证：运行时读 `scene.children` 灯数为 0；`pnpm lint` 绿。
- [ ] 1.2 核 `PAL` 生效后的明度变化与 `setQuayFill`（`flush.ts:34-45`）失效的影响：整体是否过亮 / 远景岸壁暗面是否掉档；必要时在 `scene/palette.ts` 内微调（**场景色留在场景内，MUST NOT 进 `theming.md`**）—— 验证：与 0.2 基线同机位对照；调整项与理由记入 `review.md`。
- [ ] 1.3 `styles` / `setStyle` / `stationLambert` / `PAL_B` / `setQuayFill` **保留不动**（切 A 后成死路径，清理另议）—— 验证：`git diff` 里这些符号零改动。

## 2. 纸层错位投影 → G1

- [ ] 2.1 扩投影契约：`GeoKit.shadow(x, z, w, d, h, shape?: 'rect' | 'circle', ry?: number)`（`geometry.ts:870`），`ShadowSeed`（`geometry.ts:39-45`）/ `ShadowDef`（`dayNight.ts:191-199`）同步扩字段 —— 验证：类型检查绿；现有 22 个调用点不传参时行为不变。
- [ ] 2.2 补形状与旋转：`circle` = ⑩八角报刊亭（`stationsTown.ts:247`）、①灯塔（`stationsHarbor.ts:83`）、④烟囱（`stationsHarbor.ts:181`）、⑥台地（`stationTower.ts:95`）；`ry = ang` = 跨街索道 span（`city.ts:187`）；其余 17 处保持 `rect` / `ry = 0` —— 验证：这些 caster 的影不再是方片（同机位截图）。
- [ ] 2.3 覆盖扩展：`tree()`（`terrain.ts:487-496`）内加一次 `k.shadow(..., 'circle')` 覆盖全部树；流动体（`makeShip` / `makeTruck` / `makeCabin` / `walkers` / `boats` / 站内机构）各补一个**动态**影实例（船 = 椭圆、车 = 圆角矩形、吊厢 / 小人 = 圆），随动件每帧跟地 —— 验证：同机位截图里树 / 车 / 船脚下都有影；动件移动时影跟随。
- [ ] 2.4 承载改 `InstancedMesh`：静态投影与动态投影按形状分 `rect` / `circle`（最多 4 个 draw call，替代现状 22 个独立 mesh）；每帧只写 instance matrix + 1 个 `shadowMat.opacity` —— 验证：`renderer.info` 读数入 `review.md`；实例数 / 上传次数 / 字节数单列记账（spec 已开口）。
- [ ] 2.5 方向修正：instance matrix 带 `rotation.y` = 光方位角（+ caster 自身 `ry`）；`applyHour`（`dayNight.ts:377-388`）的伸长算法改为**在本地轴上投影**（现算法沿世界轴算 `ex = dx*h, ez = dz*h`，带 `ry` 的条状影会朝错方向拉长）—— 验证：8:00 / 12:00 / 17:30 三时刻截图，影朝背光方向且随时刻转向。
- [ ] 2.6 柔边：几何带**顶点 alpha 渐隐环**（内圈 1 → 外圈 0，`color` 属性 itemSize 4 → `USE_COLOR_ALPHA`），`shadowMat` 加 `vertexColors: true`；**零贴图**、材质仍 1 份 —— 验证：近景截图看得到柔边；材质无 `map`。
- [ ] 2.7 分层：按 caster 高度 `h` 分档偏移（沿用现状 `h` 乘子）；**不做「越高越淡」**（per-seed 材质会新增 22 次 / 帧材质写）—— 验证：高层纸的影偏移更大（截图可读）。
- [ ] 2.8 接触阴影（`flush.ts:148-158` 外扩 0.3 的合并方片）：`circle` 形状跳过、`ry` 形状同步旋转 —— 验证：圆影四角不露方片。
- [ ] 2.9 确认**不上 shadow map**（`renderer.shadowMap.enabled === false`）—— 验证：运行时读数入 `review.md`。

## 3. 背光透光 → G2

- [ ] 3.1 给共享 Basic 材质（`matOf`，`geometry.ts:282-320`）挂 `onBeforeCompile`：用几何已有的逐面 `normal` 算 `max(0, dot(-N, uSunDir)) × uTransmit × uTransmitColor` 加到片元颜色；`uTransmit ≤ 0.08`、色为纸色略提饱和的暖白；**只提亮背光面、不改变受光面、不换色相** —— 验证：近景截图；注入 uniform 读数入 `review.md`。
- [ ] 3.2 `win` / `winLit` 材质已挂 `bindStationBody` 的 `onBeforeCompile` + `customProgramCacheKey`（`geometry.ts:337-349`）→ 透光注入 MUST 走 `patchStation` 的注入串插槽**追加**，并同步扩展 `customProgramCacheKey`；**MUST NOT 新挂第二条 `onBeforeCompile` 赋值**（会覆盖站级停机去饱和）—— 验证：停机站仍去饱和 / 熄灯（跑一次停机态截图）。
- [ ] 3.3 `uSunDir` 每帧写 MUST 带 diff 守卫（时刻变化 < 阈值或状态未翻转则不写），单独记账 —— 验证：写计数入 `review.md`。

## 4. 灯会亮 + 窗灯柔边 → G2

- [ ] 4.1 夜间把 `winLit` / `lamp` / `ember` / `neon` / `screen` / `beacon` 的材质色乘 boost（线性值可 > 1，起点用原型的 2.6，实现期在真实场景定）以过辉光阈值；写入仍走 `applyHour` 既有材质色写入口径（**不新增写**）；**不引入 `emissive`**（unlit 下窗灯本来就亮）—— 验证：21:30 截图灯有辉光；写计数不增。
- [ ] 4.2 窗灯柔边（零 UV 现状）：玻璃 quad 拆成中心 quad（role 不变）+ 1~2 圈边框 quad（新 role `winLitEdge`，`PAL` 给更暗值、kind 仍登记 `'winLit'` 让 `applyHour` 照旧动画）—— 验证：近景窗灯边缘是台阶渐隐而不是死色方块；三角形增量入 `review.md`。
- [ ] 4.3 记账与退回：新 role 会让 `applyHour` 多写 1~2 个材质色 → MUST 记入 `review.md`；**若记账口径不接受，退回路线 1**（`Bucket` 加 `aux` 属性 + 在 `patchStation` 注入串追加柔边 shader）—— 验证：`review.md` 写明走了哪条路线与理由。
- [ ] 4.4 存量 47 个加色光晕贴片（`flush.ts:141-164`）**沿用不动**（spec：光晕只减不增）—— 验证：`git diff` 里 `glowMat` / 贴片数量零增量。

## 5. 后期只留 bloom + 自适应降级 → G2 G3

- [ ] 5.1 新增 `front/app/features/home/scene/post.ts`：composer **全分辨率** + `HalfFloatType` + `multisampling 0`，**只挂 `BloomEffect`**（高 `luminanceThreshold` 只抓灯、`mipmapBlur`）；**MUST NOT 加暗角 / 颗粒 / 色调曲线** —— 验证：效果列表只有 bloom；12:00 平涂墙面不进阈值区、21:30 只有灯有辉光。
- [ ] 5.2 `sceneRuntime.ts:171` 改 `composer.render`、`:140` resize 同步 composer；WebGL 上下文恢复 MUST 重建 composer（不缓存旧 FBO）—— 验证：`useHomeScene.test.ts:390` 的上下文恢复用例仍绿。
- [ ] 5.3 自适应降级：bloom 淡出 → DPR 2 → 1.5 → 1（300ms 淡入淡出；`SLOW_MS 22` / `FAST_MS 15` / 窗口 45 帧，恢复需连续 2 窗口；实现期按 Windows 实测校准）；**只动后期不动场景** —— 验证：降级 / 恢复无可见跳变（录屏或连续截图）。
- [ ] 5.4 半分辨率会糊掉 1px 墨线——确认 composer 是全分辨率 —— 验证：近景墨线连续不断。

## 6. 黄金时刻：太阳时间映射 → G3

- [ ] 6.1 改 `sunDirection()`（`dayNight.ts:132`）的时间映射：地平线附近约 6:00–8:53 / 15:07–18:00 以 1/9 斜率慢走，其余段补回；6:00 / 18:00 仍是地平线、正午仍最高 —— 验证：48 个半点采样按 `nightFactor` 0.1–0.5 分档占比 ≥ 15%（第一轮原型实测 16.7%）。
- [ ] 6.2 按新映射重标 `SKY` / `TINT` / `WATER`（`dayNight.ts:19/34/50`）；`clock.ts` 三模式（live / demo / frozen）与播放 / 暂停语义不动 —— 验证：三条既有美术底线不回退（见 9.1）。
- [ ] 6.3 同步更新 `dayNight.test.ts:12-96` 锁定值（tint 0.25/0.32/0.54、15:00 / 17:30 / 21:30 三态、`-0.10/0.16` 阈值、13.8 中点插值、10.0 = 9→12 段 1/3、24h 回绕、`sunDirection` 归一化）—— 验证：`cd front && pnpm test:unit dayNight --maxWorkers=2` 全绿（参数不带 `--`）。
- [ ] 6.4 8:53–9:30 的仰角跳变（6° → 28.7°）在演示模式下是否肉眼可察；可察则把慢走段再切细一档，但 MUST NOT 回到 2% —— 验证：演示模式跑一昼夜观察；结论入 `review.md`。

## 7. Review → G1 G2 G3

- [ ] 7.1 派 `code-review` 子线程审实现：契约对不对（`design.md` D1–D10 + delta spec 逐条）、实现有没有兑现契约（重点抓「写了但没生效」：透光注入是否真在跑、`winLitEdge` 是否真被 `applyHour` 动画、投影 rotation 是否真随时刻转、降级是否真只动后期）、跨模块一致性（`flush.ts` / `dayNight.ts` / `geometry.ts` / `sceneRuntime.ts` / `post.ts`）—— 验证：审出的问题逐条修或附理由；结论入 `review.md`。
- [ ] 7.2 派 `ui-review` 子线程审界面：四态 / 交互 / 双视口 / 设计质量四项 / 与 `ui-design.md` 契约对照（截图证据由 `impl-light` 产出）—— 验证：结论入 `ui-verification/report.md`。

## 8. 测试 → G1 G2 G3

- [ ] 8.1 白盒用例用完即弃，永久业务测试只留 API 主线与真实 bug 回归（守 `standard/shared/test-design.md`）：保留黄金时刻占比、`dayNight.test.ts` 新锁定值、投影方向与时刻一致、降级状态机、`winLitEdge` 动画口径 —— 验证：`cd front && pnpm test:unit dayNight useHomeScene movers sceneRuntime post --maxWorkers=2` 全绿；测试文件清单与保留理由记入 `review.md`。
- [ ] 8.2 `pnpm exec nuxi typecheck`、`pnpm lint` 全绿 —— 验证：命令与结果入 `review.md`。

## 9. UI 验收 → G1 G2 G3

<!-- ui-verification: required -->

- [ ] 9.1 派 `impl-light` 截图取证（真实首页场景，改造前 / 后 × 21:30 / 17:30–18:30 / 12:00 × `r=44` / `r=165` / `r=330`）：纸层投影方向与层叠、平涂干净、背光透光、树 / 车 / 船有影、灯会亮且柔、后期只有辉光、黄昏长影 —— 验证：截图入 `ui-verification/`；三条既有美术底线像素取样（夜景明度分层、17:30–18:30 山与天空 |ΔL| ≥ 40、6:00 与 18:00 可分辨）逐条记数；逐条对照 `ui-design.md` Acceptance 打勾。
- [ ] 9.2 派 `ui-review` 子线程审：整场景**不割裂**（天 / 海 / 远山 / 墨线 / 假影 / 建筑 / 动件同一套风格）、辉光只抓灯、后期无滤镜感、降级淡出无跳变、暂停静帧站得住、切换产品主题 3D 配色不变 —— 验证：`ui-verification/report.md` 记录判读与截图。
- [ ] 9.3 **人工项｜Windows 4K**：由用户在 Windows 实机用 4K 浏览器打开产品默认机位，连续采样 60 帧，记浏览器、分辨率、缩放、实际绘制尺寸、中位数、最大值和 >50ms 连续情况；同时记录 draw call（含 composer pass）/ 三角形 / 写计数与降级是否触发 —— 验证：中位数 ≤ 16.7ms 且无持续 > 50ms；**树莓派 headless / 软件渲染数据不可代签**；未实测在 `ui-verification/report.md` 标未覆盖，不报 G3 已到。
- [ ] 9.4 **人工项｜树莓派**：在树莓派 arm64 浏览器打开静态托管首页 —— 验证：`ui-verification/report.md` 记录加载完成、点站一次与拖拽相机一次均有响应；只承诺能加载完成并可交互，不把帧率作为通过条件；记录降级是否触发（触发了也算通过）。

## 10. 文档 → G3

<!-- doc-impact: flow, standard -->

- [ ] 10.1 更新 `docs/reference/flow/home-pipeline.md`：不变量 13（海面渐变走 shader uniform）措辞补「投影 / 透光 / 辉光 uniform 写入带变更检测、单独记账」；不变量 14 的预算表补「draw call 含 composer 全屏 pass」「投影实例矩阵写单列记账（开口）」「后期只有辉光、可降级」「不上 shadow map / 不换 PBR / 无方向光」；**不变量 15「树莓派只验加载完成 + 可交互、不承诺帧率」口径不变**；代码入口补 `scene/post.ts` —— 验证：对照 diff 逐条核对；场景色不进 `theming.md`。
- [ ] 10.2 归档时在 `docs/reference/flow/home-pipeline.md`「变更溯源」补本 change 一行 —— 验证：链接指向实际 `openspec/changes/archive/<日期>-rework-home-scene-cinematic-lighting/`；归档前不填虚构路径。

## 11. 验证 → G1 G2 G3

- [ ] 11.1 根目录运行 `bash scripts/harness/change-scope.sh --base HEAD` 确定影响包；在 `front/` 串行跑 `cd front && pnpm lint && pnpm exec nuxi typecheck`、8.1 的受影响文件单测（不加 `--`），最后单独 `cd front && pnpm build` —— 验证：命令与结果入 `review.md`；不跑全量单测，不把构建和浏览器并行。
- [ ] 11.2 逐项跑 `bash scripts/harness/check-tasks-tail.sh openspec/changes/rework-home-scene-cinematic-lighting`、`review-trace.sh`、`ui-verification-trace.sh`、`doc-impact.sh verify openspec/changes/rework-home-scene-cinematic-lighting`、`check-standards.sh --change rework-home-scene-cinematic-lighting` —— 验证：全部退出码 0（`doc-impact.sh verify` 接位置参数，不是 `--change`）。
- [ ] 11.3 `renderer.info` 读数：draw call（含 composer pass）≤ 600、三角形 ≤ 120k；状态未翻转且时刻未变时材质 / 顶点色写 0 增量（`winLitEdge` 例外已记账）、投影 / 透光 / 辉光 uniform 写 0；实例矩阵写单列记账 —— 验证：数值与测量条件入 `review.md`。
- [ ] 11.4 **部署静态产物**：`bash scripts/dev/deploy-frontend.sh`（日常访问走静态托管；别让用户打开页面还是旧版）—— 验证：健康检查通过；部署后同机位截图与 9.1 一致。
- [ ] 11.5 完工汇报单列「部署后影响 + 需要的操作」：用户能看见纸层投影（树 / 车 / 船也有影）、平涂更干净、灯会亮且柔、黄昏变长、**不再有方向光与暗角颗粒**；需要 `bash scripts/dev/deploy-frontend.sh` 铺静态产物；无迁移、无配置；Windows 4K 帧时间待用户实机补数 —— 验证：回报附实际命令与证据路径，未测或未达指标不得写「到了」。

### 目标对账

> 归档时逐条将「待判」改为「到了」或「没到」；「没到」注明原因与缺失证据。

- **G1**：待判 —— 纸层投影的方向与层叠可读（站体 / 树 / 流动体都有影、方向随时刻转、高层偏移更大）；场景无方向光。
- **G2**：待判 —— 平涂干净 + 透光 ≤ 0.08 且不换色相 + 窗灯柔边 + 零贴图；辉光只抓灯。
- **G3**：待判 —— 黄昏 / 黎明占比 ≥ 15%；三条既有美术底线不回退；预算 ≤ 600 / ≤ 120k / 写口径；**Windows 4K 帧时间（9.3 人工项）**；树莓派可加载可交互。

| 目标 | 覆盖任务 | 复标方式 |
| --- | --- | --- |
| G1 | 1.1、2.1–2.9、7.1–7.2、8.1、9.1–9.2、11.1–11.5 | 三时刻截图；投影方向对照；`renderer.info` |
| G2 | 1.1–1.3、3.1–3.3、4.1–4.4、5.1–5.4、7.1–7.2、8.1、9.1–9.2、11.1–11.5 | 近景截图；夜景辉光截图；材质 / program 核对 |
| G3 | 5.1–5.4、6.1–6.4、7.1–7.2、8.1–8.2、9.1–9.4、10.1–10.2、11.1–11.5 | 黄金时刻采样；三条底线像素取样；`renderer.info`；Windows / 树莓派人工项 |
