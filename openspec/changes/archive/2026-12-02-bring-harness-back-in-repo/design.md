# design — bring-harness-back-in-repo

## Context

现在 12 个扩展由全局包加载，`scripts/harness/` 中 21 个入口只把调用转给包。回迁保留正在运行的实现和本仓的专属逻辑，换掉加载位置和路径接线。`explore-findings.md` 的七条对账是来源、配置与验收依据；`025ee92b` 只用于恢复布局，不是当前行为基线。

## Goals / Non-Goals

- **G1**：同输入下，约束注入、增量/归档门禁、脚本输出、退出码和事实库增量与包版一致；新会话只加载一份。
- **G2**：扩展由本仓自动发现，脚本用本仓真实现，不靠全局包声明、`PI_HARNESS_PKG` 或独立目录。
- **N1–N3**：不改扩展、门禁与业务脚本行为，不删行为覆盖，不做通用化、init 或新的消费方配置。只退役本次明确列出的包交付接线及其专属检查；不改前端。

## D1. 共用实现取包 HEAD，项目专属实现留项目版

- **结论**：从 `b49f330` 取 12 个扩展、18 个 lib、共用脚本及受影响 smoke，按 `025ee92b` 布局落到 `.pi/extensions/`（含 `lib/`、`tests/`）和 `scripts/harness/`。`explore-findings.md` ①是清单，④列全了要替换的 21 个转发入口。保留项目 HEAD 的 `test-patrol{,.smoke}.sh`、`constraint-coverage.sh`、`merge-spec-family.sh`、`test-assets`、`browser-leak-guard` 及其 smoke、systemd 单元和 `lib/config.sh` 的项目专属部分。`test-assets.sh`、`browser-leak-guard.sh` 的 HEAD 入口实际是桩，`lib/config.sh` 也会 source 包：保留本仓入口与项目差异，用 `b49f330` 的真实现替掉转发/source 段，核对项目 helper 和调用者，不能原样留下依赖。`split-spec-family.sh` 两边已删，不恢复；保留 `c67fefa` 对无效 `--delivery` 的清理。
- **落点**：任务 1.1、3.1、3.2。
- **取舍**：整树回滚会丢掉上线后的修复，整包照搬会覆盖项目改动并带回包依赖；按入口核对实现与测试去向。

## D2. 去掉包接线，保留通用解析兼容

- **结论**：本仓调用统一以 `git rev-parse --show-toplevel` 得到的仓根为基准，取不到回退到 cwd；删除从扩展文件位置推导 `packageRoot` 的本仓接线。通用 `from: "package"` 仍能用调用方传入的兼容根解析，本仓传同一仓根；不删枚举、路径校验、预检、覆写规则与失败分类，`gate-command-config` 不改。金丝雀改读本地夹具，保持配置驱动断言；保留中性缺省 smoke。不接包边界关键词绊线、安装 glue 或包目录假设；`lib/pkg.sh` 与 `stub.smoke.sh` 随桩退役。
- **落点**：任务 3.2、3.3；delta `harness-hook-resolution` 的「兼容来源使用本仓基准根」。
- **取舍**：删 `from: "package"` 会扩大为协议变更；保留分支不等于继续分发包。金丝雀继续验证读配置，不再验证外包可安装。

## D3. 只改脚本来源配置，不改检查规则

- **结论**：`.pi/project.json` 将 `harness.scripts.from` 切成 `repo`；去掉 `test-patrol.sh`、`constraint-coverage.sh`、`merge-spec-family.sh` 三个冗余 override。后端 `domain-test` 去掉 `selector.from: "package"`，走独立的 `repo` 缺省，`script`、`args`、`tier` 不动。保留 `test-patrol-register` / `test-patrol-report` 与完整 `harness.checks`（值以项目 HEAD 为准）。带回 `b8225ef`：只验 `checks` 为对象，合法值深拷贝，缺省 `{}`，子键由脚本解释，不报 `unknown-key`。保留 `f05c967` 的配置驱动及缺项提示/跳过，实际错误仍判失败；相关 smoke 同步。仅调整 `.gitignore` 使 `.pi/extensions/` 入库，不改 `.pi/constraint-injection.json`、`.pi/settings.json` 或 `.pi/model-chains.json`。
- **落点**：任务 3.4；delta `harness-project-profile` 的「检查配置保留不透明子键」。
- **取舍**：删除 `harness.checks` 虽能消警告，却会改变门禁；为每个子键加 TS schema 会与脚本重复解释。

## D4. 先撤包再落代码，提交后一次重启

- **结论**：先离线准备本地实现、记录当前包版基线。用户择时并到场执行：暂停新会话和资源重载，从 `~/.pi/agent/settings.json` 的 `packages` 只撤 `../../software/pi-harness`，保留其他条目，并确认没有显式 `-e` 等路径同时启用包。紧接着落本仓代码、配置与文档，由主线程提交；中间不 `/reload`、不接受新会话。提交后由用户执行 `systemctl --user restart pi-web` 一次，随后开新会话验收；CLI 另开进程或在窗口结束后 `/reload`。
- **落点**：任务 2.1、3.5、4.1；`design-diagram.md` 切换时序。
- **取舍**：两份扩展按文件路径各加载一次，同名不会覆盖。保留包目录不删，已有会话内存里的代码和仍引用的旧桩可解析，无需强停其他会话；但重启 pi-web 会打断在跑的子线程，撤全局条目也会影响仍用它的其他仓库，用户先确认时点和影响。仅刷新浏览器不等于重载。

