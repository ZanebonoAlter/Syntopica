<!-- stage: archive -->

# fix-sqlite-test-violations · stage

- 2026-12-17 建 change（propose 完成，进入 implement）：清 10 处 repository SQLite 违规 + 2 处 unit_test SQLite 违规；逐文件改法见 design.md，不做 B6 全量 SQLite 快速档。
- 事实基线来自 2026-12-17 只读盘点；不碰其它 active change 的脏文件与范围外 SQLite 测试。
- 2026-12-17 实现与测试完成、守卫零命中、门禁通过，进入 archive。
