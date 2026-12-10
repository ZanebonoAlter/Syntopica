# Review：首页前景坞两处读数修正

审查对象：commit `553e521b`（change `fix-home-dock-pending-and-track`）+ 后续 R-1/R-3/R-4 修复
审查方式：`code-review` 子线程聚焦 review（制品 + 前端 diff + 契约对照），主线程实机验证并处置
审查范围：`HomeDockArticles.vue`（托盘浮层拆分）、`HomeStepBar.vue`（实墨段起点）、`HomeForegroundDock.test.ts`（新增断言），对照 `openspec/specs/home-pipeline-map/spec.md`「前景坞：hover 探究浮层」「前景坞：四阶段串行条」与本 change 的 delta spec。

### R-1 2026-12-10【Medium】图标溢出会裁掉「待修 N」汇总入口

- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeDockArticles.vue:66-82,192-200`
- **问题**：托盘 `overflow: hidden` 把 12 枚图标之后的「待修 N」标签一并裁掉——标签还在 DOM 里但无法 hover，而它正是新契约里唯一的汇总入口。
- **处置**：图标移入独立裁切容器 `.dock-pending-tray__tiles`（`flex: 1 1 auto; min-width: 0; overflow: hidden`），标签留在容器外并 `flex: none`——只裁图标组，标签永不被裁。
- **实机复核**（1440×900，托盘 313px）：托盘 [72, 385]、标签 [341, 379] → 标签完全落在托盘内（`labelInside = true`），鼠标移到标签中心弹出且仅弹出「6 个源待修 · 悬停图标看单个报错」（证据 `ui-verification/label-hover-1440.png`）。

### R-2 2026-12-10【Medium】proposal 缺少归档必需的 `diagrams` 声明

- **状态**：已修复
- **位置**：`openspec/changes/fix-home-dock-pending-and-track/proposal.md:5`
- **问题**：头部未声明是否需要图，归档检查⑧（diagrams-trace）不通过。
- **处置**：补 `<!-- diagrams: none(只改浮层挂点与轨道填充起点的呈现层参数，不改任何流程/数据链路/架构拓扑，无图可画) -->`。

### R-3 2026-12-10【Low】浮层测试能抓整托盘回退，但漏掉局部嵌套与串报错

- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeForegroundDock.test.ts:248-285`
- **问题**：六个报错源共用同一条 `refreshError` 文案，「读到别的源的报错」测不出来；且只断言托盘容器不是浮层祖先，没断言每枚图标的宿主互不相同。
- **处置**：每源改用不同报错文案（`刷新超时 1…6`）逐源断言只含自己那条；补「各图标浮层宿主互不相同、且都不包住托盘」。子线程实测：把图标组再包一层浮层、或让每枚图标都读第一源报错，测试均变红。

### R-4 2026-12-10【Low】轨道测试没锁住所读属性与生效的 CSS 规则

- **状态**：已修复
- **位置**：`front/app/features/home/components/HomeForegroundDock.test.ts:164-175,488-508`
- **问题**：`stylePercent()` 只读 `style` 里第一个百分比，源码检查只看首个匹配规则；把信件百分比改绑到 `width` 再加一条 `left: 9%` 覆盖规则，原测试仍全绿。
- **处置**：改为按属性名取（`width` / `inset-inline-start`，取不到即 fail），`left: 0` 与禁止 `left: 8%` 只校验 `.report-route__fill` 规则块，去掉全文件字符串黑名单（避免误伤无关 selector）。

### 已核对无问题

- **嵌套 trigger**：真实 `UTooltip` 用 `as-child` 挂到各自 `span`，图标与标签是兄弟，托盘自身不做浮层宿主；实机悬停图标只出一只浮层（`ui-verification/pending-tile-hover.png`）。
- **实墨段边界**：未到点区间 `0% – <52%`、到点 `52%`、末班 `84%`、过末班 `90%`；`out` 固定止于 52%；百分比基准已扣掉右侧 56px 邮筒区，不会越过轨道右端。
- **信件尾迹**：`.report-letter::before` 是同色墨透明叠加，不会把实墨擦成断口（1440 / 2000 两档截图确认）。
- **红线**：「待修 N」仍在 `role="img"` 图内，明细只在 hover；缺入库记录不显示、不补 0；`data-testid` 只是 `span` 属性，没有新增按钮或 tab 停靠点。

## 目标对账

- G1：到了（悬停单图标只出该源明细、汇总挂「待修 N」且不被裁切、两触发区不嵌套；实机 + 组件测试双证）
- G2：到了（实墨段左端与轨道左端重合：2000 下 1530→1530、1440 下 1110→1110；右端 = 信件中心，`out` 态 52% 止于投递口）
