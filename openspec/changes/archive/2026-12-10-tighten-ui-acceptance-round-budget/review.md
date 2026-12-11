# tighten-ui-acceptance-round-budget · 实现审查

现有测试全绿，但验收账没列出任何截图，或图片只放在子目录里，门禁仍可能放行。照规范里的配方拍齐截图，又可能因文件名不一致被卡住。建议修后再归档。这次只写审查账，不涉及产品上线、配置或旧数据操作。

**结论：High 1 / Medium 7 / Low 2，均待处理。**

### R-1 2026-12-09【High】轮次没提交根目录截图也能通过
- **状态**：已修复
- **修复**：`scripts/harness/ui-verification-trace.sh:524` 要求 shots 至少一个非空裸文件名并拒绝 `/`；smoke ㉞/㉟ 覆盖空清单与子目录。
- **位置**：`scripts/harness/ui-verification-trace.sh:340`、`:465–479`
- **问题**：`shots` 只在拆分前检查非空，逗号和空白组成的列表拆分后没有任何文件也能过。新调用把带目录的原始 token 传给 `shot_exists`，其 `-f` 快路径也能命中子目录，违背截图根目录平铺契约。
- **证据**：隔离 major 样例带合法 A 条目。`shots: , ,` 和只列 `nested/deeper/nested.png`（仅子目录有文件）均 exit 0，输出「点名截图 0 张全部在盘」。`evidence.png , , second.png ,` 两张根目录图正常通过。㉚只测合法单文件名缺盘。
- **建议**：trim 后至少保留一个非空 token；R `shots` 先限定为根目录文件名，再复用 `shot_exists`。补空清单及子目录反例，不改 A 条目的历史速记兼容。

### R-2 2026-12-09【Medium】代码围栏和四级标题可被读成轮次账字段
- **状态**：已修复
- **修复**：`scripts/harness/ui-verification-trace.sh:427` 跳过两类围栏并在任意级别标题结束 R 块；smoke ㊱/㊲ 覆盖围栏 fail-open 与子标题借字段。
- **位置**：`scripts/harness/ui-verification-trace.sh:404–446`
- **问题**：扫描不区分正文与代码围栏，且只在 1–3 级标题收尾；缺字段的 R 块可借到后来示例里的字段，仅在围栏中举例的旧账也可能被当成已启用 R 格式。
- **证据**：实测删掉正文 `- mode: full`，只在 `#### 示例子标题` 下或围栏里保留该行，两种都 exit 0。仅有合法 A 和围栏中的 `### R-1` 示例则 exit 1，误报缺 R 字段。正常的根级 `### A-2` 会结束 R 块，两个正文标题正则不重叠（`:123`、`:409`）。
- **建议**：只识别正文中的 R 标题及其直接字段，忽略围栏，明确四级及以下子节是否还能写字段；补「围栏只是示例」和「缺字段不可借后文」测试。

### R-3 2026-12-09【Medium】parent 可匹配另一个编号，也没有按行序查找
- **状态**：已修复
- **修复**：`scripts/harness/ui-verification-trace.sh:417` 改为规范文本 + 当前索引前登记核对，标题拒绝前导零与超长数字；smoke ㊳–㊷ 覆盖五类反例。
- **位置**：`scripts/harness/ui-verification-trace.sh:392–423`、`:482–486`；`scripts/harness/ui-verification-trace.smoke.sh:434–454`、`:512–546`
- **问题**：Bash 定长算术可把很大的编号折回小编号，也会把有前导零的引用归成另一标题。校验时整份文件的编号已收齐，查找不限制当前块之前，与函数注释不符。
- **证据**：仅有 `R-1`、`R-2` 时，`R-2` 引 `R-01` 或 `R-18446744073709551617` 都 exit 0；单个 `### R-01` 或 `### R-18446744073709551617` 也能作为首轮通过。`R-0`、`R-abc` parent 正常被拒；正常行序中指向实际未来的 `R-3` 正常被拒。若 `R-3` 指向排在后面的 `R-2`，总退出仍为 1，但只报编号次序、不报错误 parent。㉗的 `R-9` 不存在；㉜是重复标题、㉝是非数字标题，均不是未来轮用例。
- **建议**：用规范编号文本和当前位置前登记的有效编号核对，避免对输入做可溢出的算术归一化。补实际未来轮、乱序小编号、前导零与超长数字测试。

