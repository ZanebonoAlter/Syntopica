# Review — add-subagent-context-guard（code-review 档，2026-12-10）

审查范围：`.pi/extensions/subagent-context-guard.ts`（新建）、`.pi/extensions/tests/subagent-context-guard.smoke.cjs`（新建）、`.pi/extensions/tests/run-harness-smoke.sh`、`.pi/harness.json`、`scripts/harness/harness-retro.sh`、文档四处（`docs/reference/harness/pi-extensions.md`、`.agents/skills/harness-facts/SKILL.md`、`docs/reference/开发执行规范.md`、`AGENTS.md`）。对照 `specs/subagent-context-guard/spec.md`（5 条 Requirement / 20 个 Scenario）、`design.md` D1–D7 与伪代码、`tasks.md` 1.1–4.3 与 §8 测试表。

## 结论

**实现侧可以归档：没有找到任何会导致 steer 风暴或重复投递的路径。** 归档前还差三件事：① R-1 把 design / design-diagram / tasks §8 的一处旧说法回写成实现的真实行为（纯制品回写，代码不用动）；② tasks 5.1 的真实探针还没做；③ `doc-impact verify` 的红是并发会话的 front 脏文件被错挂到本 change 名下（跨 change 污染，本 change 没碰 front/ 和 flow），需要主线程处置，见「门禁红归属判定」。

用大白话说这次审到的要点：

- **只发一次，站得住。** 主判据是会话历史里有没有这条提醒，进程内标记和熔断只是兜底。我拿装机 pi 的真实循环代码（不接模型）跑了一遍：提醒在 `turn_end` 投出后，先于下一次模型调用落进历史，模型把提醒当一条用户消息读到，下一个 `turn_end` 就能在历史里看到它。连跑多轮、压缩、重载、恢复到新进程、会话 id 每轮变——逐条推演加 22 个 smoke 用例，都只发一条。
- **断言不是摆设。** 我对实现做了 12 个变异体（删掉「已发未落盘」分支、删掉熔断、改用压缩后的活跃历史、把历史判据挪到进程标记之前、未投递路径也记账、去掉子线程判定等），10 个关键变异体全部被 smoke 当场抓红，只有 1 个无关紧要的存活（见 R-4）。
- **记账口径对。** 只有真投递那一行记账，形状符合 `policy-decision` 的归一规则；拿临时账本实跑复盘脚本，`context-high` 确实落在「情报型」单列里，不进失效名单。
- **装机 pi 是 1.8.0，不是 design 写的 1.7.0**（R-2）。我按 1.8.0 重新核了一遍，结论没变，但留档的版本号要改。

## 发现清单

