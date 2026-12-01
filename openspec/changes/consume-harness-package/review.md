# review — consume-harness-package

> 审查日期 2026-12-01 ｜ 审查档：general-purpose（通用审查） ｜ 对照：proposal / design D1–D6 / tasks / `specs/harness-package` / `specs/harness-hook-resolution` / `specs/harness-project-profile`
> 两仓快照：Syntopica `ef3cbd37`（工作树有未提交改动，不含本 change 制品）；pi-harness `ba87fb3` == `v0.1.1`（工作树干净）
> brief 笔误：写的是 `specs/harness-scripts-resolution/spec.md`，实际文件是 `specs/harness-hook-resolution/spec.md`，按后者审。

## 先说结论

**能用的部分是真的能用**：包根推导、`from:"package"` 解析、`overrides` 指回 repo、缺脚本显式报 `missing-script`、包内测试在无消费方配置时真跑夹具（不是 skip）——这五件我都实测过了，绿。

**但有四处不该过审**：

1. 「包内无消费方事实」目前是**口号**：不变量 smoke 只查 4 个字串（TS）+ 2 个字串（带基线的 shell），`scripts/harness/lib/` 根本不扫。我在 `/tmp` 副本里往包里塞 `syntopica-ui` / `front/app` / `5100` / `lib/evil.sh` 里的 `backend-go`，smoke **全放行**。同时包里实际躺着 Syntopica 的 10 个业务域名、6 个 Go 包名、18 条业务族 Purpose 文案。
2. Syntopica 自己的 `test-patrol.smoke.sh` 因为这次删 `.pi/extensions/**` **新红 2 条**（TC-V04×2），和 tasks 5.2 打勾的「除两人债外全绿」不符。
3. 转发桩的 `pkg.sh` 在 settings.json 是 git/npm 源时**静默**退到 `~/software/pi-harness`——D5 说「稳定后改 git 源」，一改就会出现「扩展跑 `~/.pi/agent/git/...` 的包、shell 跑 `~/software/` 的开发树」两套版本。
4. D4 的「可回退」在切换完成后**已不成立**：`from:"repo"` 不是逃生口（桩让两条路都进包），tasks §5「回退」那一行没跑过、期望也写错了，文档里没有回退步骤。

## 审查范围

- 制品：`proposal.md`、`design.md`、`tasks.md`、三份 delta spec、`.openspec.yaml`、`ui-design.md`
- pi-harness `v0.1.1`：`extensions/**`（30 个 TS）、`scripts/harness/**`（含 `lib/`）、`tests/**`、`package.json`、`README.md`
- Syntopica：`.pi/project.json`、`scripts/harness/**`（21 桩 + `lib/pkg.sh` + `lib/config.sh` + 4 专有脚本 + 3 smoke）、`docs/reference/harness/pi-extensions.md`、`~/.pi/agent/settings.json`
- 实测命令（树莓派，只跑单点）：
  - `bash tests/run-smoke.sh`（包内，1 次，45s，exit 0，`SMOKE OK（101 项断言全绿）`，两处打印 `consumer-config: absent（使用夹具，不跳过断言）`）
  - `bash scripts/harness/{check-standards,doc-impact,test-patrol}.smoke.sh`（Syntopica 侧，前两个 exit 0；test-patrol **248 过 / 4 败**）
  - 不变量 smoke 盲区探针 T1–T4（`/tmp/rv-pkg` 副本）
  - `pkg.sh` 行为矩阵 S1–S6 / J1–J10（假 HOME + 假 settings.json + 假包）
  - `resolveHookScript` 直调（`/tmp/rv-resolve.ts`、`/tmp/rv-render.ts`、`/tmp/rv-sel.ts`，`node --experimental-strip-types`）
  - `openspec validate consume-harness-package --strict` → 0 failed；`openspec validate --specs` → 158 passed

## 逐项结论（brief 五件事）

### 项 1 · 包内是否真无消费方事实 —— **否，存量不小；smoke 盲区大**

**扩展 TS（非注释行）**：干净。`syntopica` 只在 `project-profile.ts:240` 的注释里；`ui-design-gate.ts:769` 报错文案提到 `front/app`（R-11，低）；`dev-process-guard.ts:302` 拿 `"bash scripts/dev/start-dev.sh"` 字面量选提示文案（R-11，低）；`stage.ts:208` 的 `docs/reference/constraints-index.md` 是缺省，`indexDoc` 可从 `.pi/constraint-injection.json` 覆盖（已核，`constraint-injection.ts:1166`），**无 finding**。

**shell 存量清单（非注释行，按「现在修 / 留 3d」分级）**：

