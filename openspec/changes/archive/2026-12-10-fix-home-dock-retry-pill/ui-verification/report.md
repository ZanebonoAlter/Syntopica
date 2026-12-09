# fix-home-dock-retry-pill · 实机验收账本

环境：本机静态托管 `http://localhost:5100/`（`deploy-frontend.sh` 产物），后端 pid 由 `start-dev.sh` 接管。
浏览器：agent-browser 无头 Chromium，会话 `retrypill-6d5795ec8cb0`，视口 1440×900 / 1920×1080。

## 轮次

### R-1
- mode: full
- items: A-1,A-2,A-3,A-4
- reason: 首次实机验收（药丸命中测试 / 位置与卡名 / 端到端点击 / 回归），无更早轮次
- convergence: 首轮基线，无上一轮 delta；本轮新增 1 个 fail（A-2 的 1920 卡名截断）
- budget: ok
- shots: r1-a2-1440.png,r1-a2-1920.png,r1-a2-1440-crop.png,r1-a2-1920-crop.png

约束遵守：重试按钮**只点击 1 次**（`POST /api/tag-queue/retry` 日志仅 1 行）；主题未切换（`localStorage['syntopica-theme']` 全程 `null`，无原值需还原）。

### R-2
- mode: delta
- parent: R-1
- items: A-2
- derived-from: front/app/features/home/components/HomeEngineCard.vue（格头 `gap` 8→6px、药丸 `padding` 8→4px）→ A-2；front/app/features/home/components/HomeForegroundDock.test.ts（180px / 120px 横向预算数值守卫）→ A-2
- budget: ok
- shots: r2-a2-1920-probe.png,r2-a2-1440-probe.png,r2-full-1440.png

### R-3
- mode: delta
- parent: R-2
- items: A-2
- derived-from: front/app/features/home/components/HomeEngineCard.vue（172px 断点、三位数紧凑、有条件隐藏头像）→ A-2；front/app/features/home/components/HomeForegroundDock.test.ts（列模板与边界预算守卫）→ A-2
- budget: ok
- shots: r2-a2-1440-r3.png,r2-a2-1920-r3.png,r2-a2-1920-100-r3.png

## 验收项

### A-1 命中测试（`elementFromPoint` 在药丸中心命中药丸）【pass】

- 依据：1440×900，药丸 rect `x=520.3, y=781, w=34.2, h=24`（中心 537.4, 793），`document.elementFromPoint(537.4, 793)` 返回药丸内的 `<svg>`，`closest('.engine-retry')` 非空。
- 依据：1920×1080，药丸 rect `x=665.1, y=961, w=69.4, h=24`（中心 699.8, 973），`elementFromPoint` 返回药丸内 `<span>`，`closest('.engine-retry')` 非空。
- 依据：`agent-browser click` 自带覆盖检查（目标被盖住会拒绝派发并报覆盖元素名），本次点击成功派发 → 真实点击路径同样不被装饰层遮挡。
- 依据：修前症状（后序 `.engine-line/.engine-flow/.engine-hint/.engine-counts` 压住药丸）已不可复现：这些层当前 computed `pointer-events: none`，`elementFromPoint` 落在药丸自身。

### A-2 药丸位置与卡名完整（双视口）【fail】