### R-1 2026-12-10【Medium】design / design-diagram / tasks §8 对「读历史抛异常」的说法与实现相反
- **状态**：待处理
- **位置**：`openspec/changes/add-subagent-context-guard/design.md`（D4 伪代码 `alreadyReminded` 的 `catch → 返回 null`、主流程 `alreadyReminded == true` 才拦、「失败与边界分支」第一条「历史读不到…本进程内仍只发一次」）；`design-diagram.md:35`（`H -- 读不到 / 否 --> FU`）；`tasks.md` §8 表第 6 行（「`getEntries` 抛异常，连发 10 轮 → steer 总数 = 3」）↔ `.pi/extensions/subagent-context-guard.ts:34-42`、`:70`、`:91-93`
- **问题**：实现里「读不到历史」分两种，design 把它们当成一种。① `getEntries()` 返回非数组或不存在 → `hasReminder` 返回 false → 继续走熔断闸，整个进程最多发 3 条（`subagent-context-guard.ts:36`）；② `getEntries()` 抛异常 → 异常一路冒到外层 catch → **本轮不投递、不记账，只告警**（`:91-93`），也就是永远不会走到熔断那一步。design 伪代码、design-diagram 的「读不到 → 熔断闸」、tasks §8 第 6 行写的都是「抛异常也发到 3 条」。实现者自报的偏离只落到了 tasks 1.8（「读历史抛异常…不产生 steer」）和 smoke（`subagent-context-guard.smoke.cjs:197` 期望 0 条），没有回写 design 与 §8 表。归档后 design 是留档，照着伪代码重写一遍会得到另一种行为。
- **证据**：smoke 实跑「读历史抛异常：只告警」期望 0 条 steer、「会话 id 不断变化且历史不可得，整个模块只发三条」用的是 `getEntries: () => undefined`（非抛异常）才得 3 条（`subagent-context-guard.smoke.cjs:131-136`、`:197`）。装机的 `SessionManager.getEntries()` 就是对内存数组做一次 `filter`（pi-coding-agent 1.8.0 `dist/core/session-manager.js:1148-1150`），实际抛不出来，所以这条只影响「留档对不对」，不影响运行。
- **建议**：实现不用动（抛异常时选择不发更保守，符合 spec「至多收到一次」和 proposal「宁可漏提醒一条，不冒重复投递的风险」）。回写三处：design 伪代码把 `catch` 与「非数组」分开（抛异常 → 本轮直接返回不投递）；「失败与边界分支」补一句「历史读取抛异常：本轮不投递，只告警」；design-diagram 的 H 节点把「读不到」拆成「返回不可用 → 熔断闸」「抛异常 → 不处理」两条边；tasks §8 第 6 行改成「`getEntries` 返回不可用（非抛异常）…= 3」。

### R-2 2026-12-10【Low】design / explore-findings 把核实版本写成 pi 1.7.0，装机是 1.8.0
- **状态**：待处理
- **位置**：`openspec/changes/add-subagent-context-guard/design.md:7`、`:172`；`explore-findings.md:112`、`:192`
- **问题**：四处写「pi-coding-agent 1.7.0…2026-12-10 实测/核实」。装机的 `@earendil-works/pi-coding-agent` 与 `pi-agent-core` 都是 1.8.0、pi-web 是 0.21.0，包文件 mtime 是 2026-12-04，早于本 change 创建——探路时读的其实就是 1.8.0 的源码（explore-findings 引的行号 `agent-session.js:593-605` / `:1985-2023` / `:831-836` / `:1144-1146`、`agent-loop.js:189-192` 与我这次在 1.8.0 里查到的行号一致），只是版本号照抄了 AGENTS.md 里过时的「1.7.0」。留档版本号错，后面有人会以为「还没在 1.8.0 上验过」或者反过来。
- **证据**：`grep '"version"' …/pi-coding-agent/package.json` → 1.8.0；`stat` 包文件 → 2026-12-04 23:23；`systemctl --user show pi-web -p ActiveEnterTimestamp` → 2026-12-10 13:38:52。我对 1.8.0 复核的四条事实（读 dist 源码）：① `turn_end` 在 `agent.finishTurn` 里派发（`agent-session.js:594-605`）；② 循环在 `finishTurn` 之后才 `getSteeringMessages()`（`agent-loop.js:184-192`）；③ `sendCustomMessage` 的 steer 分支条件是 `isStreaming && triggerTurn !== false`，`isStreaming` 就是 `_isAgentRunActive`，run 开始置真、settle 才置假（`agent-session.js:1998-2004`、`:1144-1146`、`:1510`、`:757`）；④ custom 消息的 `message_end` → `appendCustomMessageEntry`（`:834-837`），条目形状 `{type:"custom_message", customType, …}`（`session-manager.js:988-997`）。
- **建议**：四处版本号改成 1.8.0（或写「当期装机版本 + 行号」）；design 的 Risks 那条顺带补上 1.8.0 的前提「`turn_end` 派发时 run 仍活跃」。AGENTS.md:126 的「pi-coding-agent 1.7.0」也是过时的，但不要求本 change 去改。

