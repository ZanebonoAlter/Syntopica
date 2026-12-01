# Harness 回迁暂存清单

暂存根：`/home/zanebono/.syntopica/harness-migration/stage/`。以下目标均未写入仓内。共用文件取包 HEAD `b49f330`，项目文件取 HEAD `c3f2ef6b`（迁移源路径与对账时 `c0bc7909` 相同）；`025ee92b` 只用于核对布局。

| 源路径（相对来源仓） | 目标路径（相对仓根） | 来源版本 | 说明 |
| --- | --- | --- | --- |
| `extensions/constraint-injection.ts` | `.pi/extensions/constraint-injection.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/dev-process-guard.ts` | `.pi/extensions/dev-process-guard.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/harness-telemetry.ts` | `.pi/extensions/harness-telemetry.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/active-change.ts` | `.pi/extensions/lib/active-change.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/archive-accounting.ts` | `.pi/extensions/lib/archive-accounting.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/child-session.ts` | `.pi/extensions/lib/child-session.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/constraint-redlines.ts` | `.pi/extensions/lib/constraint-redlines.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/dev-process-scan.ts` | `.pi/extensions/lib/dev-process-scan.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/edit-map.ts` | `.pi/extensions/lib/edit-map.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/failure-classify.ts` | `.pi/extensions/lib/failure-classify.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/gate-commands.ts` | `.pi/extensions/lib/gate-commands.ts` | 包 HEAD `b49f330` | selector 两种来源均用仓根；兼容预检和 fail-open 交接不变 |
| `extensions/lib/gate-sample.ts` | `.pi/extensions/lib/gate-sample.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/harness-log.ts` | `.pi/extensions/lib/harness-log.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/hook-scripts.ts` | `.pi/extensions/lib/hook-scripts.ts` | 包 HEAD `b49f330` | 取消模块位置推导；沿用 git 仓根 / cwd 回退，保留显式兼容根、预检和错误码 |
| `extensions/lib/policy-decision.ts` | `.pi/extensions/lib/policy-decision.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/project-profile.ts` | `.pi/extensions/lib/project-profile.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/quant-claim.ts` | `.pi/extensions/lib/quant-claim.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/session-rollup.ts` | `.pi/extensions/lib/session-rollup.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/stage.ts` | `.pi/extensions/lib/stage.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/trigger-set.ts` | `.pi/extensions/lib/trigger-set.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/lib/ui-design-gate.ts` | `.pi/extensions/lib/ui-design-gate.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/quality-gate.ts` | `.pi/extensions/quality-gate.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/quant-claim-gate.ts` | `.pi/extensions/quant-claim-gate.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/quota-gate.ts` | `.pi/extensions/quota-gate.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/router-discipline.ts` | `.pi/extensions/router-discipline.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/spec-gate.ts` | `.pi/extensions/spec-gate.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/sql-safety-guard.ts` | `.pi/extensions/sql-safety-guard.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/test-scope-guard.ts` | `.pi/extensions/test-scope-guard.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/canary-consumer.smoke.cjs` | `.pi/extensions/tests/canary-consumer.smoke.cjs` | 包 HEAD `b49f330` | 包版新增的 smoke 或夹具；引用见核对结果 |
| `tests/constraint-injection.smoke.cjs` | `.pi/extensions/tests/constraint-injection.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/consumer-config.cjs` | `.pi/extensions/tests/consumer-config.cjs` | 包 HEAD `b49f330` | 包版新增的 smoke 或夹具；引用见核对结果 |
| `tests/dev-process-guard.smoke.cjs` | `.pi/extensions/tests/dev-process-guard.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/failure-classify.smoke.cjs` | `.pi/extensions/tests/failure-classify.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/failure-fingerprint.smoke.ts` | `.pi/extensions/tests/failure-fingerprint.smoke.ts` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/fixtures/harness-script-repo.sh` | `.pi/extensions/tests/fixtures/harness-script-repo.sh` | 包 HEAD `b49f330` | 包版新增的 smoke 或夹具 |
| `tests/harness-log.smoke.cjs` | `.pi/extensions/tests/harness-log.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/hook-scripts.smoke.ts` | `.pi/extensions/tests/hook-scripts.smoke.ts` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/policy-decision.smoke.cjs` | `.pi/extensions/tests/policy-decision.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/profile-defaults.smoke.cjs` | `.pi/extensions/tests/profile-defaults.smoke.cjs` | 包 HEAD `b49f330` | 包版新增的 smoke 或夹具 |
| `tests/project-profile-missing-stack.smoke.cjs` | `.pi/extensions/tests/project-profile-missing-stack.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/project-profile.smoke.cjs` | `.pi/extensions/tests/project-profile.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/quality-gate.behavior.smoke.cjs` | `.pi/extensions/tests/quality-gate.behavior.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/quality-gate.configured.smoke.cjs` | `.pi/extensions/tests/quality-gate.configured.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/quality-gate.smoke.cjs` | `.pi/extensions/tests/quality-gate.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/quant-claim.smoke.cjs` | `.pi/extensions/tests/quant-claim.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/router-discipline.smoke.cjs` | `.pi/extensions/tests/router-discipline.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/run-harness-smoke.sh` | `.pi/extensions/tests/run-harness-smoke.sh` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/run-smoke.sh` | `.pi/extensions/tests/run-smoke.sh` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/session-rollup.smoke.cjs` | `.pi/extensions/tests/session-rollup.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/spec-gate.smoke.cjs` | `.pi/extensions/tests/spec-gate.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/spill.smoke.cjs` | `.pi/extensions/tests/spill.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/sql-safety-guard.smoke.cjs` | `.pi/extensions/tests/sql-safety-guard.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/telemetry-archive.smoke.cjs` | `.pi/extensions/tests/telemetry-archive.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/telemetry-dispatch.smoke.cjs` | `.pi/extensions/tests/telemetry-dispatch.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `tests/ui-design-gate.smoke.cjs` | `.pi/extensions/tests/ui-design-gate.smoke.cjs` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/tool-output-spill.ts` | `.pi/extensions/tool-output-spill.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `extensions/ui-design-gate.ts` | `.pi/extensions/ui-design-gate.ts` | 包 HEAD `b49f330` | 按包版搬入 |
| `.gitignore` | `.gitignore`（暂存：`gitignore.patch`） | 项目 HEAD | 空补丁：HEAD 已放行扩展源码、测试和夹具，继续忽略隐藏构建产物 |
| `.pi/project.json` | `.pi/project.json`（暂存：`project.json.new`） | 项目 HEAD | 仅改脚本来源、三项覆盖和 domain-test 来源；保留两个巡检命令和 15 个 checks 子键 |
| `scripts/harness/archive-readiness.sh` | `scripts/harness/archive-readiness.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/archive-readiness.smoke.sh` | `scripts/harness/archive-readiness.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `scripts/harness/browser-leak-guard.sh` | `scripts/harness/browser-leak-guard.sh` | 包 HEAD `b49f330` | 替换转发桩；保留现行状态/锁目录和单对 unit 自动识别、`BLG_UNIT_NAME` 合约 |
| `scripts/harness/browser-leak-guard.smoke.sh` | `scripts/harness/browser-leak-guard.smoke.sh` | 包 HEAD `b49f330` | 项目 HEAD 无此文件，取包版现行 smoke |
| `scripts/harness/change-abandon.sh` | `scripts/harness/change-abandon.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/change-abandon.smoke.sh` | `scripts/harness/change-abandon.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/change-scope.sh` | `scripts/harness/change-scope.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/change-scope.smoke.sh` | `scripts/harness/change-scope.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/check-standards.sh` | `scripts/harness/check-standards.sh` | 包 HEAD `b49f330` | 替换转发桩；内部 doc-impact 从执行仓根解析 |
| `scripts/harness/check-standards.smoke.sh` | `scripts/harness/check-standards.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/check-tasks-tail.sh` | `scripts/harness/check-tasks-tail.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/check-tasks-tail.smoke.sh` | `scripts/harness/check-tasks-tail.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/concurrency-status.sh` | `scripts/harness/concurrency-status.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/concurrency-status.smoke.sh` | `scripts/harness/concurrency-status.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/constraint-coverage.sh` | `scripts/harness/constraint-coverage.sh` | 项目 HEAD | 保留项目版 |
| `scripts/harness/constraint-digest.sh` | `scripts/harness/constraint-digest.sh` | 包 HEAD `b49f330` | 替换转发桩；红线模块改读 `.pi/extensions/lib/constraint-redlines.ts` |
| `scripts/harness/constraint-digest.smoke.sh` | `scripts/harness/constraint-digest.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `scripts/harness/constraint-read-trace.sh` | `scripts/harness/constraint-read-trace.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/constraint-read-trace.smoke.sh` | `scripts/harness/constraint-read-trace.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/diagrams-trace.sh` | `scripts/harness/diagrams-trace.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/doc-impact.sh` | `scripts/harness/doc-impact.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/doc-impact.smoke.sh` | `scripts/harness/doc-impact.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/domain-history.sh` | `scripts/harness/domain-history.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/domain-history.smoke.sh` | `scripts/harness/domain-history.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `scripts/harness/feedback.sh` | `scripts/harness/feedback.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/feedback.smoke.sh` | `scripts/harness/feedback.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/gate-status.sh` | `scripts/harness/gate-status.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/gate-status.smoke.sh` | `scripts/harness/gate-status.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/harness-retro.sh` | `scripts/harness/harness-retro.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/harness-retro.smoke.sh` | `scripts/harness/harness-retro.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入；引用见核对结果 |
| `scripts/harness/lib/config.sh` | `scripts/harness/lib/config.sh` | 包 HEAD `b49f330` + 项目 HEAD | 包通用真实现 + 项目 helper；三参数沿用包版映射及排除项，两参数保留项目缺省，不再 source 包 |
| `scripts/harness/merge-spec-family.sh` | `scripts/harness/merge-spec-family.sh` | 项目 HEAD | 保留项目版 |
| `scripts/harness/review-trace.sh` | `scripts/harness/review-trace.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/review-trace.smoke.sh` | `scripts/harness/review-trace.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/router-discipline.sh` | `scripts/harness/router-discipline.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/scenario-trace.sh` | `scripts/harness/scenario-trace.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/scenario-trace.smoke.sh` | `scripts/harness/scenario-trace.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/systemd/syntopica-browser-leak-guard.service` | `scripts/harness/systemd/syntopica-browser-leak-guard.service` | 项目 HEAD | 保留项目版 |
| `scripts/harness/systemd/syntopica-browser-leak-guard.timer` | `scripts/harness/systemd/syntopica-browser-leak-guard.timer` | 项目 HEAD | 保留项目版 |
| `scripts/harness/test-assets.sh` | `scripts/harness/test-assets.sh` | 包 HEAD `b49f330` | 替换转发桩；保留现行 `HARNESS_REPO_ROOT`、git 仓根和 cwd 回退 |
| `scripts/harness/test-patrol.sh` | `scripts/harness/test-patrol.sh` | 项目 HEAD | 保留项目版 |
| `scripts/harness/test-patrol.smoke.sh` | `scripts/harness/test-patrol.smoke.sh` | 项目 HEAD | 保留项目版；引用见核对结果 |
| `scripts/harness/ui-prototype-check.sh` | `scripts/harness/ui-prototype-check.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/ui-prototype-check.smoke.sh` | `scripts/harness/ui-prototype-check.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `scripts/harness/ui-verification-trace.sh` | `scripts/harness/ui-verification-trace.sh` | 包 HEAD `b49f330` | 替换项目 HEAD 转发桩；保留同名入口与参数 |
| `scripts/harness/ui-verification-trace.smoke.sh` | `scripts/harness/ui-verification-trace.smoke.sh` | 包 HEAD `b49f330` | 按包版搬入 |
| `tests/package-invariants.smoke.cjs` | — | 退役 | 不接独立包关键词绊线；原金丝雀输出断言仍保留 |
| `scripts/harness/lib/pkg.sh` | — | 退役 | 不再定位外包 |
| `scripts/harness/stub.smoke.sh` | — | 退役 | 不再验证包转发桩 |
| `scripts/harness/split-spec-family.sh` | — | 退役 | 双边已删，不复活 |

