# verify — fix-demo-entrypoint-truncate-drift

## 根因复现（修复前，demo 机实测）
- `docker inspect syntopica-demo` → `RestartCount=2073`，策略 `unless-stopped`
- 容器日志：`psql:/app/seed.sql:557947: ERROR: duplicate key value violates unique constraint "board_signal_discovery_pkey"`
- demo 库 `articles`=14000，seed 导出 21563 → 导入中途中止
- 名单比对：导出有/清场无 = `board_signal_candidate`、`board_signal_discovery`；清场有/导出无 = `analysis_methods`、`reference_roles`

## 测试
- `bash scripts/deploy/demo-entrypoint.smoke.sh` → `[OK] 清场名单与导出白名单一致（34 张表）`
- `bash scripts/deploy/deploy-remote.smoke.sh` → 全部断言通过
- `bash -n scripts/deploy/sync-demo-weekly.sh && sh -n demo/entrypoint.sh` → 退出 0

## 部署验证
- 首次全链路：导出/断言/归档通过，镜像构建完成，推送时 `Connection timed out during banner exchange`（SSH 抖动）→ 部署阶段失败、未推半程，符合「失败中止」语义
- 第二次被防呆跳过（本机 load 6.78 > 4）
- 第三次 `SYNC_SKIP_EXPORT=1 LOAD_THRESHOLD=10`（seed 为当日 15:08 导出；镜像已缓存故放宽负载阈值）→ 全链路完成，新加的导入完成断言通过
- 部署 10 分钟后：`RestartCount=0`、status=running；日志含 `[demo] seed import complete.`；`:5080` 返回 200
- 数据对账：seed `articles`=19734 / `feeds`=34 / `board_signal_discovery`=2 / `board_signal_candidate`=14，demo 库 19734 / 34 / 2 / 14，逐项一致
- demo 机负载由 ~10 降至 ~1（重启循环的反复导入消失）

## 门禁
- `openspec validate fix-demo-entrypoint-truncate-drift` → valid
- `check-standards.sh` → 445 通过 / 1 失败（失败项属 `establish-performance-baseline`，非本 change）
