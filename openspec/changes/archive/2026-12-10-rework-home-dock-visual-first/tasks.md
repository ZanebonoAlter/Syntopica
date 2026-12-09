## 1. 数据层（纯前端派生，零新接口） → G1

- [x] 1.1 `front/app/features/home/composables/useHomeMapData.ts` 的 `HomeFeedItem` 映射补 `icon` / `iconSource`（来自 `apiStore.feeds` 的 `RssFeed.icon` / `icon_source`）；`front/app/api/normalizers/homeMap.ts` 的 `HOME_AI_CAPABILITY` 补 `data_enrichment_analysis` / `data_enrichment_news` 两类 —— 验证：`cd front && pnpm test:unit useHomeMapData homeMap --maxWorkers=2`
- [x] 1.2 `front/app/features/home/composables/deriveHomeMap.ts`：④ 阶段新增「日报 AI 未配 → 关注态」判定（两类都无路由 / 不可达且 `pollReconciled` 才判，未对账不判）；`primaryStage` 派生保留并供按钮 `primary` 消费；折叠摘要条派生改为四阶段态 + 主动作（零数字）；删除按脚注文案正则抠失败数（`HomeDockTagging.vue:48`）的依赖，失败数直接走队列段 `failed` —— 验证：`cd front && pnpm test:unit deriveHomeMap --maxWorkers=2`（Q6 用例：加 / 去 `data_enrichment_*` 路由，N 不变、④ 态 schedule ↔ attention）

## 2. 组件层（四格三件 + 控制列 + 折叠过渡） → G1 G2 G3

- [x] 2.1 `front/app/features/home/components/HomeForegroundDock.vue`：轨道 `56px repeat(4, minmax(0,1fr))`；左端控制列（折叠按钮 + 读取失败时错误色重试图标按钮，aria「读取失败，重试」）；折叠 / 展开交叉淡入（透明度 + 位移，`--duration-base`，高度瞬切、相机补偿同步）；格头右端刊头槽（每格一枚动作：正常态下划线文字链、异常态「状态词 · 动作 →」、主动作墨色实底小片，文案不带数字）；坞高 208→184；摘要条 = 四阶段名按态着色 + 墨色实底主动作；删除「下一步」区与 `HomeDockNextStep.vue` —— 验证：`cd front && pnpm test:unit HomeForegroundDock --maxWorkers=2`
- [x] 2.2 `HomeDockArticles.vue`：源图标阵（`FeedIcon.vue`，28px 瓦片三行、细环色四态、报错降饱和、`FeedIcon` 既有 RSS 兜底（有 icon 排前、无 icon 靠后并降到 40%）、「+N」溢出块、`role="img"` + `aria-label`）+ 一行状态结论「N 个源报错 →」；删除推手行与「正文补全失败」脚注；动作「读文章 →」（tooltip 未读数） —— 验证：同 2.1（Q2 用例）
- [x] 2.3 `HomeEngineCard.vue` / `HomeDockTagging.vue` / `HomeMap.vue`：卡右上失败徽章「N ⟳」（ghost sm，`mdi:refresh`）点击 → `createQueueApi(endpoint).retry()` → `reconcileNow() + load()`，在途 loading + disabled，失败 `useNotify().error`；卡体压成 卡名 + 徽章 + 进度条 + 一行（模型短名；排队数进 hover）；删脚注行；动作「看队列 →」保留（tooltip 两队列排队数） —— 验证：同 2.1（徽章用例 mock retry 端点）
- [x] 2.4 `HomeBoardRanking.vue` 重写为 marimekko 横带（全量 `ranking`、宽 ∝ attention、三档色深、放不下不写名、窄段并「其他」、`role="img"` + `aria-label`），`HomeDockBoards.vue` 适配；删名次 / 小数 / 档位带 / 「活跃版块数 · 归板率」行；动作「进叙事工坊 →」 —— 验证：同 2.1（Q3 用例）
- [x] 2.5 `HomeDockReport.vue` / `HomeStepBar.vue` → 日程轨道（三节点、节点只标时刻、六态形态、AI 未配 40% 不透明）；删大字状态、覆盖点阵、说明行；「还剩 N 篇」仅等队列态；动作按态切换（读日报 / 处理日报 / 看调度器 / 去配 AI） —— 验证：同 2.1
- [x] 2.6 hover 明细：瓦片 / 横带段 / 轨道节点 / 卡体 / 四枚动作各挂 `AppTooltip`（零按钮、`delay` 400），`role="img"` 容器 + 瓦片 / 段不进 tab 序列；实测坞挂载耗时，首帧 > 32ms 则改单浮层并记 `review.md`（实测：浮层活锚点 42 ≤ 52；折叠 / 展开提交 5.4–44.7ms、中位 26.6ms；首帧受场景长任务影响无法单独归因——见 `ui-verification/report.md` 量测节，不改单浮层） —— 验证：同 2.1（Q5：实例数 ≤ 52；hover 浮层 `button` 数 = 0）
- [x] 2.7 骨架态随形：`HomeDockMetricSkeleton.vue` 对齐新主视觉轮廓（瓦片阵 / 卡三件 / 横带 / 轨道），`variant="rect"` + `height="100%"` 基线仍为 0 —— 验证：`cd front && pnpm test:unit HomeDockMetricSkeleton primitives-contract --maxWorkers=2`

