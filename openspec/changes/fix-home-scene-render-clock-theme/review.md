# fix-home-scene-render-clock-theme · review

> change-review 子线程 2026-12-06 审实现 diff（工作区未提交）对照 `specs/home-pipeline-map/spec.md`、`specs/theme-system/spec.md` 两个 delta、`design.md` D1–D6、`design-diagram.md`、`ui-design.md`「受影响状态」、主 spec「新手指引」「降级」不变量与 tasks 5.1 六条；只审不改。等级口径按开发执行规范 §0.6 步骤 3：High 必修、Medium 选修、Low 可丢弃。

## 结论速览

High 1 条、Medium 4 条、Low 7 条。**必须处理的是 R-1**（拖时间轴定格后播放键 / 空格是「看着能点、点了没反应」的死控件，spec、设计图、ui-design 三份制品都写的是另一种行为）。R-2 / R-3 是同一件事的代码面和制品面（地面密度回退没按设计落地、数字没记），R-4 是 design Risks 点名要做的上下文丢失往返验收没做、报告给的理由不成立，R-5 是指引遮罩底色没按 D5 换 token。其余是可以顺手清的小账。

四个根因的修法本身都对：渲染循环的「主动停 / 被动停」拆分、时钟三模式、坡带共用采样行 + 多边形偏移 + 道具抬升、箭头尖点与折线单源，逐条核过（见「已核无问题」），受影响测试 4 文件 31 例实跑全绿。

## 发现

### R-1 2026-12-06【High】定格模式下播放键 / 空格是死控件，与 spec、设计图、ui-design 三处说法相反
- **状态**：已修复
- **处置**：主线程 2026-12-06）：按方案 (a) 定格时播放键置灰、tooltip 改「定格中：点「现在」回到实时」；spec「渲染栈」与定格 scenario、ui-design 受影响状态表与 D3、design-diagram 时钟图、HomeTour 第 2 步文案已同步；HomeMap.test.ts 补三模式可用态断言
- **位置**：`front/app/features/home/scene/clock.ts:40-42`（`playing` 在 frozen 恒为 false）、`clock.ts:70-72`（`toggleClock` 对 frozen 直接返回）；`front/app/features/home/components/HomeControlBar.vue:65-70`（播放键只按 `!sceneReady` 置灰，图标跟着恒 false 的 `playing` 显示 ▶）；`front/app/features/home/components/HomeMap.vue:236`（`@toggle-play="scene.togglePlay()"`）；`front/app/features/home/components/HomeTour.vue:15`（第 2 步文案「播放键控制时间走不走」）
- **问题**：拖时间轴进入定格后，播放键仍是可用态、图标是「播放」，点击和空格都不起任何作用；小车 / 船 / token 又因 `sceneRuntime.ts:123` 的 `if (clock.playing) city.animate(dt)` 永久停住。HEAD 上「拖动 → 暂停 → 按播放继续走」这条老能力现在只能靠「演示加速」间接找回，按钮既没禁用也没改语义。三份制品写的是另一种行为：spec delta「播放 / 暂停只决定场景时刻走不走，**对三种模式都生效**」（`specs/home-pipeline-map/spec.md:5`）；`design-diagram.md:31`「播放暂停与模式正交」；`ui-design.md:10`「原来的播放/暂停按钮语义不变」。UI 走查也撞见了同一现象（`ui-verification/report.md:173` 观察项 2「定格时动态体全停」，被当成既有行为放过——既有的是「拖动那一刻停」，「按播放起不来」是新的）。
- **证据**：`clock.ts:40` `return mode !== 'frozen' && (...)`；`clock.ts:71` `if (clock.mode !== 'frozen') clock.playing = !clock.playing`；`HomeControlBar.vue:68` `:disabled="!sceneReady"` 没有 `clockMode` 条件；`sceneRuntime.ts:123`；`HomeMap.test.ts:414` 只断言播放键「存在」，没覆盖点击。结论来自代码路径，未在浏览器里点过。
- **建议**（二选一，主线程或用户拍板）：(a) 最小改法——定格时禁用播放键 `:disabled="!sceneReady || clockMode === 'frozen'"`，与「现在」按钮的可用态规则对称；同时把 `design-diagram.md` 时钟图的「正交」改成「定格恒暂停」、补上代码里已有的 `Frozen → Demo: toggleDemo()` 转换，指引第 2 步文案去掉「播放键」。(b) 按设计图做成正交——frozen 下 `playing` 可切，播放只驱动 `city.animate`（小车动、天色不动），恢复 HEAD 的手感。无论选哪个，三份制品与实现要对齐到同一个说法。

