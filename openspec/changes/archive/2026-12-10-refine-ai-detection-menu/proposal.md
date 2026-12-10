<!-- complexity: simple -->
<!-- ui-impact: minor -->
<!-- diagrams: none(只改一个下拉菜单里两行文案和一项显示条件，界面结构、布局、交互流程都没动，画出来跟现在一样) -->
<!-- constraint-domains: content-enrichment -->
<!-- intent: pinned -->

## Why

文章详情「更多操作」菜单的「手动操作」分组里同时摆着「标记为疑似 AI 生成」「取消疑似 AI 标记」「交由模型重新判定」三项：后两项并列摆着，用户不知道当前这篇文章到底算不算该点哪个；而「交由模型重新判定」这个词也看不出点下去会发生什么。用户明确要求改掉这两点。

## What Changes

- 「交由模型重新判定」改名为「判定是否AI生成」，语义不变（仍是把判定交回模型，入队一条异步判定作业）。
- 「标记为疑似 AI 生成」与「取消疑似 AI 标记」改为互斥渲染：按文章当前判定状态二选一——判定状态是「疑似 AI 生成」时只出现「取消疑似 AI 标记」，其余状态（未判定 / 已确认非 AI）只出现「标记为疑似 AI 生成」。
- 后端接口、判定链路、判定阈值、AI 能力绑定一律不动。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `ai-generated-article-detection`: 新增「疑似 AI 人工操作菜单的呈现」requirement——人工标记项按判定状态互斥呈现，交回模型的入口文案固定为「判定是否AI生成」。

## Impact

- 前端组件：`front/app/features/articles/components/ArticleStatusMenu.vue`（菜单项文案与条件渲染）
- 前端测试：`front/app/features/articles/components/ArticleStatusMenu.test.ts`
- 无后端代码、无接口、无数据模型、无配置改动
- 判定状态来源不变：`articles.ai_detection_status` → 归一化字段 `aiDetectionStatus`（`front/app/api/normalizers/article.ts`）
