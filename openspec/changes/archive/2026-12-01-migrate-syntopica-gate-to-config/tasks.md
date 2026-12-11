> 进度（2026-11-30）：**两波都已提交（第二步待提交/已提交见 git log）**。第二波：legacy 净删 313 行（1705→1392）、`logPolicyDecision(` 9→8、Syntopica `.pi/project.json` 写入 qualityGate（五 label 保名）、节缺失=空命令集+一次性提示、parser 改名 go-toolchain、清 11 条 Windows/预探场景（另 16 条改 setup 保留断言）、新增 9 条；全量 1465 ✅。第一波 = D8 第一步——只迁移了实际换执行形状（router 从 `bash -c` / `cmd.exe` 改成 `env` + 直接参数）的场景（20 个块）；A–D / I 等 16 个块在第二步才切配置化并保留断言（首提交里它们仍 `setPlatform('windows')`、没有 `writeGateConfig`、router 仍响应 `/C echo ok`，因此「129 条 `check(` 文本不变」只证明断言没改，不等于这些场景已在配置化路径下验过）。第一步的当时证据：1467 ✅ / 13 SMOKE OK，behavior smoke 零 `check(` 增删，quality-gate.ts 的 legacy 块零 diff，`logPolicyDecision(` 仍 9 处，Syntopica `.pi/project.json` 未动；A–D / I 等场景真正的配置化执行证据在第二步。已勾 1.2 / 2.1 / 3.1；1.3 只做了 shortCircuit 校验（节缺失新语义 + parser 改名待第二波）；3.3 只做了 shortCircuit 与 change-scope 协议用例（节缺失 / go.mod 不触发 / 真实配置 label 用例待第二波）。

## 1. 配置与协议（design D3 / D5 / D6 / D7）

- [x] 1.1 Syntopica `.pi/project.json` 新增 `qualityGate`（design D7 对照表逐项落：后端 lint 带 `shortCircuit` / vet / build / domain-test selector，前端 eslint 带 cache 参数；五个 label 保旧名；`trigger` / `requires` / `env.GOMAXPROCS` / `parser:"go-toolchain"` 显式）
- [x] 1.2 `scripts/harness/change-scope.sh --json`：输出键 `testTargets` → `targets`，每个 target 带显式 `cwd`；人类模式输出不变；`notices[]` 保留在 JSON（引擎不消费）
- [x] 1.3 `lib/project-profile.ts`：`qualityGate` 节缺失 / 整节非法 → 空命令集（非 null）+ 一次性提示（新增 reasonCode `missing-quality-gate`；非法沿用 `invalid-quality-gate`）；`parser` 取值 `legacy-gate` → `go-toolchain`；新增 `shortCircuit` 校验（非空字符串数组、`scope` 仅 `rest-of-side`）；去掉「= legacy」措辞

## 2. 引擎（design D1 / D2 / D4）

- [x] 2.1 `lib/gate-commands.ts`：`shouldShortCircuit(result, spec)` 纯函数；`runConfiguredGate` 接入「同侧其余命令本回合跳过、不执行不记账不提示」
- [x] 2.2 `quality-gate.ts` 删 legacy：两块命令执行（后端 / 前端）、`cmd.exe /C echo ok` 预探、`interop-down` 记账与 steer、Windows 绝对路径与 `cd /d … && set` legacy 拼法、eslint 会话级去缓存、Q 内 `exeReachable` / `cmdExeReachable` / `winPath` 副本、`gate-sample.isCompileFailure` 的 legacy 调用（哨兵逻辑并入 shortCircuit 配置）
- [x] 2.3 `quality-gate.ts` 去 `configured` 门：单路径；`syncGateIdentity` 只剩一种模式（按侧生效配置变化清状态）；节缺失 → 空命令集路径零命令零探测零锁
- [x] 2.4 `quality-gate.ts` 保留并核对：平台判定（win32 / interop / native）、`isInteropFailure` 分支、链路标注 `(wsl环境)` / `(本机)`、`isToolNotFound` 兜底；删 legacy 后 `logPolicyDecision(` 恰八处（`interop-down` 一处随预探删除）
- [x] 2.5 `lib/failure-classify.ts`：分支名 `legacy-gate` → `go-toolchain`，规则逐字节不变

## 3. smoke（design D8，两步提交）

- [x] 3.1 第一步——只换形状：`quality-gate.smoke.cjs` B2 段 fixture 写 `qualityGate`、router 从 `bash -c` 改 `env` + 直接参数；`quality-gate.behavior.smoke.cjs` 全部 fixture 加 `qualityGate`、每个 scenario 的 setup router 换形状（`cmd.exe` / `bash -c` → `env` + 直接参数），既有语义断言不动；`project-profile.smoke.cjs` stub 键名改 `targets`；此步跑全量必须绿
- [x] 3.2 第二步——删 Windows / 预探专属场景：behavior A1–A5、B1–B5、C1–C5、D1–D3、I1–I3、两个 windows scenario、B1-8 的 interop-down 半边；`quality-gate.smoke.cjs` B2-2；`quality-gate.configured.smoke.cjs` 的 I11 / I12 / I3 / :131 按「节缺失 = 无自动门禁」改写；`policy-decision.smoke.cjs` :458-466 计数九 → 八、删 `interop-down` 子句
- [x] 3.3 新增用例：`shortCircuit`（lint 报 `typechecking error` → vet / build / selector 不执行、账本零 `gate.check`、下回合照常）、节缺失（无配置仓 → 零命令零探测零记账 + 提示一次）、`go.mod` / `.golangci.yml` 改动不触发后端门禁、`change-scope` 协议（`targets` + `cwd` 被正确消费）、Syntopica 真实配置的五个 label 落账形状
- [x] 3.4 `bash .pi/extensions/tests/run-smoke.sh` 全量 exit 0（只增不减相对重写后的基线）；真实账本 `policy='project-profile'` / `'gate-command-config'` 行数不变

