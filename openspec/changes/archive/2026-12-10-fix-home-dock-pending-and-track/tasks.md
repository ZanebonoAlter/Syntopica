# Tasks: 首页前景坞两处读数修正（待修托盘浮层 / 日报实墨段起点）

## 1. ① 待修托盘浮层按图标拆分 → G1

- [x] 1.1 `front/app/features/home/components/HomeDockArticles.vue`：删除 `pendingDetail` 计算属性；托盘内 `v-for` 的每枚 `.dock-source-tile--pending` 包一层 `AppTooltip :content="detail(feed)" :delay="400" multiline`，并加 `data-testid="pending-tile-tooltip"`。
- [x] 1.2 同文件：汇总浮层 `content` 为 `${errorFeeds.length} 个源待修 · 悬停图标看单个报错`，挂到右端 `.dock-pending-tray__label` 上（**不挂在托盘容器上**——嵌套 trigger 实测会在悬停图标时同时弹出两层并互相压字）；托盘 `aria-label` 与右端「待修 N」同源。
- [x] 1.3 同文件：托盘仍不横向滚动、仍不出按钮/可聚焦控件（`.dock-source-tile--pending` 不加 `tabindex`）。

## 2. ④ 日报实墨段起点归零 → G2

- [x] 2.1 `front/app/features/home/components/HomeStepBar.vue`：`fill` 计算改为 `state === 'out' ? duePosition : Math.min(100, Math.max(0, nowPosition))`。
- [x] 2.2 同文件：`.report-route__fill` 的 `left: 8%` 改为 `left: 0`（`height: 3px`、`border-radius: 999px` 不变）；`duePosition` / `fallbackPosition` / 信件 `nowPosition` 公式一律未动。
- [x] 2.3 同文件：`.report-letter::before` 18px 尾迹压在新黑线上不发灰（1440 / 2000 两档实机截图确认）。

## 3. 测试 → G1

- [x] 3.1 `front/app/features/home/components/HomeForegroundDock.test.ts`「报错源抽离到待修托盘」用例：追加断言——托盘内 `[data-testid="pending-tile-tooltip"]` 数量 = 报错源数；每枚图标浮层只含本源标题与报错、不含其它源标题；悬停「待修 N」标签才出「N 个源待修 · 悬停图标看单个报错」汇总，且汇总不含任何源的 `refreshError`；托盘容器本身不是浮层宿主。
- [x] 3.2 同文件「信位置按 8 + 44 × now/due」用例：追加断言——`.report-route__fill` 的 `width` 百分比 = `.report-letter` 的 `inset-inline-start` 百分比；`reportSource` 源码断言 `.report-route__fill` 块内 `left: 0` 且文件不再出现 `left: 8%`。
- [x] 3.3 同文件「只有跑失败或该出没出才盖退回戳」用例：追加断言——`out` 态时 `.report-route__fill` 的 `width` = 52（止于投递口）。

## 4. 文档 → G1

<!-- doc-impact: flow -->

- [x] 4.1 `docs/reference/flow/home-pipeline.md`「需求说明」第 13 段：① 待修托盘补「悬停单个报错图标只出该源明细，汇总挂在『待修 N』标签上，托盘容器不做浮层宿主」；④ 寄信轨道补「实墨段从轨道最左端起步，右端止于信件 / 投递口」。
- [x] 4.2 `docs/reference/flow/home-pipeline.md`「变更溯源」追加本 change 一行。
- [x] 4.3 `bash scripts/harness/doc-impact.sh verify openspec/changes/fix-home-dock-pending-and-track` → 通过（声明 flow，1 个文件）。

## 5. 验证 → G1

- [x] 5.1 `cd front && pnpm lint` → 期望 0 error。**实测**：`✖ 5 problems (0 errors, 5 warnings)`，5 条均为既存 warning，本 change 文件 0 条。
- [x] 5.2 `cd front && pnpm exec nuxi typecheck` → 期望 `Found 0 errors`。**实测**：exit 0，`grep -c "error TS"` = 0（首跑裸执行因树莓派内存瞬时不足崩过一次，加 `NODE_OPTIONS=--max-old-space-size=4096` 通过）。
- [x] 5.3 `cd front && pnpm test:unit app/features/home/components/HomeForegroundDock.test.ts --maxWorkers=2` → 期望全绿。**实测**：1 file / 17 tests passed（含新增断言）。
- [x] 5.4 `bash scripts/dev/deploy-frontend.sh` → 期望构建成功 + `/health` 200。**实测**：exit 0，静态产物已铺 `backend-go/frontend/`，`/health` = 200。
- [x] 5.5 实机 2000×900 与 1440×900：① 悬停单个报错图标只出一只浮层（12 个报错源的场景）、悬停「待修 12」只出一行汇总；④ 实墨段左端与轨道左端重合（2000：1530→1530；1440：1110→1110）、右端 = 信件中心。证据 `ui-verification/report.md` + 3 张截图。
- [x] 5.6 `bash scripts/harness/constraint-digest.sh --brief --domains home-pipeline` 复核红线未破：数字只长在图上（未新增说明行 / 大字数字）、拿不到的数未造 0、未新增自动触发、未新开定时拉取。**实测**：本 change 只改呈现层与浮层挂点。
