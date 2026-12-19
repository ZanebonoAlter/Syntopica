# UI 验收报告 · rework-ai-model-manager-and-nav-badges

- **判定人**：impl-light 子线程（agent-browser 无头浏览器实机取证，只读判定，不改代码）
- **判据来源**：`ui-design.md` 的 Acceptance A-1～A-12 与 Delivery Contract
- **取证环境**：前端静态构建 + 隔离后端同源 `http://127.0.0.1:5199/`；临时库容器 `syntopica-ui-verify-pg`（端口 55432，库 `syntopica`，种子 4 供应商 / 7 模型 / 9 路由 / 11 绑定）。**未触碰真库容器 `syntopica-postgres`**，未动产品 dev 栈。
- **取证时间**：2026-12-14 23:44–23:5x CST
- **视口**：1440x900 / 1920x1080 / 375x812；所有合同截图均实测 PNG IHDR（见文末清单）
- **临时库改动**（结束时状态）：见文末「临时库状态改动记录」

环境事实（便于复核）：模型测试走真实后端 `POST /api/ai/models/:id/test`（deepseek-flash 通过 · 1376 ms；qwythos 通过 · 132 ms）；`/api/ai/model-catalog/lookup` 已连真实 models.dev（deepseek-flash / MiniMax-M2.1 命中，qwythos / zzz-not-exist 未匹配）。状态注入用 `agent-browser network route --abort/--body` 与 `--init-script` 延迟 `window.fetch`（脚本在 `/tmp/ui-verify-work/slow-fetch.js`，已随临时目录清理），没有改产品代码。

---

### A-1 打开 AI 模型页显示主从分栏【pass】
- 1440x900：`/settings?section=ai-providers` 渲染左「供应商与模型」树（`已启用 7 / 7`，4 个供应商行各带 logo / 名称 / 计数 / ⋯ 菜单，模型行可点选且选中行高亮）+ 右「模型详情」表单两栏并排；左栏无旧供应商展开式卡片表格；无 `?model=` 时默认选中首模型 deepseek-flash（右栏标题 + 模型 ID 均为 deepseek-flash）。依据：`a1-ai-models-1440x900.png`
- 1920x1080：同一页面两栏并排，右栏详情为「表单 + 右侧信息卡」两栏（信息卡见 A-10），默认选中 deepseek-flash；无旧卡片表格、无价格四栏。依据：`a1-ai-models-1920x1080.png`

### A-2 选中态由 URL 的 model=<id> 承载【pass】
- 1440x900：点左栏「deepseek-v4-pro」→ 地址栏变为 `/settings?section=ai-providers&model=17`，右栏标题切为 deepseek-v4-pro；`reload()` 后 URL 不变、仍选中 deepseek-v4-pro（截图与 DOM 一致）。依据：`a2-model-url-1440x900.png`
- 1440x900（非法值）：打开 `…&model=999999` → 右栏回退到首模型 deepseek-flash（地址栏保留 `model=999999`，未改写，合同只要求回退首模型）。依据：`a2-model-invalid-fallback-1440x900.png`
- 1440x900（审查后重拍）：打开 `…&model=999999` → 右栏回退到首模型 deepseek-flash，地址栏改写为 `?section=ai-providers&model=16`（首模型 id）。依据：`a2-model-invalid-url-rewritten-1440x900.png`

### A-3 模型详情编辑 / 未保存 / 保存 / 校验【pass】
- 1440x900：改显示名称为「DeepSeek Flash 验证」、上下文窗口 128000、最大输出 tokens 8192、图片输入开 → 标题旁出现「未保存」。依据：`a3-edit-unsaved-1440x900.png`
- 1440x900：点「保存」→ 状态变「已保存」；`reload()` 后表单回读显示名称「DeepSeek Flash 验证」/ 上下文 128000 / 最大输出 8192 / 图片输入 开；库内 `ai_models.id=16` 回读一致。依据：`a3-saved-1440x900.png`、`a3-reload-persisted-1440x900.png`
- 1440x900（校验）：上下文改为 1000（< 最大输出 8192）点保存 → 内联报错「最大输出不能大于上下文窗口」，未提交（库里 context_window 仍为 128000）。依据：`a3-validation-error-1440x900.png`

