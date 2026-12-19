## ADDED Requirements

### Requirement: 清场名单与导出白名单一致

demo entrypoint 的导入前清场名单 SHALL 与 `backend-go/cmd/dump-sanitizer/tables.go` 的导出白名单是同一组表；仓库提供冒烟脚本在两份名单不一致时失败并点名差异表。

#### Scenario: 数据库残留上次导入的行

- **WHEN** demo 容器启动时 postgres 容器未重启、库里留着上一次 seed 导入的行
- **THEN** entrypoint 在等待 `/health` 后清空每一张导出表，再导入 `seed.sql`
- **AND** 导入在任意导出表上都不出现主键冲突

#### Scenario: 导出白名单与清场名单漂移

- **WHEN** 有表加进了导出白名单却没加进 entrypoint 清场名单（或反之）
- **THEN** `scripts/deploy/demo-entrypoint.smoke.sh` 非零退出并打印差异表
