# review — externalize-project-profile

## 范围

对照 proposal、design D1–D8、tasks 和两份 delta spec，通读 `.pi/extensions` diff、两个新增实现/测试文件及项目配置。独立复跑全量 smoke；用临时仓库和生产扩展入口复核缓存、Git 退化、配置读取和门禁触发。未运行全量 Go/pnpm，未改代码、tasks 或索引。

## 实测与 fixture

- `bash .pi/extensions/tests/run-smoke.sh`：`EXIT=0 / 1219 ✅ / 0 ❌ / 12 SMOKE OK`。最后一项按 stdout 中字面 `SMOKE OK` 计数，未复现 brief 的 14；新增 `project-profile` suite 自报 102 项，与 1117 基线的差值一致。三个旧 fixture diff 均未删除、改写或跳过断言：
  - `.pi/extensions/tests/quality-gate.behavior.smoke.cjs:51`：**补前置**。临时项目本地提供 `backend-go/go.mod`，包归属断言继续要求映射生效，不再靠外部仓库事实。
  - `.pi/extensions/tests/ui-design-gate.smoke.cjs:60`：**补前置**。临时项目有了项目级 `openspec/config.yaml`，既有新/旧分支仍由 change 自己的 schema 区分。
  - `.pi/extensions/tests/spec-gate.smoke.cjs:30`：**补前置**。补的是归档 UI 检查的真实推导源，未改变 change 证据或预期。新增 smoke 另测无该文件时按 legacy 放行并提示。
- 真实账本只读查询 `policy='project-profile'`：前后均 **2** 行，仍只有 `smoke-o` 的 `178056/178058`。后续针对性复核也未增加真实账本行。
- 重算 3.3：在 `5823 tracked ∪ 37 未忽略的 untracked` 和 smoke 字面样本上，`O=6 / N=6 / O−N=0 / N−O=0`。这个快照不包含真正被 Git 忽略的未跟踪路径，也不覆盖索引或配置在会话内变化；D5 已披露的新建未跟踪文件差异未重复记为发现。
- `check-tasks-tail.sh` 和 task 8.2 配置检查通过；`openspec validate externalize-project-profile --strict` 退出 1，仅报两个 MODIFIED Requirement 超过 500 字符的 warning，两块在主规格中本已超长。`diagrams-trace.sh` 报错见 R-14。

## Harness profile：4 条 Requirement、10 个 Scenario

当前 `specs/harness-project-profile/spec.md` 实有 10 个 `#### Scenario:`，不是 brief 的 12。以下逐项对照，并额外复核了禁止声明推导键和缺少 schema 源两条规范正文语义。

| Scenario（该 spec 行号） | 核查 |
| --- | --- |
| 11 配置文件缺失时行为与外置前一致 | 后端、前端默认根正确；但旧产物忽略不等价，提示条数也不稳定（R-2、R-8）。 |
| 15 非法取值视同缺失 | `../elsewhere`、`/abs/path` 以及非字符串前端根按缺省处理，loader 白盒不抛且单实例同会话只记一次；`ignorePaths` 元素未同等校验（R-7、R-8）。 |
| 23 无前端项目不触发前端门禁 | `null`/空串冷启动下零前端命令，UI 路径不匹配；热更新后残留粘性失败仍进门禁（R-9）。 |
| 31 module 名来自 go.mod | `example-api` 通过；标准多段 module 路径不映射（R-5）。 |
| 35 schema 名来自 openspec 配置 | `example-ui` 和无尾注释的引号形态通过；合法 YAML 行尾注释让真正的 UI 门禁静默放行（R-4）。 |
| 39 推导源缺失时不猜 | 缺 go.mod 时跳过包锚点且保留文件锚点；缺 config.yaml 时生产入口显式传 `null`，按 legacy 并提示。未发现现有生产入口漏传 `workflowSchema`：工具判定、原型链、归档均已接线。`undefined` 的 `syntopica-ui` 兜底限于目前的旧签名/白盒直调，不是读取失败的分支。非法 module 行是另一个缺口（R-5）。 |
| 47 未跟踪的构建产物不计入归属 | 冷缓存时 Git 命中项正确剔除；嵌套规则和补充前缀热更新后可能继续用旧结论（R-1）。 |
| 51 已跟踪文件不因 ignore 规则被排除 | Git 调用确实 index-aware；冷缓存正例通过，但同会话入索引后仍可被缓存剔除（R-1）。 |
| 55 批量判定被个别路径中断 | 实际符号链接用例通过：exit 128 后逐条判定，不影响正常路径，补充前缀仍有效。整体 128 与这一类不等价（R-3）。 |
| 59 git 不可用时的退化 | 冷缓存 ENOENT 用例通过；热缓存、整体 128 或非 Git 的调用方根目录不满足完整契约（R-3）。 |

