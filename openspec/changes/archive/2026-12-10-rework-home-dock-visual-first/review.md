# review 建账：rework-home-dock-visual-first

> 2026-12-09。complex 档强制聚焦审查（tasks 4.1）。审查档 `code-review`（只读），对象 = 数据层 + 组件层工作区改动；对照 delta spec 四条 Requirement、design D1–D9、ui-design（含 FB-4 工艺要求）；测试文件由测试线程重写后单独过了一遍（见 R-11）。主线程处置，修复由 `impl-light` 落地。

## 审查范围

- 实现：`useHomeMapData.ts` / `deriveHomeMap.ts` / `api/normalizers/homeMap.ts` / `HomeForegroundDock.vue` / `HomeDockArticles.vue` / `HomeDockTagging.vue` / `HomeEngineCard.vue` / `HomeMap.vue` / `HomeBoardRanking.vue` / `HomeDockBoards.vue` / `HomeDockReport.vue` / `HomeStepBar.vue` / `HomeDockMetricSkeleton.vue` / `AppTooltip.vue`（共享改动，其它调用方零影响）；已删 `HomeDockNextStep.vue` / `HomeDotMatrix.vue`（全仓零残留引用）。
- 不审：`scene/**`、`AppSkeleton.*`、`main.css`（别的 change 的未提交改动）。
- 红线核验：1 / 4 / 5 / 8 / 9 均未被碰；重试端点与后端路由对上；5 个图标均在本地子集。
- Scenario 兑现：17 条中 15 条 ✓、「源图标阵」「窄屏保留脚注动作」部分兑现（R-2 / R-4），修后 ✓。
- 旧能力去向：已迁移 6 项（数字进 hover、失败数→徽章、主动作→格头槽、点阵→节点浮层、状态结论只在异常态、时刻标签留在图形内）；主动退役 7 项（「下一步」区、推手行、「正文补全失败」脚注、名次 / 小数 / 档位带 / 归板率、大字数字、两个旧组件）；遗漏 0；死代码见 R-3。
- 三条真人主故事：有卡住 → 找到 primary ✗→✓（见 R-1 墨色）、没卡住 → 「读日报」实底 ✓、引擎失败 13 → 徽章真调 `POST .../retry` ✓。

## 意见

### R-1 2026-12-09【Medium】主动作实底是 accent 红不是墨色
- **状态**：已修复（`.foreground-dock` 作用域重绑 `--ui-primary` → `--color-text-primary`、`--ui-text-inverted` → `--color-text-inverted`，hover / active 走 `color-mix` 墨色 75%；共享 `AppButton` 未动；契约措辞改为「`AppButton primary sm` + 坞作用域重绑」）

### R-2 2026-12-09【Medium】瓦片容量口径三处打架（spec 27 / design Q2 36 / 实现 24）
- **状态**：已采纳（统一到 FB-4 几何：瓦片 28 + 间距 8，每行 `floor((格内宽 + 8) / 36)` × 3 行，封顶 31；spec 场景改 288px → 24 枚 + 7，design Q2 同步；测试线程报的「现有算法达不到 27」随之消解）

### R-3 2026-12-09【Medium】design D6 要求的挂载耗时实测没做（tasks 2.6）
- **状态**：已采纳（留到 7.3 实机验收顺手记首帧耗时；现网约 36 个 `AppTooltip`、满额 52；> 32ms 走单浮层退路）

### R-4 2026-12-09【Low】旧「下一步」选择器成了死代码（`NextStep` / `selectNextStep` / `nextStep()`）
- **状态**：已修复（连同唯一消费者 `STAGE_FIRST_STATION` 一起删；`globalStatus` 仍有消费者故保留；对应测试断言删）

### R-5 2026-12-09【Low】「窄屏保留脚注动作」只兑现一半：容器查询 216px 要到视口 ≤ 约 1072px 才收箭头
- **状态**：已修复（阈值 216px → 280px：1240 视口格内宽 248–271px 收、1440 视口 ≥ 298px 不收；注释写明算式）

### R-6 2026-12-09【Low】Q3「合并后 ≥ ceil(n/2) 段」无保证
- **状态**：已修复（合并阈值加保底 `kept ≥ ceil(n/2) − 1`，含「其他」达 `ceil(n/2)`；新增单测 12 版块 @ 216px → 段数 ≥ 6、Σwidth ∈ [99.5, 100.5]）

