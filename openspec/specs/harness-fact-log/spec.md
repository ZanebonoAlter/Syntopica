<!-- domain: harness -->

# harness-fact-log Specification

## Purpose
harness 层事实账本：以 `.pi/harness/events.db`（单表 append-only SQLite）记录约束注入、pin 写读、门禁检查、子线程派发等 harness 层事实，供跨会话审计与规则调优（模型零参与）。
（源设计：harness-facts-tier-a；八类事件词汇、安全开库、TTL 分级与失败白名单见 Requirements。）

## Requirements

### Requirement: 事实库存储与安全开库

系统 SHALL 在 `.pi/harness/events.db` 维护单表 append-only 事件账本（`events(id, ts, session_id, kind, change, payload)`），由 `lib/harness-log.ts` 作为唯一写入方。开库时 MUST 在任何写操作（含 `PRAGMA journal_mode`）之前校验 `application_id` 与 `user_version`：全新库（app_id=0 且无用户表）MUST 初始化魔数 `0x53594E54`、`user_version=1` 并建表；识别到他人库（app_id=0 但有用户表，或 app_id 非本应用）或未来版本（version 大于当前支持）MUST 拒绝打开并走 fail-loud 路径（返回失败、不静默降级、不重建）。写入 MUST 使用 WAL + synchronous=NORMAL + busy_timeout=5000。

#### Scenario: 首次开库初始化

- **WHEN** `.pi/harness/events.db` 不存在且 `logEvent` 被调用
- **THEN** 系统创建数据库，设置 application_id=0x53594E54、user_version=1，建立 events 表与三组索引，事件成功写入且可按 session_id 查回

#### Scenario: 拒绝他人未登记的库

- **WHEN** 路径指向一个已存在、application_id=0 且含用户表的 SQLite 文件
- **THEN** 系统不执行任何写 PRAGMA、不建表，开库失败（logEvent 返回 false），调用方收到一次性 fail-loud 通知

#### Scenario: 拒绝未来版本的库

- **WHEN** 库的 application_id 为本应用魔数但 user_version 大于当前支持的 schema 版本
- **THEN** 系统拒绝打开（返回失败），不降级写入

### Requirement: 事件类型词汇与保留期

事实库 SHALL 支持十七类事件：`session.start`（90 天）、`session.rollup`（90 天）、`constraint.inject`（30 天）、`constraint.read`（30 天）、`pin.write`（永久）、`pin.read`（30 天）、`intent.read`（30 天）、`gate.check`（30 天）、`subagent.dispatch`（30 天）、`stage.set`（30 天）、`spill.write`（30 天）、`policy.decision`（30 天）、`edit.map`（30 天）、`change.archive`（30 天）、`change.abandon`（30 天）、`mode.set`（legacy 已停写，30 天保留期自然消退）、`patrol.check`（30 天，测试欠账巡检）。每条事件 MUST 携带单调递增 id、ISO 8601 UTC 时间戳、session_id、kind，change 列可空。开库时 MUST 按 kind 分保留期清扫过期行；库文件超过 100MB 时 MUST 触发删最老一半的保险丝。除 TTL 清扫与保险丝外 MUST NOT 修改或删除既有事件。

`stage.set` 事件取代原 `mode.set` 事件（档位机制退役，见 `constraint-injection` capability 的 REMOVED Requirements）。payload 含 `stage`（`explore` / `propose` / `design` / `implement` / `verify` / `archive`）、`stageFamily`（`planning` / `implementation`，派生值）、`boundChange`（可空）与 `source`（归因来源，与原 `mode.set` 同枚举：`command` / `skill` / `edit-dir` / `recover` / `inherit` / `fallback`）。既有 `mode.set` 行 MUST NOT 改写或删除——读方 SHALL 在过渡期双读（先查 `stage.set`，无结果时查 `mode.set` 并按 `requirements`→`planning`、`implementation`→`implementation` 映射回族），30 天保留期自然消退后双读可移除。

`constraint.read` 事件由 constraint-injection 在 agent `read` 工具**成功完成**（tool_execution_end 且非 error）且命中约束文档路径时追加：change 列为读取时刻会话绑定的 change（可空），payload 含被读文档的仓库根相对路径与 boundChange；失败/未回执的读取不记。该事件是归档对账（`constraint-read-trace.sh`）的单一事实源——对账 MUST NOT 依赖其他信号推断「读过没读过」。

`edit.map` 事件由 quality-gate 在 turn_end 聚合追加：change 列为会话绑定的 change，payload 含该 change 累计编辑路径集合；合并后集合与该 change 已有快照逐项全等时 MUST NOT 追加新快照（未变化不落库）。聚合语义（冲突标记、无绑定会话不计入）见 `concurrent-change-coordination` capability。

`session.rollup` 事件由 harness-telemetry 追加快照：change 列为快照写入时刻会话绑定的 change（可空）；查询侧对同一 session_id MUST 取最新一条作为终值（中间快照不参与聚合），语义对齐 `edit.map` 的快照覆盖取终值约定。

`subagent.dispatch` 事件由 harness-telemetry 追加：change 列为派发落账时刻的活跃 change（与 session.rollup 快照同源的 detectActiveChange 判定；解析不到为 null）。`status` 字段 SHALL 表示**派发时刻**的快照（前台派发多为终态、后台派发恒为 `running`），MUST NOT 被读方当作终态；子线程终态与成本以该子会话自身的 `session.rollup` 终值为准（经 `parentSessionId` 归父）。既有无 change 归属的历史 dispatch 行不改写，归属统计自改造落地后有效。

#### Scenario: TTL 分级清扫

