## 1. 基础组件

- [x] 1.1 给 `AppPageShell.vue` 增加全高 split 能力（显式开关，默认关闭；开启后 shell 自管高度、主栏与从栏各自 `overflow-y: auto`），补 `AppPageShell.test.ts` 全高模式断言，验证现有 10 处调用行为不变（跑 `pnpm test:unit AppPageShell --maxWorkers=2` 全绿）
- [x] 1.2 `AppDialog.vue` 内胆改用原生 `<dialog>`（焦点陷阱 / top layer / Esc / backdrop 由浏览器提供），对外 API 与 sm/md/lg/xl 尺寸档不变，验证现有对话框测试通过且 `primitives-contract.test.ts` 基线不升
- [x] 1.3 同步 `docs/reference/standard/frontend/layout.md` 的 `AppPageShell` 全高 split 能力描述，验证与实现一致

## 2. 后端向量维度接口

- [x] 2.1 新增 `GET /api/ai/embedding-dimension`，从 `topic_tag_embeddings` 按 `(dimension, model)` 聚合计数取主导项返回 `{dimension, model, rows}`，存量为空返回无存量状态，验证不发起任何向量模型调用
- [x] 2.2 在 `backend-go/internal/admin/routes.go` 注册该路由，补 handler 单测覆盖「有存量 / 无存量」两条路径，验证 `go test ./internal/admin/...` 通过
- [x] 2.3 前端补该接口的类型定义与 api 封装（`front/app/types/ai.ts` + `front/app/api/`），验证 typecheck 通过

## 3. 设置页壳体与三区导航

- [x] 3.1 `SettingsWorkspace.vue` 壳体改走 `AppPageShell` 全高 split（`aside` = 侧栏、`main` = 内容区），移除 `.settings-workspace` 自建全高 flex 壳；侧栏宽度改 container query 自适应（`--aside-min` 200px / `--aside-max` 280px），验证页面本身不出现纵向滚动、侧栏与内容区各自独立滚动
- [x] 3.2 `sections` 元数据增加 `zone` 字段（`content` / `config` / `diagnostics`），`SettingsSidebar.vue` 按 zone 聚合渲染「内容 / 配置 / 诊断」三区共 8 个导航项，区标题不可点击；新增 `schedule-settings` section，验证 `SettingsSidebar.test.ts` 改断言三区标题与 8 项后全绿
- [x] 3.3 `SettingsTabsNav.vue` 的 sticky 负 margin 随内容区 padding 同步调整，验证复合 section 子 tab 仍吸顶且不出现横向溢出
- [x] 3.4 `legacyRedirects.ts` 保持既有旧键重定向，新增 `datasources` → `runtime-status&tab=datasource-status`、`schedulers` → `runtime-status&tab=schedulers`；验证 `SettingsWorkspace.test.ts` 的重定向断言全绿、非法 tab 回退默认子 tab

## 4. 能力路由主从分栏

- [x] 4.1 `useAIRoutes.ts` 增加三档分类表（必填 `embedding`+`topic_tagging` / 关键 `digest_polish` / 可选其余六条）与九条缺配后果文案表，文案逐条对齐后端实际降级行为，验证必填档与 `aihealth.go` `coreHealthCapabilities` 一致、关键档不声称触发全局暂停
- [x] 4.2 新增能力列表项组件（名称 + 已配 N / 未配置 + 未配置常驻标记），左栏按三档分组渲染九条，验证列表项不依赖 hover 即可见未配置状态
- [x] 4.3 `CapabilitySwimlane.vue` 重写为详情区内的降级链组件（序号 + 模型 + 供应商 + 思考档锚定下拉 + 上移/下移/移除 + 拖拽手柄），行头固定宽度约束解除，验证说明文字横向排布、无竖排挤压
- [x] 4.4 新增能力详情组件（头部 / 供血说明 / 缺配后果仅未配置时渲染 / 降级链 / 添加模型入口），验证已配置能力不渲染后果块、必填与可选的呈现权重可区分
- [x] 4.5 `ModelPoolStrip.vue` 的模型分组数据改由详情区「添加模型」popover 消费（anchor positioning 锚定，替代手写 `clientX/Y` + `clampMenu()`），popover 标明不可选原因（已在链中 / 类型不匹配），验证页面不再出现常驻模型池条
- [x] 4.6 `AIRouterCapabilityRoutes.vue` 退化为编排（取数、选中态、保存循环），选中能力由 `?capability=<key>` 承载、非法值回退首项，`focus_capability` 深链改为选中而非滚动；验证刷新可还原选中态
- [x] 4.7 保存时比对 `embedding` 绑定列表，不同且保存后非空则弹确认对话框（md 档，三条后果），取消回退本地草稿、清空不弹框；验证 Scenario「更换向量模型弹出确认」「取消确认不写入」「清空向量绑定不弹确认」
- [x] 4.8 列表 ↔ 详情切换接入 View Transitions，窄屏线性化为列表与详情互斥切换，验证 375px 不破版且无横向溢出

## 5. AI 模型页与诊断区拆分

- [x] 5.1 `AIProviderManagement.vue` 迁入「自动拉起本地模型」开关（走既有 `PUT /api/ai/health/auto-start-models`），`SettingsSectionAiHealth.vue` 移除该开关，验证诊断面板内无可编辑配置控件
- [x] 5.2 `AIProviderManagement.vue` 新增当前向量维度只读块（正常 / 加载 / 空「尚未产生向量」/ 错误 + 就地重试四态），标明只读不可配置、无任何维度输入控件；验证维度查询失败不阻塞页面其余部分
- [x] 5.3 新增配置区「定时与自动化」section（`schedule-settings`）承载日报生成时刻，`SettingsSectionSchedulers.vue` 的诊断区「调度器状态」tab 改为只读并保留手动「执行」按钮，验证日报时刻不出现在诊断区
- [x] 5.4 研究数据源拆分：订阅 Key 留配置区 tab，连通状态卡迁到诊断区「数据源连通状态」tab，验证两者不同面板

