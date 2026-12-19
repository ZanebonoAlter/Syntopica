# UI Review · rework-settings-ia-and-ai-guidance

## 结论（一句话）

三区导航、能力分档和换模型前的重算提醒已能看懂，未发现重大原型偏离，但关键文字对比度不足，且四态和标准窄屏证据不完整，暂不建议签收。

## 必须修（影响可用性 / 违背契约 / 重大差异）

### R-1 2026-12-14【Medium】[U-1] 保存、确认与只读说明的文字对比度未达下限
- **状态**：待处理
- **位置**：`A2-routes-master-detail-1440x900.png` 中栏选中项、右上「保存路由」；`A8-embedding-confirm-dialog-1440x900.png` 右下「确认保存」；`A9-ai-providers-dimension-toggle-1440x900.png` 开关下方说明和「2560 维」下方只读说明。
- **问题**：最需要读准的操作和限制使用了浅色小字，低于 `prototype-content.md:71–80` V1 普通文字 4.5:1 下限。原型本身也有这个问题。
- **证据**：按 PNG 文字区域底色与笔画最大反差像素计算相对亮度比（不是目测）：选中项 `#d94a4a / #f7e9e5` 为 3.53:1；两个主按钮 `#faf7f2 / #d94a4a` 为 3.91:1；两处说明 `#8a8a8a / #faf7f2` 为 3.23:1。`proto-capability-routes-1440x900.png` 右上保存按钮同为 3.91:1，原型色值见 `../ui-prototype/index.html:18–31,173`。
- **建议**：选用更深的文字、选中态和主按钮底色组合，保留必填红、可选中性的区分；在 A-2、A-8、A-9 复测小字和按钮，若改公共色值按实际影响扩大复验范围。

### R-2 2026-12-14【Medium】[U-2] 补齐四态、关键档和窄屏证据再签收（取证缺口，非已证实的实现失败）
- **状态**：待处理
- **位置**：`A6-consequence-required-alert-1440x900.png`、`A6-consequence-optional-neutral-1440x900.png` 右栏只覆盖两档空链；`A4-chain-removed-back-to-two-1440x900.png` 中栏「日报润色」仍为已配 2；`A9-ai-providers-dimension-toggle-1440x900.png`、`A9-ai-providers-dimension-toggle-1920x1080.png` 上方维度块均为正常值；`A12-narrow-routes-detail-only-375x812.png` 是唯一窄屏尺寸的详情。
- **问题**：`report.md:83–89` 所列 33 张实机图覆盖了交付表指定尺寸，但不能据此判定 `ui-design.md:147–160` 四态齐全、D2 关键档警示合格或 `layout.md:221–226,254–258` 窄屏基线完整。未见这些状态不等于缺功能。
- **证据**：缺实机证据（需要：1440×900 路由列表/详情加载骨架、加载失败与就地重试、保存失败与重试、日报润色摘空后的列表标记和详情后果；维度加载、空「尚未产生向量」、错误与重试）。缺实机证据（需要：375×667、390×844 抽屉、列表、详情往返；375 宽加载、空、错误时的文字与操作可达性）。375×812 满足本次 A-1/A-12 明列尺寸，不能替代通用标准另两档。
- **建议**：主线程派增量取证，分别挂到 A-1/A-12、A-2/A-6/A-7/A-8、A-9。确认错误能说明失败对象并可重试，维度失败不挡其余操作，关键档说明只影响相应链路而不暗示全局暂停。若沿用交付表窄屏特例，请明确记录与标准的差异及裁定，勿直接把缺图项报通过。

## 应该修（工艺 / 文案 / 一致性）

### R-3 2026-12-14【Medium】[U-3] 换绑确认框里看不到从哪个模型换到哪个模型
- **状态**：待处理
- **位置**：`A8-embedding-confirm-dialog-1440x900.png` 正中标题与三条后果之间、底部按钮区。
- **问题**：遮罩把背景链条模糊掉，框内只有通用后果和「取消 / 确认保存」。用户无法在最后一步核对目标，也看不出取消会撤回本次换绑草稿。
- **证据**：批准原型 `../ui-prototype/index.html:842–855,1685–1697` 有新旧绑定摘要、「取消则绑定不变」和「确认换绑」。实机三条风险均在，未承诺具体新维度，故不判 D3 主流程失败。
- **建议**：恢复「原模型 → 新模型」或新增模型名、简短取消说明和「确认换绑」。长路径优先显示可识别的模型名；保留已有三条后果，不预测新维度。

