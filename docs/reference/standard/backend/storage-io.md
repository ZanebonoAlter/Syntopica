# 树莓派存储与 IO 红线（Storage & IO Guardrails）

> **权威源**：本文件是「这台树莓派跑 Syntopica 时，存储与 IO 方面什么算正常、什么算越线、越线了按什么顺序查」的唯一权威。数据集事实见 [deployment.md](../../deployment.md) 的 PostgreSQL 调优节；测试期红线见 [testing.md](./testing.md)。
> **适用前提**：单机部署，唯一持久盘是 SD 卡（`/dev/mmcblk0`），数据库与日志全在这张卡上。换到 NVMe/USB SSD 后本文的红线量仍需重测（数值会变，判据不变）。

## 一句话

**盯「每次 IO 有多慢」，别盯「一共写了多少」。** 2026-12-10 那次整机僵死，磁盘繁忙度只有 28.9%、总带宽远低于上限，但每次 IO 从 12ms 恶化到 130~143ms，全机 8~10 个进程堵在 D 状态。

## 红线量：每次 IO 服务时间

| 量 | 怎么算 | 正常态 | 事故态 | 阈值 |
| --- | --- | --- | --- | --- |
| **每次 IO 服务时间** | `/proc/diskstats` 的（读服务时间 + 写服务时间）÷ IO 次数 | 4.4~12 ms | **36~143 ms** | 告警 40ms / 阻断 100ms |
| IOPS | IO 次数 ÷ 采样窗口 | 个位数 | 个位数 | 与上一项**并列**看 |
| 磁盘繁忙度 | `io_ticks` ÷ 窗口 | 12~25% | 峰值 97.9% | 仅作参考 |

**为什么不能用写吞吐（MB/s）当红线**：事故时磁盘繁忙度 28.9%、总带宽远低于 8MB/s 上限——用吞吐会把一次真实的僵死判成「正常」。

**为什么不能只看繁忙度**：繁忙度高只说明「一直在忙」，说明不了「每个请求等了多久」。事故窗 IOPS 只有 6~8（util 91% ÷ svctm 143ms）＝**请求没变多，是每个都变慢了**。

**采样**：直接用巡检脚本（它是唯一经过测试的实现，手敲 `/proc/diskstats` 极易读错列）：

```bash
bash scripts/harness/sd-card-io-guard.sh          # 默认 dry-run，只读
bash scripts/harness/sd-card-io-guard.sh --json   # 机器可读
```

字段口径（供改脚本时参考，不要拿去手算）：`/proc/diskstats` 的**第 4 列读次数、第 7 列读服务时间(ms)、第 8 列写次数、第 11 列写服务时间(ms)**，均需**两次采样取差值**，分母为实际经过时间与完成次数；**完成数为 0 时不能算出「延迟 0ms」**（那是「无样本」，不是健康）。

## 两个容易读错的指标

### `checkpoint complete: ... write=NNNs` 是节流节奏，不是卡顿证据

PostgreSQL 按 `checkpoint_timeout × checkpoint_completion_target` **匀速摊平**写盘。5 分钟超时 × 0.9 = 270 秒，所以 `write≈270s` 在历史日志里出现了上千次，**其中很多同时 `sync=0.01s`（写得很好）**。

判断卡顿看 **`sync=`** 与 **wall time 是否超窗**：

- `sync=` 是 fsync 耗时。事故那条是 `sync=9.46s`（历史 98.6 分位）。
- 铁证形态：**写的数据很少但 sync 很长**。历史上有 49 次 `write<30s` 却 `sync>2s`，最极端的一次（**2026-12-01 21:48，属历史样本，不是本次事故**）只写了 89 个缓冲区（712KB）／11 个文件，`sync` 花了 **10.66 秒** → 每次 fsync ≈ 970ms。**本次事故自己的 `sync=` 是 9.46s**（历史 98.6 分位）。

**推论**：在「文件数少也能很慢」这个事实上，**缩小 checkpoint 体积换不来等比例收益**；但注意它证的是**延迟高**，不能反推「慢一定慢在 fsync 次数上」。所以结论只能是「无充分理由现在就调小」，而不是「调小肯定有害」。

### swap 在 zram 里，`si/so` 不是 SD 卡压力

本机 swap 是 `zram0`（内存内压缩），换入换出**不产生 SD 卡 IO**。看到 `si` 高就去查内存，别记到卡的账上。同理，内存富余时的高 iowait 也不该算成「内存不够」。

