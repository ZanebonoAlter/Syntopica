> 实施顺序：先做 1.1 实例化，再拆桶；第 1 节定好共享几何和材质通道后接第 2、5 节。第 4 节是段二：`2026-12-07-rework-home-flow-status` 已归档，先对照其输出，再接线。第 8–11 节用于收口。所有探针和验收机位只供验证，不进产品 UI；有契约歧义先由主线程确认，不以任务清单改契约。

## 0. 动工前已对齐的口径（主线程 2026-12-06 裁定） → G1 G2 G3

> 权威源 = `design.md`「实现口径裁定（2026-12-06 主线程）」。下面是要点；**任务正文里的「先确认 / 先对齐 / 交主线程对齐」均已裁定，实现时直接按本节执行，不必再回主线程**。若发现与 delta / `design.md` 冲突，停下报主线程，不自行改契约。

- **§0.1 每帧零写边界（实例矩阵单列）**：① **材质 uniform 与顶点色 / 位置缓冲写**——状态未翻转时本 change **新增**的写 MUST 为 **0 次**（停机只在状态翻转时写；脉搏只改周期参数；海面渐变 MUST 走 shader uniform）。② **实例矩阵缓冲写（`instanceMatrix`）单列记账、不要求零**——把既有独立 Mesh 动件迁移到 `InstancedMesh` 属结构性重组（用一次缓冲上传换掉 N 个 draw call），判据是：每帧更新的实例数 MUST NOT 超过原独立 mesh 的更新数、上传次数与字节数 MUST 记入 review、draw call MUST 净下降、**停机与脉搏 MUST NOT 新增实例矩阵写**。③ 既有 `applyHour` 每帧 tint 写属既有开销，MUST NOT 因本 change 增加。
- **§0.2 脉搏口径**：`rate` = **速度倍率**（1 = 基准周期，越大越快），机构周期 = 基准周期 ÷ `rate`。delta **一律用两次 `/api/poll` 之间的增量**：② `ingestStats.total`（采样间隔用样本自身时间戳，MUST NOT 用 poll 到达时刻）、③ `tagQueue.completedToday`、④ `embeddingQueue.completedToday`。**不引入 `throughput_per_min`**（守 intent N3）。`completedToday` 每日清零 → 跨零点增量变负时 `rate=null` 保持上次节奏。炉火无独立周期 → ④ 脉搏只改**烟**，炉火 MUST NOT 新增动画类型。
- **§0.3 阶段通断映射**：`STAGE_STATIONS = {1:[1,2], 2:[3,4], 3:[5,7], 4:[8,10]}`。阶段 s `halted` → **只清空 stage > s 的站间路段 mover**；**该阶段自身成员站的 mover 不清空**（② 属阶段①、不是①的下游）；不冻机构、不灭灯；`attention` / `unknown` MUST NOT 解释为清空；⑤⑥⑦⑩ 不新增动件。
- **§0.4 ⑧ 驱动口径**：MUST 由**既有日报派生**驱动（红线 9：最近一期与今天有无出报分别判断）；`isExecuting` 只说明调度器在执行，**不能证明正在成稿或已出报**，MUST NOT 单独用它驱动；`nextRun` 只用于「未到点」；未到点 / 等双队列 / 兜底生成 MUST NOT 画成异常；MUST NOT 把出报失败或当日无料猜成具体状态。
- **§0.5 three 版本与色彩空间**：产品是 **three r183**（原型 r149）。原型结论「雾色给屏幕值、海面渐变终点给线性值」是 r149 下的；r183 的 `ColorManagement` 默认开启、`Color.set()` 签名与 fog / colorspace chunk 顺序 MUST **按 r183 实证复核**，MUST NOT 照抄原型常量或 API。验收以**真实浏览器像素**为准。
- **§0.6 Review 后的补充裁定（2026-12-07）**：权威源 = `design.md`「实现口径裁定」新增四条——① **⑧ 兜底生成无法区分时一律按「等待」降级**（不画异常、不开印、不发车；`nextRun` 只判「未到点」）；② **draw call「净下降」只约束实例化那一步**（同口径 412–416 → 334–339），拆桶上升单独记账、总账只看 ≤ 600；③ **B 光比以已批准原型的观感为准**（原型方向光白天 0.72 / 夜间 0.18、环境光白天 0.38 / 夜间 0.34），当前实现是固定光比 × 昼夜色，**§10 MUST 用真实像素对照原型四态**，夜间不符则改按昼夜分档；④ **远景岛陆亮差采样定义** = `r=330`、正午 15:00、默认 yaw 与 yaw+60°、取城岛陆地地表与建筑（不含对岸远山、不含夜间）、陆海点同距离、雾混合 > 50% 的最外缘不计，判据 ≥ 8 级。

