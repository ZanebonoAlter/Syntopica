
## v64 场地重构影响面清单

## v64 场地重构（布局/道路/装饰）影响面清单

### 要改的位置（行号为改动前）
- `index.html:539-550` SITES 坐标块（9 站 x/z）
- `L551-556` ROADS（9 条边）
- `L561-568` ZONES（6 个分区矩形）
- `L569` GROUND {w:40,d:23}
- `L597` LEVELS（map 100 / isle 34 / focus 10 / inspect 4）
- `L618` FIT_BOX {map:{x:62,z:44}, isle:{x:21.5,z:13}}
- `L812-814` decorCount / decorPts / decorMeshes 声明
- `L1099-1100` `buildDecor()` 调用 + `window.__DECOR_COUNT`
- `L1104-1220` `buildDecor()` 函数整体（23 类装饰：煤堆/传送带/烟囱/龙门吊/跨海栈桥/缓冲车挡/装卸月台/集装箱垛/冷却塔/变电所/道岔/信号灯/罐车/筒仓/成品圆筒/装货月台/货车/水塔/围墙大门/路灯/储罐/小车/中央大道）+ `__DECOR_PTS` / `__DECOR_AUDIT`
- `L1243-1256` `addRoadPath` 的 `bends` 表（3 处折弯）+ `clip()` 用 NODE_GEOM 原始 foot
- `L1390-1396` buildSites 的 `buildingScale` 白名单 + `plinth()` foot
- `L1420` `arcR` 用 NG.foot
- `L1044/1051` 底板 BoxGeometry(GROUND.w,.5,GROUND.d)
- `L1090-1091` 点阵网格按 GROUND 铺
- `L914` / `L959` buildIslandSurroundings 用 GROUND.w/2, d/2 算外圈与岸线
- `L22856-22862` zoneLabels 用 ZONES 取锚点
- `L1252-1254` clip：`foot[0]*1.725/2` 是「半 foot × 1.725」的留白系数

### foot 消费点（改缩放必须同步）
`siteFootLong` L602-603 / `clip()` L1252-1254 / `plinth` L1396 / `arcR` L1420 / `buildPartsStation` 台基 L21524（组内局部，随组缩放，无需改）/ tag 车间 L22524、L22559（tag 缩放不变 1.5）

### 关键结论
- 精修站全部 `buildingScale=1`，scene 里站体尺寸 = parts.json 的 foot。改 1.25 要同时改 `plinth`/`arcR`/`clip` 三处 foot，否则路会切进台基。
- `siteFootLong` 的基准 2.2 是 feed 的 foot；若所有精修站统一 ×1.25，比值不变 → **相机自适应逻辑不用改**（tag/fetch 的 1.5 非均匀缩放被 clamp 吸收）。
- `buildDecor()` 删掉后 `window.__DECOR_AUDIT` / `__DECOR_PTS` / `__DECOR_COUNT` 全部消失，需检查验证脚本是否引用（v57 前用过）。

<!-- pinned 2026-11-09T09:00:56Z -->

## 微缩世界讨论：真实业务不是九站环线

只读核对结论（2026-11-09）：现原型 ROADS 的视觉环线不可当业务因果链。向量完成触发 per-tag 版块匹配，日报以版块/当天 event 标签/已有话题质心生成；board_stories 在 SaveReport 后归属，并非“事件归并后才提供日报正文素材”。搜索是查询读取，不应表现为返工生产线。发现的候选/推荐仅用户 accept（必要时填参验证）后创建 feed，候选池更新不等于已订阅；不存在 report→discovery 的生产依赖。动画数据边界：processing 是在处理的文章/标签任务数，不是员工人数；当前静态 data.json 不支持真实逐条运输或持续 searching，现有原型按存量非零恒流会误导。后续应区分真实状态/真实事件、明确标识的工序演示、无数据的未知态；统一资讯实体需保持来源身份与文章→标签/聚合的关联，不把所有派生对象当同一原件。用户本轮仅要求讨论，尚未批准新布局或实现。

**引用**：backend-go/internal/domain/topicgraph/service/daily_report_orchestrator.go、docs/reference/flow/daily-report.md、docs/reference/flow/discovery.md、docs/reference/flow/reading.md、docs/reference/flow/semantic-board.md、openspec/changes/add-home-pipeline-status-page/ui-prototype/index.html:ROADS

<!-- pinned 2026-11-10T02:20:59Z -->

## 外部参考 site-to-map 环境层实现事实（MIT，非本项目实现）

外部参考仓库 https://github.com/dofy/site-to-map（调研版本 `641432a381160d6b914001984cec8205e6f96e18`；MIT，Copyright (c) 2026 Seven；本地浅克隆 /tmp/s2m，仅作参考，未装入仓库/未安装 skill）。以下是「环境丰富但不杂乱」的源码证据，均属外部实现、非本项目现状：

1) 地形台地化 + 分面调色：engine/map-engine.js:753-760 `terraceStep=.3`，`terrace()` 把高度量化到 0.3 台阶并在 0.6~0.9 段用 sstep 平滑；`H()`(762-770) 按 `farness` 在台地/原始高度插值，道路 1.2u 内压平到 `h0-.02`，河道 `r.w+1.2` 内压到 -0.85。面分类 ~770-790：每三角形按高度/坡度落 9 类（sandWet/sand/cut/stone/slate/snow/meadow/grass/olivegrass），`slope>0.3` 且近处→`cut`（削坡断面 kraft 色），每面乘 jitter 0.93~1.05。纸感来自「每面一色+微抖动」，无贴图。
2) 树=规则否定的抖动网格+实例化：`blocked()` 1199-1209 给出避让半径（田 .5 / 城内半径 / 街道 .4 / 城墙带 ±.35 / 外路 .75 / 河 w+.45 / 建筑半径）；网格 .55 抖动，`forestDens>.56` 保留率 .8 否则 .05；5 种树冠 mergeGeometries 合一几何 + InstancedMesh 冠/干（10 drawcall）+ 逐实例 tone 调色（1182-1245）。
3) 道路是「有厚度的纸带」：846-891，半宽 .42、侧壁下探 .22（kraft 色）、圆头端帽压接缝、进城镇高度接 `city.y-.02`（sstep 0~1.4）；左边缘每 9 个采样点一个里程碑(.1×.18×.06)；过水处加桩+双线栏杆+桥墩。
4) 地块与镇界：每楼一块 `irregular(7,.7,.92,seed)` 厚 .04 薄板（paper/road 交替、随机旋转，1108-1110）；街道从广场 `bend()` 放射到每楼（横向偏移≤22%），镇内 .4 / 入口 .56，路灯只挂隔一条街的外侧（w/2+.1，1028-1042）；镇墙/树篱 46 段折线在 .98 半径，遇街口留缺口（<.85 跳过），每 2 段垛口、每 7 段塔（1044-1057）。
5) 建筑细节分层：`roofPrism` 出檐 .06/.1（360-365）；`panes()` 真盒子四面窗（亮玻璃 .3 / 暗 .4 / 木框 .3），`windows()`/`timber()` 纯墨线（345-387）；每楼必带门 .15×.26、烟囱概率 .6；`annex()` 13 种附属件（hut/tower/stall/barrels/crates/stairs/bench/well/lantern/cart，388-430）——附属件是建筑功能外延，不是装饰堆。
6) 观感靠一个后处理 shader 而非更多模型：`post`(276-320) 深度拉普拉斯+法线差出墨线（edgeK .82），按焦距算 CoC 做 16 采样螺旋景深，雾按距离抑线宽；灯光 hemi 1.75 + 平行光 2.1、3072² 阴影图、`shadowMap.autoUpdate=false`（246, 330-337）；全体 MeshLambertMaterial{flatShading:true}（257-259），墨线两档 .45/.85。

**引用**：外部 /tmp/s2m/skills/site-to-map/engine/map-engine.js:753-770、外部 /tmp/s2m/skills/site-to-map/engine/map-engine.js:1182-1245、外部 /tmp/s2m/skills/site-to-map/engine/map-engine.js:846-891、外部 /tmp/s2m/skills/site-to-map/engine/map-engine.js:1002-1110、外部 /tmp/s2m/skills/site-to-map/engine/map-engine.js:345-430、外部 /tmp/s2m/skills/site-to-map/engine/map-engine.js:276-337

<!-- pinned 2026-11-13T09:41:25Z -->

## city-workflow 现有环境层空白点与可复用钩子（03 总览基线内）

原型未被 CodeGraph 索引（索引语言仅 go/js/ts/vue/yaml，无 html），下列为直接读 openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html（2421 行，SHA 324ec5ce…）所得。

现状（环境层几乎为零，故「周遭细节缺失」成立）：
- 地面只有三块平面色：`addDistrictPaving()`(1793-1797) 用 `flatRect(...,0.014, DISTRICT_PAVE[id])`；`addStreets()`(1798-1814) 街道 y=.028 / 广场 .03 的 `flatRect` + `lineLoop` 墨线（街口 opacity .50、广场 3 条横线 .14、院落 2 条 .12）。没有厚度、侧壁、地块板。
- 接地靠假阴影：`shadowTexture()`/`contactShadow()`(732-764) 是 canvas 贴图矩形（opacity .20，偏移 -0.30/-0.46），`renderer.shadowMap.enabled = false`（~1862）。
- 场景常量：`GROUND = {x0:-40,x1:40,z0:-27,z1:27,thickness:0.7}`(356)；1 布局单位 ≈ 1/2.4 层楼高(349-352)；ECS 级 `ELEV=0.85`(684，≈48.7°)；`THREE.OrthographicCamera`(1841)；相机由 `solveCam()`(1323-1331) 按 extent 求 `viewH`，px/u = S.H/CAM.viewH(1904)。
- 墨线：`inkEdges()`(784-793) 每 mesh 一套 EdgesGeometry(25°) 线材质 opacity .26；`lineLoop`/`rectLineXY` 各自新建材质——环境件增多会线性涨 drawcall，需实例化/合并。
- 已有可复用探针：`__CITY_STATE()`（含 viewH / pxPerUnit / 工位 AABB / 投影框重叠）、`__CITY_VISIBLE('station'|'worker'|'card')` 遮挡感知像素差、`__CITY_GROUND_POINT()`、`__CITY_PICK/HIT_AT`。环境层的「不遮 03」判据可直接用前两个，无需新造。
- 03 已认可基线：南墙开间 x[-17.2,-3.1] 永久敞开、工位 AABB x[-15.91,-3.68] y[0.30,2.90] z[-13.28,-10.79]、整组 scale 2.1；屋脊/山墙/北墙保留。视线来自 +z 南侧，配景是否遮挡必须依据总览/近景的真实投影与 `__CITY_VISIBLE` 差分实测，保住1440下工位宽201px/人高22px/卡宽20px的可见基线；前方0.4~1.2u、限高0.35u只是未验证的调研设想，不作为既定约束。
- 街道语义保护（主线程核正）：当前 `city-workflow.html:addStreets()` 的九条街巷是静态通行铺装，不是数据流；没有调研初稿所称的1.15宽流带/弧长方向三角，那是与旧版表达混淆。环境只能强化街道、院落等空间组织，不凭通路连接制造业务因果，不加暗示任务运输的箭头/流动短划。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html:356、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html:1793-1814、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html:732-793、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html:1323-1331、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html:1841、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html:1904

<!-- pinned 2026-11-13T09:41:25Z -->

## 环境参考复核：当前街道是通行铺装，装饰遮挡以现有探针实测

主线程定点复核city-workflow.html:1791-1815：addDistrictPaving/addStreets只生成分区平面、九条街巷/广场/院落铺装与静态墨线，没有调研初稿所称1.15宽数据流带或弧长方向三角，不能混用旧index.html的ROADS表达。街道连接不是业务因果。环境候选可复用__CITY_VISIBLE('station'|'worker'|'card')的遮挡感知像素差，保护1440下已认可的201px工位宽/22px人物高/20px卡宽；未实测的0.35u配景限高不能升级成约束。外部参考site-to-map已核对版本641432a381160d6b914001984cec8205e6f96e18，MIT Copyright(c)2026 Seven；参考其分层/避让/实例化方法，不照抄不同尺度参数，不执行外部skill。用户已认可03总览可见工序；本轮仅调研周边环境和后续高楼精修，尚未创建或批准city-workflow-env候选。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html:addStreets、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html:__CITY_VISIBLE、https://github.com/dofy/site-to-map/blob/641432a381160d6b914001984cec8205e6f96e18/skills/site-to-map/engine/map-engine.js

<!-- pinned 2026-11-13T09:57:44Z -->

## 03建筑＋小院是独立单模块候选，体量与工位平移尚未获城市布局批准

新原型ui-prototype/module-03-workshop.html只含一栋03与10件小院配景，使用__MOD_STATE/__MOD_PICK/__MOD_HIT_AT/__MOD_VISIBLE等探针。新壳体占地20×5.2，双坡檐6.2/脊7.26；原城市03仍26×10，旧8页完全保留，尚未把新占地嵌回城中。工位保持已认可2.1倍均匀与原10.2s节拍，仅整组原点从(-10.3,.3,-11.55)平移到(-.6,.3,-1.10)。主线程实际投影点(969,618)射线命中03，near→返回仍播放、暂停转俯视冻结；单scene/renderer、sceneChildren6/listen20/rafMax1。HTTP/file账本71/71，资产入口32项通过（31旧文件与139节点manifest）。用户现已认可03方向，并授权其余八栋按“建筑＋周边”各做一遍后统一审阅，不再逐栋等待批准（见module-batch-plan.md与根故事S8）。整城布局/新占地仍未获整合批准；S6环境页被指出不协调，仅保留对照，不能用它当风格基线，也不能自动按新占地改原城市。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/module-03-workshop.html、openspec/changes/add-home-pipeline-status-page/ui-prototype/module-03-workshop-verification.md、openspec/changes/add-home-pipeline-status-page/test-cases.md:故事 S7

<!-- pinned 2026-11-14T08:47:29Z -->

## 单栋批次共享保护与原始运行记录入口

清理后的保护唯一入口为 ui-prototype/module-batch-assets.json + module-batch-assets-verify.py：schemaVersion=1，activeSources为路径→SHA字典，requiredActiveSources为必需路径；transition保留原776清单/stamp摘要与416授权退役路径，360只指迁移当时未变，不是当前776/776。已核验至08时活动源52项；新模块仅追加自身已完成源码，fixture.json按modules['NN']改自身键，协调md/图片/运行账本不永久冻结。共享module-batch-runs.jsonl已首次导入现存08的8份完整运行对象，字段recordType=import-existing-run、observedAtUtc、sourceFile、sourceFileSha256、run；这不是执行当时写入，更不是恢复误覆盖的旧55b…HTTP40/40。08当前ac48fab…两路径48/48原始对象均在。后续完整run需先追加日志再更新latest，避免新旧版本同名覆盖失证。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/module-batch-assets.json、openspec/changes/add-home-pipeline-status-page/ui-prototype/module-batch-assets-verify.py、openspec/changes/add-home-pipeline-status-page/ui-prototype/fixture.json、openspec/changes/add-home-pipeline-status-page/ui-prototype/module-batch-runs.jsonl

<!-- pinned 2026-11-15T12:52:13Z -->

## 九栋审阅样板与城市原型是两条独立制品线