### R-4 2026-12-09【Medium】触达源码图片被当成验收截图
- **状态**：已修复
- **修复**：`scripts/harness/ui-verification-trace.sh:334` 让旧图片扫描排除 R 块，R 截图只走 shots；smoke ㊸ 覆盖 derived-from 图片路径。
- **位置**：`scripts/harness/ui-verification-trace.sh:331–336`、`:666–671`
- **问题**：全部 R 字段仍参与旧的整篇图片名扫描。`derived-from` / `reason` 中仅作为解释的图片路径也会变成截图清单，不是 D3 要求对账的 `shots`。
- **证据**：合法 full + delta、`shots` 全在盘，仅把 `derived-from` 改成 `assets/theme.png → A-1`，实测报「缺失截图清单：theme.png」，exit 1。那是触达文件，不是验收图片。
- **建议**：R 块截图只从 `shots` 对账和计数；保留非 R 段原有的 A 条目/截图清单对账。

### R-5 2026-12-09【Medium】minor 人工建账里的 R 块完全不查
- **状态**：已修复
- **修复**：`scripts/harness/ui-verification-trace.sh:684` 在 minor 人工通道退出前同源校验 R 块；smoke ㊹/㊺ 覆盖非法块阻断与零 R 兼容。
- **位置**：`scripts/harness/ui-verification-trace.sh:613–643`、`:652–659`；本 change `specs/ui-verification-trace-gate/spec.md:5`
- **问题**：delta spec 写的是「一旦存在任一 R 块，全部 R 块按上述判定」，未限定为 major；实际 `minor` 人工/agent-browser 读取同一个 report，却在调用 `scan_rounds` 前退出。已有 minor 指名映射不是免查已写的 R 块。
- **证据**：隔离 minor 样例的 `## 验收` 指向 agent-browser，report 有合法 A 和 `mode: wat` 的 R 块，exit 0；默认 smoke 的 minor 用例和 D17 都没有 R 块。
- **建议**：若沿用当前 spec，对 minor 人工建账中已存在的轮次也做同源检查，同时保留零 R 的旧路径。若主线程确认只查 major，先明确 spec、规范和模板的适用范围。

### R-6 2026-12-09【Medium】取证配方生成的文件与示例账不符，全量图也被覆盖
- **状态**：已修复
- **修复**：`docs/reference/开发执行规范.md:486` 配方统一小写 `r<N>-a<k>-<w>.png`，每轮首批采一次 `r<N>-full-<w>.png` 且先切全量状态。
- **位置**：`docs/reference/开发执行规范.md:483–499`、`:507–521`
- **问题**：命令用原 A-ID 拼成 `r1-A-1-1440.png`，同节示例却登记 `r1-a1-1440.png`。全量抽检紧跟逐项截图，未切到全量状态；每批又重置 `sample_width` 并写相同的 `r<N>-full-1440.png`。
- **证据**：用 Bash 桩执行配方，再把同节 R-1 示例交实际对账脚本，exit 1，明确缺 `r1-a1-1440.png`、`r1-a2-1440.png`。两批模拟取证中，`r1-full-1440.png` 先等于最后一项 A-4 的视口图，再被 A-6 的同一状态图覆盖。未启动真实浏览器。
- **建议**：示例统一一套大小写和 A-ID 命名；明确何时切换到全量抽检状态（或复用满足判据的联系表）以及跨批只采一次或使用不冲突文件名。

### R-7 2026-12-09【Medium】一轮一次取证与一批一次取证同时写成硬规则
- **状态**：已修复
- **修复**：`openspec/changes/tighten-ui-acceptance-round-budget/specs/ui-acceptance-round-budget/spec.md:24` 与规范/模板统一为一批一次调用、一轮可多批（12 项双视口=3 次）。
- **位置**：`docs/reference/开发执行规范.md:478–489`；`.pi/agents/impl-light.md:48`；本 change `specs/ui-acceptance-round-budget/spec.md:5`、`:24–29`
- **问题**：批次规则写「每批 ≤4 项、一批一次调用」，下一段又写「一次调用取完本轮」，模板只写前者。按 spec 的 12 项双视口例子，模板要三次调用，而 Scenario 要一次；照任一处执行，都会违背另一处。
- **证据**：文字与示例对账：§5.3 骨架只接一批四项，`impl-light` 也是一批一次；D1 与 D2 采用不同的调用计量单位。未做真实验收时长测量。
- **建议**：主线程确认唯一的调用单位（一次调用内分批，或一批一次且一轮可多批），同步特例、示例、批后落盘和到界停手时点。