## 3. 测试重写 → G1 G2 G3

- [x] 3.1 重写 `front/app/features/home/components/HomeForegroundDock.test.ts`：删旧文案 / 数字断言（「775」「14.0」「归板率 53%」「未读 1,831」「自动刷新 20:04」等），新增 Q1–Q5 + 场景「第一个卡住阶段的动作是墨色实底、其余文字链」「读取失败时左端控制列有重试」「折叠有过渡且不动画高度」「hover 明细零按钮」「窄屏保留按钮与徽章」 —— 验证：`cd front && pnpm test:unit HomeForegroundDock --maxWorkers=2`
- [x] 3.2 `HomeMap.test.ts`：`open-queue` 接线保留、`[data-home-dock-primary]` 断言改为「primary 落在卡住阶段格按钮」、新增 retry-queue 接线断言 —— 验证：`cd front && pnpm test:unit HomeMap --maxWorkers=2`
- [x] 3.3 `front/app/components/ui/primitives-contract.test.ts`：坞组件若进入 PILOT_FILES 则登记；全局基线只降不升（新代码零裸 `<button>` / `@keyframes` / `transition-all`） —— 验证：`cd front && pnpm test:unit primitives-contract iconSubset --maxWorkers=2`

## 4. Review（complex 档强制） → G1 G2 G3

- [x] 4.1 派 `code-review` 子线程聚焦 review（审 delta spec 兑现 + diff；重点：红线 4 / 5 / 8 有没有被碰、旧能力去向表——「下一步」区 / 推手行 / 脚注「正文补全失败」/ 覆盖点阵 / 档位带 / 归板率 的每一项是「已迁移 / 主动退役 / 遗漏」、三条真人主故事「有卡住 → 找到 primary 按钮处理」「没卡住 → 读日报」「引擎失败 13 → 徽章重试真的调了接口」），意见按 High / Medium / Low 处置后 `review.md` 建账 —— 验证：`bash scripts/harness/review-trace.sh openspec/changes/rework-home-dock-visual-first` 退出码 0；High 全部为已修复 / 已采纳 / 已驳回

## 5. 测试 → G1 G2 G3

- [x] 5.1 `cd front && pnpm exec vitest run features/home/components/HomeForegroundDock features/home/components/HomeMap features/home/composables/deriveHomeMap features/home/composables/useHomeMapData components/ui/primitives-contract assets/iconify-subset --maxWorkers=2`
  - 已按派发清单执行（另含 `features/home/iconSubset`）：161 通过，1 域外失败（`assets/iconify-subset` 缺 `mdi:view-dashboard-outline`，已登记）；待全绿后勾选。
- [x] 5.2 `cd front && pnpm lint && pnpm exec nuxi typecheck`
- [x] 5.3 域外红登记：撞见非本 change 引起的红测试 → `bash scripts/harness/test-patrol.sh --register <test_id> --context rework-home-dock-visual-first`（已登记：`app/assets/iconify-subset.test.ts` 缺 `mdi:view-dashboard-outline`，源自顶栏「叙事工坊」入口 / `TopicDetectiveWall.client.vue`，非本 change）

## 6. 文档 → G1 G2 G3

<!-- doc-impact: flow, standard -->

- [x] `docs/reference/flow/home-pipeline.md`「需求说明」：前景坞段重写为「控制列 + 四格三件 + 四种主视觉 + 零数字 + hover 明细 + 折叠过渡」；「数字只允许出现在三处」改为两处（顶栏时钟、N）；「代码入口」节补 / 删文件（`HomeDockNextStep.vue` 退役）；归档后按 §12.2 补「变更溯源」链接
- [x] `docs/reference/standard/frontend/layout.md`：例外登记表 `add-home-pipeline-status-page` 行下方追加「`rework-home-dock-visual-first` 的增补」说明（坞内轨道 `56px | 4 × minmax(0,1fr)`，删「下一步」区，不新增分区、不改模式枚举）
- [x] `docs/reference/standard/frontend/interaction-conventions.md`：若提及前景坞「推手」/「下一步」/ 点阵则随动（apply 期 `doc-impact.sh suggest` 确认）
- [x] `docs/research/home-dock-redesign/explore-findings.md`：标注「已归档到 change `rework-home-dock-visual-first`」（不改内容）

