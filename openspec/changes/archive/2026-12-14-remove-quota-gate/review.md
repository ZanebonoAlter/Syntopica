# Review · remove-quota-gate

> 审查方式：主线程自查（**不是**独立子线程审查——本 change 为 `complexity: simple`，未触发 complex 档的 review 任务行）。范围 = `git diff` 中本 change 触及的 17 个文件（不含树上其它会话的脏文件：`backend-go/**`、`front/**`、`openspec/changes/rework-settings-ia-and-ai-guidance/**`、`guard-sd-card-io-pressure` 归档等）。依据 = 代码/文档通读 + 实跑验收命令。
> 实跑证据：`bash .pi/extensions/tests/run-harness-smoke.sh` exit 0；`bash scripts/harness/harness-retro.smoke.sh` 通过 134 / 失败 0；`openspec validate remove-quota-gate` valid；`check-tasks-tail.sh` exit 0；三组 grep 断言已复跑（见 tasks 7.1–7.2）。

## 结论（一句话）

删除动作完整、无残留活引用，冒烟全绿；自查抓到 2 处「过度删减」并当场修正，修后与 design D2/D3 一致。

## 意见

### R-1 2026-12-14【Medium】两个 harness skill 的考古词汇表被连带删除

- **状态**：已修复
- **问题**：实现子线程把 `.agents/skills/harness-facts/SKILL.md` 的 quota-gate reasonCode 行整条删掉，并把 `.agents/skills/harness-retro/SKILL.md` 催修时距分派口径里的 `quota-gate=同 session 后续成功派发` 一并删掉。
- **后果**：harness-facts 是事件考古入口，删了这行以后账本里历史 24 条 `quota-*` 记录没人能映射回语义；retro 口径删了与 design D3（`harness-retro.sh` 分支保留）矛盾，历史窗口会把这些样本算成「无解除信号」而污染中位数。
- **处置**：两处都改回保留，并标注「2026-12 已退役 / 账本仍有保留期内历史记录」。

### R-2 2026-12-14【Low】退役注记里措辞需要能自查

- **状态**：已修复
- **问题**：`pi-extensions.md` 的退役注记若只写「已删除」，后人无法判断是 bug 还是决策。
- **处置**：注记写清三件事——误拦根因（省略 model 按主会话 provider 判定）、额度耗尽由 provider 429 兜底、历史 24 条记录与 retro 分支保留，并链接回本 change。

## 未发现问题（列范围）

- 代码：`quota-gate.ts` 整文件删除后，`.pi/extensions/**` 只剩 `quota-block` 分类名（design D2 明确保留，provider 429 仍会命中）；`.qgateb.cjs`（quality-gate bundle）未被误伤。
- 测试：`policy-decision.smoke.cjs` 删节后仍覆盖 helper 自身契约（kebab 归一、change 归属三分支、写入失败旁路）；`failure-classify.smoke.cjs` 的 `quota-block` / `stage=dispatch` 断言原样保留。
- 文档：`AGENTS.md` ② 与 `开发执行规范.md` 的记账枚举同步去掉 quota-gate。
- 规格：`agent-quota-gate` 6 条 REMOVED、`doc-impact-gate` 1 条 REMOVED、`harness-fact-log` 两处（rename+rewrite / MODIFIED）经 `openspec validate` 通过。

## 移交（不属本 change）

- `check-standards.sh` 的 4 项失败全部指向 2026-12-09/10 已归档 change 缺 flow 溯源，与本 change 无关，且树上存在另一 session 的 active change（`rework-settings-ia-and-ai-guidance`）正在改动相关文档——归档时按「非本 change 的红」处理并留痕，不在本 change 里抢修改。

## 目标对账

- G1：到了 —— 预检代码删除、smoke 载体清空；派发前不再有额度拦截，失败由 provider 429 表达（tasks 1.1–2.4）。
- G2：到了 —— `grep -rn quota-gate .pi/extensions` 零命中（除基线快照），文档/技能只剩带「已退役」标记的考古注记（tasks 7.1–7.2）。
