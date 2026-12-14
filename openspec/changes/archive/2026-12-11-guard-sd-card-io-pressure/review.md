# `guard-sd-card-io-pressure` 审查 · 2026-12-10

## 处置摘要（2026-12-10 修完后记）

20 条已全部处置。但要区分两种「修」——不然下次会以为都是改代码解决的：

| 处置方式 | 条目 | 说明 |
| --- | --- | --- |
| **改实现** | R-1、R-2（部分）、R-3、R-5、R-6、R-7、R-9、R-10、R-11 | raw 只看 SQL、ORM 只看 Table；span handle 从 before 传到 after（不再重判）；容器加四道身份校验（Compose 标签 / bind mount / reaper 角色标签 / 命名）且 running 默认只报不删；超龄改用 `StartedAt`；零完成 IO 不再报健康；快照标 INCOMPLETE + 具体 `wait_event`；journald 只认 `[Journal]` 段 + 上一轮 boot ID 基线；quiet 摘要去重并点名 |
| **收窄契约（而不是硬实现）** | R-4、R-8、R-13 | 截断无法保证「截后一定看得到表名」（长投影可以挤掉）→ spec 改为「MUST 保留开头操作类型 + `db.sql.table` 单独记表名，截断文本不保证」；表膨胀无法用代理指标当膨胀率 → spec 改为「报 heap/TOAST/索引分项 + 明标代理指标，精确膨胀需 pgstattuple 且不进每日巡检」；40/100ms 改为「首版暂定阈值」并删掉「低 IOPS ⇒ 提交量未增加」的因果断言 |
| **只改文档/制品** | R-12、R-14、R-15、R-16、R-17、R-18、R-19、R-20 | 软化三处过度断言（autovacuum 未排除、洪峰与延迟方向未证实、970ms 是 12-01 历史样本）；98/98 → 97 time + 1 requested；伪代码改为「多取一行做探测 + 批与等待均受 deadline 约束 + 回剩余量」并修正算术（60 万行不是 300 万）；Decision 落点改到实际任务号；验收判据去掉「物理表变小」；删掉读错列的 `/proc/diskstats` 手算示例；部署步骤写明必须 recreate 不是 restart + 新库要建 extension；取证产物区分「现在能拿到的」与「还没实现的」 |

**已知遗留（写入 R-2 的有意取舍）**：`WITH ... DELETE FROM otel_spans` 仍会建 span（漏跳）。理由：为了覆盖 CTE 而做深解析，风险是**误跳真实业务 span**（丢追踪数据）；两者权衡下选「宁可漏跳」，已写进代码注释与 spec 措辞。

**未验证项（诚实标注）**：R-5/R-6/R-7/R-9/R-10 的修复均以 **fixture** 验证，未做真实容器删除、未真实触发 IO 停滞、未跨重启验证 journald。真实环境验证靠任务 4.2/4.3 与 9.x。

---

**结论：17 High，3 Medium。** 先拦误删和丢追踪，再修巡检的假正常、取证缺口与制品事实。默认 Compose 容器名有保护，常见 SQL 的长度上限生效，但两个保证都尚未覆盖契约边界。

范围：核对 44 项任务中勾选的 13 项（第 1、3 组和 2.1/2.2）、指定文档及 change 制品。2.3/2.4、存量清理、宿主 journald 人工修复等仍待落地；下文有关未来批删的条目只评价**制品**，不判未写代码为缺陷。

验证（串行）：`cd backend-go && go test -short ./internal/platform/tracing/` 通过（cached；该包现有测试不覆盖本次 GORM 回调）；`bash scripts/harness/sd-card-io-guard.smoke.sh` 通过（Docker/SQL/systemd 均为 fixture）；宿主 `bash scripts/harness/sd-card-io-guard.sh --dry-run` 临时抬高**仅 IO** CRIT 阈值以免写宿主快照，实测 IO 10.24 ms / 18 IOPS，journald `volatile`、仅 1 个 boot，正确返回 1。其余实测反例仅向 shell 函数注入内存 fixture。未执行真实容器删除、容器重建、SQL 写入、unit 安装、重启或全机压测。

## A. Scenario 对账

下表行号均指本 change `specs/<能力>/spec.md`。区分本轮实测、记录佐证、静读与待落地。

### `sd-card-io-guard`（16 条）

| Scenario | 判断与证据 |
| --- | --- |
| 低 IOPS 高延迟被判为越线（15） | smoke：143 ms、3.33 IOPS，CRIT、退出 1、含指定提示；无完成样本是另一个盲点（R-7），提示文字的归因强于采样证据（R-13）。 |
| 高 IOPS 但延迟正常不算越线（21） | smoke：33.33 IOPS / 4.40 ms，OK。 |
| 两个指标必须并列输出（26） | smoke 及宿主 dry-run 均实测并列输出。 |
| autovacuum 运行会留痕（41） | `docker-compose.pg.yml:58` 为 10s；`tasks.md:9-11` 记载参数生效及历史日志路径，未复造一轮超 10s vacuum。不能用未达旧阈值时的漏记反推未活动（R-12）。 |
| IO 计时开启（47） | `docker-compose.pg.yml:55-56` 通过 `command:` 配置；任务 1.3 有 `on` 记录，未再次重建。 |
| 语句级统计可用（53） | `docker-compose.pg.yml:50` 保留 `pg_prewarm` 并 preload；任务 1.2/1.3 记本库已创建扩展、1.12、13 条语句。保留同一数据目录重建时扩展随库保留；全新库仅 preload 不够（R-19）。未重跑线上查询。 |
| 越线触发快照（69） | smoke 产 1 份，含 WAL 增量 300 B/3 s 和 D 进程；生产 PG 读不到时关键证据缺失且仍报保存（R-9）。 |
| 快照不依赖常驻采集器（75） | timer/手动脚本不依赖 netdata，结构覆盖；宿主完全不能调度或写盘时无保证，未实测僵死。 |
| 快照可事后查阅（80） | smoke 从独立 `HOME` 成功回读；只在触发且采集可写时成立，不能保证一天一次的采样撞上事故或取到 WAL（R-7、R-9）。 |
| 运行中的无主测试容器被识别（98） | smoke 能找到创建超龄的 running；实际运行时长/是否仍有主未验证（R-6）。 |
| 生产容器永不被触碰（104） | canonical 名称、未打标签对象与 repo 的 `./data` bind mount 有保护；改名且带测试标签时不能保证容器安全（R-5）。 |
| 表膨胀越线告警（110） | 未兑现 heap/TOAST 相对活数据的膨胀率，只报三表总大小和死元组**条数**占比（R-8）。 |
| 每日自动执行（115） | `.timer:7-10` 每日 04:30，本地时区且补跑；`.service:9-12` oneshot，未安装／等待真触发。`--quiet` 下健康或跳过结果不写日志（R-11）。 |
| 配置合并后的最终值被检查（128） | smoke 和宿主均识别 `volatile` 与覆盖来源；解析按行取末值而非完整配置语义（R-10）。 |
| 重启后能查到上一轮（134） | smoke 单 boot 返回 CRIT；两个可见 boot 不证明刚上一轮在内（R-10）。真实 drop-in 修复及跨重启为 4.1–4.3，待落地。 |
| 不误判命名空间目录（140） | 静读：脚本不 glob 日志目录，用默认命名空间的 `journalctl --list-boots`，不把 `.netdata` 路径当系统日志；未配真实多命名空间实测。 |

### `otel-business-tracing`（12 条）