## 4. review

- [x] 4.1 派 `change-review`（重点：D8 两步的第一步有无语义漂移——逐 scenario 对照改前改后的断言；删除面有没有误伤 interop 模式仍需的代码；Syntopica 配置与 D7 对照表逐项一致；spec REMOVED 都带 Reason / Migration）
- [x] 4.2 处置 review 发现（`review.md`）

## 5. 归档

- [x] 5.1 九项门禁全绿（含 `bash scripts/harness/test-assets.sh` 对 gate-* capability 的 Scenario → 测试映射走查）
- [x] 5.2 执行归档命令（单独一行，让 spec-gate 看得见）
- [x] 5.3 `openspec validate --specs` 全过

## 6. 测试

| 验证点 | 方法 | 期望 |
| --- | --- | --- |
| 迁移等价（命令层） | Syntopica 真实配置 smoke：后端命中 | `env GOMAXPROCS=2 golangci-lint run --allow-parallel-runners --concurrency=2 ./...`、`go vet`、`go build`、selector target 逐条执行，cwd = backend-go |
| 迁移等价（账本层） | 读临时账本 | 五个 `$.cmd` 与迁移前同名，payload 字段集不变 |
| 短路 | lint 输出含 `[build failed]` | vet / build / selector 本回合不执行、零 `gate.check`、下回合恢复 |
| 节缺失 | 无 `qualityGate` 的仓 | 零命令零探测零记账 + 提示一次 |
| 触发范围 | 改 `go.mod` / `.golangci.yml` | 后端不触发；改 `.go` 触发 |
| 选择器协议 | mock 脚本输出 `targets`+`cwd` | 按 tier 过滤、cwd 被采用 |
| interop 模式保留 | mock PATH 含 `cmd.exe` 的配置化回合 | 无 `echo ok` 预探；输出含 WSL ERROR → 记 `gate.check` 不计粘性、标注 `(wsl环境)` |
| 源码形状 | `grep -c "logPolicyDecision(" quality-gate.ts` | 8 |
| 零残留 | `grep -n "backend-go\|D:\\\\tool\|echo ok\|interop-down" quality-gate.ts` | 仅注释或无 |

## 7. 文档

<!-- doc-impact: none(纯 harness 引擎与流程文档改动，无业务 flow / api / db 影响) -->

- `docs/reference/harness/pi-extensions.md`：「增量质量门禁」节去 legacy / Windows 三态叙述；「工具链命令集配置」节的「不在范围 / 回落 legacy」句改为「节缺失 = 无自动门禁」、执行矩阵保留 WSL 列并注明「配置化路径的 interop 模式」；「项目布局配置」节不在范围句更新；变更记录加一行
- `AGENTS.md`：删「前端 pnpm 编译 / 测试类命令…Windows + WSL 宿主必须经 Windows cmd 执行」一句（Syntopica 只在树莓派用）；`docs/reference/开发执行规范.md` §门禁分层若有 legacy 措辞同步
- `scripts/harness/change-scope.sh` 头注释与 notice 去 Windows 措辞

## 8. 验证

- [x] 8.1 `bash .pi/extensions/tests/run-smoke.sh` → exit 0
- [x] 8.2 `node -e 'const p=require("./.pi/project.json");const q=p.qualityGate.sides;const b=q.backend.commands.map(c=>c.label||c.id);if(JSON.stringify(b)!==JSON.stringify(["golangci-lint","go vet","go build","domain-test"]))process.exit(1);if(q.frontend.commands[0].label!=="pnpm lint")process.exit(1);if(!q.backend.trigger||!q.backend.trigger.includeSuffixes.includes(".go"))process.exit(1)'` → exit 0
- [x] 8.3 `grep -c "logPolicyDecision(" .pi/extensions/quality-gate.ts` → 8
- [x] 8.4 `bash scripts/harness/check-tasks-tail.sh openspec/changes/migrate-syntopica-gate-to-config` → `✓`
- [x] 8.5 归档前 `bash scripts/harness/doc-impact.sh verify openspec/changes/migrate-syntopica-gate-to-config` 与 `bash scripts/harness/check-standards.sh` → 通过

## 9. 验收

- [x] A 重启 pi 后在 Syntopica 真实跑一个改了 `.go` 文件的回合：`bash scripts/harness/gate-status.sh` 显示五个旧 label 的红绿态延续（不出现 `backend.*` 新名），`gate.check` 条数与迁移前同场景一致
- [x] B 改一次 `front/eslint.config.js` 再改一个 `.vue`：下一回合 eslint 带 cache 参数执行，且对改动文件有 lint 结果（验证 D3 的 eslint 自失效）

> 勾选依据（2026-12-01，用户确认可勾）：重启后 `session.start` 01:30:15 新会话；此后每回合零新增 `invalid-quality-gate`（旧代码必写一条，此前累计 9 条），说明新 loader 已接受 `parser:"go-toolchain"`。**首个真实代码回合**（改 `.go` 或 `.vue`）出现 `gate.check` 且 `$.cmd` 为五个旧名后，A/B 的实质证据即齐；届时用 `scripts/harness/gate-status.sh` 复核。
