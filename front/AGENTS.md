# Frontend Agent Guide

遵循根 `AGENTS.md` 的所有规则。以下为前端特有差异。openspec change 执行走 `docs/reference/开发执行规范.md` §0.6 标准编排流程。

> **权威源声明（方案 B，防孤立）**：前端代码规范、双主题、lint/测试配置的**唯一权威源**在 `docs/reference/standard/frontend/`。本文件只保留 agent 秒级要看到的**红线速查**，每节末尾给 `→ standard/xxx.md` 深链。规范有出入时以 standard/ 为准。

## Commands

```bash
pnpm install  &&  pnpm dev  &&  pnpm build
pnpm lint  &&  pnpm exec nuxi typecheck
pnpm test:unit  &&  pnpm test:e2e
```

> **⚠️ 平台注意**：`front/node_modules` 按当前宿主平台安装。**Linux / macOS（含树莓派）直接在本机跑全部命令**；Windows + WSL 宿主下 `pnpm exec nuxi typecheck` / `pnpm build` 因 WSL 侧缺 Linux native binding 必须经 Windows cmd，`pnpm lint` 可在 WSL 跑：
> ```bash
> # Linux / macOS：直接跑
> pnpm lint && pnpm exec nuxi typecheck && pnpm build
> # Windows + WSL：前两类经 cmd
> cmd.exe /C "cd /d D:\project\Syntopica\front && pnpm exec nuxi typecheck"
> ```
> 提交前检查全流程见 `docs/reference/standard/shared/commit-pr.md`。

## 红线速查（Anti-Patterns — 硬禁）

- ❌ 组件内直接调 API / 调 WebSocket / EventSource（全局事件走 `useEventStream()`）
- ❌ `any` 类型 / Options API / `@ts-ignore`
- ❌ 不调 API 直接改 Store 状态（写操作必须持久化 + 乐观更新 + 回滚）
- ❌ Store 间循环依赖（articlesStore 不 import apiStore mutation）
- ❌ 跨 feature 深 import（用 `features/*/public.ts` facade 或 `api/normalizers/`）
- ❌ 重复通知（同一失败多层 toast，底层 API 不弹 toast）

→ 完整 Anti-Patterns 与代码示例：`docs/reference/standard/frontend/code-style.md` §10

## 关键约定速查

- 组件 `<script setup lang="ts">`；组件名 PascalCase；composable 名 `use` 前缀 camelCase
- 导入顺序：Vue/Nuxt → 第三方 → 内部 → type-only；`import type` 导入纯类型；`~` alias
- 数字 ID 在 API 边界转 `string`；`snake_case → camelCase` 只在 store/API 层，模板里不出现
- HTTP 走 `ApiClient`（`app/api/client.ts`）；返回 `{ success, data, error, message }`
- 双主题：三层 Token（Primitive → Semantic → Component），`data-theme="editorial|dark"`，`useTheme()`；组件只引用 Layer 2；editorial/magazine 风格不回退 SaaS
- **布局契约**：新页面/重构必须用 `<AppPageShell mode="reader|contained|workspace|split">`（760/1120/全宽/主从栏），不自写 max-width；弹窗用 `<AppDialog size="sm|md|lg|xl">`（420/560/760/1040，92vw 上限），新代码禁自由 width；major UI 双视口验收（1440×900/1920×1080）
- **UI 影响声明**（syntopica-ui schema）：新 change proposal 头声明 `<!-- ui-impact: none|minor|major -->`，`ui-design.md` 为必经制品；major 原型未经用户批准（ui-approval: approved）不得进实现（ui-design-gate 拦截）。详见根 AGENTS.md「UI 分档速查」与《开发执行规范》§3.1
- **控件只用 `App*` 外壳（强制，2026-12 起是全项目前端开发规范）**：按钮/输入/开关/下拉/日期/标签页/分段控件/骨架/分页/保存状态/浮层/tooltip/对话框/抽屉一律走 `front/app/components/ui/` 的外壳（`AppTooltip` 在 `components/common/`），**禁止新写裸 `<button>` / `<select>` / `type="date"` / 自绘菜单弹层**。组件速查与「它替代了什么」见 `docs/reference/standard/frontend/theming.md`「统一组件」；缺某个控件时**新建 `App*` 外壳包库组件**（内胆优先 `@nuxt/ui` / reka-ui），而不是在页面里手搓——新增后同步三件事：组件表一行、`primitives-contract.test.ts` 试点清单、外壳自己的单测。动效只用 `--duration-fast|base|slow` token，禁写字面量时长与自造 keyframes。
- **外壳必须转发调用方的作用域属性**：页面 `<style scoped>` 里的 `class` 规则要能命中外壳根元素，新外壳根元素写 `v-bind="scopeAttrs"`（`useScopeAttrs()`，见 `ui/useScopeAttrs.ts`）——否则选中态/hover/尺寸规则全部静默失效（2026-12-03 实机踩过：设置侧栏选中不亮、分组行挤一行、图标压成窄条）。
- **UI 图标本地化**：`<Icon icon="mdi:*">` 运行时零联网——启动时 `app/plugins/iconify-local.ts` 注册本地子集 `app/assets/iconify-subset.json`；**新增图标后必须 `pnpm generate:icons` 并提交产物**（一致性单测 `iconify-subset.test.ts` 会拦漏）
- 大组件超 500 行 / ~15KB 拆分

→ 组件/API/Store/事件流/通知/Feature 共享：`docs/reference/standard/frontend/code-style.md`
→ 双主题与设计系统：`docs/reference/standard/frontend/theming.md`
→ 布局契约（page shell/dialog 尺寸档/双视口验收）：`docs/reference/standard/frontend/layout.md`
→ SPA 加载体验（首屏模板/字体自托管/错误兑底）：`docs/reference/standard/frontend/loading-experience.md`

## 目录归属速查

| 代码类型 | 归属 |
|---------|------|
| 业务组件/composable | `features/*/components/`、`features/*/composables/`（私有） |
| 跨 feature 共享 | `features/*/public.ts` facade 或上移 `components/` |
| 全局 composable | `composables/`（`useEventStream`、`useNotify`） |
| HTTP 调用 | `api/`（**唯一边界**，`useXxxApi()`） |
| 数据 normalizer | `api/normalizers/` |
| 状态管理 | `stores/`（仅跨组件共享） |
| 领域类型 / 纯工具 | `types/` / `utils/` |
| 页面 | `pages/`（只挂载） |

→ 完整归属规则 + 新增功能 Checklist：`docs/reference/standard/frontend/code-style.md` §2、§8

## 测试与 Lint

- 单元：Vitest + happy-dom，`*.test.ts` 与源同目录
- E2E smoke：`front/tests/e2e/*.spec.ts`（Playwright，仅页面骨架/响应式，串行执行）
- 交互验证：opencli 按需验证（断言现写现跑，不堆回归脚本）；视图验证派 kimi-coding/k3 → `.agents/skills/ui-verify/` + `docs/reference/architecture/ui-navigation.md`
- 交互约定：状态标记左对齐、状态说明不伪装动作 → `docs/reference/standard/frontend/interaction-conventions.md`
- ESLint flat config：`front/eslint.config.js`

→ `docs/reference/standard/frontend/testing.md`、`docs/reference/standard/frontend/lint.md`