### R-7 2026-12-09【Low】「最近刷新 HH:MM」口径与站点卡不一致
- **状态**：已修复（改用 `homeStationSummary.ts` 的 `timeLabel`，`Date.parse` 口径）

### R-8 2026-12-09【Low】猜错的 token 名靠兜底才生效
- **状态**：已修复（`--color-warning-bg` / `--color-error-bg` → `-subtle`；字体：`main.css` 只有 `--font-serif`，显示层改用它、横带的 body 字体声明删除改继承；契约 FB-4 文字同步改正）

### R-9 2026-12-09【Low】① 全部源报错（卡住）时主动作错给「读文章」
- **状态**：已修复（`stageAction` case 1：告警 `view_feeds` →「看订阅源」→ 告警自带路径；`view_schedulers` 保留；补单测；契约动作表与 spec「按原因选动作」补行）

### R-10 2026-12-09【Low】tasks 文本过期（2.2「24px 瓦片 / 首字色块」、2.3「排队 N」）
- **状态**：已修复（按 FB-4 与 design D3 改写）

### R-11 2026-12-09【Low】观察项：`.dock-scroll` 未挂 `scroll-thin`；`HomeEngineCard` 每卡一个 `<section aria-label>` 多出 landmark；测试线程报的两处实现 / 契约差异
- **状态**：已修复（挂 `scroll-thin`；根节点改 `<div role="group" aria-label>`；差异① 容量见 R-2、差异② 空库优先见下）
- 空库 + 其它阶段卡住时主动作给 ①「去添加订阅源」——这是原有行为（`empty_library` 整条线在等第一个源），主线程拍板**保留并写进契约**：spec 新增场景「空库优先」、ui-design 主操作补句、`deriveHomeMap.test.ts` 补一条。

### R-12 2026-12-09【Medium】hover 浮层单行截断，多行明细不成立（实机验收 F-1）
- **状态**：已修复（根因在 Nuxt UI `UTooltip` 的 `text` prop 会渲染内层 `data-slot="text"` 的 `truncate`；`AppTooltip` 多行改走 `#content` 插槽，`whitespace-pre-line break-words`；单测 stub 补 `slots.content` 分支并加一例。二修：补丁复验发现面板仍被默认 `h-6` 钉死、文字溢出面框——`ui.content` 再补 `h-auto`；第三轮实机复验 pass：面板随内容增高 110 / 149 / 71px，文字在框内）

### R-13 2026-12-09【Low】模型短名含数字且不在 `role="img"` 容器内（实机验收 F-2）
- **状态**：已修复（`HomeEngineCard` 卡体文字块 `role="img"` + `aria-label`（卡名 / 状态 / 模型 / 排队 / 失败），失败徽章按钮留在外面；`HomeForegroundDock.test.ts` 的「三处 role=img」断言改为「四格各至少一处」）

### R-14 2026-12-09【Info】折叠瞬间偶发画布空白帧（实机验收 F-4）
- **状态**：已采纳（移交 `scene/`：坞高瞬切触发相机可视区补偿重建，归在跑的 `rework-home-scene-*` change；本 change 不动 `scene/`）

### R-15 2026-12-09【Medium】用户实机反馈：③ 横带像加载骨架、② 进度条 0 ÷ 0 画成满条、① RSS 兜底图标凑数（FB-5）
- **状态**：已修复（③ 带高 72px + 4px 圆角 + 三档 26 / 14 / 6% + 段名写在段内、删下方 hairline；② 只有真实数字才填、不可达 / 没配时空轨道 0%；① 有 icon 排前、无 icon 靠后并降到 40% 不透明度。第三轮复验 ③ ② 过、① 不过——后端把取不到 favicon 的源写成 `icon: "mdi:rss"` + `icon_source: "fallback"`，`Boolean(icon)` 误判为有图标；改为按 `iconSource !== 'fallback'` 且非 `mdi:` 判，补一例单测，第四轮复验见 `ui-verification/report.md`）

### R-16 2026-12-09【Medium】ui-review：③ 横带在两个目标视口几乎不带段名（6/7、6/8 段无名）
- **状态**：已修复（`fits()` 的 `len×12` 估算对真名 4–12 字全滤掉；改为实测段宽：≥64px 横排名 + 值、20–64px 竖排名、更窄并「其他 N」；随 FB-6「数字长在图上」改造落地，11:08 构建）

