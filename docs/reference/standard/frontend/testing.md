# 前端测试（Vitest + Playwright）

<!--
doc-impact-applies: .test.ts, .spec.ts, front/tests/ | section=单元测试（Vitest）
-->

> **权威源**：本文件是前端测试约定的唯一权威。运行门禁见《开发执行规范》§5.1。

## 用例设计（测什么）

> 测什么 / 测到什么程度 / 验收措辞的权威源是 [`standard/shared/test-design.md`](../shared/test-design.md)（API 主线与真实 Bug 回归，跨前后端）。本节只列前端分层判据速查：

| 故事性质 | 层 | 载体 |
| --- | --- | --- |
| 纯逻辑 | 函数单测 | `*.test.ts`（纯函数） |
| 组件行为（单页内逻辑） | 组件测试 | Vitest + happy-dom |
| **完整交互故事（多步导航/表单流/前后端联动）** | **agent-browser 端到端** | 无头驱动真实浏览器走主链路（涉及前端交互流程的 change 主链路至少一个 agent-browser 落点或「人工」豁免）；视觉验证派 k3 子代理截图 |

## 套件总览

| 套件 | 框架 | 位置 | 环境 |
|------|------|------|------|
| 单元测试 | Vitest + Vue Test Utils | `front/app/**/*.test.ts` | happy-dom |
| E2E 测试 | Playwright | `front/tests/e2e/*.spec.ts` | Chromium（真实浏览器） |

## 单元测试（Vitest）

- 配置文件：`front/vitest.config.ts`（使用 `happy-dom`，**不需要真实浏览器**）
- 测试文件与源文件**同目录**，命名 `*.test.ts`（如 `app/utils/foo.test.ts`）
- `front/tests/e2e/` 通过 `vitest.config.ts` 排除在 Vitest 之外
- 使用 `describe`/`it` 块，描述行为而非实现：

```typescript
import { describe, expect, it } from 'vitest'
import { myFunction } from './myFunction'

describe('myFunction', () => {
  it('does the expected thing', () => {
    expect(myFunction('input')).toBe('expected')
  })
})
```

运行：

```bash
cd front
pnpm test:unit                                            # 全部（⚠️ 树莓派本机不做，见下方红线）
pnpm test:unit app/utils/articleContentSource.test.ts     # 单文件
pnpm test:unit app/utils/articleContentSource.test.ts -t "prefers firecrawl"  # 按名称
```

> 🔴 **不要写 `pnpm test:unit -- <参数>`**（2026-09-17 摸底实测，3 次复现）：`--` 会被 vitest 当位置参数**吞掉**，filter 与 `--maxWorkers=2` **一起失效**、静默跑成全量（例：`pnpm test:unit -- app/features/tags/components` 实际跑了全量 100 个文件）——正是下方 load-106 事故的引信。参数直接跟在脚本名后即可（`pnpm test:unit <filter> --maxWorkers=2`）。

> **树莓派（本机）不做全量测试**：`pnpm test:unit` 不带参数会跑全部 ~100 个测试文件（2026-09-17 摸底：4 worker 202~295s，`--maxWorkers=2` 全量约 20 分钟）——4 核打满，并叠加 zram swap 抖动与 SD 卡（`mmcblk0`）IO backlog（2026-09-17 晚实测 IO backlog 20s、load 106，系统假死重启）。日常 MUST 按改动范围只跑受影响文件；确需全量（归档门禁 / pre-push）时：先停掉其它 pi 会话、加 `--maxWorkers=2`，且不与 `pnpm build`／浏览器自动化并行。滚动巡检通道见下方「巡检分片」。

### 测试文件粒度与重模块

- I0 树莓派全量墙钟 759.5 s，用例执行合计 136 s。静态追踪显示，标签控制台每文件平均涉及约 53 个应用模块，BoardConsoleShell 原 8 个文件各涉及 268–269 个。静态依赖不等于实际加载；判断收益看同批文件的墙钟和进程树 CPU。
- 在测试装配层、导入宿主之前 mock 与断言无关的重叶组件（如公式渲染、正文预览），保留宿主依赖的 props 和事件。验证叶组件自身行为的测试用真实实现。
- 同组件、同装配的小文件可合并，保留原 describe 层级；每组重置 mock、卸载实例并清理 body。合并前后用 Vitest JSON 报告对比 `testResults[].assertionResults[].fullName`，集合和每个名字出现的次数都要相同，原断言不得削弱。
- 树莓派小批对照只在 1 分钟负载 < 2.5 且无 D 状态 postgres 时串行启动。用 `pnpm test:unit <文件...> --maxWorkers=2`，文件参数后直接接选项，不加 `--`。

