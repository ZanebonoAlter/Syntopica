<!-- domain: dev, scheduler -->

# demo-seed-sync Specification

## Purpose
演示环境 seed 数据的定时同步契约：让公开只读 demo（树莓派 4）的内容保持新鲜，同时把脱敏导出的安全检查从人肉关卡固化为机械断言门禁——断言不过宁可不同步，也不推送含敏感数据的快照。

## Requirements

### Requirement: 每周自动刷新演示环境

系统 SHALL 在本机（开发树莓派）每周自动执行一次完整刷新链路：从真库脱敏导出 seed → 安全断言 → 部署演示镜像（构建、推送、拉起、健康检查）。触发时间 SHALL 避开每日 04:00 备份窗口，具体时刻可配置。

#### Scenario: 正常周期触发
- **WHEN** 到达每周触发时刻且前置条件满足（本机在运行、真库可达、磁盘余量充足）
- **THEN** 完整链路执行一遍，演示环境以新导出的 seed 快照运行

#### Scenario: 错过窗口后补跑
- **WHEN** 触发时刻本机处于关机/重启状态，之后恢复运行
- **THEN** 恢复后自动补跑一次当周同步，而不是静默跳过

#### Scenario: 资源不足时跳过本次
- **WHEN** 触发时本机负载或磁盘余量超过安全阈值
- **THEN** 本次跳过并在日志记录原因，演示环境保持现有版本继续服务；下一周期恢复正常即继续

### Requirement: 推送前安全断言门禁

系统 SHALL 在每次推送前对新生成的 seed 文件执行机械断言：不包含 `ai_call_logs` 的 INSERT、不包含 `schema_migrations` 的 INSERT、`ai_providers` 各行的 `api_key` 为空、RSSHub 改写源 host 无残留（配置了改写规则时；规则来自环境变量或 gitignore 的配置文件，两者皆缺时导出前置检查 fail-closed 中止）。任一断言失败 MUST 立即中止整个同步流程，MUST NOT 向演示机推送任何文件。

#### Scenario: seed 含调用日志
- **WHEN** 导出的 seed 中出现 `INSERT INTO ai_call_logs`
- **THEN** 同步在断言环节中止，未推送任何文件，日志记录命中的断言项

#### Scenario: api_key 未清空
- **WHEN** 导出的 seed 中任一 `ai_providers` 行携带非空 `api_key`
- **THEN** 同步在断言环节中止，未推送任何文件

#### Scenario: 改写源 host 残留（2026-09-24 泄露事故后新增）
- **WHEN** 导出时 RSSHub 改写规则未生效，seed 中残留自托管 RSSHub 地址
- **THEN** 同步在断言环节中止，未推送任何文件，日志记录命中的断言项

#### Scenario: 断言全部通过
- **WHEN** 四项断言均通过
- **THEN** 链路继续进入部署环节

### Requirement: seed 归档轮换

每次成功导出后系统 SHALL 按日期归档一份 seed 副本，且仅保留最近 2 份归档；更旧的归档在轮换时删除。归档用于演示环境快速回滚，不入库（gitignore）。

#### Scenario: 轮换删除最旧归档
- **WHEN** 已存在 2 份归档，本次同步产生第 3 份
- **THEN** 最旧的一份被删除，归档数量保持 2

#### Scenario: 归档可用于回滚
- **WHEN** 新 seed 部署后发现内容异常，需要回退
- **THEN** 可用最近一份归档手动重跑部署链路恢复演示环境

### Requirement: 失败中止与可观测

链路中任一环节（导出、断言、部署、健康检查）失败时，系统 MUST 停止执行后续环节，MUST NOT 做半程推送；失败详情与每次运行结果 SHALL 记录到本机系统日志（journal）。系统 MUST NOT 发送任何外部通知——这是个人维护的演示环境，日志躺 journal 即可。

#### Scenario: 导出失败即停
- **WHEN** 脱敏导出环节失败（如真库不可达）
- **THEN** 不进入断言与部署环节，演示环境保持原样运行

#### Scenario: 部署失败保留旧版
- **WHEN** 镜像推送或远端健康检查失败
- **THEN** 同步中止并记录失败详情；演示机保留上一个可用版本继续服务（既有镜像 tag 不删机制）

### Requirement: 部署成功须以 seed 导入完成为准

每周同步 SHALL 在 `/health` 复检之后，再确认 demo 容器日志出现 `[demo] seed import complete`，二者都满足才算本次刷新成功。

#### Scenario: 部署后容器进入重启循环

- **WHEN** 部署后 `/health` 返回 200，但 seed 导入中止、容器退出被 restart 策略拉起
- **THEN** health 阶段非零退出、阶段日志记录导入未完成，不输出全链路完成行