| # | 位置 | 内容 | 判定 |
| --- | --- | --- | --- |
| a | `scripts/harness/merge-spec-family.sh:71-133` | 18 条 Syntopica 业务族 Purpose 文案（tagging / board-diagnostics / board-research / 泳道…）+ `FAMILIES` 映射 | **现在修**（R-2）。这不是 harness 工具，是 Syntopica spec 重构的一次性脚本；公司项目跑到就把版块/标签文案写进人家 spec |
| b | `scripts/harness/lib/config.sh:79` | `cfg_flow_packages` 兜底 `'admin dataenrichment discovery reader tagmanagement topicgraph'` + 第 101 行排除 `app\|models\|platform\|datasources` | **现在修**（R-7）。包内**死代码**（只有 Syntopica 的 `doc-impact.sh:33` / `check-standards.sh:128` 调它，调的是 repo 那份）；且 smoke 不扫 `lib/` |
| c | `scripts/harness/domain-history.sh:38` | `BUSINESS_DOMAINS` 兜底 = Syntopica 10 个业务域 | **现在修**（R-8）。cfg_domains 失败就用 Syntopica 域名白名单 |
| d | `scripts/harness/ui-verification-trace.sh:108` | `TESTPATH_RE='(front\|backend-go)/...'` 写死消费方两侧根 | **现在修**（R-8）。公司项目 `web/`、`server/` 一个都匹配不上，证据静默为空 |
| e | `scripts/harness/browser-leak-guard.sh:87-88,116` | `syntopica-browser-leak-guard.service/.timer`、`$RUNTIME_BASE/syntopica-browser-leak-guard` | **现在修**（R-8）。`UNIT_DIR` 已消费方优先（已核，假仓 `--install` 显式报「找不到 systemd 单元目录」exit 2 ✅），但单元名写死 → 公司项目必须把自己的 unit 叫 `syntopica-*` 才能用 |
| f | `check-tasks-tail.sh:27` / `ui-prototype-check.sh:30` / `ui-verification-trace.sh:64` / `archive-readiness.sh:40` | `WORKFLOW_SCHEMA` 缺省/兜底 `syntopica-ui` | **现在修**（R-8）。前三个脚本**不读** `openspec/config.yaml`，直调就按 `syntopica-ui` 比对，不匹配 → 「legacy 放行」exit 0——静默跳检 |
| g | `harness-retro.sh:248-274,1449,2414` + `:1252` | `docs/reference/constraints-index.md`、`docs/reference/flow/` 写死不走 `cfg_value`；SQL 里 `'%# syntopica-%'` | 可留 3d，但要**先在 README 标明 retro 是 Syntopica 运维工具**，否则公司项目跑出来「域数=0 / 注入面健康=空」不自知（R-8） |
| h | `domain-history.sh:33-34`、`constraint-read-trace.sh:54-63`、`constraint-digest.sh:50-53` | `cfg_value ... docs/reference/flow` / `docs/reference/standard` 兜底 | 可留 3d（3d init 必写 `domainDir` / `standardDir`），但兜底本身违反 spec「MUST NOT 猜测消费方目录」，建议改成**缺配即报错**而非兜底（R-8） |
| i | `browser-leak-guard.sh:83-86` | `UNIT_DIR` 消费方优先 | 已核，无 finding（见上 e 的实测） |
| j | `tests/**`、`tests/fixtures/harness-script-repo.sh` | 夹具用 `backend-go` / `tagmanagement` 等 | 无 finding。测试夹具模拟消费方形态是应当的，不算包事实 |

**smoke 盲区实测**（`/tmp` 副本，`node tests/package-invariants.smoke.cjs`）：

| 探针 | 塞进去的东西 | 结果 |
| --- | --- | --- |
| 基线 | 原样 | 通过（exit 0）|
| T1 | 新脚本 `zz-new-tool.sh`：`syntopica-browser-leak-guard.service` / `syntopica-ui` / `front/app` / `5100` / `.pi/agents` | **通过** ❌ |
| T2 | `scripts/harness/lib/evil.sh`：`backend-go` / `docs/reference/standard` | **通过** ❌（`:58` 的 `readdirSync` 只列顶层 `.sh`，`lib/` 是目录被跳过）|
| T3 | `extensions/lib/stage.ts` 追加 `export const RV_PROBE = { brand:"syntopica", p:"front/app", idx:"docs/reference/constraints-index.md", port:5100 }` | **通过** ❌（词表没有裸 `syntopica` / `front/` / `constraints-index`）|
| T4 | 基线脚本 `constraint-digest.sh` 多加一行 `docs/reference` | 失败 ✅（「12 次，超过基线 11」）|

→ 见 R-1。

### 项 2 · 转发桩健壮性 —— **参数/退出码透明 ✅；目录解析有一条静默滑落的路 ❌**

**透明的部分（已核）**：`exec bash "<pkg>/scripts/harness/<name>.sh" "$@"`，`set -euo pipefail` 不影响 `exec`。假包实测：带空格 / 空串 / `--` / `-x` / 含换行的参数 7 个原样到（S1）；包脚本 `exit 3` / `exit 127` 原样回（S2）；stdout/stderr 分流不串（S3）；从子目录调用 pwd 保持调用方 cwd，桩不 `cd`（S6）。21 个桩结构一致（逐个 md5 不同只因脚本名内嵌，都是 7 行）。

**三级解析的行为矩阵**（假 HOME + 假 `~/.pi/agent/settings.json`）：

