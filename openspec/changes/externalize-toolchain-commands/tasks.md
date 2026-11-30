## 1. 配置与 loader（design D1 / D3 / D8）

- [x] 1.1 `lib/project-profile.ts`：顶层白名单加 `qualityGate` / `testScopeGuard`（两节缺失不提示未知键）；新增命令集求值 `resolveGateCommands(profile)`（纯函数，缺省 / 侧级 / 命令级校验 / `labelSide` 登记表）；`ProjectProfile` 增加 `qualityGate`（求值结果或 `null`）与 `testScopeGuardAdapter`；节级非法 → `null`（= legacy）+ 提示，命令级非法 → 丢弃 + 提示
- [x] 1.2 新增 `lib/gate-commands.ts`：trigger 编译与匹配、`checkRequires`（PATH 解析，win32 / WSL 按 PATHEXT，返回解析到的文件与类型）、`buildSpawn`（按文件类型 × 平台：直接参数 / `cmd.exe /d /c` 独立参数 / WSL 加 `cd /d`；env 用 `env` 前缀或 `set`；元字符拒绝）、`winPath` 纯函数、selector `json-script` 协议解析 / tier 过滤 / 预算——纯函数优先，带 `platform` / `interop` 参数便于 smoke 断言形状。**第一波产出的单串 + `windowsVerbatimArguments` + `env` 字段不适用于 pi 的执行通道（D4），第二波先按 D4 改为独立参数形态**
- [x] 1.3 告警一律走 `warnProjectProfileOnce`（reasonCode 新增 `invalid-quality-gate` / `invalid-test-scope-guard` / `quality-gate-reloaded` / `selector-failed`）；**`quality-gate.ts` 不新增 `logPolicyDecision(` 调用点**（policy-decision smoke :458-466 断言恰九处）

## 2. 消费者改造（每个改完跑对应 smoke）

- [x] 2.1 quality-gate.ts：读 profile 后分流——`qualityGate` 为 `null` 走现有代码（legacy 分支一行不动）；非空走配置化分支：触发匹配、requires 探测（复用既有两处 `toolchain-down` 落账点，`target` 为侧名）、抢锁（锁名与 legacy 同口径）、逐条执行（经 `buildSpawn`）、预算、调 gate-sample 与 gateLog；平台身份（win32 / native / WSL）会话内判一次；**不做** `cmd.exe /C echo ok` 预探、不 `bash -c` 包装（selector target 除外）
- [x] 2.2 quality-gate.ts 侧路由：`:625-632` 的 `c !== "pnpm lint"` / `has("pnpm lint")` 与 `:575-584` 的前端禁用清理改经 `sideOfStickyKey(label)`；legacy 模式下逐字节等价旧规则；配置化模式查 `labelSide`，未知 label 丢弃 + 提示；禁用前端清理改为「清该侧全部 label」
- [x] 2.3 quality-gate.ts 选择器接线：`selector` 命令 → `gate-commands.ts` 跑协议 → target 逐条 `bash -c`，label = `cmd` 原文并登记侧；失败提示一次、不回落
- [x] 2.4 quality-gate.ts 热更新边界：profile 模式（legacy ↔ configured）或命令集身份变化时清空 sticky / reports / gateOkStates / toolchain 缓存 + 提示 `quality-gate-reloaded`
- [x] 2.5 lib/failure-classify.ts：`extractFailurePaths(output, ctx)` 的 ctx 加可选 `parser`；实现 `generic-path`（通用冒号定位 + 整行裸路径 + `file:[L]` / `file:[L,C]`；不走 Go 包锚点、不读 go.mod、不发 `go-mod-missing`）；quality-gate 调用处（:908-917）按侧 `parser` 传参，legacy 不传
- [x] 2.6 test-scope-guard.ts：读 `testScopeGuard.adapter`；`off` → 入口放行（不记账、不提示）；缺省 / `go-test` / 非法值 → 现行为（非法值提示一次）

## 3. smoke（design D10）

- [x] 3.1 现有 `.pi/extensions/tests/` 全部 smoke 断言一字不改，`run-smoke.sh` 全量通过（基线 1251 ✅ / 12 SMOKE OK / exit 0）
- [x] 3.2 新增 `tests/quality-gate.configured.smoke.cjs` 并接入 `run-harness-smoke.sh`（esbuild quality-gate.ts / lib/gate-commands.ts）：临时仓库 + `qualityGate`（Go 风格 + Java 风格两组）——直接 argv / cwd / env / timeout 精确形状、`$.cmd` = label、payload 字段集、前端失败不唤醒后端、未知 label 丢弃、禁用前端清该侧全部、requires 缺失整侧短路 + `toolchain-down target`、探测与执行解析一致（只有 `mvn.cmd` 时：无 cmd.exe 不可达 / 有则可达且执行同一文件）、win32 `.cmd` 包装形状、WSL `cd /d` 形状、参数含元字符拒绝、不做 `echo ok` 预探、selector 协议（mock 脚本输出 JSON、按 tier 过滤、失败不猜）、parser `generic-path` 方括号归因 + 不发 go-mod 提示、守卫 off、命令级 / 整节级非法降级、空 commands 侧不跑、无 qualityGate 不触发新路径
- [x] 3.3 账本护栏：真实 `.pi/harness/events.db` 的 `policy='project-profile'` 行数跑前后不变（当前 2）

