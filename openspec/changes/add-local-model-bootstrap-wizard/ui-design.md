<!-- ui-impact: major -->
<!-- ui-approval: pending -->
<!-- ui-prototype: ui-prototype/index.html -->
<!-- ui-stage: data -->

# add-local-model-bootstrap-wizard · UI 设计契约

> 本 change 的 UI 主模式是 `page`（AI 模型 section 内的页内子视图 `?setup=local`）。L0 已由用户 2026-12-17 拍板：交互形态 = 页内子视图 page；路由绑定 = 最后一步勾选零绑定能力；内存不足 = 提醒不拦。原型在审批前为 `pending`。

## User Journey

**入口**
- 主：设置 → 配置 → AI 模型（`/settings?section=ai-providers`），零供应商空态卡片里的「本地模型引导」按钮。
- 次：同一页工具栏的「本地模型引导」按钮（有供应商时也能进，用于补下模型或重跑配置）。

**主任务（四步，一屏走完，可中断）**
1. **① 环境预检**：看 `llama-server` 是否找到（没找到给安装指引并可手填路径）、模型目录剩余空间、ModelScope 可达性、8080 / 8081 端口占用。
2. **② 内存与上下文**：看探测到的可用显存 / 内存（无独显时标「按系统内存估算」）、推荐的对话上下文与公式明细，可以改，也可以手填内存重算。
3. **③ 下载**：两个模型（嵌入 Qwen3-Embedding-4B Q6_K、对话 Qwen3.5-4B UD-Q6_K_XL）进度并列，每次下一个；能暂停 / 继续 / 取消，离开页面再回来进度还在。
4. **④ 配置并启动**：看生成的两条本地供应商（模型名、Base URL 8080 / 8081、上下文；启动命令已附带，不需要复制），勾选要绑定到本地模型的能力（只列当前零绑定的），提交后看启动结果，再「返回模型列表」。

**次任务**
- 重新检测预检；手填显存 GiB 与 `llama-server` 路径；改推荐上下文；在中途关页 / 刷新后回来接着看。

## Information Architecture

子视图整块替换 AI 模型 section 的主从分栏（设置页壳体与左导航不动）：

| 区块 | 内容 |
| --- | --- |
| **子视图页头** | 左「← 返回模型列表」（`AppButton variant="ghost"`，移除 `setup` 参数）；标题「本地模型引导」+ 一句说明；右「重新检测」（`AppButton variant="secondary"`）。 |
| **① 环境** | 四行检查结果，每行：状态图标 + 名称 + 结果文案 + 需要时行内操作。`llama-server` 行：找到 → 「已找到 · 版本串 · 路径」；未找到 → 「未找到」+ 安装指引链接 + `AppInput` 手填路径 + 「检测」按钮。磁盘行：「模型目录 · 剩余 X GiB / 需要 Y GiB」（不足标红并被当阻断项）。ModelScope 行：「可达 · 延迟 N ms」/「不可达」+ 「重试」。端口行：8080 / 8081「空闲」或「被占用（仅提醒，可继续）」。 |
| **② 内存与上下文** | 内存来源行：`NVIDIA · 名称 · X GiB` / `AMD · X GiB` / `未检测到独立显卡，按系统内存估算 · X GiB` / `手填`；旁「重新检测」与 `AppInput`（手填 GiB，`inputmode="decimal"`）。推荐行：`对话模型推荐上下文：N tokens`（大字）+ 公式明细（预算 − 权重 − 嵌入预留 − 计算缓冲 − 系统余量 = 可给 KV → ÷ 每 token → 取整）；`AppInput type="number"` 可改（1024–262144）。嵌入模型：「嵌入模型上下文固定 8192（不随显存变）」。内存不足警告条（`AppInput` 下方的提示行，非阻断）：「两个模型同时运行约需 X GiB，当前可用 Y GiB」。 |
| **③ 下载** | 两张模型卡并列（宽容器）或上下堆叠（窄容器）：卡头 = 模型名 + 量化 + 文件大小 + 状态徽标（待下载 / 排队中 / 下载中 / 校验中 / 已暂停 / 失败 / 已完成）；卡体 = `AppProgress`（value=已下字节，max=总字节，valueText「2.1 / 3.3 GiB · 12.3 MB/s · 剩 1 分 42 秒」）；卡脚 = 动作按钮（待下载 → 「下载」（主）；下载中 → 「暂停」；已暂停 / 失败 → 「继续」；任意非完成 → 「取消」（次要危险，需确认）；已完成 → 无动作 + 「已校验」）。失败时卡内错误行写原因。底部提示：「一次只下一个（嵌入先），可在后台进行」。 |
| **④ 配置并启动** | 上半：两条供应商预览卡（只读紧凑行，两列）：供应商名、模型名（alias）、Base URL（`http://127.0.0.1:8080/v1` / `:8081/v1`）、上下文；**启动命令默认收起**——一行「启动命令已附带（提交后自动拉起会执行）」+「查看启动命令」ghost 小按钮展开等宽命令块（提交即落库并交给既有自动拉起执行，用户不需要复制命令）。下半：「把本地模型绑定到这些能力」表：每行 = `AppToggle`（勾选绑定）+ 能力名 + 档位标（必填 / 关键 / 可选）+ 模型（嵌入能力 → 嵌入模型；其余 → 对话模型）+ 思考档（仅 LLM 能力行：`AppSelect`，默认 summary / digest_polish / open_notebook = medium，topic_tagging / feed_discovery / ai_detection = low）；已绑定能力的行为灰显只读行，文案「已有绑定，跳过」+ 不勾选；没有零绑定能力时显示「没有需要绑定的能力，可直接提交」。`AppToggle`「顺便打开自动拉起本地模型」（默认开）。主按钮「配置并启动」+ `AppSaveStatus`。提交后区：启动结果（每模型：启动中… / 已就绪 · 后端已拉起 / 未就绪（原因）），最多轮询 90 秒；成功后显示「返回模型列表」按钮。 |

