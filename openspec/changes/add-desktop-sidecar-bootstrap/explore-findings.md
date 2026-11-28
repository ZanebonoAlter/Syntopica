
## 壳↔边车进程协议（迭代 0 定稿 + 实测基线）

协议（用户 2026-10-22 确认四决策点，iter0-findings.md:137-147；验证脚本 desktop/lab/shell_sim.py 可复跑）：
- 进程树：Tauri 壳 → Go sidecar（现有 server 二进制）→ 孙进程 embedded PG + llama.cpp。壳只管 sidecar 一个，不越级。
- 通道：壳→边车 HTTP（/health、/admin/shutdown）；边车→壳 stdout 单行 JSON 流：{"event":"ready","port":N} / shutdown 分阶段进度。不引 IPC 框架。
- 端口：随机分配（127.0.0.1 监听，SERVER_PORT 注入已验证可用）+ stdout 发现；SPA 的 window.__SYNTOPICA_API__ 注入是 0-2 落点（打包进壳时才需要）。
- 关停：统一 POST /admin/shutdown（Windows 无 SIGTERM 语义）；窗口先隐藏 → 关停命令 → 等退出 → 超时 20s 强杀整树。
- 崩溃矩阵：sidecar 崩 = 壳错误页 + 手动重启（不自动重启防崩循环）；壳崩 = sidecar ppid watch 自杀；双开 = tauri-plugin-single-instance（已在用）。
实测（RPi5，现 server 二进制 + 真库）：spawn→/health 200 = 10.9s（前 7.7s 静默 = 进程 + DB init/AutoMigrate 67 表；中 2.2s 索引检查；尾 1s 调度器注册 + listen）；SIGTERM→退出 32ms；壳被 SIGKILL → sidecar 残留（ppid watch 未实现）。目标 ready ≤3s：listener 前移（/health 两态 degraded/ready）+ 慢启动项后置，壳骨架屏兜底。
迭代 1 待实现清单（iter0-findings.md:156）：① /admin/shutdown（127.0.0.1-only，触发现有四步序列）② stdout ready 行 + shutdown 进度行 ③ ppid watch（Unix 简单；Windows Job Object/心跳文件实现期定）④ 启动提速 ⑤ window.__SYNTOPICA_API__ 注入链（本 change 不含）⑥ postmaster.pid 残留恢复（S1）。

**引用**：docs/srs/syntopica-client/iter0-findings.md:0-3、desktop/lab/shell_sim.py

<!-- pinned 2026-11-28T02:14:51Z -->

## 现有桌面壳结构（远程模式，662 行 Rust）