### R-4 2026-12-14【Medium】[U-4] 「关闭 / 继承」没说明控制的是什么，草稿又像已生效
- **状态**：待处理
- **位置**：`A4-chain-added-third-model-1440x900.png` 右侧链行下拉、中栏「已配 3」和右上保存区；`A12-narrow-routes-detail-only-375x812.png` 两行模型下方。
- **问题**：红色「关闭」紧挨排序与移除，容易读成模型已关闭；「继承」也没指明对象。加到链尾后数量立即变了，保存按钮旁没有未保存提示。
- **证据**：A-4 画面里详情仍写「正常」，首行却写红色「关闭」，没有可见的「思考档」标签。对比 `A4-chain-removed-back-to-two-1440x900.png`，数量和链条变化而保存区相同。`A7-required-cleared-saved-alert-1440x900.png` 保存后该处才有「已保存」。
- **建议**：桌面给该列一个「思考档」标签，窄屏用「思考：关闭 / 继承」；仅有草稿时在保存旁显示「未保存」，不必常驻「未改动」。

### R-5 2026-12-14【Low】[U-5] 诊断页缺 Key 的提示没有指到实际配置入口
- **状态**：待处理
- **位置**：`A10-runtime-datasource-status-no-config-controls-1440x900.png` 右上 FRED、左侧第三张 UN Comtrade 卡红字及左侧导航。
- **问题**：卡片标题也是「研究数据源」，红字让用户去设置界面「研究数据源」配置，但侧栏没有同名入口；用户已经在设置页，容易继续在诊断面板找输入框。
- **证据**：图中侧栏只列「数据源与网络」，「研究数据源」是其子标签（`../ui-design.md` Information Architecture）。两张卡都先给环境变量名和配置文件兜底，未给完整可见路径。
- **建议**：先写「缺少订阅 Key，去 配置 → 数据源与网络 → 研究数据源」，最好提供直达链接；不在诊断面板新增输入框。

### R-6 2026-12-14【Low】[U-6] 两个定时设置的标题和保存按钮没有对齐
- **状态**：待处理
- **位置**：`A10-schedule-settings-daily-time-1440x900.png` 顶栏副标题及上下两张时刻卡。
- **问题**：副标题只说日报，下面还可设置版块升级建议；上卡有时钟图标、下卡没有，标题起点与两个「保存」按钮的间距都不同。
- **证据**：两处时间框左沿相同，保存按钮左沿却分别约为 x=445、433；上卡标题缩进而下卡贴左。原型 `../ui-prototype/index.html:1464–1478` 只画了日报。
- **建议**：统一时间框与保存按钮间距、标题起点，副标题覆盖两项或省略。不要因原型少一项而删掉现有配置。

## 移交（属于代码/制品审查范畴，不在本档处理）

- `A4-chain-added-third-model-1440x900.png` 中栏关键档称「其余不受影响」，右侧用途另列泳道趋势「近 14 天」。请制品审查核对这里的影响边界；画面没有声称缺日报润色会全局暂停。主线程已告知「生成失败」改回「生成不出来」，旧图仍是前者，不重复报修，也不视作已见新图。
- `A10-schedule-settings-daily-time-1440x900.png` 下方多一个可保存时刻，交制品审查核实保留项与契约清单口径。`../ui-design.md` 的 Interaction Contract 要求取消回退草稿，Prototype 末尾却写「只要求不写入」，请统一为前者。
- `A1-settings-narrow-default-375x812.png` 下半区提示「从左侧列表中选择」，实际列表在上方且为空；`A1-settings-three-zone-nav-1440x900.png` 右栏也让用户从空列表选择。订阅源内部版式本轮明确不重排，作为存量观察移交，不计本轮阻断。
- 后端数据、状态机与接口正确性未审。未把截图看不出的组件实现、焦点陷阱、动画或浏览器行为认作已验证。

## G1 / G2 / G3 复核

| 目标 | 判定与证据 |
| --- | --- |
| G1 哪些要配、缺了影响谁 | **部分验证**。`A2-routes-master-detail-1440x900.png` 左栏按 2 必填、1 关键、6 可选分组，每项有状态，无完成度打卡。`A6-consequence-required-alert-1440x900.png` 明说暂停及翻译受影响；`A6-consequence-optional-neutral-1440x900.png` 说明文章总结的备用路径。必填是直角红竖条，可选无警示条；关键档未配置与其余可选逐条后果未见图。用词「供血对象」「计入配置阻塞统计」偏内部口径，分别可简化为「用于」「都不可用时不生成总结」。 |
| G2 配置与诊断分开 | **已展示的入口分开**。`A1-settings-narrow-drawer-375x812.png` 分区明确；A-10 四个诊断页未发现可编辑配置，手动执行是允许的运维操作。开关在 A-9，定时输入在配置区。缺实机证据（需要：1440×900「数据源与网络 → 研究数据源」Key 面板，验证配置侧也没有连通状态卡），不外推到所有面板。 |
| G3 维度可见、换绑前提醒 | **核心路径符合**。两张 A-9 上部均清楚显示 2560 维、来源 qwen3-embedding、存量 3 行，未见维度输入项。A-8 框内写明可能变维、全量重算、重建索引，未发现静默换绑的画面证据。取消后的可见回退仍需补证。 |

