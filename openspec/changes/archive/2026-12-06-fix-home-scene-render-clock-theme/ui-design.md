<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## 入口与入口变更

入口不变：桌面 `/` 打开即地图模式（`workspace` 布局、页面不滚动、顶栏控制条叠在舞台顶部，沿用归档 `2026-12-05-add-home-pipeline-status-page` 的 Layout Contract）。本 change 不增删入口、不改信息架构，只在既有控制条上加两个单步控件、把既有 DOM 层接到主题 token：

- **顶栏控制条 · 时间轴旁新增「演示加速」开关**（AppButton 切换态）：开 = 96 秒一昼夜循环；关 = 回实时（默认关）。原来的播放/暂停按钮语义不变——它仍只管「走不走」；演示加速管「走多快」。
- **顶栏控制条 · 时间轴旁新增「现在」按钮**：仅在用户拖过时间轴（定格模式）时可用，点了回到实时并继续走；实时或演示加速模式下置灰。
- **顶栏时钟**：显示的仍是场景时刻——实时模式下就是本机当前时间。
- **主题归属变更**：站名徽章（`HomeBadgesLayer`）、悬停小卡与完整卡（`HomeStationPanel`）、顶栏控制条的地图模式（`HomeControlBar` 的 `data-control-theme="map"` 分支）、新手指引遮罩与描边（`HomeTour`）、舞台底色（`HomeMap`）改为读产品主题 token；`index.vue` 不再把未开阅读层时的控制条钉死为浅色 map 配色。3D 画布配色不动，仍只由场景时刻驱动。
- 画布内的变化（地面分层、箭头朝向、渲染恢复）不是新界面结构，只是把画错的画对。

## 受影响状态

| 状态 | 本 change 前后 |
| --- | --- |
| 顶栏控制条 · 浅色主题 | 颜色不变（token 在浅色下的取值与现在写死的浅色一致或极接近） |
| 顶栏控制条 · 暗色主题 | 前：仍是浅色 map 配色（钉死）；后：深底浅字，与阅读层打开时的控制条同色 |
| 站名徽章 · 暗色主题 | 前：浅底深字写死；后：`--color-bg-elevated` 底 + `--color-text-primary` 字；琥珀告警底与选中红的语义色保留（改用 `--color-warning` 系 token，仍是地图上唯一的彩色） |
| 站点卡（悬停小卡 / 完整卡）· 暗色主题 | 前：浅底深字写死；后：随主题；拿不到的数仍不列（红线不变） |
| 指引遮罩 · 暗色主题 | 前：写死深色遮罩 + 琥珀描边；后：遮罩透明度不变、描边走 token，步骤与触发不变 |
| 时钟 · 实时模式（默认） | 前：固定 16:48 起步、96 秒一天；后：打开即本机当前时刻，按真实速度走 |
| 时钟 · 定格模式 | 拖时间轴后停在所拖时刻（现有行为），播放键置灰；新增「现在」按钮回实时 |
| 时钟 · 演示加速 | 手动开启后 96 秒一天；关闭回实时；用户主动暂停仍生效 |
| 画布 · 页面重新可见 | 前：循环不再恢复（空白/定格）；后：用户未主动暂停则继续 |
| 画布 · WebGL 上下文丢失/恢复 | 前：无监听；后：丢失时停、恢复后重建渲染器状态并继续（用户未主动暂停） |
| loading / empty / error | 不涉及：场景加载失败时徽章与入口仍可用（既有行为不变）；无空态 |

## 复用组件与布局模式

- 布局模式不变：`workspace`（已登记例外 `/` 脉络地图：1440×900 / 1920×1080，页面不滚动，`<768px` 回落阅读壳）。不新增自由宽度。
- 新控件全部复用 `AppButton`（切换态用其 pressed 语义，禁用态用其 disabled），放进现有控制条的时间轴区，不新开面板、弹窗或抽屉。
- 主题 token 复用 `docs/reference/standard/frontend/theming.md` 的 `--color-bg-elevated` / `--color-text-primary` / `--color-text-muted` / `--color-border-medium` / `--color-warning` 等；不新增 token。选中红与琥珀告警保留语义色，映射到对应 token。
- 动效不变：控件切换只碰 `border-color / transform / opacity`，时长用现有 token。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 「演示加速」是控制条上的切换按钮，直接改画布时钟速度，不弹确认 | canvas | dialog, drawer | pinned（用户 2026-12-05 拍板：96 秒循环改手动开启） |
| D2 | 「现在」是控制条上的单步按钮，点了回实时；定格态才可用 | canvas | dialog, drawer | pinned（用户 2026-12-05 拍板：时间跟真实时间走） |
| D3 | 拖时间轴 = 离开实时进入定格，不自动弹任何提示；定格时播放键置灰，回实时只靠「现在」 | canvas | dialog, command | 设计默认（用户未另拍） |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 顶栏时钟显示的时刻 | 派生 `clock.hour` | 实时模式 = 本机 `Date` 的小时（含分）；演示加速 = 加速推进的场景小时；定格 = 用户拖到的值 |
| 徽章 / 卡片 / 控制条 / 指引的配色 | 派生 `html[data-theme]` 对应 token | 不新增数据；3D 画布配色来源不变（`palette.ts` + `dayNight.ts` 关键帧表） |

## 验收映射

- 时钟三模式与初值：`front/app/features/home/scene/clock.test.ts`（真实时间取值、演示加速开关、定格与回实时）。
- 渲染循环恢复：`front/app/features/home/scene/useHomeScene.test.ts`（不可见→可见后继续；用户暂停后不恢复；上下文丢失→恢复后继续）。
- 控制条新控件与主题绑定：`front/app/features/home/components/HomeMap.test.ts`（「演示加速」「现在」的可用性与回调；`control-theme` 不再钉死 map）。
- 站点卡与徽章主题：`front/app/features/home/components/HomeStationPanel.test.ts`（类名/数据属性随主题，不出现写死色值）。
- 画布内修复（地面、箭头）与暗色主题下的可读性：agent-browser 在 `ui-verification/report.md` 建账——浅色/暗色两套截图（1440×900、1920×1080）+ 切标签页往返一段录屏或前后两帧对比；箭头方向以回流道截图与车流方向对照为准。
