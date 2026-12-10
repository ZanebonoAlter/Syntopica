<!-- domain: ui -->

# frontend-motion-contract Specification

## Purpose

规定前端动效的 token 与纪律：时长、缓动、按压、焦点环、浮层进出场只有一个来源，所有组件（含第三方组件）与减动降级遵循同一套规则，并以只减不增的守卫约束零散动画。

## Requirements

### Requirement: 动效 token 单一来源

动效时长与缓动 MUST 只定义在全局样式入口的 token 中（fast 120ms、base 200ms、slow 320ms、骨架扫描周期 `--duration-skeleton` 1400ms；进场 ease-out、出场 ease-in、位移 ease-in-out）；公用外壳的样式 MUST 只引用 token，MUST NOT 写死时长数值。默认过渡的时长与缓动 MUST 与 token 的 base 档一致。

#### Scenario: 公用外壳不写死时长
- **WHEN** 扫描公用外壳目录下的样式
- **THEN** 不出现字面量时长（`ms` / `s` 结尾的数值），过渡只引用 token

#### Scenario: 默认过渡跟随 token
- **WHEN** 把 base 时长从 200ms 改为 240ms
- **THEN** 所有未显式指定时长的颜色过渡随之变为 240ms

### Requirement: 按压与焦点反馈

实心与描边按钮按下时 MUST 同时缩小（不超过 2%）并加深颜色；ghost 与纯图标按钮 MUST 只加深。焦点环 MUST 为 2px、偏移 2px、使用主题的焦点色，且仅在 `:focus-visible` 时出现。

#### Scenario: 按下实心按钮
- **WHEN** 按下一个实心按钮
- **THEN** 它在 fast 时长内缩小到 98% 并加深，松手恢复；布局不位移

#### Scenario: 鼠标点击不亮焦点环
- **WHEN** 用鼠标点击一个按钮
- **THEN** 不出现焦点环；改用 Tab 聚焦时出现 2px 焦点环

### Requirement: 浮层进出场

下拉、菜单、气泡面板、日期选择的进场 MUST 为 base 时长的透明度渐入加不超过 8px 的位移，出场 MUST 为 fast 时长的反向；Esc 与点外部 MUST 立即触发关闭。

#### Scenario: 打开再关闭一个下拉
- **WHEN** 点击打开下拉，随后按 Esc
- **THEN** 进场约 200ms、出场约 120ms，关闭后焦点回到触发控件

### Requirement: 减动降级

系统开启「减少动态效果」时，所有 CSS 过渡与动画 MUST 近乎即时完成，SHALL NOT 保留位移动画；该降级 MUST 对第三方组件同样生效。

#### Scenario: 减动下打开浮层
- **WHEN** 开启 `prefers-reduced-motion: reduce` 后打开任意浮层
- **THEN** 浮层直接出现，无位移与渐变过程

### Requirement: 动画只用于解释状态变化

动画 MUST 只使用 `transform` 与 `opacity`，MUST NOT 动画布局属性，MUST NOT 使用 `transition-all`；加载指示 MUST 复用共享的 spinner、pulse 或骨架屏动画，MUST NOT 新写无限循环的脉冲。登记在册的例外（整页翻页时间线）以外的零散 `@keyframes` 数量 MUST 不超过登记基线且只减不增。

#### Scenario: 新增零散 keyframes 被拦
- **WHEN** 某组件新写一个名称独有的 `@keyframes` 使全仓计数超过基线
- **THEN** 守卫测试 MUST 失败

#### Scenario: 骨架屏不闪烁
- **WHEN** 列表进入加载态
- **THEN** 骨架屏使用共享的 shimmer 动画，不出现忽明忽暗的脉冲

### Requirement: 骨架 shimmer 只动高光层

共享骨架动画 MUST 作用在独立的高光层上且只动画 `transform`；骨架底色 MUST 保持静止并在整个动画周期内可见；高光层 MUST 被骨架行裁剪，MUST NOT 越出骨架行盖住相邻内容；扫描周期 MUST 使用 `--duration-skeleton`（不低于 1 秒，低于 1 秒会被读成闪烁）。开启「减少动态效果」时高光层 MUST 静止，底色保持可辨。

#### Scenario: 大块占位扫描时
- **WHEN** 一块高度超过三行文字的骨架处于加载态
- **THEN** 底色始终在位，只有一道高光从左向右扫过，且高光不出现在骨架行边界之外

#### Scenario: 相邻两块同时加载
- **WHEN** 同一容器内相邻两个区域都在加载
- **THEN** 两块骨架各自扫描，互不覆盖

#### Scenario: 减动下的骨架
- **WHEN** 开启 `prefers-reduced-motion: reduce` 后页面出现骨架
- **THEN** 高光静止，底色仍可辨，不出现空白