## 1. 预算与几何／风格分层 → G3

- [x] 1.1 先在 `front/app/features/home/scene/{stationHall,stationsTown,animate,buildCity}.ts` 把⑦泳道牌／带货、⑨翻牌、⑩翻报的同形动件按几何与角色实例化；对翻面／换色、透明度、可见性逐一核对，必要时按角色分组，不改原有动作语义 —— 验证：默认机位用 `renderer.info.render` 记录全城基线与实例化后的 draw call / 三角形；⑦⑨⑩在三个相位的位姿、颜色与可见性和改前一致，draw call 实降后才开始拆桶。
- [x] 1.2 在 `front/app/features/home/scene/{geometry,flush,buildCity,palette}.ts` 组织 `role|station` 桶、显式法线和墨线归属；同时保留地表桶与 `captureStation()` 的聚焦包围盒。环境继续合批；③④⑨必须能独立切换站级状态。按批准原型将 B 半光照与 A 验证基线放在风格层（独立色板、方向光／环境光、保留墨线、不开 shadow map） —— 验证：A/B 探针切换前后几何、索引和顶点缓冲不更换，只换材质、色板和光照；点站聚焦与锚点正常。无新增站级灯、加法光晕、全屏半透明层、bloom、贴图或外部模型；色只登记在 `scene/palette.ts`，不跟产品主题。
- [x] 1.3 在 `front/app/features/home/scene/{sceneRuntime,buildCity,dayNight,animate,sky}.ts` 保留 DPR 上限 2 并限制 drawing buffer 宽高；在动工前与主线程对齐「每帧零写」的计数边界（现有 `applyHour` 和动件会写 color、opacity 或换材质；海面 uniform 是明确要求）。不要只数 `applyStation()` 就报全帧为零 —— 验证：按确认口径，连续 live/demo 稳态帧每帧材质／顶点写计数为 0；列出 uniform 与实例矩阵等独立计数；状态翻转单列。默认机位全城 ≤600 draw call、≤120k 三角形；调整窗口／DPR 后实际 drawing buffer ≤3840×2160，CSS 尺寸及拾取不偏移。前后测量与增量入 `review.md`。

## 2. 停机画面通道 → G1

- [x] 2.1 从 `front/app/features/home/components/HomeMap.vue` 的 `readSnapshot` 在 `front/app/features/home/scene/useHomeScene.ts` 消费既有判据：③④只用 `isPipelineHalted()`、⑨只用 `capabilityState(..., 'feed_discovery') === 'unreachable'`；不改 `front/app/features/home/composables/deriveHomeMap.ts`。首拍未对账不判停；读取失败或沿用旧值不合成新翻转，队列缺失不阻止独立且有效的停机信号 —— 验证：通过现有 `/api/poll` fixture 覆盖手动暂停、仅 AI 不健康、⑨已配但不可达／未配置／未对账，以及仅有源报错或终态失败；只有前三种有效停机条件冻对应站，不写业务、不动徽章与前景坞。
- [x] 2.2 在 `front/app/features/home/scene/{geometry,flush,buildCity,dayNight,palette}.ts` 给材质 `kind` 增加一维站级开关：沿用昼夜 tint 后叠站级去饱和，切断该站窗灯和现有光晕，把该站墨线转灰变淡；动态件与光晕生成位置也须登记归属。站级开关只在状态翻转时写，优先在拆桶后量测材质 uniform 方案 —— 验证：白天／夜间 × 在流／停机四态快照；夜间该站窗灯全灭、该站已有光晕关闭，邻站暖窗与环境墨线不动；重复同状态零写，恢复后颜色仍按当前昼夜，没光晕的取样记 N/A。
- [x] 2.3 在 `front/app/features/home/scene/{animate,movers,useHomeScene}.ts` 给③压头及卡片、④烟／炉火、⑨风向标及翻牌等相关机构接站级停表；冻结时保留相位，恢复从停点继续，不补算停机期间的时间。全局暂停、可见性恢复、减动态效果沿用既有语义 —— 验证：同一机位连续取帧对比，三站分别在中途停住、跨多帧不动、恢复首帧不跳相位；减动态效果下状态仍冻住，其他站和既有 hover／点站／对焦不受影响。