| 场景 | 行为 | 判定 |
| --- | --- | --- |
| `PI_HARNESS_PKG` 指向存在目录 | 直接用（S1）| ✅ |
| `PI_HARNESS_PKG` 指向不存在目录 | **静默**滑到 settings.json，用到真包（S4，无任何 warning）| ⚠️ R-4 |
| settings.json = object + 相对路径 `../../../rv-settings-pkg/tools/pi-harness` | 正确 resolve（J3b）| ✅ |
| settings.json = string + 绝对路径 / 带尾斜杠 | 正确（J4b / J4d）| ✅ |
| settings.json = **git 源** `git:github.com/x/pi-harness@v0.1.1` | **静默**退到 `~/software/pi-harness`（J1）| ❌ R-4 |
| settings.json = **npm 源** `npm:pi-harness` | 同上（J2）| ❌ R-4 |
| settings.json = 本地路径但目录名不以 `pi-harness` 结尾（如 `harness-pkg`）| 正则 `/pi-harness\/?$/` 不中 → 静默退兜底（J4c）| ⚠️ R-4 |
| settings.json JSON 非法 | 静默退兜底（J6）| ⚠️ R-4 |
| `node` 不在 PATH（settings.json 有正确路径）| 静默退兜底（J7）| ⚠️ R-4 |
| 两条 pi-harness 条目，第一条目录不存在 | 跳到第二条（J9）| ✅ |
| 无 settings.json 且 `~/software/pi-harness` 不存在（公司机器形态）| `bash: .../No such file or directory` exit 127，**无「请设 PI_HARNESS_PKG / pi install」提示**（J5）| ⚠️ R-4 |

**根因**：扩展侧用 `import.meta.url` 定位包（永远对），shell 侧用 settings.json 的 **source 字串**猜目录（git/npm 源下 source 不是路径）。pi 把 git 包装在 `~/.pi/agent/git/<host>/...`、npm 装在 `~/.pi/agent/npm/node_modules/`，`pkg.sh` 没看这两处。本机今天没事是因为本地路径安装 = 开发树 = 兜底目录三者重合。

### 项 3 · 可回退性（对照 D4） —— **切换中可回退 ✅；切换后无回退口 ❌**

- D4 第 4 步「若第 2 步失败，中止并保留副本」——这是**切换过程**的保护，字面上没承诺切换完成后还能回。按字面，不算违背 D4。
- 但实质上：现在 Syntopica **没有一条命令能退回仓库内实现**。三条路都要多步：(1) 包是本地路径装、pi 不拷贝（pi docs packages.md:40），所以 `git -C ~/software/pi-harness checkout v0.1.0 -- . && /reload` 是最快回退——**但没有任何文档写这一句**（`pi-extensions.md:9-20` 只有安装/升级）；(2) `pi install git:...@v0.1.0` + `/reload`；(3) 全量 `git revert` 三个提交（`47685923` 删 41092 行、`fe44f681` 文档、`ef3cbd37` 桩）+ 改 `from:"repo"`。
- **`from:"repo"` 不是逃生口**：实测 `resolveHookScript("archive-readiness.sh", {from:"repo"})` → `OK /home/zanebono/software/Syntopica/scripts/harness/archive-readiness.sh`——那是桩，exec 的还是包。tasks §5「回退 | 撤掉 from:"package" 改回 repo | 应显式报缺失」这一行**没跑过**（表格行无勾选框），而且期望已经失效：桩加进来后它不会报缺失，会静默跑包。
- → R-6。

### 项 4 · 两份 `lib/config.sh` —— **`cfg_value` 逐字节同 ✅；整文件已漂移 ❌；无检测 ❌**

- `cfg_value`：`diff <(sed -n '/^cfg_value()/,/^}/p' …)` 两边 → IDENTICAL（md5 整文件不同：repo `6950d11b…` / pkg `10e760cb…`）。
- **已漂移点**：`cfg_repo_root()`——repo 版 `git rev-parse --show-toplevel || (cd "$1/../.." && pwd)`，包版 `${HARNESS_REPO_ROOT:-$(git rev-parse --show-toplevel || pwd)}`。repo 版只有 `doc-impact.sh:28` / `check-standards.sh:23` 用。
- **包内多出的消费方函数**：`cfg_flow_packages`（`config.sh:75-102`）含 Syntopica 6 个 Go 包名，包内**无人调用**。
- **漂移检测**：无。`pi-extensions.md:64` 原话「改 `cfg_value` 要两边同步」——纯人工，且已经漏了一次（`cfg_repo_root`）。
- → R-7。

### 项 5 · spec 对账（`harness-package` 11 场景）

