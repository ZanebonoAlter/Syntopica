# Tasks

## 1. 实现

- [x] 1.1 `front/app/components/ui/layout-contract.ts`：`Z_INDEX` 新增 `confirm: 9500`（注释写明「全局统一确认弹窗，高于任何内容浮层，低于 toast」）。验证：`grep -n "confirm" front/app/components/ui/layout-contract.ts` 命中。
- [x] 1.2 `front/app/components/ui/AppConfirmDialog.vue`：`AppDialog` 传 `:z-index="Z_INDEX.confirm"`（从 `./layout-contract` 导入），头注补一句「确认弹窗必须盖住任何宿主浮层」。验证：组件内无手写层级数字。
- [x] 1.3 `docs/reference/standard/frontend/layout.md`「浮层层级契约」档位表新增 `confirm`（9500）行 + 规则一条（全局确认弹窗高于所有内容浮层、低于 toast、不依赖宿主档位或 DOM 顺序）。验证：`grep -n "9500" docs/reference/standard/frontend/layout.md` 命中。

## 2. 测试

- [x] 2.1 `front/app/components/ui/layout-contract.test.ts`：档位顺序断言加入 `Z_INDEX.readingFullscreen < Z_INDEX.confirm < Z_INDEX.toast`，绝对值断言 `Z_INDEX.confirm` = 9500。验证：该文件全绿。
- [x] 2.2 `front/app/components/ui/AppConfirmDialog.test.ts`：新增用例「遮罩层级 = `Z_INDEX.confirm` 且严格大于 `dialog` / `readingFullscreen`」——打开 confirm 后读 `document.body.querySelector('.app-dialog-overlay')` 的 inline `style.zIndex`。验证：该文件全绿。

## 3. Review

- [x] 3.1 派 `change-review` 聚焦审查（产物 + diff；关注：是否还有其它宿主浮层内 `useConfirm` 被盖的场景、档位值是否与既有手写 9000/9999 冲突、测试是否真锁住层叠关系），意见按 High / Medium / Low 处置后 `review.md` 建账。验证：`bash scripts/harness/review-trace.sh openspec/changes/fix-confirm-dialog-layer` → PASS。
  - 实际：R-1（Medium，Escape 连宿主一起关）已如实改写制品表述并转挂后续 change；R-2~R-5 均已修（阅读台 9000 表述纠正 / 删除重复场景 / D4 改写 / stage 补 implement 行）。

## 4. 文档

<!-- doc-impact: frontend -->

- [x] 4.1 变更溯源：`docs/reference/standard/frontend/layout.md` 的层级契约节按 §12 追加本 change 链接。验证：`grep -n "fix-confirm-dialog-layer" docs/reference/standard/frontend/layout.md` 命中。
- [x] 4.2 若有 flow 文档受影响则同步（预期无：层级修复不改业务流程与不变量）。验证：`bash scripts/harness/doc-impact.sh verify openspec/changes/fix-confirm-dialog-layer` → PASS。

## 5. 验证

| 验证点 | 方法 | 期望 |
| --- | --- | --- |
| 确认弹窗层级高于宿主 | `front/app/components/ui/AppConfirmDialog.test.ts` | overlay z-index = 9500，> dialog / readingFullscreen |
| 档位表顺序与唯一性 | `front/app/components/ui/layout-contract.test.ts` | readingFullscreen < confirm < toast，值 9500 |
| Escape 叠放现状（不在本次范围） | 手动记录 | 按 Escape 会连同宿主一起关闭——既有 `AppDialog` 缺陷，review R-1 已转挂，不作通过条件 |
| 真实页面：归档二次确认可见可点 | agent-browser 静态 :5100 → 版块控制台 → 泳道 ⋯ → 归档泳道 → 点「归档」 | 确认弹窗在归档弹窗之上；取消回归档弹窗；确认后泳道消失 |
| 静态构建不回归 | `cd front && pnpm build` | PASS |

- `cd front && pnpm lint` → PASS（0 error；7 warning 全在本次未触及文件）
- `cd front && pnpm exec nuxi typecheck` → PASS（0 error）
- `cd front && pnpm test:unit app/components/ui/AppConfirmDialog.test.ts app/components/ui/layout-contract.test.ts --maxWorkers=2` → PASS（2 files / 17 tests）
- `cd front && pnpm build` → PASS（经 `bash scripts/dev/deploy-frontend.sh`：`pnpm generate` 成功，index.html 引用的 `_nuxt/pSAd4zUd.js` 与盘上一致）
- agent-browser 验收：`/tags/1980` → 泳道 ⋯ →「归档泳道」→ 点「归档」，两 overlay `z=[9500,1000]`，确认弹窗取消按钮 `elementFromPoint` 命中自身；点取消后宿主弹窗仍在 → PASS（证据 `ui-verification/report.md` + `confirm-above-archive.png`）
- `bash scripts/harness/ui-verification-trace.sh openspec/changes/fix-confirm-dialog-layer` → PASS
- `bash scripts/harness/review-trace.sh openspec/changes/fix-confirm-dialog-layer` → PASS
- `bash scripts/harness/doc-impact.sh verify openspec/changes/fix-confirm-dialog-layer` → PASS
- `bash scripts/harness/check-standards.sh --change fix-confirm-dialog-layer` → PASS
- `bash scripts/harness/check-tasks-tail.sh openspec/changes/fix-confirm-dialog-layer` → PASS

> 补档声明（2026-12-02，confirm-board-mount-by-corroboration 归档时顺带）：本 change 无 flow 影响——doc-impact 域为 frontend（标准/组件层），不触及 docs/reference/flow/ 任何业务域文档。E 段溯源检查只认 flow / none 两档，此声明使其按「无 flow 影响」豁免，语义与原 doc-impact 声明一致，不改任何原制品内容。