### R-2 2026-12-06【Medium】平地步长被顺手改细，地面三角形 +73%，与「只加密坡带」的回退说法不符
- **状态**：已修复
- **处置**：按 HEAD 恢复地表步长，保留两轴坡带采样；临时 Vitest 实跑 `buildCityTexture`，地面三角形 47,634 → 32,190（HEAD 基线 27,454）。
- **位置**：`front/app/features/home/scene/city.ts:139-144`（quay 原步长 4 / 1.5 / 4、grass1 原步长 4 被删成默认 2）、`city.ts:190-194`（四块 field 的 `step: 6` 被删）、`front/app/features/home/scene/terrain.ts:51`（坡带内 `stride` 同时管 x、z 两轴）
- **问题**：design Risks 给的预算回退是「只在两条坡带加密，平地维持 step 2」，`city.ts:145` 的注释也写着「远景平地保留粗网格」。但 diff 把没有其他层与之重叠的远景田块（z∈[-96,-42]）从 step 6 掉到 2，三角形 ×8.1；quay 与 grass1 主片从 step 4 掉到 2。坡带内 `stride = 1` 同时作用在 x 轴上，而 `height` 根本不随 x 变，560 列 × 1 的格子在坡带上纯属浪费。任务 3.2 要求「树莓派上首帧构建时间与三角形数记入 review.md」，此前没有任何数字。
- **证据**：把 HEAD 的 `scene/` 用 `git archive` 解到 `/tmp`，与工作区各用 esbuild bundle 一次 `city.ts`，配只计数的 mock GeoKit 实跑 `buildCityTexture`（不写仓库文件）。地面三角形 HEAD **27,454 → 工作区 47,634（+20,180）**。分角色：grass1 5,720→12,720、grass3 1,680→8,960、grass2 1,120→5,600、field1+2+3 1,120→9,072、quay 592→2,204、curb 1,320→1,980；road 11,314→3,912、street 1,092→318、mark 1,102→692、chevron 0→22。CPU 侧构建耗时（仅数组生成，不含 three 对象与 GPU 上传；本机树莓派，load≈3–5）中位数 9.1 ms → 13.0 ms。`city.ts:146` 的远景 grass1 保住了 step 6，190-194 行的 field 没保住。
- **建议**：field 四行补回 `step: 6`（省 7,952）；quay 三行与 grass1 主片按原值补回 `step`（再省约 7,500）；坡带内把 x 轴步长与 z 轴采样行分开（z 走 `SLOPE_ROWS`，x 沿用 `step`），两条坡带可再减半。构建耗时不是瓶颈，这条是别让「预算回退」名不副实。改完把数字回填 design Risks（见 R-3）。

