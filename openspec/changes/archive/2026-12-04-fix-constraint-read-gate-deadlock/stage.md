<!-- stage: implement -->

# stage — fix-constraint-read-gate-deadlock

本 change 修的是 harness 自己的记账与归档门禁口径，不涉及任何业务域——因此**不声明** `constraint-domains`（声明了反而会把无关业务红线拉进本 change 的注入）。

阶段推进约定：

| 阶段 | 做什么 | 产物 |
| --- | --- | --- |
| propose | 立项、范围拍板（A+B+D + 存量补读） | `proposal.md` / `intent.md` |
| design | 决策与伪代码、图 | `design.md` / `design-diagram.md` / `specs/**` |
| implement | 改脚本与扩展、补烟测 | `tasks.md` 1~3 |
| verify | 门禁与真机复现 | `tasks.md` 3、7、9 |
| archive | 归档 + 主 spec 合并 + 文档同步 | `tasks.md` 8 |

实现期若发现需要追加业务域（例如补读 `scheduler.md` 的记账动作牵出新的语义约束），在**本文件**头部补 `<!-- constraint-domains: ... -->`（两处并集，只增不减），不要改 `proposal.md` 的既有声明位置。
