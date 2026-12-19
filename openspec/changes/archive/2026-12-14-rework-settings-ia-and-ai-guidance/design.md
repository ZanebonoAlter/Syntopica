## Context

设置页当前是自建全高 flex 壳（`SettingsWorkspace.vue` 的 `.settings-workspace`，`height:100dvh` + 侧栏固定 200px + 内容区独立滚动），不在 `layout.md` 四模式内，也未登记进 `layout.md` 的例外表。能力路由页是九条平铺泳道（`AIRouterCapabilityRoutes.vue` 编排 + `CapabilitySwimlane.vue` 单行 + `ModelPoolStrip.vue` 页面级模型池），行头固定 172px、卡片固定 208px、拖放槽 92px，中文说明只能竖排挤压。

`AppPageShell` 的 `split` 模式只声明栏宽上下限与从栏 overflow，**不设任何 height、不给主栏 overflow 规则**——全高主从要调用方自己补（唯一先例 `BoardEnrichmentPanel.vue` 补了一整套 `@media` + `:deep()`）。

构建侧无阻碍：Nuxt 4.2.2 + Tailwind v4，未配 browserslist / postcss / build.target，实测产物中 `@container`、`:has()`、`100dvh`、`color-mix()` 原样输出。仓库已有 container query（6 处）与 `:has()`（4 处）先例；View Transitions、anchor positioning、原生 `<dialog>`/popover 属性、subgrid、content-visibility 全仓零命中。

现有测试面对重构敏感：`AIRouterCapabilityRoutes.test.ts`（542 行，选择器级锁死 `.swim-card*` / `.swimlane__*` / `[data-route-section]` 与「九条同屏」假设）、`SettingsSidebar.test.ts`（写死 4 个分组标题字面量）、`SettingsWorkspace.test.ts`（按模块路径 mock 7 个 section）、`primitives-contract.test.ts`（裸控件基线 `rawButton 429` / `rawSelect 21`）。

动机与范围见 `proposal.md`；行为契约见 `specs/`；界面契约见 `ui-design.md`。

## Goals / Non-Goals

**Goals:**

- 设置页壳体落到 `AppPageShell` 全高 split，消除自建壳与 `layout.md` 的偏离
- 能力路由页改主从分栏，让说明文字获得整栏宽度；交互以点选为主
- 后端以零模型调用的方式暴露当前生效向量维度
- 现代特性（container query / `:has()` / anchor positioning / popover / 原生 `<dialog>` / View Transitions / content-visibility）落地到具体位置

**Non-Goals:**

- 不重排订阅源、数据源与网络各面板、诊断区各面板、页边注的版式（留后续 change，本轮只保证它们在新壳体下正常承载）
- 不改能力枚举（九条保持原样）
- 不新增任何向量维度配置键（`embedding-dimension-contract` 契约不变）
- 不为现代特性做降级（兼容边界为用户自用浏览器）
- 不改 `AppPageShell` 现有四模式的宽度语义与 `layout-contract.ts` 的 `effectiveContentWidth` 计算

## Decisions

### D1. AppPageShell 增加全高 split 能力

- **结论**：在 `AppPageShell` 增加一个显式的全高开关（如 `fullHeight`），开启后 shell 自管高度（`100dvh` 减去可选头部偏移）、主栏与从栏各自 `overflow-y: auto`、栏高随容器确定；现有 `split` 行为与四模式宽度语义不变
- **落点**：`front/app/components/ui/AppPageShell.vue`
- **取舍**：设置页自己补 `@media` + `:deep()` 高度规则（`BoardEnrichmentPanel.vue` 的做法）——不选，因为那会让每个全高主从页面各写一套，且设置页壳体与内容区嵌套 split 都要重复补；改 `AppPageShell` 是一次投入、后续可复用

### D2. 设置页壳体改走 AppPageShell 全高 split

- **结论**：设置页以 `AppPageShell` 全高 split 承载，`aside` = 三区导航侧栏（`--aside-min` 200px / `--aside-max` 280px，container query 自适应），`main` = 内容区；移除 `.settings-workspace` 自建壳。`SettingsTabsNav` 的 sticky 负 margin 需随内容区 padding 同步调整
- **落点**：`front/app/features/settings/components/SettingsWorkspace.vue`
- **取舍**：保留自建壳只重做内部——不选，`layout.md` 要求重构页面 MUST 从四模式选一，设置页既不在四模式内也未登记例外，继续自建壳等于把偏离固化

### D3. 三区导航由 sections 元数据驱动

