# consume-harness-package 设计图

这张图回答什么问题：消费方启动后，pi 从哪里加载扩展，门禁与约束注入如何触发，钩子脚本如何按 `from` 和 `overrides` 定位，以及执行时使用哪个 cwd？

```mermaid
flowchart LR
    C["消费方启动"] --> L["pi 加载包内 extensions/"]
    L --> H["门禁／约束注入触发"]
    H --> R["resolveHookScript(name)"]
    R --> F{"解析来源"}
    F -->|"默认 from: package"| P["包根"]
    F -->|"默认 from: repo"| Repo["消费方仓根"]
    F -->|"有 overrides[name]，优先覆盖单个脚本"| O{"覆盖项 from"}
    P --> PP["包根 + root/name"]
    Repo --> RP["仓根 + root/name"]
    O -->|"package"| OP["包根 + 完整 script"]
    O -->|"repo"| OR["仓根 + 完整 script"]
    PP --> V["路径校验与存在性预检"]
    RP --> V
    OP --> V
    OR --> V
    V --> E["执行脚本；cwd = 消费方仓库根"]
```

图不表达的约束：非法路径与脚本缺失的错误编码、fail-CLOSED／fail-OPEN 语义、版本升级需重新安装并 reload，见三份 delta spec。
