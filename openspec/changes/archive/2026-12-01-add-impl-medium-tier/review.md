# Review：add-impl-medium-tier

审查日期 2026-12-01 · 审查档 change-review（通用审查）· 只审不改

## 审查范围

- **制品**：`proposal.md` / `design.md` / `specs/subagent-roles/spec.md` / `tasks.md` / `ui-design.md` / `stage.md`
- **落地文件**：`.pi/agents/impl-medium.md`（+ 对照 `impl-heavy.md` / `impl-light.md`）、`.pi/settings.json`、`.pi/model-chains.json`、`AGENTS.md`、`docs/reference/开发执行规范.md`、`docs/reference/harness/pi-extensions.md`、`.pi/extensions/router-discipline.ts` ↔ `.pi/extensions/tests/router-discipline.smoke.cjs`、`.pi/extensions/lib/ui-design-gate.ts`（白名单）
- **对照 spec**：本 change 的 delta（ADDED「四角色六档」「实现档模型钉死与降级链」、MODIFIED「子线程默认不注入 AGENTS.md 全文」）+ 现行主 spec `openspec/specs/subagent-roles/spec.md`（逐 scenario 对照漏搬）+ 顺带核了 `openspec/specs/router-discipline/spec.md`
- **实测**：openspec validate / JSON 解析 / `run-harness-smoke.sh` / `diagrams-trace.sh` / 事实库 `subagent.dispatch` 回放 / pi-web 与 pi-coding-agent 安装包源码检索

## 事实核对输出

| 检查 | 结果 |
| --- | --- |
| `openspec validate add-impl-medium-tier --json` | `valid: true`，issues 空，exit 0 |
| `python3 json.load` × 2 | `.pi/settings.json` / `.pi/model-chains.json` 均合法 |
| `bash .pi/extensions/tests/run-harness-smoke.sh` | **EXIT=0**（41 s）。`router-discipline smoke: 32 passed / 0 failed`，含「✅ 提醒文案点名 impl-light / impl-medium / impl-heavy」；`ui-design-gate` E5「白名单每一项在 .pi/agents/ 有同名文件」✅、E5b「general-purpose 不在放行白名单」✅ |
| `bash scripts/harness/diagrams-trace.sh openspec/changes/add-impl-medium-tier` | **✗ exit 1**：`缺 diagrams marker：proposal.md 头部需写 <!-- diagrams: full(理由) --> 或 <!-- diagrams: none(理由) -->`（见 R-1） |
| `.pi/agents/impl-medium.md` frontmatter | `name: impl-medium`（= 文件名）✅ · `model: step-5/step-5` ✅ · `thinking: high` ✅ · `tools: read, grep, find, ls, write, edit, bash`（与 impl-heavy 完全一致）✅ |
| `.pi/settings.json` | `subagents.agentOverrides.impl-medium = {model: step-5/step-5, thinking: high}`（L14-17）✅；`agentOverridesByProvider` 五个 provider 块（commandcode / minimax-cn / zai-coding-cn / openai-codex / deepseek）**均无** `impl-medium` ✅ |
| `.pi/model-chains.json` | `impl-medium: ["step-5/step-5", "commandcode/deepseek/deepseek-v4.1-flash:max"]`（L14-17）✅；`_说明` 已补 403 `real_name_required`（L2）；`_step-5_说明` 如实记录 403（L3） |
| `step-5` 全称 | 全仓无 `stepfun/step-5`；凡作模型引用处均为 `step-5/step-5`；裸 `step-5` 仅出现在叙述性文字 ✅。provider `step-5` 在 `~/.pi/agent/models.json` 有配置 |
| `UI_DISPATCH_ALLOWED_AGENTS` | `.pi/extensions/lib/ui-design-gate.ts:792-797` = `explore / plan / change-review / ui-design`，与改后 `pi-extensions.md:322` 说法一致 ✅ |
| router-discipline 文案 ↔ smoke | `router-discipline.ts:210`「impl-light / impl-medium / impl-heavy」↔ `router-discipline.smoke.cjs:133` 正则 `/impl-light \/ impl-medium \/ impl-heavy/` 同步 ✅ |
| 探针派发（事实库回放） | `2026-12-01T02:11:10Z` 隐式派发 `impl-medium` → 子会话记 `provider=step-5, model=step-5, thinkingLevel=high`，失败 `403 real_name_required`（stepfun）；`02:11:53Z` 显式 `commandcode/deepseek/deepseek-v4.1-flash:max` 重派 → 子会话记 `commandcode / deepseek-v4.1-flash / max`，completed，写了 `.probe.json` 并 python 校验（事后已清理）。tasks 4.3 所述属实 ✅ |
| 主 spec 对照（漏搬检查） | delta REMOVED 的「按角色划分而非开发阶段」三个 scenario 均有接力（五个档→六个档、阶段档已移除原样、二选一→三选一）；主 spec 其余四条 requirement 未动，归档后保留。「档位改名受门禁约束」仍在主 spec 成立 ✅。**无静默丢失** |
| 全仓残留两档说法 | 排除 archive / `docs/v1.*` / 本 change 后，仍只提 `impl-heavy`/`impl-light`、从不提 `impl-medium` 的文件：`.pi/agents/impl-heavy.md`、`.pi/agents/impl-light.md`、`openspec/specs/router-discipline/spec.md`（见 R-2 / R-5） |
| pi-web 0.20.0（今日 09:09 安装）+ pi-coding-agent 1.7.0 源码检索 | **整个安装包（含 `.next/server`、`.next/static`、`dist/`）对 `agentOverrides` / `agentOverridesByProvider` 零引用**；项目扩展与 `~/.pi/agent/extensions` 亦零引用（见 R-3） |

