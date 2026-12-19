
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

## I0 隔离栈：应用进程配置键与环境变量事实
<!-- goal: none -->

核实于 2026-12-14（HEAD 907044eb）：
- 配置加载：`config.LoadConfig("./configs")`，viper 查找顺序 `./configs` → `.` → `./configs`（都是相对 cwd），文件名 config.yaml。所以给应用一个独立工作目录、在其中放 `configs/config.yaml` 即可完全脱离 backend-go/configs/config.yaml。
- 环境变量覆盖（`applyEnvOverrides`）：`SERVER_LISTEN_ADDR`（完整 host:port，优先于 `SERVER_PORT`）→ `cfg.Server.ListenAddr`；`ResolveListenAddr()` = ListenAddr 非空则用之，否则 `":"+Port`。其他：`SERVER_MODE`、`DATABASE_MODE`(auto|embedded|external)、`DATABASE_DRIVER`、`DATABASE_DSN`、`CORS_ORIGINS`(逗号分隔)、`MIGRATIONS_ALLOW_DESTRUCTIVE`、`TRACE_*`、`STORAGE_ICON_DIR`、`BOCHA_*`/`COMTRADE_*`/`FRED_*`、`LOG_CONSOLE`、`DEMO_READ_ONLY`。
- 内嵌 PG 判定 `wantsBundledPostgres`：mode==embedded 或 (mode==auto && DATABASE_DSN 为空)。**i0 必须 `DATABASE_MODE=external` 且显式传 `DATABASE_DSN`**，否则会去 `SYNTOPICA_DATA_DIR`(默认 ~/.syntopica) 找 pgsql/bin 起内嵌库。
- `SYNTOPICA_DATA_DIR` 只被 localpg（内嵌模式）读取；外库模式下应用唯一落盘点是：`log.file.path`（相对 cwd，默认 logs/app.log）+ `storage.icon_dir`（相对 cwd，默认 data/icons）。二者都写成仓库外绝对路径即可做到零写仓库。
- 日志：`logging.Init` 文件日志用 lumberjack 写 `log.file.path`；文件启用时默认不写 stdout，除非 `LOG_CONSOLE=1`。
- 静态前端：`app.SetupStaticFiles` 写死 `staticDir := "frontend"`，相对 **进程 cwd**；目录不存在就跳过（只提供 API）。i0 用 A 方案时 cwd 需能看到 `frontend/` → 在数据目录里做符号链接指向仓库 `backend-go/frontend/`（只读使用）。
- `SERVER_MODE=release` → gin ReleaseMode。DEMO_READ_ONLY 会跳过 StartRuntime（无调度器），i0 **不能开**（需要调度器清单与刷新），用 `analysis_paused` 代替。
- analysis_paused 存 ai_settings 表 key=`analysis_paused`，经 `POST /api/analysis/pause {"paused":true}` 写入；`IsPaused = UserPaused || !aihealth.Healthy()`，无 AI vendor 时 Healthy=false，分析类 job 天然 skip。PauseAware 覆盖：content_completion、daily_report、tag_quality_score、board_upgrade_suggest、lifeline_*、candidate_embedding_backfill；**不覆盖**（会真跑）：auto_refresh、firecrawl、log_cleanup、aux_label_cleanup、blocked_article_recovery、preference_profile_update、rsshub_catalog_sync（默认 base https://rsshub.app → 需阻断出站）、relation_expire、candidate_availability_check、discovery_run_maintenance。
- 调度器 trigger：`POST /api/schedulers/{name}/trigger`，响应 `{"success":bool,"message":..., "data":{accepted,started,reason,...}}`；执行中再触发 → HTTP 409 + `accepted=false, reason=already_running`。TriggerNow 在调用 goroutine 同步执行整个 job（HTTP 请求会阻塞到 job 完成）。
- 建源：`POST /api/feeds`（验证抓取走 safefetch：拒绝 loopback/RFC1918，**但 AllowedIPs 仅由调用方注入，建源路径传 `safefetch.Options{}` 空** → 127.0.0.1/局域网 fixture 会被判 ErrPrivateAddress 400）。单源刷新 `POST /api/feeds/{id}/refresh` 立即 202 `{success:true,message}`（无 accepted 字段）；真正抓取走 `RSSParser.client = httpclient.New(WithCrawlScope)` → 遵循 ProxyFromEnvironment。
- 文章入库链：无 firecrawl → `content = entry.Content`（content:encoded），description=PlainSummary ≤300 runes，firecrawl_status=completed；tagging_enabled 默认 true → 入 tag_jobs（analysis_paused 时不 lease）。
- 出站代理：本机 shell 有 HTTP_PROXY/HTTPS_PROXY/NO_PROXY 环境；failoverTransport「未配置 SetProxy 时遵循 ProxyFromEnvironment」。i0 用 `--setenv=no_proxy` 无关，应 `UnsetEnvironment=HTTP_PROXY HTTPS_PROXY http_proxy https_proxy` 并以 Landlock 只放行 fixture 端口做硬阻断。

