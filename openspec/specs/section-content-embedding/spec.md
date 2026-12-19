<!-- domain: topic-graph, daily-report -->

## Purpose

日报 section embedding 的内容化生成与历史回刷：section 向量基于所聚 tag 的事实信息（label/description/代表文章摘录）而非 cluster_label 标题文本，打破「lane 命中 section 标题冻结 → 质心永不漂移 → 同域 tag 无限吸附」的回声闭环。

## Requirements

### Requirement: Section embedding 内容化生成

系统生成日报 section 时，section 的 embedding SHALL 基于**该 section 实际聚合的内容**生成，而非 `cluster_label` 标题文本。embedding 文本 SHALL 按以下规则组装（确定性，不含 LLM 生成产物）：

1. 主体：该 section `cluster_tag_ids` 内每个 tag 依次拼接 `label`、`description`（非空时，前缀「：」）、`ArticleContext` 代表文章摘录（非空时，前缀「；代表文章：」，单 tag 截断 100 runes）；
2. 各 tag 片段以换行连接，总长截断 480 runes（按 embedding 网关单条输入 512 token 上限校准，2026-08-22 实测 545 token 文本被拒）；
3. 兜底链：section 无 tags 时 SHALL 依次退化为 thread 标题拼接、`cluster_label` 文本。

生成时机 SHALL 保持 threads 收集之后、同日合并之前（embedding 基于合并前的 tag 分组）。

#### Scenario: 内容化 embedding 正常生成

- **GIVEN** 某 section 聚合 3 个 tag，各有 label/description，其中 1 个有 ArticleContext
- **WHEN** 编排流水线执行到 section embedding 生成步骤
- **THEN** 系统 SHALL 将 3 个 tag 的 label+description+代表文章摘录拼接文本送入全局 embedding 模型（CapabilityEmbedding），结果写入该 section 的 embedding 列

#### Scenario: 空 tags 兜底

- **WHEN** 某 section 的 cluster_tag_ids 为空但存在 threads
- **THEN** 系统 SHALL 以 thread 标题拼接文本生成 embedding；若 threads 亦为空，SHALL 以 cluster_label 文本生成

#### Scenario: 截断上限

- **GIVEN** 某 section 聚合 10 个 tag，拼接文本总长 5000 runes
- **WHEN** 组装 embedding 文本
- **THEN** 系统 SHALL 将文本截断至 480 runes 后送嵌入

### Requirement: Section embedding 历史回刷

现有 `POST /api/daily-reports/backfill-embeddings` 端点 SHALL 扩展支持两种模式，回刷文本 SHALL 与流水线内容化规则一致（从 DB 反查 tag label/description/代表文章上下文组装）：

- **补缺模式（默认）**：对 `embedding IS NULL` 的 section 按内容化规则生成 embedding（替换旧 cluster_label 口径）；
- **重算模式（`recompute=true`）**：对范围内全部 section（含已有 embedding）重算，范围由可选 `board_id`（缺省全部 board）与 `since_days`（缺省 30，0 表示不限）限定。

两种模式完成后 SHALL 对受影响 topic 重算 centroid，再重建相关 board 的跨日 section 关系。单个 section 的嵌入失败 SHALL 跳过并计数，不阻塞整体回刷。

#### Scenario: 重算模式回刷指定板块

- **WHEN** 调用 `POST /api/daily-reports/backfill-embeddings?recompute=true&board_id=5&since_days=30`
- **THEN** 系统 SHALL 对 board 5 近 30 天的全部 sections 按内容规则重算 embedding，刷新相关 topic centroid 并重建 board 5 的跨日关系，日志返回统计

#### Scenario: 补缺模式口径统一

- **WHEN** 调用 `POST /api/daily-reports/backfill-embeddings`（无参数）
- **THEN** 系统 SHALL 对无 embedding 的 sections 按内容化规则（而非 cluster_label 文本）补齐，后续流程同重算模式

#### Scenario: 单条嵌入失败不阻塞

- **WHEN** 回刷过程中某 section 的 embedding 调用失败
- **THEN** 系统 SHALL 跳过该 section（保留原 embedding）并继续处理其余 sections，统计中跳过计数 +1

### Requirement: Section embedding 瞬时失败有界重试

日报生成阶段的 section 向量批量调用失败时，系统 SHALL 就地按固定节奏重试，而不是首次失败即放弃。只有「可能自愈」的失败才重试：provider 标记为可重试的错误（网络断连、超时、限流一类），或返回向量数少于输入数（含空结果）；多绑定时任一绑定可重试即重试。路由未配置、provider 类型不支持这类不可重试错误 SHALL NOT 重试。重试 SHALL 为最多 3 次尝试（首次 + 2 次重试），两次重试前分别等待 2 秒、6 秒；等待期间上下文被取消 SHALL 立即停止并返回取消原因，SHALL NOT 继续调用向量服务。

#### Scenario: 首次失败重试后成功

- **GIVEN** 向量服务在日报生成到 section 向量步骤时首次返回可重试错误（连接被对端关闭）
- **WHEN** 系统执行该步骤
- **THEN** 系统等待后重试一次即成功，共 2 次尝试、1 次等待
- **AND** 各 section 按既有规则写入向量，泳道归属照常进行（不出现 unmatched）

#### Scenario: 不可重试错误不重试

- **GIVEN** 向量调用返回的不是可重试错误（如路由未配置任何绑定）
- **WHEN** 系统执行 section 向量步骤
- **THEN** 只有 1 次尝试、0 次等待，按既有降级继续生成日报

#### Scenario: 向量数不足视同失败

- **GIVEN** 向量服务返回成功但向量数少于输入数（含 0 个）
- **WHEN** 系统执行 section 向量步骤
- **THEN** 该次结果不被采用，按可重试失败处理；重试耗尽后同样保持降级并留痕

#### Scenario: 等待中上下文取消

- **GIVEN** 首次调用失败且任务在等待重试期间被取消
- **WHEN** 等待结束条件满足
- **THEN** 系统立即返回取消原因，不再发起后续调用
- **AND** 该取消只记 warn 级日志，不按「向量服务失败」记 error

### Requirement: Section embedding 重试耗尽的降级与留痕

重试成功 SHALL 与首次成功完全等价：各 section 按既有规则写回向量与模型名，后续泳道归属照常进行。重试耗尽 SHALL 保持既有降级：相关 section 无向量、归属 unmatched、日报照常生成；并 SHALL 以 error 级日志记录版块 id、尝试次数、受影响 section 数。重试 SHALL NOT 改变 section embedding 的文本组装、生成时机与「整份日报一次批量」的调用形状。

#### Scenario: 重试耗尽保持降级并留痕

- **GIVEN** 向量服务连续 3 次返回可重试错误
- **WHEN** 系统执行 section 向量步骤
- **THEN** 共 3 次尝试、2 次等待后该步骤以失败结束
- **AND** 相关 section 无向量、归属 unmatched，日报仍正常生成
- **AND** 日志中出现 error 级记录，含版块 id、尝试次数与受影响 section 数
