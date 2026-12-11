<!-- stage: implement -->

# Tasks

## 1. 扩展实现 → G1 G2

- [x] 1.1 新建 `.pi/extensions/subagent-context-guard.ts`：默认导出工厂函数，`SUBAGENT_CONTEXT_GUARD=off` 时不注册任何监听；验证：smoke 用例「环境开关」断言 handlers 为空
- [x] 1.2 `turn_end` 挂点的前置闸：非子线程直接返回、拿不到会话 id 不发、本轮无工具结果不投递；验证：smoke 用例「主线程不动」「拿不到会话 id 不发」「收工不打扰」通过
- [x] 1.3 配置读取：`.pi/harness.json` 的 `subagentContextGuardThresholdTokens`（缺省 300000，≤ 0 关闭，文件缺失或解析失败回默认，不缓存）；验证：smoke 用例「缺省阈值」「配置为 0 关闭」「坏文件回默认」通过
- [x] 1.4 用量与阈值：`ctx.getContextUsage()`，`tokens == null` 或取不到时跳过，有效阈值 `min(配置值, floor(窗口 / 2))`；验证：smoke 用例「未超阈值不动」「token 不可得不误报」「小窗口按一半触发」通过
- [x] 1.5 只发一次三道闩：会话历史里已有本提醒条目则不发并把会话标记为已确认；进程内先标记后投递；**同时未确认的投递满 3 条熔断（按会话计，确认落盘或该会话 run 结束即释放本会话额度，互不串味）**；验证：smoke 用例「连跑五轮只发一条」「压缩后不重发」「重新加载后不重发」「提醒没落盘不重发」「会话 id 每轮变且历史读不到最多 3 条」「run 结束释放额度」全部通过
- [x] 1.6 投递：`pi.sendMessage({ customType: "subagent-context-guard", content, display: true }, { deliverAs: "steer" })`，不传 `triggerTurn`，文案用 design D2 的固定文案；验证：smoke 断言调用形状（无 `triggerTurn`）与文案要点（token 数、阈值、两条路、交接摘要五项、不跳门禁）
- [x] 1.7 记账：只在真投递分支调 `logPolicyDecision`（`policy=subagent-context-guard` / `action=warn` / `reasonCode=context-high` / `target=<tokens>/<window>`）；验证：smoke 读临时 events.db，断言恰好一条且 payload 形状正确，所有未投递用例零条
- [x] 1.8 fail-open：处理器整体 try/catch，`getContextUsage` / `getEntries` / `sendMessage` / 记账任一抛异常都不向外抛；验证：smoke 用例「用量查询抛异常」「读历史抛异常」通过且不产生 steer

## 2. smoke 登记 → G1 G2

- [x] 2.1 新建 `.pi/extensions/tests/subagent-context-guard.smoke.cjs`：自带 `makePi()`（handlers 数组版）与 CHILD / MAIN ctx 字面量，ctx 带 `getContextUsage` / `getEntries` stub，临时目录自建自清；验证：§7 测试表 13 行全部有对应用例
- [x] 2.2 `run-harness-smoke.sh` 登记三处（esbuild 打包、执行、清理清单）；验证：`bash .pi/extensions/tests/run-harness-smoke.sh` 退出码 0

## 3. 配置与复盘报表 → G2

- [x] 3.1 `.pi/harness.json` 加 `"subagentContextGuardThresholdTokens": 300000`；验证：`node -e "console.log(require('./.pi/harness.json').subagentContextGuardThresholdTokens)"` 输出 `300000`
- [x] 3.2 `scripts/harness/harness-retro.sh` 的 `INFORMATIVE_REASONS` 加 `context-high`，并在注释里写明归情报型的理由（每会话至多一条，计数是长上下文子线程出现次数，不是提醒被无视）；验证：`bash scripts/harness/harness-retro.smoke.sh` 退出码 0

## 4. 文档 → G1 G2

