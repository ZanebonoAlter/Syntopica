# Design Diagram · 主体词的两条写入路径 + 单条约束怎么判

三个图各回答一个问题：图 1 讲主体词从哪进、请求里必须带什么；图 2 讲一条约束在「有参照锚」和「没有参照锚」时各走哪条路；图 3 讲 required 真拦之后一段内容会落到哪。

## 图 1 · 主体词从哪进、谁先谁后、为什么新建不走「补一刀」

这张图回答什么问题：修正工作面保存主体词时请求里必须带什么、反馈从哪回来；新建泳道时主体词为什么必须随建泳道一次提交，而不是建完再补发一次保存。

```mermaid
sequenceDiagram
    participant U as 用户
    participant D as 辅助标签弹窗（修正工作面）
    participant C as useLaneCorrection（草稿 / 保存）
    participant P as PUT /topics/:id/constraints
    participant N as 新建泳道面板（草稿态）
    participant M as POST /persistent-topics/manual
    participant DB as 话题行 + 约束行 + 主体词列

    rect rgb(245, 245, 245)
        note over U,DB: 路径 A：修正工作面改主体词
        U->>D: 添加「DeepSeek」（只进草稿）
        U->>D: 点右栏「保存」
        D->>C: 逐项提交草稿项
        C->>P: constraints = 完整约束基线 + subject_terms + subject_aliases
        Note over C,P: 接口对 constraints 是全量覆盖：不传 = 清空
        P->>DB: 同一事务写约束行与主体词列
        P-->>C: data.term_feedback（命中 / 可判定 / state / hint）
        C-->>D: 更新基线与反馈
        D-->>U: 主体词区出现汇总行与逐行徽标
    end

    rect rgb(240, 248, 255)
        note over U,DB: 路径 B：新建泳道时一起填
        U->>N: 填标签、约束、主体词、别名（草稿）
        U->>N: 点「保存」
        N->>M: label + section_ids + constraints + subject_terms + subject_aliases
        M->>DB: 同一事务：话题行 + 首义留痕 + 约束行 + 主体词列
        M-->>N: 话题已建，关窗（不展示反馈）
        Note over N,M: 任一项非法则整单拒绝，面板与草稿保留
    end
```

图不表达的约束：不画弹窗内部的表单与校验（见 `ui-design.md`）；不画约束在生成日报时怎么判（见图 2）。

## 图 2 · 一条约束怎么判：哪条路读距离，哪条路读文字

这张图回答什么问题：改完以后，一条约束在「有参照锚」和「没有参照锚」两种情况下分别走哪条路、各自吃什么输入、各自出什么结论。

```mermaid
flowchart TD
    A["一条约束 i（required 或 preferred）"] --> B{"同向量空间里<br/>有其它约束锚可比？"}

    B -- "有：两条及以上约束" --> C["相对偏好（不变）<br/>输入：向量轨（有向量的标签）<br/>d(t,A_i)+margin 小于 d(t,A_j)，且 d 小于 max_distance"]
    C --> D{"判得出吗"}
    D -- "有标签满足" --> HIT["被覆盖"]
    D -- "都不满足" --> MISS["未覆盖"]
    D -. "可比标签全被跨空间跳过" .-> UNK["不可判 → 放行"]

    B -- "没有：只有这一条" --> E["字面命中（新）<br/>输入：文本轨（本组全部有效标签）<br/>不读距离、margin、max_distance"]
    E --> F{"本组有标签文本？"}
    F -. "一条都没有" .-> UNK
    F -- "有" --> G{"任一标签文字含约束词？<br/>约束词是主体词时，别名也算"}
    G -- "含" --> HIT
    G -- "都不含" --> MISS

    HIT --> R{"是 required 还是 preferred"}
    MISS --> R
    R -- "required" --> R1["全部被覆盖 → 满足，照常归属<br/>有未覆盖 → 违反，不锚定到该话题"]
    R -- "preferred" --> R2["不拦截<br/>命中 → 进同距仲裁、为该段解析主体标签<br/>未命中 → 不点亮"]
```

图不表达的约束：不画多条 required 分腿覆盖的细节（全部要覆盖，口径不变）；不画范围证据与主体证据两道闸（daily-report 红线 77，照旧）；不画 L2 提示词里偏好术语栏的渲染（静态列出，不读命中）。

## 图 3 · required 真拦之后，一段内容会落到哪

这张图回答什么问题：一段内容（lane group）从进闸门到落定，有哪几种合法状态；哪些落点是新口径下多出来的。

```mermaid
stateDiagram-v2
    state "待判定" as S0
    state "按距离分桶（约束不再插手）" as S1
    state "L2 约束复裁" as S2
    state "落到别的泳道" as S3
    state "新建候选（l3）" as S4

    [*] --> S0: lane group 带着一组标签进闸门
    S0 --> S1: 话题没有约束行
    S0 --> S1: required 全部被覆盖（字面含 / 相对偏好成立）
    S0 --> S1: required 不可判（放行）
    S0 --> S1: 本组没有向量也没有标签文本（跳过检查）
    S0 --> S2: required 有未覆盖
    S2 --> S3: LLM 选中另一条满足约束与主体证据的泳道
    S2 --> S4: LLM 仍选违例话题 → 候选集外降级 new
    S2 --> S4: LLM 调用失败
    S1 --> [*]
    S3 --> [*]
    S4 --> [*]
```

图不表达的约束：从「L2 约束复裁」直接挂回违例话题这条边**不存在**（spec「约束对归属判定的影响」）；不画 preferred（它不拦截，只影响同距仲裁，见图 2 右下）；不画 L1 / L2 / L3 按距离分桶的内部规则。

## 拿真实内容对图 2（board 3030 / 泳道 #2888，required「DeepSeek」，别名 深度求索 / dsh）

| 小节的标签 | 现在（距离 小于 0.55 即满足） | 以后（字面命中） |
| --- | --- | --- |
| AI 图标设计（离锚 0.30，不含词） | 满足 | **违反**，不进 #2888 |
| DeepSeek Flash 性能下降 | 满足 | 满足（含约束词） |
| DSH 插件市场上线、dsh-market-pro | 满足 | 满足（别名，2026-12-07 真实段落） |
| 深度求索发布新模型，且没有向量 | 满足 | 满足（文本轨不要求向量） |
| 两三条约束的泳道（如 #2687 英伟达 + 黄仁勋） | 相对偏好 | 相对偏好，逐字不变 |