- 依据（位置 · 1440）：药丸在 02 打标格「打标引擎」卡右上角，`pill.right` 距卡片内容右边界 **0px**（要求 ≤12px）；`pill.midY 793 == .engine-head.midY 793 == .engine-identity.midY 793`（差 **0px**）；窄卡按设计隐藏头像（`.engine-avatar` computed `display:none`，盒子 0×0），药丸文案「5」+ 刷新图标（=「5 ⟳」）。
- 依据（卡名 · 1440）：`scrollWidth 78 == clientWidth 78`，文本「打标引擎」完整、无省略号。
- 依据（位置 · 1920）：药丸文案「失败 5」+ 刷新图标，`rightGap 0px`，`pill.midY 973 == .engine-identity.midY 973`（差 **0px**）；头像 40×40 与 40px 格头等高居中，中线同 973（见 r1-a2-1920-crop.png）。
- 依据（卡名 · 1920 · **fail**）：`scrollWidth 59 > clientWidth 55`，渲染成「打标…」。卡名文本固有宽度实测 **59.41px**（`Range` 量测，15px/650/-0.15px letter-spacing），而药丸进流后身份列只分到 **55.1px**；见 r1-a2-1920-crop.png。
- 备注（中线口径）：药丸对齐的是「头像 + 身份块（名称 20px + 模型 16px）」整体 36px 身份块的中线（与 40px 头像中线一致）；**卡名文字行**自身中线比药丸高 8px（只是两行块的首行，非缺陷判据）。
- 备注（F-1 归因）：修前药丸 `position:absolute; top:78px; right:10px` 不占流，故 1920 卡名完好；本次改为格头第三列后，1920 下「头像 40 + 2×gap 8 + 药丸 69.4」把身份列挤到 55.1px，差 4.3px 才放得下卡名 → 违反 `ui-design.md` L16「卡名完整不省略」（该行无宽度限定，宽卡同样适用）。
- 处置（R-2 已修）：`HomeEngineCard.vue` 格头 `gap` 8→6px、药丸 `padding` 0 8px→0 4px（`@container ≤149px` 里的 `padding: 0 6px` 覆盖删除）→ 1920 身份列 55.1 → **67.09px**，卡名 `scrollWidth 67 == clientWidth 67`。复验明细见文末「R-2 复验（A-2）」。

### A-3 端到端点击（请求 + toast + 对账）【pass】

- 依据（请求）：`[GIN] 2026/12/10 - 01:39:54 | 200 | 37.84ms | ::1 | POST "/api/tag-queue/retry"`（`tail -c 3000000 backend-go/logs/app.log | grep -a 'tag-queue/retry'`），且仅此 1 行业务请求（其余 2 行是路由注册 debug 输出）。
- 依据（计数对账）：点击前 `failed 5 / pending 67 / completed 900`（01:39:42），点击后 `failed 0 / pending 72 / completed 864` → **+5 pending / −5 failed** 正是这 5 条被重排；后端 message 由 `RowAffected` 拼装（`tag_queue_handler.go:233`），故文案为「已重试 5 个失败任务」。
- 依据（toast · 间接）：前端 `notify.success(response.message)`（R-1 已修为顶层信封字段）（`HomeMap.vue:226`）→ 文案「已重试 5 个失败任务」，单测同断言。**现场文本未抓到**：`useNotify` success TTL = 3000ms，点击后首次 DOM 查询已过窗口；已装 MutationObserver（`.border-l-success`）仍未捕获（期间无新 toast）。记为 U-1。
- 依据（对账后药丸）：`failed` 归 0，药丸按 `v-if queue.failed > 0` 消失（`pillNow=false`），页面不再显示药丸——如实记录；因 AI 引擎「连不上」、队列 `processing 0`，未观察到这 5 条再次失败、药丸回弹。

### A-4 回归【pass】

- 依据（坞）：1440×900 与 1920×1080 下 `.foreground-dock` 高度均 **200px**，无横向溢出（`scrollWidth == clientWidth`）。
- 依据（四格）：格头 **01 / 02 / 03 / 04** 齐；动作「读文章」「看队列」「进叙事工坊」「读日报」+ 折叠按钮「折叠前景坞」全部在。
- 依据（① 托盘）：9 个源图标 + 「9 个源报错」入口在；② 打标两卡（打标引擎 / 向量引擎）与「排队 / 今日 / 连不上」状态词在。
- 依据（③ 版块）：排行条 14.0 / 13.0 / 9.0 / 6.5 / 6.0 + 「其他 7 板」。
- 依据（④ 寄信轨道）：21:00 投递口 / 23:30 末班 / 上期 · 9 板。
- 依据（console）：`agent-browser errors` 全程为空（无 error 级日志）。