### R-3 2026-12-06【Medium】design D3 的结论 / 伪代码还停在「全部 step 1」，与落地的坡带采样方案不一致
- **状态**：已修复
- **处置**：主线程 2026-12-06）：design D3 结论与伪代码改为「坡带按 SLOPE_ROWS 共用采样线、平地保留各层原步长」并补实测数字；D5 / D6 落点补到具体符号
- **位置**：`openspec/changes/fix-home-scene-render-clock-theme/design.md:46`（D3 结论 (2)）、`design.md:75`（伪代码 `ground(role, poly, step = GROUND_STEP /* 统一 1 */, stripIndex = 0)`）、`design.md:122`（Risks 第一条未回填）、`design.md:59,65`（D5 / D6 落点只有文件没有 symbol）、`design-diagram.md:31-47`
- **问题**：实现走的是 Risks 预留的回退分支（`terrain.ts:24-35` 的 `SLOPE_ROWS` + `sampledHeight()`，平地默认 2、坡带按行采样），D3 正文和伪代码却没动，归档后读 design 的人会以为地面是全量 step 1；为什么退回退的预算数字也没有。D5 / D6 的落点不满足「文件:symbol」形态。时钟图缺 `Frozen → Demo` 转换，「正交」说法与实现不符（见 R-1）。
- **证据**：`design.md:46`「(2) `ground()` 对所有会重叠的层统一用 step 1」对 `terrain.ts:43-61`；`design.md:122` 已预授权回退但未标注已采用。
- **建议**：D3 结论 (2) 改成「坡带按共用采样行取同一组折点，平地维持原步长」并同步伪代码；Risks 第一条回填 R-2 的实测数字、标注「已退回退」；D5 落点补 `index.vue:control-theme`，D6 补 `HomeControlBar.vue:clockMode`；时钟图按 R-1 的决定改。

### R-4 2026-12-06【Medium】design Risks 点名要做的「上下文丢失往返」验收没做，报告给的理由不成立
- **状态**：已修复
- **处置**：在现有 5100 部署用真实 WebGL 上下文丢失与可见性模拟分别补验 A-18 / A-19，均 pass；截图和读数见 `ui-verification/report.md`。
- **位置**：`openspec/changes/fix-home-scene-render-clock-theme/ui-verification/report.md:159-161`（A-18）、`tasks.md:35`（6.5 的专项清单里没有这一项）、`design.md:125`
- **问题**：design Risks 写「验收含一次人为触发上下文丢失的往返」，A-18 标了未覆盖，理由是「headless Chromium 无法从外部主动触发 `webglcontextlost`」。这个理由不对：页面脚本里用 `WEBGL_lose_context` 扩展就能人为触发，不需要等 GPU 回收。这是 spec 场景「WebGL 上下文丢失后恢复」唯一需要真 GL 的验证——单测里的 three 是桩，证明不了恢复后画面完整。`ui-verification-trace.sh` 对「未覆盖」放行，门禁不会替你追这一项。G1 / G2 / near=5 / 道具落地的截图证据这次已经齐了（A-7、A-13～A-16），只剩这一项。
- **证据**：`report.md:161` 原文；spec 场景「画布重新绘制出完整场景；期间控制台无未捕获错误」；three r183 `node_modules/three/build/three.module.js:16880-16896` 的 `onContextRestore` 会调 `initGLContext()` 重建 attributes / textures / programCache（`:16216-16250`），所以实现里「resize + applyHour + resume」之后 GPU 资源会自动重传——这是读源码的结论，真机往返未实测。
- **建议**：在已部署的 `:5100` 上用 agent-browser `eval` 跑一段：`const c = document.querySelector('canvas'); const ext = c.getContext('webgl2').getExtension('WEBGL_lose_context'); ext.loseContext();` 等 1.5 秒再 `ext.restoreContext()`；断言恢复后 2 秒内两帧有差异（小车在动）、徽章仍在、`console` 无未捕获错误，截图落 `ui-verification/` 并把 A-18 改成 pass。顺手把 A-19（先点暂停再切标签页）也走一遍，和 A-7 是同一套动作。

### R-5 2026-12-06【Medium】指引遮罩底色仍是写死的 `rgb(0 0 0 / 0.7)`，D5 / 任务 4.3 说的「底色换 token」没兑现
- **状态**：已修复
- **处置**：主线程 2026-12-06）：以 ui-design「只换描边」为准——遮罩固定 rgb(0 0 0 / 0.7) 不跟主题，描边与箭头走 --color-warning；design D5 与 tasks 4.3 措辞已统一
- **位置**：`front/app/features/home/components/HomeTour.vue:182`
- **问题**：描边和箭头走了 `--color-warning`，遮罩 fill 是字面量。`design.md:58` 写「`HomeTour.vue`（遮罩描边与底色）的写死色值替换为 theming.md 既有 token」，`tasks.md:23` 同；`ui-design.md:23` 却写「遮罩透明度不变、描边走 token」。两份制品互相矛盾，实现跟了后者。仓里已有 `--color-bg-overlay`（editorial `rgba(26,26,26,.4)`、dark `rgba(8,12,18,.75)`），用它浅色下遮罩会从 72% 变 40%，聚光灯对比会变弱——这是个要拍板的取舍，不该默默留字面量。任务 4.1 的验收 grep 只查 hex，`rgb()` 写法漏网。
- **证据**：`HomeTour.vue:181-182`（注释写明「两个主题下都保持暗色」，是有意为之但没回写制品）；`main.css:168,281`。
- **建议**：二选一并同步制品：(a) 改 `fill: var(--color-bg-overlay)`，截图核对两主题下说明卡与描边可读；(b) 保留中性黑，把 design D5 / tasks 4.3 / ui-design 第 23 行统一改成「描边走 token，遮罩保持中性黑（聚光灯对比与主题无关）」。

