## 1. 地基：配置两节 + 解析器（design D1 / D2 / D3）

- [x] 1.1 `lib/project-profile.ts`：`TOP_KEYS` 加 `harness` / `devProcess`；`harness` 求值与校验（`scripts.root` / `scripts.from` 枚举 / `scripts.overrides` 逐项 `{script, from}` / `commands` 字符串模板 / `docs.{standardDir,researchDir,constitutionFile}`），非法逐项丢弃 + 提示一次，reasonCode `invalid-harness`；`devProcess` 同形（`patterns` 非空字符串数组、`pidfiles.{dir,names}`、`startCommand`），`invalid-dev-process`
- [x] 1.2 新模块 `lib/hook-scripts.ts`：`resolveHookScript(name, {cwd, profile})` 按 D2 固定顺序解析（`from` → 基准根 → `overrides` → `normalizeGateDir` 校验 → 包根逃逸拒绝 → 存在性预检 → 返回 `{path, cwd}`）；失败返回结构化错误（`missing-script` / `escapes-package` / `invalid-script`），**不静默**
- [x] 1.3 `spec-gate.ts`：9 个可执行路径（`:230 :236 :242 :251 :275 :294 :317 :345 :512`）改走解析器；`runScript`（`:457-476`）补 `cwd: repoRoot`；解析失败按 **fail-CLOSED** 告警（文案指明「检查 `harness.scripts` 配置或脚本缺失」，不是 `exit 127`）
- [x] 1.4 `spec-gate.ts` 4 处运行期文案（`:365 :659 :664 :666`）+ `test-scope-guard.ts:64/:65` + `constraint-injection.ts:1176/:1204` + `lib/stage.ts:324-326` + `router-discipline.ts:211` + `dev-process-guard.ts:297` 改用 `harness.commands` 模板（`{scripts}` 占位），不做事后字符串替换
- [x] 1.5 纯注释/文档类字面量（`spec-gate` 文件头 8 处 + 代码注释 2 处、`lib/ui-design-gate.ts:967`、`lib/constraint-redlines.ts:5`、`lib/harness-log.ts:25`、`constraint-injection.ts:837`）改成「`<harness.scripts.root>/x.sh`」措辞

## 2. selector 复用同一协议（design D2 / D3）

- [x] 2.1 `lib/gate-commands.ts`：selector `script` 支持 `from`（缺省 `repo`），解析与预检复用 `lib/hook-scripts.ts`；失败保持既有 fail-OPEN 语义（`selector-failed`：跳过该命令、不落 `gate.check`、提示一次）
- [x] 2.2 `.pi/project.json` 的 `qualityGate.selector` 不写 `from`（缺省 `repo`），行为与今天一致

## 3. 文档布局（design D5）

- [x] 3.1 `.pi/constraint-injection.json` 新增 `sections`（14 条路径 → 节名，逐条照 design 的清单）；`lib/stage.ts` `catalogSection`（`:305-307`）改读配置，miss 仍返回 `null`
- [x] 3.2 `constraint-injection.ts`：`walkDocs`（`:765`）根改 `harness.docs.standardDir`；`RESEARCH_DIR`（`:205`，含 `:2583/:2609/:2629` 文案同源）改 `harness.docs.researchDir`；宪法注入头（`:1414/:1862/:1946`）改 `harness.docs.constitutionFile`
- [x] 3.3 `harness-telemetry.ts:118-120` 的 flow 域正则改为与 `domainDir` 同源（改配置后仍能解析）
- [x] 3.4 Wave 2 的等价性验证：改前/改后 `constraint-digest.sh --brief --domains reading` 字节 diff 必须为空

## 4. schema 名单源（design D4）

- [x] 4.1 `lib/ui-design-gate.ts:25` 去掉 `UI_SCHEMA` 兜底常量；`workflowSchema` 缺失 → 不判 UI（不是回落某个名字）
- [x] 4.2 `scripts/harness/check-tasks-tail.sh:76`、`ui-prototype-check.sh:38`、`ui-verification-trace.sh:350` 改收 `--schema`（缺省 `syntopica-ui` 保既有 smoke 绿）；`spec-gate` 调用处传推导值
- [x] 4.3 确认 `.pi/project.json` **没有** `schema` 字段（可推导事实不声明）

## 5. dev-process（design D6）

