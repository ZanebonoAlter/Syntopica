# UI 验收报告 — fix-lane-aux-label-create-entry

> 档位：minor（ui-impact: minor）。验收方式：agent-browser 无头驱动真实页面走 版块总览 → 版块控制台 → 泳道行 ⋯ → 编辑泳道 → 右栏「辅助标签」，配合组件测试。
> 环境：静态托管产物（deploy-frontend.sh --no-restart 铺盘），`http://localhost:5100`；操作的话题 topicId=2645（版块 1974「中东地缘政治与美伊关系」的泳道「以色列内部选举」，约束列表验收前后一致，未落库）。**本轮为复验于 R-5 修复后的新构建**：页面 `performance` 里实际执行的分块是 `backend-go/frontend/_nuxt/CyFgqqDW.js`（含「搜索失败，可直接创建或修改关键词后重试」文案），不是首轮那个旧包。

### A-1 沾边结果不点选可直接创建【pass】

- 依据：`A1-fuzzy-create.png`（下拉打开、已滚到底部，末项可见）+ `A1-fuzzy-create-after-add.png`（单击一次后加进草稿的行）+ DOM 实测——输入「冲突」等 `aria-busy="false"` 后 listbox 共 **17** 项（16 条沾边结果 + 1 条创建项），首项 `内心冲突 | keyword · 1 条`，**末项 `直接创建「冲突」`**，滚到底后末项完整可见（`scrollTop=292 / scrollHeight=468 / clientHeight=176`），`lane-constraint-submit.disabled=false`，按钮中心 `(876, 292)`（`y=278..306`）。
- 依据（**单击一次就生效，mousedown→click 之间没有 focusout**）：按真人节奏「移入 → 按下 → 停 350ms → 松开」只点一次「添加」，capture 监听记到的事件序列原样为
  `["focusout:DIV", "mousedown:lane-constraint-submit", "mouseup:lane-constraint-submit", "click:lane-constraint-submit", "submit:FORM"]`
  ——唯一的 `focusout` 发生在 mousedown **之前**（那是 fill 把焦点移进输入框时，对话框容器 DIV 失焦），**mousedown 与 click 之间没有任何 focusout，下拉不再被先收起**；三次事件目标都是 `lane-constraint-submit`。结果：输入框清空、下拉收起，草稿新增一行 `冲突 新建词 | 未保存 | 必须 | 移除`，`newBadge=[false,true]`、`dirtyBadge=[false,true]`。
- 依据（键盘路径复验，两条都对）：输入「冲突」等结果返回后不按方向键直接 Enter（此时 `aria-activedescendant=null`、options=17）→ 新行 `冲突 新建词 | 未保存 | 必须 | 移除`；另一轮连按 17 次 ArrowDown 后 `aria-selected` 落在 `直接创建「冲突」`（`aria-activedescendant=v-2-16`、`activeDescText=直接创建「冲突」`），Enter 收起下拉（`term=冲突`、`expanded=false`）、再 Enter 得到同一行 `冲突 新建词 | 未保存`——都没被替换成首条「内心冲突」。
- 依据（同批修复的草稿模式按钮）：下拉展开时对 `lane-constraint-draft-mode` 同样只点一次，事件序列 `["mousedown:lane-constraint-draft-mode", "mouseup:lane-constraint-draft-mode", "click:lane-constraint-draft-mode"]`（无 focusout），按钮文案 `必须 → 偏好`、`aria-pressed true → false`，且输入框仍为 `冲突`、`listOpen=true`（下拉没被收起）；再点一次回到 `必须`。
- **首轮 fail 记录（旧构建，保留说明，不删）**：同一真人节奏单击「添加」时事件序列是 `mousedown:lane-constraint-submit → focusout:INPUT → mouseup:P → click:lane-constraint-dialog`——失焦先收起下拉，居中的弹窗从 `top=189/height=317` 变 `top=286/height=123`（面板下移 97px，按钮从 `y=278..306` 落到 `y=375`），mouseup 落点已不在按钮上，于是输入框仍是 `冲突`、没有新行，要点第二次才生效。修法是给「添加」`lane-constraint-submit`（现 `LaneConstraintDialog.vue:262`）与草稿模式按钮 `lane-constraint-draft-mode`（现 `:254`）加 `@mousedown.prevent`，本轮实测已生效。

