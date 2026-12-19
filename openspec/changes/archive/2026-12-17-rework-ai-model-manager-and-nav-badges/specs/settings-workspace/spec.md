## ADDED Requirements

### Requirement: AI 模型页主从分栏布局

设置工作区「AI 模型」section（`section=ai-providers`）SHALL 改为全高 split 主从分栏：左侧供应商 / 模型树（分组、启用计数、模型行与选中态、状态标记、供应商 popover 菜单），右侧选中模型详情表单。桌面视口下两栏 SHALL 同时可见，SHALL NOT 再渲染旧供应商卡片；「自动拉起本地模型」开关、向量维度只读块与「新增供应商」入口 SHALL 保留。

#### Scenario: AI 模型页渲染主从分栏

- **WHEN** 用户打开 `/settings?section=ai-providers` 且已有供应商与模型
- **THEN** 页面 SHALL 显示左侧供应商 / 模型树（含分组、计数、模型状态标与选中态）与右侧选中模型的详情表单；SHALL NOT 出现旧供应商卡片展开表格

#### Scenario: 供应商 popover 菜单承载既有操作

- **WHEN** 用户点击某个供应商行的「更多操作」按钮
- **THEN** 弹出 popover 菜单，含刷新模型列表 / 测试连接 / 编辑 / 删除；点击编辑打开既有 `VendorDialog`；点击删除打开既有确认对话框（列明将删除的模型数与解除的绑定数）

#### Scenario: 新增供应商与既有入口保留

- **WHEN** 用户打开 AI 模型页
- **THEN** 页面 SHALL 保留自动拉起本地模型开关、向量维度只读块与「新增供应商」按钮，点击后打开既有 `VendorDialog`

### Requirement: AI 模型页选择态与窄屏

选中模型 SHALL 由 URL 查询参数 `model=<id>` 承载（`/settings?section=ai-providers&model=<id>`）；刷新或深链打开后可还原同一模型；缺省或非法值 SHALL 回退到模型树排序（供应商顺序 → 模型名）后的首个模型，并把 URL 改写为该模型的 id。窄屏（<768px）下模型管理 SHALL 线性化为列表与详情互斥切换，详情提供「返回模型列表」入口，SHALL NOT 出现横向溢出。

#### Scenario: 选中模型由 URL 承载并在刷新后还原

- **WHEN** 用户在左侧点击另一个模型
- **THEN** URL SHALL 更新为携带 `model=<该模型 id>`，右侧详情切换为该模型；刷新页面后仍选中同一模型

#### Scenario: 非法 model 参数回退首模型

- **WHEN** 用户打开 `/settings?section=ai-providers&model=不存在` 或省略 `model`
- **THEN** 工作区 SHALL 选中模型树排序（供应商顺序 → 模型名）后的首个模型，不出现空白或错误，且地址栏改写为 `model=<首模型 id>`

#### Scenario: 窄屏模型列表与详情互斥切换

- **WHEN** 视口宽度小于 768px 且用户点击某个模型
- **THEN** 页面 SHALL 从列表切换到该模型详情并显示「返回模型列表」，点击后返回列表；页面无横向溢出

### Requirement: AI 模型页详情信息卡

模型详情区 SHALL 在详情内容宽度 ≥1080px 时显示为两栏：左可编辑表单 + 右只读信息卡（模型概览（含数据来源：models.dev / 手工填写）、使用此模型的能力路由、供应商与端点（含供应商超时只读，缺省按 600 秒））；窄容器 SHALL 折为单栏并把信息卡排在表单下方。信息卡 SHALL 只读、不含可编辑控件，且 SHALL NOT 显示最近调用 / 延迟 / 用量数据。

#### Scenario: 宽容器详情区显示右侧信息卡

- **WHEN** 用户在 1920 宽桌面打开 AI 模型页并选中模型
- **THEN** 详情区 SHALL 为两栏：左表单 + 右只读信息卡（模型概览（含数据来源）/ 使用此模型的能力路由 / 供应商与端点（含供应商超时只读））

#### Scenario: 能力路由依赖列出绑定能力并可跳转

- **WHEN** 选中模型被 `embedding` 与 `topic_tagging` 能力路由绑定，用户点击其中一条
- **THEN** 信息卡 SHALL 列出这两条能力的中文名，点击后跳转到 `/settings?section=capability-routes&capability=<该能力 key>`；模型未被任何能力路由绑定时显示「未被任何能力路由使用」

#### Scenario: 窄容器信息卡折到表单下方

- **WHEN** 视口宽度使详情区内容宽度小于 1080px（如 1440 宽桌面）
- **THEN** 详情区 SHALL 为单栏，信息卡排在表单下方且无横向溢出

### Requirement: 设置导航未配置红点

设置页左导航（桌面侧栏与移动抽屉同构）SHALL 在导航项上渲染未配置红点，仅限「配置 · AI 模型」与「配置 · 能力路由」两项：

- **AI 模型**：`GET /api/ai/models` 中没有任何 `usable=true` 的模型时显示红点。
- **能力路由**：必填能力（`embedding`、`topic_tagging`）或关键能力（`digest_polish`）任一在 `GET /api/ai/routes` 中的绑定链表为空时显示红点。
- 判定 SHALL 为静态未配置口径（只看接口返回的数据库派生状态），SHALL NOT 主动探测模型可达性或调用健康接口。
- 数据加载中或任一接口请求失败时 SHALL NOT 显示红点（fail-open，避免误报）。
- 红点 SHALL 为无数字的小圆点，带「未配置」语义（`title` 与无障碍文本）；其它导航项（含可选能力、数据源等）SHALL NOT 显示红点。
- 在模型页保存模型 / 启用开关，或在能力路由页保存路由后，左导航红点 SHALL 即时更新，无需手动刷新整个页面。

#### Scenario: 无可用模型时 AI 模型亮红点

- **WHEN** `GET /api/ai/models` 返回空，或没有任何模型同时满足启用、状态 ok 且所属供应商启用
- **THEN** 设置导航「AI 模型」条目 SHALL 显示红点；配置出可用模型后红点消失

#### Scenario: 必填或关键能力路由未配时亮红点

- **WHEN** `GET /api/ai/routes` 中 `embedding`、`topic_tagging`、`digest_polish` 任一能力没有任何绑定
- **THEN** 设置导航「能力路由」条目 SHALL 显示红点；三者补齐绑定后红点消失

#### Scenario: 可选能力未配不亮红点

- **WHEN** 仅可选能力（如 `summary`）没有绑定，必填与关键能力均已配齐
- **THEN** 设置导航「能力路由」条目 SHALL NOT 显示红点

#### Scenario: 红点不因加载失败或网络波动误报

- **WHEN** 红点数据请求仍在加载或请求失败
- **THEN** 两个条目 SHALL NOT 显示红点；数据成功返回后按静态规则显示

#### Scenario: 保存后红点即时更新

- **WHEN** 用户在 AI 模型页启用一个可用模型并保存成功，或在能力路由页补齐必填 / 关键绑定并保存成功
- **THEN** 设置导航对应条目的红点 SHALL 立即消失，无需手动刷新页面
