## ADDED Requirements

### Requirement: 本地模式拉起 sidecar 并发现就绪端口

壳 SHALL 支持本地模式（`--local` 参数或环境变量 `SYNTOPICA_LOCAL=1`；显式 `--server-url` 优先于本地模式）：以独立进程组 spawn sidecar 二进制（路径取 `SYNTOPICA_SIDECAR_BIN`，缺省为壳可执行文件同目录的 `syntopica-server`；工作目录取 `SYNTOPICA_SIDECAR_CWD`，缺省为二进制所在目录），注入 `SERVER_LISTEN_ADDR=127.0.0.1:0` 与 `SYNTOPICA_PARENT_PID=<壳进程号>`，逐行解析其 stdout 事件。壳 SHALL 只把能解析为 JSON 且带 `event` 字段的行当作事件，其余输出转发到壳自身的 stderr。收到 `ready` 事件后 SHALL 导航到 `http://127.0.0.1:<port>/` 并显示窗口；就绪前窗口保持隐藏，底色与当前主题一致。

#### Scenario: sidecar 就绪后窗口进入应用
- **WHEN** 以本地模式启动壳且 sidecar 正常就绪
- **THEN** 窗口在就绪后显示并呈现 SPA，页面请求全部发往 `http://127.0.0.1:<port>/api`

#### Scenario: 显式指定服务器地址时仍走远程模式
- **WHEN** 以 `--local --server-url http://<host>:5100/` 启动壳
- **THEN** 壳不 spawn 本地进程，按远程模式装载该地址

#### Scenario: 配置打印混入 stdout 不影响事件解析
- **WHEN** sidecar 启动期间 stdout 含非 JSON 的配置打印
- **THEN** 壳仍正确识别 `ready` 事件并进入应用

### Requirement: sidecar 启动失败或退出时显示失败页

本地模式下，若 sidecar 在就绪前退出、或启动超过 60 秒仍未就绪，壳 SHALL 显示既有失败页并说明原因（启动失败及退出码 / 启动超时）；就绪后 sidecar 退出时，壳 SHALL 导航到同一失败页并说明「本地服务已退出」。失败页的「重试」在本地模式 SHALL 重新拉起 sidecar（使用新的随机端口），无需重启壳。

#### Scenario: sidecar 启动失败显示失败页
- **WHEN** sidecar 二进制在就绪前以非零退出码退出
- **THEN** 窗口显示失败页，原因含退出码，且提供重试与修改地址入口

#### Scenario: 运行中 sidecar 退出显示失败页
- **WHEN** 应用正常显示期间 sidecar 进程退出
- **THEN** 窗口转为失败页并说明本地服务已退出

#### Scenario: 失败页重试重新拉起 sidecar
- **WHEN** 失败页显示期间用户点击「重试」
- **THEN** 壳重新 spawn sidecar，就绪后进入应用

## MODIFIED Requirements

### Requirement: 远端不可达时提供可恢复的失败页

在壳的**探测时点**（启动、重试、修改地址）目标地址不可达、连接超时或返回非成功状态时，壳 SHALL 显示连接失败页，页面 MUST 说明失败原因类别，并提供「重试」与「修改地址」两个动作。失败页 MUST NOT 依赖远端资源（字体、图标、样式内联，脚本为本地打包的同目录文件，零外链）。重试成功后 MUST 进入正常应用，无需重启壳。

> 范围说明：**远程模式**下探测通过后会话期间服务端再失效（加载中断、TLS 中途损坏等）时，WebView 将呈现其原生错误页（无壳内重试入口），重启壳即可回到失败页流程——这是远程模式当前已知限制（见 `desktop/README.md`），不往本 Requirement 覆盖范围内延伸。**本地模式**下 sidecar 在会话期间退出由「sidecar 启动失败或退出时显示失败页」覆盖，不依赖 WebView 原生错误页。

#### Scenario: 服务端停机时显示失败页

- **WHEN** 壳启动且目标地址拒绝连接
- **THEN** 窗口显示连接失败页，包含原因说明、重试与修改地址入口，且页面在无网络时也能完整渲染

#### Scenario: 重试恢复

- **WHEN** 失败页显示期间服务端恢复可用，用户点击「重试」
- **THEN** 壳重新导航并在成功后呈现 SPA，无需关闭窗口

#### Scenario: 修改地址后立即生效

- **WHEN** 用户在失败页修改目标地址为另一可用地址并确认
- **THEN** 壳装载新地址并进入应用，且该地址被持久化为后续启动的默认值

### Requirement: 关闭即退出且不留残留进程

关闭最后一个窗口时壳 SHALL 结束自身进程树；MUST NOT 留下后台进程继续持有端口或占用资源。本地模式下关窗时 SHALL 先隐藏窗口，向 sidecar 发送环回 JSON 关停请求并等待其退出（最长 20 秒），超时后强制结束 sidecar 进程组，再结束壳自身；应用级退出事件走同一序列。壳被异常终止时，sidecar MUST 能借父进程监视自行退出。

#### Scenario: 关闭窗口后无残留

- **WHEN** 用户关闭壳窗口
- **THEN** 壳进程在数秒内退出，系统中不存在该壳的残留进程

#### Scenario: 关窗时 sidecar 先优雅退出

- **WHEN** 本地模式下用户关闭窗口且 sidecar 正常响应关停请求
- **THEN** sidecar 在壳退出之前以退出码 0 结束，壳随后退出

#### Scenario: sidecar 无响应时超时强杀

- **WHEN** 本地模式下关闭窗口且 sidecar 在 20 秒内未退出
- **THEN** 壳强制结束 sidecar 进程组并退出，系统中无 sidecar 残留
