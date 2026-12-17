<!-- ui-impact: major -->
<!-- ui-approval: approved -->
<!-- ui-prototype: ui-prototype/index.html -->
<!-- ui-acceptance-contract: v1 -->

# rework-ai-model-manager-and-nav-badges · UI 设计契约

## User Journey

**入口**：设置 → 配置 → AI 模型（`/settings?section=ai-providers`）；设置页左导航「AI 模型」「能力路由」的红点把未配置的用户引到这里或能力路由页。

**主任务**
1. 在左侧供应商/模型树里找到模型，在右侧详情表单查看并编辑模型规格与能力，保存后立即生效。
2. 对供应商做刷新模型列表、测试连接、编辑、删除等管理操作。
3. 从设置页左导航的红点一眼看出 AI 模型未配置或能力路由必填/关键还缺着。

**次任务**
- 测试单个模型连通性（内联结果）。
- 查看当前向量维度只读信息与切换「自动拉起本地模型」开关（既有能力保留）。

## Information Architecture

### 壳体与页面结构

设置页壳体不变（`AppPageShell` 全高 split）。AI 模型 section 内容改为纵向三段：

1. **页头**：`AppSectionHeader`（标题「AI 模型」+ 说明）与右上「新增供应商」按钮（既有）。
2. **工具条**：既有「自动拉起本地模型」开关（`AppToggle`）+ 当前向量维度只读块（`EmbeddingDimension`）。
3. **模型管理主从分栏**（内层 `AppPageShell as="section" mode="split" full-height :gutter="0"`）：

| 栏 | 内容 |
| --- | --- |
| **左：供应商/模型树** | 顶部汇总 `已启用 M / 总 N`；按供应商分组：`VendorLogo` + 供应商名 + `已启用/总数` 计数 + 更多菜单（popover：刷新模型列表 / 测试连接 / 编辑 / 删除）；组内模型行：模型名（有显示名称时优先显示）+ 启用/停用标记 + `stale` 标；点击选中模型，选中行高亮。 |
| **右：模型详情** | 头部（模型名 + 供应商名 + stale 状态 + 「测试」「保存」按钮 + 保存状态），下方宽容器时两栏：**主列表单** = 基础（模型 ID 只读、显示名称、启用开关、模型类型）、能力（图片输入）、思考（默认思考档、支持 xhigh/max；embedding 不显示思考字段）、模型规格（标题行右侧「填入模型信息」按钮，下方上下文窗口 tokens、最大输出 tokens，按钮旁内联结果）；**只读信息卡** = 模型概览（类型 / 上下文 / 输出上限 / 图片输入 / 启用状态 / 数据来源：models.dev 或 手工填写）、使用此模型的能力路由（来自 `/api/ai/routes`，点击跳能力路由页）、供应商与端点（供应商名 / Base URL / 供应商类型 / 最近可见 / 状态）。窄容器时信息卡折到表单下方。 |

- 宽容器（详情区内容宽度 ≥1080px）时详情区 SHALL 为两栏：左侧可编辑表单 + 右侧只读信息卡；窄容器（<1080px）SHALL 折为单栏并把信息卡排在表单下方。
- 选中模型 SHALL 由 URL 参数 `model=<id>` 承载（`/settings?section=ai-providers&model=12`）；刷新可还原；缺省或非法值回退到模型树的首个模型。
- 左栏不出现旧的展开式卡片表格（供应商卡片退场）；旧的「承载 N 能力」依赖计数 SHALL NOT 保留在主从布局里（能力路由页已有按能力展示）。
- 供应商操作收进供应商行尾的 popover 菜单，不再在页面里平铺四个按钮。
- 「自动拉起本地模型」开关与向量维度块保持既有行为与文案不变。

### 供应商新增 / 编辑弹窗（VendorDialog）

新增与编辑供应商均打开同一个 `AppDialog`（尺寸档 `lg`）两段式弹窗，头部标题为「新增供应商」或「编辑供应商：<名称>」：