### A-4 模型级测试按钮 loading 与内联结果【pass】
- 1440x900：点「测试」→ 按钮进入 loading「测试中…」（截图抓到）；随后按钮旁内联「通过 · 耗时 1376 ms」，无 dialog、无 toast。另测 qwythos 亦内联「通过 · 耗时 132 ms」。依据：`a4-test-loading-1440x900.png`、`a4-test-result-1440x900.png`

### A-5 供应商 ⋯ popover 四动作 / 刷新保留手填 / 删除确认列级联【pass】
- 1440x900：DeepSeek 行尾 ⋯ 打开 popover，含 4 项 menuitem：「刷新模型列表 / 测试连接 / 编辑 / 删除」。依据：`a5-vendor-popover-1440x900.png`
- 1440x900（删除确认）：点「删除」→ 既有确认对话框标题「删除供应商「DeepSeek」？」，正文列明级联「将一并删除 2 个模型、解除 2 条能力路由绑定。该操作不可恢复。」，按钮「取消 / 删除」；本轮点「取消」未真删。依据：`a5-delete-confirm-1440x900.png`
- 1440x900（刷新保留手填）：点「刷新模型列表」→ `POST /api/ai/vendors/6/models/refresh` 200 + 随后 `GET /api/ai/models` 200；手填的显示名称「DeepSeek Flash 验证」、上下文 128000、最大输出 8192、图片输入 开 全部保留（库内与表单回读一致）。依据：`a5-refresh-preserved-1440x900.png`

### A-6 设置侧栏红点（空配置亮 / 配好灭 / 可选不亮）【pass】
- 1440x900（都亮）：临时库把 7 个模型全 `enabled=false` 并清空 embedding / topic_tagging / digest_polish 的 `ai_route_models` 后刷新页面 → 左导航「AI 模型」与「能力路由」各亮 6px 红点（无障碍文本「AI 模型未配置」「能力路由未配置」），左树「已启用 0 / 7」、模型行带「未启用」标记；其它导航项无红点。依据：`a6-nav-dots-both-1440x900.png`
- 1440x900（AI 模型红点即时消失）：在右栏把 deepseek-flash 的「启用」开关打开并点「保存」→ 未刷新页面，「AI 模型」红点即时消失，只剩「能力路由未配置」。依据：`a6-ai-model-dot-cleared-1440x900.png`
- 1440x900（能力路由红点消失 + 可选不亮）：恢复 embedding / topic_tagging / digest_polish 三条绑定，同时删掉可选能力 summary 的唯一绑定 → 刷新后两个红点都不亮（可选未配不亮）。依据：`a6-dots-cleared-optional-unconfigured-1440x900.png`

### A-7 状态矩阵：骨架 / 列表失败重试 / 0 模型 / 空供应商 / 保存失败保留草稿【pass】
- 1440x900（加载骨架）：`--init-script` 延迟 `/api/ai/models` 与 `/api/ai/vendors` 8 秒后加载页面，左栏 `.tree-skeleton`（aria-label「正在加载模型树」，高 226px）+ 右栏 `.detail-skeleton`（高 176px）同形占位。依据：`a7-loading-skeleton-1440x900.png`
- 1440x900（列表失败 + 重试）：`network route --abort` 拦截 `/api/ai/models` 与 `/api/ai/vendors` 后刷新 → 左栏 `role=alert` 错误条「Failed to fetch」+「重试」按钮；解除拦截后点「重试」→ 恢复「已启用 7 / 7」。依据：`a7-list-error-retry-1440x900.png`、`a7-retry-recovered-1440x900.png`
- 1440x900（0 模型）：mock `/api/ai/models` 返回 `{"data":[]}` → 左树「已启用 0 / 0」+「还没有模型」提示，右栏空态提示「还没有可选模型…」。依据：`a7-zero-models-hint-1440x900.png`
- 1440x900（空供应商）：mock `/api/ai/vendors` 返回 `{"data":[]}` → 页面级空态「还没有供应商」+「点击右上角「新增供应商」…」。依据：`a7-empty-vendors-page-1440x900.png`
- 1440x900（保存失败保留草稿）：拦截 `PUT /api/ai/models/*` 后改显示名称并保存 → `AppSaveStatus` 显示「保存失败」+「重试」，草稿值「保存失败草稿保留验证」仍在表单里；解除拦截点「重试」→「已保存」。依据：`a7-save-error-draft-kept-1440x900.png`、`a7-save-error-retry-ok-1440x900.png`