### 逐项核图与状态边界

已逐张读取同目录 33 张实机 PNG 和 2 张原型 PNG。33 张实机图路径与 R-1 `shots` 一致，IHDR 与文件名尺寸一致。下表只判可见内容；`report.md` 的操作记录不能代替画面。

| 合同项 | 已见画面与复核边界 |
| --- | --- |
| A-1 | `A1-settings-three-zone-nav-1440x900.png`、`overview-settings-default-full-1440x900.png` 三区八项，首屏未见重叠；`A1-settings-narrow-default-375x812.png`、`A1-settings-narrow-drawer-375x812.png` 汉堡与抽屉可辨，按钮自然换行。旧键跳转、标题不可点及页面滚动尺寸仅有报告记录。 |
| A-2 | `A2-routes-master-detail-1440x900.png`、`A2-routes-master-detail-1920x1080.png` 侧栏、列表、详情并排；模型池未常驻。宽屏链行与添加按钮右沿一致，右侧留白收住阅读宽度，未发现挤压。 |
| A-3 | `A3-routes-url-capability-selected-1440x900.png`、`A3-routes-url-invalid-falls-back-first-1440x900.png`、`A3-routes-focus-capability-alias-1440x900.png` 分别选中主题提取、向量嵌入、AI 生成检测，列表与详情一致。截图不含地址栏，刷新和参数变化仅有报告记录。 |
| A-4 | `A4-add-model-popover-anchored-1440x900.png` 右上浮层与按钮右沿贴齐，下方有小间隙；分组、灰字「已在链中 / 不收该类型」和可选项可辨，长路径换行未被切断。`A4-chain-added-third-model-1440x900.png` 与 `A4-chain-reordered-down-1440x900.png` 文件哈希相同，符合下移复原，但不能单靠这两图证明按钮调序；缺实机证据（需要：1440×900 上移后第 2 项是 deepseek-v4-pro）。`A4-chain-removed-back-to-two-1440x900.png` 已回到两项。 |
| A-5 | `A5-chain-drag-reorder-1440x900.png` 首行已换成 qwen4，握把可见。报告记录从整行发起拖拽，未能独立证明从握把起拖；未发现拖拽是唯一入口。 |
| A-6 / A-7 | A-6 两张空链均有「未配置」、后果和添加入口，无空拖放槽；必填红、可选中性。`A6-configured-no-consequence-1440x900.png` 右侧已配后无后果块；`A7-required-cleared-saved-alert-1440x900.png` 右上「已保存」与警示并存。固定九项列表本身不应有空列表态。加载、错误、关键档见 U-2。 |
| A-8 | `A8-embedding-confirm-dialog-1440x900.png` 居中、遮罩完整，取消与确认清楚；`A8-embedding-confirmed-saved-1440x900.png` 显示新模型和「已保存」；`A8-embedding-cleared-saved-no-dialog-1440x900.png` 红块写明全局暂停、检索退回关键词，旁有添加入口。清空不另弹窗的取舍可理解；静帧只能说明保存后无框。报告记载取消回退，缺实机证据（需要：1440×900 取消后原链、清空保存前警示、保存中禁用与失败重试；键盘 Tab 焦点可见、Esc 关闭及焦点回返的操作记录）。未从鼠标态无焦点环推断焦点失效。 |
| A-9 | `A9-ai-providers-dimension-toggle-1440x900.png`、`A9-ai-providers-dimension-toggle-1920x1080.png` 均为正常态。只读块、独立开关和供应商卡片未混淆；缺其余三态，不能判断空态指引及重试是否合理。 |
| A-10 | `A10-runtime-ai-health-no-config-controls-1440x900.png` 为未就绪、可重新检测；`A10-runtime-queues-no-config-controls-1440x900.png` 为空队列；`A10-runtime-schedulers-no-config-controls-1440x900.png` 有执行按钮；`A10-runtime-datasource-status-no-config-controls-1440x900.png` 有测试连通，无 Key 输入。`A10-schedule-settings-daily-time-1440x900.png` 才见时间框。诊断的未就绪、空队列不是路由或维度的错误、空态。 |
| A-11 | `A11-detail-text-horizontal-1440x900.png`、`A11-detail-text-horizontal-1920x1080.png` 供血长句单行，红块两条自然排布，选中与未选中必填均为直角竖条，未发现原型括号瑕疵。 |
| A-12 | `A12-narrow-routes-list-only-375x812.png`、`A12-narrow-routes-detail-only-375x812.png`、`A12-narrow-routes-back-to-list-375x812.png` 列表与详情互斥，返回后日报润色高亮；长说明自然两行，操作另起一行，未发现横向溢出、重叠或截断。 |

