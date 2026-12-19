# UI 验收审查 · rework-home-transport-and-board-bays

审查范围：`ui-verification/` 全部截图（含 18:28 新补的 `09-bays-lanes-after-1440.png` / `09b-bays-lanes-after-closeup-1440.png`）+ `report.md` + `ui-design.md` 八节（D1–D18 / State Matrix / Layout Contract / Acceptance）+ 批准原型 `ui-prototype/index.html`（`pano|air|truck|bays|debts` 五视角）与 `fixture.json` + `specs/home-pipeline-map/spec.md` + `review.md`(R-1/R-3/R-6/R-12)；代码只用于核对状态分支/层级/热区与截图证据的对应关系，不开浏览器、不补拍。
审查人：ui-review 子线程 2026-12-19

## 发现

### U-1【Medium】工位悬停卡被站徽章压住，卡面文字被遮
- 证据：`08-bay-hover-card-1440.png`（卡顶「挂 83 个标签」的「标签」被「⑧ 日报」徽章盖住；「⑦ 叙事工坊」徽章压在卡右下角）；`front/app/features/home/components/HomeMap.vue:464-468`（HomeBoardBaysLayer 在 HomeBadgesLayer 之前）；`HomeBoardBaysLayer.vue:133` 与 `HomeBadgesLayer.vue:265` 同取 `Z_INDEX.homeBadges`（`front/app/components/ui/layout-contract.ts:21`）
- 现象：卡与站徽章同档位、徽章 DOM 在后 → 徽章绘在卡之上；移进徽章区域还会触发徽章 hover/点击而非保持卡。1440×900 正常悬停即复现。
- 违反：ui-design D13 / Acceptance「1440 & 1920 无回归，徽章…与工位卡不互挡」（双视口检查项）
- 建议：工位卡层抬到站徽章之上（独立档位或渲染在 HomeBadgesLayer 之后），复测 1440/1920 下各跨悬停。
处置：已修复 — `front/app/components/ui/layout-contract.ts:23` 新增 `homeBayCard` 档位（在 `homeBadges` 之上、`homeStationPanel` 之下）；`HomeBoardBaysLayer.vue:136,141` 热区留 `homeBadges`、工位卡取 `homeBayCard`；`layout-contract.test.ts` + `HomeBoardBaysLayer.test.ts` 同步断言。

### U-2【Low】工位悬停/点击热区是投影 DOM 竖列（≈24px 宽），未接 canvas 跨盒射线拾取
- 证据：`HomeMap.vue:335-345`（onCanvasClick 只链 `pickGlider` / `pickStationAt`，未调用 `pickBayAt`；`useHomeScene.ts:328` 暴露了 `pickBay` 但全仓无 UI 调用）；`HomeBoardBaysLayer.vue:84-90`（热区宽 = 相邻锚点间距 − 4px）；`HomeBoardBaysLayer.test.ts:58-74`（28px 间距 → 宽 24px）；`10-bay-click-reading-1440.png`（点是 DOM `[data-home-bay]` 中心）
- 现象：设计 D13 / Interaction Contract 是「射线拾取该跨盒或该跨的屋顶 / 流水线投影区」，实际仅锚点处一条不可见 DOM 列可 hover/click；默认视口覆盖大致够（间距 28px 宽 24px），但点可见跨体（屋顶外沿 / 流水线 / 跨两侧）会落空；R-12 声称的「画布点跨 → pickBay」未在线。
- 违反：ui-design D13、Interaction Contract「悬停/点击 ⑦ 某跨（射线拾取该跨盒或屋顶 / 流水线投影区）」
- 建议：把 `scene.pickBayAt` 接回 `onCanvasClick`（与 pickGlider 同级、优先于站体），DOM 热区保留作键盘兜底；补默认机位点跨外沿复核。
处置：已修复 — `front/app/features/home/components/HomeMap.vue:343-350` `onCanvasClick` 链改为 `pickGlider → pickBay → pickStationAt`，命中跨 emit `open-reading { boardId }`；`HomeMap.test.ts` 补「pickBay 返回 3 → boardId=4、不开站面板」。