### A-8 窄屏 375：抽屉导航 + 列表↔详情互斥往返 + 无横向溢出【pass】
- 375x812：`documentElement.scrollWidth === innerWidth === 375`、越界元素 0；默认 `data-view="list"`（模型树独占主栏）。依据：`a8-mobile-list-375x812.png`
- 375x812（抽屉）：点顶栏「切换导航」→ 侧栏抽屉面板打开（内容 / 配置 / 诊断分组 + AI 模型、能力路由等导航项），页面背景被遮罩压暗。依据：`a8-mobile-nav-drawer-375x812.png`
- 375x812（详情互斥 + 返回）：点模型「deepseek-v4-pro」→ `data-view="detail"`，列表隐藏、详情独占，出现「← 返回模型列表」，`scrollWidth` 仍为 375。点「返回模型列表」→ 回到 `data-view="list"`。依据：`a8-mobile-detail-375x812.png`、`a8-mobile-back-to-list-375x812.png`

### A-9 既有行为不回归：VendorDialog / 自动拉起开关 / 向量维度 / stale 标【pass】
- 1440x900：点「新增供应商」打开既有 VendorDialog（两段式：1 选择供应商——搜索框「搜索预设（44 项：名称 / id）…」+ 分组预设卡片网格；2 接入配置——未选预设时提示「↑ 先在上方选择供应商」；footer 测试连接 disabled / 取消 / 保存并拉取模型 disabled）。依据：`a9-new-vendor-dialog-1440x900.png`
- 1440x900：页面工具条「自动拉起本地模型」switch（未勾选，既有文案）与「当前向量维度」只读块（「尚未产生向量」+ 只读说明）仍在；左树模型行带「stale」文字标（model\Qwen3.5-4B-UD-Q8_K_XL.gguf、qwythos 共 2 处）。依据：`a9-existing-blocks-and-stale-1440x900.png`

### A-10 宽屏两栏信息卡 + 1440 折叠到表单下方 + 能力路由跳转【pass】
- 1920x1080：详情区两栏——左可编辑表单，右侧 x=1556 起为三张只读信息卡「模型概览」（含 数据来源）/「使用此模型的能力路由」/「供应商与端点」（含 超时 只读行），卡内无可编辑控件。依据：`a10-two-column-info-cards-1920x1080.png`
- 1440x900：详情区折为单栏，三张信息卡排在表单下方（全宽卡片，含 数据来源/能力路由/供应商与端点·超时 只读行）。依据：`a10-info-cards-below-form-1440x900.png`
- 1440x900（跳转）：点信息卡里的「数据分析」→ 地址栏 `/settings?section=capability-routes&capability=data_enrichment_analysis`，能力路由页选中「数据分析」capability。依据：`a10-capability-jump-1440x900.png`

### A-11 「填入模型信息」（models.dev）：命中填入 / 手改回退手工 / 保存保留来源 / 未匹配【pass】
- 1440x900（命中）：deepseek-flash 点「填入模型信息」→ 按钮 loading 后按钮旁内联「已从 models.dev 填入」，上下文窗口填入 1048576、最大输出 393216（图片输入为开），标题旁显示「未保存」，信息卡「数据来源」变 `models.dev`。依据：`a11-lookup-loading-1440x900.png`、`a11-lookup-hit-filled-1440x900.png`、`a11-lookup-hit-fields-1440x900.png`
- 1440x900（手改回退）：把上下文窗口手改为 1048577 → 信息卡「数据来源」重置为「手工填写」。依据：`a11-manual-edit-source-back-manual-1440x900.png`
- 1440x900（保存保留来源）：再次点「填入模型信息」→ 保存 → 刷新页面 → 上下文 1048576 / 最大输出 393216 / 数据来源 `models.dev` 仍保留。依据：`a11-source-persisted-after-reload-1440x900.png`
- 1440x900（未匹配）：qwythos 点「填入模型信息」→ 内联「未找到匹配」，字段与「数据来源：手工填写」均未改变。依据：`a11-lookup-notfound-1440x900.png`
- 1440x900（上游不可用，未在实机取到）：本机 models.dev 目录已缓存命中（curl 实测命中/未命中均正常），浏览器侧无法制造服务端上游失败 → 该子态由 `backend-go/internal/platform/modelcatalog/modelsdev_test.go` 组件测试兜底；本条其余子态已实机取到故判定 pass。