## 7. 验证 → G1 G2 G3

- [x] 7.1 门禁：5.1 / 5.2 全绿；`cd front && pnpm build` 通过（经 `deploy-frontend.sh` 2026-12-09 08:19，后端 /health 200；注：02:05 那次 build 撞上别的 change 的 chromium 把树莓派压到重启，见汇报）（错峰：不与 `pnpm test:unit` 并行、不与其他 pi 会话的全量命令并行）
- [x] 7.2 部署：`bash scripts/dev/deploy-frontend.sh`（铺静态产物 + 重启后端 + 健康检查）
- [x] 7.3 UI 实机验收（主线程派 `impl-light` 出截图，证据进 `openspec/changes/rework-home-dock-visual-first/ui-verification/report.md`，格式 `### A-<N> <场景>【pass|fail|未覆盖】` + 依据行）：A1 静息态四格零数字；A2 第一个卡住阶段的动作墨色实底小片、其余文字链，四枚动作都在格头右端，正常态格头无状态词；A3 hover 瓦片 / 段 / 节点浮层零按钮；A4 失败徽章触发 `POST .../retry`；A5 折叠 ↔ 展开（52px 零数字、高度无过渡）；A6 读取失败 → 控制列重试；A7 无「下一步」区；1440×900 与 1920×1080 两档 × editorial / dark 截图，与批准原型逐格对照写差异
- [x] 7.4 派 `ui-review` 子线程：四态 / 交互 / 双视口 / 设计质量 / 与 `ui-design.md` 契约对照（截图证据路径由 7.3 提供）
- [x] 7.5 归档前自检：`bash scripts/harness/doc-impact.sh verify openspec/changes/rework-home-dock-visual-first`、`bash scripts/harness/check-standards.sh --change rework-home-dock-visual-first`、`bash scripts/harness/ui-verification-trace.sh openspec/changes/rework-home-dock-visual-first`、`bash scripts/harness/test-patrol.sh --report` 零失败
- [x] 7.6 白盒用例用完即弃，永久业务测试只留 API 主线与真实 bug 回归（`standard/shared/test-design.md`）；保留清单与理由记入 `review.md`

### 目标对账

- G1：到了（A1 / A7 / A8 / A9 / A11 / A12 第九～十一轮 pass；四格主视觉现代化、静息态零说明句零大字数字、数字长在图上）
- G2：到了（A3 浮层零按钮含版块卡 / 待修托盘、A5 折叠 52 零数字高度无过渡；Q4 / Q5 绿）
- G3：到了（A2 主动作字色第十轮修复后四档 14–17:1、A7 无「下一步」区；A4 重试点击按规矩不点真接口，接线由 `HomeMap.test.ts` 覆盖）

## 9. 现代化落地（FB-7 / FB-8 / FB-9 / FB-10）→ G1 G2 G3

> 用户 2026-12-09 依次反馈「没质感」「20 年前的设计感」「信心跳 / 加工线四态 / 横带可见」「加工线宽屏无缝 / 版块卡真字段 + 三档 / 静息改排行条」，原型第五轮对话内批准（「这版通过了」）。契约已写回 spec + ui-design（9.1）。