## 核对结果

- **105 个目标路径**：扩展 12、lib 18、tests 27（23 个 smoke + 4 个 runner/helper/夹具）、脚本目录 46（43 个顶层 shell，含 19 个 smoke；lib 1；systemd 2）、配置 2。
- `025ee92b` 的 100 个布局路径只排除 `split-spec-family.sh`；另加 4 个包版测试/夹具和 2 份配置制品。21 个桩全有替换实现，暂存路径与执行位逐一核对。
- 退役或不恢复 4 项：`lib/pkg.sh`、`stub.smoke.sh`、`split-spec-family.sh`、`package-invariants.smoke.cjs`。
- `.gitignore` 已放行扩展、测试及 `tests/fixtures/`，排除 `.bundle.cjs` 等隐藏产物。`gitignore.patch` 为空，不需应用。
- `test-assets.sh` / `browser-leak-guard.sh` 是项目 HEAD 的转发桩；两份 smoke 在项目 HEAD 缺席，取包版现行测试。浏览器守卫保留当前 `browser-leak-guard` 状态目录，不复活恢复底的旧目录；项目 systemd 单元原样保留。
- 包脚本的 `cfg_flow_packages` 用三参数，新本地 lib 继续使用包版映射逻辑和排除项；项目原有两参数 helper 保留其回退名单。
- `profile-defaults.smoke.cjs` 自建临时仓，无旧相对路径；本地 runner 仍调用它。只核对齐全与路径，不执行暂存脚本或 smoke。