- **结论**：`SettingsWorkspace` 的 `sections` 元数据增加 `zone` 字段（`content` / `config` / `diagnostics`），侧栏按 `zone` 聚合渲染三区；section key 保持不变（旧深链不破），新增 `schedule-settings`
- **落点**：`front/app/features/settings/components/SettingsSidebar.vue`
- **取舍**：新建三区层级组件、section 归属写在组件内——不选，归属散落后加 section 会漏改；元数据单一来源是现有做法（`SettingsWorkspace.vue:31-39`）

### D4. 能力路由拆为列表 + 详情两个组件

- **结论**：`CapabilitySwimlane.vue` 重写为详情区内的降级链组件；新增能力列表项组件（名称 + 状态 + 未配置标记）与能力详情组件（头部 / 供血 / 后果 / 降级链 / 添加入口）；`AIRouterCapabilityRoutes.vue` 退化为编排（取数、选中态、保存循环）。`useAIRoutes.ts` 增加三档分类表与缺配后果文案表
- **落点**：`front/app/features/ai/components/CapabilitySwimlane.vue`
- **取舍**：在现有泳道行上做响应式改造（宽屏主从、窄屏平铺）——不选，两套版式共用一个组件会让选择器与状态双份维护，且「一屏看一条」与「九条同屏」的信息密度目标相反

### D5. 模型池收进详情区的添加模型 popover

- **结论**：`ModelPoolStrip.vue` 的模型分组数据改由详情区的「添加模型」popover 消费；popover 用 anchor positioning 锚定按钮，替代现有 `Teleport` + `clientX/Y` 固定定位 + 手写 `clampMenu()`
- **落点**：`front/app/features/ai/components/ModelPoolStrip.vue`
- **取舍**：保留页面级常驻模型池条 + 拖拽到列表项——不选，页面同时存在「能力列表」与「模型池」两套对象，认知负担高且主从分栏后详情区已是配置主场

### D6. 思考档下拉改锚定 popover

- **结论**：思考档下拉自建为 anchor positioning + popover，**不复用 `AppSelect`**（其内胆为 reka-ui Select，非锚定 popover）
- **落点**：`front/app/features/ai/components/CapabilitySwimlane.vue`
- **取舍**：继续用 `AppSelect`——不选，本轮现代特性优先，且 `AppSelect` 无法与 anchor positioning 配合；注意 `primitives-contract.test.ts` 的裸 select 基线，自建下拉不得写裸 `<select>`

### D7. 维度接口读向量存量聚合，零模型调用

- **结论**：新增 `GET /api/ai/embedding-dimension`，从 `topic_tag_embeddings` 按 `(dimension, model)` 聚合计数取主导项返回；存量为空返回「无存量」状态。不发起任何向量模型调用
- **落点**：`backend-go/internal/admin/routes.go`
- **取舍**：真发一次 embedding 请求探测（`EnsureVectorDimensionOnce` 的做法）——不选，每次查询都有真实模型调用开销，且 `embedding-dimension-contract` 规定维度以运行时输出为唯一真相源，读存量同样满足（存量即运行时输出留下的痕迹）；`ai_embedding_cache.dimensions` 作为交叉校验备选，非必需

### D8. 换 embedding 模型的确认在保存前拦截

- **结论**：保存时比对保存前后 `embedding` 绑定列表，不同**且**保存后非空则弹确认对话框；取消则回退本地编辑草稿到保存前状态；清空不弹框（走未配置警示、不拦截）
- **落点**：Scenario「更换向量模型弹出确认」
- **取舍**：保存后弹提示或用 toast 告知——不选，用户已保存后才知道需要重算为时已晚；清空也弹框——不选，清空不涉及维度变化

### D9. 选中能力由 URL 承载，focus_capability 改为选中

- **结论**：能力路由页读 `?capability=<key>` 选中能力，切换时写回 URL；非法值回退首项；既有 `focus_capability` 深链（观测面板「定位」）改为设置选中能力，不再 `scrollIntoView` + 脉冲高亮
- **落点**：`front/app/features/settings/legacyRedirects.ts`
- **取舍**：选中态仅内存态——不选，刷新丢状态且无法深链到具体能力；保留 `focus_capability` 滚动行为——不选，主从分栏后无长列表可滚

### D10. 换模型确认框用 AppDialog（内胆改原生 dialog）