- **WHEN** 开库时存在 31 天前的 constraint.inject、policy.decision、edit.map、change.archive 行与 91 天前的 session.start 行
- **THEN** 过期的 constraint.inject、policy.decision、edit.map、change.archive 被删除，91 天前的 session.start 被删除，pin.write 永久保留

#### Scenario: 事件追加不可变

- **WHEN** 事件已写入后再次开库
- **THEN** 除 TTL/保险丝外既有行的 ts、session_id、kind、change、payload 不被任何 API 改写

#### Scenario: spill.write 事件随词汇扩展落库

- **WHEN** spill 扩展成功 spill 一次工具结果
- **THEN** events.db 新增一条 kind 为 `spill.write` 的事件行，payload 含工具名与字节数；31 天后被 TTL 清扫（无 DB schema 迁移，kind 为 TEXT 列）

#### Scenario: policy.decision 随词汇扩展落库

- **WHEN** 任一纳管策略扩展产生显著裁决
- **THEN** events.db 新增一条 kind 为 `policy.decision` 的事件行；31 天后被 TTL 清扫，既有数据库无需 schema 迁移

#### Scenario: edit.map 随词汇扩展落库

- **WHEN** 绑定 change 的会话在 turn_end 检出**新的**编辑路径（合并后集合相对已有快照发生变化）
- **THEN** events.db 新增一条 kind 为 `edit.map` 的事件行（change 列为绑定 change，payload 含累计路径集合）；路径集合未变化时零写入；31 天后被 TTL 清扫，既有数据库无需 schema 迁移

#### Scenario: session.rollup 随词汇扩展落库

- **WHEN** 会话 turn_end 满足 rollup 节流条件
- **THEN** events.db 新增一条 kind 为 `session.rollup` 的事件行（payload 契约见「session 效能汇总记账」）；91 天后被 TTL 清扫，既有数据库无需 schema 迁移

#### Scenario: change.archive 随词汇扩展落库

- **WHEN** `openspec archive <change>` 命令成功执行（未被 spec-gate 阻断且工具结果非错误）
- **THEN** events.db 新增一条 kind 为 `change.archive` 的事件行（payload 契约见「归档成功记账」）；31 天后被 TTL 清扫，既有数据库无需 schema 迁移

#### Scenario: dispatch 携带 change 归属

- **WHEN** detectActiveChange 解析出活跃 change（openspec/changes/ 下存在非 archive change 目录）时派发 Agent 子线程
- **THEN** events.db 新增一条 kind 为 `subagent.dispatch` 的事件行，change 列为该 change 名，payload 契约不变（仅新增归属列值）

#### Scenario: subagent.complete 随词汇扩展落库

- **WHEN** 旧版本曾写入 `subagent.complete` 行（历史账本），或读方在账本中查到该 kind
- **THEN** 该 kind 保持**只读可解析**（新版本 MUST NOT 再写入该事件），历史行 31 天后被 TTL 清扫

#### Scenario: 后台派发的 status 不承诺终态

- **WHEN** 后台派发一个子线程后该子线程完成
- **THEN** 既有 `subagent.dispatch` 行 MUST NOT 被改写（status 仍为 `running`）；子线程的终态与成本由该子会话的 `session.rollup` 终值提供

#### Scenario: 无活跃 change 时 dispatch 归属可空

- **WHEN** openspec/changes/ 无非 archive change 目录（或目录检测失败）时派发 Agent 子线程
- **THEN** 新增 dispatch 行 change 列为 null，事件照常落库，不阻断派发

#### Scenario: stage.set 事件入库

- **WHEN** 会话阶段从 `propose` 切换为 `implement` 并绑定 change X
- **THEN** 事实库追加一条 `stage.set`，payload 含 stage=implement、stageFamily=implementation、boundChange=X

#### Scenario: 旧 mode.set 行仍可读

- **WHEN** 某 session_id 只有改造前的 `mode.set`（payload mode=requirements）而无 `stage.set`
- **THEN** 按该 session 查阶段族的读方返回 `planning`，MUST NOT 报错

#### Scenario: constraint.read 事件入库

- **WHEN** agent 成功读取 `docs/reference/flow/daily-report.md`（read 成功回执）
- **THEN** 事实库追加一条 `constraint.read`，payload 含该路径，change 列为会话绑定的 change（可空）；发起但失败的读取不追加

#### Scenario: intent.read 随词汇扩展落库

- **WHEN** 当前绑定 change 的用户意图块实际送达，事实库已有旧事件
- **THEN** 可追加并查询 `intent.read`；31 天后该行按保留期清扫，既有数据库无需 schema 迁移

### Requirement: session 效能汇总记账（session.rollup）

harness-telemetry SHALL 从 pi 的 session jsonl 提取单会话效能汇总并写入 `session.rollup` 快照事件：payload MUST 含 `turns`（user 轮数）、`steps`（assistant 消息数）、`toolCalls`（工具结果数）、`tokens`（input/output/cacheRead/cacheWrite/total 五值）、`cost`（元，可空）、`durationSec`、`model`、`final`（布尔，终值标记）；SHALL 含 `models`（逐模型聚合 map：`{[modelId]: {tokens 五值, cost}}`，按 assistant 消息自身携带的 model 字段归属，无 model 字段的消息计入 `unknown` 桶）；子会话 SHALL 含 `parentSessionId`（从自身 jsonl session 头的 `parentSession` 提取的父会话 id；主会话无此头时省略该字段）。写入路径有二：① turn_end 节流快照（节流条件实现自定义，SHALL 为「每 20 回合或 token 增量超过 50%」量级，且 MUST 保证会话最后一条快照与终值偏差有界）；② session_start 时回填 prev session 终值——prev jsonl 的定位 SHALL 由 telemetry 自行扫描 sessions 目录（当前会话文件所在目录下、mtime 最新且文件名会话 id 非本会话的 `*.jsonl`；pi 的 session_start 事件 payload 从不携带 previousSessionFile，MUST NOT 依赖之），该 jsonl 仍存在且账本中该 session 无 `final=true` 快照时，补写一条 `final=true` 终值。jsonl 缺失、损坏或解析失败 MUST 零写入并 fail-open（不阻断任何扩展钩子），仅旁路告警。