当前审阅入口 ui-prototype/modules-review.html 展示 module-01…09 独立样板截图并跳转对应单栋页面；城市原型 ui-prototype/index.html 使用 nodes/*/parts.json 的城市几何，两者同编号并非同一栋，样板未并回城市。03 城市几何为手工生成，未使用 nodes/03 parts.json。单栋 03/06/08/09 有工序演示；01/02/04/05/07 为静态造型。07 独立展厅仅有概览/近景/俯视瞬切，暂无工序动画；城市版 07 则是另一套圆柱仓。上述为代码与现有审阅截图核对，不代表用户认可。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/modules-review.html、openspec/changes/add-home-pipeline-status-page/ui-prototype/node-decisions.md、openspec/changes/add-home-pipeline-status-page/ui-prototype/module-07-board-hall.html、openspec/changes/add-home-pipeline-status-page/ui-prototype/index.html

<!-- pinned 2026-11-16T03:26:34Z -->

## 首页3D可视化真实目标 + 历史无Blender（glTF为未启用空插座）

【Blender 结论】历史上从未用 Blender。全仓 grep -ril 'blender'（排除 node_modules/.git/vendor）仅命中 6 文件，全是产品自己抓回的 AI 新闻实体（demo/seed/seed.sql 的 'Blender 开源3D创作软件'/'BlenderMCP'/'Blender Vulkan后端'、backend-go/.tmp-entity-resolution-eval/data/aux_pool.tsv），change 目录 0 命中。

【最接近 Blender 的历史遗留 = glTF 接口，但从未启用】ui-prototype/node-decisions.md「全局 → 模型接口」行：`SITE_MODELS` 挂载点 + model-spec.md：glTF `{id}.glb`，材质槽 body/roof/detail/emit，单栋三角面数 ≤8k，加载失败警告并回退盒体。代码里留了插座：ui-prototype/index.html:342 `<script src="vendor3/GLTFLoader.js">`、:349 `const SITE_MODELS = {feed:null,...,discovery:null}`（全 null）、:1473 `if (SITE_MODELS[s.id]) loadSiteModel(...)`、:25870 `loadSiteModel()`。change 目录内 0 个 .glb/.gltf/.blend 文件 → 空插座。

【实际建模管线（v58 定型，至今唯一在跑）】真实数据 → 造型决策 → parts 列表 → Anatomy 等距 SVG 定型 → 人工评审 → parts.json 内联 → three.js 转换 → 检视档验收。工具是代码：ui-prototype/nodes/<id>/build.mjs 引 /home/zanebono/.agents/skills/anatomy/kit/iso-kit.mjs（3D 常量 → fitProjection → 等距 SVG 线稿）；parts.json 是唯一几何真源（8 站，79–105 件/站）。渲染栈 vendored three.min.js 正交投影（v3 起取代 p5；vendor/p5.min.js 为 v2 遗留已不引用）。

【3D 可视化真实目标】首页 `/` 由三栏信息流改为「脉络地图」：只读、9 站 6 区 9 边、四档变焦、双主题、巨幅地图（平台只是被红圈标出的一块地）、站点即门 + 两处钻取。状态由纯函数 deriveHomeMap()/diagnose() 推导（不落库不存 flag），9 站状态互不排斥，诊断条 12 级优先级。数据红线：缺失显示「—」不填 0 不估算；覆盖率 ≠ 健康率；边只表达运转/堵住/停，不表达吞吐速率；小人 = processing 篇数，1 箱 ≈ 100 篇（1084 → 11 箱）。见 proposal.md、ui-design.md L5-248、L134-216。

【小城市布局真实目标】三层：① 制图语言优先，平台外乡道是制图符号、数据流只有 9 条 ROADS、街道是通行铺装不是数据流（explore-findings.md 2026-11-09/13 核对）；② 空间组织（街巷/院落/门廊/台基 + 纸艺微缩材质线重）；③ 被否定的「工序传送带」解读（v57 用户评「其他都是堆方块了」；08 样板「人在办公写作，不是一条传送机器」）。两条独立制品线：整城 index.html + nodes/<id>/parts.json vs 单栋 module-NN-*.html，同编号不是同一栋，样板未并回城市，城市布局至今未获批（ui-approval: pending）。

【现状】2026-11-16 统一审阅入口 modules-review.html 完成（HTTP 64/64、file 36/36、57 活动源），九栋候选待用户统一风格意见；ui-approval 仍 pending，未实现、未部署。历史操作账本：.pi/harness/events.db 共 15088 条（2026-11-04→11-16），subagent.dispatch 160、gate.check 362、mode.set 45、pin.write 8。

**引用**：openspec/changes/add-home-pipeline-status-page/proposal.md、openspec/changes/add-home-pipeline-status-page/ui-design.md:349、openspec/changes/add-home-pipeline-status-page/ui-design.md:647、openspec/changes/add-home-pipeline-status-page/ui-design.md:708、openspec/changes/add-home-pipeline-status-page/human-feedback.md、openspec/changes/add-home-pipeline-status-page/module-batch-plan.md、openspec/changes/add-home-pipeline-status-page/explore-findings.md、openspec/changes/add-home-pipeline-status-page/ui-prototype/node-decisions.md:24、openspec/changes/add-home-pipeline-status-page/ui-prototype/index.html:349、openspec/changes/add-home-pipeline-status-page/ui-prototype/index.html:25870、openspec/changes/add-home-pipeline-status-page/ui-prototype/nodes/01-feed/build.mjs:1

<!-- pinned 2026-11-16T03:55:51Z -->

## 城市白模基线与已认可工序复用边界

用户认可 07 修复版风格，并授权先做统一尺度城市白模，再按 08/09、01/02/04/05、03/06 顺序逐栋改造，最后统一审阅；这不等于批准整城布局或正式 UI 合同。旧 `ui-prototype/space-skeleton.html` 的 STATIONS 表提供九站地块与道路参考（底板 80×54），不是新城市最终定案。`city-workflow.html` 只把 03 工序接到旧城市；03/06/08/09 各自现有工序封装在独立 HTML，并非直接可导入组件，需提取工位、时间轴和动作身份；09 人工接受前不得自动登记。07 修复 GLB 含地台、街道和远景配景，不能将其当作仅有建筑的独立件直接重复拼入城市。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/space-skeleton.html、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-workflow.html、openspec/changes/add-home-pipeline-status-page/ui-prototype/blender-pilot-07/preview.html、openspec/changes/add-home-pipeline-status-page/ui-prototype/module-09-consultation.html

<!-- pinned 2026-11-17T01:06:08Z -->

## v17 摸底：可移动物体的 rig 结构（船/车/手推车/吊具/批次箱/工人）
<!-- goal: G5 -->

文件 `city-assembly-01/city-grid.js`（4553 行）。通用工具：`group()` = `new THREE.Group()` 直接 `scene.add`（L1030）；`part(g,...)` = `box()` 建 Mesh 再 `g.add(m)`（L1031）。

## 1 驳船（3 艘）
- 构造 `vessel(tint,roof)` L1034-1046：`const g=group()` → **THREE.Group 挂在 scene 上**。子件：`hull.clone()`（Mesh，`rotation.x=-π/2`、`y=-.22`）、甲板 `.48`、`艏缘`（`bow.name='艏缘'` L1037，v16 用它量船首朝向）、船楼、两侧窗、顶棚、桅杆、3 个舷侧护木+栏杆。全部按船体局部坐标挂 `g`。
- `boats=[vessel(...),vessel(...)]` L1047（旧双船）；`flowBoats=[...boats,vessel(0x43536a,0xba9066)]` L1049（三船轮班）。
- 编号牌 L1050-1067：`PlaneGeometry` 两舷（`rotation.y = side===1?0:Math.PI`）+ 顶面（`rotation.x=-π/2`），`boat.add(mark)`。
- `holdCovers` L2526：`part(boat,-.78,.86,0,...)` 挂到船上，每帧只改 `rotation.x`（drawHarbor L3021）。
- 每帧：`vesselsAt(t)` L2846-2872 **只算数据**（`{p:[x,y,z], yaw, leg, phase, draft, underway}`）；`drawHarbor(s)` L3006 写：`o.position.set(...boat.p); o.rotation.y=boat.yaw`（**L3012**，根层 position+rotation.y）。`boatLoadState(i,...)` L2984 **重写 `boat.position.y=draft`**（L2985）——y 由吃水覆盖，位置 y 不来自 p（p[1] 恒 0）。
- 旧双船另有 `poseBoat(boat,t)` L1109-1124：`boat.position.set(...data.p); boat.rotation.y=data.yaw`（L1122），standby 分支 **`boat.rotation.y=0` 硬写**（L1123）。

## 2 主线货车（4 台）
- 源模型 `freight-road.js`：`chassis=group()`、`body=group(chassis)`（L48-58）；4 个轮 = `mount=group(), spin=group(mount)`（L59-66）——**mount 走 `group()` 默认 parent=scene，即 4 个轮子是 scene 层独立对象**，不是 chassis 的子件。
- `city-grid.js` 取件：`roadParts = scene.children.filter(new)` L1273；`freightMoving = roadParts.filter(o=>o.isGroup)` L1274 → `[chassis, mount0..3, liftDeck]`；`truckModel=freightMoving[0]`、`truckWheelModels=freightMoving.slice(1,5)` L2747。
- `makeFreightTruck` L2749-2755：`scene.add(model,shade,...wheels)` —— **model / shade / 4 wheels 都是 scene 层兄弟对象**。
- 每帧：`fleetPoses(t)` L2768-2775 → `trucksAt(t)` L2791-2815（纯数据）→ `drawTrucks(trucks)` L2816-2842：
  - `model.position.set(k.x,k.y,k.z); model.rotation.y=k.yaw`（**L2824**）
  - `base=model.children[0]`；`base.rotation.set(k.pitch,0,k.roll)`（**L2825**）车身俯仰/侧倾在 chassis 内部一层
  - `wheel.position.set(x,w+.30,z)`（**世界坐标，来自 k.wheels[j] 采样**）；`wheel.rotation.y=k.yaw+(j%2?k.steer:0)`（**L2829**）
  - `wheel.children[0].rotation.x=k.distance/.30`（**L2830**）轮自转 = 累计里程/轮半径 0.30（`freight-road.js` L100 同口径 `spin.rotation.x=s/.30`）
  - 货箱 `box.position.set(...k.load); box.rotation.set(0,k.yaw,0)`（L2836-2837）

## 3 02 轨道接驳车 cart / 货运箱 freight
- `const cart=group(), freight=group()` L1032（`cart.name='02 轨道接驳车'`）。
- cart 子件 L1091-1100：车台 `.245`、2 立杆 + 横杆、4 轮 `new THREE.Mesh(CylinderGeometry(.112,...))`，`wheel.rotation.z=π/2; cart.add(wheel)`，登记进 `cartWheels=[{wheel,x,z}]` L1095-1100。**轮是 cart 的子件**。
- 每帧 `cartAt(z)` L2922-2932（flow 路径）与 `cargoAt` L1195-1200（旧演示路径）：
  `cart.rotation.x=-Math.atan(axleSlope)`；`cart.position.set(landing,foothold(z),z)`；
  然后**逐轮**：`p=cart.localToWorld(本地轮位)` → `p.y=foothold(p.z)+.112` → `wheel.position.copy(cart.worldToLocal(p))` —— 每帧改写轮在 cart 局部系里的位置，用来抵消车身俯仰。这是"轮子归轮子"最直接的一处。

## 4 手推车（2 个）
- 旧演示 worker 手推车：`manifestCart` L2500/2519（轮是子件，静态）。
- 流程人物手推车：`props.cart = group()`，名 `'02 工人手推车'`，L3486-3499（桌板/料斗/2 立柱/把手/4 轮全是子件，`userData.mobileProp=true`）。每帧在 `drawWorkers()` L3595-3596：`o.position.set(...p.item.p); o.rotation.set(p.item.tip??0,p.item.yaw,0,'YXZ')` —— 世界坐标直写，**轮无自转**（只有整组 yaw/俯仰）。

## 5 吊具 / 吊钩
- 流程吊钩 `const flowHoist=group(); flowHoist.name='02 批次吊钩与锁梁'` L2893-2901（环 Torus + 吊杆 + 锁梁 + 吊眼 + 2 个 `'02 锁头'`）。
- 每帧 `drawHarbor` L3043-3048：`flowHoist.position.set(c.x,c.hook,berthZ)`；`cables[i].position/scale.y` 拉伸。
- 旧演示另有 `dock.getObjectByName('grab')` / `'grabBody'` / `'jibParts'`(=trolley) L1023-1025，`grabSlings` 隐藏；`trolley.position.x = grab.position.x = x-pickup`（L1201）；`jibParts` 是 02 站体 GLB 的子件，靠改 x 滑动。

## 6 批次箱（两组）
- 流程批次箱 `batchMesh()` L2489-2497：`group()` → 箱体+纸面+2 压条+隐藏的 `'05 批次箱正面标记'`。`tokens=Array(11)` L2498。每帧 `drawWorkers`→`flowDisplay` 里摆；另 `flowCrates=Array.from({length:5}, freight.clone())` L2961-2966，每帧 `drawHarbor` L3062-3069：`o.position.set(...lot.p); o.rotation.set(0,lot.yaw,0)`，`lot.phase==='车板'` 时额外 `o.rotation.x=cart.rotation.x`。
- 货车批次箱 `roadLoad`(stored[0]) L1258 / `freightB` L1075 / `stagingTruckLoad` L2758 / 每车 `freight.clone()` L2754。

## 7 工人 rig（23 个演员）
- `makeActor(_,i)` L3438-3530：`model=group()`（**model 自身的 position/rotation 从不下发**，恒 identity）；`upper=new THREE.Group(); model.add(upper)`；`head` 挂 `upper`；**`shoe[i]` 是 model 的子 Group；`legs[i]=[2×Mesh]`、`arms[i]=[2×Mesh]`、`hands[i]=Mesh` 都 `model.add()` 后当作世界对象单独写**。
- 每帧 `posesAt(t,batches,hoist)` L3309-3414（纯数据）→ `drawWorkers()` L3551-3633：
  - `a.upper.position.set(...p.pelvis); a.upper.rotation.set(lean, yaw+pan, 0,'YXZ')`（L3600-3601）——**唯一带 yaw 的根**
  - `shoe.position.set(...f); shoe.rotation.y=p.footYaw?.[j]??p.yaw`（L3605）——**每只鞋单独写世界位 + 单独 yaw**
  - `bone(a.legs[j][k], hip/knee/ankle...)`、`bone(a.arms[j][k], shoulder/elbow/hand...)`（L3615-3621）全在**世界坐标**里解算
  - `a.hands[j].position.set(...h); a.hands[j].rotation.y=p.yaw`（L3623）
  - 手持道具 `a.props[type].position/rotation`（L3595-3598）
- 远景剪影 `makeWorkerLOD()` L3420-3437，`a.silhouette.position.set(...p.p)` + `rotation.set(-CAM.pitch, CAM.yaw, 0,'YXZ')`（L3571/L3555）——billboard。

## 结论（"轮子归轮子、物体归物体"的根因）
1. 车/船/工人都是**扁平 rig**：根对象只承载"整体位置 + yaw"，子件（轮、鞋、手、手推车、货箱、吊钩）各自持世界坐标或各自持 yaw，每帧从同一份 pose 数据重算。任何一处公式不同步就读成"脱开"。
2. 真正最脆的三处：`drawTrucks` 的 wheel 世界坐标（L2827-2830）、`cartAt`/`cargoAt` 的轮局部重定位（L1196-1200 / L2928-2932）、`drawWorkers` 的 shoe 独立世界位（L3605）。
3. 唯一层级完整的模型是 01/02/03/05… 的站体（GLB/适配器）与 `vessel()` 的船体子件。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:vessel、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:makeFreightTruck、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:drawTrucks、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:cartAt、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:makeActor、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:drawWorkers、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/freight-road.js:pose

<!-- pinned 2026-12-03T02:19:12Z -->

## v17 摸底：掉头/反向点与 yaw 连续口径（船两个 halfTurn、车 yardTurn、工人 walkLoop）
<!-- goal: G5 -->

## 船（flowBoats 三船）
坐标常量：`const dock01 = v(-35.6,13.65)` L2500（01 出航泊位）；`berthPoint=v(-4.45,berthZ=13.25)` L1101/L1105（02 卸货泊位）；`outer02=[-4.45,15.31]`、`port02Approach=[-4.45,15.18]`、`port02Exit=[-3.83,14.34]` L2566；`port01=[-35.6,13.65]`、`port02=[-4.45,13.25]` L2565。
- **出港航线闭环？不闭环，是单程** `outboundSea` L2610-2614：`straight(port01→[-32.6,13.65])` + `offsetStraight(-32.6,13.65 → -14,15.18)` + `straight([-14,15.18] → port02Approach)`。全程朝 +x（东），无掉头。
- **回港航线有两个 180° 掉头** `returnSea` L2638-2642：`straight(port02Exit→[returnEast,14.34])` + **`eastTurn`** + `straight([returnEast,23.55]→[returnWest,23.55])` + **`westTurn`** + `straight([returnWest,13.65]→port01)`。
  - `halfTurn(x,z,side,zEnd)` L2602-2605：`seaCurve([[x,z],[x+side*1.5,z],[x+side*7.55,z],[x+side*7.55,zEnd],[x+side*1.5,zEnd],[x,zEnd]])` —— 五次曲线过 6 个控制点，形状是**方角 U 形**（先横出 7.55u → 纵移 → 横回 7.55u），端点零曲率。
  - `returnLead=.46, returnTail=.60, outerLane=23.55` L2635；`eastTurn=halfTurn(returnEast=-3.37, 14.34, +1, 23.55)` **L2636**；`westTurn=halfTurn(returnWest=-36.2, 23.55, -1, 13.65)` **L2637**。
  - 掉头 x/z 区间：东弯 x∈[-3.37, 4.18]、z∈[14.34, 23.55]（就在 02 泊位正前方水面）；西弯 x∈[-43.75, -36.20]、z∈[13.65, 23.55]（01 泊位正前方）。
- **船 yaw 怎么算**：`sailingTrack.at()` L2553-2562 返回 `yaw: Math.atan2(-heading.z, heading.x)`（切线方向；船体局部 +x = 船首，见 `艏缘`）。`seaCurve` 的 `arcPose` L2586-2598 提供弧长参数化 + `heading=derivative(q)`。**yaw 全程连续，没有任何 ±π 硬跳**。
- 唯二的 yaw 硬写：`berthShift(point,u,seconds)` L2680-2690 **两条 return 分支都 `yaw:0`**（横移 sidle，船体侧移不转）；靠泊态 `data={p:berthPoint.toArray(),yaw:0,...}` L2864、`{p:dock01.toArray(),yaw:0,...}` L2860。
- 节拍常量 L2643-2645：`fleetSlot=18, fleetCycle=54`、`loadStart01=8.55, depart01=14.55, arriveSidle=2.49, leaveSidle=1.40, arrival02=24, depart02=32`、`returnFor=30.55`。
- `sailReturn=sailProfile(returnSea,...)` L2674-2682：`bendSpeed=1.51, cruiseRamp=.96`（L2669），弯内定速 1.51u/s。
- **实测**（0.05s 采样 54s）：最大 yaw 角速度 **0.344 rad/s = 19.7°/s**，出现在 `bend-east`（t=39.15, p≈(1.82,18.96), v=1.51 → 半径 4.39u）；东弯持续 **~10s**（t=34→44），船从 (-3.38,14.34) 绕到 (-2.96,23.54) 并转向 −180°；t=45 起外港直航 **5.32 u/s** 沿 z=23.55 向西；西弯 t≈52 开始。最大单步位移 0.295u/0.05s。

## 主线货车（闭环，无瞬跳）
- `roadOut` L2693-2695（去程，5 段 cubic bezier）、`yardTurn(x,z,other,sign)` L2696-2700（半圆调头）、`roadBack` L2701-2706（回程 9 段）。**两条拼成闭合回路**：去程 z=-12.30 车道向东，回程 z=-9.73 向西，两端各一个 `yardTurn` 半圆（x=37.5→34.88 东端、x=-1.57→-4.15 西端 02 侧）。
- yaw 来源 `timedRoad().at()` L2725-2735：`yaw: Math.atan2(h.x,h.z)`（`getTangentAt(u)`）→ **连续，无 ±π 跳变**。
- `fleetPoses` L2768-2775 按 `leaveAt` 在 `outboundRoad`/`returnRoad` 间切换；两条路端点首尾相接，yaw 连续。
- **实测**：最大 yaw 角速度 **87.1°/s = 1.519 rad/s**，在 `section 7`（回程西端 `yardTurn`，t=40.55, x=-2.39, z=9.80）。前轮转向 `k.steer = shortestAngle(k.yaw, forward.yaw)*3.4`（L2793），实测最大 **41.3°**（yaw 与轮朝向差）。半圆半径 ~1.29u、速度 1.74u/s。

## 行人 / 工人（闭环体育场形，无瞬跳）
- `walkLoop(origin,yaw,run,r,stepCount,ground)` L3084-3095：两直段 `run` + 两半圆 `r`，`length=2*run+2πr`；`path(q)` 四分支，`turn` 从 0 连续走到 2π，返回 `yaw: yaw+turn`（跨 seam 时 yaw 从 2π→0，`shortestAngle` 视为 0）。**没有任何瞬时反向**。
- 22 条路线 L3148-3161（`quayLoop/pushLoop/tagLoop/kilnLoop/libraryLoop/eastLoop/reportWalk/siteWalk/courierLoop/dispatchLoop/quaySupply/dockSupply/searchWalk`）。例：`pushLoop=walkLoop([-16.06,1.625,9.73],π/2,1.72,.81,18)` L3149（手推车工）。
- 步态 `gait(loop,t,action)` L3111-3136 用 `loop.path(t/routePeriod*pathStep)`；`stepFeet` L3097-3110 用 `dyaw=Math.atan2(sin(b.yaw-a.yaw),cos(...))` 做方向插值 —— 已正确 wrap。
- 脚/手各写世界位：`shoe.position.set(...f); shoe.rotation.y=p.footYaw?.[j]??p.yaw` L3605；`a.hands[j].rotation.y=p.yaw` L3623。
- 车头/船首朝向断言的口径都走 `shortestAngle`（L2779、L2793），不会因 wrap 误报。

## 结论
**当前没有任何 180° 瞬时翻转**（所有 yaw 都是切线 atan2 或参数化 turn）。用户看到的"掉头"是**几何层面的大幅机动**：
1. 船在 02 泊位正前方做 7.55×9.2u 的方角 U 形掉头，耗时 10s（因为回港航道在外港 z=23.55，去程航道在 z≈14.3，两航道相差 9.2u 必须原地折返）；
2. 货车在 02 侧 `yardTurn` 以 1.29u 半径、87°/s 打 180°；
3. 工人手推车绕 8.53u 的小体育场环走，两端各 180°。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:halfTurn、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:sailReturn、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:yardTurn、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:walkLoop、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:berthShift

<!-- pinned 2026-12-03T02:19:35Z -->

## v17 摸底：海面范围/岸线与 plan·harbor 机位取景（水面占画面 17–21%）
<!-- goal: G5 -->

## 水面
- `const sea = new THREE.Mesh(new THREE.PlaneGeometry(EAST-WEST+80, SEA_EDGE), seaMaterial)`，`rotation.x=-π/2`，`position.set((WEST+EAST)/2, 0, SEA_EDGE/2+6)` —— **L109**。
- 常量 L43：`WEST=-108, EAST=236, INLAND=-118, SEA_EDGE=168`。代入：**PlaneGeometry(424, 168)，世界 x∈[-148,276]，z∈[6,174]，y=0**（实测 Box3 一致）。
- 水面是 `ShaderMaterial`（L88-108），**只动法线不动网格**（"水线不脱墙"）。片元里岸线：
  `float shore=12.35; if(x>0) shore=12.3+smoothstep(0,5,x)*(4.3+.42*sin((x-7)*.12)); if(x<-42) shore=12.3+smoothstep(0,5,-42-x)*(4.3+.42*sin((-42-x-7)*.12));`（**L96-99**）—— 即 x∈[-42,0] 是直岸 z=12.35，两侧河口向外鼓到 z≈16.7。
- 波浪幅度/glint/shallows 都在同一 shader；`uniforms.time` 由 `waveFrame` 推进（reduced-motion 时停）。
- `seaMaterial.uniforms.time` 是唯一"海面运动"的状态出口（`state().waterTime`，L4508）。

## 岸壁 / 码头
- 工作岸壁（01/02 之间那段）：`box(-19,.25,12.10,38,2.7,.35,colors.wall)` **L111** + 压顶 `box(-19,1.65,12.03,38,.18,.65,colors.cap)` **L112** + 岸面 `strip(-38,0,7.7,11.7,colors.quay,.025)` **L113**。
- 突堤（承吊架）：`box(-9.4,.8,13.15,5.2,1.6,2.8,colors.wall)` **L115** + 压顶 **L116**。
- 西端续墙：`box(-40,.25,12.10,4,2.7,.35)` **L126** + 压顶 **L127**。
- 系缆柱循环 `for(let x=-35;x<=-3;x+=4)`（L117-121），名 `'岸边系缆柱'`；登岸梯 L123-125。
- 草坡/护岸：`outerHarborEdge(d)=12.30+smooth(0,5,d)*(4.30+.42*sin((d-7)*.12))` **L148**；`promenade(x0,x1,quayEnd)` **L149-169**（ribbon 草坡 + 石护岸 + 挡墙 + 压顶 + `LineSegments` 栏杆）；两处调用 `promenade(WEST,-42,-42)` / `promenade(0,EAST,0)` **L170-171**。
- 对岸堤（pl an 取景下**在画外**）：`bankZ=68, bankDepth=14, bankW=EAST-WEST+160` **L1000-1004**。
- 岸距函数 `boatShoreMargin` **L1126-1133**（船体水线 21 点取 `outerHarborEdge` / 12.355 与突堤 min）。

## 机位（views，L1568-1579）
```
plan   : target(28, 4, -24)  yaw 0          pitch 1.30  size 96
harbor : target(-17.5, 2.7, 11)  yaw .26   pitch .68   size 33
cargo  : target(-7, 3, 8.4)      yaw .42   pitch .50   size 22
tag    : target(38.5, 5.2, 3.6)  yaw π-.46 pitch .52   size 26
flow   : target(64, 5.8, -16.5)  yaw .28   pitch 1.15  size 63
return : target(8, 4, -25)       yaw 0     pitch 1.38  size 99
site   : target(28, 5.9, -39)    yaw .19   pitch .80   size 26
embed  : target(55.6, 10.3, 8)   yaw π-.52 pitch .52   size 24   ← L1870-1871 覆盖 installStation 值
```
`alias = { feed:'harbor', fetch:'cargo' }`（L1582）—— 01/02 没有独立机位。
- `planSpan()` **L2137**：`Math.max(views.plan.size, 186/Math.max(stageW/stageH,.4))` —— 全景 span **随视口长宽比响应**，不固定 96。实测：1440×900（stage 1178×800）→ span **126.3**；1920×1080（stage 1658×980）→ span **109.94**。
- 相机解算 `draw()` **L3796-3805**：`radius=max(180, span*1.5)`，正交 frustum top/bottom = ±span/2。
- 地面在屏比例：`dydz = (stageH/span)*sin(pitch)`；plan 下 `sin(1.30)=.9636`。

## plan 机位下水面占画面（实测投影）
| 视口 | stage | span | 岸线 z=12.35 | 画面底 | 水带高 | 水带占比 | 可见水面 z 上界 |
|---|---|---|---|---|---|---|---|
| 1440×900 | 1178×800 | 126.3 | y=629px | y=800px | 171px | **21.4%** | z≈40.4 |
| 1920×1080 | 1658×980 | 109.94 | y=812px | y=980px | 168px | **17.1%** | z≈32 |
对岸堤 z=68 在 y=968(1440) / 1290(1920) —— **两档都在画框外**，所以水面读成"通到画框底的开海"。
船（4.3u 长）在 plan 下约 **27×8px**(1440) / 37×10px(1920)；东弯整段投影约 48×56px(1440)。

## 01 / 02 两站坐标
- 01 feed：`harborOffice = addBuilding(createStatic01,'building01', -41, 4.5)` L1020；`rotation.y=-π/2` L1021；bbox x[-40.73,-33.07] y[1.61,11] z[-3.80,11.39]；地块 P01 x[-42,-32] z[-6,12]（L543）。
- 02 fetch：`addBuilding(createStatic02,'building02', -12, 7)` L1022；bbox x[-21.10,-4.32] y[1.61,10.08] z[1.10,14.37]；地块 P02 x[-22,-4] z[0,12] + `basin:15.5`（L545）。
- 码头面/周转台常量 L1101：`pickup=-5.83, landing=-9.42, berthZ=13.25, deck=.54, platform=1.73`；`stagingZ=10.05`、`rampStart=11.52, rampEnd=12.5`。
- 01 出航泊位 `dock01=(-35.6,13.65)` L2500；02 泊位 `berthPoint=(-4.45,13.25)` L1105。
- 地形标高 `height(x)=1.6+2.4*smooth(-8,26,x)+2*smooth(100,128,x)` L47：港岸段 +1.60，台地 +4.00。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:promenade、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:seaMaterial、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:planSpan

<!-- pinned 2026-12-03T02:19:56Z -->

## v17 摸底：04 旧楼对象名与包围盒（annex = createStatic04/building04，8 件，2.11×6.10×2.32）
<!-- goal: G5 -->

## 04 新窑（八角窑 + 烟囱）
- `cityStyle.kiln({scene,height,tone,propBox,softShadow,annex:holders.embed})` —— **city-style.js L522-583**，调用点 **city-grid.js L1869**。
- `const group=new THREE.Group(); group.name='04 · 向量炉'; scene.add(group)`（L523）。全部构件用 `drum()/tube()/beam()/piece()` 生成，中心 `x=54.16, z=8.05`，`y=height(54)=4.0`：
  - 八角窑身：`drum('八角窑身',x,z,.42,6.38,2.43,2.40,brick)` → **y 4.42–10.38**，八边形外接半径 2.43、转过 π/8，实际 x∈[51.92,56.40]、z∈[5.81,10.29]（`Box3` 报 50.99–57.33 是因为旋转圆柱 AABB 膨胀 1.306 倍，**做碰撞/净距时不要用这个 AABB**）。
  - 窑顶收肩、斗喉、顶置投料斗（到 y≈13.64）、顶置料斗翻边、斜溜槽。
  - 烟囱：`cx=59.89, cz=10.20`，`drum('锥形砖砌烟囱',cx,cz,.52,16.31,1.12,.61,firebrick,12)` → **y 4.52–20.31**，x∈[58.52,61.26]、z∈[8.83,11.57]；箍 5 道，避雷针到 y≈21.65。
  - `piece('控制附楼连廊',56.56,y+1.50,8.67, 2.53,2.20,.95, steel)` —— x∈[55.30,57.83]、**y 4.40–6.60**、z∈[8.20,9.15]：这截连廊从窑身内部一路伸到旧塔的 podium 里。
  - `flush(); annex.attach(group)`（**L580**）—— `annex` = `holders.embed`，即旧 04 塔的 holder。
- 04 站体 bbox（`state().stations` 实测）= 窑的 bbox：x[50.83,61.42] y[4.01,20.50] z[4.72,11.73]。地块 **P04 = x[50,62] z[0,14]**（city-grid.js L547）。

## "没清理干净的旧塔" 身份
**它就是原 04 站模型 `createStatic04(THREE)`（adapter 内名 `building04`）**，本体一个字节没改，只换用途叫"控制附楼"：
- `clad(station,node)` **city-style.js L165**；`if (no === '04') return null; // The original tower is now the control annex; its cladding is the kiln assembly.` —— **city-style.js L179**（唯一不换皮的站）。
- 落位：`installStation('embed', mount(createStatic04(THREE), 57.2, 7.9, { maxW:7.6, maxD:7, maxH:6.1 }))` —— **city-grid.js L1664**。`mount()` L1614 默认 `rotY=π`；实测 holder `scale=0.217082`（高度 6.1 是约束项）、`position=(57.395, 4.139, 8.171)`、`rotation.y=π`。
- 局部尺寸常量（static-station-adapters.js **L1935-1960**）：`TOWER={x0:-.40,x1:3.20,z0:-1.40,zFull:2.20,zSet:1.30,setbackAt:15.75,levels:[5.55,8.10,...,25.95]}`（**8 层塔身 + 2 层基座**，层高 2.55）、`STAIR={x0:-2.40,x1:-.40,roof:20.85,risers:10,levels:[.36,3.00,...,20.85]}`（外挂楼梯侧体）、`PLANT/MAST`（屋顶小体块 + 标定架到 27.55）。

## 旧塔实测件清单（8 个 mesh，全部属 `createStatic04`）
| name | x | y | z |
|---|---|---|---|
| `site-solid`（旧场地铺板） | 56.15–58.25 | 4.02–4.22 | 6.75–9.02 |
| `yard-solid`（旧前院） | 56.22–58.18 | 4.16–4.74 | 6.83–7.38 |
| `podium-solid`（两层基座） | 56.34–57.93 | 4.14–5.46 | 7.35–8.75 |
| `lab-sign`（旧标牌平面） | 56.42–56.66 | 4.67–4.73 | 7.38 |
| **`tower-solid`（塔身）** | **56.68–57.50** | **5.34–9.92** | **7.67–8.49** |
| `roof-solid`（屋顶体块+架） | 56.74–57.38 | 9.77–10.12 | 8.21–8.40 |
| `stair-solid`（楼梯侧体墙） | 57.48–57.92 | 5.34–8.83 | 7.69–8.48 |
| `stairFlights-solid`（梯段） | 57.53–57.87 | 4.22–8.67 | 7.78–8.38 |
整体 bbox = **x[56.15,58.25] y[4.02,10.12] z[6.74,9.06]，2.11 × 6.10 × 2.32**（宽 0.82u 的塔身 + 0.44u 外挂楼梯，8 层）。
**物理冲突**：窑身东立面在 x=56.40，旧塔的 `podium-solid` / `site-solid` / `石脚`(r2.55→x56.66) 与它互相插入 0.06–0.26u；`控制附楼连廊` 从窑里直接穿进 podium。视觉上读成"窑里长出一座别家的多层塔"。

## 03→04 输送带端头
- `belt-deck:03→04`（mesh 名，来自 `materialWorks.bed()`）：x **46.20–52.35**、y 4.73–4.90、z 5.81–7.21。
- 洞口 `['04 窑体 · 西进料口','x',52.30,6.51,BELT_Y,.80,.52]` —— **city-grid.js L1852**，`BELT_Y=height(54)+.90` L1796。
- **结论：03→04 带端接在"新窑"（八角窑身西立面 x=56.40 之前、x=52.30 进洞），与旧塔无关。**
- `belt-deck:04→05`：x **56.61–70.31**、z 5.81–7.21 → 从窑身东立面出，**从旧塔南侧前院上方 0.01u 掠过**（`yard-solid` z 6.83–7.38、顶 y 4.74；带底 4.73）。
- 03 出料洞口在 `tagHatchZ=8.39, tagTurnX=46.20`（L1797）；`wallBox` 开洞 L1808-1830；`worksAudit().tagHatchClear` 用 `ray.set((45.40, BELT_Y+.19, tagHatchZ), (-1,0,0))` 验证（L4160）。

## 04 周边可能被读成"旧建筑/旧构件"的其它东西
1. **旧塔全套 8 件**（上表）—— `createStatic04` 未清理的部分。
2. **窑的 `控制附楼连廊`**（city-style.js L580 前一行）：2.53×2.20×0.95 的方盒子，从窑身斜插进旧塔 podium。
3. **旧塔 `lab-sign`** 平面（`lab-sign` PlaneGeometry）—— 贴在旧塔西面的招牌。
4. **`trees`**：04 前院两棵 Icosahedron 树（x 47.54–49.66 / 62.62–64.58，z 0.54–2.66），03 侧那棵在 v14 已被缩冠（L1827-1836）。
5. **地面小件**：x 54.36–55.37 / z 0.76–2.43 / y 3.72–4.65 一组小 Box（疑似 `PLANT_BOX/RACK/LAMP/STONES` 附近摆件）—— 在 P04 北缘、R3 内侧。
6. 没有其它"旧控制楼/旧基座/旧连廊"：除 04 外的站体都已 `cityStyle.clad()` 换皮，且 01/02/03 是 `addBuilding` 单独挂的港屋。
7. 04 近景机位 `views.embed = target(55.6, 10.3, 8), yaw π-.52, pitch .52, size 24`（L1870-1871）—— 目标点 y=10.3 高于旧塔顶 10.12，等于把旧塔顶压在画面中线下方，读数上更容易被当成"窑的附属"。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-style.js:kiln、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-style.js:clad、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/static-station-adapters.js:createStatic04、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid.js:installStation

<!-- pinned 2026-12-03T02:20:22Z -->

## v17 摸底：现有断言位置与阈值（车 yaw ≤90°/s、船 yaw ≤.45rad/s、轮/海面/04）
<!-- goal: G5 -->

## A. `verify.py`（1154 行，`check()` 在 L50，共 104 项）
| 主题 | 行号 | 断言 / 阈值 |
|---|---|---|
| 车辆四轮离地 | **L955-958** | `'已验收货车段四轮离地间隙全程 0'`，`worst <= 1e-6`，数据源 `state().road.wheelClearance`（= **freight-road.js 单台旧车**的 `wheels.map(mount.position.y-.30-ys[i])`，L120），**不是 4 台主线车** |
| 手推车轮 / 鞋 / 承托 | **L1133-1136** | `'接驳车轮、着地鞋底、甲板/吊具/车板/周转台承托采样间隙为 0'`，`maxCart == maxSole == maxLoad == 0 and loadSamples > 90`，取自 `state().cargo.cartGaps / shoeGap / loadContact` |
| 船位连续 | **L1129-1131** | `'甲乙空载出发、载箱回到同一泊位，船位连续并错峰'`：`maxStep < 4`（每 0.25s 位移）、`minSeparation > 5`、`shoreMargin > 0`、`travelled > 8`、`sameBerth` 逐位相等。**只有位置，没有 yaw** |
| 船相位 | **L969-971** | `'三船相位差 18s；三船同航、异泊位同时停泊均有采样；2+1 箱连续接入'` |
| 港岸取证帧 | **L567-571** / **L596-600** | 去程零吃水无缆 vs 回程 `draft < -.05`、双缆 `mooring==2` |
| 回程船画框余量 | **L602-603** | `min(margin) >= 8` px |
| 总览不裁物件 | **L835** | `pc['cut'] == 0 and not pc['newOutside']` |
| 九站四边余量 | **L837** | `primary` 11 项（含 `embed`=04），`min(px) >= 24` |
| 站体净距 | **L895** | `audit().clearanceMin.gap >= 2` |
| 落位 span | **L896** | `abs(span - planSpan) < 1e-6` |
| 减动水面静止 | **L1034-1037** | `rm0 == rm1`（含 `waterTime`），水面/路面/批次/人物全静止 |
| 08 桥/04 输送桥 | **L873-877** | `'04 条桥端真入口…'`（实为**4 条**物料桥，`worksAudit().bridges`），与"站 04"无关 |
| 桥下净空 | **L878-880** | `[('R3',5.25,140),('R5',5.28,300)]` |
| 石基座高差 | **L881-883** | 6 座，每座 9 条射线，`min == .078` |
| 03 进料口净穿 | **L873** 内 `works['tagHatchClear']` | 射线 (45.40, BELT_Y+.19, 8.39)→(-1,0,0)，`far=.57` 无命中 |
| 数据桥尺寸 | **L857** | 桥架与铺装缝不同宽不同高 |
| **04 旧塔** | — | **verify.py 里没有任何针对 04 旧塔/窑体的几何断言**；只有 L837 的 `embed` 像素余量 + L895 的净距间接覆盖 |

## B. `v16_motion.py`（785 行，yaw 口径都在这里）
| 主题 | 行号 | 断言 / 阈值 |
|---|---|---|
| 车 yaw | **L584-585** | `freight['yawRate'] <= 90`（deg/s）**且** `freight['yawAt16ms'] <= 3`（deg/16ms）。实测当前 **87.1°/s / 1.39°**，余量极小 |
| 车整体 | **L586-589** | `len(lanes)==2 and all(p['turn']>.22 ...)`、`min(wait02,wait03) >= 1`、**`wheelGap <= 1e-6`**（`abs(wheel.position.y-.30-k.wheels[j][1])`，L153） |
| 车 AABB / 间距 | FFEIGHT_JS L117-193 | `minVehicle`（车车水平净距）、`minFacility`（车与设施，`violations` 若 `d<=0`）、`minArc`/`sameLane`、`maxApex`（弯心占用）、`ordered` |
| **船 yaw** | **L593-598** | `boat['yawRate'] <= .45` rad/s、`boat['bendSpeed'] <= 2.2`、**`bends['bend-east']['shore'] >= .6`**、**`minRadius >= 4`**、`min(returnFor) >= 18`、`boxGap >= 1`、`min(shore,pier,port) > 0`、`occupancy == {'01':1,'02':1}`、`underway >= 1` |
| 船艏-速度夹角 | **L608-613** | `boat['angle'] <= 5`（度，`艏缘` 世界朝向 vs 速度方向，仅 `maneuver==='ahead'`）、`turnAtRest <= 1e-6`、巡航 `4 <= range <= 6.001`、`berth[1] <= 1.5`、`speedError <= .03`、`step <= 1.2`、`jerk <= 60`、`space > 4.6` |
| 船弯内限速（分弯） | BOAT_JS L243-250 | `bends['bend-east'/'bend-west'].yaw` = 弯内最大 yaw 速率；`minRadius = speed/rate`（仅空载回 01 且 regime 以 bend 开头或 rate>.01） |
| 尾浪 | **L601-605** | 同 t 尾浪位置/yaw 逐字复现，透明度递减 |
| 货车道岔视图 | L552-565 | `TRUCK_VIEW/TAG_VIEW/FLEET_VIEW/BEND_VIEWS/FLEET_VIEW`（`'东弯'` t=33.4、`'西弯'` t=51.4，均在 harbor yaw .09 pitch .78 span 16） |
| 车/船拍点 | L666-676 | 同弯去程 16 帧、回程 24 帧（0.1s），船航迹/回港/横移各 12 帧（0.2s） |

## C. `live_probe.py`（196 行，实播渲染后读数）
- L32-36 采集 `主线货车*` 及其 `车轮` 子件、`01 装船滚车|02 轨道接驳车|.+手推车`。
- **L73-76** `yawRate` / `yawRaw`（单帧最大 yaw 增量）/ `yawAt16ms`。
- **L188** 断言：`live['gap'] >= .3 and live['yawRate'] <= 90 and live['yawRaw'] <= 3.001 and not live['legacyVisible']`。

## 会因 v17 改造而必须改口径的断言
1. **`v16_motion.py` L584（车 yawRate ≤ 90°/s、≤3°/16ms）** —— 当前实测 87.1 已贴线。任何改 `yardTurn` 半径、`returnRoad` 限速表（L2743）或 `cruise/corner`（L2702）都会直接破。同理 `live_probe.py` L188。
2. **`v16_motion.py` L593-598（船 yawRate ≤ .45 / minRadius ≥ 4 / bend-east shore ≥ .6）** —— 改 `halfTurn` 形状、`bendSpeed`（L2669）、`outerLane=23.55` 或航道 z 位，全部要重算。实测 yawRate .344、半径 4.39，余量仅 0.03 rad/s、0.39u。
3. **`verify.py` L955-958（四轮离地 ≤1e-6）** —— 只覆盖 `freight-road.js` 那台旧车；若 v17 把主线车队开到这条采样路上，或改 `freight-road.js` 的 `surface()`，口径要扩到 `stateAt().trucks` 的四轮。
4. **`verify.py` L1129-1131（船位连续 maxStep<4 / minSeparation>5 / shoreMargin>0）** —— 读的是 `state().cargo.boats`，而该字段在 L4512 是 `flowMode ? flowBoats : boats`，**同一字段两种语义**。它靠「点旧 cargo 滑杆 → `leaveFlow()`（L3684-3685）」把 flowMode 关掉才测到旧双船。v17 若删/改旧演示，这条必须重写。
5. **`verify.py` L1133-1136（shoeGap / cartGaps 全 0）** —— 同上，靠旧演示的 `joints`（L1082）与 `cartWheels`（L1095）计时；flow 模式下 `worker.visible=false`、`cargoAt` 不被调用，值是上一帧残留。
6. **`verify.py` L837（`embed` 四边 ≥24px）** —— 用的是 `state().stations` 的 bbox，而 `annex.attach(group)`（city-style.js L580）把窑挂进 04 holder 后，04 的 bbox = 窑的 bbox（含 y 20.5 烟囱）。删旧塔对这条**几乎无影响**，但改窑尺寸/位置会动它。
7. **`v16_motion.py` L586-589（wheelGap ≤1e-6）** —— 若把轮子改成 chassis 的子件（真正的层级化改造），这条读 `wheel.position.y` 的口径要改成世界坐标（`getWorldPosition`），否则必破。
8. `verify.py` L873-877 的"04 条桥"是 **4 条物料桥**，与站 04 无关，**不要误改**。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid-motion/verify.py、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid-motion/v16_motion.py、openspec/changes/add-home-pipeline-status-page/ui-prototype/city-assembly-01/city-grid-motion/live_probe.py

<!-- pinned 2026-12-03T02:20:48Z -->

## 信息流水线端到端阶段骨架（表/状态机/触发）
<!-- goal: none -->

① 采集：feeds→articles（唯一键 (feed_id,link)，uq_articles_feed_link 部分唯一索引；link 先 StripURLFragment，标题不参与判重；同 link 内容未变零处理、变了 UPDATE+重置状态）+ 入库即清 description=PlainSummary(raw,300)。articles.firecrawl_status 现行写值 pending/processing/completed/failed（waiting_for_firecrawl / blocked 仅 job_blocked_article_recovery 读取的遗留值，无写入路径）；summary_status: incomplete→pending→(complete|failed)，重试上限 max_completion_retries 默认1，租约 30min+2min grace。
② 抓正文：firecrawl_jobs（pending→leased→completed/failed，max_attempts=5，lease 回收=自动重试）；抓取链 go-readability 主力 → isUsableArticle(≥500字+垃圾词<3) 不过则降级 Firecrawl；scheduler firecrawl 300s，单批≤50，固定 3 worker，每篇后 500ms 限速。
③ 整理稿：content_completion（TaskName/别名 ai_summary）60s 扫描；四道门禁（article 存在 / feed.article_summary_enabled / firecrawl completed / retries 未超限）；只用 firecrawl_content，为空直接失败；成功写 ai_content_summary + content_form(mono|aggregate)。
④ 打标：tag_jobs（pending→leased→completed/failed）→ LLM 提取 event+keyword+3-5 辅助标签 → semantic_labels(auxiliary) L1/L2/L3 → embedding_queues(pending→processing→completed/failed，无自动重试) → topic_tags + topic_tag_embeddings。
⑤ 挂版块：tag 入库时同步触发（非调度任务），优先级 composite_hit > direct_hit(score 0.7) > hit_rate > max_sim > weighted → 写 topic_tag_board_labels（最多 3 版块，带 aux_hits / direction_mismatch）；文章级 confirmed/tentative 由 DeriveConfirmed 纯函数派生（SQL 版 ConfirmedPairsSubquery），tentative 不进日报。
⑥ 日报：daily_report 每日（不早于 daily_report_time，tag+embedding 双队列清空才生成，最晚 daily_report_deadline 兜底）；管线 Step1 收集→去重→质量过滤→Lane 泳道分桶(L1<0.18 直挂/L2 0.18-0.30 LLM 留换新/L3>0.30 新 candidate)→并行生成 thread→泳道内主题分桶→组装 section→合并相似 section→SaveReport→lane-driven 归属→质心/vacuum 异步刷新→关系重建→highlights。落 board_daily_reports / daily_report_sections / daily_report_threads；话题侧 board_persistent_topics(status candidate→active→archived，全人工归档)。
⑦ 反馈回流：reading_behaviors（open/scroll/close/favorite）→ preference_profile_update 每小时重算 preference_vectors（source=behavior/seed，按版块分桶，纯向量算术零 LLM）→ discovery_runs 双路召回 + feed_discovery LLM 精排 → candidate_preferences(pending/accepted/expired/snoozed/excluded)。
另：analysis_paused 有效暂停 = 用户暂停 || !aihealth 健康（核心双路由 = embedding + topic_tagging 主 provider 通），只挡分析类 job 与 tag/embedding/merge 三 worker，不挡 auto_refresh / firecrawl / 维护类。
图注可用数字口径：/api/poll 一次性给 schedulers + tag_queue + embedding_queue + notifications + analysis_paused/ai_healthy/ai_health_routes。

**引用**：backend-go/internal/reader/service/feed_service.go:enqueueArticleProcessing、backend-go/internal/reader/service/content_completion_service.go:CompleteArticle、backend-go/internal/admin/scheduler/job_firecrawl.go、backend-go/internal/tagmanagement/service/core/tag_queue.go、backend-go/internal/tagmanagement/service/core/embedding_queue.go、backend-go/internal/topicgraph/service:GenerateDailyReport、docs/reference/database/DATA_LIFECYCLE.md

<!-- pinned 2026-12-04T02:13:10Z -->

## 调度器注册真相（17 个在册 + 1 个注释禁用）与队列五件套
<!-- goal: none -->

runtime.go 实际 `registry.Register` 17 个（doc/scheduler.md 写 15，漏了 relation_expire + discovery 三件）：
log_cleanup 86400s(启动延迟5m) / aux_label_cleanup 3600s(10m)/含标签边 tag_edge_retention_days=7 天 GC / blocked_article_recovery 3600s / preference_profile_update 3600s / rsshub_catalog_sync 24h / tag_quality_score 3600s / auto_refresh 60s / content_completion 60s(TaskName=ai_summary) / daily_report 墙钟队列感知 / relation_expire 3600s / board_upgrade_suggest 每日06:30 / firecrawl 300s(3 worker) / lifeline_monthly 每月1号03:30 / lifeline_yearly 1月1号04:00 / candidate_availability_check 3600s / candidate_embedding_backfill 3600s / discovery_run_maintenance 3600s。
`lifeline_weekly` 已在 runtime.go:336 整块注释掉（周一03:00 不再跑，week 粒度不参与日报尾部自愈）。
队列 5 个，两套状态机不可混：lease 模型 pending→leased→completed/failed（firecrawl_jobs / tag_jobs / detection_jobs，max_attempts=5，退避重置 available_at，租约到期自动回收）；SKIP LOCKED 模型 pending→processing→completed/failed（embedding_queues / merge_reembedding_queues，失败无自动重试，只能手动 RetryFailed）。
生产者：feed_service.enqueueArticleProcessing（入库/快讯 upsert）与 content_completion(整理稿完成 reason=summary_completed) → tag_jobs/firecrawl_jobs；打标产出 → embedding_queues；merge-with-name → merge_reembedding_queues；firecrawl 完成/失败降级/入库即判/manual_recheck → detection_jobs。
消费者：StartAllWorkers() = TagQueue(concurrency 10) + EmbeddingQueueService + MergeReembeddingQueueService；detection 独立 worker（不与 tag_jobs 共池）；firecrawl 无独立常驻 worker，是 job_firecrawl 每批内部起 3 goroutine。
重试/清理：completed 行留 1 天、failed 留 30 天，均由 log_cleanup 每日删；启动 resetStaleStates 把 scheduler_tasks running→idle、feeds.refresh_status refreshing→idle、articles.firecrawl_status processing→pending、firecrawl_jobs/tag_jobs leased→pending。

**引用**：backend-go/internal/app/runtime.go:181-430、backend-go/internal/tagmanagement/service/core/workers.go:StartAllWorkers、backend-go/internal/models/job_queue.go

<!-- pinned 2026-12-04T02:13:10Z -->

## 港城原型空间契约（地形/格网/九站坐标/道路/分区）
<!-- goal: none -->

city-grid.js 的平面真源（plan.md §2 坐标已过期，以代码为准）：
坐标 +x=东、+z=南(海)，默认俯视「内陆在上、水岸在下、东在右」。TILE=2u，道路中心线/地块边都落 2 的倍数。
height(x)=1.6+2.4*smooth(-8,26,x)+2*smooth(100,128,x)：港岸 +1.60 → 台地 +4.00 → 城区 +6.00；海面 y=0（z>12.3）。
九站实际挂载点（mount 参数）：01 (-36,4)、02 (-12,8)、03 (38,8)、04 窑 (54.16,8.05)+烟囱(59.89,10.20)、05 (72,6)、06 (58,-15.15)、07 (82,-10，city.glb 的 STATION_07)、08 (84,-38)、09 (68,-38)。
三条带 + 一岸：港岸直岸(01/02) → 临港加工带 D1(03/04/05 南排 + 07) → 中部版块带 D2(-20.55…-4.45，06) → R5(z=-26) → 上游产出带 D3(-45.55…-32，08/09/工地) → R8(z=-48) 城界。
ROADS：R1 港岸石板 z=6(-32…-22,4u)｜R3 货运后场道 z=-2(44…94,4u+肩带+短划)｜R4 东脊纵街 x=94(-48…-2)｜R5 主干道 z=-26(-46…94,8u+1.6u绿篱中岛+2u步道)｜R6 只读支线 x=58(-10…-2,2.5u,点状中线,无车,尽端石端头)｜R8 北排后场道 z=-48(60…94)｜回流维护道 4u 暖灰+雪佛龙沿北/西城界到(-58.2,1)下坡接 01。
层级 LIFT（≥3mm 防 z-fight）：区面 .022 < 肩带 .042 < 车行 .05 < 路口 .054 < 缘石 .062 < 铺装缝 .068 < 标线 .075 < 回流 .092。
货物流向：船(01装→出海→02卸)→02→03 已验收货车段(26s, freight-road.js 四轮按 height(x) 采样)→03→04→05→07→08 物料输送线（下层线槽 + 上翻桁架桥跨 R3(z=4.83→-6.56) 与 R5(z=-13.94→-35.46)）；05→06 只读支线；09→01 候选回流道（非车流，需人工确认）。

**引用**：city-grid.js:ROADS、city-grid.js:DISTRICTS、city-grid.js:installStation、city-grid.js:views、city-grid-plan.md §2/§4/§5

<!-- pinned 2026-12-04T02:15:16Z -->

## 港城视觉语言：六档分面 + 描边 + 无光照纯色（纸模观感）
<!-- goal: none -->

风格不是打光出来的，是「烘死分面」出来的，重写时按此复刻：
1) 全部材质为 MeshBasicMaterial（无光照）；场景里的 HemisphereLight(0xf5f2df,0x747f73,1.05)+DirectionalLight 对 Basic 无效，纯装饰。无阴影贴图、无雾、无 skybox，scene.background=0xd7ded4。
2) adapter 的 batchSolid() 用 faceFactor(法线) 把六档亮度烘进顶点色：上 1.10 / 下 0.70 / +z 0.97 / −z 0.78 / −x 0.88 / 其余 0.92；每个 box 再叠一条 EdgesGeometry 描边（LineBasicMaterial 0x3f3a31 @0.72，强档 0x2f2b24 @0.9）→ 纸板/纸模观感。
3) 落地影不是实时阴影，是共用同一张软阴影贴图（softShadow / groundShadow 贴片，全场景一张）。
4) 调色板：石 0xd8d0bc、暖石灰 0xe9e1cd、砖石 0xc9b79b、灰绿屋面 0x5f6f63/0x6b6f66、铁 0x46524c、窗 0x4a5450、深石基 0x91816c、招牌 0xf1e6cd、叶绿 0x707d55。场景：海 0x779b98、港岸石板 0xc2b8a3/0xb8af9b、岸墙 0x858b7d、压顶 0xd1c5af、车行 0x858a86、公街 0xd5d2c5、支线 0x9b9c91、肩带 0xa79e8a、标线统一暖白 0xe9e2ce、铺装缝 0x9e9582。批次三色：纸白 0xebdfc2 / 灰绿 0x7a9583 / 陶土 0xb87256。
5) 站体换色靠 city-style.js 的 skins[no] hex 白名单 × 8 个亮度倍数（.70 .78 .88 .92 .97 1 1.10 1.12）反查顶点色键 → 这是最脆的一环，新版应改成材质角色（stone/lime/brick/roof/iron/window/base/sign）直接赋值。
6) 路面/地坪做法：quad() 按 2u 瓦切片、四角标高只从 height(x) 采样（接缝恒 0）；lane() 沿折线左右偏移 half 生成贴地条带、roundCorners(5.2) 转弯半径、虚线靠丢三角形；同材质合批成一个 draw call。
7) 水面：ShaderMaterial，4 组方向波梯度扰动法线 + glint 高光 + 近岸 fetch/shallows 衰减；网格不动（岸线永远贴着岸壁），减动/后台停钟。
8) 镜头：OrthographicCamera；plan span=186u（响应式反推）、pitch 1.30、yaw 0；站近景 pitch .52、span 14–30、机位落在正立面那侧。

**引用**：static-station-adapters.js:faceFactor、city-style.js:palette、city-style.js:skins、city-grid.js:seaMaterial、city-grid.js:lane、city-grid.js:views

<!-- pinned 2026-12-04T02:15:16Z -->

## 流水线时间模型：12s 节拍 + 纯函数 seek(t) + 批次三色
<!-- goal: none -->

时间模型（新版可直接沿用，这是原型里最值钱的一层）：
1) 「稳态节拍 + 缓冲」而不是串行接力：BEAT=12s 发一批，批次号 B-0001…，三色循环（纸白 0xebdfc2 / 灰绿 0x7a9583 / 陶土 0xb87256）。六工位处理时长/缓冲：02 卸船 8s/2、03 打标 10s/2、04 向量 5s/1、05 入库 4s/2、07 分发 6s/2、08 日报 11s/2；满架停在上游带尾，不叠放。皮带 2.2 u/s，进站 ease-out 出站 ease-in。FLOW_LEN=144s 可回看窗口。
2) 全部从纯函数重建：cityFlow.seek(t) / cityFlow.stateAt(t) 返回 {batches, ships, crane, trucks, workers, stations[]}；同一 t 两次 seek 逐字段相同、截图逐字节一致。所有运动 = f(t)，无增量累积。
3) 船：3 艘（甲船 0x715d4e / 乙船 0x45605b / 丙船 0x43536a）fleetSlot=18s 错峰、fleetCycle=54s；相位 loadStart01=49.5 / depart01=4 / arrival02=24 / depart02=32；航段 01 装货→01 远航出港→02 远航归来→02 卸货→02 空船离港→01 空船归来，靠泊时 draft 下沉 0.09u。
4) 02 门机五拍：lower→grip→lift→set→release，下钩点比箱顶高 0.50u（0.24u 时读不出「下钩→钩住」）。
5) 货车：7 辆 84s 环、12s 发班；02 端大回环 r=3.62u、03 端低速三点掉头（倒车 0.49× 前进、1.17u、6.61s）。
6) 人物：身高 1.2u，6 套动作（走/搬/推车/扶吊机杆/盖章/交接），支撑脚世界坐标锁定、货物挂手部插槽；plan 或 span>26 不渲染人（改用剪影 silhouette），实时人物只近景出现。
7) 镜头与演示是两条独立时钟：切镜头不暂停/不重置演示；演示不切镜头。prefers-reduced-motion 下默认不自动播、水面/路标/人物全静止、镜头瞬移、静态帧仍可读；document.hidden 停钟。
8) 面板语义：不再用「第几秒」，而是批次看板 chips（批号 + 当前工位/排队位）+ 两个只读数字「在途 N 批 · 节拍 12s」。

**引用**：city-grid.js:stateAt、city-grid.js:stations、city-grid.js:vesselsAt、city-grid.js:craneAt、city-grid.js:drawWorkers、city-flow-design.md

<!-- pinned 2026-12-04T02:15:37Z -->

## 屎山结构清单 + 可复用资产（vendor / city.glb / freight-road.js）
<!-- goal: none -->

重写要避开的债（有量化证据）：
1) city-grid.js 单 IIFE 4697 行 / 289KB / 130 个局部函数，22 个「章节」混在一起（地形、格网、道路、地坪、阴影、地块填充、港区 rig、接驳线、站装配、镜头、标签避让、拾取、audit、探针），最大一段 1661 行。没有模块边界，改一处要读整文件。
2) 三代代码叠在一处：city-grid.js 里有 35/36 个 city-full.js 的函数名、17 个 coastal-terrain.js 的函数名（promenade/poseBoat/cargoAt/roadAt/orchard/parcel/barn…）—— 历史层与现行层共存。
3) 同一栋建筑有 2–3 份来源：static-station-adapters.js(193KB) 内 createStatic01/02/04/05，另有 workshop/search/editorial/consultation 四个 adapter(52–68KB)，同时 8 个 *-0X.html(100–121KB 各含完整场景) 仍在目录里；共 ~330KB adapter + ~900KB 单栋页。
4) city.glb(368KB, 240 mesh/20 材质/0 动画) 内含 STATION_01…STATION_09 全部九站，页面实际只取 STATION_07。
5) 面板文字过量：aside 774 个中文字；「线型图例」8 条长句（20–60 字/条），footer 5 句免责；全站 disclaimer 词频 79×「演示」、13×「不改」、9×「非实时」、8×「不接」、7×「不是实时」、3×「测试夹具」。
6) 验收台长在页面里：window.cityGrid 暴露 pose/state/probeGround/audit/flowState；state() 40+ 字段（shoeGap、loadContact、cartGaps、wheelClearance、flightPoses、calls/triangles…），另有 __probeTruck03 探针；audit() 用 Raycaster 打数千点。原型页同时是测试夹具。
7) 文档与代码漂移：city-grid-plan.md 1191 行/169KB/34 章，§2 的九站坐标已过期（06 记 72 实为 58；08/09 记 -7/-18 实为 -38）；plan 记 pitch 1.14、yaw π，代码是 1.30/0。要靠读代码才能知道现状。
8) 手写魔数散布三个文件：propBox 逐件登记坐标、LIFT 8 层抬升、DISTRICTS/INTERFACES/CORRIDORS/ROAD_HOLES 互扣。
9) 遗留视觉债（plan §34.3）：03 掉头首段原地拧（唯一严重项）、04→05 取证机位被墙挡、02 驳船 0.4s 骤加速、08 外挂楼梯脱开、03 前场输送带中段无托架、斑马线做成凸起条块、05 左侧长木条无支撑。
10) 同目录 5 个入口（city-grid / city-full / city-integrated / coastal-terrain / preview）各自复制一份 paper 主题 CSS。
可复用：vendor/three.min.js（r149 手抄 UMD,608KB）、vendor/GLTFLoader.js(102KB)、city.glb（只取需要的 STATION_xx）、freight-road.js(7.5KB，货车贴地 + 四轮采样，独立 window.createFreightRoad 可直接搬)。

**引用**：city-grid.js、city-grid-plan.md、city-grid.html、vendor/、freight-road.js

<!-- pinned 2026-12-04T02:15:37Z -->

## 现役原型零数据面板（只有底部时间轴）
<!-- goal: none -->

现役主原型 = `ui-prototype/coastal-daynight/index.html`（1467 行，单文件，逻辑全内联在最后一个 `<script>`，依赖同目录 `three.min.js` r149）；行为契约见 `coastal-daynight/HANDOFF.md`。`ui-prototype/README.md:1-16` 明确目录 2026-12-04 冻结只留三份，coastal-daynight 为「现役原型」，archive-isle-v57 / archive-coastal-town-v18 是「历史稿、未审批、不要再往里加东西」。

**DOM 事实（全文件仅 4 个 id）**：`index.html:48-52` = `#bar`（fixed 底部胶囊，`min(520px,80vw)`，`bottom:22px`）、`#play`、`#time`（range 0-24）、`#clock`。全文件 `id="` 只匹配这 4 个（另 `#ico` path）。

**没有任何数据面板/徽章/卡片/抽屉/面包屑/图例/比例尺/罗盘/图框/小地图/诊断条/CTA**：`grep fillText|font=|CanvasTexture|Sprite` 只命中 `index.html:1096` 一个 CanvasTexture（灯晕），即 3D 里连文字贴图都没有 → 站的身份只由几何形状+颜色+动效承载。

**无拾取**：`grep Raycaster|raycast` 零命中；交互只有 `pointerdown/move/up`（拖拽旋转/平移，`index.html:1195-1206`）、`wheel` 缩放（`1207`，r 钳在 26..330）、双指缩放（`1208`）、空格/播放键（`1238-1240`）。HANDOFF.md §7 亦自称「近景档：点建筑推近镜头」是缺口。

**相机/视口**：`index.html:130` `PerspectiveCamera(30,1,1,2600)`，`1227` resize 时 `fov = w/h<1 ? 52 : 42`；`1191` `cam={target:V3(36,4,-22), r:165, yaw:.22, phi:.32}`。所以 1440×900 下画面 100% 是画布，唯一 UI 是底部居中 520×~40 的胶囊。

**站体数量是 10 栋不是 9**：`station01`…`station10`（`index.html:311/349/372/406/432/459/533/596/618/688`），第 10 栋是 ⑩ 读者阅览室（日报消费端），HANDOFF.md §1 的表格也是 ①–⑩。ui-design.md 的「9 站」不含阅览室。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/coastal-daynight/index.html:48-52、openspec/changes/add-home-pipeline-status-page/ui-prototype/coastal-daynight/index.html:130、openspec/changes/add-home-pipeline-status-page/ui-prototype/coastal-daynight/index.html:1191-1209、openspec/changes/add-home-pipeline-status-page/ui-prototype/README.md:1-16、openspec/changes/add-home-pipeline-status-page/ui-prototype/coastal-daynight/HANDOFF.md:1-20

<!-- pinned 2026-12-04T15:45:01Z -->

## 面板语汇全在归档 v57 + ui-design.md 漂移点
<!-- goal: none -->

唯一有面板代码的地方是归档稿 `ui-prototype/archive-isle-v57/index.html`（26688 行，DATA 内联为 SNAPSHOT，`captured_at 2026-11-04T20:25`）+ `map-poster.js`(226) / `map-poster.css`(108) / `v50-map.js`(120)。ui-design.md 的 Layout Contract / Interaction Contract / Acceptance 全部是照这份写的，不是照现役 coastal-daynight。**先决定「迁移这套面板还是新设计」，再动文档。**

**面板元素清单（v57，含位置/字段/来源）**
| 元素 | 触发 | 位置（CSS 原文） | 字段 | 数据源 |
|---|---|---|---|---|
| 站徽章 `.plabel` | 常驻 | 由 `camera.project()` 定位，`position:absolute; z` 见 `positionLabels()` `index.html:25475-25586` | 编号 + 站名 + 主数字 + 单位 + 引擎/模型 + 副行 +（断电⚡） | `derive()` `476-521` 由 SNAPSHOT 算 |
| 徽章展开卡 `.plabel.full` | hover / focus / 选中 | 同锚点，`min-width:106 max-width:180`；`.detail-open` → `width:240`（`index.html:93-99`） | 数据源 + breakdown（两对/行）+ 引擎 name/model/reachable + 动作按钮 + 快照时间戳 | 同上 |
| 图钉 `#poster-pin` | hover | 站体顶部投影点，46×46，`translate(-50%,-50%)`（`map-poster.css:44-52`） | 仅图标（按 kind 选 6 种 path），**无文字** | 硬编码 |
| 压图大标题 `#poster-title` | hover / focus | `top:46px; width:62%; opacity:.78`（map 主题）；`#poster-name` `clamp(2rem,6vw,5.4rem)`（1440→86.4px） | sub=`{站名} · {区名} / {eng}`；name=站名；numbers=breakdown 前 3 对（异常词 `.anomaly`） | SNAPSHOT |
| 面包屑 `#zoom-levels` | 常驻 | `left:48px; bottom:126px`（`index.html:255`），DOM 在 `26489-26500` 动态建 | 全图 › 工坊岛 › {当前站名} › 检视 | 状态 |
| 九站索引 `#poster-index` | 常驻 | `left/right:5.5%; bottom:52px`，9 列 grid（`map-poster.css:53-59`） | 编号 + 站名，`aria-current` 高亮 | 硬编码站名 |
| 罗盘 `.compass` + `#compass-needle` | 常驻 | `.poster-map-corner` `right:38px;top:27px`，46×46，指针随 `-CAM.rotY` 转（`map-poster.js:198`） | N 字 + 十字刻度 | 状态 |
| 主题切换 `.map-modes` | 常驻 | 罗盘右侧（同 corner） | 俯瞰地图 / 实时视图 | 硬编码（`#theme-toggle` 被 `display:none`，`map-poster.css:70`） |
| 图例 `.legend` | 常驻 | `left:14px; bottom:10px; max-width:76%; font-size:9px`（`map-poster.css:84`） | 9 条：在运转/空闲/卡住/断电/降级/未配置/小人=processing/1 箱≈100 篇/未绑定 | 硬编码文案 |
| 快照戳 `#stamp` | 常驻 | `right:14px; bottom:12px`（`index.html:149`） | `snapshot YYYY-MM-DD HH:MM` | `DATA.captured_at` |
| 缩放提示 `#zoomhint` | 常驻 3s 后淡出 | `right:14px; bottom:44px`（`153-155`） | 「滚轮缩放 · 拖拽平移」 | 硬编码 |
| 图框 + 坐标 `.atlas-frame` | 常驻 | `inset:18px 20px 28px` 双线（`map-poster.css:98`） | 横 0–7 / 纵 A–E | 硬编码 |
| 比例尺 `.atlas-scale` | 常驻 | `left:40px; bottom:102px`（`102`） | 「1 格 = 8 工作单元」 | 硬编码 |
| 地块档案框 `.atlas-dossier` | 常驻（聚焦时更新） | `right:40px; bottom:112px; width:240`（`103-108`） | 本站属于区名 / 数据来源 / breakdown 前 3 项 / 快照时间（`v50-map.js:86-96`） | SNAPSHOT |
| 插图小地图 `#atlas-inset` | 常驻，可点击平移 | 档案框下半，140px 高（`map-poster.css:110`） | 真实 station/road 采样 + 当前视锥框 `#inset-view` | 场景真源 |
| 诊断/通知卡 `#notifs` | 常驻（可关，内容变重出） | `top:132px; right:38px`，最多 3 张（`map-poster.css:80`） | 12 级优先级文案 + 故障卡 + 动作按钮 | `diagnose()` `517-547` |
| 主 CTA | 在通知卡里 | 同上 | `dg.act`（添加订阅源/恢复分析/去配 AI/…） | `diagnose()` |
| 聚合标签 `#map-aggregate` | 仅全图档 | 平台北缘投影点（`26496`, `259`） | `9 站 · {feeds} 源 · {mount} 挂载` | SNAPSHOT |
| 红圈 `#map-marker` | 仅全图档 | 平台中心，53×53 圆（`261`） | 无文字 | 硬编码 |
| 抽屉 `#panel` | 01/07/08 点击 | **`position:fixed; inset:0` 全屏不透明**（`index.html:159-167`） | 01：分类(240px)/源(300px)/该源文章 三列；07：12 版块 4 列 tile；08：最近一期 + 4 张卡（体检所/年鉴馆/补给站/SearXNG） | SNAPSHOT（`renderPanel` `25935-26005`） |
| 窄屏列表 `#moblist` | <768px | 画布下方，9 行 | 编号+站名+⚡ / 主数字 / eng·sub（`25450-25470`） | SNAPSHOT |
| 原型夹具切换 | 常驻 | `.hud-tc` `left:50%;top:14px` | 9 态：实时/空库/等首批/冷启排队/没成稿/暂停/AI 未就绪/有失败/抓取空转（`index.html:289-299`） | fixture patch `deepMerge` |
| 顶栏 `#hud-tl` | 常驻 | `left:104px; top:30px` | Syntopica / 脉络地图 / 日期 | 硬编码 |
| 「阅读模式 ↗」 | 常驻 | `.hud-tr` `right:38px; top:88px` | — | — |

**LOD 三档（`positionLabels()` 25478-25486 + `.lod-mini` 264-266）**：`viewH>70` → 0 徽章 0 区名 + 1 聚合标签 + 红圈；`40<viewH≤70` → `.lod-mini` 只留站名（val/eng/no 全隐藏）；`≤40` → 完整徽章；focus/inspect → 只留当前站，且**钉在画面下方中央**（`W/2, H-132`；03 检视例外 `W*0.2, H-160`）。

**避让算法（25494-25566，顺序固定）**：① 3 轮横向推开（`X0=6,X1=W-6`）→ 推不下就向上错层 → ② 按建筑屏幕包围盒避让（往上抬到 `by0-4`）→ ③ 避开 `#poster-title` 矩形 → ④ hover 卡再按图钉位置左移（`pinX-30-w/2`）。HANDOFF 明确「宁可跳过也不压字」。

**四档 viewH 实际值**：`LEVELS` `index.html:617` = map 82 / isle 28 / focus 10 / inspect 4（focus/inspect 由 `levelViewH()` 按 foot 自适应，620-630）。**ui-design.md 写的是 100/34/10/4 → 已过期。**

**ui-design.md ↔ 现役/归档 漂移**：① 全文按 v57 写（站点坐标 -12.8/4.9 等、GROUND 36×18、四档变焦、双主题、图框/插图/档案框），现役 coastal-daynight 坐标完全另一套（HANDOFF §1：(-38,9.6)…）且无双主题/无图框；② 声明「右侧抽屉、压暗但地图可见」→ v57 实为全屏不透明菜单（`index.html:159`），无遮罩、无 ✕；③ 站点即门表 02 主数字写 `content.pending`、08 写 `report.latest` → v57 实际画 `articles.unarchived`（`derive():499`）与 `report.today`（`:505`）；④ Component Reuse / Data Provenance 整节还在讲 `modules-review.html`/`fixture.json`/`module-0N-*.html`/`parts.json`（目录已清空，`README.md` 与 ui-design.md 头部均已声明路径失效）；⑤ Acceptance A/C/E/G 全部断言 v57 的路径、draw call、红像素占比、`data.json` 内联 —— 对现役原型全不成立。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/archive-isle-v57/index.html:25475-25586、openspec/changes/add-home-pipeline-status-page/ui-prototype/archive-isle-v57/map-poster.css:5-108、openspec/changes/add-home-pipeline-status-page/ui-prototype/archive-isle-v57/v50-map.js:79-120、openspec/changes/add-home-pipeline-status-page/ui-design.md:74-90、openspec/changes/add-home-pipeline-status-page/ui-design.md:111-135、openspec/changes/add-home-pipeline-status-page/ui-design.md:219-236

<!-- pinned 2026-12-04T15:45:34Z -->

## /api/poll 真身字段与口径（含单位/窗口坑）
<!-- goal: none -->

GET /api/poll 由 backend-go/internal/admin/handler/poll_handler.go:19 GetPollBundle 实现，无任何缓存，每次现算（实测 7ms / 9.5KB）。顶层：success / server_time / analysis_paused(=UserPaused, 纯用户意图) / analysis_paused_at / ai_healthy / ai_health_routes[] / data{schedulers[], tag_queue, embedding_queue, notifications{unread}}。

- schedulers：17 条，registry 自动发现（log_cleanup, aux_label_cleanup, blocked_article_recovery, preference_profile_update, rsshub_catalog_sync, candidate_availability_check, candidate_embedding_backfill, discovery_run_maintenance, tag_quality_score, auto_refresh, content_completion, daily_report, relation_expire, board_upgrade_suggest, firecrawl, lifeline_monthly, lifeline_yearly）。每条含 name/status/check_interval/next_run/is_executing/description/database_state{failed_executions,successful_executions,total_executions,success_rate,last_execution_time,last_error,status}/last_run_summary(可变，如 auto_refresh 给 scanned_feeds/due_feeds/triggered_feeds)；daily_report 额外 schedule_time/schedule_deadline（实测 21:00 / 23:30）。
- tag_queue（单位=**文章**）：pending/processing/leased/completed/failed/total/completed_today。completed_today 用 created_at >= 服务器本地日界（tag_queue_handler.go:76-86），**不是 completed_at**；无 oldest_pending_age / throughput。
- embedding_queue（单位=**标签**）：pending/processing/completed/failed/total/completed_today + oldest_pending_age_seconds(无 pending 为 null) + throughput_per_min。口径同上用 created_at（embedding_queue_status.go:100-108）。
- ai_health_routes[]：route_name/capability/primary_model/vendor/reachable（**无 error 字符串、无 model_kind、无 checked_at**，要这些得走 /api/ai/health）。
- analysis_paused 是 UserPaused()（analysispause/gate.go:44）；真正拦活的是 IsPaused()=UserPaused||!aihealth.Healthy()（gate.go:62）→ 实测 analysis_paused=false 但 content_completion 的 last_run_summary 显示 {"skipped":"paused"}，地图上「暂停」不能只看 analysis_paused。

前端消费方 front/app/composables/usePollBundle.ts：idle 30s / recent 15s / hot 5s，硬预算 60s 内 ≤4 次（POLL_BUDGET_MAX_REQUESTS=4，:24-30），ai_health_routes 已解析进 useState('scheduler:ai-health-routes')（:159）。

**引用**：backend-go/internal/admin/handler/poll_handler.go:19、backend-go/internal/admin/handler/scheduler_handler.go:159、backend-go/internal/tagmanagement/handler/tag_queue_handler.go:47、backend-go/internal/tagmanagement/handler/embedding_queue_status.go:55、backend-go/internal/platform/analysispause/gate.go:44、front/app/composables/usePollBundle.ts:24

<!-- pinned 2026-12-04T15:50:32Z -->

## 九站数据面：口径坑与实测形状（2026-12-04 真响应）
<!-- goal: none -->

后端在跑（localhost:5100），以下均实测 GET。**口径坑按严重度排**：

1. `articles/stats` 与 `feeds.article_count` 口径相反：article_handler.go:75-78 加 `archived=false`（实测 total 2381）；feed_handler.go:97-100 的 COUNT 无 archived 过滤（31 源之和 84514，等于 content-completion 的 total_count）。同一个「在库文章数」两个数差 35 倍。
2. `/api/feeds` 默认 per_page=20 但 Find 不带 limit（feed_handler.go:77），靠切片截断 → **必须传 per_page=10000** 才拿全 31 条（实测 60ms/21KB）。
3. `feeds/board-hit-stats` 是 sourcestats 口径：默认窗 **7 天**、白名单 {7,30,90}、**含 archived**（sourcestats.go:2-24 三条硬约束）。实测 31 源 / 7 天 4363 篇 / in_board 2370 / tagged_no_board 1886 / untagged_pending 46 / untagged_settled 61；耗时 1.13s（最慢的一个）。
4. `/api/semantic-boards` 的 `tag_count` = `COUNT(*) topic_tag_board_labels`（board_crud_handler.go:977-996）= **挂载次数**（同标签最多计 3 个版块，且不过滤标签 status）。12 板之和实测 5631；原型里的 `mount_total=3516` 就是 2026-11-04 的同口径快照 → 挂载数**不用新端点**。
5. `/api/search` 默认 `archived=include`（repository.go:10-11），响应含 total 但那是**命中数**不是语料量；语料量只有 articles/stats 的 2381（不含归档）。
6. `/api/articles?start_date=YYYY-MM-DD` 过滤的是 **pub_date**（article_handler.go:212-218）不是 created_at → 585 是「今天发布的」不是「今天入库的」。全仓**没有任何按 created_at 聚合文章的端点**（grep 无命中）→ 入库速率确实拿不到。
7. `/api/content-completion/overview`（427ms，6 条 count 全表扫描）：pending=firecrawl 已完成且 summary 未完成且 feed 开启（不是 firecrawl 队列）；processing=summary_status pending；completed=summary complete；failed=summary failed；blocked=incomplete 且（firecrawl 未完成 or feed 关）；total=**全表**含归档。**firecrawl 的 pending/processing/failed 全无端点**：/api/firecrawl/status 只回配置（enabled/api_url/mode/timeout/max_content_length/api_key_configured）。
8. `/api/tasks/status` 是**死端点**：读 scheduler status 的 `queue_size`/`processing`/`overview`（scheduler_handler.go:391-421），而 firecrawl/content_completion 的 GetStatus 当前不产这些键 → 实测恒返回 {active_tasks:0,queue_size:0,tasks:[]}。
9. 标签总数无端点：`/api/topic-tags` 与 `/api/tags` 都是 404；`/api/topic-tags/search` 要求非空 q（tag_management_handler.go:23-26），空 q 直接回 []。标签来源分层（topic_tags.source=llm|manual）也无聚合端点。
10. 日报「生成中」不可查：域闸是 PG advisory lock（topicgraph/service/generation_gate.go:74-102），只以 POST 409 reason=already_running 形式出现；手动生成只走 WS 事件 `daily_report_progress`（daily_report_handler.go:947-960），GET 侧只有 daily_report scheduler 的 is_executing（仅反映定时路径）。
11. `/api/daily-reports/gaps` 的窗口是 [today-N, **today-1**]（daily_report_handler.go:1060-1072），**不含今天**；且谓词与 Step1 收集同口径（含跨板排他 NOT EXISTS），实测 320ms——不是一个能进 poll 的查询。
12. `/api/discovery/recommendations?status=pending` 无分页无 limit、Preload Route+Board 再跑 attachParamOptions/attachSubscriptionState（recommendation_service.go:140-185），实测 **114KB**；待定推荐数没有 count 端点。
13. `/api/discovery/catalog/status` 实测 {total:3097, ok:0, broken:0, unknown:3097, gone:0, embedded:3097}（4ms/96B），探活三态现成。

**引用**：backend-go/internal/reader/handler/article_handler.go:68、backend-go/internal/reader/handler/feed_handler.go:57、backend-go/internal/tagmanagement/service/sourcestats/sourcestats.go:24、backend-go/internal/tagmanagement/handler/board_crud_handler.go:977、backend-go/internal/reader/search/repository.go:10、backend-go/internal/reader/service/content_completion_service.go:252、backend-go/internal/tagmanagement/handler/tag_management_handler.go:13、backend-go/internal/topicgraph/service/generation_gate.go:74、backend-go/internal/topicgraph/handler/daily_report_handler.go:1060、backend-go/internal/discovery/service/recommendation_service.go:140

<!-- pinned 2026-12-04T15:50:32Z -->

## 首页脉络地图：前端数据层可复用清单与缺口
<!-- goal: none -->

地图 9 站可直接喂的数据（均已封装，无需新端点）：
① 信源港：useApiStore().feeds（含 articleCount/unreadCount/refreshStatus('error')/refreshError/taggingEnabled/firecrawlEnabled/aiDetectionEnabled）+ categories（feedCount）。id 已字符串化、字段已 camelCase（stores/api.ts:132-155）。
② 抓取码头：`/api/poll` 的 schedulers[] 里 content_completion（别名 ai_summary）条目带 overview{pending/processing/completed/failed/blocked/total/ai_configured/blocked_reasons}+current_article（usePollBundle → 'poll:schedulers'，字段类型见 types/scheduler.ts:22-42）。另 `/api/content-completion/overview` 后端存在（reader/routes.go:71）但**前端无封装**。
③ 打标车间：poll 的 tag_queue{pending,processing,completed_today,failed}（单位=文章），useTagQueueProgress 已算 activeCount/roundTotal/progressPercent。
④ 向量炉：poll 的 embedding_queue（单位=标签），useEmbeddingQueueProgress.ready=false 表示段缺失（不得断言已清空）。
⑤ 标签库：两选一——`GET /api/semantic-boards/overview`（useBoardRadarApi，camelCase+string id，含 tagCount/todayClues/attention/reportDate/reportTitle，normalizers/boardRadar.ts:127-175）或 `GET /api/semantic-boards`（getBoards，**raw snake_case + number id**，含 tag_count/ref_count/enrichment_enabled，semanticBoards.ts:5-27,513）。
⑥ 搜索：`/api/search`（api/search.ts，顶层 camelCase 归一到此层）；"可搜篇数"= `/api/articles/stats` 的 total（后端 where archived=false，article_handler.go:76-86）。
⑦ 版块区：getBoards（同上，enrichment_enabled 只有这里才有）。
⑧ 日报社：/api/semantic-boards/overview 各行 reportDate/reportTitle 取 max = 最近一期；当日 = report_date === todayKey()（useRadarPipelineStatus.ts:228-248 已实现）；缺口 = `/api/daily-reports/gaps`；补档 = `/api/daily-reports/backfill-gaps`。
⑨ 探索：useDiscoveryStore().loadRecommendations()（GET /discovery/recommendations?status=pending）+ getCatalogStatus（total/ok/broken/unknown/gone/embedded）。
AI 能力行：poll 顶层 ai_health_routes[{route_name,capability,primary_model,vendor,reachable}]（scheduler_handler.go:172-182）**当前无人消费**（只写进 useState 'scheduler:ai-health-routes'）——地图要的"谁在干活"可直接用，零新请求。
诊断条 12 级仅缺 1 项：feed 报错数 = feeds.filter(refreshStatus==='error').length（已有字段）。
最接近的现成实现：/tags 右栏 BoardRadarStatusBlock + useRadarPipelineStatus（五项事实+双队列门槛+生成入口），可抄口径但不宜直接复用组件（其入参绑定 RadarBoard[]）。

**引用**：front/app/composables/usePollBundle.ts、front/app/api/poll.ts、front/app/api/normalizers/boardRadar.ts、front/app/api/semanticBoards.ts:useBoardRadarApi、front/app/features/tags/composables/useRadarPipelineStatus.ts、front/app/api/dailyReports.ts、front/app/api/articles.ts:getArticlesStats、front/app/api/feeds.ts、front/app/stores/api.ts

<!-- pinned 2026-12-04T15:52:31Z -->

## 站点即门 9 去向核实 + 布局壳现状（与设计差异）
<!-- goal: none -->

「站点即门」9 去向的真实路由（2026-12-04 核对）：
01 信源港 → 抽屉三层：**无现成抽屉**；可用 AppDrawer（32rem）+ AppSidebarView（分类/源树，props sidebarCollapsed/sidebarWidth/selectedCategory/selectedFeed/globalUnreadCount/watchedTags，events categoryClick/feedClick）+ useArticlePagination 或 useArticlesApi.getArticles({feed_id}) 取第三层，行渲染可复用 features/articles/public 的 ArticleCardView。
02 抓取码头 → `/settings?section=runtime-status&tab=schedulers`（正文补全面板在 SchedulerStatusPanel 内，utils/schedulerMeta.ts:shouldShowContentCompletionPanel 控制）。旧键 `/settings?section=schedulers` 仍可用（legacyRedirects.ts:23 重定向）。**没有独立「正文补全」页**。
03 打标车间 → `/settings?section=runtime-status&tab=queues&queue=tag`（SettingsSectionQueues.vue:9 只认 queue==='tag'，否则默认 embedding）。
04 向量炉 → 同上 `queue=embedding`。
05 标签库 → `/tags` 存在，但语义已变：BoardRadarView（今日雷达），不是"版块矩阵"页；侧栏 entry 名为「叙事工坊」（AppSidebarView.vue:172）。
06 站内搜索 → `/search` 存在（AppPageShell contained）。
07 版块区 → 抽屉列表用 getBoards；进 `/tags/:boardId` = BoardConsoleShell（支持 ?lane=<topicId> 深链，useBoardRadarOverview.ts:193）；无跨版块矩阵页。
08 日报社 → `/tags/:boardId/:date`（DailyReportDeskShell）存在；**无全局"最近一期"页**，非法日期时该页会自己反查最近一期并 replace（pages/tags/[boardId]/[date].vue:34-48），可照此规则决定入口。
09 探索 → `/discovery` 存在（DiscoveryWorkspace）。

缺口/差异：ui-design 写"05 → 版块矩阵 /tags"，实际 /tags 是雷达（板块行 + 当天线索），矩阵是 L1 的 BoardMatrixView；ui-design 写 07 抽屉"12 个版块"需 getBoards 的 snake_case 直出；ui-design Component Reuse 列的 `ui-prototype/index.html` / `data.json` / `nodes/` / `map-poster.*` 在当前目录**已不存在**（只有 coastal-daynight/{index.html,HANDOFF.md,three.min.js} 与两份 archive）。coastal-daynight HANDOFF 是 10 站（多⑩读者阅览室），ui-design IA 是 9 站，需主线程对齐后再实现。

布局壳事实：无 front/app/layouts 目录，app.vue 直接渲染 NuxtPage（无全局 header）；`/` 的壳=FeedLayoutShell（header+侧栏+列表+正文三栏，FeedLayoutShell.vue:544-600），`/settings`=SettingsWorkspace（自绘 header），`/search` `/tags` = AppPageShell。迁 `/articles` 只需新建 pages/articles.vue 挂 FeedLayoutShell（内部零改动），但要处理：FeedLayoutShell 深链 `?article=`（applyArticleDeepLink）、AppHeaderView 的 settings/tour 按钮、onboarding 'home' tour 的 4 个 data-onboarding 选择器全在侧栏（/ 改地图后 startTour 只剩欢迎弹窗；目前仅手动触发，无自动首访触发）。layout.md:220-232 的固定视口例外表需登记两行（/ 地图 + /articles）。

**引用**：front/app/pages/index.vue、front/app/features/shell/components/FeedLayoutShell.vue、front/app/features/settings/legacyRedirects.ts、front/app/features/settings/components/SettingsWorkspace.vue、front/app/features/settings/components/SettingsSectionRuntimeStatus.vue、front/app/pages/tags/index.vue、front/app/features/shell/components/AppSidebarView.vue、docs/reference/standard/frontend/layout.md

<!-- pinned 2026-12-04T15:52:44Z -->

## 现役原型无面板层 + 与「不要说明文字」拍板冲突
<!-- goal: none -->

现役原型 = `ui-prototype/coastal-daynight/`（2026-12-04 冻结，只有 index.html 1467 行 / three.min.js r149 / HANDOFF.md 228 行）；`archive-isle-v57`（含全部徽章/图钉/压图大标题/面包屑/图例/比例尺/档案框/抽屉/诊断条）与 `archive-coastal-town-v18` 仅作历史对照、未审批。**现役原型 DOM 只有底部时间轴胶囊 `#bar`（播放键+24h 滑杆+时钟，`index.html:48-52`），3D 内无文字、无 Raycaster、无拾取、无变焦档（只有 r 26–330 自由缩放）**；站身份全靠几何+颜色+动效。

关键冲突：`HANDOFF.md` §6「用户已拍板（不要推翻）」第 1 条 = **页面上不要任何说明文字，只保留底部时间轴**；§7 已知缺口里已写「数据驱动：工人/货箱数量按真实队列换算，现在是纯示意」。→ 「给各模块绑定业务信息」必然要在页面上加字/数字，**必须先让用户重新确认这条拍板**，不能默默破。

现役是 **10 站**（多 ⑩ 读者阅览室，消费 ⑧ 日报社产出、反馈经 ⑨ 回流 ①），闭环 ①→②→③→④→⑤→⑦→⑧→⑩→⑨→①，支线 ⑤→⑥。坐标见 HANDOFF.md:14-25（如 ①(-38,9.6) ②(-5,7.2) ③(22,-6) ④(46,-6) ⑤(66,-6) ⑥(26,-74) ⑦中心(105.8,-22.1) ⑧(86,-45.5) ⑨(22,-45.5) ⑩(42,-45.5)）。昼夜循环 `DAY=96s`（不是浅/暗双主题）。纯静态单文件、`file://` 直开、零接口（HANDOFF §9 边界）——接真实数据必然破「零接口 + file://」两条。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-prototype/README.md:8-15、openspec/changes/add-home-pipeline-status-page/ui-prototype/coastal-daynight/HANDOFF.md:14-25、openspec/changes/add-home-pipeline-status-page/ui-prototype/coastal-daynight/HANDOFF.md:186-203、openspec/changes/add-home-pipeline-status-page/ui-prototype/coastal-daynight/index.html:48-52

<!-- pinned 2026-12-04T15:54:08Z -->

## 后端可绑定数据矩阵与缺口（实测 2026-12-04）
<!-- goal: none -->

后端在跑（localhost:5100），以下有实测响应佐证。

**poll（`/api/poll`，零缓存、7ms/9.5KB）已给**：schedulers(17) / tag_queue / embedding_queue / notifications.unread / analysis_paused / analysis_paused_at / ai_healthy / ai_health_routes[](route_name,capability,primary_model,vendor,reachable；实测 9 条) / server_time。
坑：① **停机判定必须 `analysis_paused || !ai_healthy`**——`IsPaused()=UserPaused||!aihealth.Healthy()`（`analysispause/gate.go:62`），实测 paused=false 但 content_completion `skipped:"paused"`；② `tag_queue` 单位=**文章**、`embedding_queue` 单位=**标签**，展示必须分别标量纲；`completed_today` 按 `created_at` 日界；③ `embedding_queue` 段可能缺失（前端 `ready=false`，不得断言已清空）；④ schedulers 的 `last_run_summary` 结构因 job 而异，不可泛化；⑤ `ai_health_routes` 缺 error/model_kind/checked_at（要更全得用 `GET /ai/health`）；⑥ `/api/tasks/status` 是**死端点恒空**（`scheduler_handler.go:391-421`），别接。

**九站可用**：01 源总数 `/feeds?per_page=10000`→pagination.total（**必须传 10000，否则只 20 条**，`feed_handler.go:59,115`；实测 31；报错源 `refresh_status='error'` 7 条）、文件夹 `/categories`；02 正文补全 `/content-completion/overview`（pending=firecrawl 已完成且 summary 未完成，total 含归档；**427ms**）；03/04 poll 队列；05 挂载数 = `/semantic-boards` 的 Σ`tag_count`（实测 5631，是挂载次数不是标签数）；06 可搜 = `/articles/stats`→total（archived=false，实测 2381）；07 `/semantic-boards`（默认只 active，实测 12 板、enrichment_enabled 5）；08 `/daily-reports/today`（1.5ms）+ `/daily-reports/gaps`（retention_days=7，窗口 [today-N, today-1] **不含今天**，**320ms**）+ poll 的 daily_report schedule_time/deadline；09 `/discovery/catalog/status`（实测 total 3097 / **unknown 3097 全未探活**）+ `/discovery/candidates?limit=1`→total 3099。

**拿不到（要么新端点、要么显示「—」）**：① **文章今日新增/入库速率**——全仓无 `articles.created_at` 聚合，`/articles?start_date=` 是 **pub_date** 口径（`article_handler.go:212`），当「今日新增」语义不成立；② **firecrawl 队列四态**（`/firecrawl/status` 只有配置）；③ **标签总数 / source 分层**（`/topic-tags`、`/tags` 均 404）；④ **待定推荐数**（`/discovery/recommendations?status=pending` 无分页、实测 114KB，不适合首屏）；⑤ **日报生成闸 running**（PG advisory lock，只以 POST 409 / WS 出现）；⑥ **worker 池大小**（硬编码 tag=10 `tag_queue.go:48`、embedding=4 `embedding_queue.go:22`、firecrawl=3 `job_firecrawl.go:24`，别伪装成实测）；⑦ 冷却期/已排除候选数无聚合。
建议（仅建议，未实现）：`GET /api/stats/articles/daily`（created_at 聚合）、`GET /api/firecrawl/queue-status`、`GET /api/stats/labels`、`GET /api/discovery/recommendations/count`、`GET /api/daily-reports/generation-status`（注意红线：探测失败必须归还连接）。

**贵端点别进轮询**：`/feeds/board-hit-stats` 1.13s（7 天窗、含归档）、`/content-completion/overview` 427ms、`/daily-reports/gaps` 320ms——首屏各拉一次或懒加载。

**proposal 需修正**：轮询节奏写「10–15s 一跳」不准（实际 idle 30s / recent 15s / hot 5s，60s ≤4 次）；11-04 快照已全面漂移（实测 12-04：信源 31 / 不含归档 2381 / 打标 pending 46 / 向量 pending 0 / 挂载 5631 / 候选 3097-3099）。

**引用**：backend-go/internal/admin/handler/poll_handler.go:19、backend-go/internal/reader/handler/feed_handler.go:59、backend-go/internal/reader/handler/article_handler.go:212、backend-go/internal/platform/analysispause/gate.go:62、backend-go/internal/admin/handler/scheduler_handler.go:391

<!-- pinned 2026-12-04T15:54:21Z -->

## 前端可复用数据层 / 组件 / 布局壳约束
<!-- goal: none -->

**轮询**：`front/app/composables/usePollBundle.ts` 只拉 1 个端点 `GET /api/poll`；节奏 hot 5s / recent 15s / idle 30s（`:24-28`），硬顶 60s ≤4 次（`:29-30`）；失败指数退避、**保留旧值不清零**（`:122-126`）；`document.hidden` 停、恢复即 reconcile（`:213-220`）。分发到固定 useState 键 `poll:schedulers` / `scheduler:analysis-paused` / `scheduler:ai-healthy` / `scheduler:ai-health-routes` / `tag-queue-progress:status` / `embedding-queue-progress:status|ready` / `notifications:unread-count`（`:61-90`）。复用必须 `ensureStarted()`；`ai_health_routes` 目前**无人消费**（只有 AppHeaderView 用 aiHealthy 布尔）——地图可直接接。

**首屏已有**：`app/app.vue:36-66` 启动闸 `waitForStartup()` → `apiStore.initialize()` 已拉 feeds(per_page=10000) + categories，地图首屏无需重拉；`/articles/stats`、`/semantic-boards/overview`、`/daily-reports/gaps` 需各拉一次。

**字段转换分散（红线：转换只在 API 模块/useApiStore）**：`api/client.ts` 零转换；id 字符串化+camelCase 在 `api/normalizers/*`、`stores/api.ts:132-155`、`usePollBundle.ts:163-186`（completed_today→completedToday）三处；`getBoards`、`TagQueueStatus`、`FeedBoardHitStats` 是**未归一 snake_case 特例**（`getBoards` 是 `enrichment_enabled` 唯一来源）。

**已存在可复用组件**（`front/app/components/ui/`）：`AppPageShell`（四模式，地图用 `workspace` + 页级 overflow:hidden）、`AppDrawer`（Teleport+遮罩+Esc，**内部 z-index 写死 60/61**，地图 DOM 层须低于它）、`AppPopover/AppTooltip`（hover 卡）、`AppSkeleton`、`AppSegmentedControl/AppToggle/AppButton/AppTabs`、`AppPagination`；可借语义件 `TagQueueProgressChip`、`FeedIcon`、`ArticleCardView`、`useNameHoverCard`、`BoardRadarStatusBlock`（口径可抄、组件别直用）。**缺**：无 StatCard / Badge / EmptyState / ErrorState / 通用 Panel——地图的站徽章/诊断条要新建，按 theming.md「新增控件三步」登记 `primitives-contract.test.ts`。
`GET /content-completion/overview` 后端有、**前端零封装**（`features/articles/composables/useContentCompletion.ts` 只有写操作）。

**「站点即门」实际路由**：02→`/settings?section=runtime-status&tab=schedulers`（正文补全面板内嵌在 `SchedulerStatusPanel`，无独立页）；03→`…tab=queues&queue=tag`；04→`…tab=queues&queue=embedding`；05→`/tags` **现在是今日雷达 BoardRadarView（侧栏名「叙事工坊」），跨版块矩阵页已退役**；06→`/search` ✅；07→抽屉 + `/tags/:boardId`（BoardConsoleShell，支持 `?lane=`）；08→`/tags/:boardId/:date`（**无全局最近一期页**，需自算 max(reportDate)，`useRadarPipelineStatus.ts:228` 有先例）；09→`/discovery` ✅；01→无现成抽屉，需新建三层（`AppDrawer` + `AppSidebarView` + `getArticles({feed_id})`）。
**`/articles` 页面不存在**（无 `pages/articles.vue`），迁移时新建。

**布局壳**：无 `front/app/layouts`，`app.vue` 直接 `<NuxtPage/>`，每页自带壳 → 地图页不需动全局壳。主题 `useTheme` 只写 `document.documentElement[data-theme]`（`editorial|dark`，色板 `assets/css/main.css:139/252`），与原型固定色板不同源。需在 `docs/reference/standard/frontend/layout.md:220-232` 固定视口例外表登记**两行**（`/` 地图、`/articles` 三栏）。

**引用**：front/app/composables/usePollBundle.ts:24、front/app/app.vue:36、front/app/api/client.ts:33、front/app/components/ui/layout-contract.ts:75、front/app/components/ui/AppDrawer.vue:143

<!-- pinned 2026-12-04T15:54:32Z -->

## ui-design.md 与现役原型漂移清单（改文档前必读）
<!-- goal: none -->

`ui-design.md`（144K）大面积描述**已作废的小岛 v57 / 港城 v18**，实现阶段照它做会走偏。逐节判定：

- 有效：头部留档声明（`:3-5` 已指向 coastal-daynight）；Interaction Contract 的**硬约束**（首页只读、不弹模态压地图、画布不承载文字与命中区 aria-hidden、标签宁缺勿叠、拿不到显示「—」不填 0）；Layout Contract 的 workspace 满幅 / 页级不滚动 / 安全区 / 画布与 DOM 1:1 / 窄屏 <768 无 canvas / 双视口验收；State Matrix 的 8 态与 12 级诊断条**设计仍有效但零实现**。
- 过期：Information Architecture（`:21-88` 9 站坐标、GROUND 36×18、6 区 9 边——现役另一套坐标且多第 10 站）；四档变焦 100/34/10/4（v57 实为 82/28/10/4，现役**无变焦档**）；双主题（现役是昼夜循环 DAY=96s）；Component Reuse（`:252-293` 引用的 `ui-prototype/index.html`、`data.json`、`nodes/*/parts.json`、`v50-*.js`、`map-poster.*`、`modules-review.html` 全部已不在目录）；Data Provenance（`:307-318` 全节讲 modules-review/fixture.json，已清空）；Prototype 各条（`:320-342` city-assembly-01/city-rules.md 等失效路径）；Acceptance（`:741-810` 断言 station id / draw call 53 / 红像素 / data.json 内联，对现役全不成立）；Interaction Decisions B1–B4 的图片链接已随清理失效。
- 半过期：站点即门主数字（`:74-86`）——9 站口径仍可用，但 02（设计写 content.pending，v57 实画 articles.unarchived）与 08（设计写 report.latest，v57 实画 report.today）不一致，需重新定。
- 历史保留：`:343-740` 单模块/历史版本记录（自身已标注不是本轮结果）。

**引用**：openspec/changes/add-home-pipeline-status-page/ui-design.md:3、openspec/changes/add-home-pipeline-status-page/ui-design.md:21、openspec/changes/add-home-pipeline-status-page/ui-design.md:252、openspec/changes/add-home-pipeline-status-page/ui-design.md:307、openspec/changes/add-home-pipeline-status-page/ui-design.md:741

<!-- pinned 2026-12-04T15:54:39Z -->

## 日报数据分层与「头条=highlights[0]」铁事实
<!-- goal: G3 -->

日报实体（board_daily_reports，唯一键 semantic_board_id+period_date，daily_report_models.go:24）只有 5 个「可读」字段：
- title / summary **不是模型独立产出**：`FinalizeReportHighlights`（repository/report_story_highlights.go:68-91）把 title 写成 `highlights[0].Title`、summary 写成 `highlights[0].Reason`；highlights 为空时回退 `"日报 YYYY-MM-DD"` + `""`。实测 6 个版块 12-04 报告 100% 成立。→ 「版块头条」= highlights[0].title，report_title 这个字段本身就是它。
- highlights 上限 3（service/daily_report_story_highlights.go:89「capped at 3」），实测恒 3；每条 Highlight（:497）有 title/reason/cluster_id/article_count/cluster_mode/data_as_of/research_at/tag_ids —— article_count 是服务端快照（内容身份去重），模型不输出数字。
- dynamics 字段恒 ""（orchestrator.go:189 写空），前端 DailyReportReader.vue:898 是 v-if 死分支 —— 泳道态势已迁到 `GET /semantic-boards/:id/lane-dynamics` 的 lane.snapshot.summary（lane_snapshot_repository.go:285），snapshot.detail 新结算恒 nil。
- status 实测恒 completed（orchestrator.go:193 保存前置 completed；模型默认 generating 从不落库）。
- raw_clusters 仅 1KB（占详情 2%），threads 占 63%（31.8KB/50.6KB）。

分层规模（实测 board 1980 / report 1723, 2026-12-04）：sections 15（跨版块 4–15），threads 34（9–34），每条 thread 带 articles[] 投影（标题 + ai_detection_status/score，读路径只在详情装配，daily_report_repository.go:479）。section 可读：cluster_label（当日内容派生标题，非复述话题 label）、bucket_title（泳道内主题方向名）、article_count、lane_tier、topic_match_confidence、persistent_topic.label/status、watch_label。

**引用**：backend-go/internal/topicgraph/repository/daily_report_models.go:24、backend-go/internal/topicgraph/repository/daily_report_models.go:202、backend-go/internal/topicgraph/repository/daily_report_models.go:289、backend-go/internal/topicgraph/repository/daily_report_models.go:497、backend-go/internal/topicgraph/repository/report_story_highlights.go:68、backend-go/internal/topicgraph/service/daily_report_story_highlights.go:89、backend-go/internal/topicgraph/repository/daily_report_repository.go:443、backend-go/internal/topicgraph/repository/lane_snapshot_repository.go:285

<!-- pinned 2026-12-04T16:38:13Z -->

## 热度 top3 版块头条：雷达 overview 已现成
<!-- goal: G3 -->

「热度 top3 + 每板头条」**现成可行，零新端点**：

- `GET /api/semantic-boards/overview`（handler/board_radar_handler.go:22，5s budget；实测 0.10s / 10.1KB / 12 板）返回 `boards[]` **已按 attention 降序排好**（repository/board_radar_repository.go:532 `finalizeRadar`：attention 为 nil 沉底，同值按 board_id 升序），每行自带 `report_title`（= 该板最新一期日报的 title = 头条）、`report_date`、`attention`、`today_clues`、`lanes[]`。
- attention 口径（lane_heat_repository.go:75 `ComputeBoardAttention`）= Σ 泳道锚点日线索数（active×1.0，candidate×lane_heat_candidate_weight 默认 0.5），一位小数；**不含** section 数 / 条数 / bucket 数。它是「各板自己的锚点日」，可能滞后于全局 date。
- 前端已有同款实现：`useBoardRadarOverview.ts:101` 的 `todayRead` = `rows.filter(r => r.reportTitle && !r.dataUnavailable).sort(attention desc).slice(0,5)` —— 要 top3 只需把 5 改 3。
- 坑：attention=0 的板（实测 50413 / 246030）仍会占位；`data_unavailable=true` 的行 attention 是 null（不得当 0）；`246030` 是 lagging（report_date 落后全局 date）。

替代/补充：
- `GET /api/daily-reports/today?date=YYYY-MM-DD`（daily_report_repository.go:61）只给 report_id/board_id/period_date/title/status（1.6KB/0.05s），无热度、无排序 → 单用它排不出 top3。
- `top_lanes.lanes[]`（≤8，服务端跨板归并排序）是「当天线索最多的泳道」，带 board_label/topic_label/clue_count —— 若⑩想展示「某板某泳道 + 线索数」也能白拿。

最小建议：⑩ 面板直接吃 overview，取 boards[0..2]（过滤 attention===null），展示 `board_label + report_title + attention + report_date`；不新增端点。若要「头条 + 一句摘要」需补 1 次 `GET /api/daily-reports/:id`（13–48KB / 0.16–0.25s）拿 summary —— 或后端在 radar row 上加一个 `report_summary`（一行 SQL 已查 board_daily_reports，加列零成本）。

**引用**：backend-go/internal/topicgraph/handler/board_radar_handler.go:22、backend-go/internal/topicgraph/repository/board_radar_repository.go:47、backend-go/internal/topicgraph/repository/board_radar_repository.go:532、backend-go/internal/topicgraph/repository/lane_heat_repository.go:75、front/app/features/tags/composables/useBoardRadarOverview.ts:101、backend-go/internal/topicgraph/repository/daily_report_repository.go:61

<!-- pinned 2026-12-04T16:38:25Z -->

## ⑩ 热度 top3 版块头条 = 单端点 /semantic-boards/overview（无 report_id）
<!-- goal: none -->

**⑩ 读者阅览室的「热度 top3 版块 + 每板头条」单端点即可，无需新聚合。**

- 端点：`GET /api/semantic-boards/overview`（handler: topicgraph/handler/daily_report_handler.go:37，实现在 repository/board_radar_repository.go），实测 60ms / 10KB / 12 个版块。
- **返回顺序已在服务端按 attention 降序排好**（`finalizeRadar` board_radar_repository.go:535-548：attention 未知(nil)沉底，相等按 board_id）；前端 `boards.slice(0,3)` 即 top3，不要二次排序。
- 每行可读字段（`RadarBoardRow` board_radar_repository.go:46-85）：`label` / `attention`(Σ泳道当天热度，1 位小数) / `today_clues` / `last3_clues` / `prev3_clues` / `report_date` / `report_title` / `report_article_count` / `report_event_count` / `anchor_date` / `data_delayed` / `data_unavailable` / `heat_rule_version`(heat-v2-lane-clues-1d) / `lanes[≤3]{label,clue_counts[14],thread_count_14d}`。
- **`report_title` 就是「该板当天头条一句话」**：它是 `board_daily_reports.title`，落库时 = `highlights[0].Title`（`FinalizeReportHighlights` repository/report_story_highlights.go:82-92）；highlights 由 LLM 出 2-3 条后**服务端按「贴题档」稳定排序再落库**（service/daily_report_highlight_relevance.go:1-20，红线 46），所以 [0] 是最贴题那条，不是模型返回顺序。`report_summary` 同理 = `highlights[0].Reason`（50-100 字一句话），但**overview 端点不透出 summary**，只有 `/daily-reports/:id` 或 `/semantic-boards/:id/daily-reports` 列表有。
- **缺口：RadarBoardRow 没有 report_id**，点击进报告需再查 `GET /daily-reports/today?date=<report_date>`（1.5ms/1.6KB，返回 11 条 {report_id, semantic_board_id, period_date, title, status}），按 semantic_board_id 对齐。
- 口径坑：`attention=0` 的板仍可能有报告（实测 影视作品/卫生健康 attention=0 但 report_title 非空）→ 按热度排 top3 会把「当天真出了报但无泳道锚定」的板排到最后；`report_date` 各板可能滞后（卫生健康 2026-12-01 vs 全局 2026-12-04），展示时必须带自己的日期；`data_unavailable=true` 行所有计数为 null（不得渲染 0）。
- `report_event_count` = 本期收集到的**候选事件标签数**（daily_report_orchestrator.go:191 `len(tags)`），不是「N 件事」；`cluster_count` = 今日重点聚簇数（9），`article_count` = 47。给人读建议用「47 篇 · 9 个聚簇」，不要翻成「46 个事件」。

**引用**：backend-go/internal/topicgraph/repository/board_radar_repository.go:RadarBoardRow、backend-go/internal/topicgraph/repository/board_radar_repository.go:finalizeRadar、backend-go/internal/topicgraph/repository/report_story_highlights.go:FinalizeReportHighlights、backend-go/internal/topicgraph/handler/daily_report_handler.go:getBoardRadarOverview、backend-go/internal/topicgraph/handler/daily_report_handler.go:listTodayReports、backend-go/internal/topicgraph/service/daily_report_highlight_relevance.go

<!-- pinned 2026-12-04T16:39:22Z -->

## ⑨ 发现侧口径：3097 routes vs 3099 candidates、route.status 只写 gone、健康无聚合
<!-- goal: none -->

**⑨ 订阅咨询处三个数不是一回事，面板必须选口径并写清。**

- `GET /api/discovery/catalog/status`（discovery/handler/discovery_handler.go:58）实测 `{total:3097, ok:0, broken:0, unknown:3097, gone:0, embedded:3097}`，96B / 5ms。`total` = `rsshub_routes` 全表 COUNT（catalog_sync_service.go:449-476，无 gone 过滤）。**ok/broken 永远是 0**：`rsshub_routes.status` 只在目录同步时被写成 `gone`（catalog_sync_service.go:169-175），插入时恒为 `unknown`（:127），没有任何代码把它写成 ok/broken —— 探活结论落在另一张表 `candidate_availability`。
- `GET /api/discovery/candidates?page=1&page_size=1`（candidate_catalog_handler.go:80）实测 `total=3099`。**3099-3097=2 是 `kind=rss` 的纯手工原生 RSS 候选**（实测 kind=rss 2 条、kind=rsshub 3097 条；其中一条是 E2E 夹具 `https://example.org/e2e-uiform.xml`）。候选是可推荐实体，路由是上游目录条目，二者 1:1 之外还有手工 rss。
- 探活状态机在 `candidate_availability.status`：`unknown | ok | broken | requires_parameters`（discovery/models/candidate_availability.go:6-20），无记录=unknown；**任何聚合计数端点都没有**（`/discovery/candidates` 只支持 page/page_size/q/kind/recommendation_enabled，buildViews 按 IN 查询逐条填 availability，candidate_catalog_service.go:479-524）。要出「N ok / M broken」要么翻 31 页（page_size 上限 100），要么新增计数端点。
- 候选条目可读字段（`CandidateView` candidate_catalog_service.go:324-362）：`name` / `description` / `language` / `region`（= EffectiveMetadata：人工覆盖 → 上游 route → 缺省，candidate_identity.go:154）/ `kind` / `feed_url` / `canonical_key` / `availability` / `last_checked_at` / `subscribed` + `subscribed_urls`（只读推定：rsshub 按路由级最长前缀，rss 按精确 URL，subscription_state.go:144）/ `recommendation_enabled` / `access_scope` / `route`（rsshub 候选附上游原样，含 url/example/parameters/requires_parameters/usable_directly/description markdown）。
- `usable_directly` / `requires_parameters` 由 path 参数段解析（discovery_helpers.go:148-163）：无 `:` 段或全带 `?` → 直订可用；存在必填段 → 需填参。
- `/admin/route-param-options` 实测 26 条、全是 source=manual、覆盖 5 条路由；支持 `?route_id=` 过滤（route_param_option_handler.go:22-39）。这是参数下拉字典，量太小，不适合当首页指标。
- 目录同步机制：拉 RSSHub `/api/namespace` → contentHash=sha256(namespace|path|name|url|description|example|parameters)（catalog_sync_service.go:356-372）diff → insert/update/无变化三支；本轮**成功拉取且缺席**的才标 `status=gone`，候选行保留不删（:161-176）。同步是 fail-closed：任一 namespace/route 解析失败整轮放弃，既不标 gone 也不半截写（:390-410）。
- **「上次同步时刻」拿不到**：catalog/status 不含时间戳；`/schedulers/status` 里 `rsshub_catalog_sync.database_state.last_execution_time="" / total_executions=0`（本机库未知何故未记账，未确认），不能当同步时间用。

