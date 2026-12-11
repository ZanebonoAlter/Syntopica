
## 根因：渲染循环切标签页回来不渲染
<!-- goal: none -->

`front/app/features/home/scene/sceneRuntime.ts`：唯一 rAF 在 `frame()`（:113-127 帧首自调度）；`start()`（:259-265）设 wantRun=true；`stop()`（:267-271）清成 false；`onVisibility`（:240-246）回前台判 `if (wantRun) start()` 恒假 → 第一次切走后循环永不恢复（时钟/昼夜一起冻）。`start()` 只在 `useHomeScene.ts:135`（boot 后）与 `:153`（窄屏断点切回）被调。全前端无 webglcontextlost/restored 监听；WebGLRenderer 构造（:68-76）未开 preserveDrawingBuffer。无 KeepAlive（`app.vue:118`）。应用内阅读/日报层是 slot 绝对定位覆盖层（`HomeReadingLayer.vue:40-46`、`index.vue:98-110`），canvas 始终挂载循环不停；路由级离开才 `onScopeDispose → runtime.dispose()`（:303-331）并重建。`resize()` 容器为 0 直接 return（:99-103）。渲染用 `renderer.render(scene, camera)`（:125），无 composer。

**引用**：front/app/features/home/scene/sceneRuntime.ts:frame、front/app/features/home/scene/sceneRuntime.ts:onVisibility

<!-- pinned 2026-12-05T15:19:41Z -->

## 根因：地面穿模与箭头反向
<!-- goal: none -->

几何原样来自归档原型 `openspec/changes/archive/2026-12-05-add-home-pipeline-status-page/ui-prototype/coastal-daynight/index.html`。地面：`terrain.ts:27-45 ground()` 按 role 推三角形进 GeoKit → `flush.ts:20-32` 每 role 一个 Mesh；材质 `geometry.ts:131 MeshBasicMaterial({vertexColors:true})` 无 polygonOffset。高度真源 `terrain.ts:13-21 height(x,z)`（QUAY_Y=1.6/DECK_Y=4.0/TOWN_Y=6.0）；层间固定 y 抬升：草地0.02<地坪0.03<缝0.045<路面0.06<标线0.09（回流道0.07、路缘0.08、箭头0.1、落地影0.11）。相机 near=1/far=2600（`buildCity.ts:109`）。同高重叠（都 0.06）：`city.ts:160×164`、`160×166`、`161×166`、`162×166`、`167×164`；回流道 0.07 自重叠 `176×177`、`176×178`（箭头所在路段，截图路口斑驳即此）。坡带穿模元凶：草地 step 2（`city.ts:141/143`）vs 穿过它的路 step 1（`city.ts:164/166/266`），斜坡带 z∈[2,6]、z∈[-32,-26] 弦误差 ±0.17～0.22 远大于层差 0.04。道具半埋：`terrain.ts:115/119/126/138` lamp/tree/crateStack/plinth 底面用未抬升 height()，恒低 2～6cm，坡上叠加弦误差可达 ~20cm（`city.ts:219/221/230`）。其他遗留（本 change 不修）：`city.ts:186-187` shoulder 顶面与 mark 底面同为 4.10；height() 在 z=-26/-32 各 2 单位断点成土岗；R1 港前路 `city.ts:167` 悬在港池洞 `city.ts:139` 上无桥体，池沿压顶 `city.ts:147` top=1.76 高于路面。箭头：`terrain.ts:59-83 chevrons()`，:76-79 两翼在 +dir、尖点 `c - dir*s*0.6` 在 -dir → 永远反向；调用 `city.ts:181-183` 三条（回流道 ⑩→⑨→①）。车流方向来自 `movers.ts:109` trunk 曲线（u 递增，`animate.ts:66-69`），与箭头折线不同源、写了两份；token 是立方体不显朝向。三角形绕序朝 +y 可见，不是背面剔除；无 -1/lookAt 翻转。

**引用**：front/app/features/home/scene/terrain.ts:ground、front/app/features/home/scene/terrain.ts:chevrons、front/app/features/home/scene/city.ts:roads、front/app/features/home/scene/geometry.ts:material

<!-- pinned 2026-12-05T15:19:41Z -->

## 根因：时钟硬编码与首页 DOM 未接主题
<!-- goal: none -->

时钟：`scene/clock.ts:3 DAY_SECONDS=96`、`:4 INITIAL_HOUR=16.8`、`:17-19 createClock()` 直接返回，全 home 目录无 `new Date()` 作时间源（唯一一处在 `useHomeMapData.ts:234` 是数据时间戳）。入口 `useHomeScene.ts:48 createClock(reduced.value!=='reduce')`；首帧前初值 `buildCity.ts:286 applyHour(INITIAL_HOUR)`。消费方：`sceneRuntime.ts:122 → dayNight.ts:251 applyHour()` 驱动天空/水面/雾/太阳/月亮/星星/全部注册材质（:288-329）/灯晕/灯塔束(:331)/落地影(:332-345)；动效读 `dayNight.night/tint`（`buildCity.ts:229-233 → animate.ts:19`）；DOM 时钟 `HomeControlBar.vue:39-46` 显示场景小时。控件：播放/暂停 `:70-76`，时间轴 `:77-81`（0–24，拖动强制暂停 `clock.ts:27-30`）。`nuxt.config.ts:4 ssr:false`，可直接读 Date。主题：徽章是纯 DOM AppButton（`HomeBadgesLayer.vue:140-152`，每帧 transform 跟投影），非 CSS2D/Sprite。写死色值位置——`HomeBadgesLayer.vue:175-184`（底 #f6f1e7f2、字 #1c2128、琥珀 #f1d9a6/#9a6a18、选中 #b33737）、`HomeStationPanel.vue:344-379`（15 处硬编码、0 处 var(--color)）、`HomeMap.vue:281` 舞台底 #c7d9d7、`HomeTour.vue:147-151` 遮罩 #161b24b8。`HomeControlBar.vue:126-145` 自带 `--bar-*` 浅色变量 + `color-scheme:light`，仅 `:157` 非 map 主题才接 `var(--color-bg-base)`；`index.vue:96 :control-theme="overlayActive ? theme : 'map'"` 把未开内嵌层时的控制条钉死 map 浅色。主题载体 `html[data-theme]`（`useTheme.ts:31-36`）；token 清单见 `docs/reference/standard/frontend/theming.md`（--color-bg-elevated / --color-text-primary / --color-text-muted / --color-border-medium / --color-warning / --color-error 等）。`scene/` 目录 grep theme=0，颜色真源 `palette.ts` + `dayNight.ts:20-84` 关键帧表。现有测试：`scene/clock.test.ts`、`dayNight.test.ts`、`useHomeScene.test.ts`、`cameraRig.test.ts`、`components/HomeMap.test.ts`、`HomeStationPanel.test.ts` 等；无 terrain.test.ts、无 HomeControlBar.test.ts。

**引用**：front/app/features/home/scene/clock.ts:INITIAL_HOUR、front/app/features/home/scene/dayNight.ts:applyHour、front/app/features/home/components/HomeControlBar.vue:theme、front/app/pages/index.vue:control-theme

<!-- pinned 2026-12-05T15:19:41Z -->