- [x] 4.1 `docs/reference/harness/pi-extensions.md`：全景表在 `subagent-question-guard` 行后加 `subagent-context-guard` 一行（挂点 / 触发 / 只发一次三道闩 / fail-open / 记账），第 11 行扩展计数改为 14，并写明「升级 pi 后的复核办法」（低阈值派一个真实子线程，看转录里是否恰好一条）；验证：`grep -c 'subagent-context-guard' docs/reference/harness/pi-extensions.md` 不小于 1
- [x] 4.2 `.agents/skills/harness-facts/SKILL.md`：`policy.decision` 词汇表加 `subagent-context-guard → context-high`（warn，情报型），查询配方加一条按子线程回查的 SQL；验证：`grep -c 'context-high' .agents/skills/harness-facts/SKILL.md` 不小于 1
- [x] 4.3 `docs/reference/开发执行规范.md` §0.6「主线程纪律」交接摘要那条与 `AGENTS.md` 同条各补一句：子线程内部到阈值会被提醒一次，整条命只发一次（该条预言的轻量扩展已落地）；验证：两处都能 `grep` 到 `subagent-context-guard`

## 5. 真实探针 → G1 G2

- [x] 5.1 低阈值真实探针（隔离目录，不碰主仓 `.pi/harness.json`）：在临时目录复制扩展闭包 + `.pi/harness.json` 阈值设为 8000，先跑一个父会话（`pi --print`），再 `pi --fork` 造出带 `parentSession` 头的真子会话；子会话上下文 **10775 token**（阈值 8000，窗口 1000000）→ 子会话 jsonl 里 `customType=subagent-context-guard` 条目 **恰好 1 条**，探针账本 `policy.decision` **恰好 1 行**（`policy=subagent-context-guard` / `action=warn` / `reasonCode=context-high` / `target=10775/1000000`）；**再用 `--session` 继续同一子会话**跑一轮（上下文继续增长、仍有工具结果）→ 提醒条目仍是 **1 条**、账本仍是 **1 行**（不重发）。探针目录已自清
- [x] 5.2 探针副作用排查：全程在 `/tmp` 隔离目录，主仓 `.pi/harness.json` 阈值保持 300000 未动 → 不影响同机其他会话正在跑的子线程

## 6. review → G1 G2

- [x] 6.1 派 `code-review` 审实现与 spec 对照，重点：三道闩是否真生效、记账是否只在投递分支、fail-open 是否完整
- [x] 6.2 处置 review 发现并建 `review.md`（`bash scripts/harness/review-trace.sh openspec/changes/add-subagent-context-guard` 退出码 0）；R-1（design 口径回写）、R-2（版本号 1.7.0→1.8.0）、R-3（熔断额度改按会话计，机制已修）已处置；R-4（补两条 smoke）、R-5（retro smoke 补断言）、R-6（复核办法补一句）已派实现线程处置
- [x] 6.3 R-3/R-4/R-5 修复后复跑：`run-harness-smoke.sh` 24 例全绿、`harness-retro.smoke.sh` 134 例全绿（主线程独立复跑确认）

## 7. 归档 → G1 G2

- [x] 7.1 `bash scripts/harness/archive-readiness.sh add-subagent-context-guard` 全绿（十项全 ✓）
- [x] 7.2 `openspec archive add-subagent-context-guard --yes` 成功（归档为 `2026-12-10-add-subagent-context-guard`，main spec 落在 `openspec/specs/subagent-context-guard/spec.md`）
- [x] 7.3 `openspec validate --specs` 全过（170 passed / 0 failed）

## 8. 测试 → G1 G2