### 巡检分片（滚动全量兜底）

日常不做全量，但全量红需要兜底——`scripts/harness/test-patrol.sh` 把 100 个测试文件拆成 **6 个静态分片**按「最久未巡优先」滚动跑（前端分片内部硬约束 `--maxWorkers=2`）：

| 分片 | 目录组 | 文件数 | 实测耗时（2026-09-17） |
| --- | --- | --- | --- |
| `fe-tags` | `app/features/tags` | 43 | 197s |
| `fe-discovery` | `app/features/discovery` | 9 | 12s |
| `fe-features` | `app/features/settings app/features/articles app/features/ai app/features/shell` | 13 | 143s |
| `fe-core` | `app/api app/utils app/stores app/plugins app/assets` | 20 | 13s |
| `fe-composables` | `app/composables` | 6 | 4s |
| `fe-components` | `app/components app/error.test.ts app/spa-loading-template.test.ts` | 9 | 15s |

```bash
bash scripts/harness/test-patrol.sh                    # 默认跑最久未巡的一片
bash scripts/harness/test-patrol.sh --shard fe-tags    # 指定片
bash scripts/harness/test-patrol.sh --report           # 台账汇总 + 分片进度
```

- 脚本内部调用形式为 `pnpm test:unit <filter...> --maxWorkers=2`（**不带 `--`**，理由见上方红线）。手动补跑同片时照此写。
- 分片耗时受外网超时噪声影响大（测试内真实 fetch 每次 TCP 重试 ≈130s，同一组可从 12s 到 9 分钟）；噪声源与降噪候选登记在 `openspec/changes/test-debt-patrol/survey.md` §4。
- 失败测试入 `test_debt` 台账（供排期还债）；撞见非本 change 红 → `bash scripts/harness/test-patrol.sh --register <test_id> --context <change名>`。

### 跨平台运行（按宿主平台决定执行方式）

> 与 `typecheck` / `build` 同源问题，本节为权威定义；`AGENTS.md` 只留红线速查。

**`front/node_modules` 是按安装时的宿主平台装的**，能跑什么命令取决于它：

- **Linux / macOS（含树莓派）**：`pnpm install` 装的是本平台包（如 `@rollup/rollup-linux-arm64-gnu`、`@oxc-parser/binding-linux-arm64-gnu`），`lint` / `typecheck` / `build` / `test:unit` 全部直接在本机跑。
- **Windows + WSL**：`node_modules` 由 Windows 侧 `pnpm install` 生成，只含 win32 平台包；WSL bash 下跑 `test:unit` / `typecheck` / `build` 会因缺 Linux native binding 失败，报错形如 `Cannot find module '@rollup/rollup-linux-x64-gnu'`。此时这些命令必须经 Windows cmd（`lint` 仍可在 WSL 跑）。

```bash
# Linux / macOS：直接跑（test:unit 按改动范围传文件名；全量须限 worker，见上方红线）
cd front && pnpm lint && pnpm exec nuxi typecheck && pnpm build && pnpm test:unit

# Windows + WSL：typecheck/build/test:unit 经 cmd（lint 可在 WSL）
cmd.exe /C "cd /d D:\project\Syntopica\front && pnpm test:unit 2>&1"
cmd.exe /C "cd /d D:\project\Syntopica\front && pnpm test:unit topicAnchor 2>&1"  # 按名筛选
```
> 不要在 WSL 侧补装 Linux 平台包来“跑通”（如 `pnpm add -D @rollup/rollup-linux-x64-gnu`）—— 会污染 `package.json` / `pnpm-lock.yaml`，引入与具体 change 无关的脏改动。要在哪个平台跑，就在那里 `pnpm install`。

### 常见陷阱

**happy-dom 静默丢弃 `color-mix()` inline 值**：happy-dom 的 `CSSStyleDeclaration` 把 `color-mix(in srgb, ...)` 视为无效值并**静默丢弃**，赋值后 `getAttribute('style')` 返回 `null`。因此**组件测试不要断言 style 含 `color-mix(...)` 字符串**，否则结构性跑不过。

