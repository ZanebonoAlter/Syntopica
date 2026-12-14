
## 能力路由九条枚举 + 必填只有两路 + 各能力缺配后果
<!-- goal: G1 -->

能力路由共 9 条 capability（不是文档说的 7 类）：主枚举在 backend-go/internal/platform/airouter/store.go:18-30（summary / topic_tagging / digest_polish / open_notebook / embedding / feed_discovery / ai_detection），另有两条由数据增强域自定义（data_enrichment_news / data_enrichment_analysis，internal/dataenrichment/capability.go:7,11）。前端渲染白名单与文案表在 front/app/features/ai/composables/useAIRoutes.ts（capabilityOrder 9 项、routeLabels、routeDescriptions）。

**必填只有两条，硬编码事实源**：backend-go/internal/platform/aihealth/aihealth.go:70-73 `coreHealthCapabilities = {embedding, topic_tagging}`。缺任一路 → healthy=false → analysispause.IsPaused() 生效（gate.go:52-56）→ 打标/嵌入/翻译/AI判定四个 worker 全停领作业 + 定时任务被 PauseAware 跳过。其余 7 条不参与健康裁决（aihealth.go:63-69 注释明确）。

**各能力缺配后果（写文案用）**：
- embedding：除触发暂停门外，语义搜索整体降级为纯关键词（search/semantic.go:75-82，ErrSemanticSkipped）；标签向量生成失败入退避重试。
- topic_tagging：提取失败直接上抛，文章保持无标签（已废止规则词兜底）；同时**文章翻译搭它的车**（article_translation_service.go，flow 文档明确「不为翻译新增 capability」）——这是用户「翻译没配会怎样」的答案。
- digest_polish：聚类 L2/L3 失败 → **整份日报生成失败**（不是降级）；线程生成失败降级 tag-anchored；要闻失败降级空数组。
- summary：三层兜底到任意 enabled 模型，全无则 ai_configured=false，文章计入 blocked_reasons.ai_unconfigured_count，worker 不处理。
- feed_discovery：显式预检失败（discovery_run_service.go requireCapabilities），run 落 failed + error_code=configuration，零 provider 调用，首页显示「发现引擎没配」。
- open_notebook：页边注问答整轮报错透传；联网搜索失败仅静默降级。
- ai_detection：只影响自己，文章保持「未判定」，补一行 LogLocalFailure 保证审计可见。
- data_enrichment_news：月/年周期归档摘要定时作业失败 → 泳道趋势「月」「年」档无数据。
- data_enrichment_analysis：全是手动触发链路，错误直接 500 透传前端。

**路由没有种子数据**：迁移里无 INSERT INTO ai_routes，路由只在用户 PUT /api/ai/routes/:capability 时 upsert 创建。所以「未配置」= ai_routes 表里没有该 capability 的行。保存校验只有前端一条全局「至少一条非空」（AIRouterCapabilityRoutes.vue:305-311），后端不校验非空（store_vendor.go:119-130，空 = 清空绑定，对应 spec「被摘空的线路允许存在」）。

**没有任何接口返回「哪些 capability 未配置」**：/api/ai/routes 只回已存在的行；/api/ai/health 的 routes[] 只含至少一个可用绑定的已启用路由（aihealth.go:352-378，全空/无绑定 → 无 entry）。缺口只能前端拿 9 项白名单去减。healthy 布尔只代表两路核心，不代表配置齐全。

**引用**：backend-go/internal/platform/aihealth/aihealth.go:60-78、backend-go/internal/platform/airouter/store.go:18-30、front/app/features/ai/composables/useAIRoutes.ts:7-45、backend-go/internal/analysispause/gate.go:52-56

<!-- pinned 2026-12-11T16:39:11Z -->

## embedding 维度：无接口暴露，只能读 DB 存量；换模型无法预知新维度
<!-- goal: G3 -->

用户选择：维度**读 DB 存量**（零 provider 调用），不做真调探测。

**现状：前后端都拿不到维度**。前端类型无任何维度字段（front/app/types/ai.ts 的 AIHealthRoute/AIHealthSnapshot/AIRoute/AIModel/AIVendor 全无）；后端 /api/ai/health（ai_health_handler.go:20-31 DTO）、/api/ai/routes（ai_handler.go:459-503）、/api/ai/vendors 与 /api/ai/models（vendorPayload :70-84 / modelPayload :372-395）均无维度字段；admin/routes.go:18-42 没有维度端点。唯一「后端已下发但前端丢弃」的是 GET /api/preference-profile 的 dimension + model（preference_profile_service.go:417-425，前端 types/discovery.ts:330 未声明）。

**可选数据来源（按代价排序）**：
1. `topic_tag_embeddings` 表有 dimension + model 列（internal/tagmanagement/models/tag_models.go:25-26），写入前用 embedding.Dimension 做一致性校验（core/embedding.go:565-580 SaveEmbedding）。读法：`SELECT dimension, model, count(*) FROM topic_tag_embeddings GROUP BY 1,2 ORDER BY 3 DESC`。**空表（首次打标前）无行**。
2. `ai_embedding_cache.dimensions`（internal/models/ai_models.go:186-194），含 model，反映最近一次真实调用的维度。
3. 真发一次 embedding 请求（auxlabel/auxiliary_label_service.go:162-185 EnsureVectorDimensionOnce 就这么做，但 dim 是**局部变量，用完即丢**，进程内不保存；core/embedding.go:636-648 的 ensuredVectorDims sync.Map 只记「已校正过」未导出）。

