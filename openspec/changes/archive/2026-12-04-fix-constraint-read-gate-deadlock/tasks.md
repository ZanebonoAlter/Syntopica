# tasks · fix-constraint-read-gate-deadlock

> 每节标题带 `→ G<n>`（指向 intent.md 的目标）；尾三节固定为「测试 / 文档 / 验证」。

## 1. 实现：窗口起点回退与未读诊断 → G1 G2

- [x] 1.1 `scripts/harness/constraint-read-trace.sh`：实现期窗起点改为——该 change 有 `implement` 族 `stage.set` 时取其中最早一条的 ts；只有 `verify`/`archive` 族或没有 implementation 族记录时，起点保持生命周期起点（`created:` 零点与目录 mtime 取更早者），不再收窄到归档前的 verify 标记。验证：`bash scripts/harness/constraint-read-trace.smoke.sh` 退出 0，且新增用例「只有 verify 标记 → 窗口起点为创建时刻」通过。（实跑：smoke `10 通过` exit 0，新增用例「只有 verify 档标记时窗口起点回退到创建时刻（不再收窄到归档前的 verify 标记）」✓，输出明示 `起点=change 创建时刻`；附带修正终点按秒截断问题——终点进位到秒边界，同一秒内带毫秒的记账行不再被误判窗外）
- [x] 1.2 同脚本：未读输出补「本次实现期窗（起点 ~ 终点）」与「每个未读域在窗外的既有记账行（路径 + ts）」，并把补救指引改成与记账语义一致的说法（重读会补记新行 / 窗外旧行不作数 / 仍红则开新会话重读）。验证：同脚本烟测里新增用例断言输出含窗外旧行 ts 且不含「重读无效」类文案。（实跑：新增用例「未读输出带窗外既有记账行（路径 + ts）、实现期窗与补记指引，无「重读无效」类矛盾文案」✓——断言含 `窗外既有记账行：…reading.md ts=2001-01-01T00:00:00.000Z`、`补记`、`不作数`、`实现期窗：2020-01-01T00:00:00.000Z ~`，且不含 `重读无效`/`不会新增`/`重读也不会`；通过/未通过两条路径均印出 `实现期窗：起点 ~ 终点（起点=…）`）
- [x] 1.3 同脚本：窗口起点与写侧口径必须一致（同一套「有 implement 族才收窄」规则）——在 smoke 里用同一 fixture 造「implement 标记 + 窗外旧行 + 窗外新行」，断言脚本判读与写侧补记结论相同。验证：1.1~1.3 的 smoke 全绿。（实跑：脚本 smoke 用例「补记新行（ts 恰等于起点）后对账转绿，与写侧判据同口径」✓；`harness-log.smoke.cjs` 2.11 用同一临时库夹具跑**真实脚本**：对账①旧行窗外 → 脚本 exit 1 且印出的 `实现期窗：<xStart> ~` 与写侧 `queryImplWindowStart` 逐字一致，对账②写侧补记后脚本 exit 0 ✓）

## 2. 实现：记账补记 → G1