- 四步区块 SHALL 常显在同一页纵向排列（带 `① ② ③ ④` 步骤序号与分隔），未解锁的区块灰显并在块头写明前置条件（如「先完成环境预检」 / 「两个模型下载完成后可配置」），点灰显区块不触发操作。
- **文案克制**：区块内只留操作必需的标签、数值与状态；解释性句子只在阻断 / 失败 / 需要指引时出现；同一个意思不在两处重复；「示例数据」标记集中一处（块头或工具条），不逐行重复；公式明细用短标签 + 数值（如「对话权重 − 3.86 GiB」）而不是整句。
- 环境预检有阻断项（`llama-server` 未找到、磁盘空间不足、ModelScope 不可达）时，步骤 ③ 的下载按钮不可用，块头写阻断原因。
- 步骤 ④ 提交按钮在下载未全部完成时禁用；提交中 loading；失败内联原因与重试；成功保留结果。
- 刷新 / 深链进入子视图时，由后端状态还原四步进度与所有可复原输入（上下文、手填内存、运行时路径、下载状态）。

## Interaction Contract

**主操作**
- 入口 → `router.push({ query: { ...route.query, section: 'ai-providers', setup: 'local' } })`；「返回模型列表」→ 移除 `setup` 并用 `router.replace`。
- 「重新检测」→ `POST /api/ai/local-models/bootstrap/preflight`（≤5 秒超时），按钮 loading，四项结果就地替换；期间旧结果保持可见。
- 内存卡「重新检测」→ `POST /preflight` 或进入页面时由 `GET /` 带出（手填内存通过 `PUT /preferences` 保存后立即重算推荐）。
- 上下文输入变化 → 失焦或「保存」由 `PUT /preferences` 落盘（不自动提交给 `apply`）；越界内联报错，不保存。
- 下载卡「下载 / 继续」→ `POST /download {action: start|resume, model}`；「暂停」→ `{action: pause, model}`；`AppProgress` 与状态徽标由 WS 事件驱动更新，页面另每 3 秒轮询 `GET /` 兜底。
- 步骤 ④「配置并启动」→ `POST /apply {bindings:[{capability, model, thinking_level?}], enable_auto_start}`；按钮 loading；返回后进入启动结果区，每 3 秒读 `GET /api/ai/health` 直到两个模型都出现在 `routes[].reachable=true` 或 90 秒超时。

**次操作**
- 取消下载：「取消」→ `AppConfirmDialog`（既有确认框）说明「会删除已下载的部分文件，再次下载将从 0 开始」→ 确认后 `POST /download {action: cancel, model}`。
- 手填 `llama-server` 路径：输入 + 「检测」→ `PUT /preferences {runtime_path}` 后重新预检；找到即行状态变「已找到」。
- 手填内存 GiB：输入 + 失焦保存 → 显示「手填 · X GiB」，推荐立即重算。

**危险操作**
- 取消下载：确认对话框（`AppConfirmDialog`，危险态），确认后才删 `.part`。

