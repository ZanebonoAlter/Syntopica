# UI 验收报告 · rework-home-map-content-first

> 判定人：主线程（逐张看图后签署）。取证由子线程完成（`evidence.md` F 节 = 最终代码重拍 41 张 + 补拍 5 张）；**判定不在子线程产出里**。
> 验收日期：2026-12-06 · 视口 1440×900（主）+ 1920×1080（双视口）· 主题 editorial / dark · 时刻 06 / 12 / 18 / 23
> 结论：**通过**（26 条判定：25 pass / 1 未覆盖 / 0 fail）。已知不足见第三节，证据版本说明见第四节。

## 一、判定条目

### A-1 打开首页即见四阶段串行条与「下一步」区【pass】
依据：不做任何操作即见 文章→打标→版块→日报 四阶段 + 「下一步」区；证据 `a1-home-default-1440x900-12h.png`、`c-editorial-default-panorama-1440x900-12h.png`、`c-editorial-dock-collapsed-1440x900-12h.png`（折叠态 52px 摘要条）。

### A-2 第一个异常阶段被高亮且主动作是它的动作（真实数据态）【pass】
依据：`a3c-n-vs-dock-stages-1440x900.png` —— ① 文章浅告警底 + 2px 竖线 + 告警色阶段名，「下一步」区「卡在文章」+ 唯一主动作「处理订阅源」；② 打标与 ④ 日报仅竖线 + 琥珀阶段名（次要标记），③ 版块正常。

### A-3 ② 打标作为第一个异常阶段时拿主动作「处理打标」（合成快照）【pass】
依据：`a12-stage2-first-anomaly-1440x900-12h.png` —— ①③④ 无高亮，② 打标浅底 + 竖线 + 琥珀阶段名，「下一步」区「卡在打标」+ 主动作「处理打标」；顶栏「1 站需要关注」与唯一告警徽章 ③ 对应。

### A-4 点「处理打标」→ 相机近景到 ③ 打标车间 + ③ 卡打开【pass】
依据：`a12b-stage2-primary-action-focus-station3-1440x900-12h.png` —— r≈44 近景 ③，完整卡「③ 打标车间 · 打标车间」打开（因果句「卡在 ③：231 篇排队、2 在岗」），画布出现「回全景」。

### A-5 点「去添加订阅源」→ 相机近景到 ① 订阅源 + ① 卡打开【pass】
依据：`a4-inplace-focus-station1-card-1440x900-12h.png`（就地型主动作，近景 ① + 完整卡 + 「回全景」）。

### A-6 四阶段都正常时主动作是「读日报」、顶栏「全线正常」（合成快照）【pass】
依据：`a13-all-stages-normal-1440x900-12h.png` —— 四阶段均无告警、无高亮，「下一步」区「全线就绪」+ 主动作「读日报」；顶栏语义绿「全线正常」（非按钮态），地图无告警徽章；无「读取失败」。

### A-7 点顶栏「N 站需要关注」→ 相机聚焦并开站点卡【pass】
依据：`a3d-topbar-n-focus-station-card-1440x900-12h.png` —— 点击后 r≈44 近景到告警站、完整卡打开、画布出「回全景」，顶栏与卡面同框无压叠。

### A-8 顶栏 N 连续点击循环到下一个告警站并回绕【pass】
依据：只读 DOM 脚本实测（`/tmp/homeart-cycle/cycle.mjs`，不截图、不写操作）：N=4 时连续 6 次点击，打开的卡片标题依次为 ③ 打标车间 → ① 订阅源 → ② 抓取码头 → ⑧ 日报 → ③ 打标车间 → ① 订阅源，即遍历全部告警站后回绕到首站。

### A-9 聚焦后「回全景」回到默认机位【pass】
依据：`a5-return-overview-1440x900-12h.png`、`a3e-return-overview-from-topbar-focus-1440x900-12h.png` —— 相机回到 `r=160 / phi=0.47` 默认机位、「回全景」控件消失。合同只要求回到默认机位（spec「相机聚焦」条），未要求关闭站点卡；站点卡保持打开属现状，见第三节。