| Scenario | 判断与证据 |
| --- | --- |
| 请求链路含 GORM 子 span（15） | 既有 `gorm_plugin.go:104-117` 继承上下文、设 Client；常规查询路径静读成立，未跑 HTTP→DB→导出，误跳/生命周期例外见 R-1、R-3。 |
| DB span 携带语句与操作类型（20） | `db.statement` 从 GORM 的占位 SQL 取；`gorm_plugin.go:47-50,129-137` `db.operation` 写的是回调名 `query`（Raw 为 `raw`），不是 `SELECT`。这是主 spec 已有的差异，非 2.1/2.2 引入；本轮不计为这两项新增问题。 |
| 可按配置关闭（25） | 静读 `backend-go/internal/platform/database/connect_postgres.go:24-27`，`InstrumentGORM=false` 不调用 `db.Use`。 |
| 超长 SQL 文本被截断存储（30） | 长度与 UTF-8 边界静读通过，确实进入 exporter；「截后仍能看出操作与表」未全兑现（R-4）。 |
| otel_spans 表自身不被 trace（36） | 常规 exporter 和普通未限定名的直接写入受保护；限定名/CTE/注释等及错误 Table 提前返回未覆盖（R-1、R-2）。 |
| Default sampling is low（51） | 既有默认 0.05（`backend-go/internal/platform/tracing/config.go:28`、`backend-go/internal/platform/config/config.go:191`）；包测试通过，未测实际日写入量。 |
| Environment override raises sampling（56） | 静读 `backend-go/internal/platform/config/config.go:289-294` 接受 `1.0`，`backend-go/cmd/server/main.go:239-241` 传入 tracing 配置。 |
| Invalid override falls back safely（61） | 同一分支拒绝 `abc` / `2.5` 并打印告警；若底层没有自配，保留默认 0.05。未起服务。 |
| Sampled root keeps its span tree（66） | 既有 `backend-go/internal/platform/tracing/provider.go:52` 使用 `ParentBased(TraceIDRatioBased(...))`；未做链路端到端实测。 |
| 保留期可配且有上限（71） | 待 2.4 落地。 |
| 不配置时使用受限默认值（77） | 待 2.4 落地；当前 job 使用硬编码 7 天，不计缺陷。 |
| 保留期配置真实生效（82） | 待 2.4 落地，需核对清理 cutoff 实际读取配置。 |

### `log-cleanup`（8 条）

| Scenario | 判断与证据 |
| --- | --- |
| Cron cleanup removes expired rows from both tables（10） | 既有 24h 调度、先清 AI 后清 trace（`backend-go/internal/app/runtime.go:200-205`、`backend-go/internal/admin/scheduler/job_log_cleanup.go:19-35`）；新配置阈值、批删待 2.3/2.4。 |
| Startup delay before first cleanup（14） | 既有 `runtime.go:204` 为启动后 5 分钟，静读未实测。 |
| No rows to clean（18） | 既有返回每表计数含 0；`job_log_cleanup.go:77-94` 无规定的固定文案，非本轮改动；等 2.3 用空集 fixture 一并验证。 |
| 大表删除按批进行（22） | 待 2.3 落地；代码未审。 |
| 队列表的既有保留期不受影响（27） | 当前 `job_log_cleanup.go:54-73` 仍为 completed 24h / failed 30d；对新路径的不变性待 2.3 回归验证，不审另一 change 的翻译代码。 |
| 批次之间有等待（39） | 待 2.3 落地；只审设计（R-15）。 |
| 单批即完成时无需等待（43） | 待 2.3 落地；伪代码的正好 5000 行反例见 R-15。 |
| 总时长有上限（47） | 待 2.3 落地；伪代码的超时／剩余量反例见 R-15。 |

## B. 五个高风险点

### 1. `rawWriteTarget` 误跳与漏跳

以下为源码推演，未执行 SQL。表内假设 `Statement.Table` 为空；非空时 `gorm_plugin.go:93-95` 不会进入正则，反例见 R-1。

| 输入 | 当前判定 | 结论 |
| --- | --- | --- |
| `DELETE FROM public.otel_spans` | 不跳 | 限定名的 `.` 不满足后缀，漏跳。 |
| `DELETE FROM "otel_spans"` | 跳过 | 带引号且拼写精确时正确；`"OTEL_SPANS"` 是另一个大小写敏感标识符，不跳正确。 |
| `INSERT INTO otel_spans(id) VALUES (1)` | 跳过 | `(` 后缀命中，正确。 |
| `SELECT 1; DELETE FROM otel_spans` | 整条不跳 | 内部分号直接返回 false；同一操作含自身写入，宽契约没有例外。混合业务／内部语句应先定粒度，不应以误杀前一条业务 span 换保护。 |
| `WITH x AS (SELECT 1) DELETE FROM otel_spans` | 不跳 | 不以三个受支持动词开头，漏跳。 |
| `dElEtE FrOm OtEl_SpAnS WHERE id = 1;` | 跳过 | 未加引号按不区分大小写，单个尾分号被去掉。 |
| `/* c */ DELETE FROM otel_spans` | 不跳 | 前导注释没跳过，漏跳。 |
| `DELETE FROM otel_spans_archive` | 不跳 | 匹配得到整个不同的表名，不会误跳前缀相同的业务表。 |
| `UPDATE otel_spans SET name = 'a;b' WHERE id = 1` | 不跳 | 合法字面量内的分号被当成多语句。 |
| `DELETE FROM feeds WHERE title = 'DELETE FROM otel_spans'` | 不跳 | 锚定真实动词与目标表，不会因字面量中的文字误跳。 |

### 2. `shouldSkip` 的 before/after 一致性

`Exec` 和 `Raw` 在调用对应 processor 前已构造 SQL（GORM v1.25.12 `finisher_api.go:759-769`、`chainable_api.go:460-470`）；普通 ORM 操作通常在中间 callback 才构造 SQL，不能作此假设。`Table("\"otel_spans\" ").Where("id = ?", 1).Delete(nil)` 会先建、后跳，录制中的 span 没有 `End`（R-3）。常规 Raw/Exec 默认回调未见反向翻转；若中间回调改写/清空 SQL 或 Table，先跳后建不会发生，而 `after` 可能取到并 `End` 上游 span。反向是结构风险，不当作已经观察到的生产路径。

### 3. `truncateSQL` 边界

静读 `backend-go/internal/platform/tracing/gorm_plugin.go:136-156`：空串返回空（`after` 不写空属性）；512 rune 原样；513 rune 输出前 511 rune + `…`，总长 512。用 `中` 或 `🙂` 重复 513 次同样不切破合法 UTF-8（限制是 rune，不是字节或用户感知字形）。`backend-go/internal/platform/tracing/exporter.go:64,97,104-111` 把该属性序列化进 `Attributes` 后 `Create`，不是只截显示。长注释或投影列表仍会遮掉动词/表名（R-4）。

- 审毕无发现（审查范围：合法 UTF-8 的字符上限、边界与截断值入库路径；未实库查写入结果）

### 4. `--apply` 安全边界、只读 SQL

删前按完整 64 位 ID 重新 inspect，复核结果变化则停；默认不删。大小写变体 `/Syntopica-Postgres` 与通常的 Ryuk 名称／镜像均被排除。标签不是所有权证明；改名、镜像重标与真正运行时间见 R-5、R-6。`docker rm -f -v` 可停掉并移除误选容器及其匿名卷，不会删除生产配置中的宿主 bind mount `./data`；未见对该目录的删除路径。脚本 `pg()` 用 `-X` 与 `default_transaction_read_only=on`；所有 SQL 调用为固定 `SELECT`，活动快照不读 SQL 文本或环境变量，进程只取 `stat/pid/comm`。

- 审毕无发现（审查范围：脚本无写库 SQL、默认 dry-run 不删除、仓库配置中的 bind mount 没有删除路径）

### 5. 退出码与 `--quiet`

`report` 只在 CRIT 把 `rc` 置 1，后续 WARN 不回退；最后返回 `rc`。smoke WARN-only 返回 0、CRIT 返回 1；`--max-running-age nope` 实测返回 2。直接注入 `OK / skipped / WARN / INFO / CRIT / WARN` 时 quiet 仅隐藏前两项，末尾仍为 1；宿主 dry-run 也按 journald CRIT 返回 1。R-11 涉及 timer 选择 quiet，而非 quiet 实现错误。

- 审毕无发现（审查范围：正常参数校验路径的 CRIT→1 / WARN→0 / 用法错→2，及 quiet 过滤级别）

## C. 论证与制品质量

- `proposal.md:1-5` 四个要求的 marker 齐、取值合法，`design-diagram.md:5,31` 有两块 Mermaid。三份 delta 共 9 个 Requirement / 36 个 Scenario，均有 WHEN/THEN；问题在保证与实现、证据或伪代码对不上，不是少模板字段。`tasks.md:43,47,56,69` 已有审查、测试、文档、验证节；验证命令及判据待收紧（R-17）。
- D1：延迟做主量有事故与对照数据支撑，优于单看吞吐；40/100 ms 只能是暂定阈值，历史 `disk_svctm` 与脚本量及采样窗未对齐，也不能凭低完成 IOPS 得出「提交请求量没增加」（R-13）。
- D3：维持现值有依据（16 天仅 1 次纯 WAL 触发、5 次 `wal time`；短 checkpoint 间隔下 FPI 反增是合理风险），但不能推成「缩小必然无益」或「已证实慢在次数」；D3 的计数和基线漂移见 R-14。
- Why 没有给 WAL 写者点名，末尾也明说未知；却把 WAL 的致因、autovacuum 的排除和卡本体无故障写成确定结论。不能以这几处否定证据不足的候选，亦不能把推测画成「已取证」实线（R-12）。