- [x] 2.1 `.pi/extensions/lib/harness-log.ts:logConstraintRead`：命中已有（会话, change, 文档）行时，若该行 ts 早于该 change 的实现期窗起点（首条 `implement` 族 `stage.set` 的 ts），改为**追加**一条新 `constraint.read` 事件；既有行不改不删；无 implement 族标记或 change 为空时维持原幂等。验证：`.pi/extensions/tests/harness-log.smoke.cjs`（或等价烟测）新增用例「窗外重读 → 行数 +1 且旧行 ts 不变」。（实跑：`harness-log.smoke.cjs` 新增 2.10 共 17 项全绿——窗外重读行数 1→2、旧行 id/ts 逐字不变、新行 ts ≥ 起点且 id 单调；无 implement 族 / 仅 verify 档 / 未绑定 change 三种情形重读仍 1 行；新增导出 `queryImplWindowStart`，`bash .pi/extensions/tests/run-smoke.sh` exit 0，✅ 1676 / ❌ 0，基线 1654）
- [x] 2.2 `.pi/extensions/constraint-injection.ts`：写侧调用 `logConstraintRead` 返回 false 时打 `console.warn`（当前静默失败 = 门禁永远红且无迹）。验证：grep 该调用点已有 warn 分支，且 `.pi/extensions/tests/run-smoke.sh` 退出 0。（实跑：调用点已改为 `if (!logConstraintRead(...)) console.warn("[constraint-injection] constraint.read 记账失败：<path>（change=…）——归档对账将判该文档未读…")`；`bash .pi/extensions/tests/run-smoke.sh` exit 0，✅ 1676 / ❌ 0）
- [x] 2.3 确认两处口径一致：`harness-log.ts` 补记判据（implement 族 ts）与 `constraint-read-trace.sh` 窗口起点规则同源。验证：1.3 的对账用例通过。（实跑：1.3 的 2.11 对账用例通过——脚本 `实现期窗：` 行的起点与 `queryImplWindowStart('c-x')` 逐字相等，且「脚本判未读 ⇔ 写侧补记」在同一夹具上成立；两处均为「存在 implement 档 stage.set 才收窄，取 implementation 族（implement/verify/archive）首条 ts」）

## 3. 回归与门禁 → G1 G2

- [x] 3.1 `bash scripts/harness/constraint-read-trace.smoke.sh` 退出 0（新增用例全绿，既有断言不回退）。（实跑 2026-12-04 修复轮：exit 0，`21 通过`——既有 10 条 + 新增 11 条（跨日/同日复用、乱序、非法阶段值、同秒/下一秒、三类诊断分流），连跑 3 次稳定）
- [x] 3.2 `bash .pi/extensions/tests/run-smoke.sh` 退出 0（基线只增不减）。（实跑 2026-12-04 修复轮：exit 0，✅ 1696 / ❌ 0；修前基线 1676，+20 = harness-log.smoke.cjs 2.12（9 条）+ 2.13 跨夹具对账（11 条）；harness-log 单文件 85 ✅）
- [x] 3.3 `bash scripts/harness/archive-readiness.sh openspec/changes/fix-constraint-read-gate-deadlock` 各判断符合预期（本 change 无业务域声明，⑦' 走空域集；④ review-trace 在 review.md 建账后转绿）。（实跑 2026-12-04：十项全绿——① doc-impact verify ② check-standards ③ tasks 尾三节 ④ review-trace ⑤ UI 验收 ⑥ 约束读取对账 ⑦ human-feedback ⑧ diagrams ⑨ 原型 ⑩ 目标对账）
- [x] 3.4 真机复现一次死锁并确认转绿：造一个临时 change（stage.md 写 `verify`、声明一个域），先在实现期标记之前读该域文档 → 对账判未读 → 按新提示重读 → 对账转绿。验证：两次 `constraint-read-trace.sh` 的退出码分别为 1 与 0，且事实库里该（会话, change, 文档）有两行、新行 ts 在窗内。完成后清理临时 change。（实跑 2026-12-04：session 01a23f11 用临时 change `tmp-deadlock-repro` 跑通——首读记账 ts=03:33:40.877Z → 切 implement（收窄起点 03:34:52.054Z）→ 对账 **rc=1（红）**（输出含窗外行 ts +「同一会话重新 read 会补记一条新行」指引）→ 同会话重读 → 事实库两行（旧行 ts 未变、新行 03:35:12.917Z 在窗内）→ 对账 **rc=0（绿）**；临时目录已 `rm -rf` 清理）

## 4. Review → G1 G2

- [x] 4.1 派 `change-review` 子线程（重点：补记判据与脚本窗口起点是否同源、补记是否触碰「既有事件不可改」红线、窗口回退是否误放行、诊断文案是否与实际记账语义一致），意见按 High/Medium/Low 处置后写 `review.md` 建账。（实跑：session 01a23edc 审出 R-1~R-5；R-1/R-2/R-3a/R-4 已采纳并改契约，R-3b 已驳回（strict 非本仓门槛，全仓基线同因 95/164），R-5 已修复；处置见 `review.md`）

