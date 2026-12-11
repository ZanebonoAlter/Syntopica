# UI 验证：首页前景坞两处读数修正

日期：2026-12-10 · 实机地址：`http://localhost:5100/`（静态托管，`deploy-frontend.sh` 构建后重启）· agent-browser 2000×900 与 1440×900 两档

## 条目 1 · ① 待修托盘悬停单个报错图标（G1）

- **操作**：12 个源处于 `refreshStatus = error` 时，把鼠标移到托盘第一枚图标（36氪）上。
- **实测**：只出现**一只**浮层，内容为「36氪 / 刷新报错 / 最近刷新 12/10 13:47 / 最近一跑报错：failed to parse feed: Failed to detect feed type」，不再出现其它源的报错，也不遮住 02/03 格。
  证据：`ui-verification/pending-tile-hover.png`。
- **再操作**：把鼠标移到托盘右端「待修 12」标签上。
- **实测**：只出现一行汇总「12 个源待修 · 悬停图标看单个报错」（DOM 中可见文本节点 rect 202×20），无第二只浮层。
- **通过判据**：`document.querySelectorAll('[data-testid=pending-tile-tooltip]').length === 12`；`.dock-pending-tray` 的父元素仍是 `.dock-source-visual`（`role="img"`），**不再是浮层宿主** → 嵌套 trigger 已消除。

## 条目 2 · ④ 寄信轨道实墨段起点（G2）

- **操作**：同一页面分别用 2000×900 与 1440×900 视口观察 04 日报格。
- **实测（2000）**：`.report-route__line` 矩形 [`left 1530`, `w 398`]；`.report-route__fill` [`left 1530`, `w 148`] → 左端**完全重合**（此前差 33px 灰色留白），右端 = 1530+148 = 1678 = 信件中心 1678。
  证据：`ui-verification/track-2000.png`。
- **实测（1440）**：line [`1110`, `258`]；fill [`1110`, `96`] → 左端重合；fill 右端 1206 = 信件（left 1190 + w 33）中心 1206.5。投递口节点仍在 1239（52%）、末班 1322（84%）。
  证据：`ui-verification/track-1440.png`。
- **再操作**：`data-state = out`（今天已出报）由组件测试断言 `.report-route__fill` 宽度 = 52%（止于投递口），实机该状态需等当晚出报，未在本次窗口内复现。
- **通过判据**：实墨段左端与轨道左端像素级重合；右端止于信件（未出报）/ 投递口（已出报）——不再有写死的 8% 内缩。

## 条目 3 · 报错源多到溢出时「待修 N」仍可悬停（review R-1 回归）

- **操作**：1440×900，托盘 313px 宽、6 个报错源；量 `.dock-pending-tray` / `.dock-pending-tray__tiles` / `.dock-pending-tray__label` 三者的矩形，并把鼠标移到标签中心。
- **实测**：托盘 [72, 385]、图标裁切区 [78, 337]、标签 [341, 379] → 标签**完全落在托盘内**（不再被 `overflow: hidden` 裁掉）；鼠标移到标签中心只弹「6 个源待修 · 悬停图标看单个报错」。
  证据：`ui-verification/label-hover-1440.png`。
- **通过判据**：裁切只作用于图标组（`.dock-pending-tray__tiles`），标签 `flex: none` 在裁切区之外——无论报错源多少枚，汇总入口都点得到。

## 未覆盖 / 已知限制

- 图标多于托盘宽度时仍会被裁掉（沿用既有「不横向滚动」容量策略，本 change 不做）；裁切只吃图标，不再吃标签。
- 已出报（`out`）态实机未复现，仅有组件测试断言（当日晚间部署后会自然出现）。