- [x] 5.1 `lib/dev-process-scan.ts:79-90` 的 8 条正则改读 `devProcess.patterns`（D11：缺省 `[]`，Syntopica 在 `.pi/project.json` 显式配置原 8 条，顺序与锚定不变）；`:285-300` 的 pidfile 改读 `devProcess.pidfiles`（缺省 `null` = 不读）
- [x] 5.2 `scripts/dev/start-dev.sh:121` 与上同源（accept `--pidfile-dir` / 读同一配置），删第二份硬编码
- [x] 5.3 `dev-process-guard.ts:297` 文案改 `devProcess.startCommand`

## 6. 脚本内部配置化（design D8 的可配置 6 个）

- [x] 6.1 `change-scope.sh`：`tier_cwd()`（`:90-95`）与排除/触发映射（`:77 :124 :153`）改读 `stack` 根（通过 argv 传入，`pi.exec` 无 env）；输出契约 `targets[{cmd,tier,cwd}]` 不变
- [x] 6.2 `domain-history.sh:28` 的业务域列表改为从 `domainDir/*.md` basename 派生（零新配置）
- [x] 6.3 `constraint-digest.sh:41-42`、`constraint-read-trace.sh:46-47` 的文档根与 `harness.docs` 同源（已有 env 接缝补 argv 等价物）
- [x] 6.4 `archive-readiness.sh` 的聚合脚本路径改为入参（不再拼 `scripts/harness/` 字面量）

## 7. 收口三处漂移（design D9）

- [x] 7.1 域白名单：`check-standards.sh:122` 与 `doc-impact.sh:28` 统一从 `domainDir` 派生（判定内容不变）
- [x] 7.2 黑名单：`doc-impact.sh:122-135` 改读 `ignorePaths`（argv 传入），删「与 `edit-map` 同口径」的错误注释
- [x] 7.3 pidfile 同源（已在 5.2）

## 8. `stack` 缺省改「无」（design D7，本 change 唯一语义变更，最后做）

- [x] 8.1 `lib/project-profile.ts`：`backendRoot: string | null`；缺 `stack` → 两侧 null + reasonCode `missing-stack`；`emptyGateCommandSet` 与缺省求值同步
- [x] 8.2 逐处处理 null（**不许加 `!`**）：`test-scope-guard.ts:337-339`、`constraint-injection.ts:508-518` 的 `stackSignals` 派生、`lib/edit-map.ts` 的 ignore 判定、`lib/gate-commands.ts` 的侧根
- [x] 8.3 smoke：删掉 `stack` 的仓 → 零命令零探测零记账 + `missing-stack` 提示一次；`test-scope-guard` 不因无后端根而误判 full

## 9. 纯标签清理（design D10）

- [x] 9.1 10 个文件头 `@Syntopica`（12 处）与体内提及改中性措辞
- [x] 9.2 `tests/failure-fingerprint.smoke.ts:36/:108/:120/:130` 的 fixture 与断言**同步**改（仓库根剥离规则的回归锚点）

## 10. 测试

| 验证点 | 方法 | 期望 |
| --- | --- | --- |
| 中性缺省 + 显式等价 | 不写 `harness` / `devProcess` 与 Syntopica 显式配置分别跑 smoke | 缺省不认领 dev 进程、不扫标准树、不引用宪法/研究目录；显式配置逐字段等于改前 |
| 脚本解析 | `resolveHookScript` 纯函数用例：`repo` / `package` / `overrides` / 逃逸 / 缺失 / 非法 | 六类结果与 D2 一致 |
| fail-closed | 故意写错 `harness.scripts.root` 的副本，跑归档门禁 | 显式文案（不是 `exit 127`）+ 判失败 |
| fail-open | selector 脚本缺失 | 跳过该命令、零 `gate.check`、一次提示 |
| 文档字节等价 | `constraint-digest --brief --domains reading` 改前后 diff | 空 |
| 遥测同源 | 改 `domainDir` 后跑遥测解析 | 仍解析出域，不记 `digest:"absent"` |
| schema 同源 | 新 schema change / legacy change 各跑 `check-tasks-tail.sh` | 前者查 UI 任务、后者 exit 0 跳过 |
| dev-process | `dev-process-guard` 八模式纯函数 + `start-dev.smoke.sh` | 全绿，pidfile 单源 |
| stack 缺失 | 移走 `stack` 节 | 两侧零命令 + `missing-stack` 一次 |
| 漂移收口 | `check-standards.sh` / `doc-impact.sh` 的域列表 | 同源同值 |

## 11. review 与归档