| Decision | 机械落点 / 实际对应 |
| --- | --- |
| D1 | 脚本路径可解；4.1 不是巡检，实际 3.1。 |
| D2 | Compose `command:` 与 1.1/1.2 可解，对应。 |
| D3 | 「无代码落点」有承接制品和原因，8.1 对应。 |
| D4 | 2.1 可解；`gorm_plugin.go:116-118` 是旧行，实际 `after` / `truncateSQL`。 |
| D5 | 2.4 可解，对应。 |
| D6 | 2.3 可解，对应，单写旧行号不能替代 symbol。 |
| D7 | `4.1~4.6` 机械可碰到已有 id；范围不承接巡检，实际 3.1、3.6、3.7 等。 |
| D8 | 4.2 存在但指 journald 验证，实际 3.2。 |
| D9 | 脚本路径可解；5.1/5.3 是表卫生，实际 4.1–4.3 和 3.4。 |
| D10 | 5.1/5.2 可解，对应。 |
| D11 | 8.1 是可解的文档任务；「无代码落点」本身缺「因为/理由」分隔，候选方案仍由 D11 自身承接。 |

按 `scripts/harness/harness-retro.sh:519-542` 的「任一片段能解」口径，11 个均有可解析片段；机器通过不代表引用指到了正确任务（R-16）。

## D. 文档一致性

| 数字 | 对账 |
| --- | --- |
| 4.4 / 12 / 36 / 143 ms | `storage-io.md:9,14` 与 `proposal.md:13,19-21`、`design.md:7-8`、复盘 `:8,38` 数字可对上：4.4 是对照中位，约 12 是现测，36.2/143.2 是事故中位/峰值，四舍五入无漂移。它们不是同一种采样下的区间（R-13）。 |
| ≈970 ms/fsync | `storage-io.md:40`、`proposal.md:34`、`design.md:15,83`、复盘 `:59-63` 的 10.66 s / 11 对得上；来源是 **12-01 历史样本**，非 12-10 实测的每次 fsync。事故链图把它当成本次的值（R-12）。 |
| 8.8 KB/s | `proposal.md:46`、`design.md:20`、复盘 `:71` 一致。`storage-io.md:52,65` 约 10 KB/s 是量级表述，但不宜用于精确分母；D5 写 8.9 KB/s 与所引同一窗口冲突，且 D3/标准的 98/98 不是取证记录（R-14）。 |
| 1.8 GB / 16 min | proposal / design / 复盘一致；`storage-io.md:52` 给两段速率和 218 倍、未列总量/时长，不是另一个数。 |
| 5.2 MB/s | `proposal.md:72-74`、`design.md:18`、复盘 `:26`、`deployment.md:422` 一致是重启后 607 MB / 约 116 s；`storage-io.md` 未列，不等于证实介质无故障。 |

`docs/reference/deployment.md:433-455` 对上 Compose 的三项新增值及 `shared_buffers=1GB`；示例漏了已启用的 `pg_prewarm.autoprewarm=on` 与 `autoprewarm_interval=300s`，启用说明及重建/扩展步骤见 R-19。保留期文档接线随 2.4/8.2 验收，不提前写 3 天。`backend-go/AGENTS.md:82` 指向新标准；`testing.md:231-255` 三种状态齐全，其保护强度与真实时长的偏差见 R-5、R-6。

- 审毕无发现（审查范围：后端指南链接、新增三项 Compose 参数以及 shared_buffers=1GB 的显示值）

## 审查发现

### R-1 2026-12-10【High】Statement.Table 会让真实业务 SQL 丢 span
- **状态**：已修复
- **位置**：`backend-go/internal/platform/tracing/gorm_plugin.go:87-101`
- **问题**：原生 SQL 走 `Exec` / `Raw` 时，链上的表元数据未必就是实际目标；非空 Table 直接返回，造成双向误判。
- **证据**：未实测，按 GORM v1.25.12 的 `callbacks.go:103-109`、`finisher_api.go:759-769` 推演：`db.Model(&tracing.OtelSpan{}).Exec("DELETE FROM feeds WHERE id = ?", 42)` 的 SQL 目标是 `feeds`，但 `Table=otel_spans`，业务 span 丢失；`db.Table("feeds").Exec("DELETE FROM otel_spans WHERE id = ?", 42)` 同理漏跳。
- **建议**：分开 ORM 目标与已给定的原生 SQL 目标，原生写入不能由 Model/Table 覆盖；加双向回归。

### R-2 2026-12-10【High】原生自写跳过只覆盖窄语法
- **状态**：已修复
- **位置**：`backend-go/internal/platform/tracing/gorm_plugin.go:84-101`；`openspec/changes/guard-sd-card-io-pressure/specs/otel-business-tracing/spec.md:36-39`
- **问题**：合法的自身写入仍可产生新 span 行，`Raw`/`Exec` 场景的「MUST NOT」未兑现。
- **证据**：未执行 SQL，B.1 逐项推演。`DELETE FROM public.otel_spans`、`WITH x AS (SELECT 1) DELETE FROM otel_spans`、`/* c */ DELETE FROM otel_spans` 和含字面量 `'a;b'` 的 UPDATE 都返回 false。采样命中才会多入库；现有 exporter 是模型 `Create`，未见它因这些例子发生无限自循环。
- **建议**：用可识别注释、限定标识符和写入动词的解析或显式内部写入标记；为混合多语句定义支持粒度，同时保留 `otel_spans_archive`、字面量和业务表负例。

### R-3 2026-12-10【High】前后回调重新判定会遗漏 Span.End
- **状态**：已修复
- **位置**：`backend-go/internal/platform/tracing/gorm_plugin.go:60-64,104-125,144`；`backend-go/go.mod:30`
- **问题**：`before` 没记下自己创建的 span；`after` 用已经变化的 SQL 再筛一次，录制 span 可未结束、未导出。
- **证据**：未执行 SQL，按 GORM v1.25.12 `chainable_api.go:64-74`、`callbacks/delete.go:126-151`、`callbacks.go:129-145` 推演。`Table("\"otel_spans\" ").Where("id = ?", 1).Delete(nil)`（表表达式保留尾空格）在 before 的 Table/SQL 均为空；GORM 生成 `DELETE FROM "otel_spans" WHERE ...` 后命中，after 在 `End()` 之前返回。反向若由中间插件引入，`SpanFromContext` 也不保证拿到本回调的 span。
- **建议**：在 before 解析能取得的实际目标，并按本次语句保存「是否建 span」和 span handle；after 只结束自己创建的 span，不重判是否应结束。

### R-4 2026-12-10【High】截断保住长度但不保证保住表名
- **状态**：已修复
- **位置**：`backend-go/internal/platform/tracing/gorm_plugin.go:133-156`；`openspec/changes/guard-sd-card-io-pressure/specs/otel-business-tracing/spec.md:30-34`
- **问题**：保头 511 个 rune 不能履行「仍能看出操作类型与被操作的表」。
- **证据**：未执行 SQL。原生语句 `"SELECT " + strings.Repeat("1, ", 180) + "1 FROM feeds"` 的 `FROM feeds` 在第 512 字符之后；纯 Raw 的 Table 又可为空。若原生 SQL 前置 513 个空格或长注释，前缀甚至不含动词。
- **建议**：在截断前确认动作及目标并保留在可验证的输出里，或把 spec 收窄到明确的 SQL 形态；回归不能只用 IN 列表。

### R-5 2026-12-10【High】伪测试标签可让改名生产库或别名回收器进入删除候选
- **状态**：已修复
- **位置**：`scripts/harness/sd-card-io-guard.sh:245-277`；`docker-compose.pg.yml:4,67-69`；`docs/reference/standard/backend/testing.md:255`
- **问题**：`org.testcontainers=true` 不是所有权证明；生产库只认一个名字，回收器只认名称/镜像字符串。自动 unit 带 `--apply`，错误候选可被强制停掉并移除。
- **证据**：内存 inspect fixture：`/Syntopica-Postgres` 同名异大小写受保护；带标签的 `/postgres-main|pgvector/pgvector|true|exited` 入候选，即使它仍归 Compose postgres 或挂生产 bind mount（代码不查）。`/janitor|registry.local/tools/cleanup|true|created` 也入候选，即使有 `org.testcontainers.reaper=true` / `.ryuk=true`（inspect 不读取；依赖 testcontainers-go v0.42.0 `reaper.go:402-403` 设置）。复检两次稳定不会消除此误判；未将 fixture 送入删除分支。
- **建议**：按 Compose 身份及实际挂载排除生产，按角色标签排除回收器；身份不明时只报不删。回归覆盖标签与名称冲突。同名防护之外不要宣称无条件「永不触碰」。

