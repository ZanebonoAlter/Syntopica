## Context

首页前景坞四格由 `HomeForegroundDock.vue` 装配，① 与 ④ 的主视觉分别在 `HomeDockArticles.vue`、`HomeDockReport.vue` → `HomeStepBar.vue`。两处缺陷都是「呈现层写死」，不改读模型：

- `HomeDockArticles.vue` 的 `pendingDetail` 把全部报错源拼成一个多行字符串，挂在外层 `AppTooltip` 上——这既是「一股脑全展示」的实现原因，也是浮层高过坞的直接原因。而单源明细 `detail(feed)` 已经存在，只是没有用在托盘图标上。
- `HomeStepBar.vue` 的实墨段 `left: 8%` 与 `fill = nowPosition - 8` 成对写死，8% 是轨道坐标里一个与任何数据无关的常量；轨道宽度变化时这段留白随之缩放，读起来就是「长度写死」。

约束：`home-pipeline-map` 已验收的寄信语义（信件 `8 + 44 × now ÷ due`、投递口 52%、末班 84%、轻心跳、退回戳、AI 未配 40%）本次不得触动；`primitives-contract` 的组件基线（新增控件要先扩展 `App*` 外壳）本次不新增控件。

## Goals / Non-Goals

**Goals:**

- 待修托盘的浮层粒度从「托盘」降到「单源」，托盘自身只留一行汇总，浮层不再跨格遮住 02/03/04。
- 实墨段起点与轨道左端重合，终点与现在锚点（信件 / 投递口）同源，任意时刻两者不打架。
- 两处改动的可机检断言落进既有组件测试文件，不新开测试入口。

**Non-Goals:**

- 不改托盘容量、`+N` 溢出策略、扫光动效与红点角标。
- 不改节点百分比、信件公式与心跳、邮筒/小旗、叠纸与邮戳。
- 不动 `snapshot.feeds` / `dailyReportScheduler` 的数据口径与后端接口。

## Decisions

### D1. 托盘浮层按图标拆分，`detail(feed)` 复用而非新写

- **结论**：模板里 `v-for` 的每枚 `.dock-source-tile--pending` 各自包一层 `AppTooltip :content="detail(feed)" multiline`；汇总浮层 `content` 为 `${errorFeeds.length} 个源待修 · 悬停图标看单个报错`，挂到右端 `.dock-pending-tray__label` 上（与图标是**兄弟**），`.dock-pending-tray` 本身不再是浮层宿主；`pendingDetail` 计算属性删除。
- **落点**：`front/app/features/home/components/HomeDockArticles.vue:pendingDetail`
- **取舍**：否掉「汇总包住整个托盘」——Reka/UTooltip 的 trigger 是嵌套祖先，实测悬停图标时两层同时弹出并互相压字；也否掉「浮层内滚动 / 只列前 3 条」——仍要把多条报错塞进一只浮层，长报错换行后依旧高过坞；「点击展开抽屉」要新增可聚焦控件，与「瓦片 MUST NOT 可点、MUST NOT 进 tab 序列」冲突。

### D2. 实墨段起点归零，只改起点不改节点与信件

- **结论**：`.report-route__fill` 的 `left` 由 `8%` 改为 `0`；`fill` 计算由 `state === 'out' ? duePosition - 8 : Math.max(0, nowPosition - 8)` 改为 `state === 'out' ? duePosition : clamp(nowPosition, 0, 100)`。信件位置公式与 `duePosition = 52` / `fallbackPosition = 84` 保持不变。
- **落点**：`front/app/features/home/components/HomeStepBar.vue:fill`
- **取舍**：否掉「把整条轨道改成按真实时刻线性铺满 0–24h」——末班 23:30 会落到 98%，节点标签（`23:30` + `末班`）会压到卡片右缘、邮筒也会被挤出可用区，等于重做已验收的轨道美术；否掉「同时把信件公式的 8% 基数也去掉」，那会让信件整体左移并与投递口节点的 52% 失配（节点仍按 52% 画）。

### D3. 断言写进既有组件测试，用样式与浮层内容判定

- **结论**：在 `HomeForegroundDock.test.ts` 已有的「报错源抽离到待修托盘」用例后追加断言：托盘内外层浮层文本不含第二个源的报错、每枚图标浮层只含自身报错；新增小用例校验 `.report-route__fill` 的内联 `style` 为 `left: 0`（源码断言）且 `width` 等于信件/投递口百分比。
- **落点**：`front/app/features/home/components/HomeForegroundDock.test.ts`
- **取舍**：否掉「新增独立 `HomeStepBar.test.ts`」——本仓该组件一直由前景坞集成测试覆盖（`reportSource` 源码断言的既有做法），新开文件会与既有守卫重复。

## Risks / Trade-offs

- [信件尾迹（`.report-letter::before` 18px 左向渐变）叠在新黑线上会显得发灰] → 实机截图确认；若明显，把尾迹在下层 opacity 收窄即可，不新增样式变量。
- [拆成 N 枚浮层后，托盘 hover 区域变小、定位更难] → 托盘右端的「待修 N」标签另挂一行汇总，鼠标落空在图标间隙时仍有反馈。
- [外层汇总浮层与图标浮层嵌套，悬停时两层同时弹出、互相压字（实测已发生）] → 汇总浮层改为挂在「待修 N」标签上，与图标成为兄弟节点；组件测试补一条「托盘容器不是浮层宿主」的回归断言。
- [组件测试对 `left` 的源码断言较脆（改 CSS 即红）] → 与既有 `articlesSource` / `reportSource` 源码断言同一套做法，属于本仓既有守卫风格。