### R-8 2026-12-09【Low】轮次账示例和派发模板给出不同填法
- **状态**：已修复
- **修复**：`scripts/harness/ui-verification-trace.sh:543`、`docs/reference/开发执行规范.md:506`、`.pi/agents/impl-light.md:51` 统一更早轮、所有 full 的 convergence、A-3/A-5 对应图与 ok/hit；design D3 示例核对后无需改写。
- **位置**：`docs/reference/开发执行规范.md:503–524`；`.pi/agents/impl-light.md:49–50`；`scripts/harness/ui-verification-trace.sh:495–500`；本 change `design.md:33–55`
- **问题**：八个字段名与 `ok|hit` 词表本身一致，但 §5.3、模板把 `parent` 写成「上一轮」，D3 与门禁允许任一真实更早轮。规范/模板的操作句只把 `convergence` 写成终版额外字段，门禁要求每个 full 都填；`fix_rounds` 的 delta 示例列 A-3/A-5，只列 A-3 判据图。取证模板也只写了触界 `hit`，未明说预算内填 `ok`、触界本身不是失败。
- **证据**：合法 R-1/R-2 后，R-3 delta 指向 R-1 实测 exit 0；缺 `convergence` 的非终版 full 被 ㉙ 拒绝。三个示例的字段语义和点名图未完全对齐，不是解析器应该新增主观判定。
- **建议**：三处复用同一份 D3 样例，写清「任一更早轮」「所有 full 都填，只有终版适用收敛判据」，为每个受影响项列对应图，并补齐两种预算结果与停手语义。

### R-9 2026-12-09【Medium】审查档未接手增量与终版判据，双视口也指错
- **状态**：已修复
- **修复**：`.pi/agents/ui-review.md:41` 修正两档桌面视口，`:59` 新增只读轮次审查清单且不要求补拍。
- **位置**：`.pi/agents/ui-review.md:40–41`、`:56–66`；本 change `design.md:55`；`openspec/specs/ui-design-workflow/spec.md:130`
- **问题**：「只读、不重拍、按 A-N 回报」已落地；但 D3 留给审查档的 `items` 推导、是否有理由全量重拍、终版是否收敛并未写进模板。该档还把「双视口」说成一手机一桌面，不能替代 major 的两档桌面检查（触及窄屏另加）。
- **证据**：模板文字核对，未实测真实子线程；脚本有意不判这些内容，模板只要求核对已有状态截图和回报 `fail`。
- **建议**：加只读轮次审查清单：影响项/抽检、full 理由/终版收敛、预算触界留哪些项待验；按 brief 和旧 spec 区分两档桌面与额外窄屏，不要求审查档补拍。

### R-10 2026-12-09【Low】tasks 的文档影响声明漏了 standard
- **状态**：已修复
- **修复**：`openspec/changes/tighten-ui-acceptance-round-budget/tasks.md:34` 在文档节首行改为 standard 声明，删除原 none 行。
- **位置**：`openspec/changes/tighten-ui-acceptance-round-budget/tasks.md:30–34`；`docs/reference/standard/shared/doc-authoring.md:34`
- **问题**：本变更确实修改两份 `standard/frontend/` 规范，却声明 `doc-impact: none`；marker 还放在文档节任务之后，而非节内首行。无业务 flow 影响不等于无 standard 文档变更。
- **证据**：`git diff` 见 `docs/reference/standard/frontend/testing.md:112`、`docs/reference/standard/frontend/layout.md:169`；`check-tasks-tail.sh` 返回 0，只说明节与 marker 存在。实际 `doc-impact.sh verify` 的另一个 `flow` 归属提示见下，未算作本条证据。
- **建议**：由主线程在文档节首行如实声明 `standard`，核对两份明确路径，不把并发的业务文件记成本 change。

## 五个门禁 Scenario 对账

下表行号相对于 `scripts/harness/ui-verification-trace.sh` / `scripts/harness/ui-verification-trace.smoke.sh`；这五个基础用例都存在且实测绿，不代表额外边界合格。

