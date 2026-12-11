<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- diagrams: none(只改浮层档位常量与组件 z-index 传参，无数据流 / 状态机 / 调用链结构变化) -->

## Why

泳道归档弹窗（`LaneArchiveDialog`，`AppDialog` 基础档 `Z_INDEX.dialog` = 1000）内点「归档」会走全局 `useConfirm()` 二次确认，但渲染端 `AppConfirmDialog` 同样落在基础档 1000：两层遮罩同层，确认弹窗整块被宿主弹窗盖住——用户只看到「又跳出来一个弹窗」，实际点不到的却是被压在下面的确认弹窗，归档流程走不下去（2026-11-29 用户实机报障，截图里只剩归档弹窗可见）。

同一形态在其它宿主同样成立：任何在已有弹窗内（或阅读台内的阅读层浮层——页边注 `MarginNotesRail` 9100、文章预览全屏 `ArticlePreviewModal` 9200；阅读台本身在 desk 模式下是流内定位）调用 `useConfirm()` 的入口，确认弹窗都以 1000 渲染，被宿主压在下面。

## What Changes

- `front/app/components/ui/layout-contract.ts` 的 `Z_INDEX` 档位表新增 `confirm`（9500）：全局统一确认弹窗专用档，SHALL 高于所有内容浮层（包含阅读台 9000 / 阅读层弹窗 9100 / 弹窗内全屏层 9200），且低于全局提示档 `toast`（9999）。
- `front/app/components/ui/AppConfirmDialog.vue` 的 `AppDialog` 显式传 `:z-index="Z_INDEX.confirm"`，让确认弹窗在任何宿主之上可见可点。
- `docs/reference/standard/frontend/layout.md`「浮层层级契约」档位表与规则补 `confirm` 一行（权威源同步）。
- 测试：`AppConfirmDialog.test.ts` 加「遮罩层级 = `Z_INDEX.confirm`，且严格大于 `readingFullscreen` / `dialog`」断言；`layout-contract.test.ts` 档位单调断言纳入 `confirm`。
- 不改：`useConfirm` 管道语义、`AppDialog` 默认档位与尺寸契约、任何既有弹窗组件自身的层级配置。

### Out of Scope

- 不改各宿主弹窗/阅读层浮层的既有层级（它们保持原值）；只把全局确认弹窗抬到顶档下沿。
- 不重构 `AppDialog` 的层级注入机制（`nestedOverlayZ` 等保持原样）。
- 不顺手迁移 layout.md「存量迁移」表里手写层级的存量组件。
- **不修 `AppDialog` 的 Escape 监听机制**：叠放时按 Escape 会连同宿主一起关闭（各实例各自监听 `document` keydown 的既有缺陷）。本 change 让确认弹窗首次可达后暴露该问题，如实记录在 review R-1（已转挂），不在本次修。

## Capabilities

**New Capabilities**：无。

**Modified Capabilities**：

- `unified-dialog`：在「浮层层级契约」中补全局确认弹窗档位与「确认弹窗 SHALL 高于任何宿主浮层」规则，并补对应 Scenario。

## Impact

- **前端代码**：`front/app/components/ui/layout-contract.ts`（+1 档位）、`front/app/components/ui/AppConfirmDialog.vue`（显式传 z-index）。零新组件、零 API、零数据变更。
- **前端测试**：`front/app/components/ui/layout-contract.test.ts`、`front/app/components/ui/AppConfirmDialog.test.ts`。
- **文档**：`docs/reference/standard/frontend/layout.md`「浮层层级契约」。
- **用户可见行为**：泳道归档（以及任何弹窗/阅读层浮层内的破坏性操作）二次确认弹窗不再被宿主盖住；取消 / 确认两钮可正常操作。Escape 的叠放关闭是既有缺陷（用例可达后暴露），不在本 change 范围——review R-1 转挂。