#### Scenario: turn_end 节流快照落库

- **WHEN** 会话内 turn_end 多次触发且满足节流条件（第 20 的整数倍回合，或 token 增量超过 50%）
- **THEN** 每次命中节流条件追加一条快照（`final=false`），payload 数值随会话推进单调不减（tokens 累计口径）

#### Scenario: 未达阈值不写

- **WHEN** 会话仅完成 19 个 turn 且 token 增量未超过 50%
- **THEN** 不追加中间快照；会话结束时仍由 `final=true` 终值快照落库

#### Scenario: 同 session 取最新一条即终值

- **WHEN** 同一 session_id 存在多条 session.rollup 快照
- **THEN** 查询侧聚合（含 retro 报告）仅取最新一条的数值，不累加中间快照

#### Scenario: session_start 回填 prev 终值

- **WHEN** 新会话启动且同目录下存在另一会话的 jsonl（mtime 最新且非本会话）、账本中该 session 无 `final=true` 快照
- **THEN** 追加一条该 prev session 的 `final=true` 快照事件（session_id 为 prev 的 id，change 列可空）；目录下无其他 jsonl 时零写入

#### Scenario: 回填不依赖 pi 事件的 previousSessionFile

- **WHEN** session_start 事件的 payload 不含 previousSessionFile（实测从不携带）
- **THEN** 回填仍由自扫 sessions 目录路径独立完成，机制不受该字段缺失影响

#### Scenario: 解析失败 fail-open

- **WHEN** session jsonl 不存在或某行不可解析
- **THEN** 不写入 rollup、不抛出、不阻断当次钩子的其余逻辑，仅 console 旁路告警

#### Scenario: rollup 不改写既有事件

- **WHEN** 回填 prev 终值时该 session 已有中间快照
- **THEN** 以追加新事件表达终值，既有快照行内容不变

#### Scenario: models 按消息级 model 字段归属

- **WHEN** 同一会话先用模型 A 生成 3 条 assistant 消息（cost 合计 0.3 元）、再切模型 B 生成 2 条（cost 合计 0.1 元）
- **THEN** 终值快照 payload 的 `models` 含 A 与 B 两个键，各自 tokens/cost 等于该模型消息的累计值，且各桶之和等于会话总 cost

#### Scenario: 无 model 字段的消息计 unknown 桶

- **WHEN** 某条 assistant 消息带 usage 但不带 model 字段
- **THEN** 其 tokens/cost 计入 `models.unknown` 桶，不静默丢弃、不影响其他桶

#### Scenario: 子会话携带 parentSessionId

- **WHEN** 子线程会话（jsonl session 头含 parentSession 指向父会话文件）turn_end 满足节流条件
- **THEN** 其 rollup payload 含 parentSessionId（父会话 id）；父会话自身的 rollup 无该字段

### Requirement: 注入与 pin 记账（constraint-injection 自报）

constraint-injection SHALL 在实现档注入 explore-findings.md 时，按 `## `（二级标题）解析 pin 标题并自报 `pin.read` 事件（payload 含 title、change、doc 路径、是否 digest 模式）；同一会话内同一标题 MUST 只记一次（会话内去重，session_start 重置）。pin_finding 成功写入 md 后 SHALL 自报 `pin.write`（payload 含 title、topic/change、落盘路径；失败调用不记账）。research 语境（无激活档位）写盘时 MUST 在标题行后追加 `<!-- pin:<8hex> -->` 锚点作为持久身份。

`constraint.inject` SHALL 在注入内容**实际送达时**记账（payload 含 `{path, mode, reason, bytes}`，注入原因是排查"为何未注入"的数据源），**MUST NOT 每 turn 重复记账**（混合通道下：稳定层在档位切换/绑定修正导致注入块变化时记一次；动态层在 steer 消息实际发送时按消息内条目记；compact 后快照重发按快照内条目记一次，payload 附 `source:"compact-resend"` 区分）。同会话内字节与原因均未变化的条目 SHALL NOT 重复记账。

#### Scenario: pin.read 首次注入记账并会话内去重

- **WHEN** 同一会话内同一 pin 标题的 explore-findings 被多次送达（档位激活注入一次、findings 更新后 steer 消息再送一次）
- **THEN** pin.read 仅记首次一条

#### Scenario: pin.write 仅成功路径记账

- **WHEN** pin_finding 因配置缺失失败，随后一次成功写入
- **THEN** 失败调用不产生事件，成功调用产生一条 pin.write 且 payload 含最终落盘路径

#### Scenario: constraint.inject 记录命中原因

- **WHEN** 某文档的约束节经 steer 消息首次送达
- **THEN** 产生一条 constraint.inject 事件，payload 含完整路径、mode、命中原因与字节数

#### Scenario: 稳定层档位生命周期内不重复记账

- **WHEN** implementation 档绑定 change X 激活（稳定层注入记账一轮），此后 20 个 turn 稳定层字节不变
- **THEN** 稳定层条目零新增 constraint.inject（不再每 turn 重复记）

#### Scenario: compact 重发快照记账标记

- **WHEN** compaction 后约束快照重发，快照含 3 个文档条目
- **THEN** 产生 3 条 constraint.inject，payload 附 source=compact-resend

