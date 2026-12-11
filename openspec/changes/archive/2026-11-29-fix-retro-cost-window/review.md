# review：fix-retro-cost-window

- **审查者**：glm-5.4（change-review 通用审查档）
- **审查日期**：2026-11-29
- **审查范围**：`scripts/harness/harness-retro.sh` STATS_SQL ⑦ 段（ru_base/ru_seq/ru_delta/ru_t/ru_chg/clean_total/ru_attr*/tm_*）+ LIFE_SQL 成本卡 + 渲染；`harness-retro.smoke.sh` R1–R8；delta spec / design D1–D6 / proposal；真实账本 `--days 3` 与 `--lifecycle` 实测
- **结论**：需改后进

## 人话

头号数字现在是对的。我用 Python 按判据独立复算了 3 天窗口：Σ干净 Δcost = ¥39.2587，与 JSON `sess_dist.total_cost` 差 0.0000%；rebase 82 次 / ¥370.61、无基线 76、首条 turns>20 剔除 5 个 ¥178.34，逐项一致；`--lifecycle slim-harness-ledger` 的 ¥0.3916 与全量跑的 per-change 分毫不差（tasks 9.2 可勾）。130/130 smoke 过，`git diff` 里既有 `check` 行只动了 L1d 的标签，`按模型分桶 glm-5.3 ¥1.50` 那半句保留。Δturns≤20 这个上界在 29,584 条 rollup 上没有反例（Δturns>20 且 Δcost<¥1 的相邻对 = 0）。

但有一个真 bug 藏在 `--change` 模式里：D2 只让基线绕开了 CHANGE_PRED，窗口内的行没绕——序列里只剩目标 change 的快照，中间别的 change 的快照被抽掉，于是「基线→目标 change 首条」这一段把别的 change 的钱全记到目标名下，还会凭空造出假 rebase。实测 `--change slim-harness-ledger` 报 ¥1.50，真值 ¥0.39（4 倍）；`lane-first-recall` ¥12.43 vs ¥9.47。R4 之所以绿，是 fixture 里没有交织行。另外 delta spec 没写「首条 turns>20 判重读」这条实现期补丁（design/SKILL.md 都写了），归档同步后主 spec 会和实现打架。按模型分桶仍是终值口径，量级已经失控（3 天 by_model Σ¥249 vs 任务成本 Σ¥28.7），spec 允许且标注了，但它正是本 change 要消灭的那类数字，建议主线程拍板要不要顺手做掉。

「窗口内合计 ¥39」信不信：作为**下界**信。SQL 忠实实现了判据；被剔的 ¥370 里，¥178 是确认的重启换 id 带进来的历史，¥42+44+44 是三笔同 id 的分支切换跳变，剩下 7 笔 Δturns>20 的小跳变（≈¥14.6，多发生在 `reload` 之后）可能含真实窗口内工作，账本里分不开。真实值大概率在 ¥39–50，验收区间 ¥28–42 的下沿是稳的。

## 实测记录

- `harness-retro.sh --days 3 --json`：total_cost 39.2587 / rebase n=82 cost=370.6057 / nobase 76 / suspect 5 / 178.3414；运行前后 events 计数不变（94953）
- 独立复算（sqlite 直读 + Python 同判据）：39.2587 / 82 / 370.6057 / 76 / 5 / 178.3414；per-change 前 4 名逐项一致
- `--change slim-harness-ledger --days 3`：1.5041（全量跑归因 0.3916）；`--change lane-first-recall`：12.4287（全量 9.4724）
- `--lifecycle slim-harness-ledger`：cost 0.3916 sessions 19；by_model gpt-6.2-sol ¥222.74
- `harness-retro.smoke.sh`：exit 0，通过 130 / 失败 0；events 计数不变；`git status` 无新增改动
- 全账本：NULL cost 行 6 条（均 `"cost":null`、turns=1、窗口外）；id/ts 倒序 0；子会话首条 turns=1 共 555/587