### A-12 供应商新增/编辑弹窗：预设搜索 / 高级超时 / 校验 / 测试内联 / 编辑预填 / 超时更新【pass】
- 1440x900（预设搜索 + 选自定义）：搜索框输入「自定义」→ 过滤到「自定义 全量表单」1 项；点选后展开接入配置（类型下拉 OpenAI Compatible、供应商名称、Base URL、API Key、启动命令）。依据：`a12-preset-search-1440x900.png`
- 1440x900（高级折叠）：展开「高级（超时 / 思考方言 / 结构化输出）」→ 超时数字输入默认 **600**，思考方言 none、结构化输出 json_schema（严格）。依据：`a12-advanced-default-600-1440x900.png`
- 1440x900（校验）：超时改为 0 → 点「保存并拉取模型」→ 字段下方内联报错「超时需 ≥ 1 秒」，未进入保存。依据：`a12-timeout-validation-1440x900.png`
- 1440x900（测试连接内联）：点「测试连接」→ 底部按钮旁内联「✕ 无法连接 http://127.0.0.1:8899/v1/models: … connection refused」，弹窗不关闭、不以 toast 代搬。依据：`a12-test-connection-inline-1440x900.png`
- 1440x900（保存成功）：点「保存并拉取模型」→ 状态「已保存」、主按钮变「关闭」、底部内联「清单拉取失败：… connection refused」，新供应商入库（id=8，timeout 600）。保存中锁定那一帧因本地保存完成太快未截到（组件测试 `front/app/features/ai/components/VendorDialog.test.ts` 覆盖 saving 时禁用表单/关闭）。依据：`a12-saving-lock-1440x900.png`
- 1440x900（编辑预填）：DeepSeek ⋯ → 编辑 → 弹窗预填 供应商名称 DeepSeek / Base URL / API Key 输入框占位「已配置（输入新值覆盖，留空保持不变）」+「清除已保存密钥」开关 / 思考方言「跟随预设（deepseek）」/ 结构化输出「跟随预设（json_object）」/ 超时 600。依据：`a12-edit-prefill-1440x900.png`
- 1440x900（编辑保存 + 信息卡更新）：超时改为 500 → 保存 → 弹窗「已保存」（库内 `ai_vendors.id=6.timeout_seconds=500`）；关闭后模型详情信息卡「供应商与端点 · 超时」显示「500 秒」（只读）。依据：`a12-edit-saved-timeout-1440x900.png`、`a12-info-card-timeout-updated-1440x900.png`
- 1440x900（审查后重拍）：点「新增供应商」→ 搜索框输入「本地」→ 取消关闭 → 再次点「新增供应商」→ 搜索框 value 为空。依据：`a12-reopen-search-cleared-1440x900.png`

---

### R-1
- mode: full
- items: A-1,A-2,A-3,A-4
- budget: ok
- shots: a1-ai-models-1440x900.png,a1-ai-models-1920x1080.png,r1-fullpage-1440x900.png,a2-model-url-1440x900.png,a2-model-invalid-fallback-1440x900.png,a3-edit-unsaved-1440x900.png,a3-saved-1440x900.png,a3-reload-persisted-1440x900.png,a3-validation-error-1440x900.png,a4-test-loading-1440x900.png,a4-test-result-1440x900.png
- reason: 首轮取证（A-1 双视口主从分栏、A-2 URL 选中态、A-3 编辑保存校验、A-4 模型测试内联）
- convergence: 首轮无历史轮次，本轮 A-1～A-4 无 fail

### R-2
- mode: full
- items: A-5,A-6,A-7,A-9
- budget: ok
- shots: r2-fullpage-1440x900.png,a5-vendor-popover-1440x900.png,a5-delete-confirm-1440x900.png,a5-refresh-preserved-1440x900.png,a6-nav-dots-both-1440x900.png,a6-ai-model-dot-cleared-1440x900.png,a6-dots-cleared-optional-unconfigured-1440x900.png,a7-loading-skeleton-1440x900.png,a7-list-error-retry-1440x900.png,a7-retry-recovered-1440x900.png,a7-zero-models-hint-1440x900.png,a7-empty-vendors-page-1440x900.png,a7-save-error-draft-kept-1440x900.png,a7-save-error-retry-ok-1440x900.png,a9-new-vendor-dialog-1440x900.png,a9-existing-blocks-and-stale-1440x900.png
- reason: 首轮取证第二批（A-5 供应商 popover/刷新/删除确认、A-6 侧栏红点、A-7 状态矩阵、A-9 既有行为不回归）；含同视口全量抽检 r2-fullpage-1440x900.png
- convergence: 首轮（第二批）A-5/A-6/A-7/A-9 无 fail

