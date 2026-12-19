## 1. 实现
- [x] 1.1 `demo/entrypoint.sh` 清场名单补 `board_signal_discovery` / `board_signal_candidate`，删已下线的 `analysis_methods` / `reference_roles`
- [x] 1.2 新增 `scripts/deploy/demo-entrypoint.smoke.sh`（导出白名单 == 清场名单）
- [x] 1.3 `sync-demo-weekly.sh` 部署阶段后追加 seed 导入完成断言

## 2. 测试
- [x] 2.1 `bash scripts/deploy/demo-entrypoint.smoke.sh` → 全 OK
- [x] 2.2 `bash scripts/deploy/deploy-remote.smoke.sh` → 不回归
- [x] 2.3 `bash -n scripts/deploy/sync-demo-weekly.sh && sh -n demo/entrypoint.sh` → 退出 0

## 3. 验证
- [x] 3.1 `bash scripts/deploy/sync-demo-weekly.sh` → journal 出现「阶段[health] 完成」且导入断言通过
- [x] 3.2 `ssh zanebono@10.11.12.59 'docker inspect syntopica-demo --format "{{.RestartCount}}"'` → 部署 10 分钟后仍为 0
- [x] 3.3 `ssh zanebono@10.11.12.59 'docker exec syntopica-demo-postgres psql -U postgres -d syntopica -Atc "select count(*) from articles"'` → 与 seed 导出行数一致（21563 量级，随导出窗口变化）

## 4. 文档
<!-- doc-impact: none(只动 demo entrypoint 与部署脚本，不改业务代码/接口/数据模型；部署文档已同步) -->
- [x] 4.1 `docs/reference/deployment.md`「定时同步」节补导入完成断言与清场名单一致性约定
- [x] 4.2 `bash scripts/harness/doc-impact.sh verify openspec/changes/fix-demo-entrypoint-truncate-drift` 与 `bash scripts/harness/check-standards.sh`；记录见 verify.md