**轮次账**：`report.md` 仅 R-1，`full` 理由为首次全量，A-1…A-12 齐全，`budget: ok`，有 `convergence: 首轮，无历史轮次`。首轮没有可比 delta，不要求虚构上一轮；未见 `derived-from` 文件→组件→条目映射，不能据此证明影响范围已穷尽。后续建议按上述缺口和触达组件补 delta，不重拍无关页面；终版应写明上一轮 delta 无新增 fail。未改动实机账。

## 设计质量四项评分

| 维度 | 分数 | 理由 |
| --- | --- | --- |
| 设计质感 | 4/5 | A-2 暖底、细分隔与紧凑列表连贯，宽屏右侧留白服务阅读；A-10 定时卡细节不统一。 |
| 原创性 | 4/5 | A-6 用分组位置、直角短线和按需后果表达业务轻重，没有给九条能力堆徽章。 |
| 工艺细节 | 3/5 | A-4 浮层锚定、A-11 长句和 A-12 换行处理得当，但小字对比度与时间表单对齐拉低评分。 |
| 功能可用性 | 3/5 | 主路径无需拖拽，换绑有事前确认；确认对象缺席、思考档语义不明，恢复路径证据不全。 |

## 与原型的差异裁定

**重大差异：已见画面未发现。** 三区八项、嵌套主从分栏、窄屏单栏往返、点选添加和换绑前确认均保留。未见需要重新批准的信息架构、主流程或布局模式改变。原型工具条、示例数据与真实数据差别不计偏离。

| 对照项 | 裁定 |
| --- | --- |
| 1. 关键档说明 | `proto-capability-routes-1440x900.png` 中栏与 A-2 旧图措辞不同，次要；按主线程说明已对齐，不重复要求改字。 |
| 2. 导航图标 | 同一原型图左侧纯文字，A-1 增图标，次要，保留。 |
| 3. 顶栏 | 原型固定「设置」，A-2 显示当前页，标题与内容区重复，尤其 A-12 连续两处「能力路由」。次要，保留返回和当前定位即可，重复标题可精简。 |
| 4. 思考档 | 取证报告把不同类型模型作了对比。`../ui-prototype/index.html:1264–1277` 只有向量模型显示「—」，其他模型本来就有下拉。A-2 向量行省略横线属次要；A-4 聊天模型有下拉不是偏离，语义见 U-4。 |
| 5. 未改动 | `proto-capability-routes-1440x900.png` 保存旁有「未改动」，A-2 省略可接受；编辑后的反馈另见 U-4。 |
| 6. 链行操作 | 原型已有握把和行拖拽（`index.html:1272–1282`）；A-4 把文字动作改为 ↑ ↓ ×，次要，可保留。静图不能证明图标的可访问名称。 |
| 另见：警示、浮层与确认 | 原型主题提取左侧像括号，A-11 改为直线，是修正。A-6 后果标题未重复档名，详情头部已给出，可接受。A-4 浮层省略原型「加入某能力」（`index.html:1634–1648`），背景仍看得到目标，可接受。A-8 省略新旧绑定及取消说明，次要但建议修，见 U-3。 |
| 另见：模型页和定时页 | `proto-ai-providers-1440x900.png` 将标题、开关、维度合卡并展开一位供应商，A-9 拆出标题、卡片折叠并增加合同要求的存量；次要，未发现主路径改变。A-10 多一项同类定时配置，未增加导航层级，按次要范围差异移交核对。 |

## 终审（R-3 后）

### 结论

**有条件签收** —— 三档缺配后果、配置与诊断分区、换绑前重算提醒均可辨；签收前需修正开关说明对比度，补齐窄屏与保存状态证据，并核清确认目标和成功画面为何不同。

### 上轮条目关闭情况

以本表为准，首轮记录保留。对照 `../intent.md:21–23`、`../ui-design.md:76–95,147–180,278–296`，逐张查看 R-2 的 41 张和 R-3 的 4 张，按需回看首轮。下列路径均相对本目录。对比度按 PNG 局部底色与文字笔画最大反差像素计算，不把报告中的数值当作画面。

