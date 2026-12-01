## MODIFIED Requirements

### Requirement: 泄漏类 dev 进程判定

扩展 SHALL 以以下五条件的**合取**判定「泄漏类 dev 进程」，任一不满足即排除：

1. cmdline 命中 `.pi/project.json` 的 `devProcess.patterns` 非空正则源字符串数组中至少一项；
2. 进程 cwd 位于仓库根目录之下；
3. `/proc/<pid>/stat` 的 tty_nr 为 0（无控制终端）；
4. 进程 PGID 不在 `devProcess.pidfiles` 指定的白名单集合（由仓库相对目录 `dir` 和文件名数组 `names` 确定，文件记录 setsid 会话首进程 ID）；
5. 进程 PGID 不等于扩展自身所在进程组。

`patterns` 缺省 SHALL 为以下八条正则源字符串，保持顺序与锚定：

```text
go run .*cmd\/server\/main\.go
\.cache\/go-build\/.*\/main$
\bsh -c nuxt dev\b
nuxt\.mjs dev\b
@nuxt\+cli.*dev\/index\.mjs
\bpnpm dev\b
\bagent-browser\b
--user-data-dir=\/tmp\/agent-browser-chrome-
```

`pidfiles` 缺省 SHALL 为 `{dir: ".pi/run", names: ["backend.pgid", "front.pgid"]}`。判定 MUST 为纯函数（输入进程快照与配置，输出 kill 候选/提醒名单）。缺省模式 MUST 保持窄匹配：`pnpm generate`、`pnpm test:unit`、`pnpm build`、`go build`、pi-web 的 next-server 及不带临时 profile 标志的用户 chromium MUST NOT 命中。pidfile 白名单读取失败或内容损坏时，相关文件 MUST 不贡献白名单记录。

#### Scenario: 五条件全中判为泄漏

- **WHEN** 使用缺省模式，进程 cmdline 为 `go run cmd/server/main.go`、cwd 在仓库内、tty_nr=0、PGID 不在白名单、不等于自身组
- **THEN** 判定为泄漏类，进入处置名单

#### Scenario: 任一条件不满足即排除

- **WHEN** 五条件中仅tty_nr≠0（用户终端手起）/ 仅 PGID 在 pidfile 白名单 / 仅 cwd 在仓库外 / 仅 cmdline 不命中 / 仅 PGID 等于自身组，其余条件满足
- **THEN** 五种单因子证伪场景均不进入 kill 名单（其中「仅窗口外」以外的提醒语义见软提醒 Requirement）

#### Scenario: 邻界进程不误伤

- **WHEN** 使用缺省模式，进程为 `pnpm generate`、`pnpm test:unit`、`pnpm build`、`go build ./...`、`next-server (v16.3.1)` 或不带该临时 profile 标志的 chromium
- **THEN** cmdline 模式不命中，不判为泄漏类

#### Scenario: 浏览器自动化残留命中

- **WHEN** 使用缺省模式，进程为 agent-browser CLI（cmdline 含独立词 `agent-browser`）或其拉起的无头 chromium（cmdline 含 `--user-data-dir=/tmp/agent-browser-chrome-`），且满足其余泄漏条件
- **THEN** 判定为泄漏类，随会话结束被整组清理（chromium renderer/zygote 与主进程同 PGID，组杀覆盖）

#### Scenario: 用户自起 chromium 不误伤

- **WHEN** 使用缺省模式，chromium 进程 cmdline 不含 `--user-data-dir=/tmp/agent-browser-chrome-`（用户正常 profile）
- **THEN** 即使 cwd 在仓库内也不命中模式，不判为泄漏类

#### Scenario: pidfile 白名单损坏时 fail-safe

- **WHEN** pidfile 内容非数字或指向已死亡进程
- **THEN** 该文件不为存活进程提供白名单豁免，不抛异常、不阻断扫描

#### Scenario: 已配置模式替代缺省认领集合

- **WHEN** `devProcess.patterns` 仅配置可匹配 `example-dev --serve` 的模式，两个候选进程分别为 `example-dev --serve` 与只命中旧缺省的 `pnpm dev`，其余四个条件均满足
- **THEN** 仅前者被认领；不把缺省模式追加到配置数组

### Requirement: turn_end 软提醒