| 区域 | 内容 |
| --- | --- |
| **1 · 选择供应商** | 搜索输入（按名称 / id 过滤预设）+ 分组预设卡片网格（`AppButton variant="secondary"`，`aria-pressed` 选中态；`VendorLogo` + 名称 + 云端/本地/全量表单标签）；无匹配空态提示「无匹配预设，试试自定义（OpenAI 兼容）」；卡片带 `AppTooltip` 说明 |
| **2 · 接入配置** | 预设摘要（Base URL / 思考方言 / 结构化输出，高级可覆盖）；名称 *；类型（仅自定义显示：OpenAI Compatible / Ollama 本地）；Base URL *（预设可改）；API Key（password，已有密钥时提示「已配置，留空保持不变」+「清除已保存密钥」开关）；启动命令（llama.cpp 或自定义显示，可选，已有命令时 +「清除已配置的启动命令」开关）；未选预设时显示「↑ 先在上方选择供应商」 |
| **高级折叠** | 默认收起，summary「高级（超时 / 思考方言 / 结构化输出）」；展开后：超时（秒，`AppInput type="number" min=1`，默认 600，帮助文案「单次模型调用超时；模型测试接口上限 30 秒」）、思考方言（预设时默认「跟随预设」）、结构化输出（预设时默认「跟随预设」） |
| **底部 footer** | 左：「测试连接」（`AppButton variant="secondary"`）+ 内联结果（测试中… / ✓ 成功 / ✕ 失败）；右：`AppSaveStatus` + 保存备注 + 「取消/关闭」+ 主按钮（新增「保存并拉取模型」/ 编辑「保存」，saving 时 loading） |

- 编辑打开时预填供应商字段并直接展示第 2 段（预设由当前供应商推导）；已有密钥只显示已配置提示，不展示明文。
- 弹窗每次打开（新增或编辑）时预设搜索框 SHALL 为空，不带上一次关闭前的搜索词。
- 弹窗内校验（名称 / Base URL 必填、超时需 ≥ 1 秒）错误内联在对应字段，不进入保存中；保存中时整表单与关闭 / Esc / 遮罩关闭均禁用；保存失败保留输入与 `AppSaveStatus` 错误态可重试。
- 测试连接结果内联在底部按钮旁，不关弹窗、不用 toast 代搬；测试中禁用重复点击与保存。
- 超时配置只在此弹窗的高级折叠里编辑（供应商级）；模型详情信息卡「供应商与端点」只读展示当前超时值。

### 设置侧栏红点

设置页左导航（桌面侧栏与移动抽屉同构）增加常驻红点：

| 导航项 | 红点条件（静态口径） |
| --- | --- |
| 配置 · AI 模型 | `GET /api/ai/models` 没有任何 `usable=true` 的模型（enabled 且 status=ok 且所属供应商 enabled） |
| 配置 · 能力路由 | 必填（`embedding`、`topic_tagging`）或关键（`digest_polish`）任一能力在 `GET /api/ai/routes` 的 `route_models` 为空 |

- 红点只是 6px 圆点，无数字、无文案标签；有 `title`/无障碍文本「未配置」。
- 只在这两项上渲染；其它 section（含可选能力、数据源等）SHALL NOT 出现红点。
- 数据加载中或接口失败时 SHALL NOT 显示红点（fail-open，避免误报）。
- 保存模型（启用开关）或保存能力路由后红点 SHALL 即时更新，不要求手动刷新页面。

## Interaction Contract

**主操作**
- 点左栏模型行 → 右栏详情切换（更新 `?model=`，View Transitions 过渡同能力路由页）；窄屏为列表 ↔ 详情互斥切换，详情带「返回模型列表」。
- `model` 参数缺省或非法而回退首模型时，地址栏 SHALL 同步改写为实际选中的 id（只在 AI 模型页内生效；从信息卡跳去能力路由页时不携带 `model`）。
- 右栏表单编辑任意字段 → 显示「未保存」；点「保存」→ `PUT /api/ai/models/:id` 提交整表单；成功清脏并显示「已保存」，失败显示错误与重试。
- 模型规格标题行右侧「填入模型信息」→ `GET /api/ai/model-catalog/lookup?model=<模型名>&vendor=<供应商名>`；按钮进入加载态，命中则把上下文窗口 / 最大输出 tokens / 图片输入写入表单草稿（不自动保存）并把数据来源改为 `models.dev`，按钮旁内联提示「已从 models.dev 填入」；未命中提示「未找到匹配」、上游不可用提示「models.dev 暂时不可用」，不修改表单与来源；之后用户手改这三个字段任一 → 数据来源重置为「手工填写」。
- 「测试」→ `POST /api/ai/models/:id/test`；按钮进入加载态，结果内联在按钮旁（成功含耗时 / 失败原因），不弹窗；测试请求超时上限 30 秒（取 30 秒与供应商 timeout 的较小值），超时按失败内联展示。
- 右侧「使用此模型的能力路由」项可点击 → 跳转 `/settings?section=capability-routes&capability=<key>`。
- 左栏供应商行的更多按钮 → popover 菜单（刷新模型列表 / 测试连接 / 编辑 / 删除）：刷新/测试沿用既有 toast；编辑打开既有 `VendorDialog`；删除走既有确认对话框（列明级联影响）。