**反馈**
- 预检四项各自状态；阻断项行标红 + 块头写阻断原因。
- 下载进度：进度条 + 数字（已下 / 总量）+ 速度 + 剩余时间 + 状态徽标；三态颜色不单独承载语义（都有文字徽标）。
- 配置提交：`AppSaveStatus`（idle / saving / saved / error + 重试）；失败保留勾选状态。
- 启动结果：每模型一行「启动中…（可继续留在本页）」→「已就绪」或「未就绪 · 原因」；90 秒未就绪给「稍后在 AI 模型页查看健康，或点「重新探测」」提示（不新增按钮，指路既有「自动拉起本地模型」旁的现有 reprobe 入口或刷新页面）。

## Interaction Decisions

| ID | 决策 | 模式 | forbidden | 状态 |
| --- | --- | --- | --- | --- |
| D1 | 本地模型引导是 AI 模型 section 的页内子视图，由 URL `setup=local` 承载；四步区块常显、未解锁灰显写前置条件 | page | 不得做成分步弹窗或抽屉；不得只显示当前一步导致无法回看预检结论；不得用纯内存态承载（刷新必须能还原） | pinned |
| D2 | 两个模型的下载进度并列卡片，串行下载状态各自呈现 | panel | 不得塞进 dialog（P5 并列比较）；不得用一个总进度条代替两模型状态 | pinned |
| D3 | 取消下载走既有确认对话框，说明会删部分文件 | dialog | 不得静默取消；不得用 toast 事后告知 | pinned |
| D4 | 第④步的能力绑定用逐行开关（可多选），思考档用逐行下拉；默认只勾零绑定能力 | panel | 不得把绑定放进弹窗逐个确认；不得改绑已有绑定的能力 | pinned |
| D5 | 上下文推荐值是可见可改的数值输入，旁边常显公式明细与内存来源 | panel | 不得做成滑块（步进不直观、无法输入精确值）；不得只给一个结论数不解释来源 | pinned |
| D6 | `llama-server` 缺失时停在预检并给安装指引 + 手填路径输入 | page | 不得提供「一键安装运行时」按钮；不得跳过检测让用户走到失败 | pinned |
| D7 | 内存不足（两个模型同时运行约需 X GiB）只提醒不阻断 | page | 不得用红色阻断态拦住下载；不得替用户自动改上下文到下限 | pinned |
| D8 | 配置并启动的启动结果来自既有 `/api/ai/health` 健康快照轮询，不新增启动端点 | page | 不得在向导里直接发 `start_command` 或给「启动」按钮（N1 不做进程托管） | pinned |
| D9 | 「返回模型列表」移除 `setup` 参数回到主从分栏；完成引导后同样走它 | page | 不得把引导做成独立路由 `/settings/local-models`（与设置页 section 模型冲突） | pinned |

## Data Provenance

| 数据项 | source | 说明 |
| --- | --- | --- |
| 模型清单（两个模型名、量化、文件大小、sha256、端口、alias） | 表 `localmodel` manifest 常量（后端下发到 `GET /` 的 `manifest`） | 固定两个；原型用同一份示例数据 |
| 预检：`llama-server` 路径与版本 | api `POST /ai/local-models/bootstrap/preflight` → `runtime` | 探测结果；手填值经 `PUT /preferences` 保存 |
| 预检：磁盘剩余 / 需要 | api 同上的 `disk` | 模型目录所在分区的 `Statfs` |
| 预检：ModelScope 可达性与延迟 | api 同上 `modelscope` | HEAD 请求 ≤5s |
| 预检：8080 / 8081 端口占用 | api 同上 `ports` | 本机连一下判断 |
| 内存来源与可用量 | api `GET /ai/local-models/bootstrap` → `memory{mode, name, total_bytes, available_bytes, detected_at}` | 探测顺序 NVIDIA → AMD → 统一内存；手填覆盖 `memory_override_bytes` |
| 推荐上下文与公式项 | api `GET /` → `recommendation{context_window, terms{...}, simultaneous_bytes}` | 后端按设计 D7 公式算 |
| 下载进度（每模型 status/bytes_done/bytes_total/speed/eta） | WS 事件 `local_model_download_progress` + api `GET /` 的 `models` | WS 为主，3 秒轮询兜底 |
| 下载完成与校验 | api `GET /` → `models[].status == done` + `sha_verified` | 服务端 sha256 校验结果 |
| 供应商预览（名称 / Base URL / alias / 上下文；启动命令默认收起可展开） | 派生：后端返回 `provisioning_preview`（由 manifest + 上下文 + 运行时路径生成） | 与 Apply 落库同源；启动命令由 Apply 写入 `ai_vendors.start_command`，既有自动拉起直接执行 |
| 零绑定能力列表与默认思考档 | api `/ai/routes`（`route_models` 为空的能力）+ 前端 `useAIRoutes.routeTiers` | 已绑定能力不在可选列表，仅只读展示 |
| 配置提交结果 | api `POST /ai/local-models/bootstrap/apply` | 返回更新后 state |
| 启动结果 | api `/ai/health`（`routes[].reachable / launched_by_backend / error`） | 既有健康快照，每 3 秒轮询最多 90 秒 |
| 自动拉起开关初值 | api `/ai/health/auto-start-models`（经 `/ai/health`） | 既有接口；提交时随 `enable_auto_start` 写入 |