### R-3
- mode: full
- items: A-8,A-10,A-11,A-12
- budget: ok
- shots: r3-fullpage-1440x900.png,a8-mobile-list-375x812.png,a8-mobile-nav-drawer-375x812.png,a8-mobile-detail-375x812.png,a8-mobile-back-to-list-375x812.png,a10-two-column-info-cards-1920x1080.png,a10-info-cards-below-form-1440x900.png,a10-capability-jump-1440x900.png,a11-lookup-loading-1440x900.png,a11-lookup-hit-filled-1440x900.png,a11-lookup-hit-fields-1440x900.png,a11-manual-edit-source-back-manual-1440x900.png,a11-source-persisted-after-reload-1440x900.png,a11-lookup-notfound-1440x900.png,a12-preset-search-1440x900.png,a12-advanced-default-600-1440x900.png,a12-timeout-validation-1440x900.png,a12-test-connection-inline-1440x900.png,a12-saving-lock-1440x900.png,a12-edit-prefill-1440x900.png,a12-edit-saved-timeout-1440x900.png,a12-info-card-timeout-updated-1440x900.png
- reason: 首轮取证第三批（A-8 窄屏抽屉与互斥切换、A-10 双视口信息卡与能力路由跳转、A-11 填入模型信息、A-12 供应商弹窗全流程）；含同视口全量抽检 r3-fullpage-1440x900.png
- convergence: 首轮（第三批）A-8/A-10/A-11/A-12 无 fail

---

## 与批准原型（ui-prototype/index.html）的差异说明

**重大差异：无。** 信息架构（设置壳 + AI 模型页头/工具条 + 内层全高 split 主从栏、VendorDialog 两段式 + 高级折叠、侧栏红点只在两项）、主流程（点树切详情 + URL 选中态 → 编辑 → 未保存/保存/已保存 → 测试内联 → 填入模型信息 → 供应商 popover/刷新/删除确认）、布局模式（1440 详情单栏且信息卡折到表单下方、1920 两栏、窄屏列表↔详情互斥 + 返回）均与原型一致。

次要差异（逐项）：
1. 原型顶部工具条（状态切换 / 主题 / 重置）不属于产品界面，产品中不存在；产品顶栏是既有 masthead（当前 section 标题 + 返回首页 + 主题/引导按钮）。
2. 非法 `?model=999999`：产品回退展示首模型，但地址栏保留 `model=999999`（原型用 `history.replaceState` 改写 URL）。合同仅要求回退首模型，行为满足。
3. VendorDialog 搜索框（`presetQuery`）关闭后未清空：再次打开弹窗会保留上一次的搜索词（如实测编辑 DeepSeek 时搜索框仍显示「自定义」），预填字段与保存不受影响（`front/app/features/ai/components/VendorDialog.vue` 的 `resetForm` 未重置 `presetQuery`）。建议后续修复，非合同阻断项。
4. 模型测试通过文案为「通过 · 耗时 N ms」（原型为「通过 · 耗时 —」占位）。
5. 窄屏模型行 stale 标与「未启用」标以文字标呈现（合同要求非颜色唯一信号），原型为占位样式。
6. 左树供应商计数显示为 `已启用/总数` 紧凑形态（如 `2/2`），原型为占位数字。

审查后更新：A-2 地址栏改写与 A-12 搜索框清空为审查后纳入（review.md U-1/U-2），已重拍取证。

## 已知限制 / 未实机取到的子态

1. **A-11「上游不可用」内联提示**：本机 models.dev 目录已缓存成功（curl 命中/未命中均正常），浏览器侧无法制造服务端上游失败（lookup 在 Go 后端发起，不经过浏览器网络）。该子态由 `backend-go/internal/platform/modelcatalog/modelsdev_test.go` 组件测试兜底；A-11 其余子态（命中 / 手改回退 / 保存保留 / 未匹配）均已实机取证，判定 pass。
2. **A-12「保存中锁定」那一帧**：本地保存完成过快，未抓到 loading 帧（截到已是「已保存」态），组件测试 `front/app/features/ai/components/VendorDialog.test.ts` 兜底；其余子态已实机取证，判定 pass。

## 临时库状态改动记录（临时容器 `syntopica-ui-verify-pg`）

