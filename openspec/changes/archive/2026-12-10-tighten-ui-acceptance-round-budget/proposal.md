<!-- complexity: complex -->
<!-- ui-impact: none -->
<!-- intent: pinned -->
<!-- diagrams: none(只改一个只读对账脚本的解析分支和几段规范文字，执行还是「读报告、打印、退出」一条直线，没有表结构也没有状态迁移，画出来跟现在一个样) -->

## Why

实机 UI 验收太贵：**一轮 ≈1 小时，一个 change 要 5–10 轮**。这不是某一步慢，是任务形状决定的（2026-12-09 查 `.pi/harness/events.db` 得出）：

- **轮内成本 = 步数 × 每步 ~10-12 秒**。按子会话步数分桶：20–59 步中位 7 分钟、60–119 步中位 14 分钟、≥120 步中位 **36 分钟**（p90 到 1 小时）。验收类任务天然 ≥120 步：12 项 A-1…A-12 × 双视口 × 双主题 = 24–48 张截图，一张图 1–2 步，光证据采集就 50–90 步。
- 典型样本（`rework-home-dock-visual-first` 12-09 12:33「第九轮：现代化实机验收 A1–A12」）：**54 分钟 / 1 轮 / 160 步 / 159 次工具调用 / 输出 76.8k token / 输入 169k token**。用「工具 ≤5 次的子会话」做纯生成锚点（2717 out-tok/min）折算，约 28 分钟是模型自己写（含报告与修复代码），约 26 分钟是 159 次工具调用（截图/读图/编辑/构建）——两段串行，没有并行窗口。
- **轮数多是第二个乘数**。同一个 change 一天跑了 10 轮验收（12-08 14:54 → 12-09 13:46，子会话净时间 181 分钟），因为每修一处就按全量 A-1…A-12 重拍，描述里 4 轮带「终版截图」。全库口径：`终版` 8 次、`重拍/补拍` 14 次、`复验` 22 次；验收轮数 top 是 dock 10 轮、home-pipeline-status 8 轮、scene-flow-and-art 6 轮。
- 排除项：门禁不是原因（`pnpm lint` 中位 3.4s、`go build` 17.7s，子会话走 `child-session` bypass 零 `gate.check`）；上下文膨胀也不是（按 input 规模分桶的区间吞吐非单调：`<40k` 1131、`40-80k` 1686、`80-120k` 2248、`>=120k` 1847 out-tok/min）。

现有规范只管「证据齐不齐」（[`ui-verification-trace-gate`](spec.md)：条目格式 + 截图存在性），**没有任何东西约束「一轮多大」、「证据怎么采」、「修完复验多少」**——于是每一轮都自动长到 160 步、每一修都触发全量重拍。

## What Changes

- **单轮验收预算（硬约束，写进规范与 brief 模板）**：一轮实机验收 = 一个子线程会话，MUST 以「步数或时长先到者」为界停手——**≤60 步 且 ≤25 分钟**；到界必须停手并输出「已完成项 / 剩余项 / 下一批计划」，禁止在同一轮里继续堆。依据：60 步是 7 分钟档的上沿，跨过去就是 14 分钟 → 36 分钟的台阶。
- **证据批量采集（一次会话取完，一项一图）**：一条 `agent-browser` 会话内循环采完本轮全部判据图（项 × 视口），MUST NOT 一项一次往返；每轮截图数 = 判据项数 + 1 全量抽检，MUST NOT 重复拍同形证据。**读图收敛**：只对「判定依赖视觉」的判据图读图判读，其余只落盘并在 report 里引用文件名（`read` 是全库最大输出源：450 次 spill、均 45KB）。
- **增量复验最小集（新增）**：修复后的复验轮 MUST 声明 `mode: delta`，只重拍受影响的 A 项（由修复触及文件 → 组件 → A-N 映射推导）＋ ≥1 张同视口全量抽检；禁止默认全量重拍。全量重拍只允许 `mode: full` 且 MUST 写明理由（如页面版式档位调整、区块层级重排）。
- **收口判据**：`mode: full` 的终版轮 MUST 说明收敛依据——连续一轮 delta 无新增 `fail` 项；否则先把 delta 跑绿再出终版。
- **轮次账进 `ui-verification/report.md`**：每轮一个 `### R-<N>` 块（`mode` / `items` / `parent` / 预算声明 / 截图清单），与既有 `### A-<N>` 判定条目并存；`scripts/harness/ui-verification-trace.sh` 增加**格式与存在性**对账（delta 轮必须有 `parent` 与 `items`、点名的截图存在），不判主观对错。
- **派发 brief 模板同步**：`.pi/agents/impl-light.md`（取证轮）与 `.pi/agents/ui-review.md`（只读证据、不重拍）写明预算、批量取证与增量复验三条，避免靠主线程每次口述。

## Capabilities

### New Capabilities

- `ui-acceptance-round-budget`: 实机验收轮的成本约束——单轮步数/时长预算与停手汇报、证据批量采集与读图收敛、增量复验最小集与终版收口判据、report.md 轮次账语义。

### Modified Capabilities

- `ui-verification-trace-gate`: `scripts/harness/ui-verification-trace.sh` 除既有条目/截图对账外，MUST 对账轮次账（`### R-<N>` 块存在性、`mode` 合法值、delta 轮的 `parent`/`items` 完整性、轮次点名截图存在性）；缺轮次账的 major change 按既有 fail-open 兼容策略处理（见 design D3）。

## Impact

- **规范/文档**：`docs/reference/开发执行规范.md` §5.3（新增「验收轮预算与增量复验」小节，修「取证留痕」）、`docs/reference/standard/frontend/testing.md`（指向新节）。
- **harness**：`scripts/harness/ui-verification-trace.sh` + `.smoke.sh`（轮次账对账用例）；`.pi/agents/impl-light.md`、`.pi/agents/ui-review.md`（brief 模板）。
- **规格**：新增 `openspec/specs/ui-acceptance-round-budget/`；改 `openspec/specs/ui-verification-trace-gate/`。
- **不碰**：前端组件/产品代码、后端、数据库、部署脚本、`.pi/extensions/` 门禁逻辑（不新增扩展、不改 `quality-gate` 的 bypass 行为）。
- **部署后影响**：无用户可见变化；对开发者是「一轮验收更短、更多轮 delta」。旧 change 不受影响（存量 report.md 无轮次账走 fail-open，见 design D3）。