**引用**：backend-go/internal/discovery/handler/discovery_handler.go:GetCatalogStatus、backend-go/internal/discovery/service/catalog_sync_service.go:GetStatus、backend-go/internal/discovery/service/candidate_catalog_service.go:CandidateView、backend-go/internal/discovery/service/candidate_catalog_service.go:ListCandidates、backend-go/internal/discovery/models/candidate_availability.go、backend-go/internal/discovery/service/discovery_helpers.go:ParseRouteParameters、backend-go/internal/discovery/service/subscription_state.go:resolveCandidateSubscriptions

<!-- pinned 2026-12-04T16:39:22Z -->

## ⑨ 推荐卡片字段贫瘠 + 无 limit/分页 + 运行态只有 runs/:id
<!-- goal: none -->

**⑨ 的推荐卡片可读字段很少、且没有 limit。**

- `GET /api/discovery/recommendations?status=pending`（discovery/handler/discovery_handler.go:73-95）**只认 `status` 与 `scope`**，实测 `?limit=3` / `?page=1&page_size=3` 均被忽略，恒返回全量 43 张（114,549 B / 14ms）。取 top N 只能客户端 `sort(score desc).slice(0,N)`。
- 卡片字段（`RecommendationCard` recommendation_service.go:115-138，实嵌 `FeedRecommendation` models/catalog.go:81-110）：`id` / `route_id` / `candidate_id` / `board_id` / `board_label` / `source`(manual_refresh|qa，实测全 manual_refresh) / `score`(实测 0.70–0.87) / `llm_reason`(一句话中文理由，可读性最好) / `expires_at` / `created_at` / `route_namespace`+`route_path`+`route_name`+`route_example` / `route_status`(实测全 unknown) / `usable_directly`(37) / `requires_parameters`(6) / `parameters`(JSON 文本) / `param_options`(实测全 `{}`) / `subscribed`+`subscribed_urls`(1 张已订阅) / `board`(整个 SemanticLabel) / `route`(整个 RSSHubRoute，含 markdown description)。
- **卡片没有候选 `name`/`description`**：前端 `normalizeCard` 也不读（front/app/api/discovery.ts:67-92）。rsshub 卡片只有 `route_name`（如「资讯」「标签」「Feed」，脱离 namespace 基本没有信息量），`kind=rss` 的卡片 route 为 nil → 名称为空、只能靠 feed_url。**要显示「推荐的订阅源是什么」必须 `namespace/path` 或 `feed_url` 一起给**。
- `Sort` 是 `created_at DESC`（recommendation_service.go:159），不是 score —— 直接前 3 条不是最相关的 3 条。
- `?scope=history` 实测 224 条 / 41KB（expired 217、accepted 7），字段 `{id,name,status,snoozed_until,last_selected_at,llm_reason}`（recommendation_lifecycle.go:181-203），**有 name**；可客户端数出「已订阅 7 / 已过期 217」，但没有汇总字段。
- 冷却期/排除**不可见为计数**：pending 查询里用 NOT EXISTS 过滤 `candidate_preferences.excluded_at` / `snoozed_until > now`（recommendation_service.go:145-157），被过滤的条目只在 history 的 `snoozed`/`excluded` 状态里出现；实测当前 0 条 snoozed/excluded。SnoozeDays 默认 30、TTL 默认 14（lifecycle_config.go:30-46），实测 43 张 expires_at 全为 2026-12-10（同一批 2026-11-26 入选时刷新），而 created_at 最早 2026-09-18 —— **TTL 不是「卡片多老」**。
- 发现运行态：只有 `GET /discovery/runs/:id`（discovery_handler.go:251），**没有 run 列表/最近一次**；`run` 详情才带 item 的 name/description/reason（discovery_run_service.go:1023-1068）。ask/refresh 受理秒回 `{run_id,status}`，其余计数是恒 0 兼容占位（discovery_handler.go:107-125）。
- 更好的运行态来源是 `GET /schedulers/status`（9.2KB/3ms，也是 `/api/poll.schedulers`）：discovery 相关有 `rsshub_catalog_sync`(86400s) / `candidate_availability_check`(3600s) / `candidate_embedding_backfill` / `discovery_run_maintenance` / `preference_profile_update`，字段 `status` / `is_executing` / `next_run`(unix) / `database_state.{last_execution_time,last_error,success_rate,total_executions}` / 个别 job 独有的 `last_run_summary`（实测 candidate_availability_check: `{checked:0,due:1,failed:1}`，**结构因 job 而异，不可泛化渲染**）。
- 兴趣：`GET /discovery/interests` 实测 `pagination.total=10`（10 条逐条独立记录，`query_text`+`board_label`+`status`+`created_at`），2.6ms/223B；`/preference-profile` 实测 15 行（10 behavior + 5 seed，`tag_weights` 向量权重 + dimension 2560）→ 不适合首页露出，只能作「偏好画像 10 个版块 · 最近更新 2026-12-04」。
- **跨站强信号**：`/api/poll` 的 `ai_health_routes[]` 里 `feed_discovery` 的 primary_model 当前 `reachable=false`（`ai_healthy=false`，`analysis_paused=false`）→ ⑨ 刷新/问答此刻必然失败，面板应标「引擎不可达」，别画成「空闲」。

