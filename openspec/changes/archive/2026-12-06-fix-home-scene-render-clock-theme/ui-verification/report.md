# UI 验收报告 · fix-home-scene-render-clock-theme

<!-- ui-impact: minor -->
<!-- 走查人：UI 验收子线程（agent-browser 0.37.1，session=fixhome） -->
<!-- 站点：http://localhost:5100/ （已部署本 change 的静态构建 `backend-go/frontend/`，构建时间 2026-12-06 00:38） -->
<!-- 走查时间：2026-12-06 00:39 – 01:05（本机时间，Linux 树莓派 arm64） -->
<!-- 口径来源：intent.md 的 G1/G2/G3「你怎么复核」列 + specs/home-pipeline-map 的 scenario 标题 + ui-design.md「验收映射」 -->

## 走查环境与通用方法

- 浏览器：`agent-browser` 0.37.1（Chromium headless），session 固定 `fixhome`；所有截图落 `openspec/changes/fix-home-scene-render-clock-theme/ui-verification/`。
- 视口：1440×900 与 1920×1080 两档（`agent-browser set viewport`）。
- 主题切换走**真实 UI**：首页顶栏「设置」入口 → `/settings` → 点「切换为深色模式 / 切换为浅色模式」按钮；未用 `localStorage` 直写（唯一例外见 A-6，已在该条目写明原因）。
- 机械断言统一用 `eval` 取读数：`document.elementFromPoint`（徽章中心点是否命中徽章本身或其子节点）、`scrollWidth <= clientWidth`（文字溢出）、控制条在场与 `data-control-theme` 值、`aria-pressed` / `disabled`、`.home-clock` 文本与 `date +%H:%M` 对照、`document.documentElement.dataset.theme`。
- 像素比对用 PIL + numpy 在本地对截图做差分（同一静态帧 md5/逐像素差、主题切换前后天空/水面采样点差、动态体位移向量）。
- **已知产品既有行为（非本次回归）**：时钟处于「定格」时 `clock.playing=false`，`sceneRuntime.frame()` 里 `if (clock.playing) city.animate(dt)` 不再推进动态体 —— 所以定格时小车/船/token 全部静止。这是改动前就有的行为，本次只在报告里标注（影响 D 组取景方式，见 A-13）。
- **未覆盖/未做的事**：WebGL 上下文丢失→恢复（浏览器无法主动触发 `webglcontextlost`）、用户主动暂停后切标签页不恢复（需要额外 1 轮走查）、首页阅读层内主题切换的对照组（本次只走了 `/settings` 真实 UI 路径）。详见条目。

### 截图清单

| 文件 | 场景 |
| --- | --- |
| A1-editorial-1440.png | editorial 1440×900 整页 |
| A2-editorial-1920.png | editorial 1920×1080 整页 |
| A3-dark-1440.png | dark 1440×900 整页（/settings 真实切换） |
| A4-dark-1920.png | dark 1920×1080 整页 |
| A5-dark-hover-preview-card.png | dark 悬停站名徽章出小卡 |
| A5-dark-station-full-card.png | dark 点开「⑧ 日报社」出完整卡 |
| A6-editorial-1440.png / A6-dark-1440.png | 真实 UI 切主题前后的整页对照 |
| A6-editorial-canvas.png / A6-dark-canvas.png | 同页隔离对照：隐藏 DOM 层后的纯画布帧 |
| B1-clock-before.png | 切走标签页前的顶栏时钟与整页 |
| B2-clock-after-return.png | 切回标签页 2 秒后的顶栏时钟与整页 |
| C1-realtime-open-night.png | 开场实时模式（夜景 + 时钟） |
| C2-demo-accelerated-10s.png | 演示加速开启 10 秒后 |
| C3-demo-off-back-to-realtime.png | 演示加速关闭后跳回真实时刻 |
| C4-frozen-2000-now-enabled.png | 时间轴定格 20:00，「现在」可用 |
| C5-now-back-to-realtime.png | 点「现在」回实时 |
| D0-frozen-noon-1200.png | 白天（11:54）城市全景，取景基准 |
| D1-junction-daylight.png | 白天路口（旋转前） |
| D1-junction-flicker-a.png / D1-junction-flicker-b.png / D1-junction-flicker-c.png | 同一路口相隔 1 秒的连续 3 帧 |
| D1-junction-rotate-1.png / D1-junction-rotate-2.png | 路口小幅旋转后两帧 |
| D1-junction-zoom-crop.png / D1-junction-chevron-zoom.png | 路口放大裁切（路面/箭头/道具） |
| D2-props-trees-lamps-crates-crop.png / D2-props-crates-crop.png | 树 / 路灯 / 货箱贴地放大 |
| D3-arrow-trunk-t0.png / D3-arrow-trunk-t3.png | 回流道箭头段相隔 3 秒两帧 |
| D3-arrow-west-trunk-zoom.png / D3-arrow-south-trunk-zoom.png | 回流道箭头尖头放大 |
| D3-junction-token-t0.png / D3-junction-token-t2.png | 路口回流道 token 相隔 2 秒两帧 |
| D3-junction-token-zoom.png | 路口回流道 token + 箭头同框放大 |
| D3-arrow-west-trunk-wide.png / D3-arrow-west-trunk-context.png | 回流道全景与取景上下文 |
| D4-min-radius-zoom.png | 连续 15 次滚轮放大到最小半径 |
| E1-tour-editorial.png / E1-tour-dark.png | 新手指引遮罩（两主题） |

