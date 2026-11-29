<!-- domain: harness -->

# Purpose

并发 change 协调机制：让同一共享工作树上的多个并发 change 互相知晓存在与文件归属，消除归档验证的重复执行、重复探索与交叉污染。核心手段是事实库聚合的文件归属地图（change → 编辑文件集合）+ 拉模式态势查询 + commit 与归档解耦。明确不走 system prompt 注入通道（时变数据会破坏前缀缓存）。

## Requirements

### Requirement: 文件归属地图落库

harness 层 SHALL 将"归属某 change 的会话累计编辑过的仓库文件路径"聚合为 `edit.map` 事件落事实库：quality-gate 在 turn_end 检出会话内增量路径时，若会话已绑定 change（stage.set 的 boundChange，过渡期双读 mode.set），SHALL 将本回合新增/变化路径合并进该 change 的归属集合（事件 change 列为绑定的 change，payload 含累计路径集合）。合并后集合与该 change 已有快照**逐项全等**时 MUST NOT 追加新快照（未变化不落库，避免同一集合被每回合重复记账）。无绑定 change 的会话路径 SHALL NOT 计入任何 change 归属。同一文件被两个及以上 change 的归属集合同时包含时，concurrency-status 输出中 MUST 将该文件标记为冲突文件。

**工具自管文件剔除（采集侧）**：openspec CLI 的归档移动产物与元数据（`openspec/changes/archive/**`、`openspec/changes/*/.openspec.yaml`）SHALL NOT 计入任何 change 的归属集合——这些路径变化源于工具操作而非 change 的实际工作范围，混入归属集合会污染 doc-impact 对账与并发态势对照。仓库级共享文档（`AGENTS.md` 等）SHALL 保留在归属集合中（并发冲突感知需要），其对 doc-impact 的影响在 verify 消费侧由黑名单过滤（见 doc-impact-gate capability）。

#### Scenario: 编辑路径按绑定 change 聚合

- **WHEN** 会话绑定 change `foo` 且本回合编辑 `backend-go/internal/dataenrichment/a.go`，另一会话绑定 change `bar` 编辑 `backend-go/internal/admin/b.go`
- **THEN** 事实库中 change `foo` 与 `bar` 的归属集合分别含各自文件，互不串扰

#### Scenario: 路径集合未变化时不追加快照

- **WHEN** 会话绑定 change `foo`，本回合编辑的文件全部已在 `foo` 的既有归属集合中
- **THEN** MUST NOT 追加新的 `edit.map` 行；消费方取最新一条仍是完整集合

#### Scenario: 归档移动产物不计入归属

- **WHEN** 会话绑定 change `foo` 时执行 `openspec archive <other-change>`，openspec CLI 移动/改写 `openspec/changes/archive/<other-change>/**`（含 `.openspec.yaml`）
- **THEN** 这些路径不出现在 `foo` 的归属集合中（采集侧剔除），后续 verify 消费时无需再过滤该来源

#### Scenario: 同文件双 change 触碰标记冲突

- **WHEN** change `foo` 与 change `bar` 的归属集合均含 `backend-go/internal/app/router.go`
- **THEN** concurrency-status 输出中该文件带冲突标记

#### Scenario: 无档会话不计入归属

- **WHEN** 未绑定 change 的会话编辑 `front/app/a.vue`
- **THEN** 该路径不出现在任何 change 的归属集合中

### Requirement: 并发态势拉取单一入口

`scripts/harness/concurrency-status.sh` SHALL 作为并发态势的唯一拉取入口，只读查询事实库与 openspec 状态，输出三段：①活跃 change 清单（名称、绑定 session、最近活动时间）；②当前 git 脏文件 × 归属地图对照（归属本 change / 归属其他 active change / 无归属三类分列，冲突文件带标记）；③近期（默认 6 小时）gate.check 验证流水摘要（change、命令、结果、时刻）。态势数据 MUST NOT 进入 system prompt 注入通道（时变内容破坏前缀缓存），仅在 Agent 主动查询、spec-gate 检查、编排流程步骤三类挂点以命令输出形态出现。脚本 MUST 只读（不写事实库、不写 git）。

#### Scenario: 归档验证前拉取态势

- **WHEN** Agent 在 change `foo` 归档验证前运行 `bash scripts/harness/concurrency-status.sh foo`
- **THEN** 输出列出树上脏文件的归属（含归属其他 active change 的文件清单）与近 6 小时验证流水，Agent 据此判断是否需要先拆 commit

