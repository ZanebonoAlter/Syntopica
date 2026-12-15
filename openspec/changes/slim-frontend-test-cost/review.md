# Review · slim-frontend-test-cost

日期：2026-12-15 · 审查人：主线程 · 范围：verify.md、`vitest.setup.ts`、`vitest.consoleStubs.ts`、harness diff、两个合并文件、4 个红文件的修法、testing.md 增量

## 结论：通过（无 High / Medium；2 条 Low 留档）

## 检查项

| 项 | 结论 |
| --- | --- |
| 业务代码零改动 | 改动清单只有 `*.test.ts`、`vitest.setup.ts`、harness、新建的 `console/vitest.consoleStubs.ts`、testing.md |
| 修红不改语义 | setup 只加 `typeof HTMLElement !== 'undefined'` 守卫；AppTooltip 对齐组件当前 props 映射（placement → content.side）；LaneTrendChart 同步文案；RailViewSwitch 改用 data-testid + 行为级断言（切回矩阵/留在关键事件视图），不是换个 class 名 |
| mock 不改被测语义 | 只桩 `KaTeXRender`（公式展开与排版由 `ArchiveMatchPopover.test.ts` 继续用真实实现覆盖）；harness 把 `boardKeyEvents` 的 mock 收敛为一处 hoisted `vi.fn` + `beforeEach` 重置，各 describe 行为不变 |
| 合并不丢用例、隔离充分 | 两个合并文件保留原 12 个顶层 describe（原 8 文件的层级原样），每个 describe 首行 `installShellTestHooks()` 注册 afterEach（卸载/清 body/media 复位）与 beforeEach（重置 mock）；全名及出现次数核对 `before 77 77 after 77 77 removed {} added {} equal True` |
| 验证 | 4 个红文件全绿；控制台目录 74 文件 1478 例全绿；三目录 79 文件 1513 例全绿；eslint 零告警 |
| 文档 | testing.md 新增「测试文件粒度与重模块」小节，数字与 I0 实测一致 |

## Low · 减重未测出提速（如实留档）

10 文件小批（其中只有 2 个控制台文件）改前 15.29 s → 改后 15.73 s，墙钟没有下降；该组本来就不含 268 模块闭包的 Shell 家族，桩 KaTeXRender 对它几乎无影响。合并试点 8 → 2 文件：墙钟 20.01 → 16.36 s（−18%），进程树 CPU 44.21 → 29.34 s（−34%），RSS 峰值 +76 MiB。CPU 下降说明转换/求值的工作量确实少了，但墙钟收益受「用例本体 22.5 s」限制。**不能把小批收益外推到全量**；分片级改后实测待安静窗口。

## Low · 合并文件偏大

`BoardConsoleShell.test.ts` 1686 行 / 69 例，10 个 describe 共用一套装配。可读性尚可（describe 标题即原文件名语义），后续若继续合并其它家族，建议一个文件不超过 ~10 个 describe，并在文件头保留「原文件 → describe」对照。