### R-1 2026-11-29【High】`--change` 模式下增量序列被 CHANGE_PRED 截断，别的 change 的花销记到目标 change 名下
- **状态**：已修复
- **处置**：已修复：`ru_base` 删除，改为 `ru_all`——相关 session 的**全部**快照直读 `events`（不经 win、不套 CHANGE_PRED），`in_win` 标记窗口内行，`ru_delta` 只对 `in_win=1` 的行产出增量。首条窗口内行的 LAG 前驱自然就是窗口前基线。实测 `--change slim-harness-ledger` 从 ¥1.50 → ¥0.39，与无过滤一致；`lane-first-recall` ¥12.43 → ¥9.47。新增 smoke R9（A→B→A 在 `--change rA` 下 rA=0.7 不是 1.2；无过滤 total=1.7 = 0.5+1.0+0.2）。
- **位置**：scripts/harness/harness-retro.sh:1185（`win ... AND ${CHANGE_PRED}`）→ :1308（`ru_raw` 取自 `win`）→ :1324（`ru_seq` 只 UNION `ru_raw`+`ru_base`）；design.md:34（`ru_raw` "不变"）、:50（只讨论了基线）
- **问题**：D2 让 `ru_base` 绕开 CHANGE_PRED，但窗口内的行仍来自过滤后的 `win`。会话在窗口内切过 change 时，序列变成 [基线]→[目标 change 的几条快照]，中间其他 change 的快照被抽掉：(a) 基线→目标首条的 Δ 把中间别的 change 的成本整段归到目标 change；(b) 相邻两条目标快照之间隔了别的工作，Δturns 可能 >20 → 假 rebase（少算）；(c) `rebase.n` 跟着虚高。R4 fixture 只有一条窗口内行，抓不到。
- **证据**：`--change slim-harness-ledger --days 3` 报 ¥1.5041，全量跑归因 ¥0.3916（4×）；用 Python 模拟「只保留目标 change 行」得 1.5041、保留全序列得 0.3916，与两次输出逐位相符。样例 session 01a1d29c：窗口内 51 条 rollup 仅 1 条是目标 change，截断后 ¥0.570 vs 全序列 ¥0.009；01a21da3 因截断产生假 rebase 1 次（丢了本该归它的 ¥0.007）。`lane-first-recall` 同法 12.4287 vs 9.4724（+31%）。LIFE_SQL（:713 直读 `events`）无此问题。
- **建议**：`ru_seq` 的窗口行改直读 `events`（与 `ru_base` 同源，`is_base = ts < since`，限定 `session_id IN ru_raw`），`ru_delta` 只保留 `cur.id IN (SELECT id FROM ru_raw)` 的行——归因仍只算目标 change，但 Δ 用完整序列算。补 smoke：窗口内 A→B→A 三条快照，`--change A` 应得 A 两段之和、rebase 0。design D2 表 `ru_raw` 行与 :50 段同步改。

### R-2 2026-11-29【Medium】delta spec 没写「无基线且首条 turns>20 判重读」这条实现期补丁
- **状态**：已修复
- **处置**：已修复：delta spec「增量归因与重置披露」Requirement 补写「无基线但首条 turns>20 判重读」及其理由（pi-web 重启换 id 重读 / telemetry 首写必在 turn 1），并补 Scenario「首条 turns 超界判重读」；顺带补 Scenario「过滤模式下交织会话不串账」（R-1 的 spec 化）与「逐模型分桶与任务成本同口径」（R-3 的 spec 化）。
- **位置**：openspec/changes/fix-retro-cost-window/specs/harness-retro-loop/spec.md:31；对照 design.md:26、SKILL.md「干净增量」段、harness-retro.sh:1359-1361、smoke R8（:1508-1516）
- **问题**：spec 写「无基线的 session 视作窗口内诞生，其第一条快照整个算作一条干净增量」——无条件；实现要求 `turns ≤ 20`。R8（首条 turns=64/¥44 剔除）在 spec 里没有对应 Scenario；归档同步后主 spec 与实现不一致，且 proposal「改成什么」段同样没更新。
- **证据**：spec.md:31 原文无 turns 条件；design.md:26「无基线且**首条 `turns ≤ 20`**」；smoke.sh:1508 R8 注释「实现期发现，design D1 补丁」。
- **建议**：spec.md:31 加「且首条 `turns ≤ 20`；>20 视作重启换 id 重读，计入快照重置」，补 Scenario「首条 turns>20 判重读」（对应 R8）；tasks.md:59「R1-R7」改 R1-R8；proposal「窗口内消耗」句同步。

