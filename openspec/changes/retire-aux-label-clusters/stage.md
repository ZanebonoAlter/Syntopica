<!-- stage: implement -->
<!-- constraint-domains: semantic-board -->

# I1 · 下线辅助标签聚类端点

删掉 `GET /api/auxiliary-labels/clusters` 的 O(N²) 聚类及其前端簇 chip/自动调用；辅助标签数据管道与其它治理入口不动。
