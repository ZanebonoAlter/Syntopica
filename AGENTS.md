# AGENTS.md

Agent guide for coding assistants working in `Syntopica`（仓库路径 `~/software/Syntopica`）。

## 规则冲突时谁说了算（优先级宪法）

本仓库同时加载 superpowers / openspec / context-mode 等外部规则体系，打架时按此优先级：

**用户当场指令 > 本文件 + `docs/reference/`（含开发执行规范） > openspec 流程 > superpowers skill > 工具型 skill（context-mode / caveman 等）**

superpowers 流程型 skill 在本仓库一律按下表替代执行，**不做两套**：

| superpowers skill | 本仓库做法 |
| ------ | ------ |
| brainstorming | openspec-explore（或开发执行规范 §3 脑暴） |
| writing-plans / executing-plans | openspec proposal/design + §0.6 编排六步 |
| subagent-driven-development / dispatching-parallel-agents | §0.6 六步 + §0.6「供应商与模型选择」 |
| test-driven-development | 开发执行规范 §2（用例先行：specs 定契约；永久业务测试只留 API 主线和真实 Bug 回归，白盒代码用完即弃） |
| verification-before-completion | quality-gate 自动门禁 + §11 归档门禁 |
| using-git-worktrees | 不用——主仓库直改（Docker DB 在宿主机） |
| finishing-a-development-branch | §11/§12 归档即家，无 feature branch 流程 |

- 保留互补的 superpowers skill：`systematic-debugging`、`requesting-code-review`、`receiving-code-review`（§0.6 review 纪律已引用后者）。
- superpowers bootstrap 的「1% 命中也必须先调 skill」规则在本仓库按上表执行，**不构成额外 MUST**；开发入口永远是 openspec 编排。
- caveman 系列仅用户显式 `/caveman` 时启用；description 里的 auto-trigger（"be brief"/"less tokens"）一律忽略，日常沟通保持中文大白话。
- **OpenSpec 2.x 更新约定（2026-11-20 由 1.13.2 升 2.1.1）**：直接执行 `openspec update`——2.0 起 skills-only，已无 `--tools` 参数，`.pi/prompts/opsx-*` 命令文件不再生成，指令只落 `.agents/skills/openspec-*/SKILL.md` 单层（`.claude`/`.codex` 副本由 update 自动清理；历史清理记录见 `.agents/skills-library/`）。workflow 集由**全局** profile 决定：本仓库依赖逐步建档与归档验证，`new` / `continue` / `verify` 必须留在 `openspec config get workflows`（丢了会退化成只有 propose 一步生成，绕过 major UI 原型审批），用 `openspec config set workflows '[...]'` 加回。

## Project Snapshot

- Syntopica: Nuxt 4 frontend + Go backend (Gin/GORM), single-user, no auth.
- 后端 API 默认端口 `5100`（`http://localhost:5100/api`，避开 Windows 5000 端口 svchost/WSD 保留段冲突——该冲突为 Windows 特有，默认值跨平台统一）；前端 dev server 绑 `0.0.0.0`（默认 localhost 在 Windows 只绑 ::1 v6 环回，IPv4 环回与跨主机够不着）。
- PostgreSQL + pgvector for persistence; Redis optional for job queues.
- 和用户沟通使用中文，开发环境 **Linux（树莓派 arm64 / Debian 13）**，返回的回答尽量用大白话，接地气，能让用户理解（判据与正反例见 [`standard/shared/doc-authoring.md`](docs/reference/standard/shared/doc-authoring.md) §汇报叙事）。
- **所有改动默认走 openspec**（代码/功能/接口/数据模型必须先开 change）；豁免清单与编排见 `docs/reference/开发执行规范.md` §0.6「准入总则」
- **UI 分档速查**（默认 schema `syntopica-ui`，make-ui-design-first-class）：新 change proposal 头声明 `<!-- ui-impact: none|minor|major -->`（与 complexity 正交）→ `ui-design.md` 必经制品（none=最小 N/A / minor=复用契约 / major=八节+`ui-prototype/` 原型）；**major 原型须用户明确批准（ui-approval: approved）才可进实现**，否则 ui-design-gate 拦截；旧 spec-driven change 不硬阻断（触及前端提醒一次迁移）。布局契约（page shell 四模式/dialog 四档/双视口验收）→ `docs/reference/standard/frontend/layout.md`

## 开发环境 (Development Environment)

