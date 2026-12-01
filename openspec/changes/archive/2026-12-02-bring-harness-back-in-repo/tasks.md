## 1. 准备本地实现并记录包版基线 → G1 / G2

- [x] 1.1 从包 `b49f330` 和项目 HEAD 按 `explore-findings.md` ①、③、④准备迁移清单和待落地文件，路径按 `025ee92b` 排到 `.pi/extensions/` 与 `scripts/harness/`；先放在自动发现目录之外。逐路径核对 12 个扩展、18 个 lib、21 个要替换的桩、项目专属实现及 smoke 去向；`split-spec-family.sh` 不恢复，外包目录只作为来源，不改不删。
- [x] 1.2 包仍在加载时，在同一 change、git base 和输入快照记录第 6、8 节适用项的包版基线：退出码、红/绿/WARN、命中文件、脚本输出、归档九项及单次触发的 ledger 新增量。记录当时的包版入口，不强求还未落地的本地 runner 能运行。默认使用 `add-desktop-sidecar-bootstrap`；若切换时它已非 active，则在撤包前选仍 active 且有 `tasks.md` 的 change，前后用同一目标。历史计数和已知旧红不算本次实测。

## 2. 撤全局包条目（需用户在场 / 用户执行） → G2

- [x] 2.1 用户确认其他仓库是否仍依赖包，并选没有重要子线程在跑的窗口；暂停接受新会话和 reload。从 `~/.pi/agent/settings.json` 的 `packages` 精确撤 `../../software/pi-harness`，核对其余条目不变、无手工 `-e` 等显式包加载。此时才允许落本仓扩展；在第 3 节提交前不得 `/reload` 或启动新会话，包条目与本地扩展不得同时可发现。

## 3. 落代码、配置、文档和 specs → G1 / G2

- [x] 3.1 将 `b49f330` 的 12 扩展、18 lib、共用脚本及现行 smoke 和依赖按 1.1 清单落到 `.pi/extensions/`（含 `lib/`、`tests/`）和 `scripts/harness/`，逐一用真实现替换 21 个桩，原脚本名、参数及执行 cwd 不变。按 pin ③保留 `b8225ef`、`f05c967` 与 `c67fefa` 已上线语义；核对 `check-standards` 内部的 doc-impact resolver 走 `repo`，`constraint-digest` 及其 smoke 走 `.pi/extensions/lib/constraint-redlines.ts`，与注入共用实现。
- [x] 3.2 项目 HEAD 的 `test-patrol{,.smoke}.sh`、`constraint-coverage.sh`、`merge-spec-family.sh`、`test-assets`、`browser-leak-guard`、systemd 单元、`lib/config.sh` 保留项目专属差异。对 HEAD 中 `test-assets.sh`、`browser-leak-guard.sh` 的转发入口和 `lib/config.sh` 的 source shim，用 `b49f330` 真实现代替包接线，核对项目 helper 和调用者；`test-patrol.smoke.sh` 改读本仓 `harness-log.ts` 与 `harness-log.smoke.cjs`。退役 `lib/pkg.sh`、`stub.smoke.sh`；核对 systemd 仍调用本仓入口、不重装 timer，巡检 smoke 仍走本仓实现。
- [x] 3.3 将扩展的 `packageRoot` 推导接线改为 `git rev-parse --show-toplevel`、失败回退 cwd；本仓传同一仓根，通用 `from: "package"` 分支、预检错误码和执行 cwd 保留。将包版金丝雀、默认值 smoke 及依赖迁到 `.pi/extensions/tests/` 的本地夹具，重定向原 `../extensions/`、`../../tests/fixtures/` 等旧路径，不接包边界绊线；核对既有配置断言没有缩水。
- [x] 3.4 按 pin ②修改 `.pi/project.json`：脚本 `from` 回 `repo`，删除 `test-patrol.sh` / `constraint-coverage.sh` / `merge-spec-family.sh` 三个覆盖，`domain-test` 的 selector 删 `from: "package"` 走独立的 repo 缺省，`script`、`args`、`tier` 不变；两个巡检命令和 `harness.checks` 全量保留。对照 HEAD JSON；`.gitignore` 只打开 `.pi/extensions/` 的入库路径，用 `git ls-files -- .pi/extensions` 核对暂存后已纳入。本仓 `.pi/{constraint-injection,settings,model-chains}.json` 不改。
- [x] 3.5 窗口内完成第 7 节三处文档，并按三份 delta 核对施工 diff：只退役独立交付契约，钩子与 profile 保留兼容，`gate-command-config` 和历史归档不改。由主线程只暂存本 change 的文件并提交，以 `git show --stat HEAD` 核对提交范围；不提前改主 specs。若落地或提交失败且不能立即补齐，保持不接新会话；要回退，先撤本地自动发现，再由用户恢复全局包条目。