额外核查：现有 smoke 确认可推导键（如 `module` / `schema`）不被采纳，并以 `unknown-key` 记账；loader 直接读取传入根，不走父目录，只有显式调用 `resolveRepoRoot(cwd)` 才用 Git 定位顶层。quality-gate、UI 路径匹配、失败指纹的动态正则都有字面转义；这没有覆盖合法路径的非规范拼写或 CMD 的另一层语法（R-6、R-10、R-11）。

## Constraint-injection delta

与主 spec 对照：两块 MODIFIED，确为三处替换和一个新增 Scenario。用真实 split 事件入口回放 `domainDir=docs/rules`、`redlineSection=红线`：`billing` 合法，`only-old`（只在缺省目录）被标为未知；system prompt 只含 `docs/rules/billing.md` 与节名，steer 只含自定义节的加粗红线；成功读取记一条 `constraint.read`。路径分别走 `.pi/extensions/constraint-injection.ts:1286`（合法域）、`:1153-1154`（路由）、`:1207-1228`（提取）。`./docs/rules` 拼写的记账反例见 R-6，Scenario 反写见 R-12。

`loadConfig` 的 key 确含 cwd、约束 JSON mtime 和生效 roots（`.pi/extensions/constraint-injection.ts:540-552`）；只改 profile 后派生信号已在下一次新会话生效。非法目录或空/非字符串节名按 D1 回落；路径信号仍放在各自列表首项，词表保留，两栈同中时仍后端优先（`:491-528`、`:658-666`、`:1113-1121`）。`scripts/harness/` 保持原样是 D8 范围边界，不把该处硬编码当成扩展漏接线。

## Decision 核对

| Decision | 落点（均可解析） | 取舍及下游 |
| --- | --- | --- |
| D1 | task 1.1 | 有：两个 JSON 分责，不引入 YAML 依赖。两份配置已落地；task 中 Syntopica 的实配前缀滞后于 D5（R-2）。 |
| D2 | Scenario「配置文件缺失时行为与外置前一致」 | 有：拒绝缺配置硬失败。非阻断回落存在，但等价与提示契约不成立（R-2、R-7、R-8）。 |
| D3 | Scenario「无前端项目不触发前端门禁」 | 有：后端保持非空。冷启动接线存在，热切换有残留（R-9）。 |
| D4 | Scenario「module 名来自 go.mod」 | 有：不采纳重复配置源。三处推导入口均存在，边界见 R-4、R-5、R-11。 |
| D5 | Scenario「已跟踪文件不因 ignore 规则被排除」 | 有：拒绝纯模式、改大范围 ignore 和逐条热路径；task 3.4 承接从 2.5 过渡到 index-aware，不把历史步骤当成当前命令。 |
| D6 | task 1.3 | 有：移除重复路径信号；实际 JSON 删除与派生同时存在。 |
| D7 | task 3.1 | 有：保留旧断言，实际增量是新用例与三个 fixture 前置；全量复跑为绿。 |
| D8 | 无代码落点：proposal.md「不在本 change」段 | 范围决定有承接，确实未变更命令集或脚本；缺独立「取舍」行（R-13），不是可删项。 |

## 发现