#### Scenario: 脚本只读安全

- **WHEN** 运行 concurrency-status.sh 时事实库被其他进程写入
- **THEN** 脚本以只读连接查询（WAL 并发读），无任何写入或锁阻塞失败

### Requirement: 归档前并发检查

spec-gate 在归档命令拦截时 SHALL 增加并发检查：git 脏文件中存在归属其他 active change 且未 commit 的文件时，输出 warn 级提示（steer 消息通道，含文件清单与归属 change 名），SHALL NOT block（归属为启发式聚合，误 block 会卡死正常归档）。归属地图冷启动期（事件词汇上线前的存量脏文件无归属记录）或全部脏文件无归属时，SHALL 跳过该检查不产生 warn。

warn 输出 SHALL 为**边沿触发**（同会话同指纹至多一条）：指纹取自本次文件清单**排序去重后**的内容摘要，清单未变的重试尝试 MUST NOT 重复投递 warn；文件清单变化时视同首见重新输出；上一次 warn 过、本次检查转干净（exit 0）时 SHALL 输出一行「已转净」收尾并清除指纹态。指纹态 MUST 与会话生命周期绑定（会话边界清零、session compact 后重发一次），MUST NOT 跨会话复用。`policy.decision(action=warn, reasonCode=concurrent-dirty-tree)` 记账与展示走同一边沿（同指纹会话内至多一条）。

#### Scenario: 树上有其他 change 归属文件时 warn

- **WHEN** 归档 change `foo` 时 git 脏文件含归属 active change `bar` 的 `backend-go/x.go`
- **THEN** spec-gate 输出 warn 提示（含文件与 `bar` 名），归档命令本身不被阻断

#### Scenario: 冷启动跳过

- **WHEN** 脏文件均无归属记录（edit.map 上线前的存量文件）
- **THEN** spec-gate 跳过并发检查，零额外输出

#### Scenario: 同指纹重试静默

- **WHEN** 同一会话内对同一 change 连续多次归档尝试，脏文件清单未变（排序去重后指纹相同）
- **THEN** 仅首次尝试输出 warn 与一条 `concurrent-dirty-tree` 记账，后续尝试零 steer 消息、零 warn 记账（block 判定与检查①-④' 结果不受影响）

#### Scenario: 清单变化重新输出

- **WHEN** 前一次尝试已 warn，本次尝试脏文件清单变化（新增/减少归属他 change 的文件）
- **THEN** 本次按新指纹重新输出完整 warn 并再记一条

#### Scenario: 转净收尾一行

- **WHEN** 前一次尝试已 warn，本次检查 exit 0（树上无归属其他 change 的未 commit 文件）
- **THEN** 输出一行「已转净」收尾提示并清除指纹态，后续尝试恢复首见语义

#### Scenario: 新会话首见重新提醒

- **WHEN** 归档 warn 在上一会话已投递，新会话再次归档且清单未变
- **THEN** 新会话首次尝试仍输出 warn（会话边界清零，MUST NOT 跨会话去重）

### Requirement: commit 与归档解耦约定

change 主体实现完成且满足主体 commit 资格（quality-gate turn_end 增量门禁全绿 + 影响包测试通过）时，Agent SHALL 先做主体 commit（按归属地图 `git add` 本 change 文件），MUST NOT 等归档才 commit。归档流程 SHALL 另起归档 commit（spec 同步 + flow 溯源收尾）。主体 commit 后挂在 active 状态等待实战验证的 change（如 harness 类）SHALL 保持磁盘文件不变（commit 不改变工作树内容，运行时行为不受影响）；实战验证发现问题的修复以 fixup commit 追加。主线程派发子线程前 SHALL 运行一次并发态势拉取作为编排步骤。

#### Scenario: 门禁绿即主体 commit

- **WHEN** change `foo` 主体实现完成、增量门禁全绿且影响包 `go test` 通过，树上另有 change `bar` 的脏文件
- **THEN** Agent 按归属地图仅 add `foo` 的文件做主体 commit，`bar` 的文件留在工作树

#### Scenario: harness change 挂验证不受 commit 影响

- **WHEN** harness 类 change `h` 主体 commit 后仍在 active 状态等待其他 change 执行中实战验证
- **THEN** `h` 的磁盘文件内容与 commit 前一致，pi 运行时加载行为不变；验证发现问题后修复以 fixup commit 追加且可 revert
