<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- diagrams: full(这次迁移本质是一张「旧行为 → 配置」的逐项映射表，再加一条只剩单路径的回合流程；映射漏一项，树莓派上的门禁就会静默变样，对照图看才放心) -->

## Why

前两个 change（externalize-project-profile / externalize-toolchain-commands）把路径和命令集外置成了配置，但 Syntopica 自己仍走 legacy 路径：命令写死在 `quality-gate.ts` 里，带着 Windows 机器的绝对路径、每回合 `cmd.exe /C echo ok` 预探和 `bash -c "GOMAXPROCS=2 …"` 包装。用户已确认 **Syntopica 只在树莓派上用**，这套 Windows/WSL legacy 对 Syntopica 是死代码；而配置化路径只在 smoke 里跑过，没在真实回合里日常用过。

本 change 让 Syntopica 自己迁到配置化路径并删除 legacy，三件事一次到位：① Syntopica 每天的真实回合都在跑配置化路径（bug 在家里暴露，不带去公司项目）；② 之后的 pi package 里没有 legacy；③ 引擎只剩一条执行路径，「`qualityGate` 节缺失」的语义变清楚——**无自动门禁 + 提示一次**，不再内置一套 Go + pnpm 缺省命令。

## What Changes

- Syntopica `.pi/project.json` 写入 `qualityGate`：后端 lint / vet / build + domain 测试选择器，前端 eslint；五个账本 label 保旧名（`golangci-lint` / `go vet` / `go build` / domain cmd 原文 / `pnpm lint`）；触发范围、`requires`、`GOMAXPROCS` 显式声明。
- 新通用字段：命令级 `shortCircuit: { onOutputIncludes: [...], scope: "rest-of-side" }`——lint 报编译失败时跳过同侧其余命令（不执行、不记账），保住树莓派上实打实的省时项，对 Maven 的 `COMPILATION ERROR` 同样有用。
- `change-scope.sh --json` 输出键 `testTargets` → `targets`，每个 target 带显式 `cwd`（升格为通用选择器协议的实际契约）。
- 「节缺失 / 整节非法」新语义：该仓无自动门禁（两侧零命令、零探测、零记账）+ 一次性提示；`configured` 分流概念消失。
- 删除：legacy 命令集与执行块、`cmd.exe /C echo ok` 每回合预探与 `interop-down` 记账、Windows 绝对路径与 `cd /d … && set …` 的 legacy 拼法、eslint 会话级去缓存兜底（eslint 10 按配置 hash 自失效）、quality-gate.ts 内与 gate-commands.ts 重复的工具函数副本。
- 保留：平台判定（win32 / native / WSL interop）、WSL interop 输出特征识别与「(wsl环境)/(本机)」链路标注——公司项目在 WSL 跑时要用。
- `parser` 取值 `legacy-gate` 改名 `go-toolchain`（Syntopica 配置同 change 写入，零外部使用者）。
- spec：`gate-command-config` MODIFIED + ADDED「同侧命令短路」；`gate-interop-health` MODIFIED（删预探需求，保留环境故障识别与链路标注）；`gate-concurrency-control` REMOVED「单会话门禁资源上限」（限核成为 Syntopica 的配置事实）；`gate-toolchain-health` / `change-scope-gate` / `harness-fact-log` / `harness-project-profile` MODIFIED。
- smoke：既有 legacy 形状断言**有意重写**（本 change 唯一允许改既有断言的地方，只改执行形状不改断言语义），分两步提交。

**不在本 change**：`stack` 缺省根、脚本路径 / 文档路径 / doc-impact 域 / dev-process 等剩余钩子（3b）；搬 package（3c）；Maven 守卫适配器；`harness-retro.sh` 的 Go 特征外置。

## Capabilities

### New Capabilities

- 无（「同侧命令短路」并入 `gate-command-config`）

### Modified Capabilities

- `gate-command-config`: 节缺失新语义；去掉与 legacy 对照的措辞；`parser` 取值改名；新增 `shortCircuit`。
- `gate-interop-health`: 删除每回合链路预探需求；环境故障识别与链路标注保留并改为「WSL interop 模式」措辞。
- `gate-toolchain-health`: 删除 legacy 工具集定义与 Windows 豁免句；`requires` 成为唯一来源。
- `change-scope-gate`: 触发与命令集由 `qualityGate` 决定、tier=domain 由 selector 执行；机器可读输出键改 `targets` + `cwd`；去 Windows 措辞。
- `harness-fact-log`: 门禁记账命令清单泛化为 label；同根因短路泛化为 `shortCircuit`；删 interop 探测记账句与对应场景。
- `harness-project-profile`: 「命令集节缺失」场景跟随新语义。

### Removed Capabilities

- 无整 capability 删除；`gate-concurrency-control` 的「单会话门禁资源上限」一条 REMOVED（原因见 delta spec）。

## Impact

- 代码：`.pi/extensions/quality-gate.ts`（净删约 300 行，legacy 分支与预探）、`lib/project-profile.ts`（节缺失语义、parser 改名、`shortCircuit` 校验）、`lib/gate-commands.ts`（`shortCircuit` 判定纯函数）、`scripts/harness/change-scope.sh`（输出协议）、`.pi/project.json`（新增 `qualityGate`）。
- smoke：`quality-gate.smoke.cjs` B2 段、`quality-gate.behavior.smoke.cjs`（约六成行）、`policy-decision.smoke.cjs`（计数九→八）、`quality-gate.configured.smoke.cjs`（约 8 条）、`project-profile.smoke.cjs`（stub 键名）。
- 文档：`docs/reference/harness/pi-extensions.md`（legacy / Windows 段落）、`AGENTS.md`（删「Windows + WSL 宿主必须经 Windows cmd」一句）、`docs/reference/开发执行规范.md` §门禁分层核对。
- 部署后：树莓派上门禁**跑的命令、cwd、环境、label、账本口径不变**；spawn 形状从 `bash -c` 包装变为 `env` 前缀直接参数（同 PID 语义）；需要重启 pi 让扩展代码生效。