- [x] 9.1 契约写回：delta spec（四阶段串行条 ①–④ 主视觉重定义、坞高 200、hover 浮层 = 版块卡真字段 + 排行条行可点、失败徽章「失败 N」、新增 Requirement「前景坞：现代视觉语言与动效」+ 场景 静息可见 / 加工线宽屏无缝 / 减动 / 排行条排序 / 未知不排名 / 信不越界）；ui-design（IA / 美术指导 / State Matrix / Data Provenance / 明确不做 / Component Reuse / Acceptance A9–A12） —— 验证：`openspec validate rework-home-dock-visual-first`
- [x] 9.2 壳层 `HomeForegroundDock.vue`：坞高 200；格头 = 等宽序号 01–04 + 16px / 650 无衬线格名 + 淡出细线；动作 = `mdi:arrow-right` 图标 + 13px 文字（去下划线、去文字「→」），主动作小片 `--shadow-subtle`；数字统一等宽；把 `snapshot.overview.boards`（`RadarBoard[]`）经 `HomeDockBoards.vue` 传给排行条 —— 验证：`cd front && pnpm exec vitest run features/home/components/HomeForegroundDock --maxWorkers=2`
- [x] 9.3 ① `HomeDockArticles.vue`：托盘筏（32px / 8px 托盘、两行、1440 ≥14 枚，无报错源时三行）+ 报错源抽离进格尾「待修」托盘（降饱和 + 红点角标 + 「待修 N」+ hover 报错列表 + 刷新中扫光）；删细环 —— 验证：同 9.2
- [x] 9.4 ④ `HomeStepBar.vue` / `HomeDockReport.vue`：寄信轨道（信在当前时刻 + 轻心跳无发光、投递口 / 末班节点 + 下方标签、邮筒、叠纸、衬线邮戳、退回戳） —— 验证：同 9.2
- [x] 9.5 ② `HomeEngineCard.vue` / `HomeDockTagging.vue`：hero 卡（40px 头像 + 状态点 + 卡名 + 等宽模型短名 + 加工线无缝跑马灯 + 两端标数 + 3px 进度线）、四态（在跑流动 / 空闲空槽静止无动画 / 暂停冻住 / 连不上停 + 35%）、只停真挂的那台、徽章「失败 N ⟳」 —— 验证：同 9.2 + `features/home/components/HomeMap`
- [x] 9.6 ③ `HomeBoardRanking.vue` 重写为紧凑排行条（top5 + 「其他 N 板」+ 「N 个版块热度未知」；名字固定列 104/128px / 条长 = attention ÷ max / 等宽值 / 环比箭头 `trendOf`；墨色 常温 12% / 关注 20% / 热点 30%；行可点 `/tags/{boardId}`；hover 版块卡三档 + `overview.boards[]` 真字段 + null → 「— / 热度未知 / 暂无泳道数据」；泳道按 `threadCount14d` 取 top3）；`HomeDockBoards.vue` 适配 —— 验证：同 9.2 + `features/home/components/HomeMap`
- [x] 9.7 骨架随形 `HomeDockMetricSkeleton.vue`（托盘筏 / hero 卡 / 排行条 / 轨道） —— 验证：`cd front && pnpm exec vitest run features/home/components/HomeDockMetricSkeleton components/ui/primitives-contract --maxWorkers=2`
- [x] 9.8 测试：重写 `HomeForegroundDock.test.ts`（排行条排序 / 未知不排名 / 加工线四态 / 信位置 / 待修托盘抽离 / 徽章「失败 N」/ 排行条行链接 / 静息基态 opacity 1）；`HomeMap.test.ts` 徽章断言同步；`primitives-contract.test.ts` 守卫改规则（允许 `@keyframes`，但 keyframes 块内只许 transform / opacity / box-shadow，禁 `transition-all`，基线只降不升） —— 验证：`cd front && pnpm exec vitest run features/home components/ui/primitives-contract components/common/AppTooltip --maxWorkers=2`
- [x] 9.9 图标子集：新图标（`mdi:mailbox` / `mdi:email-outline` / `mdi:arrow-up` / `mdi:arrow-down` / `mdi:minus` 等）`cd front && pnpm generate:icons` 后 `assets/iconify-subset` 测试绿 —— 验证：`cd front && pnpm exec vitest run assets/iconify-subset features/home/iconSubset --maxWorkers=2`
- [x] 9.10 门禁：`pnpm lint` 0 错；`NODE_OPTIONS=--max-old-space-size=3072 pnpm exec nuxi typecheck`；部署 `bash scripts/dev/deploy-frontend.sh`（`NODE_OPTIONS=--max-old-space-size=2560`，先看 load / chromium / free）
- [x] 9.11 实机验收第九～十一轮（A1–A12，非 hover 图鼠标移开 900ms 再拍；A4 / A6 / A10 在跑态因现网无失败徽章可点 / 无读取失败 / 队列恒 0 标未覆盖，以单测 + 静态核对补）+ `ui-review` 终审（并 7.4；R-29 ~ R-36 全部处置）

## 8. 归档 → G1 G2 G3

- [x] 8.1 `openspec archive`（spec 同步到 `openspec/specs/home-pipeline-map/spec.md`：MODIFIED ×2 / REMOVED ×1 / ADDED ×1）
- [x] 8.2 §12.2 变更溯源：`docs/reference/flow/home-pipeline.md` 变更溯源表补一行指向 `openspec/changes/archive/<日期>-rework-home-dock-visual-first/`；`bash scripts/harness/check-standards.sh` E 段零失败
- [ ] 8.3 完工汇报含「部署后影响 + 需要的操作」节：用户可见变化（坞少一格、现代化视觉语言：无衬线 + 等宽数字 / 托盘筏 + 待修托盘 / hero 引擎卡 + 加工线 / 排行条 + 版块卡 / 寄信轨道、坞高 184→200、hover 有浮层、折叠有过渡、摘要条变样）、无需手动操作、`localStorage` 折叠偏好沿用、两次重启事故与 zram/swap 建议
