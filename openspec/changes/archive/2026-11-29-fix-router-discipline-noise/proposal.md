# router-discipline：记账只在真正提醒时写，制品文件不算调试循环

<!-- ui-impact: none -->
<!-- diagrams: none(只调一个扩展的两处逻辑和补一个 smoke，没有流程、状态或数据结构变化) -->
<!-- constraint-domains: harness -->

## 起因

体检近 3 天的会话，`router-discipline` 在账本里记了 85 条 warn，看起来像「提醒了 85 次没人理」。回原始账本核对后发现不是。

**第一件事：账记的是「触发」，不是「提醒」。**

扩展源码里 `editWarned` 确实保证每会话只投递一条 steer 消息，但 `logPolicyDecision` 写在 `if` 块外面——streak 每涨一次就记一行。一个会话改 `design.md` 6 次，账本就 6 行，实际只提醒了 1 次。85 行里真实 steer 约 26 次。

**第二件事：一半以上的提醒是误报。**

按 steer 首条 target 分类：13 次是 openspec 制品（proposal / design / tasks / stage），4 次是 docs，3 次是 `.pi/settings.json` 这类配置。这些都是**主线程本来就该自己写**的文件。`tasks.md` 尤其冤——逐项打勾天然就是连续编辑同一个文件。

我自己在 11-28 05:02 写的豁免理由就是证据：「连续 edit 是逐项勾选 1.x/2.x/3.x 与同步验证命令，非调试循环」。当时就知道是误报，但每开一个新会话都要重新豁免一次。

真正的调试循环只有 3 次（`daily_report_lane_recall.go` 3 分钟内改两次、`daily_report_orchestrator.go`、一个前端 integration test）——这些提醒是对的。

## 改成什么

| 改动 | 位置 | 效果 |
| --- | --- | --- |
| 记账搬进 `if` | `router-discipline.ts` edit 分支 | 账本行数 = 真实 steer 次数，retro 的「软提醒失效」段不再虚高 |
| 制品路径不算 streak | 同上，`edit` 入口处 | `openspec/changes/**/*.md`、`docs/**/*.md`、`AGENTS.md`、`.pi/settings.json`、`.pi/model-chains.json` 的连续编辑不计数、不提醒、不记账 |

**排除边界要精确**：`openspec/changes/<name>/ui-prototype/` 是原型目录，主线程反复改它**才是**该派 `ui-design` 的信号——所以制品 glob 写成 `openspec/changes/<name>/**.md` 但排除 `ui-prototype/` 子树，html / css / js / md 一概不排除（review R-1 抓到：账本里真有 `ui-prototype/city-assembly-01/city-rules.md` 这种路径，第一版把它当制品排除了）。

**read 大文件的提醒不动**：读 `开发执行规范.md` 全文仍然是该派 explore 的信号，跟编辑制品是两回事。

## 为什么不是「持久化 editWarned」

查数据时还发现：`states` 是内存 Map，扩展重载就清空，所以 `01a21e09` 重载 4 次被提醒了 6 次。这违背「每会话一次」的设计意图，但我倾向**保持现状**：

- 改成按文件 hash 持久化会带来新问题——改 100 次也不提醒了
- 重载次数大多 1-4 次，重复提醒可接受
- 重复提醒的可见性靠账本 `session_id` 列直接查（`select session_id, count(*) ... group by 1`），不靠 retro——retro ④ 段只按 policy+reasonCode 聚合频次，没有 session 维度

## 顺手补的

ISS-06 归档时验收靠一次性探针，**smoke 没留下来**。这次补 `router-discipline.smoke.cjs`，把 ISS-06 的 6 条验收 + 本次 2 条新规则都做成永久断言。

## Impact

- `.pi/extensions/router-discipline.ts`：两处逻辑
- `.pi/extensions/tests/router-discipline.smoke.cjs`：新增
- `.pi/extensions/tests/run-harness-smoke.sh`：注册新 smoke
- `openspec/specs/router-discipline/spec.md`：两条 Requirement 的 Scenario 更新

## 部署后影响

- 用户可见：主线程写 proposal / tasks / docs 时不再看到「该派子线程」的提醒
- 需要操作：无（扩展下次会话启动自动加载）
- 旧数据：账本里已有的 85 条 warn 不改，retro 的窗口滚动后自然消失
