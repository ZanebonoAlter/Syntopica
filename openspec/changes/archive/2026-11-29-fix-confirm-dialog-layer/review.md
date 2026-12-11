# review.md — fix-confirm-dialog-layer

审查日期：2026-11-29　审查范围：制品（proposal / ui-design / design / specs/unified-dialog/spec.md / tasks / stage）+ 工作区 diff（layout-contract.ts、AppConfirmDialog.vue、两份测试、layout.md）。
实测手段：复用 `front/vitest.config.ts` 的别名与 setup，在 `/tmp` 建临时配置跑审查用例（仓库零写入）；`pnpm test:unit` 两文件 17/17 绿；`eslint` 四文件 0 error；`check-tasks-tail` / `check-standards`（362/0）/ `doc-impact verify` PASS。

---

### R-1 2026-11-29【Medium】Escape 实测连宿主一起关：与 spec 场景 2、ui-design「仍回到归档弹窗」不符
- **状态**：已采纳（本 change 如实改写制品表述；Escape 栈顶守卫另开 follow-up change）
- **位置**：
  - `front/app/components/ui/AppDialog.vue:58-66`（每个实例各自在 `document` 挂 keydown，无「只有栈顶响应」守卫）
  - `front/app/features/tags/components/DailyReportReader.vue:531-537`（阅读台 Escape guard 只看 `notesDrawerOpen || hasOpenOverlay()`，而 `overlayStack.ts` 仅由 AppDrawer / ArticlePreviewModal / ThreadRelatedEvents push，**AppDialog 不参与**）
  - 制品：`specs/unified-dialog/spec.md` 场景 2「取消 / 确认 / Escape 三条路径均可正常操作」；`ui-design.md`「取消 / Escape → 仍回到归档弹窗」；`proposal.md` Impact「取消/确认/Escape 均可正常操作」；`design.md` D4「Escape / 取消 / 确认三条路径行为不变」
- **问题**：确认弹窗抬到 9500 后「取消 / 确认」两钮可用，但按 Escape 时宿主的 Escape 监听器同样触发：在归档弹窗内按 Escape → 归档弹窗与确认弹窗**同时关闭**；在阅读台内按 Escape → 阅读层 `emit('close')` **整个阅读页退出、丢阅读位置**（阅读台源码注释写明这正是它要避免的事）。此前确认弹窗被盖住按不到，该缺陷不可达；本 change 把它变成主路径，制品却把 Escape 写成验收通过项。
- **证据**：
  - 审查用例 A（宿主 `AppDialog` 1000 + `AppConfirmDialog` 9500 叠放）：Escape 后 `hostOpen = false`；对照组点确认弹窗「取消」→ `hostOpen = true`。
  - 审查用例 B（`DailyReportReader mode="desk"` + `AppConfirmDialog`，复用 `DailyReportReader.test.ts` 的 mock）：Escape 后 `reader.emitted('close')` 长度 = 1，`pending` resolve false。
  - `grep pushOverlay front/app` → 仅 `AppDrawer.vue:77` / `ArticlePreviewModal.vue:177` / `ThreadRelatedEvents.vue:119`。
- **处置**：选建议 2（不在本 change 修）。已改：spec 场景 2 / ui-design 受影响状态表与验收映射 / proposal Impact 与 Out of Scope / design D4——如实写「按 Escape 会连同宿主一起关闭」并标为既有缺陷、不作本 change 验收项；tasks 验证表补「Escape 叠放现状」行。
- **转挂**：后续 change 需做 ① `AppDialog` 开/关接 `pushOverlay()/popOverlay()`（阅读台既有 `hasOpenOverlay()` guard 即刻生效）；② `onKeydown` 加模块级打开栈守卫（仅栈顶响应 Escape）；③ 补 `AppDialog.test.ts`「两个 AppDialog 叠放时 Escape 只关栈顶」与阅读台真实叠放用例。

