# I0 性能基线采集工具链

change `establish-performance-baseline` 的本地工具，只靠 Node 26 自带模块，不装依赖、不联网、不启动业务实例。
契约来自 `openspec/changes/establish-performance-baseline/design.md`（测量协议、核心逻辑）与 `specs/performance-baseline/spec.md`。

| 文件 | 干什么 |
| --- | --- |
| `measure-verify.mjs` | 跑一回合验证命令，记录等待、叶子结果、同窗树莓派资源，并硬性回收本窗口新增的容器 |
| `report.mjs` | 读证据目录，按 B-01～B-05 输出「有证据 / 缺测 / 不可比」与缺口清单 |
| `report.test.mjs` | 离线报告最小回归集（`node --test`），用例对应 spec 的 Scenario |
| `lib/records.mjs` | 四类记录的字段表与校验；Go / Vitest 叶子结果归并 |
| `lib/host-sample.mjs` | 树莓派整机与进程树采样器，500 ms 节拍（每个采样点自带 `busyPct` / `iowaitPct`） |
| `lib/noise.mjs` | 宿主噪声判定：上限取 plan.json 的 `noise` 段，逐采样点比 `busyPct` / `iowaitPct` |

证据根默认 `docs/srs/architecture-evolution/i0-evidence/`（已被 .gitignore 忽略，只留本地）。目录结构：

```text
<证据根>/<runId>/
  plan.json          冻结条件与预登记批次
  web/*.jsonl        浏览器侧每次操作一行
  window/*.jsonl     树莓派侧每批一个采样窗口
  round/<label>.jsonl   每回合一行（共享安全的字段见 report）
  raw/<label>.stdout|stderr|vitest.json|samples.json   原始输出，仅本地
```

## 用法

```bash
# 后端单包（加 GOMAXPROCS=2 与 -p 2，和 .pi/project.json 的门禁口径一致）
node scripts/research/performance-baseline/measure-verify.mjs \
  --sample be-single --trigger controlled --label be-jsonutil-1 --round <runId> --cwd backend-go \
  --changed internal/platform/jsonutil/sanitize.go --visible internal/platform/jsonutil \
  -- GOMAXPROCS=2 go test -short -json -p 2 ./internal/platform/jsonutil

# 前端单文件（参数里不要插入 --；--maxWorkers=2 写在文件名之后）
node scripts/research/performance-baseline/measure-verify.mjs \
  --sample fe-single --trigger controlled --label fe-lane-1 --round <runId> --cwd front \
  -- pnpm test:unit app/utils/laneSubjectTerms.test.ts --maxWorkers=2

# 离线报告
node scripts/research/performance-baseline/report.mjs docs/srs/architecture-evolution/i0-evidence/<runId>

# 回归集
node --test scripts/research/performance-baseline/report.test.mjs
```

`measure-verify.mjs` 参数：

| 参数 | 说明 |
| --- | --- |
| `--sample` | `fe-single` 单点前端 / `fe-batch` 前端小批（固定开销对照）/ `fe-full` 前端全量 / `be-single` 单点后端 / `cross` 跨模块 / `reverify` 同输入复验 |
| `--trigger` | `controlled` 专门安排 / `manual` 手动验证 / `gate` 门禁 / `patrol` 巡检 |
| `--label` `--round` | 回合标识与 runId，都不能含路径分隔符；同一 label 不覆盖旧记录 |
| `--cwd` | 命令工作目录（相对仓库根） |
| `--changed` `--visible` | 可重复。本轮真实改动路径 / 选测器可见范围，报告里分列 |
| `--note` | 可重复，合并成一句，只留本地 |
| `--evidence` | 证据根，默认 `docs/srs/architecture-evolution/i0-evidence` |
| `--timeout-min` | 超时预算，默认 10；超时记 `outcome: timeout`，不算通过 |
| `--settle-ms` | 命令结束后回收容器前的沉降间隔，默认 1500 |
| `--` 之后 | 要执行的命令。前缀 `KEY=VALUE` 当环境变量；`go test` 缺 `-json` 自动补；`pnpm test:unit` 自动补 `--reporter=json --outputFile=<临时文件>` |

退出码：`0` 完成且有实跑 / `1` 失败 / `3` 容器集合与启动前不一致或 docker 不可用 / `4` 未执行任何用例（含只有包缓存）/ `124` 超时 / `130` 被中断。

## 记录契约（`schemaVersion: 1`）

缺字段在报告里进 `missing[]`，不补零、不补成功样本。

**plan.json**（B-01 冻结条件）

