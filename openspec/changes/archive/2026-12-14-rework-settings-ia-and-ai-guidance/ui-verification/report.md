# UI 验收报告 · rework-settings-ia-and-ai-guidance

- **判定人**：impl-light 子线程（实机取证，只读判定，不改代码）
- **判据来源**：ui-design.md 的 ### Delivery Contract A-1…A-12
- **取证环境**：临时库 syntopica_uiverify_tmp + 临时后端 :5101；真库零写入（取证前后 ai_routes / ai_route_models 行数一致）
- **取证时间**：2026-12-14 09:07–09:24 CST（临时后端 PID 118057/118086，kill 于 09:24；临时库 DROP 于 09:24；`$T`=/tmp/syntopica-rework-settings-ia-uiverify.RjvzhE 已删）
- **视口**：1440x900 / 1920x1080 / 375x812；全部合同截图 IHDR 已实测（见文末清单）

环境事实（便于复核）：临时库从真库只读 `pg_dump --data-only --column-inserts` 灌入 `ai_vendors`(4) / `ai_models`(7) / `ai_routes`(9) / `ai_route_models`(11)；前端用主线程已构建的静态产物，由 :5101 同端口出页面；`/api/ai/embedding-dimension` 回读 `{"dimension":2560,"empty":false,"model":"qwen3-embedding","rows":3}`。真库行数取证前 9/11/4/7，取证后 9/11/4/7（未变）。

### A-1 设置页三区导航 + 旧键重定向【pass】

依据：`A1-settings-three-zone-nav-1440x900.png`、`overview-settings-default-full-1440x900.png`（本轮全页抽检，页面无滚动故尺寸等于视口）、`A1-settings-narrow-default-375x812.png`、`A1-settings-narrow-drawer-375x812.png`。

1440x900：`documentElement.scrollHeight === clientHeight === 900`、`scrollWidth === clientWidth === 1440`，页面本身无纵向滚动条；`<aside>` 渲染「内容 / 订阅源 / 兴趣画像 / 页边注 / 配置 / AI 模型 / 能力路由 / 数据源与网络 / 定时与自动化 / 诊断 / 运行状态」——3 个区标题 + 8 个导航项，区标题命中 `button|a` 的计数为 0（不可点击）。375x812：`aside` 宽度 0（收进抽屉），点顶栏「切换导航」后出现 `.app-sidebar-drawer__panel`（300×812），面板内同为 3 区标题 + 8 项、区标题可点击计数 0/0/0，横向溢出 0。旧键：`?section=proxy` → 地址栏变为 `/settings?section=datasources-network&tab=proxy`，面板内容为「出站代理」；`?section=datasources` → `/settings?section=runtime-status&tab=datasource-status`，面板内容为「数据源连通状态」。

### A-2 能力路由主从分栏 + 三档分组【pass】

依据：`A2-routes-master-detail-1440x900.png`、`A2-routes-master-detail-1920x1080.png`。

1920x1080 实测：嵌套 split 的从栏（能力列表）x=304 宽 320（`--aside-min 240 / --aside-max 320` 上限生效），主栏（详情）w=1272，详情内内容块宽 980（`max-width: 980px` 生效）；1440x900 下同结构、列表与详情仍并排（见截图）。左栏 innerText 为「必填 / 缺任意一条，分析流水线整体停摆 / 向量嵌入 已配 1 / 主题提取 已配 1 / 关键 / … / 日报润色 已配 2 / 可选 / 未配置不阻断保存 / 文章总结 已配 1 / 页边注问答 已配 1 / 订阅源发现 已配 1 / 新闻总结 已配 1 / 数据分析 已配 2 / AI 生成检测 已配 1」——九条、三档分组、每项带「已配 N」。右栏是选中能力详情（头部 + 必填 + 正常 + 供血对象 + 降级链 + 添加模型）。无九条同屏平铺（列表为窄栏单行项），`/模型池/` 文本命中 false（无页面级常驻模型池条，候选模型只在「添加模型」popover 内）。

### A-3 选中态由 URL 承载【pass】

依据：`A3-routes-url-capability-selected-1440x900.png`、`A3-routes-url-invalid-falls-back-first-1440x900.png`、`A3-routes-focus-capability-alias-1440x900.png`。

点左栏「主题提取」→ 地址栏 `/settings?section=capability-routes&capability=topic_tagging`；`reload()` 后详情头部仍为「主题提取」、该列表项仍带选中态，URL 不变（刷新可还原）。`?capability=does_not_exist` → 详情回退到首项「向量嵌入」（必填 · 正常）。`?section=capability-routes&focus_capability=ai_detection` → 详情为「AI 生成检测（可选 · 正常）」，且地址栏被改写为 `…&capability=ai_detection`（别名改为选中，非滚动+脉冲）。

### A-4 添加模型 popover / 增删与调序【pass】

依据：`A4-add-model-popover-anchored-1440x900.png`、`A4-chain-added-third-model-1440x900.png`、`A4-chain-reordered-down-1440x900.png`、`A4-chain-removed-back-to-two-1440x900.png`。

「添加模型」按钮 rect x=1325,y=276,bottom=306；点开后 `.route-popover` 324×380 位于 (1092,312)，紧贴按钮下沿 6px（anchor positioning 生效）。popover 按供应商分组（heading：qwen / DeepSeek / local-qwen3-embedding-4b-Q6），5 个候选、4 个置灰：`qwen4-35b-a3b-ud-q4_k_xl 已在链中`、`deepseek-flash 已在链中`、`qwen3-embedding 不收该类型`、`…Qwen3-Embedding-4B-Q6_K.gguf 不收该类型`（disabled + 原因）。点 `deepseek-v4-pro` → 链尾新增第 3 项；点该项「上移」→ 顺序变为 `1 deepseek-flash / 2 deepseek-v4-pro / 3 qwen4…`；再点「下移」→ 回到 `1 deepseek-flash / 2 qwen4… / 3 deepseek-v4-pro`；点「移除」→ 链恢复 2 项。全程未点保存，`GET /api/ai/routes` 回读 digest_polish 仍为 `[(1,deepseek-flash),(2,qwen4-35b-a3b-ud-q4_k_xl)]`（草稿态未落库）。

### A-5 降级链拖拽排序（辅助入口）【pass】

依据：`A5-chain-drag-reorder-1440x900.png`。

用 `agent-browser drag ".chain ol > li:nth-child(2)" ".chain ol > li:nth-child(1)"` 真拖拽第 2 项（qwen4-35b-a3b-ud-q4_k_xl）到第 1 位，链顺序由 `deepseek-flash, qwen4…` 变为 `qwen4…, deepseek-flash`，截图与 DOM innerText 一致；再拖一次可复原（已复原）。注：链行 `<li draggable="true">` 整行可拖，未提供独立手柄 DOM 元素（行首有 ⣿ 握把图标作视觉提示），拖拽仍是辅助入口（上移/下移为主）。

### A-6 未配置后果块：必填警示 vs 可选中性【pass】

依据：`A6-consequence-required-alert-1440x900.png`、`A6-consequence-optional-neutral-1440x900.png`、`A6-configured-no-consequence-1440x900.png`。

移除 topic_tagging（必填）唯一绑定后：列表项显示「主题提取 未配置」，详情渲染 `.consequence` 块，计算样式 `color rgb(163,33,48)` / `background rgba(196,47,60,0.12)`（红警示），文案「触发全局暂停：打标、嵌入、翻译和 AI 判定停止领取新任务，分析类定时任务跳过。」+「文章无法提取标签…」。移除 summary（可选）唯一绑定后：同为 `.consequence` 块但 `color rgb(26,26,26)` / `background rgb(232,223,209)`（中性），文案「依次尝试备用配置，最后尝试任一已启用的模型…」，列表项为中性「未配置」。已配置的 ai_detection 详情 `hasConsequence=false`（不渲染后果块）。两者视觉权重可区分（红字红底 vs 深灰字米底）。

### A-7 清空必填能力并保存：警示可见且不拦截【pass】

依据：`A7-required-cleared-saved-alert-1440x900.png`。

topic_tagging 移除唯一模型 → 点「保存路由」→ `AppSaveStatus` 变 `.app-save-status--saved`「已保存」（未被拦截）；`PUT /api/ai/routes/topic_tagging` 200；`GET /api/ai/routes` 回读 `topic_tagging enabled=true, route_models=0`。列表项「主题提取 未配置」（`cap-item` 内的 `span.state.empty`），详情「必填 · 未配置」+ 红色后果块常驻。