### R-2 2026-11-29【Low】制品把「阅读台 `.drm-overlay` = 9000」当作现行宿主；实际阅读台是 desk 模式 `z-index: auto`
- **状态**：已修复（proposal / design / spec 场景 2 / ui-design / `layout-contract.ts:28` 注释均已改为「阅读层浮层 9100·9200；阅读台 desk 模式流内无遮罩层级」）
- **位置**：`proposal.md` Why 第 2 段；`design.md` 根因第 3 段；`specs/unified-dialog/spec.md` 场景 2；`ui-design.md` 复用组件节；`front/app/components/ui/layout-contract.ts:27` 注释；`docs/reference/standard/frontend/layout.md:111`（`readingTooltip` 行同样写「阅读台遮罩 9000」，存量表述）
- **问题**：`DailyReportReader.vue:1036` 的 9000 是 `.drm-overlay` 基规则，但 `.drm-overlay.is-desk`（`:1489-1493`）覆盖为 `position: relative; z-index: auto`；唯一挂载点 `DailyReportDeskShell.vue:178-179` 传 `mode="desk"`，`mode="overlay"`（默认值）无调用方。阅读台里真正 ≥9000 的是 `MarginNotesRail` 9100 / `ArticlePreviewModal` 9200。
- **证据**：`grep -rn "<DailyReportReader" front/app` → 仅 `DailyReportDeskShell.vue:178`；`sed -n 1489,1493p DailyReportReader.vue`。
- **影响**：不破坏修复（9500 > auto / 9100 / 9200），但 spec 场景 2 描述的是线上不存在的配置；验收若按「阅读台 9000」造场景会对不上。
- **建议**：把场景 2 改为「阅读台内（desk 模式在流内；页边注删除确认 9100、文章预览全屏 9200 等阅读层浮层之上）」，或直接以 MarginNotesRail / ArticlePreviewModal 为例；layout-contract.ts:27 注释同步。

### R-3 2026-11-29【Low】spec delta 场景 3 与主 spec 既有场景同名「层级档位单一事实源」，内容重复
- **状态**：已修复（删除场景 3，只保留归档弹窗与阅读层浮层两个场景）
- **位置**：`specs/unified-dialog/spec.md` 场景 3 ↔ `openspec/specs/unified-dialog/spec.md:53-56`
- **问题**：ADDED Requirement 内第三个 Scenario 与主 spec「浮层层级契约」下同名场景几乎逐字重复（只多了「（含确认弹窗）」），sync 后同一 capability 出现两个同名场景。
- **证据**：两处 WHEN/THEN 对照。
- **建议**：删场景 3；或改为 MODIFIED「浮层层级契约」在档位 bullet 列表追加 `confirm`（9500）一条，ADDED 只保留前两个场景。

### R-4 2026-11-29【Low】design.md 无伪代码段；D4「三条路径行为不变」掩盖了 R-1
- **状态**：已修复（D4 改为逐条交互预期，Escape 现状如实写明并标为不作验收项）
- **位置**：`design.md`「关键决策」D4
- **问题**：simple 档省略伪代码可接受，但 D4 的「不变」是相对「确认弹窗不可达」的旧状态——旧状态 Escape 同样连关两层，只是用户碰不到。写成「不变」会让读者以为三条路径都已验证。
- **建议**：D4 改成对三条路径的明确预期（取消 / 确认 / Escape 各自应发生什么），与 R-1 的处置保持一致。

### R-5 2026-11-29【Low】stage.md 只有 propose 行，implement 阶段未登记
- **状态**：已修复（补 implement 行）
- **位置**：`stage.md` 表格
- **问题**：头部 marker 已是 `stage: implement`，tasks 1.x / 2.x / 4.x 已勾、代码已在工作区，但阶段表无 implement 行且「待续：apply」。
- **建议**：补 implement 行（日期 + 完成项摘要）。

---

## 必查清单逐条结论

**1. 覆盖完整性 — 无问题（R-1 属另一维度）**
- 5 处 `useConfirm()` 调用点宿主均 ≤ 9200：`LaneArchiveDialog.vue:35` → AppDialog 1000；`BoardRadarStatusBlock.vue:111` → `BoardRadarView` → `pages/tags/index.vue` 页面级；`DailyReportTopicSection.vue:82` → 阅读台 desk（auto）/ 旧 overlay 9000，同层 `MarginNotesRail` 9100；`VendorCard.vue:50` → `SettingsWorkspace` 页面级；`useTopicNewsBackground.ts:38` → `TopicNewsBackground` → `BoardEnrichmentPanel` → `QAPanel` / `DebateSection` / `research.vue` 页面级。
- 9000–9999 手写值（`grep -rnoE "z-?[iI]ndex:..." front/app`）：`DailyReportReader.vue:1036`=9000（desk 被 auto 覆盖）、`MarginNotesRail.vue:141`=9100、`FeedActionMenu.vue:127`=9999、`AppTooltip.vue:94`=9999；取 `Z_INDEX.toast` 的：`RowActionMenu.vue:94`、`BoardRail.vue:167`、`ObservationMatrixLaneRow.vue:290`；`NotifyContainer.vue:25` `z-[9999]`。全部为菜单 / tooltip / toast，无承载 confirm 触发器的 >9500 宿主。