**引用**：backend-go/internal/discovery/handler/discovery_handler.go:GetRecommendations、backend-go/internal/discovery/service/recommendation_service.go:RecommendationCard、backend-go/internal/discovery/service/recommendation_lifecycle.go:GetRecommendationHistory、backend-go/internal/discovery/service/discovery_run_service.go:GetRun、front/app/api/discovery.ts

<!-- pinned 2026-12-04T16:39:50Z -->

## 「热度」唯一口径 heat-v2-lane-clues-1d + 全部分档阈值 + 慢端点清单
<!-- goal: none -->

**热度唯一口径**：`heat-v2-lane-clues-1d`（topicgraph/repository/lane_heat_repository.go:20-25）。
- 泳道当天热度 = 该泳道**当天线索数**（`daily_report_threads` 行数，按 `daily_report_sections.persistent_topic_id` 归组）× 话题状态权重（active=1.0，candidate=可配 `lane_heat_candidate_weight`，默认值见 aisettings）；归档话题不计（lane_heat_repository.go:126-160）。综合稿 `scope=composite` 排除。**不衰减、不跨天、不读事件身份**。
- 版块关注度 attention = Σ 泳道热度，保留 1 位小数（ComputeBoardAttention :70-78）。
- `today_clues = clue_days[14]`、`last3 = [-3:]`、`prev3 = [-6:-3]`（board_radar_repository.go:495-499），**轴的主端是「该板自己的 anchor 日」不是今天**（anchor = 泳道 timeline 里最大日期，:509-518）。
- 实测（2026-12-04 期）：生成式AI 17.5 / 全球科技 11 / 开发者工具 9 / 日本 8 / 中国 7 / 美国 6.5 / 游戏 6.5 / 中东 6 / 俄乌 3 / 台湾 3 / 影视 0 / 卫生 0。
- 前端已有分档阈值（**UI 常量，不是业务闸门**，front/app/features/tags/components/console/boardRadarHelpers.ts:23-43）：`RADAR_HOT_ATTENTION=14.5`(热点) / `RADAR_WARM_ATTENTION=2.3`(关注) / 其余「常温」，null 显示「—」；趋势 `trendOf` 给「较前 3 日 ±N%」「新出现」「—」。可直接复用，不要另造阈值。
- 可得性坑：`attention`/`today_clues` 为 null = **未知**（本次没取到，45s→5s 预算耗尽或泳道聚合失败），不是 0；`data_unavailable=true` + `data_delayed=true` 同时置位（board_radar_repository.go:288-315）。