- 可正常断言：纯 `var(--token)`、`transparent`、固定色值 —— 这些 happy-dom 会保留。
- 走 `color-mix()` / 计算 alpha 的视觉：断言**形态维度**（如 `--solid` / `--hollow` class、`data-*` 属性）间接验证分档，颜色留给真浏览器/视觉验收。
- 既有范式：`SectionTierBadge` 颜色值只用 `var(--color-*)` + `transparent`，正是为规避此限制；`SectionAnchorBadge` 的 tier1/2（color-mix）也照此只断 class + `data-anchor-tier`。
- 组件分档逻辑本身用**纯函数单测**覆盖（如 `utils/topicAnchor.ts` 的边界值 0.05 / 0.15），把可测的逻辑与不可测的 CSS 渲染分离。

**树莓派 8G 上 `nuxi typecheck` 子进程 OOM**（2026-12-09 实测，`rework-home-dock-visual-first`）：默认 Node 堆在 vue-tsc 阶段报 `FATAL ERROR: Ineffective mark-compacts near heap limit`，而外层 `pnpm exec` 可能仍返回 0——**以日志里有没有 `error TS` / `FATAL` 为准，不以退出码为准**。跑法：`NODE_OPTIONS="--max-old-space-size=3584" pnpm exec nuxi typecheck`，且不与 `pnpm build` / vitest 并行。

## E2E 测试（Playwright）

> UI 验收分流：组件单测验证逻辑，major UI change 的双层验收（agent-browser 交互断言 + 1440×900/1920×1080 双视口视觉检查）不沉淀为 Playwright 回归——见 [`layout.md`](layout.md)「major UI change 双视口验收」与《开发执行规范》§5.3。实机取证的批次、停手与增量复验口径见《开发执行规范》§5.3「验收轮预算与增量复验」。

- 配置文件：`front/playwright.config.ts`
- spec 文件放 `front/tests/e2e/*.spec.ts`
- 在 `http://localhost:3000` 自动启动 Nuxt 开发服务器后跑浏览器测试
- **串行执行**（`fullyParallel: false`、`workers: 1`）保证启动稳定

```typescript
import { test, expect } from '@playwright/test'

test('page loads', async ({ page }) => {
  await page.goto('/some-page')
  await expect(page.locator('body')).toBeVisible()
})
```

运行：

```bash
cd front
pnpm test:e2e           # 全部（自动启动 dev server）
pnpm test:e2e:ui        # Playwright UI
pnpm test:e2e:list      # 只列出
pnpm test:e2e:args -- --grep "topic-graph"  # 传参
```

### E2E 范围与交互验证策略

`tests/e2e/` **只放极稳定、全局的 smoke**（页面骨架、响应式、阅读器渲染等），**不堆业务交互回归脚本**——SPA 多步导航脆弱，换板块或大改 UI 就大面积失效，维护成本 > 收益。

**业务交互验证走 agent-browser 按需验证**：某次变更怀疑交互问题时，派子代理（执行器 deepseek-v4-flash）跑一段现写现跑的断言，验证完即弃，不沉淀 spec；视图验证派 kimi-coding/k3。规则与命令用法见：
- `.agents/skills/agent-browser/`（铁律：Vue 异步等 nextTick、只用 localhost、断言写代码自己判、子代理只报 JSON）
- [`architecture/ui-navigation.md`](../../architecture/ui-navigation.md)（多步导航 + 选择器 + 断言锡点）


E2E/Vitest 断言的是"元素出现/接口返回了"（契约），不是"用户看到的效果达预期"。对于依赖后端数据质量、LLM 实际行为、真实渲染效果的功能，测试通过只是起点——完成后应核对实际产出的视觉效果/数据内容是否符合设计预期，发现偏差及时和用户沟通，不要等用户自己发现。详细案例与硬约束见 [`standard/backend/testing.md` §绿灯 ≠ 功能有效](../backend/testing.md)（该原则跨端通用）。

## 覆盖率


未配置最低覆盖率阈值；Vitest `vitest.config.ts` 无覆盖率设置。

## 资料来源

收敛自原 `testing.md`（§前端单元 / §前端 E2E / §编写新测试）与《开发执行规范》§5.2。