## 分级意见表

| 编号 | 级别 | 标题 | 位置 |
| --- | --- | --- | --- |
| R-1 | High | proposal 缺 `diagrams` marker，归档门禁检查⑧必红 | `proposal.md:3-4` |
| R-2 | High | 改了 router-discipline 的 SHALL 文案却无该 spec 的 delta，归档后主 spec 与实现/smoke 矛盾 | `openspec/specs/router-discipline/spec.md:20` |
| R-3 | High | spec 把钉死机制写在不存在的配置层上；「跟随供应商」两条 THEN 实测为假 | delta spec L39-65、`design.md:6-7,23-25`、`proposal.md:27,40` |
| R-4 | Medium | 403 降级语义在 spec / 链说明 / 三处文档间不一致（AGENTS.md 明文排除） | `AGENTS.md:144`、`开发执行规范.md:136`、`pi-extensions.md:322` |
| R-5 | Medium | 相邻两档 `impl-heavy.md` / `impl-light.md` 的描述与换档提示仍是两档口径，绕过 medium | `.pi/agents/impl-heavy.md:2,24,47`、`impl-light.md:2,24,26` |
| R-6 | Medium | AGENTS.md「通用档…加 impl-medium = 六档」：正文列表没加 medium，且相邻两段「六档」各指不同集合 | `AGENTS.md:133,146` |
| R-7 | Medium | 同一份规范里「档位选择」行仍写「实现用 general-purpose」，与新改的分工判据表打架 | `开发执行规范.md:185` |
| R-8 | Low | stage.md「实现」未勾，与 tasks 1.x–3.x 全勾不一致 | `stage.md:12` |
| R-9 | Low | 「rework-subagent-roles，四角色六档」历史措辞歧义（rework 时是五档） | `AGENTS.md:133` |

---