### A-8 换 embedding 模型确认框 / 取消回退 / 清空不弹框【pass】

依据：`A8-embedding-confirm-dialog-1440x900.png`、`A8-embedding-confirmed-saved-1440x900.png`、`A8-embedding-cleared-saved-no-dialog-1440x900.png`。

移除 qwen3-embedding、加入 local-qwen3-embedding-4b-Q6 后保存 → 出现原生 `<dialog open> class="app-dialog …"` 宽 560（md 档），标题「更换向量模型」，三条后果逐条命中：「维度可能变化…首次调用前无法预知」「已有向量需全量重算…」「向量索引需按新维度重建…」，按钮「取消 / 确认保存」。点「取消」→ 对话框关闭、降级链回退为 `qwen3-embedding`（保存前状态），`GET /api/ai/routes` 仍为 `[(1,qwen3-embedding)]`（无 PUT 记录）。重复改绑后点「确认保存」→ `PUT /api/ai/routes/embedding` 200、`AppSaveStatus` 「已保存」、链为 `local-qwen3-embedding-4b-Q6`。清空 embedding（链空）后保存 → **不弹框**，直接「已保存」，API 回读 `embedding route_models=0`，详情转为必填警示态。

### A-9 AI 模型页：向量维度只读块 + 自动拉起开关【pass】

依据：`A9-ai-providers-dimension-toggle-1440x900.png`、`A9-ai-providers-dimension-toggle-1920x1080.png`。

`/settings?section=ai-providers` 渲染 `<section aria-label="当前向量维度">`：「2560 维」「来源模型：qwen3-embedding」「存量：3 行」+「维度由向量模型的实际输出决定，此处只读，不可配置。」；该 section 内 `input/select/textarea/[contenteditable]` 计数 0（整页 input 计数 0）；无任何维度设置控件。「自动拉起本地模型」为 `button[role="switch"][aria-checked]`，同页可见，说明文案「后端启动时，若本地模型服务无法连通…」。接口 `/api/ai/embedding-dimension` 回读与页面一致（dimension 2560 / model qwen3-embedding / rows 3）。

### A-10 诊断区四 tab 无可编辑配置控件 + 日报时刻只在定时与自动化【pass】

依据：`A10-runtime-ai-health-no-config-controls-1440x900.png`、`A10-runtime-queues-no-config-controls-1440x900.png`、`A10-runtime-schedulers-no-config-controls-1440x900.png`、`A10-runtime-datasource-status-no-config-controls-1440x900.png`、`A10-schedule-settings-daily-time-1440x900.png`。

逐 tab 实测（`?section=runtime-status&tab=…`）：`ai-health` / `queues` / `schedulers` / `datasource-status` 的 tabpanel 内 `input|select|textarea|[contenteditable=true]|[role=switch]|[role=slider]|[role=checkbox]` 计数全部为 0，`input[type=time]` 计数 0；`schedulers` tab 保留 7 个「执行」按钮（运维操作，符合 D12）；`datasource-status` 是研究数据源连通状态卡 + 只读「测试连通」按钮（D6：Key 留在配置区）。`/settings?section=schedule-settings` 才有 `input[type=time]`：「日报生成时刻」=21:00、「版块升级建议生成时刻」=06:30，与 `/api/ai/settings` 的 `daily_report_time:"21:00"` 一致。

### A-11 详情区说明文字横向排布【pass】

依据：`A11-detail-text-horizontal-1440x900.png`、`A11-detail-text-horizontal-1920x1080.png`。

以 Range 逐行测宽：供血说明 `<p>`「文章向量嵌入（语义检索）」在 1440 下单行（行宽 168px / 容器 790px），长文案「标签提取与语义操作（含版块体检评分）与文章翻译（阅读页原文 / 译文切换）」在 1440 与 1920 均为单行（行宽 490px，容器 790 / 980px）；后果块两条条目各占满一整行（758px）。详情区无「逐字竖排」挤压，两视口横向溢出均为 0。

### A-12 窄屏 375：抽屉导航 + 列表↔详情互斥往返【pass】

依据：`A12-narrow-routes-list-only-375x812.png`、`A12-narrow-routes-detail-only-375x812.png`、`A12-narrow-routes-back-to-list-375x812.png`、`A1-settings-narrow-drawer-375x812.png`。

375x812：设置侧栏 `aside` 宽 0（收进 `AppSidebarDrawer`，见 A-1 抽屉图），横向溢出 0。`/settings?section=capability-routes`：列表占满主栏 343px、详情宽 0（互斥）；点「日报润色」→ 详情占满 343px、列表宽 0，出现「返回能力列表」，URL 变为 `…&capability=digest_polish`；点「返回能力列表」→ 列表回归 343px、详情 0（往返成功，URL 仍保留 capability 参数）。各步 `scrollWidth === clientWidth`、`scrollHeight === clientHeight`。

### R-1
- mode: full
- items: A-1,A-2,A-3,A-4,A-5,A-6,A-7,A-8,A-9,A-10,A-11,A-12
- budget: ok
- shots: A1-settings-three-zone-nav-1440x900.png,A1-settings-narrow-default-375x812.png,A1-settings-narrow-drawer-375x812.png,overview-settings-default-full-1440x900.png,A2-routes-master-detail-1440x900.png,A2-routes-master-detail-1920x1080.png,A3-routes-url-capability-selected-1440x900.png,A3-routes-url-invalid-falls-back-first-1440x900.png,A3-routes-focus-capability-alias-1440x900.png,A4-add-model-popover-anchored-1440x900.png,A4-chain-added-third-model-1440x900.png,A4-chain-reordered-down-1440x900.png,A4-chain-removed-back-to-two-1440x900.png,A5-chain-drag-reorder-1440x900.png,A6-consequence-required-alert-1440x900.png,A6-consequence-optional-neutral-1440x900.png,A6-configured-no-consequence-1440x900.png,A7-required-cleared-saved-alert-1440x900.png,A8-embedding-confirm-dialog-1440x900.png,A8-embedding-confirmed-saved-1440x900.png,A8-embedding-cleared-saved-no-dialog-1440x900.png,A9-ai-providers-dimension-toggle-1440x900.png,A9-ai-providers-dimension-toggle-1920x1080.png,A10-runtime-ai-health-no-config-controls-1440x900.png,A10-runtime-queues-no-config-controls-1440x900.png,A10-runtime-schedulers-no-config-controls-1440x900.png,A10-runtime-datasource-status-no-config-controls-1440x900.png,A10-schedule-settings-daily-time-1440x900.png,A11-detail-text-horizontal-1440x900.png,A11-detail-text-horizontal-1920x1080.png,A12-narrow-routes-list-only-375x812.png,A12-narrow-routes-detail-only-375x812.png,A12-narrow-routes-back-to-list-375x812.png
- reason: 首轮全量验收
- convergence: 首轮，无历史轮次

## 复验轮（R-2）判定

> 首轮条目原样保留；以下是本轮 delta 复验后的最新判定（同 A-ID 追加，按文件行序取最新）。本轮用主线程 2026-12-14 10:43 重新部署的产物 + 临时库 / 临时后端 :5101 取证。

本轮环境事实（便于复核）：取证时间 2026-12-14 10:45–11:09 CST；临时库 `syntopica_uiverify_tmp`（从真库只读 dump 4 张 AI 配置表：vendors 4 / models 7 / routes 9 / route_models 11；真库此 schema 多出 `priority`/`strategy` 两列，为新代码已不再建模的遗留列，灌种子时按临时库列集裁掉；另补 `topic_tags` 3 行 + `topic_tag_embeddings` 3 行 2560 维种子供维度块取值）；临时后端 :5101（`go run` PID 153396/153399，进程组 153395/153399，11:09 kill，端口已无监听）；`$T`=/tmp/syntopica-rework-settings-ia-uiverify2.izLogH（已删）；临时库 11:09 DROP；真库 `ai_routes`/`ai_route_models`/`ai_models`/`ai_vendors` 取证前后均为 9/11/7/4（零写入）；`/api/ai/embedding-dimension` 回读 `{"success":true,"data":{"empty":false,"dimension":2560,"model":"qwen3-embedding","rows":3}}`。临时库里 A-6 的 digest_polish 摘空、A-8 的 embedding 换绑/清空均为真实保存（随库删除）；topic_tagging / summary 的摘空停在草稿态未落库。状态注入用 `--init-script` 打桩 `window.fetch`（延迟 / 返回空 / reject），或用 `network route --abort`；打桩脚本都在 `$T` 内随目录删除。

### A-1 设置页三区导航 + 窄屏抽屉【pass】

