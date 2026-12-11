<!-- complexity: complex -->
<!-- ui-impact: major -->

# Tasks · rework-home-map-content-first

> 契约源：`specs/home-pipeline-map/spec.md`、`specs/home-pipeline-data/spec.md`、`design.md`（D1–D15 + 核心逻辑伪代码）、`design-diagram.md`（状态机 + poll 时序）、`ui-design.md`（已批准，八节 + 三节 + 美术指导 + 验收）。前置 change `fix-home-scene-render-clock-theme` 已归档，不得重复其成果。

## 1. A 内容前置 → G1

- [x] 1.1 `deriveHomeMap.ts`：新增 `stageAlerts()` / `nextStep()`（阶段归属表、阶段告警级取最严重、第一个异常阶段拿主动作、空库指向 ① 文章、全正常给 ④ 日报、就地型 / 跳转型判定）—— 验证：`cd front && pnpm test:unit features/home/composables/deriveHomeMap.test.ts --maxWorkers=2` 全绿（含新增「阶段告警级取最严重」「空库指向 ①」「全正常给 ④」三例）
- [x] 1.2 新增 `HomeForegroundDock.vue` + `HomeDockArticles.vue` / `HomeDockTagging.vue` / `HomeDockBoards.vue` / `HomeDockReport.vue` / `HomeDockNextStep.vue`：四阶段串行条（段间连线）+「下一步」区；默认展开 208px、可折叠 52px 串行摘要条、折叠偏好写 `localStorage` `syntopica-home-dock`；高亮样式 = 浅告警底 + 左侧 2px 竖线 + 阶段名告警色；每阶段 ≤5 短语；今日雷达并进 ③ 版块阶段 —— 验证：`cd front && pnpm test:unit features/home/components/HomeForegroundDock.test.ts --maxWorkers=2` 全绿（默认展开 / 折叠持久化 / 第一个异常阶段高亮 / 只有一个主动作 / 拿不到的数不列不填 0）
- [x] 1.3 `HomeControlBar.vue`：态势段改三态常驻（全局问题 ＞ N 站需要关注 ＞ 全线正常，互斥）；点「N 站需要关注」= 相机聚焦下一个告警站并打开其完整卡（循环）；新增「叙事工坊」图标入口；接口失败显示「读取失败」+「重试」 —— 验证：`cd front && pnpm test:unit features/home/components/HomeMap.test.ts --maxWorkers=2` 全绿（三态优先级 / 聚焦循环 / 不点名不重复因果句）
- [x] 1.4 词汇统一到页面名：`scene/stations.ts` 拆「主名（页面名）+ 副标（原站名）」；徽章显示主名，站点卡 / 弹窗标题显示「主名 · 副标」；`/search`、`/discovery`、`/tags` 页面标题与文档不再出现第三套叫法 —— 验证：`grep -rn "站内搜索\|订阅咨询处\|版块区" front/app/features/home/components front/app/pages` 只命中副标常量定义处
- [x] 1.5 `AppSidebarView.vue` / `FeedLayoutShell.vue`：阅读层 embedded 模式不再隐藏叙事工坊 / 发现订阅源 / 文章搜索三项 —— 验证：`cd front && pnpm test:unit features/shell/components/AppSidebarView.test.ts --maxWorkers=2`（该测试已存在；若另需替代路径则以 `pnpm exec nuxi typecheck` + agent-browser 主链路断言替代，并在验证节说明）
- [x] 1.6 返回导航：`BoardRadarMasthead.vue`、`DailyReportReader.vue`、`discovery.vue`、`search.vue` 的返回键改为「有来源回上一处，无来源回各自默认家」，不再固定回 `/` —— 验证：agent-browser 从首页进 `/tags` 点返回回到首页；从 `/search` 直接打开点返回停在 `/search`（证据入 `ui-verification/report.md`）
- [x] 1.7 相机聚焦：`cameraRig.ts` / `sceneRuntime.ts` 新增 `focusStation(id)`（`r≈44`、保留 yaw / phi、遮挡检测与退让、reduced-motion 瞬时）；`HomeMap.vue` 加「回全景」控件回 `DEFAULT_ORBIT` —— 验证：`cd front && pnpm test:unit features/home/scene/cameraRig.test.ts --maxWorkers=2` 全绿（含「聚焦 ⑩ 不被 ④ 烟囱遮挡」「回全景回默认机位」两例）

## 2. B 态势可信 → G2

