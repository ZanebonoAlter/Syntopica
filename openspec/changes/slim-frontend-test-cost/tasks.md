## 1. 修红 → G1

- [x] 1.1 `front/vitest.setup.ts`：对 `HTMLElement`（及其它 DOM 全局）加存在性守卫，使 `app/spa-loading-template.test.ts` 在 node 环境正常收集；验证：`cd front && pnpm test:unit app/spa-loading-template.test.ts --maxWorkers=2` 全绿。
- [x] 1.2 修 `app/components/common/AppTooltip.test.ts`（stub 期望与组件当前 props 对齐）、`app/features/tags/components/console/BoardConsoleShellRailViewSwitch.test.ts`（`.kev-row-head` 失效选择器改为稳定定位，行为级断言）、`LaneTrendChart.test.ts`（文案同步或改为不依赖具体文案的断言）；每个文件单跑全绿。不改业务代码。

## 2. 控制台家族减重 → G2

- [x] 2.1 在 `boardConsoleShellTestHarness.ts`（及必要的测试文件顶部）mock 掉叶组件 `KaTeXRender`、`ArticlePreviewModal`，使控制台家族测试的模块闭包不再牵进 katex / marked / pinia store；直接验证这两个组件的测试保持真实实现。验证：`pnpm test:unit app/features/tags/components/console --maxWorkers=2` 全绿。
- [x] 2.2 用 measure-verify（样本 fe-batch，round 2026-12-14-b05，label 前缀 `slim-fe-b10-`）对改前已测的同一组 10 个 tags 文件（见 brief）复测，记录墙钟与进程树 CPU，与改前 15.29 s / 30.33 s 对比写入 verify.md。

## 3. 合并试点 → G3

- [x] 3.1 把 `BoardConsoleShell`、`.integration`、`.Navigation`、`.Selection`、`.States`、`.Repair`、`.RailViewSwitch`、`.RailViewSwitchQuery` 8 个文件合并为 2 个（建议：`BoardConsoleShell.test.ts` = 装配/状态/选择/修复；`BoardConsoleShellRailViewSwitch.test.ts` = 右轨视图切换含 query），每个 describe 自带前置重置（卸载已挂载实例、清 body、重置 harness 状态），用例全名集合与合并前相等。
- [x] 3.2 对照：合并前先在安静窗口用 fe-batch 复测 8 个文件（改前两次因机器忙不可用：39.13 s / 25.82 s），合并后测 2 个文件，记录写入 verify.md。

## 4. 测试 → G1 G2 G3

- [x] 4.1 `cd front && pnpm exec eslint <改动文件> && pnpm test:unit <改动文件> --maxWorkers=2`；`pnpm test:unit app/features/tags/components/console app/components/common app/assets --maxWorkers=2` 全绿。

## 5. Review → G2 G3

- [x] 5.1 主线程聚焦 review：mock 是否改变了被测语义、合并后 describe 隔离是否充分、断言强度未降；意见处置后在 review.md 建账。

## 6. 文档 → G2

<!-- doc-impact: standard -->
- [x] 6.1 `docs/reference/standard/frontend/testing.md`：补「测试文件粒度与重模块」小节——每文件固定开销的事实（I0 数字）、叶组件在装配层 mock 的规则、同族文件合并原则、用例名集合相等的核对办法。

## 7. 验证 → G1 G2 G3

- [x] 7.1 verify.md 汇总：4 个红文件改后输出、fe-batch 对照表、合并前后用例名集合相等的核对输出、`git diff --stat`（只有测试/装配/文档文件）。