复验：`overview-settings-default-full-r2-1440x900.png`（IHDR 1440x900，全页抽检）、`A1-settings-narrow-default-r2-375x812.png`（375x812）、`A1-settings-narrow-drawer-r2-375x812.png`（375x812）、`A1-settings-narrow-drawer-r2-375x667.png`（375x667，标准另两档补充）。

1440x900 全页抽检同页三区 8 项、无重叠；375x812 首屏 `aside` 宽 0（收进抽屉），`documentElement.scrollWidth === clientWidth === 375`、`scrollHeight === clientHeight === 812`；点顶栏「切换导航」后 `.app-sidebar-drawer__panel` 实测 300×812（x=0），面板 innerText 为「内容 / 订阅源 / 兴趣画像 / 页边注 / 配置 / AI 模型 / 能力路由 / 数据源与网络 / 定时与自动化 / 诊断 / 运行状态」= 3 区标题 + 8 项。375x667 同抽屉实测 300×667、横向溢出 0（`docW === clientW === 375`）。

### A-2 能力路由主从分栏 + 四态【pass】

复验：`A2-routes-master-detail-r2-1440x900.png`（1440x900）、`A2-routes-master-detail-r2-1920x1080.png`（1920x1080）、`A2-routes-loading-skeleton-r2-1440x900.png`、`A2-routes-load-failed-retry-r2-1440x900.png`、`A2-routes-retry-recovered-r2-1440x900.png`（均 1440x900）。

分栏：1440 下列表栏 x=304 宽 289、详情栏 x=626 宽 790；1920 下列表栏封顶 320、详情 980（`max-width` 生效），两视口并排、页面无滚动（`docW===clientW`、`docH===clientH`）。九条分「必填 2 / 关键 1 / 可选 6」，选中「主题提取 已配 1」。**对比度（getComputedStyle 取色 + 透明底向祖先合成，WCAG 相对亮度公式）**：选中项文字 `rgb(193,47,47)` 叠在 `rgba(217,74,74,0.08)`（合成后 `rgb(247.4,233.2,228.6)`）= **4.78:1**（首轮 3.53 已修到达标）；「保存路由」按钮 `rgb(250,247,242)` / `rgb(217,74,74)`、13px = **3.91:1**，仍低于普通文字 4.5:1（U-1 的按钮部分未变）。四态：加载态左栏 9 条骨架、详情 5 行骨架；失败态左右两处 `role=alert` 文案「Failed to fetch」+ 就地「重试」；点左栏重试后九条恢复、alert 清空（无需刷新页面）。

### A-4 添加模型 popover / 思考档标签 / 未保存 / 上移【pass】

复验：`A4-add-model-popover-anchored-r2-1440x900.png`、`A4-chain-added-third-model-unsaved-r2-1440x900.png`、`A4-chain-moved-up-r2-1440x900.png`（均 1440x900）。

popover 324×380 位于 (1092,312)，触发按钮 rect bottom=306（贴下沿 6px）；分组 qwen / DeepSeek / local-qwen3-embedding-4b-Q6，候选 4 个可用、3 个置灰标「已在链中 / 不收该类型」。点 `deepseek-v4-pro` 后链变 3 行，每行都有可见「思考档」标签 + 下拉（`[aria-label="思考档（留空继承模型默认档）"]`）；工具栏出现 `role=status`「未保存」。点上移后行序由 `1 deepseek-flash / 2 qwen4-35b… / 3 deepseek-v4-pro` 变为 `1 deepseek-flash / 2 deepseek-v4-pro / 3 qwen4-35b…`（拍上移前=已加入态、上移后两张对照）。全程未保存。

### A-6 未配置后果块：必填红 / 关键琥珀 / 可选中性 / 已配不渲染【pass】

复验：`A6-required-empty-warning-r2-1440x900.png`、`A6-optional-empty-neutral-r2-1440x900.png`、`A6-critical-digest-polish-empty-r2-1440x900.png`、`A6-configured-no-consequence-r2-1440x900.png`（均 1440x900）。

关键档新证：digest_polish 两条绑定全部移除并**保存**（工具栏「已保存」；库内该 route 绑定数 0）后，列表项「日报润色 未配置」+ 2px 左竖条 `rgb(128,80,19)`；详情 `.consequence[data-tone=warning]` 前景 `rgb(128,80,19)`、底 `rgba(196,136,60,0.14)`，文案「聚类失败会导致整份日报生成失败，**不触发全局暂停**」+「单独生成线程失败时改用标签锚定…」——不暗示全局暂停。必填 topic_tagging 摘空（草稿）：列表/详情 `rgb(163,33,48)`、底 `rgba(196,47,60,0.12)`，文案「触发全局暂停…」；可选 summary 摘空（草稿）：`rgb(26,26,26)` / `rgb(232,223,209)` 中性、无左竖条；ai_detection 已配 1：`hasConsequence=false`、不渲染后果块。

### A-8 换绑确认框 / 取消回退 / 键盘 / 清空不弹框【pass】

复验：`A8-embedding-confirm-dialog-r2-1440x900.png`、`A8-confirm-dialog-keyboard-focus-r2-1440x900.png`、`A8-dialog-esc-focus-returned-r2-1440x900.png`、`A8-dialog-cancelled-chain-restored-r2-1440x900.png`、`A8-embedding-confirmed-saved-r2-1440x900.png`、`A8-embedding-cleared-saved-no-dialog-r2-1440x900.png`（均 1440x900）。

原生 `<dialog open>` 560×351（md 档）文案实测：「原模型 qwen3-embedding → 新模型 Qwen3-Embedding-4B-Q6_K.gguf」、三条后果、「取消则保持当前绑定，不保存本次改动」、按钮「取消 / 确认换绑」。键盘实测：Tab 到「确认换绑」时 `:focus-visible=true`、`outline: rgb(217,74,74) solid 2px`（截图有焦点环）；Esc 关闭对话框、链回退为 `qwen3-embedding`、工具栏回 idle。**偏差**：Esc 关闭后 `document.activeElement` 是「添加模型」按钮，不是触发保存的「保存路由」（U-4 关注的焦点回返未按预期落到触发按钮）。点「取消」：对话框关闭、链回保存前 `qwen3-embedding`、无「未保存」。清空 embedding 保存：**不弹框**，直接「已保存」，详情转「必填 · 未配置」红/琥珀警示。改绑后点「确认换绑」：`PUT /api/ai/routes/embedding` 成功、「已保存」，`GET /api/ai/routes` 回读 `embedding=[qwen3-embedding]`。

**附证（弹窗内 toast 层级）：未覆盖**——临时库没有可用版块/日报上下文（新建版块需 embedding 调用，临时库模型不可达），`/tags/1` 的生成对话框在 `targetReportExists` 之后被 `confirm()` 挂起（页面无 confirm 宿主），打桩 `/api/daily-reports/generate` 也到不了失败 toast 分支；其它弹窗内失败只走内联错误或先关框再 toast，无法同屏取证。代码侧机制正确：`front/app/components/common/NotifyContainer.vue:44-46` 用 `popover="manual"` 进 top layer（z-index 亦为 toast 档），理论上可浮在原生 dialog 与遮罩之上，但本轮无实机图。

### A-9 AI 模型页维度块四态 + 自动拉起开关【pass】

复验：`A9-ai-providers-dimension-normal-r2-1440x900.png`（1440x900）、`A9-ai-providers-dimension-normal-r2-1920x1080.png`（1920x1080）、`A9-dimension-loading-r2-1440x900.png`、`A9-dimension-empty-r2-1440x900.png`、`A9-dimension-error-r2-1440x900.png`、`A9-dimension-error-toggle-operable-r2-1440x900.png`、`A9-dimension-retry-recovered-r2-1440x900.png`（均 1440x900）。

正常态：`section[aria-label="当前向量维度"]` 文本「2560 维 / 来源模型：qwen3-embedding / 存量：3 行 / 维度由向量模型的实际输出决定，此处只读，不可配置。」，section 内输入控件计数 0。**对比度**：说明小字 `rgb(90,90,90)` 12px = **6.45:1**（首轮 3.23 已修）；维度数字 `rgb(26,26,26)` = **16.29:1**。三态：加载=骨架 +「正在读取当前向量维度…」；空=「尚未产生向量」，无错误样式、无按钮；错误=「当前向量维度暂不可用」+ 就地「重试」（`rgb(196,47,60)` 5.15:1），此时点「自动拉起本地模型」开关 `aria-checked` false→true，证明错误不阻塞页面其余操作；打桩解除后点「重试」恢复 2560/3 行。