- `ai_models.id=16`（deepseek-flash）：`display_name` → 「DeepSeek Flash 验证」；`context_window=128000`、`max_output_tokens=8192`、`supports_vision=true`；随后 A-11 覆盖为 `context_window=1048576`、`max_output_tokens=393216`、`metadata_source='models.dev'`。
- `ai_vendors.id=6`（DeepSeek）：`timeout_seconds` 600 → 500（A-12 编辑保存）。
- `ai_vendors` 新增 id=8「自定义验证供应商」（`http://127.0.0.1:8899/v1`，timeout 600，0 模型；A-12 新增保存）。
- `ai_models` 曾全表 `enabled=false` 后又全部恢复 `true`（A-6）；`ai_route_models` 曾删除 route 2/3/4 绑定（4 行，id 188–191）与 id=187（summary）后**已按种子值逐行恢复**，现 `ai_route_models` 11 行、`ai_models` 7 行 enabled=true。
- 种子恢复参考：`/tmp/syntopica-ui-verify.aAwSO6/seed_inserts.sql`。

## 截图 IHDR 实测（文件名 → 实际像素）

| 文件 | 实测尺寸 |
| --- | --- |
| a1-ai-models-1440x900.png | 1440x900 |
| a1-ai-models-1920x1080.png | 1920x1080 |
| a2-model-url-1440x900.png | 1440x900 |
| a2-model-invalid-fallback-1440x900.png | 1440x900 |
| a3-edit-unsaved-1440x900.png | 1440x900 |
| a3-saved-1440x900.png | 1440x900 |
| a3-reload-persisted-1440x900.png | 1440x900 |
| a3-validation-error-1440x900.png | 1440x900 |
| a4-test-loading-1440x900.png | 1440x900 |
| a4-test-result-1440x900.png | 1440x900 |
| a5-vendor-popover-1440x900.png | 1440x900 |
| a5-delete-confirm-1440x900.png | 1440x900 |
| a5-refresh-preserved-1440x900.png | 1440x900 |
| a6-nav-dots-both-1440x900.png | 1440x900 |
| a6-ai-model-dot-cleared-1440x900.png | 1440x900 |
| a6-dots-cleared-optional-unconfigured-1440x900.png | 1440x900 |
| a7-loading-skeleton-1440x900.png | 1440x900 |
| a7-list-error-retry-1440x900.png | 1440x900 |
| a7-retry-recovered-1440x900.png | 1440x900 |
| a7-zero-models-hint-1440x900.png | 1440x900 |
| a7-empty-vendors-page-1440x900.png | 1440x900 |
| a7-save-error-draft-kept-1440x900.png | 1440x900 |
| a7-save-error-retry-ok-1440x900.png | 1440x900 |
| a8-mobile-list-375x812.png | 375x812 |
| a8-mobile-nav-drawer-375x812.png | 375x812 |
| a8-mobile-detail-375x812.png | 375x812 |
| a8-mobile-back-to-list-375x812.png | 375x812 |
| a9-new-vendor-dialog-1440x900.png | 1440x900 |
| a9-existing-blocks-and-stale-1440x900.png | 1440x900 |
| a10-two-column-info-cards-1920x1080.png | 1920x1080 |
| a10-info-cards-below-form-1440x900.png | 1440x900 |
| a10-capability-jump-1440x900.png | 1440x900 |
| a11-lookup-loading-1440x900.png | 1440x900 |
| a11-lookup-hit-filled-1440x900.png | 1440x900 |
| a11-lookup-hit-fields-1440x900.png | 1440x900 |
| a11-manual-edit-source-back-manual-1440x900.png | 1440x900 |
| a11-source-persisted-after-reload-1440x900.png | 1440x900 |
| a11-lookup-notfound-1440x900.png | 1440x900 |
| a12-preset-search-1440x900.png | 1440x900 |
| a12-advanced-default-600-1440x900.png | 1440x900 |
| a12-timeout-validation-1440x900.png | 1440x900 |
| a12-test-connection-inline-1440x900.png | 1440x900 |
| a12-saving-lock-1440x900.png | 1440x900 |
| a12-edit-prefill-1440x900.png | 1440x900 |
| a12-edit-saved-timeout-1440x900.png | 1440x900 |
| a12-info-card-timeout-updated-1440x900.png | 1440x900 |
| r1-fullpage-1440x900.png | 1440x900（文档无滚动，全页 = 视口） |
| r2-fullpage-1440x900.png | 1440x900（同上） |
| r3-fullpage-1440x900.png | 1440x900（同上） |
