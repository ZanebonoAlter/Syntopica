## MODIFIED Requirements

### Requirement: 守卫基线只减不增

守卫测试 MUST 以登记基线约束裸 `<button>`、裸 `<select>`、原生日期输入、零散 `@keyframes`、`transition-all`、满高实心骨架（`AppSkeleton` 以 `rect` 变体填满父容器高度）的全仓出现数；基线 MUST 只能随迁移任务下调，MUST NOT 因新增而调高。

#### Scenario: 基线上调被拒
- **WHEN** 一次改动同时新增裸按钮并上调基线
- **THEN** 评审 MUST 判定违反，守卫测试的上一次基线须保留

## ADDED Requirements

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