### A-10 定时卡对齐 + 缺 Key 提示直达 + 配置/诊断分区【pass】

复验：`A10-schedule-cards-aligned-r2-1440x900.png`、`A10-datasource-missing-key-hint-r2-1440x900.png`、`A10-config-research-datasources-keys-r2-1440x900.png`、`A10-runtime-tabs-no-config-controls-r2-1440x900.png`（均 1440x900）。

两张时刻卡实测同构：图标 x=321、标题 x=353、时间框 x=321 宽 100、保存按钮 x=433 宽 46（两卡逐项相同）；顶栏副标题「设置日报与版块升级建议的自动生成时刻」覆盖两项。诊断「数据源连通状态」缺 Key 卡文案「缺少订阅 Key，去 配置 → 数据源与网络 → 研究数据源 配置」，链接 `href=/settings?section=datasources-network&tab=research-data-sources`，点击后地址栏变 `…section=datasources-network&tab=research-data-sources`；落地页只有两个 API Key 输入 + 两个「保存设置」，无「测试连通」、无「连通状态」卡（G2 配置侧补证）。诊断四 tab 可编辑控件计数：ai-health 0 / queues 0 / schedulers 0（17 个「执行」按钮，运维操作）/ datasource-status 0；四者 `input[type=time]` 均为 0。

### A-11 详情区说明文字横向排布【pass】

复验：`A11-detail-text-horizontal-r2-1440x900.png`（1440x900）、`A11-detail-text-horizontal-r2-1920x1080.png`（1920x1080）。

Range 逐行测宽：供血说明「标签提取与语义操作（含版块体检评分）与文章翻译（阅读页原文 / 译文切换）」在 1440 与 1920 均为单行（行宽 490px，容器 790 / 980px）；详情块宽 790/980、无逐字竖排、两视口横向溢出 0。

### A-12 窄屏 375 列表↔详情往返 + 三态【pass】

复验：`A12-narrow-routes-list-only-r2-375x812.png`、`A12-narrow-routes-detail-only-r2-375x812.png`、`A12-narrow-routes-back-to-list-r2-375x812.png`（375x812）、`A12-narrow-dimension-loading-r2-375x812.png`、`A12-narrow-dimension-empty-r2-375x812.png`、`A12-narrow-dimension-error-r2-375x812.png`（375x812）。

375x812：列表态 `aside` 343 / 详情 0（互斥）；点「日报润色」→ 详情占满 375、`aside` 0、「返回能力列表」`display:inline-flex`、URL 变 `…&capability=digest_polish`；点返回 → 列表 343、详情 0、选中项仍是日报润色（URL 保留 capability）。三态（维度块，375 宽）：加载骨架 / 「尚未产生向量」 / 「暂不可用 + 重试」（按钮 rect 181,390 46×27 可点），三者 section 宽 309、右沿 342，`scrollWidth === clientWidth === 375`。375x667 见 A-1 补充图。

### R-2
- mode: delta
- parent: R-1
- items: A-1,A-2,A-4,A-6,A-8,A-9,A-10,A-11,A-12
- budget: ok
- shots: A1-settings-narrow-default-r2-375x812.png,A1-settings-narrow-drawer-r2-375x812.png,A1-settings-narrow-drawer-r2-375x667.png,overview-settings-default-full-r2-1440x900.png,A2-routes-master-detail-r2-1440x900.png,A2-routes-master-detail-r2-1920x1080.png,A2-routes-loading-skeleton-r2-1440x900.png,A2-routes-load-failed-retry-r2-1440x900.png,A2-routes-retry-recovered-r2-1440x900.png,A4-add-model-popover-anchored-r2-1440x900.png,A4-chain-added-third-model-unsaved-r2-1440x900.png,A4-chain-moved-up-r2-1440x900.png,A6-required-empty-warning-r2-1440x900.png,A6-optional-empty-neutral-r2-1440x900.png,A6-critical-digest-polish-empty-r2-1440x900.png,A6-configured-no-consequence-r2-1440x900.png,A8-embedding-confirm-dialog-r2-1440x900.png,A8-confirm-dialog-keyboard-focus-r2-1440x900.png,A8-dialog-esc-focus-returned-r2-1440x900.png,A8-dialog-cancelled-chain-restored-r2-1440x900.png,A8-embedding-confirmed-saved-r2-1440x900.png,A8-embedding-cleared-saved-no-dialog-r2-1440x900.png,A9-ai-providers-dimension-normal-r2-1440x900.png,A9-ai-providers-dimension-normal-r2-1920x1080.png,A9-dimension-loading-r2-1440x900.png,A9-dimension-empty-r2-1440x900.png,A9-dimension-error-r2-1440x900.png,A9-dimension-error-toggle-operable-r2-1440x900.png,A9-dimension-retry-recovered-r2-1440x900.png,A10-schedule-cards-aligned-r2-1440x900.png,A10-datasource-missing-key-hint-r2-1440x900.png,A10-config-research-datasources-keys-r2-1440x900.png,A10-runtime-tabs-no-config-controls-r2-1440x900.png,A11-detail-text-horizontal-r2-1440x900.png,A11-detail-text-horizontal-r2-1920x1080.png,A12-narrow-routes-list-only-r2-375x812.png,A12-narrow-routes-detail-only-r2-375x812.png,A12-narrow-routes-back-to-list-r2-375x812.png,A12-narrow-dimension-loading-r2-375x812.png,A12-narrow-dimension-empty-r2-375x812.png,A12-narrow-dimension-error-r2-375x812.png
- derived-from: CapabilityListItem.vue → A-2,A-6；AIRouterCapabilityRoutes.vue → A-2,A-4,A-8；CapabilitySwimlane.vue,ThinkingLevelSelect.vue → A-4；CapabilityDetail.vue,useAIRoutes.ts → A-6,A-11；EmbeddingDimension.vue,AIProviderManagement.vue → A-9,A-12；SettingsSectionScheduleSettings.vue,SettingsSectionDatasourceStatus.vue,SettingsSectionDatasources.vue → A-10；AppDialog.vue,NotifyContainer.vue → A-8；SettingsSidebar.vue/SettingsWorkspace.vue → A-1,A-12

## 复验轮（R-3）判定

> 本轮只复验 R-2 暴露、随后修掉的两处：路由加载失败文案中文化（`useAIRoutes.ts`）与确认框 Esc 后焦点归还（`AppDialog.vue`）。产物 2026-12-14 11:23，临时库 / 临时后端 :5101。

本轮环境事实（便于复核）：取证时间 2026-12-14 11:26–11:39 CST；临时库 `syntopica_uiverify_tmp`（先 `CREATE EXTENSION vector/pg_trgm` 再起后端建表，随后按真库定义补回遗留可空列 `ai_routes.priority` / `ai_routes.strategy`，再灌真库只读 dump：vendors 4 / models 7 / routes 9 / route_models 11）；临时后端 :5101（`go run` 产物 PID 170226，进程组 170195，11:39 kill，端口已释放）；`$T`=/tmp/syntopica-rework-settings-ia-uiverify3.IkVxJT（已删）；临时库 11:39 DROP；真库 `ai_routes`/`ai_route_models`/`ai_models`/`ai_vendors` 取证前后均为 9/11/7/4（零写入）。状态注入：`--init-script` 打桩 `window.fetch`，对 `GET /api/ai/routes` 返回 `Promise.reject(new TypeError('Failed to fetch'))`（模拟断网，非 `{success:false}`），打桩脚本随 `$T` 删除。

### A-2 路由加载失败中文文案 + 重试恢复【pass】

复验：`A2-routes-load-failed-zh-r3-1440x900.png`（IHDR 1440x900）、`A2-routes-load-retry-recovered-r3-1440x900.png`（IHDR 1440x900）。

站内导航进入：从 `/settings`（默认 section）点侧栏「能力路由」→ 地址变 `/settings?section=capability-routes`，组件重新挂载后两处 `role=alert`（左栏列表区 + 右栏详情区）文案均为「加载能力路由失败，请检查网络后重试」+ 就地「重试」按钮；`document.body.innerText.includes('Failed to fetch') === false`，全页无英文错误串。打桩命中计数 `window.__routeFail.hits === 1`，证明失败来自真实网络异常分支（reject / TypeError）。解除打桩（`__routeFail.on = false`）后点右侧「重试」：两处 alert 计数归 0，左栏恢复 9 条能力项（首四项「向量嵌入 已配 1 / 主题提取 已配 1 / 日报润色 已配 2 / 文章总结 已配 1」），而 `__routeFail.hits` 仍为 1——重试请求真的走了网络，未被桩再拦。注：该恢复态截图与 `A8-cancel-focus-returned-r3-1440x900.png` 字节一致（md5 `f2f22860106fddc543d9ef0e52048517`）——两处本就是同一视图（向量嵌入 + 链 1 行 + 无 alert + 无未保存），即「恢复后的页面与失败前完全一致」。