## 5. 存量补读 → G3

- [x] 5.1 给活跃 change `embedded-postgres-runtime` 补读声明域 `scheduler` 的 flow 文档（用**独立会话**执行，避免本会话的 change 绑定被切走），并把「实现期读 scheduler.md（记账会补记）」写进该 change 的待办。验证：事实库出现 `change='embedded-postgres-runtime'` 的 `constraint.read` 行且 path 为 `docs/reference/flow/scheduler.md`；该 change 的待办里出现该条。（实跑：session 01a23ec0 补读成功——`constraint.read` id=184883 ts=2026-12-04T01:52:40.560Z path=docs/reference/flow/scheduler.md；待办写入 `embedded-postgres-runtime/tasks.md`「9. 验收记录」节。注：该 change 的 `stage.md` 头部 marker 仍写 `propose`，而正文时间线已到 verify——机器可读真相滞后，实现期窗将来收窄时需再读一次，见 7.3）

## 6. Review 修复轮 → G1 G2

- [x] 6.1 写侧（`.pi/extensions/lib/harness-log.ts`）：窗口起点改为与读侧**逐字等价**的规则——实例边界 = 该 change 名最近一次 `change.archive` 事件的 ts（无则无边界）；边界之前的阶段行不参与；阶段值**精确匹配** `implement`/`verify`/`archive`（不用 trim 过的派生值）；只有本实例内存在精确 `implement` 档记录时才收窄（起点 = 本实例内 implementation 族最早 ts）并据此补记；写侧保持 DB-only（不读文件系统）。验证：`.pi/extensions/tests/harness-log.smoke.cjs` 新增用例覆盖跨日复用、同日复用（`change.archive` 边界）、乱序 verify、非法阶段值（` verify `）。（实跑：`queryImplWindowStart` 重写——新增 `instanceBoundaryOf`（MAX(ts) of change.archive）与 `stageExactOf`（JSON.parse(payload).stage 原始字符串，非字符串/损坏 → ''），不再经 `stageSetInfoFromRow`→`stageFamilyOf`（会 trim）；`logConstraintRead` 判据逻辑不变（起点非 null 且旧行早于起点才追加），注释同步。烟测 2.12 共 9 条全绿：同日复用×5（旧实例 implement 不参与 / 无 implement 档不补记 / 仅 verify 不收窄 / 乱序起点=verify / 补记 1→2 旧行 ts 不变）、跨日复用×2、非法阶段值×2（` verify `/`implement `/123 不计入；精确 implement 存在时起点 = 族内最早精确行而非 -50m 的 ` verify `））
- [x] 6.2 读侧（`scripts/harness/constraint-read-trace.sh` ⑤a）：起点规则与 6.1 同口径——实例边界过滤 + 精确 `implement` 档门控 + 起点 = 本实例内 implementation 族最早 ts；生命周期起点只作「无 implement 档」分支的回退。验证：`constraint-read-trace.smoke.sh` 新增用例断言跨日/同日复用下旧实例的阶段行与读账不参与判定。（实跑：⑤a 改为一条 CTE SQL 同时取回「实例边界|收窄起点」——`b` = MAX(ts) of change.archive，`s` = 边界后的 stage.set，`json_extract` 原值 IN (…) 精确匹配，EXISTS 精确 implement 门控；查询失败改 fail-CLOSED（exit 1）；删掉原 `max(生命周期起点, IMPL_START)` 的「取宽」分支（契约伪代码收窄分支直接返回 MIN(ts)）；⑤b 证据 SQL 加实例过滤 `ts > 边界`（旧实例读账不冒充证据，R-1 实测的假绿）；起点来源文案区分「已收窄」/「未收窄」，新增「实例边界：…」回显。smoke 新增 ④跨日×2 ⑤同日×2 ⑥同日无 implement 档×2 ⑦非法阶段值×2 全绿）
- [x] 6.3 两侧对账用例（跨夹具）：同一临时库夹具上逐条断言——收窄分支两侧算出的起点**逐字相等**；写侧触发补记时脚本必判该行窗外（无死锁）；无 `implement` 档时写侧不补记且脚本窗口 = 生命周期起点（不误放行也不误红）。验证：`harness-log.smoke.cjs` 的跨库用例 + `constraint-read-trace.smoke.sh` 同步过。（实跑：2.13 在同一临时库 t9 上跑**真实脚本**：(a) 同日复用·收窄分支——`queryImplWindowStart('c-sd') === 脚本印出的 实现期窗起点`（逐字）、脚本印出实例边界、脚本对写侧将补记的旧行判红并承诺补记、写侧补记 1→2 后脚本 exit 0 且起点不变；(b) 跨日复用·回退分支——写侧 null（不补记）、脚本窗口 = created 零点且明示未收窄、旧读账红且指引开新会话不承诺补记、写侧同会话重读仍 1 行 / 换会话 1→2 后脚本 exit 0。共 11 条全绿）
- [x] 6.4 未读诊断（脚本 ⑤c + 未读输出）：按时间方向分流——旧行早于起点（且该 change 有 `implement` 档）→ 明示「同会话重读会补记新行、旧行不作数」；旧行晚于终点 → 明示不补记并提示检查系统时间；无旧行 → 常规取数指引。MUST NOT 出现与实际记账语义矛盾的措辞。验证：烟测断言两类旧行分别命中对应文案，且输出不含「重读无效/不会新增」。（实跑：⑤c 输出「路径|ts|方向」，CASE 分 before/after/old（old = 仅因实例边界被排除，只在未收窄时出现；排除条件整体加括号——AND 优先级高于 OR，首版漏了括号被 smoke ④抓住已修）；⑥ 按方向分流：after → 「晚于当前时刻（终点），不作数也不补记」+「请检查系统时间；校正后开新会话」（写侧对 ts ≥ 起点的既有行按幂等去重，不承诺补记）；before + 已收窄 → 「同会话重新 read 会补记一条新行、旧行不作数」；before/old + 未收窄 → 「开新会话 read…（无 implement 档，同会话重读按幂等去重，不追加新行）」；无旧行 → 常规指引。smoke ④⑤⑥⑧⑨ 断言三类文案分流且不含「重读无效/不会新增/重读也不会」，全绿）
- [x] 6.5 终点改**秒粒度**比较（`substr(ts,1,19) <= 当前秒`），去掉进位一秒；同秒内记的行算窗内，晚于当前秒的行不算证据。验证：烟测断言「同秒内的行算窗内」与「下一秒的行不算证据」两条。（实跑：`END_SEC=$(date -u +%Y-%m-%dT%H:%M:%S)`，⑤b 证据与 ⑤c 诊断均用 `substr(ts,1,19)` 比较，回显改 `~ ${END_SEC}Z（终点按秒比较…）`；smoke ⑧ 两条全绿：当前秒 `.999Z` 行算窗内通过；`now+3s` 行不算证据、按晚于终点分流；既有「同一秒内带毫秒的补记行」用例仍绿）
- [x] 6.6 `docs/reference/harness/pi-extensions.md`：同步实例边界、精确阶段枚举、秒粒度终点、诊断分流四口径（当前写的是修复前口径）。验证：文中不再出现「首条 implementation 族 stage.set 之后」这类旧措辞。（实跑：已同步——「约束注入」节的 `constraint.read` 记账条目补上幂等与补记 + 窗口起点三步口径（实例边界 / 精确阶段枚举 / implement 档收窄 + 回退），「读取对账」条目补上起点收窄与回退、实例边界、终点按秒比较、诊断四方向分流；「变更记录」表加一行）

