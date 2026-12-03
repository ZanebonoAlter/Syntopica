# desktop-shell 规格增量

## ADDED Requirements

### Requirement: 本地模式零配置启动

壳在 `--local`（或 `SYNTOPICA_LOCAL=1`）模式下 SHALL 只依赖包内相对布局启动后端：MUST NOT 要求用户提供数据库地址、口令或任何数据库环境变量，MUST NOT 询问或探测数据库。

#### Scenario: 双击即用

- **WHEN** 用户在一台只有本包的机器上双击启动入口
- **THEN** 不需要输入任何内容，等待初始化后直接进入应用

#### Scenario: 旧配置残留

- **WHEN** 程序目录里还留着上一版脚本生成的数据库地址文件
- **THEN** 壳忽略它，不因它改变启动行为

### Requirement: 首启期间先显示启动屏

壳 SHALL 在收到边车的 `listening` 事件后立即导航到本机地址并显示窗口，MUST NOT 等到 `ready` 才导航；就绪仅用于超时判定与状态收敛，收到 `ready` 时 MUST NOT 重新加载已显示的页面。

#### Scenario: 首次启动还在初始化

- **WHEN** 边车已监听但仍在 initdb / 迁移
- **THEN** 窗口已显示「正在准备本地数据库」与当前阶段，而不是空白几十秒

#### Scenario: 就绪后不闪屏

- **WHEN** 初始化完成、收到 `ready`
- **THEN** 页面不重新加载，直接从启动屏进入应用

### Requirement: 启动等待按阶段续期

壳等待后端就绪 SHALL 在每收到一条 stdout 生命周期事件时重置等待计时（默认 60 秒无事件即超时），并设绝对上限 180 秒。超时视为启动失败，失败信息 SHALL 带上最后收到的阶段与后端日志路径；就绪前边车自行退出时，失败页文案 SHALL 同样带上退出码、最后收到的阶段或事件，以及后端日志路径（以已收到的为准，不知道的不编造）。

#### Scenario: 慢盘首次初始化

- **WHEN** 首次 initdb 在慢盘上超过 60 秒但持续有事件输出
- **THEN** 不误判超时，等初始化完成

#### Scenario: 后端卡死

- **WHEN** 超过 60 秒没有任何事件输出
- **THEN** 判失败并显示最后阶段与日志路径，而不是无限等待

#### Scenario: 初始化中途失败退出

- **WHEN** 边车在 `pg_database` 阶段以退出码 1 退出
- **THEN** 失败页显示「启动失败（退出码 1）」、最后阶段 `pg_database` 与边车日志路径，用户不需要打开控制台

## MODIFIED Requirements

### Requirement: 关闭即退出且不留残留进程

关闭最后一个窗口时壳 SHALL 结束自身进程树；MUST NOT 留下后台进程继续持有端口或占用资源。本地模式下 MUST NOT 残留 PostgreSQL 进程：关停时先关连接池再优雅停库，超时才强制结束。

壳等待边车退出的上限 SHALL 不小于边车各关停步骤的有界超时之和加上停库时间（HTTP 5s + repair 10s + 调度器 30s + workers 10s + 停库 17s），当前为 90 秒；不得在边车还没走到停库步骤前就把边车杀掉。

#### Scenario: 调度器关停卡满 30 秒

- **WHEN** 边车的调度器停止步骤用满其 30 秒上限后才继续停库
- **THEN** 壳仍在等待，边车完成停库并以 0 退出，系统中没有残留的 PostgreSQL 进程

#### Scenario: 关闭窗口后无残留

- **WHEN** 用户关闭壳窗口
- **THEN** 壳进程在数秒内退出，系统中不存在该壳、其 sidecar 或本地 PostgreSQL 的残留进程

#### Scenario: 本地库停不下来

- **WHEN** 优雅停库在 12 秒内没有完成（`fast` 超时）
- **THEN** 降级为立即停止并记录，壳仍然退出

### Requirement: Windows 分发约束

Windows 交付物 SHALL 是解压即用的便携包，不要求管理员权限；安装器不在本规格约定之内（另行排期）。

解压后顶层 MUST 只有 `Syntopica.exe`（壳）一个可执行文件，其余 MUST 在 `app\` 下；双击 MUST 直接进入本地模式，MUST NOT 询问服务器地址或数据库、不得附带控制台窗口。

发布包布局（壳所在目录带 `app\`）下，`SYNTOPICA_SERVER_URL` 与旧 `shell.json` 的远程地址 MUST NOT 使壳偏离本地模式；连远程 MUST 显式传 `--server-url`。

壳 MUST 自带程序图标：exe 文件图标与窗口图标一致，取自项目品牌标记，MUST NOT 是空白图。

壳 MUST 在缺少 WebView2 Runtime 时给出可执行的安装引导而不是静默失败，MUST NOT 内嵌固定版本 WebView2。包 MUST 自带数据库运行时（`pgsql/`）与 VC++ 运行库，MUST NOT 要求用户另外安装 PostgreSQL 或 Visual C++ 可再发行组件。

#### Scenario: 普通用户账户安装

- **WHEN** 非管理员账户在本机部署本包
- **THEN** 不需要运行任何安装程序、不要求管理员权限、不出现开始菜单项；把包完整解压到可写目录即完成全部「安装」步骤

#### Scenario: 普通用户账户解压后双击

- **WHEN** 非管理员账户把便携包完整解压到某个目录，双击 `Syntopica.exe`
- **THEN** 不输入任何内容，等待初始化后直接进入应用，过程中没有多出来的控制台窗口

#### Scenario: 顶层只有一个启动入口

- **WHEN** 用户解压便携包并查看解压后的目录
- **THEN** 顶层 `*.exe` 只有一个且名为 `Syntopica.exe`；服务端 `app\syntopica-server.exe`、配置 `app\configs\`、页面 `app\frontend\` 与数据库运行时 `app\pgsql\` 都在 `app\` 下

#### Scenario: 旧地址不会把双击带偏

- **WHEN** 机器上设置了 `SYNTOPICA_SERVER_URL`，或机器上留着含远程地址的旧 `shell.json`（`%LOCALAPPDATA%\Syntopica\shell.json`）
- **THEN** 双击 `Syntopica.exe` 仍进入本地模式，启动的是包内 `app\syntopica-server.exe`

#### Scenario: 缺少 WebView2 Runtime

- **WHEN** 目标机器未安装 WebView2 Runtime
- **THEN** 壳启动时提示缺失并提供 Evergreen 安装引导，而不是显示空白窗口或崩溃

#### Scenario: 目标机器没装过数据库

- **WHEN** 目标机器从未安装 PostgreSQL 或 VC++ 运行库
- **THEN** 本地库能正常初始化并启动，不出现缺 DLL 的错误对话框