### A-8 确认框 Esc / 取消 后焦点回触发按钮【pass】

复验：`A8-esc-focus-returned-r3-1440x900.png`（IHDR 1440x900）、`A8-cancel-focus-returned-r3-1440x900.png`（IHDR 1440x900）。

选「向量嵌入」（链 `[qwen3-embedding]`），「添加模型」加入 `Qwen3-Embedding-4B-Q6_K.gguf` 形成换绑草稿（链 2 行、工具栏 `role=status` 出现「未保存」），点「保存路由」→ 原生 `<dialog open>` 标题「更换向量模型」、按钮「✕ / 取消 / 确认换绑」。键盘路径：框内按 Tab（焦点落到「取消」）后按 **Esc** → 对话框关闭，`document.activeElement.textContent.trim()` = **「保存路由」**（`BUTTON`），`:focus-visible === true`、`outline: rgb(217, 74, 74) solid 2px`（截图上焦点环可见）；降级链回退为保存前 `[qwen3-embedding]`，`.app-save-status` 文案为空（idle，无「未保存」）。鼠标路径：重新加入同一模型再保存 → 点「取消」→ `document.activeElement.textContent.trim()` = **「保存路由」**（`BUTTON`，`:focus-visible === false`，鼠标模态不显环，符合预期）；链同样回退为 `[qwen3-embedding]`、无「未保存」。

### R-3
- mode: delta
- parent: R-2
- items: A-2,A-8
- budget: ok
- shots: A2-routes-load-failed-zh-r3-1440x900.png,A2-routes-load-retry-recovered-r3-1440x900.png,A8-esc-focus-returned-r3-1440x900.png,A8-cancel-focus-returned-r3-1440x900.png
- derived-from: useAIRoutes.ts → A-2；AppDialog.vue → A-8

## 复验轮（R-4）判定

> 本轮关终审四条件：R-7 同一次换绑的连贯证据（含保存中、失败重试）、窄屏 375×667 / 390×844 往返与有模型详情、A-9 说明字加深、A-2 两档重拍。产物 2026-12-14 13:39–13:44，临时库 / 临时后端 :5101。

本轮环境事实（便于复核）：取证窗口 13:37–13:45 CST（首张 13:39:37、末张 13:44:17，均读 PNG mtime）；临时库 `syntopica_uiverify_tmp`（先 `CREATE EXTENSION vector/pg_trgm` 再起后端建表；按真库列集补回遗留可空列 `ai_routes.priority` / `ai_routes.strategy`；灌真库只读 dump：vendors 4 / models 7 / routes 9 / route_models 11；另补 `topic_tags` 3 + `topic_tag_embeddings` 3 行 2560 维种子供维度块取值）；临时后端 :5101（`go run` PID 205606、产物 205638，进程组 205606，13:45 kill，端口已释放）；`$T`=/tmp/syntopica-rework-settings-ia-uiverify4.XS2pzx（已删）；临时库 13:45 DROP；真库 `ai_routes` / `ai_route_models` / `ai_models` / `ai_vendors` 取证前后均为 9/11/7/4（零写入，回读 embedding 仍为 `qwen3-embedding`）。状态注入用 `eval` 包装 `window.fetch`：对 `PUT /api/ai/routes/embedding` 延迟 4 秒（`__supd.delayed` 命中 1）或返回 500 `{"success":false,"error":"模拟保存失败"}`（`__supd2.hits` 命中 1），事后解桩；页面是 13:34 部署的静态产物。

### A-1 设置页三区导航 + 窄屏抽屉【pass】

复验：`A1-settings-three-zone-nav-r4-1440x900.png`（IHDR 1440x900）、`overview-settings-default-full-r4-1440x900.png`（同视口全量抽检，1440x900）、`A1-settings-narrow-drawer-r4-375x812.png`（375x812）；375x667 / 390x844 抽屉为补充。

1440x900：`documentElement.scrollHeight === clientHeight === 900`、`scrollWidth === clientWidth === 1440`，页面本身无纵向滚动条；`aside` 文本为「内容 订阅源 兴趣画像 页边注 配置 AI 模型 能力路由 数据源与网络 定时与自动化 诊断 运行状态」——3 个区标题 + 8 个导航项，区标题命中 `button|a` 计数 0（不可点击）。375x812：点「切换导航」后抽屉面板 300×812、8 个导航项，面板文本含「内容 / 配置 / 诊断」三区；`scrollWidth === clientWidth === 375`。375x667 抽屉 300×667、8 项；390x844 抽屉 312×844、8 项；三档横向溢出均为 0。旧键重定向沿用 R-1/R-2 记录（本轮未改键）。

### A-2 能力路由主从分栏【pass】

复验：`A2-routes-master-detail-r4-1440x900.png`（1440x900）、`A2-routes-master-detail-r4-1920x1080.png`（1920x1080）。

1440x900：左栏 `nav[aria-label="能力列表"]` 9 项，分组标题恰为「必填 / 关键 / 可选」，逐项「已配 N」（向量嵌入 1 / 主题提取 1 / 日报润色 2 / 文章总结 1 / 页边注问答 1 / 订阅源发现 1 / 新闻总结 1 / 数据分析 2 / AI 生成检测 1）；右栏为选中能力详情（头部「向量嵌入 必填 · 正常」+ 供血对象 + 降级链 + 添加模型）；`/模型池/` 文本命中 false；`scrollWidth === clientWidth === 1440`、`scrollHeight === clientHeight === 900`。1920x1080：嵌套 split 从栏 x=304、宽 320（`--aside-max` 上限生效），主栏宽 1640；`scrollWidth === clientWidth === 1920`。两档均为主从并排，无九条同屏平铺。

### A-8 换 embedding 同一次链路（确认 / 保存中 / 成功 / 失败重试）【fail】

复验：`A8-swap-dialog-target-r4-1440x900.png`、`A8-swap-saving-disabled-r4-1440x900.png`、`A8-swap-confirmed-chain-new-model-r4-1440x900.png`、`A8-swap-save-failed-error-visible-r4-1440x900.png`、`A8-swap-save-failed-error-persistent-r4-1440x900.png`、`A8-swap-retry-confirmed-r4-1440x900.png`、`A8-embedding-cleared-unsaved-warning-r4-1440x900.png`（均 1440x900，同一页面同一次会话按下列顺序连续完成；R-7「确认目标与成功画面不一致」本轮关闭）。

顺序与事实（13:39:37 起）：

1. 选「向量嵌入」→ 移除 `qwen3-embedding` → 添加 `Qwen3-Embedding-4B-Q6_K.gguf`（链 1 行、`role=status`「未保存」）→ 点「保存路由」：`<dialog open>` 首行「原模型 **qwen3-embedding** → 新模型 **Qwen3-Embedding-4B-Q6_K.gguf**」，三条后果（维度可能变化 / 已有向量需全量重算 / 索引需重建）齐全，按钮「取消 / 确认换绑」——**A8-swap-dialog-target**。
2. 打桩让该 PUT 延迟 4 秒（`__supd.delayed === 1`），点「确认换绑」后立即截屏：`<dialog open>` 仍在，`取消` disabled=true、`确认换绑` disabled=true 且按钮内出现 spinner，工具栏 `.app-save-status--saving` 文案「保存中…」、「保存路由」disabled=true——**A8-swap-saving-disabled**（截图落在 4 秒窗口内，未硬凑）。
3. 4 秒后 PUT 真正发出：对话框关闭，`.app-save-status--saved`「已保存」，成功通知「能力路由绑定已保存」，右栏链行只剩 `1 …/Qwen3-Embedding-4B-Q6_K.gguf local-qwen3-embedding-4b-Q6`——**A8-swap-confirmed-chain-new-model**；`GET /api/ai/routes` 回读 `embedding=[Qwen3-Embedding-4B-Q6_K.gguf]`，与框内目标一致。
4. 反向改回 `qwen3-embedding`（链 1 行）→ 保存 → 框「原模型 4B → 新模型 qwen3-embedding」→ 打桩让 PUT 返回 500 `模拟保存失败` → 确认：对话框关闭，链回退为保存前 `[4B]`，`GET` 回读仍是 4B；工具栏错误态「保存失败 · 模拟保存失败 + 重试」（错误字色 `rgb(196, 47, 60)`）——**A8-swap-save-failed-error-visible**。
   **未关的点（本轮 fail 依据）**：错误文案 rect x=1216–1288、y=93–111，「重试」按钮 rect x=1288–1334、y=88–116；右上错误通知 rect x=1252–1424、y=68–116、`pointer-events:auto`。toast 显示期间压住错误文案右侧 36px，并完整覆盖「重试」按钮；`elementFromPoint`（错误文案中心）命中的是 toast 内层 div，点「重试」会先打到 toast。toast 消失后（**A8-swap-save-failed-error-persistent**）`elementFromPoint` 回到错误文案 `SPAN`、重试可点。即错误状态本身持久可读，但「错误文案与重试入口不被提示条遮住」这一签收要求在失败瞬间不成立，根因是与 R-2 已记录的全局 toast 位置同源（`NotifyContainer` 固定 `top-[68px] right-4`）。