### A-2 同名标签按选中处理，失焦后提交不标「新建词」【pass】

- 依据：`A2-same-name.png`（下拉那一拍：只有 1 项，没有创建项）+ `A2-same-name-after-add.png`（加入草稿的行）+ DOM 实测——输入与现有标签同名的「内心冲突」（`/api/topic-tags/search?q=内心冲突` 只回 id 319756 这一条），listbox 选项 `n=1`、`["内心冲突 | keyword · 1 条"]`、`hasCreateItem=false`（未追加 `直接创建「内心冲突」`），`aria-expanded=true`、`submit.disabled=false`。
- 依据（失焦后提交）：按 Tab 让输入框失焦后 `aria-expanded="false"`、`listOpen=false`（`document.activeElement` 落到 `lane-constraint-draft-mode`；按钮因弹窗缩短移到 `(876, 389)`，按新位置单击），一次单击的事件序列 `["mousedown:lane-constraint-submit", "mouseup:lane-constraint-submit", "click:lane-constraint-submit", "submit:FORM"]`；输入框清空、新增行 `内心冲突 | 未保存 | 必须 | 移除`，`newBadge=[false,false]`、`dirtyBadge=[false,true]` —— **该行没有「新建词」**，即按「选中同名标签」处理。

### A-3 弹窗展示与按钮可用性【pass】

- 依据：`A3-dialog-layout.png`（下拉开到容器底部、创建项可见）+ DOM 实测——横向溢出全部为 0：面板 `.app-dialog`（`role="dialog"`）`scrollWidth=558 / clientWidth=558`、面板内 `lane-constraint-dialog` `518/518`、`listbox` `508/508`、`form.lcd-form` `518/518`、`documentElement` 溢出 0；输入非空（`冲突`）时 `lane-constraint-submit.disabled=false`，清空输入（`term=""`）后 `disabled=true`；listbox 滚到底（`scrollTop=292 / scrollHeight=468 / clientHeight=176`，`n=17`）后末项 `直接创建「冲突」` 完整落在可视区。
- 依据（未构造项）：搜索失败态在真实页面上不好造，**本次不构造**，其创建项与提交行为以组件测试为准（见下）。

- 组件测试映射：`front/app/features/tags/components/console/LaneConstraintDialog.test.ts`（搜索中 / 搜索失败态的创建项与提交以此为准）、`front/app/features/tags/components/console/BoardComposeOverlay.correction.test.ts`、`front/app/components/ui/primitives-contract.test.ts`。

## 补充观察（不参与上述判定）

1. **全程未点「保存」**：每个场景结束都把草稿行「移除」回原样，收尾关闭弹窗与工作面（因无改动直接关闭，未弹三选一确认），工作面回到 `matrix-lane-2645` 可见的矩阵页。
2. **辅助标签约束列表复核（topicId=2645）**：验收前拉取的 JSON 与验收后拉取的 JSON **完全相等**（`identical to before: True`），内容仍是
   `{"constraints":[{"id":2,"topic_id":2645,"term":"以色列","mode":"preferred","anchor_source":"term","created_at":"2026-11-25T15:35:45+08:00","updated_at":"2026-11-25T15:35:45+08:00"}],"subject_aliases":[],"subject_terms":[]}`
   —— `updated_at` 仍等于 `created_at`，整个会话期间没有发生任何写入。
3. **浏览器清理**：`agent-browser close` 报 `✓ Browser closed`；收尾对 `chromium|agent-browser` 进程做前后快照，**pid 集合完全一致（17 → 17，无新增、无消失）**，全部属于另一会话的栈（profile `/tmp/agent-browser-chrome-e4a6b719-…`，早于本轮启动），本轮的栈已随 close 清理干净，未触碰别人的进程。
4. 截图全部按同一文件名覆盖为新构建实测：`A1-fuzzy-create.png`、`A1-fuzzy-create-after-add.png`、`A2-same-name.png`、`A2-same-name-after-add.png`、`A3-dialog-layout.png`（后两个 `*-after-add` 是「行加进草稿后」的补充证据，判定点名的三张主图在依据里一一对应）。
