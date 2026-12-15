# slim-frontend-test-cost 验证（2026-12-15）

只改测试、装配和文档，不需要部署、配置或处理旧数据。4 个历史红文件均单跑通过。10 文件对照没有测出减重收益；Shell 合并同批 77 例节省墙钟 3.65 s、进程树 CPU 14.87 s。

## 修红

在 front 下分别执行 `pnpm test:unit <文件> --maxWorkers=2`（右轨在合并前单跑）。

```
✓ app/spa-loading-template.test.ts (3 tests) 4ms
✓ app/components/common/AppTooltip.test.ts (6 tests) 254ms
✓ app/features/tags/components/console/BoardConsoleShellRailViewSwitch.test.ts (6 tests) 981ms
✓ app/features/tags/components/console/LaneTrendChart.test.ts (12 tests) 95ms
```

- node 不再访问不存在的 HTMLElement；Tooltip 验证非默认方向落到 content.side，仍断言 delayDuration=0。趋势图同步「线索数」。
- 原用例名按契约保留「视图内部选中（点行头）」。现行 KeyEventTimelineView 明确行头只读、不再发 selectLane；通过 key-event-rowhead-10 点击，断言未发事件、选中泳道不变、视图和 URL 留在 events。

## 小批对照

树莓派，measure-verify.mjs，fe-batch / controlled，round 2026-12-14-b05，cwd front，--timeout-min 6，pnpm test:unit 文件列表 --maxWorkers=2。每次启动检查 1 分钟负载 < 2.5 且 D 状态 postgres 数为 0；各命令串行。新样本用 --evidence 指向临时目录，只在本页保留汇总。

| 样本 label | 用例 | 墙钟 s | 进程树 CPU s | 启动负载 | iowait |
| --- | ---: | ---: | ---: | ---: | ---: |
| fe-b10-tags-iso（既有基线） | 248 | 15.29 | 30.33 | — | — |
| slim-fe-b10-tags-after | 248 | 15.73 | 32.18 | 2.24 | 0.5% |
| slim-fe-b8-shell-before | 77 | 20.22 | 45.91 | 1.81 | 13.1% |
| slim-fe-b8-shell-before-quiet | 77 | 20.01 | 44.21 | 1.69 | 0.3% |
| slim-fe-b2-shell-after | 77 | 16.36 | 29.34 | 1.81 | 0.8% |

- 10 文件按 `docs/srs/architecture-evolution/i0-evidence/2026-12-14-b05/round/fe-b10-tags-iso.jsonl` 的 argv 原顺序，合并前复测，不替换文件。墙钟多 0.44 s、CPU 多 1.85 s。只有 ShellRepair 经过新增桩，不能据此宣称提速。
- harness 原本就有 ArticlePreviewModal 桩，保留 visible 和 close；新增 KaTeXRender 桩供 Shell、BoardArchiveView、ArchiveMatchPopover.relatedEvents 用。DEBUG=vite:transform 复核这三个入口（Shell 用 Repair）：48 例通过，有 Shell 和桩模块，无 KaTeXRender、ArticlePreviewModal、stores/、marked、pinia 转换记录。ArchiveMatchPopover.test.ts（展开公式）和 ArticlePreviewModal.test.ts（真实预览）不引入桩。
- 8 文件均已修红并加桩；首轮启动后磁盘等待升高，另取 quiet 与合并后比较。墙钟少 18.2%，CPU 少 33.6%；RSS 峰值从 1129.0 增至 1205.4 MiB。单轮小批，不外推分片或全量。

## 全名与隔离

合并后 `pnpm test:unit app/features/tags/components/console/BoardConsoleShell{,RailViewSwitch}.test.ts --maxWorkers=2 --reporter=json --outputFile=<临时目录>/after.json`。用 Python Counter 对比原始 `raw/fe-b8-shell-before2.vitest.json` 和新报告的 `testResults[].assertionResults[].fullName`（同时检查出现次数）：

```
before 77 77 after 77 77 removed {} added {} equal True
```

原 12 个 describe 各自注册 installShellTestHooks，重置路由、会话存储和 API 桩，卸载 wrapper、清 body、复位媒体状态。延迟路由和 pendingQuery 仅在 URL 套件内生效。