## 3. 机构脉搏 → G1

- [x] 3.1 在 `front/app/features/home/composables/useHomeMapData.ts`、`front/app/features/home/{components/HomeMap.vue,scene/useHomeScene.ts}` 区分 poll 对账样本和随拍异步返回的入库样本：②取既有入库 24h 滚动 `total`，以成功返回所属周期计时，不能在 poll 戳刚变时把上一拍的值当新值；③④用各自 `completedToday`，不相加 —— 验证：慢入库请求、合并周期、重复样本、回落、跨日清零、段缺失／`ready=false`、stale、未对账、首拍／过短间隔分别喂临时探针；无有效新样本均为 `rate=null`、保留已用倍率，不误报 0 或已清空；同一有效样本最多算一次，网络仍只有既有请求。
- [x] 3.2 在 `front/app/features/home/scene/{useHomeScene,animate,movers}.ts` 将有效增量除采样间隔后按 D3 接 ②门机原 8s、③压头原 9s、④烟原 7s；炉火现在只有 `ember` 昼夜 tint（`stationsHarbor.ts`／`dayNight.ts`），无独立周期，先确认如何随现有烟相位表达，不新增动画类型。统一速率单位，EMA α=0.5、倍率限 0.4–2.0、变化 <0.05 不落值。应用前确认倍率是转速还是周期长度，按三档可辨速率校准 `K`／基准，不能出现吞吐上升、机构反而放慢 —— 验证：用低／中／高吞吐测同动作实际周期，递进可辨，调速不跳相位；断档保持、零增量只有在数据有效时才算 0；多帧间不读快照、不重算倍率、不新增动画类型或排队逻辑。

## 4. 阶段通断与日报日程（段二） → G1

- [x] 4.1 在 `front/app/features/home/{components/HomeMap.vue,scene/useHomeScene.ts,scene/movers.ts,scene/animate.ts}` 接已归档 flow-status 的 `stageAlerts()` 输出；先对齐阶段①（①②）／④（⑧⑩）到既有下游路段的映射，再给现有 `setDensity` 补相应路段入口（目前只支持港船与两段料环）。只按确认的 `halted` 清空下游，恢复按当前基础密度而不是写固定满载；未知不能解释为清空；保留主规格「车流吞吐映射」中的基础船／料环逻辑，段二覆盖只在最终可见性上生效 —— 验证：逐段断／通、断时基础密度更新、关注／未知的 fixture 逐帧复核，只变目标 mover，不冻机构、不灭灯、不改色；⑤⑥⑦不新增动件、不改原有时钟语义。若阶段①的②映射与 D4 伪代码不一致，先交主线程对齐，不自行扩范围。
- [x] 4.2 **不引入 `throughput_per_min`**（主线程裁定，见 §0.2）：④ 的速率一律用 `embeddingQueue.completedToday` 的两次 poll 增量（3.1 已覆盖），守 intent N3「速率用两次轮询之间的增量算」。本任务只做**复核**：确认 `usePollBundle.ts` 的向量段归一没有把 `completedToday` 裁掉、段缺失时仍是 `null` / `ready=false` 而不是 0；确认日报与 `auto_refresh` 的既有归一不被本 change 重复定义或改解释 —— 验证：`grep -n 'throughput_per_min' front/app/composables/usePollBundle.ts front/app/api/normalizers/homeMap.ts` 零命中（未引入）；向量段缺失 / `ready=false` / stale 组合下 ④ 的 `rate` 为 `null` 且保留已用倍率、不被归一成 0；③ 单位与逻辑不变。
- [x] 4.3 在 `front/app/features/home/scene/{stationsTown,buildCity,useHomeScene,movers,animate}.ts` 复用快照的日报 `nextRun`（已归一为毫秒）／`isExecuting` 及既有日报派生输出，接⑧开印与既有⑧→⑩送报车；先确认「到点仍等队列、成稿中、成功或失败收尾」各自触发行为，不能把到点或 `isExecuting` 直接解释为已出报 —— 验证：回放未到点、等双队列、成稿、成功送报、失败、旧后端缺字段与重复 poll；正常等待不清空下游、不冻站，车不提前出发或随同一状态重复触发；所有**业务**请求仍只读，不增定时器或 UI 控件。

