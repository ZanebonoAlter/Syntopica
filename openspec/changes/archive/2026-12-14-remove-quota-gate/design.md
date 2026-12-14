## Context

`quota-gate` 是 2026-08 落的派发前额度预检（`openspec/changes/archive/2026-08-02-agent-quota-gate`），机制见 `docs/reference/harness/pi-extensions.md` §派发额度门禁。它的判定入口在 `tool_call` 的 `Agent` 分支，provider 解析走 `resolveProvider()`——brief 省略 `model` 时取 `ctx.model.provider`（主会话）。

2026-11 之后派发纪律改成「默认不写 model，走 `.pi/agents/<档>.md` frontmatter」，两者从那时起就对不上。事实库数据（`.pi/harness/events.db`，2026-11-24 → 12-14）见 proposal 与 `docs/research/quota-gate-provider-misresolution/explore-findings.md`。

## Goals / Non-Goals

**Goals:**

- 去掉派发前的额度预检这个环节，让额度耗尽只由 provider 的 429 表达
- 全仓不再有指向已删扩展的活引用（代码/测试/文档/规格）

**Non-Goals:**

- 不改降级链（`.pi/model-chains.json`、frontmatter、「默认不写 model」纪律）
- 不改写历史事实库记录，不改 retro 的历史统计口径
- 不引入任何替代性的额度预检（哪怕更轻量的）

## Decisions

### D1. 整体删除，不做「修成按 frontmatter 解析」

- **结论**：删除 `.pi/extensions/quota-gate.ts` 与全部活引用；额度耗尽交还 provider 的 429，按既有降级链换 provider 重派。
- **落点**：任务 1.1
- **取舍**：被否方案是「按被派发档位 frontmatter 解析 provider」。否它的理由：那要求扩展复刻 pi 的整条模型解析链（派发参数 > frontmatter > `settings.subagents.defaultModel` > 父会话模型），而这一层在 pi 版本间已经在漂（`agentOverridesByProvider` 层从「生效」变成「零引用」只用了一个版本），维护杠杆比删掉更长；且它只省下一次 429 往返，收益对不上误拦与漂移成本。

### D2. 保留 `lib/failure-classify.ts` 的 `quota-block` 分类

- **结论**：`quota-block` 类目与其中文关键词表原样保留，只把注释与 fixture 里「quota-gate 拦截」的因果叙述改成「额度类错误文本」。
- **落点**：任务 2.4
- **取舍**：被否方案是连带删掉 `quota-block` 类目。否它的理由：provider 直接返回的 429 / 额度不足错误文本仍会命中这批关键词，类目与门禁存亡无关；删它会让子线程失败统计多出一批 unknown。

### D3. 保留 retro 的历史 policy 分支与 `harness-retro-loop` spec

- **结论**：`scripts/harness/harness-retro.sh` 里 `WHEN 'quota-gate' THEN …` 的催修时距分派分支、`harness-retro.smoke.sh` 的对应用例、`openspec/specs/harness-retro-loop/spec.md` 里「quota-gate 依赖换 provider」的举例全部保留。
- **落点**：任务 5.2
- **取舍**：被否方案是连历史统计口径一起删。否它的理由：事实库里的 24 条历史 `policy=quota-gate` 记录还在 30 天保留期内，归档窗口回看时这些样本需要按原口径分派解除信号；此时删分支会把历史样本算成「无解除信号」而污染中位数。

### D4. 规格改法：整能力手删主 spec + 混合条 REMOVED/ADDED 改名重写

- **结论**：`agent-quota-gate` **不写 delta**，直接手删 `openspec/specs/agent-quota-gate/`（`openspec archive` 自己要求「delete the spec by hand」）；`doc-impact-gate` 的 fail-open 条走 `## REMOVED Requirements`；`harness-fact-log` 的「策略裁决的统一记账」因含一处 quota-gate 场景，走 REMOVED + ADDED 改名为「策略裁决的统一记账与三层口径」重写，「子线程失败白名单」走 MODIFIED（场景名全部保留，只改 WHEN 文案）。
- **落点**：`openspec/changes/remove-quota-gate/specs/harness-fact-log/spec.md`
- **取舍**：被否方案有三个——①「MODIFIED 里直接删掉那条 quota-gate 场景」被 `openspec validate --strict` 拒（`omits scenario(s) the current spec still has`）；②同名 REMOVED + ADDED 被拒（`Requirement present in both ADDED and REMOVED`），故新条必须换名，按仓库先例（`2026-11-20-add-other-topics-to-context-rail`）改名重写；③「给 `agent-quota-gate` 留 6 条 REMOVED delta」也被 archive 拒两次（先报重建后零 requirement，手删后它把 delta 读成 create 再报零 requirement）——最终采用它自己给的迁移建议：手删主 spec、不留 delta。

### D5. 删除动作只清活引用，不动研究档与归档

- **结论**：`docs/research/**` 下的历史研究/复盘档、`openspec/changes/archive/**`、`.pi/subagents/baselines/**` 里的 quota-gate 文本一律保留。
- **落点**：任务 6.1
- **取舍**：无备选：这些是带时间戳的事实存档，改写等于篡改历史记录；需要在与实施对上号的地方补溯源链接，而不是抹掉原文。

## Risks / Trade-offs

- [额度真耗尽时多一次失败往返] → 由 provider 429 直接暴露，按 `.pi/model-chains.json` 换 provider 重派；单次往返成本远小于误拦一个不需要额度检查的派发
- [文档里「已退役」注记漏写，后人误以为是 bug] → 任务 4.2 要求在 `pi-extensions.md` 原位留退役注记并指向本 change
- [smoke 列表里漏删某处，CI 才炸] → 任务 7.1/7.5 以 grep 零命中 + 全套 smoke 收尾
- [历史样本被新口径污染] → D3 明确保留 retro 分支，任务 5.2 用 `harness-retro.smoke.sh` 兜住
