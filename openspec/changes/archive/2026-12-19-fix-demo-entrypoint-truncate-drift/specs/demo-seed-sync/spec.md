## ADDED Requirements

### Requirement: 部署成功须以 seed 导入完成为准

每周同步 SHALL 在 `/health` 复检之后，再确认 demo 容器日志出现 `[demo] seed import complete`，二者都满足才算本次刷新成功。

#### Scenario: 部署后容器进入重启循环

- **WHEN** 部署后 `/health` 返回 200，但 seed 导入中止、容器退出被 restart 策略拉起
- **THEN** health 阶段非零退出、阶段日志记录导入未完成，不输出全链路完成行