### R-3 2026-11-29【Medium】按模型分桶仍是终值口径，量级与任务成本脱钩，百分比按错误分母
- **状态**：已修复
- **处置**：已采纳、做逐模型增量（不是降级文案）：新增 `ru_mseq`/`ru_mdelta` CTE——models map 按 (session_id, model) 展开 LAG，只对干净增量行算 max(0, Δ)；B' 的 `tm_flat`/`tm_model` 改为按归因增量 join 逐模型 Δ 求和；「未分模型」= 无 models 的整条 + 逐模型凑不齐 Δcost 的残差（下限 0），保证 Σ按模型 = 任务成本。LIFE_SQL 同步（`cost_model`/`cost_nom`）。删掉 `ru_attr_last`/`life_last`。实测 3 天 by_model Σ≈¥26 与任务成本 Σ≈¥28.7 同量级（差值是未归档 change）；lifecycle `slim-harness-ledger` by_model 0.20+0.17+0.03 ≈ 合计 ¥0.39，gpt-6.2-sol ¥222 消失。
- **位置**：scripts/harness/harness-retro.sh:1535（ru_attr_last）、:1539-1543（tm_flat/tm_model）、:2234（渲染）；LIFE :750-751；spec「效能看板指标」B' 模型分桶句
- **问题**：spec 允许「源闭合快照 models map（终值、含窗口前历史）」并要求标注，实现照做；但 3 天 by_model Σ≈¥249 vs 任务成本 Σ(15 个归档 change)≈¥28.7（8.7×），渲染「gpt-6.2-sol ¥199.68（80%）」的 80% 是按 ¥249 算的；`--lifecycle slim-harness-ledger` 合计 ¥0.39 旁边写 gpt-6.2-sol ¥222.74（570×）。另外 ru_attr_last 把整个会话的累计 models 记到**最后一条**干净增量的 change，早期归档 change 分不到模型、后期 change 多拿——标注只说「含窗口前历史」，没说「含别的 change 的工作」。这正是本 change 要消灭的那类数字，只是被隔离到子行。
- **证据**：/tmp/retro3.json：by_model 合计 248.99，task_cost cost_avg 1.9128 × count 15；lifecycle 输出见「实测记录」。
- **建议**：二选一——(a) 按 (session_id, model) `json_each` + `LAG` 做逐模型增量（design 自己写出了做法，约 15 行 SQL，同判据）；(b) 本 change 不做，但渲染并排给出「按模型 Σ vs 任务成本 Σ」并在文案加「比例不可与任务成本对照」，去掉百分比。无论哪种，spec B' 模型分桶句与 design「不做按模型增量」段要一致。

### R-4 2026-11-29【Low】per-change 渲染行缺 tokens 三分
- **状态**：已修复
- **处置**：已修复：per-change 渲染行加 tokens 三分（JSON 键 impl-heavy 已加，只是没渲染）。
- **位置**：scripts/harness/harness-retro.sh:2197（per-change 行）；对照 spec.md:52、JSON `chg_dist.tok_in_p50/tok_out_p50/tok_cache_p50`（:1658-1664，已有）
- **问题**：spec「tokens SHALL 以真输入/输出/缓存读三列分别聚合」+ B 组「每 change 与每 session … 分列」；JSON 两处都有，渲染只有 per-session 行有三分，per-change 行只印 `tokens 中位 / P75`。
- **证据**：`harness-retro.sh --days 3` 文本第 89 行有「（真输入 … / 输出 … / 缓存读 …）」，第 91 行 per-change 无。
- **建议**：per-change 行照 per-session 格式补三个中位（数据已在 JSON，一行 Python）。

