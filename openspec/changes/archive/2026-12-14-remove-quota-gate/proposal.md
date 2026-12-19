<!-- intent: pinned -->
<!-- complexity: simple -->
<!-- ui-impact: none -->
<!-- diagrams: none(纯删除动作：删一个扩展 + 清引用，没有分支判定或数据流可以画，图不会比清单多信息) -->
<!-- constraint-domains: 无（纯工具链） -->

## Why

`.pi/extensions/quota-gate.ts` 在 brief 省略 `model` 时用**主会话** provider 判定额度，而子线程实际跑的是 `.pi/agents/<档>.md` frontmatter 的模型。现行纪律恰恰是「默认派发不写 model」——所以它**判错是常态、判对是例外**：主会话 GLM 额度低时，它会拦掉一个根本不跑 GLM 的 ui-review，逼人为了让门禁放过而显式写 model 全称（2026-12-14 实测）。

数据也不支持它：`.pi/harness/events.db` 里 quota-gate 累计只开火 24 次（同期派发 1040 次），**全部打在 `zai-coding-cn` 一个 provider 上**（`kimi-coding` 适配器一次没中过），其中 22 次同会话 15 分钟内再无任何派发——它的实际效果主要是「让派发被放弃」，而不是「把派发改到有额度的 provider」。而且 `policy.decision` 只记解析出的 provider、不记该档位实际会用的 model，**假阳性率连事后回溯都算不出来**。

修它的代价还更大：要复刻 pi 的整条解析链（派发参数 > frontmatter > settings defaultModel > 父会话模型），而这一层在 pi 版本间已经在漂（`agentOverridesByProvider` 层变成零引用）。额度耗尽的真实信号由 provider 自己返回 429 兜底——门禁省下的只是一次往返，却要拿误拦和一份必然过期的内部逻辑复刻来换。删掉。

## What Changes

- **删除扩展**：`.pi/extensions/quota-gate.ts`（509 行，2 个适配器 + 缓存/in-flight/阈值/env 覆盖全套）
- **清 smoke 载体**：`run-harness-smoke.sh` 的 bundle 步骤、`policy-decision.smoke.cjs` 的 quota-gate 行为节、`harness-log.smoke.cjs` 的样例 payload
- **保留** `lib/failure-classify.ts` 的 `quota-block` 分类（provider 429 的中文错误文本仍会命中它，与门禁存亡无关），只清掉把它说成「quota-gate reason」的注释；`failure-classify.smoke.cjs` 的 fixture 同步改写为「额度类错误文本」而非「quota-gate 拦截文本」
- **清文档与规则**：`AGENTS.md` 扩展清单与「日常配合四点」②、`harness/pi-extensions.md`（扩展表 + 整个「派发额度门禁」节）、`开发执行规范.md`（额度门禁纪律 + 门禁机制 + 记账枚举）、`harness-facts` / `harness-retro` skill 的 reasonCode 表与解除信号口径
- **清 spec**：整能力删除 `agent-quota-gate`；`harness-fact-log` 去掉 quota-gate 的记账义务与场景；`doc-impact-gate` 删除 fail-open 落盘条；`harness-retro-loop` 的解除信号举例去掉 quota-gate
- **不动历史账**：events.db 里已有的 24 条 `policy.decision(policy=quota-gate)` 与 `harness-retro.sh` 里按 policy 分派的 SQL 分支保留——归档窗口回看历史数据时仍要能算，且冒烟用例断言着该行为

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `harness-fact-log`: 「策略裁决的统一记账」去掉 quota-gate 的 SHALL 义务与「quota-gate 阻断与 fail-open 被区分」场景；「子线程失败白名单」的 `quota-block` 场景改写为不依赖 quota-gate 的额度类错误
- `doc-impact-gate`: 删除「quota-gate fail-open 落盘可观测」

`agent-quota-gate` 整能力退役不写 delta：`openspec archive` 拒绝把能力删成零 requirement，要求「手删主 spec」（实测两次：留 delta 时它把自己读成 create 再报空 spec）。所以 `openspec/specs/agent-quota-gate/` 目录已随本次实现手删，退役记录在本 proposal + design D4 + 归档目录里。

`harness-retro-loop` 不动：它那句「quota-gate 依赖换 provider」是**历史账本的分派口径**（事实库里 24 条历史记录还在保留期内），删举例会让归档窗口回看时这些样本算成「无解除信号」，反而污染中位数。详见 design D3。

## Impact

- **代码**：`.pi/extensions/quota-gate.ts`（删）、`.pi/extensions/tests/{run-harness-smoke.sh,policy-decision.smoke.cjs,harness-log.smoke.cjs,failure-classify.smoke.cjs}`、`.pi/extensions/{spec-gate,ui-design-gate,test-scope-guard}.ts` 与 `lib/{policy-decision,harness-log}.ts` 里「同 quota-gate」的注释指代
- **文档**：`AGENTS.md`、`docs/reference/harness/pi-extensions.md`、`docs/reference/开发执行规范.md`、`.agents/skills/{harness-facts,harness-retro}/SKILL.md`
- **规格**：`openspec/specs/agent-quota-gate/`（整能力退役）、`harness-fact-log`、`doc-impact-gate`、`harness-retro-loop`
- **不动**：`.pi/model-chains.json`、`.pi/agents/*.md` frontmatter、「默认派发不写 model」纪律、`scripts/harness/harness-retro.sh` 的历史统计分支、`docs/research/` 下的历史研究档

## 部署后影响与需要的操作

- **用户可见行为变化**：派发子线程时不再有「额度不足，已阻断」这类前置拦截。GLM/其它 provider 额度真耗尽时，会在派发后由 provider 返回 429 错误——照既有降级链换下一个模型重派即可，行为与 2026-11 之前一致。
- **需要用户手动做的事**：无。不再需要为了「让 quota-gate 判对」而在 brief 里显式写 model 全称；`QUOTA_GATE_*` 环境变量若曾设置，失效且可删除。
- **旧数据**：events.db 里 24 条历史 `policy=quota-gate` 记录原样保留，`harness-retro` 的历史窗口统计不受影响；之后不再产生新记录。
