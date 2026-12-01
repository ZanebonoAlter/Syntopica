# design-diagram — bring-harness-back-in-repo

## 文件来源

这张图回答：哪些文件从包搬入、哪些保留项目版、哪些不再落地？

```mermaid
flowchart LR
  P["包 HEAD b49f330"] --> E[".pi/extensions：12 扩展、18 lib、测试与本地夹具"]
  P --> S["scripts/harness：通用实现与 smoke，替换 21 个桩"]
  H["项目 HEAD"] --> K["项目专属脚本、smoke、config 差异与 systemd"]
  R["退役"] --> X["不落地：包接线、包绊线、pkg.sh、stub.smoke.sh；不恢复 split-spec-family"]
```

图不列逐文件差异；项目 HEAD 中仍转发的入口和 config shim 按 D1 换掉包接线，落点布局参照 `025ee92b`，原包目录不删除。

## 切换时序

这张图回答：什么时候撤包、什么时候让新扩展第一次加载？

```mermaid
sequenceDiagram
  participant U as 用户
  participant R as Syntopica 仓库
  participant P as pi-web
  Note over U,R: 先准备本地文件并记录包版基线，不放进自动发现目录
  rect rgb(255, 235, 224)
    Note over U,P: 同一切换窗口：包条目与本地扩展不能同时存在；不 reload、不接新会话
    U->>U: 先撤全局包条目
    R->>R: 再落仓内代码、配置和文档
    R->>R: 主线程提交
  end
  U->>P: 提交后 restart pi-web 一次
  P-->>U: 新会话验收：只加载一份，对照包版基线
```

图不表示强停其他会话；旧代码可留在内存，包目录继续封存。pi-web 重启会打断在跑的子线程，时点由用户选。