## 7. 测试 → G1 G2 G3

- [x] 7.1 `bash scripts/harness/constraint-read-trace.smoke.sh` → exit 0（实跑：21 通过 rc=0）
- [x] 7.2 `bash .pi/extensions/tests/run-smoke.sh` → exit 0（基线只增不减）（实跑：✅ 1696 / ❌ 0，rc=0）
- [x] 7.3 `bash scripts/harness/check-standards.sh --change fix-constraint-read-gate-deadlock` → 零失败（实跑：通过 378 / 失败 0 / 警告 0）
- [x] 7.4 `bash scripts/harness/constraint-read-trace.sh openspec/changes/embedded-postgres-runtime` → exit 0（存量 change 补读后仍绿）（实跑：✓ 通过：1 个声明域的约束文档…（scheduler）；实现期窗起点=生命周期起点（无 implement 档标记，未收窄），rc=0）

## 8. 文档 → G1 G2 G3

<!-- doc-impact: none(只改 harness 扩展与脚本的记账口径与门禁输出文案，不触任何业务域代码；docs/reference/harness/pi-extensions.md 属 harness 机制文档，非 flow 域) -->
- [x] 8.1 `docs/reference/harness/pi-extensions.md`：在约束读取记账一节补「幂等与窗外补记」口径与「实现期窗起点回退」规则，说明补记只追加不改既有行。验证：文中出现补记口径与起点回退两句，且 `check-standards.sh --change` 的 G 段（导航层死链）零失败。（实跑：同 6.6；`check-standards.sh --change fix-constraint-read-gate-deadlock` → 通过 378 / 失败 0 / 警告 0）
- [x] 8.2 归档后按 §12.2 补 flow 变更溯源链接（若 `doc-impact.sh verify` 判定需要）。（实跑：`doc-impact.sh verify` 判定域声明 none，无 flow 域改动 → **无需**补 flow 变更溯源链接）

