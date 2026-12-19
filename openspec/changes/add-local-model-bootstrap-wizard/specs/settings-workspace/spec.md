## ADDED Requirements

### Requirement: AI 模型页本地模型引导子视图

设置页 AI 模型 section SHALL 提供本地模型引导子视图，由 URL 查询参数 `setup=local` 承载（`/settings?section=ai-providers&setup=local`）；进入后子视图整块替换主从分栏，页头提供「返回模型列表」移除 `setup` 回到主从分栏。入口 SHALL 有两处：零供应商空态卡片内的「本地模型引导」按钮（主）与同一页工具栏的「本地模型引导」按钮（次）。子视图 SHALL 纵向常显四步区块（① 环境预检、② 内存与上下文、③ 下载、④ 配置并启动），未解锁的区块 SHALL 灰显并在块头写明前置条件、其内操作不可触发；刷新或深链进入 SHALL 由后端状态还原四步进度与上下文 / 手填内存 / 运行时路径。子视图 SHALL NOT 改变设置页左导航的既有未配置红点口径；引导完成产生可用模型后，「AI 模型」红点 SHALL 按既有保存后刷新路径消失。

#### Scenario: 空态卡片作为入口
- **WHEN** 用户打开 `/settings?section=ai-providers` 且没有任何供应商
- **THEN** 既有空态卡片 SHALL 出现「本地模型引导」按钮；点击后地址栏变为 `section=ai-providers&setup=local` 并渲染四步子视图

#### Scenario: 有供应商时工具栏仍可进入
- **WHEN** 已有供应商且用户点工具栏的「本地模型引导」
- **THEN** 工作区 SHALL 切到四步子视图（同一 `setup=local` 参数），原有主从分栏在返回后保持不变

#### Scenario: 未解锁区块灰显写前置条件
- **WHEN** 子视图刚打开、环境预检尚未通过且两个模型都未下载
- **THEN** ③ 下载区块 SHALL 灰显并写明阻断或前置条件（如运行时未找到 / 请先完成环境预检），④ 配置并启动区块 SHALL 灰显并写明「两个模型下载完成后可配置」，两块内的按钮均不可点

#### Scenario: 返回清除 setup 参数
- **WHEN** 用户在子视图点「返回模型列表」
- **THEN** 地址栏 SHALL 移除 `setup` 参数，AI 模型页恢复主从分栏并保留其它查询参数（如 `model`）
