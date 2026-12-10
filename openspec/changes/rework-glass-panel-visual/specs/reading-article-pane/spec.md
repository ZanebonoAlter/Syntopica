## MODIFIED Requirements

### Requirement: 主体背景为暖米色微渐变、无纹理

文章主体滚动区背景 MUST 为**不透明冷白纸面**（`--panel-paper`，editorial `#f8f9fb` / dark `#0e161d`），MUST NOT 叠加噪点/纹理层，MUST NOT 使用暖米色渐变。纸面的 loading 骨架 MUST 用 `--color-pane-skeleton`（editorial `#e6e9ee` / dark `#22303d`），MUST NOT 落回全局暖色骨架。纸面 MUST NOT 做玻璃（长文需要稳定底色）。

#### Scenario: 打开文章

- **WHEN** 用户选中任一文章进入预览模式
- **THEN** 主体背景是不透明冷白纸面，正文区域无可见颗粒或纹理，无暖米渐变

### Requirement: 文章主体采用 reader 阅读列版式

阅读页右侧文章主体区（预览模式）MUST 以单列居中阅读版式呈现文章：正文、元信息、标签、导语、AI 整理稿同列对齐（标题与图片/表格允许 breakout 略宽于列——2026-09-17 用户反馈标题受限于列内显拘谨，改为随 breakout 机制扩展），列宽 MUST NOT 超过 840px（reader 语义放宽档，2026-09-17 用户超宽屏反馈后从 760 上调，约 50 汉字/行的舒适上限），面板窄于该宽度时取面板可用宽度。**breakout 的额外宽度 MUST 按容器可用宽度收敛**（容器查询 `container-type: inline-size` + `cqw`，收敛值 `clamp(0, 100cqw - min(840px, 100cqw), 200px)`），MUST NOT 按视口宽度硬算——阅读层三栏下正文列右侧没有视口边界那么远，按视口算会溢出面板被裁；MUST NOT 因此改动 840px 列宽。列内元素 MUST NOT 以带边框+投影的独立卡片呈现（去卡片化）；分区 MUST 依赖留白与细分隔线。

**文章标题与导语 MUST 使用无衬线**（`var(--font-sans)`，自托管 Noto Sans SC），**正文段落 MUST 保留衬线**（`var(--font-serif)`）——衬线只留文章正文。标题基准尺寸在 1.7–2.25rem 区间，MUST NOT 恢复至旧版 clamp(2rem, 4vw, 2.9rem) 的通栏大标题形态。标题上方 MUST 呈现红色 kicker 小标（字距加宽）+ 短红色细线（编辑签名元素）。

#### Scenario: 宽屏阅读列收窄

- **WHEN** 用户在宽屏（≥1440px）打开选中文章的预览模式
- **THEN** 正文列宽不超过 840px 且居中，正文行文长度与列宽一致，无通栏长行

#### Scenario: 面板窄于阅读列

- **WHEN** 右侧面板可用宽度小于 840px（含分栏拖窄、窄视口）
- **THEN** 阅读列取面板可用宽度，内容不横向溢出

#### Scenario: 去卡片化

- **WHEN** 文章带 AI 整理稿或简介导语
- **THEN** 各信息块之间以留白与分隔线区分，不出现带边框、投影的层叠卡片

#### Scenario: 衬线只留正文

- **WHEN** 文章渲染标题、导语与正文
- **THEN** 标题与导语是无衬线，正文段落是衬线