### U-3【Medium】缺数时工位卡仍输出占位横线「—」
- 证据：`front/app/features/home/components/HomeBoardHoverCard.vue:29`（`attentionText(board.attention)`）、`:32`（`trend.text`）；`front/app/features/tags/components/console/boardRadarHelpers.ts:42`（attention null → '—'）、`:54/:58`（last3Clues / prev3Clues 缺 → '—'）；`report.md` A-8 只验了数据齐全的「俄乌冲突」跨（`hasEmDash: false`）
- 现象：关注度未知或环比字段缺失时，卡片照常渲染「—」，没有按「缺数就不列那项」隐藏该行；A-8 的 eval 只覆盖完整数据态。
- 违反：ui-design D11（清掉 `—` 占位横线，缺数就不列那项）、spec「拿不到的数 MUST NOT 列、MUST NOT 填 0、MUST NOT 写占位横线」
- 建议：卡内按字段是否存在 v-if 隐藏对应 span；补 null 数据单测。
处置：已修复 — `HomeBoardHoverCard.vue:11,30,33` 按 `attention !== null` / `trend.text !== '—'` 用 `v-if` 隐藏对应项（未改 `boardRadarHelpers.ts` 返回值）；`HomeBoardRanking.vue:39-55,67-74` 同样过滤 aria 与趋势图标；新增 `HomeBoardHoverCard.test.ts` 断言无 U+2014、无「关注度」。

### U-4【Medium】板块列表未知（null）时 ⑦ 仍画满 12 跨，与「缺失 → 0 跨」契约相反
- 证据：`front/app/features/home/scene/buildCity.ts:311`（`boards?.length ?? nb` → null 时 12）、`:318`（牌数 0）、`:450`（初始 `setBoardBays(null)`）；`HomeMap.vue:119-126`（boards 未到/读取失败时 `bayBoards = null`）；`useHomeMapData.ts:159`（初始 null）；`sceneRework.test.ts:279-281` 断言「未知：跨全显、牌全隐」；`ui-design.md` Data Provenance「缺失时 0 跨（不画厂房），不猜」、State Matrix「空：无活跃板块 → 0 跨」；`report.md` 无该状态截图/说明
- 现象：加载中或 `/api/semantic-boards` 读取失败时场景仍显示 12 跨空厂房（只清泳道牌），R-4 只修了牌、没改跨数；首屏加载与失败态会误显示 12 个工位。
- 违反：ui-design D9 / Data Provenance / State Matrix
- 建议：二选一对齐——null → 0 跨（与 `[]` 一致），或在 ui-design 明确写「未知保留 12 跨结构」并补证据。
处置：已修复 — `front/app/features/home/scene/buildCity.ts:321-408` `setBoardBays(null)` 从未收到真实板块时 0 跨可见 + plinth 隐藏（收到过则保上次）；首屏 0→N 逐跨 `scale.y` 0.001 起、0.06s/跨延迟 + 0.35s smoothstep 立起；复用 ④ 烟几何/色在 ⑦ 上方 6 个 puff 1.5s 散开淡出（仅 0→N 放一次；9→12 不放）；`sceneRework.test.ts` 改测覆盖。

### U-5【Medium】滑翔机缺 DOM 热区 / 键盘入口，说明泡缺引线且尺寸位置偏离
- 证据：`HomeMap.vue:335-346` 只有 canvas `pickGlider` 命中，无 glider 按钮 / Enter-Space 路径（全仓无滑翔机 DOM 热区节点）；`HomeMoverBubbles.vue:53-63`（说明泡与卡车同用 `translate(-50%, calc(-100% - 12px))`，上方 12px 而非旁侧 16px）、`:177`（`max-width: 220px` 而非 260px）、无 `.mover-bubble--glider` 引线三角形；`report.md` A-3 未覆盖
- 现象：D6 / Layout Contract 要求的「投影 24px DOM 热区（键盘可达）」「一个三角形引线指向飞机」「≤260px 宽」「旁侧 16px」均未落；默认视口（13a/13b）滑翔机投影仅约 10px 且常被 ⑤ 标签库徽章压住，点击目标极小、键盘不可达。
- 违反：ui-design D6、Layout Contract 新浮层位置与尺寸表、Interaction Contract「点击 ⑤→⑥ 滑翔机（或它的 DOM 热区 / 键盘 Enter）」
- 建议：补投影 DOM 热区（可聚焦、Enter/Space、焦点环）与气泡三角引线，滑翔机泡宽 260 / 旁侧 16px；实机补 A-3 证据。
处置：已修复 — `HomeMoverBubbles.vue:71-134,190-196,237-276` 新增 24px `data-home-glider` 热区（tabindex=0、focus-visible、click/Enter/Space → `showGliderNote`）；说明泡改锚点旁侧 16px、越界翻左、260px 宽、`--glass-edge` 三角引线；`HomeMoverBubbles.test.ts` 补测。

