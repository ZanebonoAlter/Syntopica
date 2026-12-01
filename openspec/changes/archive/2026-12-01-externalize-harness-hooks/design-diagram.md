# 钩子解析与脚本归属

## 1. 解析顺序与失败分流（D2、D3）

这张图回答什么问题：`resolveHookScript` 按什么顺序定位脚本，定位失败时两类调用各怎么处理？
```mermaid
flowchart TD
    Start["resolveHookScript(name)"] --> Source{"配置的 from"}
    Source -->|repo| Repo["仓库根：由调用 cwd 定位"]
    Source -->|package| Pkg["包根：由扩展位置推导"]
    Repo --> Override{"该脚本有 override？"}
    Pkg --> Override
    Override -->|无| Normal["默认基准根 + root/name"]
    Override -->|有| Custom["按覆盖项的 from 选根，使用相对 script"]
    Normal --> Valid{"拼合与规范化校验通过？"}
    Custom --> Valid
    Valid -->|否| Error["返回解析或预检错误"]
    Valid -->|是| IsPkg{"实际来源是 package？"}
    IsPkg -->|是| Inside{"仍在包根目录内？"}
    Inside -->|否| Error
    Inside -->|是| Exists{"存在性预检通过？"}
    IsPkg -->|否| Exists
    Exists -->|否| Error
    Exists -->|是| Success["返回 path + cwd；cwd 固定为仓库根"]
    Error -->|归档门禁| Closed["fail-CLOSED：指明配置或脚本缺失，该检查判失败"]
    Error -->|选择器| Open["fail-OPEN：提示一次，跳过命令，不落 gate.check"]
```
图不表达的约束：相对路径的字符限制、错误编码、命令模板及脚本参数见 [钩子解析 delta](specs/harness-hook-resolution/spec.md)。

## 2. 脚本三分类（D8）

这张图回答什么问题：哪些脚本随包、哪些留在消费方、哪些由 init 生成，各用什么方式引用？
```mermaid
flowchart LR
    Config["钩子／选择器配置"]
    Init["3d init"]
    Config -->|"钩子或选择器的 from: package"| Bundled
    Config -->|"harness.scripts.overrides[name].from: repo"| Project
    Init -->|"从模板生成，不走钩子解析"| Units

    subgraph Bundled["随包（3c 搬迁）"]
        B1["archive-readiness.sh、browser-leak-guard.sh、change-abandon.sh<br/>concurrency-status.sh、constraint-digest.sh、constraint-read-trace.sh<br/>diagrams-trace.sh、feedback.sh、gate-status.sh、harness-retro.sh"]
        B2["merge-spec-family.sh、review-trace.sh、router-discipline.sh<br/>scenario-trace.sh、split-spec-family.sh、test-assets.sh"]
        B3["change-scope.sh、domain-history.sh、check-tasks-tail.sh<br/>ui-prototype-check.sh、ui-verification-trace.sh<br/>随包脚本已有的 *.smoke.sh 同归属"]
    end
    Project["消费方仓库<br/>test-patrol.sh、check-standards.sh、constraint-coverage.sh<br/>doc-impact.sh、scripts/dev/start-dev.sh"]
    Units["部署资产（scripts/harness/systemd/）<br/>syntopica-browser-leak-guard.service<br/>syntopica-browser-leak-guard.timer"]
```
图不表达的约束：本 change 只定解析协议和归属；物理搬包、init 模板和消费方脚本的配置 DSL 均不在本轮范围内。
