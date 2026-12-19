# 设计图 · rework-home-transport-and-board-bays

> 对应 proposal `diagrams: full`：气泡的数据从轮询快照流到场景再变成浮层，工位个数从板块数据流到几何体，各跨了两三层；空中航线的载体 / 路线 / 动画分住三个文件。下面三张图各画一条链。

## 图 1 · 卡车气泡：poll → 场景 → DOM 浮层

```mermaid
flowchart LR
  subgraph Go["Go 后端"]
    A["articles<br/>created_at DESC, id DESC<br/>不过滤 archived"] --> B["ListRecentlyIngested(ctx, 8)<br/>reader/repository"]
    F["feeds.title"] -. INNER JOIN .-> B
    B --> C["GetPollBundle<br/>data.recent_ingests"]
  end
  subgraph FE["前端数据层"]
    C -->|"/api/poll 5/15/30s"| D["usePollBundle<br/>state: poll:recent-ingests<br/>null=缺段/失败保旧 · []=无数据"]
    D -->|按请求序号淘汰（红线 16）| E["useHomeMapData.recentIngests<br/>+ failed"]
  end
  subgraph Scene["场景（three.js）"]
    G["dynamics.trucks[i].g<br/>②→③ 货车 Group"] --> H["projectStations()<br/>view.anchors.trucks[]<br/>visible = inFrustum && g.visible"]
  end
  subgraph DOM["DOM 浮层"]
    E --> I["HomeMoverBubbles.vue"]
    H -->|scene.onFrame 每帧| I
    I -->|"tick = floor(now/7s) 变化<br/>& !failed & 有数据"| J["<AppGlassSurface class=mover-bubble><br/>{{ feed_title }} · {{ title }}<br/>max-width 220px · 自动换行<br/>3.2s 消 · pointer-events:none · 同时 1 条"]
  end
```

**不变量落在哪**：红线 6（`created_at` + 不过滤 archived）在 Go 查询；红线 8（只复用 `/api/poll`）——气泡节拍用 `performance.now()` 算 tick，不发请求；红线 16 在 `acceptResult`；design D8「缺段 / 失败不冒」在 `usePollBundle`（`null`）+ `HomeMoverBubbles`（`failed` prop，code-review R-2）。

## 图 2 · 板块工位：板块数据 → 几何显隐 → 悬停 / 点击

```mermaid
flowchart TB
  subgraph Data["首屏快照（随 poll 对账刷新）"]
    S1["GET /api/semantic-boards<br/>snapshot.boards（active，按 display_order）"]
    S2["GET /api/semantic-boards/overview<br/>snapshot.overview.boards[]<br/>RadarBoard { id, name, lanes[0..3], 档位, 关注度 … }"]
  end
  subgraph Map["HomeMap.vue"]
    S1 --> M1["bayBoards = boards.map(b => ({ id, lanes: overview.find(…).lanes }))"]
    M1 -->|flow.boards| W["useHomeScene<br/>watch(flow.boards, immediate)"]
    S2 --> M2["boards: RadarBoard[]"]
  end
  subgraph Scene["场景"]
    W --> SB["CityModel.setBoardBays(boards)<br/>N = min(len, 12) · null=全显 · []=全隐"]
    SB --> B1["bays[i].g.visible = i < N<br/>（每跨一个 Group：墙 / 屋顶 / 流水线 / 货架）"]
    SB --> B2["plates[i][j].visible = j < lanes.length<br/>chutes[i][j] 同显隐（A-9 修复）<br/>null 时牌与溜槽全隐（红线 4）"]
    SB --> B3["plinth.scale.x = N / 12<br/>阴影随缩（锚在西端）"]
    B1 --> AN["bayAnchors[i] = (cx_i, y+4.2, z)<br/>→ view.anchors.bays[]（每帧投影）"]
  end
  subgraph Layer["HomeBoardBaysLayer.vue（DOM，不进徽章网格）"]
    AN --> L1["热区 <AppButton data-home-bay><br/>宽 = 相邻投影点间距 − 4px（R-1）"]
    L1 -->|hover / focus| L2["<AppGlassSurface><br/><HomeBoardHoverCard :board><br/>零新请求 · 无 — 占位（R-4.5）"]
    L1 -->|click| L3["emit('open-reading', { boardId })"]
  end
  subgraph Read["阅读层"]
    L3 --> R1["pages/index.vue → HomeReadingLayer<br/>target { boardId }"]
    R1 --> R2["FeedLayoutShell.openReading<br/>selectedBoard = boardId<br/>applyBoardFilter(boardId)<br/>→ filters.concept_id"]
  end
```

**不变量落在哪**：红线 4（拿不到不画）在 `setBoardBays(null)` 牌与溜槽全隐；跨数上限 12（N1 不扩建）；锚点投影 **不复用**徽章 46px 偏移 / 24px 网格；悬停卡零新请求（红线 8）。

## 图 3 · ⑤→⑥ 空中航线：语义 / 路线 / 载体 / 动画 / 拾取分住

```mermaid
flowchart LR
  subgraph Sem["flowSemantics.ts（语义表）"]
    F["search-branch<br/>carrier: 'air'<br/>entity: ['tag','embedding']<br/>driver: null"]
  end
  subgraph Route["routes.ts（唯一真源）"]
    R["AIR_ROUTE = 8 个 (x,y,z)<br/>⑤ 屋顶 (66,14.3,-6) → 巡航 y≈16.5<br/>→ ⑥ 塔东北 (29.5,15.5,-70.5)"]
  end
  subgraph Movers["movers.ts（载体 + 可见性）"]
    F --> MK["makeGlider()<br/>sign 三角翼 ×2（双面 6 顶点，R-3）<br/>iron 中脊 · 尾翼<br/>翼下 tag + embedding（y=-0.55）"]
    R --> CP["searchBranchPath(T)<br/>CatmullRomCurve3(…, 0.12)"]
    F --> AF["applyFlow('search-branch')<br/>短路：阶段 / 密度都不清<br/>恒 1 架（红线 12）"]
  end
  subgraph Anim["animate.ts"]
    CP --> AN["animateSearchBranch<br/>u = (anim/28) % 1<br/>s = smoothstep 首尾 4% 淡入淡出<br/>yaw/pitch 沿切线 · roll = -Δyaw·0.6<br/>rotation.set(…, 'YXZ')"]
  end
  subgraph Pick["拾取 → 说明泡"]
    MK --> PG["CityModel.pickGlider(ndc)<br/>Box3 中心 = cargo 世界坐标，边 3.2"]
    PG -->|HomeMap.onCanvasClick 优先于 pickStation（R-6）| NB["HomeMoverBubbles.showGliderNote()<br/>「只读检索支线 · 标签 + 向量一组 → 文章搜索」<br/>3.5s 自动消 · Esc 关 · 不发请求"]
  end
```

**不变量落在哪**：红线 12 在 `applyFlow` 短路；只用既有调色板角色（`sign` / `iron` / `semanticTag` / `semanticEmbedding`）；无贴地影子；航线全程 y > 13.35（高于 ⑤ 灯座）、空中段距 ⑥ 塔心 ≥ 4.5（塔身 y=15.5 处半径 3.6）。