### R-17 2026-12-09【Medium】ui-review：四格墨量失衡（② 叠五重告警、底缘阶梯 10/40/60/74px）
- **状态**：已修复（卡红边改回 hairline、卡与横带撑满格视觉区同底对齐；第五轮复验量底缘）

### R-18 2026-12-09【Low】ui-review：② 空轨道 3px 满宽灰线读作分隔线
- **状态**：已修复（两端标数后它读作进度条）

### R-19 2026-12-09【Low】ui-review：③ 加载骨架 36px 与横带不同形
- **状态**：已修复（骨架段高与横带同高、② 骨架按三行卡）

### R-20 2026-12-09【Low】ui-review：状态词与动作同用下划线
- **状态**：已修复（`.dock-stage-status` 去下划线，只留告警色）

### R-21 2026-12-09【Low】ui-review 移交：① 12/31 报错按 0.5 阈值判 normal 却渲染琥珀状态行；`data-highlight` 无对应 CSS；① 浮层透出后端英文报错
- **状态**：已修复（状态行 `data-tone`：不足半数次级墨、过半琥珀、全错墨红；删无 CSS 的 `data-highlight`；浮层报错加「最近一跑报错：」前缀；翻译后端文案不在本 change，记 follow-up）

### R-22 2026-12-09【Low】第五轮复验：② 卡在 1440 下比其它三格高 9px（状态词折行）、计数行超出卡右缘 5px；③ 段名带省略号被判 fail
- **状态**：已修复（卡高固定为视觉区高 + `overflow: hidden`、模型行不折行、计数行 `minmax(0,1fr)` + `nowrap`、进度块 `stretch`；③ 的省略号是契约行为（「名字超出用省略号，不整段留空」），最宽段「生成式… 15.5」有名有值，判 pass-by-contract，不另改）

### R-23 2026-12-09【High】ui-review 复审：③ 最热段名读不全，1920 比 1440 更差（64px 横排阈值 →「开发者…」3 字）
- **状态**：已修复（`layout` 改四档：≥96px `single`、48–96px `wrap` 两行 `line-clamp: 2`、20–48px `vertical`、更窄并「其他 N」；ui-design 与 spec 统一为「最宽（最热）的段 MUST 两行内写全名与值」）；20–48px 竖排；更窄并「其他 N」；契约改为「最宽的段 MUST 两行内写全名，其余段超出省略号」，消解 spec 与 ui-design 的冲突）

### R-24 2026-12-09【Low】ui-review 复审：③ 最热段关注度值 3.8:1
- **状态**：已修复（值改 `--color-text-primary`）

### R-25 2026-12-09【Low】ui-review 复审：② 失败徽章「13 ⟳」无「失败」字样
- **状态**：已修复（徽章文案「失败 13 ⟳」，数字 `--color-error-text`）

### R-26 2026-12-09【Low】ui-review 复审：③ `role="img"` 汇总 label 吞掉段级明细
- **状态**：已修复（汇总 aria-label 追加「最热 {名} {值}」）

### R-27 2026-12-09【Low】ui-review 复审：④ 游标到 21:00 跳变 9pp
- **状态**：已修复（前段改 `8 + 44 × now / due`，到点恰好接上 52）

### R-28 2026-12-09【Low】ui-review 复审：契约三处未同步（① 状态行着色、状态词下划线、④ 左条锚点）
- **状态**：已修复（ui-design / spec 同步：① 状态行按阶段态着色、状态词无下划线、④ 左条固定在轨道起点）

### R-29 2026-12-09【High】第九轮实机 A2：主动作字色被 `.dock-action` 次级墨盖掉（dark 下白字白底 ≈1.1:1）
- **状态**：已修复（颜色规则改到 `.dock-action:not([data-home-dock-primary])`，主动作字色交回 `AppButton primary`）

### R-30 2026-12-09【Medium】第九轮实机：1440 下「失败 5」徽章把卡名挤成「打…」
- **状态**：已修复（重试片移出表头、骑在加工线右端 28px 药丸；容器查询 <220px 只留「N ⟳」，aria 仍全称；有片时状态词靠左不重叠）

