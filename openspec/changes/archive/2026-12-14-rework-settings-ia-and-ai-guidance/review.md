# Review · rework-settings-ia-and-ai-guidance

> 审查方式：全程只读（read / grep / git diff / git show + node_modules 源码核对），**未跑测试 / 构建 / 浏览器**（本机有自动化取证在跑）。判定依据 = 代码推演 + 已有的 `ui-verification/report.md` 实机记录（A-1～A-12 均 pass）。凡只靠代码推演的结论均标「未实测」。
> 审查范围：brief 列出的产品代码 + 文档；工作区里 tracing / `job_log_cleanup` / `platform/config` / `deployment.md` 等无关脏文件未评。

## 结论（一句话）

三份 delta spec 的全部 Scenario 都有实现落点且有行为级测试（不是 `exists()`），红线 2 / 5 / 13 守住，**无阻断项**；有 2 条回归（原生 `<dialog>` 改造带来的退场动效失效、top layer 盖住弹窗内 toast）和 9 条建议，另有 3 条移交 ui-review。

## 阻断（必须修才能归档）

- 未发现（审查范围：后端 embedding-dimension 三层 / AppPageShell / AppDialog / 能力路由全套 / AI 模型页 / 设置壳体与重定向 / 诊断区面板 / 相关测试与文档）。

## 回归（行为与 spec / 既有语义不一致）

### R-1 2026-12-14【Medium】AppDialog 关闭动效失效：`@vue:before-unmount` 先 `dialog.close()`，元素立刻 `display:none`，退场过渡永远看不见

- **状态**：待处理
- **位置**：`front/app/components/ui/AppDialog.vue:122`（`@vue:before-unmount="closeDialog"`）→ `:87-99`（`closeDialog` 内 `:94 dialog.close()`）；死掉的样式 `:221-229`（`.dialog-leave-active` / `.dialog-leave-to`）
- **问题**：Vue 3.5.26 的 `unmount()` 先调 `onVnodeBeforeUnmount`，之后才 `remove(vnode)`（Transition 的 leave 在这里）。所以 `closeDialog()` 一跑，`[open]` 属性没了，UA 样式 `dialog:not([open]) { display: none }` 立即生效，`::backdrop` 同步消失；接着 leave 过渡在一个不可见元素上进行——`transitionend` 不会触发，Vue 等到超时（约 200ms）才移除节点，但用户看到的是「瞬间消失」。旧实现是 overlay div 的 `opacity` 退场（`--duration-base`），现在点关闭 / Esc / 点遮罩三条路径都失去了退场。design D10 只说了「对外 API 与尺寸档不变」，没把这个视觉变化列进 Risks。
- **证据**：`node_modules/.pnpm/@vue+runtime-core@3.5.26/.../runtime-core.cjs.js` 的 `unmount`：`invokeVNodeHook(vnodeHook /* onVnodeBeforeUnmount */)` 位于 `if (doRemove) remove(vnode)` 之前；`AppDialog.vue:87-99` 在 before-unmount 钩子里同步 `dialog.close()`。**未实测**（实机一开一关即可复核：关闭时应有 200ms 的缩放+淡出）。
- **建议**：退场期间保持 `open`：`closeDialog` 里只做登记清理与焦点归还，把 `dialog.close()` 挪到 `@vue:unmounted`（元素脱离文档时浏览器也会自动摘掉 top layer 条目，不调也安全）；同时给 `::backdrop` 补 `.dialog-leave-active::backdrop { opacity: 0; transition: opacity var(--duration-base) ease-in }`，让遮罩跟着淡出。修完请 ui-review 在实机确认进出场都在。

### R-2 2026-12-14【Medium】原生 modal `<dialog>` 进 top layer 后，弹窗内触发的全局 toast 被 `::backdrop` 压住

- **状态**：待处理
- **位置**：`front/app/components/ui/AppDialog.vue:77-85`（`showModal()`）与 `:144-147`（`::backdrop` = `--color-bg-overlay` + `blur(4px)`）；受害点 `front/app/features/tags/components/DailyReportGenerateDialog.vue:126`（生成失败 `notify.error(...)` 且对话框不关，注释写明「用户需要看到具体原因」）；`front/app/components/common/NotifyContainer.vue:28`（`zIndex: Z_INDEX.toast` = 9999）
- **问题**：top layer 不看 z-index。toast 容器是 body 下的普通定位元素，必然画在 `::backdrop` 之下——被 40%（浅色）/ 75%（深色）的暗色遮罩加 4px 模糊盖住。旧实现遮罩 z=1000 < toast 9999，toast 在遮罩之上；现在「日报生成失败：超窗 / 409 闸占用」这类原因用户基本读不到。design.md Risks 只列了 AppPageShell 既有使用者，没列 D10 对 toast 层级的波及。
- **证据**：HTML top layer 语义（top layer 内按加入顺序排，z-index 不参与）；`main.css:193/329` 两套主题的 `--color-bg-overlay` 都带不透明度；`layout-contract.ts:46` 注释「toast 是顶档，嵌套浮层不得越过它」——top layer 把这条契约架空了。**未实测**。
- **建议**：首选把弹窗内的失败反馈改为弹窗内联（行内错误 / `AppSaveStatus`），`DailyReportGenerateDialog` 这一处同步改；若坚持 toast，则 `NotifyContainer` 根节点加 `popover="manual"` + 挂载时 `showPopover()` 进 top layer，并在每次新 toast 出现时 `hidePopover()+showPopover()` 重新置顶（否则早于对话框加入的容器仍在其下）。二选一后把结论补进 design.md Risks。

