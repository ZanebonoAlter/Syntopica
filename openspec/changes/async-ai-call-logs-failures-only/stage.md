<!-- stage: implement -->
<!-- constraint-domains: ai-summary, data-enrichment -->

# I1 · ai_call_logs 异步写 + 默认只记失败 + UNLOGGED

打标积压清库时写 ai_call_logs 是全站第一慢 SQL。改成后台批量写、默认只记失败与降级（成功记录留开关 off / sampled / all）、表改 UNLOGGED；新增小时计数表喂观测面板，数字不因少记成功而失真。