| 条目 | 状态 | 证据（截图文件名 + 画面位置） |
| --- | --- | --- |
| U-1 对比度 | **未关闭** | `A2-routes-master-detail-r2-1440x900.png` 中栏选中「主题提取」4.78:1；`A9-ai-providers-dimension-normal-r2-1440x900.png` 维度下方只读说明 6.45:1。**同卡上半部**「后端启动时…请确保命令可信」仍为 `#8a8a8a / #faf7f2`，3.23:1（x=320–809、y=242–257）；`A9-ai-providers-dimension-normal-r2-1920x1080.png` 同处和 `A12-narrow-dimension-loading-r2-375x812.png` 开关左下两行也为 3.23:1。请单独加深该说明至 ≥4.5:1（`AIProviderManagement.vue:241–244`），复验 A-9。主按钮已按用户裁定排除。 |
| U-2 状态与视口 | **未关闭（缺证）** | `A6-critical-digest-polish-empty-r2-1440x900.png` 中栏琥珀竖条、右栏「不触发全局暂停」已补；加载和维度四态见下。`A1-settings-narrow-drawer-r2-375x667.png` 只有抽屉，`A12-narrow-routes-detail-only-r2-375x812.png` 是 812 高的空链。没有 390×844 图，也未见换绑保存中、失败再重试的画面。 |
| U-3 核对换绑对象 | **关闭** | `A8-embedding-confirm-dialog-r2-1440x900.png` 居中框首段完整显示 `qwen3-embedding → Qwen3-Embedding-4B-Q6_K.gguf`，下列可能变维、全量重算、重建索引，底部说明取消不保存，主按钮为「确认换绑」。未发现新维度承诺。保存结果另见 R-7。 |
| U-4 思考档和草稿 | **未关闭（仅窄屏缺证）** | `A4-chain-added-third-model-unsaved-r2-1440x900.png` 右栏三行「思考档 关闭 / 继承」和右上「未保存」均清楚；`A4-chain-moved-up-r2-1440x900.png` 第二项已是 deepseek-v4-pro。`A12-narrow-routes-detail-only-r2-375x812.png` 下半部无模型，不能验证「思考：」；首轮 `A12-narrow-routes-detail-only-375x812.png` 有两行但仍是旧样式。`ThinkingLevelSelect.vue:65–66,89–93` 有短标签分支，不代替画面。 |
| U-5 缺 Key 去向 | **关闭** | `A10-datasource-missing-key-hint-r2-1440x900.png` 右上 FRED、左列第三张 UN Comtrade 均有带下划线的完整路径；`A10-config-research-datasources-keys-r2-1440x900.png` 左栏「数据源与网络」、顶栏「研究数据源」选中，下面两张是 Key 表单、开关和保存按钮，未发现连通卡。具体跳转参数只见操作记录。 |
| U-6 时刻卡 | **关闭** | `A10-schedule-cards-aligned-r2-1440x900.png` 顶栏副标题覆盖日报和版块升级建议；两张卡时钟、标题、21:00 / 06:30 输入框和保存按钮分别上下对齐，未发现错位。 |

### R-2 / R-3 新发现

### R-7 2026-12-14【Medium】[A-8] 换绑确认目标与成功图不一致，缺同一次操作的证据
- **状态**：待处理
- **位置**：`A8-embedding-confirm-dialog-r2-1440x900.png` 框首行、`A8-embedding-confirmed-saved-r2-1440x900.png` 右上成功通知和右栏唯一链行，均为 1440×900。
- **问题**：框里目标是 `Qwen3-Embedding-4B-Q6_K.gguf`，成功图里却只有原模型 `qwen3-embedding`。两图可能来自不同操作，不能据此断言产品保存错了，也不能据此验收确认后的结果。
- **证据**：首轮 `A8-embedding-confirmed-saved-1440x900.png` 右栏确有目标文件名，但当时框内还没有模型摘要；`A8-cancel-focus-returned-r3-1440x900.png` 是取消，不是确认。`A8-embedding-cleared-saved-no-dialog-r2-1440x900.png` 证明清空后有红色警示，不能代替非空换绑。
- **建议**：先核对 R-2 是否有反向换回的独立记录。若没有，请主线程补同一次 1440×900 换绑的确认摘要和成功链行，确保目标一致；若确实保存后仍显示旧模型，移交 code-review。

**其余签收条件（只需 delta）**

1. U-1 按表修复。U-2 / U-4 合并补 A-1、A-12：375×667 列表→有模型的详情→返回；390×844 抽屉及同一往返。至少一张 375 宽详情同时展示「思考：」、调序控件和「未保存」，核对可达性。`layout.md:222–226` 的两档不能由 375×812 替代。
2. A-8 补 1440×900 保存中禁用、失败关框后的错误与原链、重试确认到成功，可与 R-7 共用一组。`A2-routes-load-failed-zh-r3-1440x900.png` 是**读取**失败；`AIRouterCapabilityRoutes.test.ts:359–374` 已验证保存失败回退、重试再确认，不能证明错误文字及重试入口在实机上未被遮住。清空前警示可随拍，已有 `A6-required-empty-warning-r2-1440x900.png` 右上「未保存」与主题提取警示、`A7-required-cleared-saved-alert-1440x900.png` 保存后警示，不混作向量换绑。

**已核实的状态和交互**