### R-6 2026-12-06【Low】HomeControlBar 三个局部 `--ui-*` 覆盖：存量违规、非本次引入，其中两行已冗余
- **状态**：已驳回
- **处置**：Low，主线程 2026-12-06）：存量违规非本次引入，删掉会改按钮按压面色、超出「换 token」范围；留作后续单独清理
- **位置**：`front/app/features/home/components/HomeControlBar.vue:136-138`
- **问题**：`docs/reference/standard/frontend/theming.md:41`「组件 MUST NOT 直接写 `--ui-*`」。这三行 HEAD 就有，本次没新增；值已全部派生自 `--bar-*`（落到主题 token），主题跟随成立，所以只定 Low。`--ui-text` / `--ui-text-highlighted` 现在与全局映射完全等值（都是 `--color-text-primary`），属于纯冗余；`--ui-bg-elevated` 的 10% 墨色混合是给 ghost 按钮按压底色做的局部设计，和产品标准 hover 不同。
- **证据**：`HomeControlBar.vue:136-138,195`；`main.css:144,148-149,257,261-262`；`primitives-contract.test.ts` 不统计组件内 `--ui-*`，同类写法在 SettingsSidebar / BoardComposeOverlay 等四处也有。
- **建议**：不阻断归档。顺手删两行冗余；第三行要保留按压底色就改挂 `--bar-*` 自有变量，否则接受产品标准 hover。想彻底执行 theming.md:41 另起 change 统一清。

### R-7 2026-12-06【Low】`'map'` 主题值已成死值：没有任何 `[data-control-theme]` 样式分支，却还留在类型和默认值里
- **状态**：已修复
- **处置**：实现子线程 2026-12-06）：无样式分支依赖，已删除 map 默认值与残留类型
- **位置**：`front/app/features/home/components/HomeMap.vue:22-23`、`front/app/features/home/components/HomeControlBar.vue:18,46`
- **问题**：`index.vue` 恒传产品主题，控制条的 `data-control-theme` 只剩 `HomeMap.test.ts:397` 当测试观察点用，CSS 里零分支。`'map'` 作为联合类型成员和 `withDefaults` 默认值留着，下次有人会以为还有这档浅色分支。
- **证据**：`grep -rn 'control-theme' front/app front/tests` 只命中上述文件与两个测试 stub；`HomeControlBar.vue` 的 `<style>` 无属性选择器。
- **建议**：联合类型与默认值去掉 `'map'`（默认跟产品主题或设为必填），属性可留作测试钩子。

