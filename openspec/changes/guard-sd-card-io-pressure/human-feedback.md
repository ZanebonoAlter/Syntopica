# Human Feedback — guard-sd-card-io-pressure

> **定位**：记录用户在 change 生命周期内对产物（proposal/design/ui-design/原型/实现/文档）的反馈，作为本 change 修订依据；也是 harness-retro `--lifecycle` 体检卡「人类反馈段」的计量输入。人写给人的修订账本，不进 events.db（文件随 change 归档永久保存）。
> **消费方**：① 本 change 修订（条目 → 对应制品增量）；② harness-retro --lifecycle 计量（条数/归因分布/未处置数）；③ 归档对账（archive-readiness 顺带 feedback.sh verify——未处置条目提醒处置，不许静默丢）。
> **格式**（条目级契约，一行正则全解析）：条目标题行 `### FB-<N> <日期>【<类型>|<归因>】<标题>`；条目含状态行 `- **状态**：<状态>`。词表见 `bash scripts/harness/feedback.sh menu`。

## 反馈清单

### FB-1 2026-12-10【流程|process】建档时漏了非 schema 制品：intent.md 与 proposal 的 intent 标记、explore-findings.md、design 伪代码节，diagrams 档位误写 none；用户当场指出还缺制品

- **状态**：已消化
- **原文要点**：建档时漏了非 schema 制品：intent.md 与 proposal 的 intent 标记、explore-findings.md、design 伪代码节，diagrams 档位误写 none；用户当场指出还缺制品
- **已核实事实**：change 目录是手工 `mkdir` + `write` 建的，没走 `openspec new change`，所以没有机器摘抄 intent.md 的那一步；主线程只写了 schema DAG 里的 6 个制品（proposal / ui-design / specs / design / tasks + .openspec.yaml）和非 schema 的 stage.md。对照近 6 个归档 change 与 7 个活跃 change，人人都有的 `intent.md`、`explore-findings.md` 这里缺；`design.md` 缺 §13.4 强制的「核心逻辑（伪代码）」节；`diagrams` 写了 `none`，但这个 change 有硬顺序与回退分支，按「默认要画」应是 `full`。
- **影响面**：`intent-check.sh` 的 propose/chain/apply 三相（实测 propose 报了两条 `intent-verify-not-user-side`、chain 报 `intent-chain-unlinked`，均已修）；归档门禁⑧（diagrams-trace）与⑩（目标对账）；实现阶段的 `explore-findings.md` 注入。
- **后续动作**：已补：`intent.md`（G1/G2 + N1–N3 + U1–U3）、proposal 头部 `<!-- intent: pinned -->` 与 `<!-- diagrams: full(...) -->`、`design-diagram.md`（两张图）、`design.md`「核心逻辑（伪代码）」节（三段伪代码 + 边界）、`explore-findings.md`（7 条 pin_finding）、tasks 各节挂 `→ G1/G2`、`<!-- doc-impact: ... -->` 声明。三相已全绿。