### R-31 2026-12-09【Low】第九轮实机：排行条值列 auto 宽，各行条轨右端差 5px
- **状态**：已修复（值列 `inline-grid 3.5em 12px` 定宽、值右对齐）

### R-32 2026-12-09【Low】实现线程：版块卡直接用 `UTooltip` 绕开 `App*` 外壳
- **状态**：已修复（`AppTooltip` 增加 `tone="surface"` + `#content` 具名插槽，版块卡改回 `AppTooltip`；共享组件其余调用零影响，`AppTooltip.test.ts` 绿）

### R-33 2026-12-09【Medium】ui-review 终审 M-1：已出报后信仍当「现在」游标走在未走段上，邮筒只挂勾角标
- **状态**：已修复（`state = out` 时信件不再渲染、邮筒换 `mdi:mailbox-up` 小旗竖起，实墨段仍止于投递口；spec 增场景「已出报信落筒」）

### R-34 2026-12-09【Low】ui-review 终审 L-1：空闲态进度线 completed ÷ (completed + 0) 恒满条，成为卡里最亮元素
- **状态**：已修复（空闲不出进度线；spec 场景「加工线四态」与 ui-design 逐格同步；单测断言在跑 1 条 / 空闲 0 条）

### R-35 2026-12-09【Low】ui-review 终审 L-2：spec / ui-design / intent 三处口径未同步（下划线文字链、徽章「卡右上」、排行条间距）
- **状态**：已修复（spec 改「图标 + 文字的文字链」、重试片位置与窄卡口径写进 Requirement、intent 备注说明落地为加工线右端重试片、ui-design 行距按实机 20px + space-between）

### R-36 2026-12-09【Low】ui-review 终审 L-3：22:37 构建缺实机证据（1920 宽卡「失败 N ⟳」、已出报落筒、空闲无进度线）
- **状态**：已修复（第十一轮 23:16 构建补拍：1920「失败 5 ⟳」卡名 133/133、信落筒 `mailbox-up` + 实墨段 44% 对齐投递口、空闲卡 progressbar 0）

- 审毕无发现（审查范围：红线 1 / 4 / 5 / 8 / 9、AppTooltip 共享改动对其它调用方、`FeedIcon` 调用方式、图标子集、`open-queue` 接线、`localStorage` 键、折叠过渡不动画高度、FB-4「照抄原型」痕迹——手写字体 / 硬编码色值 / 文字箭头均为零）

## §7.1 测试清单（tasks 7.6）

按 `docs/reference/standard/shared/test-design.md`：永久业务测试只留 API 主线、真实 Bug 回归与本 change 明确保留的语义契约；白盒用例用完即弃。

| 文件 | 处置与理由 |
| --- | --- |
| `HomeForegroundDock.test.ts`（重写，13 例） | 保留。全部对着 delta spec Scenario：静息零数字 + 正常态无状态词（Q1）、图标阵溢出守恒（Q2）、横带合并保底（Q3）、折叠有过渡且不动画高度（Q4）、浮层零按钮 + 实例 ≤ 52（Q5）、主动作三条规则、读取失败控制列重试、失败徽章真重试接线、窄屏不丢动作、① 全报错 → 看订阅源。 |
| `HomeMap.test.ts`（迁移 + 新增） | 保留。`open-queue` 接线回归、primary 归属、两种失败徽章端点、在途禁用、成功重读 / 失败通知——API 主线。 |
| `deriveHomeMap.test.ts`（Q6 + 空库优先） | 保留。日报 AI 路由 ↔ 关注态 ↔ 顶栏 N 不变是真实回归点；空库优先是契约场景。旧「下一步」选择器断言随死代码删除。 |
| `primitives-contract.test.ts` | 保留坞组件零额度守卫（基线只降不升）；别的 change 的骨架改动未动。 |
| 白盒用例 | 实现过程中针对 class 名 / 内部函数签名的断言未留（测试线程按指令写完即删）；`dockSource` / `articlesSource` 的 `?raw` 源码断言只用于「无 `transition-all` / `@keyframes` / 高度过渡」这一条契约，保留。 |

## 备注

- `HomeMap.test.ts`「有效对账驱动停站…」在整批运行时失败过一次（`model.dynamics` 未就绪），单跑与复跑均通过——`scene/` 正被别的 change 改动的时间序抖动，不属本模块；归档前若再现则按 5.3 登记。
