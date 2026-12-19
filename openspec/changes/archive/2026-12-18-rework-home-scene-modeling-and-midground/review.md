# review · rework-home-scene-modeling-and-midground

## 范围

审了本 change 的代码实现（`scene/{stationTower,terrain,city,routes,animate}.ts` 与 `sceneRework` / `terrain` / `movers` 三个测试文件），对照 delta spec 两条 MODIFIED requirement 的新增段落与 scenario、`design.md` D1–D9 / 关键实现细节 / 风险表、`tasks.md` 1.1–5.1 与 5b.1–5b.5、`ui-design.md` D1–D9 forbidden 列，以及主 spec 里**没被 delta 改到**的两条老契约（「路段承载实体」表、「载体必须有可见的容器」scenario）。受影响测试实跑 3 文件 39 例全绿（`--maxWorkers=2`）。几何与随机序列的结论来自临时目录里的只读探针：`git archive HEAD` 取旧版 scene、工作树取新版，同进程各按真实建站顺序建一座城对比（seed、桶 / 三角计数、落脚高度网格 diff、路口顶层可见面、树的落位与间距、碗壳法线与闭合性、两条车流曲线逐帧高度），跑完已清，不进仓库。只读代码得出的结论单独标「未实测」。

> 格式：状态行只用门禁认的五值词（`scripts/harness/review-trace.sh` 的 `STATUS_RE`），先全填「待处理」。

### R-1 2026-12-18【High】⑤→⑥ 小径删了，支线那对实体还在草地上走——主 spec 的路段表与「载体不得缺失」没跟着改

- **状态**：已修复（本 change 停发 search-branch：`movers.ts` 建好即 `cargo/shadow.visible=false`，池 count / density / syncVisibility 对该段恒 0；路线 / 实体 / 语义行保留给 change C 改空中载体；spec delta 补「不得无载体空走」口径与 scenario AND 句）
- **位置**：`front/app/features/home/scene/city.ts:434-435`（删四段 `path()` + 斑马线 + 中线虚线）；`scene/movers.ts:203-220`（`searchBranchPath()`，`:204` 注释仍写「Centerlines of the 05 → 06 path strips and their zebra crossing in city.ts」）、`:1023`（照常 `route('search-branch', …)`）；`scene/flowSemantics.ts:29`（`search-branch … carrier: 'path'`）；`scene/movers.test.ts:463-464`（落脚高度断言由 `LIFT.path` 改成 `LIFT.grass`）；主 spec `openspec/specs/home-pipeline-map/spec.md:16-25`（路段表「⑤ → ⑥｜只读支线（步行小径）｜标签 + 向量一组」，自称「唯一规格真源」）与 `:47-51`（Scenario「载体必须有可见的容器」）；delta spec 只 MODIFY 了「地面、道具…」与「三尺度底线」两条 requirement
- **问题**：三处说法打架。主 spec 说 ⑤→⑥ 的载体是步行小径、流动体 MUST 在载体之上、载体 MUST NOT 缺失；本 change 的 delta 与 ui-design D8（用户已 pin）说这条小径整条删、空中通道归 change C；实现把路删了，但车流照发、语义表还标 `carrier: 'path'`——于是一个 tag 和一个 embedding 在没有任何路面的草地 / 地坪上走完全程，正是主 spec 点名禁止的「实体裸奔」。`movers.test.ts` 把断言改成草地层，等于用测试把违约状态锁死。design「不做」只写了不预留空中通道，没写这段流动体在本 change 里怎么办。
- **证据**：探针沿 `searchBranchPath` 采 401 点：HEAD 309 点在 walkway、0 点在无登记面；WORK 0 点在 walkway、301 点在草地 / 地坪、100 点在横穿马路。删路本身是干净的：`walkway|env` 桶只剩阅览室 → 咨询处 16 个三角；旧斑马线带（x 55.4…57.4、z −38.7…−32.3）里只剩 R5 自己中线的 2 个贴片；旧小径中线虚线 0 贴片；旧小径带上没有悬空物件（只有 R8 南侧那排既有路灯 `(57,−52.6)` 与三棵本次重落位的树）。
- **建议**：本 change 内把 ⑤→⑥ 停掉，别留一段裸奔：`movers.ts` 不再 route `search-branch`（或按既有阶段裁剪机制常隐藏），`flowSemantics.ts:29` 的 `carrier` 改注释「待 `rework-home-transport-and-board-bays` 换空中载体」；delta spec 补一条 MODIFIED「十站城市地图与拓扑」：路段表 ⑤→⑥ 载体改「暂无（归 change C）」，「载体必须有可见的容器」scenario 加 AND「⑤→⑥ 在空中载体落地前不发车」。`movers.test.ts:463-464` 随处置回改或删掉；`movers.ts:204` 的过期注释一并改。不建议为守老 spec 把小径留着——与 D8 的用户决策冲突。