| # | 场景 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | 包内放通用脚本 → 边界检查通过 | ✅ | 不变量 smoke 是 grep，通用脚本天然通过 |
| 2 | 包内出现消费方目录名 → 不变量检查失败 | **❌ 名不副实** | T1/T2/T3 实测放行（项 1 表）；只对 4+2 个字串成立 → R-1 |
| 3 | overrides 把 `doc-impact.sh` 指回 repo | ✅ | `/tmp/rv-resolve.ts`：`doc-impact.sh => OK …/Syntopica/scripts/harness/doc-impact.sh` |
| 4 | 包内缺脚本且无 override → `missing-script` 不猜 | ✅ | 同上：`nonexistent.sh => ERR missing-script`；`lib/config.sh` / `../escape.sh` → `invalid-script` |
| 5 | `from:"package"` → `<pkg>/scripts/harness/x.sh` | ✅ | `archive-readiness.sh => OK …/pi-harness/scripts/harness/archive-readiness.sh cwd=…/Syntopica` |
| 6 | `extensions/lib` 上两级 = 包根 | ✅ | `packageRoot()` = `/home/zanebono/software/pi-harness` |
| 7 | 旧布局 `.pi/extensions/lib` → `.pi/` | ⚠️ 逻辑对、**无测试** | `../../` 从 `.pi/extensions/lib/x.ts` 必得 `.pi/`；`hook-scripts.smoke.ts` 25 个 checked 里没有旧布局用例 → R-12 |
| 8 | `pi install git:<repo>@v0.1.0` 装到对应版本 | **未实测** | tag 未推远端，无 git 源可装；留给 D5 切 git 源时验 |
| 9 | 升级后旧会话需 reload | ✅ 文档层 | `README.md:11`、`pi-extensions.md:20` 都写了 `/reload`；pi 行为，包侧无事可做 |
| 10 | 最小配置（只 `stack` + `from:"package"`）可用，cwd = 消费方根 | ✅ | 场景 5 的 cwd 即证；`hook-scripts.smoke.ts:116`「包来源用包根拼接，cwd 仍是消费仓库」 |
| 11 | 什么都不配不猜目录、提示一次 | ✅ TS 侧 / ⚠️ shell 侧 | TS：`hook-scripts.smoke.ts:34,41,92`「中性缺省 … docs 全部 null」；shell：`cfg_value` 兜底 `docs/reference/*`、`WORKFLOW_SCHEMA=syntopica-ui`、`BUSINESS_DOMAINS=…` 都在猜 → R-8 |

**D3「测试解耦」**：真解耦，不是 skip。`consumer-config.cjs` 向上找 `.pi/project.json`，找不到 `state:'absent'`；`project-profile.smoke.cjs:629-636` absent 时 `mkrepo` + 写 `.pi/project.json` 夹具跑同一组断言；`quality-gate.configured.smoke.cjs:1333-1334` absent 时用 `I13_CONFIG_FIXTURE`，`mkSyntRepo` 建同形仓。`spill.smoke.cjs` 不引用 `REAL_REPO`（grep 核）。**已核，无 finding**。

**`harness-hook-resolution` 6 场景**：缺省解析 / 包来源 / 单脚本覆盖 / 非法路径 / 逃逸 / 缺失——`hook-scripts.smoke.ts:108-165` 逐条有 checked，包内 run-smoke 全绿。**已核，无 finding**。

## Findings

### R-1 2026-12-01【High】包内不变量 smoke 盲区：`lib/` 不扫、裸 `syntopica`/`front/`/`5100` 不查，塞进消费方事实照样绿
- **状态**：已修复（主闸改成「缺省中性字段快照 + 金丝雀仓」，关键词词表降级为 `syntopica` 单条绊线。两处负向注入均红：「新增未登记字段」与「金丝雀上写死 syntopica-ui」）
- **位置**：`pi-harness/tests/package-invariants.smoke.cjs:6-7`（词表）、`:58`（只列顶层 `.sh`）
- **问题**：spec `harness-package` 场景 2「包内出现消费方目录名 → 不变量检查失败」只在词表内成立。`consumerTerms` 4 项、`scriptTerms` 2 项；`scripts/harness/lib/` 整个目录不在扫描范围；shell 侧对 `syntopica-ui` 不设防（`browser-leak-guard.sh:87` 的 `syntopica-browser-leak-guard.service` 就是因为这个漏网）。基线机制让既有存量「只减不增」，但**新**脚本写 `syntopica-*` 也不会红。
- **证据**：项 1 探针表 T1/T2/T3 全 exit 0；T4 证明基线机制本身工作正常。
- **建议**：① 词表加 `syntopica`（大小写不敏感、零容忍、不进基线）、`front/`、`5100`、`.pi/agents`、`start-dev`、`tagmanagement|topicgraph|dataenrichment|semantic-board`；② `readdirSync` 改递归（复用现成的 `filesUnder`），让 `lib/*.sh` 进扫描；③ 把「基线只减不增」的清单写进 README，并给每条基线一个 target=0 的 issue。