5. 解桩后点「保存路由」：草稿被恢复（链回到 `qwen3-embedding`），重新弹出确认框（原模型 4B → 新模型 qwen3-embedding）；点「确认换绑」放行 → 对话框关闭、「已保存」、链 `[qwen3-embedding]`——**A8-swap-retry-confirmed**；`GET` 回读 `embedding=[qwen3-embedding]`。
6. 顺手拍清空前警示（不保存）：移除唯一模型后链空、`role=status`「未保存」、列表项转「未配置」——**A8-embedding-cleared-unsaved-warning**；未点保存，随后离开页面（草稿丢弃，DB 仍为 qwen3-embedding）。

### A-9 AI 模型页：说明字加深 + 维度只读块【pass】

复验：`A9-ai-providers-dimension-toggle-r4-1440x900.png`、`A9-ai-providers-dimension-toggle-r4-1920x1080.png`。

`getComputedStyle` 读「后端启动时，若本地模型服务无法连通…请确保命令可信。」（`AIProviderManagement.vue:242–244`）：`color: rgb(90, 90, 90)`（#5a5a5a）、12px；向上取实际底色 `rgb(250, 247, 242)`（#faf7f2）。按 WCAG 相对亮度公式算得 **6.45:1**（旧值 `#8a8a8a` 为 3.23:1），≥4.5:1；1440 与 1920 两档实测同值。维度块（`section[aria-label="当前向量维度"]`）文本「2560 维 来源模型：qwen3-embedding 存量：3 行 维度由向量模型的实际输出决定，此处只读，不可配置。」；该组件（`EmbeddingDimension.vue`）无 `input/select/textarea/contenteditable`，画面亦无输入控件；「自动拉起本地模型」开关同页可见。1440 `scrollWidth===clientWidth===1440`、`scrollHeight===clientHeight===900`；1920 `scrollWidth===clientWidth===1920`。

### A-12 窄屏列表↔详情往返 + 有模型详情【pass】

复验：`A12-narrow-667-list-r4-375x667.png`、`A12-narrow-667-detail-with-models-r4-375x667.png`、`A12-narrow-667-back-to-list-r4-375x667.png`、`A12-narrow-844-list-r4-390x844.png`、`A12-narrow-844-detail-with-models-r4-390x844.png`、`A12-narrow-844-back-to-list-r4-390x844.png`、`A12-narrow-detail-thinking-label-unsaved-r4-375x812.png`（375x812 必验视口）。

375×667：列表态能力列表宽 343、9 项；点「日报润色」→ URL `…&capability=digest_polish`，详情占满（列表宽 0），链 2 行「1 deepseek-flash DeepSeek 思考： 关闭 / 2 qwen4-35b-a3b-ud-q4_k_xl qwen 思考： 继承」，上移/下移/移除均在视口内（右沿 ≤ 375，`outside=[]`）；点「返回能力列表」→ 列表回归 343、9 项、选中仍是日报润色。全程 `scrollWidth === clientWidth === 375`、`scrollHeight === clientHeight === 667`。

390×844：同一步骤，列表宽 358、详情链 2 行同样带「思考：」，往返后列表 358、9 项；`scrollWidth === clientWidth === 390`、`scrollHeight === clientHeight === 844`。

375×812（有模型 + 草稿）：选「日报润色」（已有 2 个模型）→「添加模型」加入 `deepseek-v4-pro`（不保存）→ 链 3 行、每行「思考：」标签 + 上移/下移/移除（32×32，x 182–286、y 411–527，全在视口内），工具栏右上「未保存」；链容器 343×253（x16–359），`documentElement.scrollWidth === clientWidth === 375`、`scrollHeight === clientHeight === 812`，无横向溢出。

### R-4
- mode: delta
- parent: R-3
- items: A-1,A-2,A-8,A-9,A-12
- budget: ok
- shots: A8-swap-dialog-target-r4-1440x900.png,A8-swap-saving-disabled-r4-1440x900.png,A8-swap-confirmed-chain-new-model-r4-1440x900.png,A8-swap-save-failed-error-visible-r4-1440x900.png,A8-swap-save-failed-error-persistent-r4-1440x900.png,A8-swap-retry-confirmed-r4-1440x900.png,A8-embedding-cleared-unsaved-warning-r4-1440x900.png,A9-ai-providers-dimension-toggle-r4-1440x900.png,A9-ai-providers-dimension-toggle-r4-1920x1080.png,A2-routes-master-detail-r4-1440x900.png,A2-routes-master-detail-r4-1920x1080.png,overview-settings-default-full-r4-1440x900.png,A1-settings-three-zone-nav-r4-1440x900.png,A12-narrow-detail-thinking-label-unsaved-r4-375x812.png,A1-settings-narrow-drawer-r4-375x812.png,A12-narrow-667-list-r4-375x667.png,A12-narrow-667-detail-with-models-r4-375x667.png,A12-narrow-667-back-to-list-r4-375x667.png,A1-settings-narrow-drawer-r4-375x667.png,A12-narrow-844-list-r4-390x844.png,A12-narrow-844-detail-with-models-r4-390x844.png,A12-narrow-844-back-to-list-r4-390x844.png,A1-settings-narrow-drawer-r4-390x844.png
- derived-from: AIProviderManagement.vue → A-9；AIRouterCapabilityRoutes.vue → A-2,A-8；CapabilitySwimlane.vue,ThinkingLevelSelect.vue → A-12；SettingsSidebar.vue,SettingsWorkspace.vue → A-1

## 复验轮（R-5）判定

> 本轮只复验 R-4 判 fail 的 A-8：保存失败的错误文案与「重试」改为独占工具栏第二行，避开右上通知条。产物 2026-12-14 13:54（静态产物 CSS 含 `.toolbar-error[data-v-54000983]{flex-basis:100%;order:1}`），临时库 / 临时后端 :5101。

本轮环境事实（便于复核）：取证窗口 14:03:18–14:07:25 CST（读 PNG mtime：失败画面 14:03:18、重试确认框 14:05:33、重试成功 14:06:33、375 补充 14:07:25）；临时库 `syntopica_uiverify_tmp`（先 `CREATE EXTENSION vector/pg_trgm` 再起后端建表；按真库列集补回遗留可空列 `ai_routes.priority` / `ai_routes.strategy`；灌真库只读 dump：vendors 4 / models 7 / routes 9 / route_models 11）；临时后端 :5101（`go run`，进程组 217734，14:08 kill，端口已释放）；`$T`=/tmp/syntopica-rework-settings-ia-uiverify5.MUJDLs（已删）；临时库 14:08 DROP；真库 `ai_vendors`/`ai_models`/`ai_routes`/`ai_route_models` 取证前后均为 4/7/9/11（零写入，回读 embedding 仍为 `qwen3-embedding`）。状态注入用 `eval` 包装 `window.fetch`：仅当 `__failNextPut` 为真时对 `PUT /api/ai/routes/embedding` 返回 500 `{"success":false,"error":"模拟保存失败"}` 并立即把标志置假（其余请求走原生 fetch，重试可成功）；`__toastAt` 由 MutationObserver 记录通知挂载时刻，用于核对点击发生在通知条 5 秒存续期内。

### A-8 换 embedding 保存失败：错误行/重试在通知条存续期内可见可点【pass】

