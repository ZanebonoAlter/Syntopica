## 1. 弹窗下拉与添加按钮 → G1

- [x] 1.1 `LaneConstraintDialog.vue` 的 `options` 在下拉展开且输入非空时，把「直接创建『输入的词』」常驻拼在末项（搜索中 / 有结果 / 零结果 / 搜索失败都在；结果里已有完全同名标签时不再追加）——`LaneConstraintDialog.test.ts` 逐个状态断言末项文案，同名不重复。
- [x] 1.2 「添加」改为输入非空即可用（不再要求先点选）；回车无高亮项走提交、有高亮项（含末项）选中该项——用例：输入为空时禁用、回车新建、方向键走到末项后回车选中末项。
- [x] 1.3 （review R-1）失焦只收下拉、不丢已完成的搜索结果：`results` 只在发起新一轮搜索与清表单时清空——用例：同名结果返回后先让输入框失焦再点真正的提交按钮，第三参仍为 `'tag'`（含大小写 / 首尾空白不同的同名标签）。
- [x] 1.4 （review R-2）方向键只在搜索完成（`ready`）时移动高亮——用例：搜索中按方向键无高亮（`aria-activedescendant` 为空），结果返回后回车提交的仍是输入的词。
- [x] 1.5 （浏览器实跑 A-1 首轮 fail → review R-5）「添加」与草稿模式切换按钮加 `@mousedown.prevent`：按下不抢输入框焦点，下拉保持到提交完成，不再因弹窗重排丢一击——用例：两个按钮的 `mousedown` `defaultPrevented === true`，按下后 `aria-expanded` 仍为 `true`。

## 2. 提交判定与文案 → G2

- [x] 2.1 `submit()`：显式点选优先；无点选时结果里有完全同名标签（忽略首尾空白与大小写）→ 第三参 `'tag'`（草稿行不标「新建词」），否则 `'new'`——用例：沾边结果不点选 → `add(词, mode, 'new')`；同名结果不点选 → `add(词, mode, 'tag')`；点选结果 → 提交该标签名 + `'tag'`。
- [x] 2.2 搜索失败提示改为「搜索失败，可直接创建或修改关键词后重试」——用例断言文案，且失败态点「添加」可提交。
- [x] 2.3 （review R-3）`BoardComposeOverlay.correction.test.ts` 的 `addConstraint` 辅助函数改为等列表 `aria-busy="false"` 且出现 fixture 标签项再点它，并在一处联动用例断言该草稿行不显示「新建词」。

## 3. 测试 → G1

- [x] 3.1 `cd front && pnpm test:unit app/features/tags/components/console/LaneConstraintDialog.test.ts app/features/tags/components/console/BoardComposeOverlay.correction.test.ts app/components/ui/primitives-contract.test.ts --maxWorkers=2` —— 最终复跑（R-5 修完后）`Test Files 3 passed (3)` / `Tests 73 passed (73)`。中间一轮出现过 1 条域外红（别的会话把 `useLaneCorrection.ts` 文案临时改成「请查看回执」未同步测试），当时已 `test-patrol.sh --register` 记账；对方回退文案后复跑转绿，台账已 `--resolve`（id 279 → fixed）。
- [x] 3.2 `cd front && pnpm lint` —— 主线程复跑 `✖ 5 problems (0 errors, 5 warnings)`，warning 全在既有文件（`useArticleContentView.ts` / `detective-wall/utils.test.ts` / `schedulerMeta.test.ts`）。注：`front/eslint.config.js` 未配 Vue 插件，`.vue` 被 ESLint 跳过，lint 只覆盖 TS 文件，`.vue` 改动靠 typecheck 与实跑把关。
- [x] 3.3 `cd front && NODE_OPTIONS=--max-old-space-size=2600 pnpm exec nuxi typecheck` —— 主线程复跑 exit 0，`error TS` 0 行（树莓派默认 2G 堆会 OOM，需抬堆）。
- [x] 3.4 浏览器实跑：`ui-verification/report.md` A-1～A-3 全 pass（截图 5 张在盘，png 被 .gitignore 挡）。首轮 A-1 判 fail（下拉展开时单击「添加」丢一击，弹窗重排 97px）→ 记 review R-5 → 修 `@mousedown.prevent` → 重新铺盘后复验一击即中；`ui-verification-trace.sh` 通过（pass 3 / fail 0）。

