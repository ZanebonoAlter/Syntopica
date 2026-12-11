## 1. 包侧（pi-harness 仓库）

- [x] 1.1 `extensions/lib/hook-scripts.ts` 的 `packageRoot()` 改包根（`../../`）；`tests/hook-scripts.smoke.ts` 断言同步
- [x] 1.2 测试解耦：`REAL_REPO` 改「有消费方配置就用，没有用夹具并打印 `consumer-config: absent`」（`project-profile.smoke.cjs` / `quality-gate.configured.smoke.cjs`；`spill.smoke.cjs` 同查）
- [x] 1.3 包内不变量 smoke：`extensions/**/*.ts` 出现消费方专名（`backend-go` / `docs/reference/standard` / `syntopica-ui` 常量）即失败
- [x] 1.4 `tests/run-smoke.sh` 在包内独立跑通（无 `.pi/project.json` 语境）
- [x] 1.5 `package.json` 补 `files` / `engines`（若有意义）；打 tag `v0.1.0`

## 2. 消费者切换（Syntopica）

- [x] 2.1 `pi install /home/zanebono/software/pi-harness` + `/reload`，确认扩展加载（门禁、约束注入、归档门禁均可用）
- [x] 2.2 `.pi/project.json`：`harness.scripts` 改 `{root:"scripts/harness", from:"package"}`；新增 `overrides`（`doc-impact.sh` / `check-standards.sh` / `test-patrol.sh` / `constraint-coverage.sh` → `from:"repo"`）
- [x] 2.3 删除 `.pi/extensions/**` 与随包脚本副本（21 个 `.sh` + 16 个 smoke），保留消费方专有脚本
- [x] 2.4 Syntopica 侧回归入口：改为「跑包的测试」的说明（`bash <pkg>/tests/run-smoke.sh` 或 `pi` 无关的等价命令），不再持有副本
- [x] 2.5 真实验证：改一个 `.go` 文件触发门禁、跑一次归档门禁（用一个已归档 change 的目录做 `archive-readiness`）、确认 `doc-impact` / `check-standards` 仍从 repo 解析

## 3. 文档与 specs

- [x] 3.1 `docs/reference/harness/pi-extensions.md`：路径表改「包内 / 消费方」两栏；补「安装与升级」一节
- [x] 3.2 `AGENTS.md`：扩展入口路径、`harness.scripts.from` 说明同步
- [x] 3.3 delta specs：新 capability `harness-package` + `harness-hook-resolution` / `harness-project-profile` MODIFIED

## 4. Review

- [x] 4.1 派 `change-review`（重点：包内是否真无消费方事实、切换次序可回退、测试解耦是否真的用夹具而非跳过、`overrides` 解析、删副本后失败是否显式）
- [x] 4.2 处置 findings 并写入 `review.md`

## 5. 测试

| 验证点 | 方法 | 期望 |
| --- | --- | --- |
| 包独立可用 | 干净 clone + `bash tests/run-smoke.sh`（无消费方配置） | 全绿，输出标 `consumer-config: absent` |
| 包内零消费方事实 | 1.3 的不变量 smoke | 通过 |
| 切换后门禁 | 改 `.go` → turn_end | `gate.check` 三件套按配置跑，label 不变 |
| 脚本解析 | `harness.scripts.from:"package"` + overrides | 通用脚本走包根，五个专有脚本走 repo；`domain-test` 的 selector 直接从包根解析 |
| 归档门禁 | `archive-readiness`（对 active change）+ 一次真归档 | 九项全绿 |

- [x] 本地包回退：在包的临时 clone 中，从 `v0.1.1` 执行 `git checkout v0.1.0 -- .`；核对 `change-scope.sh` 的工作树和暂存区 blob 均等于 `v0.1.0`，HEAD 不变。不修改实际安装目录，不在真实会话执行 `/reload`。

## 6. 验证

- [x] 5.1 包内 `bash tests/run-smoke.sh` → exit 0
- [x] 5.2 Syntopica 侧 review 回归：`stub.smoke.sh`、`doc-impact.smoke.sh` 和 `check-standards.smoke.sh` 全绿；`test-patrol.smoke.sh` 的两条 TC-V04 转绿，仅剩既有的两条 TC-B12。
- [x] 5.3 `openspec validate --specs` → 全过
- [x] 5.4 真实账本 `policy='project-profile'` / `'gate-command-config'` 不因切换新增（跑前后各数）

## 7. 文档收尾

<!-- doc-impact: none(纯 harness 打包与消费方切换，无业务 flow / api / db 影响) -->

- 变更记录加一行（包化 + 消费者切换）