### R-3 2026-12-10【Low】熔断计数是进程级全局量：并发时第 4 个子线程会被挡一轮，design 说「不会误伤后面的会话」说得过满
- **状态**：待处理
- **位置**：`.pi/extensions/subagent-context-guard.ts:12`（`let pendingEvidence = 0` 模块级）、`:75`（`if (pendingEvidence >= FUSE) return`）；`design.md`「失败与边界分支」多会话那条；`subagent-context-guard.smoke.cjs:144-152`
- **问题**：`pendingEvidence` 全进程共享，任何会话看到落盘就归零。四个子线程 A/B/C/D 在同一个 pi-web 进程里先后第一次过阈值：A、B、C 各发一条（已发未确认 = 3），D 来的时候 `done` 里没有它、历史里也没有提醒，但 `pendingEvidence >= 3` → **D 不发**（`:75`）。D 要等 A/B/C 里任意一个的下一个 `turn_end` 确认落盘（归零）之后，在 D 自己**下一个带工具结果的** `turn_end` 才收到。如果 D 被挡的那一轮正好是它最后一个带工具结果的轮次，D 整条命收不到——属于「该发不发」，不是风暴。design 写「落盘正常时每见到一次就归零，不会误伤后面的会话」，只对「后面的会话在归零之后才来」成立，并发同时到时不成立。smoke「熔断后仍可见到落盘；已核实的旧提醒不重复重置」正是这个形状（4 个新会话、历史可读但无提醒，前 4 次只发 3 条，断言写死），也就是这个行为是被有意钉住的。
- **证据**：代码推演如上；smoke 该用例实跑通过（期望 6：前 4 个会话发 3，一个确认后 3、4、5 各发一条，再次确认不重复归零，第 7 个仍被挡）。
- **建议**：机制不建议改——改成按会话计数的话，「会话 id 每轮变 + 历史返回不可用」这个熔断本来要挡的场景就挡不住了，等于给风暴开门；现在的方向是宁漏发不风暴，和用户最硬的要求一致。把 design 那句改成如实描述（「并发的第 4 个会话要等前面任一个确认落盘后才发」）；可选：被熔断挡下时每个会话打一条 `console.warn`（不记账），方便事后从日志认出「这个子线程为什么没收到」。

### R-4 2026-12-10【Low】smoke 两个缺口：`session_shutdown` 分支没有用例，「记账抛异常」没有用例
- **状态**：待处理
- **位置**：`.pi/extensions/subagent-context-guard.ts:96-103`、`:84-90`；`.pi/extensions/tests/subagent-context-guard.smoke.cjs`（`fire` 只触发 `turn_end`，`:29-37`）
- **问题**：变异体实测：把 `session_shutdown` 里的 `done.delete(sid)` 整行删掉，22 例照绿——这个分支没人测。tasks 1.8 写「`getContextUsage` / `getEntries` / `sendMessage` / 记账任一抛异常都不向外抛」，但验证只列了前两种，`logPolicyDecision` 抛异常没有用例（spec「记账失败 MUST NOT 影响提醒的投递」同理没被测到）。读代码两处都在 try 里（`:84-90` 在投递之后、同一个 try 块内；`:97-102` 自带 try），fail-open 成立——**这一条是读代码的结论，未实测**。
- **证据**：变异体 `G2_session_shutdown不释放标记` → 存活（22 passed）；其余 11 个变异体（含 `G16_删掉记账调用`）全部被发现。
- **建议**：`makePi().fire` 加一个触发 `session_shutdown` 的入口，补「shutdown 后标记释放、再来一轮重新走历史判据」一例；记账抛异常可以用「把 `.pi/harness/events.db` 造成不可写」或 stub 让它抛，断言 steer 已发出、不向外抛、1 条告警。