---

## A 组 · 双视口 × 双主题（G3）

### A-1 editorial 1440×900 地图【pass】

依据：`A1-editorial-1440.png`；打开 `/` 后 4 秒读到 `document.documentElement.dataset.theme=editorial`、`button.station-badge` 计数 10（① 信源港 … ⑩ 读者阅览室）、`.home-badges` 带 `data-projected`（投影完成）、`canvas` 存在。机械断言：10 个徽章中心点 `document.elementFromPoint` **全部命中徽章自身**（`allHitsOk=true`）、`scrollWidth<=clientWidth` 全部成立（`anyOverflow=false`）、10 个徽章矩形全在视口内、顶栏 `header.home-control-bar` 在场且 `data-control-theme=editorial`、`.home-clock` 文本 `00:40` 与 `date +%H:%M`（00:40）一致、无文字溢出（`clockOverflow=false`）。天色为夜景：天空采样像素 RGB(28,41,67)、窗灯与路灯点亮（对照 `D0-frozen-noon-1200.png` 的白天同机位）。

### A-2 editorial 1920×1080 地图【pass】

依据：`A2-editorial-1920.png`；`set viewport 1920 1080` 后重取读数：`viewport=[1920,1080]`、徽章 10 个、`allHitsOk=true`、`anyOverflow=false`、`allInViewport=true`、`controlPresent=true`、`controlTheme=editorial`、`.home-clock=00:40` 与本机 00:40 一致、`clockOverflow=false`。徽章位置随视口重新投影，无遮挡无溢出。

### A-3 dark 主题下的首页地图【pass】

依据：`A3-dark-1440.png`；**真实 UI 路径**：首页顶栏「设置」→ `/settings` → 点「切换为深色模式」按钮 → 回 `/`，读到 `dataset.theme=dark`、`localStorage['syntopica-theme']=dark`（切完主题再导航回首页未被覆盖）。机械断言：徽章 10 个、`allHitsOk=true`、`anyOverflow=false`、`controlTheme=dark`、`.home-clock=00:41`、控制条在场。配色读数：普通徽章底 `rgba(17,27,38,.93)`、字 `rgba(255,255,255,.9)`（深底浅字）；告警站 ①/②/③/④/⑨ 徽章底 `rgba(71,60,45,.99)`（琥珀系，仍是地图上唯一的彩色），字同为浅色 —— 无深底深字。

### A-4 dark 主题 1920×1080 地图【pass】

依据：`A4-dark-1920.png`；`viewport=[1920,1080]`、`theme=dark`、`controlTheme=dark`、徽章 10 个、`allHitsOk=true`、`anyOverflow=false`、`allInViewport=true`、`.home-clock=00:41`、`clockOverflow=false`。两视口下 DOM 层表现一致。

### A-5 dark 下悬停小卡与站点完整卡可读【pass】

