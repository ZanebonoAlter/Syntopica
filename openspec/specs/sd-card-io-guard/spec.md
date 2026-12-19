<!-- domain: scheduler -->

# sd-card-io-guard Specification

## Purpose

为部署在 SD 卡上的树莓派实例建立一条显式的 IO 红线和一套事故取证能力：以「每次 IO 的服务时间」而不是「写吞吐」作为红线量；洪峰发生时能答出「谁在写」；压力越线时自动留下现场；磁盘、表膨胀、容器泄漏每天巡检一次；系统日志在重启后还查得到。目的是让「整机僵死」这一形态从「事后猜」变成「有阈值、可归因、有据可查」。

## Requirements

### Requirement: IO 红线的量是每次 IO 的服务时间，不是写吞吐

系统 SHALL 以 SD 卡的**每次 IO 服务时间**（per-IO service time，`/proc/diskstats` 的读+写服务时间增量 ÷ IO 次数）作为 IO 红线的主量，写吞吐 MUST NOT 作为主量。

理由：2026-12-10 事故中磁盘繁忙度只有 28.9%、总带宽远低于实测上限，但每次 IO 从 12ms 恶化到 130~143ms（约 10 倍），全机 8~10 个进程堵在 D 状态。**只看吞吐会得出「卡没满、没事」的错误结论。**

红线 MUST 有明确的告警档与阻断档两个阈值（具体值见 design D2），并 MUST 在巡检输出中与「IOPS」并列呈现——单看任一项都会误判。

#### Scenario: 低 IOPS 高延迟被判为越线

- **WHEN** 采样窗口内有完成样本，且每次 IO 服务时间超过阻断阈值，而 IOPS 处于低位
- **THEN** 巡检 MUST 判定为 IO 越线，并输出每次 IO 服务时间、IOPS/完成率与队列深度三项
- **AND** MUST NOT 因为「磁盘繁忙度不高」或「总带宽未达上限」而判为正常
- **AND** MUST NOT 仅凭低 IOPS 断言「提交请求量未增加」（低完成率也可能是积压，只能作为线索）

#### Scenario: 无完成样本不得报健康

- **WHEN** 采样窗口内完成 IO 次数为 0
- **THEN** 巡检 MUST NOT 输出「延迟正常」
- **AND** 若同时存在在途/队列增长，MUST 判为 IO 停滞并告警；若无在途也无队列，MUST 标为 `skipped`（无样本，不判定）

#### Scenario: 高 IOPS 但延迟正常不算越线

- **WHEN** IOPS 升高但每次 IO 服务时间仍在正常范围内
- **THEN** 巡检 MUST NOT 判为越线（这是正常的批量写入，不是卡退化）

#### Scenario: 两个指标必须并列输出

- **WHEN** 巡检报告 IO 状态
- **THEN** 输出 MUST 同时包含每次 IO 服务时间与 IOPS（或磁盘繁忙度），不得只给其中一项

### Requirement: 洪峰可归因

系统 SHALL 具备在 WAL/IO 洪峰发生后回答「谁写的」所需的最小可观测集。该能力 MUST 覆盖以下三处数据源，缺任何一处都可能导致洪峰无法定案：

1. **PostgreSQL 的 IO 计时**：`track_io_timing` 必须开启，使读取/写入耗时可见。
2. **autovacuum 的活动留痕**：`log_autovacuum_min_duration` MUST 收紧到能看见短轮次的水平（≤ 10 秒）。当前若为 10 分钟之类的大阈值，一次长事件由多轮短 vacuum 拼成时就会完全没有记录。
3. **语句级统计**：`pg_stat_statements` 必须启用（preload + extension），使「哪条语句写了多少」可查。

理由：2026-12-10 事故的 1.8GB WAL 洪峰至今无法定案——应用侧排除项已排空；autovacuum **仍在候选名单上**（旧阈值 10 分钟，短于 10 分钟的轮次不留日志，「事故窗 0 条」不构成排除）；写者与初始诱因双双未知；`pg_stat_*` 又在重启时清零。**这不是分析不够，是数据没被记下来。**

#### Scenario: autovacuum 运行会留痕

- **WHEN** autovacuum 在任一大表上运行超过配置的时长阈值
- **THEN** PostgreSQL 日志 MUST 出现该次 autovacuum 的记录，含目标表与耗时
- **AND** 事后 MUST 能从日志判断「那次洪峰期间是否有 autovacuum 在跑」

#### Scenario: IO 计时开启