## 5. 道路、建筑、地形与岸线做厚 → G2

- [x] 5.1 在 `front/app/features/home/scene/{terrain,city,animate,movers,routes}.ts` 做道路路基、路缘、路肩三层截面，标线与箭头随路面抬高，动件与路边杆件按落脚位置对地 —— 验证：默认机位能看出路基和路缘，`r≤50` 近景三层可读；路口、斜坡无覆线／悬空，箭头与车流同向；不统一加密 `ground()`。
- [x] 5.2 在 `front/app/features/home/scene/{geometry,terrain,city,stationsHarbor,stationsTown,stationHall,stationTower,flush}.ts` 换双方块树冠、补农舍变体、窗内凹与门厚度、屋脊与贴坡檐口、≥8 边细杆和贴地接触阴影。产品 `GeoKit.gable()` 本来用显式脊顶 `y=h` 三角，不照抄原型曾反向的坡板旋转；清掉 `r4-15` 同机位屋顶后一处细线三角 —— 验证：近景两侧看见正常凸双坡（脊高于两檐、外侧法线朝上）、檐口不浮且端头不越屋面、窗可见边壁／内凹，找不到双方块树和细线三角；③打标线无遮断、⑦屋面不超过 `y≈13`、⑥仍最高。
- [x] 5.3 在 `front/app/features/home/scene/{terrain,city,geometry,flush,palette}.ts` 做地形前缘／侧缘立面、岸壁顶面／立面及陆侧草坡、岸壁开口与沙坡；按原型标定岸壁 `z∈[41.55,42.25]`（产品坐标按对应岸段换算），避开土立面共面并给岸壁 `polygonOffset(-1,-1)`；折面参考 `z∈[0,16]` 渐变、法线向上偏置 0.6（仅 B 受影响）。岸壁脚下原 15 段虚浪线与沙滩改为一致的连续浪线 —— 验证：面扫描无近距重面，B 海／陆侧近景均无条纹、硬阶梯、横向明暗带或悬空压顶；沙滩两侧都可见且不越界，前缘／侧缘厚度可读，山脊无水平硬接缝；陆侧用 10.1 专用机位取证。
- [x] 5.4 在 `front/app/features/home/scene/{sky,dayNight,buildCity}.ts` 复用一张海面大网格和既有 shader 接水色渐变；原型参考 `x/z=±900`、`y=0.15`、`z∈[-52,4]` 渐变区（按产品海岸位置和相机覆盖适配）。用 shader uniform 更新渐变，不重写顶点色；r149 原型雾在编码之后混合，用屏幕值，进入编码前的海面终点给线性值；产品 r183 按实际 fog/colorspace chunk 与 `sky.ts` 自定义 shader 路径逐步核对，不照搬 r149 API —— 验证：中景 `r≈165` 主体带 ≥35%，按「更像近海而不是天空」算水面色域 ≤1/2，同时报告海面几何占比（只参考）；近岸深浅分明，远海融进天空，海面直边与地平线硬跃变不可见。

## 6. 远景雾策略 → G2