## 范围验证

- `bash scripts/harness/change-scope.sh` 命中前端；按本任务范围执行 `pnpm exec eslint`（9 个现存改动文件含 setup 和辅助模块），exit 0，无输出。限定路径 `git diff --check` 通过。
- 改动测试及 spa-loading-template、ArticlePreviewModal：8 文件，162 例通过，18.42 s。
- `pnpm test:unit app/features/tags/components/console --maxWorkers=2`：74 文件，1478 例通过，206.10 s。
- `pnpm test:unit app/features/tags/components/console app/components/common app/assets --maxWorkers=2`：79 文件，1513 例通过，207.86 s。
- 未跑 tags 分片、全量或构建。测试有 Node localStorage ExperimentalWarning，不影响退出码。

## git diff --stat

限定本次测试与规范路径，排除其他会话。未跟踪的 `vitest.consoleStubs.ts` 和本 change 目录不在 git diff 统计内。

```
 docs/reference/standard/frontend/testing.md        |    7 +
 front/app/components/common/AppTooltip.test.ts     |    5 +-
 .../ArchiveMatchPopover.relatedEvents.test.ts      |    1 +
 .../components/console/BoardArchiveView.test.ts    |    1 +
 .../console/BoardConsoleShell.integration.test.ts  |  764 ----------
 .../components/console/BoardConsoleShell.test.ts   | 1538 +++++++++++++++++++-
 .../console/BoardConsoleShellNavigation.test.ts    |  354 -----
 .../BoardConsoleShellRailViewSwitch.test.ts        |  117 +-
 .../BoardConsoleShellRailViewSwitchQuery.test.ts   |  124 --
 .../console/BoardConsoleShellRepair.test.ts        |   47 -
 .../console/BoardConsoleShellSelection.test.ts     |  237 ---
 .../console/BoardConsoleShellStates.test.ts        |  193 ---
 .../tags/components/console/LaneTrendChart.test.ts |    6 +-
 .../console/boardConsoleShellTestHarness.ts        |   22 +-
 front/vitest.setup.ts                              |    2 +-
 15 files changed, 1661 insertions(+), 1757 deletions(-)
```

## 主线程安静窗口对照（2026-12-15 10:05–10:13，load 1.0–2.0、iowait <1%、无 go test/postgres 等待）

改前版本 = `git archive bd9fff07 front` 导出到临时目录（`node_modules`、`.nuxt` 软链到主仓库），改后 = 工作树 522c565d；同机、`--maxWorkers=2`、measure-verify 样本 fe-batch / fe-shard。

| 组 | 文件 | 改前墙钟 / CPU | 改后墙钟 / CPU | 差 |
| --- | --- | --- | --- | --- |
| S1 减重组（原 10 文件去掉已合并的 BoardConsoleShellRepair） | 9 | 13.68 s / 26.00 s | 13.36 s / 25.88 s | −0.32 s（无差别；该组本就不拉 katex） |
| S2 Shell 家族 | 8 → 2 | 20.24 s / 45.09 s（含 1 红） | 16.72 s / 30.19 s（全绿） | −3.52 s（−17%）/ CPU −33% |
| tags 分片 | 169 → 163 | 307.41 s / 356.63 s（iowait 16.9%，被日常库任务污染，不可比） | 295.80 s / 353.38 s，3033 例全绿，iowait 0.6% | 干净改前缺；按每文件模型预期约 −3.5 s |

记录：`round/slimA2-before-s1.jsonl`、`slimA2-before-s2.jsonl`、`slimA1-after-s1.jsonl`、`slimA2-after-s2.jsonl`、`fe-tags-shard-after.jsonl`（均在本机证据目录）。

**结论**：合并试点的收益与模型一致——省的是每个文件的固定开销（约 0.6 s/文件/2 并发），6 个文件 ≈ 3.5 s；对 169 文件的分片只有 1% 量级。桩 KaTeXRender 对不含公式链的文件无影响。要让全量/分片明显变快，需要大幅减少文件数（169 → 几十）或降低单文件加载成本，而不是删用例。
