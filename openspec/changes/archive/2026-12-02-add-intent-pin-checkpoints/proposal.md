<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- intent: pinned -->
<!-- diagrams: full(四道检查点有先后顺序，用户原话还要从会话记录抄进 intent.md 再注回每一回合——数据从哪来、到哪去、哪一步拦，光看文字容易漏，画出来清楚) -->

## Why

最近两条任务线（harness 本地工作流通用化 5 个 change、桌面一键启动 S0/S1）都是同一个毛病：用户开头把要说的话都说清楚了，agent 做完拿「验收 N 项全过」来汇报，用户一看方向就不对，只好一次次纠偏。事实库对账（2026-11-29 → 12-01，详见 `docs/research/scope-drift/explore-findings.md`）：用户纠偏前烧掉约 8500 万 token，纠偏后真正要的活只用了约 1100 万；**5 个 change 的 proposal/design/tasks 里用户诉求用词命中 0 次，`smoke` 出现 97 次**——agent 的计划全落盘并被注入，用户的意图只存在于聊天里，一压缩（两会话各压缩 3 次）一隔夜（单轮 6 小时）就只剩 agent 自己的文件。

本 change 把用户原话变成和 `ui-impact` / `stage` 同级别的落盘制品 + 机检检查点：agent 自己对照、机器查形状，**不新增人工确认点**。

## What Changes

- **新制品 `openspec/changes/<name>/intent.md`**（非 schema 制品，性质同 `explore-findings.md` / `stage.md`），四段：
  - **原话区**：扩展从当前会话 jsonl 机器摘抄用户消息（逐字，带时间），agent 不可改写；
  - **目标区**：≤3 条 `G<n>`，每条必须引用原话编号，并写一个**用户侧**复核动作（不含命令/路径）；
  - **不做区**：`N<n>`，同样引用原话编号；
  - **来源**：根因调查写无；链式开工（做完 A 发现 B）必须写「来自 `<change>` 的 `G<n>`」。
- **proposal 头新增标记 `<!-- intent: pinned -->`**，与 `ui-impact` 同排。
- **注入**：目标区 + 不做区（≤6 行）进 constraint-injection **稳定层、全阶段都带**（现在 explore-findings 只在 implement/review 注入）；注入成功记 `intent.read`（同 `pin.read` 口径）。
- **`pin_finding` 新增 `goal` 参数**（`G<n>` / `none`）：标 `none` 的 pin 在注入时带「不进 tasks」标签，explore 的耦合清单不再自动等于任务清单。
- **四道检查点（全部查形状，不问用户）**，裁决记 `policy.decision`（policy = `intent-gate`）：
  1. **建档**（apply 入口 + 归档都查）：文件在、≥1 条原话、每条目标引用了原话、复核字段不含命令或路径；
  2. **tasks**：tasks.md 每个任务节标题带 `→ G<n>`，没有目标编号的节 apply 入口 block；
  3. **开链**：新 change 的「来源」指不到现有 change 的某条 G → block；
  4. **归档**：review.md 或 verify 节有「目标对账」块，每条 G 标「到了 / 没到」；「没到」且无理由行 → block。
- **回报口径**：完工汇报第一屏固定「目标 → 到了/没到 → 多做了什么」三行（规范条目，不做门禁）。
- **唯一的用户触点**：原话本身有歧义、agent 写不出目标时，`ask_user_question` 二选一问一次。
- **legacy 处理**：本 change 归档前已建档的 active change 视为 legacy——检查点①④降为 warn 一次并提示补齐，不 block；之后新建的 change 一律 block。**BREAKING**（对 pi-harness 消费方）：没有 `intent.md` 的新 change 走不到 apply。

## Capabilities

### New Capabilities

- `change-intent-pin`: `intent.md` 制品契约（四段 + 标记符）、原话机器摘抄、稳定层全阶段注入、四道检查点及其裁决码与 legacy 降级规则。

### Modified Capabilities

- `constraint-injection`: `pin_finding` 新增 `goal` 参数与无目标 pin 的「不进 tasks」注入标签；稳定层新增 intent 块（全阶段）。
- `harness-fact-log`: 新增 `intent.read` 记账与 `intent-gate` 的 `policy.decision` 裁决码。
- `archive-readiness`: 聚合自查清单新增「目标对账」检查项。

## Impact

- **代码落点：项目内**（用户 2026-11-30→12-01 决定不再维护 pi-harness 独立包，见 `intent.md` U5/N2）：`.pi/extensions/`（`constraint-injection.ts` pin 工具参数与稳定层 intent 块、`harness-telemetry.ts` 会话 jsonl 摘抄、`spec-gate.ts` 检查点①④、`lib/intent.ts`、`harness-log.ts` 记账）、`scripts/harness/intent-check.sh`（四道检查单一事实源，apply 入口与 archive-readiness 共用）、`.pi/extensions/tests/` 一个 smoke。**前置**：`bring-harness-back-in-repo` 先归档（它负责把 harness 搬回项目内）；它的 tasks 落点在本 change 建档时写的 pi-harness 路径，前置归档后改为项目内路径。
- **Syntopica 文档**：`开发执行规范.md` §0.6 步骤 1/2（建档先落 intent.md、tasks 节标目标编号）与 §13.1（头部声明加 `intent`）、`standard/shared/doc-authoring.md`（注册点 + 回报三行口径）、`harness/pi-extensions.md`（机制全景表）。
- **openspec skill 文案**：`openspec-new-change` / `openspec-propose` 建档步骤加「先写 intent.md」；`openspec-apply-change` 第一步加 `intent-check.sh`。
- **不做**（见 `intent.md` N1）：shell 通道绕门禁、记账绑定串台、阶段标记自动跟随派发——另开 change。