- **G1 / A-2、A-4、A-6、A-11**：`A2-routes-master-detail-r2-1440x900.png`、`A2-routes-master-detail-r2-1920x1080.png` 中栏 2 必填、1 关键、6 可选；`A11-detail-text-horizontal-r2-1440x900.png`、`A11-detail-text-horizontal-r2-1920x1080.png` 右栏翻译长句均为一行，未发现挤压。`A4-add-model-popover-anchored-r2-1440x900.png` 右上候选紧贴按钮，禁用原因可读。`A6-required-empty-warning-r2-1440x900.png` 红色全局暂停、U-2 的琥珀局部影响、`A6-optional-empty-neutral-r2-1440x900.png` 中性备用路径、`A6-configured-no-consequence-r2-1440x900.png` 已配后无后果块，权重可辨。可选示例是草稿，未外推成六项逐条保存验证。
- **加载文案已关闭**：`A2-routes-loading-skeleton-r2-1440x900.png` 中栏九块、右栏五行；`A2-routes-load-failed-retry-r2-1440x900.png` 两处英文在 `A2-routes-load-failed-zh-r3-1440x900.png` 已变为中文网络提示与就地重试。`A2-routes-retry-recovered-r2-1440x900.png`、`A2-routes-load-retry-recovered-r3-1440x900.png` 两栏恢复。仅见整体失败，未见单独详情失败时列表仍可用。
- **G2 / A-1、A-10**：`overview-settings-default-full-r2-1440x900.png` 左侧、`A1-settings-narrow-drawer-r2-375x812.png` 和 667 高抽屉均见三区八项。`A10-runtime-tabs-no-config-controls-r2-1440x900.png` 当前只展示 AI 健康和重新检测，另核首轮 `A10-runtime-queues-no-config-controls-1440x900.png` 空队列及 `A10-runtime-schedulers-no-config-controls-1440x900.png` 右侧「执行」。结合 U-5、U-6，所见诊断页未发现混入配置控件。
- **G3 / A-9**：U-1 两档桌面图上部均显示 2560 维、来源、存量 3 行，未发现维度输入。`A9-dimension-loading-r2-1440x900.png` 骨架、`A9-dimension-empty-r2-1440x900.png`「尚未产生向量」、`A9-dimension-error-r2-1440x900.png` 红字和重试均在原位；`A9-dimension-error-toggle-operable-r2-1440x900.png` 错误仍在、右上开关已开启，`A9-dimension-retry-recovered-r2-1440x900.png` 恢复数值。`A12-narrow-dimension-loading-r2-375x812.png`、`A12-narrow-dimension-empty-r2-375x812.png`、`A12-narrow-dimension-error-r2-375x812.png` 卡内三态未发现截断。
- **焦点归还已关闭**：`A8-confirm-dialog-keyboard-focus-r2-1440x900.png` 框右下有焦点环；`A8-dialog-esc-focus-returned-r2-1440x900.png`、`A8-dialog-cancelled-chain-restored-r2-1440x900.png` 已回原链。`A8-esc-focus-returned-r3-1440x900.png` 环清楚落在右上「保存路由」；`A8-cancel-focus-returned-r3-1440x900.png` 鼠标态无环，两图均无草稿、仅原模型。鼠标焦点对象依据 `report.md` 的 activeElement 记录，不由静图推断。
- **弹窗内失败 toast：接受机制和单测，实机仍记未覆盖，不单独阻断。** `A8-embedding-confirm-dialog-r2-1440x900.png` 只有遮罩和确认框，无失败通知。`front/app/components/common/NotifyContainer.vue:12–17,41–46` 让通知随当前弹窗移动，新消息到达后重新置顶；同目录 `NotifyContainer.test.ts:16–37` 覆盖先有通知、打开弹窗、再报「日报生成失败」、关框归位。定向复跑该文件及 `AIRouterCapabilityRoutes.test.ts`、`ThinkingLevelSelect.test.ts`，3 文件 25/25 通过。日报失败不属本次 A-8 的必验故事，临时库不可达原因已记录；单测只证挂载和调用顺序，不证实际绘制。下次有日报上下文时补弹窗未关、错误可读的同屏图。

**轮次账**：三轮 `shots` 为 33 / 41 / 4，另两张原型，80 张均在盘且 IHDR 与清单相符。`ui-verification-trace.sh` 返回 23 条 pass、3 轮，不能替代读图。R-1 首轮 full 有理由和 convergence；R-2、R-3 的 parent 和主要文件→组件→条目映射成立，三轮预算均 ok。R-2 的 `ThinkingLevelSelect.vue` 还影响 A-12 有模型态；`NotifyContainer.vue → A-8` 不能证明日报失败通知。R-3 两项仅针对文案和回焦，未单列全量抽检；最新 A-2 只点名 1440 图，请主线程在汇总时明确引用仍有效的 `A2-routes-master-detail-r2-1920x1080.png`，下轮附同视口全量抽检。R-3 是 delta，不要求为终审再做全量；若出终版 full，须先确认并写明「上一轮 delta 无新增 fail」。

### 设计质量四项（复评）