### R-8 2026-12-06【Low】条带序号与三处道具取面的小偏差（肉眼不可见，记档）
- **状态**：已驳回
- **处置**：Low，主线程 2026-12-06）：偏差肉眼不可见，改它会动已通过 UI 验收的同层递增机制，收益低于回归风险
- **位置**：`front/app/features/home/scene/city.ts:180`、`:222`、`:229`、`:234-237`、`:285`
- **问题**：(1) 回流道纵段 `stripIndex = 2`，它只需要压过第 178 行那一条，取 2 之后和路缘（0.08）完全共面，全靠 polygonOffset 层序兜底；(2) `lamp(k, 82, -14.4)` 站在 V3 路面（0.065）上却按地坪 0.03 抬，底座低 3.5 cm；(3) `tree(k, 56.8, -46.6)` 在读者步行小径 275（0.07）上、`city.ts:285` 五棵树在 slab2（0.03）上，都用默认 grass（0.02），低 1～5 cm；(4) 坡带上不在采样行的 10 棵树（z∈[-28.2,-27.8]）取的是 `height()` 的 smoothstep 值，和折线网格差 ≤3.2 cm（悬空）。相机最近 26 单位时 3 cm 约 1 px。
- **证据**：按 `terrain.ts:13-18,24-35` 手算；`:229` 的 x 序列 18/34/50/66/82 中只有 82 落在 `city.ts:168` 的 x∈[80.5,83.5]；`D2-props-*.png` 里看不出破绽。
- **建议**：(1) 改 `stripIndex = 1`；(2)(3) 改传 `LIFT.road` / `LIFT.plaza`；(4) 坡带内道具改用 `sampledHeight()`（需导出）。都不阻断。

### R-9 2026-12-06【Low】测试命名 / 准入的四点小账
- **状态**：已驳回
- **处置**：Low，主线程 2026-12-06）：仅命名与注释，不影响行为；避免在 review 收尾阶段动测试文件
- **位置**：`front/app/features/home/scene/cameraRig.test.ts:133`、`front/app/features/home/scene/dayNight.test.ts:7,14`、`front/app/features/home/scene/useHomeScene.test.ts:132-141`、`front/app/features/home/scene/terrain.test.ts:48,69`、`clock.test.ts` / `useHomeScene.test.ts` / `terrain.test.ts` 文件头
- **问题**：(1) `cameraRig.test.ts:133` 标题「空格再切回播放」描述的是已废止行为（断言本身仍成立）；(2) `dayNight.test.ts` 把 `sampleHour(12)` 改成经 `createClock` 取正午，在昼夜测试里顺带验时钟初值，与任务 6.4「断言不变」的说法不符；(3) 旧 `useHomeScene.test.ts` 的「boot 前订阅后取消」同时覆盖 onFrame 与 onStationPick，新版只剩 onFrame；(4) 按 `docs/reference/standard/shared/test-design.md:9-20`「真实 Bug 回归须引用 change」，三个 Bug 回归测试文件没有 `@see` 指向本 change；`terrain.test.ts:48`（step 1/2 等价）与 `:69`（恰好 5 mm）断言的是机制不是故障，偏白盒。没有为了过而放宽的断言。
- **证据**：四处 diff；`test-design.md:9-20`。
- **建议**：(1) 标题改成「…并暂停」；(2) 还原 `sampleHour(12)`；(3) 补回 pick 半边；(4) 三个文件头补 `@see openspec/changes/fix-home-scene-render-clock-theme`，两条机制断言降为临时验证或改写成「同角色重叠条带高度严格递增」。

### R-10 2026-12-06【Low】`userPaused` 同名异义
- **状态**：已驳回
- **处置**：Low，主线程 2026-12-06）：`userPaused` 在 sceneRuntime 内语义为「用户意图」，`stop()` 仅由其与 dispose 调用，当前无二义读法；改名收益低
- **位置**：`front/app/features/home/scene/sceneRuntime.ts:94,279,297`
- **问题**：D1 把 `userPaused` 定义为「用户主动暂停」，实现里它只由 `stop()`（窄屏停用 / 销毁）置位；用户点暂停走的是 `clock.playing`，运行时循环照跑。行为是对的（时钟的暂停态跨切标签页保留），只是名字会误导下一个读代码的人。
- **证据**：`sceneRuntime.ts:277-298`；`useHomeScene.ts:133,147,155` 三个调用点。
- **建议**：改名 `held` 之类，或在 D1 补一句「用户暂停由 `clock.playing` 承载，运行时不管」。