### R-5 2026-11-29【Low】「无基线首条整个算入」与 final 回填行的残余风险有数但没披露到最窄子集
- **状态**：已修复
- **处置**：记录不改：(a) 无基线首条 turns 2–20 的双计上限 ¥0.95 是判据的有界代价——放宽会放进重读历史（实测 ¥178），收紧（首条必须 turns=1）会把 bootstrap 后连跑几回合才首写的真·新会话整个丢掉；(b) final 回填行按回填时刻入窗，但它要么有同 id 前驱（走增量）、要么是首条（受 turns≤20 约束），已被既有规则覆盖。design D5 补了这两条。
- **位置**：scripts/harness/harness-retro.sh:1503-1507（rebase_nobase）；design.md D5「无基线会话第一条整个算入」行
- **问题**：76 个无基线会话首条合计 ¥4.40，其中首条 turns>1 的 ¥0.95 是「≤20 回合后重启换 id、历史被复制」的双计上限（2.4%）；23 条 `final=true` 回填行（Σ¥5.35）按**回填时刻**入窗而非工作时刻，窗口左沿可能漏进窗口前工作（实际上限远小于 5.35）。已披露 nobase_sessions，但「首条 turns>1」这个更窄的可疑子集没披露；design D5 的「resume 通常同 id 有基线」在账本里只对 4/80 成立。
- **证据**：见「实测记录」后两条 Python 输出（first turns 分布 1:8/0.011、2:3/0.599、5:3/0.121…；final 行 23 条）。
- **建议**：rebase_nobase 顺手加 `first_turns_gt1_n / first_turns_gt1_cost`（一行 SQL）；design D5 该行改写为实测数（4/80 有基线，首条 turns>1 双计上限 ¥0.95）。接受不做也行，但 design 的「通常」要改。

## 已查无问题（不计发现）

- `ru_base` 不套 CHANGE_PRED（:1312-1320，`session_id IN ru_raw` 直读 events）✓；基线行与窗口行同分区、按 id 序，`ru_delta WHERE is_base=0` 基线不产增量 ✓；全账本 id/ts 倒序 0
- `COALESCE(x - p_x, x, 0)`：前驱字段缺失 → 视前驱为 0。账本仅 6 条 `"cost":null`（turns=1、窗口外）；cost 为 null 的语义是「尚无累计」，前驱当 0 恰好正确。注释「字段缺失按 0」措辞含糊，行为无错
- `clean_total.n` = 有干净增量的会话数（85），与 `coverage.rollup_sessions`（85）本窗口差 0；渲染文案「有干净增量的会话」准确
- `ru_attr` 父会话全不干净 → attr NULL → 不可归因（¥0.07 已披露）；`ru_attr_last` 无干净增量的会话不进；models 为 NULL 走 tm_nom（STATS JSON 给 null、LIFE 给 0，仅外观）
- 上界 20：`shouldWriteSnapshot`（session-rollup.ts:248）用的是进程内 `rollupTurnCount`（harness-telemetry.ts:259），retro 用文件级 `turns`，每个 turn_end 恰一条 user 消息故 1:1；29,584 条 rollup 无「Δturns>20 且 Δcost<¥1」反例；子会话首条 turns=1 占 555/587，>20 的 2 个（01a1c87e/01a1fc60）是分支复制，剔除正确
- `--lifecycle` LIFE_SQL 序列直读全部 rollup（:713），无 R-1 问题；rebase_n 限定归因会话（:805）
- proposal 可读：有「报告说 vs 实际」表、mermaid、改前改后表；「真实消耗约 ¥35」与本次 ¥39 同量级