### R-2 2026-12-01【High】`merge-spec-family.sh` 内置 Syntopica 18 条业务族文案，不是通用工具
- **状态**：已修复（`merge-spec-family.sh` 逐字节回到 Syntopica 并加 `overrides` 指回；包内副本删除（D8：包只放机制））
- **位置**：`pi-harness/scripts/harness/merge-spec-family.sh:71-133`（`PURPOSE`）及同文件 `FAMILIES`
- **问题**：tagging / auxiliary-label / tag-matching / board-diagnostics / board-research / board-upgrade / 泳道…全是 Syntopica 的 spec 族与业务 Purpose。文件头写「复用于其他族时把族映射加到 FAMILIES 即可」，说明它本来就是一次性结构重构脚本。公司项目按文档跑到它，会把版块/标签文案写进人家 spec。Syntopica 侧只有转发桩，没有 repo 副本。
- **证据**：`sed -n 71,133p` 全是业务文案；`ls Syntopica/scripts/harness | grep spec-family` → 两个都是桩。
- **建议**：把 `merge-spec-family.sh` 移回 Syntopica 作消费方专有脚本，`.pi/project.json` 加 `overrides["merge-spec-family.sh"] = {script:"scripts/harness/merge-spec-family.sh", from:"repo"}`；包里删掉或清空 `PURPOSE/FAMILIES` 改成 `--families <file>` 必填。`split-spec-family.sh` 的 PURPOSES 是从输入读的（`:40-54`），可留包内。

### R-3 2026-12-01【High】Syntopica `test-patrol.smoke.sh` 因删 `.pi/extensions/**` 新红 2 条，与 tasks 5.2「全绿」不符
- **状态**：已修复（TC-V04 两条静态断言改指包内路径；`test-patrol.smoke` 回到仅 TC-B12×2 既有红）
- **位置**：`Syntopica/scripts/harness/test-patrol.smoke.sh:626-629`
- **问题**：TC-V04 两条静态断言 grep `.pi/extensions/lib/harness-log.ts` 与 `.pi/extensions/tests/harness-log.smoke.cjs`，这两个文件在 `47685923` 被删。tasks 5.2 打了 `[x]`「除既有两人债外全绿」——两人债是 TC-B12×2（`cmd/` 15 vs 5、281/285），与本 change 无关；TC-V04×2 是本 change 新引入的。
- **证据**：`bash scripts/harness/test-patrol.smoke.sh` → `通过 248 / 失败 4`；日志 176/178 行 `grep: …/harness-log.ts: No such file or directory`；`git show --diff-filter=D --name-only 47685923 | grep harness-log` 两文件在列。
- **建议**：TC-V04 改指包内路径（`source lib/pkg.sh` 后 `$(pi_harness_pkg)/extensions/lib/harness-log.ts` 与 `tests/harness-log.smoke.cjs`），或直接删掉这两条静态断言（包内 `harness-log.smoke.cjs` 已覆盖行为）。修完把 5.2 的说法改准。

### R-4 2026-12-01【High】`pkg.sh` 在 git/npm 源时静默退到 `~/software/pi-harness`，扩展与 shell 可能跑两个版本的包
- **状态**：已修复（`pkg.sh`：`PI_HARNESS_PKG` 非目录即报错；git/npm 源回落前 stderr 告警；兜底不存在时 die 并给两条修复路径；桩先校验解析再 exec，不再把解析失败变成 127）
- **位置**：`Syntopica/scripts/harness/lib/pkg.sh:6`（`PI_HARNESS_PKG` 不存在即静默跳过）、`:16`（正则只认以 `pi-harness` 结尾的路径源）、`:21`（兜底不校验存在、不告警）
- **问题**：D5 明说「稳定后改 `git:<repo>@v0.1.0`」。一旦改：pi 从 `~/.pi/agent/git/…` 加载扩展，桩还从 `~/software/pi-harness`（开发树）跑脚本——开发树有未提交改动时，门禁用的是 A 版 `archive-readiness.sh`，扩展判定用的是 B 版。本机今天三者重合所以看不出来。公司机器上没兜底目录 → exit 127，错误文案不提 `PI_HARNESS_PKG`。
- **证据**：项 2 矩阵 J1/J2/J4c/J6/J7/S4 全部无 warning 落到兜底；J5 的 127 文案。
- **建议**：① 兜底前 `printf >&2` 一行「settings.json 为 git/npm 源，桩无法定位安装目录，使用 $HOME/software/pi-harness；版本不一致请设 PI_HARNESS_PKG」；② 兜底目录不存在时 die 并给修复提示（设 `PI_HARNESS_PKG` 或 `pi install`），不要把 127 丢给 bash；③ git/npm 源时按 pi 的安装布局找（`~/.pi/agent/git/**/pi-harness`、`~/.pi/agent/npm/node_modules/pi-harness`），或让 3d init 在 `.pi/` 下生成一个固定的 `pkg-root` 文件；④ `PI_HARNESS_PKG` 设了但不是目录 → 报错而不是跳过。

### R-5 2026-12-01【Medium】quality-gate selector 缺省 `from:"repo"` 不继承 `harness.scripts.from`，domain-test 走的是转发桩
- **状态**：已修复（selector 补 `from:"package"`，实测解析到 `<pkg>/scripts/harness/change-scope.sh`，执行 cwd 仍为消费仓）
- **位置**：`pi-harness/extensions/lib/project-profile.ts:91-92`（「缺省 repo，不继承 harness.scripts.from」）、`extensions/lib/gate-commands.ts:381`；`Syntopica/.pi/project.json` selector 节无 `from`
- **问题**：Syntopica 把 `harness.scripts.from` 改成 `package`，但 `domain-test` 的 selector 仍解析到 `Syntopica/scripts/harness/change-scope.sh`（桩），再由桩进包。桩一旦被当「冗余」删掉，selector 报 `missing-script` → **fail-open** → domain-test 静默不跑。「写了但没生效」的典型。
- **证据**：`/tmp/rv-sel.ts`：`selector cfg = {…,"from":"repo",…}` → `resolved => …/Syntopica/scripts/harness/change-scope.sh`。
- **建议**：`.pi/project.json` selector 加 `"from": "package"`（`script` 已是完整相对路径，不再拼 root）；README 的「消费方要提供什么」示例补这一行。

