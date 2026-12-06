## 1. 渲染循环生命周期 → G2

- [x] 1.1 `sceneRuntime.ts`：把 `wantRun` 拆成 `userPaused` / `running`，新增 `suspend()` / `resume()`（幂等，前提 `!userPaused && !disposed && !contextLost`）；`onVisibility` 改为 hidden → suspend、visible → resume；`stop()` 只服务用户暂停与销毁 —— 验证：`useHomeScene.test.ts` 新增「切走再切回继续渲染」「用户暂停后切回仍暂停」两例通过
- [x] 1.2 `sceneRuntime.ts`：监听 `webglcontextlost`（`preventDefault` + suspend）与 `webglcontextrestored`（清 `contextLost`、重设尺寸、重放 `applyHour`、resume）；`dispose()` 置 `disposed` 后迟到的两类事件直接返回 —— 验证：`useHomeScene.test.ts` 新增「上下文丢失后恢复继续渲染」「销毁后迟到事件不重建」两例通过

## 2. 时钟三模式与控件 → G3

- [x] 2.1 `clock.ts`：`ClockMode = live | demo | frozen`，`createClock({ now })` 注入时间源；live 每帧取 `now()` 不积分、demo 沿用 96 秒积分且 dt 夹 0.5s、frozen 不动；`setHour()` 进 frozen，新增 `goNow()` / `toggleDemo()`；playing=false 三模式都不推进 —— 验证：`clock.test.ts` 按任务 6.1 清单全绿
- [x] 2.2 `useHomeScene.ts` / `buildCity.ts`：`createClock` 传 `() => Date.now()`；首帧初值改取 `clock.hour`（删 `applyHour(INITIAL_HOUR)` 硬编码）；`scene` 暴露 `toggleDemo()` / `goNow()` / `clockMode`；reduced-motion 下 live 不逐帧推进但初值仍为真实时刻 —— 验证：`grep -n 'INITIAL_HOUR' front/app/features/home/scene/*.ts` 只剩 `clock.ts` 的常量定义或零命中；`useHomeScene.test.ts` 断言初值等于注入时刻
- [x] 2.3 `HomeControlBar.vue` 时间轴区播放按钮右侧加「演示加速」（AppButton 切换态）与「现在」（仅 frozen 可用）；`HomeMap.vue` 透传 `clockMode` 与两个回调 —— 验证：`HomeMap.test.ts` 新增「演示加速切换回调」「定格时现在可用、实时时置灰」通过

## 3. 地面与箭头 → G1

- [x] 3.1 `buildCity.ts`：相机 near 1 → 5（far 不变） —— 验证：半径下限 26 处截图无建筑面被裁；有裁切则改 3 并在 review.md 记录
- [x] 3.2 `terrain.ts:ground()` / `geometry.ts` / `city.ts`：所有会重叠的层统一 step 1；每角色材质加 `polygonOffset`（factor -1、units 随层序递增）；`ground()` 增加 `stripIndex` 入参，同角色重叠条带按序号 +5mm y 递增（七处路口、回流道拐角） —— 验证：`terrain.test.ts`「同一多边形 step 1 与 step 2 高度采样一致」；树莓派上首帧构建时间与三角形数记入 review.md，超预算则只加密两条坡带
- [x] 3.3 `terrain.ts` 的 `lamp / tree / crateStack / plinth` 增加 `lift` 入参，底面取 `height + lift`；`city.ts` 调用点按所在面传入 —— 验证：`grep -n 'height(x, z)' front/app/features/home/scene/terrain.ts` 中道具底面不再直接用未抬升的 height；1440×900 截图树 / 路灯 / 货箱落地
- [x] 3.4 新建 `scene/routes.ts` 导出 `TRUNK_POLYLINE`；`city.ts` 箭头折线与 `movers.ts` 车流曲线都改从它派生；`terrain.ts:chevrons()` 尖点改到 `+dir`、两翼放 `-dir` —— 验证：`terrain.test.ts`「箭头尖点在前进方向一侧」；`grep -n '\\[\\[22, -55\\]' front/app/features/home/scene/*.ts` 零命中（折线不再写两份）

## 4. 主题接线 → G3