### A-10 ③④「看队列」开 drawer 且不跳页【pass】
依据：`a6-tag-queue-drawer-url-unchanged-1440x900-12h.png`（URL 前后均为 `/`）、`e-redline-embedding-queue-drawer-1440x900.png`（首页内嵌队列，标题「④ 向量炉 · 向量队列」，描述「手动刷新 · embedding 生成进度」——`autoRefresh=false`，不启定时器）。

### A-11 ⑨「忽略」有二次确认【pass】
依据：`a7-discovery-dialog-adopt-ignore-1440x900-12h.png`（弹窗含「采纳 / 忽略」）、`a7b-ignore-confirm-dialog-1440x900-12h.png`（点「忽略」后出确认框；取证只到确认框并点「取消」，未写入）。

### A-12 ⑨「采纳」的实际写入【未覆盖】
依据：验收只读边界禁点写操作（红线 1 + 首页只读边界），未实拍写入结果；按钮存在与弹窗形态见 `a7-discovery-dialog-adopt-ignore-1440x900-12h.png`，写入逻辑由 `front/app/features/home/components/HomeFunctionDialog.test.ts` 覆盖。

### A-13 前景坞折叠 / 展开且刷新后保持【pass】
依据：`c-editorial-dock-collapsed-1440x900-12h.png`、`c-dark-dock-collapsed-1440x900-12h.png`、`a8b-dock-collapsed-after-reload-1440x900.png`（折叠后整页重载仍折叠）、`c-dark-dock-collapsed-expand-control.png`（dark 折叠态「展开」控件 32×32，描边与图标清晰，非空 `<svg>`）。

### A-14 N 等于告警站数，且坞内每个异常阶段都至少含一个告警站【pass】
依据：`a3c-n-vs-dock-stages-1440x900.png` —— 告警徽章 ① ② ③ ⑧（4 站）↔ 顶栏 N=4；坞内异常阶段 ① 文章 / ② 打标 / ④ 日报（③ 属②、⑧ 属④，映射自洽，N 大于阶段数符合改后的合同定义）；`a12-stage2-first-anomaly-1440x900-12h.png` —— N=1 ↔ 唯一告警徽章 ③ ↔ 异常阶段 ② 打标。

### A-15 双视口 1440×900 / 1920×1080【pass】
依据：`a1-home-default-1440x900-12h.png`、`b-1920x1080-default-panorama-12h.png` —— `workspace` 用满可用宽度、无横向溢出、顶栏单行、默认机位主体带不被前景坞压住（画布宿主已扣掉前景坞）。

### A-16 与批准原型的差异说明【pass】
依据：三张状态图逐态对账 + `interaction-table.md` 六列逐行对账（原型态为规划态）。实现与原型的两处实质差异已入账：默认机位由 `r≈165 / phi≈0.32` 改为 `r=160 / phi=0.47`（R-29，为中景主体带 ≥35%）；徽章引线落点改为墙身点优先（R-30，为消除引线指向天空）。

### A-17 美术机位矩阵（近 / 中 / 远 × yaw × phi × 时刻 × 主题）【pass】
依据：`d-near44-station3-1440x900-12h.png`、`d-near26-station3-1440x900-12h.png`、`d-mid160-default-1440x900-12h.png`、`d-mid160-lowphi014-1440x900-12h.png`、`d-far330-default-1440x900-12h.png`、`d-far330-yaw022-phi032-1440x900-12h.png`、`d-far330-phi142-topdown-1440x900-12h.png`、`d-far330-default-1440x900-18h.png`、`d-station3-near44-06h-1440x900.png`、`d-station3-near44-18h-1440x900.png`、`d-station3-near44-23h-1440x900.png`、`c-dark-default-panorama-1440x900-12h.png`。

