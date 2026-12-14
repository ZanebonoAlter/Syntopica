<!-- intent: pinned -->
<!-- pinned 2026-12-14T05:45:12.981Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# remove-quota-gate · 用户意图

## 原话

- U1 「quota-gate 在省略 model 时查的是主会话的 provider（我这边是 GLM），而子线程实际跑的是各自 frontmatter 的模型——所以它拿 GLM 的额度去拦了一个根本不用 GLM 的 ui-review。这次我显式传了 frontmatter 里的全称绕过去（不是降级）。这值得作为 harness-retro 的改进项：门禁应该按被派发档位的 frontmatter 解析 provider
  这是我其中一个会话发现的问题，我觉得额度拦截这个在我用了降级派发后没啥用，可以考虑删掉了，避免乱七八糟的维护」（2026-12-14T05:27:05.017Z）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 拆掉派发前的额度预检，额度耗尽交还给 provider 返回的 429 兜底 | 派发子线程时不再被「额度不足」拦下，也不会为绕过门禁而多写 model 全称 | U1 |
| G2 | 消掉「扩展复刻 pi 模型解析链」这块必然随 pi 版本漂移的维护面 | 全仓再也搜不到 quota-gate | U1 |

## 不做

- N1 不换一个新的额度预检/剩余量查询来替代（U1）
- N2 不动降级链本身：`.pi/model-chains.json`、`.pi/agents/*.md` frontmatter 与「默认派发不写 model」纪律保持原样（U1）

## 来源

- `docs/research/quota-gate-provider-misresolution/explore-findings.md`（误拦根因 + events.db 开火数据）