## 越线时的排查顺序

按这个顺序，每一步都能排除一类原因：

1. **WAL 产出速率**（`pg_stat_wal.wal_bytes` 两次采样差值 ÷ 秒）。常态约 10KB/s 量级；事故时是 1.46→2.72MB/s（218 倍）。**洪峰是首要嫌疑。**
2. **谁在写**：
   - `pg_stat_statements` 按 `wal_bytes` 或 `shared_blks_dirtied` 排序（本仓库已启用该扩展）；
   - autovacuum 日志（阈值已收紧到 10 秒，`docker logs syntopica-postgres | grep 'automatic vacuum'`）；
   - checkpoint 的 `wrote N buffers` 是否异常大（事故各约 7 万 buffers ≈ 550MB）。
3. **checkpoint 的 `sync=` 与 wall 超窗**（判断是「写得慢」还是「fsync 慢」）。
4. **D 状态进程清单**（`ps -eo stat=,pid=,comm= | grep '^D'`）——有多少、是谁。
5. **现场快照**：`bash scripts/harness/sd-card-io-guard.sh --snapshot`（含 io/load/内存/swap/diskstats 增量/D 状态进程/pg_stat_wal 增量/pg_stat_activity 按等待类型计数/autovacuum 进度）。

> **快照能拿到什么、拿不到什么**（别把它当万能）：拿得到——IO 速率与延迟、D 状态进程、WAL **增量速率**、会话按 `state + wait_event_type` 的计数、autovacuum 当前进度；拿不到——PG 连接不上时上述 PG 项全缺（快照会标为不完整）、checkpoint 的**当前**进度（只有累计统计）、checkpoint 日志里的 `sync=`（那要去 `docker logs` 翻，或靠日志归档）。

## 明确不要做的三件事

| 不要做 | 理由 |
| --- | --- |
| **调小 `max_wal_size`** | 可查窗口内触发为 **97 次 `time` + 1 次 `requested`**（无 `wal` 触发）、WAL 约 8.8KB/s（装满 1GB 要 33 小时），所以常态下作用有限；而且洪峰期热点页会在更短间隔下被反复整页写，`full_page_writes=on` 时 WAL **可能反而上升**（机制风险，未复现）。真要动，前提是先把写者查出来 |
| **`synchronous_commit=off`** | 用持久性换延迟。这台机器已经硬重启过一次，关闭后最近的提交会丢（正文、偏好向量都在其中）。卡慢是硬件问题，不能拿数据安全抵 |
| **拿 `autovacuum_count=0` 当「autovacuum 没跑」的证据** | `pg_stat_*` 在每次重启时清零。判断 autovacuum 是否工作，看**日志**（`automatic vacuum of table`），不看累计计数 |

## 可观测能力（已在本机启用）

| 能力 | 设置 | 怎么用 |
| --- | --- | --- |
| IO 计时 | `track_io_timing=on` | 查询/索引的 IO 耗时可见 |
| autovacuum 留痕 | `log_autovacuum_min_duration=10s` | 跑超 10 秒的 autovacuum 会记日志（含目标表与耗时） |
| 语句级统计 | `pg_stat_statements`（已在 `shared_preload_libraries`） | `SELECT * FROM pg_stat_statements ORDER BY shared_blks_dirtied DESC LIMIT 10;` |
| 每日巡检 | `scripts/harness/sd-card-io-guard.sh` + user timer | 四类检查 + 越线留现场快照。**定时器默认停机待启用**：先在安静窗口实跑验证，再 `systemctl --user enable --now syntopica-sd-card-io-guard.timer`。 |

**这些参数写在 `docker-compose.pg.yml` 的 `command:` 段**（启动期参数），改动后必须 recreate 容器；`ALTER SYSTEM` + reload 不生效。

## 一条已知限制（别再当主因查）

`preference_profile_update` 每小时会取数百行 2560 维向量（事故时 487 行 / 约 5MB），在卡变慢时会跑成分钟级（实测 484 秒）。**它是受害者，不是元凶**：5MB 数据 / 484s ≈ 10KB/s，对应约 3000 次随机 TOAST 读 × 160ms，与宏观 IO 画像一致；同期对照窗同一查询最慢只有 22.4 秒。

想进一步降它的成本需要动表结构（半精度列）或引入缓存状态（按 `tag_id + text_hash` 缓存已解析向量），两者都会触碰「不改算法口径」的红线，故未纳入当前治理范围。
