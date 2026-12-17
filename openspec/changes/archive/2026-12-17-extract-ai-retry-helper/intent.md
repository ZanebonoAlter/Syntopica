<!-- intent: pinned -->
<!-- pinned 2026-12-16T15:51:13.480Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# extract-ai-retry-helper · 用户意图

## 原话

- U1 「继续看B5吧」（2026-12-16T15:18:20.455Z）
- U2 「可以开B5a」（2026-12-16T15:37:00.459Z）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 抽出业务层「Chat 调用 + 重试预算 + 解析/校验回调」公共 helper，并迁移 dataenrichment 的 5 处可薄化调用（board_brief、board_interpret、board_investigation 假设、board_investigation 综合、orchestrator analyze）；每次尝试仍经 Router 逐次落审计，预算、稳定原因码、失败出口与快照字段不变 | 主线程把五个函数改后片段与测试输出给你看：循环样板消失只剩参数装配与校验回调，helper 与受影响包测试全绿 | U1、U2 |
| G2 | 未纳入的 AI 重试点（signal_detect、signal_compose、daily_report 两处 highlights、tagmanagement/entity）与 Embed/单次 Chat、airouter 内部降级与日志、schema/接口/前端/配置零变化 | 主线程把变更文件清单与未动清单搜给你看 | U1、U2 |

## 不做

- N1 不替换各域 JSON 解析器，不把 `ParseJSONResponse` 改成 `jsonutil.SanitizeLLMJSON`，不改变解析结果与重试触发集合（U1、U2）。
- N2 不强迁 signal_detect、signal_compose、daily_report highlights 两处（无净收益/状态化错误优先级/测试钩子改造成本大于收益）（U1、U2）。
- N3 不改 airouter 内部 provider 降级链、路由、日志/审计格式与 `openai_compatible.go` 中其它会话的未提交改动（U1、U2）。
- N4 不改数据表/迁移/API/前端/模型配置，不新增依赖；不顺手迁移 tagmanagement / entity 的重试循环（U1、U2）。

## 来源

无
