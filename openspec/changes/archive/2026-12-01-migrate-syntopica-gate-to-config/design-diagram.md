# 门禁迁移设计图

## 1. 配置化门禁回合

这张图回答什么问题：一次 `turn_end` 如何从回合筛选走到执行，以及哪些分支不执行门禁命令？
```mermaid
flowchart TD
    Start(["turn_end"]) --> Early{"子线程，或未用代码工具且无粘性失败？"}
    Early -->|是| Done(["结束"])
    Early -->|否| Profile["更新改动快照，读取项目 profile"]
    Profile --> Empty{"qualityGate 节缺失或整节非法？"}
    Empty -->|是| NoGate["D1：按原因提示一次<br/>零命令、零探测、零记账、零锁"]
    NoGate --> Done
    Empty -->|否| Identity["同步命令身份：生效配置变化则按侧清状态"]
    Identity --> Front["前端禁用时清理前端粘性与报告"]
    Front --> Platform["判定 win32 / WSL interop / native<br/>无每回合链路预探"]
    Platform --> Sides["按两侧 trigger 或粘性失败入选"]
    Sides --> Requires["对候选侧检查 requires 文件可达性"]
    Requires -->|该侧有工具不可达| Down["toolchain-down：记账提示并移除该侧"]
    Requires -->|无缺失| Eligible{"还有入选侧？"}
    Down --> Eligible
    Eligible -->|否| Done
    Eligible -->|是| Lock{"抢到仓库级门禁锁？"}
    Lock -->|否| Held["记 gate-lock-held，本回合不执行"]
    Held --> Done
    Lock -->|是| Side["开始该侧：先后端，后前端"]
    Side --> Command{"同侧还有命令？"}
    Command -->|有| Expand["取静态命令，或展开 selector 并按 tier 过滤<br/>target 使用显式 cwd（D5）"]
    Expand -->|失败则提示一次，超时或中止静默| Command
    Expand -->|产出执行队列| Target{"当前命令还有执行项？"}
    Target -->|无| Command
    Target -->|有| Budget{"预算内？"}
    Budget -->|否| Over["跳过剩余超预算 target，提示、不记 gate.check"]
    Over --> Command
    Budget -->|是| Spawn{"buildSpawn 可执行？"}
    Spawn -->|rejected| Reject["按 label 提示并记裁决一次，不落 gate.check"]
    Reject --> Target
    Spawn -->|是| Exec["执行命令"]
    Exec --> Log["共享：解析输出路径、判定归属、gateLog<br/>识别 interop 环境故障：记 gate.check，不计粘性"]
    Log --> Short{"D2：命令声明 shortCircuit、非零退出且输出命中？<br/>selector target 不继承声明"}
    Short -->|否| Target
    Short -->|是| Skip["本回合跳过同侧剩余命令及后续 target<br/>不执行、不落 gate.check、不提示"]
    Skip --> Next{"还有另一入选侧？"}
    Command -->|无| Next
    Next -->|有| Side
    Next -->|无| Unlock["释放锁（含异常退出）"]
    Unlock --> Done
```
图不表达的约束：不展开 PATH 解析、锁 TTL、预算数值、采样频率或 steer 文案。

## 2. 旧行为与配置对照

这张图回答什么问题：迁移前的门禁行为分别由哪项配置接手，哪些不再迁移，哪些仍由引擎保留？
```mermaid
flowchart LR
    OldLint["golangci-lint run，并发度 2<br/>编译失败时短路"] --> NewLint["后端 lint argv + label: golangci-lint<br/>shortCircuit：typechecking error / [build failed]，rest-of-side"]
    OldVet["go vet ./..."] --> NewVet["后端 vet argv + label: go vet"]
    OldBuild["go build ./..."] --> NewBuild["后端 build argv + label: go build"]
    OldDomain["change-scope 域测试，5min 预算"] --> NewDomain["domain-test selector：change-scope.sh --json<br/>tier: domain，target 自带 cwd，label 用 cmd 原文"]
    OldEslint["pnpm exec eslint . --cache --cache-location …"] --> NewEslint["前端 lint argv 保留缓存参数<br/>label: pnpm lint"]
    OldEnv["Go 命令 GOMAXPROCS=2"] --> NewEnv["后端侧 env.GOMAXPROCS: 2"]
    OldTrigger["后端仅 .go；前端排除 .md"] --> NewTrigger["后端 trigger.includeSuffixes: .go<br/>前端 trigger.excludeSuffixes: .md"]
    OldRequires["探测 go + golangci-lint / pnpm"] --> NewRequires["后端 requires: go, golangci-lint<br/>前端 requires: pnpm"]
    OldParser["原失败位置解析器"] --> NewParser["两侧 parser: go-toolchain"]
    OldProbe["cmd.exe /C echo ok 每回合预探"] -->|丢弃| NoProbe["无链路预探，无 interop-down 记账"]
    OldWinPaths["写死 Windows 工具链绝对路径"] -->|丢弃| PathLookup["按 PATH / PATHEXT 解析"]
    OldCacheOff["eslint 配置变动后整会话去缓存"] -->|丢弃| EslintHash["由 eslint 按配置 hash 使缓存失效"]
    OldInterop["interop 输出环境特征识别"] -->|保留| Interop["WSL interop 失败记账但不计粘性<br/>保留执行链路标注"]
```
图不表达的约束：图中未列完整参数、超时和缓存目录；同侧执行顺序由 `commands[]` 定义，不由连线定义。