## 4. 提交后重启并逐项验收 → G1 / G2

- [ ] 4.1 **需用户在场 / 用户执行**：确认提交完成及全局包条目已撤，用户执行 `systemctl --user restart pi-web` 一次；`systemctl --user is-active pi-web` 应为 `active`。旧会话可保留内存中的扩展，包目录封存不删，不必强停其他会话；本次重启会打断正在跑的子线程。CLI 在窗口结束后 `/reload` 或新开进程，不能只刷新网页。
- [ ] 4.2 在新会话按第 6、8 节串行验收，逐项写下与 1.2 的实际对照；另以不含外包目录或声明的隔离副本验证本地入口，不挪实际封存目录。对比只忽略路径、时间和迁移 diff 等预期变化；有重复加载、找不到脚本或行为新增红项则不勾完成。

## 5. Review → G1 / G2

- [x] 5.1 派子线程聚焦 review（审查制品 + diff），意见按 High/Medium/Low 处置后 review.md 建账。用原入口 → 本仓真实现或主动退役的对照表，重点审 21 个入口、失败语义、smoke 去向和加载窗口；即使零发现也写清审查范围。

## 6. 测试 → G1

- [x] 6.1 `bash .pi/extensions/tests/run-smoke.sh` → 退出 0；覆盖 constraint-injection 回归，并委托 `run-harness-smoke.sh` 检查子会话 bypass、profile、脚本预检、门禁与记账，所迁 smoke 用本地夹具。
- [x] 6.2 `bash scripts/harness/doc-impact.smoke.sh && bash scripts/harness/check-standards.smoke.sh && bash scripts/harness/constraint-digest.smoke.sh && bash scripts/harness/archive-readiness.smoke.sh && bash scripts/harness/test-patrol.smoke.sh` → 串行退出 0，各走本地实现／夹具。
- [x] 6.3 `bash scripts/harness/browser-leak-guard.smoke.sh && bash scripts/harness/ui-verification-trace.smoke.sh` → 各命令退出 0；按清单串行补跑其他受影响 smoke，已知红先按 1.2 记录实际包版结果，不把历史说明当成本次结果，不接受搬迁新增红。不跑全量业务测试、不碰业务真库，不新加或删行为 smoke。

## 7. 文档 → G2
<!-- doc-impact: standard -->

`doc-impact suggest` 本次走全树回退轨；`flow`、`api`、`database` 来自无关改动，不声明。本节对账本次规范和 harness 指引三处路径，不认领前端规范的脏文件。

- [x] 7.1 `AGENTS.md`：把全局包／跨仓维护说明换成本仓 `.pi/extensions/`、`scripts/harness/` 与 smoke 入口；核对不改 agent 行为红线。
- [x] 7.2 `docs/reference/harness/pi-extensions.md`：把扩展源码、`doc-impact-applies`、安装／升级／回退和 selector 指引换成本仓自动发现、仓内验证与切换说明；核对注入、门禁协议和记账口径未改。
- [x] 7.3 `docs/reference/开发执行规范.md`：将扩展源码定位换成 `.pi/extensions/...`，核对流程与门禁规则原样保留；skill、CI、`scripts/dev/`、Makefile 不动。

