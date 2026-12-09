# Tasks · tighten-ui-acceptance-round-budget

> 实现顺序：先脚本轮次账对账（可机器验），再规范与派发模板（改变行为），最后 smoke 与验证。纯 harness/规范 change，无业务域代码改动。

## 1. 轮次账对账脚本 → G3

- [x] 1.1 `scripts/harness/ui-verification-trace.sh` 新增轮次账扫描：跳过代码围栏，按行序解析正文 `### R-<N>` 块，取 `mode` / `items` / `budget` / `shots` / `parent` / `derived-from` / `reason` / `convergence` 字段；编号须匹配 `R-[1-9][0-9]*` 并按行序自增（前导零、超长数字、重复或非数字 → 红）。
- [x] 1.2 判定接入：`mode ∈ {full,delta}`、`budget ∈ {ok,hit}`、`items` 非空、`shots` 至少一个非空裸文件名（不含 `/`）并逐个走既有 `shot_exists`；`delta` 要求合法 `parent: R-<M>`（规范编号、当前块之前已登记）与 `derived-from:` 行；`full` 要求 `reason:` 与 `convergence:` 行。任一不符 → 中文输出（缺哪一行 + 格式示例）+ `exit 1`。
- [x] 1.3 存量兼容：`report.md` 零 `### R-` 块 → 轮次账判定整体 fail-open（不阻断），既有条目/截图/未覆盖对账与「当前 fail 锚」判定不变；旧 schema / 无合法 `ui-impact` 声明的 fail-open 语义不变。
- [x] 1.4 脚本头注释补轮次账契约（字段清单 + delta/full 差异 + fail-open 条件），与 `ui-acceptance-round-budget` spec 的 report 语义一致。

## 2. 规范与派发模板 → G1 G2 G3

- [x] 2.1 `docs/reference/开发执行规范.md` §5.3 新增「验收轮预算与增量复验」小节：批次结构（每批 ≤4 项、一批一次调用、一轮可多批）、停手判据（60 步 / 25 分钟先到者）、批量取证配方（同会话循环、每轮只采一次全量抽检、小写 `r<N>-a<k>-<w>.png`）、读图收敛、增量复验最小集与 `convergence` 收口，附 `### R-<N>` 块示例。
- [x] 2.2 `docs/reference/standard/frontend/testing.md` 验收相关节加一句指向 §5.3 新小节（不复制正文）。
- [x] 2.3 `.pi/agents/impl-light.md` brief 模板加「取证轮三条」：批次计划 + 停手判据 + 增量复验（delta 时给 `parent`/`items` 填法）。
- [x] 2.4 `.pi/agents/ui-review.md` 明确审查档只读证据、不重拍；补只读轮次审查清单（影响项映射、full 理由、终版收敛、hit 剩余项）；桌面双视口固定 1440×900 / 1920×1080，窄屏仅在产品支持时另加。
- [x] 2.5 `docs/reference/standard/frontend/layout.md` 的「双视口验收」段加一句互指（证据采集按 §5.3 批量口径），不改既有 MUST 条款。

## 3. 审查 → G1 G2 G3

- [x] 3.1 派 `code-review` 审查本 change：脚本判定与 spec 场景逐条对账（尤其 fail-open 条件、delta parent 校验、既有判定不回归）；产出 review.md 并按意见修。

## 4. 测试 → G3

- [x] 4.1 `bash -n scripts/harness/ui-verification-trace.sh scripts/harness/ui-verification-trace.smoke.sh` 语法通过。
- [x] 4.2 `ui-verification-trace.smoke.sh` 新增轮次账用例：合法 delta（有 parent/derived-from）→ exit 0；delta 缺 parent → exit 1；full 缺 `reason`/`convergence` → exit 1；`shots` 点名文件缺失 → exit 1；零 R 块存量 report → exit 0（fail-open 不回归）；合法 R 块 + 既有 pass 条目 → exit 0；空/子目录 shots、围栏示例、子标题借字段、非法编号/parent、derived-from 图片路径、minor 有/无 R 块边界。
- [x] 4.3 既有 smoke 全量用例不回归（`bash scripts/harness/ui-verification-trace.smoke.sh` 默认段全绿）。

## 5. 文档 → G1 G2 G3

<!-- doc-impact: standard(改了 standard/frontend 的 testing.md 与 layout.md，各一句互指；无 flow 业务行为变化) -->

- [x] 5.1 §5.3 / testing.md / layout.md / 两个 agent 模板改动相互一致（`### R-`、`60 步`、`delta`、`convergence`、每批一次调用、每轮一次全量抽检语义一致，无第二套口径）。
- [x] 5.2 归档前 `bash scripts/harness/doc-impact.sh verify openspec/changes/tighten-ui-acceptance-round-budget` 与 `bash scripts/harness/check-standards.sh --change tighten-ui-acceptance-round-budget` 对账通过（实测：doc-impact 通过、check-standards 398 通过 / 0 失败 / 1 警告「新能力尚无 main spec，归档合并后补」）。

## 6. 验证 → G1 G2 G3

- [x] 6.1 `bash scripts/harness/ui-verification-trace.smoke.sh` → 默认段全绿、退出码 0；新增轮次账用例逐条按期望通过/阻断。
- [x] 6.2 `bash .pi/extensions/tests/run-smoke.sh` → 扩展 smoke 全绿（spec-gate 检查⑥' spawn 本脚本的 exit 0/1 契约未变）。
- [x] 6.3 真样例反向验证：在 `mktemp -d` 临时目录造一个 major change（合法 A 条目 + 三类 R 块），分别验证 exit 0 与四种 exit 1 形态；临时目录收尾自清，不碰真 change 与 `/tmp` 根。
- [x] 6.4 `openspec validate tighten-ui-acceptance-round-budget` → 通过；`bash scripts/harness/check-tasks-tail.sh openspec/changes/tighten-ui-acceptance-round-budget` → 通过（含 review 任务行与 doc-impact 标记）。
- [x] 6.5 `grep -c "### R-" docs/reference/开发执行规范.md` ≥1 且 `grep -n "60 步" docs/reference/开发执行规范.md` 命中 §5.3 新节 → 规范与模板口径落地（归档前一致性复核）。
- [ ] 6.6 归档前在 `review.md` 写 `## 目标对账`：逐条 `- G1：到了|没到`（G1/G2/G3），「没到」紧随一行 `  - 理由：…`；`bash scripts/harness/intent-check.sh openspec/changes/tighten-ui-acceptance-round-budget --phase archive` → 通过。