| 项目 | 说明 |
| ------ | ------ |
| OS | **Linux（树莓派 arm64 / Debian 13）**，仓库路径 `~/software/Syntopica`。工具链全为本机原生：Go 1.27、golangci-lint 2.13、node 26 / pnpm 12（`front/node_modules` 是 linux-arm64 平台包），故前端 typecheck/build/test:unit 直接在本机跑。WSL 开发机的历史痕迹保留在 `docs/experience/wsl-node-error.md`（事实存档，不改写）。存在系统代理时 curl 探测 localhost 需绕过：设 `no_proxy=localhost,127.0.0.1,::1` 或用 `curl --noproxy '*'` |
| 数据库 | **Docker**：`docker compose -f docker-compose.pg.yml up -d` 启动 PostgreSQL（pgvector），默认端口 `5432`，用户/密码为 `postgres`，库名为 `syntopica`（对应 `docker-compose.pg.yml` 的 `POSTGRES_DB` 默认值）。数据持久化在 `./data/` 下。`docker compose -f docker-compose.pg.yml down` 停止。 |
| Python | **uv**：需要 Python 脚本/工具时使用 `uv`（如 `uv run script.py`、`uv add package`）。Python 集成测试位于 `tests/workflow/`、`tests/firecrawl/`。 |
| Node.js | `pnpm`（要求 corepack 启用）。详见 `front/AGENTS.md`。 |
| Go | 直接使用系统 Go 工具链。详见 `backend-go/AGENTS.md`。 |

**快速开始本地开发：**

```bash
# 1. 启动数据库（Docker）
docker compose -f docker-compose.pg.yml up -d

# 2. 启动后端（backend-go/）
cd backend-go && go run cmd/server/main.go

# 3. 启动前端（新终端，front/）
cd front && pnpm dev
```

或用一条命令把后端 + 前端都起来（**自动注入 `NUXT_PUBLIC_API_BASE` / `CORS_ORIGINS`**，并在装了同源入口时选相对 base）：

```bash
bash scripts/dev/start-dev.sh              # 已在跑的不动；加 --restart 先停再起
bash scripts/dev/start-dev.sh status       # 看端口 / PID / 健康 / 入口地址
```

> 为什么要有这个脚本：两个变量都是非持久化的进程环境变量，漏一个就换一种报错（2026-09-16 因重启漏 `CORS_ORIGINS` 导致一次全站不可访问）。

**日常访问用静态托管，不用 dev server**（2026-09-17 用户决策——树莓派上 Nuxt dev 脆弱，客户端连接中断可致 `ECONNRESET` 重启循环）：构建一次 → 铺到后端同端口出页面，命令与产物约定（`backend-go/frontend/` 别手改）见 [`deployment.md`](docs/reference/deployment.md) §本地裸跑静态托管；dev server 仅 HMR 调样式临时用，用完即停。

## Reference Docs (authoritative source)

- **Code Standards**: `docs/reference/standard/` — 代码规范/项目约束/lint/测试配置的**唯一权威源**（前后端分文件夹）
- **Business Flow**: `docs/reference/flow/` — 五位一体活文档（需求说明 / 链路设计 / 业务约束与不变量 / 代码入口 / 变更溯源），替代原 user-guide；「业务约束与不变量」节的**顶层加粗红线句**是 constraint-injection 声明域注入的数据源（细节层由模型按路由清单自行 `read`）
- **Architecture**: `docs/reference/architecture/` — 架构定位与骨架；`architecture/map.md` 是业务域→流程→代码入口的索引地图
- **API**: `docs/reference/api/`
- **Database**: `docs/reference/database/`
- **Configuration**: `docs/reference/configuration.md`
- **Harness 事实库**: `.pi/harness/events.db` — pi 扩展自动写入的事件账本（约束注入/门禁/档位/pin/派发）；事件考古与归因排查先查 skill `harness-facts`，从账本找改进项/回检规则效果查 skill `harness-retro`（`bash scripts/harness/harness-retro.sh`）
- **Deployment**: `docs/reference/deployment.md`
- **执行规范**: `docs/reference/开发执行规范.md` — 任务拆解/用例先行/门禁/归档纪律
- Subdirectory guides: `front/AGENTS.md`, `backend-go/AGENTS.md`.

> `development.md` / `testing.md` 的规范内容已迁入 `standard/`，仅保留构建/运行参考。

## Repo Layout