## 未覆盖 / 异常

- **U-1 toast 现场文本未捕获**：success TTL 3s，点击后首查已过期。证据链（后端 message 拼装 + 前端 `notify.success(response.data?.message)` + 单测断言）齐，但缺一次现场截图；补法：等药丸再现时点一次并立刻查 `.border-l-success` 文本（同一轮只能点一次，见纪律）。
- **U-2 环境非纯净**：验收期间其它会话在真库跑测试，`completed` 由 900 → 864、`total` 972 → 936（−36），与本操作无关；本操作的 5 条重排计数独立可辨（+5 pending / −5 failed）。
- **U-3 部署时序**：`deploy-frontend.sh` 构建成功、铺盘成功，但 `start-dev.sh` 的 60s 健康窗口内后端未 `/health` 200（构建后首启 automigrate 在 load>20 下约 24s 才完成），多等约 10s 后 `/health` 200；非代码问题，仅记录。
- **F-1（R-2 已修）1920 卡名截断**：见 A-2 与文末「R-2 复验（A-2）」。修法：`.engine-head` `gap` 8→6px + `.engine-retry` `padding` 0 8px→0 4px → 身份列 55.1 → 67.09px ≥ 59.41px（富余 7.7px）；同一条预算已写进 delta spec 与 `ui-design.md`，并有单测数值守卫。

## R-2 复验（A-2）

### A-2 药丸位置与卡名完整（双视口 · R-2 复验）【pass】

- 依据（修法 · 值 → 值）：`front/app/features/home/components/HomeEngineCard.vue` — `.engine-head` `gap` **8px → 6px**；`.engine-retry` `padding` **0 8px → 0 4px**（4px 为下限，`height: 24px` 不变）；`@container engine (max-width: 149px)` 里那条 `.engine-retry { padding: 0 6px }` 覆盖**删除**（窄卡也走 4px，身份列更宽）。
- 依据（1920×1080 实测 · 探针在场）：卡内容宽 **181px**，格头 `column-gap` **6px**，药丸 `padding` **4px/4px**、药丸 **61.41 × 24px**（「失败 5」+ 12px 图标）；身份列 **67.09px**；`.engine-name` `scrollWidth 67 == clientWidth 67`（固有宽 59.41px）→ **不出现省略号**；药丸右边缘距卡片内容右界 **0px**；药丸中线与身份块 / 格头 / 头像中线差 **0 / 0 / 0px**；头像可见（40×40）。
- 依据（1440×900 实测 · 探针在场）：卡内容宽 **121px**，药丸 **30.2 × 24px**（`.engine-retry__word` computed `display: none`、`innerText` = 「5」）；身份列 **84.3px**；`.engine-name` `scrollWidth 84 == clientWidth 84` → **不出现省略号**；药丸右界距 **0px**；药丸中线与身份块 / 格头中线差 **0 / 0px**；头像按窄卡契约隐藏。
- 依据（探针撤离后回到原样）：`.engine-retry` 计数 **0**、`[data-probe]` **0**；无药丸时 1440 身份列 115px、`.engine-name` `scrollWidth == clientWidth == 115`；`01 / 02 / 03 / 04` 四格齐、坞高 **200px**、`.foreground-dock` `scrollWidth == clientWidth == 1440`；`agent-browser errors` 输出为空（无 error 级日志）。
- 依据（无副作用）：R-2 全轮**零业务请求**——`backend-go/logs/app.log` 里 `tag-queue/retry` 只有 R-1 那次 `2026/12/10 01:39:54` 与启动横幅，未新增；库内 `failed = 0` 未被改动，探针纯 DOM 合成，未造数据。
- 结论：R-1 的 F-1（1920 卡名截断）已修，A-2 由 fail 转 **pass**；阈值口径已写进 delta spec（`specs/home-pipeline-map/spec.md` 失败徽章条款 + 新 Scenario「宽卡药丸带全称不挤卡名」）与 `ui-design.md`（受影响状态表 + 横向预算一节）：1440 与 1920 两档卡名 MUST `scrollWidth <= clientWidth`。