### R-6 2026-12-01【Medium】切换后无回退口：`from:"repo"` 不是逃生口，tasks §5「回退」行未执行且期望失效，文档无回退步骤
- **状态**：已修复（`pi-extensions.md` 补三级回退阶梯（包侧 checkout 旧 tag + reload / 换 tag 重装 / revert + `from:"repo"`），design D4 同步）
- **位置**：`tasks.md` §5 表「回退」行；`docs/reference/harness/pi-extensions.md:9-20`
- **问题**：桩让 `from:"repo"` 与 `from:"package"` 都进包，「撤掉 from:"package" 改回 repo」不会报缺失而是静默跑包。真正回退（本地路径装、pi 不拷贝）是 `git -C ~/software/pi-harness checkout <tag> -- . && /reload`，一句就能写进文档，现在没写。
- **证据**：`/tmp/rv-resolve.ts` `[from:repo] archive-readiness.sh => OK …/Syntopica/scripts/harness/archive-readiness.sh`（桩）；`pi-extensions.md` grep `回退|回滚|pi remove` 只命中 `:331` 一条讲 constraint-injection 历史版本的。
- **建议**：design D4 补一条「切换后回退阶梯」：① 包侧 checkout 旧 tag + `/reload`（秒级）② `pi install git:…@<old-tag>` ③ `git revert 47685923^..ef3cbd37` + `from:"repo"`（全量）；tasks §5「回退」行改成实测（或删掉），`pi-extensions.md` 「安装与升级」节加「回退」小节。

### R-7 2026-12-01【Medium】两份 `lib/config.sh` 已漂移（`cfg_repo_root`）、包内副本带消费方死代码（`cfg_flow_packages`）、无漂移检测
- **状态**：已修复（`lib/config.sh` 改为单源：repo 版先 source 包版，只定义 `cfg_flow_packages`；两处调用点改无参 `cfg_repo_root()`）
- **位置**：`pi-harness/scripts/harness/lib/config.sh:40-42,75-102` vs `Syntopica/scripts/harness/lib/config.sh:39-41`；`docs/reference/harness/pi-extensions.md:64`
- **问题**：`cfg_value` 逐字节同，但 `cfg_repo_root` 两边不同；包内 `cfg_flow_packages` 含 `'admin dataenrichment discovery reader tagmanagement topicgraph'`，包内无人调用（只 Syntopica `doc-impact.sh:33` / `check-standards.sh:128` 调，调的是 repo 那份）。「改 cfg_value 要两边同步」是人工纪律，已经漏了一次。
- **证据**：`diff` 输出 `39a40 / 41c42`；`grep -rn cfg_flow_packages` 包内零调用方。
- **建议**：Syntopica 的 `lib/config.sh` 改成 `source "$(pi_harness_pkg)/scripts/harness/lib/config.sh"` 之后**只定义**消费方专有函数（`cfg_flow_packages`、需要的 `cfg_repo_root` 覆盖）；包内删 `cfg_flow_packages`。这样 `cfg_value/cfg_domains/cfg_repo_dir` 物理上一份，不需要「两边同步」。

### R-8 2026-12-01【Medium】包内 shell 的 Syntopica 缺省值：unit 名 / 测试路径正则 / schema 名 / 业务域名清单写死，公司项目上静默失效
- **状态**：已修复（单元名按 `UNIT_DIR` 自动识别（多组要求显式指定）；UI 测试路径从 `stack` 拼；schema 读 `openspec/config.yaml`，读不到要求 `--schema`；业务域兜底删除改为报错）
- **位置**：`browser-leak-guard.sh:87-88,116`；`ui-verification-trace.sh:108`；`check-tasks-tail.sh:27`、`ui-prototype-check.sh:30`、`ui-verification-trace.sh:64`、`archive-readiness.sh:40`；`domain-history.sh:38`；`domain-history.sh:33-34`、`constraint-read-trace.sh:54-63`、`constraint-digest.sh:50-53`；`harness-retro.sh:248-274,1252`
- **问题**：spec 说「包 MUST NOT 猜测消费方目录」，这些缺省值就是猜测。分两档：**现在修**——(a) `syntopica-browser-leak-guard.*` 单元名改 `ls "$UNIT_DIR"/*.service` 取第一个或读 `.pi/project.json`；(b) `TESTPATH_RE` 从 `cfg_value .pi/project.json stack.backend.root` / `stack.frontend.root` 拼；(c) 三个 UI 脚本改用 `cfg_workflow_schema openspec/config.yaml`（`archive-readiness.sh:39` 已有现成函数），读不到就要求 `--schema` 而不是兜底 `syntopica-ui`；(d) `BUSINESS_DOMAINS` 兜底删掉，`cfg_domains` 失败就报错。**可留 3d 但要先改兜底为报错**——(e) `docs/reference/*` 兜底、(f) `harness-retro.sh` 的写死路径（或在 README 标明 retro 是 Syntopica 运维工具）。
- **证据**：项 1 存量表 a–h；`ui-prototype-check.sh:56` 不匹配即 `exit 0`「legacy 放行」。
- **建议**：同上分档；R-1 的词表补齐后这些改动会被 smoke 逼着做完。