## 建议（不阻断）

### R-3 2026-12-14【Low】AppDialog 注释「冒泡到 document 才处理，给下拉先消费 Esc」对 reka-ui 浮层不成立

- **状态**：待处理
- **位置**：`front/app/components/ui/AppDialog.vue:69-75`；对照 `node_modules/reka-ui/dist/DismissableLayer/DismissableLayer.js:70`（`onKeyStroke("Escape", …)`）与 `@vueuse/core` 的 `onKeyStroke`（默认 target = `window`，冒泡阶段）
- **问题**：事件顺序是 元素 → … → `document`（AppDialog）→ `window`（reka）。AppDialog 的 document 监听先于 reka 的 window 监听执行，`event.defaultPrevented` 此时恒为 false，于是弹窗先关、下拉再关——两者同关。只有「元素级 `stopPropagation`」那条路径（`AppDialog.test.ts`「内层已消耗的 Esc 不关闭弹窗」）是真生效的。旧实现同样挂 document，属既有行为、不是本 change 的回归，但新注释把它写成了已解决。
- **证据**：vueuse `useEventListener(...args)`：`el.addEventListener(event, listener, options)`，`onKeyStroke` 传入 `passive=false` → 非 capture。**未实测**。
- **建议**：`onKeydown` 改 capture 监听 + 把关闭动作放进微任务，等 window 层处理完再判断是否仍需关闭（并让 `AppSelect` / `AppPopover` 外壳在 `escapeKeyDown` 时 `preventDefault()`，给上层一个明确信号）；或至少把注释改成实情，别让后人以为弹窗内下拉的 Esc 已经隔离。

### R-4 2026-12-14【Low】AppDrawer 的「上层有对话框就不关」守卫恒假（`offsetParent` 对 `position: fixed` 元素为 null）

- **状态**：待处理
- **位置**：`front/app/components/ui/AppDrawer.vue:82-87`（`.some((el) => el.offsetParent !== null)`）
- **问题**：modal `<dialog>` 的 UA 样式是 `position: fixed`，Chrome 下 `offsetParent` 恒为 `null` → `stacked` 永远 false → 抽屉上叠着 AppDialog 时按 Esc，抽屉会和对话框一起关（丢表单）。旧 overlay div 也是 `position: fixed`，所以是既有缺陷；本 change 把内胆换成原生 `<dialog>` 正是顺手修的时机。
- **证据**：CSSOM View `offsetParent`：`position: fixed` 返回 null（Firefox 返回 body）。**未实测**。
- **建议**：改成 `Array.from(document.querySelectorAll('dialog.app-dialog')).some(d => d.open)`。

### R-5 2026-12-14【Low】`routes.go` 直连 `handler.GetEmbeddingDimension`，与同文件其余 handler 都走 `wire.go` re-export 的口径不一致

- **状态**：待处理
- **位置**：`backend-go/internal/admin/routes.go:28`；对照 `backend-go/internal/admin/wire.go:37-49`
- **问题**：`package-layout.md` 明文允许 `routes.go` import `handler/`，所以不违规；但本文件另外 20 个 handler 全部经 `wire.go`，多出来的一条是口径分叉。
- **证据**：`git diff -- backend-go/internal/admin/routes.go`：唯一新增 import `syntopica-backend/internal/admin/handler`。
- **建议**：`wire.go` 补 `GetEmbeddingDimension = handler.GetEmbeddingDimension`，`routes.go` 去掉直接 import。

### R-6 2026-12-14【Low】维度聚合 SQL 零测试，且用裸表名读 tagmanagement 域独占表

