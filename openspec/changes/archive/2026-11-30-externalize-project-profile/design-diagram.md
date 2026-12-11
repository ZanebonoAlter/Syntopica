# 设计图 — externalize-project-profile

## 图 1：项目布局配置的读取与回落

这张图回答：一次 `getProjectProfile()` 调用里，哪些输入会走到「缺省」分支、缓存什么时候失效。

```mermaid
flowchart TD
    A[getProjectProfile repoRoot, sessionId] --> B{.pi/project.json<br/>stat mtimeMs+size 与缓存一致?}
    B -- 是 --> C[返回缓存 profile]
    B -- 否 --> D{文件存在?}
    D -- 否 --> E[全部字段取内置缺省<br/>source=default<br/>提示 missing-file 一次]
    D -- 是 --> F{JSON 可解析?}
    F -- 否 --> E
    F -- 是 --> G[逐字段校验]
    G --> H[stack.backend.root<br/>缺失/非串/空/绝对/.. → 缺省]
    G --> I[stack.frontend.root<br/>null 或 空串 → null 无提示<br/>非法 → 缺省 front]
    G --> J[ignorePaths<br/>非数组 → 空数组<br/>元素非法 → 拒绝该项并提示]
    G --> K[未定义键 → 忽略 + 提示一次]
    H --> L[source=file 写入缓存]
    I --> L
    J --> L
    K --> L
    L --> C
    E --> M[按 sessionId:reasonCode 去重<br/>仓库有 .pi 才落账]
```

图不表达的约束：提示一律不 steer、不 block；去重集合是模块实例内的，跨扩展实例不保证只有一条（见 spec「只提示一次」的措辞边界与 D2 取舍）。

## 图 2：edit-map 的忽略判定与批量退化

这张图回答：为什么「一条符号链接下的路径」不会让整批判定失效，以及缓存何时失效。

```mermaid
sequenceDiagram
    participant E as edit-map
    participant C as 判定缓存
    participant G as git check-ignore
    E->>C: 查这批路径
    C-->>E: 命中部分 → 已定
    E->>E: 未命中部分 + ignorePaths(startsWith) 先判
    E->>G: 剩余路径一次 --stdin -z
    alt exit 0/1
        G-->>E: 被忽略者列表
    else exit 128（fatal：如越过符号链接）
        E->>G: 逐条重试
        G-->>E: 单条 128 → 按未忽略
        Note over E: 其余路径结果不受影响
    end
    E->>C: 写回（随根 .gitignore mtime、嵌套 ignore 规则、
    仓库索引 mtime 失效；ignorePaths 每批现算不缓存）
    E-->>E: 结果 = git忽略 或 ignorePaths
```

图不表达的约束：git 二进制整体不可用或整体故障时退化为「只看 ignorePaths」**且清掉 git 侧缓存**（当前批与后续批都不沿用旧结果），提示一次；两个仓库根（账本根与配置/Git 根）分离时以含 `.git` 的为准，无 `.git` 时不借用进程 cwd 所属仓库。
