<!-- complexity: medium -->
<!-- ui-impact: none -->
<!-- intent: pinned -->

## Why

I0 实测：前端全量 348 文件 759.5 s，其中用例自身执行只有 136 s，其余是每个文件单起 worker 并重新加载其模块闭包的固定开销。`app/features/tags` 分片 169 文件 307.4 s。标签控制台 80 个测试文件平均加载 53 个应用模块，BoardConsoleShell 家族 8 个文件共用装配、每个各加载 268 个模块（牵进 katex、marked、pinia、路由）。另有 4 个测试文件长期红（均已在欠账台账登记），每次全量白报错。体检（抽样 22% 用例）显示约七成用例在保护接口契约与行为，约两成贴实现写；本轮不删用例，只做三件可量化的小事。

## What Changes

- 修绿 4 个长期红的测试文件（测试环境初始化守卫、文案/选择器同步、stub 期望对齐），不改业务代码。
- 控制台家族测试：在装配层 mock 掉把 katex / marked / pinia 牵进来的叶组件（KaTeXRender、ArticlePreviewModal），需要真实行为的测试保持原样。
- BoardConsoleShell 8 个测试文件合并成 2 个（用例名集合不变），作为「少文件数」的试点。
- 规范补一条：前端测试文件的固定开销要有界（重模块在装配层 mock、同族测试共用文件），文档同步。
- 全部改动用 I0 的 fe-batch 小批对照量出改前改后秒数。

## Capabilities

### New Capabilities

无

### Modified Capabilities

- `test-infrastructure`：新增「前端测试文件固定开销有界」要求。

## Impact

- 代码：仅 `front/**/*.test.ts`、`front/vitest.setup.ts`、控制台测试装配文件、`docs/reference/standard/frontend/testing.md`。
- 行为：测试全量/分片耗时下降（幅度以实测为准）；测试结果更干净（4 个红变绿）；业务运行时零变化。
- 部署与数据：无变化，无需用户操作。