### R-1 2026-12-01【High】proposal 缺 `diagrams` marker，归档门禁检查⑧必红
- **状态**：待处理
- **位置**：`openspec/changes/add-impl-medium-tier/proposal.md:3-4`
- **问题**：头部只有 `ui-impact: none` 与 `complexity: simple`，缺 `<!-- diagrams: ... -->`。按 `开发执行规范.md` §13.1 这是 proposal 头部三种声明之一，「缺失 = 归档门禁红」；spec-gate 检查⑧调的就是 `diagrams-trace.sh`。
- **证据**：`bash scripts/harness/diagrams-trace.sh openspec/changes/add-impl-medium-tier` → `✗ 缺 diagrams marker…`，exit 1。
- **建议**：在 L3 下补一行 `<!-- diagrams: none(只加一个档位文件、两条 JSON 配置、一句提醒文案，没有流程/状态/数据结构变化) -->`。改后重跑该脚本应 exit 0。

### R-2 2026-12-01【High】改了 router-discipline 的 SHALL 文案却无该 spec 的 delta
- **状态**：待处理
- **位置**：`openspec/specs/router-discipline/spec.md:20` ↔ `.pi/extensions/router-discipline.ts:210` ↔ `.pi/extensions/tests/router-discipline.smoke.cjs:133`
- **问题**：主 spec `router-discipline` 的 Requirement 原文是「提醒 SHALL 说明该派哪类子线程（…实现与调试 → `impl-light`/`impl-heavy`）」。本 change tasks 3.4 把实现文案改成三档、smoke 正则也钉成三档，但 `specs/` 下只有 `subagent-roles` 的 delta，**没有 `router-discipline` 的 delta**。归档后：主 spec 仍是两档 SHALL，实现与 smoke 是三档——规范与实现分叉，且下一次有人按主 spec「修正」文案就会把 smoke 打红。
- **证据**：上方三处 file:line；`grep -n impl openspec/specs/router-discipline/spec.md` 只有 L20 一处且无 `impl-medium`；smoke 输出 L1376「✅ 提醒文案点名 impl-light / impl-medium / impl-heavy」。
- **建议**：新增 `openspec/changes/add-impl-medium-tier/specs/router-discipline/spec.md`，用 `## MODIFIED Requirements` 整条复述该 Requirement，仅把括号内改为「实现与调试 → `impl-light`/`impl-medium`/`impl-heavy`」；tasks 3.4 补一句「含 router-discipline spec delta」。重跑 `openspec validate`。

### R-3 2026-12-01【High】spec 把钉死机制写在不存在的配置层上；「跟随供应商」两条 THEN 实测为假
- **状态**：待处理
- **位置**：delta `specs/subagent-roles/spec.md:46-65`（Requirement「实现档模型钉死与降级链」及三个 scenario）、`:39-44`（「三档的模型互不相同」）、`design.md:6-7,23-25`（D2 与「模型解析优先级」）、`proposal.md:27,40`；落地 `.pi/settings.json:6-17`
- **问题**：
  1. spec/design/proposal 都把「钉死」落在 `.pi/settings.json` 的 `subagents.agentOverrides`，并以「`agentOverridesByProvider` 优先于 `agentOverrides`」为由写了一条门禁式 scenario（「provider 覆盖表不得遮蔽钉死」）。**但安装中的 pi-web 0.20.0 与 pi-coding-agent 1.7.0 根本不读这些键**：整个包对 `agentOverrides` / `agentOverridesByProvider` 零引用；子线程档案由 `.next/server/chunks/402.js` 扫 `.pi/agents/*.md` 的 frontmatter 解析，派发时只在 `chunks/6429.js` 把 Agent 工具的 `model` 参数透传给 `start()`，中间没有任何 settings 查表。`subagents.defaultModel` / `defaultThinking` 同理。
  2. 事实库回放三条**可判别**样本（父会话供应商 ≠ frontmatter 供应商）全部落到 frontmatter，没有一条落到 provider 块：
     - `2026-11-30T12:02:06Z` impl-light 隐式派发，父会话 `zai-coding-cn/glm-5.4` → 子会话 `commandcode/deepseek-v4.1-flash`（= frontmatter；按文档优先级应为 `zai-coding-cn/glm-5.3-flash`）
     - `2026-11-30T17:05:01Z` impl-heavy 隐式派发，父会话 `commandcode/...` → 子会话 `zai-coding-cn/glm-5.4`（= frontmatter；应为 `commandcode/deepseek-v4.1-flash`）
     - `2026-12-01T02:14:17Z`（pi-web 0.20.0 安装后）impl-heavy 隐式派发，父会话 `commandcode/...` → 子会话 `zai-coding-cn/glm-5.4`（同上）
  3. 因此 delta 里两条 THEN 是**假命题**：L42「`impl-heavy` 跟随主会话供应商用强模型」、L44「`impl-light` 跟随主会话供应商用便宜模型」、L53「`impl-heavy` / `impl-light` 的模型随新供应商变化」——实测三者都钉在各自 frontmatter 上，不随供应商变。按本仓「WHEN/THEN 必须可验证」的要求，这三条一跑就红。
  4. `impl-medium` **结果上**确实钉在 step-5/high（02:11:10Z 子会话为证），但**生效的是 `.pi/agents/impl-medium.md:16-17` 的 frontmatter**，`agentOverrides.impl-medium` 是死配置。tasks 2.1「确认各 provider 块未新增 impl-medium」是对无效应物的核验。这就是 brief 点名的「写了但没生效」类型。
  5. 根因是 2026-11-26 `configure-subagent-model-routing` 引入的（pre-existing），本 change 不是肇因；但本 change **新增**了一条 Requirement 把该机制写进行为契约，归档即把假 THEN 合入主 spec。