- **状态**：待处理
- **位置**：`backend-go/internal/admin/repository/embedding_dimension.go:12-24`（`:14 Table("topic_tag_embeddings")`）；`backend-go/internal/admin/handler/embedding_dimension_test.go:13-18`（stub reader 恒返回 `nil` error）
- **问题**：① repository 层 SQL（空表 / `dimension IS NULL` / 平局排序 `COUNT(*) DESC, dimension ASC, model ASC` / DB 错误）没有任何真库测试，handler 的 500 路径也没测；② `topic_tag_embeddings` 的模型在 `tagmanagement/models/tag_models.go:20`（单域独占），admin 用裸字符串读它绕过了 depguard，表名 / 列名改动没有编译期保护。design D7 选 admin 落点可以接受，但至少要有测试兜底。
- **证据**：`package-layout.md`「Domain 三层结构」+ `openspec/specs/backend-package-boundaries/spec.md:13`（跨域只走 root 门面）；handler 测试只覆盖 dominant / empty 两例。
- **建议**：补一条 repository 测试（sqlite 或一次性 pg 容器）覆盖空表、NULL 维度行、两组同数时的确定性排序、DB 错误；handler 补 error → 500 用例。

### R-7 2026-12-14【Low】`COUNT(*) AS rows`：`ROWS` 是 PostgreSQL 保留字，只靠 PG 15+ 的 bare-label 语法才能当别名

- **状态**：待处理
- **位置**：`backend-go/internal/admin/repository/embedding_dimension.go:15`
- **问题**：仓库镜像是 `pgvector/pgvector:pg18-trixie`（`docker-compose.pg.yml:3`），`report.md` A-9 回读 `2560 / qwen3-embedding / 3` 证明在 pg18 上能跑；换 PG ≤14 或别的库这条 SQL 直接语法错，而测试又是 stub reader，红了也不知道。
- **证据**：PostgreSQL 词法表 `ROWS = RESERVED_KEYWORD`（PG15 起允许作 bare label）。
- **建议**：别名改 `row_count`，与 R-6 的真库测试一起落。

### R-8 2026-12-14【Low】新端点是 `/api/ai/*` 里唯一不穿 `{success,data}` 信封的，前端只能绕开 `apiClient` 用裸 `$fetch`

- **状态**：待处理
- **位置**：`backend-go/internal/admin/handler/embedding_dimension.go:29-31`（成功裸对象）vs `:21-24`（失败 `{"success":false,"error":…}`）；`backend-go/internal/admin/handler/ai_handler.go:22`（D7 约定「响应统一 {"success":true,"data":...}」）；`front/app/api/aiAdmin.ts:110-121`（`$fetch` + 统一吞成「向量维度查询失败」）
- **问题**：同一端点成功 / 失败两套信封；走 `$fetch` 顺带丢了 `apiClient` 的 `traceparent` 头（`client.ts:13-17`）和后端错误文案。已文档化（`api/ai-admin.md:186-200`）、消费方正确、测试覆盖，所以不阻断。
- **证据**：`aiAdmin.ts:110` 注释自述「不能用只读取响应 data 字段的 apiClient.get」。
- **建议**：端点改回标准信封（`data` 放维度对象），前端换回 `apiClient.get`；或至少 `catch` 里透传状态码 / 文案。

### R-9 2026-12-14【Low】已删组件 / 旧行为的陈旧引用没清干净

- **状态**：待处理
- **位置**：`docs/reference/architecture/frontend.md:130`、`docs/reference/architecture/ui-navigation.md:102`（仍写 `SchedulerStatusPanel.vue`）；`docs/reference/flow/scheduler.md:3`（doc-impact-applies 仍列该文件）；`flow/scheduler.md:126`、`flow/research-data-sources.md:60`（变更溯源写 12-12）vs `flow/ai-summary.md:129`（写 12-14）；`front/app/features/settings/components/DegradationPanel.vue:18`（「并脉冲高亮」）；`front/app/features/ai/components/AIProviderManagement.vue:6`（「导航零变化」）
- **问题**：`SchedulerStatusPanel.vue` 已删（`git grep` 仅剩文档与归档引用）；同一 change 在三份 flow 里出现两个日期。
- **证据**：见位置；`primitives-contract.test.ts:102` 已把它从 PILOT_FILES 摘掉，但 architecture 活文档没跟。
- **建议**：归档前 `doc-impact.sh verify` 顺手改这两份 architecture 文档与三处日期 / 注释。

### R-10 2026-12-14【Low】跨文件文案表与提示方式的小分叉

- **状态**：待处理
- **位置**：`front/app/features/settings/components/SettingsSectionAiHealth.vue:19-28`（自带 5 条 `capabilityLabels`）vs `front/app/features/settings/components/DegradationPanel.vue:30`（已用 `routeLabels`）；`front/app/composables/useOnboarding.ts:156`（「含日报生成时刻」）；`front/app/features/settings/components/SettingsSectionSchedulers.vue`（不再展示 `schedule_time`）；`front/app/features/ai/components/CapabilitySwimlane.vue:95,98`（原生 `title=` 做扇出 / 错误码提示）
- **问题**：① AI 健康表里 `open_notebook` / `ai_detection` / `data_enrichment_*` 行只能显示英文 key；② 引导文案仍说日报时刻在运行状态；③ 调度器状态 tab 比旧面板少了一行「定时 HH:MM」只读信息（D5 只要求只读，不要求删）；④ 旧测试「降级内嵌标注（FB-5）」删掉后，组件级徽章 `.failed / .failure / .takeover / .health` 没有渲染断言了，只剩 `useRouteHealth.test.ts` 覆盖计算。
- **证据**：`git diff -- SettingsSectionAiHealth.vue` 未动 `capabilityLabels`；`git show HEAD:…AIRouterCapabilityRoutes.test.ts` 的 18 条旧用例里「降级内嵌标注（FB-5）」无对应新用例。
- **建议**：① 改用 `routeLabels`；② 改文案；③ 补回只读时刻行；④ 给 `CapabilityDetail` / `CapabilitySwimlane` 补一条徽章渲染断言。