<!-- pinned 2026-12-14T12:25:34Z -->

## reader/service 刷新用例 10～20 秒在等真实外网（断网对照实测）
<!-- goal: G2 -->

2026-12-14 主线程定向实测（GOMAXPROCS=2，-short -count=1，-run TestRefreshFeed，只跑 ./internal/reader/service）：联网环境 10 个用例全过、包耗时 10.90s 与 20.20s 两次（波动大），最慢单用例 2.42s / 8.03s；在 `unshare -rn` + `ip link set lo up`（真实断网、回环可用）下同命令 10 个用例同样全过、包耗时 0.23s。结论：这些用例的 10～20 秒是在等真实外网请求（RefreshFeed 路径里 verifySubscriptionURL/safefetch 对 example.com 一类地址的解析/连接超时），网络结果不被断言，纯属浪费，且随网络状况波动。这是 B-05 be-single 样本 22.4s 等待的主要来源（原「假设」升级为「实测」）。注意：纯 `unshare -n` 不行——回环 down 会让 httptest 夹具失败，必须先把 lo 拉起，否则结论被混淆。修复属后续 change（给夹具注入假验证器或 httptest 地址），I0 不改测试。两次直跑均未创建 testcontainers 容器。

**引用**：backend-go/internal/reader/service/feed_service.go:verifySubscriptionURL、backend-go/internal/platform/safefetch

<!-- pinned 2026-12-14T13:58:59Z -->

## 前端全量单测 12.6 分钟，82% 是每文件固定开销而非用例执行
<!-- goal: G2 -->

2026-12-15 主线程实测（树莓派空闲 load 0.26，measure-verify 样本 fe-full，证据 i0-evidence/2026-12-14-b05/round/fe-full-1.jsonl + raw/fe-full-1.vitest.json + fe-full-analysis.txt）：

**全量**：`pnpm test:unit --maxWorkers=2`（vitest 3.2.4，默认 forks 池 + isolate:true，happy-dom）墙钟 759.5 s，首反馈 4.19 s，exit=1；4935 用例（4931 过 / 4 败）+ 1 套件失败（spa-loading-template HTMLElement is not defined）；进程树 CPU 616 s、RSS 峰值 1646 MiB；整机 busy 26.3%、iowait 2.0%；零容器。

**成本在文件不在用例**：348 个文件里用例自身执行合计只有 136 s，其余约 620 s（82%）是每个文件的固定开销（独立 worker 进程 + 重新转换/求值该文件的 import 图）。322/348 个文件用例耗时 < 1 s；最慢 2 个文件 BoardComposeOverlay.correction 17.6 s / BoardComposeOverlay 12.6 s；tags/components 138 个文件占串行 88.8 s（2351 用例）。vitest JSON 的文件 startTime/endTime 只覆盖运行期，不含收集/转换期。

**小批对照（fe-batch，各 10 文件，2 并发）**：单文件启动 ≈ 2.1 s；utils 边际 ≈ 0.6 s/文件；tags 组件边际 ≈ 1.45 s/文件。`--isolate=false`：utils 7.59 → 2.67 s（CPU 13.5 → 4.1 s）；tags 15.29 → 9.65 s 但 248 用例里 29 个失败（9 套件）—— tags 测试依赖文件间共享的隐藏全局状态。

**推论**：删用例几乎不省时间；省时间要靠减少文件数（合并）、降低单文件 import 重量、或在修好测试卫生后关隔离。日常门禁只跑受影响文件（单文件 ≈ 3 s），全量只在巡检/归档/pre-push 出现；巡检 fe-tags 分片占大头。

**样本枚举**：`lib/records.mjs` samples 增 `fe-batch`、`fe-full`；report.test 空目录缺口数改为 `5 + samples.length`（四格 + 每样本一条 + 缺 plan.json 时 B-01）。

**引用**：scripts/research/performance-baseline/measure-verify.mjs、front/vitest.config.ts、front/package.json:scripts.test:unit、scripts/harness/test-patrol.sh:shard_setup

