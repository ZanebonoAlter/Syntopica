<!-- stage: implement -->

# add-intent-pin-checkpoints 阶段

## 约束域

无业务域（只动 pi harness 扩展、脚本与文档），红线参考 `docs/reference/harness/pi-extensions.md`。

## 阶段记录

| 日期 | 阶段 | 备注 |
| --- | --- | --- |
| 2026-12-01 | propose | 建档。依据 `docs/research/scope-drift/explore-findings.md`（事实库对账 4 条 pin）。`intent.md` 由本 change 先手工落一份当样板（机器摘抄尚未实现，是引导期例外）。 |
| 2026-12-01 | design | specs 4 份 + design（D1–D8、伪代码）+ design-diagram + tasks 完成，子线程起草、主线程验收。主线程改两处：D6 切换日当天也算 legacy（否则同日建档的 embedded-postgres-runtime 会被卡在归档门口），本 change 自身验收改走 `--strict`；D2 子线程建档时沿 parentSessionId 读父会话（委派建档不落空）。 |
| 2026-12-01 | design | 用户新决定（intent U5）：不再维护 pi-harness 独立包，harness 搬回项目内。代码落点改为项目内；前置 change `bring-harness-back-in-repo` 归档后，tasks 里 pi-harness 路径与 smoke 入口改为项目内路径再 apply。 |