- **证据**：上方 file:line；`grep -rla agentOverrides <pi-web 0.20.0 整包>` → 0 文件；`grep -rl agentOverridesByProvider` 在项目 `.ts/.js/.cjs/.sh/.py` 与 `~/.pi/agent/extensions` → 0 文件；三条回放样本来自 `.pi/harness/events.db` `kind='subagent.dispatch'` 与对应子会话 jsonl 首行 `pi-web:subagent` / 各 assistant 消息的 `provider`/`model`/`thinkingLevel` 字段。**实测**，非仅读代码。
- **建议**（两步，第一步在本 change 内完成）：
  1. **本 change 内**：把 Requirement「实现档模型钉死与降级链」改写为实测成立的形态——「`impl-medium` 的模型与思考档由 `.pi/agents/impl-medium.md` frontmatter 的 `model: step-5/step-5` / `thinking: high` 固定，不随主会话供应商变化（pi-web Subagents 页改的就是这一行）」；删掉「provider 覆盖表不得遮蔽钉死」scenario 或改写为「`.pi/agents/impl-medium.md` frontmatter 含 `model: step-5/step-5` 与 `thinking: high`」；L42/L44/L53 三条 THEN 改为「`impl-heavy` / `impl-light` 由各自 frontmatter 的 `model` 决定（当前 `zai-coding-cn/glm-5.4` / `commandcode/deepseek/deepseek-v4.1-flash`），不随主会话供应商漂移」，scenario「主会话切供应商」相应改为三档都不变。`design.md` D2 与「模型解析优先级」段、`proposal.md` L27/L40、`开发执行规范.md:136`、`pi-extensions.md:322` 同步改口（钉死位置 = frontmatter）。`.pi/settings.json` 的 `agentOverrides.impl-medium` 可保留作占位，但文档不得再声称它生效。
  2. **另起 change**（不在本 change 范围）：清理 `.pi/settings.json` `subagents.*` 死配置与 `开发执行规范.md:217-234`「供应商与模型选择」的六级优先级表，改为实测的「派发 `model` 参数 > frontmatter `model` > pi 默认模型」；`pi-extensions.md:336`「改 frontmatter 或 agentOverrides 一行」同改。

