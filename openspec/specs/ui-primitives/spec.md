<!-- domain: ui -->

# ui-primitives Specification

## Purpose

规定前端页面对按钮、输入、开关、下拉、日历、标签页、菜单、浮层、骨架屏、分页等控件的使用方式与状态契约：页面只经公用外壳使用控件，控件状态、层级、可访问名、保存反馈与破坏性确认遵循同一套规则，并有只减不增的守卫。

## Requirements

### Requirement: 页面只经公用外壳使用控件

页面与功能组件 MUST 通过公用外壳（`AppButton` / `AppInput` / `AppToggle` / `AppSelect` / `AppDatePicker` / `AppTabs` / `AppSegmentedControl` / `AppDropdownMenu` / `AppPopover` / `AppTooltip` / `AppSkeleton` / `AppPagination` / `AppSaveStatus` / `AppDialog` / `AppProgress`）使用交互控件，SHALL NOT 新写裸 `<button>`、裸 `<select>`、原生日期输入、手写 `role="progressbar"` 或各写一套的下拉 / 菜单 / 骨架屏 / 分页。全仓裸控件的出现数 MUST 不超过登记基线，基线 MUST 只随迁移下调。`AppProgress` 包 Nuxt UI `Progress`：支持单段与多段（今日完成 + 排队中），MUST 带可读名与现在值 / 最大值，减少动态效果下无过渡动画。

#### Scenario: 新增裸按钮被守卫拦下
- **WHEN** 在任意非外壳组件里新增一个裸 `<button>`，使全仓计数超过登记基线
- **THEN** 守卫测试 MUST 失败并指出计数与基线的差

#### Scenario: 试点页不再出现裸控件
- **WHEN** 检查三栏阅读页与全局设置页的全部组件文件
- **THEN** 其中 MUST NOT 出现裸 `<select>`、原生日期输入与各写一套的分段控件 / 分页 / 骨架屏类名前缀

#### Scenario: 进度条只经 AppProgress
- **WHEN** 首页前景坞的引擎卡需要画进度条
- **THEN** 使用 `AppProgress`，其可访问名写明「打标进度」或「向量进度」并带现在值与最大值
- **AND** 对 `front/app/features/home/components/` 执行 `grep -c 'role="progressbar"'` 结果为 0

### Requirement: 公用控件状态齐全

每个公用控件 MUST 具备 default、hover、active、disabled、focus-visible 五态，带异步动作的控件 MUST 另有 loading 态；loading MUST 保留原标签并显示进行中指示，MUST NOT 以「加载中」文案替换标签。各外壳的五态表现 MUST 与已批准原型的规则页一致。

#### Scenario: 按钮五态
- **WHEN** 用鼠标悬停、按下、Tab 聚焦、置灰一个公用按钮
- **THEN** 四种反馈均可观察到，且按下不改变布局尺寸

#### Scenario: 加载态不丢标签
- **WHEN** 一个公用按钮进入 loading
- **THEN** 按钮宽度变化不超过一个图标的宽度，标签文字不变，重复点击被忽略

### Requirement: 浮层层级只取唯一档位表

所有浮层（下拉、菜单、气泡面板、弹窗、抽屉、toast、tooltip、全屏层）的层级 MUST 取自唯一档位表，样式表与组件里 MUST NOT 出现字面量层级数字。档位表 MUST 含页内浮层档，其值高于窄屏顶栏、低于弹窗；弹窗与阅读层内的浮层 MUST 高于其宿主且 MUST NOT 越过 toast。浮层表面 MUST 不透明。

#### Scenario: 页内浮层被弹窗压住
- **WHEN** 页内打开一个下拉，再打开一个弹窗
- **THEN** 弹窗遮罩盖住该下拉

#### Scenario: 弹窗内浮层可点
- **WHEN** 在弹窗里打开一个日期选择浮层
- **THEN** 浮层显示在弹窗之上且可点击

#### Scenario: 试点页无字面量层级
- **WHEN** 扫描两个试点页的组件与样式文件
- **THEN** 不出现字面量 `z-index` 数字与 Tailwind 任意值层级类

### Requirement: 图标按钮必须有可访问名

只含图标的按钮 MUST 有 `aria-label`；悬浮提示 MUST 走公用提示组件，MUST NOT 以原生 `title` 充当可访问名。任何元素 MUST NOT 在没有替代的情况下移除焦点轮廓。