- `front/`: Nuxt 4, Vue 3, TypeScript, Pinia, Tailwind CSS v4.
- `backend-go/`: Gin, GORM, PostgreSQL + pgvector.
- `docs/`: reference/ (活文档，含 flow 变更溯源) + v1.x/ (里程碑，可选) + experience/.
- `tests/workflow/`, `tests/firecrawl/`: Python integration tests.
- `pi harness`: 扩展在 `.pi/extensions/`、通用脚本在 `scripts/harness/`，都在本仓；改动直接改本仓并在本仓跑 smoke（`bash .pi/extensions/tests/run-smoke.sh`）。

## Key Entry Points

- `README.md`, `front/app/app.vue`, `front/app/api/client.ts`, `front/app/stores/api.ts`
- `backend-go/cmd/server/main.go`, `backend-go/internal/app/router.go`, `backend-go/internal/app/runtime.go`

## Build & Verify

**Frontend** (`front/`): `pnpm install` / `pnpm dev` / `pnpm build` / `pnpm lint` / `pnpm exec nuxi typecheck` / `pnpm test:unit` / `pnpm test:e2e`

**前端改动收尾顺手部署（2026-09-19 用户固化为习惯）**：日常访问走静态托管（非 dev server），改完前端验证通过后跑 `bash scripts/dev/deploy-frontend.sh`（构建静态产物 → 铺 `backend-go/frontend/` → 重启后端 → 健康检查，一键完成；`--no-restart` 只铺盘不重启）——别让用户打开页面发现还是旧版。详见 [`deployment.md`](docs/reference/deployment.md) §本地裸跑静态托管。

**Backend** (`backend-go/`): `go mod tidy` / `go run cmd/server/main.go` / `golangci-lint run ./...` / `go vet ./...` / `go test ./...` / `go build ./...`

**Pre-push check**（树莓派上跑前先停其它 pi 会话、`pnpm test:unit` 改 `pnpm test:unit --maxWorkers=2`，勿与 `pnpm build`／浏览器自动化并行；**参数别写成 `pnpm test:unit -- …`——`--` 会被 vitest 吞掉、filter 与 maxWorkers 一起失效并静默跑全量**）: `cd backend-go && golangci-lint run ./... && go vet ./... && go test ./... && go build ./...` && `cd front && pnpm lint && pnpm exec nuxi typecheck && pnpm test:unit && pnpm build`

## AI Behavior Rules

