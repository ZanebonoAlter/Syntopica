## Context

归档门禁第七项（约束读取对账）由 `scripts/harness/constraint-read-trace.sh` 判定，证据来自事实库 `.pi/harness/events.db` 的 `constraint.read` 事件。写侧在 `.pi/extensions/lib/harness-log.ts:logConstraintRead`，规则是「同一会话 + 同一文档 + 同一 change 只记一条」，命中即 `return true`（既不新增也不刷新 ts）。

现场（见 `docs/research/harness-bug/explore-findings.md`）：`unify-outbound-egress-policy` 于 2026-12-04T01:21Z 归档被 block——该 change 的 `stage.md` 全程没写过 `implement`，只在归档前 40 秒翻成 `verify`，于是脚本算出的「实现期窗」是 `01:21:11Z ~ 01:21:32Z` 这 21 秒；三份 flow 文档的读取记录在 16:33Z（真实空闲约 8h48m，**不是**时钟跳变），全在窗外；agent 按提示重读被幂等吞掉，最终靠手工删库行才绕过。

## Goals / Non-Goals

- Goals：① 让「按提示重读」成为真能生效的补救动作；② 不再出现「窗口只剩归档前几十秒」这种无意义的实现期定义；③ 未读输出能看出「为什么未读」并给出可执行下一步。
- Non-Goals：不动「约束文档必须在实现期内被读过」这条口径本身；不动事实库既有事件；不修次生缺陷（见 D6）。

## Decisions

### D1. 补记判据用「实现期窗起点」，同会话同文档的旧行早于它就追加新行

- **结论**：`logConstraintRead` 命中已有（会话, change, 文档）行时，若该行 ts 早于该 change 的实现期窗起点，则追加一条新 `constraint.read` 事件；否则维持原「已记过→return true」。窗口起点按 D8/D3/D4 的同一套规则算（写侧 DB-only，不读文件系统）。
- **落点**：`.pi/extensions/lib/harness-log.ts:logConstraintRead`
- **取舍**：备选「每次重读都追加新行」——同一会话反复读同一文档会按回合膨胀，丢掉去重本意；故只在「旧行已作数（窗外）」时补记。

### D2. 补记用追加，不用 UPDATE 既有行

- **结论**：补记一律 INSERT 新行，既有行的 ts 与内容不动。
- **落点**：`openspec/changes/fix-constraint-read-gate-deadlock/specs/harness-fact-log/spec.md`（Scenario「窗外重读追加新行且不改既有行」）
- **取舍**：备选「UPDATE 既有行的 ts」——违反 `harness-fact-log` spec:32「除 TTL 清扫与保险丝外 MUST NOT 修改或删除既有事件」，且会破坏「id 与 ts 单调」这一事实库不变量；故只能追加。

### D3. 没有 `implement` 档标记时，实现期窗起点回退到 change 创建时刻

- **结论**：脚本算起点时，若该 change **没有** stage 值精确等于 `implement` 的 `stage.set`（只有 `verify`/`archive`，或没有任何 implementation 族记录），则**不**把窗口收窄到那些标记的 ts，起点保持生命周期起点（`created:` 日期零点与目录 mtime 取更早者）。
- **落点**：`scripts/harness/constraint-read-trace.sh`
- **取舍**：备选「保留 verify 标记作起点、只靠 D1 补记救」——补记要求 agent 在归档前几十秒重读，等于把门禁变成「最后一刻的仪式」；历史 3 个 change（`unify-lane-canvas-shell` / `standardize-ui-primitives-and-motion` / `add-spec-domain-index`）就是被这个口径救不回来的。代价是放宽了「实现期读」的口径强度——接受，因为实现期没有可靠标记时，创建时刻比归档时刻更接近本意。

### D4. 有 `implement` 档标记时，起点收窄到 implementation 族最早一条（不放宽既有口径）

- **结论**：只要本实例内存在 stage 值精确等于 `implement` 的 `stage.set`，起点就收窄到本实例内 implementation 族（implement/verify/archive）记录中**最早一条**的 ts。正常流水（implement 先、verify 后）下该值 = implement 标记的 ts，与现状一致。
- **落点**：`scripts/harness/constraint-read-trace.sh`
- **取舍**：备选「一律用生命周期起点」——会让「实现期读」这条约束彻底失效，等于删门禁；故保留收窄。取族内最早而非 implement 行自身：乱序流水（verify 标记早于 implement 标记）下族内最早更接近「实现期真正开始」的时刻。

### D8. 同名 change 复用按「实例边界」隔离（DB-only）