**其他能表达"量"但口径不同的端点**
- `/feeds/board-hit-stats?window=7|30|90`（reader/handler/feed_board_stats_handler.go:17-44，口径唯一实现 tagmanagement/service/sourcestats/sourcestats.go:14-31）：按**源**聚合「窗口内文章数 / 命中版块数（按文章去重、含归档）」，窗口白名单只收 7/30/90（其余 400）。实测 window=7: 31 源 4379 篇 in_board 2363 (54%)；**耗时 1.2s / 2.3s（90 天）**，体积 14–17KB。
- `/semantic-boards/:id/source-breakdown?window=7`：2.2s / 3KB —— 太慢。
- `/semantic-boards/:id/lane-dynamics`：27ms / 49KB（单板泳道 14 日轴 + 候选 + other_topics）——10 板 = 500KB，不适合首屏；且与 overview 的 attention 同源。
- `/daily-reports/today?date=YYYY-MM-DD`：1.5ms / 1.6KB，返回该日每板 `{report_id,semantic_board_id,period_date,title,status}`（实测 12-04 有 11 条；今天 12-05 为 0 条，日报 21:00 才生成）。
- `/daily-reports/:id`：20ms / 49KB，含 `sections[15]{cluster_label,bucket_title,persistent_topic,threads[]}`、`highlights[3]`、`summary`。
- 关键事件：`/semantic-boards/:id/key-events?days=14` 16KB / 4ms（`title_snapshot`+`summary_snapshot`+state）；`/daily-reports/:id/key-events` 7.7KB。红线 30：AI 只写 suggested，confirmed 只能人工 → 首页当头条必须标「AI 建议 / 未确认」。

**引用**：backend-go/internal/topicgraph/repository/lane_heat_repository.go:ComputeLaneHeat、backend-go/internal/topicgraph/repository/board_radar_repository.go:radarRowFrom、front/app/features/tags/components/console/boardRadarHelpers.ts、backend-go/internal/tagmanagement/service/sourcestats/sourcestats.go、backend-go/internal/reader/handler/feed_board_stats_handler.go

<!-- pinned 2026-12-04T16:39:50Z -->

## 日报生成过程可见性：能拿到 / 拿不到
<!-- goal: G3 -->

生成过程可见性的全部只读通道（实测 2026-12-05）：

**能拿到**
1. `GET /api/poll`（admin/routes.go:12，9.6KB/0.007s）→ `schedulers[daily_report]`：`status`/`is_executing`/`next_run`/`schedule_time:"21:00"`/`schedule_deadline:"23:30"`，外加 `tag_queue` + `embedding_queue` 计数（生成门槛「双队列清空」的可见证据，红线 37）与 `notifications` 未读。
2. `GET /api/schedulers/daily_report/status`（admin/routes.go:44，431B）同上单条。**坑**：`database_state.total_executions=0` / `last_execution_time=""` 实测即使有 12-04 日报也是 0 —— 台账行不可当「上次运行」权威源（未确认原因：runtime.go:275 用 `NewTaskPersistenceWithNextRun("daily_report", …)`，job 走 skip 分支时不写）。
3. WS：`daily_report_progress`（逐板 job_id/status/board_id/board_name/saved/progress/date/run_scope，handler:948）、`daily_report_done`（终态三态 total_saved/failed_count/empty_count/total_boards，handler:973）、`daily_report_backfill_done`（补填终态独立类型）、`daily_report_complete`（定时路径，注释明说「当前无消费方」，job_daily_report.go:420）。
4. `POST /api/daily-reports/generate` 命中域闸 → 409 `{reason:"already_running"}`（handler:240）。
5. `GET /api/daily-reports/gaps`（406B/0.36s）→ `gaps[]`（date+board_id+board_label）、`missing_days`、`total_missing`、`window_start/end`（默认 7 天，窗口=昨天往前）、`retention_days`、`last_run{run_id,status,filled,failed,remaining,window_start/end,started_at,finished_at}` —— 补填台账是唯一有完整 run 记录的。
6. `GET /api/daily-reports/:id/key-events` 返回 `status`（idle/running/done/failed，AI 关键事件推荐 run 态，key_event_handler.go:54）—— 单份日报的尾步可见性。
7. 间接事实：`GET /api/daily-reports/today?date=` 有无该板行 = 该板该日有无日报。

