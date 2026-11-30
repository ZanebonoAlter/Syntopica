## 1. 配置与 loader（design D1 / D2 / D6）

- [x] 1.1 新增 `.pi/project.json`（Syntopica 取值：`stack.backend.root` = `backend-go`、`stack.frontend.root` = `front`、`ignorePaths` = `[]`）；`.pi/constraint-injection.json` 加 `domainDir`（`docs/reference/flow`）与 `redlineSection`（`业务约束与不变量`）两个键（纯新增，不动其他键）
- [x] 1.2 新增 `.pi/extensions/lib/project-profile.ts`：读取 + 校验（类型 / 绝对路径 / `..`）+ 内置缺省 + 每会话每类缺失一次提示（harness-log 记账，不 steer、不 block）+ mtime 缓存；`stack.frontend.root` 为 `null` / 空串的空值语义；出现可推导键时忽略并提示
- [x] 1.3 constraint-injection.ts 读配置处加 `domainDir` / `redlineSection` 缺省；加载 `stackSignals` 时按 `<root>/` 注入路径信号（frontend 为空则不注入），同一改动里删掉 `.pi/constraint-injection.json` `stackSignals` 的两条路径前缀（frontend 首条、backend 首条，关键词保留）——删与派生必须同一提交，避免中间态变行为

## 2. 消费者改造（每个改完跑对应 smoke）

- [x] 2.1 quality-gate.ts：路径归一前缀、后端 cwd、前端触发判定改读 profile（原 :350-351 / :581 / :1015）
- [x] 2.2 test-scope-guard.ts：后端根改读 profile（原 :305）
- [x] 2.3 lib/ui-design-gate.ts：schema 名改读 `openspec/config.yaml`（原 :17）；前端路径前缀改读 profile，为空恒不命中（原 :718）
- [x] 2.4 lib/failure-classify.ts：module 名改读 `<backend.root>/go.mod`（原 :93 / :213）；仓库根前缀改用运行时 repoRoot 字面剥除（原 :145）；读取失败跳过对应规则 + 一次性提示
- [x] 2.5 lib/edit-map.ts：忽略判定改 `git check-ignore --no-index --stdin -z` 批量 + `ignorePaths` 补充 + 失败退化（原 :143-147）
- [x] 2.6 constraint-injection.ts：域目录、文档路径模板、红线节名改读配置（原 :566 / :1129 / :1134 / :1150）
- [x] 2.7 （2.3 补遗）`spec-gate.ts` 调 `missingArchiveUiEvidence` 处接上 `workflowSchema` / `frontendRoot`（否则别的项目归档检查会落 legacy）；grep `evaluateUiContract` / `UI_SCHEMA` 的全部真实入口确认都已接线；`spec-gate.smoke.cjs` fixture 补 `openspec/config.yaml`（断言不改）
- [x] 2.8 （2.6 补遗）`lib/stage.ts` `isConstraintDocPath` 的 `FLOW_DOC_RE` 随 `domainDir` 派生（否则自定义域目录下 `constraint.read` 记账漏记），调用方传 `cfg.domainDir`
- [x] 2.9 test-scope-guard / constraint-injection 读 profile 处接上 `sessionId`（有 ctx.sessionId 的入口都传，签名保持向后兼容），让一次性提示能落账

## 3. smoke（design D7）

- [x] 3.1 现有 `.pi/extensions/tests/` 全部 smoke 断言一字不改，`run-smoke.sh` 全量通过（零行为变化基线）
- [x] 3.2 新增 `tests/project-profile.smoke.cjs` 并接入 `run-harness-smoke.sh`（esbuild `lib/project-profile.ts` / `lib/edit-map.ts`）：缺省回落 / 非法取值 / frontend 为空 / go.mod 与 config.yaml 读取 / 推导源缺失不猜 / git 不可用退化 / 已跟踪文件不受 ignore 规则影响 / 符号链接路径中断批量判定时的逐条退化
- [x] 3.3 新增 edit-map 新旧忽略判定对账用例：仓库真实路径集上旧 5 条前缀 vs git 忽略语义，`O − N` 必须为空、`N − O` 逐条输出且只能是未跟踪产物 / 本地文件
- [x] 3.4 edit-map 去掉 `--no-index`（design D5 实现期修订：index-aware），重跑对账与 `quality-gate.smoke.cjs`（F3d/F3e/F3g/F5b 保持通过）

## 4. review

