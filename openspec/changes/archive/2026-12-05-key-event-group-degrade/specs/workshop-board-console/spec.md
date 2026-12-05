## MODIFIED Requirements

### Requirement: 关键事件标签布局与横向滚动

事件标签 SHALL 呈上下两带分布在生命线两侧，每条 MUST 一根引线连回自己圆点（静态可辨日期）；标题 MUST 完整呈现、MUST NOT 省略号截断。同日多条 SHALL 树形分叉，组内引线 MUST NOT 穿标签；同带同层标签 MUST NOT 重叠（间隙 ≥ 4px）。行高 SHALL 随层数自适应。

行内列宽 SHALL 均分且不低于 64px；超出舞台 SHALL 由容器内横滚承接、行头常驻可见，MUST NOT 压缩列宽；滚动时 SHALL 保持选中日在视口内。悬停标签或节点 SHALL 加重其引线、节点与轴头日期，MUST NOT 改 `selectedDate` / `selectedLane`。

点节点或标签 SHALL 写入相同的选中日；本视图 SHALL 只读、MUST NOT 提供注记写入口，行头 MUST NOT 可选中（无联动下游，避免假联动）。

#### Scenario: 每条标签有引线连回圆点

- **WHEN** 某行的两条标签分处生命线上下两侧
- **THEN** 每条标签 SHALL 各有一根引线连回它自己的圆点，MUST NOT 出现无引线的标签

#### Scenario: 同日多条事件

- **WHEN** 11-12 某持久化话题有 3 条确认事件，且该行空间足够放下 3 层
- **THEN** 该行在 11-12 列 SHALL 显示 3 个节点与 3 个互不重叠的标签，MUST NOT 合并成 1 条或只显示第一条
- **AND** 三条标签 SHALL 由并排主干分叉到上下堆叠的位置，组内引线 MUST NOT 穿过组内标签

#### Scenario: 标签不截断

- **WHEN** 事件标题为「婚外情曝光触发董事会调查与罢免程序」
- **THEN** 标签 SHALL 完整显示该标题，MUST NOT 渲染为省略号残句

#### Scenario: 收起按上带下带合计层数逐行判定

- **WHEN** 某行有 5 个同日组，其中 12-04 的 3 条事件放不下，其余 4 组各自放得下
- **THEN** 该行 SHALL 只把放不下的这一组降级为节点 + 计数，其余 4 组 SHALL 照常显示完整标题，MUST NOT 因该组放不下就连坐撤下整行标题
- **AND** 降级顺序 SHALL 按「独排即放不下者优先 → 其余按组横向占用成本降序」排列；选中日组 MUST NOT 参与标签降级

#### Scenario: 层数超限才收起标签

- **WHEN** 某行的所有同日组都放不下，或降级到只剩一组仍归带溢出
- **THEN** 该行 SHALL 整行收起为「节点 + 计数」，事件名称改由该行选中日的日聚焦卡片呈现，MUST NOT 只保留部分组却让标签互相重叠或溢出容器
- **AND** 层数未超限的行 SHALL 照常显示事件名称，MUST NOT 让一行超限连坐收走其它行

#### Scenario: 降级组只保留节点与计数

- **WHEN** 某组因空间不足被降级
- **THEN** 该日 SHALL 只出现 1 个节点（日期前缀 + 计数点阵）+ 节点下方就地展开的事件列表，MUST NOT 在轴右侧继续出现横向标签
- **AND** 该日的事件标题 SHALL 在列表里逐条完整可读（MUST NOT 省略号截断），MUST NOT 丢失

#### Scenario: 降级列表自适扩容

- **WHEN** 降级组有 3 条事件、最长标题自然宽超过一列
- **THEN** 列表 SHALL 先按内容宽展开；行体右缘放不下时 SHALL 折行显示并相应增高行高，MUST NOT 用省略号截断标题，MUST NOT 覆盖相邻列的节点或标签
- **AND** 同一行存在多个降级组时，各列表 MUST NOT 互相重叠

#### Scenario: 长窗仍看得见事件名称

- **WHEN** 观察窗超过 30 日（可见日更多、列更稀）
- **THEN** 行内 SHALL 照常显示事件名称，MUST NOT 仅因观察窗天数长就整体收成节点；标签层数未超上限时 MUST NOT 收起

#### Scenario: 左键拖拽平移

- **WHEN** 用户在时间轴空白处按住左键向右拖动超过 5px
- **THEN** 时间轴 SHALL 随指针平移且列宽保持不变；位移未超 5px 的按下 SHALL 视为点选，MUST NOT 触发平移

#### Scenario: 列宽均分填满

- **WHEN** 视口宽 2560px、可见 14 天
- **THEN** 每列 SHALL 均分可用宽度（约 165px），MUST NOT 固定成小列宽而在右侧留白

