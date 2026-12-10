## MODIFIED Requirements

### Requirement: 动效 token 单一来源

动效时长与缓动 MUST 只定义在全局样式入口的 token 中（fast 120ms、base 200ms、slow 320ms、骨架扫描周期 `--duration-skeleton` 1400ms；进场 ease-out、出场 ease-in、位移 ease-in-out）；公用外壳的样式 MUST 只引用 token，MUST NOT 写死时长数值。默认过渡的时长与缓动 MUST 与 token 的 base 档一致。

#### Scenario: 公用外壳不写死时长
- **WHEN** 扫描公用外壳目录下的样式
- **THEN** 不出现字面量时长（`ms` / `s` 结尾的数值），过渡只引用 token

#### Scenario: 默认过渡跟随 token
- **WHEN** 把 base 时长从 200ms 改为 240ms
- **THEN** 所有未显式指定时长的颜色过渡随之变为 240ms

## ADDED Requirements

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