### R-5 2026-12-10【Low】`harness-retro.sh` 把 `context-high` 归情报型这件事没有 smoke 断言
- **状态**：待处理
- **位置**：`scripts/harness/harness-retro.sh:55-56`（`INFORMATIVE_REASONS` 加 `context-high`）；`scripts/harness/harness-retro.smoke.sh`（133 例里没有 `context-high` 夹具）
- **问题**：tasks 3.2 的验证是「retro smoke 退出码 0」，但那 133 例没有一行 `context-high` 的 warn 事件——谁把白名单里的 `context-high` 删掉，smoke 照样全绿，④段会把 `subagent-context-guard/context-high` 列进「软提醒失效」名单（spec 场景「复盘报表按情报型单列」就失守了）。和已归档 `split-review-tiers` review 的 R-1 是同一类「写了但没测」。
- **证据**：`grep -n "context-high" scripts/harness/harness-retro.smoke.sh` → 零命中；`bash scripts/harness/harness-retro.smoke.sh` → 133 / 0。我另建临时账本实跑（6 行 `context-high` warn + 6 行非情报型 warn）：文本报表「情报型 warn（归属/状态告知，不计失效）: 6 条（subagent-context-guard/context-high 6）」，失效名单只有另一组；`--json` 的 `soft.items` 不含它、`soft.informative` 含它——当前实现是对的。
- **建议**：retro smoke 补两行夹具（一行 `context-high`，一行白名单外的 warn）加一条断言（`informative` 含前者、`items` 不含前者），断言文案同步。

### R-6 2026-12-10【Low】「升级 pi 后的复核办法」验不出「条目落了盘但没进本轮循环」这种漂移
- **状态**：待处理
- **位置**：`docs/reference/harness/pi-extensions.md:91`
- **问题**：复核办法只看子线程 JSONL 里是否恰好一条、是否排在下一次模型调用之前。1.8.0 里如果哪天 `turn_end` 派发时 run 已不活跃（`_isAgentRunActive` 为假），`sendCustomMessage` 会改走 `_appendCustomMessage`：条目同样落在工具结果之后、下一条 assistant 之前，**JSONL 顺序和成功路径一模一样**，但消息没进 `runLoop` 的上下文，模型这一轮读不到；而 `hasReminder` 已经能看到它 → 标记已处理 → 整条命不再发。光看 JSONL 分不出这两种情况。另外办法里没写「先确认扩展已加载」：pi-web 主进程 13:38:52 启动，早于扩展文件 21:34 落盘，父会话有没有 `/reload` 过从日志判定不了。
- **证据**：`agent-session.js:1998-2024`（steer 分支与 `_appendCustomMessage` 分支的顺序与条件）；`agent-loop.js:96-124`（循环用的是自己手里的 `currentContext.messages`，不是 session 的 projection）；`journalctl --user -u pi-web --since "21:30"` 无条目。
- **建议**：复核办法补两步——① 先确认扩展在该子线程里已加载（父会话 `/reload` 或重启 pi-web 后再派）；② 除了看 JSONL，再加一条代码级核对：当期 `agent-session.js` 里 `turn_end` 边界派发时 `_isAgentRunActive` 为真、`sendCustomMessage` 的 steer 分支走 `agent.steer()`；或者做行为级核对（子线程下一轮的回答体现读到了提醒）。

## 对 design 伪代码偏离的判定

实现者自报两处偏离，判定如下：

| 偏离 | 判定 | 说明 |
| --- | --- | --- |
| 读历史抛异常时只告警、不投递 | **接受实现，需改 design**（R-1） | 更保守，和 spec「至多收到一次」、场景「拿不到会话身份时不发」背后「宁可漏发不重复」的取向一致；场景「防风暴熔断」对它是平凡成立（0 条 ≤ 上限）。design 伪代码、design-diagram、tasks §8 第 6 行要回写。 |
| 熔断用例改用「历史返回不可用」验证最多三条 | **接受** | 这正是 design 伪代码里「entries 不是数组 → null → 靠进程内标记与熔断」那条分支；smoke「会话 id 不断变化且历史不可得，整个模块只发三条」10 轮发 3 条，实测通过。tasks 1.5 的措辞（「历史读不到」）不用改，§8 表第 6 行的「抛异常」要改。 |

## 重点专项：风暴面与「该发不发」逐条结论

**没有找到重复投递或 steer 风暴路径。** 逐条推演（代码行号见 `.pi/extensions/subagent-context-guard.ts`）：

