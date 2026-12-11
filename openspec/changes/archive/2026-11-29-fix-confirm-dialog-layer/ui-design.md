<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# UI Design Contract（minor：层级契约收敛，复用既有弹窗）

## 入口与入口变更

入口与交互流程完全不变：

- 泳道矩阵行尾 ⋯ →「归档泳道」→ `LaneArchiveDialog`（sm 档）→ 点「归档」→ 全局 `useConfirm` 二次确认 → 确认后落 `status=archived`。
- 本 change 只修第二层（`AppConfirmDialog`）的绘制层级：它必须渲染在宿主弹窗之上，取消 / 确认两钮可正常操作。Escape 的叠放关闭属于既有 `AppDialog` 缺陷（见下方受影响状态表），不在本次范围。

不新增页面、面板、弹窗、按钮、文案；不改任何尺寸档、间距、配色。

## 受影响状态

| 状态 | 受影响 | 说明 |
| --- | --- | --- |
| 首次打开归档弹窗 | 否 | 归档弹窗（1000）外观与行为不变 |
| 点「归档」弹出二次确认 | **是** | 旧形态：确认弹窗与宿主同为 1000，被宿主整块盖住，点击无效。新形态：确认弹窗（`Z_INDEX.confirm` = 9500）渲染在宿主之上，遮罩与按钮可见可点 |
| 确认成功 | 否 | 归档成功提示与列表刷新走既有路径 |
| 取消 | 否 | 仍回到归档弹窗（`useConfirm` 结算 false） |
| Escape（叠放现状） | **已知缺陷** | 各 `AppDialog` 实例各自监听 `document` keydown：按 Escape 会连同宿主一起关闭。本 change 让确认弹窗首次可达后暴露该既有问题，如实记录（review R-1）并转挂后续 change，不在本次修 |

## 复用组件与布局模式

- 复用 `AppDialog`（sm 档）与 `AppConfirmDialog`（全局渲染端），零新组件。
- 层级 SHALL 取自 `Z_INDEX` 档位表：新增 `confirm`（9500），位于 `readingFullscreen`（9200）之上、`toast`（9999）之下；组件内不手写数字。宿主档位不参与决策，故对阅读层浮层（页边注 9100 / 文章预览全屏 9200）同样成立；阅读台本身 desk 模式下是流内定位（`.drm-overlay.is-desk` 为 `z-index: auto`），不构成遮罩层。
- 布局模式不变（dialog 浮层），不触及 page shell 四模式与窄屏断点。

## 验收映射

- `front/app/components/ui/layout-contract.test.ts`：档位单调（`readingFullscreen < confirm < toast`）与常量值（9500）。
- `front/app/components/ui/AppConfirmDialog.test.ts`：确认弹窗遮罩的 inline `z-index` 等于 `Z_INDEX.confirm`，且严格大于 `Z_INDEX.dialog` / `Z_INDEX.readingFullscreen`。
- 真实页面核对（静态 :5100，agent-browser）：版块控制台 → 泳道行尾 ⋯ →「归档泳道」→ 点「归档」，确认弹窗完整可见、点「取消」回到归档弹窗、点「归档」后泳道消失；证据落 `ui-verification/report.md`。Escape 只记录现状（会连同宿主关闭），不作为本 change 的通过条件。
