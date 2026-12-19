## Purpose

让全新安装（零供应商）的环境能在界面里完成本地模型的落地：从 ModelScope 下载两个固定量化模型并展示进度，按可用显存 / 内存推荐对话上下文，一键生成两条本地供应商配置与启动命令并复用既有自动拉起机制启动它们。

## ADDED Requirements

### Requirement: 环境预检

系统 SHALL 提供本地模型引导的环境预检，覆盖四项并逐项给出结果：`llama-server` 运行时（探测顺序：用户手填路径 → `PATH` 中的 `llama-server` → 数据目录约定的 `bin/llama/llama-server`；找到时带版本串与路径；都未找到时为阻断项并给出安装指引与手填入口）、模型目录所在分区的剩余空间（小于未完成文件总字节为阻断项）、`modelscope.cn` 可达性（≤5 秒探测；不可达为阻断项）、8080 与 8081 端口占用（仅警告，不阻断）。系统 SHALL NOT 安装或下载运行时本身。

#### Scenario: 运行时缺失时阻断并给手填入口
- **WHEN** 三种路径都找不到 `llama-server` 且用户打开本地模型引导
- **THEN** 预检的运行时项 SHALL 显示未找到并附安装指引与路径输入框；该项为阻断项，下载动作不可用，块头写明阻断原因

#### Scenario: 手填运行时路径后恢复
- **WHEN** 用户在运行时项填入一个可执行的 `llama-server` 绝对路径并点检测
- **THEN** 系统 SHALL 保存该路径并重新预检；该项变为已找到（含版本串与路径），阻断解除

#### Scenario: 磁盘空间不足拦截
- **WHEN** 模型目录所在分区剩余空间小于尚未完成下载的模型文件总字节
- **THEN** 磁盘项 SHALL 标为阻断项并显示剩余量与需要量；下载动作不可用

#### Scenario: 端口占用仅警告
- **WHEN** 8080 或 8081 其一已被占用但其他预检项通过
- **THEN** 端口项 SHALL 显示被占用且不阻断下载与提交

#### Scenario: ModelScope 不可达
- **WHEN** 预检期间无法在 5 秒内连上 `modelscope.cn`
- **THEN** ModelScope 项 SHALL 标为阻断项并显示重试入口；下载动作不可用

### Requirement: 显存探测与上下文推荐

系统 SHALL 按固定顺序探测可用显存（NVIDIA → AMD → 统一内存 → 手填 GiB）：每级探测 SHALL 在 3 秒内返回，失败则落下一级并记录原因；统一内存结果 SHALL 标注「未检测到独立显卡，按系统内存估算」；用户手填值 SHALL 优先于探测值并持久化。系统 SHALL 给出对话模型推荐上下文（附公式明细）与嵌入模型固定 8192；对话上下文 SHALL 可改为 1024–262144 的整数，越界时内联报错且不保存。系统 SHALL 显示两个模型同时运行约需 X GiB，可用内存不足时只提醒、不阻断。

#### Scenario: 推荐上下文公式口径
- **WHEN** 探测或手填给出可用显存 / 内存预算，且对话模型每 token KV 为 32 KiB、嵌入模型权重与固定 KV 已计入
- **THEN** 推荐上下文 SHALL 按「(预算 − 对话权重 − 嵌入权重与嵌入固定 KV − 两份计算缓冲 − 系统余量) ÷ 每 token KV」向下取整到 1024 的倍数，并夹在 4096 与 131072 之间；界面 SHALL 逐项展示公式明细

#### Scenario: 无独立显卡按系统内存估算并标注
- **WHEN** 机器没有 NVIDIA / AMD 显卡（如树莓派）且 `/proc/meminfo` 可读
- **THEN** 内存来源 SHALL 显示可用系统内存并带「未检测到独立显卡，按系统内存估算」标注，同时给出推荐上下文与公式明细

#### Scenario: 推荐上下文按四档显存给出
- **WHEN** 可用内存分别为 8 GiB、12 GiB、16 GiB、24 GiB
- **THEN** 对话模型推荐上下文 SHALL 分别为 4096（并附内存不足警告）、62464、131072、131072；嵌入模型上下文恒为 8192

#### Scenario: 手填内存覆盖并重算
- **WHEN** 用户在内存处手填 16 GiB
- **THEN** 系统 SHALL 以手填值作为预算重算推荐上下文并把来源标为手填

#### Scenario: 内存不足提醒不拦
- **WHEN** 可用内存小于两个模型同时运行约需量
- **THEN** 界面 SHALL 显示警告行且下载与提交动作仍可用

#### Scenario: 上下文越界被拒
- **WHEN** 用户把上下文改为 500 或 300000 或非整数
- **THEN** 系统 SHALL 在输入下内联报错且不保存该值