### Requirement: 门禁记账（gate.check）

quality-gate SHALL 对每条实际执行的门禁命令各记一条 `gate.check` 事件，payload 含 cmd、phase、ok、ms，其中 `$.cmd` 为命令的 `label`，选择器 target 为 `cmd` 原文；ok=false 时附带截断摘要 diag（≤512B、单行）与**归属判定结果 `ownership`**（`mine | foreign | mixed`；归属信号缺席或判定异常时记 `attribution-degraded`）。环境故障是这一条的例外：输出含 WSL interop 故障特征、`spawn … ENOENT` / `command not found` 的失败仍记 `gate.check`（ok=false、diag 含特征），但 MUST NOT 赋 `ownership`（不进入归因判定，也不粘性重跑）；`requires` 探测不可达导致整侧未执行时不产出任何 `gate.check`，只由 `policy.decision` 的 `toolchain-down` 表达。消费侧 MUST NOT 把「无 `ownership`」一律读成存量旧数据：判读时结合 `diag` 与同一会话的 `policy.decision`（`toolchain-down` 等）区分环境失败与存量事件。

ok=true 事件 SHALL 采样记账（成功运行诊断价值趋零，全量记账造成写放大）：以（session, cmd）为粒度维护连续成功计数——**会话内该命令的首个成功**及失败转绿后的首个成功 MUST 记账（翻转锚点，payload 附翻转标记），其后每 N 次连续成功记 1 条（N 可配置，缺省 5），payload 附采样标记与 N；连续成功段被失败打断后重新起算。ok=false MUST 全量记账，不采样。失败率统计 SHALL 以「失败条数 + 记到的成功条数按锚点 1、采样条 N 加权还原」为分母口径。

同根因短路：声明了 `shortCircuit` 的命令非零退出且输出命中模式时，quality-gate SHALL 跳过本轮同侧其后命令及选择器 target（契约见 `gate-command-config`）；被跳过的命令 MUST NOT 记 gate.check（未执行零记账，与「纯文档回合零记录」同族语义）。

事件 MUST 绑定 `detectActiveChange` 检测到的活跃 change（无则 null），该检测 MUST 与 constraint-injection 共享同一实现。纯文档/纯对话回合（未触发门禁命令）MUST 零记录。修复回合不单独记账——失败→通过由相邻 gate.check 的 ok 翻转表达。

diag 提取 SHALL 失败特征优先：从命令输出（stdout+stderr 拼接）中优先取首个含失败特征关键词（如 `FAIL`、`error`、`# <pkg>`、`exit` 等关键词表）的行；无任何命中时回退首个非空行。截断规范不变（单行、剥控制字符、≤512 字节）。提取 MUST 确定性（相同输出字节产生相同 diag）。该优先规则仅适用于 gate.check 记账路径；子线程失败白名单的 diag 规范（首个非空错误行）不受影响。

`ownership` 字段向后兼容：本字段引入前的存量事件无该键，消费侧查询 MUST 判空回退现状（视为未判定），MUST NOT 因缺键报错。

#### Scenario: 门禁命令失败记账

- **WHEN** 某回合 golangci-lint exit 1、go vet exit 0（非短路场景）
- **THEN** 产生两条 gate.check：一条 ok=false 含 512B 内截断 diag 与 ownership 字段，一条 ok=true（按采样规则判定是否落库），两条 change 列均绑当前活跃 change

#### Scenario: 失败记账携带归属

- **WHEN** 某门禁命令失败且归属判定为 foreign（失败路径全部位于启动基线）
- **THEN** 该 ok=false 事件的 payload 含 `ownership: "foreign"`；判定为 mine/mixed 时分别记 `mine`/`mixed`

#### Scenario: 归属降级显式标注

- **WHEN** 某门禁命令失败但归属信号缺席（基线快照失败或事实库不可用），保守按本会话失败处理
- **THEN** 该 ok=false 事件的 ownership 记 `attribution-degraded`，且另有归因降级 policy.decision 一条（不双写失败事实本身）

#### Scenario: 存量事件无 ownership 消费兼容

- **WHEN** 消费侧查询窗口内含本字段引入前的存量 ok=false 事件
- **THEN** 读取侧对缺失 ownership 键的事件按未判定处理，查询不报错

#### Scenario: 失败全量记账不采样

- **WHEN** 同一（session, cmd）连续 6 次失败
- **THEN** 产生 6 条 ok=false 事件，每条含 diag 与 ownership，无一条被采样跳过

#### Scenario: 转绿翻转锚点必记

- **WHEN** 某（session, cmd）连续失败 3 次后首次成功，随后又连续成功 5 次（N=5）
- **THEN** 转绿首个成功记 1 条（payload 含翻转标记，计 1），其后再记 1 条采样事件（payload 含采样标记与 N=5）；该连续成功段共 6 次运行落库 2 条

#### Scenario: 分母按采样口径还原

- **WHEN** 某（session, cmd）落库 6 条 ok=false、1 条翻转锚点 ok=true、2 条采样 ok=true（N=5）
- **THEN** 统计侧还原总执行次数 = 6 + 1 + 2×5 = 17，失败率 = 6/17（锚点计 1、采样条按 N 加权）

#### Scenario: 同根因短路未执行不记账

- **WHEN** 某回合一条声明 `shortCircuit` 的命令非零退出且输出命中模式，quality-gate 据此跳过同侧后续命令和目标
- **THEN** 触发短路的命令记一条 `gate.check`（`$.cmd` 为该命令的 `label`，ok=false，含 diag 与 ownership）；所有被跳过的命令和目标均无事件（未执行零记账）

#### Scenario: 未运行不记账

