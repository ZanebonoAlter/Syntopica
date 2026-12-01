# design — consume-harness-package

> 事实：新仓库 `~/software/pi-harness` 已建骨架（`9c57364`）；3b 已把项目事实外置完（`harness.scripts` / `devProcess` / `stack` / `qualityGate`）。

## D1. 包布局与 `packageRoot()` 语义
- **结论**：包根 = 仓库根。布局 `extensions/`（12 + lib/18）、`scripts/harness/`（21 个 + smoke）、`tests/`（23）。`packageRoot()` 改为 `new URL("../../", import.meta.url)`——在旧布局（`.pi/extensions/lib/`）得到 `.pi/`，在新布局（`<pkg>/extensions/lib/`）得到 `<pkg>/`，两边都指向「包根」。
- **理由**：3b 的 `from:"package"` 协议已经写好，但当时只验证了「不写 `from` 时不误生效」。真正生效要包根正确。
- **取舍**：否决「把扩展放包根、不要 `extensions/` 子目录」——那能保留 `new URL("..")`，但违背 pi 的约定目录，也和 README 的直觉相反。

## D2. 包里放什么，不放什么
- **放**：12 个扩展 + `lib/`；21 个通用/可配置脚本 + 其 smoke；扩展 smoke。
- **不放**（留消费方，靠 `overrides` 引用）：`doc-impact.sh`（域与文档清单是本仓结构）、`check-standards.sh`（A–E 五段是本仓断言）、`test-patrol.sh`（14 片分片表）、`constraint-coverage.sh`（包→域映射）、`scripts/dev/start-dev.sh`（进程名与端口）、`systemd/*`（品牌部署资产）。
- **理由**：这些脚本的内容就是「项目结构断言」，通用化要发明 DSL（3b D8 已否决）。包只带「只依赖 openspec 约定与 `.pi` 配置」的部分。

## D3. 测试解耦：包内测试不得依赖消费方真实仓
- **结论**：`project-profile.smoke.cjs` / `quality-gate.configured.smoke.cjs` 的 `REAL_REPO` 语义改为「若向上能找到含 `.pi/project.json` 的仓就用它，否则用夹具并在输出里标 `consumer-config: absent`」。不得静默跳过整组断言。
- **理由**：包会被独立 clone（CI/公司机器），那里没有 Syntopica 的配置；测试必须自带夹具。

## D4. 消费者切换的次序（避免中途断掉门禁）
1. 包侧：布局适配 + 测试解耦 + 包内 smoke 全绿（此时 Syntopica 未变）
2. Syntopica：`pi install` 本地路径 → 确认扩展被加载（启动日志/`/reload` 后门禁仍工作）
3. 再删 `.pi/extensions/**` 与随包脚本副本，改 `harness.scripts.from:"package"` + `overrides`
4. 若第 2 步失败，中止并保留副本（可回退）
- **理由**：先装后删，任何一步失败都不会让仓库失去门禁。

## D5. 版本与升级
- **结论**：包初始 `0.1.0`，打 tag `v0.1.0`；Syntopica 先用本地路径安装，稳定后改 `git:<repo>@v0.1.0`。升级 = 改 tag + `pi install` + `/reload`。
- **理由**：本地路径便于一边改包一边验证；git tag 才是公司项目要的形态。

## D6. 包内不变量（写进 README，测试兜底）
- 零第三方依赖；不出现任何消费方项目的目录名/工具链/文档路径；每个扩展只做一件事；脚本读配置只走 `lib/config.sh`。
- **测试**：包内加一条 `grep` 级 smoke——`extensions/**/*.ts` 里出现 `backend-go` / `docs/reference/standard` 等 Syntopica 专名即失败。

## 核心逻辑

```text
启动: pi 加载 <pkg>/extensions/*.ts（jiti）
hook 解析: from==="package" ? packageRoot(= <pkg>) + harness.scripts.root : repoRoot + root
            overrides[name] 覆盖单个脚本（消费方专有脚本指回 repo）
切换: install → 验证 → 删副本 → 改 from → 全量 smoke
```
