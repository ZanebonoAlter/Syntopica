# Review · fix-testcontainers-ryuk-handshake

日期：2026-12-15 · 审查人：主线程 · 范围：`testutil.go` diff、`testing.md` Ryuk 节、verify.md 三次验证证据

## 结论：通过（无 High / Medium；1 条 Low 留档）

## 检查项

| 项 | 结论 |
| --- | --- |
| 设置时机 | `ensureReaperHostOverride` 在 `startContainerAndConnect` 开头、`tcpostgres.Run` 之前调用；testcontainers-go 在首次创建 Docker 客户端时才读取并缓存该变量，本包此前无任何 testcontainers 调用 → 时机正确 |
| 用户变量优先 | 仅在 `os.Getenv(...) == ""` 时设置，符合 spec「用户环境变量优先」 |
| 契约 | `OpenTestDB`/`SetupTestDB` 入口、`startOnce` 单例、单次迁移、`-short` 跳过、`ReimportTestDB` 均未改；无默认 DSN、不读环境变量重定向的安全契约保留，头注释写明唯一设置的变量不提供 DSN |
| 验证 | 正常退出 15.4 s 归零、ready 后 `kill -9` 30.6 s 归零、`-short` 零容器，`syntopica-postgres` 全程保留；与 spec 三条 Scenario 一一对应 |
| 文档 | 根因、验证命令、排查命令与代码一致；保留原「镜像缺失会泄露」 |

## Low · 残留的偶发未回收（留档，不阻塞）

01:21:52 的一次普通运行里 Ryuk 日志只有启动三行、无 `client connected`，Ryuk 约 60 s 后自行退出，PG 容器残留（同期 1 分钟负载 3.55，另有会话在跑测试）。固定 IPv4 消除了主因（握手被重置），但「握手结果被 testcontainers-go 吞掉、不可观测」仍在，极端情况下还可能漏。
处置：作为后续候选——① harness 层加「无 go test 存活时清理带 `org.testcontainers=true` 标签且超过 N 分钟的容器」的定时守卫（与 browser-leak-guard 同模式）；② 评估升级 testcontainers-go 是否让握手失败显式化。本 change 不扩范围。
