<!-- intent: pinned -->
<!-- pinned 2026-12-06T12:07:46.845Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# rework-home-flow-status · 用户意图

## 原话

- U1 「<skill name="openspec-explore" location="/home/zanebono/software/Syntopica/.agents/skills/openspec-explore/SKILL.md">
  References are relative to /home/zanebono/software/Syntopica/.agents/skills/openspec-explore.
  
  Enter explore mode. Think deeply. Visualize freely. Follow the conversation wherever it」（2026-12-06T10:41:36.175Z，原文 23582 字，截前 300 字）
- U2 「补充一个，地图周边建模越建越粗糙，包括主题运行的物件很多是方块、道路就像一张纸，我觉得美术这块也可以考虑优化作为任务」（2026-12-06T10:44:34.567Z）
- U3 「可以用mermaid和pi-tic-tac-toe向我表述」（2026-12-06T10:56:02.331Z）
- U4 「一半没问题，日报那个还得考虑队列未清零的情况延迟，美术资源限制是基于树莓派的，实际我是 Windows 看，不用太担心资源问题」（2026-12-06T11:49:03.320Z）
- U5 「可以先开 a」（2026-12-06T12:07:15.609Z）

## 目标

<!-- 示例行：| G1 | 一句话目标 | 你亲自能做的复核动作（不写命令、路径、反引号） | U1 | 最多三条，每条引用至少一个已存在的 U<n> -->
| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 首页不再把正常当异常：几个源报错、日报没到点都不算「卡住」；只有某段真断了（今天没产出或引擎接不了活）且说得出原因才亮灯 | 下午打开首页，几个源报错、日报没到点时顶栏显示全线正常，「下一步」不再写「卡在文章」 | U1 U4 |
| G2 | 四个阶段面板一眼给结论：每段一句判词、一个图表（进度条为主）、谁在推、一个动作；打标两条队列各一条进度条带模型名，没配就换成配置按钮 | 不读数字就能说出每段是在流、关注还是卡住；打标面板看得到两条进度条和各自模型，没配模型时能直接点到配置 | U1 U4 |
| G3 | 日报按日程走：到点后等队列清空、兜底强制生成都不算异常，跑失败或过了兜底还没出才亮灯 | 出报时刻前显示「今晚几点出报」；到点后队列有活显示「等打标清空再出报」；只有跑失败才亮灯 | U4 |

## 不做

- N1 不碰三维场景，地图停机与节奏归 `rework-home-scene-flow-and-art`（U1 U5）
- N2 不新增端点、不新开轮询，只用轮询里已有的字段
- N3 不改后端口径：源报错是粘滞标记、失败数是终态——只改「怎么解释」，不改「怎么记」
- N4 不用纯文字堆数字：每个阶段面板至少一个图表，进度条为主（U1；用户 2026-12-06 重申「纯用文字是大忌」）

## 来源

无

> 探路依据（非接续来源）：`docs/research/home-pipeline-flow-status/explore-findings.md`（2026-12-06 三路探路：判定链、数据口径、场景钩子、美术现状）；本 change 不接续任何旧 change 的目标编号。