- [x] 2.1 `useHomeMapData.ts`：轻量快照随既有 `/api/poll` 节拍重拉（同周期每端点至多一次、同端点不并发、失败保留上一份并标 stale）；`dataAsOf` 取 `poll.server_time` ?? 最近成功时刻；贵端点仍懒加载 —— 验证：`cd front && pnpm test:unit features/home/composables/useHomeMapData.test.ts --maxWorkers=2` 全绿（含「同周期只跑一次」「失败保留上一份」「不新开定时器」「贵端点不进循环」四例）
- [x] 2.2 `deriveHomeMap.ts` + `HomeBadgesLayer.vue`：站点告警分两级（关注 = 琥珀、停摆 = 错误红）；站点层新增 ⑧「今天未出报（21:00 生成）」条件；徽章样式与前景坞高亮一致 —— 验证：`cd front && pnpm test:unit features/home/composables/deriveHomeMap.test.ts features/home/components/HomeBadgesLayer.test.ts --maxWorkers=2` 全绿（含「⑧ 未出报呈关注级」「不出现今日 0/12」）
- [x] 2.3 `HomeStationPanel.vue`：一句话状态必填（被关注的站必须能看出为什么）；② 健康态补「看订阅源」、⑤ 补「进叙事工坊」；不出现零按钮的卡 —— 验证：`cd front && pnpm test:unit features/home/components/HomeStationPanel.test.ts --maxWorkers=2` 全绿
- [x] 2.4 ③④「看队列」改首页内 drawer：`AppDrawer`（sm=420）内嵌既有 `TagQueuePanel` / `EmbeddingQueuePanel`（含「重试失败任务」），URL 不变、地图仍可见 —— 验证：agent-browser 点 ③「看队列」→ drawer 打开且 URL 不变；点「重试失败任务」只发一次请求（证据入 `ui-verification/report.md`）
- [x] 2.5 ⑨ 弹窗加「采纳」/「忽略」：采纳立即执行并把行变「已订阅」+「去订阅源管理」；忽略走 `AppConfirmDialog`（sm=420，文案写清「忽略后这条推荐不再出现」）；失败保留原行 + 失败原因 + 「重试」 —— 验证：`cd front && pnpm test:unit features/home/components/HomeFunctionDialog.test.ts --maxWorkers=2` 全绿（含「忽略需二次确认」「打开弹窗不触发写操作」）
- [x] 2.6 `movers.ts`：吞吐映射参数化（③ 打标队列量、④ 向量队列量、② 近 24h 入库量 → token 密度 / 速度），只在 poll 到达时更新参数，不新增每帧重算；文案不宣称实时 —— 验证：`cd front && pnpm test:unit features/home/scene/movers.test.ts --maxWorkers=2`（若不存在则以 `pnpm exec nuxi typecheck` + 帧开销对比记入 `review.md` 替代，并在验证节说明）
- [x] 2.7 同源一致性：顶栏「N 站需要关注」的 N 与前景坞高亮异常阶段同源（同一 `stationAlerts()`），加断言测试 —— 验证：`cd front && pnpm test:unit features/home/composables/deriveHomeMap.test.ts --maxWorkers=2` 全绿（含「N 与异常阶段同源」一例）

## 3. C 场景美术三尺度 → G3

- [x] 3.1 远景：补第三站景深（对岸岛链或云海）、远山前后明暗对比、修山脊水平硬接缝、修沙滩越界；云从 9 个 Mesh 合批为 1 个几何的扁片；徽章远景 LOD（缩为编号点） —— 验证：agent-browser 在 `r=330` × yaw {默认, 60°} × 时刻 {12, 18, 23} 截图无方块云 / 无地形硬边 / 无越界沙滩（证据入 `ui-verification/report.md`）
- [x] 3.2 海面与天空：海面静态点缀（近岸浪花带、浮标、系缆桩、泊位标线、灯塔基座）并进既有材质桶；`sky.ts` shader 内加地平线辉光带（不加几何、不加 draw call） —— 验证：同机位对比截图；draw call 与三角形增量记入 `review.md`
- [x] 3.3 近景底线：建筑落地影可读、竖向构件等效宽度 ≥2px、灯塔灯室、夜间窗框与外墙溢光、码头桩落地、⑦ 减少同构复制感 —— 验证：agent-browser 在 `r=26` 与 `r=44` 对 ① ② ③ ⑦ ⑩ 各截图一张，无 1px 黑线 / 无悬空 / 无穿模（证据入 `ui-verification/report.md`）
- [x] 3.4 徽章归属：徽章到建筑加引线或落点；非默认机位（`r ≤ 50` 或 `phi ≤ 0.2`）不钉画面边缘、不飘天 —— 验证：agent-browser 在 `r=44` 与 `phi=0.14` 截图，徽章贴建筑且不压顶栏（证据入 `ui-verification/report.md`）
- [x] 3.5 昼夜：6:00 与 18:00 可分辨、投影随时刻可读、夜景明度分层（城镇带 ＞ 海面） —— 验证：同机位 6:00 / 12:00 / 18:00 / 23:00 四张对比截图（证据入 `ui-verification/report.md`）
- [x] 3.6 性能护栏核对：新增美术后三角形数、draw call 数、每帧开销（`applyHour` / 站点投影 / 徽章 style 写）与改前对比，结论写进 `review.md`；确认未新增全屏半透明层、未新增加法混合光晕、未每帧变材质、未统一加密 `ground()`、dpr 上限未提高 —— 验证：`review.md` 有「性能护栏」小节且结论为未超预算
- [x] 3.7 `front/app/assets/css/main.css`：补 `--color-error-subtle` 与「深色 warning 文本」token（前景坞高亮与徽章两级告警共用），业务组件不得私调色 —— 验证：`grep -rn "#[0-9a-fA-F]\{3,8\}" front/app/features/home/components/HomeForegroundDock.vue front/app/features/home/components/HomeBadgesLayer.vue` 零命中

