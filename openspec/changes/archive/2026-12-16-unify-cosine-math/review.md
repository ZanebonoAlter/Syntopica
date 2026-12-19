# review.md — unify-cosine-math（code-review）

> 审查对象：commit `d5a1255c`（HEAD）相对父提交 `f43e7690`。对照：`specs/cosine-math/spec.md` 5 个 Scenario、`design.md` D1~D4、`intent.md` G1/G2/N1~N4。审查日期 2026-12-16。

## 结论

**阻断 0 · 应修 0 · 建议 6。**

一句话：这次改动就是把「5 个函数各自手算余弦」改成「5 个函数都转发给同一个 `vecutil`」，实测新旧结果**逐位一致**（含 NaN / ±Inf / 次正规 / 上下溢 / 6 万多组随机向量，arm64 原生编译），5 个包装的哨兵值原样（相似度族 0、距离族 `math.MaxFloat64`），导出签名与调用点没动，其余余弦实现一行没改。可以归档。

6 条建议都是「顺手补」级别：`boardhealth.cosineSim` 是 5 个包装里唯一没测试钉住哨兵的；一条老注释把哨兵写成 `+Inf`；spec 有一句话写得太宽（归档进主规范后会把没动的 airouter/discovery 也读成违规）；仓库内的随机对拍取样偏窄；tasks 两条文案自相矛盾；内核把同一段循环写了两遍。

**逐位不等风险：无。** 依据见「实测记录」#3/#4/#5。

## 实测记录

环境：go1.27.1 linux/arm64（树莓派），负载检查 `awk '$1>=2.5{exit 2}' /proc/loadavg` 每次跑前通过（0.1~1.9）。临时文件放 `/tmp/syntopica-review-b3.p1h1bk`（已删），仓库零写入——对拍测试用 `go test -overlay` 虚拟注入，不落盘。

| # | 检查项 | 方法 / 命令 | 结果 |
| --- | --- | --- | --- |
| 1 | 提交只碰 12 个文件，其余余弦实现零改动 | `git diff --name-only d5a1255c^ d5a1255c`；再对该清单 ∩ {airouter, entity_repository, discovery, daily_report_merge, dedup, thread_relations, parity, float32 聚类, `<=>` 所在 15 个文件} 求交 | 12 文件与 brief 一致；交集为空。`go.mod` / `go.sum` 不在提交内 |
| 2 | 新包边界 | `go list -deps -f '{{if not .Standard}}{{.ImportPath}}{{end}}' ./internal/platform/vecutil/`；`go build ./...` | 非标准依赖只有自己；`Imports=[math]`；测试文件用 testify（既有依赖，go.mod 未动）；build 通过 → 无环 |
| 3 | 内核 vs 旧公式逐位对拍 | overlay 注入 `vecutil` 包：旧 5 个函数体用 `git show d5a1255c^:<file> \| sed -n '<func 行范围>p'` 逐字提取（只改函数名），与新内核同编译进一个二进制；`math.Float64bits` 比较 | **60,796 组**（27 形状边界 + 768 特殊值两两组合 + 60,000 随机，8 个量级 regime 含全比特空间，维度 1~1024）：相似度族 182,388 次比较 0 不一致；距离族 121,592 次 0 不一致；非法输入 14,231 组旧实现全部返回精确哨兵 |
| 4 | 5 个真实包装 vs 旧函数体逐位对拍 | overlay 分别注入 `board` / `boardhealth` / `topicgraph/service` / `topicgraph/repository` 四个包，直接调真实包装函数 | 每包 **30,526 组**（20 形状 + 507 特殊值 + 30,000 随机），5 个包装全部 0 不一致 |
| 5 | 累加顺序 / 表达式 / 边界条件 | 逐行对照 `git show d5a1255c^:<file>` 与 `vecutil/cosine.go` | 单循环 `dot += a[i]*b[i]; na += a[i]*a[i]; nb += b[i]*b[i]` 同序；`dot / (math.Sqrt(na) * math.Sqrt(nb))` 同式；距离 `1 - dot/(math.Sqrt(na)*math.Sqrt(nb))` 同式。长度判断：旧 `len(a)==0 \|\| len(b)==0 \|\| len(a)!=len(b)` vs 新 `len(a)!=len(b) \|\| len(a)==0`，真值表四行全等价（b 空且 a 非空 ⇒ 长度必不等）。额外验证 `1 - Cosine(a,b)` 与 `CosineDistance` 在合法输入上 100,675 组逐位相同 |
| 6 | arm64 浮点融合（FMA）是否影响结论 | `go build -gcflags=-S ./internal/platform/vecutil/` 看汇编 | 内核编出 `FMADDD`（乘加融合）。旧实现语句形状相同 → 同样融合，#3/#4 的 0 不一致已把融合路径一起验过；跨架构时新旧同步（都融合或都不融合），本 change 不引入新风险 |
| 7 | 影响包测试 | `cd backend-go && GOMAXPROCS=2 go test -short -count=1 -p 2 ./internal/platform/vecutil/ ./internal/tagmanagement/service/board/ ./internal/tagmanagement/service/boardhealth/ ./internal/topicgraph/service/ ./internal/topicgraph/repository/` | 5 包全 ok（4.1s） |
| 8 | 新增包装测试确实执行 | 同上加 `-run Wrapper -v` | board / topicgraph service / topicgraph repository 三条 PASS；boardhealth「no tests to run」 |
| 9 | 静态检查 | `go vet`（5 包）、`gofmt -l`（9 个 Go 文件）、`golangci-lint run`（5 包） | vet 0、gofmt 干净、lint `0 issues.` |
| 10 | 导出签名与再导出 | `grep -rn 'board.CosineSimilarity'`；diff 上下文行 | `tagmanagement/service/service.go:129` `CosineSimilarity = board.CosineSimilarity` 原样；`func CosineSimilarity(a, b []float64) float64` 签名行未变 |
| 11 | spec 5 个 Scenario 的测试覆盖 | 读 `cosine_test.go` + 3 个包装测试 + 既有 `watch_materialize_sentence_test.go:18` | Scenario 1/2/4/5 有测试；Scenario 3「相似度族→0」：board ✓（新）、watch ✓（既有）、**boardhealth ✗**（见 R-1） |
| 12 | depguard | 读 `backend-go/.golangci.yml:40-48` | platform 包不匹配任何 boundary 规则（天然豁免），与 proposal「不触 depguard」一致 |