- 避免不必要的次要标签和描述，让布局本身来传达信息。
- Do not add linters, formatters, or tooling unless asked.
- Do not assume Python backend; the product backend is Go.
- Ignore unrelated dirty-worktree changes. Verify smallest relevant command after edits.
- git提交使用 zanebonoalter <380207345@qq.com>
- **验证含副作用的 SQL 一律不碰真库**（2026-09-22 事故：验证 entrypoint DO 块时 `psql -c` 直接执行了 TRUNCATE…CASCADE，级联清空本地 7 张表，靠 04:00 备份才恢复）：`psql -c` **没有 dry-run，敲下去就是执行**；验证 DDL/DML（TRUNCATE/DELETE/DROP/UPDATE/ALTER）必须包 `BEGIN; …; ROLLBACK;`、在一次性临时容器/库里跑，或只用无副作用的解析路径；跑清理类命令前先 `count(*)` 留底并确认备份路径。红线权威源：`standard/backend/testing.md` §🛑；事故事实档：`docs/experience/2026-09-22-psql-truncate-cascade-incident.md`（本地不入库）。
- **测试只跑本次修改影响的包**，不要跑全量 `go test ./...`。影响包用 `bash scripts/harness/change-scope.sh` 机械判定（路径→命令映射，未命中会提示无法判定）。例如改了 `daily_report` 和 `ws`，就只跑 `go test ./internal/domain/daily_report ./internal/platform/ws`。
- **树莓派本机不做「顺手跑全量」**（前端 `pnpm test:unit` 全量 96 文件、后端 `go test ./...` 同理）：4 核 + SD 卡扛不住——2026-09-17 实测全量前端单测叠加多 pi 会话后 load 飙 106、系统假死重启。日常按范围跑受影响文件（`pnpm test:unit <文件> --maxWorkers=2`，参数不带 `--`）；确需全量（归档门禁 / pre-push）时先停其它 pi 会话、加 `--maxWorkers=2`、不与 `pnpm build`／浏览器自动化并行。事故详情见 `standard/frontend/testing.md`。
- **测试欠账滚动巡检**：会话收尾若无高负载操作，顺手 `bash scripts/harness/test-patrol.sh` 跑一片（最久未巡优先，前端分片自带 `--maxWorkers=2`）；归档/pre-push 前先 `bash scripts/harness/test-patrol.sh --report` 看有无未还欠账；撞见**非本 change 引起**的红测试 → `bash scripts/harness/test-patrol.sh --register <test_id> --context <change名>` 登记台账后继续（本 change 自己的红仍须先修）。
- **临时产物谁产生谁清**（2026-12-08 用户要求）：`/tmp` 是内存盘、系统 10 天才清——派子线程时 brief 指定自建临时目录（`mktemp -d "${TMPDIR:-/tmp}/syntopica-<change>-<用途>.XXXXXX"`）并要求收尾自清；会话收尾或归档后主线程兜底点名清 `/tmp/syntopica-*` 里已结束档的目录。**归档证据图、运行时数据、在跑的浏览器 / dev server 不许碰**，「没人引用」不等于可删。细则与反例见 `开发执行规范.md` §0.6「子线程并行派发」表「临时产物」行。
- **前端 pnpm 编译/测试类命令（typecheck / build / test:unit）**：Linux 宿主本机直跑。跨平台规则见 [`standard/frontend/testing.md`](docs/reference/standard/frontend/testing.md) §跨平台运行 + §常见陷阱。
- Frontend edits → `pnpm lint` / `pnpm exec nuxi typecheck` / `pnpm test:unit <受影响文件名...>` / `pnpm build`。
- Backend edits → `golangci-lint run ./...` / targeted `go test` first, then `go test ./...` / `go build ./...`。
- Docs-only edits: consistency check unless behavior changed.
- **pi harness 扩展（自动，无需手动跑）**：constraint-injection 注入约束（管"知道"）、quality-gate 挂 `turn_end` 增量跑 lint/vet/build/影响包测试（管"做到"）、quota-gate 派发前查额度、spec-gate / ui-design-gate 硬拦截归档与 UI 审批等扩展，住在本仓 `.pi/extensions/`（源码与其 `lib/`）、通用脚本在 `scripts/harness/`；改动直接改本仓，并在本仓跑 smoke（`bash .pi/extensions/tests/run-smoke.sh`）。**注入是「红线层 + 路由清单 + 自主 read」**：注入块只给声明域红线句与本阶段「路径 + 节名」清单，需要细节按清单自行 `read`（不再有正文自动送达）。日常需配合四点：① 门禁 **[回归]** steer 必须修不得忽略（**[中间态]** 可继续、回合末复检，归档前全绿）；② quota-gate block 后按 reason 换有额度 provider **全称**重试；③ 逃生口（`--force` / `SPEC_GATE_BYPASS=1` / `UI_DESIGN_GATE_BYPASS=1`）仅显式留痕使用；④ **dev 服务起停必须走 `scripts/dev/start-dev.sh`（写 pidfile 白名单），禁止手提 `nohup setsid`——dev-process-guard 会在会话结束时自动清理无 pidfile 的 dev 进程组与浏览器自动化残留（agent-browser/chromium）**（机制见 [`harness/pi-extensions.md`](docs/reference/harness/pi-extensions.md) §孤儿 dev 进程治理）。**跨会话残留的 agent-browser 无头栈由用户级 systemd timer 每 10 分钟自动回收**（`bash scripts/harness/browser-leak-guard.sh --install` 幂等安装；排查 `journalctl --user -u syntopica-browser-leak-guard`，手动看**不要**带 `--apply`，机制见同文档 §无主浏览器栈定时回收）。机制全貌（扩展全景表 / 注入通道 / 门禁分层 / 记账口径）见 [`harness/pi-extensions.md`](docs/reference/harness/pi-extensions.md)；事件考古查 skill `harness-facts`，改进复盘查 skill `harness-retro`。
- **子线程模型：看配置，不看文档（2026-11-26 用户拍板 configure-subagent-model-routing）**：每个档位用哪个模型写在两处——`.pi/settings.json` 的 `subagents` 段与 `.pi/agents/<档>.md` 的 `model:` / `thinking:` frontmatter（pi-web 界面可点选）。**当期 pi 版本（pi-web 0.20.0 + pi-coding-agent 1.7.0）settings 的 `agentOverrides*` 层零引用，实际生效的默认值只有 frontmatter（缺省走 `defaultModel`）**——2026-12-02 实测确认。**本文不再写死当前用哪家**——订阅常变，写死必然过期。实际优先级：派发时指定 > frontmatter > `defaultModel` > 父会话模型。
  - **主力档跟随 provider**（依赖 `.pi/settings.json` 的 `agentOverridesByProvider`；**当期 pi 版本该层零引用**，实际默认取 `.pi/agents/<档>.md` 的 frontmatter——想换供应商就改 frontmatter，或在降级时显式传全称）。
  - **判断密集档钉死强模型**：`code-review` / `ui-review` / `ui-design` 审得动优先于审得便宜（当前体现在各自 frontmatter 的 `model:`，同样不靠 override 层）。
  - **额度耗尽手工换**（不做自动 fallback）：遇 401/429 换 provider 全称重试；pi-subagents 的语义是「错误从当前模型返回」，自动降级会掩盖额度问题。
  - `provider/modelId` **全称规则仍然有效**（fuzzy 名会按字母序落到错误供应商）：显式指定时写全称。
  - 详情：[`开发执行规范.md`](docs/reference/开发执行规范.md) §供应商与模型选择