## 4. D 收口 → G1、G2、G3

- [x] 4.1 派 `code-review` 子线程聚焦 review（制品 + diff）：对照 `specs/home-pipeline-map/spec.md`、`specs/home-pipeline-data/spec.md`、`design.md` D1–D15、`ui-design.md`；重点审六条——① 阶段告警级与顶栏 N 同源且对得上；② 快照重拉不新开轮询、贵端点不进循环；③ 相机聚焦遮挡处理不破坏自由相机；④ 车流映射不新增每帧重算且不宣称实时；⑤ 新增美术未越性能护栏；⑥ ⑨ 采纳 / 忽略与队列重试只在显式点击触发；意见按 High / Medium / Low 处置后 `review.md` 建账 —— 验证：`bash scripts/harness/review-trace.sh openspec/changes/rework-home-map-content-first` 退出码 0
- [x] 4.2 UI 验收：agent-browser 跑主链路断言 + 1440×900 / 1920×1080 双视口 + 美术机位矩阵（近 `r=26/44`、中 `r=160`（M-8 把默认机位从 `r≈165` 调到此值，为的是中景主体带 ≥35%）、远 `r=330` × yaw {默认, ±90°} × phi {0.14, 0.47, 1.42} × 时刻 {6, 12, 18, 23} × 主题 {editorial, dark}），证据落 `openspec/changes/rework-home-map-content-first/ui-verification/report.md`（`### A-<N> <场景>【pass|fail|未覆盖】` + 依据行，截图真实存在） —— 验证：`bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-map-content-first` 通过（实跑：26 条 = pass 25 / fail 0 / 未覆盖 1，点名截图 44 张全部在盘）
- [x] 4.3 前端收尾部署：构建静态产物并铺到后端同端口（`bash scripts/dev/deploy-frontend.sh`），健康检查通过 —— 实跑：构建 → 铺 `backend-go/frontend/` → 重启后端（/health 200，PID 475446）；验证：`curl --noproxy '*' -s -o /dev/null -w '%{http_code}' http://localhost:5100/` 返回 **200**

## 5. 测试 → G1、G2、G3

- [x] 5.1 影响包判定：`bash scripts/harness/change-scope.sh`（路径→命令映射），按输出跑受影响包，不跑全量（实跑：前端 `pnpm lint`；后端命中 `internal/admin/...` 但脏文件属另一 active change，本 change 无后端改动 → 不跑后端测试）
- [x] 5.2 前端单测（受影响文件）：`cd front && pnpm test:unit app/composables/useBackNavigation.test.ts app/features/ai/components/EmbeddingQueuePanel.test.ts app/features/home/components/HomeBadgesLayer.test.ts app/features/home/components/HomeControlBar.test.ts app/features/home/components/HomeForegroundDock.test.ts app/features/home/components/HomeFunctionDialog.test.ts app/features/home/components/HomeMap.test.ts app/features/home/components/HomeStationPanel.test.ts app/features/home/composables/deriveHomeMap.test.ts app/features/home/composables/useHomeMapData.test.ts app/features/home/HomeReadingLayer.test.ts app/features/home/iconSubset.test.ts app/features/home/scene/cameraRig.test.ts app/features/home/scene/movers.test.ts app/features/settings/components/TagQueuePanel.test.ts app/features/shell/components/AppSidebarView.test.ts app/features/tags/components/console/BoardRadarMasthead.test.ts app/pages/search.test.ts --maxWorkers=2`（参数不带 `--`）—— 实跑：18 文件 / 218 测试全绿
- [x] 5.3 前端静态检查：`cd front && pnpm lint && pnpm exec nuxi typecheck` —— 实跑：lint 0 error（5 warning 全在域外文件 `useArticleContentView.ts` / `detective-wall/utils.test.ts` / `schedulerMeta.test.ts`）；typecheck exit=0
- [x] 5.4 后端：本 change 无后端改动；`change-scope.sh` 命中的 `internal/admin/...` 脏文件属另一 active change（日报 tag observation），不属本 change → 不跑后端测试
- [x] 5.5 域外红登记：本轮验证未撞见非本 change 影响包的红测试（5 条 lint warning 非测试红，且均在域外文件）；`test-patrol.sh` 台账中本 change 无未还欠账