**契约红线**：openspec/specs/embedding-dimension-contract/spec.md:11-27 —— 维度以运行时模型输出为唯一真相源；配置表 SHALL NOT 存在指定维度的键；维度 SHALL NOT 出现在任何列类型声明中（DB 列已是裸 vector，历史迁移 unify-vector-column-dimension 把 vector(2560) 统一成裸列）。所以 UI 只能只读展示，禁止新增维度配置项。

**换模型警告的逻辑缺口**：换绑时无法预知新模型维度（要真调才知道），所以警告文案只能是「换了向量模型 → 维度可能变 → 需全量重算」，不能写「从 2560 变成 X」。相关代价：HNSW 索引是 halfvec(N) 表达式内嵌维度（N≤4000，postgres_migrations.go:4578,5277），维度一变索引必须重建，否则召回退化为精确扫描；跨维比较会直接报错；discovery 域重算/粗筛前校验同维同模型，不一致报错阻断该轮。2560 不是代码常量，是当前模型的实际输出。

**引用**：backend-go/internal/tagmanagement/models/tag_models.go:25-26、backend-go/internal/models/ai_models.go:186-194、openspec/specs/embedding-dimension-contract/spec.md:11-27

<!-- pinned 2026-12-11T16:39:27Z -->

## 设置页三区重排：spec R1/R2 硬编码 + 布局契约不涉及 + 混合面板清单
<!-- goal: G2 -->

用户选择：侧栏重排为**三区（内容 / 配置 / 诊断）**，且**混合型面板拆开**（日报生成时刻从定时任务 tab 拆出进配置区；研究数据源的 Key 配置与连通状态卡分开）。

**要改的 spec**：openspec/specs/settings-workspace/spec.md（237 行，## Requirements 下 4 条）。R1（:11）硬写死「导航按四个分组组织（内容管理 / AI 配置 / 数据源与网络 / 运行状态，共 7 个导航项）」+ SHALL NOT 恢复无分组平铺；R2（:25）硬编码组内清单 + 「分组标题 SHALL 不可点击」+ 6 条 scenario（四组 7 项渲染、section+tab URL 定位、旧键重定向、非法 tab 回退 Firecrawl、复合 section 默认子 tab 不跨 section 记忆）。R3（:62）日报生成时刻读写 /api/ai/settings；R4（:76）web-search health 四态。
**该 spec 还有脏章节**：:109 之后挂着 7 个不在 ## Requirements 下的旧式章节（## Capability / ## Navigation / ## Layout / ## Feed Settings / ## AI and Embedding Settings / ## Long Lists / ## Theme and Accessibility / ## Migration），其中 ## Navigation（:113）仍列 8 个旧键含已不存在的 `embedding`，## AI and Embedding Settings（:175）说「能力路由与 Embedding 是独立 section」与实现（只有 ai-providers / capability-routes 两项）不符。

**布局契约不受影响**：docs/reference/standard/frontend/layout.md:16-38 的 page shell 四模式（reader/contained/workspace/split）只管容器宽度与栏数；设置页**不走 AppPageShell**，是自建全高 flex 壳（SettingsWorkspace.vue:104,157-168，侧栏固定 200px，<767.98px 用 AppSidebarDrawer 抽屉）。分组数量/组名/组顺序不改变宽度、栏数、断点、抽屉机制 → 只需改 settings-workspace spec，不动 layout.md。

**要改的测试**：front/app/features/settings/components/SettingsSidebar.test.ts:11-20（7 个 section 的 group 字面量）、:33-34、:48、:74（GROUP_TITLES = ['内容管理','AI 配置','数据源与网络','运行状态']，断言 4 个组标题）。

**当前结构（SettingsWorkspace.vue:31-39 的 sections 元数据是唯一状态源）**：
- 内容管理：feeds（默认落点）/ preferences（只读画像 + 重算）/ margin-notes
- AI 配置：ai-providers → features/ai/components/AIProviderManagement.vue；capability-routes → SettingsSectionCapabilityRoutes.vue（12 行壳，真 UI 在 AIRouterCapabilityRoutes.vue）
- datasources-network（复合 6 tab）：Firecrawl / 博查 / 网页搜索 / RSSHub / 研究数据源 / 出站代理
- runtime-status（复合 3 tab）：AI 健康 / 队列 / 定时任务
混合型面板：SettingsSectionSchedulers.vue（日报生成时刻 HH:MM 配置 + SchedulerStatusPanel 诊断）；SettingsSectionDatasources.vue（Comtrade/FRED Key 配置 + 7 张连通状态卡诊断）；SettingsSectionAiHealth.vue（探测快照 + 降级事件流诊断，中间夹「自动拉起本地模型」开关配置）。
旧键重定向在 legacyRedirects.ts；仍有 3 个入口写旧键 ?section=ai-health|queues（AppHeaderView.vue:36、NotificationPanel.vue:140、TagQueueProgressChip.vue:24），靠运行时重定向兜。

**UI 档位**：ui-impact 必须 major —— openspec/specs/ui-design-workflow/spec.md:13 原文「新增页面、面板、弹窗、导航、多步流程、信息架构或布局模式变化 MUST 声明为 major」。major 需八节 ui-design.md + ui-prototype/ 原型 + 用户明确批准（ui-approval: approved）才能进实现，ui-design-gate 硬拦截实现写入。

**引用**：openspec/specs/settings-workspace/spec.md:11-33、front/app/features/settings/components/SettingsWorkspace.vue:31-39、front/app/features/settings/components/SettingsSidebar.vue:30-42、front/app/features/settings/components/SettingsSidebar.test.ts:11-74、docs/reference/standard/frontend/layout.md:16-38

<!-- pinned 2026-12-11T16:39:27Z -->
