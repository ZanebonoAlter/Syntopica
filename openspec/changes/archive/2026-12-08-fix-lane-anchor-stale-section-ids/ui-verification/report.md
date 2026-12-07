# UI 验证记录 · fix-lane-anchor-stale-section-ids

环境：本机静态托管 `http://localhost:5100/`（`pnpm build` 产物铺盘 + 后端重启后），数据为真实本地库。
工具：`curl` 打真实接口（同源 `/api`）+ psql 只读查询 + 前端组件/composable 用例。

> **本次没做浏览器点击走查**（见 D-1 的边界说明）：验证期间本机同时有另一个会话在跑 Nuxt 构建与 headless Chromium，`MemAvailable` 一度跌到 1.1GB、load1 在 9 上下，按 `AGENTS.md`「测试/构建不与浏览器自动化并行，树莓派不做顺手跑全量」不再叠加浏览器栈。因此**弹窗里的视觉表现**（失效节点区的排版、剔除按钮位置）以组件测试为准，**整条链路是否真的通**以真实接口端到端验证为准（B-1～B-4）。建议用户首次打开时顺手确认一下视觉。

### A-1 无失效节点时弹窗不出现失效区【pass】

- 依据（组件测试）：`LaneAnchorPickerDialog.test.ts` → 「无失效节点时提示区整块不渲染」：`droppedIds: []` 时 `[data-testid="lane-anchor-picker-dropped"]` 不存在，不出现空白区块。
- 真实数据侧证：topic 2 重设后 `GET .../anchor` 返回 `dropped_section_ids: []`，界面按空态处理。

### A-2 有失效节点时列出 id 与结论、可一键剔除【pass】

- 依据（组件测试）：同文件 → 「只列节点 id 和失效原因，一键剔除不提交，确定时才交给草稿」：条目文本恰为 `#9931` + `已随日报重生成失效`（**无标题 / 日期 / 版块**——已不可考的字段不编造，遵守 UI-4）；点「剔除失效节点」后提示「已剔除 1 个失效节点，首义范围已更新」，预勾数从 2 降到 1，**不发任何请求**（`confirm` / `update:modelValue` 均未触发，遵守 UI-2）。
- 点「确定」才把 `dropped` 交给工作面草稿。

### A-3 读取态与重试不重复渲染【pass】

- 依据（组件测试）：同文件 → 「读取中与读取失败都不在失效节点区重复渲染」：`originKind` 为 `loading` / `error` 时失效区都不存在，「读取中…」与重试按钮只在既有「首义来源」只读块（`lane-anchor-picker-origin-loading` / `lane-anchor-picker-origin-retry`），点重试只发一次 `retryOrigin`。
- 这条是主线程对实现的修正（原实现另出了一份读取态与第二个重试按钮，同一个请求两个入口）。

### A-4 保存回执说明剔除数量、草稿剔除只认后端清单【pass】

- 依据（composable 测试）：`useLaneCorrection.test.ts`，草稿里的失效 id 在提交前被剔除并提示；回执行为「重设首义 · 已剔除 N 个失效节点」；归属项命中「已被日报重生成替换」后移出草稿，二次保存不再带它。
- 反例锁定：本地没加载过的 7777 / 7788 **不会**被当成失效删掉（无「本地没见过就算没了」的启发式，design D7）。

### B-1 用户原始报错的那个请求，现在能存进去【pass】

- 依据（真实接口 + psql 只读）：改造前（同一份数据同一个请求体）：
  `PATCH /api/daily-reports/topics/2/anchor {"section_ids":[9221,9833,…(10 个有效)…,9931]}` → **HTTP 400 `{"error":"节点 9931 不存在"}`**，整单不落库。
