<!-- stage: propose -->

# bring-harness-back-in-repo 阶段

## 约束域

无业务域（只动 pi harness 扩展、脚本与文档），红线参考 `docs/reference/harness/pi-extensions.md`。

## 阶段记录

| 日期 | 阶段 | 备注 |
| --- | --- | --- |
| 2026-12-01 | propose | 建档。用户 2026-12-01 决定不再维护 pi-harness 独立包，harness 搬回项目内；恢复底拟用 `025ee92b`（3b 归档提交，删除发生在下一提交 `47685923`）。探路子线程做搬迁前对账（配置差异 / 包专属修复取舍 / 残留引用 / spec 影响 / 加载顺序），结论 pin 在本 change 的 explore-findings.md。 |