desktop/shell/ = Tauri 2 壳，src/{main.rs,config.rs,nav.rs} 共 662 行；Cargo 依赖仅 tauri 2 + tauri-plugin-single-instance 2；ui/ 只有 error.html + error.js（远端不可达的本地失败页）。
main.rs：PROBE_TIMEOUT 5s（:17）；tauri::command probe_server / set_server_url（:25-40，保存地址并探测导航）；initial_url()（:42-56）探测成功 → WebviewUrl::External(url)，失败 → WebviewUrl::App(error.html?target=&reason=&source=)；main()（:58-）：Linux 先设 WEBKIT_DISABLE_DMABUF_RENDERER=1（Pi/Mesa 花屏）、ensure_webview2()（Windows 用 reg 查 WebView2）、config::resolve(args, ENV_VAR, load_saved()) 解析目标地址、single-instance 插件（:75-82，二次启动只 show+focus）、隐窗建窗 → 按系统主题定底色 → show（:85-95，首帧不白闪 design D7）。
现状不 spawn 任何本地进程；本地模式 = 在 initial_url 之前插入「spawn sidecar → 读 ready 行 → 得 port → External(http://127.0.0.1:port/)」，失败走现有 error.html 路径（可加 reason=sidecar-crash + 重启按钮）。
规格 openspec/specs/desktop-shell/spec.md（104 行）：Purpose 明说「只覆盖远程装载这一层，是后续壳 + 本地 sidecar 形态的公共底座」；已有 Requirement 含「单实例运行」(:74)、「平台渲染适配」(:60)。本 change 以 delta 追加本地模式要求，远程模式条目不动。
开发用法（desktop/README.md:17）：cd desktop/shell && cargo run -- --server-url http://127.0.0.1:5100/（需服务端在跑）。

**引用**：desktop/shell/src/main.rs、desktop/shell/src/config.rs、desktop/shell/src/nav.rs、openspec/specs/desktop-shell/spec.md

<!-- pinned 2026-11-28T02:14:51Z -->

## Go 服务端启动链与关停序列（慢项定位）

启动：cmd/server/main.go 加载配置 → 连 DB → 迁移（AutoMigrate）→ 建 router → ListenAndServe；监听地址 main.go:159 为 :PORT（全接口，非环回；服务器装法要局域网可见，桌面端环回须按模式区分，不能改全局默认）。http.Server 在 internal/app/router.go:33，/health 挂在 router.go:34（纯 200）。
StartRuntime（internal/app/runtime.go:109）：resetStaleStates :110/38 → HealSequenceDrift :118 → 孤儿 progress 收敛 :128 → 异步 AI 健康探测 :139（+60s 复探 :145）→ tagging.StartAllWorkers() :150 → scheduler registry :169 → 约 17 个 registry.Register（auto_refresh :240、content_completion :251、daily_report :274、firecrawl :304、lifeline_* :341-352…）→ registry.StartAll() :368。只有分析类 job 包 PauseAware，auto_refresh 不包。
iter0 实测 10.9s 的分布：前 7.7s = 进程 + DB init/AutoMigrate 67 表（无日志）；中 2.2s = 索引检查；尾 1s = 调度器注册 + listen。→ ready ≤3s 的改法 = listener 前移（先起 http 再做迁移/索引/注册，/health 报 degraded），AutoMigrate 与索引检查后置；具体调用行号实现期在 main.go 定位。
关停：main.go:34 appbootstrap.SetupGracefulShutdown(runtime, srv) 已有四步优雅序列（SIGTERM→退出实测 32ms）。/admin/shutdown 只需在环回上触发同一序列，不另写一套。Windows 无 SIGTERM 语义 → 信号只作 systemd/手动兜底，产品路径走 HTTP。
DSN/端口配置在 internal/platform/config/config.go:225-238；SERVER_PORT=0 随机端口已验证可用（iter0 0-3）。scheduler 域红线：无调度器/未就绪时状态端点必须 200 + 空集合，不得 5xx——/health degraded 期间同样适用。
运行时外部依赖：Go 后端唯一 exec 点是 platform/aihealth/launch_unix.go / launch_windows.go（auto_start_models 的 start_command）；不 exec node/python。裸跑只需单二进制 + backend-go/configs/ + 可选 frontend/ 静态目录 + pgvector 的 PG。Redis 代码零引用。

**引用**：backend-go/cmd/server/main.go、backend-go/internal/app/runtime.go、backend-go/internal/app/router.go、backend-go/internal/platform/config/config.go

<!-- pinned 2026-11-28T02:14:51Z -->

## 一键启动切片路线 S0~S6（用户 2026-11-28 拍板）

拍板：面向桌面客户端（一体化本地客户端：Tauri 壳 + Go sidecar + embedded PG + 可选 llama.cpp）；默认 RSS 订阅 = 内置 OPML + 首启勾选导入；模型 = 应用内下载推理包。不在范围：种子素材包 FR-D、池子/增量同步、多客户端鉴权。
切片（有序）：S0 add-desktop-sidecar-bootstrap（壳拉起后端，M，无 UI，已建档）→ S1 add-embedded-postgres-runtime（embedded PG 进产品、首启 initdb+迁移+CREATE EXTENSION vector、环回监听、首启进度骨架，L，minor UI）→ S2 add-builtin-opml-starter-catalog（go:embed OPML + 预览端点 + 复用 POST /api/import-opml，S，minor UI）∥ S3 能力自述（重写 add-server-capability-negotiation：GET /api/capabilities 读 aihealth 快照，job 注册/vendor 可达/模型已下载/embedding 空间标识，供给侧默认开，M，minor UI）→ S4 add-inference-package-manager（分项下载/sha256/断点续传/卸载/自定义目录/下载源可配，L，major UI）→ S5 wire-local-llama-start-command（下载完自动写 vendor/model/routes、端口分配、算完即退、Ollama 探测复用，M）→ S6 add-first-run-setup-page（首启初始化页 + MODIFY user-onboarding 移除自动 tour，L，major UI）。
S0 明确不含：embedded PG、window.__SYNTOPICA_API__ 注入链与 SPA 打包进壳（ui-design-gate 对 ui-impact none 出现 front/app 路径会 block，注入链随打包片做）、内置 OPML、/api/capabilities、推理包、首启页、备份衔接 FR-G4、postmaster.pid 恢复。
待用户拍板（到对应切片再定）：内置 OPML 分类与源清单（S2）；捆绑 chat 型号——SRS 只写用户自选（S4/S5）；下载源/CDN 与国内可达 OQ-4（S4）；Ollama 优先复用 vs 自带 llama.cpp 优先 OQ-5（S5）；arm64 CI 出包 + 150MB 预算冲突（PG 解包 131MB + 前端 47MB + llama.cpp 48MB，需实测）；GGML_CPU_REPACK OQ-6。
已定稿事实（iter0）：embedded-postgres v2.0.1 + PG 18.6.1 + pgvector 0.8.7 六平台可行；前端 Nuxt SPA ssr:false 直接进 webview；数据目录 ~/.syntopica/{pgdata,bin/llama,models,config,tmp,cache/pg,backups,logs}（Windows %LOCALAPPDATA%\Syntopica）；PG 产物两步走 cache/pg → bin/pg/postgresql-<ver>；llama.cpp GGML_CPU_REPACK=OFF 默认（峰值 2.6GB）。0-5「llama.cpp 经 start_command 拉通」仍待验证。
过期项：docs/srs/syntopica-client/PLAN.md 迭代表仍画已退役的素材包/档1档2（重排任务挂在 S0）；add-server-capability-negotiation 制品被 SRS R-14 判失效（tier 三态），已在 proposal 头标注由 S3 接管。user-onboarding spec 规定首访自动 driver.js tour，与首启页会双层叠加，S6 须 MODIFY/REMOVE（与 add-home-pipeline-status-page 退役 tour 一致）。

**引用**：docs/srs/syntopica-client/SRS.md、docs/srs/syntopica-client/PLAN.md、docs/srs/syntopica-client/iter0-findings.md

<!-- pinned 2026-11-28T02:15:10Z -->

## RSS 订阅入库与默认集合的硬约束（S2 用）

feeds 表 / models.Feed（internal/models/feed.go:7-33）：url unique(500)、category_id 可空、refresh_interval 默认 60 分钟（=0 会被 auto_refresh 永久排除）、max_articles 100、firecrawl/tagging/ai_detection 开关。迁移里没有任何种子 feeds / 版块。
唯一合法建源通道：POST /api/feeds → reader/service/feed_create_service.go:118 CreateFeedWithVerification（:16-24 规范化 URL → safefetch 有界抓取 → 能解析成 RSS/Atom 才过 → 事务内按规范化 URL 查重；safefetch 拒私网）。离线/受限网络批量建源会整批失败。
OPML 导入是唯一免网络验证的批量入口：POST /api/import-opml（reader/routes.go:59 → reader/handler/opml.go:70；:64-68 注明刻意豁免验证，理由是用户自己导出的既有订阅），复用 NormalizeSubscriptionURL + CreateOrReuseFeed（opml.go:120-122）。内置默认集合走这条通道最省事，但「免验证豁免」的论证需在 design 里补一句。
新源入库不立刻抓取：handler.CreateFeed 只建行，抓取发生在 auto_refresh 下一拍（60s tick；job_auto_refresh.go:48 只扫 refresh_interval>0，:99-102 last_refresh_at 为空即需刷新）。
发现域候选不是订阅：feed_candidates（kind=rsshub|rss，discovery/models/discovery_candidate.go:22-38）「候选 ≠ 订阅，不得级联建 Feed」；问答种子写 discovery_interest_entries，需 embedding + feed_discovery 两条路由。preference_vectors 的 WriteSeed 已无非测试调用方（死代码）。

**引用**：backend-go/internal/reader/service/feed_create_service.go、backend-go/internal/reader/handler/opml.go、backend-go/internal/models/feed.go

<!-- pinned 2026-11-28T02:15:10Z -->

## AI 模型配置与 start_command 现状（S3~S5 用）

配置全在数据库：ai_vendors（models/ai_models.go:93-115：preset_id、provider_type openai_compatible|ollama、base_url、api_key、start_command、enabled）+ ai_models（:117-136：vendor_id、model_kind llm|embedding、status ok|stale）+ ai_routes / ai_route_models（capability 七类绑定，priority）。旧 /api/ai/providers 端点已原子删除（internal/admin/routes.go:17），deploy/init.sh:488-572 的 seed_data 仍调它 = 死路。
硬约束：云端 vendor 不能配 embedding 模型——store_vendor.go:379-381 要求 base_url 为 loopback/RFC1918；embedding 路由只能挂 model_kind=embedding（:149）；stale/未启用不可绑定。分析类 job 要 embedding + topic_tagging 两条路由都通才跑（aihealth.go:74-77），抓取不依赖 AI。
start_command 现状：心跳 60s 轮询，每条 enabled 路由只探首位模型所属 vendor；不可达且 auto_start_models=true 且 StartCommand 非空 → 拉起（aihealth.go:58,74-77,341-365）。执行：Unix sh -c + Setsid；Windows cmd /c + DETACHED_PROCESS|CREATE_NEW_PROCESS_GROUP；不 Wait、不记 PID、Release；cwd/env/端口均不设置（继承后端进程）；stdout/stderr 不捕获；崩溃后下一次心跳重拉，受 launchCooldown=10min 节流；探测 GET {base_url}/models 超时 15s，拉起后 pollProbe 最多等 45s；永不杀进程（launch_unix.go:11-13 注释 intentional）。
接「下载好的 llama.cpp」还缺：路径解析（后端不知道 ~/.syntopica，需 SYNTOPICA_DATA_DIR 或 {data_dir} 模板变量）；端口分配（随机端口 + 就绪发现，边车↔llama 协议未定）；chat 与 embedding = llama-server 一进程一模型 → 两个进程两个 vendor；就绪 ≠ /models 200（embedding 冷启 4~7s）；「算完即退」空闲回收是新能力；Windows 路径含空格/引号无验证。
embedding 空间是数据契约：qwen3-embedding-4b / 2560 维（SRS §6.1；归档 change adopt-local-first-single-form proposal.md:22），内置 GGUF 只能是它的量化版（Q4_K_M 2381MB），不能换小模型。2560 维超过 vector 列 HNSW 2000 上限，走表达式索引 (embedding::halfvec(2560))（postgres_migrations.go:4348,5134；halfvec 上限 4000），查询须带 ::halfvec(2560) typmod；量化精度不同 = 不同空间，混用需显式重算。schema 不含固定 dims，维度是行内运行时属性（platform/airouter/embedding_dimension.go）。
前端 44 项供应商预设（front/app/features/ai/presets.ts，含 ollama / llamacpp / LM Studio / 自定义），仅前端常量；无后端「推荐模型」清单。健康/测试端点：POST /api/ai/vendors/test、/api/ai/vendors/:id/test、GET /api/ai/health、POST /api/ai/health/reprobe、PUT /api/ai/health/auto-start-models、POST /api/ai/vendors/:id/models/refresh（只标 stale 不删）。

**引用**：backend-go/internal/models/ai_models.go、backend-go/internal/admin/store_vendor.go、backend-go/internal/platform/aihealth/launch_unix.go、backend-go/internal/platform/aihealth/aihealth.go

<!-- pinned 2026-11-28T02:15:10Z -->

## Go 启动序列行号 + 关停序列可复用性

cmd/server/main.go 启动全序列（行号实测）：
- :31 config.LoadConfig("./configs")（cwd 相对；viper 再兜底 "." 与 "./configs"，config.go:141-146）→ :36 logging.Init（file.enabled 默认 true，console 仅 LOG_CONSOLE=1 才加，logging.go:58,98-105）→ :52 gin.DefaultWriter 指向 lumberjack 文件
- :63 database.InitDB（db.go:18-47）＝ openPostgres :27（gorm.Open，无 ping 重试，connect_postgres.go:19）→ RunAutoMigrate :36（非致命，仅 Warnf）→ runDatabaseMigrations :42（致命，返回 err）
- :68-97 repos/dataenrichment.Init/taggingdomain.InitDescriptionRepairChain（致命）/datasources.Init/EnsureVectorDimensionOnce（auxiliary_label_service.go:162）
- :99-128 tracing、httpclient 代理、tracerProvider（defer 5s flush）
- :136-146 gin.Default()+otelgin+CORS(:139)+Recovery(:141)+Compress(:146)（Compress 是「挂在所有路由之上」的中间件）
- :148 SetupStaticFiles → :149 SetupRoutes → :155-157 StartRuntime（DEMO_READ_ONLY=1 时跳过，runtime=nil）
- :159 addr = ":"+Port（全接口）→ :164 http.Server{Addr,Handler}（无 ReadHeaderTimeout 等）→ :165 SetupGracefulShutdown → :166 RunServer
关停：runtime.go:578 SetupGracefulShutdown 只注册 SIGINT/SIGTERM（:474-478）后 goroutine 等信号 → :500 runShutdownSequence 四步（① http srv.Shutdown 5s :444/:468 ② repair appCancel+join 10s :450 ③ registry.StopAll 30s :445 ④ workers 10s :446），每步独立 recover + 计时，最后一行汇总日志 :568。序列结束 close(done) → RunServer 返回 nil → main 正常 return 走 defer 链（tracer/logging.Close），退出码 0。无 os.Exit。
可复用性：runShutdownSequence 幂等性未做保护——重复调用会二次 srv.Shutdown（返回 ErrServerClosed 已关闭，记 warn 无害）、二次 StopAll（scheduler/registry.go:80-96 各自 Stop 幂等但记日志）、二次 stopWorkers。并发调用会双跑四步（无 sync.Once/锁）。Runtime 无 Stop/Close 方法，只有 appCancel（runtime.go:34-35）。→ 若 /admin/shutdown handler 直接调 runShutdownSequence，需自己加 once 闸并考虑该 handler 自身在途请求被 srv.Shutdown 排空（handler 内同步调用会自我阻塞到 5s 超时，必须先 go 出去再 200 应答）。

**引用**：backend-go/cmd/server/main.go:31-169、backend-go/internal/app/runtime.go:421-617、backend-go/internal/platform/database/db.go:18-47

<!-- pinned 2026-11-28T02:31:35Z -->

## 迁移器成本结构 + 7.7s 归属判断

迁移：db.go:36 每次启动都跑 RunAutoMigrate（migrator.go:63-115）：preMigrateEmbeddingCacheBytea → db.AutoMigrate(20 个内建模型 + extraModels（16 处 RegisterModels，extraModels 追加 migrator.go:97）≈67 表) → ensureAuxiliaryDescriptionRepairMutexIndex → runDiscoveryV2Backfill（PG-only 幂等 SQL 回填，migrator.go:215-338）。然后 db.go:42 RunMigrations → runMigrationsList（migrator.go:147-205）：schema_migrations 台账（DDL 见 migrator.go:340-353，PK(driver,version)）已应用版本靠 SELECT version 一次载入（:355-367）跳过；未应用逐条跑（in-tx 或 RunOutsideTx）。92 条迁移（postgres_migrations.go:282 起）。
耗时判断（依据）：① 无任何阶段计时日志——只有 db.go:46 "Database initialized successfully" 和 main.go:160 "Server starting on"；GORM SlowLogger 阈值 200ms（db.go:20）只记>200ms 的**单条 SQL**，AutoMigrate 是数百条亚毫秒 introspection 语句 → 整段天然静默，正是 iter0 观测到的「前 7.7s 无日志」。② 7.7s 主体最可能是 AutoMigrate 的 67 张表逐表元数据往返（每表 SELECT ... FROM information_schema / pg_index 若干次，RPi5 SD 卡 + 远程 PG 延迟放大），而非版本化迁移（已应用则只 1 次 SELECT）也不是索引检查（iter0 把 2.2s 单独归给索引检查 = 大概率 runDiscoveryV2Backfill 与 ensure*Index 的 CONCURRENTLY 收尾）。③ openPostgres 无 ping/重试循环，连接本身 ms 级。
低风险提速点：(a) 版本戳快路径——在 schema_migrations 增一行 schema_fingerprint/models_digest，命中则跳过 AutoMigrate 整段（风险：模型结构变更未被识别 → 需要显式 invalidation，例如编译期注入 model hash）；(b) 把 RunAutoMigrate 挪到 listener 之后（degraded 期），与「慢启动项后置」一致，读接口在旧 schema 下大概率仍可用；(c) AutoMigrate 并行化不可行（GORM 单连接语义 + DDL 锁），不推荐。

**引用**：backend-go/internal/platform/database/migrator.go:63-205、backend-go/internal/platform/database/db.go:18-47、docs/srs/syntopica-client/iter0-findings.md:154

<!-- pinned 2026-11-28T02:31:35Z -->

## /health 现状与全部消费方判定方式

/health 现状：router.go:34-39 返回 200 + {"status":"healthy","database":"connected"}（硬编码，不查库、不查调度器；无 degraded/ready 概念，全仓库无 /ready、无 IsReady 门）。
消费方与判定方式（全部只看状态码/HTTP 成功，无一处解析 body）：
- scripts/dev/start-dev.sh:112-119 wait_http（curl -sf，最大 3s/次，2s 间隔），:212 用 30 次 → 60s 预算，打 http://127.0.0.1:${BACK_PORT}/health；:261 只打印 %{http_code}
- scripts/dev/deploy-frontend.sh:67 curl --noproxy '*' -fsS http://localhost:5100/health（成功判 exit 0），失败只告警
- deploy/init.sh:186-220 wait_healthy：retries=60 × sleep 3 = 180s，curl 取 code = "200" 才算过
- deploy/compose/docker-compose.yml 健康检查只在 postgres（pg_isready :17-24），backend 服务（:29+）无 healthcheck；deploy/same-origin/docker-compose.yml:29-34 检查的是 wget http://127.0.0.1/（SPA 根，不是 /health）
- deploy/deploy-remote.sh:52,180-196 轮询 ${HEALTH_PORT}/health 要 HTTP 200（HEALTH_TIMEOUT 秒）
- front/app：**无任何直接调 /health**（只有 /api/ai/health、/api/semantic-boards/:id/health-checkup 等同名别的端点）
- desktop/shell/src/nav.rs:56-146 probe() 发的**不是 /health**，而是 config 解析出的 URL 的 path（通常 "/"），裸 TcpStream 手写 GET，成功判据 classify_status：**2xx/3xx=可达**（nav.rs:36-42）→ 503 会被判 Status(503)=不可达；PROBE_TIMEOUT 5s（main.rs:15）
- desktop/lab/shell_sim.py:29-38 wait_health：urllib GET /health，r.status==200 才算，60s 超时/0.1s 间隔
设计含义：degraded 若用 503，会把 start-dev.sh/init.sh/deploy-remote.sh/shell_sim.py 全部变红（它们等 200），只有 nav.rs 因判 2xx/3xx 同样失败——即 503 = 全部消费方判未就绪；200+body 字段 = 全部消费方「过早通过」（degraded 也算成功）。两态要么新增独立端点（/ready），要么保证 /health 只在 ready 后 200。

**引用**：backend-go/internal/app/router.go:34-39、scripts/dev/start-dev.sh:112-119,212、deploy/init.sh:186-220、desktop/shell/src/nav.rs:36-146、desktop/lab/shell_sim.py:29-38

<!-- pinned 2026-11-28T02:31:54Z -->

## cwd 相对路径 / 端口 / env / stdout 污染 / CORS 与就绪门

路径/端口/环境（决定 sidecar 打包布局）：
- 所有运行期路径都是 **cwd 相对**，不是可执行文件相对：static.go:32 staticDir := "frontend"（os.Stat 后不存在则静默跳过静态托管 → 只有 API 没页面）；config.go:144-146 "./configs"、"."；log.file.path 默认 "logs/app.log"（config.go:165）；storage.icon_dir 默认 "data/icons"（config.go:175）。dev 侧印证：start-dev.sh:211 spawn_detached backend "$REPO_ROOT/backend-go" go run cmd/server/main.go。→ 壳必须把 sidecar 的 cwd 设为安装目录（内含 configs/config.yaml + frontend/ + logs/ + data/），或本次 change 引入可执行文件相对解析（需同时改 static.go:32、LoadConfig 调用点、logging 路径）。
- 端口：config.Server.Port 是 string（config.go:72-75），默认 "5100"（:149），SERVER_PORT 覆盖（:225-227）；main.go:159 拼 ":"+port → 全接口监听。**SERVER_PORT=0 不能直接用**：srv.ListenAndServe()（runtime.go:480 listenAndServeFn）不暴露实际端口，需改成 net.Listen("tcp","127.0.0.1:0") → 从 ln.Addr() 取端口 → srv.Serve(ln)；runtime.go:480 的注入缝正好是替换点。注意 DevOn 语义：:0 与 ":0" 都绑全接口，环回需显式 "127.0.0.1:0"——现有 config 无「监听地址」字段（只有 Port）。
- 环境变量全集（applyEnvOverrides config.go:220-295）：SERVER_PORT、SERVER_MODE、DATABASE_DRIVER、DATABASE_DSN（:237 附近）、CORS_ORIGINS（:241-243，逗号分隔覆盖）、MIGRATIONS_ALLOW_DESTRUCTIVE、TRACE_*、STORAGE_ICON_DIR、BOCHA_*、COMTRADE_API_KEY、FRED_API_KEY；另有 DEMO_READ_ONLY（readonly.go:14）与 LOG_CONSOLE（logging.go:99）。DSN 默认 host=127.0.0.1 … dbname=syntopica port=5432（config.go:152）。
- stdout 协议风险：日志 console handler 默认**不挂**（file.enabled=true 时仅 LOG_CONSOLE=1 才挂，logging.go:58），但 config.go:206 `fmt.Println("Config file not found, using defaults")` 与 :257 TRACE_SAMPLE_RATIO 警告**永远走 stdout**；文件日志关闭时 gin 访问日志也回落 stdout（main.go:52-54 仅在 w!=nil 时重定向）。→ ready 行解析必须「逐行读、只认可解析的 {"event":"ready"}，其余转发日志」，不能假设 stdout 干净。
- CORS（middleware/cors.go:10-43）：全局挂在 main.go:139；OPTIONS 一律 AbortWithStatus(204)（:37-40），ACAO 只在 Origin 命中 CORS.Origins 时设置（默认 ["http://localhost:3000",...]，config.go:159）→ 跨源页面用 application/json 的 POST 会被预检拦（无 ACAO），但**简单请求**（text/plain / 无自定义头）的 POST 会真实执行、只是响应读不到 → /admin/shutdown 必须自己做环回校验（c.ClientIP / RemoteAddr），不能靠 CORS。
- 就绪门现状：无。「读服务前置」= db 连接 + repos + dataenrichment.Init + description-repair 链（main.go:63-97，全在路由前）；StartRuntime 里的 resetStaleStates(:110)/HealSequenceDrift(:118)/孤儿 sweep(:128)/workers(:150)/registry 注册与 StartAll(:368) 均**非读服务前置**，且 handler 侧是懒查：admin/handler/scheduler_handler.go:29-45 lookupScheduler 对 Reg==nil 返回零值 → /api/tasks/status 在 StartRuntime 未跑时 200 + 空集合（红线 8，测试 scheduler_handler_test.go:53-58）；content_completion handler 同样 nil-safe（reader/handler/content_completion_handler.go:213）。但 StartRuntime 内的 content.InitContentCompletionHandler()（runtime.go:250）会复写 completionService 单例 → 后置启动期间请求读到的可能是未设 AI 凭据的实例（功能降级，不 panic）。

**引用**：backend-go/internal/app/static.go:31-35、backend-go/internal/platform/config/config.go:141-243、backend-go/cmd/server/main.go:136-169、backend-go/internal/app/runtime.go:480、backend-go/internal/platform/middleware/cors.go:10-43

<!-- pinned 2026-11-28T02:31:54Z -->

## Rust/Tauri 壳现状与依赖缺口 + error 页 + lab + README

Rust 侧现状（设计要动的面）：
- Cargo.toml:1-12 依赖只有 tauri 2（features 为空 = 未开任何 feature）、tauri-plugin-single-instance 2、serde、serde_json；build-dep tauri-build 2（build.rs 3 行）。
- Cargo.lock **无** tauri-plugin-shell、无 tauri-plugin-process；有 windows-sys 0.61.2 与 0.45.0（均为传递依赖，含 Win32_System_Threading/JobObjects 前需自己在 Cargo.toml 声明并在 lock 里可见同版本）、libc、tokio（传递）、reqwest（传递，未被使用）。→ spawn 子进程 + Job Object 需新增直接依赖：Unix 走 std::process + libc/或读 /proc/<ppid>，Windows 需 windows-sys 的 Win32_System_JobObjects（Job Object kill-on-close）或心跳文件方案。
- tauri.conf.json：bundle.targets 只有 ["nsis"]（:18-20，未含 appimage/deb，Linux 出包需补）、windows.webviewInstallMode downloadBootstrapper、security.csp 里 **connect-src 仅 'ipc:' + 'http://ipc.localhost'**（:13）——注意该 CSP 只作用于本地 ui 页面（error.html），External 页面（http://127.0.0.1:port）由服务端/浏览器默认策略管理，不受此限制。withGlobalTauri:true（:10）已被 error.js 用（window.__TAURI__.core.invoke）。
- capabilities/default.json：permissions 仅 ["core:default"]，windows ["main"] → 新增 shell/process 插件必须同步加 permission，否则 invoke 被拒。
- config.rs：Resolved{url, source}（:36-40）；Source 四态 Arg/Env/File/Default（:18-34）；ENV_VAR = "SYNTOPICA_SERVER_URL"（:8）；DEFAULT_URL = "http://127.0.0.1:5100/"（:9）；优先级 args > env > saved > default（resolve :96-113，非法值逐级下落）；保存位置 data_dir()/shell.json = Windows %LOCALAPPDATA%\Syntopica、其他 ~/.syntopica（:43-56），原子写 tmp+rename（:144-155）；normalize() 限 http/https + 必须有 host + 长度 ≤8KB（:60-79），不支持 query 之外的校验（默认端口 80/443 由 nav.rs 补）。
- nav.rs：probe() 手写 TCP + 裸 HTTP GET（:108-145），https 只测 TCP 连通（:103-106），2xx/3xx = Reachable（classify_status :36-42）；Probe 六态 Reachable/Refused/Timeout/Status(u16)/BadResponse/Invalid（:8-15）；encode() percent-encode unreserved 外全部（:149-160）→ error.html 的 query 由它编码。
- error.html/error.js：只读 target / reason / source 三个 query 参数（error.js:1-7），界面 = 标题「无法连接服务端」+ reason + target 代码块 + 重试 / 修改地址两个按钮（error.html:42-49）+ 隐藏表单（地址输入 + 取消 / 保存并连接，:51-58）+ role=status 的 hint 行；invoke 走 window.__TAURI__.core.invoke（error.js:9-13），重试→probe_server{url}（:18-24），保存→set_server_url{url}（:35-43），带 busy 连点保护。→ sidecar 错误页复用此页只需新增 reason 值（如 sidecar-exit）与「重启 sidecar」按钮 + 新 invoke 命令。
- main.rs 关键锚点：PROBE_TIMEOUT 5s（:15）、WINDOW_LABEL "main"（:16）、probe_server/set_server_url（:23-39）、initial_url() 同步探测后决定 External/App 两分支（:41-55）——本地模式应插在 initial_url 之前或替换该函数；窗口 visible(false)+主题底色+show（:83-95）；Linux 建窗前设 WEBKIT_DISABLE_DMABUF_RENDERER=1（:59-60）；Windows ensure_webview2 走 reg 查询（:104-126）。
- 测试：src/config.rs:157-296 与 src/nav.rs:162-222 是纯单元测试（无 tauri runtime 依赖），README:28 声称 cargo test 可跑；无 tests/ 集成目录、无 spawn 相关测试。
- desktop/lab：仅 shell_sim.py + embeddedpg/（Go 实验台）+ run/*.log；shell_sim.py 三场景（ready/stop/orphan，:44-74）：free_port 随机端口 + SERVER_PORT 注入（:22-26，start_new_session=True 模拟脱离）、wait_health 打 /health 判 200（:29-38）、stop 量 SIGTERM→退出并抓「shutdown steps: …」汇总行（:63-65）、orphan 场景自 SIGKILL 观察残留（:67-74）；**不解析 stdout ready 行**（当前无该协议），也无 /admin/shutdown 调用。
- desktop/README.md：远程模式定位（:6）、地址优先级（:15-21）、开发 cargo run/cargo test（:25-29）、Linux 别把 target 放 /tmp（tmpfs 2~3GB 撑爆，:31-32）、Windows NSIS 出包（:34-44，.msi 只能 Windows 生成，仓库约定「Linux 验证、Windows 出包」）、平台渲染表与 DMABUF 原因（:46-54）、已知限制清单（:56-64，末条明列「未实现：sidecar 本地后端、embedded PG…」）。**Linux arm64 打包注意事项：未找到**（只有 embeddedpg 实验台的 arm64 产物说明 desktop/lab/embeddedpg/README.md:47、iter0-findings.md:62-66）。

**引用**：desktop/shell/Cargo.toml:1-12、desktop/shell/Cargo.lock:4372-4390、desktop/shell/tauri.conf.json、desktop/shell/capabilities/default.json、desktop/shell/src/config.rs:62-113

<!-- pinned 2026-11-28T02:32:16Z -->

## 测试先例：无进程级 spawn 测试，注入缝即验收落点

测试先例（决定本 change 的验收怎么落地）：
- backend-go **没有任何「编译并 spawn server 二进制」的进程级测试**：全仓库 os/exec 只出现在 platform/aihealth/launch_{unix,windows}.go（生产代码拉起 llama）；无 e2e/integration build tag（grep //go:build e2e|integration 零命中）；cmd/server/ 下**没有 _test.go**（只有 main.go）。
- 现有最接近的先例：internal/app/runtime_shutdown_test.go —— 用包级注入缝（httpShutdownTimeout/registryShutdownTimeout/stopWorkersFn/stopRegistryFn/shutdownHTTPStepFn/signalChanFactory/listenAndServeFn，runtime.go:442-481，测试在 :76-106 覆写成 200ms）+ 假 srv（:892 SetupGracefulShutdown(rt, ts.srv)）+ 真实 SIGTERM 双发（:1129）；另有一条**源码文本断言**测试 :1175-1183（require.Contains(mainSrc, "appbootstrap.SetupGracefulShutdown(runtime, srv)")）——说明本仓库接受「读 main.go 源码做结构断言」这种兜底测试风格。
- DB 依赖测试走 internal/platform/testutil（testcontainers-go PG，testutil.go:12,183 `t.Skip("requires Postgres (testcontainers)")`，-short 跳过）；纯单元测试偏好 sqlite/无 DB。scheduler_handler_test.go:53-58 是红线 8「Reg=nil → 200 + 可解析空集合」的现成测试模板。
- SchedulerRegistry：platform/scheduler/registry.go:69-77 StartAll（逐 s.Start，失败只 Errorf 不中断，RLock 下启动 goroutine）、:80-96 StopAll（goroutine 遍历 Stop + 超时丢弃）。StartAll 后 handler 才拿到有内容的 Reg，但接口本身对 nil/空 Map 安全。
- 构建：backend-go/Makefile 只有 instrument/instrument-check 两目标（AST span 织入），**无 build 目标** → sidecar 二进制的编译命令需在 change 里新定（iter0 用的是 `go build ./cmd/server` → ~/.syntopica/bench/server-bin，shell_sim.py:15）。
- Rust：无 tests/ 目录，cargo test 只覆盖 config.rs/nav.rs 的 cfg(test) 单测；`cargo test` 需完整 Tauri 依赖（Linux 要有 webkit2gtk-4.1 / libsoup3 dev 包），且 target 目录别落 /tmp（README:31-32）。

**引用**：backend-go/internal/app/runtime_shutdown_test.go:1093-1183、backend-go/internal/platform/scheduler/registry.go:69-96、backend-go/Makefile:1-13

<!-- pinned 2026-11-28T02:32:16Z -->

## 树莓派 Rust 壳构建环境与依赖取舍（rustup shim 挂起 / cargo-target / 环回 HTTP 不引 reqwest）

树莓派上跑 Rust 壳（desktop/shell）的三个坑与解法（2026-11-28 实测）：① rustup 的 shim（`~/.cargo/bin/cargo` / `rustc`）在本机会挂起（`rustc --version` 10s 不返回，`rustup show active-toolchain` 正常），必须直接用工具链目录 `export PATH="$HOME/.rustup/toolchains/stable-aarch64-unknown-linux-gnu/bin:$PATH"`（cargo 1.99.1 / stable aarch64）；② 编译产物目录用 `CARGO_TARGET_DIR=$HOME/.cache/syntopica/cargo-target`（已有 5.7G 温缓存，debug 二进制 240MB，2026-11-03 建），`/tmp` 是 tmpfs 不可放；cargo 命令加 `-j 2`、绝不并行多个 cargo；③ 依赖取舍：`reqwest 0.13.5` / `libc 0.2.191` / `tokio 1.54.1` 虽都在 `Cargo.lock` 作传递依赖，但把 reqwest 提成直接依赖会改 feature 图、要 tokio 运行时，树莓派冷编译数分钟——S0 关窗的环回 `POST /admin/shutdown` 改用 `std::net::TcpStream` 手写一行 HTTP/1.1（只读状态行），Cargo.toml 仅新增 `libc`（进程组强杀，同版本零下载）。设计 D8 / tasks 2.5 已同步。本机有图形会话（labwc Wayland，`WAYLAND_DISPLAY=wayland-0`，seat0 自 2026-11-27 19:31 在线，`DISPLAY=:0`）：`cargo run` 能弹真实窗口，但没有 xdotool / wtype / wmctrl 这类输入注入工具——关窗、点「重试」这类交互验收必须人在屏幕前；未经用户同意不要在其屏幕上弹窗，无界面能自动验的只有「启动→ready」与「杀壳→sidecar 自尽」（走 lab 脚本）。lab 脚本 `desktop/lab/shell_sim.py` 的 `ready` 场景以后用 `DEMO_READ_ONLY=1` 跑（跳过 StartRuntime，避免与 5100 端口线上后端双调度器抢同一开发库）；其 BIN 固定 `~/.syntopica/bench/server-bin`（现存的还是 2026-10-22 旧二进制，不含生命周期事件，验收前须重新 `go build`）。

**引用**：desktop/shell/Cargo.toml、desktop/shell/Cargo.lock、desktop/lab/shell_sim.py、desktop/README.md

<!-- pinned 2026-11-28T03:29:51Z -->

## Rust 壳本地模式实现结构（sidecar.rs / main.rs，tasks 2.1–2.5）

## 模块分工
- `config.rs:resolve(args, Env, saved) -> Mode{Remote(Resolved)|Local(SidecarSpec{bin,cwd})}`：合法 `--server-url` 最高；否则 `--local`/`SYNTOPICA_LOCAL=1` 进本地（bin=`SYNTOPICA_SIDECAR_BIN` 缺省 exe_dir()/syntopica-server，cwd=`SYNTOPICA_SIDECAR_CWD` 缺省 bin 目录）。`Env` 可注入供单测。
- `sidecar.rs`（不依赖 tauri）：`spawn_local(bin,cwd) -> Sidecar{child: Arc<Mutex<Child>>, events: Receiver<Signal>}`。Unix `process_group(0)`，注入 `SERVER_LISTEN_ADDR=127.0.0.1:0` + `SYNTOPICA_PARENT_PID`，stdout piped / stderr inherit。两条后台线程：A 读 stdout 行 → `parse_event` → `Signal::Event`（非事件 `eprintln!`）；B 每 50ms `try_wait`（短暂持锁）→ `Signal::Exited(code)`。
- 纯状态机 `transition(&mut LoopState, Signal) -> Decision{None|Navigate(url)|Kill|Fail(reason)}`；`exit_reason(state, code)` 三文案：timed_out→"启动超时"；ready→"本地服务已退出"；否则 "启动失败（退出码 N）" / "启动失败（被信号终止）"。
- `shutdown_plan(running, port) -> Nothing | Wait{post_to: Option<u16>}`。

## main.rs 控制流
- `ManagedState{mode, sidecar: Arc<Mutex<Option<SidecarHandle{port,ready,child}>>>, shown: AtomicBool}`。
- `start_sidecar` 线程：spawn → 登记句柄 → `monitor` 循环（就绪前 `recv_timeout(deadline 60s)`，到期 `Timeout`→`Kill`→`recv_timeout(5s)` 等 Exited→失败页）。
- 终态 `fail()`：**先 take 句柄再导航失败页**（失败页「重试」才会重拉）；SHUTTING_DOWN 时跳过。
- `probe_server` 本地：句柄仍在（含未就绪）→ Ok 继续等；None → 重 spawn。`set_server_url` 本地 → Err（不写 shell.json）。
- `run_shutdown`（CloseRequested / ExitRequested 共用，`SHUTTING_DOWN` AtomicBool 防重入）：hide → take 句柄 → 有端口 POST `/admin/shutdown`（5s，失败只日志）→ `wait_timeout(20s)` 否则 `kill_process_group`（已收尸则 no-op，防 pid 回收误杀）→ `app.exit(0)`。`RunEvent::Exit` 兜底强杀残留。
- 单实例回调：`shown=false` 时不揭窗。
- HTTP：`build_http_post` 手写 HTTP/1.1（Host/Content-Type: application/json/Content-Length/Connection: close），`post_json` 只读状态行（复用 `nav::parse_status_line`）。

## 验证
`cargo test -j 2`（toolchain 直连 + CARGO_TARGET_DIR=~/.cache/syntopica/cargo-target）：49 passed / 0 failed / 0 warning；Cargo.lock 仅 +libc 一行。

**引用**：desktop/shell/src/sidecar.rs:spawn_local、desktop/shell/src/sidecar.rs:transition、desktop/shell/src/sidecar.rs:shutdown_plan、desktop/shell/src/main.rs:monitor、desktop/shell/src/main.rs:run_shutdown、desktop/shell/src/config.rs:resolve

<!-- pinned 2026-11-28T04:27:23Z -->

## 桌面壳 R-1/R-8/R-9/R-11 修复后的关停计划与揭窗门

## 关停计划（R-1 / R-8）
- `main.rs::advance()` 在**每步** transition 后调 `sync_handle`（含 `Decision::None`），`Listening` 一到端口即写入 `SidecarHandle.port`（字段只剩 `port` + `child`，`ready` 已删）。
- `run_shutdown`：锁内读 `(running, port, child.clone())` → `shutdown_plan(running, port)`：`Nothing` / `Wait{post_to:Some}` / `AwaitPort`。`AwaitPort` 由 `await_port(slot, PORT_WAIT_TIMEOUT=2s)` 轮询（50ms）解成 `Wait{post_to}`；句柄被 `fail()` 摘掉则提前返回 None。
- 退出等待上限 `exit_wait_timeout(post_to, 20s)`：发过请求等满 20s；没端口只等 `EARLY_EXIT_WAIT_TIMEOUT=5s` 再 `kill_process_group`。
- `next_signal` 只看 `state.ready`（`timed_out` 分支已删）；`transition` 内 `Signal::Timeout` 的 `timed_out` 守卫是纯函数幂等性，保留。
- 测试：`listening_syncs_port_into_handle_before_ready`、`await_port_returns_as_soon_as_port_is_published`、`await_port_gives_up_when_port_never_arrives`、`await_port_stops_once_handle_is_gone`、`shutdown_plan_posts_whenever_port_is_known`、`shutdown_plan_awaits_port_before_listening`。

## 揭窗门（R-9）
- tauri 2.12.5 `WebviewWindowBuilder::on_page_load<F: Fn(WebviewWindow<R>, PageLoadPayload<'_>) + Send + Sync + 'static>`；`payload.event()` 按值返回 `tauri::webview::PageLoadEvent`，`payload.url() -> &Url`。
- **只在 Local 分支注册**（远程模式零变化）。`ShowGate{awaiting: Option<String>}` 在 `reveal_when_loaded` 里于 **navigate 之前**挂上（加载事件在 UI 线程派发，后挂会漏 Finished → 窗口永隐）；`page_loaded(finished, url)` 仅 Finished 且同 origin 才放行一次；`fail()` 先 `cancel()` 再直接 show 失败页；`shown` 已为 true（失败页「重试」）时不挂等待。
- 残余风险：WebKitGTK 上 SPA 加载失败（load-failed，无 Finished）而 sidecar 仍活 → 窗口隐着；未加兜底超时（会重新引入闪屏），留主线程决策。

## R-11
`start_sidecar` 在后台线程内**同一把锁**内完成 `is_some()` 检查 → `spawn_local` → 写句柄；并发 `probe_server` 只有先拿到锁的拉起，spawn 失败句柄保持 None。

**引用**：desktop/shell/src/main.rs:advance、desktop/shell/src/main.rs:run_shutdown、desktop/shell/src/main.rs:await_port、desktop/shell/src/main.rs:ShowGate、desktop/shell/src/main.rs:start_sidecar、desktop/shell/src/sidecar.rs:shutdown_plan、desktop/shell/src/sidecar.rs:exit_wait_timeout

<!-- pinned 2026-11-28T11:14:45Z -->

## 桌面壳揭窗门 + 10s 兜底定时器（R-9 最终形态）

## 揭窗兜底（R-9 续，取代此前「未加兜底超时」的记录）
- `REVEAL_FALLBACK = 10s`。`ShowGate` 加 `generation: u64` 令牌：`awaiting(url) -> token` 每挂一次等待递增；`claim_fallback(token) -> bool` 只在「门还在等这一代」时撤掉等待并接过揭窗权，否则（`Finished` 已到 / `cancel()` / 被新一次等待取代）返回 false。纯逻辑，不依赖时钟。
- `reveal_when_loaded(gate, shown, url, reveal)`：窗口已可见直接返回；否则挂等待并 `spawn_reveal_fallback(gate, shown, token, REVEAL_FALLBACK, reveal)`。**仍在 `navigate` 之前调用**。
- `spawn_reveal_fallback`：`std::thread` 睡满 `timeout` → `claim_fallback` 失败即退 → `shown.swap(true)` 已为 true 即退（失败页已显示 / Finished 刚揭过）→ `eprintln!("[shell] 页面加载完成事件 {timeout:?} 未到，兜底揭窗")` → `reveal()`。时长与动作可注入，返回 `JoinHandle` 供单测 `join` 后断言（无固定 sleep）。生产闭包为 `move || { let _ = window.show(); }`。
- 取消路径全靠状态而非显式取消句柄：`fail()` 已有 `cancel()`；`on_page_load` 的 `page_loaded` 匹配即置 `awaiting=None`；所以没有任何线程需要被 join 或 abort。
- 测试（63 passed）：`show_gate_fallback_claims_only_the_wait_it_was_armed_for`、`reveal_fallback_fires_when_finished_never_arrives`、`reveal_fallback_stays_silent_when_finished_wins`、`reveal_fallback_stays_silent_after_cancel`、`reveal_fallback_stays_silent_once_window_is_shown`；`reveal_when_loaded_arms_only_while_hidden` 改为 Arc + 闭包。负载 5.9 下 6 轮稳定。
- 需实机：WebKitGTK 真实加载失败场景（如 sidecar 存活但 SPA 返回非 HTML / 连接被重置）10s 后窗口出现且终端打出兜底行。

**引用**：desktop/shell/src/main.rs:ShowGate、desktop/shell/src/main.rs:reveal_when_loaded、desktop/shell/src/main.rs:spawn_reveal_fallback、desktop/shell/src/main.rs:REVEAL_FALLBACK

<!-- pinned 2026-11-28T11:22:05Z -->

## RequestShutdown 同步阻塞语义与 degraded 期关停测试写法

`app.RequestShutdown(reason)` 在 `shutdown.once.Do` 内同步阻塞：`started.Store(true)` → `defer close(done)` → `<-initDone` → 读 targets → EmitLifecycle(start) → runShutdownSequence → EmitLifecycle(done)，**整个序列跑完才返回 `shutdown.done`**。因此：
- 任何在 `SetupGracefulShutdown`（关 `initDone`）之前调用它的测试，**不能等它的返回值**（会与 SetupGracefulShutdown 互相等待而死锁——2026-11-28 续做时发现上一子线程留下的 `TestRequestShutdownDuringDegraded` 正是这样挂到 -timeout）。正确写法：先直接取进程级控制器 `shutdown.done`，goroutine 只负责触发；`Eventually(ShutdownRequested)` 证明已进入 once.Do；SetupGracefulShutdown 后再核对返回通道 `== done`。
- 进程级（cmd/server/main_test.go `TestProcessShutdownWhileDegraded`）：POST 200 立即返回，但进程要等 main 跑完**当前阶段**才退出——树莓派上 automigrate 阶段 ~3.7–5s，退出上界需比 ready 后关停（10s）宽（用 30s）。实测 `/health` 在 spawn 后 ~14ms 命中 `stage=automigrate`。
- 进程级测试文件带 `//go:build !windows`（syscall.Kill 在 windows 不存在）；`TestReadinessGate` 断言 `ShutdownRequested()==false`，依赖 `resetShutdownForTest()` 复位，否则 `-count>1` 第 2 轮起必红。

**引用**：backend-go/internal/app/runtime.go:RequestShutdown、backend-go/internal/app/bootstrap_test.go:TestRequestShutdownDuringDegraded、backend-go/cmd/server/main_test.go:TestProcessShutdownWhileDegraded

<!-- pinned 2026-11-28T11:24:51Z -->