## 4. Review → G1

- [x] 4.1 派子线程聚焦 review（审查制品 + diff），意见按 High/Medium/Low 处置后 `review.md` 建账。—— 4 条（High×2 / Medium×2）全部已修复；浏览器实跑又补记 R-5（High，单击「添加」丢一击）并已修复，共 5 条，`review-trace.sh` 通过。首次派 `code-review` 被 quota-gate 拦（GLM 5h 窗口剩 1%），按降级链显式改派 `openai-codex/gpt-6.2-sol`（一次性降级，不是新默认）。

## 5. 文档 → G1

<!-- doc-impact: flow -->

- [x] 5.1 `docs/reference/flow/topic-graph.md`「代码入口」里辅助标签弹窗那段改成新口径（含 review R-4 补的回车高亮前提、方向键时机、失焦不丢结果、末句改为「搜索结果决定候选与草稿『新建词』标记，不决定后端锚来源」）；归档后在同文件「变更溯源」表补本 change 一行（§12.2）。

## 6. 验证 → G1

- [x] 6.1 沾边结果仍可创建：`cd front && pnpm test:unit app/features/tags/components/console/LaneConstraintDialog.test.ts --maxWorkers=2` 全绿（16 条），其中「有结果时末项为直接创建、不点选点添加发出 `add(词, mode, 'new')`」通过；真实页面（静态托管 `http://localhost:5100`，话题 2645）输入「冲突」→ 17 项末项 `直接创建「冲突」` → 真人节奏单击一次「添加」→ 草稿行 `冲突 新建词 | 未保存`，事件序列 `mousedown:lane-constraint-submit → mouseup → click → submit:FORM`（mousedown 与 click 之间无 focusout），见 `ui-verification/report.md` A-1 与 `A1-fuzzy-create.png` / `A1-fuzzy-create-after-add.png`。
- [x] 6.2 同名优先：同一测试文件「同名结果不点选提交（含先 `focusout`、含大小写/首尾空白差异）→ add 第三参为 `'tag'`」用例通过；真实页面输入「内心冲突」→ 下拉只有 1 项、无创建项 → Tab 失焦后单击「添加」→ 新行 `内心冲突 | 未保存 | 必须`、无「新建词」，见 report A-2 与 `A2-same-name.png` / `A2-same-name-after-add.png`。
- [x] 6.3 搜索失败不挡创建：同一测试文件「搜索失败态文案含『可直接创建』、末项为直接创建、点添加可提交 `'new'`」用例通过；真实页面不构造失败态，以此为准（report A-3 已写明）。
- [x] 6.4 `bash scripts/dev/deploy-frontend.sh --no-restart` —— 两次执行（R-5 前 / 后）均 exit 0，静态产物铺盘（前端改动无需重启后端，静态文件即时生效；构建走 nice 19 + 看门狗，未重启后端、没打断别的会话）；`http://localhost:5100` 上实测加载的是新 bundle（`_nuxt/CyFgqqDW.js`），弹窗行为见 report A-1～A-3（复验于 R-5 修复后的新构建）。
- [x] 6.5 域外红已记账并结账：中途一轮撞见 `fe-tags:BoardComposeOverlay.correction.test.ts::部分失败：保留失败项和失败回执，重试不重复提交成功项`（别的会话临时把 `useLaneCorrection.ts` 文案改成「请查看回执」未同步测试），当时 `test-patrol.sh --register` 登记；对方回退文案后复跑转绿，`test-patrol.sh --resolve`（id 279 → fixed）。最终复跑三文件 73/73 全绿、`pnpm lint` 0 error（5 个 warning 均为既有文件）、typecheck exit 0。

### 目标对账

- G1：到了
- G2：到了
- 多做了：（1）规范对齐——`lane-correction-surface` 里写反的「逐条即时落库」requirement 整条退役、按实际行为重写（不改代码）；（2）review / 实跑补修三处交互边界（失焦不丢同名证据、方向键只在搜索完成后移动高亮、表单按钮按下不抢焦点）。