## 明确不做

- 不出现「安装 llama-server / 下载运行时」按钮。
- 不出现模型启停按钮、进程管理或「重启进程」控件（N1）。
- 不出现删除已下载模型文件的按钮（取消只会删未完成的 `.part`，不动已校验的完整文件）。
- 不出现 ModelScope 之外的下载源 / 镜像切换 / 自定义仓库输入。
- 不出现并行下载开关、并发数或限速（单字节/秒）输入。
- 不出现改绑已有绑定能力的控件；已有绑定的能力在表里是只读「已有绑定，跳过」行。
- 不出现价格四栏、模型级超时输入（归 rework-ai-model-manager-and-nav-badges 与既有契约）。
- 不出现新的独立路由 `/settings/local-models` 或全局主侧栏入口。
- 不出现下载期间的全屏遮罩或强制留在页面的提示（下载在后台进行，离开不打断）。
- 不出现「跳过引导/稍后配置」按钮之外的引导步骤跳过逻辑（每一步的前置条件由状态门控表达）。
- 不把启动命令做成需要用户复制粘贴的文本框或常显长文本（默认收起，提交即由既有自动拉起执行）。

## State Matrix

| 区块 | loading | empty | error | success |
| --- | --- | --- | --- | --- |
| 子视图整体 | 区块骨架（`AppSkeleton`），页头可点「返回模型列表」 | 无持久化状态：四步皆初始（预检未跑、无推荐、下载 pending、提交未做） | `GET /` 失败：顶部错误条 + 「重试」按钮；页头仍可返回 | 四步状态由后端状态还原 |
| ① 环境预检 | 「重新检测」按钮 loading，四项旧值保留 | 打开子视图未跑过预检时：四项写「待检测」+ 提示点「重新检测」 | 单项失败只标该项（`llama-server` 未找到 / ModelScope 不可达 / 磁盘不足）；有阻断项时块头写原因，③ 下载禁用 | 四项皆通过（端口占用仅为警告） |
| ② 内存与上下文 | 探测中骨架 + 「重新检测」loading | 探测全失败：来源行「未检测到，请手填」+ 手填输入；推荐不显示数值，手填后出现 | 输入越界（<1024 或 >262144 或非整数）：输入下内联报错、不保存 | 来源 + 推荐上下文 + 公式明细 + 可改输入；内存不足时额外警告行 |
| ③ 下载（每模型独立） | queued：徽标「排队中」，进度条 0 | pending：徽标「待下载」+ 主按钮「下载」 | failed：徽标「失败」+ 卡内错误原因 + 「继续」；取消确认中弹确认框 | downloading：进度条 + 已下/总量 + 速度 + 剩余；verifying：「校验中」；paused：「已暂停」+「继续」；done：「已完成 · 已校验」，无动作 |
| ④ 配置并启动 | 提交中：按钮 loading、整块禁用 | 无零绑定能力：表下写「没有需要绑定的能力，可直接提交」 | 提交失败：`AppSaveStatus` 错误态 + 内联原因 + 可重试，勾选保留；409 名称冲突标在那行 | 提交成功：`AppSaveStatus` 已保存 + 启动结果区（每模型「启动中…」→「已就绪」/「未就绪 · 原因」）+「返回模型列表」按钮 |
| 启动结果 | 「启动中…（可继续留在本页）」 | — | 「未就绪 · 原因」（健康快照 error 或 90 秒超时提示） | 「已就绪 · 后端已拉起」或「已就绪」 |

**错误恢复路径**：预检失败重检即可；下载失败 / 停滞点「继续」从断点续；后端重启后状态自动变「已暂停」，点「继续」；提交失败保留勾选可重试；启动超时提示稍后看健康，不卡在加载态。

## Layout Contract