### R-2 2026-12-18【High】中景「中带北延路」压在一棵既有行道树上：树基陷进新路面 0.33

- **状态**：已修复（坐标核实为 F 排 x=−3 / z=−40.8 那棵；中带北延路 x −5…−2 西挪到 −9…−6 让开 x=−12 与 x=−3；单测新增「每条中景路外接矩形 +1.0 余量不含手摆树」）
- **位置**：`front/app/features/home/scene/city.ts:501`（`{ x0: -5, x1: -2, z0: -122, z1: -39, strip: 1 } // 中带北延路`）；`:366-369`（z=−40.8 那排行道树，x=−3 那棵）；`:563-564`（`midground()` 一上来就 `road()`，不过 `handSpots`）；`sceneRework.test.ts:152-186`（中景用例只查新树 / 新盒子 / 新 surface 四个角，没查「新路 vs 手摆树」）
- **问题**：`midground()` 里只有树簇过 `okTree`（含既有树间距），三条外延道路、五段围栏、三处村落是写死坐标直接铺的，没有任何「不压既有物件」的判定，单测也没覆盖这一类。结果「中带北延路」的沥青矩形（x −5…−2、z −122…−39）正好套住 R5 北侧那排行道树里 x=−3 的一棵：树先按草地 6.02 种下，路后铺到 6.345，树干底部 0.33 埋在沥青里、树冠从路中间长出来。这棵树在默认机位视野梯形内（z=−40.8 那一行可见 x 约 −113…126），拉近即见。
- **证据**：探针：该路带（含路肩 0.62）内既有物件三角 64 个 = `trunk|env`×32 + `leaf2|env`×32，质心 `(−3,−40.7)`；`liftAt(−3,−40.8)` 铺路前 0、铺路后 0.345；另两条中景路带内 0 个。围栏与房屋没压到手摆树（162 棵逐一比对为 0）；中景 63 棵树的树干 0.9 内没有既有贴地物件。
- **对照**：delta spec「地面、道具与方向指标的正确渲染」：树 SHALL 落在其所在面的表面上，MUST NOT 陷入地面或悬空；design「中景加密」与 tasks 3.1：落点不压既有路 / 地坪 / 站体 / ⑥ 台地 / 岸线 / 既有树。
- **建议**：二选一——把这条路挪开那棵树（例如 x 改到 −8…−5；注意 x=−12 与 −3 两棵的冠半径约 1.1，路肩带别贴太近），或把 x=−3 那棵并进 `STREET_RELOC` 挪到路外（只改坐标，rnd 拍数不变）。无论哪种，给 `midground()` 补一道与 `okTree` 同款的守卫：铺路 / 围栏 / 房屋前对 `handSpots` 做矩形 + 余量判定（命中就挪或跳过），并把「手摆树 ∩ 新路登记面 = ∅」写进中景用例——现有用例的缺口正是没抓到本条的原因。

### R-3 2026-12-18【Medium】树总数 163 → 162：5b.5 写「挪到站房北侧」，实现是直接不种；tasks 2.3②「树总数仍 163」被测试改成了 162

