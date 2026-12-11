# design-diagram

> 配套 `design.md`。三张图各回答一个问题；字段名以 `design.md` 伪代码为准，图只画稳定骨架。

## 1. ④ 日报轨道：六个日程态怎么走、哪个态算卡住

这张图回答「日报格什么时候只是日程、什么时候升级成告警」。

```mermaid
stateDiagram-v2
    [*] --> 未知: poll 未对账 / 无旧值
    未知 --> 未到点: 对账成功 且 now < 出报时刻
    未到点 --> 等队列: 到点 且 队列非空
    未到点 --> 成稿中: 到点 且 队列空
    等队列 --> 成稿中: 队列清空
    成稿中 --> 已出报: 至少 1 板成稿
    成稿中 --> 零板成稿: 0 板成稿（不亮灯）
    成稿中 --> 跑失败: 生成报错
    未到点 --> 该出没出: now 越过兜底时刻 仍无报
    已出报 --> [*]
    零板成稿 --> [*]
    跑失败 --> [*]: 阶段卡住 · 按钮「处理日报」
    该出没出 --> [*]: 阶段卡住 · 按钮「处理日报」
```

图不表达的约束：日报 AI 未配（`data_enrichment_*` 无路由 / 不可达）是**叠在任意态上的关注层**（琥珀底 + 「未配 AI」+ 「去配 AI」），不改变上面的状态迁移，也不进顶栏 N；调度器未开同样是叠层（卡住 + 「看调度器」），见 `home-pipeline-map` 既有场景。

## 2. 主动作归属：「下一步」区没了以后，哪个按钮是 primary

这张图回答「删掉 280px 的「下一步」区后，主动作逻辑去哪了」。

```mermaid
flowchart TD
    A[stationAlerts 停摆级行 → 卡住阶段集合] --> B{有卡住阶段?}
    B -- 有 --> C[从左到右第一个卡住阶段\n该格按钮 = primary]
    B -- 无 --> D[④ 日报「读日报」= primary]
    C --> E{动作类型}
    E -- 就地型 --> F[相机近景到出问题的站\n并打开完整卡]
    E -- 跳转型 --> G[直达目标页 / 阅读层\n不动相机]
    D --> G
    H[首屏端点全失败且无旧值] --> I[左端控制列多一枚「重试」\n全坞唯一全局重试]
```

图不表达的约束：顶栏「N 处卡住」与卡住阶段集合同源（N = 卡住阶段数 + 链外 ⑥⑨ 停摆站数），本 change 不改这条口径；关注阶段只铺琥珀底、永远不拿 primary。

## 3. 失败徽章真重试：点一下之后跨了哪三层

这张图回答「引擎卡右上角的「N ⟳」和原来卡内那个只重读的「重试」差在哪」。

```mermaid
sequenceDiagram
    participant U as 用户
    participant Card as HomeEngineCard（徽章）
    participant API as createQueueApi
    participant Poll as usePollBundle
    U->>Card: 点「N ⟳」
    Card->>Card: loading + disabled（防重复）
    Card->>API: POST /{endpoint}/retry
    alt 成功
        API-->>Card: 200
        Card->>Poll: reconcileNow() + load()
        Poll-->>Card: 新快照（失败数 / 队列 / 进度）
        Card-->>U: 徽章更新或消失
    else 失败
        API-->>Card: 4xx / 5xx
        Card-->>U: useNotify().error(后端文案)，徽章数字不回滚
    end
```

图不表达的约束：徽章只在终态失败数 > 0 时渲染；段缺失的「没拿到」+「重试」仍是只重读（不调写接口），两者语义不混。