- **WHEN** 查询运行状态参数
- **THEN** `track_io_timing` MUST 为 `on`
- **AND** 该设置 MUST 随容器重建后依然生效（写进 `command:` 参数段，不依赖 `ALTER SYSTEM`）

#### Scenario: 语句级统计可用

- **WHEN** 事故后查询语句统计视图
- **THEN** MUST 能取得按语句聚合的调用次数与读写块数
- **AND** 该能力 MUST 在容器重建后依然可用（preload 列表 + extension 均已就位）

### Requirement: 压力越线时留存现场快照

系统 SHALL 在检测到 IO 压力越线时留存一份现场快照，写入可长期查阅的位置。快照 MUST 由**外部触发的进程**采集，MUST NOT 依赖机器内部的常驻采集器。

快照 MUST 包含：load 与运行队列、内存与 swap、磁盘读写速率与每次 IO 服务时间、D 状态（不可中断睡眠）进程清单、`pg_stat_wal` 增量、`pg_stat_activity` 摘要（含 `wait_event_type` **与具体 `wait_event`**）、checkpoint 累计统计（明标「累计、非当前进度」）、autovacuum 当前进度（`pg_stat_progress_vacuum`，无则写无）。

快照 MUST NOT 包含敏感凭据（连接串、密码、token），也 MUST NOT 包含 SQL 文本。

快照 MUST 能表达自身完整性：必需项（IO 采样、WAL 增量）缺失时，文件 MUST 标记不完整并写入缺失原因，且巡检结果 MUST NOT 静默记为成功。

理由：本次事故最关键的三项数据——「16 分钟 1.8GB WAL」「每次 IO 143ms」「D 状态 9.8 个」——全部是**事后手工重算**才拿到的，而且 netdata 在最需要的 00:25–00:36 断档了 11 分钟。

#### Scenario: 越线触发快照

- **WHEN** 巡检采样的 IO 指标越过阻断阈值
- **THEN** 系统 MUST 写出一份现场快照文件
- **AND** 快照内 MUST 含 WAL 增量与 D 状态进程清单（这是判定「是否洪峰」与「是否僵死」的两项关键数据）

#### Scenario: 快照不依赖常驻采集器

- **WHEN** 机器处于 IO 僵死状态、常驻采集器已无法写入
- **THEN** 快照采集 MUST 仍可由外部定时/按需触发（不要求机器内部采集器可用）

#### Scenario: 快照可事后查阅

- **WHEN** 事故后查阅留存目录
- **THEN** MUST 能找到事故时刻附近的快照文件，且内容足以回答「当时 WAL 速率多少、多少个进程卡在 D 状态」

#### Scenario: 快照能自述不完整

- **WHEN** 采集时数据库不可达或 WAL 采样超时
- **THEN** 快照文件 MUST 标记 `INCOMPLETE` 并写明缺了哪项、为什么
- **AND** 巡检 MUST 以非零结果或显式告警反映该不完整，MUST NOT 只报「已保存」

### Requirement: 每日巡检覆盖磁盘、WAL、表膨胀与容器泄漏

系统 SHALL 提供每日执行的巡检，覆盖四类风险，并 MUST 接入 systemd user timer 自动运行、结果有日志留存。

四类风险：

1. **根分区剩余空间**：低于阈值 MUST 告警。
2. **WAL 目录体积**：异常膨胀 MUST 告警（WAL 堆积是 checkpoint 越线的先行指标）。
3. **表体积分项与死元组占比**：对大表 MUST 分别报告 heap / TOAST（含 FSM/VM）/ 索引体积；并 MUST 明确说明这是**代理指标、不是膨胀率**（精确膨胀需要 `pgstattuple`，成本高，不进每日巡检）。死元组占比只在活元组统计可用（`n_live_tup > 0`）时给结论；统计未就绪时 MUST 标为 `skipped` 并说明原因，MUST NOT 报健康。
4. **testcontainers 泄漏**：MUST 同时覆盖**已退出**、**从未启动**与**运行中但已无主**三类，且 MUST 经过身份校验（见下）。

容器清理 MUST 只针对带 testcontainers 标签的容器，并 MUST 额外通过三道身份校验：不是 Compose 管理的容器（无 `com.docker.compose.*` 标签）、没有任何 bind mount、不是回收器（`org.testcontainers.reaper` / `ryuk` 角色标签或镜像）。

**因为标签不是所有权证明**：一个挂着测试标签、实际挂着生产 bind mount 的容器被 `docker rm -f -v` 会真被停掉。所以身份不明时 MUST 只报告、MUST NOT 删除。