- **WHEN** 回合只改了 docs/ 下 markdown（门禁放行，未执行任何命令）
- **THEN** 该回合不产生任何 gate.check 事件

#### Scenario: diag 失败特征优先（stdout 噪声行不掩盖真实错误）

- **WHEN** golangci-lint exit 1，stdout 首行为 `0 issues.`，stderr 后续行含编译错误（如 `# syntopica-backend/internal/topicgraph/service`）
- **THEN** ok=false 的 gate.check 事件 diag 含编译错误特征行（`# syntopica-backend/...`），而非 `0 issues.`

#### Scenario: go test 记账不丢 FAIL 行

- **WHEN** `go test -short` exit 1，输出首行为父包正常行 `? pkg [no test files]`，后续行含 `FAIL pkg [build failed]`
- **THEN** 事件 diag 含 FAIL 行（失败特征优先），而非父包正常行

### Requirement: 子线程失败白名单

harness-telemetry SHALL 在 Agent 工具 tool_result 为失败时，通过纯函数映射器产出有界结构化失败事实附加到 subagent.dispatch payload：`failure = { stage, category, exitLike, diag }`。category MUST 限定白名单枚举 `quota-block | timeout | gate-fail | model-error | tool-error | unknown`，按有序关键词表首中映射，无法映射时 MUST 落 unknown 且不复制原始错误文本。diag MUST 为首个非空错误行的单行截断（≤512 字节，剥控制字符）。stage MUST 按证据判定：未观察到 tool_call 起点（如门禁拦截）→ dispatch；起点存在且执行失败 → run。成功与用户取消 MUST NOT 产出 failure 对象。程序逻辑 MUST NOT 按 category 名称分支（统计与展示除外）。

#### Scenario: 白名单命中

- **WHEN** Agent 派发被 quota-gate 拦截，错误文本含额度/剩余/重置特征
- **THEN** subagent.dispatch 带 failure `{stage:"dispatch", category:"quota-block", ...}`，diag 为截断后的安全摘要

#### Scenario: 无法映射落 unknown

- **WHEN** 失败错误文本不含任何白名单关键词
- **THEN** category 为 unknown，原始错误文本不进入 payload（仅 512B 内 diag）

#### Scenario: 成功不产出失败事实

- **WHEN** Agent 派发成功返回（isError=false）
- **THEN** subagent.dispatch payload 无 failure 对象

### Requirement: 查询接口

`lib/harness-log.ts` SHALL 导出 `queryBySession(cwd, sessionId, kinds?)` 与 `queryByChange(cwd, changeName)`，按 id 时间序返回行；查询失败 MUST 返回空数组并 console.error（fail-loud 但不抛出）。使用统计（pin 使用次数、最后使用时间、从未使用的 pin）SHALL 通过对既有事件的 SQL 聚合表达，MUST NOT 引入新表或物化列。

#### Scenario: 按会话查询注入史

- **WHEN** 调用 queryBySession 传当前 sessionId 与 kinds=["constraint.inject"]
- **THEN** 返回该会话全部注入事件按 id 升序排列

#### Scenario: pin 使用聚合

- **WHEN** 对 events 执行 `kind='pin.read' GROUP BY json_extract(payload,'$.title')` 聚合并与 pin.write 标题集合作差
- **THEN** 得出每个 pin 的使用次数、最后使用时间与从未被注入的 pin 清单，无需额外存储

### Requirement: 阶段记账（stage.set）

constraint-injection SHALL 在**阶段或绑定变化的全部路径**自报 `stage.set` 事件：阶段 marker 变更、写 change 目录的兜底绑定、resume/reload/startup 恢复、父子继承、mtime 兜底显式化。payload 含 stage（`explore` / `propose` / `design` / `implement` / `verify` / `archive`）、stageFamily（`planning` / `implementation`，派生值）、boundChange（可空）与 **source 字段**（`command` / `skill` / `edit-dir` / `recover` / `inherit` / `fallback`——绑定来源可归因，隐性绑定 MUST NOT 存在）。事件写入失败 MUST NOT 阻断阶段激活本身（记账 fail-loud、注入照常）。`session_start{reason:"resume"}` 的恢复取数 MUST 复用既有查询 API；恢复语义（new/fork/reload 不恢复、change 不存在回落）由 constraint-injection capability 定义。

既有 `mode.set` 行 MUST NOT 改写或删除（30 天保留期自然消退）；读方 SHALL 过渡期双读（先查 `stage.set`，无结果时查 `mode.set` 并按 `requirements`→`planning`、`implementation`→`implementation` 映射回族）。

#### Scenario: 档位激活记账

- **WHEN** 会话阶段切换为 `implement` 并绑定 change `some-change`
- **THEN** 产生一条 stage.set（payload 含 stage=implement、stageFamily=implementation、boundChange=some-change、source=command），阶段激活不因记账失败而中断

#### Scenario: 绑定修正追记

- **WHEN** implementation 族阶段的会话绑定为空，agent 写 `openspec/changes/another-change/tasks.md` 触发兜底绑定修正
- **THEN** 追记一条 stage.set（boundChange=another-change、source=edit-dir），此前事件不改写

#### Scenario: TTL 与既有事件兼容

- **WHEN** 升级后首次开库（既有事件已存在）
- **THEN** 开库校验与 DDL 幂等通过，stage.set 按写入正常入账，既有 mode.set 行保留不改写

#### Scenario: 恢复路径记账

- **WHEN** pi 重启后按同 sessionId 恢复阶段为 implement 绑定 X
- **THEN** 记一条 stage.set（payload source=recover）

#### Scenario: 记账失败不阻断激活

- **WHEN** 事实库写入异常（库锁/磁盘），档位命令命中
- **THEN** 档位照常激活、注入照常执行，console 报记账失败，会话不中断