### R-11 2026-12-14【Low】嵌套全高 shell 靠 flex 压回容器高，layout.md 没写这一句

- **状态**：待处理
- **位置**：`front/app/components/ui/AppPageShell.vue:73-77`（`height: calc(100dvh - var(--shell-header-offset, 0px))`）；`front/app/features/ai/components/AIRouterCapabilityRoutes.vue:243-249`（`.routes-split { flex: 1; min-height: 0 }`）；`docs/reference/standard/frontend/layout.md:31`
- **问题**：内层 shell 继承外层的 `--shell-header-offset`（64px），算出来的 `height` 其实是错的，全靠它是列向 flex 的 `flex: 1` 项被压回容器高；`layout.md`「嵌套时父容器需有确定的可用高度」没说内层要用 flex / `min-height: 0` 或重置 offset。行为正确（已编译核对 `:deep()` 选择器与 DOM 对得上），只是下一个人照文档用容易踩。
- **证据**：`.settings-shell { --shell-header-offset: var(--settings-header-height) }`（`SettingsWorkspace.vue:159`）经自定义属性继承到内层。
- **建议**：layout.md 那句补成「内层须是父 flex 容器的 `flex:1; min-height:0` 项，或在 `:deep()` 里重置 `--shell-header-offset: 0px`」。

## 移交（判定归 ui-review，此处只记位置与现象）

- 窄屏「返回能力列表」（`AIRouterCapabilityRoutes.vue:196`）后 URL 仍带 `capability=`，刷新会回到详情——是否符合「列表 ↔ 详情互斥」的预期请 ui-review 定。
- R-1 的退场动效、确认框与后果块的「警示 / 中性」权重是否肉眼可区分——请实机看。
- `CapabilitySwimlane.vue:95,98` 的原生 `title=` 提示（code-style §12「悬浮提示 MUST 用 AppTooltip」是否适用于非图标元素，请 ui-review 定）。

## 契约兑现对照表

判定词：兑现 / 部分 / 未兑现。「测试」列写的是**行为级**断言所在的用例名；标「report A-N」的另有 `ui-verification/report.md` 实机记录。

### specs/settings-workspace