- **状态**：已修复（x=87 那棵改挪到 (91.5,−30.0)，不跳；树数回 163，单测与 `buildCityBase` 注释同步）
- **位置**：`front/app/features/home/scene/city.ts:372`（`if (x >= 84 && x <= 95) { k.rnd(); k.rnd(); k.rnd(); continue }`——这排 x 取 −120+9k，落进区间的只有 87，那棵树没了）、`:247`（注释「返回 162 棵手摆树」）；`sceneRework.test.ts:90`、`:93`（标题与断言都写 162）；`tasks.md:12`（2.3②「树总数仍 163」）、`tasks.md:35`（5b.5「挡在站房入口的那棵挪到站房北侧；只改坐标不改调用次数」）
- **问题**：契约要「挪」，实现是「删」。共享随机序列确实没动（三拍空转顶上 plant + tree 的三拍，seed 末值与 HEAD 一致），但全城少了一棵树；spec 植被段写的是「棵数 MUST NOT 减少」，tasks 2.3② 写明 163。单测把数字改成 162 让它变绿，属于测试迁就实现。
- **证据**：探针数 `trunk` 圆柱：HEAD 建城肌理 163 棵，WORK 162 棵（另加中景 63 棵）。
- **建议**：按 5b.5 补显式坐标（走 `STREET_RELOC` 同款分支 `plant(reloc.x, reloc.z, 0.8 + k.rnd()*0.3)`，拍数不变），测试与 `buildCityBase` 注释回到 163。若用户认可少一棵，就改 tasks 2.3② / 5b.5 的口径并在 spec 植被段留一句例外，别让制品和代码各说各话。

### R-4 2026-12-18【Medium】D6「预算实测记入 review」没做：实机取证 A-15 未覆盖，tasks 3.2 的「+约 4.3k 三角」比实测少三倍，「draw call 不变」也不准确

- **状态**：已修复（`sceneRework.test.ts` 新增预算护栏用例：`buildCity` 后静态遍历可见 Mesh/LineSegments/InstancedMesh → **460 draw calls / 77,512 tris**；口径为静态计数非 `renderer.info` 实机；tasks 3.2 与目标对账按此数记）
- **位置**：`tasks.md:17`（3.2 已勾，写「5b 修复后 +约 4.3k 三角 → 约 78k；精确 `renderer.info` 口径见 review」）；`ui-verification/report.md:70-72`（A-15【未覆盖】「未在页面注入探针读取 WebGL 计数」，只引用实现侧静态计数 480 / 73,620）；`design.md:29`（D6「实测记入 review…改动前后各记一次」）；`ui-design.md:60`（D5「同 role 合批，只涨三角不涨 draw call」）
- **问题**：两件写了没兑现。① 改动前后各一次的 `renderer.info` 谁都没跑，review 里也没有（本条只能给静态计数）。② 估算漏项：4.3k 只算了 63 棵树，漏了围栏柱 + 横杆（约 5.5k）、三条路（约 1.6k）、房屋门窗烟囱配件（约 1.1k）、抛物面碗（1.3k）。③「只涨三角不涨 draw call」对围栏不成立：中景围栏用 `k.box('curb', …)`，开的是一个**新的对象桶** `curb|env`（`flush.ts:69-84` 每个非空桶一个 Mesh；地面的 `curb` 桶是另一个 Mesh），不是并进既有路缘批。R8 收口的 `slab('curb', …)` 走 `groundBucket`，才是并进既有地面桶。
- **证据**（探针，HEAD → WORK，同一套建站顺序）：对象桶 158 → 159（新增 `base|6`、`curb|env`；消失 `shoulder|6`），地面桶 18 → 17（`chevron|env` 消失），墨线桶 94 → 93；桶内三角 56,740 → 68,100（+11,360：`curb|env` +5,392、`trunk|env` +2,004、`leaf*` +1,984、`road|env` +640、`iron|env` +480、`cap|env` +412、`base|6` +96、屋面 +200、`brick*` +156、`mark|env` +64）；场景动件三角 2,012 → 3,296（+1,284 = 碗 1,248 + 馈源撑杆 36），场景根节点 +1（`dish2` 组，内含 4 个 Mesh）。合计约 +12.6k 三角，draw call 净约 +3（+4 dish2、+1 `curb|env`、+1 `base|6`；−1 `chevron|env`、−1 `shoulder|6`、−1 墨线桶）。按红线 #14 的 6.1 万基线约 7.4 万，按 3.2 自己的 73,620 基线约 8.6 万，离 12 万都还远——预算本身没问题，问题是账没记、数不对。
- **建议**：归档前在静态托管页（或 Windows 实机）读一次 `renderer.info.render.calls` / `.triangles`，改动前后各一份，写进 `verify.md` 或本条处置记录；tasks 3.2 的 +4.3k 改成实测值；D5 那句改成「新增几何全部落在既有 role 的桶里，draw call 只随 `curb|env` 对象桶与 dish2 动件各涨一点」。