### Requirement: 巡检事件记账（patrol.check）

巡检脚本每执行一个分片 SHALL 向事实库追加一条 `patrol.check` 事件：`shard`（分片名）、`ok`（布尔）、`ms`（耗时）、`fails`（失败测试标识数组，成功为空数组）。事件归因 change 列为空（巡检是仓库级活动，不归属单个 change）。保留期按既有 gate.check 同级（30 天）；台账自身持久化欠账，事件仅作巡检流水。

#### Scenario: 分片巡检完成落事件

- **WHEN** 巡检脚本完成一个分片
- **THEN** 事实库新增一条 `patrol.check`，含分片名、结果、耗时与失败清单

#### Scenario: 台账登记不双写事件

- **WHEN** 巡检发现失败并登记台账
- **THEN** 台账记录与 `patrol.check` 事件各司其职：事件记流水，台账记欠账生命周期；事件删除（TTL）不影响台账

### Requirement: 归档成功记账（change.archive）

harness-telemetry SHALL 在 `openspec archive <change>` 命令成功执行时追加一条 `change.archive` 事件：payload MUST 含 `name`（归档 change 名，按 spec-gate 同语义从命令行提取——`openspec archive` 后首个非 flag 词）；事件 change 列 MUST 绑定该 change 名。判定条件：bash 工具调用命令命中 `openspec\s+archive` 且 tool_result 非错误（未被 spec-gate 阻断、CLI 退出成功）。归档被 block、CLI 失败、命令行提取不到合法 change 名（交互式归档等）时 MUST 零记录（fail-open，不阻断归档本身）。本事件是「普通成功放行零记录」低噪声约束的**唯一成功侧事实例外**（归档低频、高价值锚点）；事件按 30 天保留期清扫。

#### Scenario: 归档成功记账

- **WHEN** agent 执行 `openspec archive task-cost-metrics` 且工具结果非错误
- **THEN** 追加一条 change.archive（payload 含 name=task-cost-metrics，change 列同名），归档流程不受记账失败影响

#### Scenario: 归档被阻断零记录

- **WHEN** spec-gate 因归档检查失败阻断 `openspec archive`（工具结果为错误）
- **THEN** 仅产生既有的 policy.decision(block) 事件，不产生 change.archive

#### Scenario: 提取不到 change 名 fail-open

- **WHEN** 归档命令为交互式形态，命令行中提取不到合法 change 名
- **THEN** 零记录 change.archive，不阻断归档命令本身

#### Scenario: 同一 change 幂等

- **WHEN** 同一 change 因故成功归档两次（重跑命令）
- **THEN** 产生两条 change.archive（append-only 不去重），消费侧按 change 名聚合时天然幂等

### Requirement: change 终态记账（change.abandon）

change 的**放弃/关闭终态** SHALL 记为 `change.abandon` 事件（与 `change.archive` 家族对称）：payload 含 `name`（终态 change 名，正则语义同 change.archive 的名字提取），change 列同名；append-only 不去重（重跑登记记多条，消费侧按名聚合天然幂等）。终态语义：`change.abandon` 表达「该 change 不再推进且不会归档」；同一 change 名下 `change.archive` 与 `change.abandon` 并存时，消费侧 SHALL 以 `change.archive` 为准并输出冲突提示。保留期与 TTL 清扫口径同 `change.archive`（30 天）。

写入方为**专用登记脚本直写账本**（先例：`scripts/harness/test-patrol.sh` 直写 `patrol.check`，session_id 取 PI_SESSION_ID 或脚本名）：脚本参数即 change 名，不依赖 bash 命令配对拦截；脚本不可用/参数非法时零记录（fail-open，不伪造终态）。具体脚本形态由设计阶段定义。

#### Scenario: 放弃终态被记录

- **WHEN** 用户对某不再推进的 change（有事件轨迹但无归档）运行终态登记脚本
- **THEN** 账本新增一条 change.abandon 事件（payload 含 name，change 列同名），后续 `--lifecycle` 与幸存者偏差统计可将该 change 区分为「已放弃」而非「活跃」

#### Scenario: 终态与归档冲突以归档为准

- **WHEN** 某 change 名下同时存在 change.archive 与 change.abandon 事件（误操作或先弃后归）
- **THEN** 消费侧以 change.archive 判定终态为已归档，并输出冲突提示行

#### Scenario: 参数非法零记录

- **WHEN** 终态登记脚本收到的 change 名不存在于 openspec/changes/（或参数为空）
- **THEN** 不记 change.abandon（fail-open 零伪造），脚本以非零退出提示

### Requirement: 策略裁决的统一记账

spec-gate、quota-gate、test-scope-guard SHALL 将显著裁决追加为 `policy.decision` 事件；quality-gate 的**归因降级** SHALL 作为其 policy.decision 场景追加（action=warn，reasonCode 为表达「归属信号缺席/判定异常而保守回退」语义的稳定 kebab-case 词汇，具体值由设计阶段定义并登记词汇表）；ui-design-gate 的**用户审批通过与放行** SHALL 作为放行侧高价值锚点追加（action=pass，reasonCode 表达放行语义，具体词汇由设计阶段定义；与 change.archive 的「低频高价值成功锚点」同族例外）。payload MUST 含 `policy`、`action`、`reasonCode`：`policy` 限定为稳定扩展标识，`action` 限定为 `block | warn | bypass | fail-open | pass`，`reasonCode` MUST 是稳定、非空、kebab-case 的有界代码；按需附加的 `target` MUST 是不含密钥、完整命令和远端响应正文的有界摘要，`durationMs` 若存在 MUST 为非负数。事件的 change 列 SHALL 优先绑定裁决明确指向的 change，否则使用当前可检测的活跃 change，无法确定时为 null。