**次操作**
- 「新增供应商」打开既有 `VendorDialog`（既有流程不变）。
- 「自动拉起本地模型」开关（既有 `PUT /api/ai/health/auto-start-models`）。
- 向量维度只读（既有 `GET /api/ai/embedding-dimension`，四态保持）。

**危险操作**
- 删除供应商：既有确认对话框 + 级联说明不弱化；确认后才删除。

**反馈**
- 模型保存状态走 `AppSaveStatus` 语义（idle / saving / saved / error + retry），表单顶部显示「未保存」提示。
- 供应商弹窗：「测试连接」结果内联在底部按钮旁；校验错误内联在字段下；保存中禁用整个表单与关闭；保存失败保留输入并可重试。
- 模型规格标题行右侧「填入模型信息」→ `GET /api/ai/model-catalog/lookup?model=<模型名>&vendor=<供应商名>`；按钮进入加载态，命中则把上下文窗口 / 最大输出 tokens / 图片输入写入表单草稿（不自动保存）并把数据来源改为 `models.dev`，按钮旁内联提示「已从 models.dev 填入」；未命中提示「未找到匹配」、上游不可用提示「models.dev 暂时不可用」，不修改表单与来源；之后用户手改这三个字段任一 → 数据来源重置为「手工填写」。
- 模型测试结果内联展示在测试按钮旁；不以 toast 或对话框呈现。
- 刷新模型列表成功 toast 沿用现有文案；失败保留旧清单并 toast 错误（不新增丢失已编辑字段的行为）。
- 模型 `stale` 状态在左栏模型行与右栏头部均可见（非颜色唯一信号，带文字/图标）。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | AI 模型页改为主从分栏：左供应商/模型树 + 右模型详情表单并排可见（照 pi-web 双栏） | panel | 不得回到供应商卡片展开式列表；不得把详情放进弹窗 | pinned |
| D2 | 模型全部可编辑字段（含启用开关）在右侧详情表单就地编辑，显式「保存」统一提交 | panel | 不得改弹窗编辑；不得自动保存 / 失焦保存 | pinned |
| D3 | 供应商操作（刷新模型列表 / 测试连接 / 编辑 / 删除）收进供应商行 popover 菜单 | popover | 不得把四个动作按钮平铺回页面；不得用 dialog 承载菜单 | pinned |
| D4 | 删除供应商沿用既有确认对话框，列明级联影响 | dialog | 不得静默删除；不得用 toast 事后告知；不得跳过确认 | pinned |
| D5 | 模型级「测试」按钮就地触发，结果在按钮旁内联展示 | panel | 不得弹 dialog；不得只靠 toast 闪一下 | pinned |
| D6 | 设置侧栏未配置提示用常驻红点（无数字），仅 `ai-providers` 与 `capability-routes` 两项；静态未配置口径，不探测实时健康 | page | 不得显示完成度数字；不得在可选能力或其它 section 亮红点；不得因网络波动闪烁 | pinned |
| D7 | 模型选中态由 URL `model=<id>` 承载，刷新 / 深链可还原，非法值回退首模型并把地址栏改写为实际选中 id（仅本页） | page | 不得只存内存态；不得把 `model` 带到其它 section | pinned |
| D8 | 窄屏（<768px）模型管理线性化为列表 ↔ 详情互斥切换，详情提供「返回模型列表」 | panel | 不得在窄屏强行并排两栏导致横向溢出 | pinned |
| D9 | 供应商编辑与新增继续复用既有 `VendorDialog` 弹窗 | dialog | 不得为编辑供应商再造一个页内表单 | pinned |
| D10 | 宽容器下模型详情分为两栏：左可编辑表单 + 右只读信息卡（模型概览 / 使用此模型的能力路由 / 供应商与端点）；窄容器信息卡折到表单下方 | panel | 不得默认留下大块空白；不得把信息卡放进弹窗或抽屉；信息卡里不得有可编辑控件 | pinned |
| D11 | 能力路由依赖项可点击跳转到能力路由页对应 capability（`?section=capability-routes&capability=<key>`） | page | 不得做成不可点的纯计数；不得新增第二个路由配置入口 | pinned |
| D12 | 模型元数据通过「填入模型信息」按需从 models.dev 填入表单草稿（不自动保存），并在信息卡显示数据来源（models.dev / 手工填写）；手改三字段即重置为手工 | panel | 不得自动保存或自动覆盖用户已填值；不得在刷新模型列表时静默批量导入；不得展示无法匹配的猜测值 | pinned |
| D13 | 供应商新增/编辑弹窗沿用 `AppDialog lg` 两段式（可搜索预设卡片网格 → 接入配置，每次打开搜索框清空）+ 高级折叠（含超时）；超时只在此编辑（供应商级，默认 600 秒，min 1），模型详情只读展示 | dialog | 不得把超时做成模型级输入；不得把预设选择改成不可搜索的下拉；不得把测试连接结果改成 toast；不得让上次搜索词残留到下次打开 | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 供应商列表（logo / 名称 / Base URL / 类型） | api `/ai/vendors` | 既有接口 |
| 供应商模型计数（已启用/总数） | 派生 `按 vendor_id 统计 /ai/models 的 enabled 数与总数` | 对照 `/ai/models` 数据分组复算 |
| 模型列表（名称、类型、启用、状态、last_seen_at） | api `/ai/models` | 既有接口，新增字段见下 |
| 模型详情字段（ID、显示名称、上下文窗口、最大输出 tokens、图片输入、默认思考档、xhigh/max、启用） | api `/ai/models`（表 `ai_models` 对应列） | 本 change 新增四列 |
| 使用此模型的能力路由 | api `/ai/routes` + 派生 `route_models 含当前 model_id 的 capability，名称取 useAIRoutes.routeLabels` | 复算：对照路由绑定列表 |
| 模型概览（类型 / 上下文 / 输出上限 / 图片输入 / 启用） | 派生 `来自 /ai/models 当前模型字段` | 与表单同源 |
| 供应商与端点（名称 / Base URL / 类型 / 最近可见 / 状态） | api `/ai/models` 的 `vendor` 摘要 + 模型字段 | 模型详情卡使用 |
| 模型级测试结果（成功/耗时/错误） | api `/ai/models/:id/test` | 本 change 新增端点 |
| 模型元数据填入（上下文/输出上限/图片支持） | api `/ai/model-catalog/lookup?model=&vendor=`（后端代理缓存 models.dev 目录） | 本 change 新增端点；命中后仅写入表单草稿 |
| 模型元数据来源（models.dev / 手工填写） | api `/ai/models` 的 `metadata_source` 字段 | 本 change 新增列；默认 `manual` |
| 供应商超时（秒） | api `/ai/vendors` 的 `timeout_seconds` | 既有字段；模型详情信息卡只读展示，缺省按 600 展示 |
| 供应商弹窗预设列表 | 前端预设常量（44 项预设分组） | 既有静态目录；原型用示例预设代替 |
| 供应商弹窗测试连接结果 | api 供应商测试连接接口 | 既有接口，内联三态 |
| 供应商刷新模型列表结果 | api `/ai/vendors/:id/models/refresh` | 既有接口（toast 文案） |
| 供应商连接测试结果 | api `/ai/vendors/:id/test` | 既有接口 |
| 当前向量维度（dimension / model / rows） | api `/ai/embedding-dimension` | 既有接口 |
| 自动拉起本地模型开关 | api `/ai/health`、`/ai/health/auto-start-models` | 既有接口 |
| 侧栏红点（AI 模型未配置） | 派生 `无 usable=true 的模型（enabled 且 status=ok 且 vendor.enabled）` | 数据源 `/ai/models`；对照列表统计复算 |
| 侧栏红点（能力路由未配置） | 派生 `required 的 embedding、topic_tagging 与 critical 的 digest_polish 任一 route_models 为空` | 数据源 `/ai/routes`；对照绑定列表复算 |