**布局模式**：设置页壳体不变（`AppPageShell` 全高 split）；子视图在主栏内容区内用 **`contained`（1120px 居中，左右 padding 24px，超出滚动由既有主栏滚动容器承担）** 的纵向单列。四步区块依次排列，块间距 20–24px；步骤 ③ 的两张模型卡在内容宽 ≥ 880px 时两列 `minmax(0, 1fr)`，更窄时上下堆叠（`grid-template-columns: repeat(auto-fit, minmax(340px, 1fr))`）。

**目标视口**：桌面 1440×900、1920×1080；窄屏 375×812 单列堆叠、无横向溢出（命令预览等宽文本 `overflow-wrap: anywhere` + 容器内滚动）。本 change 不新增弹窗尺寸档：取消确认沿用既有 `AppConfirmDialog`。

## Component Reuse

**复用既有**
- 壳体：设置页壳体（`AppPageShell` 全高 split，不动）；子视图页头用 `AppSectionHeader`（标题 + 描述 + 动作槽放「重新检测」），返回按钮 `AppButton variant="ghost"`。
- 控件：`AppButton`（primary / secondary / ghost / danger，`loading` 态）、`AppInput`（`type="number"` / `inputmode="decimal"` / 文本路径，`error` prop 内联错误）、`AppSelect`（思考档）、`AppToggle`（能力绑定 + 自动拉起开关）、`AppProgress`（既有组件：`value` / `max` / `label` / `valueText` / `size`——步骤 ③ 进度条用它）、`AppSaveStatus`、`AppSkeleton`、`AppConfirmDialog`（取消下载）、`.scroll-thin` 全局滚动类。

**需要新增**
- `front/app/features/ai/components/LocalModelBootstrap.vue`（四步子视图）
- `front/app/features/ai/composables/useLocalModelBootstrap.ts`（状态拉取 / 动作 / WS 订阅 / 轮询兜底）
- 无新增基础组件类型；不新增 `App*` 基础组件。

**约束**：不得写裸 `<button>` / `<select>` / `<input>` / `<progress>`（`primitives-contract.test.ts` 基线不升）。

**原型元素 → App\* 统一组件映射**（原型按外壳形态画，带 `data-component` 标记；实现时 MUST 用对应的 `App*` 组件，不得照搬原型裸标签）：

| 原型元素 | 对应组件 | 关键形态 / props |
| --- | --- | --- |
| 主按钮 / 次按钮 / ghost / 危险按钮 | `AppButton` | `variant="primary"` / `secondary` / `ghost` / `danger`；`loading` 保留标签 + spinner |
| 文本 / 数字输入（手填内存、上下文、运行时路径） | `AppInput` | `type="number"` / `inputmode="decimal"` / `type="text"`；`inputId`；错误用 `error` |
| 思考档下拉 | `AppSelect` | `items: {label,value}[]`；`ariaLabel` |
| 能力绑定开关 / 自动拉起开关 | `AppToggle` | `modelValue` + `label` |
| 下载进度条 | `AppProgress` | `value`（已下字节）+ `max`（总字节）+ `valueText`（「2.1 / 3.3 GiB · 12.3 MB/s · 剩 1 分 42 秒」）+ `size="sm"` / `md` |
| 配置提交状态 | `AppSaveStatus` | `status: idle|saving|saved|error` + `retry` |
| 取消下载确认 | `AppConfirmDialog` | `useConfirm({title, message, confirmText, danger})` |
| 子视图页头 | `AppSectionHeader` | `title` + `description` + 动作槽 |
| 区块加载骨架 / 探测中 | `AppSkeleton` | `variant="text"/"rect"`，同形占位 |
| 滚动区 | `.scroll-thin` 全局类 | 禁止裸写 scrollbar-color |

## Prototype

见 `ui-prototype/index.html`（可点静态原型，独立 HTML + `ui-prototype/fixture.json`，不连真实 API、不改产品代码）。**当前 `ui-approval: pending`，等待用户确认后才改 `approved` 并进入实现。**

原型控件按 `App*` 统一外壳的形态绘制（`.app-btn` / `.app-input` / `.app-select` / `.app-toggle` / `.app-progress` / `.app-save-status` / `.app-section-header` / `.app-skeleton` 与 `data-component` 标记）；滚动区带 `.scroll-thin`；实现时按上表换成真实 `App*` 组件。

**产物**

| 文件 | 说明 |
| --- | --- |
| `ui-prototype/index.html` | 唯一入口原型（可点 HTML，零依赖静态页，双击打开）；含「空态入口卡 → 四步子视图」两条画面 |
| `ui-prototype/skeleton/shell.html` | L1 骨架：只有区域占位（区块 A 空态入口画面 + 区块 B 四步子视图，块头只有 ① ② ③ ④ 序号与标题占位线），无业务文案 |
| `ui-prototype/fixture.json` | 数据权威源；`index.html` 内联同一份 JSON（`<script type="application/json" id="fixture">`），改数据两处同步 |