#### Scenario: 展开关联文章

- **WHEN** 某事件在确认时冻结了 5 篇关联文章，用户点「关联文章 5 篇」
- **THEN** 该事件的日聚焦卡片 SHALL 就地展开这 5 篇的标题、来源与日期，再点一次 SHALL 收起

#### Scenario: 文章预览闭合

- **WHEN** 用户点展开列表中的某篇文章，进入站内阅读预览后再关闭
- **THEN** 界面 SHALL 回到原事件卡，卡片 SHALL 保持展开态，滚动位置 MUST NOT 跳回顶部

#### Scenario: 无关联文章

- **WHEN** 某事件确认时没有冻结任何文章
- **THEN** 卡片 MUST NOT 显示「关联文章」入口，MUST NOT 用空列表占位

#### Scenario: 贴右缘的标签不越界

- **WHEN** 某日期的标签按自然宽度排在行尾、右侧空间不足
- **THEN** 该标签 SHALL 整体左移贴住行容器右缘，MUST NOT 越出行容器，MUST NOT 用省略号缩短标题

#### Scenario: 宽列横向滚动

- **WHEN** 用户切到 30 天，行内总宽超出主舞台
- **THEN** 日期轴 SHALL 在舞台容器内横向滚动，行头 SHALL 保持可见，当前选中日 SHALL 自动滚入视口，MUST NOT 压缩列宽或让标签重叠

#### Scenario: 悬停强调不改变选中态

- **WHEN** 用户悬停在某条事件标签上
- **THEN** 该事件的引线、节点与轴头对应日期 SHALL 加重，移开即恢复；`selectedDate` 与 `selectedLane` MUST NOT 变化，MUST NOT 出现「悬停即选中」

#### Scenario: 无确认事件

- **WHEN** 观察窗内该版块没有 confirmed 注记
- **THEN** 本视图 SHALL 照常渲染行与日期轴并显示「这段时间没有确认的关键事件」说明，MUST NOT 用空白轴冒充有内容，MUST NOT 隐藏视图切换入口

#### Scenario: 读取失败

- **WHEN** 版块级关键事件读取失败
- **THEN** 本视图 SHALL 显示错误说明与重试入口，MUST NOT 显示为 0 条事件

#### Scenario: 刷新失败保留上次内容

- **WHEN** 版块级关键事件刷新失败但此前已有内容
- **THEN** 本视图 SHALL 保留上次内容并标明数据陈旧，MUST NOT 清空成空轴，MUST NOT 冒称 0 条事件

#### Scenario: 窄屏不渲染

- **WHEN** 视口宽度小于 768px
- **THEN** 本视图与其切换按钮 MUST NOT 渲染，沿用版块摘要的既有窄屏降级

## ADDED Requirements

### Requirement: 关键事件空间不足时的降级粒度

空间不足时 SHALL 先以**同日组**为单位降级（整组撤下标签、退化为节点 + 计数），整行收起只作最后兜底。独排即放不下的组（几何溢出 / 引线穿组内标签 / 自身条数超层数上限）SHALL 优先降级，其余按组横向占用成本降序；选中日组 MUST NOT 参与标签降级（名称由该日聚焦卡片承接）。放得下的组 MUST 照常显示完整标题，MUST NOT 连坐撤下。判定 MUST NOT 按观察窗天数一刀切。

降级组（含整行收起）节点 SHALL 以「日期前缀 + 计数点阵」表达条数，条数或列宽超过点阵上限时 SHALL 退化为数字计数。降级组 SHALL 在节点下方**就地竖排展开当日事件列表**（每条一行、完整标题、不截断），并由一根引线连回节点；列表宽度 SHALL 优先按内容展开，行体右缘不足时 SHALL 折行并相应增高行高（自适扩容），MUST NOT 压住相邻列的节点或标签。被降级事件 MUST NOT 丢数据：该行选中日的日聚焦卡片 SHALL 仍能读到当日全部事件。

#### Scenario: 独排即放不下的组优先降级

- **WHEN** 某行有 4 条 260px 的组（可排 4 层）与 5 条 80px 的组（自身条数就超 4 层上限）
- **THEN** SHALL 先降级 5 条组，4 条组 SHALL 保留完整标题，MUST NOT 先撤下能显示的高成本组
- **AND** MUST NOT 因降级顺序错误导致两组全被降级

#### Scenario: 点阵上限退化为数字

- **WHEN** 降级组当日条数超过点阵上限，或列宽不足以容纳「日期 + 点阵」
- **THEN** 节点 SHALL 退化为「日期前缀 + `★N`」数字计数，MUST NOT 越出本列
- **AND** 无论点阵还是数字，悬停 SHALL 仍列出当日全部标题
