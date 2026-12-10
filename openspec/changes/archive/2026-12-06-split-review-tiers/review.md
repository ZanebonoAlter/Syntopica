# Review — split-review-tiers（code-review 档，2026-12-06）

审查范围：`openspec/changes/split-review-tiers/**`、`.pi/agents/{code-review,ui-review}.md`（新增）与 `change-review.md`（删除）、`.pi/extensions/lib/ui-design-gate.ts`、`.pi/extensions/ui-design-gate.ts`、`.pi/extensions/router-discipline.ts`、`.pi/extensions/tests/ui-design-gate.smoke.cjs`、`.pi/model-chains.json`、`.pi/settings.json`、`scripts/harness/harness-retro.sh`、`AGENTS.md`、`docs/reference/开发执行规范.md`、`docs/reference/harness/pi-extensions.md`、`.agents/skills/harness-facts/SKILL.md`。对照 `specs/{subagent-roles,subagent-model-routing,stage-agent-routing}/spec.md` 与门禁既有契约（review-trace 格式、check-tasks-tail、doc-impact）。

### R-1 2026-12-06【Medium】harness-retro 的新档名分类没有 smoke 兜底（写了但没测）
- **状态**：已修复
- **位置**：`scripts/harness/harness-retro.sh:803`（口径改为 `typ LIKE '%review%'`）；`scripts/harness/harness-retro.smoke.sh:722-724`（夹具只有 `change-review-glm` / `change-review`）、`:883`（断言 `review_disp == 2`）、`:922`（期望文案「review 类派发 : 2 次」）
- **问题**：tasks 2.4 / 4.2 写的是「review 分类同时认新旧档名」「smoke 全绿（兼容新旧档名）」，但 smoke 夹具没加 `code-review` / `ui-review` 行，新口径对它要认的新名字零断言——谁把 `LIKE` 改回 `IN ('change-review-glm','change-review')`，smoke 照样 133/0 绿。实现本身是对的（见证据），缺的是测试。
- **证据**：手工 sqlite 内存表实测当前 CASE（8 行 fixture）：`review | change-review-glm,change-review,code-review,ui-review,NULL`（最后一行是 type 为 NULL、desc 含 review）；`repair | impl-light`（desc「修复 review 意见」优先归修复）；`other | impl-light`（desc「截图」）——新档名确实命中。`bash scripts/harness/harness-retro.smoke.sh` → 「通过 133 / 失败 0」，但 `grep -n "change-review\|review_disp" harness-retro.smoke.sh` 只有 722-724 的旧名夹具与 883 行 `review_disp == 2`。
- **建议**：smoke 补两行 `ins … '{"type":"code-review",…}'` / `'{"type":"ui-review",…}'`，883 行断言改 `review_disp == 4`，922 行期望文案同步；再补一条反例（如 type=`impl-light` desc=`截图` 不计 review）把 `LIKE '%review%'` 的边界钉住。

### R-2 2026-12-06【Medium】design 取舍「不给 ui-review 加 codemode」与 frontmatter 不符
- **状态**：已修复
- **位置**：`openspec/changes/split-review-tiers/design.md:23` ↔ `.pi/agents/ui-review.md:7`
- **问题**：design「取舍」节写明「不给 `ui-review` 加 `mcp` / `codemode`：审查只需要读文件、跑测试、写报告」。实物 `ui-review.md` 第 7 行 `codemode: 'on'`（从旧 `change-review.md` 原样继承），`mcp` 确实没加。制品与设计各说各话，tasks 1.2 也没提这一条。
- **证据**：`grep -n "^codemode" .pi/agents/ui-review.md` → `7:codemode: 'on'`；`git show HEAD:.pi/agents/change-review.md` 同为 `codemode: 'on'`。
- **建议**：二选一——删掉 `codemode: 'on'` 与 design 对齐；或把 design 改成「不给 mcp；codemode 保留（只编排已有工具，不新增写能力）」并在 tasks 1.2 注明。`code-review.md:7` 同理，顺带确认。

### R-3 2026-12-06【Medium】`ui-design-workflow` 主 spec 仍把 `change-review` 写成门禁放行的只读档，本 change 没有该域 delta
- **状态**：已修复
- **位置**：`openspec/specs/ui-design-workflow/spec.md:101`；`openspec/changes/split-review-tiers/proposal.md`「Affected specs」只列 subagent-roles / subagent-model-routing / stage-agent-routing
- **问题**：门禁白名单的**行为契约**写在 `ui-design-workflow` 的「实现入口门禁与存量兼容」Requirement 里，原文点名「只读档（`explore`/`plan`：无写工具；`change-review`：只读工具 + shell）」。白名单常量已换成 `code-review` / `ui-review`，但这篇 spec 没动——归档 sync 后主 spec 会指向一个已删除的档。
- **证据**：`sed -n 101p openspec/specs/ui-design-workflow/spec.md`；`ls openspec/changes/split-review-tiers/specs/` 只有 `stage-agent-routing subagent-model-routing subagent-roles`。
- **建议**：补 `specs/ui-design-workflow/spec.md` delta，MODIFIED 该 Requirement 把 `change-review` 换成 `code-review`/`ui-review`；顺手把「只读工具 + shell」改成实情（见 R-4）。