| Scenario（spec） | 实现落点 file:symbol | 测试 | 判定 |
| --- | --- | --- | --- |
| 设置入口进入工作区（全高 split、三区导航、非弹窗、页面不滚） | `SettingsWorkspace.vue:133-149`（`AppPageShell as="main" mode="split" full-height`，aside=SettingsSidebar，main=`.settings-content`）；`AppPageShell.vue:73-85`（`is-full-height` 高度 + 双栏 `overflow-y:auto`） | `SettingsWorkspace.test`「全高 split 承载三区」；`AppPageShell.test`「仅显式开启的 split 使用全高双栏」；report A-1（页面无纵向滚动条） | 兑现 |
| URL 定位设置分区（section / tab / capability） | `SettingsWorkspace.vue:87-96 navigateSection`；tab 由 `SettingsSectionDatasourcesNetwork.vue:57-59` / `SettingsSectionRuntimeStatus.vue:43-45` 承载；capability 由 `AIRouterCapabilityRoutes.vue:43-46 replaceSelection` | `SettingsWorkspace.test`「切换 section 清除 tab 但保留 capability」等 | 兑现 |
| 分组导航渲染（内容 / 配置 / 诊断，3 区 8 项，标题不可点击） | `SettingsWorkspace.vue:42-51 sections[].zone`；`SettingsSidebar.vue:24-28,41`（`<p aria-hidden>`） | `SettingsSidebar.test`「渲染 3 个分组标题与全部 8 个导航项」「分组标题不可点击」 | 兑现 |
| 复合 section 子 tab 切换与 URL 承载（`section=datasources-network&tab=proxy`） | `SettingsSectionDatasourcesNetwork.vue:57-59 selectTab` | `SettingsSectionDatasourcesNetwork.test`「切到出站代理…」 | 兑现 |
| 旧 section 键深链重定向（proxy / firecrawl / bocha / rsshub / ai-health / queues / schedulers） | `legacyRedirects.ts:12-23 LEGACY_SECTION_REDIRECT`；`SettingsWorkspace.vue:62-76 redirect` | `SettingsWorkspace.test` `LEGACY_CASES` 9 条逐项 | 兑现 |
| 已下线面板的旧键重定向到替代 tab（section=searxng / tab=searxng；非本分区不触发） | `legacyRedirects.ts:16,25-28 LEGACY_TAB_REDIRECT`；`SettingsWorkspace.vue:66-69`（限定 `section === 'datasources-network'`） | `SettingsWorkspace.test`「旧子 tab 深链 …searxng → web-search」「非数据源分区的 searxng tab 不触发重定向」 | 兑现 |
| 非法 tab 值回退并清除非法参数 | `SettingsSectionDatasourcesNetwork.vue:40-53`（watch → `tab: undefined`）；`SettingsSectionRuntimeStatus.vue:33-39` | 各自 test「非法 tab 值回默认…」 | 兑现 |
| 复合 section 进入默认子 tab（Firecrawl / AI 健康，不跨 section 记忆） | 两复合 section 的 `activeTab` 只读 URL `tab`（`…DatasourcesNetwork.vue:33-37` / `…RuntimeStatus.vue:27-30`） | `…DatasourcesNetwork.test`「默认落 Firecrawl」；`…RuntimeStatus.test`「默认落 AI 健康」 | 兑现 |
| 日报生成时刻显示真实值 / 保存后生效 | `SettingsSectionScheduleSettings.vue:25-35`（GET `/ai/settings`）、`:38-50`（POST） | `SettingsSectionSchedulers.test`「定时与自动化加载真实日报生成时刻」「saves an edited time…」；report A-10（回读 21:00） | 兑现（「后端日志无 404」本审查未实测，以 A-10 回读佐证） |
| 诊断面板内无可编辑配置控件（调度器执行除外） | `SettingsSectionAiHealth.vue`（已删 AppToggle）；`SettingsSectionSchedulers.vue`（只读 + 执行）；`SettingsSectionDatasourceStatus.vue`（状态 + 测试连通） | `SettingsSectionRuntimeStatus.test`「诊断面板无可编辑配置控件…」（raw 源码正则）；`SettingsSectionAiHealth.test`「不含自动拉起开关」；report A-10（四 tab 计数 0、保留 7 个「执行」） | 兑现 |
| 自动拉起开关位于 AI 模型页 | `AIProviderManagement.vue:239-256`（AppToggle + PUT `/ai/health/auto-start-models`） | `AIProviderManagement.test`「AI 模型页读取自动拉起设置，切换后调用 PUT」「保存失败时回滚」；report A-9 | 兑现 |
| 研究数据源配置与状态分离 | `SettingsSectionDatasources.vue`（仅 Key）；`SettingsSectionDatasourceStatus.vue`（仅状态卡 + 测试连通） | `SettingsSectionDatasources.test`「数据驱动渲染七张源卡…（无 input/switch）」「FRED key 管理块…不出现测试连通」 | 兑现 |
| 研究数据源旧键重定向到诊断区（`section=datasources` / `tab=datasources`） | `legacyRedirects.ts:18,26-28`；`SettingsWorkspace.vue:62-76` | `SettingsWorkspace.test`「研究数据源旧 tab 跳到诊断区并保留 capability」 | 兑现 |
| 配置区新增定时与自动化 section（深链直达） | `SettingsWorkspace.vue:29`（SectionKey）、`:49`（meta） | `SettingsWorkspace.test`「全高 split 承载三区，定时与自动化可深链直达」 | 兑现 |

### specs/ai-capability-routing

