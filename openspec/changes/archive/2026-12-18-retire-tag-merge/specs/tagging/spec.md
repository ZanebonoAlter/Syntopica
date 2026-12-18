# tagging

<!-- domain: semantic-board, ui -->

## MODIFIED Requirements

### Requirement: Tagging domain package structure

<!-- from: tagging-domain (2026-05-13 backend-package-restructure) -->
<!-- kind: impl -->

系统 SHALL 将标签相关代码组织为 `internal/tagmanagement/` 域，包含以下子包：

- `tagging/` 根层：`routes.go`（路由注册）、`wire.go`（依赖装配）
- `tagging/models/`：标签域数据模型
- `tagging/repository/`：仓储与队列持久化
- `tagging/handler/`：HTTP 处理器
- `tagging/service/`：业务服务，含下列子包
  - `service/core/`：标签生命周期编排（`article_tagger.go`、`tag_queue.go`）、标签提取（`extractor_enhanced.go`、`extractor_section.go`）、向量与队列、共享 helper
  - `service/board/`：辅助标签入库、SemanticBoard 匹配、升级建议、回填
  - `service/watched/`：关注标签管理
  - `service/entity/`：实体身份层（影子态）
  - `service/auxlabel/`、`service/auxrepair/`：辅助标签描述生成与修复
  - `service/boardhealth/`、`service/sourcestats/`、`service/related/`：体检、来源构成、相关事件

**【2026-11-12 本 change 起生效】`tagging/extraction/` 子包已不存在**——提取逻辑并入 `service/core/`，规则词兜底函数 `ExtractTopics` 随 `retire-heuristic-tag-fallback` 退役删除（本 requirement 的包结构描述此前仍停留在 `internal/domain/tagging/` 时代的旧布局，本次一并拉回实际结构）。

编排层（`service/core/article_tagger.go`）SHALL 在进入提取前按 `articles.content_form` 分流：`aggregate` 走栏目切片 map-reduce 聚合路径，`mono` 与空值走原有提取路径。聚合路径的切片器为纯代码（无 LLM 调用），其逐片 LLM 提取与跨片去重属于编排层职责；提取逻辑只做单次纯文本提取。

#### Scenario: 依赖方向全部单向

- **WHEN** 检查 tagging 域内的 import 关系
- **THEN** 依赖方向为 `handler → service/<子包> → service/core`、`repository → models`；`service/core` 不反向依赖任何 `service` 子包，不存在反向依赖或循环依赖

#### Scenario: extraction 子包只做文本提取

- **WHEN** 标签提取函数（`service/core/extractor_enhanced.go` 的 `ExtractTags`）被调用
- **THEN** 返回单次 LLM 调用的解析结果，不执行 embedding 匹配或层级放置

#### Scenario: 按 content_form 分流

- **WHEN** 一篇 `content_form = 'aggregate'` 的文章进入打标编排
- **THEN** 走聚合路径（切片 → 逐片融合提取 → 跨片去重），`mono` 或空值文章走原有提取路径

### Requirement: ref_count 自动维护

<!-- from: semantic-label-model (2026-08-22 analysis-remediation) -->

系统 SHALL 在 tag 关联或取消关联辅助标签时，自动增减对应辅助标签 semantic_label 的 ref_count。系统 SHALL 在 topic_tag 被删除（含 CleanupOrphanedTags 和 HardMergeTags）时，重新计算受影响辅助标签的 ref_count，确保 ref_count 始终反映实际的 topic_tag_semantic_labels 关联数量。SemanticBoard 的 tag_count SHALL 从 topic_tag_board_labels 聚合计算，不复用 ref_count。

#### Scenario: 新 tag 关联辅助标签
- **WHEN** tag 关联到 semantic_label "AI"（当前 ref_count=10）
- **THEN** ref_count 更新为 11

#### Scenario: topic_tag 被删除后 ref_count 重算
- **WHEN** orphan topic_tag #42（关联 aux label #7 和 #8）被 CleanupOrphanedTags 硬删除
- **THEN** aux label #7 和 #8 的 ref_count SHALL 重新计算为 topic_tag_semantic_labels 中实际剩余的行数

#### Scenario: HardMerge source tag 删除后 ref_count 重算
- **WHEN** HardMergeTags 删除 source tag（关联 aux label #3），将其文章迁移到 target tag
- **THEN** aux label #3 的 ref_count SHALL 重新计算为当前 topic_tag_semantic_labels 中实际关联数

#### Scenario: 存量 ref_count 校准
- **WHEN** 执行一次性存量校准脚本
- **THEN** 所有 label_type='auxiliary' 的 semantic_labels.ref_count SHALL 更新为 topic_tag_semantic_labels 中对应的实际计数