### R-4 2026-12-06【Low】白名单注释说两审查档「只读工具 + shell」，实际带 `write`
- **状态**：已修复
- **位置**：`.pi/extensions/lib/ui-design-gate.ts:780`、`:783`、`:901-902`；`.pi/extensions/ui-design-gate.ts:16`
- **问题**：新档 `tools: read, grep, find, ls, bash, write`（tasks 1.1 就这么要求，`write` 用来写 review.md）。注释写「code-review/ui-review：只读工具 + shell」「两个审查档带 shell，不满足『无写工具』的严格定义」——不满足的原因是 `write`，不是 shell。放行结论没错（派发放行、写侧逐个过门禁，E1c 实测过），但注释会把后人带偏：以为删掉 bash 就算只读档。
- **证据**：`.pi/agents/code-review.md:4`、`.pi/agents/ui-review.md:4` 的 `tools:` 行；grep 行号如上。
- **建议**：四处注释统一改成「带 shell + write（write 限写 review.md，写侧门禁逐个兜住）」；R-3 的 spec 改写时一并对齐。

### R-5 2026-12-06【Low】spec 声称「E1c/E5/E6 会以失败暴露漂移」，E5/E6 是夹具自证，不读真实 `.pi/agents/`
- **状态**：已修复
- **位置**：`openspec/changes/split-review-tiers/specs/subagent-roles/spec.md:154`；`.pi/extensions/tests/ui-design-gate.smoke.cjs:572-617`
- **问题**：E5/E5c/E6 的 agent 文件是 `for (const name of UI_DISPATCH_ALLOWED_AGENTS)` 从常量现生成的（572 行注释自己承认「不依赖仓库资产」），所以永远自洽。真把 `.pi/agents/code-review.md` 改名而常量不动，没有 smoke 会红；能拦的只有反方向（常量改名 → E1c 硬编码档名被 block）。这句对 E5/E6 是过度承诺。
- **证据**：smoke 输出第 119 行「E6 夹具反向检查：无写工具的档位（code-review、explore、plan、ui-review）」——真实 `code-review` 带 `write`，夹具里却是 `tools: read`，两套事实。改名场景**未实测**（只读审查不动仓库文件），结论来自读 572-617 行。
- **建议**：spec 改成「E1c 以失败暴露常量侧漂移；E5/E6 只验夹具解析，不覆盖 `.pi/agents/` 实物」。要真防改名，加一条读真实 `.pi/agents/` 的 smoke 断言（零 I/O 是门禁热路径的约束，不是 smoke 的）。

### R-6 2026-12-06【Low】两处标题句「审查范围靠 brief 不靠分档」与拆档后的语义相反
- **状态**：已修复
- **位置**：`AGENTS.md:146`；`docs/reference/开发执行规范.md:139`（同行正文已改为「两档互不跨类」）、`:197`（仍留「范围由 brief 指定」）
- **问题**：拆档的意义就是「范围由档定、brief 只报对象」，正文改对了，加粗标题还是旧句，读者先看到的是反话。
- **证据**：`grep -n "审查范围靠 brief 不靠分档"` → 两处行号如上；`sed -n 197p` 含「两档均钉死 glm-5.4，各走降级链，范围由 brief 指定」。
- **建议**：标题改成「审查档按判据分，brief 只报待审对象」之类；197 行删「范围由 brief 指定」。

### R-7 2026-12-06【Low】`开发执行规范.md` 本 change 改到的那行仍写死模型名
- **状态**：已修复
- **位置**：`docs/reference/开发执行规范.md:197`（「两档均钉死 glm-5.4」「ui-design … 钉死 glm-5.4」）
- **问题**：主 spec `subagent-model-routing`「子线程模型由配置决定」的 scenario「文档不再写死模型名」要求 `AGENTS.md` 与本文件不出现写死的当前选择；AGENTS.md 2026-12-02 已清掉，本行本 change 换了档名却把模型名留下。且 `ui-design.md` 实物现在是 `step-5/step-5`，「钉死 glm-5.4」对 ui-design 已经不对。
- **证据**：`grep -n "钉死 glm-5.4" docs/reference/开发执行规范.md` → 197；`.pi/agents/ui-design.md` frontmatter `model: step-5/step-5`。
- **建议**：去掉模型名，写「钉死强模型，具体看各自 frontmatter」。

## 观察（非问题，交主线程判断）