扩展 SHALL 在 `turn_end` 检查当前存活的泄漏类进程，**仅当存在本会话窗口内制造的泄漏**（`session_shutdown` 将被自动清理的那部分）时，以 steer 消息提醒：列出 pid/pgid/年龄/命令行，并给出处理建议。接管与停止托管栈的指引 SHALL 由 `devProcess.startCommand` 提供，默认使用 `bash scripts/dev/start-dev.sh` 及其 `stop` 用法；手动处理指引保留。**纯窗口外历史遗留 MUST NOT 触发 steer、MUST NOT 记 `orphan-warn`**（跨会话残留由定时回收与人工处置承担，不在本会话收件箱里出现）。提醒事件记 `policy.decision`（decision=`orphan-warn`），payload MUST 含 `inWindow`（本会话制造的进程数）与 `historicalOnly`（本轮被静默的历史残留数）以便回检。同一进程组（pgid）在一个扩展进程生命周期内 MUST 至多提醒一次（跨会话去重）。同一会话至多一条 steer。零泄漏或仅有历史残留时 MUST 零输出；仅有历史残留时 MUST 零记账。

#### Scenario: 只提醒本会话制造的泄漏

- **WHEN** turn_end 检出本会话窗口内启动的泄漏进程（会被 session_shutdown 清理）
- **THEN** 发送一条 steer 提醒并记一条 `orphan-warn`（payload 含 `inWindow` > 0）

#### Scenario: 纯历史残留静默

- **WHEN** turn_end 只检出窗口外历史遗留进程，本会话未制造任何泄漏
- **THEN** MUST NOT 发送 steer、MUST NOT 写 events.db

#### Scenario: 同进程组跨会话只提醒一次

- **WHEN** 两个并发会话都检出了同一 pgid 的泄漏进程
- **THEN** 该 pgid 只触发一次提醒（先到者提醒，后者静默）

#### Scenario: 首次提醒后静默

- **WHEN** 同一会话已提醒过一次，后续 turn_end 进程仍在
- **THEN** 不再重复提醒（每会话至多一次）

#### Scenario: 零泄漏零输出

- **WHEN** 系统中不存在任何泄漏类进程
- **THEN** turn_end 无 steer 消息、无 events.db 写入

#### Scenario: 恢复提示采用项目启动命令

- **WHEN** `devProcess.startCommand` 配置为 `bash tools/dev/run.sh`，且本回合首次出现会话内泄漏
- **THEN** steer 的接管和停止指引使用该项目命令，不展示写死的 `scripts/dev/start-dev.sh` 调用

### Requirement: start-dev.sh pidfile 契约

`scripts/dev/start-dev.sh` 与 dev-process 守卫 SHALL 使用同一份有效 `devProcess.pidfiles`（`{dir, names}`）事实来定位 pidfile，MUST NOT 各自硬编码目录或文件名。脚本 SHALL 在启动后端/前端后把 setsid 会话首进程 PID（= PGID）写入对应的配置路径；`is_up` 跳过路径 MUST NOT 覆盖既有 pidfile；`stop`/`--restart` 的清理范围为「端口监听 PID（现有 lsof 路径）∪ pidfile 记录的进程组」，**端口未监听但 pidfile 进程组仍存活（僵尸栈）时也 MUST 执行组清理**；组清理先 TERM 后 KILL，完成后删除 pidfile；pidfile 缺失/损坏时按无主处理（删除，不报错）；`status` SHALL 显示 pidfile 接管状态。

#### Scenario: 起服务写 pidfile

- **WHEN** 使用缺省 pidfile 配置，`start_back`/`start_front` 成功拉起 nohup setsid 后台进程
- **THEN** 对应 `.pi/run/<name>.pgid` 存在且内容为该会话首进程 PID

#### Scenario: 已在跑跳过不覆盖

- **WHEN** 端口已在监听时再次执行 start
- **THEN** 跳过启动且既有 pidfile 内容不变

#### Scenario: 僵尸栈清理（端口已释放、进程组存活）

- **WHEN** 前端 dev 栈未监听任何端口但 pidfile 进程组仍存活，执行 stop
- **THEN** 进程组内全部进程被终止，pidfile 被删除

#### Scenario: stop 常规清理

- **WHEN** 端口在监听且 pidfile 存在，执行 stop
- **THEN** 端口监听进程与 pidfile 进程组均被清理，pidfile 删除

#### Scenario: pidfile 缺失降级

- **WHEN** pidfile 不存在或内容损坏，执行 stop
- **THEN** 沿用端口清理路径，行为与旧版兼容，无报错退出异常

#### Scenario: 项目改名后写入与白名单仍同源

- **WHEN** 把 `pidfiles` 配置为 `{dir: ".runtime/dev", names: ["api.pgid", "web.pgid"]}` 后由 `start-dev.sh` 成功拉起两侧
- **THEN** 脚本写入两个新路径，守卫从同一目录和文件名读取白名单、排除托管进程组，脚本停止时清理同一组新路径