- [x] 11.1 派 `change-review`（重点：缺省逐字节等价、fail-closed/fail-open 两条语义没串、文档字节 diff、`backendRoot` nullable 的跨模块后果）
- [x] 11.2 处置 findings（`review.md`）：R-1/D11、R-2/D12、R-3、R-4、R-6、R-8 已修；R-5/R-7 按主线程决策不改
- [x] 11.3 归档九项门禁全绿 → 归档命令**单独一行**执行
- [x] 11.4 `openspec validate --specs` 全过

## 12. 文档

<!-- doc-impact: none(纯 harness 扩展与脚本的配置化，无业务 flow / api / db 影响) -->

- `docs/reference/harness/pi-extensions.md`：新增「钩子脚本解析（`harness.scripts`）」与「dev 进程配置（`devProcess`）」两节；文档布局节补 `harness.docs` 与 `constraint-injection.json` 的 `sections`；变更记录加一行
- `docs/reference/部署/开发`相关：`scripts/dev/start-dev.sh` 的 pidfile 来源若变化，`deployment.md` 与 `AGENTS.md` 的对应句同步
- `AGENTS.md`：只改与本 change 行为相关的那几句（`stack` 缺省变化、脚本根配置）

> 已完成（2026-12-01）：`pi-extensions.md` 补五块——「钩子脚本解析（`harness.scripts`）」「文档布局（`harness.docs` + `sections`）」「dev 进程配置（`devProcess`）」，并把项目布局节的缺省从「回落 `backend-go`/`front`」改为「无 `stack` = 无该侧 + `missing-stack` 一次」。`AGENTS.md` 无对应句，未改。`deployment.md` 的 pidfile 描述未涉及路径细节，无需改。
> 注：`.cjs` 测试夹具里仍保留 15 处 `Syntopica`（中文用例描述 + 真实路径样本），属**有意保留**——改名会碰断言、收益为零；3c 决定测试是否随包时再统一处理。
> 注：`pi-extensions.md` 的工作树里另有一行属于 `add-impl-medium-tier` 的未提交改动（角色档那句），提交时已用 hunk 级过滤把它排除在本 change 之外。

## 13. 验证

- [x] 13.1 `bash .pi/extensions/tests/run-smoke.sh` → exit 0（基线 1484 ✅ / 13 SMOKE OK，只增不减）
- [x] 13.2 `for f in scripts/harness/*.smoke.sh; do bash "$f" >/dev/null 2>&1 && echo "ok $f" || echo "FAIL $f"; done` → 全 ok
- [x] 13.3 `bash scripts/harness/archive-readiness.sh openspec/changes/externalize-harness-hooks` → 九项判断不因路径改造而变
- [x] 13.4 `grep -rn "backend-go\|syntopica-ui" .pi/extensions --include="*.ts" | grep -v tests/` → 只剩配置示例与注释
- [x] 13.5 真实账本 `policy='project-profile'` / `'gate-command-config'` 不因本 change 新增（跑前后各数）

> 13.1 实跑：exit 0 / **1579 ✅ / 14 SMOKE OK**（review 修复前 1571；3b 起点 1484）。
> 13.2 实跑：20 个脚本 smoke 中 **18 ok / 2 既有红**——`ui-verification-trace.smoke.sh`（60 项）与 `test-patrol.smoke.sh`（2 项）在 `511c20a1`（3b 之前）干净工作树上逐条一致，已 `test-patrol --register` 登记欠账。
> 13.3 实跑：九项判断不因路径改造而变（④ 因缺 `review.md` 暂红，属预期）。
> 13.4 实跑：只剩注释里的历史说明与「未声明 stack 不再猜 `backend-go`/`front`」这类解释性文字。
> 13.5 实跑：review 修复前后真实账本均为 `project-profile` 9、`gate-command-config` 0；本轮显式配置未新增提示，亦无 `gate-command-config` 行。

> 归档过程补记（2026-12-01）：首次归档被 spec-gate 阻断，8 项检查报 `exit 143（无输出）`。根因**不是**本 change 的解析/路径/超时，而是 **pi-web 父子会话嵌套 `tool_call` 时父会话扩展实例的 `ctx.signal` 已失效**——`spec-gate` 把它透传给只读检查脚本，`pi.exec` 立刻 SIGTERM（148+15=143）。修法：`spec-gate` 的只读检查不再继承外层 signal（保留 `timeout` / `cwd` / fail-CLOSED），新增回归「外层 signal 已 aborted 时九项检查仍全绿」。3b 之前归档都在主会话跑，所以没暴露。