<!-- pinned 2026-12-15T00:34:54Z -->

## 前端单测体检：七成护真契约、两成贴实现；降本候选 7 条
<!-- goal: G3 -->

2026-12-15 explore 子线程只读体检（报告 i0-evidence/2026-12-14-b05/fe-audit.md，88 行）：

**价值构成**（分层抽样 30 文件 / 1086 例 = 22% 用例）：A 接口/数据契约 32.0%、B 有来源的真实回归 7.7%、C 行为级组件/状态机 37.8%、D 贴实现（class/像素/style 变量/.vm/源码正则）20.0%、E 重复覆盖 2.5%。全量启发式与抽样吻合：`.classes(` 75 文件/1461 例（29.6%）、`.vm` 35 文件/601 例（12.2%）、源码 readFileSync 38 文件/870 例（17.6%）、snapshot 0、`vi.mock` 208 文件/536 次（多为 API 边界 mock，合理）。现红的 `BoardConsoleShellRailViewSwitch.test.ts:110`（`.kev-row-head` 选择器已不存在）是 D 类脆断言实例。

**成本来源 = 每文件 app 模块闭包**：tags/components/console 80 文件平均 53.4 模块（最大 269），BoardConsoleShell 家族 8 文件共用 harness 各 268–269 模块，链路 harness→Shell→Body→Stage→ArchiveMatchPopover→KaTeXRender→katex；Shell→ArticlePreviewModal→useArticleContentView→marked+stores/feeds→pinia；BoardRail→useNameHoverCard→@floating-ui/vue；BoardSettingsForm→AppToggle→reka-ui；AppDialog→@nuxt/ui；+vue-router。home 18 文件平均 84.1（最大 233：three+marked+pinia+@vueuse）；tags/composables 31 文件平均 20.5，测试体均 0.05s。tags 组件 138 文件闭包触达：@iconify/vue 78、vue-router 42、@nuxt/ui 30、floating-ui 17、marked 16、katex 16、reka-ui 13。`@iconify/vue` 全仓 160 组件直连、121/348 测试文件各自 vi.mock。

**isolate=false 的 29 条失败根因**：全是 Teleport-to-body/`document.body` 断言，每个 worker 首文件通过、其后必挂 → 隔离关闭时 happy-dom 环境重建但模块缓存保留，Vue runtime-dom 顶层抓到旧 `document`，Teleport 写进脱离的旧 body（不是业务状态互污）。真实共享状态嫌疑 8 处：`vitest.setup.ts:12`（HTMLElement.prototype.showPopover 无环境守卫，= spa-loading-template 套件崩的根因）、`vitest.setup.ts:37-57`（模块级 useStateRegistry，init 闭包跨文件）、`useTopicKeyEvents.ts:46-50`（5 个模块级 Map）、`useThreadRelatedEvents.ts:22-24`、`useArchiveDailyCounts.ts:27`、`useBoardCRUD.ts:20`/`useConfirm.ts:37`/`useOnboarding.ts:31`、`ThreadRelatedEvents.vue:179`（导入即挂 keydown 永不解绑）、`AppDialog.vue:4` openDialogs 栈。

**欠账对照**：全量 4 文件/5 例失败全部已在 test-patrol 台账 open（多有重复登记，最早 2026-11-16/11-25）。

**降本候选（按证据）**：① setup 统一桩 @iconify/vue；② shell/归档测试 mock 叶组件 KaTeXRender、ArticlePreviewModal（一次去掉 katex/marked/pinia）；③ 组件测试轻量 vue-router stub；④ KaTeXRender/ArticlePreviewModal 宿主改异步组件；⑤ 拆 harness，纯逻辑子测试不 import 整壳；⑥ home 面板测试不拉 HomeMap.vue 整图（three/scene 走 mock，`useHomeScene.test.ts:34` 已有先例）；⑦ BoardConsoleShell* 8 文件合并为 1 integration + 纯逻辑归位。最慢用例体：BoardComposeOverlay 17.6s+12.6s（SVG 几何/多次 attachTo body）、HomeMap 6.4s、KeyEventTimelineView 4.6s。

**引用**：front/vitest.setup.ts:12、front/vitest.setup.ts:37、front/app/features/tags/components/console/boardConsoleShellTestHarness.ts、front/app/features/tags/composables/useTopicKeyEvents.ts:46、front/app/features/tags/components/daily-report/ThreadRelatedEvents.vue:179

<!-- pinned 2026-12-15T00:47:13Z -->

