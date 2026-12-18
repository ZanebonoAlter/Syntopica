<!-- stage: archive -->

# retire-tag-merge · stage

- 2026-12-18 建 change（propose 完成，进入 implement）；用户拍板「两个都删」：前端/后端 merge 功能 + `tag_merge_suggestions`/`merge_reembedding_queues` 两表（新迁移 `20261218_0001`）。
- 保留 `GET /api/topic-tags/search` 与辅助标签 alias 合并；逐文件面见 design.md。
- 事实基线：`merge_reembedding_queues` 0 行、`tag_merge_suggestions` 15,300 行（退库前真库只读实测）。