### U-6【Medium】report.md 仍保留两条 A-9 且后者把当前判定拉回「未覆盖」；12d 未登记且画面没拍到路口；13a/13b 等终版截图仍是旧版
- 证据：`report.md` 既有顶部新写 A-9「pass（修后结论）」（点名 `09-bays-lanes-after-1440.png` / `09b-bays-lanes-after-closeup-1440.png`，18:28 新图，每跨牌组 3,3,3,2,3,3,3,0,0,1,3,3 与 lanes 一致，肉眼可辨 0/0 与 1 组与 3 组差异），又保留了旧的「A-9 …【未覆盖】」（行序在后面 → `ui-verification-trace.sh` 取最后一条，当前仍输出「未覆盖 2」；修前图 `09-bays-lanes-closeup-1440.png` 也还在盘）；`12d-northroad-junction-r5-after.png` 未被任一条目点名且画面里北延路×R5 路口被 ⑦ 站面板和底栏坞盖住，看不出让口；`13a-default-1440.png` / `13b-default-1920.png`（15:41）、`07-bays-12-1440.png`（15:04）、`14-bays-night-1440.png`（15:41）早于 `buildCity.ts` / `stationHall.ts` 的 17:48 改动（A-9 溜槽修复）；`report.md` A-8 描述还把卡脚的报告标题「乌军袭击俄炼油厂」算成第 3 条泳道（`08` 卡实为 2 条泳道 + 报告标题）
- 现象：A-9 证据现已补上，但报告账目重复冲突（trace 当前仍判未覆盖）；12d 是无依据且无效的路口截图；双视口/工位/夜间终版图尚未覆盖 17:48 后的代码。
- 违反：ui-verification 证据契约（截图对应当前代码 / 一锚终版唯一）；A-8 描述与实物不符
- 建议：删掉旧 A-9「未覆盖」条目与修前图（或明确标历史）；12d 删除或换无遮挡机位重拍并登记；17:48 后重拍 13a/13b（+07/14 若继续作终版证据）；纠正 A-8 文案。
处置：已修复 — `report.md:25` 批 1 A-9 改引 `09-bays-lanes-after-1440.png` / `09b-bays-lanes-after-closeup-1440.png`，删除批 2 重复 A-9「未覆盖」条并更新汇总；A-11 下（`:47`）登记 `12d` 辅助图；13a/13b/14 重拍归主线程。

### U-7【Low】原型 fixture 的卡车气泡说明与 D7/spec 冲突（原型本身有问题）
- 证据：`ui-prototype/fixture.json` `truckBubble.note` 与 `views.truck.callouts/caption` 写「长标题尾部截断省略」；`ui-design.md` D7「自动换行（≤220px 宽，不截断省略）」；`spec.md` Scenario「标题过长 SHALL 自动换行，MUST NOT 截断成省略号」；实机 `04-truck-bubble-1440.png` / `04b-truck-bubble-1440.png` 为换行
- 现象：实现与 spec/D7 一致（换行不省略），原型文案过期，属原型本身有问题，以实现 D7 为准。
- 违反：原型 ↔ ui-design D7 不一致
- 建议：把 fixture 的 truck 视角 caption/callout/note 改为「自动换行、不截断」。
处置：已修复 — `ui-prototype/fixture.json`（`:1181,:2045,:2051`）与 `index.html` 内联副本的 `truckBubble.note` / `views.truck` callouts / caption 由「截断省略」改「自动换行、不截断」。

### U-8【Low】空中航线只有运动轨迹、无可见航线图形（与原型「3D 曲线航线」不一致）
- 证据：`front/app/features/home/scene/movers.ts:655`、`animate.ts:130` 仅把 `AIR_ROUTE` 当运动曲线，没有航线 mesh / 线段；`ui-prototype/index.html:769-770` 方案画出虚线 polyline 航线；`02-glider-air-1440.png` / `02b-glider-closeup-1440.png` 静止画面只见滑翔机、无轨迹线
- 现象：D3 / spec「两者之间有一条空中曲线航线」在实机静止画面读不出「航线」；是运动路径还是需要可见线，请主线程确认（观察，不武断判 fail）。
- 违反：ui-design D3 / 原型 air 视角（观察）
- 建议：若需「看得见航线」补淡虚线轨迹；否则在 ui-design 注释「航线 = 运动路径，不画线」。
处置：已采纳（用户拍板不画航线）— `ui-design.md:59` D3 备注加「航线只作运动路径，场景不画可见航线（2026-12-19 用户拍板）」。