### R-4 2026-12-01【Medium】403 降级语义在 spec / 链说明 / 三处文档间不一致
- **状态**：待处理
- **位置**：`AGENTS.md:144`、`docs/reference/开发执行规范.md:136`、`docs/reference/harness/pi-extensions.md:322` ↔ delta spec L58、`.pi/model-chains.json:2`、`开发执行规范.md:145`
- **问题**：spec、链 `_说明`、规范降级边界表三处已把 `403 real_name_required` 列入换链触发；但 AGENTS.md 仍写「**只有 429/401 换下一个，其他错误立刻返回**」（按此 403 属「其他错误」→ 不换链，与 spec 直接相反）；规范 L136「钉死档」段与 pi-extensions.md L322 角色档段也只写 429/401。同一事实在同一文档相隔 9 行口径不一。
- **证据**：上方 file:line 原文。
- **建议**：AGENTS.md:144 改为「只有 429/401 与 403 `real_name_required`（鉴权类）换下一个，其他错误立刻返回」；`开发执行规范.md:136`、`pi-extensions.md:322` 的「429/401」补成「429/401/403（鉴权类）」。

### R-5 2026-12-01【Medium】相邻两档的描述与换档提示仍是两档口径，绕过 medium
- **状态**：待处理
- **位置**：`.pi/agents/impl-heavy.md:2,24,47`；`.pi/agents/impl-light.md:2,24,26`
- **问题**：`impl-heavy` 的 description「常规改动请用 impl-light」与正文「改文案、调样式…→ 用 impl-light」「impl-light 就够」仍把非 heavy 的活直接导向 light；`impl-light` 的「发现复杂→换 impl-heavy」直接跳过 medium。两档全文无 `impl-medium`。pi-web Subagents 页展示的是 description，主线程在该页选档时会被引回两档；子线程自报换档也会 heavy↔light 直跳。proposal「不改任何档名」不等于不改相邻档的文案；spec「三选一」判据只落在了规范文档，没落到档位定义本身。
- **证据**：`grep -n 'impl-light\|impl-medium' .pi/agents/impl-heavy.md` → 3 处 impl-light、0 处 impl-medium；`grep -n 'impl-heavy\|impl-medium' .pi/agents/impl-light.md` → 2 处 impl-heavy、0 处 impl-medium。
- **建议**：impl-heavy.md L2 改「…常规改动请用 impl-medium；纯文案/样式/单字段请用 impl-light」，L24/L47 把「impl-light」按判据改为「impl-medium / impl-light」；impl-light.md L2 补「多文件联动 / 按 spec 逐条落地请用 impl-medium」，L26 改为「建议换 impl-medium；涉及事务/并发/状态机则换 impl-heavy」。tasks 1.x 补一项。

### R-6 2026-12-01【Medium】AGENTS.md「通用档…= 六档」正文没加 medium，且相邻两段「六档」各指不同集合
- **状态**：待处理
- **位置**：`AGENTS.md:133`（角色档段）、`AGENTS.md:146`（通用档段）
- **问题**：L146 标题括号追加了「2026-12-01 加 impl-medium = 六档」，但该段正文仍只列 `explore` / `plan` / `general-purpose` / `change-review` / `ui-design` 五个，`impl-medium` 没进列表——典型的「写了但没生效」。同时 L133 的「四角色六档」= explore / ui-design / impl×3 / change-review（与 spec 一致），L146 的「六档」= explore / plan / general-purpose / change-review / ui-design / impl-medium，相邻两段同一个词两个集合。
- **证据**：上方两行原文。
- **建议**：L146 正文在 `ui-design（…）` 后补「`impl-medium`（中等实现档，钉死 `step-5/step-5` + thinking `high`，定义见上表）」；或把括号里的「= 六档」改成「= 六档（含 impl-medium；impl-heavy / impl-light 见上表）」消除歧义。