### R-6 2026-12-10【High】容器按创建时间而非运行时间判超龄
- **状态**：已修复
- **位置**：`scripts/harness/sd-card-io-guard.sh:249,255-260`；`openspec/changes/guard-sd-card-io-pressure/specs/sd-card-io-guard/spec.md:98-102`
- **问题**：旧容器刚启动/重启即可能被强删，即使测试仍在运行。
- **证据**：`Created=3h 前`、`State.Status=running`、`State.StartedAt=2min 前`、标签为 true，默认上限 2h。内存 fixture 验证旧 `Created` 的 `restarted-test` 入候选；真实 `StartedAt` 根本未检索。smoke 的 young/old 也只改变 `Created`。
- **建议**：使用 `State.StartedAt` 并删前复核；超龄只能提示「疑似无主」，对正在使用或无法确认会话归属的容器保持只报告。

### R-7 2026-12-10【High】零完成 IO 被当成 0ms 健康
- **状态**：已修复
- **位置**：`scripts/harness/sd-card-io-guard.sh:137-158,180-191`
- **问题**：一轮没有任何完成的读/写时，延迟不可测；卡住和真的空闲都可能报 OK，严重时反而不留快照。
- **证据**：内存 fixture 给 `io_delta` 的前后字段 `100 200 1000 200 300 2000 500 300` → `100 200 1000 200 300 2000 3500 3300`、3s（完成数不变，繁忙/排队计数增加）。实得 `OK 0.00 0.00 100.0 0 0 1.00`。脚本也未保留 in-flight 字段。
- **建议**：区分「无流量」「有在途但无进展」「有完成样本」，无测量不能写延迟正常；有在途的停滞应报警或留现场，不把吞吐变成主阈值。

### R-8 2026-12-10【High】表膨胀检测没有测 heap/TOAST 的膨胀
- **状态**：已修复
- **位置**：`scripts/harness/sd-card-io-guard.sh:219-237`；`openspec/changes/guard-sd-card-io-pressure/specs/sd-card-io-guard/spec.md:110-113`
- **问题**：三表白名单只读总大小和估计死元组数，不查 heap/TOAST 分项或活数据字节，物理膨胀可能被静默报 OK；其它大表根本不纳入。
- **证据**：fixture `topic_tag_embeddings|1850000000|60000|0` 报 `[OK]`、死元组 0.00%；即便其中 1.8 GB 是 TOAST、活 TOAST 仅 100 MB，脚本也没有区分所需字段。真实 dry-run 的两张大表是 `skipped`，不能算验证膨胀率。
- **建议**：补有成本上限的只读测量或明确将每日检查降为代理指标、另约定真实膨胀复测；状态不可测时不报健康。

### R-9 2026-12-10【High】压力快照遗漏具体等待事件，WAL 缺失仍报保存
- **状态**：已修复
- **位置**：`scripts/harness/sd-card-io-guard.sh:312-360`；`openspec/changes/guard-sd-card-io-pressure/design.md:182-185`
- **问题**：`wait_event_type` 不能代替 `wait_event`；关键数据缺失没有体现在快照结果状态，checkpoint 也只有累计统计，不是当前进度。
- **证据**：两个 `active` 会话分别等 `DataFileRead`、`WALSync`，当前投影同属 IO，结果只有 `active|IO|2`。内存 fixture 让 `wal_sample` 超时，内容写「WAL 速率不可用」，`snapshot_content` 仍返回 0，`write_snapshot` 因而走 INFO「已保存」。无 PG 真实超时实测。
- **建议**：仍不取 query 文本，加入具体 `wait_event`；能拿到什么 checkpoint 统计就明示口径；WAL 等必需项缺失须标不完整，保留已采部分并报告原因。

### R-10 2026-12-10【High】journald 可能把非上一轮计成持久化成功
- **状态**：已修复
- **位置**：`scripts/harness/sd-card-io-guard.sh:286-309`；`openspec/changes/guard-sd-card-io-pressure/specs/sd-card-io-guard/spec.md:128-144`
- **问题**：boot 行数只能证明有历史，不能证明紧邻上一轮；合并配置扫描也没有限定 `[Journal]` 的有效赋值。
- **证据**：内存 fixture 实际顺序 B01→B02→B03，中间 B02 易失；可见列表只有 `-1 B01` 与 `0 B03`，`Storage=persistent` 时脚本报 OK、返回 0。静读另一个例子：`[Journal] Storage=volatile` 后在无关 section 写 `Storage=persistent`，awk 会取后者，journald 不会。
- **建议**：保存/获取真实上一 boot ID 后按 ID 验证；没基线只能说「有历史、未核到上一轮」。只认 `[Journal]` 的有效赋值，区分系统日志访问失败与持久化失效。

### R-11 2026-12-10【Medium】定时器的 quiet 模式没有巡检完成摘要
- **状态**：已修复
- **位置**：`scripts/harness/systemd/syntopica-sd-card-io-guard.service:11`；`scripts/harness/sd-card-io-guard.sh:101-109`
- **问题**：可从 systemd 看出运行过，但日志无法区分「全部正常」和「关键检查全部跳过」；若契约只需要异常留存，应明确。
- **证据**：smoke 的全正常 `--quiet` 用例断言零输出；`systemd-analyze`、PG、Docker 不可达 → `skipped` 同样被隐藏且不改变退出码。
- **建议**：timer 留一行包含已查/跳过数的摘要，或不带 quiet；保留手动 `--quiet` 的既定过滤规则。

### R-12 2026-12-10【High】Why 和事故图把未证实的归因写成查实
- **状态**：已修复
- **位置**：`openspec/changes/guard-sd-card-io-pressure/proposal.md:13,50,57,74-76`；同 change `design.md:19,77`、`design-diagram.md:6-13`、`specs/sd-card-io-guard/spec.md:39`、`tasks.md:11`；`docs/experience/2026-12-10-pi-io-latency-freeze.md:8,59-63,81-84`
- **问题**：写者和初始诱因都未定案。不能从同一事故窗推定 WAL「推过临界点」、从重启后顺序写推定「卡没坏，是并发」、或把「零超阈值日志」写成排除 autovacuum。图中的 970 ms 也不是这次事故的每次 fsync 实测。
- **证据**：反例是事故窗内连续两轮各 8 分钟的 vacuum，旧阈值 10 分钟下同为 0 条日志；`autovacuum_count=0` 也与同份取证的 169 条历史日志（多数为 `topic_tag_embeddings`，见 `design.md:125`）并不矛盾。`proposal.md:25-36` 自己说明 `write=` 含节流，不能仅凭 00:02 的 `write=` 与字节量计算设备服务速度。复盘将 10.66 s/11 明确记为 12-01 样本，图却放入 12-10「已取证」链。
- **建议**：各制品统一区分实测、假设和仍排除不了的候选；只说「未见达到旧阈值的记录」；把 WAL 脏页和延迟的方向标为未证实，不用一次恢复期吞吐证明卡的根因。

### R-13 2026-12-10【Medium】D1 方向有据，但未校准 40/100ms 的量与窗口
- **状态**：已修复
- **位置**：`openspec/changes/guard-sd-card-io-pressure/design.md:7-10,67-71`；`scripts/harness/sd-card-io-guard.sh:146-158,182-186`；`docs/experience/2026-12-10-pi-io-latency-freeze.md:38-42`
- **问题**：设计以 `util ÷ svctm` 反推完成率，脚本却用读写耗时之和/完成数；未提供同窗指标换算。单分钟中位/峰值没有校准 3 秒阈值，也不证明 100ms 时 D 状态开始堆积。
- **证据**：反例：两个各耗 100 ms 的 IO 完全重叠，busy/完成数为 50ms，累计请求耗时/完成数为 100ms，同窗口能跨过不同档；历史非事故窗也出现 50.6ms 尖峰。完成率低有可能是积压，不等于提交请求量未增加。
- **建议**：把 40/100 标为首版阈值，用实际脚本的同量同窗样本校准；同时报完成率与在途/队列，说明低 IOPS 本身不支持因果结论。

