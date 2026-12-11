<!-- ui-impact: none -->
<!-- ui-approval: not-required -->
<!-- ui-prototype: none -->

## N/A Reason

本 change 不触及任何前端：改动全部落在数据库参数（`docker-compose.pg.yml` 的 `command:` 段）、Go 后端取数路径与清理作业、以及 `scripts/harness/` 下的巡检脚本与 systemd user timer。用户可见界面、交互模式、布局契约均无变化——`preference_profile_update` 仍是每小时整点跑、跑完写 `preference_vectors`（11 行），业务语义与产出不变，只是取数路径与执行位置改变。因此不需要 UI 合同、原型或用户审批。