### R-1 2026-11-29【High】edit-map 缓存使新入索引的文件仍被排除
- **状态**：已修复
- **位置**：`.pi/extensions/lib/edit-map.ts:181-200`、`:264-301`；`openspec/changes/externalize-project-profile/specs/harness-project-profile/spec.md:45-53`
- **问题**：缓存的是 Git 与 `ignorePaths` 合并后的判定，只看仓库根 `.gitignore`。同会话内索引、嵌套 ignore 文件或 `ignorePaths` 变化，采集和读库过滤都可能沿用旧结果。
- **证据**：临时库 `.gitignore` 含 `dist/`，首次剔除 `dist/a.js`；将同一路径写入该临时库索引后，新鲜 `git check-ignore` 返回 1，而 edit-map 仍剔除它。另测移除嵌套 ignore 规则后 Git 返回 1、edit-map 仍剔除；配置新增 `notes/` 后 loader 已读到，旧缓存中的 `notes/x` 仍未被剔除。
- **建议**：把 Git 结果和补充前缀分开；按实际 worktree 索引与相关 ignore 规则失效，或取消跨调用缓存 Git 布尔值。补「先查、再入索引/改规则/改配置、同会话再查」回归，不在两步之间 reset。

### R-2 2026-11-29【High】Syntopica 缺项目配置时丢失两条旧忽略规则
- **状态**：已采纳（改 spec 措辞 + design D9：`ignorePaths` 缺省不内置项目特例，删配置时接受两条前缀失效；不把项目事实塞进通用缺省值）
- **位置**：`.pi/project.json:6`；`.pi/extensions/lib/project-profile.ts:180-186`；`.pi/extensions/lib/edit-map.ts:305-309`；`openspec/changes/externalize-project-profile/tasks.md:3`、`openspec/changes/externalize-project-profile/specs/harness-project-profile/spec.md:9-13`
- **问题**：D5 的两条补充只在实配中，缺文件回落 `[]` 无法满足 D2 的旧判定等价。实配 `front/dist` 又把旧 `front/dist/` 的匹配边界扩到了同名前缀源码。
- **证据**：真实仓库只读 `git check-ignore` 对 `backend-go/.frontend-before-x/index.html` 返回 1，对 `front/dist/x.js` 返回 128。用同一 `.gitignore`、同形 `front/dist` 符号链接且无 profile 的临时库，旧前缀剔除两条，新实现 `excludedPaths` 返回 `[]`。把实配复刻到临时库后，已入索引的 `front/distinct.ts` 被剔除，而旧前缀和 Git 都不剔除它。缺省 smoke 在 `.pi/extensions/tests/project-profile.smoke.cjs:114-137` 只验 Git 本就覆盖的旧前缀；task 1.1 仍把实配记作 `[]`。
- **建议**：明确决策：如果坚持缺文件时旧行为等价，就必须保留这两条在无配置时的来源；如果坚持通用缺省 `[]`，同步改 spec、D2、tasks 和验收，不宣称等价。保留目录前缀的 `/` 边界，对备份名仍保留字面前缀语义。

### R-3 2026-11-29【High】Git 整体失败没有统一退化为当前项目的 ignorePaths
- **状态**：已修复
- **位置**：`.pi/extensions/lib/edit-map.ts:237-255`、`:279-295`、`:326-366`；`.pi/extensions/tests/project-profile.smoke.cjs:461-469`
- **问题**：全局 exit 128（非 `not a git repository` 文案）被当成单路径拒判，不提示；真正进入退化时又只重判未缓存项。`cwd` 无 `.git` 时还会静默换用进程仓库的配置和 Git 规则。
- **证据**：① 临时库损坏索引后，Git 返回 `128: index file smaller than expected`，扩展仍返回补充前缀结果，但 `git-unavailable` 为 0 条。② 先缓存 `dist/b.js` 被 Git 忽略，移除临时测试进程 `PATH` 后同批再判该项、新项 `dist/c.js` 和补充命中 `gen/a.go`；实际剔除 `dist/b.js` 与 `gen/a.go`，应只剔除后者。现有退化 smoke 在失败前 reset，未覆盖混合态。③ 进程在另一个 Git 库，传非 Git fixture `cwd` 时，实测用了进程库的 `runtime-gen/`，不用 fixture 声明的 `local-gen/`，提示也是 0。
- **建议**：区分可识别的逐路径拒判与进程/仓库整体故障；进入全局退化时当前批和后续批一律重算补充前缀。明确区分账本根与配置/Git 根，分离时由调用方显式提供，不从进程 cwd 借另一项目的规则。