运行中容器的超龄判据 MUST 用「本次启动至今」的时长（`State.StartedAt`），MUST NOT 用创建时间（创建很久但刚重启、测试仍在用的情况会被误杀）。运行中容器默认 MUST 只报告，删除需显式 `--force-running`。

#### Scenario: 运行中的无主测试容器被识别

- **WHEN** 巡检执行时存在运行中的 testcontainers 容器，且其**本次启动**时长超过阈值
- **THEN** 巡检 MUST 列出该容器并标为「疑似无主」
- **AND** 默认 MUST 只报告不删除；只有显式 `--force-running` 时才能进删除流程
- **AND** MUST NOT 因容器处于 `running` 就一律跳过（现有清理脚本只挑 `exited`，这一类正是漏网的那批）

#### Scenario: 刚重启的旧容器不被误删

- **WHEN** 容器创建于很久以前、但 `StartedAt` 在超龄阈值之内
- **THEN** 巡检 MUST NOT 将其纳入删除候选

#### Scenario: 生产容器不被触碰

- **WHEN** 巡检执行
- **THEN** `syntopica-postgres` MUST NOT 出现在待清理清单中
- **AND** 带 `com.docker.compose.*` 标签、任何带 bind mount、或带回收器角色标签的容器 MUST NOT 进入删除流程
- **AND** 身份校验所需字段缺失（inspect 失败）时 MUST 只报告、不删除
- **AND** 巡检 MUST NOT 对生产库的数据目录（bind mount 的 `./data`）执行任何删除

#### Scenario: 表体积越线告警

- **WHEN** 某张大表的总体积或 TOAST 体积超过阈值
- **THEN** 巡检 MUST 输出该表的 heap / TOAST / 索引分项体积与死元组占比，并明确标注「代理指标，非膨胀率」
- **AND** 活元组统计不可用时 MUST 标为 `skipped`（统计未就绪），不得报健康

#### Scenario: 每日自动执行

- **WHEN** systemd user timer 到达触发时刻
- **THEN** 巡检 MUST 自动执行一次，结果 MUST 有日志留存

### Requirement: journald 持久化的判据是「重启后能查到上一轮」

系统 SHALL 保证上次启动的系统日志在重启后可查。判据 MUST 为「重启后 `journalctl --list-boots` 能列出重启之前那一轮 boot」，MUST NOT 以「配置文件里写了 `Storage=persistent`」判定通过。

配置生效判据 MUST 取**配置解析合并后在 `[Journal]` 段内的最终值**（`systemd-analyze cat-config` 末值），MUST NOT 只读主配置文件，也 MUST NOT 把其它 section 里的同名键当作有效。

跨重启判据 MUST 以**上一轮的 boot ID 仍在列表中**为准：巡检 MUST 保存上次运行时的 boot ID，下次运行时确认它仍可见；仅「列表里有 2 条以上」只能说明有历史，**不能**证明紧邻的上一轮没被丢。

理由：2026-12-05 的加固脚本写了 `Storage=persistent` 并验证了文件存在，但树莓派系统包 `raspberrypi-sys-mods` 的 drop-in（`40-rpi-volatile-storage.conf`）把值覆盖成 `volatile`，导致 12-10 崩溃前 16 分钟的内核日志全部丢失。

#### Scenario: 配置合并后的最终值被检查

- **WHEN** 巡检检查 journald 存储模式
- **THEN** MUST 取 `[Journal]` 段内合并后的末值，值 MUST 为 `persistent`
- **AND** 若末值为 `volatile`（被 drop-in 覆盖），巡检 MUST 报告该失效并指出覆盖来源
- **AND** MUST NOT 把其它 section 中的 `Storage=` 当作有效值

#### Scenario: 重启后能查到上一轮

- **WHEN** 机器重启后执行巡检
- **THEN** 巡检 MUST 确认**上次记录的 boot ID 仍在** `journalctl --list-boots` 中
- **AND** 若不在，MUST 报告「上一轮 boot 已被丢弃（持久化未生效）」
- **AND** 首次运行（无基线）MUST 只记录基线并标 `skipped`，MUST NOT 报成功

#### Scenario: 不误判命名空间目录

- **WHEN** 巡检检查持久日志目录
- **THEN** 系统日志目录与其他服务的命名空间目录（如 `.netdata` 后缀）MUST 区分对待
- **AND** MUST NOT 把命名空间目录里的文件当作系统日志留存