### U-9【Low】未覆盖项缺实机证据（复核方法写清，可接受但须补拍）
- 证据：`report.md` A-2（28s 循环 + 首尾淡入未连续取证）、A-3（未覆盖）、A-12c（北端收口 + 3 户村落未完整入画；`12c-northroad-end.png` 只见路中段与 1 户、路出画）、A-14（夜间滑翔机不在画面；`14-bays-night-1440.png` 只拍 ⑦）；夜间气泡玻璃也未取图
- 现象：主故事相关项目前只有文字复核方法或单测（`sceneRework.test.ts` 覆盖 AIR_ROUTE 高度、`HomeMap.test.ts:763` 覆盖 pickGlider 说明泡），无实机静态证据。
- 违反：ui-design Acceptance 对应条目（证据缺失）
- 建议：按移交清单补拍后闭环；临时可接受的前提是补拍。
处置：已采纳 — 随 U-5 / U-6 处置；A-3 的 DOM 热区已补，实机补拍（A-2 / A-3 / A-12c / A-14）归主线程。

### U-10【Low】ui-design Acceptance 仍是「（实现后补）」，report.md 零 R 轮次账
- 证据：`ui-design.md` Acceptance 节标题「（实现后补）」，无 Delivery Contract 表（A-ID / 必验视口）；`report.md` 无 `### R-<N>` 块（`ui-verification-trace.sh` 当前通过，但轮次账 fail-open，无 derived-from / full 理由 / convergence 可审计）
- 现象：验收条款与 A 条目无编号映射；轮次预算与收敛不可审计。
- 违反：ui-design 交付合同与 ui-verification 轮次账格式契约（门禁当前 fail-open）
- 建议：主线程补 Delivery Contract 表与 R-1/R-2 轮次块（或确认本 schema 豁免并留痕）。

## 汇总

- 严重度计数：High 0 / Medium 5（U-1、U-3、U-4、U-5、U-6）/ Low 5（U-2、U-7、U-8、U-9、U-10），共 10 条。
- 窄屏：design 决策为场景与两层浮层均不挂，`HomeMap.vue:443` `<template v-if="!narrow">` 包裹 canvas / BaysLayer / BadgesLayer / MoverBubbles 已核，无需 375/390 截图。
- 四态覆盖：正常态有实机图（A-1~A-14，A-9 已补修后图）；加载态 / 空（0 板）/ poll 失败 / 板块 <12 / >12 / lanes 缺失仅单测（`HomeMoverBubbles.test.ts` 空与 failed 不冒泡、`sceneRework.test.ts` 12→9→0→未知与 budget、`HomeMap.test.ts` 滑翔机说明泡）**或代码核对**，无实机截图；`boards===null` 状态与契约冲突见 U-4。
- 设计质量四项：
  - 设计质感：协调统一——纸面低模城 + 统一玻璃浮层，昼夜色调一致（`14-bays-night-1440.png` ⑦ 跨组与站体同暗、窗暖光）；唯一破相是悬停卡被徽章压住（U-1）。
  - 原创性：定制折纸滑翔机（两片纸翼 + 中脊 + 翼下橙吊牌 / 紫桁架两件，`02b-glider-closeup-1440.png` 可辨）+ 数据驱动厂房跨，非模板 / 非组件库默认样式，合格。
  - 工艺细节：字号层级、间距、等宽数字与 `--font-sans` 气泡一致；瑕疵为 U-1 层级遮挡、U-5 气泡引线/尺寸缺失、U-3 缺数占位横线。
  - 功能可用性：主入口（坞 / 站 / 工位）清楚，工位悬停出卡与点击进阅读层（`08` / `10`）可完成；短板是滑翔机默认视口目标极小且无 DOM 热区/键盘入口（U-5）、热区非射线拾取（U-2）、A-3 无实机证据。

### 原型契约对照表（D1–D18）

兑现 10（D1、D2、D5、D7、D8、D10、D12、D14、D15、D17）/ 部分 8（D3、D4、D6、D9、D11、D13、D16、D18）/ 缺证据 0