### R-4 2026-11-29【High】合法 YAML 行尾注释让 UI 门禁误落 legacy
- **状态**：已修复
- **位置**：`.pi/extensions/lib/ui-design-gate.ts:35-52`、`:488-493`、`:967-969`；`.pi/extensions/ui-design-gate.ts:165-185`；`.pi/extensions/spec-gate.ts:498-504`
- **问题**：行首锚定能排除嵌套 `schema`，但把标量后的 YAML 注释当作 schema 值；整个字符串不再由引号包围，去引号也无效。`schema: # empty` 则得到一个不存在的 schema 而不是 `null`。
- **证据**：临时项目 `schema: "example-ui" # New UI workflow`，change schema 为 `example-ui`、声明 `minor` 但无 `ui-design.md`。经真实工具钩子写仓库普通文档，返回不阻断，且无 `openspec-schema-missing`；去掉尾注释则判 `ui-design-missing`。归档检查用同一解析结果决定是否检查 UI 证据。
- **建议**：正确识别顶层 YAML 标量（区分引号内字符与引号外注释）；空值或无法推导仍明确传 `null` 并提示。对工具和归档入口补带注释的正例。

### R-5 2026-11-29【High】多段 Go module 名读到了却无法用于路径归因
- **状态**：已修复
- **位置**：`.pi/extensions/lib/failure-classify.ts:243-252`、`:267-275`、`:361-372`
- **问题**：通过首个 `/` 截取 module，只适用于 `example-api` 等单段名。解析 module 行时 `\s+` 还能跨行吞掉下一条指令，导致非法/空 module 不走缺源提示。
- **证据**：`go.mod` 声明 `module example.com/team/api`，`resolveGoModule` 得到完整名，但 `# example.com/team/api/internal/foo` 和对应 `FAIL` 行合并提取为 `[]`，不是 `server/internal/foo/`。把内容换成 `module\ngo 1.24` 后，实际推导为 `go`、未记 `go-mod-missing`。
- **建议**：按 `${moduleName}/` 作完整字面边界比较并截尾；按行解析有效 module 指令，缺值不要读下一行。补包含多个 `/` 的 module、同名前缀负例和空指令回归。

### R-6 2026-11-29【High】合法的 ./ 相对目录被接受，但门禁或约束记账漏命中
- **状态**：已修复
- **位置**：`.pi/extensions/lib/project-profile.ts:132-138`；`.pi/extensions/quality-gate.ts:611-619`；`.pi/extensions/lib/ui-design-gate.ts:192-195`；`.pi/extensions/constraint-injection.ts:491-495`、`:2383-2385`；`.pi/extensions/lib/stage.ts:432-440`
- **问题**：loader 保留 `./` 等非规范拼写；`join()` 读盘能成功，Git 相对路径和约束 read 回执却没有该前缀。因而配置看似生效，实际匹配用的是另一个字符串。
- **证据**：启用 `backendRoot="./server"`、`frontendRoot="./web"`，修改 `server/x.go`、`web/app/x.ts` 时真实 quality-gate 只发三个 Git 命令，未进入门禁；UI 路径质询不命中 `web/app/x.ts`，失败归因产出 `./server/internal/foo/`。`domainDir="./docs/rules"` 时自定义红线仍正确加载，但成功读 `docs/rules/billing.md` 的 `constraint.read` 从 1 条降为 0。
- **建议**：校验非法段后统一产生规范的仓库相对前缀，再用于文件 IO、Git 路径、正则和账本；明确仓库根 `.` 是否可配置及其匹配语义。

### R-7 2026-11-29【High】ignorePaths 数组内绝对路径被改写为生效前缀
- **状态**：已修复
- **位置**：`.pi/extensions/lib/project-profile.ts:140-143`、`:231-242`；`openspec/changes/externalize-project-profile/specs/harness-project-profile/spec.md:7-9`
- **问题**：只检查 `ignorePaths` 外层类型；元素非字符串静默丢弃、绝对路径被剥成相对路径、`..` 原样保留。一个本应按缺省处理的配置可以让 edit-map 剔除仓库内同名前缀，包括已经跟踪的文件。
- **证据**：实测 `ignorePaths: ["/cache", "../outside", 17, "ok/"]` 加载为 `["cache", "../outside", "ok"]`，未记 `invalid-ignore-paths`。后端绝对路径/`..` 检查在同一 loader 中能正常回落，说明是数组元素漏检。
- **建议**：在任何剥斜杠之前校验元素，按 spec 把非法字段回落到 `[]` 并按类提示一次；如要保留其余合法元素，先在 spec 定义逐元素语义，不要偷偷启用被改写的绝对路径。