### R-7 2026-12-01【Medium】同一份规范里「档位选择」行仍写「实现用 general-purpose」
- **状态**：待处理
- **位置**：`docs/reference/开发执行规范.md:185`（子线程并行派发表「档位选择」行）↔ `:160`（分工判据表「实现」行，本 change 新改）
- **问题**：L160 本 change 改成「实现 → `impl-medium` 打底；静默出错风险上 `impl-heavy`，单点机械改下 `impl-light`」；同一文档 25 行之后的 L185 仍是「实现/验证/通用任务用 `general-purpose` 档（覆盖档，兼实现档职能…）」，全文不提 `impl-*`。读者在一份规范里拿到两条互斥指令。pre-existing（2026-11-27 rework 漏改），但本 change 的验收项是「三处档位表与判据一致」且本 change 正在改这份文档。
- **证据**：两行原文。
- **建议**：L185 该句改为「实现用 `impl-medium` 打底（判据见上「分工判据」）；`general-purpose` 仅作无匹配档位时的通用兜底；验证/审查用 `change-review`…」。

### R-8 2026-12-01【Low】stage.md「实现」未勾
- **状态**：待处理
- **位置**：`openspec/changes/add-impl-medium-tier/stage.md:12` ↔ `tasks.md:5-17`
- **问题**：tasks 1.1 / 2.1 / 2.2 / 3.1–3.4 全勾，stage.md「实现（档位文件 + 模型路由 + 规范同步）」仍 `[ ]`。阶段驱动注入按 stage.md 头部 marker 工作，勾选是进度账，不影响注入，但归档对账会看到不一致。
- **证据**：两处原文。
- **建议**：勾上；R-1～R-7 处置完再勾 review 行。

### R-9 2026-12-01【Low】「rework-subagent-roles，四角色六档」历史措辞歧义
- **状态**：待处理
- **位置**：`AGENTS.md:133`
- **问题**：rework-subagent-roles（2026-11-27）落地时是五档；「四角色六档」是本 change 之后的状态。现写法把六档归到 rework 名下，再「加中等实现档」，读者会数出七档。
- **证据**：主 spec `openspec/specs/subagent-roles/spec.md` 仍为「五个角色档存在」。
- **建议**：改为「2026-11-27 rework-subagent-roles 四角色五档；2026-12-01 add-impl-medium-tier 加中等实现档 = 六档」。

## 观察（不计入问题）

- 工作树混有其他 change 的未提交改动（`front/app/components/ui/*`、`docs/reference/standard/frontend/{interaction,layout}.md`、删除的 `openspec/changes/fix-retro-cost-window/`）。归档提交时只 stage 本 change 的文件清单（`git status` 中与本 review「审查范围」对应的 9 个路径 + 本目录）。
- `.pi/agents/impl-medium.md` frontmatter 的 `skills: true` / `extensions: true` 不在 pi-web 0.20.0 的 profile 字段白名单内（`chunks/402.js`：description / display_name / tools / load_skills / load_extensions / codemode / mcp / enabled / inherit_context / run_in_background / model / thinking / max_turns / prompt_mode / color / isolation / persist_session），会被忽略；`load_skills` / `load_extensions` 已写对，无害。impl-heavy / impl-light 同样带这两个冗余键，属既有写法。
- `pi-extensions.md`「子线程通道矩阵」表没有 impl 三档的行（2026-11-27 起即如此），不在本 change 范围。
- 主 spec「审查档模型按降级链切换」仍只写 429/401（review 链未涉 403），与本 change 无冲突，不动。
- `ui-design.md` 三 marker 与 proposal `ui-impact: none` 一致 ✅；delta MODIFIED「子线程默认不注入 AGENTS.md 全文」与主 spec 逐字对照仅扩了 `impl-medium` ✅；REMOVED 段的 Reason / Migration 说明准确 ✅。

## 放行结论

**需修后再归档。**