**打开方式**：直接双击 `ui-prototype/index.html`（`file://`）；桌面看 1440×900 / 1920×1080，窄屏 375×812 看单列堆叠。

**fixture 口径**
- 业务事实：两个模型的仓库 / 文件 / 字节数 / 端口 / alias 照 `research.md` A.2 与 B 节；上下文公式与四档代入照 `research.md` C 节；能力分档与红点口径照既有契约；零绑定能力列表用示例能力（embedding 必填、topic_tagging 必填、digest_polish 关键 + 3 个可选）。
- 诚实占位：内存容量、磁盘剩余、版本串、下载速度、耗时写示例值；「示例数据」标记**集中一处**（子视图页头说明行末尾），不逐行挂徽标，不伪装成实测。
- 与真实接口解耦：不 fetch；预检 / 推荐 / 下载进度 / 提交 / 启动结果全部只改内存状态；原型顶部工具条（**不属于产品界面**）提供状态切换：① 预检四种状态（全通过 / llama-server 缺失 / 磁盘不足 / ModelScope 不可达）、② 内存示例四档（8 / 12 / 16 / 24 GiB）、③ 下载五种快照、④ 提交结果（含 409 与未就绪分支）、绑定场景（零绑定 6 项 / 无零绑定能力）。

**契约条目覆盖表**（原型完成后逐项确认）

| 契约条目 | 原型位置 | 状态 |
| --- | --- | --- |
| 空态入口卡与工具栏入口 | `#view-entry .empty-card [data-act="enter-setup"]`（主）+ `#view-entry .toolstrip__entry [data-act="enter-setup"]`（次） | 覆盖 |
| 四步区块常显与灰显锁定 | `#view-setup .setup > .step`；锁定态 = `.step--locked` + `aria-disabled="true"` + `.step__gate` 写前置条件 | 覆盖 |
| ① 预检四行（含 `llama-server` 缺失安装指引 + 手填路径） | `#step-env .check`（4 行）；缺失态 `#runtime-path` + `[data-act="detect-runtime"]` + `#step-env a.link` | 覆盖 |
| ② 内存来源标注 + 推荐上下文 + 公式明细 + 可改输入 + 手填内存 | `#step-memory .check__text` / `.recommend__value` / `.formula` / `#ctx-input` / `#mem-input` + `[data-act="apply-memory"]` | 覆盖 |
| 内存不足警告（不拦） | `#mem-warn`（`.warn-line`，非阻断，③ 仍可下载） | 覆盖 |
| ③ 两模型并列卡 + `AppProgress` + 动作按钮（下载/暂停/继续/取消） | `#step-download .model-cards > .model-card[data-model-card]`；`[role="progressbar"]#track-embedding` / `#track-chat`；`[data-act="dl-start"]` / `dl-pause` / `dl-resume` / `dl-cancel` | 覆盖 |
| 取消下载确认框（`AppConfirmDialog` 外壳） | `<dialog id="dlg-cancel" data-component="AppConfirmDialog">`（`showModal()`；确认后回「待下载」且 `aria-valuenow=0`） | 覆盖 |
| ④ 供应商预览两列（供应商名 / alias / Base URL / 上下文） | `#step-apply .preview > .preview__card`（`.kv2` 只读紧凑行；上下文值后挂「当前选择」/「固定」短标签） | 覆盖 |
| ④ 启动命令默认收起可展开 | `#step-apply .preview__card [data-act="toggle-cmd"]`（`app-btn app-btn--ghost app-btn--sm`，带 `aria-expanded` / `aria-controls`）→ `#cmd-chat` / `#cmd-embedding`（`pre.cmd-pre[hidden]`，点开才显示等宽命令块，再点「收起」） | 覆盖 |
| ④ 能力绑定表（开关 + 档位标 + 思考档下拉 + 只读「已有绑定，跳过」行 + 空表文案） | `#step-apply .bind-list > .bind-row`（6 行 `[role="switch"]` + `.tier` + `[data-think]` 下拉）+ `.bind-row--locked`；工具条「无零绑定能力」出空表文案 | 覆盖 |
| 自动拉起开关 + 主按钮 + `AppSaveStatus` + 启动结果区 | `#apply-auto-start` / `[data-act="apply"]` / `[data-component="AppSaveStatus"]` / `#apply-result .result-row` | 覆盖 |
| `App*` 统一组件外壳映射 | `.app-btn` / `.app-input` / `.app-select` / `.app-toggle` / `.app-progress` / `.app-save-status` / `.app-section-header` / `.app-skeleton` + `data-component`；子视图 ④ 已解锁时 DOM 实测 AppButton 13 / AppToggle 8 / AppSelect 5 / AppInput 2 / AppProgress 2 / AppSectionHeader 1 / AppSaveStatus 1 / AppConfirmDialog 1 | 覆盖 |
| 窄屏单列堆叠无横向溢出 | `@media (max-width: 860px)`；375×812 实测 `scrollWidth == clientWidth == 375`，`.model-cards` / `.preview` 单列、返回与各按钮可点 | 覆盖 |

