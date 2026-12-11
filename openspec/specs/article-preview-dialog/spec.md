<!-- domain: ui, reading -->

# article-preview-dialog Specification

## Purpose
文章预览弹窗（tags 域日报/版块共用的 `ArticlePreviewModal`）的能力契约：AppDialog 宿主内嵌 `ArticleContentView`，弹窗内容区持有确定高度，文本预览与内嵌网页（iframe）两种视图模式都撑满弹窗可用高度，不因宿主高度链断裂而塌陷。

## Requirements

### Requirement: 预览弹窗内容区持有确定高度

文章预览弹窗的内容区 MUST 携带显式确定高度（基于 AppDialog 85vh 上限扣除 header 与 body 内边距），MUST NOT 依赖 `flex: 1` 从非 flex 宿主解析高度；弹窗总高度 MUST NOT 超出 AppDialog 的 85vh 上限（内容区高度 + header + body padding ≤ 85vh），MUST NOT 出现弹窗 body 与内容区双滚动条。

#### Scenario: 切换到内嵌网页模式

- **WHEN** 用户在文章预览弹窗中点击「切换到内嵌网页」
- **THEN** iframe 撑满弹窗内容区可用高度（而非浏览器默认 ~150px），加载中/失败态浮层同样铺满内容区

#### Scenario: 文本预览模式内部滚动

- **WHEN** 用户在文章预览弹窗中查看文本预览且内容超长
- **THEN** 滚动发生在内容区内部，弹窗总高度不超过 85vh，工具栏保持可见

#### Scenario: 高度契约结构锚点

- **WHEN** 渲染 `ArticlePreviewModal` 且选中文章存在
- **THEN** 内容区元素携带显式高度声明（组件测试可断言的结构契约），`ArticleContentView` 渲染于内容区内

### Requirement: 预览默认显示译文并可手动切回原文

文章预览（阅读页右栏与预览弹窗共用的 `ArticleContentView`）SHALL 在文章存在有效译文时默认显示译文与译名，并在工具栏「更多操作」（⋯）菜单的内容源切换里提供「译文」选项供切回原始内容 / Firecrawl 全文；无译文时预览与现状一致。译文切换 MUST 只读取独立译文，不得修改原文；翻译失败时原文 SHALL 仍完整可读并可重试。MUST NOT 在预览正文上方新增切换区、按钮或状态条，MUST NOT 新增弹窗、抽屉或页面。

#### Scenario: 已有译文时默认显示译文

- **WHEN** 用户打开一篇已生成译文的文章
- **THEN** 预览正文默认是中文译文、标题显示译名，⋯ 菜单的内容源切换里出现「译文」且为选中态，可切回原始内容

#### Scenario: 无译文时按需触发

- **WHEN** 文章尚无译文，用户在 ⋯ 菜单点「翻译本篇」
- **THEN** 菜单项显示翻译中，成功后预览自动切到译文；该触发不要求开启 feed 自动翻译开关

#### Scenario: 翻译失败仍可读原文

- **WHEN** 手动翻译失败或超时
- **THEN** ⋯ 菜单内出现可重试的错误提示，正文与标题仍显示原文，不出现空白或卡死

#### Scenario: 正文上方不新增任何控件

- **WHEN** 渲染带译文的文章预览
- **THEN** 正文滚动区内除译文正文与译名外没有任何翻译相关控件，切换与手动操作全部在工具栏菜单内