### A-18 阻断项（方块云 / 地形硬边 / 悬空物件 / ⑩ 被遮挡 / 徽章脱离）【pass】
依据：`d-far330-default-1440x900-12h.png`（云为扁片、无地形平面硬切）、`d-near26-station10-1440x900-12h.png`（⑩ 完整可见、r 精确 26.00 未触发遮挡退让）、`d-badge-near44-default-1440x900-12h.png`、`d-badge-near44-yaw-left30-1440x900-12h.png`、`d-badge-near44-yaw-right30-1440x900-12h.png`（三朝向 15 条引线终点全部落在该站墙身点，无一条进天空）、`d-near44-station4-1440x900-12h.png`（④ 线垂到炉体、⑨ 线头贴红铺屋顶）。

### A-19 中景主体带占画布高 ≥35%【pass】
依据：`d-mid160-default-1440x900-12h.png`（1440×900 展开，实测 37.0%）、`b-1920x1080-default-panorama-12h.png`（1920×1080 展开，37.2%）、`c-editorial-dock-collapsed-1440x900-12h.png`（1440×900 折叠，37.3%）；改造前为 27%。

### A-20 红线复核（不填 0 / 不写占位 / 不相加 / 不猜状态）【pass】
依据：`e-redline-station4-card-1440x900-12h.png`（因果句只在站点；卡面无字段名 / 接口名 / 占位横线）、`e-redline-embedding-queue-drawer-1440x900.png`（待处理 2 / 处理中 0 / 已完成 1205 / 失败 1 分别列出，总体进度 100% (1205/1208)，未把缺失段解释成队列已清空；打标篇数与向量标签数未相加）、`e-redline-station8-card-1440x900-12h.png`（「今天未出报（21:00 生成）」与「最近一期 2026-12-05 · 10/12 板有报」分别判断，不猜失败或无料）。

### A-21 首页只复用既有 `/api/poll`，不新开定时拉取、首屏不拉贵端点【pass】
依据：95 秒 Network 采样 4 个节拍（间隔 30–31s），每拍 `/api/poll` 紧跟 9 个轻量 GET，**除此之外无任何周期性请求**；贵端点只在手动打开 ⑨ 弹窗 / 站点卡时拉取；全程只有 GET，无 POST/PUT/PATCH/DELETE（`evidence.md` F-11；补拍批次复核首屏 14 个 GET、无写请求）。

### A-22 跳转：进叙事工坊 / 读日报 / 读文章【pass】
依据：`a10a-jump-from-boards-to-tags-1440x900.png`、`a10b-jump-daily-report-layer-1440x900.png`、`a10c-jump-reading-layer-1440x900.png`（前一轮证据，行为类；`a10b` / `a10c` 背景为旧默认机位，不影响跳转结论）。

### A-23 返回导航：有来源回上一处、无来源回默认家【pass】
依据：`a11-back-from-tags-returns-home-1440x900.png`、`a11a-tags-back-href-shows-source-search-1440x900.png`（从 `/search` 进入 `/tags` 后返回键指回来源）。

### A-24 ⑨ 聚焦只移相机、不自动打开弹窗【pass】
依据：行为由 `front/app/features/home/components/HomeMap.test.ts` 锁定（⑨ 聚焦例外用例）；取证全程三朝向近景（`d-badge-near44-default-1440x900-12h.png` 等）未出现自动弹窗，也未触发待定推荐请求。

### A-25 顶栏「叙事工坊」常驻入口图标非空【pass】
依据：`a9-topbar-workshop-icon-rendered-1440x900.png`（图标 path 长度 176，非空 `<svg>`；图标名命中本地 `iconify-subset.json`，由 `front/app/features/home/iconSubset.test.ts` 守卫）。

### A-26 性能护栏未越线【pass】
依据：`review.md` §三 代码层核对（无新增半透明层 / 加法光晕 / 每帧变材质 / 加密 `ground()` / 提高 dpr / 新增射线）+ 独立外部注入测量：新默认机位 414 draw call / 57,568 三角形，远景 426 / 57,624，近景 ③ 232 / 54,644（12:00）→ 233 / 54,646（18:00），晨昏差 +1 call / +2 三角形。