## 4. review

- [x] 4.1 派 `change-review`（对照 `gate-command-config` 全部 Scenario、`harness-project-profile` 与 `gate-toolchain-health` 两处 MODIFIED；重点：legacy 分支是否真的零改动、侧路由登记表与旧规则的等价性、spawn 形状差异是否只在配置化路径、九处 `logPolicyDecision(` 不变）
- [x] 4.2 处置 review 发现（`review.md`）

## 5. 归档

- [x] 5.1 九项门禁全绿
- [ ] 5.2 执行归档命令
- [ ] 5.3 `openspec validate --specs` 全过

## 6. 测试

| 验证点 | 方法 | 期望 |
| --- | --- | --- |
| 零行为变化（legacy） | `run-smoke.sh` 全量（现有断言不改） | 全部 exit 0，✅ 数 ≥ 1251 |
| 节缺失回落 | 无 `qualityGate` 的 profile | 不触发配置化分支，无新提示 |
| 直接参数执行 | 配置化 smoke：argv / cwd / env / timeout | `pi.exec` 调用形状精确匹配 |
| label 落账 | 配置化 smoke 读临时账本 | `$.cmd` = label，payload 字段集与 legacy 相同 |
| 侧归属 | 前端失败后纯对话 | 只跑前端，不探测后端 |
| 未知 label | 粘性集合塞入未登记 label | 丢弃 + 提示一次，不唤醒 |
| 工具链短路 | `requires` 含不可达可执行文件 | 整侧跳过 + `toolchain-down target` |
| 探测/执行解析一致 | PATH 上只有 `mvn.cmd` | 无 cmd.exe → 不可达；有 → 可达且执行同一文件 |
| Windows 执行形状 | win32 / WSL 两平台的 `buildSpawn` 输出 | `cmd.exe /d /c` 独立参数、各项无引号 |
| 环境变量施加 | 侧 env 非空 | 直接参数形态 `env K=V …` 前缀；cmd.exe 形态 `set K=V &&` 三项 |
| 元字符拒绝 | 参数含 `&` `"` `%` | rejected，不执行 |
| 不做 echo ok 预探 | 配置化回合 mock PATH 含 `cmd.exe` | 无 `cmd.exe /C echo ok` 调用 |

| selector 协议 | mock 脚本输出 JSON | 按 tier 过滤、label = cmd 原文、失败不回落 |
| 解析器选择 | `generic-path` 输入方括号 / `FAIL` 行 | 方括号归因；无 go-mod 提示 |
| 守卫关闭 | `adapter: off` + 全量命令 | 放行、无 policy.decision |
| 非法降级 | 命令级 / 整节级非法配置 | 丢弃或回落 + 提示一次 |

## 7. 文档

<!-- doc-impact: none(纯 harness 引擎与 pi-extensions.md 文档，无业务 flow / api / db 影响) -->

- `docs/reference/harness/pi-extensions.md`：新增「工具链命令集配置（qualityGate）」节（字段表 / 缺省 / 命令身份四分离 / 配置化路径与 legacy 的差异 / 选择器 JSON 协议 / 不在范围）；「增量质量门禁」节加一句「无 `qualityGate` 时走 legacy 命令集」；变更记录加一行

## 8. 验证

- [x] 8.1 `bash .pi/extensions/tests/run-smoke.sh` → exit 0，现有断言一字未改
- [x] 8.2 `grep -c "logPolicyDecision(" .pi/extensions/quality-gate.ts` → `9`
- [x] 8.3 Syntopica 配置本 change 不迁移：`node -e 'const p=require("./.pi/project.json");if("qualityGate" in p||"testScopeGuard" in p)process.exit(1)'` → exit 0
- [x] 8.4 `bash scripts/harness/check-tasks-tail.sh openspec/changes/externalize-toolchain-commands` → `✓`
- [x] 8.5 归档前 `bash scripts/harness/doc-impact.sh verify` 与 `bash scripts/harness/check-standards.sh` → 通过

## 9. 验收

- [ ] A 在 Windows 上（原生 + WSL 各一次）用临时最小 Maven + Vue 3 风格仓库 + `qualityGate`，真实触发一轮门禁：`mvn.cmd` 经 cmd.exe 执行成功、账本 `$.cmd` 为 label、`gate-status.sh` 能按新 label 显示；参数含 `&` 的命令被拒绝不执行
- [ ] B Syntopica 日常一个回合：行为与外置前无可观察差异（无 `qualityGate`，不触发配置化路径）