### R-14 2026-12-10【High】不调 WAL 参数的基线数字在制品间漂移
- **状态**：已修复
- **位置**：`openspec/changes/guard-sd-card-io-pressure/design.md:20,57,83,95`；同 change `proposal.md:107`、`explore-findings.md:72`；`docs/reference/standard/backend/storage-io.md:65`
- **问题**：「98/98 都是 time」和 D5 的 8.9 KB/s 与取证窗口不一致。少量文件耗时很久支持 fsync **延迟**高，不证明主要因文件**次数**多。
- **证据**：取证记录同一 28,632 秒为 `97 timed + 1 requested`、`253.1 MB`（约 8.84 KB/s，制品统一记录 8.8 KB/s）；不是 98 次全 time。历史小写量反例只有 11 个文件却 `sync=10.66s`，证的是少文件也能慢。
- **建议**：改用可追溯窗口的 97/1 与 8.8；保留「无充分理由此时调小」决策，明确 FPI 反增是风险机制而非已复现实验结论。

### R-15 2026-12-10【High】批删伪代码达不到自己的 5000 行、10 分钟契约
- **状态**：已修复
- **位置**：`openspec/changes/guard-sd-card-io-pressure/design.md:97-101,135-158`；同 change `specs/log-cleanup/spec.md:39-50`
- **问题**：只在循环开头查 deadline；齐整一批后无条件 sleep；仅回 `timedOut` 不回剩余量。D6 的算术和 PostgreSQL 语义也有误。这是对设计的审查，不是把 2.3 未实现列为缺陷。
- **证据**：恰好 5000 行时 `n == BatchSize`，还是睡 2s；某批等锁/执行超 10 分钟，下一轮判断拦不住；超时路径只有删除数和 bool。`5000 × 120 = 60 万`，不是 300 万；即使 SQL 不耗时，约 2s/批在 10 分钟也远不到 600 批。PostgreSQL 不支持直接 `DELETE ... LIMIT`；未提交事务内 `TRUNCATE` 可以回滚（语法与事务语义静读，未执行）。
- **建议**：明确单批和等待都受剩余 deadline 约束；以 L+1 等探测避免最后齐批等待，定义有预算的剩余量记录；更正算术及方言依据。

### R-16 2026-12-10【Medium】Decision 落点能过格式自检，却指向别的任务
- **状态**：已修复
- **位置**：`openspec/changes/guard-sd-card-io-pressure/design.md:70,88,106,112,118,130,174`；同 change `tasks.md:21-40`
- **问题**：旧组号引用会把实现者引到错处；D11 不满足自身声称的无代码落点格式。
- **证据**：D8 写 4.2，任务 4.2 是验证 journald 而非容器（实际 3.2）；D7 的 4.6 不存在；D9 所指 5.1/5.3 是表卫生；D4 所引 `:116-118` 现在是 before 尾部，不是截断。D11 靠 8.1 机械兜底，「无代码落点」没有「因为/理由」分隔。其余逐项见 C 表。
- **建议**：修为实际 3.x/4.x id 和 `file:symbol`，范围用明确 id；D11 写清由哪个制品承接以及为何不动代码。

### R-17 2026-12-10【High】验证任务把物理尺寸当作逻辑清理成功判据
- **状态**：已修复
- **位置**：`openspec/changes/guard-sd-card-io-pressure/tasks.md:72-77`；同 change `design.md:124-125`、`specs/log-cleanup/spec.md:22-25`
- **问题**：9.3 把 `pg_total_relation_size < 647MB` 当通过条件，用总大小对历史 heap 基准；正确批删也可验证失败。9.2/9.4/9.5 尚有条目没有写成可复制的「命令 + 期望结果」。
- **证据**：例如最旧两批各 5000 行全删，新的活记录还在文件尾；普通 DELETE 不缩 relation，含索引/TOAST 的总大小仍可超过 647MB。这不是删除失败。9.2 的 `SELECT count(*)` 「有结果」包括返回 0；9.5 的两行也可漏实际上一 boot（R-10）。
- **建议**：验过期行数、cutoff、每批提交/等待和队列表不变；物理大小以同口径前后记录，不作逻辑通过条件。给观测项写完整只读命令、预期值与失败判据。

### R-18 2026-12-10【High】存储红线手采样例读错列且没算增量
- **状态**：已修复
- **位置**：`docs/reference/standard/backend/storage-io.md:23-28`；`scripts/harness/sd-card-io-guard.sh:137-158`
- **问题**：示例只有一次 `read`，不按设备选行；把第 10/12 列（写扇区/在途）当 IO 次数，第 15/17 列（discard 相关）当读写耗时。常见输入会得到错判；分母为 0 时还会报错。
- **证据**：按 smoke 的 mmcblk 纯读增量：计数第 4 列 +10、第 7 列 +1430ms，3 秒，正确是 143ms / 3.33 IOPS。文档对示例末行 `179 0 mmcblk93 110 0 203 2430 200 0 305 2000 0 620 600 0 0 0` 会按 305 次、0ms 算出 0ms / 101 IOPS。
- **建议**：删掉错误的手采式，推荐可运行的 dry-run；如保留手采，按设备做两次采样、取 4/7/8/11 列的差、用实际经过时间并处理零分母。

### R-19 2026-12-10【High】部署说明会让新取证配置静默不生效
- **状态**：已修复
- **位置**：`docs/reference/deployment.md:423,433-455,474-476`；`docker-compose.pg.yml:47-58,67-69`；`docker/postgres/init/01-enable-pgvector.sql:1`
- **问题**：改 Compose `command:` 不是「下次重启」就生效；全新库也不能只靠 preload 获得查询视图。参数片段还漏已有的两项 autoprewarm，却写得像需要另选启用。
- **证据**：改 `log_autovacuum_min_duration=10s` 后只重启原容器，容器用的是旧创建参数（未执行重启）；全新 `./data` 的 init 目录只初始化 `vector`，没有 `pg_stat_statements` 扩展创建，标准中「已启用」只对任务 1.2 人工处理过的本机库成立。
- **建议**：写清必须按新配置重建（不是单纯重启）；新库准备步骤单列扩展激活及只读复核，现有 bind mount 重建另说明。补齐参数或标为摘录；区分 CLI 覆盖与 PostgreSQL 参数本身的可重载性。

### R-20 2026-12-10【High】运维文档指向未产出的现场证据
- **状态**：已修复
- **位置**：`docs/reference/standard/backend/storage-io.md:52-59`；`docs/experience/2026-12-10-pi-io-latency-freeze.md:128-133`；`scripts/harness/sd-card-io-guard.sh:335-360`
- **问题**：标准称快照含前述所有证据，复盘又让人依赖 `pg-forensics.log` 每日归档；后者同页实际标待办。不能把未承诺已实现的功能写成可用排障步骤。
- **证据**：正按复盘做「等一次巡检后重建容器」，现有脚本不会创建 `~/.syntopica/logs/pg-forensics.log`，旧 checkpoint/autovacuum 日志可丢；`--snapshot` 也不会包含 `pg_stat_statements` 排名或 checkpoint 日志的 `sync=`/wall，只取统计视图。
- **建议**：把当前可取的快照字段与手动取证步骤分开；明确日志归档未上线，重建前需要另行保全旧日志。不把未做的归档功能本身计作实现缺陷。

---

## 第二轮审查（2026-12-11，范围：2.3 / 2.4 / 3.8）

**结论：4 Medium + 5 Low，无 High。** Go 侧的功能契约都兑现了——单批 ≤5000、每批独立提交、恰好一批不白等 2s、总时长上限、超时回剩余量、保留期真的被作业消费、队列表窗口不变，逐条实测通过。问题集中在三处：**取证归档会无声地漏**（窗口零重叠、vacuum 只留表头）；**契约文本和接线声称与实现不一致**（spec 说 ai_call_logs 跟随可配保留期、main.go 那一拷贝其实没人读）；**守卫测试偏弱**（关键契约用默认值测、顺手删了一条无关守卫）。上一轮有意收窄的 R-4 / R-8 / R-13 未重报。