复验：`A8-save-failed-error-row-beside-toast-r5-1440x900.png`（IHDR 1440x900；画面右上通知条「模拟保存失败」与第二行「保存失败 · 模拟保存失败 重试」同框）、`A8-retry-during-toast-confirm-dialog-r5-1440x900.png`（1440x900；通知条仍在 + 确认框重新弹出）、`A8-retry-succeeded-r5-1440x900.png`（1440x900；「已保存」+ 链 `Qwen3-Embedding-4B-Q6_K.gguf`）、`A8-narrow-save-failed-error-row-r5-375x812.png`（375x812，补充）。

1440×900 实测（通知条挂载后 290ms、确认框已从 DOM 移除时采样）：通知条 rect x=1252–1424 / y=68–116（172×48，`pointer-events:auto`，文案「模拟保存失败」）；错误状态整行 rect x=304–1416 / y=126–153（1112×28，class `app-save-status app-save-status--error toolbar-error`，文案「保存失败 · 模拟保存失败 重试」）；错误文案 x=356–428 / y=130–148，「重试」x=428–474 / y=126–153、中心 (451,140)。**错误文案与通知条、重试与通知条均不相交**（区间相交判定两者 false）；`document.elementFromPoint(451,140)` 命中 `BUTTON[save-status-retry]`（`retry.contains(hit)` 为真），通知条存续期间重试未被遮挡。首行只剩标题与「保存路由」：h1 x=304–376 / y=88–115、「保存路由」x=1344–1416 / y=88–116，错误行整体在第二行（`status.y=126 > h1.bottom=115`，`flex-basis:100%` 宽 1112），错误态不占首行。

重试链路（同一次失败的同一条通知）：在通知条挂载后 **355ms**（点击事件在页面内记录 `__retryToastAge=355`）真实点击「重试」→ 点击后 407ms 通知条仍在（`toastPresentAtCheck=true`），确认框重新弹出，目标为「原模型 qwen3-embedding → 新模型 Qwen3-Embedding-4B-Q6_K.gguf」（草稿恢复，`A8-retry-during-toast-confirm-dialog-r5-1440x900.png`）；再点「确认换绑」（打桩标志已复位，真实 PUT）→「已保存」、链只剩 `1 …/Qwen3-Embedding-4B-Q6_K.gguf local-qwen3-embedding-4b-Q6`；`curl --noproxy '*' GET /api/ai/routes` 回读 `embedding=["/home/zanebono/.syntopica/models/Qwen3-Embedding-4B-Q6_K.gguf"]`，与框内目标一致。

375×812 补充（不参与契约判定）：通知条 rect x=187–359 / y=68–116；错误文案 x=68–140 / y=122–140，「重试」x=140–186 / y=118–145、中心 (163,132)，`elementFromPoint` 命中 `BUTTON[save-status-retry]`；错误行与通知条**不相交**（纵向 2px 间隙），通知条存续期内**未被遮住**、重试可点（`A8-narrow-save-failed-error-row-r5-375x812.png` 可见两者同框）。

### R-5
- mode: delta
- parent: R-4
- items: A-8
- budget: ok
- shots: A8-save-failed-error-row-beside-toast-r5-1440x900.png,A8-retry-during-toast-confirm-dialog-r5-1440x900.png,A8-retry-succeeded-r5-1440x900.png,A8-narrow-save-failed-error-row-r5-375x812.png
- derived-from: AIRouterCapabilityRoutes.vue → A-8

## 与批准原型的差异说明

对照文件：`proto-capability-routes-1440x900.png`、`proto-ai-providers-1440x900.png`（`file://` 打开 `ui-prototype/index.html`，非合同证据）。

**重大差异：无。** 信息架构（三区 8 项导航、能力路由主从分栏、AI 模型页结构）、主流程（点选能力 → 详情 → 添加模型 popover → 调序 → 保存；换 embedding 弹确认框）、布局模式（全高 split + 嵌套 split + 窄屏抽屉/互斥线性化）与原型一致。

次要差异（逐项）：

1. **关键档说明文案**：合同/原型写「缺了日报**生成不出来**，其余不受影响」，实现为「缺了日报**生成失败**，其余不受影响」（`front/app/features/ai/composables/useAIRoutes.ts:23`，同文件测试 `AIRouterCapabilityRoutes.test.ts:147` 已按实缩短语断言）。语义未变、未写成「全局暂停」，但文案与合同表述不完全逐字一致。
2. 侧栏导航项带图标（原型纯文字）。
3. 顶栏（masthead）显示当前 section 标题 + 副标题 + 返回首页按钮（原型固定「设置」标题）。
4. 降级链内思考档为下拉按钮（显示「关闭 / 继承 / …」），原型该列是「—」占位。
5. `AppSaveStatus` 在「未改动」时不显示文案；原型显式写「未改动」。
6. 链行动作为图标按钮（↑ ↓ ✕）+ 行首 ⣿ 握把；原型是「上移 / 下移 / 移除」文字按钮。原型工具条（向量维度四态 / 模拟保存失败 / URL 回显 / 切换主题）在产品中不存在——符合原型说明。

**R-2 补充**

1. **成功 toast 盖住工具栏操作**：保存成功 toast 出现在 `top-[68px] right-4`，与工具栏右上「保存路由」按钮重叠（`A6-critical-digest-polish-empty-r2-1440x900.png` 可见 toast 遮住按钮右半），toast 存续期间无法再点保存。属工艺细节，不影响契约判定。
2. **路由加载失败文案未本地化**：`A2-routes-load-failed-retry-r2-1440x900.png` 两处 alert 显示英文「Failed to fetch」，与全站中文文案不一致。
3. **确认框 Esc 后的焦点回返对象**：实测回到「添加模型」而非触发按钮「保存路由」（详见 A-8 依据），键盘用户需再走一步。
4. 关键档未配置用琥珀警示（`#805013` 文字 / `rgba(196,136,60,0.14)` 底）+ 2px 左竖条，与必填红、可选中性三档可区分；合同只写了必填红 / 可选中性，此为「关键」档的延伸实现，记录备查（文案已明说不触发全局暂停）。
5. 窄屏详情仍有两级「能力路由」标题（masthead + 页内 h1），与首轮差异 3 同源，本轮未变。

**R-4 补充**

1. **错误通知压住错误文案与重试入口（新，Medium）**：`A8-swap-save-failed-error-visible-r4-1440x900.png` 里 `notify-container`（`top-[68px] right-4`）与工具栏 `AppSaveStatus` 同一水平带：错误文案 x=1216–1288 被 toast（x=1252 起）压住右半，「重试」按钮 x=1288–1334 完整落在 toast 内，且 toast 内层 `pointer-events:auto` 会拦截点击（`elementFromPoint` 命中 toast 而非按钮）。toast 消失后（`A8-swap-save-failed-error-persistent-r4-1440x900.png`）错误与重试完整可见可点。与 R-2 已记录的「成功 toast 盖住保存路由按钮」同源（全局 toast 位置），但这次压到的是失败恢复入口；建议把 `NotifyContainer` 下移或让工具栏在窄宽度换行，属全局位置问题，按用户既有裁定处置。
2. 其余与原型差异沿用前轮，本轮未发现新的信息架构 / 主流程 / 布局模式差异。

## 已知限制

- 临时库的 `topic_tag_embeddings` 是自建种子（3 行，model/dimension 取真库同款 `qwen3-embedding` / 2560），真库存量 37402 行未复制（避免把向量数据搬进临时库）；A-9 的「存量：3 行」因此是种子规模，维度与来源模型口径与真库一致。
- A-7 / A-8 在临时库上真实写入（topic_tagging、embedding 被置空），随临时库删除；真库 `ai_routes` / `ai_route_models` / `ai_vendors` / `ai_models` 行数取证前后分别为 9/11/4/7 与 9/11/4/7，零写入。
- 临时后端首次启动因临时库缺 `vector` 扩展建表失败，补 `CREATE EXTENSION vector/pg_trgm` 后重启成功；未影响任何判定项。
- AI 健康面板显示「未就绪」（临时库无模型可达性/探测数据），与合同无关，未纳入判据。
- 拖拽仅验证「整行 draggable」路径（实现无独立手柄元素），CLI 原生 drag 成功；键盘/触屏拖拽未验（属于辅助入口，主入口为上移/下移按钮，已验）。
- 主按钮（「保存路由」/「确认换绑」）白字压在 `#d94a4a` 上为 **3.91:1**，低于普通文字 4.5:1——属全局主题 token，用户已裁定本 change 不改、另开 change 处理。成功 toast（`top-[68px] right-4`）会短暂盖住右上「保存路由」按钮，属全局 toast 位置，记录备查（R-3 复核仍存在）。

## 截图 IHDR 实测（文件名 → 实际像素）

