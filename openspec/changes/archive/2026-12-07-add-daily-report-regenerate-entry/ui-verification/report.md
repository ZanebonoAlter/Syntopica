# UI 验证记录 · add-daily-report-regenerate-entry

环境：本机静态托管 `http://localhost:5100/`（`deploy-frontend.sh` 部署后），数据为真实本地库（2026-12-02）。
工具：agent-browser（headless Chromium）+ psql 只读查询。

### A-1 阅读页「重新生成这天」入口【pass】

- 打开 `/tags/1980/2026-12-01`，无障碍树出现 `button "重新生成这天"`（`.drm-toolbar` 内），日报正文与「LLM生态相关新闻」泳道同时可见。
- 依据：`agent-browser snapshot` 输出 `button "重新生成这天" [ref=e6]`；正文出现「英伟达发布Nemotron 4，阶跃星辰推出Step 5」。

### A-2 二次确认文案与取消【pass】

- 点击入口后出现 `heading "重新生成 2026-12-01 的日报？"`，正文「既有章节与线索会被整份覆盖，页边注与人工锚定可能错位；重跑也可能没有可见变化（候选池已变）。当天的人工改判（移除 / 加回）重建后不会回放。」（「人工改判不回放」一句是 review 后补的，红线 76 要求）。
- 点击「取消」后弹窗关闭，快照中不再出现该 heading；未观察到生成触发。
- 自动化覆盖：`DailyReportReader.regenerate.test.ts`（取消 → 零请求；文案含「当天的人工改判」）。

### A-3 控制台顶栏按选中日重生成 + 对话框预填【pass】

- 打开 `/tags/1980`，顶栏出现 `button "重生成 12/01"`（`data-testid="console-generate"`；选中日来自矩阵当前选中日期）。
- 点击后弹出既有「生成日报」对话框：日期预填 `2026-12-01`（浏览器 date 控件显示 `01/12/2026`），板块预选「生成式 AI 与大模型厂商」（当前 board，不再默认「全部板块」），下方提示「可选范围：最近 7 天（更早的标签边已按窗口回收）」。
- 依据：截图 `/tmp/console-gen.png` 与快照 `heading "生成日报"` / `textbox "截止日": 2026-12-01` / `option "全部板块"` 未选中。
- 自动化覆盖：`BoardConsoleShell.integration.test.ts`「选中历史日期后打开生成对话框：预填该选中日与当前板块」。

### A-4 12-01 LLM 生态泳道恢复【pass（真实数据）】

- 质心重算 + 重生成 2026-12-01 后，`daily_report_sections` 中 `persistent_topic_id=93` 的 section 数 = **3**（此前 0）。
- Step 5 主条目（section 10053）`lane_tier=l1_direct`、`topic_match_distance=0.0685`、标题「英伟达发布Nemotron 4，阶跃星辰推出Step 5」。
- 页面 `/tags/1980/2026-12-01` 的「LLM生态相关新闻」分组下可见该标题。

### A-5 首义修正后徽标去掉次日语义与质心即时重算【未覆盖（UI 未走到改首义动作）】

- 代码与组件测试覆盖：`BoardComposeOverlay.correction.test.ts`（徽标文案为「保存后生效」，不含「次日日报生效」——工作面草稿化后的现状）、`LaneConstraintScope.test.ts`（块头「立即生效 / 保存后生效」）、后端 `daily_report_anchor_test.go` / `daily_report_assignment_test.go`（提交后 pending=false 且质心已变）。
- 未覆盖原因：真实点击「改首义」会修改 93 号的真实锚点，当前 12-01 日报刚按新锚点重建，避免再次扰动；留待用户在实际修正时验证。

### A-6 控制台「全部板块」批量提交的二次确认【pass】

- 在控制台对话框把板块切到「全部板块」后点「开始生成」，弹出 `heading "重新生成 2026-12-01 全部板块的日报？"`，正文「将重建该日期全部板块的日报；已有日报会被整份覆盖，页边注与人工锚定可能错位，重跑也可能没有可见变化。」。
- 点「取消」后弹窗消失（snapshot 中该 heading 计数归 0），未发起生成。
- 自动化覆盖：`DailyReportGenerateDialog.test.ts`「全板块作用域不逐板判定，但按批量破坏性动作弹确认」/「全板块确认后才发起（不带 board_id）」。

### A-7 超窗日期在控制台对话框里不可选【pass（自动化覆盖）】

- 重建窗口为 7 天时，选中 8 天前的日期：「开始生成」按钮 `disabled`，对话框提示「所选日期早于窗口下界（YYYY-MM-DD），无法重建」；点击不发任何请求（不查日报列表、不调生成接口）。
- 控制台顶栏「重生成 MM/DD」同步 `disabled`，`title` 里带同一条窗口下界说明。
- 自动化覆盖：`DailyReportGenerateDialog.test.ts`「日期早于窗口时禁用提交、显示下界，且不查询或提交」/「取不到窗口天数时不设 min、不禁用提交」；`BoardConsoleShell.integration.test.ts`「顶栏按钮按窗口下界禁用」。
- 实机未单独走查（当时控制台日期轴选中的是窗口内日期）；依据为组件测试断言 + 后端 `IsDateOutsideRebuildWindow` 同口径。

### 两档视口

- 1440×900：本次截图（1280×900 视口）已确认对话框居中、按钮不溢出；`1920×1080` 未单独截图（布局为既有 dialog + 顶栏，无新增断点）。
