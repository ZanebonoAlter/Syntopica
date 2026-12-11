<!-- intent: pinned -->
<!-- pinned 2026-12-06T12:08:10.153Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# rework-home-scene-flow-and-art · 用户意图

## 原话

- U1 「<skill name="openspec-explore" location="/home/zanebono/software/Syntopica/.agents/skills/openspec-explore/SKILL.md">
  References are relative to /home/zanebono/software/Syntopica/.agents/skills/openspec-explore.
  
  Enter explore mode. Think deeply. Visualize freely. Follow the conversation wherever it」（2026-12-06T10:41:36.175Z，原文 23582 字，截前 300 字）
- U2 「补充一个，地图周边建模越建越粗糙，包括主题运行的物件很多是方块、道路就像一张纸，我觉得美术这块也可以考虑优化作为任务」（2026-12-06T10:44:34.567Z）
- U3 「可以用mermaid和pi-tic-tac-toe向我表述」（2026-12-06T10:56:02.331Z）
- U4 「一半没问题，日报那个还得考虑队列未清零的情况延迟，美术资源限制是基于树莓派的，实际我是 Windows 看，不用太担心资源问题」（2026-12-06T11:49:03.320Z）
- U5 「可以先开 a」（2026-12-06T12:07:15.609Z）
- U6 「b 也开了，风格后续定」（2026-12-06T12:07:47.019Z）

## 目标

<!-- 示例行：| G1 | 一句话目标 | 你亲自能做的复核动作（不写命令、路径、反引号） | U1 | 最多三条，每条引用至少一个已存在的 U<n> -->
| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 地图能看出业务在转：该动的站按真实节奏动，卡住的站真的停下来（机构冻住、灯灭），一眼看出哪儿停 | 把分析一暂停，对应车间的机器停、灯灭；打标在跑时压头节奏跟着完成数变；不看徽章就能指出停在哪站 | U1 |
| G2 | 周边建模不再粗糙：道路有厚度、树不是方块叠、建筑有窗洞和檐口 | 默认机位下道路看得出路基和路缘，近景找不到双方块树，窗有进深 | U2 |
| G3 | 预算按实际观看端（Windows 4K）定，不再被树莓派时代的旧禁令卡住 | Windows 上 4K 默认机位流畅；旧「不许按站拆、不许改材质、不许加光晕」不再出现在本 change 的约束里 | U4 |

## 不做

- N1 不动前景坞、顶栏与页面信息架构（归 `rework-home-flow-status`）（U1 U5）
- N2 风格方向（纸模还是带光照材质）不在 proposal 里预设，design 阶段定（U6）
- N3 不新开端点、不新开轮询；速率用两次轮询之间的增量算
- N4 不做手机端地图、不改 14 步指引

## 来源

- 无（本 change 是根因调查 + 新 rework，不是接续别的 change 的目标；探路事实见 `proposal.md`「Why」引用的 `docs/research/home-pipeline-flow-status/explore-findings.md`）