- **子线程档位（见上）与升级门槛**：子线程遇阻默认自行解决（有注入约束 + bash），仅三类情况才升级回主线程/用户：① 需要用户拍板的方案分歧；② 不可逆副作用（数据迁移/删数据/改配置）；③ 红线冲突需留痕绕过；中间态进度汇报不需要（fire-and-forget，2026-11-03 借鉴 DSH Router/Worker 直通机制：Worker 中途回报只烧 token 无收益）。
- **主会话当 Router 用（2026-11-03 纪律）**：探索/摸底类工作（读代码理清结构、跨文件追链路、大范围 grep）默认派 `explore`/`plan` 子线程执行，关键发现用 `pin_finding` 落盘（激活档进 explore-findings.md 自动注入实现阶段），主会话只消费结论摘要——避免主会话上下文被原始文件内容撑爆（Router 不进后厨）。主会话直接 read/grep 仅限：小文件定点核对（约 200 行内）、派发前快速定位、验收子线程产出。
- **多轮修复再派发前先交接摘要（人工 compact，2026-12 用户拍板）**：同一子线程（尤其 `ui-design` 原型修复循环）每轮验收后、再次派发前，主线程先写交接摘要（已确认决策 / 改动文件 / 剩余问题 / 下轮要点 + 红线 digest），优先**开新线程**带摘要派发，不无限 `resume`——主线程没有压缩指定子线程的工具，`resume` 只追加不清 token、把 `/compact` 当消息发不触发，真正给子线程瘦身只能「摘要 + 新 session」。子线程还要继续干活、上下文超过阈值时，`subagent-context-guard` 会在子线程内提醒一次，整条会话只发一次。模板与机制细则见 `docs/reference/开发执行规范.md` §0.6「主线程纪律」。
- **子线程派发 model：默认不写（2026-12-02 用户拍板，废止旧「走链 MUST 显式传」）**：省略 `model` = 走档位默认（当期 pi 版本实际取 `.pi/agents/<档>.md` 的 `model` / `thinking`；`settings` 的 `agentOverrides*` 层零引用，详见开发执行规范 §供应商与模型选择）。**只有三种情况才显式传**，且必须 `provider/modelId` 全称（禁 fuzzy 名——会按字母序落到错误供应商）：① 已降级的重派（429/401/403 后换链上下一个）；② 跨 provider 且目标思考档与 frontmatter 不同（`provider/modelId:<level>`——`agentOverridesByProvider` 按父会话 provider 选，不按派发的 model 选）；③ 用户当场点名。**降级重派时 MUST NOT 给轻量档（`impl-light` / `explore`）换到重模型**（2026-12-11 用户拍板：「不要指定模型名称，按默认的来，light 用 gpt 纯属浪费」）——轻档的活轻量模型就能做，降级应沿链走到**便宜的**那一档，而不是换重模型；重模型留给 `impl-heavy` / `code-review` / `ui-review` 这类判断密集档。**说不出降级理由的显式指定视为习惯性钉死**：2026-12-02 对账 11-28 以来 114 次派发，81% 显式写了 model，其中 15 次与默认值一字不差、44 次跳过链头却没有任何失败记录。
- **子线程角色档（2026-11-27 rework-subagent-roles 定五档；2026-12-01 add-impl-medium-tier 加中等实现档；2026-12-07 split-review-tiers 把审查拆成两档 → 四角色七档 = 探路 1 + 原型 1 + 实现 3 + 审查 2）**：按**角色**分，不按开发阶段分（用户真实流程里 datamap↔原型、implement↔review 是两个反复循环，`propose`/`design`/`archive` 从不是独立环节）。