**可点主链路**

1. 空配置的 AI 模型页 → 空态卡里点「本地模型引导」→ 进入 `?setup=local` 子视图（地址栏改写）；四步区块常显，③ ④ 灰显写前置条件。
2. 点「重新检测」→ ① 四项变通过；② 出现内存来源 + 推荐上下文 + 公式；③ 解锁。
3. ③ 两模型卡并列：点「下载」（嵌入先）→ `AppProgress` 走进度与速度 / 剩余时间，对话模型卡显示「排队中」；切工具条状态模拟失败 → 「失败」+ 原因 + 「继续」；点「取消」→ 确认框 → 确认后回「待下载」。
4. 两个模型「已完成 · 已校验」→ ④ 解锁：预览两条供应商（只读紧凑行：供应商名 / alias / Base URL / 上下文；**启动命令默认收起**，只有一行「已附带 · 提交后自动拉起执行」+「查看启动命令」ghost 小按钮，点开才展开等宽命令块，再点「收起」）；绑定表列零绑定能力（默认全勾、思考档可改）+ 一行灰显「已有绑定，跳过」。
5. 点「配置并启动」→ `AppSaveStatus` 保存中 → 已保存；启动结果区每模型「启动中…（可继续留在本页）」；切工具条 ④「已启动」→ 两行「已就绪 · 后端已拉起」+ 出现「返回模型列表」；点它回到主从分栏（地址栏移除 `setup`，左导航两个红点消失）。切 ④「提交失败（409）」→ `AppSaveStatus` 错误态 + 内联原因 + 「重试」，勾选保留。
6. 切工具条状态「llama-server 缺失」→ ① 显示安装指引 + 手填路径输入 + 「检测」，③ 块头写阻断原因且按钮禁用；「磁盘不足」同类。填路径后点「检测」在缺失态仍失败，切「全通过」再点变「已找到（手填路径）」。
7. 切工具条「② 内存示例」8 / 12 / 16 / 24 GiB → 推荐上下文 4096 / 62464 / 131072 / 131072、公式明细逐项跟着变；8 GiB 出内存不足警告但不拦下载；NVIDIA / AMD 时对话启动命令带 `-ngl 999`，统一内存时不带。
8. 缩窄视口到 375 → 四步区块纵向堆叠，两模型卡上下堆叠，无横向溢出。

**与契约的差异**（原型层，不改 L0）

- **URL 只做 `history.replaceState`**：进子视图写 `?section=ai-providers&setup=local`、返回移除 `setup`，但刷新不会按深链还原四步进度（原型无后端状态）；`file://` 下个别浏览器不允许改查询串时静默忽略。
- **启动结果不自动轮询**：点「配置并启动」后停在「启动中…（可继续留在本页）」，需切工具条 ④「已启动」才变「已就绪 · 后端已拉起」并出现「返回模型列表」；④「已启动（其一未就绪）」演示「未就绪 · 原因」+ 稍后看健康的提示。
- **工具条比 L0 多三组**（都不属于产品界面）：② 内存示例四档、绑定场景（零绑定 6 项 / 无零绑定能力）、④「已启动（其一未就绪）」。
- **下载推进是加速演示**：进度按示例速度的固定倍率推进，速度与剩余时间为示例数据，剩余时间与真实墙钟不一致；原卡下「原型加速演示」提示行已按文案克制删掉，示例标记集中在子视图页头说明行。
- **启动命令折叠后仍是占位路径**：展开后的命令块里运行时路径与模型目录仍是占位串（`示例数据 · 运行时路径` / `示例数据 · 模型目录`），原型不连真实路径；折叠按钮就地切换 `hidden` + `aria-expanded`（不整块重渲染），示例标记只在页头一处。
- **手填过 `llama-server` 路径后**，「已找到」行仍保留路径输入与「检测」，用来演示「工具条切全通过后点检测变找到」；未手填过时该行只有结果文案。
- **L1 骨架不写区块中文标题**：按「骨架禁业务文案」只画 ① ② ③ ④ 序号 + 标题占位线；区块名称以本文件 Information Architecture 为准。
- **端口 8081 在「全通过」场景示范「被占用（仅提醒）」**，属示例数据，让警告态无需改工具条即可见。