依据：`A5-dark-hover-preview-card.png`、`A5-dark-station-full-card.png`。悬停「③ 打标车间」徽章（鼠标同时落在徽章中心与站点投影点）→ 出**小卡**（`.station-panel`，无 `--full`）；点「⑧ 日报社」徽章 → 出**完整卡**（`.station-panel--full`）。读数：面板底 `rgba(17,27,38,.98)`、字 `rgba(255,255,255,.9)`、`.station-panel__main` 同样浅字 → 深底浅字可读；滚动容器 `scrollWidth<=clientWidth`（无横向溢出）；小卡 252×186、完整卡 360×367 均在视口内。卡片打开时徽章断言仍全通过（`allHitsOk=true`、`anyOverflow=false`）→ 卡片没有压住站名徽章。告警站琥珀底在暗色下仍在（徽章读数 ①/②/③/④/⑨ 底色 `rgba(71,60,45,.99)`）。

### A-6 3D 场景配色不随产品主题变化【pass】

依据：`A6-editorial-1440.png` / `A6-dark-1440.png`（真实 UI 切主题前后整页）、`A6-editorial-canvas.png` / `A6-dark-canvas.png`（同页隔离对照）。
- 真实 UI 对照：两张整页在天空/远山/水面采样点**逐通道完全一致** —— 天空左 `[28,41,67]` = `[28,41,67]`，天空右 `[29,43,70]` = `[29,43,70]`，远山 `[39,55,88]` = `[39,55,88]`；水面差 ≤5（涟漪动画）。
- 同页隔离对照（**替代路径，如实说明**）：真实 UI 切主题必须经 `/settings` 导航、场景会重建，无法在同一 WebGL 上下文里比色。为隔离「主题变量」这唯一变量，用 `eval` 直接改 `document.documentElement.dataset.theme` 并临时隐藏 DOM 层（`.home-control-bar/.home-badges/.station-panel` 置 `visibility:hidden`）后连拍两张纯画布帧。差分结果：纯画布 1 296 000 px 中仅 13 357 px（1.03%）不同，差异掩膜经目视核对**只落在移动的车列、船只、灯塔光束、帆船**上，天空/建筑/路面/水面像素完全一致 → 3D 场景不跟产品主题变。

---

## B 组 · 切标签页往返（G2）

### A-7 切到别的标签页再切回，城市继续渲染【pass】

依据：`B1-clock-before.png` / `B2-clock-after-return.png`。**走的是真实 `visibilitychange`，不是替代路径**：在切走前给文档挂 `visibilitychange` 监听，切走/切回后读回事件序列 —— `hidden=true @16:43:57.019Z`（切走）、`hidden=false @16:44:13.708Z`（切回），即真实隐藏了 16.7 秒。读数：切走前 `.home-clock=00:43`（本机 00:43:52）；切回 2 秒后 `.home-clock=00:44`（本机 00:44:15，**等于切回时的真实时刻**，不是从停下处续算）；再等 5 秒读一次仍为 `00:44`（本机 00:44:21，分钟位一致）。画布非空白：画布区域灰度标准差 24.76；两帧差分 1.91%，差异掩膜显示**整列小车整体位移** + 船 + 灯塔光束旋转（未定格）。切回后 `document.hidden=false`、`visibilityState=visible`、`canvas` 仍在。

---

## C 组 · 时钟三模式与控件（G3）

### A-8 开场即本机当前时刻 + 夜景【pass】

依据：`C1-realtime-open-night.png`；重新加载 `/` 后 4 秒读数 `.home-clock=00:44`，同刻 `new Date().toTimeString()` = `00:44`（差 0 分钟，≤1 分钟内）—— 场景时刻默认跟真实时间一致。天色为夜景（天空采样 `[28,41,68]`、窗灯/路灯亮），与本机已过午夜相符。

### A-9 点「演示加速」后天色可见变化【pass】

依据：`C2-demo-accelerated-10s.png`；点顶栏「演示加速」按钮后读到 `aria-pressed="true"`、`disabled=false`（按钮可用）；开启瞬间 `.home-clock=01:03`，10 秒后 `03:36` —— 约 2.9 场景小时 / 10 秒，与「96 秒一昼夜」（1 小时 ≈ 4 秒）吻合。天色可见变化：天空采样 `[28,41,68]` → `[35,48,75]`、远山 `[39,55,88]` → `[44,59,93]`、水面 `[26,48,72]` → `[28,51,77]`；截图对比可见天色由深夜转黎明前。此时「现在」按钮仍 `disabled=true`（非定格态不可用，符合 D2 决策）。

### A-10 再点「演示加速」关闭，回到真实时刻【pass】