| Scenario（spec） | 实现落点 file:symbol | 测试 | 判定 |
| --- | --- | --- | --- |
| 九条能力均有供血说明 | `useAIRoutes.ts:59-69 routeDescriptions`；`CapabilityDetail.vue:33-36` | `AIRouterCapabilityRoutes.test`「九条能力均有供血说明；供血文案与后端实际调用方一致」 | 兑现 |
| 供血文案与后端实际调用方一致（含主题提取含翻译 / AI 判定 / 新闻总结 / 日报润色四条专项） | `routeDescriptions` 文案 | 同上 + `useAIRoutes.test`「关键分工文案与真实供血一致…」 | 兑现（抽查：`feed_discovery` ↔ `discovery_run_service.go:144,228 requireCapabilities`；`ai_detection` 独立队列 ↔ `ai-summary.md` 约束 3；`topic_tagging` 翻译 ↔ 约束 2；`digest_polish` 不在 `aihealth.go:74-77 coreHealthCapabilities`；未逐条读完 9 个调用方源码） |
| 未收录能力不渲染空说明行 | `CapabilityDetail.vue:33`（`v-if="routeDescriptions[capability]"`） | 「未收录能力不渲染空说明行」 | 兑现 |
| 主从分栏渲染（九条不平铺） | `AIRouterCapabilityRoutes.vue:170-210`（嵌套 `AppPageShell as="section" mode="split" full-height :gutter="0"`，左 `nav` 三档，右 `CapabilityDetail`） | 「主从分栏渲染；页面无常驻模型池条」；report A-2 | 兑现 |
| 列表项显示配置状态（已配 N / 未配置，常驻标记） | `CapabilityListItem.vue:14-24`（`.state` / `.empty`）、`:43-52`（`:has(.empty)::before` 竖线） | 「列表项显示配置状态；已配置时不渲染后果」 | 兑现 |
| 三档分组呈现 / 必填与关键档文案区分 | `useAIRoutes.ts:21-28 routeTiers` | 「三档分组呈现；必填与关键档文案区分」 | 兑现 |
| 未配置时渲染后果 / 已配置不渲染 / 权重可区分 / 未配置不阻断保存 | `CapabilityDetail.vue:38-46`（`v-if="!chain.length && …"`，`data-tone`）；`AIRouterCapabilityRoutes.vue:112-120 requestSave`（不拦） | 「未配置时渲染后果；必填与可选的呈现权重可区分」「未配置不阻断保存」；report A-6 / A-7 | 兑现（「视觉权重可区分」的肉眼判定归 ui-review） |
| 路由配置以点选为主（点选添加 / 上移下移移除 / 不可选标明原因） | `ModelPoolStrip.vue:20-32`（`:25` reason「已在链中 / 不收该类型」）；`CapabilitySwimlane.vue:25-42 add / move`、模板 `:108-130` | 「点选添加模型；不可选模型标明原因」「点选调整顺序与移除；保存保留绑定级思考档」「拖拽候选到链尾、链内调序」；report A-4 / A-5 | 兑现 |
| 模型池收进详情区（无常驻池条） | `ModelPoolStrip.vue` 经 `RouteModelPopover.vue`（`popover="auto"` + `popovertarget` + anchor positioning） | 「主从分栏渲染；页面无常驻模型池条」 | 兑现 |
| 选中能力可由 URL 承载 / 非法值回退首项 / 定位深链改为选中 | `AIRouterCapabilityRoutes.vue:35-46`（读 `capability ?? focus_capability`，非法回 `routeTiers[0]`，`focus` 存在则 replace 掉） | 「选中态可还原」「非法值回退首项」「定位深链改为选中」；report A-3 | 兑现 |
| 更换向量模型弹出确认 / 取消确认不写入 / 清空向量绑定不弹确认 | `AIRouterCapabilityRoutes.vue:112-120`（`dirty('embedding') && after.length > 0`）、`:122-127 cancelSwap`（草稿回退到 `saved.embedding`）、`:212-226`（AppDialog md + 三条后果 `:217-221`） | 「更换向量模型弹出确认」「取消确认不写入，回退向量草稿但保留其他修改」「清空向量绑定不弹确认，即使所有能力都为空」「向量链仅重排也确认；保存失败回退并支持重试」「后续能力写入失败时不重复提交已成功的向量换绑」；report A-8 | 兑现（brief 点名的「部分失败后的重试不重放已成功换绑」：`saveRoutes :150 saved[cap] = bindings` + `requestSave` 只走 `dirty`，用例断言调用序列 `['embedding','topic_tagging','topic_tagging']`） |

### specs/embedding-dimension-visibility（含 `embedding-dimension-contract`）

| Scenario（spec） | 实现落点 file:symbol | 测试 | 判定 |
| --- | --- | --- | --- |
| 返回存量维度（主导维度 / 来源模型 / 行数） | `repository/embedding_dimension.go:12-24 DominantEmbeddingDimension`（`GROUP BY dimension, model ORDER BY COUNT(*) DESC, …`）；`handler/embedding_dimension.go:29-31` | `embedding_dimension_test.go`「dominant」；report A-9（2560 / qwen3-embedding / 3） | 兑现（SQL 本身无真库测试，见 R-6） |
| 存量为空时返回无存量状态（200，非错误） | `repository :20-22`（`RowsAffected == 0 → nil, nil`）；`handler :25-28` | 「empty」；report A-9 | 兑现 |
| 查询不触发模型调用 | handler 只 import `repository`，无 airouter / provider 调用 | 无自动化断言（import 图可静态证明） | 兑现 |
| 维度可见（数值 / 来源模型 / 只读说明） | `EmbeddingDimension.vue:36-42` | `AIProviderManagement.test`「维度加载显示骨架，成功后只读展示…」；report A-9 | 兑现 |
| 存量为空时显示空态 | `EmbeddingDimension.vue:35` | 「存量为空时显示尚未产生向量，不显示错误或重试」 | 兑现 |
| 查询失败不阻塞页面（不可用说明 + 重试） | `EmbeddingDimension.vue:10-17,27-30`（独立状态 ref） | 「维度查询失败仍可切换自动拉起，就地重试只重查维度」 | 兑现 |
| 无维度配置入口 | 块内无 input / select / slider；`types/ai.ts:161-166` 只加响应类型 | 同上用例 `find('input, select, textarea, button, [role="slider]…').exists() === false` | 兑现 |
| 换绑时出现重算提示 / 提示不声称具体维度 / 提示说明不一致的后果 | `AIRouterCapabilityRoutes.vue:217-221`（三条 li） | 「更换向量模型弹出确认」（含 `not.toMatch(/\d/)`、「首次调用前无法预知」「写入会被拒绝」「重建」「精确扫描」） | 兑现 |
| `embedding-dimension-contract`：配置表不持有维度键 | 仓库 diff 无 schema / 配置键改动（只读接口） | — | 兑现 |