## 明确不做

- 不出现价格四栏（输入 / 输出 / 缓存读 / 缓存写）。
- 不出现模型级删除 / 移除按钮与手工新增模型按钮（启停走启用开关）。
- 不出现全局主侧栏红点，也不出现其它设置项的红点或完成度提醒。
- 不出现本地模型下载、显存探测或一键启动引导（留给 `add-local-model-bootstrap-wizard`）。
- 不出现旧供应商卡片及其展开式五行模型表格。
- 不出现自动保存、失焦保存或保存前弹窗确认（模型级保存是普通表单提交）。
- 不出现模型详情里的「承载 N 能力」纯计数（改为信息卡里的可点能力路由列表）。
- 不显示最近调用记录 / 延迟 / 用量（`/ai/call-logs` 尚无按模型过滤，属后续 change）。
- 信息卡内不出现可编辑控件。
- 不出现 pi-web 式模型级高级覆盖项（Base URL 覆盖 / API 覆盖 / Headers / 图片大小上限 / 兼容性开关 / 思考等级映射）；超时沿用供应商级，仅模型测试接口设 30 秒上限；不引入 SSE / streaming 连接层改造。
- 不做 models.dev 批量 / 定时 / 刷新时自动导入或覆盖模型元数据；仅用户点「填入模型信息」时按需查询；未匹配时不做模糊猜测填入。
- 不在模型详情提供模型级超时输入（超时只在供应商编辑弹窗高级折叠里改）；模型测试 30 秒超时上限为固定行为、不可配置。
- 不把模型详情的「供应商与端点」信息卡做成可编辑表单（超时、Base URL 等只读）。
- 不把「最大输出 tokens / 上下文窗口」接入 AI 调用参数或健康判定（本轮只落库与展示）。