| 字段 | 含义 |
| --- | --- |
| `environment` | 环境与样本指纹 |
| `isolationEvidence` | 隔离依据（独立实例、测试库、数据目录、浏览器配置） |
| `frozen` `limits` | 固定的版本、顺序、缓存、种子；误差、异常、资源与队列边界 |
| `noise` | 宿主噪声上限 `{ hostBusyPctMax, hostIowaitPctMax }`，单位百分比；缺省 `15` / `10` 是**预演后冻结前的临时缺省，Windows 预演时复核** |
| `batches[]` | 预登记批次，`{ id, ops[] }`，网页记录按 `批次/操作号` 对账 |
| `rounds[]` | 预登记的验证回合 |
| `diagnostics` `correctness` `recommendations` | 诊断依据、正确性对照、建议 |

**web**（浏览器侧一行一次操作）

| 字段 | 含义 |
| --- | --- |
| `source` | `win-lan` 才可签收；`loopback` / `desktop` / `simulated` 只作诊断 |
| `batch` `op` | 批次与预登记操作号 |
| `action` `load` | `switch` 切源 / `open` 开文 × `idle` 空闲 / `load` 固定负载，组成四格 |
| `clock` `endClock` | 同一浏览器时间源标识，必须 `browser:` 开头且两者相同 |
| `start` `end` | 输入时间戳到首个正确呈现帧，保留网络等待 |
| `outcome` | 互斥结局：`correct` / `wrong` / `timeout` / `failure` / `cancelled` |
| `identity` `painted` `interactive` | `correct` 时必须全为 true：身份正确、已绘制、可操作 |
| `foreground` `calibrated` `errorMs` | 前台可见、计时已校准、校准误差 |
| `cold`（可选） | 冷启动，报告里另列 |

**window**（树莓派侧一批一个窗口）

| 字段 | 含义 |
| --- | --- |
| `batch` `clock` `start` `end` | 关联批次；`clock` 是 `pi:<boot_id>`，树莓派单调墙钟 |
| `covered` | 采样窗口是否覆盖该批 |
| `clean` | 空闲组没有日常批处理、**且没有宿主噪声超限**、且能确认；`false` 是判定结果，不是缺字段 |
| `completed` | 负载组实际完成量，`> 0` 才算推进 |
| `oldestMs` | 最老待办年龄 |
| `host` | `busyPct` `iowaitPct` `readSectors` `writeSectors` `ioTicksMs` `minAvailableBytes`（整窗区间差） |
| `interference.hostNoise` | 超限时记 `{ sampleTs, busyPct, iowaitPct, limits }`；`sampleTs` 是命中的那个采样点，`null` 表示按整窗区间差判定；未超限记 `null` |
| `interference.noiseLimits` `noiseLimitsSource` | 本批实际使用的上限与来源（`plan.json` / `缺省值`），报告复算时优先用它 |
| `interference.contaminated` | 同窗日常实例在跑批 |

**round**（一回合验证）

| 字段 | 含义 |
| --- | --- |
| `sample` `trigger` `label` | 样本类别、入口、回合标识 |
| `cwd` `head` `dirty` `goVersion` `gomaxprocs` | 工作目录（相对仓库根）、版本、整仓是否有未提交改动、工具链 |
| `command` `argv` `env` `runner` | 命令原文、实际执行参数、覆盖的环境变量、`go` / `vitest` / `null` |
| `clock` `tTrigger` `tFirstFeedback` `tFirstFail` `tEnd` `waitMs` | 树莓派时钟标识、触发、首个 pass/fail 叶子完成、首个失败叶子、结束、实际经过时间 |
| `outcome` | `completed` / `cached-only` / `no-tests` / `failed` / `timeout` / `interrupted` |
| `leaves` `unique` `cached` `skipped` | 实跑叶子（父测试不重复计）、去重数、包级缓存、跳过；非测试命令为 `null` |
| `host` | 整机同窗：`busyPct` `iowaitPct` `mmcblk0` 读写扇区与 `ioTicksMs`、`MemAvailable` 最小值 |
| `tree` | 进程树：`cpuSec` `peakRssBytes` `readBytes` `writeBytes` |
| `containers` | `created[]` `reaped[]` `scopes[]` `consistent` `error` `settleMs`，见下节 |
| `changed` `visible` | 本轮改动与选测器可见范围 |
| `reasons[]` | 取不到的字段的原因，字段本身记 `null` |

## 口径

