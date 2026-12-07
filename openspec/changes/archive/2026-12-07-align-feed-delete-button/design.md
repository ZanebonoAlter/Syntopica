## Context

删除按钮已由 AppButton 渲染，但旧 CSS 固定宽高、覆盖危险色，并且模板未启用图标模式。

## Goals / Non-Goals

修正删除图标与按钮外观；不改刷新按钮、删除流程或 API。

## Decisions

用 AppButton 的 danger、sm 和 icon-only，并显式给 `class="size-[34px]"` 保留原方形占位——`icon-only` 只清内边距，方形尺寸得靠尺寸类给（单独 icon-only 会得到图标宽的窄条）。危险确认、提示与无障碍名称不变。继续使用现有全局危险确认。

## Risks / Trade-offs

危险按钮变为标准实心样式；沿用主题色，不增加自定义危险色。禁用条件仍为 `loading`（全局请求在途），不改变“源刷新中…”的长尾阶段行为。
