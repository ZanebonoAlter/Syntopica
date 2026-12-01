## ADDED Requirements

### Requirement: 全局确认弹窗层级

系统 SHALL 为**全局统一确认弹窗**（`useConfirm()` 管道的渲染端 `AppConfirmDialog`）保留专用档位 `Z_INDEX.confirm`（9500）。该档位 MUST 严格高于所有内容浮层（基础弹窗 1000、嵌套浮层 1100、阅读层浮层 9100 / 弹窗内全屏层 9200；阅读台 desk 模式为流内定位，无遮罩层级），且 MUST 低于全局提示档 `Z_INDEX.toast`（9999）。`AppConfirmDialog` SHALL 经 `AppDialog` 的 `z-index` prop 内联注入该档位，MUST NOT 在样式表写死层级数字，也 MUST NOT 依赖宿主档位或 DOM 顺序决胜。档位表仍是层级唯一事实源（`layout-contract.ts` 的 `Z_INDEX`），本次只新增该档，不改既有档位值与 `nestedOverlayZ` 语义。

#### Scenario: 归档弹窗内的二次确认可见可点

- **WHEN** 用户在泳道归档弹窗（`LaneArchiveDialog`，基础档 1000）内点「归档」触发 `useConfirm()`
- **THEN** 确认弹窗遮罩的 z-index SHALL 等于 `Z_INDEX.confirm`（9500），渲染在归档弹窗之上且完整可见；点「取消」SHALL 只结算该次确认、宿主的归档弹窗保持打开，点「归档」SHALL 继续既有归档链路

#### Scenario: 阅读层浮层内的确认不被遮罩吞掉

- **WHEN** 用户在阅读台内的阅读层浮层（页边注 `MarginNotesRail` 9100、文章预览全屏 `ArticlePreviewModal` 9200）里触发需要二次确认的破坏性操作
- **THEN** 确认弹窗 SHALL 以 9500 渲染在该浮层之上，取消 / 确认两条路径均可正常操作（Escape 的叠放关闭属既有 `AppDialog` 缺陷，不在本能力承诺内，见 change review R-1）