## State Matrix

| 界面 | loading | empty | error | success |
| --- | --- | --- | --- | --- |
| 模型树 | 左栏骨架行（保持树形状） | 无供应商：页面级既有空态「还没有供应商」；有供应商无模型：左栏提示「还没有模型」 | 列表加载失败：错误条 + 重试 | 按供应商分组的模型树 |
| 模型详情 | 右栏骨架表单（不清空左栏） | 无选中模型：回退首模型；0 模型时显示居中提示 | 保存失败：`AppSaveStatus` 错误态 + 重试保持草稿；加载失败：错误 + 重试 | 表单渲染 + 「已保存」/「未保存」 |
| 模型测试 | 按钮 loading，禁用重复点击 | — | 失败：按钮旁显示错误原因（可再次点击） | 成功：按钮旁显示「通过 · 耗时 N ms」 |
| 填入模型信息 | 按钮 loading，禁用重复点击 | — | 未匹配 / 上游不可用：按钮旁内联提示，表单与来源不变 | 命中：填入字段，来源变 models.dev，按钮旁提示已填入（保存前仍为未保存） |
| 供应商新增/编辑弹窗 | 保存 / 测试中：按钮 loading、整表单与关闭禁用 | 未选预设：第 2 段显示「↑ 先在上方选择供应商」 | 校验错误内联字段；测试失败内联 ✕；保存失败保留输入 + AppSaveStatus 错误可重试 | 测试通过内联 ✓；保存成功显示保存备注 + 主按钮变「关闭」 |
| 供应商菜单 | 刷新中：菜单项禁用 + spinner | — | 刷新失败 toast + 旧清单不变 | 刷新成功 toast + 新标更新 |
| 设置侧栏红点 | 数据加载中不显示红点 | 无可用模型 / 必填关键路由空 → 红点 | 数据获取失败不显示红点（fail-open） | 条件满足时红点消失 |
| 向量维度 / 自动拉起 | 既有四态不变 | 既有空态不变 | 既有错误态不变 | 既有正常态不变 |

**错误恢复路径**：模型保存失败保留草稿并可重试；刷新失败保留旧清单；测试失败仅内联提示可重试；红点数据失败不影响页面与导航。

## Layout Contract

**布局模式**：设置页壳体沿用 `AppPageShell` **全高 split**（`as="main"`，从栏导航 200–280px）。AI 模型 section 内部再嵌一层 `AppPageShell` **全高 split**（`as="section"`，`gutter=0`，`aside-side="left"`）：从栏 = 供应商/模型树（`--aside-min: 240px`，`--aside-max: 320px`，container query 自适应），主栏 = 模型详情。外层内容区 wrapper 用 `display:flex; flex-direction:column; height:100%; min-height:0`，内层 split `flex:1; min-height:0`，页头/工具条固定不滚动。

**详情区两栏自适应**：模型详情容器设 `container-type: inline-size`。详情区内容宽度 <1080px（如 1440 桌面常见宽度）时单栏：表单在上，信息卡折到下方；内容宽度 ≥1080px（如 1920 桌面）时两栏：左表单 `minmax(0, 1fr)` + 右信息卡 `280–340px`（两栏间距 24–28px，表单字段用 auto-fit 网格，不再给整个详情区设 820px 上限）。

**目标视口**：桌面 1440×900、1920×1080。窄屏（<768px）沿用既有机制：设置侧栏进 `AppSidebarDrawer`；模型管理线性化为单栏（列表 ↔ 详情互斥切换，`data-view` 同能力路由页），详情提供「返回模型列表」；375px 不破版且无横向溢出。

**对话框尺寸档**：沿用既有 `VendorDialog` 与 `AppConfirmDialog` 尺寸，不新增自定义宽度；popover 用既有 `AppPopover` / `AppDropdownMenu` 锚定（不写死 z-index）。

## Component Reuse

**复用既有**
- 壳体与布局：`AppPageShell`（嵌套全高 split）、`AppSidebarDrawer`（窄屏导航抽屉）
- 控件：`AppSectionHeader`、`AppButton`、`AppInput`、`AppSelect`、`AppToggle`、`AppSaveStatus`、`AppSkeleton`、`AppTooltip`、`AppPopover` / `AppDropdownMenu`、`AppConfirmDialog`
- 业务：`VendorDialog`、`VendorLogo`、`EmbeddingDimension`、`ThinkingLevelSelect`（若保持思考档选择器形态则复用）
- 供应商弹窗：`AppDialog size="lg"` + `AppInput` / `AppSelect` / `AppToggle` / `AppButton` / `AppSaveStatus` / `AppTooltip` + `VendorLogo`（与既有 `VendorDialog` 一致，原型按此形态画）

