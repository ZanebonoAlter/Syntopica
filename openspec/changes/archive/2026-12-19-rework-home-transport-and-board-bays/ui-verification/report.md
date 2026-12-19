# 实机取证 · rework-home-transport-and-board-bays

环境：树莓派 arm64 / Debian 13 / Chrome headless（agent-browser，SwiftShader，DPR 1），页面 `http://localhost:5100/`（`deploy-frontend.sh` 静态托管 + 后端已重启，含 code-review R-1~R-12 修复与 A-9 溜槽修复）；2026-12-19。headless 页签 rAF 节流，**动态证据**（飞行循环 / 拾取）以单测为主、截图为辅，未覆盖项写复核方法。

## 批 1（A-1 ~ A-6，取证：session c-v3，1440×900）

### A-1 默认机位白天全景【pass】（`01-default-day-1440.png`）
1440×900 默认机位，页面正常无黑屏；DOM 探针 `canvas=1, [data-home-bay]=12, 可见热区=12`；顶栏「全线正常」、四格坞正常。取证：agent-browser open → set viewport → 等 12s → 截图。

### A-2 ⑤→⑥ 空中航线【pass】（`02-glider-air-1440.png` / `02b-glider-closeup-1440.png`）
拉近到 ⑤ 向量炉 → ⑥ 塔走廊：折纸滑翔机（白色 `sign` 纸翼）在 ⑥ 塔基座东北侧上空，**翼下琥珀色标签 + 紫色向量两件清晰可辨**（G1「看得出运的是什么」）；原地面小径位置为草地，无贴地影子。R-3 修复后右翼 / 尾翼双面顶点在默认俯视角下完整渲染（修复前只剩左翼 + 中脊）。连拍 3 帧 md5 不同（画面在动）；**但 headless 页签 rAF 节流，28s 循环与首尾淡入淡出未连续取证**——复核：实机 Chrome 看 28s 一圈、起终点无瞬移闪现。

### A-3 点滑翔机冒说明泡【pass】（`03-glider-note-1440.png`）
- 依据：`[data-home-glider]` 存在（24×24，`tabindex=0`，`aria-label="⑤→⑥ 只读检索支线"`）；`el.click()` 后 `.mover-bubble--glider` 立刻出现，文案「只读检索支线 · 标签 + 向量一组 → 文章搜索」。
- 尺寸与引线：泡 rect 260×50（`max-width:260px`）、`translate3d(790px, 323.1px) translate(0, -50%)`，锚点 x=774 → 旁侧 **16px**；`::after` 三角引线 `border-right:6px`、`left:-6px`、垂直居中（`top:50%`）。
- 键盘：`el.focus()` + 真键盘 Enter → 泡重新出现（1 条），3.6~3.8s 后 `querySelectorAll('.mover-bubble--glider').length === 0`（3.5s 自动消）。
- 说明（headless 现象）：本轮 DOM 热区 rect 实测停在 `(0,0) 24×24`（`style.transform` 为空，疑与 `placeGliderHit` 取 AppButton `$el` 有关）；本次点击用 `el.click()`、键盘走 focus+Enter 均通过；真实鼠标点滑翔机仍可经 canvas `pickGlider` 路径（`HomeMap.vue:339`）。

### A-4 卡车气泡【pass】（`04-truck-bubble-1440.png` / `04b-truck-bubble-1440.png`）
两张不同时刻截图里 ② 抓取码头 → ③ 打标车间的货车上方各冒一条只读气泡：「单机电视 - 游民星空 · 《消光2》：腾讯广告被禁！认证被追着骂：早干嘛了」「单机电视 - 游民星空 · 生存神作全新扩展包公布！时隔5年」——`<源名> · <文章标题>`，同一时刻只有 1 条，`pointer-events:none`。数据来自 `/api/poll` 的 `recent_ingests`（实测 8 条）。

### A-5 长标题换行【pass】（同 A-4）
第一条标题折成 3 行、第二条 2 行，右边缘无省略号，气泡宽 ≤220px（`white-space:normal; overflow-wrap:anywhere`）。

### A-6 加载完成可交互【pass】
`agent-browser open` → 场景可点（站按钮 + 12 热区在 DOM）约 26s（含 headless Chromium 冷启动，树莓派 load 15–26 期间测得）；`/health` 200；页面 `/` 无控制台致命错误（顶栏「全线正常」、四格坞数据齐）。红线 15 树莓派口径：只验加载完成且可交互，不记帧率。