- **候选 ≠ 实跑**。选测器看到的范围、包数、测试文件数都不是实跑数。只有运行器实际报出的 pass/fail 叶子算实跑；包级 `(cached)` 记缓存包，不折算成用例数；`no-tests`、`cached-only`、短路、超时都不报通过。
- **重复候选 = 实跑 − 唯一**。分组键是样本类别 + 入口 + 工作目录 + HEAD + 脱敏参数 + 环境变量；改了代码、换了入口（手动 / 门禁 / 巡检）都是另一组。分母为零记「不适用」。
- **等待按实际经过时间算**。并行回合各自计时，合计用区间并集，不叠加；`tFirstFeedback` 是首个 pass/fail 叶子完成时刻，`skip` 与缓存重放不算。
- **采样就是证据边界**。500 ms 节拍会漏掉节拍间出生并退出的短命进程（编译、连接器、短命令尤其明显）；进程树 RSS 是同一时刻各进程之和，共享页重复计；`iowait`、`busy`、SD 卡读写是整机区间差，不能冒充单条命令自身，短于一秒的窗口还会受 10 ms tick 粒度影响；本机 cgroup v2 没有 memory 控制器、`/proc/pressure` 不可读，容器内存峰值与 PSI 一律 `null` 并写原因。
- **跨机时钟不相减**。浏览器记录只用 `browser:` 时钟，树莓派记录只用 `pi:` 时钟；混用直接判记录无效，批间时钟不同不合并。
- **分位数用最近秩**。排序后第 `ceil(n × p)` 项，`n = 0` 记不可用；合并是对合并样本重新取秩，不平均各批 P95。
- **噪声是机器判定，不靠人眼看资源字段**。上限读 `<runId>/plan.json` 的 `noise.hostBusyPctMax` / `noise.hostIowaitPctMax`（缺省 15 / 10）；**任一采样点**（间隔 ≥100 ms）或整窗区间差超限即记 `interference.hostNoise`。空闲窗口命中 → `clean=false`（记录仍然合法），该批按 B-02 拒签、整批补测；负载窗口只记录噪声，**不改**负载推进判定——负载本身就会抬高 busy / iowait。
- **窗口批次逐个判，不看有没有配对的浏览器记录**。`report.mjs` 对每个 `window/*.jsonl` 批次判 `clean=false`（含 `hostNoise`）、来源不是 `win-lan`、负载未推进、`covered=false`，可签收的也列出来（无浏览器记录记「演练/可签收」）。当场没判噪声的老记录（只有整窗 `host`）按同一上限重算，不会因为 `clean` 当年写了 `true` 就放过。

## 容器硬性回收

本机 Ryuk 实际没在回收 testcontainers 容器，泄漏会撑爆树莓派，所以 `measure-verify.mjs` 自己兜底：

1. 命令启动前快照 `docker ps -aq`，得到集合 A。
2. 命令结束后——正常、失败、超时、SIGINT / SIGTERM 都一样——等一个沉降间隔后取集合 B；对 B−A 里每个容器 `docker rm -f -v`；再按标签 `org.testcontainers=true` 兜底查一遍不在 A 里的，一并回收。新增的记 `containers.created[]`，回收的记 `containers.reaped[]`。
3. 回收后再核对集合是否等于 A。不相等就再等一轮重试：正常退出最多 3 轮，被信号终止最多 10 轮（客户端被杀时 dockerd 可能还有在途创建，实测会晚几秒才出现）。最终仍不相等 → stdout 打醒目告警并以 `3` 退出，该回合不能用于容器成本签收。
4. A 里已有的容器一律不动。

**取不到 docker 时**：启动前快照失败就不回收任何东西（宁可记错也不乱删），`containers.created` 记 `null`、`consistent` 记 `null`、`error` 写原因，命令照常测量，退出码 `3` 并打告警。中途 `docker` 调用失败同样记 `error`、退出 `3`。

仍需人工兜底的情况：`measure-verify.mjs` 自己被 `SIGKILL`、机器重启、在途创建超过重试上限。长时间批量测量后顺手查一次：

```bash
docker ps -a --filter label=org.testcontainers=true --format '{{.ID}} {{.Names}} {{.Status}}'
```

## 已知限制

- 采样器只能看到自己能读的进程；容器内进程的 `/proc/<pid>/io` 读不到，进程读写量会记 `null` 并写原因。
- 采样器按进程组归属，命令自己 `setsid` 或交给守护进程的子孙不在进程树里，只能从整机与 Docker scope 侧面看。
- `report.mjs` 只做离线校验与汇总，不判断性能好不好，也不给优化排位；两条基线任一不齐，顶部就是「未就绪」。
- 噪声判定按「任一 500 ms 采样点超限」算，**单个尖峰就判整批**：树莓派 SD 卡一阵刷盘就可能把 `iowait` 顶到 90% 以上（本轮改完实测到过一次），空闲窗口会被判不可签收。这是刻意保守——宁可整批补测，不拿污染窗口签收；觉得过严就把 `plan.json` 的 `noise` 上限调高并在 plan 里写清依据。