**需要新增**
- `AIModelDetail.vue`（右栏模型详情：字段分组、dirty/save 状态、测试内联结果、右侧只读信息卡：模型概览 / 使用此模型的能力路由 / 供应商与端点）
- 左栏供应商/模型树（可做在 `AIProviderManagement.vue` 内或拆 `VendorModelTree.vue`）
- `useSettingsNavAlerts` composable（侧栏红点数据判定与刷新）
- 侧栏红点样式：在 `SettingsSidebar.vue` 自写局部 `span`（无 `AppBadge` 基础组件；先例 `NotificationBell` 的 `.notif-dot`），用 `--color-error` token

**约束**：不得写裸 `<button>` / `<select>`（`primitives-contract.test.ts` 基线不升）；不新增基础组件类型；新浮层走既有 popover 组件与层级管理；数值输入用 `AppInput`（`type="number"` / `inputmode="numeric"`）。

**原型元素 → App\* 统一组件映射**（原型按外壳形态画，带 `data-component` 标记；实现时 MUST 用对应 `App*` 组件，不得照搬原型裸标签）：

| 原型元素 | 对应组件 | 关键形态 / props |
| --- | --- | --- |
| 主按钮 / 次按钮 / ghost / 危险按钮 | `AppButton` | `variant="primary"` / `secondary` / `ghost` / `danger`；`loading` 保留标签 + spinner |
| 文本 / 数字输入 | `AppInput` | `type="text"` / `number`；`inputId`；错误用 `error` prop |
| 下拉选择（模型类型 / 思考档） | `AppSelect` | `items: {label,value}[]`；`ariaLabel` |
| 开关（启用 / 图片输入 / 支持 xhigh / 自动拉起） | `AppToggle` | `modelValue` + `label`（不再用 checkbox） |
| 保存 / 未保存 / 失败重试行 | `AppSaveStatus` | `status: idle|saving|saved|error` + `retry` |
| 区块标题（基础 / 模型规格 / 思考） | `AppSectionHeader` / 3 级标题 | 带说明时用 `description` |
| 供应商行 ⋯ 菜单 | `AppPopover` + `AppDropdownMenu` | 触发器 default 槽、content 槽；不写死 z-index |
| 删除确认弹窗 | `AppConfirmDialog` | `useConfirm({title, message, confirmText, danger})` |
| 加载骨架（左树 / 右表单） | `AppSkeleton` | `variant="text"/"rect"`，同形占位 |
| 长提示 / 标题说明 | `AppTooltip` | `content` + `placement` |
| 页面壳体与内层分栏 | `AppPageShell` | `mode="split"` + `full-height` + `asideMin` / `asideSide` |
| 滚动区（模型树 / 详情 / 列表） | `.scroll-thin` 全局类 | 禁止裸写 scrollbar-color |

## Prototype

见 `ui-prototype/index.html`（可点静态原型，独立 HTML + fixture 数据，不连真实 API、不改产品代码）。

原型控件按 `App*` 统一外壳的形态与交互绘制（CSS 类名与 `data-component` 标记对应上表：`.app-btn` / `.app-input` / `.app-select` / `.app-toggle` / `.app-save-status` / `.app-popover` / `.app-dialog` / `.app-skeleton` / `.app-section-header`，滚动区带 `.scroll-thin`）；实现时按映射表换成真实 `App*` 组件。

**产物**

| 文件 | 说明 |
| --- | --- |
| `ui-prototype/index.html` | 唯一入口原型（功能原型）。零依赖静态页，双击打开 |
| `ui-prototype/fixture.json` | 数据权威源；`index.html` 内联同一份 JSON（`<script type="application/json" id="fixture">`），改数据两处同步 |

**打开方式**：直接双击 `ui-prototype/index.html`（`file://`）；桌面看 1440×900 / 1920×1080，窄屏 375×667 看单栏切换。顶部原型工具条**不属于产品界面**：状态切换（已配置 / 空配置 / 加载中 / 加载失败）、主题切换、重置。

**fixture 口径**
- 业务事实：能力分档（必填 `embedding`、`topic_tagging`；关键 `digest_polish`；其余可选）、字段语义、红点判定规则照本契约。
- 诚实占位：供应商与模型命名为「示例供应商 A/B/C」「示例模型-A1…」，Base URL/时间戳/耗时写「—」或「示例数据」，带「示例数据」标。
- 与真实接口解耦：不 fetch；保存/测试/刷新/删除/选模型全部只改内存状态。

