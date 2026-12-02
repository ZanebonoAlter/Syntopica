<!-- intent: pinned -->
<!-- pinned 2026-12-02T01:55:22.340Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# move-intent-block-to-dynamic-layer · 用户意图

## 原话

- U1 「每个阶段都能看见：system prompt 里固定一块「🎯 用户意图」，只有目标和边界，不放你的原话正文（不烧上下文
  这不是互相矛盾吗，为啥都放到prompt里了」（2026-12-02T01:52:26.551Z）
- U2 「放到system上下文最大的问题就是，注入的时候会使缓存失效，这个是最大的问题！」（2026-12-02T01:53:24.693Z）
- U3 「我现在reload了」（2026-12-02T01:55:08.514Z）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 意图块不再进 system prompt，prompt 缓存不被它拖累 | 新开一个会话问 agent「我这轮要你干什么」，它答得上来，而会话开头那段 system prompt 里已经没有意图表格 | U2 |
| G2 | 压缩或隔夜之后，目标仍会重新回到 agent 眼前 | 让 agent 压缩一次对话，再问它记不记得你的目标 | U1 |

## 不做

- N1 不改 intent.md 的四段 grammar、四道检查和 `intent-gate` 裁决（上个 change 已定，本次只换送达通道）
- N2 不新增人工确认点；只有原话确有歧义时问一次
- N3 不为省 token 而把目标裁到看不见（动态层要保证送达一次且压缩后能补）

## 来源

来自 `add-intent-pin-checkpoints` 的 `G1`（原话落盘且全程可见；本次改的是「怎么送达」）。