### 改写的测试引用

- `.pi/extensions/tests/canary-consumer.smoke.cjs`：`../scripts/harness` → `../../../scripts/harness`（1 处）；`../extensions/` → `../`（1 处）；移除包绊线导入，仍断言金丝雀输出无旧项目名；`doc-impact.sh` override 改指临时仓同名入口，执行本仓脚本。
- `.pi/extensions/tests/constraint-injection.smoke.cjs`：`../extensions/` → `../`（1 处）。
- `.pi/extensions/tests/consumer-config.cjs`：经 `../../..` 精确读取本仓 `.pi/project.json`；缺席仍走同形夹具，两个调用文件的同目录引用不变。
- `.pi/extensions/tests/failure-fingerprint.smoke.ts`：`../extensions/` → `../`（1 处）。
- `.pi/extensions/tests/hook-scripts.smoke.ts`：`../extensions/` → `../`（3 处）；原模块位置断言改为临时 Git 仓根和非 Git cwd 回退；显式兼容根断言不变。
- `.pi/extensions/tests/policy-decision.smoke.cjs`：`../extensions/` → `../`（1 处）。
- `.pi/extensions/tests/project-profile.smoke.cjs`：`../extensions/` → `../`（1 处）。
- `.pi/extensions/tests/quality-gate.configured.smoke.cjs`：`../scripts/harness` → `../../../scripts/harness`（3 处）；`tests/run-smoke.sh` → 临时仓 `scripts/harness/scope.sh`，保留 `from: package`、执行仓根与 JSON target cwd 断言。
- `.pi/extensions/tests/run-harness-smoke.sh`：`../extensions/` → `../`（23 处）。
- `.pi/extensions/tests/run-smoke.sh`：`../extensions/` → `../`（1 处）；去掉独立包绊线 runner 调用；保留金丝雀及其余 runner。
- `.pi/extensions/tests/session-rollup.smoke.cjs`：`../extensions/` → `../`（2 处）。
- `.pi/extensions/tests/spec-gate.smoke.cjs`：`../scripts/harness` → `../../../scripts/harness`（3 处）。
- `.pi/extensions/tests/telemetry-archive.smoke.cjs`：`../extensions/` → `../`（3 处）。
- `.pi/extensions/tests/telemetry-dispatch.smoke.cjs`：`../extensions/` → `../`（1 处）。
- `scripts/harness/archive-readiness.smoke.sh`：`../../tests/fixtures/` → `../../.pi/extensions/tests/fixtures/`（1 处）。
- `scripts/harness/constraint-digest.smoke.sh`：`../../extensions/` → `../../.pi/extensions/`（3 处）；`../../tests/fixtures/` → `../../.pi/extensions/tests/fixtures/`（1 处）；`../extensions/` → `../`（3 处）。
- `scripts/harness/domain-history.smoke.sh`：`../../tests/fixtures/` → `../../.pi/extensions/tests/fixtures/`（1 处）。
- `scripts/harness/harness-retro.smoke.sh`：`../../tests/fixtures/` → `../../.pi/extensions/tests/fixtures/`（1 处）。
- `scripts/harness/test-patrol.smoke.sh`：去掉 `lib/pkg.sh` 引导，改读仓根 `.pi/extensions/lib/harness-log.ts` 与 `.pi/extensions/tests/harness-log.smoke.cjs`。
- `constraint-digest.smoke.sh` 的三个 bundle 入口是 `lib/constraint-redlines.ts`、`constraint-injection.ts`、`harness-telemetry.ts`（均在本仓 `.pi/extensions/`）。
