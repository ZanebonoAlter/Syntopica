## 1. 删除按钮 → G1

- [x] 1.1 使用标准危险图标按钮，移除订阅源删除按钮的旧 CSS。

## 2. 测试 → G1

- [x] 2.1 `cd front && pnpm test:unit app/features/settings/components/FeedDetailEditor.test.ts app/composables/useGlobalSettings.test.ts app/components/ui/primitives-contract.test.ts --maxWorkers=2` —— 10 + 7 + 19 项全绿（覆盖危险图标控件渲染、刷新中禁用、点击只发 delete-feed、确认取消不删除、标准控件基线）。
- [x] 2.2 浏览器实跑验收：`ui-verification/report.md` A-1～A-4 全 pass（截图在盘）。
- [x] 2.3 `cd front && pnpm lint` —— 0 error（5 个 warning 均为既有文件，不在本 change 范围）。注：`front/eslint.config.js` 未配 Vue 插件，`.vue` 文件被 ESLint 跳过（输出 `File ignored because no matching configuration was supplied`），故 lint 只覆盖 TS 文件，`.vue` 改动靠 typecheck 与实机验收把关。
- [x] 2.4 `cd front && NODE_OPTIONS=--max-old-space-size=2600 pnpm exec nuxi typecheck` —— exit 0，无 TS 错误（树莓派 4 核/7G，默认 2G 堆会 OOM，需抬堆）。

## 3. 文档 → G1

<!-- doc-impact: none(仅把现有删除入口换成标准危险控件，无流程、接口或操作说明变更) -->
<!-- doc-impact-excuse: flow=本次只改设置页单个按钮的控件外壳，home-pipeline 等链路文档不描述该按钮实现 -->

- [x] 3.1 无 `docs/reference/` 同步需求（控件契约由既有 `standard/frontend/theming.md` 覆盖，本次只是遵循它）。

## 4. 验证 → G1

- [x] 4.1 图标不被压缩：`AppButton` 在 `iconOnly` + 方形尺寸下清掉库内边距（`front/app/components/ui/AppButton.vue:53-58`）；实测 34×34、padding 0、图标 18×18 完整显示。
- [x] 4.2 语义与可访问性：`variant="danger"`（color=error）+ `aria-label="删除订阅源"` + AppTooltip 文案保留。
- [x] 4.3 禁用与确认流程不变：`:disabled="loading"` 保留，点击仍走全局危险确认（`useGlobalSettings` 删除确认回归通过）。
- [x] 4.4 旧样式零残留：全仓 `feed-detail__delete-btn` 无引用。
- [x] 4.5 域外红已记账：无。

### 目标对账

- G1：到了
