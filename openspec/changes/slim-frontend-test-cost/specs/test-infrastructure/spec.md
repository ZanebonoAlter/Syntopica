## ADDED Requirements

### Requirement: 前端测试文件的固定开销有界

前端测试 SHALL NOT 让每个测试文件无谓地加载与其被测行为无关的重模块：把 katex、marked、pinia store、三维库等牵进来的叶组件 MUST 在测试装配层 mock，除非该测试本身验证这些叶组件；同一被测组件家族的多个小文件 SHOULD 合并为少量文件。合并前后用例名的集合 MUST 相等，断言强度 MUST NOT 降低。测试环境初始化（`vitest.setup.ts`）MUST 在缺少 DOM 全局（node 环境）时安全执行。

#### Scenario: 合并不丢用例

- **WHEN** 把 BoardConsoleShell 家族 8 个测试文件合并为 2 个
- **THEN** 改前改后 vitest 报告的用例全名集合相等、全部通过

#### Scenario: 叶组件 mock 不改变被测行为

- **WHEN** 控制台装配层 mock 掉 KaTeXRender 与 ArticlePreviewModal
- **THEN** 原有用例全部通过；直接验证这两个组件的测试文件仍加载真实实现并通过

#### Scenario: node 环境下初始化不崩

- **WHEN** 以 `@vitest-environment node` 运行不依赖 DOM 的测试
- **THEN** `vitest.setup.ts` 不抛 `HTMLElement is not defined`，用例正常收集

#### Scenario: 成本对照留痕

- **WHEN** 改动完成
- **THEN** verify.md 记录同口径 fe-batch（同机器、`--maxWorkers=2`、相同样本文件或合并后文件）的改前改后墙钟与进程树 CPU
