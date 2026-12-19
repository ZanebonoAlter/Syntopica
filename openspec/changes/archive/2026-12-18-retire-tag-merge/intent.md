<!-- intent: pinned -->
<!-- pinned 2026-12-18T00:00:00Z（本会话机器摘抄，harness-telemetry 在 `openspec new change` 成功后写入；agent 只整理「目标 / 不做 / 来源」，不得改写已有引语） -->

# retire-tag-merge · 用户意图

## 原话

- U1 「合并标签的功能现在不用了，基本可以考虑直接下线」
- U2 「两个都删」

## 目标

| 编号 | 目标 | 你怎么复核 | 原话 |
| --- | --- | --- | --- |
| G1 | 标签合并功能整体下线：前端合并预览界面与入口、后端 merge 接口、扫描评估、合并再嵌入队列、写入建议的调用全部移除，路由 404 | 打开版块态势页，点「更多」菜单看不到「标签合并」；主线程把残留搜索与受影响包、前端测试输出给你看 | U1、U2 |
| G2 | 两张遗留表 `tag_merge_suggestions`、`merge_reembedding_queues` 用新增 DROP 迁移删除，且文档与约束 spec 同步 | 主线程把迁移与真库表存在性核对结果给你看 | U2 |

## 不做

- N1 不删除或改变辅助标签 alias 合并（`AuxiliaryLabelPool` 的 aux label 合并）及其 API（U1、U2）。
- N2 不触碰标签搜索 `GET /api/topic-tags/search` 与 embedding/tag 常规队列（U1、U2）。
- N3 不改其它 active change 的脏文件；不留兼容层/软下线开关，不保留旧 merge API 返回 404 以外的行为（U1、U2）。
- N4 不动历史迁移记录（不重写 2026 年已执行迁移），仅新增 DROP 迁移（U2）。

## 来源

无