dev-process-guard 的孤儿 dev 进程治理事件是上述 payload 形状的**唯一显式豁免**：其 `policy.decision` payload SHALL 为 `decision`（`orphan-killed | orphan-warn`）键 + 进程摘要（`cmd`/`offenders` 等有界字段），MUST NOT 含 `action` 键，且豁免场景**不要求** `policy`/`reasonCode` 键（豁免的是整个键形状而非仅 action→decision 替换；白名单语义为「对用户操作的裁决」，不适用于对进程组的处置；且避免 harness-retro ③段 fail-open 分桶与④段软提醒聚类、催修时距误吸本扩展事件）。该豁免 MUST 登记于事件词汇表文档；除豁免场景外，任何扩展写入 `policy.decision` MUST 遵守 `policy`/`action`/`reasonCode` 形状，词汇表文档与实现 SHALL 保持一致。

普通成功放行 MUST NOT 写 `policy.decision`，**唯一例外**是 ui-design-gate 的用户审批通过（用户在对话中明确批准原型，低频高价值锚点，与 change.archive 同族）。三层口径 SHALL 分开，不得用一条宽表述互相吞掉：

- **执行事实**（一条命令真的跑了、成功还是失败）只走 `gate.check`，不由 `policy.decision` 重发；
- **归属判定**（`ownership`）是 `gate.check` 的字段，不是独立事件；环境故障——WSL interop 输出特征、`spawn … ENOENT`、`command not found`、`requires` 探测不可达——MUST NOT 赋 `ownership`（不进入归因判定），否则消费侧会把环境问题读成代码责任；
- **显著裁决**仍各自记 `policy.decision`：`quality-gate` 的工具链短路（`toolchain-down`，action=fail-open，target=侧名）、抢不到门禁锁（`gate-lock-held`）、子线程降载（`child-session`，action=bypass），以及运行期拒绝类告警（`policy=gate-command-config`）；这些裁决对应的被跳过命令 MUST NOT 记 `gate.check`；

同一裁决 MUST NOT 双写（归因降级记账 MUST NOT 与 gate.check 的失败事实构成双写；环境故障的提示与 `gate.check` 也不是同一事实的两份）。本 change 已删除的 `interop-down` 记账 MUST NOT 恢复：interop 故障只作为环境失败落 `gate.check`（无 `ownership`）并发环境提示。记账失败 MUST NOT 改变原策略的放行、提醒、阻断或 fail-open 结果。

#### Scenario: spec-gate 阻断归档被记录

- **WHEN** spec-gate 因归档前检查失败阻断 `openspec archive <change>`
- **THEN** 追加一条 policy=spec-gate、action=block 的 policy.decision，reasonCode 表示归档检查失败且 change 绑定被归档 change

#### Scenario: spec-gate 显式豁免被记录

- **WHEN** 归档命令通过 `--force` 或 `SPEC_GATE_BYPASS=1` 绕过检查
- **THEN** 追加一条 policy=spec-gate、action=bypass 的 policy.decision；放行行为保持不变

#### Scenario: quota-gate 阻断与 fail-open 被区分

- **WHEN** quota-gate 分别因额度不足阻断一次派发、因额度查询失败放行一次派发
- **THEN** 分别追加 action=block 与 action=fail-open 的 policy.decision，target 仅含 provider 等安全摘要，不含 API key 或响应正文

#### Scenario: test-scope 软硬模式被记录

- **WHEN** test-scope-guard 在 soft 模式提醒一次、在 hard 模式阻断一次非归档语境的全量测试
- **THEN** 分别追加 action=warn 与 action=block、reasonCode=full-go-test 的 policy.decision

#### Scenario: dev-process-guard 孤儿治理事件按豁免形状记账

- **WHEN** dev-process-guard 在会话结束清理中杀死或警告孤儿 dev 进程组
- **THEN** 追加 payload 含 `decision`（orphan-killed 或 orphan-warn）与进程摘要的 policy.decision，MUST NOT 含 `action` 键；harness-retro 的③段（fail-open）、④段（warn 聚类）与催修时距计算 MUST NOT 吸入该事件

#### Scenario: 归因降级被记账且不双写失败事实

- **WHEN** 某门禁命令失败，归属判定因基线快照失败或信号缺席保守回退本会话失败
- **THEN** gate.check 记失败事实（diag + ownership=attribution-degraded）一条，policy.decision 记归因降级原因一条，两者各司其职不构成同事实双写

#### Scenario: 环境故障走 gate.check 且不带 ownership

- **WHEN** 配置化命令输出含 WSL interop 故障特征（interop 模式），或 native 下含 `command not found` / `spawn … ENOENT`
- **THEN** 仍记一条 `gate.check`（ok=false、diag 含特征以便考古），但 payload MUST NOT 含 `ownership`；不计粘性、不按 [回归]/[中间态] 分级，只发环境问题提示

#### Scenario: 显著裁决按各自契约记 policy

- **WHEN** 本回合门禁因另一会话持有门禁锁而整体跳过，或本会话是子线程（降载）
- **THEN** 分别记 `policy.decision(action=fail-open, reasonCode=gate-lock-held)` 与 `policy.decision(action=bypass, reasonCode=child-session)`；被跳过的命令零 `gate.check`；同一回合 MUST NOT 另记 `interop-down`

#### Scenario: UI 审批通过与放行被记录

- **WHEN** 某 ui-impact: major 的 change 原型经用户在对话中明确批准，ui-design-gate 将 ui-approval 从 pending 置为 approved 并放行后续制品
- **THEN** 追加一条 policy=ui-design-gate、action=pass 的 policy.decision（change 绑定该 change）；补齐 ui-design 文档后从 block 到放行的路径同理解除并记 pass

