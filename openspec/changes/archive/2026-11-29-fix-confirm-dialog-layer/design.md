# Design：全局确认弹窗层级

## 根因

`AppConfirmDialog` 渲染端复用 `AppDialog` 且未传 `zIndex`，因此取默认档 `Z_INDEX.dialog`（1000）。它被唤起的典型宿主（`LaneArchiveDialog` 等）同样是 1000：

- 两层 `.app-dialog-overlay` 都是 `body` 直接子节点，同档时绘制顺序只由 DOM 顺序决定（契约明说「同层只能靠 DOM 顺序决胜，那正是档位表要消灭的 tie-break」）。
- 实测结论：归档弹窗整块盖住确认弹窗，用户看到「又跳出来一个弹窗」但点不到任何按钮——确认流程死锁。

同样的问题对任何「已有浮层内调用 `useConfirm()`」的入口成立：阅读台内的阅读层浮层——页边注 `MarginNotesRail`（9100）、文章预览全屏 `ArticlePreviewModal`（9200）——也会触发 `confirm`，确认弹窗 1000 必然被盖（阅读台本身在 desk 模式下是流内定位，`.drm-overlay.is-desk` 为 `z-index: auto`，不构成遮罩层）。

## 方案对比

| 方案 | 做法 | 评价 |
| --- | --- | --- |
| A. 宿主追踪 + `nestedOverlayZ` | `AppDialog` 维护打开栈，确认弹窗取栈顶宿主档位再抬升 | 精确，但要给通用 `AppDialog` 加栈状态、处理同层多宿主与卸载时序；确认弹窗渲染端与宿主跨组件树，追溯成本高 |
| **B. 固定顶档（选用）** | `Z_INDEX` 新增 `confirm: 9500`，`AppConfirmDialog` 显式使用 | 一层常量解决全部场景（基础弹窗 / 嵌套浮层 / 阅读台 9000 / 阅读层 9100 / 全屏 9200），无状态、无时序依赖；与现有档位表「唯一事实源」契约一致 |

选 B 的理由：全局确认弹窗的语义就是「必须盖住一切内容浮层、阻断当前操作」，它不属于任何宿主的嵌套浮层——用宿主相对抬升（规则 2）反而把层级决定权交给了宿主。固定档位也让「确认弹窗永远可见」成为可机械断言的常量。

## 关键决策

- **D1 档位值 9500**：严格大于 `readingFullscreen`（9200），严格小于 `toast`（9999）；保留 100 步长与现有档级间距一致。`toast` 是纯通知不拦截点击，仍按契约保持最顶。
- **D2 单一事实源**：值只写在 `layout-contract.ts`；`AppConfirmDialog` 经 `:z-index` 内联注入，样式表不写第二份（对齐层级契约规则 4）。
- **D3 不改宿主**：所有宿主弹窗/阅读台层级保持原值，`nestedOverlayZ` 语义不动——本次只补「全局确认」这一档，避免引入大范围用户可见变化。
- **D4 交互预期**：确认弹窗打开 → 其遮罩 z-index 严格大于当时屏幕上任何内容浮层；点「取消」→ 只结算 `confirm(false)`、宿主留在屏上；点「确认」→ 走原业务链路；按 Escape → 现状会连同宿主一起关闭（各 `AppDialog` 各自监听 `document` keydown 的既有缺陷，本 change 未改，review R-1 已转挂），不作为本 change 的验收项。

## 测试策略

- `layout-contract.test.ts`：档位单调与绝对值（9500）——防止未来新增档位时插入错误位置。
- `AppConfirmDialog.test.ts`：打开 confirm 后读 `body > .app-dialog-overlay` 的 inline `z-index`，断言等于 `Z_INDEX.confirm` 且 `> Z_INDEX.dialog` / `> Z_INDEX.readingFullscreen`——锁住「被宿主盖住」这个回归。
- 真实页面（agent-browser）：泳道归档 → 二次确认 → 取消/确认两条路径跑通，证据落 `ui-verification/report.md`。

## 风险与回滚

- 风险：确认弹窗可能盖住更高层的业务浮层（如未来出现 >9500 的交互层）。缓解：档位表是唯一清单，新增更高档时单调测试会提示在此处复核。
- 回滚：删除 `confirm` 档位并撤 `AppConfirmDialog` 的 `:z-index` 传参即可，零数据、零接口影响。
- **已知转挂**：`AppDialog` 叠放时 Escape 会连同宿主一起关闭（review R-1）——本 change 让确认弹窗首次可点击后暴露此既有缺陷，需后续 change 加「仅栈顶响应 Escape」守卫并接 `overlayStack`；本次只在制品与验证表中如实记录，不扩大改动面。
