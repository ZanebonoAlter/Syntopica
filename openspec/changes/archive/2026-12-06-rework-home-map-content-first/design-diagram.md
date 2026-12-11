# 设计图

## 1. 前景坞折叠 / 展开与「下一步」状态机

```mermaid
stateDiagram-v2
    [*] --> 展开_读取中: 打开首页（默认展开）
    展开_读取中 --> 展开_有异常: 快照 + poll 到达，stageAlerts 有非 normal
    展开_读取中 --> 展开_全正常: 快照 + poll 到达，四阶段都 normal
    展开_读取中 --> 展开_读取失败: 首屏快照与 poll 都失败

    展开_有异常 --> 展开_聚焦中: 点「下一步」主动作（就地型）
    展开_聚焦中 --> 展开_有异常: 相机到位 + 打开该站完整卡 + 出「回全景」
    展开_有异常 --> 跳走: 点主动作（跳转型：进叙事工坊 / 读日报）
    展开_全正常 --> 跳走: 点「读日报」

    展开_有异常 --> 折叠: 点折叠按钮（写 localStorage）
    展开_全正常 --> 折叠: 点折叠按钮（写 localStorage）
    展开_读取失败 --> 展开_读取中: 点「重试」
    折叠 --> 展开_读取中: 点展开（读 localStorage 偏好）

    展开_聚焦中 --> 展开_有异常: 点「回全景」（回 DEFAULT_ORBIT）
    跳走 --> [*]: 离开首页（/tags、日报阅读层等）
    折叠 --> [*]: 刷新后按偏好保持折叠
```

## 2. `/api/poll` 节拍触发首屏快照重拉

```mermaid
sequenceDiagram
    participant P as /api/poll（既有轮询）
    participant H as useHomeMapData
    participant S as 轻量端点（overview / boards / today / stats / ingest / board-hit / completion / catalog / annotations）
    participant D as deriveHomeMap（纯函数）
    participant V as 顶栏 / 前景坞 / 徽章 / 站点卡

    Note over H: 挂载时 load() 一次（首屏）
    H->>S: 首屏拉取（贵端点懒加载，不在此列）
    S-->>H: 快照 v0
    H->>D: deriveHomeMap(snapshot v0)
    D-->>V: globalStatus / stationAlerts / stageAlerts / nextStep

    P->>H: poll 到达（seq = n）
    alt seq 与上次刷新相同
        H-->>P: 跳过（同周期只跑一次）
    else 新周期
        H->>S: 逐个重拉轻量端点（同端点不并发）
        alt 成功
            S-->>H: 快照 v1（覆盖）
        else 失败
            S-->>H: 错误
            H->>H: 保留上一份快照 + 标 stale
        end
        H->>H: dataAsOf = poll.server_time ?? 最近成功时刻
        H->>D: deriveHomeMap(snapshot v1)
        D-->>V: 三态 / N 站 / 阶段告警级 / 下一步（与徽章同源）
        H->>V: 车流吞吐参数（movers.setDensity / setSpeed）
    end

    Note over V: 贵端点（gaps / recommendations / thread-relations 等）仍只在打开对应面板时拉
```