### R-8 2026-11-29【High】同会话的项目布局提示在真实扩展中可重记，也可完全漏记
- **状态**：已采纳（design D10 限定去重口径为模块实例内 + 修「先占键后跳过记账」；实现侧只在成功记账后占键。跨实例幂等显式不做）
- **位置**：`.pi/extensions/lib/project-profile.ts:78-104`；`.pi/extensions/ui-design-gate.ts:162-167`；`.pi/extensions/lib/edit-map.ts:279-288`；`.pi/extensions/lib/failure-classify.ts:287`、`:353`
- **问题**：去重是模块实例内 Set，不等于真实加载器的会话级去重；另外有会话 ID 的 UI/归属/失败归因入口仍不把它传给布局 loader。无 `.pi` 时先占去重键再跳过记账，同会话之后具备记账条件也补不回来。
- **证据**：用已安装 pi 加载器同样的 Jiti `moduleCache:false` 分别加载真实 `test-scope-guard` 和 `quality-gate`，同一个临时库、同一个 session、无 project.json，账本出现两条同码 `missing-file`。同形 fixture 仅调用 UI 工具门禁，确认进入合同阻断分支，但该提示为 0。无 `.pi` 的临时库读取一次、再建 `.pi` 后以原会话重读仍为 0，换会话才有一条。正式仓库账本在实验前后未增长。
- **建议**：在生产加载路径统一提示入口和真实的会话去重（共享单实例或按事实库作幂等判定），把现成的 sessionId 传到底。对无可写账本明确不阻断的提示方式；不要把未发出的提示当成已发。用两个生产扩展在同一临时会话里验证恰好一条。

### R-9 2026-11-29【High】禁用前端后旧粘性失败仍触发质量门禁和提示
- **状态**：已修复
- **位置**：`.pi/extensions/quality-gate.ts:545`、`:620-646`、`:1153`
- **问题**：`frontendRoot=null` 只让路径触发及末端 eslint 派发跳过；`stickyFrontend` 仍令 `isFrontend=true`，进入 interop 检查、锁和归因预取，旧状态还会继续唤醒纯对话回合。
- **证据**：模拟 WSL 的真实 turn_end 入口（只 stub `pi.exec`）：先让 frontend eslint 失败，再把根热更新为 `null`。无编辑的下一回合仍派发 `cmd.exe /C echo ok`；把探针桩设为不可达，实际产生 `quality-gate-interop-down` steer 和 `interop-down` 事件。无真实命令或 lint 派发。
- **建议**：在判侧与粘性状态生命周期上处理禁用，不只在派发点加保护；加入「先失败、同会话改 null、纯对话不再唤醒/探测/告警」的回归。

### R-10 2026-11-29【High】WSL 门禁将可配置目录拼入 cmd.exe 命令文本
- **状态**：已修复（静态修复 + 名字级校验，未实测 Windows 解析）
- **位置**：`.pi/extensions/quality-gate.ts:1071-1089`、`:1173-1178`；`.pi/extensions/lib/project-profile.ts:132-138`
- **问题**：原本是固定侧根，现在由项目文件提供；native 分支把路径作为 `cwd` 数据传入，WSL 分支则把同一值直接插入 CMD 解析串。接受的目录名可以包含 CMD 语法字符，目录参数不会始终按字面目录解释，门禁可能跑错位置或改变命令边界。
- **证据**：静态确认两条命令的 cwd 数据流，未实测 Windows 解析行为、未执行构造的 shell 命令。loader 没有与 CMD 分支匹配的校验或转义。
- **建议**：优先让 WSL 侧目录也作为结构化数据传入；若必须经过 CMD，用统一、经平台测试的参数处理或明确拒绝不支持的目录名。无需改 D8 的命令集。