### Requirement: 状态机字段的 GORM default tag 保留

<!-- from: tagging-domain (2026-05-13 backend-package-restructure) -->

TopicTag 的 `Status` 字段 SHALL 保留 GORM `default:` tag（`default:active`）。该 tag 为功能必需而非风格选择：无 `default:` tag 时 GORM 对零值字段显式 INSERT `""`，DB 层 DEFAULT 无机会生效，产生非法状态行破坏 `status='active'` 类严格过滤（getBoardArticles 等）。其余非状态机字段的 tag 剥除治理（a0b03bdc）维持不变。`SemanticLabel.ContextLayers` 的默认值 SHALL 由 `BeforeCreate` 钩子填充（JSON 数组 default tag 在 reflect.StructTag 语法下无法表达，`\"` 转义写法会损坏 GORM tag 解析导致显式写 NULL）。

#### Scenario: 新建 TopicTag 未显式设 status 默认 active

- **WHEN** 以 GORM Create 插入 TopicTag 且不设置 Status 字段
- **THEN** 落库行 status='active'（GORM default tag 生效，DB DEFAULT 兜底），而非空串
- **AND** `getBoardArticles` 的 `status='active'` 过滤可命中该 tag

#### Scenario: 新建 SemanticLabel 未显式设 context_layers 由 DB DEFAULT 填充

- **WHEN** 以 GORM Create 插入 SemanticLabel 且 ContextLayers 为 nil
- **THEN** INSERT 语句不显式写该列，落库值为 DB DEFAULT `["week","month","year","all"]`，不触发 not-null 约束错误

#### Scenario: jsonb default tag 转义正确性

- **WHEN** 检查 `SemanticLabel.ContextLayers` 的 GORM tag 字面量
- **THEN** default 表达式内为原生双引号（`default:'["week","month","year","all"]'`），不含反斜杠转义（Go 反引号字符串中 `\"` 是字面反斜杠，会损坏 GORM 解析导致显式写 NULL）

### Requirement: 跨片去重与文章级上限

<!-- from: aggregate-tagging (2026-08-22 aggregate-article-tagging) -->

聚合路径 SHALL 以纯代码方式跨片去重（按 `Slugify(label)`，重复时保留首栏目出现者）并将文章级标签上限设为 15。语义级撞车（不同措辞指同一话题）SHALL NOT 在本次提取链路中新增 LLM 仲裁调用。

聚合路径全部片处理完成后标签数为 0（全片失败或全部空产出）时 SHALL 回落 mono 提取路径（单次调用 LLM 提取），SHALL NOT 让聚合型文章以 0 标签结束打标。【2026-11-12 本 change 起生效】回落链路 SHALL NOT 再含 heuristic（规则词）兜底——规则词兜底打标整体退役（`extractor_heuristic.go` 整文件删除、`extractWithHeuristic` 与 `legacyExtractTopics` 两处兜底分支删除）；mono 提取失败时 SHALL 返回错误、文章不写任何标签，打标任务标记失败并进入既有队列退避重试。「不为 0 标签收尾」的口径随之收窄为「不因聚合切片本身的问题而放弃 mono 回落」。

#### Scenario: 同名标签跨片去重

- **WHEN** "工具推荐"片与"正文整理"片产出了同名标签 "Kubernetes"
- **THEN** 该标签只保留一份，归属首栏目出现的片（score 更高）

#### Scenario: 文章级上限截断

- **WHEN** reduce 后候选标签共 17 个
- **THEN** 按片顺序与片内优先级保留前 15 个入库

#### Scenario: 全片失败回落 mono 路径

- **WHEN** 某聚合文章的所有栏目片提取均失败（或全部返回空候选）
- **THEN** 该文章走 mono 提取路径打标（单次调用 LLM 提取，不含 heuristic 兜底），回落原因记录在日志；mono 提取成功则标签数不为 0，mono 也失败则该文章判任务失败、不写任何标签（不产出规则词泛词）

### Requirement: Unified worker lifecycle

<!-- from: tagging-domain (2026-05-13 backend-package-restructure) -->
<!-- kind: impl -->

系统 SHALL 通过 `tagging/workers.go` 暴露 `StartAllWorkers()` 和 `StopAllWorkers()` 函数，统一管理 TagQueue、EmbeddingQueue、BackfillQueue 三个 worker 的启动和停止。

#### Scenario: runtime.go 收敛

- **WHEN** `runtime.go` 调用 `tagging.StartAllWorkers()` 和 `tagging.StopAllWorkers()`
- **THEN** 3 个 worker 按正确顺序启动和停止，功能等价于原来手动调用