| 维度 | 分数 | 理由 |
| --- | --- | --- |
| 设计质感 | 4/5（持平） | `A2-routes-master-detail-r2-1920x1080.png` 右侧限宽与 `A10-schedule-cards-aligned-r2-1440x900.png` 左对齐表单延续同一阅读节奏，未发现重大原型偏离。 |
| 原创性 | 4/5（持平） | `A6-optional-empty-neutral-r2-1440x900.png` 中栏同屏可比三档，右栏只交代当前能力的退路，未发现模板式打卡或徽章堆叠。 |
| 工艺细节 | 3/5（持平） | `A10-schedule-cards-aligned-r2-1440x900.png` 两卡对齐已改善；`A9-ai-providers-dimension-normal-r2-1440x900.png` 开关说明仍过浅，`A6-critical-digest-polish-empty-r2-1440x900.png` 成功通知与工具栏重叠。 |
| 功能可用性 | 4/5（原 3） | `A8-embedding-confirm-dialog-r2-1440x900.png` 可核对对象与代价，`A8-esc-focus-returned-r3-1440x900.png` 可回原位，`A10-datasource-missing-key-hint-r2-1440x900.png` 有直达入口。保存结果与窄屏链行仍待复验。 |

### 遗留（记入后续）

- **全局主题和通知位置，不阻断**：`A2-routes-master-detail-r2-1440x900.png` 右上主按钮与 `A8-embedding-confirm-dialog-r2-1440x900.png` 右下主按钮 3.91:1 依用户裁定另开 change；同张 A-2 左侧导航选中项 3.34:1、分区小标题 3.04:1 可随主题处理，不与中栏选中项或顶栏副标题混算。`A6-critical-digest-polish-empty-r2-1440x900.png`、`A8-embedding-confirmed-saved-r2-1440x900.png` 右上**成功**通知遮挡工具栏，建议移开；这是位置问题，不是弹窗遮罩回归。R-3 四张未展示成功通知。
- **移交复核**：`A6-critical-digest-polish-empty-r2-1440x900.png` 中栏已写「生成不出来」，右侧仍列泳道趋势「近 14 天」，「其余不受影响」的业务边界仍交制品审查。`../ui-design.md:90,272` 已统一取消回退；U-6 第二项同属配置，未发现新的分区问题。`A1-settings-narrow-default-r2-375x812.png` 下半区仍让用户从空的「左侧列表」选择，`overview-settings-default-full-r2-1440x900.png` 右栏也有同一空指引，仍作存量观察。
- **窄屏返回和提示**：`A12-narrow-routes-list-only-r2-375x812.png` → `A12-narrow-routes-detail-only-r2-375x812.png` → `A12-narrow-routes-back-to-list-r2-375x812.png` 返回后仅见列表且保留日报选中，未发现与 D13 冲突；静图不判刷新行为和退场动画。`A4-chain-added-third-model-unsaved-r2-1440x900.png` 链行未展示失败详情；`CapabilitySwimlane.vue:95,98` 的补充浮提示也适用 `code-style.md:188` 的 AppTooltip 约定，后续避免把错误原因只留给鼠标悬停。

## 签收（R-5 后）

### 结论

**签收** —— 上轮四项条件已关闭，R-4 发现的保存失败后「重试」被挡问题也已在 R-5 消除；对照交付合同、状态矩阵和布局合同，未发现新的阻断项。

### 上轮条件关闭情况

逐张核对 R-4 的 23 张和 R-5 的 4 张 PNG，文件、轮次清单与 IHDR 尺寸相符。以下只判画面可见结果；操作时序、按钮命中与禁用属性是取证记录，不当作从静图读出的事实。