### R-11 2026-11-29【Medium】D4 的 repoRoot 字面归一与保留旧 basename 规则未对齐
- **状态**：已采纳（design D4 措辞对齐实现：字面剥除 + basename 兜底正则，并写明已知边界）
- **位置**：`openspec/changes/externalize-project-profile/design.md:41-44`；`.pi/extensions/lib/failure-classify.ts:160-188`；`.pi/extensions/tests/failure-fingerprint.smoke.ts:107-108`
- **问题**：D4 写的是用运行时根字面剥除来替换按仓库名的正则；实现为了保留原 smoke，又把同 basename 的任意目录当成仓库。数字压平还发生在字面剥除之前，数字目录名本身能被改写。
- **证据**：实测 `repoRoot=/home/me/pkg.v2` 时会剥 `/other/pkg.v2/`，不会误匹配 `/other/pkgXv2/`（正则转义正确）。实际根 `/work/2026` 的绝对诊断则留有 `/work/<N>/`，同一个相对诊断不等价。
- **建议**：明确旧 checkout 别名是否是兼容契约；若保留，应在 D4 明示边界。先在未经数字压平的路径上判实际仓库根，并补数字根与同 basename 外部根的对照测试。

### R-12 2026-11-29【Medium】自定义域目录 Scenario 的负例把正例一并否定
- **状态**：已采纳（delta spec 该 Scenario 负例改为「仅存在于旧目录的域名不再合法」）
- **位置**：`openspec/changes/externalize-project-profile/specs/constraint-injection/spec.md:182-184`
- **问题**：THEN 同时要求 `billing` 成为合法域，并说「`docs/reference/flow/` 下不存在的域名不再合法」。只存在于 `docs/rules/` 的 `billing` 本身就符合后一个条件。
- **证据**：上述 split 回放中 `billing` 只存在于新目录并合法；只存在于旧目录的 `only-old` 被忽略，符合该 Requirement 第 17 行的 basename 规则。
- **建议**：改为「仅存在于旧目录而不在 `domainDir` 下的域名不再合法」，以 `billing` 和 `only-old` 分别作正负例。

### R-13 2026-11-29【Medium】D8 缺独立的取舍行，范围落点本身有效
- **状态**：已采纳（design D8 补取舍行：否决「顺手把命令集也抽成配置」及代价）
- **位置**：`openspec/changes/externalize-project-profile/design.md:61-65`、`openspec/changes/externalize-project-profile/proposal.md:17`；`docs/reference/开发执行规范.md:98`、`:657`
- **问题**：D8 有结论和「无代码落点」的合理承接，但没记录不在本 change 一起外置命令/脚本的取舍。其余 D1–D7 的两行均齐全。
- **证据**：D8 落点行后直接进入 `Risks / Trade-offs`，没有该 Decision 的 `- **取舍**：`；proposal 中对应范围段存在，脚本和命令集也确未改。
- **建议**：补一行被否方案与代价。保留 D8 的范围决定及其承接，不列为「可删项」。

### R-14 2026-11-29【Medium】提案缺 diagrams 声明，设计未写强制伪代码节
- **状态**：已采纳（proposal 补 `diagrams: full` marker + `design-diagram.md` 两张图；design 补 `## 核心逻辑（伪代码）` 节）
- **位置**：`openspec/changes/externalize-project-profile/proposal.md:1-4`、`openspec/changes/externalize-project-profile/design.md:24-76`；`docs/reference/开发执行规范.md:606-614`、`:661-669`
- **问题**：`ui-impact: none` 不免除图口径；设计也缺可检视批量退化、缓存失效和提示落点时序的伪代码或说明。
- **证据**：`bash scripts/harness/diagrams-trace.sh openspec/changes/externalize-project-profile` 实测退出 1（`缺 diagrams marker`）。设计只有 Context、Goals、Decisions、Risks、Migration 等节，没有 `## 核心逻辑（伪代码）`。
- **建议**：补合法 `diagrams` marker 及其要求的制品；在伪代码节写明 Git 正常/个别拒判/整体失败、索引变化和配置/提示状态的分支顺序。