#### 合成探针说明

库内 `failed = 0`，药丸按 `v-if` 不渲染；为在**不造数据、不发请求**的前提下量 1920 的真实列宽，本轮用纯前端探针：

1. 取 02 打标格「打标引擎」卡的 `.engine-head` **克隆一份**，插回同一卡片首位——仍在 `.home-engine-card`（`container: engine / inline-size`）内部，容器查询与真机同源；克隆保留原 `data-v-*` scoped 属性，scoped CSS 照常命中。
2. 克隆里 `append` 一个 `.engine-retry` 样式的 `<span>`（`display:inline-flex; align-items:center` 复刻 `AppButton` 外壳的盒模型），内含 `.engine-failed`（`失败` + 空格 + `5`）与 12px `size-3` svg（模拟 `mdi:refresh`）；同样补 `data-v-*` 让 scoped 规则命中。`:has(.engine-retry)` 因此生效、格头变三列——与真机布局完全一致。
3. 每档量完即移除探针节点，再查 `.engine-retry` 为 0，确认页面回到原样。
4. 截图里 02 格会出现**两行卡名**：上行带药丸的是探针行，下行是真实卡（探针把真实内容顶下去 40px，卡片 `overflow: hidden` 裁掉溢出部分，属预期，不是缺陷）。

截图：`r2-a2-1920-probe.png`（1920×1080，探针在场）、`r2-a2-1440-probe.png`（1440×900，探针在场）、`r2-full-1440.png`（1440 全量抽检，探针已撤离）。

### A-2 药丸位置与卡名完整（R-3 复验）【pass】

- 依据（1440×900 · 失败 5）：卡内容宽 **120.5px**，药丸 **30.20×24px**、文案「5」（「失败」隐藏）；身份列 **84.30px**，卡名 `scrollWidth 84 == clientWidth 84`；药丸中线与身份块 / 格头差 **0 / 0px**，右界距 **0px**；头像隐藏（0×0），`elementFromPoint` 命中药丸内 SVG。
- 依据（1920×1080 · 失败 5）：卡内容宽 **180.5px**，药丸 **61.41×24px**、文案「失败 5」；身份列 **67.09px**，卡名 `scrollWidth 67 == clientWidth 67`；药丸中线与身份块 / 格头 / 头像差 **0 / 0 / 0px**，右界距 **0px**；头像 40×40 可见，`elementFromPoint` 命中药丸。
- 依据（1920×1080 · 三位数）：探针改「失败 100」并加 `is-compact`，药丸 **44.61×24px**、可见文案「100」；身份列 **83.89px**，卡名 `scrollWidth 84 == clientWidth 84`；三项中线差 **0 / 0 / 0px**，右界距 **0px**，`elementFromPoint` 命中药丸。
- 依据（无药丸窄卡）：探针撤离后 1440 真实打标卡 `.engine-avatar` computed `display: grid`、**40×40px**，`.engine-retry` 计数 **0**；即没有药丸时不再误藏头像。
- 依据（探针说明）：在真实卡片的 `.home-engine-card` 容器内克隆 `.engine-head`，追加合成 `<span class="engine-retry">`；药丸、失败数、「失败」词与图标都带上原 `data-v-*`，确保 scoped CSS 与 `:has` / `@container` 真机同源。只写 DOM 文本与类名，不点击、不发请求、不改队列数据；三位数只改探针文本和 `is-compact`。每档量完移除，最终 `[data-r3-probe]=0`、`.engine-retry=0`。
- 结论：R-2 的 149–172px 空档与三位数截断反例已覆盖，R-3 的条件隐藏头像已复验；截图见 `r2-a2-1440-r3.png`、`r2-a2-1920-r3.png`、`r2-a2-1920-100-r3.png`。
