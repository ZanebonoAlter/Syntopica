<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- constraint-domains: home-pipeline -->
<!-- intent: pinned -->
<!-- diagrams: none(只挪卡内重试按钮的位置并显示既有接口文案，队列与日报流程不变) -->

# fix-home-dock-retry-pill · 提案

## Why

上一档 `rework-home-dock-visual-first` 把引擎卡的失败重试片挪到了加工线右端（R-30，为躲开「挤卡名」），留下两个用户当场可见的缺陷：① 药丸是早序绝对定位兄弟，被后序 `.engine-line`（`position:relative`）在绘制与命中测试上压住，点击落在轨道上——后端日志证实 23:16 重启后 `/api/tag-queue/retry` 一次都没进来；② 位置本身也不对，用户要的是**卡片右上角**，不是骑在轨道上（U1/U2，2026-12-09）。

另外成功后没有可见反馈：接口返回的「已重试 N 个失败任务」被丢弃，重试后失败数不变时用户无法区分「没点动」和「点了又失败」。

## What Changes

- 失败重试片回到**格头右端（卡片右上角）**：成为 `.engine-head` 的流内成员（grid 第三列），垂直居中对齐头像与卡名；删掉 `top: 78px` 绝对定位与「有药丸时状态词左移」的补偿规则。
- 窄卡（`@container engine (max-width: 149px)`）保住卡名：隐藏装饰性头像、药丸只留「N ⟳」，`打标引擎` 四个字任何时候都不被挤成省略号。
- 加工线装饰层不再吃指针：`.engine-line` / `.engine-flow` / `.engine-hint` / `.engine-counts` 全部 `pointer-events: none`，浮层仍由 `.engine-body` 承接。
- 重试成功后用接口返回的文案给一次 success 提示（「已重试 N 个失败任务」），失败数不变时用户能确认「确实点动了、是又失败了」。
- spec 写回：`前景坞：失败徽章与日报 AI 判定` 的位置条款改为「格头右端」，并新增场景「药丸不被装饰层遮挡」。

## Capabilities

- **Modified Capabilities**：`home-pipeline-map`（`前景坞：失败徽章与日报 AI 判定` 的位置与可点击性条款）

## Impact

- 代码：`front/app/features/home/components/HomeEngineCard.vue`（结构 + 样式）、`HomeMap.vue`（成功提示）。
- 不改后端、不加接口、不改轮询；`POST /api/tag-queue/retry` 语义不变（失败多的行仍会再失败——那是 qwen 返回非法 JSON 的内容问题，本 change 不碰）。
- 测试：`HomeForegroundDock.test.ts`（结构守卫 + 窄卡不挤名）、`HomeMap.test.ts`（成功提示）。