### Requirement: 模型清单与下载目录

系统 SHALL 只提供固定的两个模型清单（Qwen3-Embedding-4B Q6_K 作嵌入、Qwen3.5-4B UD-Q6_K_XL 作对话），每个清单项含仓库、文件名、字节数、sha256、别名、类型、端口、上下文策略与权重/KV 参数；下载目标目录 SHALL 为 `<SYNTOPICA_DATA_DIR>/models/<namespace>__<repo>/<file>`（默认 `~/.syntopica/models/...`），临时文件为 `<file>.part`。系统 SHALL NOT 提供 ModelScope 之外的下载源或自定义仓库输入。

#### Scenario: 清单固定且目录可配置
- **WHEN** 用户把 `SYNTOPICA_DATA_DIR` 指向外接盘并打开本地模型引导
- **THEN** 两个模型的下载路径 SHALL 落在该目录下的 `models/<namespace>__<repo>/`，界面显示的文件大小与示例清单一致

### Requirement: 断点续传下载与校验

系统 SHALL 以串行队列（嵌入先、对话后，单并发）从 ModelScope 下载模型：每次请求走 ModelScope 的下载 API 地址并跟随 302 到 CDN（不缓存 CDN 地址）；本地已有 `.part` 且大小 N>0 时 SHALL 带 `Range: bytes=N-` 续传（收到 206 续写、416 视为已下完进入校验）；下载与续传 SHALL 边写边算 sha256（续传先重读 `.part` 已下前缀补算哈希）；全部字节收齐后进入校验态，sha256 与清单一致才改名为正式文件，不一致则删除 `.part` 并把该模型标为失败。下载中 60 秒无新字节 SHALL 判为停滞失败。写盘失败（含磁盘满）SHALL 标为失败并保留 `.part`。用户 SHALL 能对每个模型暂停（保留 `.part`）、继续（从断点续传）、取消（需确认，删 `.part` 回待下载）；已校验完成的正式文件 SHALL NOT 被取消或任何引导动作删除。

#### Scenario: 续传从断点继续
- **WHEN** 某模型已下载 1 GiB 后被暂停（或后端重启），用户点继续
- **THEN** 系统 SHALL 发送带 `Range: bytes=<已下字节>-` 的请求并从该位置续写，最终校验通过且 sha256 与清单一致

#### Scenario: 校验失败删半成品
- **WHEN** 下载收到的字节 sha256 与清单不一致
- **THEN** 系统 SHALL 删除 `.part`、把该模型状态置为失败并显示原因，允许用户重新下载

#### Scenario: 取消需确认并清半成品
- **WHEN** 用户对未完成的模型点取消并在确认框确认
- **THEN** 系统 SHALL 删除该模型的 `.part` 并把状态退回待下载

#### Scenario: 已完成文件不被取消删除
- **WHEN** 某模型状态为已完成且用户对其他模型点取消或重启后端
- **THEN** 已完成的正式文件 SHALL 保持原样且状态仍为已完成（已校验）

### Requirement: 下载进度可见并可还原

系统 SHALL 持久化向导状态（下载状态与字节进度、内存探测结果与手填值、上下文、运行时路径、配置落库记录），并在状态变化时立即写入 `ai_settings` 的 `local_model_bootstrap` 键；下载进行中 SHALL 通过既有 WebSocket 广播 `local_model_download_progress` 事件（含模型、状态、已下/总字节、速度、剩余秒、错误），节流不小于 1 秒，且状态端点 SHALL 提供同样信息供前端每 3 秒轮询兜底。刷新或重新打开子视图 SHALL 从状态端点还原四步进度。后端启动时若持久化状态中任一模处于排队 / 下载中 / 校验中，系统 SHALL 把它们改为已暂停并写明「后端重启，下载已中断，可继续」。

#### Scenario: 刷新后进度仍在
- **WHEN** 下载进行中用户刷新页面或关闭后重新进入子视图
- **THEN** 界面 SHALL 显示同一进度（状态、已下/总字节），并继续接收进度更新

#### Scenario: 后端重启后变已暂停可继续
- **WHEN** 下载进行中后端进程重启
- **THEN** 启动恢复后该模型状态 SHALL 为已暂停并带原因文案；用户点继续后从 `.part` 续传

### Requirement: 生成本地供应商与模型（幂等）

两个模型都下载完成且校验通过后，系统 SHALL 允许提交配置：为每个模型创建或更新一条 `openai_compatible` 供应商（固定名、本机回环 Base URL、带启动命令、启用）并直接登记对应模型行（稳定别名、启用、对应类型、上下文与手工来源）。重复提交 SHALL 幂等更新既有行而不产生重复记录；固定名已被非本地供应商占用 SHALL 拒绝（409）；任一模型未完成 SHALL 拒绝（400）。