| delta spec Scenario | 实现位置 | smoke 与边界 |
| --- | --- | --- |
| delta 缺 parent / 指向不存在 | `:392–401`、`:482–487` | ㉖ `:432`、㉗ `:454`；编号与行序边界见 R-3 |
| full 缺理由或收敛依据 | `:488–490`、`:655–658` | ㉘ `:467`、㉙ `:480` |
| 轮次点名截图缺失 | `:465–479`、`:655–658` | ㉚ `:503`；空清单/子目录见 R-1 |
| 存量零 R 块不阻断 | `:404–450`、`:652–666` | ㉛ `:510`，①另测点名图在盘；隔离实测无 R 时空壳仍红、真点名图在盘则绿、缺图仍红，有 R 全错单独报错；围栏例外见 R-2 |
| 合法轮次账与既有判定同时通过 | `:652–687` | ㉕ `:411` 断言条目数、轮数、截图在盘；隔离实测合法 R 不能洗掉最新 A fail，`budget: hit` 不单独阻断 |

## 四条流程 Requirement 对账

| Requirement | 覆盖与缺口 |
| --- | --- |
| 单轮预算与停手 | §5.3 `:478–479`、`impl-light.md:48–49` 有 60 次/25 分钟、先到先停、三段回报；批次粒度及简版模板缺项见 R-7/R-8。 |
| 批量取证、读图收敛 | §5.3 `:480–502`、`impl-light.md:48–49` 有同会话循环、限制图数、只读关键图；配方的问题见 R-6/R-7。 |
| 增量复验与终版收敛 | §5.3 `:503`、`impl-light.md:50` 有最小集、抽检及终版判据；审查档尚未接手复核，见 R-9。 |
| report 轮次账语义 | §5.3 `:504–524`、脚本 `:53–60` 写明字段及零 R 兼容，并保留 A 的 `pass\|fail\|未覆盖`；字面填法和解析缺口见 R-1 至 R-5、R-8。 |

## 实测与范围说明

- 两个脚本分别 `bash -n`，均 exit 0。`bash scripts/harness/ui-verification-trace.smoke.sh` 默认段 **38 case 全绿**，exit 0；已退役 harden V1 D01–D24 按设计跳过，D17 四种兼容用例照跑。`git diff --numstat` 确认为 `182` 新增 / `0` 删除，旧用例没有改期望。
- 既有 A 词表、带原因未覆盖、当前 fail/历史 fail、minor 指名映射、none N/A 和旧 schema 由默认 smoke 验证。增量没有引入「全量理由是否成立」「受影响项是否选对」这类主观机判；R-4 是文件名误识别。未跑产品、扩展全量或真实 UI 验收。
- 用自清临时目录做隔离 report 反例和 Bash 取证桩；`git diff --check` 对指定的已跟踪文件 exit 0，`bash scripts/harness/check-tasks-tail.sh` exit 0。
- `.pi/agents/ui-review.md` 当前未跟踪；frontmatter `name` 与 `.pi/settings.json:10`、`.pi/model-chains.json:10`、`.pi/extensions/lib/ui-design-gate.ts:787–793` 的注册/链/白名单同名。合入时需确保该新文件随改动交付；未实测派发。
- 目录职责符合 `doc-authoring`：流程正文在 §5.3，`testing.md` / `layout.md` 只互指。新增内容以数字、例子和可核对结果为主；旧「取证留痕」讲录像与联系表，新节讲批次、停手和账本，未发现两段重复要求二次采集。共享文件 diff 中其它 change 的段落未归入本次评判。
- 主线程复跑 `doc-impact.sh verify` 已通过（声明改为 `doc-impact: standard`，原本的 `none` 是漏声明）。G1–G3 的实机节时与取证覆盖未实测。

## 目标对账

- G1：没到
  - 理由：机制已落地（每批 ≤4 项 + 60 步 / 25 分钟停手判据），但还没有一次真实实机验收按新口径跑完，单轮时长未复测；回检口径见 design.md「回检指标」第 1 条。
- G2：没到
  - 理由：批量取证配方（一批一次调用）与读图收敛已写进 §5.3 与派发模板，真实轮次的截图批次数与读图张数未实测。
- G3：没到
  - 理由：增量复验机制（脚本对账 `mode: delta` + 模板 + 轮次账）已落地，尚无真实修复轮以 `delta` 跑过、轮数未复测。

> 三条均为「机制交付、效果待回检」：如实记未到，按 design 的回检指标在落地两周后用 `.pi/harness/events.db` 复测（中位步数 184 → ≤120、每 change 验收轮数、`budget: hit` 出现率）。