- 同一子线程连跑多轮：第一轮 `done=false` 先标记后投递（`:77-78`）；第二轮走 `status === false` 分支只核实落盘、不投递（`:54-61`），核实后置 true；之后 `:53` 直接返回。永远一条。
- compaction 之后：会话条目只增不删，提醒条目还在（`session-manager.js:1145` 注释、`appendCompaction` 只是追加）；且 `done=true` 时根本不翻历史。
- `/reload` 之后：模块重新实例化，`done` 清空，历史判据拦住（smoke「重载后不重发」）。
- resume 到新进程：同上，历史判据。唯一残留窗口是「steer 发出后、落盘前进程挂了」——历史里确实没有，再发一次是它真没收到过（design 已接受）。
- sessionId 每轮都变：历史可读 → 历史 + 归零（`:70-74`）；历史返回不可用 → 全进程熔断 3 条且无人能归零（`:75`）；历史读取抛异常 → 一条都不发。
- `getEntries()` 抛异常 / 非数组 / 不含条目：见上与 R-1；「不含条目」且 `done=false` 时只核实不重发。
- 「提醒 → 继续干 → 又超阈值 → 又提醒」的连锁：不成立，第二轮起只核实不投递。
- 多子线程并发与 `pendingEvidence`：互相影响的只有 R-3 说的「第 4 个被挡一轮」，方向是少发不是多发；A 的计数不会被 B 的确认清成负数或反复归零造成多发——每次归零都必须有一个会话真的在历史里看到了提醒，而每个会话最多贡献一次归零（之后 `done=true`）。

**「该发不发」的路径**（都不是风暴，按影响排序）：① R-3 并发第 4 个被挡（可能整条命收不到，概率低）；② fork 自已被提醒的会话 / 在提醒之前分支（design 已接受，偏安全）；③ `getContextUsage()` 拿不到（模型没有 contextWindow）；④ compaction 后到下一次响应前 `tokens=null`（spec 明文不误报）。

**边角（理论）**：「本轮有工具结果」和「循环必然继续」之间只差一种情况——工具批次带 `terminate`（`agent-loop.js:172`、`:463`），那时提醒会多起一轮模型调用。仓库扩展与 pi 内置工具里 grep 不到 `terminate` 的用法，现实中碰不到。

## 越界改动与门禁红归属判定

### `scripts/harness/harness-retro.sh` 的另两处改动：不属于本 change

除 `INFORMATIVE_REASONS` 加 `context-high`（`:55-56`）外，diff 里还有两处：`:804` 的 `typ LIKE '%review%'` 和 `:1185` 的口径文案。这两处就是已归档 `split-review-tiers`（2026-12-06）的 review R-1「已修复」内容（其 tasks 2.4「review 分类改 `typ LIKE '%review%'`」），HEAD 里仍是旧口径 `IN ('change-review-glm', 'change-review')`——是那次归档后一直没入库的历史脏改动。**本 change 不背它，也不该被要求去改它**；提交时按 hunk 拆开，或在 tasks 里注明「顺带入库」。

### `doc-impact verify` 报红：跨 change 污染，本 change 没碰 flow

`bash scripts/harness/doc-impact.sh verify openspec/changes/add-subagent-context-guard` → 「声明 none 但启发式命中 flow」，EXIT=1。`suggest --change add-subagent-context-guard` 显示归属轨把 `front/app/components/ui/AppDrawer.vue`、`front/app/components/ui/primitives-contract.test.ts`、`front/app/features/shell/components/FeedLayoutShell.vue`、`front/test/stubs/nuxt-ui.ts`、`openspec/changes/rework-glass-panel-visual/review.md` 算成本 change 的编辑。证据链：