## 8. 验证 → G1 / G2

切换后记录实际输出及退出码；归档前按《开发执行规范》§11 复跑。前后对照项用 1.2 固定的快照和输入；以下用 `add-desktop-sidecar-bootstrap` 举例，若 1.2 改选目标，前后都用改选后的名字。

- [x] 8.1 `bash scripts/harness/check-standards.sh --change add-desktop-sidecar-bootstrap` 与 `bash scripts/harness/doc-impact.sh verify openspec/changes/add-desktop-sidecar-bootstrap` → 同快照下每段红/绿/WARN、判定文件、退出码与原入口一致；不因 package 缺失报错，也不因误配 `harness.checks` 全段跳过。
- [x] 8.2 `bash scripts/harness/change-scope.sh --json` → 合法 JSON `{base,paths,targets,notices}`，同输入 `domain` 目标与 cwd 不变；不需实际执行其建议测试来证明 selector 路径。
- [x] 8.3 `bash scripts/harness/constraint-digest.sh --brief --domains scheduler` → 退出 0，输出 scheduler「业务约束与不变量」的 brief 红线及细节 read 指引；共享源码 `.pi/extensions/lib/constraint-redlines.ts` 被正常 bundle，无「该域红线不可用」、包路径或双份输出。
- [x] 8.4 `bash scripts/harness/archive-readiness.sh add-desktop-sidecar-bootstrap` → 九项自查/软提醒保持原样、红项相同，无路径/找不到脚本误报；真全绿才为 0，有硬性红项为 1，参数/目录/schema 错为 2。
- [ ] 8.5 新会话走相同级别的约束注入，并用 1.2 的已知路径做单次增量触发；运行 `bash scripts/harness/gate-status.sh` → 查询同一 `.pi/harness/events.db` 成功退出 0（不代表全绿）；核对注入与门禁各一份，无新增 `project-profile` 的 `unknown-key`，缺脚本仍为归档 fail-closed / selector fail-open。不清理既有 ledger。
- [x] 8.6 在 4.2 的隔离副本中运行 `(cd "$HARNESS_VERIFY_REPO" && bash scripts/harness/constraint-digest.sh --brief --domains scheduler && bash scripts/harness/change-scope.sh --json)`（`HARNESS_VERIFY_REPO` 指向隔离副本仓根，确认环境看不到封存包目录、无包声明或 `PI_HARNESS_PKG`）→ 退出 0，红线和 selector 结果仍来自本仓；不移动封存目录。
- [x] 8.7 `bash scripts/harness/doc-impact.sh verify openspec/changes/bring-harness-back-in-repo && bash scripts/harness/check-standards.sh --change bring-harness-back-in-repo` → 退出 0，三处指引的变更已人工对照，文档声明可对账，规范检查无 FAIL；非本 change 的并发改动不算本 change 命中。
- [x] 8.8 `bash scripts/harness/check-tasks-tail.sh openspec/changes/bring-harness-back-in-repo && bash scripts/harness/diagrams-trace.sh openspec/changes/bring-harness-back-in-repo && bash scripts/harness/review-trace.sh openspec/changes/bring-harness-back-in-repo && bash scripts/harness/ui-verification-trace.sh openspec/changes/bring-harness-back-in-repo` → 退出 0；验证尾节、双图、review 建账和 none 档 N/A 均齐。归档前主线程在本 change `.openspec.yaml` 声明 `retire_capabilities: true`，以 `grep -Fx 'retire_capabilities: true' openspec/changes/bring-harness-back-in-repo/.openspec.yaml` 确认，避免四条删完留下空 spec；制品编写阶段不改该配置。