- [x] 4.1 派 `change-review` 审（对照两份 delta spec：`harness-project-profile` 全部 Scenario、`constraint-injection` 两个 MODIFIED 块；重点：零行为变化是否被 3.1 真实保证、gitignore 语义放宽的实际差异、frontend 为空在各消费者是否漏处理）→ 14 条（10 High / 4 Medium）
- [x] 4.2 处置 review 发现（`review.md`）——制品侧已改：R-2（D9：`ignorePaths` 缺省不内置项目特例，spec 范围收窄）/ R-8（D10：去重限模块实例内 + 只记账后才占键）/ R-11（D4 措辞对齐实现）/ R-12（Scenario 负例文字）/ R-13（D8 补取舍）/ R-14（diagrams marker + design-diagram.md + 伪代码节）；**代码侧待修见 4.3–4.7**
- [x] 4.3 R-7 `lib/project-profile.ts` `ignorePaths` 逐元素校验：先校验（非字符串 / 绝对 / `..`）再剥斜杠，非法元素丢弃 + 提示，不得把 `/cache` 剥成 `cache` 启用
- [x] 4.4 R-6 路径规范化：`./server` 等非规范写法统一产出仓库相对形式，供文件 IO / Git 路径 / 正则 / 记账共用
- [x] 4.5 R-4 + R-5 推导源解析：`openspec/config.yaml` 的 `schema:` 去引号外行尾注释、空值回归 null；`go.mod` 按行解析 module 指令（不跨行），按 `<module>/` 完整字面边界截尾（支持多段名）
- [x] 4.6 R-1 + R-3 + R-9 edit-map / quality-gate 状态：判定缓存随根 .gitignore 变化失效且 git 结果与 ignorePaths 分开缓存；全局 128 与二进制不可用一律整批退化为只看 ignorePaths（不沿用旧缓存）；`frontendRoot=null` 时清粘性前端状态，不再唤醒 interop 探针
- [x] 4.7 R-10 WSL：可配置目录不得直接拼入 `cmd.exe` 命令文本（校验 / 拒绝 shell 元字符或改用结构化传参）

## 5. 归档

- [x] 5.1 九项门禁全绿
- [x] 5.2 执行归档命令
- [x] 5.3 `openspec validate --specs` 全过

## 6. 测试

| 验证点 | 方法 | 期望 |
| --- | --- | --- |
| 零行为变化 | `run-smoke.sh` 全量（现有断言不改） | 全部 exit 0 |
| 缺省回落 | 无 `.pi/project.json` 时跑 project-profile smoke | 判定与外置前一致，提示恰好一次 |
| 非法取值 | `stack.backend.root` 为 `../x` / `/abs` | 视同缺失、提示一次、不 block |
| frontend 为空 | `stack.frontend.root: null` | 前端触发判定 false、前缀不命中、无提示 |
| module 名推导 | go.mod `module` 行读取 | module 名→目录归一生效，无配置声明 |
| schema 名推导 | config.yaml `schema:` 读取 | ui-design-gate 判定与外置前一致 |
| 忽略判定 | 真实路径集旧前缀 vs git 忽略语义（index-aware） | `O − N` 为空；`N − O` 仅未跟踪产物 / 本地文件 |
| 已跟踪不受规则影响 | 已跟踪且命中 .gitignore 宽规则的路径 | 不被判为忽略，仍计入归属 |
| 符号链接中断 | 批量中混入 `front/dist/...` 等路径 | 逐条退化，其余结果不变 |
| git 退化 | `git check-ignore` 失败注入 | 仅按 `ignorePaths` 忽略，提示一次，不 block |

## 7. 文档

<!-- doc-impact: standard -->

- `docs/reference/harness/pi-extensions.md`：新增「项目布局配置（project-profile）」节（事实表 / 缺省与回落 / 可推导不声明 / gitignore 为主 / 不在范围）；头部 `doc-impact-applies` 加 `.pi/project.json`；「约束注入」节注入源一句、「增量质量门禁」节后端命中条件一句改为引用配置；变更记录加一行
- `docs/reference/standard/shared/doc-authoring.md`「注册点速查」：`flow 节名红线` 段补一句「节名与域目录缺省值可由 `constraint-injection.json` 的 `redlineSection` / `domainDir` 改」——改 harness 注册机制的 change 必须纳入本文件（域=standard）
- `docs/reference/开发执行规范.md` §13：「域名 = `docs/reference/flow/` 下文档的 basename」改为引用缺省 + 可配

## 8. 验证

- [x] 8.1 `bash .pi/extensions/tests/run-smoke.sh` → exit 0，现有断言一字未改
- [x] 8.2 `node -e 'const c=require("./.pi/constraint-injection.json");const p=require("./.pi/project.json");if(c.stackSignals.backend.includes("backend-go/")||c.stackSignals.frontend.includes("front/"))process.exit(1);if(!c.domainDir||!c.redlineSection||!p.stack.backend.root)process.exit(1)'` → exit 0
- [x] 8.3 `grep -nE "backend-go|\"front/" .pi/extensions/quality-gate.ts .pi/extensions/test-scope-guard.ts .pi/extensions/lib/edit-map.ts .pi/extensions/lib/ui-design-gate.ts .pi/extensions/lib/failure-classify.ts .pi/extensions/constraint-injection.ts` → 每条命中都在注释行或文档字符串，无代码路径硬编码（人工核对）
- [x] 8.4 `bash scripts/harness/check-tasks-tail.sh openspec/changes/externalize-project-profile` → `✓ tasks.md 尾三节与 doc-impact 声明标记齐全`
- [x] 8.5 归档前 `bash scripts/harness/doc-impact.sh verify` 与 `bash scripts/harness/check-standards.sh` → 通过

## 9. 验收

- [ ] A Syntopica 日常一个回合：quality-gate / constraint-injection 行为与外置前无可观察差异（harness 事件账本 gate.check / constraint.inject 口径不变）
- [ ] B 把 `.pi/project.json` 改名后重启 pi：一切照常 + 缺省提示恰好一次；改回后提示消失