### 红线（ai-summary / scheduler）

| 红线 | 落点 | 判定 |
| --- | --- | --- |
| ai-summary 2：capability 枚举不改 | `useAIRoutes.ts:8-18 routeLabels` 仍是九条（路由层七类 + 数据增强两条），后端 `airouter` 常量未动 | 兑现 |
| ai-summary 5：stale / 未启用模型不进绑定候选 | `AIRouterCapabilityRoutes.vue:207`（`:models="models.usableModels.value"`，`useAIModels.ts:39` 只留 `usable === true`）；`CapabilitySwimlane.vue:25-28 add()` 二次校验 `model.usable` | 「点选添加模型；不可选模型标明原因」（`[data-model="4"], [data-model="6"]` 不存在） | 兑现 |
| ai-summary 13：embedding 路由只接 embedding 模型 | `ModelPoolStrip.vue:25`（`不收该类型` 置灰）；`CapabilitySwimlane.vue:25-28`（`model_kind !== kind` 直接 return）；`ThinkingLevelSelect` 对 embedding 不渲染（`CapabilitySwimlane.vue:105`） | 同上（`[data-model="3"]` disabled + 「不收该类型」）；「更换向量模型弹出确认」（`.chain [data-level]` 不存在） | 兑现 |
| scheduler 3：trigger 成败按 `accepted` 判定 | `useSchedulerStatus.ts:51`（未改，沿用 `data?.accepted === true`）；`SettingsSectionSchedulers.vue:112-116` 按 `accepted` 上色 | `SettingsSectionSchedulers.test`「调度器状态只读，保留执行按钮」（未改语义） | 兑现（本 change 未触碰该逻辑） |
| `package-layout.md` 三层结构 | handler 在 `handler/`、数据访问在 `repository/`、路由在根 `routes.go`（见 R-5 的口径建议） | — | 兑现 |
| `code-style.md` §12：裸控件 / 字面量层级 / 时长 | 新增与改动的 21 个前端文件：裸 `<button>` 0（AppDialog 自带 1 处为存量）、裸 `<select>` 0、字面量 z-index 0、`transition-all` 0；`primitives-contract` 基线 429→413，本审查实数 `front/app` 现存裸 `<button>` = 413，一致；`SchedulerStatusPanel.vue` 从 PILOT_FILES 摘除是因为文件已删，不是加豁免 | `primitives-contract.test.ts`（门禁已跑） | 兑现 |
| `SectionDrawer.test.ts` 关 transition-stub 的理由 | VTU 2.4.6 默认 `stubs.transition: true`，`createStub` 渲染 `<transition-stub>` 包一层（`vue-test-utils.cjs.js` `createStub` → `tag = hyphenate(name) + '-stub'`）；`AppDrawer.vue:128` 自 096b24b8 起用 `<Transition>`，`:scope > [data-testid]` 这条「Teleport 到 body」断言就断了。关 stub 后是真 `<Transition>`，且 `:css="animating"` 在未传 `animated` 时为 false，不依赖 transitionend | `SectionDrawer.test`「浮层展示锚：Teleport 到 body…」 | 理由成立 |

### 四处一致性（section key / tab key / URL 参数 / 文档）