| 决定 | 结论 | 证据 |
| --- | --- | --- |
| D1 ⑤→⑥ 载体改空中 | 兑现 | `flowSemantics.ts:29` `carrier:'air', entity:['tag','embedding']`；`02b` 翼下两件 |
| D2 折纸滑翔机造型 | 兑现 | `02b-glider-closeup-1440.png`（两翼 + 中脊 + 橙吊牌 + 紫桁架）；`movers.ts` makeGlider |
| D3 3D 曲线航线（两端不落地） | 部分 | `02`/`02b` 在空中、地面无小径；`AIR_ROUTE` 单测；但无可见航线线（U-8） |
| D4 28s 循环 + 首尾淡入 + 无贴地影 | 部分 | `02b` 无贴地影；28s 循环与淡入未取证（A-2）；R-3 翼面已修 |
| D5 恢复可见 | 兑现 | `movers.ts:1121` 去掉强制停发；`02` 可见滑翔机、无地面空走 |
| D6 点滑翔机只读说明泡 | 部分 | 文案/3.5s/Esc 单测（`HomeMap.test.ts:763`、`HomeMoverBubbles.test.ts`）；缺 DOM 热区/键盘与引线（U-5）、A-3 未覆盖 |
| D7 卡车气泡 | 兑现 | `04`/`04b`：`源名 · 标题`、同时 1 条、长标题 3 行换行无省略；`HomeMoverBubbles.test.ts` 空/failed 不冒 |
| D8 `recent_ingests` 数据口径 | 兑现 | `report.md` A-4 实测 poll 8 条；气泡缺段/失败不冒泡由单测覆盖 |
| D9 跨数 = 活跃板块数（封顶 12） | 部分 | N=12：`07`/`13a`/`13b` + DOM 12 热区；N=9/0 仅单测（`sceneRework.test.ts:245`）；null 行为偏离（U-4） |
| D10 泳道牌数 = lanes 数 | 兑现 | `09-bays-lanes-after-1440.png` / `09b-bays-lanes-after-closeup-1440.png`（修后图：逐跨牌组 3,3,3,2,3,3,3,0,0,1,3,3 与 lanes 一致，0/0 与 1 组与 3 组可见）+ 单测 `sceneRework.test.ts:245-285`（chutes 同显隐） |
| D11 工位悬停卡复用 + 无 `—` | 部分 | `08` 卡字段齐、与底栏同组件、无 em-dash（有数据态）；缺数态仍出 `—`（U-3） |
| D12 点击工位进阅读层按板筛选 | 兑现 | `10-bay-click-reading-1440.png`：左栏选中「中东地缘政治与美伊关系」、21 篇该板文章、地址栏 `/`、Esc 关闭 |
| D13 两新浮层 + 统一玻璃 | 部分 | 均用 `AppGlassSurface`、气泡 `--font-sans`、零新定时器；但卡层级被徽章压（U-1）、热区非射线（U-2）、缺滑翔机 DOM 热区（U-5） |
| D14 删 V3 + R3 东端收口 78 | 兑现 | `12-v3-r8-gone.png`（⑧ 无竖路）、`12b-r3-end.png`（端头路缘封口）；`sceneRework.test.ts:359` |
| D15 ④ 烟囱不改 | 兑现 | ④ 烟囱在 `02`/`04` 原位不动，代码未动 |
| D16 删 R8 + 北延路接 R5 + 北端收口/3 户 | 部分 | `12` R8 不在、`11a` 接 R5 净接、`12b` R3 收口；`12c` 未拍到 z=−108 端头收口与 3 户村口（U-9） |
| D17 删 ⑧ 楼内路灯 | 兑现 | `12-v3-r8-gone.png` ⑧ 楼内/屋顶无灯杆，仅路侧灯 |
| D18 路口净接（路肩断开让口） | 部分 | `11a`/`11b` 路肩断开、无横穿条带、无端墙；闪烁无法静帧证明；`12d` 未拍到路口（U-6） |

### 移交（需主线程补拍 / 处理）

1. **A-3 点滑翔机说明泡**（实机 Chrome；同时验再点 / Esc / 点空白、Network 无新请求）——先处理 U-5 的 DOM 热区/引线。
2. **A-2 28s 飞行循环 + 首尾淡入**（非节流实机，多帧或录屏）。
3. **A-12c 北延路 z=−108 端头收口 + 3 户村口完整入画**（相机平移到 (110,−100) 俯视）。
4. **终版重拍 13a/13b**（1440×900 / 1920×1080，17:48 后代码）；`07`/`14` 若继续作终版证据同步重拍；`12d` 删图或换无遮挡机位重拍并登记。
5. **A-14 夜间滑翔机**（以及夜间气泡玻璃）补拍。
6. 文档侧：删掉 `report.md` 旧 A-9「未覆盖」条目与修前图（U-6）；纠正 A-8 的「第 3 条泳道」描述；`ui-design.md` Acceptance 补 Delivery Contract 表；`report.md` 补 R 轮次账（U-10）；改 `fixture.json` 卡车截断文案（U-7）。
处置：已修复 — `ui-design.md:162-178` Acceptance 去「（实现后补）」并补 A-1…A-14 Delivery Contract 表；`report.md:67-84` 补 R-1（首轮 full）与 R-2（ui-review 回流 delta，待主线程重拍 13a/13b/A-3）。