| 角色 | 档 |
|---|---|
| 探路 | `explore` |
| 原型制作/修改 | `ui-design` |
| 复杂实现（事务/并发/状态机） | `impl-heavy` |
| 中等实现（多文件联动 / 按 spec 落地 / 批量修 review，错了 lint/测试立刻红） | `impl-medium`（frontmatter 钉默认模型 + thinking `high`，具体看文件；heavy 满额时接棒并抬到 `max`） |
| 常规实现 | `impl-light` |
| 审查：代码/制品（含跨模块一致性） | `code-review` |
| 审查：UI 验收（四态/交互/双视口/设计质量/原型契约；截图归 `impl-light`） | `ui-review` |

**审查档按判据分，brief 只报待审对象**：`code-review` 审「契约对不对、实现有没有兑现契约」，`ui-review` 审「界面能不能用、有没有兑现设计契约」；两档互不跨类，跨类发现只写「移交」。brief 必写三件事（审什么 / 对照哪条 spec / 往哪看），同类模块一次可审多个。**模型降级链**在 `.pi/model-chains.json`：**默认派发不写 `model`（走档位默认），链只在失败后才用**——429/401/403 `real_name_required`（未实名）才换链上下一个，换时**显式传那个模型的全称**并说明是降级；其他错误立刻返回；链耗尽如实报错，不许静默改用链外模型。**降级是一次性的，不是新默认**：额度窗口重置或问题消失后回档位默认，不许让一次降级变成整晚绕路（2026-12-01 实测一次 GLM 限额后连续 13 小时绕开链头，而窗口 222 分钟就重置了）。**heavy 满额时 medium 接棒**：`impl-heavy` 的链也耗尽（429）时改派 `impl-medium`，派发时**显式传 `model: step-5/step-5:max`**（thinking 抬到 max），并向用户说明是降级接棒。框架本身不换模型（官方：「Provider errors are returned from that model rather than selecting another one」）。**子线程不注入 AGENTS.md 全文**——那 80% 是主线程流程约束，对 review/implement 是噪音且会误导；按角色给最小集（红线摘要 + 代码规范节 + tasks 条目）。映射细则见 `开发执行规范.md` §主线程纪律。