| 概念 | spec | design | 实现 | 文档 | 判定 |
| --- | --- | --- | --- | --- | --- |
| AI 模型 section 键 | 未写键名 | `ai-providers(别名 ai-models)` | `SettingsWorkspace.vue:46` + `:78` 别名 | `ai-summary.md:81`「配置区「AI 模型」」 | 一致（brief 已声明的接受差异） |
| 数据源与网络六个 tab 键 / 顺序 | Firecrawl / 博查 / 网页搜索 / RSSHub / 出站代理 / 研究数据源 | 同 | `SettingsSectionDatasourcesNetwork.vue:21-28`（`firecrawl / bocha / web-search / rsshub / proxy / research-data-sources`） | `research-data-sources.md:55` | 一致（brief 已声明的研究数据源键） |
| 运行状态四个 tab 键 | AI 健康 / 队列 / 调度器状态 / 数据源连通状态 | 同 | `SettingsSectionRuntimeStatus.vue:17-22`（`ai-health / queues / schedulers / datasource-status`） | `scheduler.md:123`、`research-data-sources.md:55` | 一致 |
| 旧键重定向表 | 9 键 + `tab=searxng` / `tab=datasources` 仅本分区 | `LEGACY_SECTION` / `LEGACY_TAB` 同 | `legacyRedirects.ts:12-28` | `scheduler.md:123`（schedulers / 定时）、`research-data-sources.md:55` | 一致 |
| `capability` / `focus_capability` | 选中态 URL 化，`focus_capability` 改选中 | `onEnter` 伪代码 | 产出方 `SettingsSectionAiHealth.vue:62-64`；消费方 `AIRouterCapabilityRoutes.vue:35-46` | `ai-summary.md:21` | 一致（`DegradationPanel.vue:18` 注释陈旧，见 R-9） |
| `EmbeddingDimensionInfo` 字段 | `empty / dimension / model / rows` | 同 | handler JSON ↔ `types/ai.ts:161-166` ↔ `aiAdmin.ts:110-121` | `api/ai-admin.md:186-200` | 一致 |
| 全高 split 的描述 | — | D1 | `AppPageShell.vue:73-85` | `layout.md:31` | 一致 |
| 嵌套全高 shell | — | D2 | 内层继承外层 `--shell-header-offset`，高度靠 `.routes-split { flex: 1; min-height: 0 }` 压回容器（`AIRouterCapabilityRoutes.vue:243-249`） | `layout.md:31`「嵌套时父容器需有确定的可用高度」 | 部分（行为正确，文档少一句，见 R-11） |

### 「写了但没生效」专项核查（brief 重点 2）

| 检查点 | 结论 |
| --- | --- |
| `AppPageShell.fullHeight` 只在 split 生效 | 生效：class 与 `paneClass` 都带 `mode === 'split' && fullHeight` 条件（`AppPageShell.vue:32,47`），test「切换模式后不影响宽度契约」覆盖 |
| `--shell-header-offset` 谁提供 / 是否对齐视口底 | `SettingsWorkspace.vue:159` 提供（= 64px header）；页面只有 header + shell 两个根节点、无其它在流 chrome，64 + (100dvh − 64) = 100dvh；`.settings-content{height:100%}` → `.routes{height:100%}` → `.routes-split{flex:1;min-height:0}` 链条每层都有确定高度（flex stretch / flexed main size 按 spec 视为 definite），主从栏 `overflow-y:auto` 各自滚动。report A-1「页面本身无纵向滚动条」佐证 |
| `:deep()` 打不打得到 | 已用 `@vue/compiler-sfc` 编译核对：`SettingsWorkspace.vue:167` → `.settings-shell[data-v] > .app-page-shell__inner > .app-page-shell__aside`；`AIRouterCapabilityRoutes.vue:262-275` → `.routes-split[data-view=…][data-v] .app-page-shell__main` 等，均与 `AppPageShell` 实际 DOM 对得上 |
| 状态算了没渲染 | `useRouteHealth` 的 `summary / cards` 都进了 `CapabilityDetail` 头部与 `CapabilitySwimlane` 卡片；`fanout` 进了 `title`；无算了不用的 |
| 守卫恒真恒假 / 分支不可达 | 发现两处既有问题：R-3（reka Esc 顺序）、R-4（`offsetParent`）；`SettingsSectionDatasourcesNetwork.vue:46-52` 的 `LEGACY_TAB_REDIRECT` 分支经 SettingsWorkspace 挂载时不可达（父级先重定向、子级 `v-if="!redirect"` 不挂载），独立挂载时才走到——冗余但无害 |
| 新组件没被挂载 | `CapabilityListItem` / `CapabilityDetail` / `CapabilitySwimlane` / `ModelPoolStrip` / `RouteModelPopover` / `ThinkingLevelSelect` / `EmbeddingDimension` / `SettingsSectionDatasourceStatus` / `SettingsSectionScheduleSettings` 均有挂载点且有组件测试 |
| popover 的打开 / 关闭 / 外点 / `toggle` | 打开靠声明式 `popovertarget`、外点关闭靠 `popover="auto"` light dismiss、程序关闭靠 slot 的 `close()` → `hidePopover()`；**没有也不需要 `toggle` 监听**（无打开态状态机）。`anchorName` / `positionAnchor` 经 Vue `setStyle` 以 CSSOM 属性写入，Chromium ≥125 可用；不支持时 `position:fixed; inset:auto` 退化为静态位置附近，可接受（D11 不做降级） |
| 保存循环逐条 PUT / 部分失败重试不重放 | 见对照表最后一行：`saved[cap] = bindings` + `dirty` 过滤，用例断言调用序列 |
