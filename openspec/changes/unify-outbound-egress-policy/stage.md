<!-- stage: verify -->
<!-- constraint-domains: reading, discovery, data-enrichment -->

# stage — unify-outbound-egress-policy

出站策略横跨三个业务域：`reading`（feed 拉取 / 建源 / 预览）、`discovery`（候选可用性检测与私网授权）、`data-enrichment`（信号页抓取，本次显式维持直连，须核对不被误改）。
