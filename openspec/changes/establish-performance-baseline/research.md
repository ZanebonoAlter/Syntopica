# I0 前置调查：哪些现成证据能用

**2026-12-14，工作树基点 `b1b7fbdd`，仅观察。** 本页不充当正式基线。没有在用户阅读库上点文章、运行工作负载或重新执行大批测试。以下代码入口和账本摘要足以约束测量方案，不足以判断快慢原因。

## 1. 已有证据与采纳决定

| 观察 | 证据 | 决定 |
| --- | --- | --- |
| 切源先改变选择，随后列表才可交互 | `front/app/features/shell/components/AppSidebarView.vue` 的 `.feed-item.active`；同目录 `ArticleListPanelView.vue` 的 `scopeLabel`、`.list-skeletons` 与虚拟滚动；`front/app/features/articles/components/ArticleCardView.vue` 的 `.article-row` | 选中态不算完成。用固定、非空、标题可区分的构造源检查范围和目标首屏行，不能用已挂载行数推导总数 |
| 列表导语不代表正文 | `front/app/features/shell/components/FeedLayoutShell.vue:hydrateSelectedArticle` 的请求序号和 loading/error 分支；`front/app/features/articles/components/ArticleContentPreviewPanel.vue` 的 `.article-body` 内按 `displayContent` 选择 `.markdown-article` 或 `.empty-content` | 构造正文中加入只在正文首段出现的校验标识，不放入标题、描述或导语。用真实选择与首屏证据复核，不能取请求结束或 DOM 首次有字的时间 |
| 点击不是无副作用请求 | `front/app/stores/articles.ts:markAsRead` 乐观写入，行为另由 `useReadingTracker` 批量记录（`docs/reference/flow/reading.md`） | 需要隔离浏览器、端口、服务数据目录和测试库，预演也不可直连日常实例。现有 `front/playwright.config.ts` 的本地开发入口不等于用户 LAN 静态部署 |
| 测试范围可能被同域或其他改动放大 | `.pi/project.json` 的 `domain-test` 使用 `scripts/harness/change-scope.sh --json` 返回的 `domain` 目标；脚本的 `collect_changed_files` 读取基准差异、暂存与未跟踪路径 | 同时保留本次改动范围与选择器实际看到的范围。当前工作树仅输出建议命令就选到另有改动的 `admin` 域；不能算作本次建档执行过测试 |
| 选择、启动、记录结果是三种不同状态 | `.pi/extensions/quality-gate.ts:runConfiguredGate` 可能因预算、短路、失败跳过；`.pi/extensions/lib/gate-sample.ts:stepGateOk` 对成功采样；`scripts/harness/test-patrol.sh` 的 `patrol.check` 以分片为单位 | 既有日志适合找候选，不还原每次验证。前端自动命令为 lint，Vitest 的手动或巡检入口要独立核对 |

域级选测的典型片段（`scripts/harness/change-scope.sh`）：

```bash
add_target "go test -short ./internal/$d/..." "domain"
```

`topicgraph` 下 140 个已跟踪测试文件，按 `func Test…(*testing.T)` 清点 1,080 个顶层声明，不含 `TestMain`。这是静态范围，不含运行时子用例信息，不能作为每次实跑数量。复核命令只读文件，不启动 Go 测试：

```bash
git ls-files 'backend-go/internal/topicgraph/*_test.go' | wc -l
git ls-files -z 'backend-go/internal/topicgraph/*_test.go' | xargs -0 grep -hE '^func[[:space:]]+Test[^(]*\([^)]*\*testing\.T\)' | grep -v '^func TestMain\b' | wc -l
```

## 2. 最近七个完整自然日的门禁记录

只读检查本机开发账本的 2026-12-07 至 12-13（UTC+8）窗口，不包含业务数据。按 `turn_end` 的 `cmd` 分组；加权量按账本约定 `coalesce(n,1)` 求和。保留期会滚动，复查旧窗口时须先确认记录仍在。