## 6. 文档 → G1、G2、G3

<!-- doc-impact: flow,standard -->

- [x] 6.1 `docs/reference/flow/home-pipeline.md`：「需求说明」段改写默认画面（前景坞四阶段 + 顶栏三态 + 十站徽章）、新增「下一步」就地型 / 跳转型、相机聚焦与回全景、车流吞吐映射；**「业务约束与不变量」红线 2 改写**为「站点问题的因果句与明细只标在对应站点；顶栏只显示首个命中的全局问题，MAY 显示聚合数量『N 站需要关注』与聚焦入口，MUST NOT 点名具体站、MUST NOT 重复站点卡因果句」；声明将在 §12.2 补「变更溯源」链接
- [x] 6.2 `docs/reference/standard/frontend/theming.md`：登记场景衍生色映射（场景纸 / 界面纸、场景红 `#c0392b` ↔ `--color-accent #d94a4a`、hazard ↔ `--color-warning`、海 / 屋面 ↔ `--color-info`、新增 `--color-error-subtle` 与深色 warning 文本 token）与「3D 场景不跟产品主题、DOM 层跟主题」的归属
- [x] 6.3 `docs/reference/standard/frontend/layout.md`：登记前景坞自由宽度例外（横跨下方海面区域以不遮挡地图主体带；目标视口 1440×900 / 1920×1080；溢出策略）—— 若该例外已在 `ui-design.md` Layout Contract 记录且 layout.md 已有「自由宽度需登记」入口，则只补一行指向
- [x] 6.4 `docs/reference/architecture/map.md`：若首页代码入口新增（`HomeForegroundDock.vue` 等），补进入口索引

## 7. 验证 → G1、G2、G3

- [x] 7.1 `cd front && pnpm lint` → 实跑：0 error（5 warning 全在域外文件）
- [x] 7.2 `cd front && pnpm exec nuxi typecheck` → 实跑：exit=0
- [x] 7.3 受影响包单测（18 文件，含 5.2 列出的全部 + 本轮新增的 `HomeBadgesLayer` / `iconSubset` / `EmbeddingQueuePanel` / `movers` / `useBackNavigation` / `AppSidebarView` / `TagQueuePanel` / `HomeControlBar` / `HomeReadingLayer` / `BoardRadarMasthead` / `search`）→ 实跑：**18 文件 / 218 测试全绿**
- [x] 7.4 `bash scripts/harness/review-trace.sh openspec/changes/rework-home-map-content-first` → 实跑：通过（建账 30 条）
- [x] 7.5 `bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-map-content-first` → 实跑：通过（26 条 = pass 25 / fail 0 / 未覆盖 1；点名截图 44 张全部在盘）
- [x] 7.6 `bash scripts/harness/doc-impact.sh verify openspec/changes/rework-home-map-content-first` → 实跑：exit=0（声明 flow,standard；文件 4 个）
- [x] 7.7 `bash scripts/harness/check-standards.sh --change rework-home-map-content-first` → 实跑：exit=0（通过 384 / 失败 0 / 警告 2，均为 J 段 spec domain marker 的观察期 WARN，不阻断）
- [x] 7.8 `curl --noproxy '*' -s -o /dev/null -w '%{http_code}' http://localhost:5100/` → 实跑：**200**
- [x] 7.9 域外红：本轮未撞见非本 change 影响包的红测试（5 条 lint warning 非测试红，且均在域外文件）；`test-patrol.sh` 台账中本 change 无未还欠账

### 目标对账

- G1：到了 —— 打开首页不做任何操作即可看到 文章→打标→版块→日报 四阶段、当前卡点与唯一下一步（A-1 / A-2 / A-6）；今日雷达已并入③版块
- G2：到了 —— 地图作为可信态势背景：两级告警徽章与顶栏 N 同源（A-14）、快照只借 `/api/poll` 节拍重拉且无新开轮询（A-21）、站点卡因果句只在站点（A-20）
- G3：到了 —— 三尺度美术矩阵与阻断项全部未观察到（A-17 / A-18）；中景主体带由 27% 提到 37%（A-19）；徽章引线不再指向天空（R-30）