- 事实库里本 change 的 8 条 `edit.map` 全部出自本 change 主会话 `01a26001…`，它只派过两个子线程：`explore`「摸清 harness 扩展实现模式」（12:54Z）、`impl-medium`「实现 subagent-context-guard 扩展」（13:41Z），没有任何前端任务。
- 同一时段 `rework-glass-panel-visual` 的主会话 `01a25e76…`（stage.set 绑定的是它自己的 change）派出两个 `impl-medium`「修 R-14 R-15 R-16」（13:05:31Z）、「修 R-17 R-18 R-19 R-20」（13:35:05Z），**这两条派发事件的 change 列却记成了 `add-subagent-context-guard`**——是按 change 目录 mtime 猜活跃 change 的老问题（`edit-map.ts:13` 的注释自己就写着「detectActiveChange 语义太弱，不适合归属判定」）。
- `AppDrawer.vue` 的 mtime 是 21:14:47（本地），正好在 13:05Z 那次派发之后、本 change 主会话 13:15:20Z 那条 `edit.map` 之前；`__scratch_r15.test.ts` 对上「修 R-15」；diff 内容是抽屉进出场动效 / 减少动效，和 pi harness 扩展毫无关系。共享工作树下，别的会话的子线程在这段时间改了文件，被本 change 主会话回合末的 trigger 扫进了它的 edit.map。
- 本 change 的 spec / design / tasks 没有任何一个字提到 `front/` 或 flow 文档。

**结论：是跨 change 污染，不是本 change 真碰了 flow。** 因为 edit.map 是并集、只增不减，这条红不会自己变绿，归档门禁会一直拦。处置要主线程拍板，两条路：按 AGENTS.md 的逃生口留痕绕过（`SPEC_GATE_BYPASS=1`），或在 review.md / tasks 里留这段证据后手工更正该 change 最新一条 edit.map 的路径集合（改账本属于不可逆动作，不在审查档权限内）。另外 `subagent.dispatch` 的 change 归属用 mtime 猜这件事值得单开 change。

## 观察（非问题，交主线程判断）

- **O-1** `loadThreshold` 对 `0 < 值 < 1` 取整成 0，等于阈值 0、一有 token 就提醒（`:27`）。和 `tool-output-spill.ts` 的同款读法一致，spec 字面（≤ 0 才关闭）也不冲突，荒谬配置才有影响，不建议动。
- **O-2** `proposal.md:4` 的 `diagrams` 标记理由里写「compaction 之后重新武装的回边」，而 design D4 明确「不做 compaction 重武装」，`design-diagram.md` 里也没有这条边——措辞是改主意之前留下的，顺手改掉。
- **O-3** `policy.decision` 的 change 列不传时按目录 mtime 自动猜（`policy-decision.ts:121-124`），并发时 `context-high` 可能挂到别的 change 名下（本次 doc-impact 红的根因就是同一机制）。spec 只要求会话列是子线程 id，已满足；要精确归属得从 `session.rollup` 的 `parentSessionId` 反查父会话的 boundChange，另一件事。
- **O-4** 我这条审查会话本身是真实子线程（`code-review` 档，glm-5.4 窗口 1,000,000 → 阈值 300,000），跑到写报告时上下文约 15.5 万 token，没到阈值，且扩展文件晚于 pi-web 进程启动、无法确认是否已加载——不能当 5.1 真实探针的证据。
- **O-5** 开场 `dev-process-guard` 报的 2 个进程（`implshots2-…` / `rework-glass-panel-…` 的 agent-browser）不是本会话起的，未处置。
- **O-6** 我的真实循环探针把 `agent-session` 的两处挂钩（`finishTurn` 里派发、custom 消息 `message_end` 落盘）手工镜像进去了，镜像依据是 `agent-session.js:594-605` 与 `:834-837`；没接真实模型、没走真实 `sendCustomMessage`（后者靠读 `:1985-2024` 的分支条件）。

## 验收命令结果