- [x] 4.1 `HomeBadgesLayer.vue`、`HomeStationPanel.vue`：写死色值全部换成 `theming.md` 既有 token（琥珀告警与选中红映射到 `--color-warning` / `--color-error` 系语义 token） —— 验证：`grep -nE '#[0-9a-fA-F]{3,8}\\b' front/app/features/home/components/HomeBadgesLayer.vue front/app/features/home/components/HomeStationPanel.vue` 零命中；`HomeStationPanel.test.ts` 全绿
- [x] 4.2 `HomeControlBar.vue`：`data-control-theme="map"` 分支改以 token 为底、删黄昏混色与 `color-scheme: light` 硬写；`index.vue` 的 `control-theme` 始终传当前产品主题 —— 验证：`HomeMap.test.ts`「control-theme 不再因阅读层开关切到 map」；`grep -n "'map'" front/app/pages/index.vue` 零命中
- [x] 4.3 `HomeMap.vue` 舞台底色换 token；`HomeTour.vue` 遮罩底色固定暗色（不跟主题）、描边与箭头换 `--color-warning`（步骤与触发不动）；`scene/` 目录零主题引用 —— 验证：`grep -rn 'theme' front/app/features/home/scene/` 零命中；暗色主题下指引遮罩截图可读

## 5. Review → G1 G2 G3

- [x] 5.1 派 `change-review` 子线程聚焦 review（制品 + diff）：对照 `specs/home-pipeline-map/spec.md`、`specs/theme-system/spec.md` 两个 delta 与 `design.md` D1–D6；重点审六条——① `resume()` 不会恢复用户主动暂停、`dispose()` 后迟到事件无效；② live 模式不积分、回前台等于真实时刻；③ near=5 + polygonOffset + 同层递增不破坏道具与地面的遮挡关系、不引入新的远处闪烁；④ 箭头与车流同源同向；⑤ 首页 DOM 无写死色值残留、`scene/` 不读主题、控制条不再钉 map；⑥ 没有顺手改 14 步指引触发、节点 / 边状态、z=-26 土岗与港前路悬空；意见按 High / Medium / Low 处置后 `review.md` 建账 —— 验证：`bash scripts/harness/review-trace.sh openspec/changes/fix-home-scene-render-clock-theme` 退出码 0

## 6. 测试 → G1 G2 G3

- [x] 6.1 【永久·Bug 回归】`front/app/features/home/scene/clock.test.ts`：live 每帧取注入 `now()` 且不随 dt 累积；demo 96 秒一昼夜且 dt 夹 0.5s；`setHour` 进 frozen；`goNow` 回 live 并取当前时刻；`toggleDemo` 双向；playing=false 时三模式时钟不动 —— 验证：`cd front && pnpm test:unit features/home/scene/clock.test.ts --maxWorkers=2`
- [x] 6.2 【永久·Bug 回归】`front/app/features/home/scene/useHomeScene.test.ts`：hidden → visible 后继续渲染；用户暂停后 hidden → visible 仍暂停；contextlost → restored 后继续；dispose 后迟到的 visible / restored 不重建 —— 验证：`cd front && pnpm test:unit features/home/scene/useHomeScene.test.ts --maxWorkers=2`
- [x] 6.3 【永久·Bug 回归】新建 `front/app/features/home/scene/terrain.test.ts`：用记录型 GeoKit 断言 chevrons 三角形尖点在 `+dir` 一侧；`ground()` 对同一多边形 step 1 与 step 2 的采样高度在平地一致；道具底面等于 `height + lift` —— 验证：`cd front && pnpm test:unit features/home/scene/terrain.test.ts --maxWorkers=2`
- [x] 6.4 【永久·控件与数据契约】`HomeMap.test.ts`（演示加速 / 现在 的可用态与回调、control-theme 绑定）、`HomeStationPanel.test.ts`（主题 token 化后类名与数据属性契约不变）、`dayNight.test.ts`（`applyHour` 初值路径改为由 clock 提供，断言不变）—— 验证：`cd front && pnpm test:unit features/home/components/HomeMap.test.ts features/home/components/HomeStationPanel.test.ts features/home/scene/dayNight.test.ts --maxWorkers=2`
- [x] 6.5 UI 验收走现行证据：静态托管 `:5100` 上 agent-browser 跑双视口（1440×900 / 1920×1080）× 双主题（editorial / dark），外加三项专项——切标签页 10 秒往返前后两帧对比（小车位置变化）、回流道箭头与车流方向对照截图、最近缩放下建筑面无裁切；机械断言按 `docs/reference/standard/shared/test-design.md` §UI 验收机械断言，证据落 `openspec/changes/fix-home-scene-render-clock-theme/ui-verification/report.md`（`### A-<N> <场景>【pass|fail|未覆盖】` + 依据行，截图真实存在） —— 验证：`bash scripts/harness/ui-verification-trace.sh openspec/changes/fix-home-scene-render-clock-theme` 通过

## 7. 文档 → G3

<!-- doc-impact: flow, standard -->