**2. 契约一致性 — 无问题**
- 三处同值：`layout.md:114` = 9500、`specs/unified-dialog/spec.md` = 9500、`layout-contract.ts:30` = 9500。
- `OCCUPIED_TIERS = Object.values(Z_INDEX)` 自动含 9500。实测 `nestedOverlayZ`：1000→1100、1100→1200、9000→9300、9099→9199、9100→9300、9200→9300、9300→9400、**9400→9600（原 9500，唯一变化点）**、9500→9600、9999→9999。9400 只能经「9000/9100/9200 宿主 → 9300 → 再嵌套」到达，仓内无两层嵌套调用方，无抬升回归。
- 可补（Low，未建条）：`layout-contract.test.ts`「不落在已占档位」用例的 hosts 未把 `confirm` 当宿主跑一遍。

**3. 测试是否真锁住 — 无问题（变异实测）**
- 把 `AppConfirmDialog.vue` 的 `:z-index="Z_INDEX.confirm"` 删掉后（/tmp 副本），`overlay.style.zIndex = "1000"`，新用例 `toBe(String(Z_INDEX.confirm))` 与 `> Z_INDEX.dialog` 两条都变红。✓ 不是只断常量。
- `layout-contract.test.ts`：顺序断言含 `readingFullscreen < confirm < toast`；数值锚 7 档逐一 `toBe`，与 `layout.md:109-115` 表一致。✓
- 缺口即 R-1：无叠放 Escape 用例。

**4. 遗漏的可见回归 — 见 R-1；其余无问题**
- toast：`NotifyContainer.vue:25` 容器 `pointer-events-none`（条目 `pointer-events-auto`，右上角）；确认弹窗居中 sm 档，桌面无重叠；375px 窄屏 toast 条目可能与弹窗顶部重叠（所有 AppDialog 共有，非本 change 引入，观察项）。
- 菜单：`RowActionMenu.vue:54-58` `handleSelect` 先 `close()` 再 emit，归档弹窗打开时菜单已关；`FeedActionMenu` 无 confirm 触发器。
- tooltip / 姓名 hover 卡（9999）：触发器 mouseleave 即隐，不拦确认弹窗点击。
- `AppSidebarDrawer` 1000/1001 < 9500 ✓；阅读台 guard `notesDrawerOpen` 已覆盖抽屉。
- `ArticlePreviewModal` 9200 < 9500 ✓，且它 `pushOverlay()`，阅读台 Escape guard 对其有效。

**5. 制品质量 — 尾节与 marker 齐；表述问题见 R-1 / R-2 / R-4**
- `proposal.md` 头部 `complexity: simple` / `ui-impact: minor` ✓；无域声明（纯前端工具链，可忽略）。
- `ui-design.md` 三 marker（minor / not-required / none）✓，四节齐。
- `tasks.md` 3 Review / 4 文档（`doc-impact: frontend`）/ 5 验证（表 + 命令清单）齐；命令可执行，本地实跑：两测试文件 17/17、eslint 0 error、`check-tasks-tail` PASS、`check-standards --change` 362/0、`doc-impact verify` PASS；`review-trace` 待本文件建账。
- 1.2「组件内无手写层级数字」属实（`AppConfirmDialog.vue` 仅 `Z_INDEX.confirm`）。

## 观察项（非问题）
- 工作区另有 `docs/reference/standard/frontend/interaction.md` 的无关改动（`派生` 行复算说明），不属本 change，提交时勿混入。
- `MarginNotesRail.vue:141` 手写 `:z-index="9100"` 已在 layout.md「存量迁移」登记，本 change 明示不迁，合理；但它正是「阅读层内自有确认弹窗」的现成迁移对象（改走 `useConfirm`），可作 follow-up。

---

**结论：需先修 1 条（R-1）**——要么补 AppDialog 栈顶守卫 + overlayStack 接入并加用例，要么如实改写制品中 Escape 的验收表述并登记 follow-up；R-2～R-5 为 Low，可随同顺手修。