- **结论**：确认框继续走 `AppDialog`（对外 API 与尺寸档不变），`AppDialog` 内胆改用原生 `<dialog>`，焦点陷阱 / top layer / Esc / backdrop 由浏览器提供
- **落点**：`front/app/components/ui/AppDialog.vue`
- **取舍**：业务组件直接写原生 `<dialog>`——不选，会绕过统一组件并违反 `ui-primitives` 的「页面只经公用外壳使用控件」；保留现有自绘遮罩 + Teleport——不选，自绘无焦点陷阱，原生 dialog 一次解决

### D11. 现代特性按用途落位，不做降级

- **结论**：container query 用于侧栏与详情区宽度自适应；`:has()` 用于未配置状态联动列表项与详情区样式；anchor positioning + popover 用于思考档与添加模型浮层；原生 `<dialog>` 用于 `AppDialog` 内胆；View Transitions 用于列表 ↔ 详情与 section 切换；content-visibility 用于诊断区长列表。均不写 `@supports` 降级
- **落点**：Scenario「主从分栏渲染」
- **取舍**：逐个特性加 `@supports` 降级——不选，用户已确认兼容边界为自用浏览器，降级分支是无人走到的死代码

### D12. 测试按新结构重写，不做兼容层

- **结论**：`AIRouterCapabilityRoutes.test.ts` 按主从分栏重写（列表项 + 详情区 + 三档 + 后果 + 点选入口）；`SettingsSidebar.test.ts` 改断言三区标题与 8 个导航项；`SettingsWorkspace.test.ts` 更新 section 模块 mock 与默认落点；`primitives-contract.test.ts` 基线只减不增（新代码走 `App*` 组件）
- **落点**：`front/app/features/ai/components/AIRouterCapabilityRoutes.vue`
- **取舍**：保留旧选择器做兼容断言——不选，结构已推翻，兼容层只会让测试与实现同时腐化

## 核心逻辑（伪代码）

### 关键数据结构（签名级）

```
# 设置页导航元数据（单一来源，侧栏与路由解析共用）
SectionMeta { key, label, zone: 'content'|'config'|'diagnostics', composite?: { defaultTab, tabs: TabMeta[] } }
SECTIONS: 内容[feeds, preferences, margin-notes] 配置[ai-providers(别名 ai-models), capability-routes, datasources-network, schedule-settings] 诊断[runtime-status]

# 旧键重定向表（只增不改）
LEGACY_SECTION: proxy|firecrawl|bocha|rsshub|searxng → datasources-network(+tab) · ai-health|queues|schedulers|datasources → runtime-status(+tab)
LEGACY_TAB(仅 datasources-network): searxng → web-search · datasources → (跳出) runtime-status/datasource-status

# 能力三档与后果
Tier = 'required'(embedding, topic_tagging) | 'critical'(digest_polish) | 'optional'(其余六条)
CONSEQUENCE[capability]: { tier, items: string[] }   # 文案对齐后端降级行为

# 能力路由页草稿与快照
RouteDraft { [capability]: Binding[] }    Binding { modelId, thinking_level|null }
saved: RouteDraft   # 服务端已持久化；未配置 = 该 capability 无条目

# 维度接口
EmbeddingDimensionInfo { empty: boolean, dimension: number|null, model: string|null, rows: number }
```

### 设置页 section 解析（含旧键重定向）

```
resolveLocation(query):
  section = query.section ?? DEFAULT
  if section in LEGACY_SECTION:                      # 旧深链不破
    return redirect(LEGACY_SECTION[section] + tab=LEGACY_TAB[section] ?? default)
  meta = SECTIONS[section]; if !meta: return redirect(DEFAULT)
  if meta.composite:
    tab = query.tab ?? meta.defaultTab
    if section == datasources-network and tab == 'datasources': return redirect(runtime-status/datasource-status)
    if tab == 'searxng' and section == datasources-network: tab = 'web-search'   # 已下线面板
    if tab not in meta.tabs: tab = meta.defaultTab; drop invalid param       # 非法值回退
  return (section, tab)

renderSidebar(): for zone in [content, config, diagnostics]: 不可点击区标题 + 该 zone 的导航项(active = key == section)
```

### 能力路由页：选中态

```
order = [embedding, topic_tagging, digest_polish, summary, open_notebook, feed_discovery, data_enrichment_news, data_enrichment_analysis, ai_detection]
onEnter(query):
  cap = query.capability ?? query.focus_capability       # 观测面板「定位」旧深链改为选中
  selected = cap in order ? cap : order[0]                # 非法值回退首项
  if query.focus_capability: router.replace({ capability: selected })   # 不留两种参数
onSelect(key): router.replace({ capability: key })        # replace 不 push，避免刷历史
```

### 能力路由页：保存循环与换绑确认