**拿不到**
- 无任何 GET 端点暴露「正在生成到第几板」的持久状态（只在 WS 流里）；域闸状态无读取接口，只能靠 POST 试出 409。
- 生成失败 = **没有行**（GenerateAndSaveReport 出错则不落库），事后无法区分「失败」与「当日无内容」；无 per-board 失败原因端点，作业级只有 `last_error`（且实测为空）。
- 「今日报告还没出」无法与「今日无内容」区分：`/daily-reports/today` 空数组既可能是 21:00 未到 / 队列未清 / 生成失败 / 该板无料。
- 无日报生成 run 历史表（只有补填有 `daily_report_backfill_runs`）。

**引用**：backend-go/internal/admin/routes.go:12、backend-go/internal/admin/routes.go:44、backend-go/internal/app/runtime.go:275、backend-go/internal/topicgraph/handler/daily_report_handler.go:948、backend-go/internal/topicgraph/handler/daily_report_handler.go:973、backend-go/internal/admin/scheduler/job_daily_report.go:420、backend-go/internal/topicgraph/handler/daily_report_handler.go:240、backend-go/internal/topicgraph/handler/daily_report_handler.go:1075、backend-go/internal/topicgraph/handler/key_event_handler.go:54

<!-- pinned 2026-12-04T16:39:59Z -->

## B4 阅读侧可得信号盘点（行为/未读/收藏/页边注/通知，含口径与实测值）
<!-- goal: none -->

**B4 消费侧「有人在读」可用信号盘点（全部只读，实测 2026-12-05 00:35）**

| 端点 | 字段 | 口径 | 实测 |
|---|---|---|---|
| `/reading-behavior/stats`（admin/handler/preferences_handler.go:93-131） | total_articles / total_reading_time / avg_reading_time / avg_scroll_depth / most_active_feed_id / most_active_category | **全表累计，无任何时间窗**；total_articles = `COUNT(DISTINCT article_id)` in `reading_behaviors`；avg 只在 >0 的行上算 | 379 篇 / 6064 秒 / 46.6 秒 / **avg_scroll_depth=0**（前端从不报滚动深度）/ feed 24 / category 2，181B / 4ms |
| `/articles/stats`（reader/handler/article_handler.go:68-88） | total / unread / favorite | 单条 SQL，**`WHERE archived=false`**（归档不计） | 2384 / 1832 / 191，67B / 42ms |
| `/articles?read=true&per_page=1` | pagination.total | 已读文章数（含归档，口径与上表的 unread 不同源） | 552 |
| `/articles?start_date=&end_date=&per_page=1` | pagination.total | 按日期窗的文章数（可当「今日入库」用，无需新端点） | 12-04→12-05 共 601 |
| `/notifications?limit=20` | notifications[] + total | `{type,title,summary,link_type,link_id,is_read,created_at}`；日报终态通知是最像人话的一条：`「日报已生成 · 2026-12-04」/「共 11 个版面，11 个版面已产出日报。」` | 5.8KB / 2ms |
| `/notifications/unread-count` | unread | 全部通知未读数（含非阅读类） | 2，570B |
| `/annotations?page_size=1`（topicgraph/handler/margin_notes_handler.go:223-262） | total + annotations[{quoted_text, report_id, section_id, thread_id, qas[]}] | 全量页边注，按日期倒序，支持 board_id/q | **total=23**，2.1KB / 13ms |
| `/poll` | notifications.unread / tag_queue / embedding_queue / schedulers[17] / ai_healthy / ai_health_routes | 轮询包 | 10KB / 7ms |

**红线约束**：`reading_behaviors` 只作偏好向量画像的行为权重源（reading 红线 2「旧偏好分数体系已废弃，采集链路必须保留不动、只作偏好向量的行为权重源」）——不要拿它当「用户最近在读什么」的画像或兴趣标签展示。

**结论**：没有任何端点是「最近 N 天读了 X 篇 / 今天读了 N 篇」。要「有人在读」的即时感只能：① 用 `/annotations` 的最近 1 条（有 quoted_text + 问题，最能说明"有人在读并追问"，但 23 条是稀疏事件）；② 用 `/notifications` 最近一条日报终态（说明"今天的货已备好"）；③ `/articles/stats` 的 unread 1832 / favorite 191（存量，不是活动量）。

**引用**：backend-go/internal/admin/handler/preferences_handler.go:GetReadingStats、backend-go/internal/reader/handler/article_handler.go:GetArticlesStats、backend-go/internal/admin/handler/notification_handler.go、backend-go/internal/topicgraph/handler/margin_notes_handler.go:listAnnotationsManagement

<!-- pinned 2026-12-04T16:40:02Z -->

## 日报可读层与「热度 top3 头条」零新端点
<!-- goal: none -->

代码根 `backend-go/internal/topicgraph/`（不是 domain/）。

**头条现成**：`GET /api/semantic-boards/overview`（60–100ms / 10KB / 12 板）返回的 `boards[]` **已按 attention 降序排好**（`repository/board_radar_repository.go:532` finalizeRadar，null 沉底），每行自带 `label + attention + today_clues + report_title + report_date + report_article_count + data_delayed + data_unavailable`。`report_title` = `board_daily_reports.title` = `highlights[0].title`（`repository/report_story_highlights.go:78-84`，≤30 字，服务端已按贴题档重排）；`summary` = `highlights[0].reason`（67–80 字）但 overview 不透出（要加列，`board_radar_repository.go:706` 那行 SQL 已在查 board_daily_reports，加列零额外查询）。前端已有同款 `front/app/features/tags/composables/useBoardRadarOverview.ts:101` todayRead（filter reportTitle && !dataUnavailable → sort attention↓ → slice）。**取 top3 头条不需要新端点**。

**attention 口径**（`repository/lane_heat_repository.go:20-25,75`）= Σ 泳道锚点日线索条数 × 状态权重（active 1.0 / candidate 默认 0.5），不衰减不跨天；**不是篇数**（游戏板 26 篇但 attention 6.5）。UI 档位阈值已定死可复用：`front/app/features/tags/components/console/boardRadarHelpers.ts:23-43`（≥14.5 热点 / ≥2.3 关注 / 其余常温 / null→「—」）。

**必踩坑**：① attention=0 的板仍可能有报告（实测影视作品/卫生健康 attention=0 但 report_title 非空）→ 取 top3 头条要「report_title 非空」作前置；② data_unavailable=true 的行 attention 是 **null**，不许当 0 排；③ 各板 report_date 可能滞后（卫生健康停 12-01，全局 12-04）→ 头条必须带自己的日期；④ 日报 21:00 生成（兜底 23:30），上午打开时今天 0 份 → **不能用「今日」这个词**；⑤ `article_count` 是标签文章数求和（同文多标签重复计），只有 `highlight.article_count` 是内容身份去重。

**日报可读层**（`/daily-reports/:id`，13–48KB / 0.16–0.25s）：报头 title/summary、highlights（恒 ≤3 条，含 title/reason/article_count）、sections[].cluster_label（当天内容派生）/bucket_title、threads[]（9–34 条/份，title+2–4 句 summary+articles[].title）、泳道态势 `topic_lane_snapshots.summary`（每泳道一句 ~180 字）、关键事件（AI 只写 suggested）。

**生成过程可见性**：能拿 poll `schedulers[daily_report]`（schedule_time 21:00 / deadline 23:30 / is_executing）、WS `daily_report_progress`/`daily_report_done`（三态 saved/failed/empty）、`/daily-reports/gaps`（retention 7 天、窗口不含今天、last_run 补填台账）。**拿不到**：生成到第几板的持久状态（域闸无 GET，只有 POST 409）；**失败无痕**（出错不落库，事后分不清「失败」与「当日无料」）；`/daily-reports/today` 空数组无法区分「没生成」与「无内容」；`schedulers[daily_report].database_state.total_executions` 实测 0/空（明明有 12-04 日报）→ 不可当「上次运行」事实源。

**已停写/恒定值（设计别踩）**：`report.dynamics` 恒 ""；`thread.display_tier` 恒 body；`story_id`/`story_manual` 恒 NULL/false；`is_development` 恒 false；`report.status` 恒 completed；`board_stories`/`story_signals` 只读历史；`lane-dynamics.snapshot.detail` 新结算恒 nil；`section.lane_membership_evidence` 实测全 null；watch-hits 实测全空；页边注全站仅 23 条。贵端点别上首页：`thread-relations` 170KB/6.4s、`section-timeline` 345KB/1.0s、`sections/:id/lifecycle` 1.3MB/2.0s。

**引用**：backend-go/internal/topicgraph/repository/board_radar_repository.go:532、backend-go/internal/topicgraph/repository/report_story_highlights.go:78、backend-go/internal/topicgraph/repository/lane_heat_repository.go:20、front/app/features/tags/composables/useBoardRadarOverview.ts:101、front/app/features/tags/components/console/boardRadarHelpers.ts:23

<!-- pinned 2026-12-04T16:42:38Z -->

## 今日文章数拿不到 + 分类维度现状（② 抓取码头）
<!-- goal: none -->

`articles.created_at` 存在（`backend-go/internal/models/article.go:80`）但**全仓无任何按 created_at 的按日聚合**；唯二「今日」聚合在队列表（`tagmanagement/handler/embedding_queue_status.go:90-92`、`tag_queue_handler.go:85`，日界用 `time.Date(...,now.Location())`，可抄）。`/articles?start_date=` 是 **pub_date** 口径（`reader/handler/article_handler.go:213`），且**凌晨归零**（实测 12-05 00:35 只 6 篇）→ 当首页主数字会被读成「今天没抓到东西」。日界实测是 CST，但 DSN 未显式带 TimeZone（`platform/database/connect_postgres.go:16`）→ 实现时**显式传 Go 侧日界**，别依赖隐式 `DATE()`。

**归档口径是最大坑**：`/articles/stats` total=2381（硬编码 `archived=false`，`article_handler.go:77`）vs `/articles?archived=true` total=82152 vs `/content-completion/overview` total_count=84539（全表无过滤，且每分钟在涨）。`CleanupOldArticles` 会把「pub_date 老但今天才入库」的文章立刻归档（`reader/service/feed_service.go:324-380`）→ **今日入库数不能过滤 archived**，否则漏算。

**分类维度**：文件夹 `/categories` 只有 5 个手维粗桶、只给 feed_count、**无文章数**（信息量最低，不推荐）；版块 `/semantic-boards/:id/article-daily-counts` 是 `DATE(pub_date)` 归日、COUNT(DISTINCT)、**不过滤 archived**、无日期窗全历史扫、**12 板要 12 次请求 ≈0.9s 且无批量端点**；源 `/feeds` 的 `article_count` 是全历史含归档（Σ≈全表），无用；`/feeds/board-hit-stats` 窗口只 {7,30,90}、含归档、1.17s。

**待补全那套会误导**：pending 口径 = `firecrawl_status='completed' AND summary_status='incomplete' AND feeds.article_summary_enabled=true`（`service/content_completion_service.go:252-372`）→ **只数开着自动总结的源，实测仅 4/31 源开着**，所以 pending=2 不是「几乎没积压」而是「开关面窄」；`total_count` 是全表含归档（84539），对首页无意义；`ready_but_missing_content` 全表扫 text 列是主要成本（0.45s/379B）。

**firecrawl 队列四态无只读途径**：状态枚举是 `pending/leased/completed/failed`（`models/job_queue.go:12-16`，leased 不是 processing）；`/firecrawl/status` 只有配置；`/api/tasks/status` 读的 `queue_size` 键**没人写**（`admin/handler/scheduler_handler.go:409-422` vs `base.go:407-415`），实测恒空。

**抓取节奏**：`auto_refresh.last_run_summary`（`admin/scheduler/job_auto_refresh.go:30-40`）是**最近一轮 60s 扫描**快照（scanned/due/triggered），不是「今天」；「今天抓了多少轮」不可得（`database_state.total_executions` 是进程启动以来累计）。源状态实测：31 源 success 27 / error 4，失败原因可读（36氪 feed 类型识别失败、华尔街见闻 503、掘金 503）；`refresh_interval` 30 源×60min + 1 源×15min；开关面 firecrawl 10/31、article_summary 4/31、ai_detection 2/31。

**最小端点建议（未实现）**：`GET /api/articles/ingest-stats`（today / today_archived / yesterday，Go 侧日界，**不过滤 archived**；`articles.created_at` 无索引，建议 `CREATE INDEX CONCURRENTLY idx_articles_created_at`）；按版块的今日入库（JOIN article_topic_tags + topic_tag_board_labels，注意打标异步 → 只能叫「已归位的今日入库」，天然滞后）；或给 `article-daily-counts` 加批量/`?date=`。

**引用**：backend-go/internal/models/article.go:80、backend-go/internal/reader/handler/article_handler.go:213、backend-go/internal/reader/service/feed_service.go:324、backend-go/internal/service/content_completion_service.go:252、backend-go/internal/admin/scheduler/job_auto_refresh.go:30

<!-- pinned 2026-12-04T16:42:38Z -->

## 标签体系有信息量的指标（⑤ 标签库）
<!-- goal: none -->

**标签总数拿不到**（`/topic-tags`、`/tags` 404，`/topic-tags/search` 要非空 q）且首页无意义。**266,493 不是标签库规模**：辅助标签 `semantic_labels.label_type='auxiliary'` active **24,684** / disabled **241,809**（90.7% 是 GC 历史行），ref_count>0 约 24,200；复合标签 **17**（`/composite-labels` 24ms）；挂载关系 `topic_tag_board_labels` **5,627 条**（一标签最多挂 `MaxBoards=3`，`semantic_board_matching.go:950` → 去重后标签数 ∈[1876, 5627]）；版块 12（llm_suggest 3 / manual 9，enrichment_enabled 5）。

**最有信息量的是归板率**：`/feeds/board-hit-stats?window=7`（**1.17s / 14KB**，含归档、按文章去重、窗口只 {7,30,90}）实测 7 天 4,366 篇 → in_board 2,363 = **54.1%**、tagged_no_board 1,882 = **43.1%**、未打标 121；0 命中源 7/31。→ 「有标签但没进任何版块 43%」才是标签库有没有用的真相。**太贵不能进轮询**，必须服务端缓存或定时快照。

**便宜可用的**：`/semantic-boards` 一次请求给 12 板 × `tag_count`（67ms）；`/auxiliary-labels?status=active&per_page=1` → total（100ms，**必须带 status**）；`/composite-labels`（24ms）；`/semantic-boards/:id/health-checkup`（10ms/84KB/板，每日随日报生成一次的快照，有 `llm_score` + `reason_dist`，12 板要 12 请求）。

**别碰**：`/auxiliary-labels/clusters` **实测 120s 超时**（O(N²) 2560 维暴力，代码自注 ~10k labels 要 95 分钟，`board_crud_handler.go:600-606`）；任何逐板实时聚合。

**不存在**：疑似 AI 标签占比（只有文章侧 ratio，不落库不暴露）；今日新增标签数（`topic_tags.created_at` 有但无聚合无索引，aux DTO 不带 created_at）。辅助标签 `ref_count` 是**历史累计**不是今日，Top 主体必须标「累计」。

**引用**：backend-go/internal/tagmanagement/models/tag_models.go:73、backend-go/internal/service/sourcestats/sourcestats.go:44、backend-go/internal/tagmanagement/handler/board_crud_handler.go:600、backend-go/internal/tagmanagement/handler/board_crud_handler.go:977

<!-- pinned 2026-12-04T16:42:38Z -->

## 发现与阅读侧可读字段（⑨⑩）
<!-- goal: none -->

**⑨ 候选源**：`/discovery/catalog/status`（96B/5ms）total=3097 是 `rsshub_routes` 全表，`ok/broken` **永远是 0 死字段**（代码里只写 `gone`，插入恒 `unknown`，`catalog_sync_service.go:127,169-175`）；真实探活在 `candidate_availability.status ∈ unknown|ok|broken|requires_parameters`，**无聚合计数端点**（要翻 31 页或新增）。`/discovery/candidates?page_size=1` total=3099 = 3097 rsshub + **2 条手工 rss**（其中一条是 E2E 夹具 `https://example.org/e2e-uiform.xml`，别让它上首页）。**「上次同步时刻」拿不到**（catalog/status 无时间戳；`rsshub_catalog_sync.database_state.total_executions=0` 不可信）。

**⑨ 推荐**：`/discovery/recommendations?status=pending` **只认 status 和 scope，`?limit` / `?page` 全被忽略**，恒返回 43 张 / **114KB** / 14ms；排序是 `created_at DESC` → **前 3 条不是最相关的**。卡片（`recommendation_service.go:115-138`）人话最好的是 `llm_reason`（一句中文理由）+ `board_label` + `score`（0.70–0.87）；**没有候选 name/description**，只有 `route_namespace` + `route_path` + `route_name`（单独看几乎没信息量，实测「资讯」「标签」「Feed」）+ `feed_url`（kind=rss 时 route 为 nil，名称空）→ **要显示「什么源」必须 namespace/path 或 feed_url 一起给**。`?scope=history`（224 条/41KB）才有 name。冷却/排除无计数聚合（实测 snoozed/excluded 均 0，SnoozeDays 30 / TTL 14）。

**⑨ 运行态**：只有 `GET /discovery/runs/:id`，**无列表/最近一次**；运行态该读 poll 的 `schedulers[]`（`candidate_availability_check` 实测 `last_run_summary={checked:0,due:1,failed:1}`）。**强信号**：`poll.ai_health_routes` 里 `feed_discovery` 当前 **reachable=false** → 此刻刷新/问答必失败，面板应显示「引擎不可达」而不是空闲。

**⑩ 阅读痕迹**：`/reading-behavior/stats` 是**全表累计无任何时间窗**（379 篇 / 6064s / 均 46.6s / **avg_scroll_depth 恒 0 因前端从不报**）→ 不能当「最近在读」，**不显示**（reading 红线 2：只作偏好向量行为权重源）。`/articles/stats` 未读 1832 / 收藏 191 是存量（archived=false）。`/annotations?page_size=1` total=**23**（全站页边注，稀疏但真实，可当「有人在读」的证据）。`/articles?read=true&per_page=1` total=552 是**含归档**口径，与 unread 不同源。

**最小端点建议（未实现）**：`GET /discovery/recommendations?count_only=1`（返回 pending/history 计数）；`GET /discovery/candidates/availability-summary`（GROUP BY status）；overview 的 `RadarBoardRow` 加 `report_summary` 列。

**引用**：backend-go/internal/discovery/service/catalog_sync_service.go:127、backend-go/internal/discovery/service/recommendation_service.go:115、backend-go/internal/discovery/handler/discovery_handler.go:73、backend-go/internal/admin/handler/preferences_handler.go:93、backend-go/internal/reader/handler/article_handler.go:68

<!-- pinned 2026-12-04T16:42:38Z -->

## 现有三栏阅读器骨架：尺寸/滚动/断点
<!-- goal: none -->

`/` = `front/app/pages/index.vue` (7 行) → `features/shell/components/FeedLayoutShell.vue`（677 行，模板骨架在 544-677）。三段式：
- 外层 `.feed-layout`：`height:100vh` + `@supports(100dvh)` 覆盖、`overflow:hidden`、`display:flex; column`（`front/app/components/FeedLayout.css:1-19`）。**页面级不滚动**，属 layout.md 登记的「固定视口栅格」形态；三栏各自滚。
- 顶栏 `LayoutAppHeader`(=AppHeaderShell.vue 7 行壳 → AppHeaderView.vue 280 行)，高 61px（padding 0.625rem×2 + 40px 按钮 + 1px 底边，`front/app/components/layout/AppHeader.css:1-10`）。
- `.main-content` flex 行 + `overflow:hidden`；断点 `@media (max-width:767.98px)` 单栏化。
- 左栏 `.app-sidebar`：默认 256px（`SIDEBAR_DEFAULT_WIDTH`，`front/app/utils/constants.ts:15-17`；MIN 200 / MAX 500，拖动 `.resize-handle` 改宽），折叠态 inline `width:48px`（`AppSidebarView.vue:167`）；`margin:0.5rem; border-radius:0.75rem; overflow:hidden; backdrop-filter:blur(10px)`，内部 `.sidebar-content` `height:100%; overflow-y:auto; padding:0.5rem`（AppSidebar.css:1-50）。
- 中栏 `.article-list-panel`：**固定 20rem=320px**、`border-right:1px solid --color-border-subtle`、`margin:0.5rem 0`、radius 0.75rem、`overflow:hidden`、flex column（ArticleListPanel.css:5-18）。头 `.panel-header` padding `8px 8px 8px 14px`（≈43px 高）+ 底部 1px 分隔线；列表 `.virtual-list` `flex:1; overflow-y:auto`（ArticleListPanelView.vue:369-374），`useVirtualList` itemHeight=100、overscan 5、pageSize 20、距底 <100px 触发 loadMore。
- 右栏 `.content-panel`：`flex:1; overflow-y:auto; margin:0.5rem 0.5rem 0.5rem 0; radius 0.75rem; border 1px; backdrop-filter:blur(8px)`（FeedLayout.css:21-30）。内部 `.article-content` flex column height 100%，`.preview-mode` `flex:1; overflow-y:auto; padding:2.6rem 2rem 4.5rem` + 纵向三段渐变背景（ArticleContent.css:80-99）；阅读列 `.reading-col { max-width:840px; margin:0 auto }`（ArticleContent.css:101-105，注释仍写 760，实际 840；layout.md:24 的 reader760 是页面级阅读列契约）。
- 1440×900 实测：sidebar 256 / list 320 / content ≈808（含边距）；1920×1080 实测：256 / 320 / 1320，header 61，`.reading-col` 840。
- 窄屏（<768）：`.main-content .app-sidebar{display:none}` + `AppSidebarDrawer` 抽屉（`min(80vw,320px)`，390 视口实测 312px），列表/正文互斥单栏（`viewMode`），正文态 `.reading-back-bar` sticky 返回条（FeedLayout.css:60-130）。

**引用**：front/app/pages/index.vue、front/app/features/shell/components/FeedLayoutShell.vue:544-677、front/app/components/FeedLayout.css:1-130、front/app/components/layout/ArticleListPanel.css:1-40、front/app/components/article/ArticleContent.css:80-105、front/app/components/layout/AppSidebar.css:1-50

<!-- pinned 2026-12-05T01:39:35Z -->

## 左栏信息架构现状：一级项顺序 / 两级展开 / 数据形状与筛选口径
<!-- goal: none -->

左栏 `AppSidebarView.vue`（316 行）**不是** `AppSidebarItem` 组件，全部行都是 `AppButton variant="ghost"`（Nuxt UI UButton 外壳）+ CSS 类。一级项顺序（自上而下，`AppSidebarView.vue:167-330`）：
1. 全部文章 `mdi:inbox` + 徽章 `globalUnreadCount`（/api/articles/stats 的 unread，实测 1837）；active = `!selectedCategory && !selectedFeed`。
2. 收藏夹 `mdi:star` + 徽章 `articlesStore.favoriteCount`（badge-amber，实为同色）；active = `selectedCategory==='favorites'`。**收藏是独立导航项（单选集），不是叠加筛选开关**；筛选口径 `filters.favorite=true`。
3. 叙事工坊 `mdi:tag-multiple` → `navigateTo('/tags')`（不筛选）。
4. 发现订阅源 `mdi:compass-outline` → `/discovery`。
5. 文章搜索 `mdi:magnify` → `/search`。
6. `divider`
7. 「关注标签」小节（`mdi:heart-outline` + 12px muted 标题）：`全部关注`(mdi:heart-multiple) + 每个 `watchedTags[]`（`mdi:tag`/`mdi:tag-multiple`，isAbstract 用 info 色）行，`--sm` 变体（padding 0.3rem 0.5rem / font 0.82rem）；空态 `--color-accent-subtle` 块 + 「前往关注」按钮。
8. `divider`
9. 分类列表 `feedsStore.categories`：每行 `.category-item` = 分类图标 + 名称 + `.count`（= `category.feedCount`，12px opacity .5）+ hover 出现的编辑/删除图标。**两级**：仅 `selectedCategory === category.id` 时才渲染 `.feeds-list`（`getFeedsByCategory(category.id)`），子行 = 未读徽章 `badge-sm`（左，tooltip「N 篇未读文章」）+ FeedIcon 16 + 标题（truncate）+ `FeedActionMenu`（⋯：标记为全部已读 / 编辑订阅源→`/settings?feed=..&section=feeds`）。子列表 `margin-left:1rem`。
10. 「未分类」`.uncategorized`：`category_id` 为 null 的源 → `feed.category === ''`（api.ts:137）→ `uncategorizedFeeds` computed，`mdi:folder-off` + 计数；同样二级展开，`selectedCategory==='uncategorized'`。
折叠态（48px）：只渲染分类图标列（`.collapsed-view`）。
数据形状：`RssFeed{id:string, title, category:string(空串=未分类), icon?, color?, unreadCount?, refreshStatus?, articleSummaryEnabled?, firecrawlEnabled?, taggingEnabled?, aiDetectionEnabled?}`（types/feed.ts:36-60）；`Category{id:string,name,slug,icon,color,description,feedCount:number}`（types/category.ts:8-16）。`useFeedsStore` 是 apiStore 的派生 facade（feeds/categories/unreadCountsByFeed/getFeedsByCategory）。
筛选参数：`ArticleFilters`（types/article.ts:84-100）= `page/per_page/feed_id/category_id/concept_id/uncategorized/read/favorite/search/start_date/end_date/watched_tag_ids/watched_tags/sort_by('relevance'|'date')`。`read`（未读）**有参数但 UI 无入口**；排序/视图切换亦无 UI。`buildArticleFilters()`（FeedLayoutShell.vue:137-172）互斥优先级：watched_tags > feed_id > uncategorized > favorite > category_id。
副作用坑：`fetchFeeds()`（FeedLayoutShell.vue:118-126）按分类/未分类**重取并替换 store 的 feeds**（per_page 10000），所以点文件夹后 store 里的 feeds 只剩该分类。

**引用**：front/app/features/shell/components/AppSidebarView.vue:167-330、front/app/components/layout/AppSidebar.css、front/app/stores/api.ts:121-160、front/app/types/feed.ts:36-60、front/app/types/category.ts:8-16、front/app/types/article.ts:84-100、front/app/utils/constants.ts:22-24、front/app/features/shell/components/FeedLayoutShell.vue:137-172

<!-- pinned 2026-12-05T01:40:07Z -->

## 全局顶栏逐个图标语义（含「N 个失败」红胶囊真相）
<!-- goal: none -->

