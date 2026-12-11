# Review — align-feed-delete-button

审查快照：2026-12-07 22:09（子线程 code-review，只读审代码 diff + 全部制品；审查期间制品被并行改过一轮，按最新盘上内容审）。
范围：`FeedDetailEditor.vue` 删除按钮改动、`FeedDetailEditor.test.ts` 新增用例、spec/design/ui-design/tasks/intent/ui-verification 全部制品。

### R-1 2026-12-07【Medium】spec「刷新中无法发起删除」与实现不一致：禁用条件是全局请求在途，不是所选源的「刷新中…」状态

- **状态**：已修复
- **处置**：按「零代码改动、对齐实际契约」的方向收敛（与 proposal 的 N1「不改删除/刷新流程」一致，不扩义为 `refreshStatus === 'refreshing'`）：spec Scenario WHEN 改为「刷新请求在途（详情面板 `loading`）」；ui-design「受影响状态」「验收映射」、intent G1 复核句、design Risks 同步改成「刷新请求在途时禁用」；并明确记录「不改源刷新中…的长尾阶段行为」。

### R-2 2026-12-07【Low】新增 3 条组件测试断言偏弱，退回 ghost 变体仍全绿

- **状态**：已修复
- **处置**：补断言 `data-color="error"`、`data-variant="solid"`、`data-size="sm"`（桩 `front/test/stubs/nuxt-ui.ts:97-99` 已暴露这些属性）；「只发 delete-feed」改为过滤 `trigger` 自带的原生 `click` 后判独占。改后 `pnpm test:unit FeedDetailEditor.test.ts useGlobalSettings.test.ts primitives-contract.test.ts --maxWorkers=2` → 36 项全绿。

### R-3 2026-12-07【Low】ui-verification A-4 的依据命令不可复现

- **状态**：已修复
- **处置**：report.md A-4 依据改为「模板与样式零引用，仅回归断言里作反向保证」，与实跑 `grep` 结果（1 处命中在测试文件中）一致。

### R-4 2026-12-07【Low】验证节缺 typecheck，且 lint 对本次 .vue 改动零覆盖

- **状态**：已修复
- **处置**：typecheck 实测（树莓派 4 核/7G，默认堆 2G 下 OOM，抬 `--max-old-space-size=2600` 后）结果见 tasks.md「验证」节 4.6；ESLint 侧确认 `front/eslint.config.js` 不含 Vue 插件，`.vue` 会被跳过（`File ignored because no matching configuration was supplied`），故「lint 0 error」只代表 TS 文件干净——已在该条写明边界，不额外引入 lint 工具（项目规则：不加未要求的工具）。

### R-5 2026-12-07【Low】制品用词与口径

- **状态**：已修复
- **处置**：`complexity: small` → `simple`（词表只认 simple/complex，避免 retro 多出分桶）；ui-design「仍玩起」→「唤起」、「agent-browser 人工验证」→「agent-browser 走真实页面」；design「Decisions」补 `class="size-[34px]"` 的理由（`icon-only` 只清内边距，方形尺寸必须另给，这是实现里唯一不显然的点）。

## 目标对账

- G1：到了