```
save():
  before = saved[embedding] ?? []
  after  = draft[embedding] ?? []
  swapping = normalize(before) != normalize(after) and after.length > 0
             # normalize = 按序映射为 (modelId, thinking_level) 列表；顺序有语义（降级次序），重排算「不同」
  if swapping and !confirm(维度可能变化 / 需全量重算 / 索引需重建):
    draft[embedding] = clone(before)                     # 取消：草稿回退，不写入
    return
  for cap in dirty(capabilities): UpsertRoute(cap, draft[cap] ?? [])   # 增删/顺位/思考档一次原子
  saved = clone(draft); clearDirty()
  # 未配置（含必填）不拦截保存：after 为空 → swapping=false → 无确认框，靠警示表达
```

### 添加模型 popover（候选与置灰）

```
candidates = models.filter(enabled and !stale)        # 红线 5：stale/未启用不进候选
for m in candidates:
  reason = m in draft[selected] ? '已在链中' : (m.kind != kindOf(selected) ? '不收该类型' : null)   # 红线 13
  group[m.vendor].push({ m, disabled: reason != null, reason })
onPick(m): if !disabled: draft[selected].push({ modelId: m.id, thinking_level: null })   # embedding 不渲染思考档
```

### 维度查询（后端，零模型调用）

```
GET /api/ai/embedding-dimension:
  groups = SELECT dimension, model, count(*) rows FROM topic_tag_embeddings WHERE dimension IS NOT NULL GROUP BY dimension, model ORDER BY rows DESC
  if groups empty: return 200 { empty:true, dimension:null, model:null, rows:0 }   # 空存量不是错误
  top = groups[0];  return 200 { empty:false, dimension:top.dimension, model:top.model, rows:top.rows }
  # 不触碰 airouter / provider：无 Embed 请求
```

### 维度展示（前端四态）

```
state = loading → ok | empty | error
onMount / onRetry: state=loading; fetch → ok(显示维度+模型+行数) | empty(「尚未产生向量」) | error(不可用 + 重试)
任何失败只影响本块，不阻塞 AI 模型页其它部分；本块无任何输入控件
```

### 窄屏线性化

```
container < ~720px: 视图 = list | detail（互斥）；选中 → detail；detail 返回 → list
切换时若 startViewTransition 可用则包一层（测试环境无该 API 时直接执行，不算浏览器降级）
```

## Risks / Trade-offs

- **全高 split 改动影响 `AppPageShell` 现有使用者** → 新能力以显式开关承载，默认关闭；现有 10 处调用不传该 prop，行为不变；`AppPageShell.test.ts` 补一条全高模式的断言
- **主从分栏在窄屏的线性化** → 列表 ↔ 详情互斥切换，窄屏不出现横向溢出；沿用 `AppSidebarDrawer` 的抽屉机制，不新造响应式方案
- **`primitives-contract.test.ts` 裸控件基线** → 自建下拉与 popover 不得写裸 `<button>` / `<select>` / 写死 z-index（走 `Z_INDEX` / `nestedOverlayZ`）；基线只减不增，违反会被守卫拦
- **anchor positioning / View Transitions 浏览器支持** → 用户已确认只管自用浏览器；若实测某特性在目标浏览器不可用，退回 `AppPopover`（锚定浮层底座已有）而非手写定位
- **维度读存量的滞后性** → 存量反映的是「已写入向量的维度」，若用户刚换模型尚未产生新向量，接口仍返回旧维度；界面的换绑确认框已提示需全量重算，两者互补
- **文字预算超 `interaction.md`** → 已由用户裁决接受（`ui-design.md` D9）：不为压数字删业务事实或违反 `ai-capability-routing` 的供血说明要求
- **本轮只重做壳体与能力路由页，其余面板版式未动** → 新壳体下旧面板可能出现留白或密度不协调；本轮只保证可用与不破版，版式重做留后续 change

## Migration Plan

1. `AppPageShell` 先加全高 split 能力（默认关闭），验证现有 10 处调用不受影响
2. 设置页壳体切到 `AppPageShell`，三区导航元数据就位，旧键重定向保持
3. 能力路由页主从分栏改造 + 后端维度接口
4. AI 模型页接入维度展示与自动拉起开关迁移；诊断区去配置控件
5. 前端静态产物部署走 `scripts/dev/deploy-frontend.sh`；后端新增只读接口随服务重启生效

**回滚**：前端按 commit 回退即可（无数据迁移）；后端维度接口为只读新增，回退不影响既有链路。无数据库 schema 变更。
