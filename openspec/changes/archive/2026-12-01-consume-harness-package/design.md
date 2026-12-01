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

## D4 补：切换后的回退阶梯

D4 原本只约束「切换过程可回退」。切换完成后要能退，按代价从低到高三级：

1. **包侧回滚（秒级）**：`git -C ~/software/pi-harness checkout <旧tag> -- .` + `/reload`。不动消费方配置，适合「新版本行为不对」。
2. **换版本安装**：`pi install git:<repo>@<tag>`（或本地目录），装完 `/reload`。适合「要长期停在某个版本」。
3. **全量回仓库**：`git revert <切换提交>` 把实现搬回 `.pi/extensions` 与 `scripts/harness`，并把 `harness.scripts.from` 改回 `repo`。代价最大，但恢复「不依赖外部包」的形态。

注意：只把 `from` 改回 `repo` **不是**回退手段——转发桩让两条路都进包，改回 repo 会静默继续用包。

## D7. 转发桩（shell 入口的稳定路径）

扩展调用脚本走绝对路径（`{scripts}` 渲染成包内目录），**不需要桩**。桩只服务一件事：人照着文档敲 `bash scripts/harness/<name>.sh`。

- 每个桩 3 行：`source lib/pkg.sh` → 解析包目录 → `exec` 包内同名脚本，不承载任何实现
- 解析优先级：`$PI_HARNESS_PKG` → `~/.pi/agent/settings.json` 的 packages 条目 → `~/software/pi-harness`
- 解析失败不得静默：显式路径无效即报错、git/npm 源回落前告警、兜底不存在即 die 并给修复路径
- 为什么不改文档：60 余处引用分散在 AGENTS/标准/flow 文档里，改一遍的收益低于维护 3 行桩；桩的测试见 `scripts/harness/stub.smoke.sh`

## D8. 包只放机制，不放内容

一句话：**包里的东西必须对任何项目成立**。

推论：
1. 单项目的一次性脚本/文案不属包——`merge-spec-family.sh` 的 18 条业务族 Purpose、`browser-leak-guard` 的单元名这类，回消费方走 `overrides`；
2. 包内缺省值一律中性（`docs.*`=null、`patterns`=[]、`startCommand`=null、schema=null、domains=[]），消费方事实只能经 `.pi/project.json` / `openspec/config.yaml` 进来；
3. 完备性靠两条可判定性质，**不靠枚举专名**：
   - 缺省中性：`resolveProfile({})` 的消费方字段必须全空，且**字段清单必须登记**（新增未登记字段即失败）
   - 金丝雀项目：用名字全陌生的假项目（`acme-workflow` / `srv-java` / `web-ui` / `tools/ci`）跑包内脚本，断言它读金丝雀配置、且输出不出现旧项目缺省
   枚举专名是无界的——换个项目就漏，且只能证明「我想到的名字没出现」。

## D9. 缺配置的正确降级

「读不到配置」不得产出结论：要么 `[跳过]` 并说明缺什么，要么报错指向配置文件。

反例（本 change 实际踩过）：`cfg_flow_packages` 从「flow 文档推导」改成「列后端目录减排除表」，排除表未配时空着，于是 `platform`/`datasources` 被当成业务域，报「缺 handler/ 子包」——**把「不知道」当成了「没有」**，比用旧缺省值更坏。