| 命令 | 入账行 | 命令权重合计 | 入账失败行 | 记录中最大单条 ms |
| --- | ---: | ---: | ---: | ---: |
| admin 域短测 | 46 | 90 | 22 | 20,715 |
| reader 域短测 | 34 | 58 | 22 | 22,607 |
| tagmanagement 域短测 | 14 | 54 | 0 | 28,667 |
| topicgraph 域短测 | 15 | 39 | 5 | 24,611 |
| **以上 Go 测试合计** | **109** | **241** | **49** | **28,667** |
| 单独统计：lint、vet、build | 227 | 559 | 78 | 120,139 |

交叉复算：Go 短测有 76 行权重为 1、33 行权重为 5，`76 + 33 × 5 = 241`。同窗 `patrol.check` 另见一次 `fe-tags` 巡检，记录为未通过、303,684 ms。单次巡检不能推断日常前端测试时长。未解析诊断内容，失败行不是已证实的业务回归数。

提取方式（仅 `sqlite3 -readonly .pi/harness/events.db`，不导出原始日志、用户标识和诊断文本）：

```sql
WITH g AS (
  SELECT payload->>'cmd' AS cmd, coalesce(payload->>'n',1) AS weight,
         payload->>'ok' AS ok, payload->>'ms' AS ms
  FROM events
  WHERE kind='gate.check' AND payload->>'phase'='turn_end'
    AND ts >= '2026-12-06T16:00:00.000Z' AND ts < '2026-12-13T16:00:00.000Z'
)
SELECT cmd, count(*), sum(weight), sum(ok=0), max(ms) FROM g GROUP BY cmd;

SELECT payload->>'shard', payload->>'ok', payload->>'ms' FROM events
WHERE kind='patrol.check'
  AND ts >= '2026-12-06T16:00:00.000Z' AND ts < '2026-12-13T16:00:00.000Z';
```

**不能把 241 写成 241 个用例、241 次开发或 241 次确定的进程启动。** 日志只代表已记录的锚点、采样和失败，存在未满采样周期的尾部、跳过和未记账情况。`ms` 是所记录的那次命令，不乘权重，不拿它推算总等待或 P95。先补到回合级执行和资源证据，再比较选测、重复触发、测试环境与非测试检查的成本。

## 3. 现场条件与缺口

- 2026-12-14 树莓派只读预检：`getconf _NPROCESSORS_ONLN` 为 4，`/proc/meminfo` 的 `MemTotal` 为 8,255,888 kB；`findmnt -no SOURCE,FSTYPE -T .` 显示工作区在 `/dev/mmcblk0p2`（ext4）。`/proc/stat`、`/proc/self/io` 与 `/sys/block/mmcblk0/stat` 可读。这是采集条件，不是资源消耗。
- 此机 `/sys/fs/cgroup/cgroup.controllers` 仅列 `cpuset cpu io pids`，没有 memory 控制器；`/proc/pressure/io` 也不可读。T-03 不能假定有 `memory.peak` 或压力数据。可按同一采样点汇总进程树 RSS，报告采样间隔、共享页可能重复与短命进程漏计，不能把各进程不同时间的峰值相加。I/O 等待使用整机 `/proc/stat` 区间差，单独标明范围。不能测的字段填缺失，不填零。
- 2026-12-14 用 `ss -ltnH 'sport = :5100'` 只读确认 5100 已有监听者。`scripts/dev/start-dev.sh` 的 `BACK_PORT=5100` 与 `start_back` 跳过已启动实例的逻辑意味着：只设置 Go 的 `SERVER_PORT` 仍可能误用日常服务，禁止在这个入口试 `--restart`。另见 `backend-go/internal/platform/config/config.go`：`SERVER_LISTEN_ADDR` 优先于 `SERVER_PORT`。
- `deploy/compose/docker-compose.yml` 固定 `container_name`，数据库绑定相对目录 `./data`。只改 Compose 项目名不能隔离。隔离部署必须另核发布端口、挂载的真实路径、数据库目标、静态包 API 去向与任务出站，不能套用默认配置直接启动。
- 目标 Windows 11 浏览器、局域网链路、隔离端点与样本起点均未实测。仓内工作树还含其他改动，正式记录需固定实际构建标识，不能只写 HEAD。
- 以上观察只用于设计预检、采样和反例；B-01～B-05 均需另有正式证据。