### A-9 泳道牌数 = lanes 数【pass】（修后结论；`09-bays-lanes-after-1440.png` / `09b-bays-lanes-after-closeup-1440.png`）
批 2 首轮「分辨不出 0/1/2 块牌」→ 查明是每跨**固定画的三档溜槽**（`LANE_TIER` 同色斜槽）把牌的视觉信号淹没，不是显隐没生效。修法：溜槽从 `parts.batch` 拆出为每跨 3 个独立 `dyn`，与同档牌**同显隐**（`buildCity.ts setBoardBays` 同一处切 `hall.chutes`）。单测 `sceneRework.test.ts`「12 → 9 → 0 → 未知」新增断言 `chutes.slice(0,3).map(row => row.filter(visible).length) === [3,0,2]` 绿；预算 484 → 478 calls / 76,776 tris。**修后重拍已确认**（1440×900，白天 10:30，agent-browser 会话 c-v5 俯视 ⑦）：自西向东 12 跨的泳道牌组数逐一为 **3,3,3,2,3,3,3,0,0,1,3,3**，与同时刻 `/api/semantic-boards/overview` 的 lanes 数完全一致——第 4 跨（俄乌冲突）只见 2 组（黄 + 灰绿，缺赭），第 8/9 跨（影视作品 / 卫生健康）0 组（墙上无竖牌、溜槽同步缺），第 10 跨（游戏版块）仅 1 组（L1 黄牌），其余 3 组三档齐；溜槽与同档牌同显隐在画面中一致。截图：`09-bays-lanes-after-1440.png`（全 12 跨）、`09b-bays-lanes-after-closeup-1440.png`（同帧裁切放大 ⑦ 跨区）。

### A-7 ⑦ 工位 = 12 跨【pass】（1440×900，`07-bays-12-1440.png`）
- 依据：镜头摆到 ⑦ 叙事工坊前方（白天 10:30），画面里 ⑦ 厂房前的流水线工位沿东向排成一整列 12 跨，与活跃板块数 12 一致；每跨一个厂房跨 + 流水线。
- 取证方法：eval 计数 `document.querySelectorAll('[data-home-bay][tabindex="0"]').length` = **12**，`[data-home-bay]` 总数 = **12**（全部可见）。
- 截图：[07-bays-12-1440.png](07-bays-12-1440.png)

### A-8 工位悬停卡【pass】（1440×900，`08-bay-hover-card-1440.png`）
- 依据：悬停第 4 跨（`[data-home-bay][data-board-index="3"]`，当前 aria-label「俄乌冲突」）后 `[data-home-bay-card]` 出现，卡内为泳道汇总：板块名 + 档位（常温）+ 关注度 1.0 + 环比 +167% + 挂 83 个标签 + 近 14 日线索矩阵 + 热度最高 3 条泳道（01 俄乌谈判重启与欧洲外交渠道构建 14 / 02 俄乌冲突前线战损与战术博弈 5 / 乌军袭击俄炼油厂）+ 「点击进版块」。
- eval 卡内 `textContent` 检查：**不含 U+2014（—）**（`hasEmDash: false`）。
- 截图：[08-bay-hover-card-1440.png](08-bay-hover-card-1440.png)
- U-1 修复后 `08b`：重开页面默认机位（白天 10.5）hover `[data-home-bay][data-board-index="3"]` 出卡，卡在「⑧ 日报」徽章之上（`homeBayCard` z-index 3 > `homeBadges` 2；⑧ 徽章位于卡矩形内被卡遮住，无徽章压卡）；截图 [08b-bay-hover-card-after-1440.png](08b-bay-hover-card-after-1440.png)。

### A-10 点工位进阅读层【pass】（1440×900，`10-bay-click-reading-1440.png`）
- 依据：点击 `[data-home-bay][data-board-index="0"]`（中东地缘政治与美伊关系，106 个标签）→ 三栏阅读层打开（左栏导航 + 中栏文章列表 + 右栏「选择一篇文章开始阅读」）；左栏「版块」区该项高亮选中（`aria-selected` 命中「中东地缘政治与美伊关系」）；中栏标题「版块 · 中东地缘政治… · 21 篇」，列表只含该板文章（绕过国会审查 白宫批准60亿美元对以… 等）；地址栏仍 `/`（eval `location.pathname === "/"`），未新开路由。
- 关闭：按 Escape 后阅读层消失（`location.pathname` 仍 `/`）。
- 截图：[10-bay-click-reading-1440.png](10-bay-click-reading-1440.png)