- [x] 6.1 在 `front/app/features/home/scene/{sceneRuntime,buildCity,dayNight,sky,palette}.ts` 按 D9 为 `r>250` 调整远景雾（提岛色或减雾密度），过渡不跳色，中景维持海天相融 —— 验证：`r=330` 含旋转 60° 机位，按同图**岛缘**／海面区域亮度采样，**岛缘**高出海面 ≥8 级（中位且 ≥ 半数列；内点只作参考，2026-12-07 用户拍板）；虽可海天融雾，陆／海／天仍可辨。复查云无方块、地形边及侧壁不穿出、徽章 LOD 不淹没主体，以及 `r≈165` 不退化。

## 7. 夜景与黄昏 → G2

- [x] 7.1 在 `front/app/features/home/scene/{palette,dayNight,sky,city}.ts` 给远山独立 `kind:'hill'`，按时刻调整山色、B 光比与环境光下限；保持投影方向／长度随时刻可读 —— 验证：21:30 同机位用同一亮度算式报告城镇带 ＞ 近海 ＞ 天空 ＞ 远山，融雾远海可等于天空但不得比远山暗；远山不是全屏最亮；B 山背面不纯黑、地面不过曝、夜不死黑，6:00／18:00 天顶、地平线与海色可分辨。
- [x] 7.2 在 `front/app/features/home/scene/{palette,dayNight}.ts` 调远山明度曲线；**撞色窗口位置与陡度是实现期取舍**：原型窗口黄昏 17:09–17:15、黎明 07:25–07:33，不宣称消除交叉，记录前后窗口与变暗代价 —— 验证：密采样覆盖 17:30–18:30 全程（含 17:30／18:00／18:08／18:30），同区域山／天最小 `|ΔL|`：近山 `hill` ≥40、最远一排 `hillFar` ≥30（2026-12-07 用户拍板）；同时记录黎明和黄昏交叉窗，不以仅四个端点代替全程。

## 8. Review → G1 G2 G3

- [x] 8.1 派 `code-review` 对照 `specs/home-pipeline-map/spec.md` delta、`design.md` D1–D9 与批准的 `ui-design.md` 审 diff；重点审信号归属／采样对齐／相位，段二分界，美术和色彩空间，静态拆桶与每帧预算，以及零新增业务请求、零 DOM 改动。High／Medium／Low 按处置结果记入本 change 的 `review.md`，含预算基线、增量与复验 —— 验证：`bash scripts/harness/review-trace.sh openspec/changes/rework-home-scene-flow-and-art` 退出码 0，阻断意见已修且有证据；契约分歧交主线程，不改批准原型。

## 9. 测试 → G1 G2 G3

- [x] 9.1 在 `front/app/composables/usePollBundle.test.ts`、`front/app/features/home/composables/useHomeMapData.test.ts`、`front/app/features/home/components/HomeMap.test.ts` 覆盖 poll 到地图的只读主线及真实 Bug 回归：刷新错拍、队列缺失不能清空、暂停／仅 AI 不健康才触发③④停机等；永久只留主线与真实回归 —— 验证：`cd front && pnpm test:unit app/composables/usePollBundle.test.ts app/features/home/composables/useHomeMapData.test.ts app/features/home/components/HomeMap.test.ts --maxWorkers=2` 通过，实际请求数与基线一致。
- [x] 9.2 复跑 `front/app/features/home/scene/` 已有场景回归；几何法线、速率分支、逐帧写计数等新增白盒用临时探针，留证后移除，不把渲染实现细节沉淀为永久测试 —— 验证：`cd front && pnpm test:unit app/features/home/scene/movers.test.ts app/features/home/scene/useHomeScene.test.ts app/features/home/scene/dayNight.test.ts app/features/home/scene/terrain.test.ts app/features/home/scene/cameraRig.test.ts app/features/home/scene/clock.test.ts app/features/home/composables/deriveHomeMap.test.ts app/features/home/components/HomeBadgesLayer.test.ts --maxWorkers=2` 通过，新增白盒探针不在提交 diff。

## 10. UI 验收 → G1 G2 G3