### R-5 2026-12-18【Low】测试准入：两条同义反复、一条脆断言、一对互相保活的死代码

- **状态**：已修复（删 2 条重抄常量 `toEqual` → 改为「虚线段采样点落在 `TRUNK_POLYLINE` 折线上」关系断言；`toBe(63)` → 「≥7 簇都有树且每棵过 `okTree`」；删 `dish2` material 断言；`chevrons()` 与其唯一旧单测一起删；`LIFT.chevron` 加注释不改名）
- **位置**：`front/app/features/home/scene/sceneRework.test.ts:191-197`（`TRUNK_POLYLINE` / `TRUNK_DASH_SEGMENTS` 用 `toEqual` 原样重抄常量，标题却叫「同步」）、`:160`（`expect(trees.length).toBe(63)`）、`:75`（`dish2` 子 Mesh 的 `material === kit.matOf('plaster')`）；`scene/terrain.ts:449`（`chevrons()` 产品代码已零引用，注释「保留供既有单测 / 复用」）+ `scene/terrain.test.ts:38-40`（唯一引用者）；`scene/movers.test.ts:463-464`、`sceneRework.test.ts:93`（见 R-1 / R-3）
- **问题**：`docs/reference/standard/shared/test-design.md` 的准入是「永久业务测试只留 API 主线与真实 Bug 回归，白盒用完即清，不保留断言已废止行为的用例」。这份新测试整体是源码守卫，而 tasks 1.2 / 1.4 / 2.3 / 3.1 又明确要求这些守卫——制品与标准打架，得主线程裁；但有三条不管怎么裁都不该留：重抄常量的 `toEqual` 什么关系都没验（标题说的「同步」应当是「每条虚线段与折线某段共线且落在段内」）；`toBe(63)` 是设计里没有的精确数，动一下 `okTree` 或簇参数就红；`chevrons()` 与它的旧用例彼此保活。另外 `LIFT.chevron` 现在是给虚线用的（`city.ts:311-312`），名字对不上。
- **建议**：删两条 `toEqual`（或换成关系断言）；`toBe(63)` 改成「每簇至少 1 棵、全部过 `okTree`」；`dish2` 那条只留「是独立 Group 且随 anim 转」；`chevrons()` 与 `terrain.test.ts:38-40` 一起删（或写明哪个 change 会复用）；`LIFT.chevron` 改名 `laneMark` 或加注释。

### R-6 2026-12-18【Low】跨模块口径：flow 文档还写「路面箭头」；`reflux` 段语义与新路线一致，不用动

- **状态**：已修复（`docs/reference/flow/home-pipeline.md` 代码入口节「车流与路面箭头共用折线」改为「车流与路面虚线标线共用折线」——见 tasks 7.1）
- **位置**：`docs/reference/flow/home-pipeline.md:118`（「`scene/routes.ts` 是车流与路面箭头共用折线的唯一真源」）；`front/app/features/home/scene/routes.ts:9`（注释「纵街止于岸坡底；不在岸边的两段路之间铺标线」是箭头版抄来的，与现实现无关）；`scene/flowSemantics.ts:28`（`reflux: from 9 → to 1, carrier 'road'`）、`:29`（`search-branch`，见 R-1）；`tasks.md:49`（7.1 未勾）
- **问题**：`reflux` 段 `carrier: 'road'` 与新路线（R5 → 南北段 → 港前路，全是 `road`）对得上，`flowSemantics` 是「唯一一份语义表」，不用改。要改的是文档和注释：箭头改虚线后 flow 文档那句成了假话，routes.ts 的注释还在说「纵街」「岸边」。全仓 `chevrons` / `TRUNK_ARROW` 在产品代码与文档里已零引用（只剩 R-5 那一对）。
- **建议**：7.1 落笔时把 `home-pipeline.md:118` 改成「车流与路面标线（虚线）共用折线的唯一真源」；routes.ts:9 注释改成「回流道三段直线铺虚线；折线两端的进出匝道段不铺」；R-1 处置时同步 `search-branch`。

### R-7 2026-12-18【Low】中景东延路南端没接上 R8：留 0.38 草缝，新路端墙朝镜头外露