## 每小时 8 分钟的 tag_quality_score 是机器尖峰来源（逐条 UPDATE 1.6 万行）
<!-- goal: G3 -->

2026-12-15 只读核实（READ ONLY 事务查日常库 `scheduler_tasks` + 代码阅读）：

**每小时拖垮机器 8 分钟的是 `tag_quality_score` 定时任务，不是订阅源刷新，也不是 AI 分析。**
- `scheduler_tasks`：`tag_quality_score` check_interval 3600，last_execution_time 2026-12-15 09:27:58，last_execution_duration **494.16 s**（09:19:44 起）；`topic_tags` 16,425 行中 16,073 行在 09:20–09:25 被更新。同窗观察：load 6～7、iowait 最高 67%、vmstat 阻塞进程 65～69、日常 postgres 后端长时间处于 UPDATE（先 D 后 R）。
- 代码：`internal/app/runtime.go:256` 注册（Interval 3600 s，`psched.PauseAware(admin.TagQualityScoreJob)`，受 analysis_paused 总闸）→ `admin/scheduler/job_tag_quality_score.go:18` → `tagmanagement/service/core/quality_score.go:51 ComputeAllQualityScores`：
  1. 一条大聚合 SELECT（topic_tags LEFT JOIN article_topic_tags LEFT JOIN articles + 按文章聚合的相关子查询 cooc）取每个标签的 article_count / feed_diversity / avg_cooccurrence；
  2. 再查全部 active 标签与 abstract 关系；
  3. 对每个非父标签调 `computeQualityScore(percentileRank(...)×4)`——`percentileRank` 每次调用重新排序（O(n² log n)，约 1.6 万标签）；
  4. **逐条** `database.DB.Model(&TopicTag{}).Where("id = ?", id).Update("quality_score", score)`——约 1.6 万条独立 UPDATE，每条自带事务与 WAL 落盘（SD 卡），即使分数没变也写；父（abstract）标签再逐条 `First` 子标签后同样逐条 UPDATE。
- 其余排查：`auto_refresh` 每 60 s 扫一次（due_feeds 0；33 个源近 3 小时都正常刷新，refresh_interval>0）；近 3 小时 tag_jobs 更新 167、article_topic_tags 更新 485、firecrawl_jobs 8、translation_jobs 1——本地 AI 服务起来后的正常打标量，很轻。累计更新最多的表：semantic_labels 143 万、topic_tags 17 万。
- 调度状态接口实际路径是 `GET /api/admin/schedulers/status`（之前打 /api/scheduler/status 无返回）。

**I1 首选候选**：① 分数只更新发生变化的行；② 逐条 UPDATE 改为一条批量 UPDATE（`UPDATE ... FROM (VALUES ...)` 或 CASE）；③ 百分位只排序一次（四次排序替代每标签四次）；④ 父标签聚合不再逐条 `First`。验证口径：`scheduler_tasks.last_execution_duration` 从 ~494 s 降到秒级；运行窗口 load/iowait 不再尖峰；分数结果与改前逐行相等（对账 SQL 只读）。属业务代码改动，须单开 change；受 analysis_paused 总闸的既有语义不变。

**引用**：backend-go/internal/app/runtime.go:256、backend-go/internal/admin/scheduler/job_tag_quality_score.go:18、backend-go/internal/tagmanagement/service/core/quality_score.go:51

<!-- pinned 2026-12-15T02:14:14Z -->

## tag_quality_score：唯一业务读点是死代码，公式语义项恒为常数 0.7
<!-- goal: G3 -->

报告：docs/srs/architecture-evolution/i0-evidence/2026-12-14-b05/tag-quality-score.md（只读调研，2026-12-15）。