## D5. 原样带回现行 smoke，用同输入对照结果

- **结论**：搬回的 smoke 不新增、不删断言，除了 D2 的包专属绊线不接、桩测试退役，只调整路径和夹具接线。入口为 `bash .pi/extensions/tests/run-smoke.sh`；串行跑受影响脚本 smoke。用 `bash scripts/harness/check-standards.sh --change add-desktop-sidecar-bootstrap` 与 `bash scripts/harness/doc-impact.sh verify openspec/changes/add-desktop-sidecar-bootstrap` 比较每段红/绿/WARN、判定文件与退出码；用 `bash scripts/harness/constraint-digest.sh --brief --domains scheduler` 看红线及细节指引；用 `bash scripts/harness/archive-readiness.sh add-desktop-sidecar-bootstrap` 对比同样九项自查/软提醒、红项与退出语义。新会话做一次增量触发，通过 `bash scripts/harness/gate-status.sh` 同库对照：注入与门禁各一份，无新增 `project-profile` 的 `unknown-key`；缺脚本仍是归档 fail-closed、selector fail-open。
- **落点**：任务 1.2、6.1–6.3、8.1–8.7。
- **取舍**：用同一 change、同一 git base/输入对照，忽略预期的路径、时间和回迁 diff；历史 `373/0/1` 不是固定目标，不跑全量业务测试，也不把旧红写成本次实测。

## D6. 三处文档回到本仓源码指引

- **结论**：`AGENTS.md`、`docs/reference/harness/pi-extensions.md`、`docs/reference/开发执行规范.md` 将「扩展由包提供／全局安装／源码在外仓」改为本仓 `.pi/extensions/` 自动发现、本仓 smoke 与切换说明。更新 harness 参考的 `doc-impact-applies`，不改机制、规则或记账口径。
- **落点**：任务 7.1–7.3。
- **取舍**：skills、CI、`scripts/dev/`、Makefile 没有本次需替换的包入口，不动；systemd 单元已指本仓脚本，保留原样，不重装 timer。

## D7. 下游等本 change 归档

- **结论**：`add-intent-pin-checkpoints` 的代码落点将改为项目内，当前不改它的任务书。
- **落点**：无代码落点：本 design 的 Migration Plan，因为下游任务重定位由主线程在归档后接手。
- **取舍**：不把下游功能和本次搬迁混在一个 diff，便于核对 G1。

## 核心逻辑（伪代码）

```text
迁移项 = {源快照, 源路径, 本仓路径, 处置: 搬入 | 保留项目差异 | 退役}
基线 = {change, gitBase, 输入, 退出码, 分类及输出, 事实库新增量}

先在自动发现目录外准备迁移项，并从仍加载包的环境取得基线
若来源或 smoke 去向对不上：不进入切换窗口
用户选窗口，暂停新会话及 reload
用户只撤全局包条目；若还有显式包加载：不落地本地扩展
应用本地代码、项目配置和文档，提交（这段不 reload）
若无法完成切换：不开放新会话；先撤本地发现路径，再由用户恢复包条目
提交后由用户重启 pi-web 一次；新会话对照基线，失败不报完成

解析钩子(name, cfg, cwd):
    repo = git toplevel(cwd) 或 cwd
    (base, relative) = 按 cfg 的单项覆盖或缺省规则选路径
    # 本仓 repo 和通用 package 兼容分支都传 repo 作基准根
    若 relative 非法：返回 invalid-script
    若 package 兼容分支逃出 base：返回 escapes-package
    若脚本不存在：返回 missing-script（不猜路径，不执行）
    返回 {path: 规范化路径, cwd: repo}，项目配置按 argv 传给脚本

加载 checks(value):
    缺省 → {}
    非对象 → {}，按既有规则去重提示 invalid-harness
    对象 → 深拷贝，不检查子键
```

## Migration Plan

1. 按七条 pin 准备待落地内容、同输入基线和退出窗口预案，不先暴露项目扩展。将 21 个原入口和 smoke 分别对账。
2. 按 D4 一次完成撤包、落地和提交；提交后用户重启 pi-web，再做 smoke、脚本对照及新会话增量验收。全局 settings 不入库，原包目录不删除。
3. 按三份 delta 归档；`harness-package` 仅有被移除的四条。归档前由主线程在本 change `.openspec.yaml` 声明 `retire_capabilities: true`，避免同步生成空 spec；本轮制品编写不改配置、不直接改主 specs。
4. 本 change 归档后，由主线程更新 `add-intent-pin-checkpoints` 的 tasks，把扩展和测试的落点改为本仓，再 apply 下游。

## Risks / Trade-offs

- **重复加载或短时空窗**：全局包条目与本地可发现扩展不能同时存在；撤包到落地期间也不允许新加载。切换失败时反向恢复，不能先加回包。
- **路径换了，判断也跟着变**：脚本入口、工作目录和选择器缺省独立验收。尤其核对 `check-standards` 调 `doc-impact` 用 `repo`、`constraint-digest` 与注入共用 `.pi/extensions/lib/constraint-redlines.ts`，不另写抽取逻辑。
- **项目专属逻辑或账本丢失**：专属脚本不按包覆盖，跑同一 `.pi/harness/events.db` 的只读查询并对账增量，不清历史；对新建会话的触发次数与源文件路径复核。没有独立包目录的验收用隔离副本，不需要移动封存目录。
