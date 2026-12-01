
## 不变量检查的正确方向：缺省中性 + 金丝雀，不是枚举专名

用户否掉了「给包内不变量 smoke 补关键词词表」的原方案（review R-1 建议①）。理由：枚举消费方专名是无界黑洞——每接一个新项目就要重补一遍，且它只能证明「我想到的那些名字没出现」，证不了「包行为中性」。

正确方向是两条可判定的性质：
(a) **缺省值中性**：`resolveProfile({})` 的每个消费方字段（docs.*/stack.*Root/devProcess.patterns/pidfiles/startCommand/domains/schema）必须为空；并且**字段清单必须登记**——新增字段未登记即失败。这样以后谁加默认值立刻红，是完整的（字段集合有限且封闭）。
(b) **金丝雀项目**：造一个名字全陌生的临时消费方仓（schema=acme-workflow、backend.root=srv-java、frontend.root=web-ui、scripts.root=tools/ci、docs.root=manual、patterns=["acme-agent-"]、domains=[alpha,beta]），逐个跑包内脚本，断言两件事：输出出现金丝雀自己的名字（证明真读配置）、输出不出现 Syntopica/backend-go/front//syntopica-ui/docs/reference（证明没有旧缺省混进来），以及「静默用默认值/静默跳过」也要红。
(c) 词表降级为单关键词 `syntopica` 的绊线（历史漏点报警），注释写明「不是完备性保证」。

类级原则 D8「包只放机制，不放内容」：单项目一次性脚本（merge-spec-family 的业务族文案、browser-leak-guard 的单元名）回消费方走 overrides；消费方事实只能经 .pi/project.json / openspec/config.yaml 进入。

**引用**：openspec/changes/consume-harness-package/review.md:R-1、openspec/changes/consume-harness-package/design.md:D8

<!-- pinned 2026-12-01T09:38:20Z -->