### R-11 2026-12-06【Low】浅色主题夜里控制条不再变深蓝，受影响状态表与汇报清单都没写
- **状态**：已驳回
- **处置**：Low，主线程 2026-12-06）：DOM 层只跟产品主题是本次拍板的结果（场景跟时间、面板跟主题）；scenario「浅色主题下观感不变」描述的是配色，不要求随昼夜变深——汇报「部署后影响」一节会写明
- **位置**：`openspec/changes/fix-home-scene-render-clock-theme/ui-design.md:19`、`tasks.md:54`（8.8）
- **问题**：旧的 `data-night` 分支让浅色主题夜里控制条变成深蓝，现在随产品主题恒为浅色。这是 spec delta 的既定改动（`ui-verification/A1-editorial-1440.png` 00:40 实拍即是），但 ui-design 受影响状态表写的是「浅色主题颜色不变」，8.8 的「部署后影响」清单只列了暗色主题的变化。用户半夜打开会以为坏了。
- **证据**：`HomeControlBar.vue` diff 删除的 `isNight` / `twilightMix` / `[data-night]` 选择器；`A1-editorial-1440.png`。
- **建议**：受影响状态表补一行，8.8 汇报补一句。

### R-12 2026-12-06【Low】场景加载失败时顶栏时钟停在打开时刻、时间轴仍可拖
- **状态**：已驳回
- **处置**：Low，主线程 2026-12-06）：降级态属既有行为，本 change 未改；spec「降级」只要求徽章与面板可用，未规定时钟推进
- **位置**：`front/app/features/home/scene/useHomeScene.ts:68-78`（`mirror()` 只在 tick / 交互时跑）、`front/app/features/home/components/HomeControlBar.vue:82-86`
- **问题**：three 加载失败或无 WebGL 时没有运行时，live 模式的时钟文本不会走，但外观和正常时一样，时间轴也没置灰。存量行为（HEAD 显示 16:48），live 语义下更显眼。
- **证据**：`HomeControlBar.vue:82-86` 的 `AppRangeInput` 没有 `disabled`。
- **建议**：`!sceneReady` 时把时间轴组整体置灰或隐藏时钟文本。

## 已核无问题（逐项依据）