- **状态**：已修复（北延路 z1 −58 → −56 伸进 R8；北带横路西端 −160 → −153 对田埂列边、东端 −5 → −9 接中带北延路西缘；单测补接驳断言）
- **位置**：`front/app/features/home/scene/city.ts:500`（`{ x0: 109, x1: 112, z0: -122, z1: -58 } // 北延路，南端接 R8 北缘`）；R8 = `road(k,'road',30,112,-57,-53)`，路肩北缘 −57.62
- **问题**：注释说「接 R8 北缘」，实际新路沥青止于 z=−58，离 R8 路肩外缘还有 0.38 的草缝；新路南端的 `slab()` 默认带端墙（−0.05 → 0.34），这面墙朝 +z，正对默认机位。西边那条「中带北延路」止于 R5 沥青边缘（z=−39，路肩带同层同色重叠不闪），两条路接法不一致。
- **证据**：探针取「开口处最上层可见面」：x 109…112、z ∈ (−58,−57) 为 grass×24、shoulder×18、curb×18；新路 `road|env` 三角最南到 −58，R8 `shoulder|env` 从 −57.62 起。
- **对照**：delta spec「路面连续性」：纵向道路与横向道路相交时，端头 MUST 止于对方路面边缘形成干净接驳。
- **建议**：`z1` 改 −57（与西边那条一致），顺手把注释改准。

### R-8 2026-12-18【Low】重落位树 (100.5,−29.8) 擦着 ⑦→⑧ 索道中塔的塔腿；20 棵手摆新坐标没有对既有杆件做禁区校验

- **状态**：已修复（`STREET_RELOC[87]` 改 (101.5,−28.0)：草地、过 1.0 余量、离塔腿 (100,−31) 约 3.35、出索道落地影北缘 −28.6）
- **位置**：`front/app/features/home/scene/city.ts:49`（`[87, [100.5, -29.8]]`）；`sceneRework.test.ts:96-104`（重落位只断言硬面余量、⑥ 台地、树间距）
- **问题**：这棵树不在任何站体包围盒里（⑦ 全站几何 z ≥ −26），但按 `leaf3|env` 三角外缘反推冠半径 1.2，冠北缘到 z≈−31.0，塔腿在 z −31.1…−30.9（`iron|env`，x 98.4…100.1，高到 11.8），冠与腿相交约 0.03…0.1（推算），且落在索道落地影 `(99.25,−34.85,11.5×12.5)` 里。其余 19 棵离站体落地影、路灯（最近 2.67）、别的树（最近 2.69）都够远。单测的禁区清单里没有「既有杆件 / 塔腿 / 货箱」这一类，所以抓不到。
- **建议**：把这棵往南挪 0.5…1.0（只改坐标）；要守住这类问题，给 `RELOCATED_TREES` 的用例加一条「与 `iron` / `lampHead` / `cap` 贴地物件的质心距 ≥ 1.2」。观感部分移交 ui-review。

## 移交（ui-review）

- R5 西半段现在有两条平行虚线：全城中线 z=−35.5 与回流车道线 z=−36.8（参数同为 0.3 / 5 / 2.6），x=17.4 以东只剩中线——车道线半路起头，读起来像没画完。
- 回流车在 (−62,−36.8) 转角横向摆到 x≈−63.3（Catmull-Rom 切线随前一腿变长而变大：HEAD 旧转角只摆 0.44），车身半宽 0.65，左轮贴 / 压西路缘；高度本身平滑（逐帧 `surfaceY`，最大相邻台阶 0.12，出现在 R5 北缘三层断面上）。
- 回流车起点改到 ⑨ 回流口盒子 (17.4,−41.7) 的中心，发车头几帧车体与 1.2×1.3×1.5 的 `base` 盒互相穿插。
- ⑥ 台地围栏是 20 根孤立柱（净距 2.45），和 5b.2 给中景围栏加了横杆之后的「栅栏」不是一种语言。
- 抛物面的「仰角 35°」实现成碗轴离竖直 35°（波束仰角 55°），与 ui-design「开口朝上、仰角≈35°」字面有歧义，请对原型判。
- (100.5,−29.8) 树冠擦塔腿的观感（代码侧见 R-8）。

## 核过无问题（逐条回应 brief）