- 改造后（本机静态托管 + 后端重启后的真实调用）：
  ```json
  {"data":{"topic_id":2,"source":"selected_sections",
    "selected_sections":[9221,9833,6337,6127,6083,6163,4421,4119,3876,3833],
    "dropped_section_ids":[9931],"override_count":3,"effective_from":"immediate"},"success":true}
  ```
  → **HTTP 200**。失效 id 被剔除并回报，其余 10 个照常聚合。
- 副作用核对（psql 只读）：`board_persistent_topics.embedding` 的 md5 **改造前后一致**（`0b9dca9e…`，同一批 10 个节点的均值，语义未变）；`centroid_pending_recompute` 已清、`centroid` 已按新口径重算；留痕追加一行 id=15，`input_summary` **只含 10 个有效 id、不含 9931**（design D4）。

### B-2 留痕只追加、历史行没被改写【pass】

- 依据（psql 只读）：话题 2 的留痕 `id=7`（2026-12-02，含 9931，**原样保留**）、`id=14`（2026-12-07 人工解封）、`id=15`（本次验证追加）。
- 整个 diff 里没有对 `topic_anchor_overrides` 的 UPDATE / DELETE；清理脚本只有 SELECT。跑前跑后行数 12 / 26 未变。

### B-3 跨版块仍然整单拒绝、与失效引用文案不混用【pass】

- 已删除节点：`PATCH /api/daily-reports/sections/9931/assignment {"topic_id":null}` → **404 `{"error":"该节点已被日报重生成替换"}`**。
- 跨版块节点：`PATCH /api/daily-reports/sections/9915/assignment {"topic_id":2}`（9915 属游戏版块，目标属中东版块）→ **400 `{"error":"目标泳道不属于当前版块"}`**。
- 两句文案不同；落库核对：9915 的 `persistent_topic_id` 仍为 2275，`section_assignment_overrides` 仍 26 行（**未落任何变更**）。

### B-4 读端点剔除悬空 id 并单列【pass】

- 依据（真实接口）：`GET /api/daily-reports/topics/2/anchor` → `section_ids` 10 个、`dropped_section_ids: []`、`source=manual`、`centroid.degraded=false`。
- 含悬空 id 的读法由后端用例覆盖（`TestAnchorReadExt_OriginSkipsDeletedTrailNodes`：留痕首个节点已删除 → `section_ids` 只留存活节点、`dropped_section_ids` 等于该 id、`anchor_origin` 落到下一个仍存在的节点）。

### C-1 存量只读盘点【pass】

- 依据（真实库，事务内跑完回滚）：`scripts/db/scan-stale-lane-section-refs.sh` 等价脚本在本地库跑通：首义留痕 `id=7` 引用已删除的 `9931`（历史行，按 D9 不改写；话题 2 的最新行已不含）；归属留痕清单为空。
- 全程 `BEGIN; … ROLLBACK;` + 脚本只有 SELECT，留痕行数跑前跑后不变。

### D-1 未覆盖项与原因【未覆盖】

- **浏览器点击走查（视觉）**：未覆盖。原因：验证期间本机同时有另一会话的 Nuxt 构建与 headless Chromium，MemAvailable 跌到 1.1GB、load1 约 9，按 AGENTS 不并行叠加浏览器栈。替代证据：A-1～A-4 的组件断言 + B-1～B-4 的真实接口端到端。**建议**：用户首次打开「挑选首义」时确认失效区排版与剔除按钮位置。
- **弹窗内失效节点的「真实数据形态」**：未覆盖。验证时的真实数据里，话题 2 的**生效留痕已不含悬空 id**（12-07 人工解封时就修正了），所以真实库打开弹窗看到的是空态（这正是 A-1 的断言）；含失效 id 的真实形态只能靠组件测试的参数化构建，不为了看一眼而故意把生产数据改坏。
- **全部节点都失效的边界**：未覆盖（`review.md` 移交 ui-review 的那条：留痕节点全部失效时，剔除后预勾集为空、「确定」直接返回，提示语与实际不符）。本次现场数据碰不到，留作后续。
