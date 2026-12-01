<!-- stage: implement -->

# fix-confirm-dialog-layer 阶段

| 时间 | 阶段 | 说明 |
| --- | --- | --- |
| 2026-11-29 | propose | 用户实机报障：泳道归档弹窗内点「归档」后二次确认弹窗被宿主整块盖住（两层同为 `Z_INDEX.dialog`=1000，同层靠 DOM 顺序决胜）。制品建立：proposal（simple / ui-impact minor）→ ui-design（minor，not-required）→ delta spec `unified-dialog`（全局确认弹窗层级）→ design（根因 + 方案对比，选固定档 9500）→ tasks。待续：apply |
| 2026-11-29 | implement | `Z_INDEX.confirm`（9500）+ `AppConfirmDialog` 显式注入 + layout.md 档位表/规则 + 两份测试（`layout-contract.test.ts` 顺序与数值锚、`AppConfirmDialog.test.ts` 叠放层级锚）。review 5 条处置：R-1（Escape 连宿主一起关）如实改写制品并转挂后续 change，R-2~R-5 已修。待续：真实页面验收 → 归档 → 部署 |
