## 原话

- U1 「先走A，顺带解释下」（2026-12-16 09:21，对 arch-remediation.md A 档「守门」5 项的批准）
- U2 「以后调整表结构（增加或删除）……跨版本升级可以避免很多麻烦」（2026-12-15，对机器守门的偏好：规则要能拦，不靠自觉）

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 五条后端架构守门规则全部有机器检查：跨域深路径 import（含自定义子包）、handler 不直接碰 DB、测试文件参与 lint、共享模型白名单与实际一致、每个域三层齐全 | 让主线程跑一遍 golangci-lint 和 check-standards 给你看：每条规则各拦住一个故意写坏的样例，现有代码零新增报错 | U1 |
| G2 | 存量违规用带注释的基线豁免，基线只降不升：新代码违规立刻红，老代码不改不红 | 让主线程数给你看：基线文件数和违规处数与 design 里登记的一致；再故意加一处看它变红 | U1、U2 |

## 不做

- N1 不修存量违规本身（9 个 handler 碰 DB、6 处漏网 import、admin 无 service 等）——那是 B 档的活，本 change 只登记不修。（U1）
- N2 不动业务代码行为；除「让 lint 过」所需的 import 路径调整外不改任何函数体。
- N3 不加新 linter 插件；只用 depguard、现有 golangci 内置 linter、`go vet` 自定义 analyzer 或一条架构测试。（U2）

## 来源

来自 `establish-performance-baseline` 的 `G3`（arch-remediation.md A 档）