1. **`k.rnd()` 共享序列**：按真实建站顺序（① → ⑩，`k.buildStation`）建完 seed = 4160080909（与 `sceneRework.test.ts:82` 注释一致），再建肌理，HEAD 与 WORK 的 seed 末值都是 **3345488643**；WORK 再跑 `midground()` 后仍是 3345488643。逐段核过 5 处改树的循环（slab3 六棵 / slab2 五棵各空转 1…2 拍顶上；行道树两排与 V3 十棵走 `plant` 或 3 拍空转），拍数与 HEAD 一致。`tree()` 第 7 个参数 `rng` 是新加的，全仓调用方只有两处（`city.ts:252` 的 `plant` 包装与 `:621` 的中景），签名一致；中景用例的 mock kit 让 `rnd()` / `pick()` 直接抛错，比断 seed 更硬。漏的只有一处：没有对 `buildCityTexture` 整体断 seed（靠 mock 抛错兜着）。
2. **树落位**：20 棵新坐标全部 `liftAt = 0`（软地），余量 1.0 过 `isHardSurface`（单测），不在任何站体落地影内（(100.5,−29.8) 那条是索道的扁平影，见 R-8），离路灯 ≥ 2.67、离别的树 ≥ 2.69，脚底与最终 `surfaceY` 逐棵相等；`SLABS` 与三处 `ground()` 同源（`city.ts:281-283` 直接取 `SLABS[i]`）；`covers()` 的余量是「每个登记矩形外扩 margin」，登记表里路肩矩形套着路缘与沥青，所以树心离**路肩外缘** ≥ 1.0，对路缘带只会更严，语义没问题（中景大树冠最多探出 0.16 到沥青边，可忽略）。
3. **回流道**：`SurfaceIndex` 跟着 GeoKit 走、每次建城重置；落脚高度网格 diff（x −240…320、z −122…14，步长 0.5）里旧东西段与北侧连接段全部 `0.34 / 0.10 → 0`，无残留，变化只落在预期区域（新南北段、三条中景路、R8 收口 10 个格点、删掉的小径 584 个格点）。R8 收口周围 x 27.5…31.5、z −60…−51.5 没有任何物件。`TRUNK_POLYLINE` 起点 (17.4,−41.7) = `stationsTown.ts:127` 回流口盒子中心。`path3` 的高度逐帧取 `surfaceY`（`animate.ts:71-73`），不是曲线插值：800 采样里最大相邻台阶 0.16，只有 R5 北缘三层断面各 0.08…0.12；不在路面的 16 个采样全在起点 slab3 地坪上（未登记，y 差 0.01）。**路口没有横穿路缘**：开口 x −64…−60、z ∈ (−32,−31.38) 取最上层可见面全是 `road`（R5 的南路肩 / 路缘带被新南北段沥青盖住），港前段同理——design 那句「从 R5 路面边缘起即可盖住」实测成立。
4. **⑥ 塔台**：基座 24 段、挡墙 16 段不会露缝——两者都是闭合实体互相穿插，挡墙在基座顶面（6.47）处半径 11.25 < 12.4，基座底 6.02 = 草顶，没有共面。碗壳：13 + 13 + 1 个点闭合，1248 个三角里内壁 552 个全朝上、外壁 312 个全朝下、碗口斜边 336 个，轴线处 48 个零面积三角是 Lathe 极点的固有产物；接缝顶点 −0 归一后边界边为 0（壳闭合）；材质 `FrontSide`。`dispose`：`k.dyn()` 经 `shaded()` 重建几何并 `ownGeometry()` 登记（`geometry.ts:854-866`、`:825-840`），`city.dispose()` 的 `k.dispose()` + `scene.clear()` 连 `dish2` 组一起清，不漏。`dish2` 由 `animate.ts:234` 驱动，单测验过转角。
5. **删小径连带**：斑马线、三段中线虚线随路删干净（见 R-1 证据），没有悬空路缘（`path()` 的边条是 `ground()` 贴片无侧壁，`slab('walkway')` 整块移除）。轨迹在草地上跑的判断见 R-1。
6. **预算**：见 R-4。
7. **测试准入**：见 R-5；「162」不是脆断言而是错断言（见 R-3）。
8. **跨模块一致性**：见 R-6。