## 问题

### R-1 2026-12-16【Low】`boardhealth.cosineSim` 的「非法输入→0」没有测试钉住
- **状态**：已修复
- **修复说明**：新增 `boardhealth/cosine_wrapper_test.go` 钉住非法输入→0（长度不等/空/零模长/同向 1）。
- **位置**：`backend-go/internal/tagmanagement/service/boardhealth/metrics.go:21`；对照 `openspec/changes/unify-cosine-math/specs/cosine-math/spec.md:19`
- **问题**：spec Scenario「相似度族非法输入返回 0」点名 3 个函数，design D3 的目的是「防以后有人把包装改回 error 或改哨兵」。新增的 3 个包装测试只覆盖 `board.CosineSimilarity`，watch 那个靠既有用例，`boardhealth.cosineSim` 没有任何直接用例——5 个包装里它是唯一没被钉住的。行为本身没问题（本次 overlay 对拍 30,526 组 0 不一致），缺的只是回归防线。
- **证据**：`grep -rn 'cosineSim' backend-go/internal/tagmanagement/service/boardhealth/*_test.go` 为空；`go test -run Wrapper -v ./internal/tagmanagement/service/boardhealth/` 输出 `[no tests to run]`。
- **建议**：加 `boardhealth/cosine_wrapper_test.go`，照抄 `board/cosine_wrapper_test.go` 那 4 行断言（长度不等 / nil / 零模长 → 0，同向 → 1）。

### R-2 2026-12-16【Low】`cosineDistance` 的注释仍写 `return +Inf`，与代码和 spec 的 `MaxFloat64` 不符
- **状态**：已修复
- **修复说明**：注释改为 `return math.MaxFloat64`。
- **位置**：`backend-go/internal/topicgraph/repository/daily_report_assignment.go:39-40`
- **问题**：注释是「Mismatched or zero-length vectors return +Inf so the caller treats them as non-matches」，但函数一直返回 `math.MaxFloat64`；本次重写了函数体却没顺手改注释。spec 明确写「不是 `1.0`、不是 `+Inf`」，归档后这条注释就是规范与代码打架的源头。`daily_report_lane.go:95-96` 的同类注释是对的。
- **证据**：`sed -n '38,47p' backend-go/internal/topicgraph/repository/daily_report_assignment.go`；旧实现（`git show d5a1255c^:…` 第 40-44 行）同样返回 `math.MaxFloat64`，注释一直是错的。
- **建议**：把 `+Inf` 改成 `math.MaxFloat64`。

### R-3 2026-12-16【Low】spec Requirement 1 第一句写得太宽，与「其余实现零改动」相抵
- **状态**：已修复
- **修复说明**：Requirement 1 限定为「本 change 收敛的 5 处」，明确其余实现不在本要求范围。
- **位置**：`openspec/changes/unify-cosine-math/specs/cosine-math/spec.md:5`
- **问题**：「纯余弦相似度与距离计算 MUST 由 `platform/vecutil` 的单一内核实现；相似度族与距离族调用方 MUST NOT 再各自手写 `dot/(√na·√nb)` 循环」——按字面，`airouter.CosineSimilarity`（`platform/airouter/embedding.go:32`）、`entity_repository.CosineSimilarity`（`:303`）、`discovery.cosineSim`（`preference_profile_service.go:555`）都在「违规」，可 N2 与同文件 Scenario 5（`:27`）又要求它们零改动。change 存活期靠 proposal/intent 兜着没问题，归档进主规范后这句话会单独被人读。
- **证据**：`grep -rn -E 'func (Cosine[A-Za-z]*|cosine[A-Za-z]*)\(' backend-go --include='*.go' | grep -v _test.go` 仍列出上述 3 份手写实现（均为非 error 即 `(0,false)` 契约，按本 change 决定留待后续刀次）。
- **建议**：把主语收窄成「本 change 收编的 5 处调用方」，或补一句「其余实现（airouter / entity / discovery / merge / dedup / thread_relations / parity / float32 / SQL 侧）不在本要求范围」。