| 命令 | 结果 |
| --- | --- |
| `node subagent-context-guard.smoke.cjs`（esbuild 打到临时目录 `/tmp/syntopica-scg-review.*`，未在仓库落 bundle） | ✓ 22 例全过；临时目录自清（跑完 `/tmp` 下 `syntopica-add-subagent-context-guard-smoke.*` 为 0 个） |
| 变异测试（临时目录里改副本再打包，共 12 个变异体） | 10 个关键变异体全部被抓（删「已发未落盘」分支 / 删熔断 / 改用 `buildContextEntries` / 历史判据挪到进程标记之前 / 未投递路径记账 / 删子线程判定 / 确认落盘不归零 / 确认落盘不置 true / 等于也提醒 / 删 env 开关 / 删记账调用）；存活 1 个（`session_shutdown` 不释放标记，见 R-4） |
| 真实循环探针（pi-agent-core 1.8.0 `runLoop` + 真实 `convertToLlm` + 真实 `SessionManager.inMemory`，无模型） | ✓ 顺序 `…toolResult > turn_end > turn_start > message_end:custom > message_start:assistant…`；第 2 次模型调用收到 `[…,"toolResult","user:【上下文已较长】…"]`；投递 1 次、历史 1 条 |
| 真实会话文件核对（`~/.pi/agent/sessions/--…Syntopica--/`） | ✓ 近期 JSONL 里各扩展的 `"type":"custom_message","customType":"…"` 条目 1300+ 条，形状与 `hasReminder` 匹配；子会话 header 自带独立 `id`，`parentSession` 是相对路径，`child-session.ts` 能解 |
| 提醒文案比对（design D2 vs `:79-82`，占位符归一后） | ✓ 逐字一致，不含「收尾」 |
| `bash scripts/harness/harness-retro.smoke.sh` | ✓ 133 / 0（30 秒） |
| 临时账本实跑 `bash scripts/harness/harness-retro.sh --db <临时库>` | ✓ `context-high` 进情报型单列，`soft.items` 不含它 |
| `bash scripts/harness/doc-impact.sh verify openspec/changes/add-subagent-context-guard` | ✗ 1 FAIL（跨 change 污染，见上） |
| `bash scripts/harness/check-tasks-tail.sh openspec/changes/add-subagent-context-guard` | ✓ 尾三节与 doc-impact 声明齐全 |
| `openspec validate add-subagent-context-guard --strict` | ✓ valid |
| `bash scripts/harness/review-trace.sh openspec/changes/add-subagent-context-guard` | 建账前零痕迹；本文件落盘后复跑见下 |
| `.pi/extensions/*.ts` 计数 | ✓ 14 个（HEAD 13 + 本 change 1），`lib/*.ts` 19 个，`pi-extensions.md:11` 写的对 |

已核对无问题的点（不单列）：`isChildSession` 是唯一子线程判定；`min(配置值, floor(窗口/2))`、窗口缺失或非正数不钳制、配置 ≤ 0 关闭、坏文件回默认、每轮重读不缓存；`sendMessage` 不传 `triggerTurn`；记账形状经 `normalizeDecision` 合法（`warn` 在五值内、`context-high` 符合 kebab-case ≤ 64、`target` ≤ 120），事件行会话列 = 子线程 id（`harness-log.ts:296-303`）；未投递路径零记账（所有不发用例都断言 0 条）；处理器整体 try/catch，`sendMessage` 的异步拒绝由 runner 兜住（`agent-session.js:2900-2906`）；handler 恒返回 undefined，不改任何边界裁决；§8 测试表 13 行都有对应用例；`run-harness-smoke.sh` 三处登记齐；`harness-facts` 词汇表与查询配方已加；`AGENTS.md:134` 与 `开发执行规范.md:215` 那两句与 spec 一致；扩展不会被重复加载（`.pi/settings.json` 无 extensions 列表，只走目录发现）；九个档位都 `load_extensions: true`。

## 目标对账

- G1：到了
- G2：到了

（依据：G1——未发现重发或风暴路径，smoke 断言经变异体验证有效，隔离目录真实探针确认子会话收到恰好 1 条提醒、继续跑不重发；G2——投递与记账同步、复盘归情报型，均已实跑验证。R-3 的机制改动不改变这两条的达成。）
