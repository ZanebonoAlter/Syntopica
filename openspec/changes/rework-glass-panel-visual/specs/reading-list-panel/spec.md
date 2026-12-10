## MODIFIED Requirements

### Requirement: 文章列表采用行式布局与统一 surface

阅读页文章列表面板 MUST 以行式列表呈现文章（每行 = 标题 ≤2 行 + 元数据行）；面板本体 MUST 使用**玻璃表面**（与左栏同档的 `--glass-bg` + `blur(--glass-blur)` + 双线描边 + 单层 `--glass-shadow`），列表行 MUST 用**不透明冷白行卡**（`var(--glass-card)`）承载，行间以 8px 留白分层，MUST NOT 用米黄底（`--color-bg-elevated`）、MUST NOT 以投影堆叠卡片框。选中行 MUST 以 accent-subtle 底 + 左侧 accent 竖条标识，MUST NOT 额外加卡片投影；已读行沿用整行弱化。列表内容口径不变：`GET /api/articles` MUST NOT 携带正文类大字段，导语只给 ≤200 字符纯文本 excerpt。

#### Scenario: 面板单一 surface
- **WHEN** 用户打开阅读页中间栏（任意选中视图）
- **THEN** 头部行与文章行处在同一块玻璃表面上，文章行是冷白行卡、行间 8px 留白，无米黄底与白色/奶油色块拼贴

#### Scenario: 行内元数据去重
- **WHEN** 用户选中单个 feed 查看列表
- **THEN** 行内元数据为「相对时间 · 作者」（不重复显示 feed 名，来源名仅在头部出现）
- **WHEN** 用户在「全部文章/收藏夹/分类」视图
- **THEN** 行内元数据为「相对时间 · 来源 feed 名」；两者均单行省略号截断，不换行

## ADDED Requirements

### Requirement: 列表与左栏的空态错误态按区给原因

阅读层列表与左栏的空态 / 错误态 SHALL **按区**给各自的原因（分类与版块 / 文章列表 / 文章正文各不同），错误态 MUST 带重试动作；MUST NOT 多区共用一句无名错误（如「出错了」「读取失败」而不说清什么失败）。空态 MUST NOT 填 0，MUST NOT 显示具体读数。

#### Scenario: 错误态说清什么失败

- **WHEN** 文章列表端点失败
- **THEN** 该区显示端点级原因（如「文章列表读取失败」）并提供重试，其它区不受影响

#### Scenario: 空态按区给空因

- **WHEN** 某区没有数据
- **THEN** 该区显示自己的空因，不与其它区共用同一句文案，也不出现 0 值读数