**主模式判断**：主模式是 `split`（主从布局）+ `popover`（供应商菜单）+ `dialog`（删除确认），不是 `canvas`（无多对象空间关系）。故用可点 HTML 原型。

**契约条目覆盖表**

| 契约条目 | 原型位置 | 状态 |
| --- | --- | --- |
| 设置页壳体（三区导航 + 全高 split） | 原型壳 `.shell` | 覆盖 |
| 侧栏红点（AI 模型 / 能力路由） | `.nav__dot`；工具条切「空配置」看红点出现/消失 | 覆盖 |
| AI 模型页页头 + 工具条（自动拉起 / 向量维度） | `.toolstrip` | 覆盖 |
| 左供应商/模型树 + 右模型详情并排 | `.split` 两栏 | 覆盖 |
| 模型详情表单字段（无价格四栏） | `.detail` 表单 | 覆盖 |
| 保存 / 未保存 / 测试内联结果 | `.detail__actions`、`#save-status`、`#test-result` | 覆盖 |
| 供应商 popover 菜单 + 删除确认 | `#pop-vendor`、`<dialog id="dlg-delete">` | 覆盖 |
| 选中态 URL `?model=<id>` | `history.replaceState` | 覆盖 |
| 模型 stale 标 / 空态 / 错误态 | 工具条切状态与列表模型 | 覆盖 |
| 详情区宽容器两栏 + 右信息卡（概览 / 数据来源 / 能力路由依赖 / 供应商与端点）；窄容器折到表单下方 | `.detail__layout` + `.detail__side`（container query 1080px）；1920 两栏，1440 单栏 | 覆盖 |
| 能力路由依赖项可点击跳转 | `.cap-link` 点击后提示跳转能力路由页（原型不覆盖该页） | 覆盖 |
| 「填入模型信息」（models.dev）+ 内联结果 + 数据来源展示 | 模型规格标题行按钮、`.fill-result`、信息卡「数据来源」行；fixture 内置 lookupMock（A1 命中 / A2 未匹配 / 上游不可用例可通过工具条切） | 覆盖 |
| App* 统一组件外壳映射 | `.app-btn` / `.app-input` / `.app-select` / `.app-toggle` / `.app-save-status` / `.app-popover` / `.app-dialog` / `.app-skeleton` + `data-component` | 覆盖 |
| 供应商新增/编辑弹窗（预设选择 + 接入配置 + 高级折叠含超时 + 测试连接内联 + 保存状态） | `<dialog id="dlg-vendor">`（`.app-dialog`）：新增供应商按钮 / popover「编辑」打开；fixture `vendor_presets` 示例数据 | 覆盖 |
| 信息卡供应商超时只读展示 | 供应商与端点卡「超时」行（fixture vendors.timeout_seconds） | 覆盖 |
| 窄屏列表 ↔ 详情互斥切换 | `@media (max-width: 860px)` + 返回按钮 | 覆盖 |

**可点主链路**

1. 打开页面 → 设置壳 + AI 模型页，左树选中「示例模型-A1」，右详情展示表单。
2. 点左栏「示例模型-A2」→ 右详情切换，URL `?model=` 改变。
3. 改「上下文窗口」「最大输出 tokens」→ 出现「未保存」→ 点「保存」→「已保存」。
4. 点「测试」→ 按钮 loading → 旁侧显示「通过 · 耗时 —」。
4b. 点「填入模型信息」→ 按钮 loading → 模型规格字段被填入、来源变为「models.dev」、按钮旁提示已填入；切到未匹配模型点同按钮提示「未找到匹配」。
4c. 点「新增供应商」→ 弹窗：搜预设 / 选预设 / 填名称与 Base URL / 展开高级改超时 → 测试连接内联显示结果 → 保存并拉取模型；点左树供应商行 ⋯ → 编辑 → 弹窗预填含超时与（已配置）API Key，保存后左树供应商名更新。
5. 供应商行点击 ⋯ → popover 四个动作；点「刷新模型列表」→ toast/结果；点「删除」→ 确认 dialog → 确认后移除。
6. 工具条切「空配置」→ 左侧导航两项亮红点、模型区显示空态；切「已配置」→ 红点消失。
7. 缩窄视口 → 只显示列表；点模型 → 详情 + 「返回模型列表」。

## Acceptance

### Delivery Contract（v1 交付合同）