- **结论**：窗口计算与补记判据都先定**实例边界** = 该 change 名最近一次 `change.archive` 事件的 ts（无归档记录则无边界）；边界之前的阶段标记与读账行属于旧实例，不参与本实例的窗口起点与证据判定。写侧与读侧都按同一规则。
- **落点**：`openspec/specs/constraint-injection/spec.md`（本 change delta 的 ADDED Requirement「实现期窗起点的回退规则」，Scenario「同名 change 复用时旧实例记录不参与」）
- **取舍**：备选「用 `created:` 日期零点做边界」——同日复用无法区分（本仓已有 5 个 change 名被复用，其中 `add-ui-contract-ladder` 归档过 3 次）；`change.archive` 事件是事实库里已有的归档事实（114 条），DB-only、精确到秒。备选「用目录 birth time」——需 `stat -c %W`，跨平台不稳且目录被重建即失效。

### D9. 阶段枚举精确匹配，非法值不计入

- **结论**：窗口计算只用 stage 值**精确等于** `implement`/`verify`/`archive` 的记录（写侧不再用 trim 过的派生值，读侧 SQL 已是精确匹配）；` verify ` 这类带空白或非法值一律不计入。
- **落点**：`openspec/specs/constraint-injection/spec.md`（本 change delta 的 ADDED Requirement「实现期窗起点的回退规则」，Scenario「非法阶段值不计入」）
- **取舍**：无备选：两侧必须逐字等价，否则会出现「写侧认为收窄、读侧认为没收窄」的错位。

### D10. 终点按秒比较，同秒内记的行算窗内；未来行不补记

- **结论**：实现期窗终点 = 当前时刻，按**秒**粒度比较（`substr(ts,1,19) <= 当前秒`），同一秒内记的读账算窗内（消掉毫秒截断造成的假红）；晚于当前秒的行（时钟偏移）不算证据，诊断里明示「不补记、请检查系统时间」。
- **落点**：`scripts/harness/constraint-read-trace.sh`
- **取舍**：备选「终点取毫秒精度」（GNU date 支持 `%3N`，BSD/macOS 不支持，脚本要维护两套 SQL）；备选「终点进位一秒」（会接受近一秒的未来读账，且没写进契约）。秒粒度两套系统都能跑，代价是最多接受同秒内的未来读账（<1s）。

### D11. 起点查询失败按 fail-CLOSED 处理（起点不明不取证）

- **结论**：⑤a 起点查询（实例边界 + 收窄起点）失败时，脚本 SHALL 退出码 1 并输出「无法确定实现期窗起点，不取证」，MUST NOT 静默退回生命周期起点。
- **落点**：`scripts/harness/constraint-read-trace.sh`
- **取舍**：备选「失败时退化到生命周期起点」（静默 fail-open）——起点不明时取一个宽松窗，等于把门禁悄悄降级；与本脚本既有的 ⑤b「事实库查询失败即 exit 1」及 harness 约定（脚本解析失败 = fail-CLOSED）一致。

### D5. 未读诊断放在脚本侧输出，不在 spec-gate 侧改文案

- **结论**：脚本在未读输出里补：本次实现期窗（起点 ~ 终点）、每个未读域在窗外已有的记账行（路径 + ts）、以及与记账语义一致的补救指引。
- **落点**：`scripts/harness/constraint-read-trace.sh`
- **取舍**：备选「在 `.pi/extensions/spec-gate.ts` 侧改 reason 文案」——门禁 reason 只是透传脚本 stdout，spec-gate 侧拿不到「哪个域有窗外旧行」这个事实，改不了诊断内容。

### D6. 次生缺陷不在本 change 修

- **结论**：`spec-gate` 的 warnStates LRU 自淘汰、`quality-gate` 锁 TTL 用墙钟、`active-change` 按 mtime 绑定、事实库 TTL 用墙钟——本 change 不动。
- **落点**：无代码落点：本 change 的 `intent.md`「不做 N3」，因为这些缺陷不导致归档门禁不可达（只造成重复告警或反馈通道变窄），另开 change 的成本更低。
- **取舍**：无备选：与用户拍板的范围一致（U2）。

### D7. 存量 change 预先补读

- **结论**：给活跃 change `embedded-postgres-runtime` 补读声明域 `scheduler` 的 flow 文档（用独立会话，避免本会话绑定被切走），并把「实现期读 scheduler.md」写进它的待办。
- **落点**：tasks.md 的 5.1
- **取舍**：无备选：用户已在选项里拍板（U3）。

## 核心逻辑（伪代码）