顶栏 `AppHeaderView.vue`（<header class="app-header">，高 61px）从左到右：
1. `mdi:menu` 40×40 ghost 按钮 —— 宽屏=切换侧栏折叠（`toggleSidebar`）；窄屏显示第二个 `.drawer-menu-btn` 同图标 → `openDrawer`（`AppHeaderView.vue:216-240`）。
2. Logo：`/favicon.png` 36×36 + 「Syntopica」18px/700 letter-spacing -0.01em（窄屏 `.logo-container{display:none}`）。
3. 中部无内容（`.header-left` / `.header-right` + space-between）。
4. `mdi:pause` / `mdi:play` —— 暂停/恢复分析（`useSchedulerStatus().analysisPaused` → `setAnalysisPaused`，暂停时图标 amber；配 `useAnalysisPauseFavicon` 改 favicon）。
5. `mdi:heart-pulse`（注意：截图里像「神经/脑」图标）—— AI 模型健康，`aiHealthy` 来自 `useSchedulerStatus`（schedulers 状态 bundle 的宽松判定，默认 true）；绿=ok，琥珀=down；**点击 → `/settings?section=ai-health`**（入口，不是开关）。
6. `mdi:refresh` —— 刷新（`emit('refresh')` → `handleRefresh`：选中 feed 刷该源，否则 `refreshAllFeeds`，随后轮询 refreshStatus 到完成再重载列表 + 全局未读）。
7. `mdi:email-open-multiple` —— 全部标为已读（`emit('markAllRead')` → `handleMarkAllRead`，按当前选中 feed/category/uncategorized 作用域批量，`workspace 全部` 兜底）。
8. **红色胶囊 = `TagQueueProgressChip.vue`（`front/app/features/shell/components/TagQueueProgressChip.vue`）**，不是「失效」：文案是「**N 个失败**」（`status.failed`）+（有在跑时）「· 分析中 completedToday/roundTotal」+ 5px 进度条（`data-testid="tag-queue-progress-chip"`）。可见性唯一判据 `pending+leased>0 || failed>0`；失败态红边框红底 + `mdi:alert-circle-outline`；**点击 → `/settings?section=queues&queue=tag`**。数据源 `useTagQueueProgress()`（`/api/tag-queue` 轮询）。实测截图：宽屏「3 个失败」，随后变「3 个失败 · 分析中 93/96」；窄屏截断成「3 个失败 ·…」。→ 用户说的「3 个失效」就是这个标签队列失败数，与「失效源 / AI 路由 / 调度器」无关。
9. `NotificationBell.vue` —— `mdi:bell-outline`（AI 未就绪时 `mdi:bell-alert` + warning 色）+ 右上角未读通知徽章（>99 显示 99+）；点击开 `NotificationPanel`（后端通知列表 + AI 未就绪横幅），打开即全部已读。
10. `header-divider`（1px×24px）后：`mdi:cog` 设置 → `emit('settings')`=`/settings`。
11. `mdi:compass-outline` —— **新手引导**（`useOnboarding().startTour`），不是「发现订阅源」。
12. `mdi:weather-night` / `mdi:white-balance-sunny` —— 主题切换（`useTheme().toggleTheme`，浅色时显示月亮，暗色时显示太阳）。
窄屏（<768）：logo/宽屏组隐藏，pause/AI/refresh/标已读/设置/引导/主题 全收进 `mdi:dots-horizontal` 溢出菜单（`overflowItems`），只留 汉堡 + 队列 chip + 铃铛。
样式：`.app-header{padding:.625rem 1rem; background:var(--color-bg-elevated); backdrop-filter:blur(12px); border-bottom:1px solid var(--color-border-subtle)}`；`.header-btn/.menu-btn{width/height:2.5rem; color:var(--color-text-secondary); justify-content:center}`；`.header-right{gap:.375rem}`；`.logo-text{font-size:1.125rem;font-weight:700}`（AppHeader.css:1-60）。

**引用**：front/app/features/shell/components/AppHeaderView.vue:170-280、front/app/features/shell/components/TagQueueProgressChip.vue:1-70、front/app/components/ui/NotificationBell.vue:1-70、front/app/components/layout/AppHeader.css

<!-- pinned 2026-12-05T01:40:22Z -->

## 主线程拍板：three 版本 r183 与复用组件 embedded 模式
<!-- goal: G1 -->

2026-12-05 用户拍板两条实现决策（tasks.md 3.2 / 6.1 / 7.1 已同步）：
1. three.js 用产品已有的 `three ^0.183.2`（front/package.json 已有，features/tags/components/detective-wall/ 在用），**不** vendor 原型的 r149（`ui-prototype/coastal-daynight/three.min.js` 是 UMD 全局 THREE、不是 ESM，不能 import()）。移植 `ui-prototype/coastal-daynight-panels/index.html` 的场景代码时按 r183 API 适配：`renderer.outputEncoding` → `renderer.outputColorSpace`、`ColorManagement`、已移除的 `THREE.Geometry`、`BufferGeometry.setColors` 等；相机 = 原型实际的 `PerspectiveCamera`（spec「正交投影」一句作废）。场景代码落 `front/app/features/home/scene/`（渲染层，不计入 5 个 UI 实现单元：HomeMap.vue / HomeStationPanel.vue / HomeFunctionDialog.vue / deriveHomeMap.ts / useHomeMapData.ts）。
2. 「复用现有组件、内部不改」落地方式 = 给整体壳加 `embedded` 模式：`front/app/features/shell/components/FeedLayoutShell.vue`（677 行，含自带 LayoutAppHeader 与全部编排）加 embedded 后不渲染自带顶栏、高度 100%、隐藏叙事工坊/发现/搜索三跳转项、对外暴露打开方法；`front/app/features/tags/components/daily-report/DailyReportDeskShell.vue` 的 `router.push('/tags/…')` 换板/换日/返回矩阵与 `route.query` 读取、`100dvh` 高度在 embedded 下改为 emit 交首页层处理、高度 100%。非 embedded 分支零变化（/tags 等现有页面行为不变）。
入口分批：A=§1 后端 ∥ B=§2 前端数据层 ∥ C1=§3.2/3.3/3.6 three 场景移植 → C2=§3.1/3.4/3.5/3.7 页面壳（依赖 B 的 deriveHomeMap 类型）→ D=§4+§5 ∥ E=§6 ∥ F=§7 → G=§8+§12。

**引用**：openspec/changes/add-home-pipeline-status-page/tasks.md、front/package.json、ui-prototype/coastal-daynight-panels/index.html、front/app/features/shell/components/FeedLayoutShell.vue、front/app/features/tags/components/daily-report/DailyReportDeskShell.vue

<!-- pinned 2026-12-05T03:56:27Z -->

## §6–§8 探路事实：FeedLayoutShell / DailyReportDeskShell / 退役调用点
<!-- goal: G3 -->

2026-12-05 探路（explore 子线程）核实的代码事实，供 §6 三栏阅读层 / §7 日报阅读层 / §8 退役实现直接用：

1. `front/app/features/shell/components/FeedLayoutShell.vue`（677 行）无 props / emits / defineExpose；高度与滚动契约在外部 `front/app/components/FeedLayout.css:1-22`（`.feed-layout` 100dvh+overflow:hidden、`.main-content`、`.content-panel` overflow-y:auto）。模板骨架：544 根 → 546-552 `LayoutAppHeader`（emit toggle-sidebar / open-drawer / refresh / mark-all-read / settings）→ 555-562 `.main-content`（类 `is-narrow` / `is-reading` / `is-content-empty`）→ 564-583 `LayoutAppSidebar` → 585-601 `LayoutArticleListPanel` → 603-627 `.content-panel` → 629-645 两个 dialog → 648-670 窄屏 `AppSidebarDrawer`。唯一生产使用方 = `pages/index.vue`。
2. `fetchFeeds()`（147-156）按分类重取并**整体替换** `apiStore.feeds`（`stores/api.ts:157`，`per_page: 10000`）。`buildArticleFilters()`（157-187）是 else-if 链：watched_tag_ids → feed_id → uncategorized → favorite → category_id → 「收藏」与 feed_id / category 互斥**只是前端限制**；后端 `backend-go/internal/reader/handler/article_handler.go` 里 feed_id / category_id / uncategorized / favorite 是各自独立的 `query.Where`（AND 叠加）→ 决定 21「全部｜收藏 维度与文件夹 / 源选中并存」纯前端可做（把 favorite 从 else-if 链拿出来独立叠加）。
3. `viewMode`（70）只在窄屏生效：`useIsNarrowViewport`（`front/app/composables/useMediaQuery.ts:28` 断点 <768px，`:61` 导出）；互斥靠 CSS 类 `is-reading`（`FeedLayout.css:71-85`）。深链 `/?article=<id>`：`features/shell/composables/useArticleDeepLink.ts:29-37`，`FeedLayoutShell` 118（useRoute）/ 189-203（onMounted 调用）。
4. `AppSidebarView.vue`（316 行）props 11-19（sidebarCollapsed / sidebarWidth 默认 256 / selectedCategory / selectedFeed / globalUnreadCount / watchedTags / selectedWatchedTagId）、emits 29-44。三个跳转项 **172（叙事工坊 /tags）/ 177（发现 /discovery）/ 183（搜索 /search）无 v-if**（`navigateTo` = 113 行 `useNuxtApp().$router.push`）→ 隐藏要新增 `embedded` 条件。「收藏」现为独立导航项 166-170（mdi:star，高亮 `selectedCategory === 'favorites'`）。一级：160 全部文章 → 166 收藏夹 → 三跳转 → 189-225 关注标签 → 229-302 分类（237 行 `v-if="selectedCategory === category.id"` 展开该分类下 feed）→ 273-300 未分类 → 305-315 折叠视图。宽度 156 行（折叠 48），拖拽 56-75（200–500）。
5. `FeedEmptyGuide` 渲染在 `FeedLayoutShell.vue:616-619` 的 **`.content-panel` 内**（`v-if="!hasAnyFeedsOrCategories"`，55-57），不在侧栏。
6. `ArticleListPanelView.vue`（398 行）头部 227-321（标题 / 计数 / 日期 chip / 订阅源状态 popover 240-269 / 日期筛选 popover）**没有刷新按钮**——刷新在 `FeedLayoutShell.handleRefresh` 249-271（由顶栏触发）。行组件 `ArticleCardView.vue`（230 行）**没有 ⋯ 下拉菜单**，只有只读状态 popover（`RowStatusPopover`）+ 收藏星 → tasks「文章行 ⋯ 菜单加重新打标」不成立，不新增。
7. 重新打标**已存在**于正文工具栏：`ArticleContentToolbar.vue:96-102` 挂 `ArticleStatusMenu`；菜单项 `ArticleStatusMenu.vue:188-239`「打标签」（文章已有标签时文案「重新打标签」，`useArticleContentView.ts:148-153`）→ `handleManualTagging` 286-297 → `articlesApi.retagArticle(Number(id))`（`front/app/api/articles.ts:48-50`，`POST /articles/:id/tags`），随后 `watchArticle` 轮询状态。
8. 尺寸：左栏 `front/app/utils/constants.ts:15-17`（256，200–500）；中栏 `components/layout/ArticleListPanel.css:8`（20rem）；阅读列 `components/article/ArticleContent.css:99-103`（840）。
9. `front/app/features/tags/components/daily-report/DailyReportDeskShell.vue`（217 行）props `{ boardId: number; date: string }`、**零 emits**；6 处路由调用：69-74 `router.replace` 去 `?fallback`；85 `router.push('/tags/:boardId?lane=&focus=report')`（Reader `@close` 返回矩阵）；93 `router.replace('/tags/:boardId/:date')`（`@select-date`）；100 同（`@open-today-board`）；107 `router.push('/tags/:boardId?lane=')`（`@open-lane`）；168 `router.replace('/tags/:nextBoardId/:date')`（`@select-board`）。`route.query` 33（lane）/ 38（annotation）/ 48（cluster）/ 56（story）被 computed **持续读取**（非一次性快照）→ embedded 下必须改读 props。高度 `.desk-page` 210-215（100dvh + overflow:hidden），外壳 176 `AppPageShell mode="workspace" :gutter="0" as="div"`。批注 / 聚簇以 props 传给 `DailyReportReader`（180-186）。`SectionDrawer.vue` **已无生产引用（退役）**，与日报阅读台无关。
10. 非法日期反查规则：`front/app/pages/tags/[boardId]/[date].vue:33-48` 用 `getBoardDailyReports(boardId, { days: 90 })` 取 `reports[0].period_date` 再 `router.replace`；`useBoardRadarOverview.ts:102-105` 的 `todayRead` 是**当日总览 attention 前 5**，不是跨板最近一期——勿当「最近一期」用。跨板最近一期 = overview 各板 `reportDate` 最大值（前端已有数据）。
11. 日报壳打开即发：`GET /semantic-boards`、`/semantic-boards/:boardId/daily-reports?days=14`、`/daily-reports/:id`、`/daily-reports/:id/key-events`、`/daily-reports/today`、`/daily-reports/gaps`；懒加载：`thread-relations`、`lane-dynamics`、watch-hits。唯一生产使用方 `pages/tags/[boardId]/[date].vue:54`。
12. `front/app/composables/useOnboarding.ts`（~229 行）：键 20-23（`syntopica_onboarding_complete` / `_tags_complete` / `_settings_complete`），导出 204-228。生产调用方只有两处：`AppHeaderView.vue:5/15/78（更多菜单「新手引导」）/246（顶栏按钮）` 与 `SettingsWorkspace.vue:9/55`（settings tour，**保留**）；`FeedLayoutShell.vue:20/52` 解构 `startTour` 但从不调用（死代码）。`startTagsTour` 等无生产调用方。driver.js 只被 `useOnboarding.ts:1-2` import。
13. `front/app/pages/`：discovery / index（7 行，只挂 FeedLayoutShell）/ search / settings / tags/index / tags/[boardId]/index / tags/[boardId]/research / tags/[boardId]/[date]；无 articles。启动闸 `app.vue:27-49` → `apiStore.initialize()`（`stores/api.ts:272-277`，categories + feeds `per_page: 10000`）。
14. `AppHeaderView` 只经薄壳 `AppHeaderShell`（`v-bind="$attrs"`）被 `FeedLayoutShell.vue:12/546` 使用；emits：toggleSidebar / openDrawer / refresh / markAllRead / settings。

**引用**：front/app/features/shell/components/FeedLayoutShell.vue、front/app/features/shell/components/AppSidebarView.vue、front/app/features/tags/components/daily-report/DailyReportDeskShell.vue、front/app/features/articles/components/ArticleStatusMenu.vue、front/app/composables/useOnboarding.ts、backend-go/internal/reader/handler/article_handler.go

<!-- pinned 2026-12-05T04:13:38Z -->

## 首页顶栏要复用的既有入口：通知面板不可程序化打开 / 暂停·设置 section 映射
<!-- goal: G1 -->

事实（add-home-pipeline-status-page 实现前核对，2026-12-05）：

1) 通知面板没有全局打开 API。`front/app/components/ui/NotificationBell.vue:7` 是组件内 `const open = ref(false)`，`<AppPopover :open="open" @update:open="handleOpenChange">`（:59）包裹 `<NotificationPanel>`（:84）；`useNotifications()` 只提供数据侧 `openPanel()/closePanel()`（拉列表 + 全部标已读 + 浏览会话标记），没有面板可见性状态。`NotificationPanel.vue` 无 props，仅 emit `close` / `confirming`。⇒ 首页顶栏要通知面板只能自己挂一个 `<NotificationBell />`（气泡锚在铃铛按钮上）。未读数是 `useState('notifications:unread-count')`（useNotifications.ts:34），角标目前渲染数字（badgeText :15-19，99+ 封顶，`.notif-badge` 绝对定位）。

2) 暂停/恢复分析：`useSchedulerStatus()` 提供 `analysisPaused`(useState 'scheduler:analysis-paused') 与 `setAnalysisPaused(paused: boolean): Promise<{ok, message}>`（composables/useSchedulerStatus.ts:99-113）；现有按钮在 `features/shell/components/AppHeaderView.vue:190-206`（图标 mdi:pause / mdi:play），**无二次确认**，只 notify.success/error。

3) 设置深链：section ∈ feeds / preferences / margin-notes / ai-providers / capability-routes / datasources-network / runtime-status（SettingsWorkspace.vue:19-26，解析在 :79-83，非法回 'feeds'）。runtime-status 内部 tab ∈ ai-health / queues / schedulers（SettingsSectionRuntimeStatus.vue:20-24，解析 :33-36）。队列子档参数 `route.query.queue === 'tag' ? 'tag' : 'embedding'`（SettingsSectionQueues.vue:9）——只认 tag|embedding，默认 embedding。旧键 ai-health/queues/schedulers 由 legacyRedirects.ts:20-22 重定向到 runtime-status+tab。

4) 暂停分析没有「只看 analysis_paused」以外的停机判据；`ai_healthy` 与 `ai_health_routes` 是 poll 顶层字段（usePollBundle:159-161）。

**引用**：front/app/components/ui/NotificationBell.vue:7、front/app/composables/useNotifications.ts:34、front/app/composables/useSchedulerStatus.ts:99、front/app/features/shell/components/AppHeaderView.vue:190、front/app/features/settings/components/SettingsWorkspace.vue:19、front/app/features/settings/components/SettingsSectionRuntimeStatus.vue:20、front/app/features/settings/components/SettingsSectionQueues.vue:9

<!-- pinned 2026-12-05T04:15:51Z -->

## poll bundle 字段形状：ai_health_routes 用 vendor 不是 provider，server_time 前端未读
<!-- goal: G2 -->

`/api/poll` 前端形状（实现首页面板直接用）：
- `api/poll.ts:20-37`：`data.schedulers[]` / `data.tag_queue` / `data.embedding_queue?` / `data.notifications.unread`；顶层 `analysis_paused`、`analysis_paused_at`、`ai_healthy`、`ai_health_routes[]`、`server_time`。
- `ai_health_routes` 元素 = `SchedulerAIHealthRoute`（types/scheduler.ts:103-109）：`{ route_name, capability, primary_model, vendor, reachable }` — **没有 `provider` 字段**，供应商名在 `vendor`；capability 值是 `topic_tagging` / `embedding` / `feed_discovery` 等七类枚举。
- 队列状态键：`useState('tag-queue-progress:status')` = `{pending, processing, completedToday, failed}`（单位=文章）+ `'tag-queue-progress:last'` 时间戳；`useState('embedding-queue-progress:status')` 同形状（单位=标签）+ `'embedding-queue-progress:ready'` 布尔（段缺失为 false，不得断言已清空）。分发在 usePollBundle.ts:162-181。
- `server_time` 只被 `api/poll.ts:28` 声明为可选字段，**全前端零读取**（grep 只此一行）；后端 poll_handler.go:64 以 RFC3339 写顶层。要显示「数据截至」必须自己从 `usePollApi().getPollBundle()` 取或新增 state——现有 poll 状态里没有它。
- `poll.schedulers` 里日报条目命中方式：`schedulers.find(s => s.name === 'daily_report')`，读 `schedule_time` / `schedule_deadline`（useRadarPipelineStatus.ts:236-240，缺省降级 21:00 / 23:30）。

**引用**：front/app/api/poll.ts:20、front/app/composables/usePollBundle.ts:159、front/app/types/scheduler.ts:103、front/app/composables/useTagQueueProgress.ts:32、front/app/composables/useEmbeddingQueueProgress.ts:22、backend-go/internal/admin/handler/poll_handler.go:64

<!-- pinned 2026-12-05T04:16:04Z -->

## 日报手动生成/补填唯一实现：useRadarPipelineStatus + BoardRadarStatusBlock（门槛与二次确认位置）
<!-- goal: G2 -->

日报手动生成/补填的唯一现成实现（首页「生成日报」「补填」动作只能复用这两个，不得另造写路径）：
- 数据编排：`features/tags/composables/useRadarPipelineStatus.ts` → `generate(boardIds: number[])`（:568-598，内部再挡一层 `!pollReady || !queuesDrained`，POST `/daily-reports/generate` {date: todayKey(), board_ids}），`backfillDate(date)` / `backfillAll()`（:383-391，POST `/daily-reports/backfill-gaps`），门槛 `queuesDrained`（:195-204，tag 队列 active>0 或 embedding 段缺失/active>0 都挡）、`backfillBlocked`，缺口 `gapsByDate/missingDays/totalMissing/reloadGaps`（:296-319）。
- UI 入口：`features/tags/components/console/BoardRadarStatusBlock.vue`，入口按钮 `data-testid="radar-status-generate"`（:554-563，文案「立即生成今日日报 / 重新生成今日日报」，`:disabled="generateDisabled"` 定义在 :117），勾选清单 + 确认按钮 `radar-status-confirm`（:608-620，文案「确认生成 / 确认替换」）；**二次确认只在这一种情况出现**：`todayReady`（今天已出报 = 同日替换）时 `confirm()`（:364-380，标题「重新生成今日日报？」danger:true），首次生成不弹。补填按钮 `radar-gap-backfill-<date>` / `radar-gap-backfill-all`（:658-680），被挡时提示 `radar-gap-queue-blocked`（:685）。
- 该组件挂在 `BoardRadarView.vue:236-241`（右栏底部常驻，不吃路由参数，只吃 `rows`）。
- 缺口响应 `DailyReportGaps`（api/dailyReports.ts:495-509）：`window_start`、`window_end`、`days`、`retention_days`、`gaps[{date, board_id, board_label}]`、`missing_days`、`total_missing`、`last_run?`；封装 `getDailyReportGaps({days})`（:598）。

**引用**：front/app/features/tags/composables/useRadarPipelineStatus.ts:568、front/app/features/tags/components/console/BoardRadarStatusBlock.vue:554、front/app/features/tags/components/console/BoardRadarStatusBlock.vue:369、front/app/api/dailyReports.ts:495

<!-- pinned 2026-12-05T04:16:04Z -->

## 地图页 UI 基建：AppPageShell/断点/层级表/守卫基线/AppDialog 契约
<!-- goal: G1 -->

首页地图页要用的 UI 基建事实：
- 页面壳 `AppPageShell.vue:5-27` props：`mode?: 'reader'|'contained'|'workspace'|'split'`(默认 contained)、`gutter?: number`(24)、`as?: string`('main')、`asideMin`/`asideSide`；slot 只有 default + aside（aside 仅 split 时渲染）。宽度表 `layout-contract.ts:81-86`：reader 760 / contained 1120 / workspace null / split null。**没有 overflow 相关 prop**。满幅不滚动先例：`DailyReportDeskShell.vue:176` `<AppPageShell mode="workspace" :gutter="0" as="div">` + `.desk-page{height:100dvh;min-height:0;overflow:hidden}`(:210-216)；`pages/tags/[boardId]/index.vue:26`；`BoardRadarView.vue:103` + `.radar{height:100dvh;overflow:hidden}`(:269-279)。
- 断点：`useMediaQuery.ts:29 NARROW_VIEWPORT_QUERY='(max-width: 767.98px)'`，`useMediaQuery(query): Ref<boolean>`(:36)、`useIsNarrowViewport()`(:61)。CSS 侧 33 处 `767.98px`，3 处遗留 `768px`（SettingsSectionFeeds.vue:355、components/article/ArticleContent.css:601、pages/discovery.vue:91）。
- 层级：唯一档位表 `layout-contract.ts` Z_INDEX（dialog=1000 :32、popover=950、header=900、inplaceFullscreen=100、toast=9999）；`AppSidebarDrawer` 取 dialog+nestedOverlayZ(=1000/1100)；**`AppDrawer` 仍写死 60/61**（AppDrawer.vue:143/149/158，属 layout.md:253 存量例外）。守卫 `primitives-contract.test.ts:33` BASELINE（rawButton 429 全仓 / keyframes 54 / transitionAll 0 / rawSelect 21 / nativeDate 1）、`:58` PILOT_FILES、`:131` PILOT_Z_INDEX_BASELINE、`:148` LITERAL_Z_RULES；新增文件登记法 = 加进 PILOT_FILES（不在基线表里 → 严格零字面量层级 + 禁裸 button/select/date + 禁字面量时长）。theming.md:97 是「新增控件三步」原文。
- `AppDialog.vue:5-24` props：`modelValue`、`title?`、`size?`('sm'420/'md'560/'lg'760/'xl'1040)、`width?`(deprecated)、`closeOnOverlay=true`、`closeOnEscape=true`、`showClose=true`、`zIndex`(默认 Z_INDEX.dialog)、`semanticDialog=false`、`dialogLabel=''`；emit 只有 `update:modelValue`；slots default/header/footer。遮罩 `.app-dialog-overlay` fixed inset 0 + `background: var(--color-bg-overlay)`（半透明：main.css:168 rgba(26,26,26,.4) / :281 rgba(8,12,18,.75)）+ `backdrop-filter: blur(4px)`；Esc 走 document keydown；**无 focus trap、无焦点回归**（只有 semanticDialog 打开时把焦点放到面板）。

**引用**：front/app/components/ui/layout-contract.ts:32、front/app/components/ui/primitives-contract.test.ts:33、front/app/components/ui/primitives-contract.test.ts:58、front/app/components/ui/AppDrawer.vue:143、front/app/components/ui/AppDialog.vue:5、front/app/components/ui/AppPageShell.vue:5、front/app/composables/useMediaQuery.ts:29

<!-- pinned 2026-12-05T04:16:19Z -->

## ⑥⑨ 弹窗与 ① 阅读层数据层：推荐/目录字段、getArticles+retag、useSearch 形状
<!-- goal: G2 -->

⑥⑨ 弹窗与 ① 阅读层的数据层事实：
- `useDiscoveryApi().getRecommendations(status='pending')`（api/discovery.ts:108）→ `DiscoveryRecommendation[]`（normalizer :78-104）：`id`(string) / `routeId` / `boardId`(string|null) / `boardLabel` / `source`('qa'|'manual_refresh') / `score` / `llmReason` / `status` / `routeNamespace` / `routePath` / `routeName` / `routeExample` / `usableDirectly` / `requiresParameters` / `parameters`(JSON 字符串) / `paramOptions` / `subscribed` / `subscribedUrls` / `createdAt`。**没有 feedUrl、没有 reason（叫 llmReason）、没有 board 对象**；请求只有 `?status=`，无 limit/page。
- `getCatalogStatus()`（:159）→ `CatalogStatus`（types/discovery.ts:60-67）：`total/ok/broken/unknown/gone/embedded`（ok/broken 是死字段）。
- 文章列表：`useArticlesApi().getArticles(filters)`（api/articles.ts:13）返回 `PaginatedData<Article>`，filters 是 **snake_case**（types/article.ts:77-92：`page/per_page/feed_id/category_id/...`）；拿到后必须过 `normalizeArticle`（api/normalizers/article.ts:126）→ `id:string`、`feedId:string`、`title`、`pubDate`（= `pub_date || created_at`，:135）、`excerpt`。`retagArticle(id: number)`（:48-50，POST `/articles/:id/tags`）。
- 「重新打标签」现在只有一处文案：`useArticleContentView.ts:150-153`（tagCount>0 → '重新打标签'，否则 '手动打标签'），触发 `handleManualTagging`（:286-291，`Number(props.article.id)`）；渲染由 `features/articles/components/ArticleStatusMenu.vue:201`（props.manualTaggingLabel，默认 '手动打标签' :68）= 正文顶部工具栏的处理状态菜单。**文章行 ⋯ 菜单没有 retag**（RowStatusPopover.vue 是只读「处理详情」）。
- `useSearch()`（features/search/composables/useSearch.ts:24）零入参、不依赖 useRoute/useRouter（只 import vue + useSearchApi），返回 22 个 ref（query/includeArchived/expandEnabled/sortBy/status/loading/loadingMore/hits/total/page/tookMs/semanticSkipped/semanticTags/expandWords/errorMessage/hasMore）+ submit/retry/loadMore/setIncludeArchived/setExpandEnabled/setSortBy。`features/search/` 下只有这个 composable，**没有可复用的搜索面板组件**；`/search` 页的主组件就是 pages/search.vue 本身（无 props），结果卡用 ArticleCardView + ArticlePreviewModal。

**引用**：front/app/api/discovery.ts:108、front/app/api/discovery.ts:159、front/app/api/articles.ts:13、front/app/api/articles.ts:48、front/app/features/articles/composables/useArticleContentView.ts:150、front/app/features/articles/components/ArticleStatusMenu.vue:201、front/app/features/search/composables/useSearch.ts:24

<!-- pinned 2026-12-05T04:16:19Z -->

## 批次 A 后端已落地：ingest-stats 响应形状 / 迁移 20261205_0001 / 归板率缓存
<!-- goal: G2 -->

批次 A（§1 后端）已实现并主线程验收（2026-12-05，build / vet / test -short / golangci-lint 全绿），前端与文档直接用这些事实：