| 文件 | IHDR |
| --- | --- |
| A1-settings-three-zone-nav-1440x900.png | 1440x900 |
| overview-settings-default-full-1440x900.png | 1440x900 |
| A1-settings-narrow-default-375x812.png | 375x812 |
| A1-settings-narrow-drawer-375x812.png | 375x812 |
| A2-routes-master-detail-1440x900.png | 1440x900 |
| A2-routes-master-detail-1920x1080.png | 1920x1080 |
| A3-routes-url-capability-selected-1440x900.png | 1440x900 |
| A3-routes-url-invalid-falls-back-first-1440x900.png | 1440x900 |
| A3-routes-focus-capability-alias-1440x900.png | 1440x900 |
| A4-add-model-popover-anchored-1440x900.png | 1440x900 |
| A4-chain-added-third-model-1440x900.png | 1440x900 |
| A4-chain-reordered-down-1440x900.png | 1440x900 |
| A4-chain-removed-back-to-two-1440x900.png | 1440x900 |
| A5-chain-drag-reorder-1440x900.png | 1440x900 |
| A6-consequence-required-alert-1440x900.png | 1440x900 |
| A6-consequence-optional-neutral-1440x900.png | 1440x900 |
| A6-configured-no-consequence-1440x900.png | 1440x900 |
| A7-required-cleared-saved-alert-1440x900.png | 1440x900 |
| A8-embedding-confirm-dialog-1440x900.png | 1440x900 |
| A8-embedding-confirmed-saved-1440x900.png | 1440x900 |
| A8-embedding-cleared-saved-no-dialog-1440x900.png | 1440x900 |
| A9-ai-providers-dimension-toggle-1440x900.png | 1440x900 |
| A9-ai-providers-dimension-toggle-1920x1080.png | 1920x1080 |
| A10-runtime-ai-health-no-config-controls-1440x900.png | 1440x900 |
| A10-runtime-queues-no-config-controls-1440x900.png | 1440x900 |
| A10-runtime-schedulers-no-config-controls-1440x900.png | 1440x900 |
| A10-runtime-datasource-status-no-config-controls-1440x900.png | 1440x900 |
| A10-schedule-settings-daily-time-1440x900.png | 1440x900 |
| A11-detail-text-horizontal-1440x900.png | 1440x900 |
| A11-detail-text-horizontal-1920x1080.png | 1920x1080 |
| A12-narrow-routes-list-only-375x812.png | 375x812 |
| A12-narrow-routes-detail-only-375x812.png | 375x812 |
| A12-narrow-routes-back-to-list-375x812.png | 375x812 |
| A1-settings-narrow-default-r2-375x812.png | 375x812 |
| A1-settings-narrow-drawer-r2-375x667.png | 375x667 |
| A1-settings-narrow-drawer-r2-375x812.png | 375x812 |
| A10-config-research-datasources-keys-r2-1440x900.png | 1440x900 |
| A10-datasource-missing-key-hint-r2-1440x900.png | 1440x900 |
| A10-runtime-tabs-no-config-controls-r2-1440x900.png | 1440x900 |
| A10-schedule-cards-aligned-r2-1440x900.png | 1440x900 |
| A11-detail-text-horizontal-r2-1440x900.png | 1440x900 |
| A11-detail-text-horizontal-r2-1920x1080.png | 1920x1080 |
| A12-narrow-dimension-empty-r2-375x812.png | 375x812 |
| A12-narrow-dimension-error-r2-375x812.png | 375x812 |
| A12-narrow-dimension-loading-r2-375x812.png | 375x812 |
| A12-narrow-routes-back-to-list-r2-375x812.png | 375x812 |
| A12-narrow-routes-detail-only-r2-375x812.png | 375x812 |
| A12-narrow-routes-list-only-r2-375x812.png | 375x812 |
| A2-routes-load-failed-retry-r2-1440x900.png | 1440x900 |
| A2-routes-loading-skeleton-r2-1440x900.png | 1440x900 |
| A2-routes-master-detail-r2-1440x900.png | 1440x900 |
| A2-routes-master-detail-r2-1920x1080.png | 1920x1080 |
| A2-routes-retry-recovered-r2-1440x900.png | 1440x900 |
| A4-add-model-popover-anchored-r2-1440x900.png | 1440x900 |
| A4-chain-added-third-model-unsaved-r2-1440x900.png | 1440x900 |
| A4-chain-moved-up-r2-1440x900.png | 1440x900 |
| A6-configured-no-consequence-r2-1440x900.png | 1440x900 |
| A6-critical-digest-polish-empty-r2-1440x900.png | 1440x900 |
| A6-optional-empty-neutral-r2-1440x900.png | 1440x900 |
| A6-required-empty-warning-r2-1440x900.png | 1440x900 |
| A8-confirm-dialog-keyboard-focus-r2-1440x900.png | 1440x900 |
| A8-dialog-cancelled-chain-restored-r2-1440x900.png | 1440x900 |
| A8-dialog-esc-focus-returned-r2-1440x900.png | 1440x900 |
| A8-embedding-cleared-saved-no-dialog-r2-1440x900.png | 1440x900 |
| A8-embedding-confirm-dialog-r2-1440x900.png | 1440x900 |
| A8-embedding-confirmed-saved-r2-1440x900.png | 1440x900 |
| A9-ai-providers-dimension-normal-r2-1440x900.png | 1440x900 |
| A9-ai-providers-dimension-normal-r2-1920x1080.png | 1920x1080 |
| A9-dimension-empty-r2-1440x900.png | 1440x900 |
| A9-dimension-error-r2-1440x900.png | 1440x900 |
| A9-dimension-error-toggle-operable-r2-1440x900.png | 1440x900 |
| A9-dimension-loading-r2-1440x900.png | 1440x900 |
| A9-dimension-retry-recovered-r2-1440x900.png | 1440x900 |
| overview-settings-default-full-r2-1440x900.png | 1440x900 |
| proto-capability-routes-1440x900.png | 1440x900（原型对照，非合同证据） |
| proto-ai-providers-1440x900.png | 1440x900（原型对照，非合同证据） |
| A2-routes-load-failed-zh-r3-1440x900.png | 1440x900 |
| A2-routes-load-retry-recovered-r3-1440x900.png | 1440x900 |
| A8-esc-focus-returned-r3-1440x900.png | 1440x900 |
| A8-cancel-focus-returned-r3-1440x900.png | 1440x900 |
| A8-swap-dialog-target-r4-1440x900.png | 1440x900 |
| A8-swap-saving-disabled-r4-1440x900.png | 1440x900 |
| A8-swap-confirmed-chain-new-model-r4-1440x900.png | 1440x900 |
| A8-swap-save-failed-error-visible-r4-1440x900.png | 1440x900 |
| A8-swap-save-failed-error-persistent-r4-1440x900.png | 1440x900 |
| A8-swap-retry-confirmed-r4-1440x900.png | 1440x900 |
| A8-embedding-cleared-unsaved-warning-r4-1440x900.png | 1440x900 |
| A9-ai-providers-dimension-toggle-r4-1440x900.png | 1440x900 |
| A9-ai-providers-dimension-toggle-r4-1920x1080.png | 1920x1080 |
| A2-routes-master-detail-r4-1440x900.png | 1440x900 |
| A2-routes-master-detail-r4-1920x1080.png | 1920x1080 |
| overview-settings-default-full-r4-1440x900.png | 1440x900 |
| A1-settings-three-zone-nav-r4-1440x900.png | 1440x900 |
| A12-narrow-detail-thinking-label-unsaved-r4-375x812.png | 375x812 |
| A1-settings-narrow-drawer-r4-375x812.png | 375x812 |
| A12-narrow-667-list-r4-375x667.png | 375x667 |
| A12-narrow-667-detail-with-models-r4-375x667.png | 375x667 |
| A12-narrow-667-back-to-list-r4-375x667.png | 375x667 |
| A1-settings-narrow-drawer-r4-375x667.png | 375x667 |
| A12-narrow-844-list-r4-390x844.png | 390x844 |
| A12-narrow-844-detail-with-models-r4-390x844.png | 390x844 |
| A12-narrow-844-back-to-list-r4-390x844.png | 390x844 |
| A1-settings-narrow-drawer-r4-390x844.png | 390x844 |
| A8-save-failed-error-row-beside-toast-r5-1440x900.png | 1440x900 |
| A8-retry-during-toast-confirm-dialog-r5-1440x900.png | 1440x900 |
| A8-retry-succeeded-r5-1440x900.png | 1440x900 |
| A8-narrow-save-failed-error-row-r5-375x812.png | 375x812 |