| 条件 | 状态 | 证据（截图文件名 + 画面位置） |
| --- | --- | --- |
| U-1 开关说明（A-9） | 关闭 | `A9-ai-providers-dimension-toggle-r4-1440x900.png`、`A9-ai-providers-dimension-toggle-r4-1920x1080.png` 首卡上半部「后端启动时…请确保命令可信」均已加深。对 x=320–809、y=242–257 的 PNG 像素复算，均为 #5a5a5a / #faf7f2，**6.45:1**。下半部 2560 维、来源、存量与只读说明完整。 |
| U-2 窄屏布局（A-1、A-12） | 关闭，返回画面范围见下 | `A1-settings-narrow-drawer-r4-375x667.png`、`A1-settings-narrow-drawer-r4-390x844.png`、`A1-settings-narrow-drawer-r4-375x812.png` 左侧抽屉均见三区八项。`A12-narrow-667-list-r4-375x667.png`、`A12-narrow-844-list-r4-390x844.png` 只显示列表；`A12-narrow-667-detail-with-models-r4-375x667.png`、`A12-narrow-844-detail-with-models-r4-390x844.png` 只显示详情，左上有返回入口，两行模型和操作均在屏内，未发现横向挤压。 |
| U-2 保存中、失败与恢复（A-8） | 关闭 | `A8-swap-saving-disabled-r4-1440x900.png` 框右下确认按钮有加载标志、两按钮变淡，右上关闭入口消失。`A8-embedding-cleared-unsaved-warning-r4-1440x900.png` 右上「未保存」与中栏缺配、右栏红色后果同屏。失败后恢复见下方 R-5 对照。 |
| U-4 窄屏思考档与草稿（A-12） | 关闭 | `A12-narrow-detail-thinking-label-unsaved-r4-375x812.png` 右上「未保存」紧邻保存按钮，三条模型下方均有「思考：关闭 / 继承」和升降、移除控件，第三条也完整可见。 |
| R-7 同一次换绑目标（A-8） | 关闭 | `A8-swap-dialog-target-r4-1440x900.png` 中央从 qwen3-embedding 换到 Qwen3-Embedding-4B-Q6_K.gguf，三条后果完整；上述保存中图仍为同一目标；`A8-swap-confirmed-chain-new-model-r4-1440x900.png` 右上提示已保存，右栏唯一模型路径末段与目标逐字相同。R-2 的两张图不再作为连续操作使用。 |
| R-4 新发现：通知挡住重试（A-8） | 关闭 | `A8-save-failed-error-row-beside-toast-r5-1440x900.png` 中确认框已关，链回到 qwen3-embedding，错误和「重试」在标题下方靠左，右上通知未覆盖它们；`A8-narrow-save-failed-error-row-r5-375x812.png` 同样分行。`A8-retry-during-toast-confirm-dialog-r5-1440x900.png` 右上旧通知仍清晰，中央已重新确认 4B 目标；`A8-retry-succeeded-r5-1440x900.png` 右上「已保存」，唯一链行是同一 4B 文件。 |

**核对边界**：A-12 明列的 375×812 往返依据是 `A12-narrow-routes-list-only-r2-375x812.png` → `A12-narrow-routes-detail-only-r2-375x812.png` → `A12-narrow-routes-back-to-list-r2-375x812.png`，返回后只见列表且「日报润色」高亮。两档补充视口已见抽屉、列表和有模型详情，不把同一详情图算作两种状态。

**轮次复核**：R-4、R-5 均为 delta，父轮依次为 R-3、R-4，预算均 ok。R-4 的配置页、路由、链行和侧栏映射到 A-9、A-2/A-8、A-12、A-1；R-5 只改路由工具栏错误行，复验 A-8 并附窄屏。对照 `A8-swap-save-failed-error-visible-r4-1440x900.png` 与 `A8-swap-save-failed-error-persistent-r4-1440x900.png`，旧版要等右上通知消失才看见「重试」；`A8-swap-retry-confirmed-r4-1440x900.png` 仅显示反向恢复 qwen3-embedding，不能单独证明遮挡已修。R-5 上述同屏图及重试结果才是关闭依据。实机账检查通过（5 轮、107 张）；唯一历史 fail 已复验通过，上一轮 delta 无新增 fail。

### 设计质量四项（终评）

| 维度 | 分数 | 理由 |
| --- | --- | --- |
| 设计质感 | 4/5 | `A1-settings-three-zone-nav-r4-1440x900.png` 与 `overview-settings-default-full-r4-1440x900.png` 左侧分组、顶栏和主区间距一致，未发现重大原型偏离。 |
| 原创性 | 4/5 | `A2-routes-master-detail-r4-1440x900.png`、`A2-routes-master-detail-r4-1920x1080.png` 以三档和用途组织九项，右侧只展开选中能力，未发现无关模板装饰。 |
| 工艺细节 | 4/5 | A-9 说明对比度达标；A-12 三行草稿和 A-8 窄屏错误行均未发现操作被挤出或重试被盖住。 |
| 功能可用性 | 4/5 | A-8 保存前可核对对象、失败后能看到原链并直接重试，重试仍有风险确认；未发现恢复路径阻断。 |

### 遗留（记入后续，不阻断）

- **补充视口的返回图与文件名不符**：`A12-narrow-667-back-to-list-r4-375x667.png`、`A12-narrow-844-back-to-list-r4-390x844.png` 仍显示日报润色详情，分别与同尺寸详情图字节相同（SHA-256 前缀 a6eda682、f74cffd1）。两档返回后的列表缺实机画面，不能据此认定返回失效。建议主线程注明，后续等切换结束再留图。375×667 初始列表末行仅露上沿，静图不判滚动可达性。合同指定档的往返已有独立证据。
- **通知位置与全局配色**：R-5 两张失败图右上通知仍占据首行「保存路由」的位置，直接恢复入口「重试」已独立可见。全局通知避让与主按钮 3.91:1 对比度留待后续；本次不把主按钮记为已达标。