1. `GET /api/feeds/ingest-stats?hours=24`（`backend-go/internal/reader/handler/feed_ingest_stats_handler.go`，路由 `reader/routes.go:38`，排在 `/:feed_id` 之前）：响应 `{ success: true, data: { hours: 24, total: <Σcount>, feeds: [{ feed_id: <number>, count: <number> }] } }`。**`feed_id` 是数字（uint，项目惯例，字符串化归前端 API 层）**；**`feeds[]` 不含窗口内 0 篇的源**（只列 ≥1 篇、按 feed_id 升序）——前端拿 `apiStore.feeds` 全量源列表自己对齐，缺的当 0，「来自 M 个源」= `feeds.length`；`hours` 缺省 24、接受 1–168 整数，其余 400（`{success:false,error}`）不静默回落；口径 = `articles.created_at >= now − hours`（下界在 Go 侧算好作参数）、按 feed_id 分组、**不过滤 archived**（article-retention 显式例外，仅此端点）、只读。聚合失败 500。仓储方法 `ReaderRepository.CountArticlesIngestedByFeed(ctx, since)`（`reader/repository/repository.go:231`）。
2. 迁移 `20261205_0001`（`backend-go/internal/platform/database/articles_created_at_index_migration.go`，注册在 `postgres_migrations.go:2495`，紧挨另一 change 未提交的 2496 行——**提交时 `git add -p` 手动拆 hunk 或两 change 一起提**）：`RunOutsideTx: true`；Up = 非 postgres 直接 return → `DROP INDEX IF EXISTS idx_articles_created_at`（清 INVALID 残留）→ `CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_articles_created_at ON articles (created_at)`；已在 PG18 测试容器验证幂等（两个 Up 后恰好一个 VALID 索引）。部署后**首次启动**建索引（CONCURRENTLY 不锁写、articles ≈85k 行秒级），之后无需人工操作；无数据迁移、无写路径。
3. `/api/feeds/board-hit-stats` 进程内缓存（`feed_board_stats_handler.go`）：`boardHitStatsCacheTTL = 10 * time.Minute` 常量、按窗口天数分条目（ParseWindow 白名单保证有界）、`golang.org/x/sync/singleflight` 合并并发 miss、**直算报错不缓存**（下次重试）；口径唯一实现仍是 `sourcestats.FeedBoardHitStats`。取舍：并发 miss 共用首个请求的 context（首请求中断则同批 500 且不缓存，先例 aux cluster 缓存同做法）。无新配置项。
4. 测试：`feed_ingest_stats_handler_test.go`（9 例：归档新入库计入 / pub_date 今天但 3 天前入库不计 / total = Σ / 响应形状 / 非法 hours 400 / 只发 SELECT / `/articles/stats` 仍排除归档 / 与 `/:feed_id` 共存 / 聚合失败 500）；`feed_board_stats_handler_test.go` +6 缓存用例；`articles_created_at_index_migration_test.go`（不依赖 Docker）+ `_pg_test.go`（依赖 Docker，`-short` 跳过）。树莓派 `-race` 不可用（TSan VMA 限制）。
5. 待写文档（§12）：`docs/reference/api/feeds.md` 补 ingest-stats 端点（形状 / 口径 / 400 / feeds[] 不含 0 篇源）与 board-hit-stats 缓存说明；`docs/reference/database/tables/content.md` 补 `idx_articles_created_at`（版本 20261205_0001、RunOutsideTx、CONCURRENTLY）。

**引用**：backend-go/internal/reader/handler/feed_ingest_stats_handler.go、backend-go/internal/platform/database/articles_created_at_index_migration.go、backend-go/internal/reader/handler/feed_board_stats_handler.go、backend-go/internal/reader/routes.go、backend-go/internal/platform/database/postgres_migrations.go

<!-- pinned 2026-12-05T04:42:28Z -->

## 首页数据层契约：HomeMapSnapshot / useHomeMapData / deriveHomeMap 导出清单与语义
<!-- goal: G2 -->

## 前端数据层（§2 批次 B）已落地——§3–§5 直接消费的契约

**落点**：`front/app/api/normalizers/homeMap.ts`（类型 + normalizer + `HomeMapSnapshot`）、`front/app/api/homeMap.ts`（`useHomeMapApi()` 只读门面）、`front/app/api/contentCompletion.ts`、`api/feeds.ts#getIngestStats`、`api/semanticBoards.ts#getBoardsNormalized`（barrel `~/api` 全部再导出）；`front/app/features/home/composables/useHomeMapData.ts`、`deriveHomeMap.ts`（+ 两个永久测试，42 条全绿）。**composable 只从 `~/api` barrel 导入**（import 路径不含 `/api/`，自证 grep 才能过）；`usePollBundle` 一行未改、零额外 poll。

**用法**：`const data = useHomeMapData(); onMounted(() => data.load())`；`data.snapshot`（ComputedRef<HomeMapSnapshot>）、`data.loading`、`data.stale`（reactive，按段布尔）、`data.errors`；懒加载 `data.loadReportGaps()` / `data.loadRecentArticles(feedId)` / `data.loadPendingRecommendations()`（返回 `Promise<T | null>`）。诊断：`deriveHomeMap(data.snapshot.value)` → `{ global, alerts, alertedStations, halted, headlines, latestReportDate, hasReportToday }`；单项函数 `globalStatus` / `stationAlerts` / `alertedStations` / `isPipelineHalted` / `aiConfigDestination` / `capabilityState` / `top3Headlines` / `latestReportDate` / `hasReportToday` / `reportsOnLatest` / `dailyReportTodayState`（'out'|'generating'|'notOut'|null）。常量：`TAG_QUEUE_UNIT='文章'`、`EMBEDDING_QUEUE_UNIT='标签'`、`TAG_PENDING_BACKLOG_THRESHOLD=200`、`SETTINGS_PATH_*`、`settingsPathRuntimeQueue('tag'|'embedding')`、`HOME_STATION_MARK`（①…⑩，只持编号符号，站名/坐标归 §3）、`HOME_AI_CAPABILITY`。

**HomeMapSnapshot 关键语义**（段为 null = 从未成功，不列不填 0；`stale[key]=true` = 本次失败沿用旧值）：
- `pollReconciled`（以 `tag-queue-progress:last > 0` 为证；false 时 `capabilityState` 返回 'unknown'，③④⑨ 不打「不可达」标）、`analysisPaused`、`aiHealthy`、`aiHealthRoutes[]`（camelCase：routeName/capability/primaryModel/vendor/reachable）、`tagQueue`（null 直到对账）、`embeddingQueue`（`embedding-queue-progress:ready` 为 false → null）、`unreadCount`、`dailyReportScheduler`（`{isExecuting,status,scheduleTime,scheduleDeadline}`，取 `schedulers[name='daily_report']`）。
- `dataAsOf: string | null`（ISO）= 最近一次首屏并行拉取成功完成的时刻：本轮 ≥1 端点成功且**没有任何首屏段沿用旧值**才刷新；有 stale → 不刷新；从未成功 → null；懒加载不影响。
- `feeds: { total, errors, autoSummaryEnabled, items[] }`（独立快照，不被 `FeedLayoutShell.fetchFeeds({category})` 收窄：store 变长才同步、变短不动；store 空且 `apiStore.error` 非空 → null 不当空库）、`articles.unarchived`（= `/articles/stats.total`，后端 WHERE archived=false）、`boards[]`（只 active，`tagCount`/`enrichmentEnabled`）、`overview`（RadarOverview，⑦⑧⑩ 共用）、`todayReports`、`contentCompletion`（五态 + blockedReasons）、`catalogStatus`、`ingestStats`（**端点未上线，当前恒 null**：`/feeds/ingest-stats` 被 `/:feed_id` 吃掉返回「Invalid feed ID」，② 该行不列）、`annotationCount`、`boardHitStats: { windowDays: 7, items[] }`（①⑤ 同一请求）、`activeAuxiliaryLabelCount`、`compositeLabelCount`。

**已知缺口（需主线程知悉）**：poll 响应 `embedding_queue.oldest_pending_age_seconds` 存在但 `usePollBundle` 不存 → ④「最老任务年龄」在快照里拿不到；按「不改 usePollBundle」契约未处理。`poll.server_time` 前端零消费，「数据截至」用 `dataAsOf`。`tag.completed`（顶栏 ③ 行）= `tagQueue.completedToday`（poll 只给这个 completed 数）。

**引用**：front/app/api/normalizers/homeMap.ts:HomeMapSnapshot、front/app/api/homeMap.ts:useHomeMapApi、front/app/features/home/composables/useHomeMapData.ts:useHomeMapData、front/app/features/home/composables/deriveHomeMap.ts:deriveHomeMap

<!-- pinned 2026-12-05T04:48:43Z -->

## 批次 B 前端数据层契约：HomeMapSnapshot 段 + deriveHomeMap 导出
<!-- goal: G2 -->

批次 B（§2 前端数据层）已实现并主线程验收（42 条测试本地复跑全绿）。§3–§5 组件批次照这份契约写：

**入口**（`front/app/features/home/composables/useHomeMapData.ts`）：`const data = useHomeMapData()`（内部已调 `usePollBundle().ensureStarted()`，**usePollBundle 一行未改**）→ `onMounted(() => data.load())`（幂等，并发重入共享 in-flight）。暴露：`snapshot: ComputedRef<HomeMapSnapshot>`、`loading`、`stale: Record<key,boolean>`、`errors`、`reportGaps` / `recentArticles` / `recommendations`（懒加载 Ref）、`loadReportGaps()` / `loadRecentArticles(feedId, limit=5)` / `loadPendingRecommendations(limit=3)`。常量：`INGEST_STATS_HOURS=24`、`BOARD_HIT_STATS_WINDOW_DAYS=7`、`RECENT_ARTICLES_LIMIT=5`、`PENDING_RECOMMENDATIONS_LIMIT=3`、`DAILY_REPORT_SCHEDULER='daily_report'`。

**HomeMapSnapshot 段**（`null` = 从未成功拿到 → 不列不填 0；`stale[key]` = 本轮失败沿用了旧值）：`pollReconciled`（= `tag-queue-progress:last > 0`；false 时引擎可达性算 unknown）/ `analysisPaused` / `aiHealthy` / `aiHealthRoutes[{routeName,capability,primaryModel,vendor,reachable}]` / `tagQueue{pending,processing,completedToday,failed}|null`（单位=文章）/ `embeddingQueue` 同形状（单位=标签，`ready=false` 时 null，不断言清空）/ `unreadCount` / `dailyReportScheduler{isExecuting,status,scheduleTime,scheduleDeadline}|null` / `dataAsOf`（**严格口径**：11 个首屏端点本轮全部成功才刷新，任一段失败不写）/ `feeds{total,errors,autoSummaryEnabled,items[]}|null`（store 独立快照，不被阅读层按分类收窄影响）/ `articles{unarchived,unread,favorite}`（`/articles/stats`，后端硬编码 archived=false）/ `boards[]`（`getBoardsNormalized()`，固定 `status=active`，camelCase+string id）/ `overview`（复用 boardRadar 归一）/ `todayReports` / `contentCompletion{aiConfigured,isExecuting,pending,processing,blocked,completed,failed,total,nextRun,lastError,blockedReasons{waitingForFirecrawl,feedDisabled,aiUnconfigured,readyButMissingContent}}` / `catalogStatus{total,ok,broken,unknown,gone,embedded}` / `ingestStats{hours,total,feeds[{feedId,count}]}` / `annotationCount` / `boardHitStats{windowDays,items[{feedId,title,taggingEnabled,articles,inBoard,taggedNoBoard,untaggedPending,untaggedSettled,hitRate,boards[]}]}` / `activeAuxiliaryLabelCount` / `compositeLabelCount` / `stale`。

**`deriveHomeMap.ts` 导出**：`deriveHomeMap(snapshot)` → `{global, alerts, alertedStations, halted, headlines, latestReportDate, hasReportToday}` 单入口；`globalStatus()` → `{kind, message, action}|null`（kind: empty_library / analysis_paused / no_boards / never_reported / no_report_today；action: add_feed / resume_analysis / create_board / generate_report / view_report，按序首个命中）；`stationAlerts()` → `{station, kind, message, action, actionPath, capability?}[]`（kind: topic_tagging_unreachable(3) / embedding_unreachable(4) / tag_failed(3) / tag_backlog(3,>200) / feed_errors(1) / content_failed(2) / dock_idle(2) / feed_discovery_unreachable(9)，输出序=spec 表行序，`actionPath` 已算好）；`alertedStations()`（徽章琥珀底判据）；`isPipelineHalted()` = `analysisPaused || !aiHealthy`（poll 未对账 → false）；`aiConfigDestination(snapshot, capability)`；`capabilityState()` → 'reachable'|'unreachable'|'unknown'；`capabilityRoutes()`；`top3Headlines()` → `{boardId,boardLabel,reportDate,title,attention,tier}[]`（过滤 null attention 与空标题，不二次排序）；`latestReportDate()` / `hasReportToday()`（端点没拿到 = null）/ `reportsOnLatest()` → `{date,boardsWithReport,boardsTotal}` / `dailyReportTodayState()` → 'out'|'generating'|'notOut'|null。常量：`TAG_QUEUE_UNIT='文章'`、`EMBEDDING_QUEUE_UNIT='标签'`、`TAG_PENDING_BACKLOG_THRESHOLD=200`、`HOME_STATION_MARK`（①…⑩）、`HOME_AI_CAPABILITY`、`SETTINGS_PATH_FEEDS/_AI_PROVIDERS/_CAPABILITY_ROUTES/_RUNTIME_SCHEDULERS`、`settingsPathRuntimeQueue('tag'|'embedding')`；`tierLabel` 复用 `features/tags/components/console/boardRadarHelpers.ts`。

**已核实的事实**：`ingestStats` 在后端未重启前可能恒 null（旧二进制把 `/ingest-stats` 当 `/:feed_id` 吃，回 Invalid feed ID）——部署后即好，② 该行在 null 时不列；`/auxiliary-labels` 返回 `{items,total}` 无 pagination 对象（门面两种形状都读）；`getArticles` 返回 raw snake_case → 门面先 `normalizeArticle` 再取 5 列；`app.vue` 启动闸失败只写 `apiStore.error` 不抛错 → store 空且 error 非空按「未知(null)」而非「空库」；`features/tags/public.ts` facade 不存在，为不碰别人未提交文件没新建。

**主线程本轮的两处裁定**：① `dataAsOf` 改**严格口径**（11 个首屏端点全成才刷新，测试名与断言已同步）；② ④「最老任务年龄」**允许纯增量**改 `usePollBundle` 的 embedding 映射（poll 响应已有 `oldest_pending_age_seconds`，1 行 + 可选类型），留给面板批次做；③ tasks 11.3 已从「组件测试全白盒清理」改为「永久·控件与数据契约」（只禁 mock three 逐帧投影的白盒断言）。

**引用**：front/app/features/home/composables/useHomeMapData.ts、front/app/features/home/composables/deriveHomeMap.ts、front/app/api/normalizers/homeMap.ts、front/app/api/homeMap.ts、front/app/api/contentCompletion.ts

<!-- pinned 2026-12-05T04:55:48Z -->

## 首页 three 场景层（C1）接线契约与颜色管线
<!-- goal: none -->

落点 front/app/features/home/scene/（24 文件，全部新增，无静态 three import；运行时唯一入口 useHomeScene.ts 的 await import('three')）。
接线入口：useHomeScene(container: Ref<HTMLElement|null>, enabled: MaybeRefOrGetter<boolean>, options?: { spaceHotkey?: MaybeRefOrGetter<boolean> }): HomeSceneHandle。
HomeSceneHandle = { ready, failed, hour(0–24, 播放中按两位小数镜像，直接写入 = 拖时间轴会暂停), playing(可直接写), setHour(h)(定位+暂停), togglePlay(), getStationScreenPoints(): Record<1..10, {x,y,inFrustum}>(舞台 CSS 像素，含被挡锚点的可见性抬高 lift 0–18 步长 3), onFrame(cb)(每帧投影后回调，cb 自己写 DOM，返回取消函数), onStationPick(cb: (stationId: number)=>void)(射线 × 10 站 AABB，左键 / 位移≤5px / 按住<700ms，返回取消函数), destroy() }。
行为：enabled 变 false → stop 循环 + 画布 visibility:hidden（renderer 保留，再开 resize+start）；container 变 null → 销毁 renderer；import 失败或无 WebGL2 → failed=true + 一条 console.warn，不抛。画布 aria-hidden="true"、position:absolute inset:0 width/height 100%、touch-action:none；DPR = min(devicePixelRatio, 2)。prefers-reduced-motion: reduce 下初始 playing=false（usePreferredReducedMotion），时间轴仍可操作。空格热键：目标可编辑或在 dialog/[role=dialog] 内不响应；options.spaceHotkey=false 可整体关掉（阅读层打开时用）。
站体数据：stations.ts STATION_DEFS 坐标 = HANDOFF §1（①(-38,9.6) ②(-5,7.2) ③(22,-6) ④(46,-6) ⑤(66,-6) ⑥(26,-74) ⑦(105.8,-22.1) ⑧(86,-45.5) ⑨(22,-45.5) ⑩(42,-45.5)），pickRadius 9/8/8/7/9/9/14/8/7/8；锚点 = 拾取半径内最高顶点 +0.4。默认机位 target(36,4,-22) r165 yaw0.22 phi0.32，1440×900 下十站锚点投影与原型截图徽章位置逐像素一致（①94,418 … ⑦1261,418）。⑩ 的包围盒中心从默认视角被 ④ 烟囱 AABB 挡住（与原型一致），所以 DOM 站入口必须是主入口。
颜色管线（r183）：所有表值（hex / tint / 分面系数 0.70–1.10 / 灯晕 CanvasTexture）按 sRGB 解释——Color.setRGB(…, SRGBColorSpace)、vertexColors 由 Color 实例填充、sky/water shader 末尾加 #include <colorspace_fragment>；不要动 ColorManagement（与侦探墙共用 three 实例）。
rnd 是 GeoKit 内一条固定种子序列，建城顺序必须保持：站体①→⑩ → 城市肌理 → 星/云 → 车船；顺序一变城市换脸。
性能基线（Node 白盒）：建城 ~400ms、447 个 Mesh、55.4k 三角形、9460 条墨线段、无 NaN。

**引用**：front/app/features/home/scene/useHomeScene.ts:useHomeScene、front/app/features/home/scene/sceneRuntime.ts:createSceneRuntime、front/app/features/home/scene/buildCity.ts:buildCity、front/app/features/home/scene/stations.ts:STATION_DEFS、front/app/features/home/scene/dayNight.ts:applyHour、front/app/features/home/scene/geometry.ts:GeoKit、front/app/features/home/scene/cameraRig.ts:createOrbit

<!-- pinned 2026-12-05T05:11:07Z -->

## 批次 C1 three 场景已落地：useHomeScene 契约 + r183 适配要点
<!-- goal: G1 -->

批次 C1（§3.2/3.3/3.6 three 场景移植）已实现并主线程验收（27 条纯函数单测本地复跑全绿，`features/home/scene/` 内 typecheck 0 错误）。DOM 层批次（C2/D）直接按下面契约接：

**入口** `front/app/features/home/scene/useHomeScene.ts`：
```ts
useHomeScene(container: Ref<HTMLElement|null>, enabled: MaybeRefOrGetter<boolean>, options?: { spaceHotkey?: MaybeRefOrGetter<boolean> }): HomeSceneHandle
interface HomeSceneHandle {
  ready: Ref<boolean>; failed: Ref<boolean>
  hour: Ref<number>      // 0–24，初始 16.8；直接写入 = 定位并暂停
  playing: Ref<boolean>  // 直接写入 = 播放/暂停
  setHour(h); togglePlay()
  getStationScreenPoints(): Record<StationId, { x, y, inFrustum }>   // 舞台 CSS 像素
  onFrame(cb): () => void        // 每帧投影回调（徽章跟随），返回取消函数
  onStationPick(cb): () => void  // 画布拾取（拖拽 >5px 不算点击）
  destroy(): void
}
```
`options.spaceHotkey` 是第三参（比原契约多一个）：阅读层/弹窗打开时置 false 关掉空格热键；`dialog[open]` / `[role=dialog]` / 可编辑控件内本来就不响应。

**文件分工**（`front/app/features/home/scene/`，共 4101 行）：`stations.ts`(55) 十站 `{id,mark,name,x,z,pickRadius}`（坐标 = HANDOFF §1 逐行；**锚点不写死**，由 `buildCity` 按原型 `captureStation` 算法算：拾取半径内最高顶点 +0.4，带「被前排挡住抬 3–18」逻辑）/ `dayNight.ts`(348) SKY/TINT/WATER 关键帧 + `sampleHour` + `applyHour` / `cameraRig.ts`(140) 半径 26–330、极角 0.14–1.42 / `clock.ts`(41) DAY=96s、初始 16.8、拖即停、`formatClock` 备好 / `geometry.ts`(358) GeoKit 合批 + 分面顶点色 + 墨线 / `flush.ts`(87) 静态批次 + 落地影 + 灯晕 / `palette.ts` `mathx.ts` `types.ts` / `terrain.ts`(145) `height()` 真源 / `stationsHarbor.ts`(199) ①②③④⑤ / `stationTower.ts`(110) ⑥ / `stationHall.ts`(116) ⑦ / `stationsTown.ts`(239) ⑧⑨⑩ / `city.ts`(287) 肌理 + 管廊/索道/接货口三段语汇 / `sky.ts`(180) 天穹日月星海 shader / `movers.ts`(270) `animate.ts`(240) 动态体 / `buildCity.ts`(288) 组装/包围盒/锚点/相机/投影/拾取/释放 / `sceneRuntime.ts`(322) WebGL2 探测 + renderer + 指针滚轮键盘 resize visibility + rAF / `useHomeScene.ts`(198)。

**r183 适配（已落地，勿回退）**：`renderer.outputColorSpace = SRGBColorSpace`；`ColorManagement` 默认开启不能动（与侦探墙共用同一 three 实例）——材质底色 `new Color(hex)`、全局 tint/天/水 `setRGB(r,g,b,SRGBColorSpace)`、**分面顶点色必须由 `new Color().setRGB(f,f,f,'srgb').r` 填充**（直接写 sRGB 浮点会整城发白）、灯晕 `CanvasTexture.colorSpace = SRGBColorSpace`、天穹与海两段 shader 末尾 `#include <colorspace_fragment>`；`mergeBufferGeometries` 未使用（原型的 mergeBoxes 是手写数组拼接）；投影换算用**画布 CSS 尺寸**（`container.clientWidth/Height`），不是 ×DPR 缓冲尺寸；拾取 NDC 用画布 `getBoundingClientRect()`。

**质量数据**：建城 ~400ms、447 Mesh、55,412 三角形（HANDOFF 记 5.7 万）、9,460 墨线段、无 NaN、两次建城顶点签名一致、⑥ 最高 45.6；默认机位下十站锚点投影与原型截图逐像素一致（①94,418 … ⑦1261,418）。树莓派 draw call ≈447（原型自述 420），未做合批优化。

**C2 必须知悉**：① ⑩ 的包围盒中心从默认视角被 ④ 烟囱 AABB 挡住 → 画布拾取可能命中 ④（**与原型行为一致**），所以 **DOM 站入口必须是主入口**（spec 已要求）；② 画布 `aria-hidden="true"`、`position:absolute;inset:0`、`ResizeObserver` 重排；③ reduced-motion 下初始不播；④ `document.hidden` 停钟；⑤ `enabled=false` 只停循环并隐藏画布、renderer 保留（容器变 null 才销毁）。

**未移植（C2/D 接手）**：DOM 层全部——徽章布局避让（原型 `layoutTags`）、hover 小卡 / 完整卡放置、键盘热点按钮、⑥⑨ 弹窗、两个阅读层、新手指引、顶栏时间轴 UI 与时钟文本。

**实机待核**：黄昏 17:30 的中间色可能因 shader 内部插值改在线性空间而和原型有细微差别（三态截图对照）；`-race` 在此树莓派不可用。

**引用**：front/app/features/home/scene/useHomeScene.ts、front/app/features/home/scene/buildCity.ts、front/app/features/home/scene/sceneRuntime.ts、front/app/features/home/scene/geometry.ts、front/app/features/home/scene/sky.ts

<!-- pinned 2026-12-05T05:14:27Z -->

## 批次 C2 骨架已验收：HomeMap 契约 + 实机像素比对结论 + 控制条差异
<!-- goal: G1 -->

批次 C2（§3.1/3.4/3.5/3.7 地图骨架）已实现并**主线程实机验收**（2026-12-05，临时 dev server + agent-browser，未部署线上）。

**新增文件**：`front/app/features/home/components/HomeMap.vue`(181)、`HomeControlBar.vue`(205)、`HomeBadgesLayer.vue`(185)、`HomeMap.test.ts`(245)；新 UI 原语 `front/app/components/ui/AppRangeInput.vue`(36)+test（已登记 `primitives-contract.test.ts` 的 `PILOT_FILES`）；`layout-contract.ts` 新增层级 token：`homeCanvas:1` / `homeBadges:2` / `homeStationPanel:3` / `homeTour:1150`；`NotificationBell.vue` 新增 `badge?: 'count'|'dot'`（默认 `'count'` 保持现状，`dot` 只渲染 8px 纯红点 `--raw-red-500`、无数字）；`pages/index.vue` 由 `<FeedLayoutShell />` 换成 `<HomeMap />`。

**HomeMap 契约（D/E/F 照此接）**：props `overlayActive?: boolean`（弹窗/阅读层打开时停地图空格热键）/ `controlTheme?: 'map'|'editorial'|'dark'`（默认 map；阅读层打开时 E/F 传入让其与阅读层同色）；emits `open-reading({feedId?,articleId?})` / `open-daily-report({boardId?,date?})` / `open-function('search'|'discovery')` / `tour-request`；slots `reading-layer` / `daily-report-layer` / `dialogs` / `tour`（C2 为空占位）。DOM 钩子：`[data-home-control]`（控制条矩形，面板避让用）、`[data-home-target="scene"]`（画布容器）、`[data-home-station="<id>"]`（10 个徽章按钮）。`openStation(id)`：①→open-reading、⑥→open-function(search)、⑨→open-function(discovery)、⑩→open-daily-report，②③④⑤⑦⑧ 仍是 `TODO(批次D)`（只设 activeStation，无面板）。

**实机验收结果（1440×900 / 1920×1080 / 375×667）**：
- three 场景渲染正确，15:00 与已批原型 `proto` 同坐标像素比对 **delta 0–5**（grass/wall/roof 差 ≤1，water 差 ≤5）→ **C1 担心的 r183 颜色管线没问题**，先前肉眼判断的「偏橙」是控制条更高遮住采样点造成的错觉
- 夜晚 21:30 深蓝 + 暖窗 + 灯塔光束，成立；1920 徽章不串叠；375 无 canvas、显示「手机上直接阅读文章 + 打开阅读」占位
- 徽章恰好 10 个；运行时实测琥珀打标 = **1,2,3,4,9**（feed_errors / content_failed / topic_tagging unreachable / embedding unreachable / feed_discovery unreachable），5/10 无打标；琥珀 `#f1d9a6` + 左侧 2px `#9a6a18` 竖线（用 background gradient 实现，`borderLeftWidth=0` 属正常）；无感叹号
- 全局态势条件渲染正确（当前命中第 5 条「今天还没日报；最近一期 2026-12-04」+「看日报」动作）；通知只有红点无数字；B 的 `dataAsOf` 严格口径下卡底尚未出现（因为 `/feeds/ingest-stats` 在未重启的后端上仍被 `/:feed_id` 吃掉 → 首屏有端点失败 → 不写「数据截至」，符合设计）

**已知与已批原型的差异（留给二期/待用户裁）**：控制条壳体是「圆角 16px 纸白卡片（白天 `#f6f1e7` → 黄昏混 `#f2dcbd` → 夜晚 `#192535`）」，原型是「恒定深色半透明胶囊 `rgba(14,18,26,.42)` + blur + 999px 圆角」。我们的做法贴合 `panel-data-binding` 决定 23「控制条平时随地图昼夜变色」，形状/毛玻璃与原型的区别属视觉细节（用户已说细节二期修）。另：控制条顶部偏移 16px、高约 52px（原型 12px/40px，spec 安全区写 84px）。

**环境事实**：dev server 用 `NUXT_PUBLIC_API_BASE=http://localhost:5100/api` 起在 `:3000`，后端 CORS 已放行 `http://localhost:3000`；当前运行的后端是**旧二进制**（`/api/feeds/ingest-stats` 被 `/:feed_id` 吃掉返回 `Invalid feed ID`），重启后才生效（同时会跑 `20261205_0001` 迁移建索引）。验证用 session `c2`，用完须 `agent-browser --session <id> close`。

**引用**：front/app/features/home/components/HomeMap.vue、front/app/features/home/components/HomeControlBar.vue、front/app/features/home/components/HomeBadgesLayer.vue、front/app/components/ui/NotificationBell.vue、front/app/components/ui/layout-contract.ts、front/app/pages/index.vue

<!-- pinned 2026-12-05T05:55:04Z -->