## 6. 测试

- [x] 6.1 `AIRouterCapabilityRoutes.test.ts` 按主从分栏重写（列表项 + 详情区 + 三档 + 缺配后果 + 点选入口 + 选中态 URL），验证覆盖 `specs/ai-capability-routing/spec.md` 的全部 Scenario
- [x] 6.2 `SettingsSidebar.test.ts` / `SettingsWorkspace.test.ts` / `SettingsTabsNav.test.ts` / `SettingsSectionDatasourcesNetwork.test.ts` / `SettingsSectionRuntimeStatus.test.ts` 按新结构更新断言并全绿
- [x] 6.3 `primitives-contract.test.ts` 裸控件基线不升（新代码走 `App*` 组件、新浮层走 `Z_INDEX` / `nestedOverlayZ`），验证守卫通过
- [x] 6.4 新增 `embedding-dimension-visibility` 相关前端测试（维度四态渲染、无维度输入控件），验证通过

## 7. 文档

<!-- doc-impact: flow, api, standard, architecture -->
<!-- constraint-domains 见 stage.md：ai-summary, scheduler, research-data-sources（业务域轴，与上面的文档目录轴不混用） -->

- [x] 7.1 更新 `docs/reference/standard/frontend/layout.md`：`AppPageShell` 全高 split 能力描述（与 1.3 合并交付亦可）
- [x] 7.2 更新 `docs/reference/flow/ai-summary.md`：能力路由页改为「左侧三档列表 + 右侧详情」、供血说明渲染位置变更、缺配后果文案与三档分类
- [x] 7.3 更新 `docs/reference/flow/scheduler.md`：日报生成时刻入口迁到配置区「定时与自动化」
- [x] 7.4 更新 `docs/reference/flow/research-data-sources.md`：订阅 Key 与连通状态分离到配置区 / 诊断区
- [x] 7.5 更新 `docs/reference/api/`：新增 `GET /api/ai/embedding-dimension` 的路径、返回结构与「零模型调用」约束

## 8. 验证

- [x] 8.1 `cd front && pnpm lint` → 无 error
- [x] 8.2 `cd front && pnpm exec nuxi typecheck` → 无类型错误
- [x] 8.3 `cd front && pnpm test:unit --maxWorkers=2`（树莓派先停其它 pi 会话）→ 347 文件 / 4924 项，4920 绿；`primitives-contract.test.ts` 基线未升。剩 4 项红均在本 change 影响包之外（`AppTooltip.test.ts` / `BoardConsoleShellRailViewSwitch.test.ts` / `LaneTrendChart.test.ts`×2），**域外红已记账**（`test-patrol.sh --register`，context=rework-settings-ia-and-ai-guidance）
- [x] 8.4 `cd front && pnpm build` → 构建成功
- [x] 8.5 `cd backend-go && golangci-lint run ./internal/admin/... && go vet ./internal/admin/... && go test ./internal/admin/...` → 全绿
- [x] 8.6 `cd backend-go && go build ./...` → 构建成功
- [x] 8.7 `openspec validate rework-settings-ia-and-ai-guidance` → valid
- [x] 8.8 `bash scripts/harness/doc-impact.sh verify` → 文档节声明的域全部对账通过
- [x] 8.9 agent-browser 走查 `ui-design.md` `## Acceptance` 的 11 条主链路断言 + 1440×900 / 1920×1080 两档视觉检查 + 375px 窄屏，证据建账到 `ui-verification/report.md`
- [x] 8.10 `bash scripts/dev/deploy-frontend.sh` → 静态产物部署成功、后端健康检查通过
- [x] 8.11 派 `code-review`（制品 + diff）与 `ui-review`（对照五轮取证）子线程 review，意见按 High / Medium / Low 处置后分别在 `review.md` / `ui-verification/ui-review.md` 建账

### 目标对账

- G1：到了——能力路由九条按必填 / 关键 / 可选三档分组，详情按档位给出缺配后果（必填红色全局暂停、关键琥珀仅日报、可选中性备用路径）；`ui-verification/report.md` A-2 / A-6 五轮取证 pass
- G2：到了——设置页三区八项，诊断区四面板零配置控件、配置区零状态卡（日报时刻进配置区、研究数据源 Key 与连通状态拆开）；A-1 / A-10 pass，旧 tab 键走 `legacyRedirects.ts` 兜底
- G3：到了——AI 模型页只读显示当前生效维度 / 来源模型 / 存量条数（读 DB 存量，零模型调用），换向量模型保存前弹确认框（原模型 → 新模型、维度可能变、需全量重算）；A-8 / A-9 pass
- 多做了：`AppDialog` 内胆改原生 `<dialog>` 并修 Esc / 焦点归还 / 关闭动效 / toast 进 top layer；`AppPageShell` 增 `fullHeight` 显式开关；删除无引用的 `SchedulerStatusPanel.vue`；裸 button 基线 429→413
- 多做的理由：主从分栏全高嵌套与弹窗内 toast 可见是 G1 确认框能用的前提，属本 change 引入回归的最小修复面
- 审查：`review.md` code-review 无阻断（R-1 / R-2 回归已修，Low 项见各条状态）；`ui-verification/ui-review.md` 终签「签收」