## 二、判定汇总

| 类别 | 条目 |
|---|---|
| pass | A-1 ～ A-11、A-13 ～ A-26（25 条） |
| 未覆盖 | A-12（⑨「采纳」实际写入——验收禁点写操作） |
| fail | 无 |

## 三、已知不足（不返工，已入 `review.md`）

1. **⑩ 引线终点会被前排建筑遮住**：引线终点不做几何遮挡判定（禁止新增射线）。近景聚焦 ④ 时 ⑩ 的线头（长约 8px）落在 ④ 烟囱塔顶位置，视觉上可能被读成指向 ④；徽章本体仍贴着 ⑩ 厅顶。
2. **⑥ 文章搜索（高塔）两个候选点都可能落在空中**：footprint 中心处是塔架空腔；彻底修法在 `buildCity` 取点（塔类取更低墙身比例），未做。
3. **点「回全景」不关闭站点卡**：合同只要求回到默认机位（spec「相机聚焦」条），实现保持卡片打开；如需「回全景即关卡」是新增行为，要另开 change。
4. **从新默认机位只滚轮拉远，远景构图与旧验收截图不同**（自由相机沿用新朝向，无独立远景档）；岛链在新默认朝向不明显（旧朝向已验）。
5. 12:00 / 06:00 无明显方向性落地影；正午远山 / 岛链偏淡、沙滩偏规则。
6. 徽章极端裁切（建筑仅一角入画且两个采样点都出视锥）时隐藏，不钳到画面边缘。
7. 聚焦后 `camera.zoom` 保留到「回全景」。
8. ③ 版块阶段当前永不告警（`case 3` 为死分支）；`feeds` 不随 poll 重拉，① 卡「数据截至」可能偏乐观；`animate.ts` 云漂移循环遍历空数组。
9. **性能「改前基线」无法复测**（工作区已覆盖旧代码且无测量脚本），不引用批次自报的相对节省数字。

## 四、证据版本说明

- **A–D 节旧读数已被 F 节覆盖**；`a3-topbar-global-status-*`（顶栏全局句，R-1 后该状态已不存在）已删除，`d-mid165-*` / `d-far330-yaw60-*` / `a8-dock-collapsed-*`（旧默认机位或重复）已删除。
- **未重拍的 9 张**（行为类 / 元素截图，相机无关）：`a2`、`a10a`、`a10b`、`a10c`、`a11`、`a11a`、`e-redline-*`（3 张）。其中 `a10b` / `a10c` / `e-redline-*` 的背景仍是旧默认机位的地图——它们验证的是跳转与卡面文案（行为结论不受机位影响），已逐张复核。
- **合成快照三张**（`a12` / `a12b` / `a13`）：Playwright `page.route` 只拦 GET，替换 `/api/poll`、`/api/feeds`、`/api/content-completion/overview`、`/api/daily-reports/today` 四个端点，其余照常放行真实响应；**未改产品代码、未写库**。合成态下逐项自查：无「读取失败」、无占位横线、无字段名 / 接口名泄露、未把队列当已清空、打标篇数与向量标签数未相加、日报两句分别判断。
- 取证期间**数据态漂移**：曾出现「6 站需要关注」「读取失败」与瞬时全局分支「版块有了，还没成过一次稿」，最终真实态 41 张统一在 **N=4**（告警站 ① ② ③ ⑧）。引用 N 时以 **4** 为准。
- 本轮未复测 `deviceScaleFactor=3` 的 dpr 上限（上一轮已测：drawingBuffer 2880×1384、有效像素比 2.000，结论未变）。
- 取证全程无写操作：仅折叠 / 展开、切主题（末尾改回 editorial）、点「忽略」到确认框后点「取消」、点顶栏 N / 就地型主动作 / 「回全景」、Escape、聚焦 / 滚轮 / 拖拽、整页重载。