- 必修（归档门禁 / spec 正确性）：**R-1**（补 diagrams marker）、**R-2**（补 router-discipline spec delta）、**R-3**（把钉死机制与「跟随供应商」THEN 改成实测成立的 frontmatter 口径；`.pi/settings.json` 死配置清理另起 change）。
- 建议同批修（文档一致性，本 change 验收项「三处档位表与判据一致」的剩余缺口）：**R-4** / **R-5** / **R-6** / **R-7**。
- 随手：**R-8** / **R-9**。

处置后复验命令：`openspec validate add-impl-medium-tier --json`、`bash scripts/harness/diagrams-trace.sh openspec/changes/add-impl-medium-tier`、`bash .pi/extensions/tests/run-harness-smoke.sh`（router-discipline 32/32）、`grep -rn "impl-light\`/\`impl-heavy\|impl-light/\`impl-heavy" openspec/specs AGENTS.md docs/reference`（应为 0 行）。

---

## 处置台账（2026-12-01，主线程）

| 编号 | 级别 | 处置 | 落点 |
| --- | --- | --- | --- |
| R-1 | High | ✅ 已补 marker | `proposal.md:3` 加 `<!-- diagrams: none(档位是三行判据表，画图不增加信息) -->` |
| R-2 | High | ✅ 已补 delta | 新增 `specs/router-discipline/spec.md`（MODIFIED「主线程工作外包的行为信号提醒」，scenario 名与主 spec 逐字一致，仅 SHALL 句与「连续 edit」THEN 点名三档） |
| R-3 | High | ✅ 已改口径 | 钉死改为 frontmatter（`design.md` D2、delta「实现档模型钉死与降级链」、`开发执行规范.md:136`、`pi-extensions.md:322`、`proposal.md`）；`.pi/settings.json` 的 `impl-medium` 条目**已删除**（不再新增死配置）；历史遗留 `agentOverrides` 清理列入「不做什么」另起 change |
| R-4 | Medium | ✅ 已统一 | 403 `real_name_required` 视同鉴权类按链换：`AGENTS.md:144`、`开发执行规范.md:145-149`（降级边界表 + 整链行）、`model-chains.json` `_说明`/`_step-5_说明`、`pi-extensions.md:322`、delta scenario |
| R-5 | Medium | ✅ 已补两档提示词 | `impl-heavy.md`/`impl-light.md` 的 description 与换档提示改成三档口径（各自说明何时换到 medium） |
| R-6 | Medium | ✅ 已消歧 | `AGENTS.md:146` 改为「四档 + ui-design = 5 个通用档」（不再与「角色六档」撞数）；角色档表加 frontmatter/接棒说明 |
| R-7 | Medium | ✅ 已改 | `开发执行规范.md:185`「档位选择」行重写：实现用 `impl-*`，`general-purpose` 只留非模块化杂活 |
| R-8 | Low | ✅ 已勾 | `stage.md` 实现/review 两行改勾 |
| R-9 | Low | ✅ 已改写 | `AGENTS.md:133` 改为「rework 定五档；add-impl-medium-tier 加中等实现档 → 四角色六档 = 探路 1 + 原型 1 + 实现 3 + 审查 1」 |

**用户补充需求（review 后新增）**：medium 同时是 heavy 的额度兼底——heavy 链全 429 时改派 medium 并显式传 `model: step-5/step-5:max`。已落四处：`AGENTS.md:144`、`开发执行规范.md:138`、delta「heavy 额度耗尽时 medium 接棒」scenario、`impl-medium.md`「额度兼底」节 + `impl-heavy.md` 换档协议。

**复验结果**：`openspec validate` valid；`diagrams-trace.sh` ✓；`run-harness-smoke.sh` 全绿（router-discipline 32/0）；step-5 实名后探针成功（`subagent.dispatch` 02:34Z `impl-medium` completed）。

**未处置（出范围）**：`.pi/settings.json` 历史 `agentOverrides`/`agentOverridesByProvider` 死配置全量清理；`pi-extensions.md` 通道矩阵表缺 impl 三档行；`impl-*` frontmatter 冗余键（`skills`/`extensions`）。
