# fix-home-scene-render-clock-theme · 设计图

## 渲染循环的启停状态机

回答的问题：页面切走、上下文丢失、用户主动暂停三种「停」各自怎么回到「在跑」，哪些情况不许自行恢复。

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Running: boot() / resume()
  Running --> SuspendedHidden: visibilitychange(hidden)
  SuspendedHidden --> Running: visibilitychange(visible) 且 !userPaused
  SuspendedHidden --> SuspendedHidden: visible 但 userPaused
  Running --> SuspendedLost: webglcontextlost
  SuspendedLost --> Running: webglcontextrestored 且 !userPaused
  Running --> UserPaused: 用户点暂停
  UserPaused --> Running: 用户点播放
  SuspendedHidden --> UserPaused: 后台期间用户态已为暂停
  SuspendedLost --> UserPaused: 丢失期间用户态已为暂停
  Running --> Disposed: dispose()
  SuspendedHidden --> Disposed: dispose()
  SuspendedLost --> Disposed: dispose()
  UserPaused --> Disposed: dispose()
  Disposed --> [*]
```

图不表达的约束：`resume()` 幂等（已在跑则直接返回）；disposed 后任何迟到事件一律返回；实时模式下回前台时时钟直接等于当前真实时刻，不从停下的地方续算。

## 时钟三模式

回答的问题：实时 / 演示加速 / 定格三者怎么切换，定格时如何继续。

```mermaid
stateDiagram-v2
  [*] --> Live: createClock(now)
  Live --> Demo: toggleDemo() 开
  Demo --> Live: toggleDemo() 关（跳回当前真实时刻）
  Live --> Frozen: 拖时间轴 setHour(h)
  Demo --> Frozen: 拖时间轴 setHour(h)
  Frozen --> Live: goNow()「现在」
  Frozen --> Demo: toggleDemo()
  note right of Frozen
    定格恒暂停：定格后播放键置灰，只能点「现在」回实时
  end note
  note right of Live
    播放暂停只控制实时和演示加速
    Live 不积分，每帧取 now()
    Demo 按 dt/96 积分，dt 夹 0.5s
  end note
```

图不表达的约束：`prefers-reduced-motion` 下 Live 取打开时的真实时刻但不逐帧推进；Demo 为用户手动开启，reduced-motion 下允许；顶栏时钟显示的永远是 `clock.hour`。