> 归档对账由 `scripts/harness/ui-verification-trace.sh` 机检：`ui-verification/report.md` 里每个 A-ID 的最新判定必须是 `pass`，且该条依据必须点名本行声明的每个视口的真实 PNG（读 IHDR 宽高，不信文件名）。
> 取证环境走**临时库 + 临时后端实例**（不往真库写模型字段变更 / 删除供应商）；种子从真库只读导出 `ai_vendors` / `ai_models` / `ai_routes` / `ai_route_models`。模型不可达时测试按钮相关项按「未覆盖 + 原因」记账，由组件测试兜底。

| A-ID | 必验故事与打开状态 | 必验视口 |
| --- | --- | --- |
| A-1 | 打开 `/settings?section=ai-providers`（有供应商与模型）：显示左供应商/模型树 + 右模型详情表单两栏，无旧卡片展开表格；默认选中首模型 | 1440x900, 1920x1080 |
| A-2 | 点左栏另一模型 → 右详情切换且 URL 携带 `model=<id>`，刷新后仍选中同一模型；`model=不存在` 回退首模型且地址栏改写为实际选中的 id | 1440x900 |
| A-3 | 编辑显示名称 / 上下文窗口 / 最大输出 tokens / 图片输入 → 显示未保存 → 保存成功 → 刷新后字段值保持；上下文小于输出上限时被拒并提示 | 1440x900 |
| A-4 | 模型级「测试」按钮加载 → 成功（含耗时）或失败原因内联在按钮旁，不弹窗 | 1440x900 |
| A-5 | 供应商行 ⋯ popover 含刷新模型列表 / 测试连接 / 编辑 / 删除；刷新后手填的上下文等字段不丢；删除走既有确认对话框（列明级联） | 1440x900 |
| A-6 | 侧栏红点：空配置（无可用模型、必填/关键路由空）时 AI 模型与能力路由都亮；配好可用模型后 AI 模型红点消失；必填/关键补齐后能力路由红点消失；可选未配不亮 | 1440x900 |
| A-7 | 状态矩阵：左栏加载骨架、列表失败错误条 + 重试、0 模型提示；空供应商页面级空态；保存失败 `AppSaveStatus` 错误态保留草稿 | 1440x900 |
| A-8 | 窄屏 375：侧栏抽屉导航；模型管理列表与详情互斥切换可往返（返回模型列表）；无横向溢出 | 375x812 |
| A-9 | 既有行为不回归：新增/编辑供应商打开 VendorDialog，自动拉起本地模型开关与向量维度块仍在且可用，模型 stale 标签可见 | 1440x900 |
| A-10 | 宽屏 1920 详情区为两栏（左表单 + 右侧信息卡：模型概览 / 使用此模型的能力路由 / 供应商与端点）；点能力路由项跳到能力路由页对应 capability；1440 宽度时信息卡折到表单下方 | 1440x900, 1920x1080 |
| A-11 | 模型规格区「填入模型信息」：命中 models.dev 时填入上下文 / 输出上限 / 图片输入并标来源 models.dev（未保存），手改字段后来源变回手工填写；未匹配 / 上游不可用内联提示不改变字段；保存后刷新仍保留来源 | 1440x900 |
| A-12 | 供应商新增/编辑弹窗：新增可搜索预设并选自定义，高级展开看到超时默认 600 且 <1 被拒，测试连接内联结果不离弹窗，保存中锁定；关闭后重新打开搜索框为空；编辑预填含超时与（已配置）API Key 可保留/清除，保存后更新；模型详情信息卡「供应商与端点」显示超时（只读） | 1440x900 |

- 组件 / 单元测试（真实存在的文件）：`front/app/features/ai/components/AIProviderManagement.test.ts`、`AIModelDetail.test.ts`（新增）、`front/app/features/ai/composables/useAIModels.test.ts`（或新增 composable 测试）、`front/app/features/settings/components/SettingsSidebar.test.ts`、`SettingsWorkspace.test.ts`、`front/app/features/settings/composables/useSettingsNavAlerts.test.ts`（新增）、`backend-go/internal/admin/handler/ai_handler_test.go`、`backend-go/internal/platform/modelcatalog/modelsdev_test.go`（新增）。
- **agent-browser 实机取证**在 `openspec/changes/rework-ai-model-manager-and-nav-badges/ui-verification/report.md` 建账：条目格式 `### A-<N> <场景>【pass|fail|未覆盖】` + 依据行 + 截图点名；截图平铺 `ui-verification/` 根目录、文件名带视口后缀；轮次账按 `### R-<N>` 块记 `mode / items / budget / shots / reason / convergence`。
- **与批准原型的差异说明**：报告里逐项记录与 `ui-prototype/index.html` 的差异；重大差异（信息架构 / 主流程 / 布局模式）需回到用户重新审批。
