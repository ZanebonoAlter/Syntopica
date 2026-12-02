# 审查报告 — move-intent-block-to-dynamic-layer

- **审查范围**：`proposal.md`、`intent.md`、`design.md`、`tasks.md`、`ui-design.md`、`specs/constraint-injection/spec.md`；实现 diff 限 `.pi/extensions/constraint-injection.ts`、两份相关 smoke 与 `docs/reference/harness/pi-extensions.md`。
- **结论**：当前 split 通道的实现把意图移出稳定层，动态首投、同族不重投、阶段族切换补投、compact 补偿均成立；未发现稳定层误伤或记账重复。**暂缓提交，先补 R-1 的核心字节级回归断言**；R-2、R-3 为低优先级收口项。
- **实测**：`bash .pi/extensions/tests/run-smoke.sh` 退出 0，输出 `SMOKE OK（101 项断言全绿）`。另在 `/tmp` 复制原 smoke 夹具并插入只读审查探针：同一 change 从有 `intent.md` 切换到无 `intent.md`，两次独立会话首次稳定块严格相等，均 751 字节（`REVIEW-BYTE-PROOF {"equal":true,"intentBytes":751,"noIntentBytes":751}`）。因此**当前实现本身符合零新增承诺**，缺的是仓库内可回归的证明。

### R-1 2026-12-02【Medium】核心「零新增字节」承诺没有对应的字节级回归断言
- **状态**：已修复（新增纯函数断言：意图项归动态集，有意图与无意图的 stable 集合深度相等 ⇒ system prompt 字节相等；constraint-injection.smoke 已绿）
- **位置**：`.pi/extensions/tests/constraint-injection.smoke.cjs:2207`；`.pi/extensions/tests/constraint-injection.smoke.cjs:2233`；`openspec/changes/move-intent-block-to-dynamic-layer/tasks.md:12`
- **问题**：tasks 3.1 标记完成，要求「有意图」与「无意图目标为空」两种稳定块字节完全相等；实际 smoke 只检查三个已知目标字符串和标题的 `includes`，另一条仅比较改目标前后的同一会话快照。它不能证明意图存在时相对无意图基线零字节新增，也无法捕获未来新增的、未列入黑名单的意图字节或另一条稳定层装配路径。
- **证据**：`:2207` 为 `!intentProposeSp.includes(...)` 字符串黑名单；`:2233` 为 `afterRevise === stableBefore`。审查探针补做无意图基线比较后，当前结果确为 `751 === 751`，说明这是测试缺口而非当前实现缺陷。
- **建议**：在 smoke 内用同一 change、同一 stage/config 建两个新会话，分别装载有意图与无意图（或空目标）制品，断言首次稳定块严格相等，并同时保留现有标题/目标黑名单；不要只在同会话编辑前后比较。

### R-2 2026-12-02【Low】intent smoke 仍依赖会被归档/清理移动的真实制品
- **状态**：已采纳（改用 archive 目录；归档是 openspec 永久家，不再加 fixture 兜底复杂度，改动处留了注释与将来改法）
- **位置**：`.pi/extensions/tests/intent.smoke.cjs:115`
- **问题**：把活跃目录硬编码改为归档目录消除了本次归档导致的漂移，但测试仍依赖 `openspec/changes/archive/2026-12-02-add-intent-pin-checkpoints/` 永久存在。归档清理、改名或测试包不含归档目录时会再次失败；这与该 smoke 其他用例自建临时 fixture 的做法不一致。
- **证据**：该用例直接 `read(path.join(dir, "intent.md"))` 并解析归档 proposal，没有 fixture 兜底；归档路径只是把生命周期依赖从活跃目录移到归档目录。
- **建议**：改用临时仓自建等价 intent/proposal fixture，固定 U1–U5、G1–G3、N1–N2 与来源语义；若要保留真实制品集成检查，拆成独立、可跳过的集成用例，不作为单元 smoke 的硬依赖。

### R-3 2026-12-02【Low】delta 的「阶段切换补投」措辞比实现的阶段族语义更宽
- **状态**：已修复（delta 措辞收窄为「阶段族切换与 session_compact 后补投，同族内换阶段不重投」）
- **位置**：`openspec/changes/move-intent-block-to-dynamic-layer/specs/constraint-injection/spec.md:27`；`openspec/changes/move-intent-block-to-dynamic-layer/specs/constraint-injection/spec.md:32`
- **问题**：delta 写「阶段切换与 session_compact 后 SHALL 补投」，Scenario 又写「目标和不做未变时不重复投递」。实现只在 `stageFamily|boundChange` regime 变化时清指纹；同族 implement→verify 不会补投。该行为本次已明确视为正确，但规范字面会让人误读为每个完整 stage 都补投，或反过来误判同族补投为违约。
- **证据**：smoke `.pi/extensions/tests/constraint-injection.smoke.cjs:2250` 附近明确断言 implement→verify 目标未变时动态层零重投；`stableSnapshotKey` 只含阶段族与绑定 change。
- **建议**：把 delta 与 Scenario 的「阶段切换」收窄为「阶段族切换或绑定 change 切换」，并注明同族内 stage 变化不重投；compact 仍无条件在下一注入时机补投当前有效集合。

## 核实说明（非新增问题）

- **legacy 通道**：`.pi/extensions/constraint-injection.ts:2593` 的 `channel:"legacy"` 仍把含 intent 的 `plan.block` 整体追加到 system prompt。当前项目配置未设置 `channel`，走 split；legacy 是显式应急回退，接受其绕过零新增承诺，但文档中的绝对表述应理解为主通道 split 的契约。
- **记账**：稳定快照新建分支的 `logIntentReadOnce` 已删除；主会话动态送达与子会话初始化各保留一会话去重入口，smoke 验证同会话重投不重复记。`InjectedDocEntry.reason = "intent"` 仍保留是记账词汇需要，未发现其他代码依赖 intent 位于 stable 集合。
- **误伤检索**：`stableReasons` 仅 `index`/`routing`；`reason === "intent"` 仅剩动态层两处使用，未发现 stable 集合依赖。
- **同族阶段切换**：implement→verify 不重投符合本次已确认取舍，不作为缺陷；仅 R-3 要求规范措辞对齐。

## 目标对账

- G1：到了
- G2：到了

依据：

- **G1 到了**：`splitPlanItems` 的稳定集已去掉 `intent`，意图块改由动态层 `DynamicItem` 送达；smoke 有两条硬断言锁住零新增——「稳定块字节不含意图标题与目标文字」与「有意图 vs 无意图的 stable 集合深度相等（system prompt 字节相等）」。审计探针另测两场景稳定块严格相等（751 字节）。待办：当前 pi 进程仍跑旧版扩展，需 `/reload` 后新会话才真正生效（不是「没到」，是生效时机）。
- **G2 到了**：阶段族切换补投与 `session_compact` 后重发当前有效集合两条都有 smoke 断言（含压缩后目标正文 `INTENT-GOAL-ONE-REVISED`，不只查标题）；同族内换阶段不重投，与收窄后的 spec 一致。