- ✅ **①-a 启停状态机**（`sceneRuntime.ts:116-117,243-298,333`）：`resume()` 守卫 `running || userPaused || disposed || contextLost || document.hidden`，页面重新可见时用户暂停态（`clock.playing=false`）原样保留；`stop()` 只被窄屏停用（`useHomeScene.ts:147`）和 `dispose()`（`:333→stop()`）调用；`start()` 两个调用点（`useHomeScene.ts:133` boot、`:155` 断点切回）语义未变；`frame()` 首行 `!running` 即返回、不自调度。比设计多的一道 `document.hidden` 守卫是对的：后台标签页里 boot 完成时不空转，切回照样能起。
- ✅ **①-b 上下文丢失 / 恢复**（`sceneRuntime.ts:249-262,274-275`）：`webglcontextlost` 有 `preventDefault()`；`dispose()` 置 `disposed` 后迟到的 `visibilitychange` / `contextlost` / `contextrestored` 都在首行返回，监听也已摘除；恢复路径先清 `contextLost` 再 `resize()` + `applyHour` + `resume()`。three r183 自己的 `onContextRestore` 会重建 GPU 缓存（`three.module.js:16880-16896`），所以不需要在应用层重建场景。单测 6 例（`useHomeScene.test.ts:136-235`）覆盖这些路径；真机往返见 R-4。
- ✅ **② 时钟**（`clock.ts`）：live 每次 tick 读 `now()` 不积分（`:46`）；demo `min(0.5, max(0, dt))` 夹 0.5 s（`:47`）；`playing=false` 时三模式都不动（`:45`，单测 `it.each` 三例）；reduced-motion 下 `playing` 默认 false、初值 `localHour()` 仍是真实时刻（`useHomeScene.ts:51` + 单测「减动模式首帧取真实时刻」）；`INITIAL_HOUR` / `advanceClock` 全仓零引用；`formatClock` 的 `'24:00'` 分支只在 `mode === 'frozen'` 且 hour ≥ 23.99 时触发，live 的 hour 恒 < 24、demo 同样，最晚显示 `23:59`，与时间轴 0–24、右端停当日末格的既有语义一致（单测 `clock.test.ts:82-88`）。
- ✅ **③-a 采样连续性**（`terrain.ts:24-35,43-61`）：`sampledHeight` 在每个坡带端点（-32 / -26、2 / 6）取值等于 `height()`，带外直接返回 `height()`；`cuts` 把严格落在 `(z0, z1)` 内的采样行全收进来，跨带矩形不会漏；带内每个子区间长度 ≤ 1，各层共用同一组 z 折点，x 方向不影响高度，坡带弦误差归零。单测 `terrain.test.ts:57` 守住「标线落在草地同一折线上」。
- ✅ **③-b 同高路口与层序**（`city.ts:166,168,178-181`、`geometry.ts:79-83,131-148`、`flush.ts:19-30`）：explore-findings 列的五处路口是 R3×V1、R3×V3、R2×V3、R5×V3、R1×V1，V1 / V3 传 1 足够（各自只与 strip 0 的横路重叠）；回流道拐角 178×179、178×180 由 179:1、180:2 压住；V2 不与任何路重叠，不需要。`polygonOffset` 只在 `flushKit` 对 `k.groundBatch` 传 `ground=true` 时挂上，`k.batch`（建筑 / 道具）和 `animate.ts` / `movers.ts:266` 的 `matOf()` 都走无偏移实例；`LIFT`（0.02→0.10）与 `GROUND_LAYER`（0→6）逐层单调一致。
- ✅ **③-c 道具取面逐点核**（`city.ts:216-240`）：z=-30.4 的树、z=-31.2 的灯、z=2.7 的灯、`lamp(-13.2, 4)` 都落在坡带采样行上，底面与网格面重合；`lamp(x, -52.6)` 在 slab3（到 z=-52）之外 0.6，默认 grass 正确；`lamp(84.3, -30 / -4)` 在 grass3 采样行 / grass1 上，正确；`lamp(x, -14.4)` 的 x=18/34/50/66 与 `tree(13.4, -42.6)` 取面正确；六处 `crateStack` / 行道树的 plaza / grass 判定式与 slab 范围对得上；站体 `plinth` 没有一座在坡带上。偏差只有 R-8 记的那几处。
- ✅ **④ 箭头**（`routes.ts:1-14`、`movers.ts:110`、`terrain.ts:77-103`）：`TRUNK_POLYLINE` 十二个点与 HEAD `movers.ts:109` 的 trunk 坐标逐点相同、顺序相同；`animate.ts:65-69` 的回流 token 按 u 递增沿曲线走，方向 = 折点序号递增；`TRUNK_ARROW_SEGMENTS` 三段都按序号递增排，分别落在 178（z∈[-57,-53]）、180（止于 z=6，避开 6～6.4 的无路段）、181（x∈[-62,-44], z∈[6.4,8.4]）之内；`chevrons()` 尖点 `cx + dx*s*0.6` 在 `+dir`、两翼在 `-dir`，绕序按 `pushTri` 的法线公式算出 `ny = 3.2s² > 0` 仍朝上（相当于旧三角形绕中心旋转 180°）。实拍 `D3-arrow-trunk-t0/t3.png`、`D3-arrow-west-trunk-context.png`：纵段三个箭头尖头朝码头方向、token 3 秒位移同向，码头段两个箭头朝 ① 信源港。
- ✅ **⑤-a 主题接线**：`HomeBadgesLayer.vue` / `HomeStationPanel.vue` / `HomeMap.vue` / `HomeTour.vue` / `index.vue` 的 hex 只剩时间轴昼夜渐变（`HomeControlBar.vue:172`，允许项）；用到的 17 个 `--color-*` / `--shadow-*` token 在 editorial 与 dark 两个块里都有定义，没有「写了 token 但暗色下没有值」；`scene/` 目录 `theme` 零命中；`index.vue` 不再传 `'map'`；`A1` / `A3` 两张整页实拍：3D 城市同色、徽章 / 卡片 / 顶栏随主题。
- ✅ **⑤-b「唯一彩色」不变量**：琥珀走 `--color-warning`（徽章底、站点卡告警片、顶栏态势条），选中红走 `--color-error`，暗色下告警徽章实拍为 `rgba(71,60,45,.99)`（`report.md` A-3），仍是地图上唯一暖色块；其余新增颜色只有产品标准焦点环 `--color-input-focus`。
- ✅ **⑥ 没有顺手改**：`HomeTour.vue` diff 只有第 2 步正文一句和三处颜色，`steps` 仍是 14 条、顺序 / 触发 / 焦点逻辑未动；`height()`（`terrain.ts:13-18`）、港前路与港池（`city.ts:139-141,147,169`）、shoulder 共面箱（`city.ts:283-284`）逐字未变；`stations*.ts` / `FLOWS` 无 diff。
- ✅ **⑦ 测试行为级**：`useHomeScene.test.ts` 新 6 例都经真实 `createSceneRuntime` + DOM 事件驱动，只桩了 three 渲染器与 `buildCity` 两个外部边界，没有 mock 逐帧投影；`clock.test.ts` / `terrain.test.ts` 断言的是公开函数的输出；白名单外的两处改动（`HomeReadingLayer.test.ts:233-246`、`HomeDailyReportLayer.integration.test.ts:100-102`）把「关闭阅读层后回 map」改成「跟产品主题」，是契约变更的必然跟随。实跑 4 文件 31 例全绿。
- ✅ **⑧ design 落点 / 取舍**：D1–D4 落点 `文件:symbol` 且真实存在；D5 / D6 只到文件（见 R-3）；六条都写了被否方案（D1 两个、D2 两个、D3 三个、D4 两个、D5 两个、D6 两个）。
- ✅ **文档 7.1 / 7.2**：`home-pipeline.md:11` 三句改写与「代码入口」补 `routes.ts` / 三模式到位；`theming.md:36` 登记首页地图模式 DOM 层与 3D 例外；全仓没有残留的「96 秒 / 不跟主题 / 16:48」旧说法。
- ✅ **UI 证据抽查**：除 A-18 / A-19 外，G1 / G2 / G3 的判定都有截图和机械读数；我复看了 A1、A3、D1-junction-daylight、D2-props、D3 系列、D4 共 9 张，与报告描述一致。提醒一点：A-13 用「三帧 md5 相同」论证无闪烁本身不充分（机位不动时 z-fighting 是静态斑驳，帧间也不会变），真正有效的是同一轮里的「路面瓦片含绿色像素」统计和旋转后复检，报告两项都做了。