### R-9 2026-12-01【Low】`package.json` version `0.1.0` ≠ tag `v0.1.1`；README 仍写 `@v0.1.0`、overrides 示例缺 `constraint-coverage.sh`
- **状态**：已驳回（目标重定：版本号只对 npm 发布有意义，安装以 git tag 为事实源；改动已回退并记入 `.dropped-review-items.md`）
- **位置**：`pi-harness/package.json:3`、`README.md:9`、`README.md` overrides 示例
- **问题**：D5「语义版本并发布对应 git tag」——tag 打了 0.1.1，manifest 没跟；`npm pack` 产出会叫 `pi-harness-0.1.0.tgz`。
- **证据**：`git tag -l` → v0.1.0 v0.1.1；`cat package.json` → `"version": "0.1.0"`。
- **建议**：bump 到 0.1.1 并重打 tag（tag 未推远端，可重打）；README 同步。

### R-10 2026-12-01【Low】21 个转发桩零测试；「桩」这一设计决策未进 design / proposal / tasks
- **状态**：已修复（新增 `stub.smoke.sh`（31 项：参数/cwd/退出码/stderr 透传、解析优先级、git/npm 告警、缺包失败提示）；桩的决策补进 design D7）
- **位置**：`Syntopica/scripts/harness/*.sh`（21 个）；`design.md` D1–D6 无桩；`tasks.md` 2.3 写「删除…副本」
- **问题**：桩是 `ef3cbd37` 事后补的（提交信息「文档命令不再因搬包失效」），它改变了 D1 的「包根语义」在 shell 侧的实现方式（第二套解析），却没进设计。21 个桩 + `pkg.sh` 没有任何 smoke；我手测的 S1–S6 应该固化。
- **证据**：Syntopica 侧只有 `check-standards / doc-impact / test-patrol` 三个 smoke；`grep -rl lib/pkg.sh` 零测试文件。
- **建议**：design 加 D7「shell 入口的转发桩：为什么不用改 50 处文档 / 为什么不让 selector 走桩」；加 `scripts/harness/stub.smoke.sh`：假 `PI_HARNESS_PKG` 下逐桩验「参数透传 / 退出码透传 / 兜底告警」。

### R-11 2026-12-01【Low】扩展里两处 Syntopica 字面量只影响文案
- **状态**：已驳回（两处字面量只影响提示语措辞，不影响判定；留给 3d 统一措辞时处理）
- **位置**：`extensions/dev-process-guard.ts:302`（`startCommand === "bash scripts/dev/start-dev.sh"` 选提示语）；`extensions/lib/ui-design-gate.ts:769`（文案含 `front/app、front/components`）
- **问题**：不影响判定，只是公司项目看到的提示语带 Syntopica 痕迹。
- **证据**：`sed -n 290,310p` / `760,772p`。
- **建议**：前者改成「`startCommand` 非空且 pidfile 接管」之类的语义判断；后者用 `frontendRoot` 拼示例。

### R-12 2026-12-01【Low】spec「与 Syntopica 旧布局语义一致」无测试
- **状态**：已驳回（旧布局是迁移前形态，迁完不存在；断言已回退）
- **位置**：`specs/harness-package/spec.md` 场景 7；`tests/hook-scripts.smoke.ts` 无 `.pi/extensions` 用例
- **问题**：`../../` 从 `.pi/extensions/lib/` 必得 `.pi/`，逻辑对；但 spec 写了 WHEN/THEN 却没断言。
- **证据**：`grep -n -E '\.pi/extensions|旧布局' tests/hook-scripts.smoke.ts` → 空。
- **建议**：smoke 里 `packageRoot` 注入一个 `.pi/extensions/lib/hook-scripts.ts` 形态的 `import.meta.url` 断言一次；或在 spec 里标「历史兼容，不再验证」。

## 已核无问题项