## Acceptance

### Delivery Contract（v1 交付合同）

> 归档对账由 `scripts/harness/ui-verification-trace.sh` 机检：`ui-verification/report.md` 里每个 A-ID 的最新判定必须是 `pass`，且该条依据必须点名本行声明的每个视口的真实 PNG（读 IHDR 宽高，不信文件名）。
> 取证环境走**临时库 + 临时后端实例**（不往真库写供应商 / 路由绑定变更）；种子从真库只读导出 `ai_vendors` / `ai_models` / `ai_routes` / `ai_route_models`。下载相关项在实机取证里以「测试替身模型文件（小文件 + 固定 sha256）」的 manifest 覆盖真实下载进度，模型不可达时启动结果按「未覆盖 + 原因」记账并由组件测试兜底。

| A-ID | 必验故事与打开状态 | 必验视口 |
| --- | --- | --- |
| A-1 | 空配置的 `/settings?section=ai-providers` 有空态「本地模型引导」入口卡（有供应商时工具栏有入口）；点击进入 `?section=ai-providers&setup=local` 四步区块常显、③ ④ 灰显写前置条件；点「返回模型列表」移除 `setup` 回到主从分栏 | 1440x900 |
| A-2 | ① 环境预检四行都能显示：`llama-server`（找到带版本与路径 / 未找到带安装指引与手填路径输入 + 检测）、磁盘剩余与需要量（不足带阻断态）、ModelScope 可达性、8080/8081 端口占用（仅警告）；「重新检测」触发后结果更新 | 1440x900 |
| A-3 | ② 内存与上下文：显示内存来源（无独显时文案含「按系统内存估算」）、推荐上下文、公式明细各项、可改上下文输入、手填内存后重算；内存不足时警告行可见但不阻断 ③ | 1440x900 |
| A-4 | ③ 下载：两张模型卡并列，嵌入先下载时进度条 + 已下/总量 + 速度 + 剩余、对话卡显示「排队中」；暂停 / 继续 / 取消 可用（取消走确认框）；刷新页面后进度与状态仍在 | 1440x900 |
| A-5 | ④ 配置并启动：两条供应商预览（Base URL 8080/8081、启动命令、alias、上下文）；能力绑定表只列零绑定能力、默认全勾、思考档默认值可改、已绑定能力为灰显只读「已有绑定，跳过」行；提交后显示启动结果区；成功后「返回模型列表」可用 | 1440x900 |
| A-6 | 失败与恢复：工具条切 llama-server 缺失 / 磁盘不足 → ① 阻断态 + ③ 块头阻断原因且下载禁用；下载失败显示原因 + 「继续」；后端重启后状态变「已暂停」+ 「继续」 | 1440x900 |
| A-7 | 窄屏 375：四步区块与两张模型卡纵向堆叠，无横向溢出，操作按钮可点 | 375x812 |
| A-8 | 既有行为不回归：返回后 AI 模型页仍为主从分栏与左导航红点口径；完成引导产生可用模型后左导航「AI 模型」红点消失；自动拉起开关仍可用 | 1440x900 |

- 组件 / 单元测试（真实存在的文件）：`front/app/features/ai/components/LocalModelBootstrap.test.ts`（新增）、`front/app/features/ai/components/AIProviderManagement.test.ts`、`front/app/features/ai/composables/useLocalModelBootstrap.test.ts`（新增）、`backend-go/internal/platform/localmodel/*_test.go`（新增：manifest / 预检 / 显存探测 / 推荐 / 下载器续传与校验 / Apply 幂等与 append-only 绑定）、`backend-go/internal/admin/handler/ai_local_model_handler_test.go`（新增）。
- **agent-browser 实机取证**在 `openspec/changes/add-local-model-bootstrap-wizard/ui-verification/report.md` 建账：条目格式 `### A-<N> <场景>【pass|fail|未覆盖】` + 依据行 + 截图点名；截图平铺 `ui-verification/` 根目录、文件名带视口后缀；轮次账按 `### R-<N>` 块记 `mode / items / budget / shots / reason / convergence`。
- **与批准原型的差异说明**：报告里逐项记录与 `ui-prototype/index.html` 的差异；重大差异（信息架构 / 主流程 / 布局模式）需回到用户重新审批。