依据：`C3-demo-off-back-to-realtime.png`；再点一次后 `aria-pressed="false"`、`.home-clock=00:45`，同刻本机 `00:45`（`date +%H:%M:%S` = 00:45:12）—— 跳回本机当前时刻；时间轴读数回到 `0.75`（实时模式的当前小时）。天色随之回到夜景。

### A-11 拖时间轴定格 20:00，「现在」由禁用变可用【pass】

依据：`C4-frozen-2000-now-enabled.png`；用真实鼠标拖动 `input.home-time-range`（步长 0.01）先到 `19.87`，再用键盘方向键步进到精确 `value=20`、`aria-valuetext=20:00`、`.home-clock=20:00`；「现在」按钮 `disabled=false`（由禁用变可用）。定格生效：再等 3 秒复读 `.home-clock` 仍为 `20:00`（不随真实时间走）。截图可见天色呈 20:00 的暮色。

### A-12 点「现在」回到实时并重新置灰【pass】

依据：`C5-now-back-to-realtime.png`；点「现在」按钮（按其屏幕坐标点击）后读到 `.home-clock=00:45`（同刻本机 `00:45`）、时间轴回到 `value=0.75`、「现在」按钮 `disabled=true` 重新置灰、演示加速 `aria-pressed=false`。场景继续推进（未停在 20:00）。

---

## D 组 · 地面、道具与方向指标（G1）

### A-13 路口无闪烁、无草地穿路【pass】

依据：`D1-junction-daylight.png`（白天 13:00）、`D1-junction-flicker-a.png` / `D1-junction-flicker-b.png` / `D1-junction-flicker-c.png`（同一路口相隔 1 秒的连续 3 帧）、`D1-junction-rotate-1.png` / `D1-junction-rotate-2.png`（小幅旋转后两帧）、`D1-junction-zoom-crop.png`、`D1-junction-chevron-zoom.png`。
- 无闪烁：三帧 **md5 完全相同**（`650db20b…ceb7`），逐像素最大差 0 —— 同一机位连续 3 帧零像素变化，路面无斑驳闪烁。
- 无穿插：以「路面瓦片」为机械口径（8×8 瓦片，≥75% 像素判为路面灰），1971 块路面瓦片中只有 2–8 块含绿色像素（占比 9%–23%），目视核对全部是压在路边的树/货箱/灯杆本体，不是草地穿路；无系统性草皮覆盖路面。
- 旋转后复检：两次小幅旋转后的帧里路面仍是干净均匀的灰，无闪烁斑点；路面边缘与草地交界是一条干净的线，草坡没有切进路面。
- 说明：为拿到「静态三帧」这个干净对照，走查时把时钟拖到定格 —— 见「走查环境」的已知既有行为（定格时动态体也冻结）。

### A-14 树 / 路灯 / 货箱底部与地面贴合【pass】

依据：`D2-props-trees-lamps-crates-crop.png`、`D2-props-crates-crop.png`（均为白天路口同一帧的放大裁切）。
- 行道树：树干底端与草地表面相接，树冠无半埋、无悬空；
- 路灯：灯杆立在地表（路肩/草地）上，杆底可见与地面相接的基座；
- 货箱（浅绿 / 深绿两处）：箱底落在草地上、下面有可见支脚与地面相接，未陷入地面也未悬空；
- 同一帧里路面与草地的交界干净，没有道具穿进路面。

### A-15 回流道方向指标与车流同向【pass】

依据：`D3-arrow-trunk-t0.png` / `D3-arrow-trunk-t3.png`（相隔 3 秒）、`D3-arrow-west-trunk-zoom.png`、`D3-arrow-south-trunk-zoom.png`、`D3-junction-token-t0.png` / `D3-junction-token-t2.png`（相隔 2 秒）、`D3-junction-token-zoom.png`、`D3-arrow-west-trunk-wide.png`。
- 西段回流道（画面下方那条东西向的路，即回流道南段）：两个白色三角标线，**尖头朝东（右）** —— 放大图 `D3-arrow-south-trunk-zoom.png` 肉眼可辨。
- 西纵段回流道：同一条路上的 3 个白色三角标线，**尖头朝画面下左**（沿路前进方向），橙色回流 token 就停在同一条路带上、紧邻其中一个三角标线 —— 见 `D3-arrow-west-trunk-zoom.png`。
- 车流方向对照（机械）：3 秒内回流 token 的屏幕位移 = **(-25, +43)**（朝画面下左），与该路段箭头尖头方向**一致**；`D3-junction-token-t0.png` → `D3-junction-token-t2.png` 在路口机位复测一次，token 2 秒位移 = **(-28, +43)**，同路段箭头尖头同样朝下/下左（`D3-junction-token-zoom.png` 同框可见 token 在箭头前方、方向一致）。
- 结论：道路方向指标不再反向，与该路段车流行进方向同向。