| 验证点 | 方法 | 期望 |
| --- | --- | --- |
| 子线程超阈值且有工具结果 | smoke：CHILD ctx、tokens=320000、toolResults 1 条 | 1 条 steer + 1 条 policy.decision |
| 连跑五轮仍超阈值 | smoke：同一会话连发 5 次 turn_end | 仍只有 1 条 steer、1 条记账 |
| 压缩后不重发 | smoke：历史含提醒条目与 compaction 条目 | 0 条 steer |
| 重新加载后不重发 | smoke：新建模块实例 + 历史含提醒条目 | 0 条 steer |
| 提醒没落盘不重发 | smoke：本进程已发但 `getEntries` 不含提醒 | 0 条 steer |
| 会话 id 每轮变 + 历史读不到 | smoke：sid 递增、`getEntries` 返回 undefined，连发 10 轮 | steer 总数 = 3 |
| run 结束释放熔断额度 | smoke：3 个会话各发一条后触发 `agent_end`，新会话再来 | 前 3 条 + 新会话 1 条 = 4 |
| 记账打不开仍投递 | smoke：cwd 指向不可写路径 | 1 条 steer、0 条记账、0 条 guard 警告 |
| 主线程 | smoke：MAIN ctx | 0 条 steer、0 条记账 |
| 拿不到会话 id | smoke：`getSessionId` 返回 undefined | 0 条 steer |
| 收工不打扰 | smoke：toolResults 为空 | 0 条 steer |
| 未超阈值 / token 不可得 | smoke：tokens=100000 / null | 0 条 steer |
| 小窗口按一半触发 | smoke：窗口 400000、配置 300000、tokens 250000 | 1 条 steer |
| 配置关闭 / 环境开关 | smoke：配置 0；env off | 0 条 steer；不注册监听 |
| 用量查询或读历史抛异常 | smoke：对应 stub 抛异常 | 不向外抛、handler 正常返回 |

## 9. 文档 → G1 G2

<!-- doc-impact: none(纯 pi harness 扩展、smoke 与复盘脚本白名单，无业务 flow / api / db 影响；改的是 harness 内部文档 pi-extensions.md、harness-facts skill、开发执行规范与 AGENTS.md 各一句) -->
<!-- doc-impact-excuse: flow=并发会话（rework-glass-panel-visual）的 front/app/** 改动被 edit.map 归属轨累积带入本 change；本 change 不碰 front/ 与 flow; standard=同源：docs/reference/standard/frontend/layout.md 属并发会话改动，本 change 只改 docs/reference/harness/pi-extensions.md 与 .agents/skills/harness-facts/SKILL.md -->

- `docs/reference/harness/pi-extensions.md` 全景表一行 + 计数 + 升级复核办法（4.1）
- `.agents/skills/harness-facts/SKILL.md` 词汇表与查询配方（4.2）
- `docs/reference/开发执行规范.md` §0.6「主线程纪律」与 `AGENTS.md` 同条各一句（4.3）

## 10. 验证 → G1 G2

- [x] 10.1 `bash .pi/extensions/tests/run-harness-smoke.sh` → 退出码 0，输出含 `subagent-context-guard` 通过行（24 例）
- [x] 10.2 `bash scripts/harness/harness-retro.smoke.sh` → 退出码 0（134 例）
- [x] 10.3 `bash scripts/harness/doc-impact.sh verify openspec/changes/add-subagent-context-guard` → 退出码 0（并发会话的 front/ 与 standard 域污染用 `doc-impact-excuse` 显式豁免留痕，理由写在 §9）
- [x] 10.4 `bash scripts/harness/check-standards.sh` → 本 change 相关零失败（全仓 411 通过 / 0 失败 / 1 警告，警告为存量域标记缺失）
- [x] 10.5 `openspec validate add-subagent-context-guard --strict` → 无 error
- [x] 10.6 `bash scripts/harness/archive-readiness.sh add-subagent-context-guard` → 全绿（⑩ 目标对账红项已修：review.md 的对账块改为解析器要求的 `- G<n>：到了` 纯格式）
- [x] 10.7 §5.1 真实探针记录：子会话 id `01a26084-b40b-742b-bb3a-f9d737c1c4a7` ／ 上下文 10775 token ／ 提醒条目数 **1** ／ 账本行数 **1** ／ 继续同一会话后再跑一轮仍是 **1 ／ 1**（不重发）
