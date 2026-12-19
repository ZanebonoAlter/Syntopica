# review — fix-demo-entrypoint-truncate-drift

### R-1 2026-12-19【Medium】health 阶段的导入断言只看日志尾 40 行
- **状态**：已采纳
- `docker logs --tail 40` 取的是当前容器 stdout 尾部；`ON_ERROR_STOP` 报错行后紧跟退出，重启后新一轮日志追加，40 行内仍能看到最近一次的 `ERROR:` 或 `seed import complete`，且循环每 5s 轮询、上限 600s。够用；若日后日志噪音变大，改为按容器 StartedAt 过滤。

### R-2 2026-12-19【Low】smoke 依赖 tables.go 的 `Table:` 字面量格式
- **状态**：已驳回
- 冒烟是文本比对，格式变了会「清场但未导出」全表报红而不是静默放过，属安全失败方向；上 Go 解析 AST 得不偿失。

- 审毕无发现（审查范围：entrypoint 清场名单、demo-entrypoint.smoke.sh、sync-demo-weekly.sh assert_seed_imported 与 health 阶段接线、deployment.md 增量）

## 目标对账

- G1：到了
  - 依据：部署 10 分钟后 RestartCount=0；日志含 seed import complete；demo 库 articles/feeds/board_signal_* 与 seed 导出行数逐项一致（19734/34/2/14）；demo 机负载由 ~10 降至 ~1
- G2：到了
  - 依据：全链路同步完成，:5080 返回 200；镜像于 2026-12-19 按当前工作区（含未提交改动）构建并载入远端