验证方式（仓库零写入；临时目录 `/tmp/syntopica-guard-sd-card-io-pressure-review.*` 收尾已清）：
- `go build ./...`、`go vet`、`golangci-lint run`（tracing / config / scheduler 三包，0 issues）、`go test -short`（同三包）全绿；`bash -n` 两脚本通过。
- 既有 3 个 testcontainer 用例在 `pgvector/pgvector:pg18-trixie` 一次性容器里实跑通过（Ryuk 已回收，`docker ps -a` 无残留）。
- 用 `go test -overlay` 追加 3 个**不入库**的探针用例，全部通过：恰 5000 行 → 1 批不等待 / 5001 行 → 2 批 1 次等待；行锁等待让 DELETE 被 57014 打断 → `{TimedOut:true Batches:0 Deleted:0 Remaining:7}`，连接事后 `statement_timeout=0`；`RetentionDays=1` 时 4 天 / 2 天前的行被删、12 小时的保留，`=30` 时 0 行。
- 独立小程序（`/tmp`，不 import 仓库代码）连本地库只读实测：`SET LOCAL` 与后续语句同 `pg_backend_pid`；`errors.As` 对原始错误和 `%w` 包装后都拿到 `57014`；事务结束后 `statement_timeout` 归零。
- 真实容器日志只读 `docker logs` 与现网归档文件对照；`bash scripts/harness/sd-card-io-guard.smoke.sh` 3.1s 全绿并自清。
- 未实测：timer 实际触发抖动（本机 `.timer` 尚未安装）、IO 停滞下 `docker logs` 超 2s、COMMIT 被打断——文中逐条标注。

### R-21 2026-12-11【Medium】`tracing.Config.RetentionDays` 改完仍是死字段，main.go 的拷贝没人读
- **状态**：已修复
- **位置**：`backend-go/cmd/server/main.go:240-242`；`backend-go/internal/platform/tracing/config.go:33,52`；`openspec/changes/guard-sd-card-io-pressure/tasks.md:18`（2.4「四处都被消费」）；同 change `design.md:37,93,183`
- **问题**：`traceCfg.RetentionDays` 只在 main.go:242 被写、随 `traceCfg` 传给 `InitTracerProvider`，而 `provider.go:38` 只读 `cfg.BufferSize`——全仓没有第二个读者。清理作业实际读的是 `config.AppConfig.Tracing.RetentionDays`（`job_log_cleanup.go:41-47`），根本不经过 `traceCfg`。main.go:240-241 的注释「清理作业读的是这个值」不成立；design.md:37 在改之前就把 `RetentionDays` 列为死字段，D5（:93）设计的是「作业读 `tracing.Config.RetentionDays`」，实现换了路子但没把旧装配拆掉。tasks 2.4 写的链路「main.go 拷入 → 作业经 `traceRetentionDays()` 读取」中间是断的。
- **证据**：`grep -rn "RetentionDays" --include=*.go`（排除测试）只有三处写（`DefaultConfig`、main.go:242、config.go 赋值）和 `NormalizeRetentionDays` 调用，没有对 `cfg.RetentionDays` / `traceCfg.RetentionDays` 的读；`grep -n traceCfg cmd/server/main.go` → 237/239/242/243/244/246/257，其中 246、257 只消费 `InstrumentHTTP` 与整个 `traceCfg`。`TestDefaultConfigRetentionIsThreeDays` 断言的值因此没有消费者。
- **影响**：功能路径碰巧是对的，但这正是 6.1(a) 要防的「有人写、没人读」——下一个人照注释或 D5 去改 `traceCfg.RetentionDays`（收敛、覆盖、加日志）会发现毫无效果；`otel-business-tracing` 的「配置字段 MUST NOT 处于『有人写、没人读』状态」对这一个字段不成立。
- **建议**：删掉 `tracing.Config.RetentionDays` 字段与 main.go:240-242（常量和 `NormalizeRetentionDays` 留在 tracing 包即可），把 tasks 2.4 的「四处」改成真实的 2.5 处；若要保留字段，就在 main.go 注释里如实写「仅为对齐，不参与清理」。

### R-22 2026-12-11【Medium】delta spec 把 ai_call_logs 写成跟随可配保留期，实现和所有文档都是固定 7 天
- **状态**：已修复
- **位置**：`openspec/changes/guard-sd-card-io-pressure/specs/log-cleanup/spec.md:4,12`；`backend-go/internal/admin/scheduler/job_log_cleanup.go:188`；`docs/reference/flow/ai-summary.md:80`（红线 10）
- **问题**：MODIFIED 正文说按「the configured retention」删两张表，scenario 说 otel_spans 用「the same retention」；实现对 `ai_call_logs` 仍是 `time.Now().AddDate(0, 0, -7)` 写死，只有 `otel_spans` 可配。改前的主 spec 对两张表各写了精确条件（`created_at < NOW() - 7 days` / `start_time_unix_nano < (NOW() - 7 days)`），delta 把精度去掉又换了说法，归档后主 spec 会声称 `ai_call_logs` 默认 3 天可配——与代码、`ai-summary` 红线 10（默认 7 天）、本次改的 `DATA_LIFECYCLE.md` / `scheduler.md` 行（都写「`ai_call_logs`（7 天）」）全部矛盾。
- **证据**：代码 :188；`git diff` 的三份文档均写 `ai_call_logs` 7 天；按 scenario 字面写测试（`TRACE_RETENTION_DAYS=1` 后删 2 天前的 `ai_call_logs` 行）必挂。
- **影响**：契约文本与实现对不上。之后按 spec 写测试或改代码的人会把 `ai_call_logs` 误改成跟随配置，或者把 spec 当真去查「为什么 `ai_call_logs` 还有 3 天前的数据」；verify 对账时这一条也过不了。
- **建议**：:4 / :12 改成「`ai_call_logs` 固定 7 天；`otel_spans` 按配置（默认 3、上限 30）」，恢复逐表精确条件。

### R-23 2026-12-11【Medium】取证归档窗口（24h）等于巡检周期（24h），零重叠，每轮晚点或失败就永久缺一段
- **状态**：已修复
- **位置**：`scripts/harness/sd-card-io-guard.sh:304`（`--since 24h --tail 10000`）、`:361-363`（PG 检查没成功就跳过归档）；`scripts/harness/systemd/syntopica-sd-card-io-guard.timer:8-10`
- **问题**：窗口起点是「本轮 `docker logs` 执行时刻 − 24h」，而两轮实际执行间隔是 24h + 抖动（`AccuracySec=1min` 加脚本前序检查耗时）。只要下一轮比上一轮晚，中间那段（平时几十秒）不在任何一轮的窗口里。更要紧的是失败场景：停机后 `Persistent=true` 补跑晚 N 小时；`docker logs` 超 2s 被 `timeout` 杀掉时 `pipefail` 让整轮判失败、半截输出不落盘（:304-310）；PG 只读检查超时让 `pg_reachable` 保持 0 而跳过归档——这三种恰恰是 IO 僵死时最容易发生的，而那一段正是要取证的。去重本来就不拿时间戳当游标（整行 SHA-256 加当月 / 上月归档原文比对，:317-345），窗口没必要卡得这么死。
- **证据**：timer 单元 `OnCalendar=*-*-* 04:30:00` / `AccuracySec=1min` / `Persistent=true`，对上 :304 的 `24h`；实测 `--since 24h` 是客户端相对时间（now=09:40:43Z 时首个可选行在前一天 09:43:46Z，边界 09:40:43Z）；smoke 已证明重叠输入只追加新行（「两批重叠超过 200 行…只追加新行」）。**未实测**：本机 timer 未安装，拿不到真实触发抖动；但「窗口 = 周期」是代码事实。`--tail 10000` 数的是全部行，按现网 1089 行 / 天约 9 天余量，多日没跑成功后同样只补得回 24h。
- **影响**：`pg-forensics-*.log` 作为「recreate 后归因的唯一证据」会带系统性空洞：平时每天可能丢一分钟；一次失败或补跑丢数小时到一天，容器一旦 recreate 就再也补不回来，且日志只显示「追加 N 行」，看不出缺了。
- **建议**：`--since` 放宽到 36h 或 48h（多读约一倍行，去重兜底），同步改 smoke 里对该参数的字面断言；`--tail` 相应放大。