1) 公式：0.4*freqPct + 0.2*coocPct + 0.2*feedDivPct + 0.2*semanticPct。前 3 项是 percentileRank（≤自己的个数/总数，集合<3 给 0.5），semanticPct 直接取 semantic_match_avg（SQL 恒 0 → 兜底 0.7 → 常数项 0.14；自 2026-04-15 首个 commit 7ebbb698 起就写死 0，从未有真实值，与 2026-07-25 删除的旧偏好分数体系 user_preferences/preference_score 无关）。父标签按子标签 quality_score×文章数加权平均，但 topic_tag_relations relation_type='abstract' 实测 0 行、source/kind='abstract' 标签 0 个。
2) 消费者：唯一业务读点是 tagmanagement/service/board/tag_clustering.go:168,253（collectUnclassifiedTagIDs 排序 + 聚类截断），但 ClusterUnclassifiedTags 全仓无调用方（死代码）；front 的 qualityScore 只存在于 api/abstractTags.ts（useAbstractTagApi 无调用方，/topic-tags/hierarchy 路由已删）；daily_report_rebucket.go:355 bucketQualityScores 读的是 TagInput.Score（打标匹配分）不是 quality_score；7ebbb698 引入时零消费方。
3) job_tag_quality_score.go 里挂着 3 件真在用的维护：RecalculateTopicTagFeedCounts 全量重算 topic_tags.feed_count、auxiliary semantic_labels.ref_count 对账、孤儿 auxiliary label 清理 —— 下线/冻结 quality_score 前必须拆出。
4) updated_at 副作用：GORM .Update("quality_score", score) 自动刷 UpdatedAt，每小时重写全部 16568 active 行（实测 11:19:44–11:31:25 全表刷新）。依赖 topic_tags.updated_at 的只有 cmd/dump-sanitizer/tables.go:78,126（近 N 天导出筛选），无同步/缓存/重嵌入消费者。
5) 数据：topic_tags 16568 全 active；quality_score=0 共 2176（无关联 2089）；avg 0.7344，distinct 237，0.8642905 占 8342 行；article_topic_tags 18992 行、近 24h 新增 3167 行涉及 2646 标签。
6) 三档：A 批量 UPDATE+只写变化行+百分位只排一次（改 quality_score.go，改前/改后逐行对账相等）；B 降频/改触发（百分位须仍按全量集合算）；C 下线 quality_score（先拆三件维护，列可留，清 schedulerMeta.ts 条目与 abstractTags 死字段）。取舍要点：冻结分对业务零可见变化。

**引用**：backend-go/internal/tagmanagement/service/core/quality_score.go:ComputeAllQualityScores、backend-go/internal/admin/scheduler/job_tag_quality_score.go:TagQualityScoreJob、backend-go/internal/tagmanagement/service/board/tag_clustering.go:collectUnclassifiedTagIDs、backend-go/cmd/dump-sanitizer/tables.go:75

<!-- pinned 2026-12-15T03:56:07Z -->

## 日常库刷源读放大与归档写入成本
<!-- goal: G3 -->

2026-12-15 15:10 pg_stat_statements（12-14 00:23 起，存在淘汰）刷源全历史 link 858 次返回 1785245 行，feed_id+link 详情 67912 次；批量 archived 更新 142 次涉及 932 行、累计 564s，WAL 139.9 MiB。reader/service/feed_service.go:76,216,389；不能把 SQL 指纹直接等同调用次数或前台等待。优先在隔离库按 feed 历史规模和本批重复率验证批量查询，保留收藏、归档、内容变更及清标签语义。

<!-- pinned 2026-12-15T07:11:08Z -->

## 重启后统计：先区分冷读与持续读放大
<!-- goal: G3 -->

12-15 17:24:42—17:45:26 pg_stat_statements 日常库 toplevel 累计执行 226.76s，shared_blk_read_time 200.07s。刷新 link 27次执行24.53s/读24.45s，逐篇2261次38.08s/读37.87s，ai_settings 15165次仅0.63s。含冷启动，非前台等待或SD卡物理耗时。下一步同指纹差分。16:12备份计数三张空表：tag_category_meta、topic_tag_analyses、topic_analysis_cursors；user_preferences 22行且FK指向feeds/categories，term_notes 35行有消费。

<!-- pinned 2026-12-15T09:45:33Z -->

## 闲置 HNSW 索引的维护读放大在持续累积
<!-- goal: G3 -->

topic_tag_embeddings 三类 embedding_type 行数：identity 17707、semantic 17707、event_keyword 6144。重启后约 5h45m 内表写入 ins 2376 / upd 114 / del 1082（含队列重算）；identity HNSW（189 MB）idx_scan=0 但 idx_blks_read=141412（17:57 时为 19976，5 小时涨 12 万），event_keyword（57 MB）scan=0、blks_read=24118；semantic scan=593。两个零扫描索引的块读与表写入同步增长，是纯维护开销证据。下一步按小时差分 blks_read 对照 n_tup_ins+del，算每次写入的索引读放大；索引 DDL 来自手工脚本 tag-embedding-halfvec-hnsw-20261104.sql，ensure/重建逻辑在 embedding.go:645-700 待 explore 核实。

<!-- pinned 2026-12-15T15:09:55Z -->

## 架构调研：边界与目标差距
<!-- goal: G3 -->

