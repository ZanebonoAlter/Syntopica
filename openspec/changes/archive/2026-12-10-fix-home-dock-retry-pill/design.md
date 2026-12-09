# fix-home-dock-retry-pill · 设计

## 上下文

`HomeEngineCard.vue` 当前把重试片放在卡片的绝对坐标里（`position:absolute; top:78px; right:10px`），DOM 顺序在 `.engine-head` 之后、`AppTooltip`（引擎体）之前；而 `.engine-line` 是 `.engine-body` 内的 `position:relative` 元素。两者都是 `z-index:auto` 的定位元素，绘制与命中测试按 DOM 顺序 → 后序的 `.engine-line` 压在药丸上方。轨道右端又带 `mask-image` 渐隐，视觉上「透」过去，掩盖了它其实被盖住的事实。

同时 `top:78px` 是用「16 内边距 + 40 格头 + 3 gap + 18 计数行 + 3 gap + (24-28)/2」手算出来的，一旦格头高度或计数行字号变化就会漂移；用户要的是药丸在卡右上角，本来就不该在轨道坐标系里。

## 决策

1. **位置回归格头**：`.engine-head` 改 `grid-template-columns: auto minmax(0,1fr) auto`，三列 = 头像 / 身份（卡名+模型）/ 药丸。药丸是流内成员，天然与头像、卡名同一行中线对齐，没有魔数。
2. **窄卡保名**：`@container engine (max-width:149px)` 下隐藏头像（装饰性，状态另由加工线状态词与 `data-state` 承载），药丸只留「N ⟳」。1440 双卡内容宽 ~120px 时：卡名 59px + 药丸 ~36px + gap 6px ≈ 101px ≤ 120px，卡名完整。1920（~180px）三列齐全，显示「失败 N ⟳」全称。
3. **装饰层不吃指针**：`.engine-line` / `.engine-flow` / `.engine-hint` / `.engine-counts` 统一 `pointer-events: none`。浮层由 `.engine-body` 自身承接（子元素关闭命中后，事件落到父级自己的盒子上），hover 行为不变。这是纵深防御：即使将来再往卡片里叠定位层，也不会再偷走点击。
4. **结构守卫**：单测断言药丸是 `.engine-head` 的子元素而不是 `.home-engine-card` 的绝对定位子元素——把「位置」这件事变成可回归的断言，而不是靠人眼。上一轮之所以漏审，正是因为「点不到」在 jsdom 的单测里不可见（单测只验证 handler 接线，不做命中测试），且 spec 被一起改成了「骑在轨道右端」，审查对照 spec 自然通过。
5. **可见反馈**：`HomeMap.retryQueue` 成功后用响应 `message` 调 `notify.success`。失败数因内容级原因再次不变时，用户能确认动作确实执行过。

## 风险与取舍

- 隐藏头像会让 1440 下 ② 卡少一枚图标；判断依据是同格已有「打标引擎」卡名与状态词，且头像不承载状态以外的信息（状态点同时也体现在加工线状态词上）。若后续认为头像重要，可改为缩到 24px 并进一步压缩药丸内边距。
- 不改后端重试语义：qwen 返回非法 JSON 属内容问题，重试仍会失败；本 change 只保证「点了有反应、结果看得见」。

## 验证

- `HomeForegroundDock.test.ts`：药丸在 `.engine-head` 内、点击 emit `retry-queue`、窄卡隐藏头像且卡名完整。
- `HomeMap.test.ts`：成功提示取接口 `message`。
- 实机（后端恢复后）：`elementFromPoint(药丸中心)` 命中药丸；点击后 GIN 日志出现 `POST /api/tag-queue/retry`。