### R-24 2026-12-11【Medium】vacuum 记录只归档表头一行，I/O timings / WAL usage / system usage 全丢
- **状态**：已修复
- **位置**：`scripts/harness/sd-card-io-guard.sh:303,308`
- **问题**：PG 18 的 autovacuum 是一条多行消息：只有首行带 `LOG:` 和 `automatic vacuum of table "…": index scans: N`，其余续行以 Tab 开头、没有 `LOG:`（`pages` / `tuples` / `I/O timings` / `avg read rate` / `WAL usage` / `system usage` / 逐索引 `pages`），失败的 vacuum 还有一行 Tab 开头的 `automatic vacuum of table …` 尾行。awk 只留以 `automatic vacuum` 开头的首行（:303 注释明写「不归档续行」）。一条记录 13–30 行只留 1 行；丢掉的 `I/O timings: read/write`、`WAL usage: … full page images`、`system usage: elapsed` 正是 12-10 复盘里「WAL 写者是谁、卡了多久」缺的证据，也是任务 1.1 把 `log_autovacuum_min_duration` 调到 10s 想拿到的东西。
- **证据**：真实容器日志 48h 窗口：`LOG:  automatic vacuum` 首行 25 条、Tab 开头续行 143 条、失败尾行 11 条；同一输入喂给 :305-308 的 awk 只出 25 行。现网归档 `pg-forensics-202612.log` 582 行里 `automatic vacuum` 12 条、`I/O timings` 0 条。smoke 夹具没有续行，没有固定这个取舍。
- **影响**：容器 recreate 之后，归档只能回答「几点 vacuum 了哪张表」，回答不了「读了多久、写了多少 WAL」——3.8 的目的（保住归因证据）只兑现了一半，而且无声。实现符合 tasks 3.8 的字面（「匹配…的行」），所以这里报的是取舍与目的不匹配，是否算缺陷由主线程定。
- **建议**：把同一记录里首行之后的连续 Tab 开头行一并归档（按「上一条是首行或续行」判定），smoke 加一条含续行的夹具把决策固定下来。

### R-25 2026-12-11【Low】批次 SELECT 与剩余量 Count 在事务外、无超时，总时长上限对它们不生效
- **状态**：已修复
- **位置**：`backend-go/internal/admin/scheduler/job_log_cleanup.go:102-107`（Pluck）、`:168`（Count）；`backend-go/internal/platform/scheduler/base.go:492`（`Job(context.Background())`）
- **问题**：上限靠两件事：循环开头查 deadline（只阻止「开始新批次」）和批内 `SET LOCAL statement_timeout`（只管 DELETE）。选 id 的 SELECT 和超时后的 Count 既不在事务里也没有 statement_timeout，ctx 又没有 deadline。SELECT 若等 ACCESS EXCLUSIVE 类锁（`ALTER TABLE` / `VACUUM FULL` / 手动 `LOCK TABLE`），或在 IO 停滞下慢扫，作业会越过 10 分钟而没有任何止损。现实触发条件窄（AutoMigrate 只在启动期、作业延迟 5 分钟才跑）——**未实测触发**，但「上限是硬的」这个保证有洞。
- **证据**：代码结构；行锁实验里只有 DELETE 被挡（SELECT 不被行锁挡），所以常见的行锁等待场景覆盖到了；EXPLAIN 显示 Pluck 走 `Index Scan using otel_spans_pkey + Filter + Limit`，末批会把剩余活行扫一遍（约 38 万次 heap 访问，本机 shared_buffers=1GB 装得下所以无感）。
- **影响**：极端情况下「不得跨天悬挂」可能被单条 SELECT / Count 突破；常规运行不触发。
- **建议**：给这两条只读语句同样的预算（放进带 `SET LOCAL` 的事务，或用带 deadline 的 ctx）。

### R-26 2026-12-11【Low】「No rows to clean」要求的日志文案没实现，2.3 落地后仍未处理
- **状态**：已修复
- **位置**：`openspec/changes/guard-sd-card-io-pressure/specs/log-cleanup/spec.md:20`；`backend-go/internal/admin/scheduler/job_log_cleanup.go:263-265`
- **问题**：scenario 写「scheduler logs "no rows to clean"」；空表时 Summary 输出 `ai_call_logs=0 (batches=0, timedOut=false), otel_spans=0/3d (batches=0, remaining=0, timedOut=false), …`，没有这句文案，也没有测试断言空跑输出。上一轮把这条挂给 2.3「用空集 fixture 一并验证」，2.3 已勾选但没动。
- **证据**：Summary 格式串；`job_log_cleanup_test.go` 无空集断言。
- **影响**：spec 条款与实现字面不符，归档后是一条验证不了的 THEN。
- **建议**：两表都为 0 时 Summary 带 `no rows to clean`，或把 THEN 改成「reports zero rows affected」。

### R-27 2026-12-11【Low】顺手删掉了与本 change 无关的采样率守卫测试
- **状态**：已修复
- **位置**：`backend-go/internal/platform/tracing/config_test.go`（diff 删除 `TestDefaultConfigSampleRatioLow`）
- **问题**：该测试守的是 `tracing.DefaultConfig().SampleRatio == 0.05`，即 main.go 在 `config.AppConfig == nil` 时的回退路径（spec「Default sampling is low」）。本次只该加保留期测试，却把它删了且无替代；config 层的 `TestTracingSampleRatioDefaultsAndOverrides` 不覆盖 `tracing.DefaultConfig()`。tasks 头部也写了「只改保留期取值相关行」。
- **证据**：`git diff -- backend-go/internal/platform/tracing/config_test.go`；全仓没有其它测试引用 `DefaultConfig().SampleRatio`。
- **影响**：以后谁把 `DefaultConfig` 的 0.05 改回 1.0，没有测试会红。
- **建议**：恢复这三行。

### R-28 2026-12-11【Low】ai_call_logs 超时时的剩余量算了，但不进 JobResult.Data
- **状态**：已修复
- **位置**：`backend-go/internal/admin/scheduler/job_log_cleanup.go:248-254`、`:189-194`
- **问题**：`batchedDeleteExpired` 对两张表都回 `Remaining`，Data 和 Summary 只暴露 `otel_spans` 的 `remaining`；`ai_call_logs` 只有 `batches` / `timed_out`，`aiCallLogsResult.Remaining` 取出后没再被引用。spec「作业 MUST 停止并记录剩余未清理量」说的是清理作业整体。
- **证据**：Data 键列表；探针用例打印的 Data 里没有 `last_ai_call_logs_remaining`。
- **影响**：`ai_call_logs` 撞上限时只看得到 `timedOut=true`，看不到还剩多少（表小，概率低）。
- **建议**：补 `last_ai_call_logs_remaining` 与 Summary 字段，或在 spec 写明剩余量只对 `otel_spans` 承诺。

### R-29 2026-12-11【Low】「保留期配置真实生效」的提交测试用的是默认值 3，分不清「读配置」和「写死 3」
- **状态**：已修复
- **位置**：`backend-go/internal/admin/scheduler/job_log_cleanup_test.go:259-299`
- **问题**：作业级断言只设 `RetentionDays = 3`（等于默认）；365 / 0 两个非默认值只断言了 `traceRetentionDays()` 这个辅助函数，没走作业。若把 :199 改回写死 `-3`，该测试全绿。spec scenario 要的是「保留期被设为某个值后，删除阈值等于该配置值」。
- **证据**：测试代码；不入库的 overlay 探针实测 `RetentionDays=1` 时 4 天 / 2 天前的行被删、12 小时的保留，`=30` 时 0 行——实现是对的，缺的是守卫。
- **影响**：2.4 的核心契约没有回归保护。
- **建议**：作业级用例改成设 1（或 30）并断言 2 天前的行被删（或被留）。

### 已核查无问题

