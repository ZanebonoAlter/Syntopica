<!-- ui-impact: none -->
<!-- intent: pinned -->
<!-- diagrams: none(单点脚本与名单修复，无架构/数据流变化) -->

## Why
2026-12-13 每周同步把新表 `board_signal_discovery` / `board_signal_candidate` 导进了 seed，但 `demo/entrypoint.sh` 的清场名单没同步加。demo 的 postgres 容器连跑不重启、库里留着上次导入的行，新 seed 一灌就主键冲突，`ON_ERROR_STOP` 中止导入，容器被 `restart: unless-stopped` 反复拉起——至 12-19 已重启 2073 次，每轮「清空→导入一半→退出」，页面文章忽空忽缺（库里 14000 篇，seed 实为 21563 篇）。部署后的 `/health` 复检在后端灌数据前就已通过，所以当时报了「同步成功」。

## What Changes
- `demo/entrypoint.sh` 清场名单补齐两张漏表；`analysis_methods` / `reference_roles` 两张已下线表从名单移除。
- 新增名单一致性冒烟 `scripts/deploy/demo-entrypoint.smoke.sh`：导出白名单（`dump-sanitizer/tables.go`）与清场名单必须相等，不等即红。
- `scripts/deploy/sync-demo-weekly.sh` 部署后除 `/health` 外追加「容器日志出现 seed import complete」断言，导入没跑完不算成功。

## Capabilities
### Modified Capabilities
- `public-read-only-demo`：清场名单与导出白名单一致性。
- `demo-seed-sync`：部署成功判据须含导入完成。

## Impact
仅 demo 镜像 entrypoint 与部署脚本；不碰业务代码、不碰主库。修后重跑同步即可恢复 demo 数据。