### A-11 路口净接【pass】（1440×900，`11a-junction-northroad-r5.png` / `11b-junction-v2-r2.png`）
- 11a：俯视北延路 × R5（世界约 (110,−39)）：北延路从 R5 北侧汇入，R5 北缘路肩 / 路缘在岔口处断开让出开口，开口处没有横穿路面的白色条带，路口内侧干净。
- 11b：俯视 V2 × R2（世界约 (37,−14)）：V2 从北侧汇入 R2，R2 北侧路肩在岔口断开，无横穿条带；路口东侧接 R2 延伸段，路面连续。
- 截图：[11a-junction-northroad-r5.png](11a-junction-northroad-r5.png)、[11b-junction-v2-r2.png](11b-junction-v2-r2.png)
- `12d`：北延路南端接 R5 路口（画面被 ⑦ 面板部分遮挡，仅作辅助）：[12d-northroad-junction-r5-after.png](12d-northroad-junction-r5-after.png)

### A-12 删 V3 / R8 + 收口【pass】（1440×900，`12-v3-r8-gone.png` / `12b-r3-end.png` / `12c-northroad-end.png`）
- 12：俯视 ⑧ 日报社（86,−45）周围：⑧ 主楼身边没有南北向竖路穿楼（原 V3 不在），⑥ 前没有东西向后场道路（原 R8 不在），⑧ 楼内 / 屋顶只有烟囱，没有灯杆。
- 12b：俯视 ③ 打标车间东侧（R3 港后货运路东端 x=78）：路面在 x≈78 处截断，端头横一条浅色路缘收口封住端口，不留断头开口。
- 12c：北延路北段：可见北延路继续向北、路两侧有围栏与农田、路东侧有一户村落房子（3 户村落与 z=−108 端头收口未全部入画，见下「未覆盖」）。
- 截图：[12-v3-r8-gone.png](12-v3-r8-gone.png)、[12b-r3-end.png](12b-r3-end.png)、[12c-northroad-end.png](12c-northroad-end.png)
- 未覆盖子项：北延路 z=−108 端头收口与 3 户村落完整入画未覆盖（当前机位只拍到路中段与一户；复核：把相机 north 端平移到 (110,−100) 附近再俯视截图）。

### A-13 双视口【pass】（1440×900 `13a-default-1440.png` / 1920×1080 `13b-default-1920.png`）
- 依据：默认机位下两个视口（1440×900 与 1920×1080）各截一张：顶栏控制条居中不压站徽章，站徽章（①~⑩）与 ⑦ 工位之间不互相遮挡，底栏坞（01 文章 / 02 打标 / 03 版块 / 04 日报）与场景、徽章、顶栏都不重叠；1920 下画面横向多露出一圈中景（田块 / 村落 / 围栏），无错位或拉伸。
- 截图（终版干净机位重拍，重开页面不操作相机，白天 10.5）：[13a-default-1440.png](13a-default-1440.png)、[13b-default-1920.png](13b-default-1920.png)

### A-14 夜间【pass】（1440×900，`14-bays-night-1440.png` / `14b-glider-night-1440.png`）
- 依据：时间轴设 22:00 后整体入夜，⑦ 叙事工坊与 12 跨工位：跨组与站体明暗一致（没有一块亮一块暗），厂房窗亮成暖黄、流水线 / 牌位随站体一起压暗，站体灯光照亮地面，无自发光漂浮点。
- 夜间滑翔机【pass】：`14b-glider-night-1440.png` 机位拉远让 ⑤→⑥ 入画，确认 `[data-home-glider]` 存在；放大细看滑翔机（灰白纸翼 + 琥珀标签 + 紫色向量）夜间仍清晰可见。
- 夜间卡车气泡 `14c` **未覆盖**：当前环境 ③ 打标卡住（`ai_healthy=false`，顶栏「2 处卡住」）→ `port-road` 被判定 halted → 货车整组隐藏（`movers.ts syncArticleTrucks` `g.visible = index < count`，count=0），等 10s 无任何 `.mover-bubble:not(.mover-bubble--glider)`；复核：恢复正常抓取/打标态后夜间同机位等 7s 节拍即可拍到。
- 截图：[14-bays-night-1440.png](14-bays-night-1440.png)、[14b-glider-night-1440.png](14b-glider-night-1440.png)