- **A. 测试里整只替换 `config.AppConfig`**：`scheduler` 包内没有 `t.Parallel()` / `TestMain`，作业里只有 `traceRetentionDays()` 读它，DB 来自 `repository.Repo`（`InitRepository(db)`），零值 `Config` 不会漏到别处；`prev`（测试进程里通常是 nil）由 `t.Cleanup` 恢复，nil → 3 有兜底。
- **B. `Order("id")` + `Pluck`**：两张表都是普通表（`relkind=r`）、单列 bigint 主键（`otel_spans_pkey` / `ai_call_logs_pkey`），id 来自序列，与 `start_time_unix_nano` 相关系数 0.988——不漏不重。手动触发与定时互斥（`base.go:233-251` 的 `isExecuting`）。实测：5000 行 → 1 批不等待，5001 行 → 2 批 1 次等待。
- **C. `SET LOCAL` 同连接**：GORM `Transaction` 用 `BeginTx` 的专用连接；实测事务内前后 `pg_backend_pid` 相同、`SHOW statement_timeout` 等于设定值。
- **D. 57014 匹配穿透 GORM**：pgx stdlib 直接返回 `*pgconn.PgError`，GORM 没开 `TranslateError`；实测真实函数在行锁等待下得到 `{TimedOut:true Batches:0 Deleted:0 Remaining:7}`、耗时 1.5s，`errors.As` 对原始错误和 `%w` 包装都为 true。
- **E. 剩余量统计**：`SET LOCAL` 随事务结束失效，实测连接归还后 `statement_timeout=0`；Count 走 `Parallel Index Only Scan using idx_otel_spans_start_time`（EXPLAIN），192 行 1ms。
- **F. `traceRetentionDays()`**：nil → 3、0 → 3、>30 → 30；配置层和作业层调的是同一个幂等函数，不矛盾——配置层只收敛 env，配置文件里的值靠作业层兜底（后者无 warn）。env 9 种取值经真实 `LoadConfig` 实测全对（unset=3、10、30、45→30 且 warn、0→3、-4→3、abc→保留 3、带空格的 7→7、3.5→保留 3）。
- **G. 失败语义**：`ai_call_logs` 批删返回 error 即 `return nil, err`，`otel_spans` 不再执行（fail-fast 保持）；超时不算 error，两表照常往下走；成功路径 `Remaining` 只会是 0，`-1` 只随 error 返回、不进 Data。
- **H. 归档去重**：同一时间戳不同内容 → 整行 SHA-256 不同，照常追加（smoke 有同时间戳新行用例）；这些行远短于 Docker 的 16KB 分片阈值（checkpoint 最长约 330B），不会被截断；`docker logs` 被 2s 超时杀掉时整轮丢弃、不写半截（代价见 R-23）；状态文件 200 条加当月 / 上月归档原文双重去重，smoke 实测重叠 205 行只追加 1 行、重跑 0 行；状态文件在归档之后原子替换，中途崩溃靠归档原文兜底。
- **自身 span**：批删 `DELETE FROM otel_spans WHERE id IN (…)` 走 raw 跳过路径，`Pluck` / `Count` 走 ORM 看 Table 名，都不产生 `otel_spans` 行。
- **队列表窗口**：`cleanQueueJobsStatus` 未改，`TestLogCleanupJobRetention` 在真实 PG 18 容器通过。
- **smoke 断言的是行为**：归档内容逐字节 `cmp`、状态文件行数、追加行数、`logs_called` 标记、退出码、JSON findings；不是只匹配日志字符串，也没有只复述实现的用例。缺口只有 R-24 说的续行夹具。

### 观察（不建账）

- `config` 新增了对 `tracing` 的依赖（`config.go:10`），从此传递依赖 otel / gorm，被 22 个包（含一批轻量 `cmd/*`）引用。无环、无架构禁令，但常量和 `NormalizeRetentionDays` 放在 `config` 或叶子包更干净。
- 10 分钟上限是「每表」不是「每作业」：最坏约 20 分钟。spec 写「单次作业总时长」，对不齐，但离「跨天悬挂」很远。
- SlowLogger 把 57014 当 `[SQL] ERROR` 打（实测一行，SQL 截到 2000 字符）；代码注释说它是正常停止信号——日志里会出现 ERROR 级别的「正常」，排障时容易误读。
- `Deleted` / `Batches` 在事务闭包里、提交之前累加（:136-137）：若 COMMIT 本身被 57014 打断（事故态 fsync≈1s 加预算下限 1s 时可能），已回滚的那批会被计入 `deleted`；`remaining` 仍准确。**未实测**。
- 57014 是 `query_canceled`，不只 statement_timeout：人工 `pg_cancel_backend` 也会被当成「超时」优雅停止。行为仍合理（停 + 报剩余量），只是归因文案不准。
- 「批间 2s 可观测」在生产侧只能从 `LastExecutionDuration` 与 batches 反推（2.5 记的 88×2s≈176s 就是这么算的），没有逐批日志。
- 归档按「运行当月」落文件：月初首轮里属于上月的迟到行会写进新月文件（去重不受影响，按月查阅时会错位）。
- 归档失败原因被 `2>/dev/null` 吞掉（:364），WARN 只有一句笼统文案，分不清是超时、目录锁还是写盘失败。
- 服务单元 `TimeoutStartSec=60s`：归档最多多花 3s 加 Python 读写；IO 停滞下整轮有被 systemd 掐掉的风险（未实测），不是 3.8 新引入。
- 测试里整只替换 `config.AppConfig`：本包安全，但只保存 / 改写 `Tracing.RetentionDays` 字段更稳。

### 移交

- **前端（归主线程 / UI 决策）**：`front/app/utils/schedulerMeta.ts:181-190` 与 `front/app/types/scheduler.ts:87-88` 只渲染 `last_ai_call_logs_deleted` / `last_otel_spans_deleted`。作业超时留下 30 万行时，面板仍显示「清理了 N 条追踪」，看不到 `timed_out` / `remaining` / `batches` / `retention_days`。ui-impact 为 `none`，spec 的「记录」已由 `JobResult.Data` 与 Summary 日志满足，要不要进面板由主线程定。

### 本轮最该先修的 3 条

1. **R-23 归档窗口零重叠**——改一个数字（`--since 36h/48h`）就能消掉的永久性漏证；它决定 recreate 之后这份「唯一证据」可不可信。
2. **R-24 vacuum 续行被丢**——归档目前保不住 I/O timings / WAL usage，而这正是这个 change 立项要查的东西；顺手在 smoke 加一条续行夹具。
3. **R-22 delta spec 的 ai_call_logs 表述**——归档后就是主 spec，照现在写法会把「固定 7 天」记成「跟随可配保留期」。

R-21（死字段加不实注释）改动很小，建议和 R-22 一起顺手清掉。

## 目标对账（2026-12-11，归档前）

对照 `intent.md` 的 G1/G2 与不做项 N1–N3：

- **G1：到了（部分靠后续数据继续验证）**——把事故窗查实的 IO 大户压下去了，且 checkpoint 有数可查：
  - `otel_spans` 从 816,753 行 / 695MB 清到 380,027 行 / 643MB（分批删 436,795 行，88 批，4m15s，剩 0）；保留期由硬编码 7 天改为默认 3 天、可配上限 30。
  - 归因三件套已生效并实测：`track_io_timing=on`、`log_autovacuum_min_duration=10000`、`pg_stat_statements` 可查（556 条）。
  - PG 日志归档上线后拿到直接证据：**单次 autovacuum 读等待 20~63 秒**（`topic_tag_embeddings` 62.6s / `semantic_labels` 44.1s / `articles` 36.8s 读 + 17.8s 写）。
  - **仍然不知道** 12-10 那晚的写者是谁——这点没有变，变的是「下次会记下来」。
- **G2：到了（跨重启那一条待下次重启确认）**——出事前有预警、出事后有证据：
  - 巡检 7 项（IO 延迟/磁盘/WAL/表体积/取证归档/容器泄漏/journald）已接每日 04:30 定时器，默认只报；`--apply` 只删 testcontainers 残留（真跑验过：9→1，生产库零影响）。
  - 日志取证：容器重建不再丢 PG 日志（首轮 580 行 → 现在 1,153 行含续行），`~/.syntopica/logs/` 有快照能力。
  - journald 已从 `volatile` 修成 `persistent`（合并末值实测、`/var/log/journal` 落盘 283MB）。
  - **待下次重启验证**：任务 4.3 / 9.5 的第二条——重启后能否查到上一轮 boot（巡检已存基线，下一轮自动判定）。这是本次归档唯一的未验项。
- **N1（不迁到别的存储）**：遵守。**N2（不动业务表保留策略/偏好画像算法）**：遵守——只动了 `otel_spans`/`ai_call_logs` 的删除方式，`ai_embedding_cache` 14 天与偏好画像未改。**N3（不改前端）**：遵守，零前端文件改动。

### 归档时已知的遗留（不是缺陷，是取舍）

1. `WITH ... DELETE FROM otel_spans` 仍会建 span（漏跳），为的是不误跳真实业务 span（R-2 有意取舍）。
2. `topic_tag_embeddings` TOAST 有 41% 页内空闲、活数据 382MB/661MB；缩文件需 `VACUUM FULL`/`pg_repack`（独占锁），不在本 change。
3. 4.3/9.5 跨重启验证待下次重启。
