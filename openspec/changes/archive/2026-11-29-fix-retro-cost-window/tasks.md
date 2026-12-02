# Tasks

## 1. STATS_SQL ⑦ 段（design D2）

- [x] 1.1 新增 `ru_base`：窗口内每 session 在 `ts < since` 的最后一条 rollup（直读 `events`，不套 CHANGE_PRED）
- [x] 1.2 新增 `ru_seq`：`ru_raw ∪ ru_base`，`LAG` 出 prev 的 turns/steps/cost/tokens.*/durationSec；`is_base` 标记
- [x] 1.3 新增 `ru_delta`：算 Δ；`clean = prev_id IS NULL OR (0≤Δturns≤20 AND Δcost≥0 AND Δsteps≥0)`；只留窗口内行；输出 Δ 列 + cur 的 chg + parent；不干净行给 `rebase_cost`
- [x] 1.4 改 `ru_t`：按 session 聚合干净增量（ΣΔturns/tok/tok_in/tok_out/tok_cache/cost/dur，parent）；chg 取该 session 干净增量里 Δcost 最大的 change
- [x] 1.5 改 `ru_chg`：直接对 `ru_delta WHERE clean` 按 chg 聚合
- [x] 1.6 新增 `rebase`：`COUNT(*) n, SUM(rebase_cost) cost FROM ru_delta WHERE NOT clean`
- [x] 1.7 改 `ru_px`/`ru_attr`（B'）：从干净增量投影；子会话归父时父的 chg 取法同 1.4
- [x] 1.8 JSON 新键：`sess_dist.tok_in_p50 / tok_cache_p50`、`chg_dist` 同、`rebase.n / rebase.cost`、`m7.rebase_n / m7.rebase_cost / m7.tok_cache_pct`

## 2. LIFE_SQL 成本卡（design D3）

- [x] 2.1 `ru_seq` 对该 change 涉及的全部 session 取**全部** rollup（不设窗口）
- [x] 2.2 `ru_delta` 干净增量按 cur.change 归因；`life_ru = clean AND attr = NAME`
- [x] 2.3 `cost_sum` 源换 `life_ru`；`cost_model` 保留终值 models 并在文案标注「逐模型分布取最新快照（含历史）」

## 3. 渲染（design D4）

- [x] 3.1 ⑦B per-session 行加 tokens 三分
- [x] 3.2 新增「快照重置」披露行
- [x] 3.3 B' 口径说明改为「窗口内干净增量按闭合快照的 change 列归因」

## 4. smoke（`harness-retro.smoke.sh`）

- [x] 4.1 R1 干净增量按闭合快照归因（A→B→A 序列，A=1.0 B=0.5，不是 A=2.0）
- [x] 4.2 R2 Δturns=21 判重读（不归因；rebase.n=1；rebase.cost=跳变量）
- [x] 4.3 R3 Δturns=20 过、cost 回落判重置
- [x] 4.4 R4 窗口前基线（窗口前 10.0 → 窗口内 10.3 计 0.3）
- [x] 4.5 R5 窗口内诞生会话首条整个算入
- [x] 4.6 R6 tokens 三分 JSON 键存在且数值可复算
- [x] 4.7 R7 `--lifecycle` 成本卡按干净增量归因
- [x] 4.8 既有 G2/G7/S1/K* 全部仍过（fixture 全在窗口内且干净，增量 = 终值）
- [x] 4.9 `bash scripts/harness/harness-retro.smoke.sh` exit 0
- [x] 4.10 R8 首条快照 turns>20 判重读（实现期发现 design D1 洞：pi-web 重启换 session_id 后首条带全部历史；主线程拍板扩展判据）
- [x] 4.11 新增「窗口内合计」行（头号数字）+ JSON `sess_dist.total_cost/total_tok_*`

## 5. review

- [x] 5.1 派 `change-review` 审（5 条，1 High：R-1 `--change` 模式串账 4 倍）（重点：SQL 边界、CHANGE_PRED 与基线的交互、子会话归父在增量口径下是否仍成立）
- [x] 5.2 处置 5 条（R-1 序列直读 events + smoke R9；R-3 改做逐模型增量；R-2/R-4 补 spec 与渲染；R-5 记录不改）

## 6. 归档

- [x] 6.1 九项门禁全绿
- [ ] 6.2 执行归档命令
- [ ] 6.3 `openspec validate --specs` 全过

## 7. 测试

| 验证点 | 方法 | 期望 |
| --- | --- | --- |
| 真实账本 3 天成本 | `harness-retro.sh --days 3 --json` → Σ per-change cost | ≈ ¥35（差分脚本口径），不是 ¥355 |
| 快照重置披露 | 同上 `rebase.n` | > 0（真实账本近 3 天 38 次重读） |
| tokens 三分 | `sess_dist.tok_in_p50` 远小于 `sess_tok_p50` | 缓存读占大头 |
| 只读 | 运行前后 events 计数 | 不变 |
| smoke | `harness-retro.smoke.sh` | exit 0，含 R1-R7 |

## 8. 文档

<!-- doc-impact: harness=retro 成本口径改为窗口内干净增量 -->

- `.agents/skills/harness-retro/SKILL.md` ⑦ 段读法：加「口径分界 2026-11-29」+ 快照重置行怎么读
- `docs/reference/harness/pi-extensions.md` §改进闭环：口径一句
- `openspec/specs/harness-retro-loop/spec.md`（随归档同步）

## 9. 验证

- [x] 9.1 §7 五项全过（3 天合计 ¥39.42 vs 差分脚本 ¥35；rebase 82 次 ¥370；缓存占 97%；smoke 130/130）
- [x] 9.2 `--lifecycle slim-harness-ledger` 成本卡 ¥0.39 = ⑦ per-change ¥0.39；by_model 0.20+0.17+0.03 ≈ 合计，gpt-6.2-sol ¥222 消失

## 10. 验收

- [x] A 近 3 天合计 ¥36.9 vs 差分脚本 ¥35（review 独立复算 ¥39.26 与 JSON 差 0.0000%；窗口滑动致小差异）
- [x] B 快照重置 81 次 ¥370 有披露；首条 turns>20 判重读后 ¥44 单会话消失
- [x] C per-session / per-change / 窗口内合计三行都有三分；缓存占 97%
- [x] D 旧 smoke 114 条一条不掉，新增 R1–R9 共 19 条 → 133/133

> 补档声明（2026-12-02，confirm-board-mount-by-corroboration 归档时顺带）：本 change 无 flow 影响——doc-impact 域为 harness（harness/pi-extensions.md），不触及 docs/reference/flow/ 任何业务域文档。E 段溯源检查只认 flow / none 两档，此声明使其按「无 flow 影响」豁免，语义与原 doc-impact 声明一致，不改任何原制品内容。