## 实测记录

- `cd front && pnpm test:unit app/features/home/scene/cameraRig.test.ts app/features/home/HomeReadingLayer.test.ts app/features/home/components/HomeDailyReportLayer.integration.test.ts app/features/home/scene/terrain.test.ts --maxWorkers=2` → 4 files / 31 tests passed（cameraRig 与两个阅读层测试不在主线程已跑的 6 个文件里，补跑确认）。
- 地面三角形计数：`git archive HEAD front/app/features/home/scene | tar -x -C /tmp/rv-head` 后，对 HEAD 与工作区分别用 esbuild 0.27（`--loader=ts --bundle --format=cjs`）打包一段入口脚本——用 Proxy 造只实现 `groundBucket` / `pushGroundTri` / `rnd` / `pick` 的 mock GeoKit 调 `buildCityTexture`，按角色数 `pos.length / 9`；同一入口再跑 30 次取 `performance.now()` 中位数。数字见 R-2。不写仓库文件。
- three 上下文恢复行为：`sed -n '16210,16262p;16866,16896p' front/node_modules/three/build/three.module.js`（版本 0.183.2）。
- 复验（2026-12-06 01:1x）：`bash scripts/harness/review-trace.sh openspec/changes/fix-home-scene-render-clock-theme` → `✓ 通过：review.md 建账 12 条`，退出码 0；`grep -n 'INITIAL_HOUR' front/app/features/home/scene/*.ts` → 零命中；`grep -rn 'theme' front/app/features/home/scene/` → 零命中；`ui-verification-trace.sh` → 通过（19 条：pass 17 / 未覆盖 2）；`check-tasks-tail.sh` → 通过。