**通用档（2026-11-03 收敛为四档 + ui-design = 5 个通用档；2026-11-27 均已在 frontmatter 绑定模型；2026-12-07 审查拆两档 → 6 个通用档）**：`explore` / `plan`（只读探索，skills/插件开、无写工具、不开 codemode）；`general-purpose`（实现/通用，codemode/skills/插件全开）；`code-review`（**制品/代码审查档**，判断密集——默认模型看其 frontmatter，范围：change 制品 / 代码实现 / 跨模块一致性）；`ui-review`（**UI 验收审查档**，判断密集——看其 frontmatter，范围：四态 / 交互 / 双视口 / 设计质量四项 / 原型契约对照，截图与浏览器操作归主线程派 `impl-light` 产出）；`ui-design`（原型制作与修改档，默认模型看其 frontmatter——UI 合同未就绪期间只改当前 change 的 `ui-prototype/**` 与 `ui-design.md` 的 Prototype 节，经 `edit`/`write` 的写入仍逐个过 `ui-design-gate`，越出 change 目录照常阻断；shell 通道为既有边界）。**三个档名不可改**——`ui-design-gate` 的 `UI_DISPATCH_ALLOWED_AGENTS` 按名匹配。全部档位定义即 `.pi/agents/*.md`，pi-web Subagents 页可可视化编辑；**当期 frontmatter 就是实际生效的默认值**（override 层零引用），完整解析顺序见 `docs/reference/开发执行规范.md` §供应商与模型选择。**子线程不注入 AGENTS.md 全文**（pi-web 硬编码 `noContextFiles`），派发 brief MUST 带：相关域红线摘要（`bash scripts/harness/constraint-digest.sh --brief --paths <路径>` 输出原样）+ 该模块 tasks 条目 + 验收命令；**不要要求子线程「先自读 AGENTS.md」**（2026-11-27 用户拍板：那是主线程的流程约束，对 review/implement 是噪音且会误导）。
- **阶段驱动 + 自主导入**（2026-11-18 stage-driven-constraint-injection）：约束注入形态改为「**红线层 + 路由清单 + 模型自主 read**」。change 进度写在 `openspec/changes/<name>/stage.md` 头部 `<!-- stage: explore|propose|design|implement|verify|archive -->`（非 schema 制品；缺失/非法 = legacy，**不阻断任何流程**，但也没有阶段路由清单）；扩展按 stage 装配清单（索引 + 声明域文档 + 按阶段的 UI 契约/代码与测试/验收归档规范），**只给路径 + 节名 + 取数方式，零正文**。**编辑路径命中（`doc-impact-applies`）与对话关键词命中都不再注入正文**，命中项只进清单（关键词另仍受域限定）。业务域声明可写在 `proposal.md` 或 `stage.md` 头部 `<!-- constraint-domains: ... -->`（**两处并集**，stage.md 只增不减——实现期发现新域补这里）。**模型侧约定：清单里的文档需要时自行 `read`**（只有 `read` 工具读到的约束文档计入 `constraint.read` 与归档对账，`cat` 不计），只要红线摘要跑 `bash scripts/harness/constraint-digest.sh --brief --domains <域>`。因此**派发 brief 仍必做**——它覆盖自动注入管不到的场景（纯问答/规划/评审、路径未定、跨域补充）；机制见 [`harness/pi-extensions.md`](docs/reference/harness/pi-extensions.md)「约束注入」。
- Keep code changes minimal and scoped. Match existing code style.
- 完成任务后更新维护 `./docs/reference/` 知识库；openspec change 执行走 `开发执行规范.md` §0.6 标准编排流程（**apply 启动跑 `doc-impact.sh suggest`+`context`，归档前跑 `doc-impact.sh verify`+`check-standards.sh`**），归档前满足 §11 门禁，归档后按 §12 补 flow 变更溯源链接（archive 即永久家，v1.x 里程碑可选）。
- **开工前/完工后必须汇报"部署后影响 + 需要的操作"**：每个 change 完工汇报必须包含一节明确告诉用户——(a) 部署/合并后用户可见行为会发生什么变化；(b) 需要用户手动执行的操作（如重新生成数据、清理、配置）；(c) 旧数据如何降级。避免用户打开界面才发现行为变了产生误会。涉及数据迁移、状态机变更、UI 分区变更时尤其强制。
- **汇报先给人话（EIAL5）**：第一段说清「发生了什么、对你有什么影响」，术语/编号/`file:line` 放后面。判据、正反例、「为什么不做机检」全在 [`standard/shared/doc-authoring.md`](docs/reference/standard/shared/doc-authoring.md) §汇报叙事（不在此复制）。

## context-mode — 上下文工具

大块输出（日志/grep/JSON >20 行）用 `ctx_batch_execute` / `ctx_execute` 沙箱化，分析文件用 `ctx_execute_file`，网络请求用 `ctx_fetch_and_index`，多问题合并一次 `ctx_search`；并发：网络类 4-8，CPU/共享状态（test/build/lint）保持 1；大产物写文件别内联。**codemode**（pi 自带）与之分工：ctx 工具管「大输出不过脑」，codemode 管「一次指挥多个工具」——需要一次调用里并行/链式编排多个工具（`Promise.allSettled`）、调用未声明的 MCP 工具（`searchTools`/`describeTool`）、或跨调用记小状态（`store`/`load`）时用。**与项目规范冲突时项目规范优先**（测试只跑影响包、前端命令按宿主平台执行、中文沟通等不变）。详细用法见 context-mode 包自带 skill。（Headroom 已于 2026-10 弃用删除：pi-web 迁移回 builtin MCP 时配置已失，压缩能力由 context-mode 承担。）**npm 更新 pi-web 后必须 `systemctl --user restart pi-web`**：`Restart=always` 救不了「进程活着但包目录/临时目录被更新删掉」——老进程拉起的 MCP server 会继承幽灵 cwd，ctx 工具报 `uv_cwd`/`MCP server exited` 全挂（2026-10-11 事故，复盘见 `docs/experience/2026-10-11-piweb-update-mcp-ghost-cwd.md`）。
多步骤工具编排和并行执行的话可以用codemode；处理大输出、可搜索结果或想保持会话连续性时就用context-mode，这样能减少上下文消耗