- [x] 10.1 在 `front/app/features/home/scene/{cameraRig,sceneRuntime}.ts` 对照既有平移能力，提供**仅验收可复现**的岸壁陆侧近景机位（记录目标点、r、phi、yaw；如需探针只进临时验证，不进产品），不要复用固定朝③的原型 `lookAt` —— 验证：`r≤50` 陆侧与对应海侧均有原图，能看出压顶贴地、岸壁厚度及沙带，不能只以远处放大裁切代替；机位参数入 `ui-verification/report.md`。
- [x] 10.2 由主线程批准并准备静态托管 `:5100` 后，用 agent-browser 验收 `front/app/features/home/components/HomeMap.vue`：1440×900／1920×1080 × 明暗主题、另留一张 3840×2160；对照 `ui-prototype/states/` 和 `interaction-table.md`，按批准契约覆盖 A/B 10 张对照（A 仅作验收基线）、阻断必拍 ≤24 张、多机位 `r≤50/≈165/330`、旋转 ±90° 与仰角 0.14／0.32／1.42。专项用只读 fixture 跑夜间停机四态、恢复与减动、三档脉搏及降级、弱表达与日报；检查暂停为静帧、hover／点站／聚焦和时钟三模式照旧 —— 验证：`openspec/changes/rework-home-scene-flow-and-art/ui-verification/report.md` 用 `### A-<N> <场景>【pass|fail|未覆盖】` 逐项记实测／依据行及实际存在的截图路径（截图不入 git）；动效以同机位多帧或视频与时间戳证明。阻断项 fail 不得标通过；跑完 `agent-browser close --all`。
- [ ] 10.3 **人工项｜Windows 4K**：由用户在 Windows 实机用 4K 浏览器打开产品默认机位，按 `design.md` 的 `requestAnimationFrame` 连续采样 60 帧，记浏览器、分辨率、缩放、实际绘制尺寸、中位数、最大值和 >50ms 连续情况 —— 验证：中位数 ≤16.7ms 且无持续 >50ms 掉帧；记录全城 draws／tris 和零写观测。树莓派 headless 或软件渲染数据不可代签；未实测在 `ui-verification/report.md` 标未覆盖，不报 G3 已到。
- [x] 10.4 **人工项｜树莓派**：在树莓派 arm64 浏览器打开静态托管首页 —— 验证：`ui-verification/report.md` 记录加载完成、点站一次与拖拽相机一次均有响应；只承诺能加载完成并可交互，不记录帧率作为通过条件。

## 11. 文档 → G3

<!-- doc-impact: flow standard -->

- [x] 11.1 更新 `docs/reference/flow/home-pipeline.md` 的需求说明、链路设计与不变量：同源停机、弱表达、采样与缺失降级、风格化映射不换算、不用「实时／当前有 N 辆」、Windows／树莓派验收口径和已更新的美术预算 —— 验证：对照实际 diff 逐条核对，不重复定义业务判据，不在 `theming.md` 登记场景色。
- [x] 11.2 归档时在 `docs/reference/flow/home-pipeline.md`「变更溯源」补本 change 一行 —— 验证：链接指向实际 `openspec/changes/archive/<日期>-rework-home-scene-flow-and-art/`，可打开且说明停机／脉搏、岸线和 4K 预算；归档前不填虚构路径。

## 12. 验证 → G1 G2 G3

