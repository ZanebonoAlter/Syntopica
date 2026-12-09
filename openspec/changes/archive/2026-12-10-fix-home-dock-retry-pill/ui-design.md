<!-- ui-impact: minor -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

# fix-home-dock-retry-pill · UI 设计契约

## 入口与入口变更

- 入口：首页底部前景坞 ② 打标格（`HomeForegroundDock` → `HomeDockTagging` → `HomeEngineCard`）。
- 唯一变更：终态失败数 > 0 时的重试片从「骑在加工线右端」移回**格头右端（卡片右上角）**，成为格头流内第三列；其余解剖不动。

## 受影响状态

| 状态 | 表现 |
| --- | --- |
| success（失败数 > 0） | 格头右侧出现 `失败 N ⟳` 药丸，垂直居中对齐头像与身份块（卡名 + 模型）；卡名完整不省略——**1440 与 1920 两档均 MUST `scrollWidth <= clientWidth`**，不允许出现「打标…」 |
| success（窄卡 < 173px 内容宽 / 失败数为三位数） | 渲染了药丸时隐藏装饰性头像，药丸只留 `N ⟳`，卡名仍完整（`打标引擎` 四字不被挤成 `打…`）；无药丸时保留头像 + 卡名/模型 |
| loading（重试进行中） | 药丸 `loading` + `disabled`，图标换 spinner；不重复发请求 |
| success（重试成功） | 顶部 toast 显示接口原文案「已重试 N 个失败任务」，随后快照重对账，失败数按新值更新或药丸消失 |
| error（接口失败 / 网络异常） | toast 显示接口 error 或异常信息，药丸回到可点态 |
| empty（失败数 0） | 不渲染药丸，格头只有头像 + 卡名/模型 |
| 失败数不变（重试后又失败） | 药丸数字不变，但 toast 已明确「已重试 N 个」——用户能区分「没点动」与「点了又失败」 |

## 复用组件与布局模式

- 复用：`AppButton`（`variant="ghost"` `size="sm"`）、`Icon`（`mdi:refresh`）、既有 `AppTooltip` 浮层。
- 布局：沿用前景坞 ② 格内的 card 局部排版，不引入新的 layout mode；格头用 `grid-template-columns: auto minmax(0, 1fr) auto`（头像 / 身份 / 药丸）。
- 横向预算（防卡名截断）：格头 `gap: 6px`、药丸左右 `padding: 4px`（4px 为下限，高度 24px 不变）→ 1920（卡内容宽 180px）单数字身份列 = 180 − 40 − 2×6 − 2×4 − 53.4 ≈ **66.6px**，大于卡名固有宽 59.41px；1440 窄卡（~120px，头像隐藏）单数字身份列 ≈ 83.8px；三位数在 1920 也隐藏「失败」、只留 `N ⟳`，身份列约 **83.4px**。先保卡名，再紧药丸。算式守卫在 `HomeForegroundDock.test.ts`「引擎卡结构守卫」用例。
- 颜色只用 token；数字等宽 `tabular-nums`；不改坞高与四格轨道。

## 验收映射

- `front/app/features/home/components/HomeForegroundDock.test.ts`：药丸是 `.engine-head` 子元素（结构守卫，防再被装饰层压住）、点击 emit `retry-queue`、窄卡隐藏头像且卡名不省略。
- `front/app/features/home/components/HomeMap.test.ts`：重试成功后 toast 文案取接口 `message`。
- 实机（后端恢复后）：`document.elementFromPoint(药丸中心)` 命中药丸自身；`失败 N` 药丸位于卡片右上角且与头像、身份块（卡名 + 模型）同一行中线。