| 项 | 核验方式 | 看到 |
| --- | --- | --- |
| `packageRoot()` 上两级 = 包根 | `node --experimental-strip-types /tmp/rv-resolve.ts` | `packageRoot() = /home/zanebono/software/pi-harness` |
| `from:"package"` 解析到 `<pkg>/scripts/harness/`，cwd = 消费方根 | 同上 | `archive-readiness.sh => OK <pkg>/scripts/harness/archive-readiness.sh cwd=/home/zanebono/software/Syntopica` |
| `overrides` 指回 repo、不追加 root | 同上 | `doc-impact.sh / test-patrol.sh => OK …/Syntopica/scripts/harness/*.sh` |
| 缺脚本显式 `missing-script`、非法名 `invalid-script` | 同上 | `nonexistent.sh => ERR missing-script`；`lib/config.sh`、`../escape.sh => ERR invalid-script` |
| 包内测试无消费方配置时真跑夹具（D3） | `bash tests/run-smoke.sh` 1 次 + 读 `project-profile.smoke.cjs:629-636`、`quality-gate.configured.smoke.cjs:1333-1334` | exit 0、`SMOKE OK（101 项）`；absent 分支 `mkrepo` + 写 `.pi/project.json` 后跑同一组 `check`，无 `skip`/`return` 早退 |
| `spill.smoke.cjs` 不依赖 `REAL_REPO` | `grep -rn REAL_REPO tests/` | 只有 project-profile / configured 两个文件引用 |
| 包工作树干净、tag 指向 HEAD | `git status --porcelain`（跑 smoke 前后各一次）、`git rev-parse` | 空；`v0.1.1^{commit}` == HEAD == `ba87fb3` |
| `{scripts}` 模板渲染为包内绝对路径（扩展入口不依赖桩） | `/tmp/rv-render.ts` | `archive-readiness => bash /home/…/pi-harness/scripts/harness/archive-readiness.sh <change>` |
| 扩展侧「不猜目录」（spec 场景 11 TS 半边） | `hook-scripts.smoke.ts:34,41,92` 三个 checked + run-smoke 全绿 | 「中性缺省 … docs 全部 null」「devProcess 不认领进程」「缺失 stack 与缺失 docs 互不干扰」 |
| `browser-leak-guard.sh` `UNIT_DIR` 消费方优先、缺目录显式失败 | 假仓 `git init` 后 `--install` | `找不到 systemd 单元目录: /tmp/rv-norepo/scripts/harness/systemd（…应在消费方仓…）` exit 2 |
| 桩对参数 / 退出码 / cwd / stderr 透明 | S1/S2/S3/S6 | 7 个含空格/空串/`--`/换行参数原样；exit 3/127 原样；pwd 不变；stderr 不串 |
| 包根不从 cwd 推（spec「包根与包内布局」） | `hook-scripts.smoke.ts:113`「扩展包根由模块位置推导，而非 cwd」 | 绿 |
| TS 与 shell 对「仓根」口径一致 | `project-profile.ts:1333` `resolveRepoRoot` vs 包内 `cfg_repo_root` | 两边都是 `git rev-parse --show-toplevel` → 兜底 cwd |
| `openspec validate` | `--strict` 本 change；`--specs` 全量 | 0 failed；158 passed（只有 >500 字符的长 requirement 警告）|
| 制品 marker | `proposal.md` 头部 `ui-impact: none` / `diagrams` / `complexity`；`ui-design.md` N/A 理由 | 齐全、与 proposal 一致 |

## 未覆盖 / 存疑（留给 3d 或主线程）

- **`pi install git:<repo>@tag` 路径未实测**（spec 场景 8）：tag 未推远端，无 git 源可装。D5 切 git 源那天请连 R-4 一起验。
- **tasks 2.5 真实验证未做**（改 `.go` 触发门禁、对已归档 change 跑 `archive-readiness`、确认 `doc-impact` / `check-standards` 从 repo 解析）——我没跑，前三项里第三项我用 `resolveHookScript` 直调等价验过（见上表），前两项是 pi 运行时行为，需主线程在真会话里走。
- **`harness-retro.sh`（2400+ 行）只 grep 未通读**；R-8 的 (f) 项分级可能偏松，如果 retro 要进公司项目，建议另开一轮专审。
- **Windows**：桩和包脚本都要 bash；`pkg.sh` 的 `node -e` 在 Windows Git Bash 下 `path.resolve` 行为未验。
- **两份 `config.sh` 的「消费方专有函数」边界**：R-7 建议的「repo 只定义专有函数」需要主线程确认 `doc-impact.sh` / `check-standards.sh` 是否真的不需要覆盖 `cfg_repo_root`（它们的 `cfg_repo_root "$SCRIPT_DIR"` 带参，包版签名无参）。
- **`tests/` 随包分发**：`package.json` 无 `files` 字段，tasks 1.5「补 files/engines（若有意义）」打了勾但没补。README 说 tests 不被 pi 加载，功能上没事；公司项目 `npm pack` 会多 1 MB 测试文件，要不要剔除是口味问题。

## 处置结果：账本口径变化（必须知道）

本 change 落地 `harness.checks` 时，profile schema 尚未接受该键，导致每次加载写一条
`policy.decision{policy:"project-profile",reasonCode:"unknown-key",target:"harness.checks"}`。

- 已修：`b8225ef` 将 `harness.checks` 作为**不透明对象**接受（内部键由 shell 脚本解释，扩展不再定义第二套 schema）
- 账本 append-only，**已写入的 15 条撤不掉**：它们是该缺陷窗口的证据，保留
- 修复后最后一条停在 `2026-12-01T11:26:05.843Z`，reload 后不再增长（已核）
- 因此 `project-profile` 计数 **9 → 26**（15 条缺陷 + 2 条既有其它原因）。今后对账请以此为准，不要按旧口径「恒 9」判定
