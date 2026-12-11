# 子线程实现档加一档 impl-medium（step-5，省额度）

<!-- ui-impact: none -->
<!-- complexity: simple -->
<!-- diagrams: none(档位是三行判据表，画图不增加信息) -->

## 起因

翻 harness 账本（`.pi/harness/events.db`，`kind='subagent.dispatch'`）：最近 400 条派发里 `impl-heavy` 21 次、`impl-light` 21 次——**一半实现走的是最贵的档**，但 brief 里绝大多数不是「错了会静默出错数据」的活：

- 「修 review R-1～R-4/R-6/R-7」「修复 review 的 R-1/3/4/5/6/7/9/10」——按意见批量修
- 「实现 Wave A / Wave B：loader 命令集求值 + 配置化分支接线」——按 spec 逐条落地
- 「3a 第一波 / 第二波」——多文件联动改造

这类活的共同点：**错了 lint / 测试立刻红**，不需要顶配模型也能做对；可丢给 `impl-light`（deepseek-flash 一类）又会因为跨文件推理弱而返工。于是「不上不下」的活全被抬到 heavy，顶级模型额度被吃光——这正是用户说的「最近的 impl 大部分都是 heavy，额度不太够用」。

## 改成什么

实现档从两档变三档，新增 `impl-medium`：

| 档 | 判据（错了一眼看不出来 → 往上抬） | 模型 |
| --- | --- | --- |
| `impl-heavy` | 事务 / 并发 / 状态机 / 数据迁移 / 跨模块不变量——错了会**静默**产生错数据 | 跟随 provider（不变） |
| `impl-medium`（新） | 多文件联动改动、按 spec 逐条落地、按 review 意见批量修——错了 lint / 测试立刻红 | 钉死 `step-5/step-5`，thinking `high` |
| `impl-light` | 文案 / 样式 / 字段 / 日志 / 单文件机械改 | 跟随 provider（不变） |

- **降级链**（用户拍板，只留一条下位）：`step-5/step-5` → `commandcode/deepseek/deepseek-v4.1-flash:max`；链耗尽照实报错，不静默改用链外模型。
- **heavy 的兼底档**（用户 2026-12-01 补充）：`impl-heavy` 的链也耗尽（额度用完）时，改派 `impl-medium` 接棒，**此时 thinking 必须提到 `max`**（派发时显式传 `model: step-5/step-5:max`）——这是 medium 的第二个用途，不只是一个省钱档。接棒时子线程按 heavy 标准自查静默错数据风险，风险高就停下来报回主线程。
- **钉死方式（修正）：靠 `.pi/agents/impl-medium.md` 的 frontmatter**（`model: step-5/step-5` + `thinking: high`）。`.pi/settings.json` 的 `agentOverrides` / `agentOverridesByProvider` 在当期 pi-web（0.20.0）里**没有任何代码引用**（review R-3 核实：整包零引用，三条派发样本全落 frontmatter），故本 change 不靠它——也刻意不给它新增条目，避免多一层看起来生效的配置。

## 不做什么

- 不改任何档名，不动 `ui-design` / `change-review`（`ui-design-gate` 白名单按档名匹配）。
- 不动 `UI_DISPATCH_ALLOWED_AGENTS`：原型许可期只放行只读档与 `ui-design`，三个 impl 档本就不在名单里，这是既有设计意图。
- 不做自动档位路由——谁派发谁判断；只把判据写进规范，供人和模型判断。
- 不改其它档的模型与降级链。
- 不清理 `.pi/settings.json` 里历史遗留的 `agentOverrides` 死配置（pre-existing，所有 provider 块 + change-review/ui-design 条目都一样没人读）——另起 change 收拾。

## 验收

- `.pi/agents/impl-medium.md` 存在，frontmatter 含 `name` / `description` / `tools` / `thinking`，且 `model: step-5/step-5`。
- `.pi/model-chains.json` 有 `impl-medium` 链，首项 `step-5/step-5`。
- `.pi/settings.json` **不**新增 `impl-medium` 条目（钉死靠 frontmatter；`agentOverrides` 未被运行时读取）。
- `AGENTS.md` / `docs/reference/开发执行规范.md` / `docs/reference/harness/pi-extensions.md` 三处档位表与判据一致。
- `router-discipline` 的提醒文案点名三档，对应 smoke 用例通过。
- spec `subagent-roles`：档位从「实现按复杂度二选一」改为「三选一 + 判据」。
