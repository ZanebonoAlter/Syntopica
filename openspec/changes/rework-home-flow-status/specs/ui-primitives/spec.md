## MODIFIED Requirements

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