- [x] 7.1 `docs/reference/flow/home-pipeline.md`「需求说明」段：「一天循环 96 秒，拖动时间轴即暂停」改为「场景时刻默认跟本机真实时间走，顶栏可手动开演示加速（96 秒一昼夜），拖时间轴定格、点现在回实时」；「地图随昼夜变色，不跟产品主题；打开阅读层后，阅读层和顶栏跟产品主题」改为「3D 场景随昼夜变色、不跟产品主题；徽章、卡片、顶栏与指引跟产品主题」；补一句「切走浏览器标签页再切回继续渲染，用户主动暂停除外」；「代码入口」补 `scene/routes.ts` —— 验证：`grep -n '演示加速' docs/reference/flow/home-pipeline.md` 与 `grep -n 'routes.ts' docs/reference/flow/home-pipeline.md` 各命中
- [x] 7.2 `docs/reference/standard/frontend/theming.md`：登记首页地图模式的主题归属——DOM 层随主题、3D 场景为明确例外（由昼夜循环决定） —— 验证：`grep -n '脉络地图\\|地图模式' docs/reference/standard/frontend/theming.md` 命中
- [x] 7.3 归档时在 `docs/reference/flow/home-pipeline.md`「变更溯源」表补一行指向本 change 归档目录 —— 验证：`grep -n 'fix-home-scene-render-clock-theme' docs/reference/flow/home-pipeline.md` 命中一行

## 8. 验证 → G1 G2 G3

- [x] 8.1 `bash scripts/harness/change-scope.sh` —— 期望：影响包判定为 `front/app/features/home/**` 对应的前端测试文件，无「无法判定」漏项
- [x] 8.2 `cd front && pnpm lint && pnpm exec nuxi typecheck` —— 期望：0 error / 无类型错误
- [x] 8.3 `cd front && pnpm test:unit features/home/scene/clock.test.ts features/home/scene/useHomeScene.test.ts features/home/scene/terrain.test.ts features/home/scene/dayNight.test.ts features/home/components/HomeMap.test.ts features/home/components/HomeStationPanel.test.ts --maxWorkers=2`（参数不带 `--`） —— 期望：全部通过
- [x] 8.4 `cd front && pnpm build` —— 期望：构建成功，three 仍走独立 chunk
- [x] 8.5 `bash scripts/harness/check-tasks-tail.sh openspec/changes/fix-home-scene-render-clock-theme && bash scripts/harness/review-trace.sh openspec/changes/fix-home-scene-render-clock-theme && bash scripts/harness/ui-verification-trace.sh openspec/changes/fix-home-scene-render-clock-theme` —— 期望：全部通过
- [x] 8.6 `bash scripts/harness/doc-impact.sh verify --change fix-home-scene-render-clock-theme && bash scripts/harness/check-standards.sh` —— 期望：无缺失域 / 无新增失败段（2026-12-06 结果：本 change doc-impact verify 通过、无缺失域；check-standards 唯一 FAIL 为 `align-feed-delete-button`，属他人 active change，非本 change 新增失败段）
- [x] 8.7 UI 验收部署与人工项（见 6.5）：`bash scripts/dev/deploy-frontend.sh` 后在静态托管 `:5100` 走查；人工项：开场天色等于当前真实时间、暗色主题下徽章 / 卡片 / 顶栏 / 指引可读且场景配色未变、演示加速开关双向、拖时间轴定格与「现在」回实时、路口无闪烁、树 / 路灯落地、箭头与车流同向 —— 期望：证据落 `ui-verification/report.md`
- [x] 8.8 完工汇报含「部署后影响 + 需要的操作」：首页开场天色从固定黄昏变为真实时间、暗色主题下首页面板改为深色、昼夜变化需手动开演示加速、无数据迁移无写路径、回滚即重新部署上一提交 —— 期望：汇报落地

### 目标对账

> 归档对账口径（逐条判定，供 `intent-check --phase archive` 机器读取；归档时把「待判」改为「到了」或「没到」+ 理由行）

- **G1**：到了
- **G2**：到了
- **G3**：到了

| 目标 | 覆盖任务 | 复核方式 |
| --- | --- | --- |
| G1 | 3.1–3.4、6.3、6.5、8.7 | 路口无斑驳、树与路灯站地面、回流道箭头与车同向 |
| G2 | 1.1–1.2、6.2、6.5、8.7 | 切走十几秒再切回，小车 / 时钟 / 天色继续走 |
| G3 | 2.1–2.3、4.1–4.3、6.1、6.4、6.5、7.1–7.2、8.7 | 开场天色 = 当时；暗色主题下徽章 / 卡片 / 顶栏变深色可读、城市不变；演示加速手动开关 |