### R-4 2026-12-16【Low】仓库内的随机对拍取样偏窄，极值路径没进回归
- **状态**：已修复
- **修复说明**：`vecutil/cosine_test.go` 新增 `TestCosineRandomRegimesParity`（长度 1 / 长度 1024 / 1e-150 / 1e150 四档各 50 组，`Float64bits` 逐位比）。
- **位置**：`backend-go/internal/platform/vecutil/cosine_test.go:83-104`（`n := 2 + rng.IntN(15)`、`rng.Float64()*4 - 2`）
- **问题**：对拍只取 uniform[-2,2)、维度 2~16，参考公式 `refCosine` 是同文件里的逐字拷贝（冻结公式守门，可以接受）。NaN / ±Inf / 次正规 / 模长上溢 / 点积下溢这些最容易在「有人换写法」时分叉的路径没覆盖。本次审查用 overlay 补测过，全部逐位一致（记录 #3），所以当前没问题，只是回归网眼偏大。
- **证据**：记录 #3：60,796 组含极值与全比特空间，0 不一致。
- **建议**：在 `TestCosineRandomParityWithReference` 里加 1~2 个 regime（如 `(rng.Float64()*2-1)*1e150` 与 `math.Float64frombits(rng.Uint64())`），维度上限抬到 1024。可选。

### R-5 2026-12-16【Low】tasks.md 2.1 自相矛盾、2.2 错字
- **状态**：已修复
- **修复说明**：2.1 改「`math` import 保留」、2.2「确认」错字改正。
- **位置**：`openspec/changes/unify-cosine-math/tasks.md:8-9`
- **问题**：2.1 写「删不再用的 `math` import」，同条验证注记又写「同文件仍有 `math.Round/Max/Inf`，保留 import」——实际 diff 是保留。2.2「确認」是繁体错字。
- **证据**：`git show d5a1255c -- backend-go/internal/tagmanagement/service/board/semantic_board_matching.go` 的 import 块只加 `vecutil`、未删 `math`。
- **建议**：2.1 改成「确认 `math` 仍被使用，import 保留」；2.2 改「确认」。

### R-6 2026-12-16【Low】`vecutil.CosineDistance` 内部把 `Cosine` 的校验+循环整段复制了一遍
- **状态**：已驳回
- **修复说明**：D1 明确选内联以保持与旧式同形求值；review 实测 `1 - s` 与内联逐位等价，留内联无行为影响。
- **位置**：`backend-go/internal/platform/vecutil/cosine.go:10-41`
- **问题**：一个以「单一实现」为目的的内核，自己里面有两份 12 行的同款循环；以后改一处漏一处的风险就在这。`1 - s`（`s` 已舍入到 float64）与内联的 `1 - dot/(√na·√nb)` 是同一组运算、同一舍入点，逐位等价——所以 `s, ok := Cosine(a, b); …; return 1 - s, true` 不会改变任何一位。design D1 明确选了内联（`:40`），所以只是建议，不改也成立。
- **证据**：overlay 测试 `1 - Cosine` vs `CosineDistance` 在合法输入上 100,675 组（含 NaN/Inf/极值）`Float64bits` 全等。
- **建议**：`CosineDistance` 改为调用 `Cosine` 后取 `1 - s`，并在 D1 补一句「`1 - s` 与内联表达式逐位等价（已实测）」。

## 观察（非问题，供参考）

- `docs/reference/architecture/overview.md:139` 的 platform 清单没补 `vecutil`——但那份清单本来就不是穷举（实际 23 个子包只列了 10 个），不要求改。
- `cosine_test.go` 的 `refCosine` 与 `Cosine` 逐字相同，对拍本质是「冻结公式」守门，能抓「只改内核不改参考」，抓不到「内核与仓库里其他旧实现漂移」——后者本次由 overlay 一次性对拍覆盖（记录 #3/#4）。
- 旧长度判断 `len(a)==0 || len(b)==0 || len(a)!=len(b)` 换成 `len(a)!=len(b) || len(a)==0` 是逻辑等价改写，不是语义改动（N1 不受影响）。
- 工作区里 `backend-go/internal/platform/airouter/*` 等 20 个文件有未提交改动，与本提交无关；本次审查的 9 个 Go 文件 + 2 个文档在工作区干净，测试跑的就是 `d5a1255c` 的内容。

## 移交

无（纯后端函数替换，不涉及 UI）。

## 目标对账

- G1：到了 —— 5 个函数体只剩一行转发到 `vecutil`（verify.md §1），边界返回值由 4 个包装测试钉住（含 boardhealth 补测）。
- G2：到了 —— review 对拍 6 万+组 `Float64bits` 零不一致，未动清单与 `git diff --name-only` 一致（verify.md §2），影响 5 包测试全绿。