### A-16 最近缩放下建筑面无裁切【pass】

依据：`D4-min-radius-zoom.png`；连续 15 次滚轮放大后相机半径压到 `RADIUS_MIN=26`（场景内部机位）。远景建筑（打标车间红顶厂房、翻牌目录墙、版块区棚屋、⑦ 标签库）立面完整，墙面/窗/屋顶没有出现被近裁面（near=5）切开的空洞或「看进室内」；前景大面积是管廊输送管与支柱（本就离相机很近的实体），不是裁切穿帮。相机操作本身可用：左键拖拽旋转、右键/Shift 拖拽平移、滚轮缩放全程生效。

---

## E 组 · 指引遮罩（可选）

### A-17 新手指引遮罩在双主题下可读、地图仍可见【pass】

依据：`E1-tour-editorial.png`、`E1-tour-dark.png`；顶栏「新手指引」按钮点开后：14 步引导（`1 / 14`）与步骤文案不变（触发方式与步骤未动，符合 N2）；遮罩为暗色半透明，**地图与站名徽章在其下方仍可见**；高亮描边走主题 token，两个主题下被高亮的「Syntopica · 脉络地图」元素描边都是**琥珀色**。
- 观察项（非失败）：引导面板的「下一步」主按钮在 editorial 下是红色、dark 下是琥珀色 —— 这是按钮自身的主题主色 token 差异，不是描边问题；若产品希望两主题统一为琥珀，需要另开条目。

---

## Review 补验（现有 5100 部署，1440×900，agent-browser `fixhome`）

### A-18 WebGL 上下文丢失 → 恢复后的继续渲染【pass】

依据：`A18-restored-t0.png`、`A18-restored-t3.png`。通过画布 WebGL2 的 `WEBGL_lose_context` 扩展调用 `loseContext()`，1.5 秒后调用 `restoreContext()`。实收 lost / restored 两个事件；lost 已 `preventDefault`，恢复前后 `isContextLost()` 为 true → false，站名徽章 10 → 10。恢复后两张相隔约 3 秒的截图均显示城市，去掉顶栏后有 210,028 个像素变化；无未捕获页面错误。

### A-19 用户主动暂停后切标签页回来不自行恢复【pass】

依据：`A19-paused-before.png`、`A19-paused-after.png`。实时模式点暂停，覆盖 `document.hidden` 并派发 `visibilitychange`（读到 true → false，模拟隐藏 12 秒），恢复可见后再等 6 秒。暂停按钮仍显示「播放昼夜循环」，时钟 01:30 → 01:30，时间轴 1.50 → 1.50；去掉顶栏后两张截图像素完全一致。

---

## 本次走查发现的问题（供主线程判断）

1. **无阻断性失败**：A-1 至 A-19 均 pass，其中 A-18、A-19 在 review 后独立补验。
2. **观察项 1 —— 指引「下一步」按钮主色两主题不一致**：editorial 红 / dark 琥珀。描边是琥珀（符合 ui-design「描边走 token」），但按钮主色跟着主题主色走了，若期望两主题统一琥珀需另开条目。
3. **观察项 2 —— 「定格」时动态体全停**：拖时间轴定格后，小车/船/回流 token 一并静止（`clock.playing=false` → `city.animate()` 不再推进）。这是改动前既有行为，但会让「定格看车流」的用户以为场景卡死；若产品希望定格只停天色、保留车流，需要另开条目。
4. **观察项 3 —— 暗色下告警徽章仍是琥珀底**：符合 ui-design「琥珀告警底仍是地图上唯一的彩色」，但暗色主题里它是画面上唯一的暖色块，视觉权重偏高；本 change 明确保留该语义色，不作为缺陷。
5. **环境噪声说明**：本机 00:39–01:05 走查期间顶栏全局状态一直显示「今天还没日报；最近一期 2026-12-05」且「打标车间」报「引擎不可达 · 打标停摆，35 篇只增不减」。这是被测环境的真实数据状态，不是本次改动引入的渲染问题；截图里的小卡内容据此判读。