- **O-1** `.pi/settings.json` 同文件混进了与本 change 无关的改动：explore/plan/impl-light 的 thinking `high→max`（commandcode / zai-coding-cn / deepseek 三处）、zai-coding-cn 的 plan 与 general-purpose `glm-5.3→5.4`、openai-codex 的 impl-heavy `max→high`。tasks 2.3 只声明换 `agentOverrides` 键。像是 pi-web Subagents 页手调的——提交时别算进本 change，或补进 tasks 说明。`agentOverridesByProvider` 下没有 code-review/ui-review 键，「不随 provider 变」成立（已核）。
- **O-2** 工作树里躺着已归档 `add-impl-medium-tier`（2026-12-01）没入库的东西：`.pi/agents/impl-medium.md`（untracked，`git ls-files .pi/agents/` 里没有）、`model-chains.json` 的 `impl-medium` 链与 `_step-5_说明`、`ui-design.md` 改成 step-5。本 change 的 spec「七档存在」「三档的模型互不相同」依赖 `impl-medium.md`，提交时别漏。另外该文件实物是 `openai-codex/gpt-6.2-sol` / `medium`，与 spec 第 85 行「钉死 step-5/step-5（thinking high）」对不上（本 change 原样复制主 spec 的断言，现实已漂）。
- **O-3** `specs/subagent-roles/spec.md:91`「**类判据**（制品 / 代码 / 跨模块）用 `code-review`」漏字，应为「代码类判据」。
- **O-4** `openspec/specs/review-trace-gate/spec.md:93` 的 review 类口径写「type 为 change-review-glm 或 desc 含 review/审查」，本 change 把脚本口径改成「type 含 review」但没动这条 spec（脚本原来就比 spec 多认一个 `change-review`，现在差得更远）。
- **O-5** 三份文档的日期戳写「2026-12-07 split-review-tiers」，系统今天是 2026-12-06（`date +%F`）。归档日若不同记得对齐。
- **O-6** `AGENTS.md:148`「通用档（…= 5 个通用档；…2026-12-07 审查拆两档）」括号里的 5 是历史陈述，紧跟着列了 6 个档，容易被读成现状。
- **O-7** tasks 4.1「或 smoke 入口」与 5.2 `run-smoke.sh` 都证明不了门禁 smoke：`run-smoke.sh` 只跑 canary + constraint-injection，`ui-design-gate.smoke.cjs` 在 `run-harness-smoke.sh` 里。建议 4.1/5.2 写明 `run-harness-smoke.sh`。
- **O-8** tasks 4.3「`.pi/` 与 `scripts/harness/` 下除历史账本/注释外无 `change-review` 引用」——`harness-retro.smoke.sh:723-724` 的夹具行既不是账本也不是注释，但那是测旧名兼容的正当引用；措辞改成「除历史夹具/账本/注释外」更准。
- **O-9** `dev-process-guard` 报的 2 个 `agent-browser --session homeart-m3` 进程（pgid 229875）不是本会话起的（本会话没开浏览器），未处置。

## 验收命令结果

| 命令 | 结果 |
| --- | --- |
| `openspec validate split-review-tiers --strict` | ✓ valid |
| `bash scripts/harness/doc-impact.sh verify openspec/changes/split-review-tiers` | ✓ 通过（声明 none，文件 2 个） |
| `bash scripts/harness/check-tasks-tail.sh openspec/changes/split-review-tiers` | ✓ 尾三节齐全 |
| `bash scripts/harness/review-trace.sh openspec/changes/split-review-tiers` | ✗ 零痕迹（本文件建账后应转绿） |
| `node .pi/extensions/tests/ui-design-gate.smoke.cjs`（先重 esbuild `.uig.cjs` / `.uige.cjs`） | ✓ SMOKE OK；B10 与 E1c 用 `code-review` / `ui-review` 过真实 `decideUiToolGate` 得 dispatch-allowed + `ui-dispatch-allowed` 记账 |
| `bash scripts/harness/harness-retro.smoke.sh` | ✓ 133 / 0（见 R-1：新名无断言） |
| `bash .pi/extensions/tests/run-harness-smoke.sh` | EXIT=1，红在 `intent.smoke.cjs`（`spawnSync bash ETIMEDOUT`，负载超时）；单独重跑 27 组全绿，与本 change 无关；router-discipline 32/0、ui-design-gate 段均绿 |
| 全仓 grep `change-review`（排除 archive / events.db / docs/research / .pi/harness/spill / .pi/reviews / .pi/subagents） | 活引用仅 `harness-retro.smoke.sh:722-724`（见 R-1 / O-8）；其余在主 spec（归档 sync 时由 delta 覆盖）与 `ui-design-workflow`（见 R-3） |

已核对无问题的点（不单列）：两档 frontmatter `name` 与文件名一致、`model` / `thinking` / `tools` 与 tasks 1.1/1.2 一致、无 `mcp`；`description` 与 spec 判据一致；两档 prompt 按判据切开、各有「跨类只移交」节，`ui-review` 明写「不开 agent-browser、只读截图、缺证据写缺实机证据」；报告格式与 `review-trace.sh` 的 `ENTRY_RE` / `STATUS_RE` / `NOFINDING_RE` 逐条对得上；`model-chains.json` 的 `review` 已拆成 `code-review` / `ui-review` 同序两链，链首与 frontmatter 一致；`UI_DISPATCH_ALLOWED_AGENTS` 含两新档名且经 E1c 实测生效；stage-agent-routing delta 的 MODIFIED 标题与主 spec 一致；三份 delta 的 REMOVED/MODIFIED 标题均与主 spec 逐字匹配。

## 目标对账

- G1：到了
- G2：到了
- G3：到了