- [x] 12.1 从根目录运行 `bash scripts/harness/change-scope.sh` 确定影响包；在 `front/` 串行跑 `cd front && pnpm lint && pnpm exec nuxi typecheck`、9.1／9.2 的受影响文件单测（如影响清单再有文件，只追加具体路径，不加 `--`），最后单独运行 `cd front && pnpm build` —— 验证：命令与结果入 `review.md`，不跑全量单测，不把构建和浏览器并行。
- [x] 12.2 根目录逐项跑 `bash scripts/harness/check-tasks-tail.sh openspec/changes/rework-home-scene-flow-and-art`、`bash scripts/harness/review-trace.sh openspec/changes/rework-home-scene-flow-and-art`、`bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-scene-flow-and-art`、`bash scripts/harness/doc-impact.sh verify openspec/changes/rework-home-scene-flow-and-art`、`bash scripts/harness/check-standards.sh --change rework-home-scene-flow-and-art` —— 验证：全部退出码 0；`doc-impact.sh verify` 当前接 change 目录位置参数（`--change` 用于 `suggest`，不可照抄到 `verify`）。
- [x] 12.3 完工汇报按下表逐条对账，并单列「部署后影响 + 需要的操作」：说明用户能看见哪些停机／节奏／景观变化，是否有手动操作（无迁移、无配置；Windows 4K 人工取证另列）以及旧数据／缺字段如何降级（保持已有或默认节奏，不伪造清空或停机） —— 验证：回报附实际命令与证据路径，未测或未达指标不得写「到了」。

### 目标对账

> 归档时逐条将「待判」改为「到了」或「没到」；「没到」注明原因与缺失证据。

- **G1**：到了 —— 3b 实测：停机 ③ 料线帧差 10.29%→0.00%、窗灯 1117→0、恢复相位差 1 帧；三档脉搏倍率精确（周期 19.97/25.40/39.70s）、三路独立；六种降级速度原地保持、卡面无 0/占位；阶段通断成员站不清；日报等待态不发车、确认出报只发一趟；红线 1/3/5/8 复核通过（70s 内 `/api/poll` 2 次、新增端点 0、0 条写请求）。默认机位白天停机「能看出但偏弱」（③ 占画面 0.97%，`ui-design.md` 已知偏差 10）、夜间一眼可分。证据 `ui-verification/report.md` A-14～A-23、A-24。
- **G2**：到了（含 3 条用户拍板的已知偏差）—— 三尺度：近景窗洞进深 / 道路三层 / 檐口贴屋面 / 树非双方块（A-6、A-11）；中景海天接缝 |ΔL| ≤ 3.0（A-4）、黄昏 `hill` 42–50 ✓、`hillFar` 33–38（偏差 7，门槛降 30）；远景岛缘 +18.6（A-1，偏差 6 改按岛缘判）、侧缘无切边（A-9）；夜景四元序 ✓（A-3）。A/B 对照 10 张语言一致、停机语言比原型更强（A-10）。偏差 6/7/8/11/12 为用户 2026-12-07 拍板接受或移交 follow-up。
- **G3**：没到 —— 预算：默认机位 445 draws / 61.7k tris（上限 600 / 120k，用掉 76% / 51%）、4K drawing buffer 3840×1952 dpr 1、每帧新增材质/顶点写 0（`applyHour` 75 含已批准 `hill +1`）、实例矩阵单列 29–47 次/帧；树莓派 10.4 加载 ≤12.87s、点站 2.42s、拖拽有效（A-23）。**未到：Windows 4K 帧时间（10.3 人工项）未实测**，report 标未覆盖；按 tasks 10.3 约定「未实测不报 G3 已到」，待用户实机补数后由主线程改本条。
  - 理由：10.3「Windows 4K 默认机位帧时间中位 ≤16.7ms、无持续 >50ms」是人工项，树莓派 headless / 软件渲染不可代签（tasks 10.3、红线 15），主线程无法实测；其余 G3 项（预算上限、零写、4K 缓冲封顶、树莓派可交互）均已实测到达。

| 目标 | 覆盖任务 | 复核方式 |
| --- | --- | --- |
| G1 | 2.1–2.3、3.1–3.2、4.1–4.3、8.1、9.1–9.2、10.2、12.1–12.3 | 不看徽章可识别停站；有效增量改变节奏，缺数据保持；只读请求无新增。 |
| G2 | 5.1–5.4、6.1、7.1–7.2、8.1、9.2、10.1–10.2、12.1–12.3 | 三尺度与岸壁两侧截图、远景岛海亮差、昼夜与黄昏采样。 |
| G3 | 1.1–1.3、8.1、9.1–9.2、10.2–10.4、11.1–11.2、12.1–12.3 | 全城预算和零写复算、Windows 实机帧时间、树莓派加载与交互。 |