```text
# 两侧共用的规则（写侧 TS / 读侧 bash 必须逐字等价）

function instanceBoundary(change) -> iso | null:
    return MAX(ts) of events where kind='change.archive' and change=change    # 同名复用隔离；无则 null

function inInstance(rows, boundary) -> rows:
    return rows where boundary == null or row.ts > boundary

function stageExact(row) -> string:      # 精确匹配，不 trim
    try: return JSON.parse(row.payload).stage  # 非字符串 → ''（非法值不计入）
    catch: return ''

function windowStart(change, rows, life) -> iso:
    b = instanceBoundary(change)
    s = inInstance(stage.set rows for change, b)
    if any(stageExact(r) == 'implement' for r in s):
        fam = [r for r in s if stageExact(r) in ('implement','verify','archive')]
        return MIN(ts of fam)                     # 收窄（D4）
    return life                                   # 回退（D3）：created 零点 / 目录 mtime 取更早者

# 写侧：.pi/extensions/lib/harness-log.ts（DB-only，不读文件系统）
function implWindowStartForWrite(change) -> iso | null:
    b = instanceBoundary(change)
    s = inInstance(stage.set rows for change, b)
    if not any(stageExact(r) == 'implement' for r in s): return null    # 无 implement 档 → 不补记
    fam = [r for r in s if stageExact(r) in ('implement','verify','archive')]
    return MIN(ts of fam)

function logConstraintRead(cwd, sessionId, docPath, boundChange) -> bool:
    p = trim(docPath)
    if p == "": return false
    win = boundChange ? implWindowStartForWrite(boundChange) : null
    for row in queryConstraintReads(sessionId, cwd):
        if row.change != boundChange: continue
        if row.path != p: continue
        if win == null or row.ts >= win: return true          # 已在窗内或无窗口 → 维持幂等
    return logEvent(kind='constraint.read', sessionId, change, payload={path:p})   # 首次或窗外补记

# 读侧：scripts/harness/constraint-read-trace.sh
END_SEC  = date -u +%Y-%m-%dT%H:%M:%S            # 终点按秒比较（D10）
life     = min(created_midnight(change), changeDirMtime(change))
START    = windowStart(change, stage.set rows, life)
evidence = { path | rows where kind='constraint.read' and change=change
                    and (boundary == null or ts > boundary)      # 旧实例读账不参与（D8）
                    and ts >= START and substr(ts,1,19) <= END_SEC }
stale    = { (path, ts, dir) | rows where kind='constraint.read' and change=change
                    and not (上式) }         # dir ∈ before(早于起点) / after(晚于终点) / old(属旧实例)
```

失败与边界分支：① 无归档记录 → 无实例边界，旧实例行不存在，不影响；② 阶段值非法（带空白/非枚举）→ 两侧都不计入（D9）；③ 读侧无该 change 的阶段行 → 起点 = 生命周期起点，写侧无行可补记（无死锁：读侧此时几乎接受一切）；④ 事实库无 `constraint.read` 行 → 未读域全部列出；⑤ 脚本解析失败 → 沿既有 fail-CLOSED 语义（`spec-gate` 侧处置），本 change 不改。

## Risks / Trade-offs

- [放宽口径后，规划期读过的文档也算「读过」] → 只在**没有 implement 档标记**时放宽（D3）；有 implement 标记的 change 口径不变（D4），并由 D1 的补记保证补救动作可用。
- [补记让事实库行数增加] → 仅在旧行窗外时追加，同一会话同一文档最多多 1 行；`constraint.read` 30 天 TTL 自然清理。
- [窗口起点仍用墙钟 ts（`date -u` 与 stage.set ts）] → 墙钟跳变仍是残余风险（本次未复现），彻底免疫需改行序判定，单开 change 处理。
- [脚本与写侧两处各算一次「实现期窗起点」] → 两处必须同口径；用同一套「实例边界 + 精确阶段枚举 + implement 档收窄」规则实现，并在烟测里用同一 fixture 逐条对账（含跨日复用、同日复用、乱序、非法阶段值）。
- [写侧不读文件系统（DB-only）] → 写侧拿不到生命周期起点（created/mtime），故写侧只在**存在 implement 档**时补记（那正是窗口收窄、起点 DB 可得的分支）；无 implement 档时读侧窗口 = 生命周期起点（极宽），几乎接受一切读账，不会死锁。

## Migration Plan

无数据迁移。回滚 = 还原 `harness-log.ts` 与 `constraint-read-trace.sh` 两处改动（事实库既有事件一行不动，补记产生的新行随 TTL 过期）。

## Open Questions

无——D1~D7 的取舍均已定，用户已拍板范围（A+B+D + 存量补读）。