#### Scenario: 供应商与模型字段契约
- **WHEN** 首次提交配置成功
- **THEN** 对话供应商 SHALL 为 `base_url=http://127.0.0.1:8080/v1`、`timeout_seconds=600`、`thinking_dialect=deepseek`、`structured_output=json_schema`，嵌入供应商 SHALL 为 `base_url=http://127.0.0.1:8081/v1`、`timeout_seconds=600`、`thinking_dialect=none`、`structured_output=none`；两条供应商均 `enabled=true` 且 `start_command` 以探测到的 `llama-server` 绝对路径开头、含 `--alias <别名>` 与 `-c <上下文>`、监听 `127.0.0.1` 的 8080 / 8081（对话命令在检测到独立显卡时带 `-ngl 999`，嵌入命令带 `-c 8192 -ub 8192 --embeddings --pooling last`）；两条模型行 SHALL 分别为别名、类型 llm / embedding、`enabled=true`、`context_window` 等于用户选择值与 8192、来源手工填写

#### Scenario: 两个模型未下完不能提交
- **WHEN** 对话模型尚未完成而用户触发提交
- **THEN** 系统 SHALL 返回 400 且不创建任何供应商、模型或绑定

#### Scenario: 首次提交生成两条本地供应商与模型
- **WHEN** 两个模型均已完成且用户提交配置
- **THEN** 系统 SHALL 存在两条本地供应商（8080 / 8081，含启动命令）与两条启用模型（别名分别为 `qwen3.5-4b-ud-q6_k_xl`、`qwen3-embedding-4b-q6_k`）

#### Scenario: 重复提交幂等
- **WHEN** 用户对同一机器第二次提交配置
- **THEN** 供应商与模型 SHALL 按固定名与别名更新既有行，行数与首次提交后一致，无重复记录

#### Scenario: 固定名被非本地供应商占用
- **WHEN** 已存在与固定名同名但 `base_url` 不是本机回环地址的供应商
- **THEN** 提交 SHALL 返回 409 且不修改该供应商

### Requirement: 路由绑定只追加零绑定能力

配置提交时系统 SHALL 只把本地模型绑定到「当前没有任何绑定」的能力，已绑定的能力一律不修改；嵌入模型 SHALL 只可绑定 `embedding` 能力，对话模型 SHALL 可绑定其余 LLM 能力，且思考档 SHALL 按能力行显式提交（默认：`summary` / `digest_polish` / `open_notebook` 为 medium，`topic_tagging` / `feed_discovery` / `ai_detection` 为 low；用户可改）；模型类型与能力不匹配的绑定 SHALL 被拒绝（400）。

#### Scenario: 已绑定能力被跳过
- **WHEN** `topic_tagging` 已有云端模型绑定而其他能力为空，用户提交时勾选了若干零绑定能力
- **THEN** `topic_tagging` 的绑定 SHALL 保持原样；被勾选的零绑定能力 SHALL 追加本地模型绑定，思考档为用户提交值

#### Scenario: 类型不匹配被拒
- **WHEN** 提交中把嵌入模型绑定到非 embedding 能力（或把对话模型绑定到 `embedding`）
- **THEN** 系统 SHALL 返回 400 且不写入任何绑定

#### Scenario: 没有零绑定能力时可直接提交
- **WHEN** 所有能力都已有绑定且用户提交
- **THEN** 提交 SHALL 成功且只创建 / 更新供应商与模型，不改动任何绑定

### Requirement: 触发拉起复用既有机制

配置提交在需要时 SHALL 把 `auto_start_models` 开关置为开启，并复用既有的启动探测入口（与 `POST /api/ai/health/reprobe` 同一路径）触发「探测不可达 → 执行 `start_command` → 轮询就绪」。系统 SHALL NOT 为向导新增直接执行启动命令的端点或界面「启动」按钮；启动结果 SHALL 由既有 `GET /api/ai/health` 健康快照呈现（每条路由的 reachable / launched_by_backend / error）。

#### Scenario: 提交后拉起并在健康快照体现
- **WHEN** 提交配置时勾选了打开自动拉起且两个服务当前不可达
- **THEN** 系统 SHALL 通过既有启动探测入口触发拉起，健康快照里对应路由 SHALL 反映 launched_by_backend 或 error，界面轮询该快照显示启动结果

#### Scenario: 冷却期内不重复拉起
- **WHEN** 某供应商在 10 分钟冷却期内，用户再次提交配置
- **THEN** 系统 SHALL 不重复执行启动命令，界面 SHALL 依据健康快照提示未拉起原因（冷却）