## 9. 验证 → G1 G2 G3

- [x] 9.1 `bash scripts/harness/constraint-read-trace.smoke.sh` → 期望 exit 0，且输出含新增用例「只有 verify 档 → 窗口起点为创建时刻」「窗外既有记账行（路径 + ts）、实现期窗与补记指引」「补记新行后对账转绿」「同秒内的行算窗内 / 下一秒的行不算证据」的通过标记（实跑：21 通过 rc=0，新增用例全绿——含「只有 verify 档 → 窗口起点回退」「窗外既有行（路径+ts）+ 补记指引」「补记后转绿」「同秒内算窗内 / 下一秒不算证据」）
- [x] 9.2 `bash .pi/extensions/tests/run-smoke.sh` → 期望 exit 0，✅ 计数 ≥ 修前基线（实跑：✅ 1696 / ❌ 0，rc=0；修前基线 1654）
- [x] 9.3 `bash scripts/harness/archive-readiness.sh openspec/changes/fix-constraint-read-gate-deadlock` → 期望各判断符合预期（④ review.md 已建账）（实跑：十项全绿，rc=0）
- [x] 9.4 `bash scripts/harness/doc-impact.sh verify openspec/changes/fix-constraint-read-gate-deadlock` → 期望零失败（域声明 none 与实际编辑集一致）（实跑：verify: … — 通过（声明: none  文件:1 个 启发式:ownership））
- [x] 9.5 `bash scripts/harness/check-standards.sh --change fix-constraint-read-gate-deadlock` → 期望零失败（实跑：通过 378 / 失败 0 / 警告 0）
- [x] 9.6 `openspec validate --specs` → 期望全过（本仓门槛为非 strict；strict 在全仓基线就红，见 review.md R-3b）（实跑：Totals: 164 passed, 0 failed）
- [x] 9.7 真机死锁复现：造一个临时 change（stage.md 写 `verify`、声明一个域），先在实现期标记之前读该域文档 → 对账判未读 → 按新提示重读 → 对账转绿。验证：两次 `constraint-read-trace.sh` 的退出码分别为 1 与 0，且事实库里该（会话, change, 文档）有两行、新行 ts 在窗内。完成后清理临时 change（实跑：rc 1 → 0；事实库同（会话, change, 文档）两行，旧行 ts 未变、新行 ts 在窗内；临时 change 已清理）
