# UI 验收记录

- 变更：`add-lane-subject-terms-entry`（泳道主体词 / 别名编辑入口 + 单条可比约束字面命中）
- 验收环境：本机静态托管同源入口 `http://localhost:5100/`（后端带新代码重启 + 前端静态产物已铺 `backend-go/frontend/`），版块 3030「开发者工具与开源生态」，泳道 #2888「DeepSeek及其harness生态新闻」
- 工具：agent-browser（无头 Chromium，1440×900 默认视口）
- 日期：2026-12-09

### A-1 辅助标签与主体词弹窗读到既有主体词与别名【pass】

打开 #2888 的「辅助标签与主体词」弹窗（矩阵行头「⋯」→「编辑泳道」→ 右栏「辅助标签与主体词」），弹窗标题为「辅助标签与主体词」，约束列表两条（DeepSeek=必须、DeepSeek Harness=偏好），主体词区读到主体词 `DeepSeek` 与别名 `深度求索` / `dsh`，输入框占位为「输入一个词，如：DeepSeek」。右栏徽标显示「辅助标签与主体词 5」（2 约束 + 1 主体词 + 2 别名）。

依据：截图 `lane-2888-constraint-dialog.png`；`GET /api/daily-reports/topics/2888/constraints` 回 `subject_terms=["DeepSeek"]`、`subject_aliases=["深度求索","dsh"]`。

### A-2 四个口径 tooltip 全部可读【pass】

逐个悬停并读 DOM：`必须` → 「含这个词的内容才进这条泳道；配多条时每条都得沾」；`偏好` → 「两条泳道打平时优先选这条，不拦内容」；`主体词`区头 → 「有效标签里含任一主体词或别名，才算这条泳道的内容」；`别名`切换按钮 → 「主体词的其它写法，和主体词一样算命中」。别名说明在别名列表为空时同样挂在切换按钮上（review R-7 的修复点在真实页面上生效）。

依据：四条 tooltip 文案逐字出现在渲染后的 DOM（`document.body.innerText` 命中「含这个词的内容才进这条泳道」）。

### A-3 新增主体词进草稿、保存后出现逐行与汇总反馈【pass】

在主体词区输入「验收临时词」→「添加」：该行出现在列表且带「未保存」标记，弹窗未发任何请求；关弹窗后右栏显示「保存 · 1」。点「保存」后回执区显示「已保存 1 项」与逐项回执「新增主体词：验收临时词 · 已保存」，右栏徽标更新为「辅助标签与主体词 6」。重开弹窗：主体词区出现汇总行「近 30 天命中 12 / 可判定 14 段」，逐行徽标为 `DeepSeek`→「命中 11 段」、其余三词→「命中率低」，页面任何位置都不出现「0%」。

依据：截图 `lane-2888-subject-feedback.png`；保存后回执文本与反馈行逐字出现在 DOM。

### A-4 临时词清理后约束未被清空【pass】

移除「验收临时词」并保存，回执「移除主体词：验收临时词 · 已保存」，「保存 · 0」恢复禁用。随后读接口：约束仍是 2 条（`DeepSeek` required、`DeepSeek Harness` preferred），`margin` / `max_distance` 均为 `null`（原值），主体词回到 `["DeepSeek"]`、别名回到 `["深度求索","dsh"]`——只改主体词没有清掉约束集，也没动约束行。

依据：`GET /api/daily-reports/topics/2888/constraints` 的约束条数与覆写字段与操作前一致。

### A-5 新建泳道时填的主体词与别名同事务写入【pass】

在「新建泳道」面板展开「辅助标签与主体词」，填主体词「验收泳道词」+ 别名「验收别名」，选一个事件后「起名并创建」→ 命名为「验收临时泳道」。建成的泳道 #3005 在其「辅助标签与主体词」弹窗里直接读到主体词「验收泳道词」与别名「验收别名」，徽标显示「辅助标签与主体词 2」。`GET /api/daily-reports/topics/3005/constraints` 回 `subject_terms=["验收泳道词"]`、`subject_aliases=["验收别名"]`——主体词与泳道同一事务写入，没有「有泳道无主体词」的半成品。

依据：截图 `new-lane-subject-terms.png`；`GET /api/daily-reports/topics/3005/constraints` 的返回体。

### A-6 验收产生的临时数据已回收【pass】

验收新增的主体词「验收临时词」已从 #2888 移除（见 A-4）；验收新建的泳道 #3005「验收临时泳道」已归档（`status=archived`，可逆软归档，不吸附新内容）。库中不留验收残留数据。

依据：`SELECT id,label,status FROM board_persistent_topics WHERE id IN (2888,3005)`：#2888 `active` 且主体词/别名与操作前一致，#3005 `archived`。

## 截图清单

| 文件 | 内容 |
| --- | --- |
| `lane-2888-constraint-dialog.png` | #2888「辅助标签与主体词」弹窗：2 条约束 + 主体词 DeepSeek + 别名 深度求索/dsh |
| `lane-2888-subject-feedback.png` | 保存后的主体词区：汇总行「近 30 天命中 12 / 可判定 14 段」+ 逐行徽标 |
| `new-lane-subject-terms.png` | 新建泳道 #3005 的弹窗：主体词「验收泳道词」+ 别名「验收别名」 |