#### Scenario: 读屏能报出图标按钮
- **WHEN** 用辅助技术聚焦顶栏一个图标按钮
- **THEN** 报出其 `aria-label`，而不是空文本

### Requirement: 第三方组件的样式映射到语义 token

第三方组件使用的样式变量 MUST 映射到项目 Layer 2 语义 token，并随主题切换同步变化；引入第三方组件 MUST NOT 改变既有页面已呈现的圆角、配色与字体。

#### Scenario: 暗色主题下的下拉
- **WHEN** 主题切到 dark 后打开一个下拉
- **THEN** 下拉面板、选中项、焦点环使用 dark 主题的语义 token，不出现默认配色

#### Scenario: 既有圆角不变
- **WHEN** 引入第三方组件后比较引入前后任意既有页面的圆角
- **THEN** 像素值不变

### Requirement: 组件库图标离线

公用外壳内使用的图标 MUST 在构建期打包，运行时 MUST NOT 向外部图标服务取图；图标名 MUST 已在本地子集内。

#### Scenario: 断网下库内图标仍显示
- **WHEN** 在无网络环境打开含下拉与日历的页面
- **THEN** 图标正常显示，无外部请求

### Requirement: 保存反馈统一

即时保存的字段 MUST 在成功时不提示、失败时给出错误通知并回滚到保存前的值；显式保存的表单 MUST 在保存按钮旁显示共享的状态行（保存中 / 已保存 / 失败并可重试），状态行 MUST 常驻到下一次编辑。

#### Scenario: 即时保存失败
- **WHEN** 用户切换一个即时保存的开关而后端拒绝
- **THEN** 出现错误通知，开关回到保存前的位置

#### Scenario: 显式保存三态
- **WHEN** 用户点击保存
- **THEN** 状态行依次显示保存中、已保存；失败时显示失败并提供重试

### Requirement: 破坏性操作走全局二次确认

破坏性操作（删除、清空、停用等不可逆或影响面大的动作）MUST 经全局二次确认，确认层 MUST 说明后果并以危险色标出确认按钮；各处 MUST NOT 自绘确认弹窗。

#### Scenario: 停用订阅源前确认
- **WHEN** 用户在订阅源「更多」菜单里点「停用」
- **THEN** 出现全局确认层；取消则不做任何事

### Requirement: 守卫基线只减不增

守卫测试 MUST 以登记基线约束裸 `<button>`、裸 `<select>`、原生日期输入、零散 `@keyframes`、`transition-all`、满高实心骨架（`AppSkeleton` 以 `rect` 变体填满父容器高度）的全仓出现数；基线 MUST 只能随迁移任务下调，MUST NOT 因新增而调高。

#### Scenario: 基线上调被拒
- **WHEN** 一次改动同时新增裸按钮并上调基线
- **THEN** 评审 MUST 判定违反，守卫测试的上一次基线须保留

### Requirement: 骨架屏与内容同形

页面内数据区的加载占位 MUST 用 `AppSkeleton` 按最终内容的版式拼出同形骨架：行数、行高、行距与分栏比例对齐内容，数据到达时占位区高度 MUST 与内容区一致、SHALL NOT 因换骨架产生跳动。由多个元素组成的内容区（列表、卡片组、数字加图表）MUST NOT 用单块实心矩形顶替整块内容；`AppSkeleton` 以 `rect` 变体填满父容器全部高度（`height="100%"`）的用法全仓 MUST 不超过登记基线 0。骨架底色在明暗两套主题下 MUST 与所在表面可辨（暗色主题下底色 MUST 比所在表面亮），调用点 MUST NOT 自带骨架颜色或动画，MUST NOT 新写骨架屏类名前缀。

#### Scenario: 首页前景坞加载态
- **WHEN** 首页前景坞任一格进入加载态
- **THEN** 该格渲染与最终内容同形的骨架（数字条、说明条、点阵占位、榜单行、卡片行等对应件），数据到达前后该格视觉区高度不变

#### Scenario: 新增满高实心骨架被守卫拦下
- **WHEN** 任一组件新写 `<AppSkeleton variant="rect" height="100%" … />` 使全仓计数超过基线 0
- **THEN** 控件基线守卫测试 MUST 失败并指出计数与基线的差

#### Scenario: 暗色主题下的加载占位
- **WHEN** 深色主题下任意列表或卡片显示 `AppSkeleton`
- **THEN** 底色比所在表面亮一档，轮廓可辨，不是黑块