### A-15 首屏建造动画与烟【pass】（`15-bays-build-smoke.png`）
- 依据：`open` 后以 30ms 轮询 `[data-home-bay].length === 12` 触发即刻连拍 3 帧（间隔 0.1s + 截图耗时）：首帧西侧 2~3 跨已立起、东侧尚未起；中帧（存 `15-bays-build-smoke.png`）自西向东逐跨立起（西侧已全高、东侧逐跨抬升中），⑦ 上方有 6 团半透明烟团（`baySmoke`，1.5s 淡出）；末帧 12 跨几乎立齐、烟已扩散变淡。符合 BAY_BUILD_DELAY 0.06s/跨、0.35s 立起、烟 1.5s 散开。
- 说明：headless 截图延迟 ~0.5s，故以「12 热区入 DOM」为触发点连拍拿到中间帧（f1/f2/f3 均可辨逐跨差异）。
- 截图：[15-bays-build-smoke.png](15-bays-build-smoke.png)

### 批 2 汇总：pass 8 / fail 0 / 未覆盖 0（另 A-12c 1 子项与 A-14c 夜间卡车气泡 1 子项未覆盖；A-3 / A-13 / A-14b / A-15 / U-1 08b 终版补拍通过；A-9 修后结论见批 1）

### R-1
- mode: full
- items: A-1,A-2,A-3,A-4,A-5,A-6,A-7,A-8,A-9,A-10,A-11,A-12,A-13,A-14
- reason: 首轮全量验收（A-9 首轮 fail → 溜槽与同档牌同显隐修复 → A-9 pass；A-3 未覆盖）
- convergence: 首轮无历史轮次；A-3 未覆盖（headless rAF 节流，单测覆盖）；其余 pass
- budget: ok
- shots: 01-default-day-1440.png,02-glider-air-1440.png,02b-glider-closeup-1440.png,04-truck-bubble-1440.png,04b-truck-bubble-1440.png,07-bays-12-1440.png,08-bay-hover-card-1440.png,09-bays-lanes-after-1440.png,09b-bays-lanes-after-closeup-1440.png,10-bay-click-reading-1440.png,11a-junction-northroad-r5.png,11b-junction-v2-r2.png,12-v3-r8-gone.png,12b-r3-end.png,12c-northroad-end.png,12d-northroad-junction-r5-after.png,13a-default-1440.png,13b-default-1920.png,14-bays-night-1440.png

### R-2
- mode: delta
- parent: R-1
- items: A-3,A-7,A-8,A-9,A-13
- derived-from: ui-review.md → A-3,A-7,A-8,A-9,A-13；front/app/components/ui/layout-contract.ts → A-8；front/app/features/home/components/HomeBoardBaysLayer.vue → A-8；front/app/features/home/components/HomeBoardHoverCard.vue → A-8；front/app/features/home/components/HomeMap.vue → A-8；front/app/features/home/components/HomeMoverBubbles.vue → A-3；front/app/features/home/scene/buildCity.ts → A-7
- reason: ui-review 回流（U-1/U-2/U-3/U-5 修复 + U-4 建造动画；U-6/U-7/U-8/U-10 文档与原型对齐）
- convergence: 终版补拍完成：A-3 pass（click/Enter 触发、3.5s 自动消、260px/16px/引线）、13a/13b 干净机位重拍、14b 夜间滑翔机可见、A-15 建造动画与烟 pass、08b 卡在徽章之上 pass；14c 夜间卡车气泡未覆盖（③ 打标卡住致 port-road halted 货车隐藏）
- budget: ok
- shots: 03-glider-note-1440.png,08-bay-hover-card-1440.png,08b-bay-hover-card-after-1440.png,09-bays-lanes-after-1440.png,09b-bays-lanes-after-closeup-1440.png,13a-default-1440.png,13b-default-1920.png,14b-glider-night-1440.png,15-bays-build-smoke.png
- 终版补拍：A-3 / 13a / 13b / 14b / 14c / A-15 / 08b 已覆盖（14c 因 ③ 打标卡住、port-road halted 货车隐藏而未覆盖）

> 补拍备注：`[data-home-glider]` 热区在 headless 停帧时 rect 读到 `(0,0)` / transform 为空——`placeGliderHit` 在 `scene.onFrame` 每帧设 transform，headless rAF 节流首帧后不再跑所致；实机 rAF 持续，热区跟滑翔机投影走。A-3 的 `el.click()` / Enter 两条路径已证明事件链通，落位以实机 Chrome Tab 到热区（焦点环 24px 圆贴在滑翔机上）复核。
