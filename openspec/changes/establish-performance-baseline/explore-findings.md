
## B-05 选测候选范围与实跑量必须拆开
<!-- goal: G2 -->

项目的 .pi/project.json 把 domain-test 指向 scripts/harness/change-scope.sh --json，仅接收 tier=domain。业务路径会展开到 go test -short ./internal/<domain>/...，前端自动侧只有 lint；巡检通过独立的 test-patrol.sh 分片，不能把它算成自动门禁里的用例。b1b7fbdd 的 topicgraph 域有 140 个已跟踪测试文件，按 func Test…(*testing.T) 清点 1080 个声明（不含 TestMain），不是每轮执行数。后续必须分开看配置、实际命令、跳过、包缓存、叶子结果和重试。

**引用**：.pi/project.json:domain-test、scripts/harness/change-scope.sh:add_target、scripts/harness/test-patrol.sh

<!-- pinned 2026-12-14T11:34:40Z -->

## gate.check 可说明命令采样，不可还原每轮用例与资源
<!-- goal: G2 -->

历史只读核对：本地时区 2026-12-07～13，gate.check 的四类域级 go test -short 命令实际入账共 109 行，按 coalesce(payload.n,1) 合计代表 241 次命令（含失败）。同窗有 1 条 fe-tags 的巡检记录，ok=false、303684 ms，不是日常前端验证。不能将采样行 ms 乘 n 推算总等待、命令次数当用例数。当前工作区执行只输出建议的 change-scope.sh --json 即能选出 admin（其他既有改动）；应保留本轮变更与选择器可见路径两份证据，避免把它们都归给 I0。

**引用**：scripts/harness/change-scope.sh:collect_changed_files、.pi/extensions/quality-gate.ts:runConfiguredGate

<!-- pinned 2026-12-14T11:35:38Z -->

## 浏览器两个动作的可见完成依据与会写数据的边界
<!-- goal: G1 -->

阅读层选源依赖当前展开分类，校验选择范围、预期列表行身份、首屏可命中且无骨架；ArticleListPanelView 用虚拟列表，DOM 行数不等于总条数。FeedLayoutShell.hydrateSelectedArticle 有 detailRequest 防过期，ArticleContentPreviewPanel 的 .lede 可用 excerpt，占位、标题或详情响应成功不算正文。正文应在 .reading-pane-article 内对应 .article-body .markdown-article，排除 .empty-content，以构造样本唯一正文标识、无遮挡和实际绘制证据核对。真实点击会已读并上报行为，必须隔离；前台选择与后台资源的各自主机单调时钟不能跨机直接相减。

**引用**：front/app/features/shell/components/FeedLayoutShell.vue:hydrateSelectedArticle、front/app/features/shell/components/ArticleListPanelView.vue、front/app/features/articles/components/ArticleContentPreviewPanel.vue

<!-- pinned 2026-12-14T11:39:38Z -->

## 隔离预检不能只设置 SERVER_PORT 并复用日常脚本
<!-- goal: G1 -->

scripts/dev/start-dev.sh:35 写死 BACK_PORT=5100，start_back 在发现该端口有进程时直接跳过，--restart 也会处理该端口。观察时 ss 见 5100 已监听。Go 配置 SERVER_LISTEN_ADDR 的优先级又高于 SERVER_PORT；deploy/compose/docker-compose.yml 写死容器名和 ./data 绑定。不能用环境变量覆端口或只换 Compose project 名作为隔离证明。正式测量须另行核实应用标识、挂载、库名/实例、出站、静态 API 路由和测试端口；无法证明则停止，禁止操作日常实例。

**引用**：scripts/dev/start-dev.sh:start_back、backend-go/internal/platform/config/config.go、deploy/compose/docker-compose.yml

<!-- pinned 2026-12-14T11:45:27Z -->

## 树莓派 T-03 不能假定 cgroup memory 和 PSI 可用
<!-- goal: G2 -->

2026-12-14 只读检查：/sys/fs/cgroup/cgroup.controllers 仅列 cpuset cpu io pids，没有 memory 控制器，/proc/pressure/io 和 /proc/pressure/memory 均不可读；/proc/stat、/proc/meminfo、/proc/self/io、/sys/block/mmcblk0/stat 可读。进程树内存要按同一时刻采样并报告范围、共享页与短命进程误差；整机 I/O 等待用 /proc/stat 区间差，不能冒充单个命令自身等待。此调查是观测条件，不是资源耗用基线。

**引用**：openspec/changes/establish-performance-baseline/research.md

<!-- pinned 2026-12-14T11:53:59Z -->

## testcontainers 泄漏是静默的，采样必须自己回收容器
<!-- goal: G2 -->

后端测试库 = testcontainers-go 临时 pgvector 容器（镜像 pgvector/pgvector:pg18-trixie，库名 syntopica，无默认 DSN、不读环境变量，不会连到日常库）。清理完全交给 Ryuk sidecar，testutil 从不 TerminateContainer；Ryuk 镜像拉不到/没跑时泄漏是静默的。2026-12-14 实测本机 Ryuk 未回收：4 个带 org.testcontainers.sessionId 标签的 pgvector 容器泄漏 3～10 小时（jovial_babbage、elated_curran、sleepy_euclid、magical_wozniak，端口 32769～32773）。用户红线（2026-12-14）：「testcontainers 注意启动就删了，不然机器会炸」——任何跑 go test 的采样必须：前后比对 docker ps -aq 集合、结束时（含超时/信号）对新增容器 docker rm -f、按 org.testcontainers=true 标签兜底、回收后核对集合复原；go test 显式 -p 2 与 GOMAXPROCS=2 一致，避免并发拉起多个 Postgres；这 5 个既有容器不许动。测试成本 T-03 的「测试库/容器」列要把容器启动、迁移与回收耗时单列。

**引用**：backend-go/internal/platform/testutil/testutil.go、docs/reference/standard/backend/testing.md

<!-- pinned 2026-12-14T12:10:51Z -->
