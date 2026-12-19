# Design Diagrams · add-local-model-bootstrap-wizard

> 图只画稳定骨架（结构 / 状态 / 消息），字段名与被否方案见 `design.md`。

## 1. 下载状态机（每个模型一份）

这张图回答：一个模型的下载在哪些状态间流转、哪些跃迁非法。

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> queued: start（磁盘够、ModelScope 可达）
    queued --> downloading: worker 取出（串行，嵌入先）
    downloading --> verifying: 字节收齐
    downloading --> paused: pause / 后端重启
    downloading --> failed: 网络错误 / 停滞 60s / 写盘失败
    paused --> queued: resume（从 .part 续传）
    failed --> queued: resume
    verifying --> done: sha256 一致 → 改名
    verifying --> failed: sha256 不一致 → 删 .part
    queued --> pending: cancel
    downloading --> pending: cancel（删 .part）
    paused --> pending: cancel（删 .part）
    failed --> pending: cancel（删 .part）
    done --> [*]
```

图不表达的约束：`.part` 续传时先重读前缀补哈希；状态每次变化写 `ai_settings`；进度广播节流 ≥1s。

## 2. 「配置并启动」跨层时序

这张图回答：点一次「配置并启动」后，供应商 / 模型 / 绑定怎么落库、拉起是怎么被既有机制触发的。

```mermaid
sequenceDiagram
    participant UI as LocalModelBootstrap.vue
    participant H as handler /bootstrap/apply
    participant P as localmodel.Provision
    participant S as airouter.Store
    participant A as aihealth（既有）
    participant L as llama-server（进程）
    UI->>H: POST apply {bindings, enable_auto_start}
    H->>P: Apply(ctx, req)
    P->>P: 两个模型 status==done？否 → 400
    loop 对话 / 嵌入各一次（幂等）
        P->>S: FindVendorByName(固定名)
        alt 不存在
            P->>S: CreateVendor(start_command 含 --alias / -c)
        else 已存在且为本地
            P->>S: UpdateVendor(BaseURL / start_command)
        end
        P->>S: UpsertModel(name=alias, kind, enabled, context_window)
    end
    loop 只对零绑定能力
        P->>S: UpsertRouteModels(capability, [{model_id, thinking_level}])
    end
    opt enable_auto_start
        P->>S: ai_settings auto_start_models = true
    end
    P->>A: TryStartProbe(ctx, store, autoStart)
    A->>L: 探测不可达 → sh -c start_command（Setsid）
    A-->>P: 异步（轮询 45s）
    P-->>H: state（含 provisioning 记录）
    H-->>UI: 200 state
    loop 每 3s，最多 90s
        UI->>H: GET /api/ai/health
        H-->>UI: routes[].reachable / launched_by_backend / error
    end
```

图不表达的约束：`--reasoning-format deepseek` 对应供应商 `thinking_dialect=deepseek`；10 分钟冷却期内不重复拉起。

## 3. 四步门控与失败回退

这张图回答：四步之间靠什么解锁、每步失败时回到哪里。

```mermaid
flowchart TD
    A[① 环境预检] --> B{llama-server 找到？}
    B -- 否 --> A1[停在①：安装指引 + 手填路径]
    A1 --> A
    B -- 是 --> C{磁盘剩余 ≥ 未完成字节？}
    C -- 否 --> A2[停在①：清理空间 / 改 SYNTOPICA_DATA_DIR]
    A2 --> A
    C -- 是 --> D{ModelScope 可达？}
    D -- 否 --> A3[标红，重新检测]
    A3 --> A
    D -- 是 --> E[② 内存与上下文：探测或手填]
    E --> F{拿到可用内存？}
    F -- 否 --> E1[推荐为空，手填 GiB]
    E1 --> E
    F -- 是 --> G[推荐上下文，可改；内存不足提醒不拦]
    G --> H[③ 下载：嵌入 → 对话，串行]
    H --> I{两模型 done？}
    I -- 否 --> H1[暂停 / 继续 / 取消，可离开页面]
    H1 --> H
    I -- 是 --> J[④ 配置并启动：预览 + 勾选零绑定能力]
    J --> K[Apply 幂等落库 → reprobe 拉起]
    K --> L[读健康快照显示启动结果]
    L --> M[返回模型列表 / 去能力路由]
```

图不表达的约束：端口占用只在①警告不阻断；②的公式各项在界面展示；③的进度走 WS + 轮询兜底。