#### Scenario: 正常放行零记录

- **WHEN** spec-gate 的归档检查全部通过、quota-gate 判定额度充足、命令未命中 test-scope-guard，或 ui-design-gate 对 ui-impact: none/minor 的 change 不要求审批而直接放行
- **THEN** 不产生 policy.decision 事件（非审批性放行不构成高价值锚点）

#### Scenario: 记账故障不改变裁决

- **WHEN** events.db 不可写且策略本应阻断、提醒、豁免或 fail-open
- **THEN** 策略仍执行原裁决，记账仅走既有 fail-loud/fail-safe 错误路径

### Requirement: 用户意图送达记账

constraint-injection SHALL 在用户意图块实际送达模型后追加 `intent.read`。change 列 SHALL 为被送达意图所属的绑定 change；payload SHALL 含该 change 的 `intent.md` 仓库根相对路径 `path`、实际送达的目标条数 `goalCount` 和不做条数 `nonGoalCount`。原话、摘要正文和来源 MUST NOT 入账。与 `pin.read` 同口径，同一会话的同一 change 路径只记首次送达，不为读盘、仅产出计划、指引占位或同会话重送记账。

#### Scenario: 只记看到的内容和条数

- **WHEN** 文件被读入但尚未投递，随后两条目标与一条不做实际送达，下一回合块仍常驻
- **THEN** 只追加一条 `intent.read`，含路径和 `goalCount=2`、`nonGoalCount=1`，不含原话或目标内容

### Requirement: 意图检查裁决记账

四道检查的正式调用方 SHALL 用 `policy.decision` 记录显著裁决，`policy=intent-gate`；拦截用 `action=block`，legacy 提醒用 `action=warn`。`reasonCode` SHALL 取 `intent-missing`、`intent-marker-missing`、`intent-quote-missing`、`intent-goal-unanchored`、`intent-verify-not-user-side`、`intent-goal-missing`、`intent-orphan-task`、`intent-chain-unlinked`、`intent-unmet` 或 `intent-legacy`。正常通过不记，脚本无法判定不伪装成意图违规；手动自查仅输出判定，不写账。事件 SHALL 归受检 change，同会话同 `(change, reasonCode)` 至多一条；`target` 仅放短摘要，不含原话、命令或密钥。记账失败不改变裁决；不再为同一裁决重复写通用归档失败事件。

#### Scenario: 重查同一个缺项不重复记账

- **WHEN** 某新 change 在 apply 与归档复查均因同一原因被拦，另一个 change 后来也有相同缺项
- **THEN** 各对应一条 `intent-gate` block 记录；重复检查仍报告缺项，不因记账去重而变成通过

#### Scenario: legacy 提醒及账本故障不影响检查

- **WHEN** 同一旧 change 在①④均需降级，或账本不可写
- **THEN** 可写时至多一条 `intent-legacy` warn；不能写时仍按原判定提醒或拦截

### Requirement: 约束文档读取记账的幂等与补记

同一（会话, change, 文档）的 `constraint.read` 记账 SHALL 保持幂等去重：命中既有行时 MUST NOT 追加重复行（避免事实库按回合膨胀）。

**窗外补记**：当既有记账行的 ts 早于该 change 的实现期窗起点时，再次成功 `read` 同一文档 SHALL **追加**一条新的 `constraint.read` 事件，使「按门禁提示重读」成为可生效的补救动作。既有行 MUST NOT 被修改（ts 不刷新）或删除——事实库除 TTL 清扫与保险丝外不改既有事件的约束仍然成立。

补记判据 SHALL 与归档对账的窗口起点**同口径**（同一实例边界、同一精确阶段枚举、同一 `implement` 档收窄条件），MUST NOT 出现「写侧补记了、读侧仍判窗外」的错位。该 change 无 `implement` 档记录、或读取未绑定 change（change 列为空）时，MUST NOT 触发补记（无窗口概念，维持原幂等）。

#### Scenario: 同会话同文档同 change 只记一条

- **WHEN** 某会话对同一 change 的同一 flow 文档连续成功 `read` 两次，且既有行的 ts 落在实现期窗内
- **THEN** 事实库该（会话, change, 文档）仍只有一条 `constraint.read` 事件

#### Scenario: 窗外重读追加新行且不改既有行

- **WHEN** 某 change 存在 stage 值为 `implement` 的 `stage.set` 记录，某会话曾成功 `read` 某 flow 文档（既有行 ts 早于该 change 的实现期窗起点），随后再次成功 `read` 同一文档
- **THEN** 事实库追加一条新的 `constraint.read` 事件（新行 ts 为追加时刻）
- **AND** 既有行的 ts 与 payload MUST NOT 被改写，既有行 MUST NOT 被删除

#### Scenario: 未绑定 change 或无 implement 档标记时不补记

- **WHEN** 某次 `read` 的 boundChange 为空，或该 change 没有任何 stage 值为 `implement` 的 `stage.set` 记录（只有 `verify`/`archive` 或没有 implementation 族记录），且同（会话, change, 文档）已有记账行
- **THEN** 事实库不新增该文档的 `constraint.read` 事件（维持原幂等）

#### Scenario: 同名 change 复用时按本实例判断补记

- **WHEN** 某 change 名有归档记录，归档后同名 change 重新开工；本会话在本实例内曾 `read` 某 flow 文档，既有行 ts 早于本实例的实现期窗起点
- **THEN** 再次 `read` 同一文档时事实库追加一条新行；旧实例的阶段标记 MUST NOT 参与起点判定