## 架构调研三份报告（i0-evidence/2026-12-14-b05/）
- `arch-boundaries.md`：跨域 import 矩阵、双向依赖 2 组（reader↔tagmanagement 5/3 经 `reader/search`；dataenrichment↔datasources 1/2 经 `datasources/wiring`）、同表多写方（articles 2 写方 reader+tagmanagement；semantic_labels 5 写方含 admin 调度 `job_topic_tag_maintenance.go:29`；topic_tags 由 admin 调度写 `:70,84`）、绕过 repository 直接拿 DB 412 处（tagmanagement 147 / reader 97 / admin 88）、handler 直接 import repository topicgraph 12 文件、wire.go 1043 行（tagmanagement 387 最高）。
- `arch-gap.md`：对照 ARCHITECTURE.md 九域划分——现状 7 白名单域 + app/models/platform，目标九域无一落地；platform/ 23 子目录中 aisettings/analysispause/aihealth/articlerefs 承载业务决策；app/runtime.go:44 resetStaleStates 直写 7 张业务表；三层结构 admin 无 service、discovery 无 repository、datasources 平铺、dataenrichment 根 8 个非 routes/wire 文件；机器约束只有 depguard（漏 datasources/wiring、reader/search、discovery/models），check-standards 不查 service/repository，`.golangci.yml` `run.tests: false`；handler 直接用 database.DB 9 文件（admin 4 / discovery 4 / tagmanagement 1）；`.golangci.yml:431-468` 共享模型注释 18+1 vs 实际 24 struct。
- 两份报告纠正了开派前误判：`topicgraph/repository` 46 次、`tagmanagement/models` 42 次引用全是域内，外部域 0/1。
- 数字口径：arch-gap 含测试行数（topicgraph 75,581），arch-boundaries 非测试（34,500）。

**引用**：docs/srs/architecture-evolution/i0-evidence/2026-12-14-b05/arch-boundaries.md、docs/srs/architecture-evolution/i0-evidence/2026-12-14-b05/arch-gap.md、backend-go/internal/app/runtime.go:resetStaleStates、backend-go/internal/admin/scheduler/job_topic_tag_maintenance.go、backend-go/.golangci.yml:depguard

<!-- pinned 2026-12-16T01:08:09Z -->

## 架构调研：重复实现
<!-- goal: G3 -->

## arch-duplication.md 要点
- 余弦相似度 **12 处**各自实现（4 种返回语义：报错 / 0 / +Inf / 1），位置：entity_repository:303、semantic_board_matching:1033、boardhealth/metrics:23,318、boardhealth/signals:136、preference_profile_service:555、airouter/embedding:32、daily_report_assignment:40、daily_report_merge:77、daily_report_dedup:30、daily_report_lane:98、watch_materialize_sentence:122。
- 7 套队列各自手写 Claim/租约/重试（~2,367 行）：detection/firecrawl/translation_job_queue（reader/repository）、tag_job_queue（tagmanagement/repository）、embedding/merge_reembedding/tag_queue（tagmanagement/service/core）。`detection_job_queue.go:50-51` 自认「与 TagJobQueue 同构」。调度器有 `BaseScheduler` 基座，不重复。
- AI 调用 63 处 / 49 文件（Chat 43 / Embed 20），18 文件各有 `for attempt := 1` 重试，JSON 解析壳 `dataenrichment ParseJSONResponse` vs `jsonutil.SanitizeLLMJSON` 并存。
- `SaveEmbedding` 唯一写入函数（6 调用点），维度校验一致；**merge_reembedding 不清 event_keyword 旧行**（merge_reembedding_queue.go:283-311）——潜在 Bug 线索。
- `archived = ?` 手写 16 处无 Scope，但 sourcestats 红线禁止加 archived 过滤，不能全量套。
- 测试：552 文件、166 setup helper、`setupTestDB`×4；`sqlite.Open` 104 处 vs `testutil` 634 处两路并存。
- 真死代码仅 4 个（~45 行）：NormalizeTopicKind、GetArticlesByTag、MaxPeriod、DedupeTopics。cmd/ 调用的不是死代码。

**引用**：docs/srs/architecture-evolution/i0-evidence/2026-12-14-b05/arch-duplication.md、backend-go/internal/reader/repository/detection_job_queue.go:50、backend-go/internal/tagmanagement/service/core/embedding.go:SaveEmbedding、backend-go/internal/tagmanagement/service/core/merge_reembedding_queue.go:283

<!-- pinned 2026-12-16T01:14:38Z -->
