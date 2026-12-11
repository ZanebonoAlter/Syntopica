# Harness 回迁 · 包版基线

- 目标：`add-desktop-sidecar-bootstrap`，仍 active。命令在 Syntopica 仓根串行执行，未运行输出建议的业务测试。
- Git base：`HEAD` = `c3f2ef6b8e5e7384a63a3d490e800875c425f478`；包 HEAD = `b49f330977ddb3a87421718cc8b330e241f769b6`。本仓尚无 `.pi/extensions/`，转发桩解析到 `/home/zanebono/software/pi-harness`。
- 完整日志：`/home/zanebono/.syntopica/harness-migration/baseline/serial/`。`commands.jsonl` 有逐条命令、退出码与 UTC 起止时间。`inputs-before.json` 和 `inputs-after.json` 相同，含 Git 状态、改动/未跟踪文件及目标制品哈希、配置哈希和相关环境覆盖。工作树含并行开发的改动及 `migration-plan.md`；`baseline.md` 在采集后才写入。
- 首次采集在第 4 项等待 esbuild 时达到外层 120 秒时限，未取得该次退出码；残留摘录在 `baseline/` 根。本页只引用随后完整串行一轮（2026-12-01 16:48:23–16:50:06 UTC）；未变更 PATH、包文件或仓内输入来绕过等待。

## 1. check-standards · 退出 1

`bash scripts/harness/check-standards.sh --change add-desktop-sidecar-bootstrap`

`01-check-standards.log`：**366 通过 / 3 失败 / 1 警告**。各段结果和命中摘录如下，完整文件/归档路径见日志：

| 段 | 判定 | 命中摘录 |
| --- | --- | --- |
| A 文档完整性 | 30 OK | `docs/reference/standard/` 的 README 和前后端规范、`docs/reference/flow/` 八份域文档（含 `scheduler.md`）及 README、`docs/reference/architecture/map.md`。 |
| B 后端结构 | 13 OK | `backend-go/.golangci.yml`；`backend-go/internal/` 下 `admin`、`dataenrichment`、`discovery`、`reader`、`tagmanagement`、`topicgraph` 六个域包及其 `handler/`。 |
| C 前端结构 | 6 OK | `front/eslint.config.js`、`front/app/assets/css/main.css`；Token 层和主题检查通过。 |
| D 防孤立引用 | 17 OK | `docs/reference/standard/` 下 `test-design.md`、`commit-pr.md`、`doc-authoring.md`、`package-layout.md`、`interaction.md` 等均被引用；逐文件判定见日志。 |
| E flow 变更溯源链接 | 295 OK / 3 FAIL | 缺归档反链：`2026-11-29-fix-confirm-dialog-layer`、`2026-11-29-fix-retro-cost-window`、`2026-11-29-fix-router-discipline-noise`。 |
| F doc-impact 声明对账 | 1 OK | `add-desktop-sidecar-bootstrap/tasks.md`；声明的 6 个文档见第 2 项。 |
| G 导航层文档死链 | 无失败或跳过，无逐项 OK 输出 | 配置中的 9 个导航文件，含 `docs/README.md`、`docs/reference/flow/README.md`、`docs/reference/architecture/map.md`。 |
| H model tag 守门 | 3 OK | `backend-go/internal/models/{ai_models,topic_graph,semantic_label}.go` 无 `not null`。 |
| I 主 spec 结构 | 1 OK | `openspec/specs` 下 160 个 capability validate 通过。 |
| J spec 域声明 | 1 WARN | `sidecar-process-contract` 尚无 main spec，不阻断。 |

## 2. doc-impact · 退出 0

`bash scripts/harness/doc-impact.sh verify openspec/changes/add-desktop-sidecar-bootstrap`

`02-doc-impact.log`：`通过（声明: api, architecture, configuration, deployment  文件:6 个 启发式:ownership）`。按当时 `tasks.md` 的文档节及 `docs` 根，6 个声明文件为：`docs/reference/api/system.md`、`docs/reference/architecture/map.md`、`docs/reference/architecture/runtime.md`、`docs/reference/configuration.md`、`docs/reference/deployment.md`、`docs/srs/syntopica-client/PLAN.md`。

## 3. change-scope · 退出 0

`bash scripts/harness/change-scope.sh --json`

`03-change-scope.log`：JSON `base: "HEAD"`，`paths` 76 条。`domain` targets 都以 `backend-go` 为 cwd，分别为 `go test -short ./internal/tagmanagement/...`、`go test -short ./internal/topicgraph/...`。其余：`go vet ./...`（platform，`backend-go`）、`pnpm lint`（frontend，`front`）。`notices`：

- `无法判定（未知路径）: evlinks.tsv — 请手动选择验证命令`
- `前端 typecheck/test:unit/build 不属本条门禁范围，留给人工与归档门禁`

## 4. constraint-digest · 退出 0

`bash scripts/harness/constraint-digest.sh --brief --domains scheduler`

`04-constraint-digest.log`：输出 `docs/reference/flow/scheduler.md` 的 8 条红线（Registry 发现、同 job 并发 409、`accepted` 判定、失败归属、刷新状态、初始分析位、`analysis_paused`、只读端点 200 空集合），以及「业务约束与不变量」的细节指引和 `--paths` 优先提示。无降级或重复输出。

## 5. archive-readiness · 退出 1

`bash scripts/harness/archive-readiness.sh add-desktop-sidecar-bootstrap`

`05-archive-readiness.log`：**仅 ② 红**。以下为包版聚合命令自身的九项判定：

| 项 | 判定 |
| --- | --- |
| ① doc-impact verify | ✓ |
| ② check-standards | ✗，子项退出 1，见第 1 项 |
| ③ tasks.md 尾三节 + doc-impact 声明 | ✓ |
| ④ review-trace 痕迹对账 | ✓ |
| ⑤ UI 验收痕迹对账 | ✓ |
| ⑥ 约束文档读取对账 | ✓ |
| ⑦ human-feedback 处置对账 | ✓ |
| ⑧ diagrams marker 与图/理由一致性 | ✓ |
| ⑨ 原型危险操作二次确认 | ✓ |

## 6. gate-status · 退出 0

`bash scripts/harness/gate-status.sh`

`06-gate-status.log`：只读查询本仓 `/home/zanebono/software/Syntopica/.pi/harness/events.db` 成功，打印「红 0 / 绿 11」。退出 0 表示查询成功，不代表归档九项全绿。

## 7. events.db 快照 · 两条均退出 0

- `sqlite3 .pi/harness/events.db "SELECT COUNT(*) FROM events;"` → **96597**（`07a-event-count.log`）。
- `sqlite3 .pi/harness/events.db "SELECT kind, COUNT(*) FROM events GROUP BY kind ORDER BY kind;"` → `07b-event-kinds.log`：

| kind | 行数 | kind | 行数 |
| --- | ---: | --- | ---: |
| `change.archive` | 111 | `constraint.inject` | 4058 |
| `constraint.read` | 298 | `edit.map` | 1326 |
| `gate.check` | 6088 | `mode.set` | 238 |
| `patrol.check` | 1 | `pin.read` | 1666 |
| `pin.write` | 602 | `policy.decision` | 47015 |
| `session.rollup` | 30380 | `session.start` | 2057 |
| `spill.write` | 970 | `stage.set` | 1021 |
| `subagent.dispatch` | 766 | | |

串行采集前后用 `sqlite3 -readonly .pi/harness/events.db "SELECT COUNT(*), MAX(rowid) FROM events;"` 均退出 0，均为 `96597|181062`（`00-ledger-before.log`、`99-ledger-after.log`）。本轮只采集，没有主动触发增量门禁；新会话单次触发对照不属于本轮。

## 8. 独立入口退出码

| 命令原文 | 退出码 | 摘录 |
| --- | ---: | --- |
| `bash .pi/hardness-nonexistent 2>/dev/null` | 127 | 无输出（`08a-nonexistent.log`）。 |
| `bash scripts/harness/review-trace.sh add-desktop-sidecar-bootstrap` | 1 | `change 目录不存在: add-desktop-sidecar-bootstrap`（`08b-review-trace.log`）。 |
| `bash scripts/harness/diagrams-trace.sh add-desktop-sidecar-bootstrap` | 2 | 打印 `<change-dir>` 用法（`08c-diagrams-trace.log`）。 |
| `bash scripts/harness/check-tasks-tail.sh add-desktop-sidecar-bootstrap` | 1 | `读取 add-desktop-sidecar-bootstrap/tasks.md 失败：文件不存在或不可读`（`08d-tasks-tail.log`）。 |

这里按指定的裸 change 名参数实际执行。第 5 项聚合内部传的是 change 目录，故 ③、④、⑧ 可以同时为绿；未替换本项参数来消红。

## 9. 包加载来源 · 两条均退出 0

```bash
python3 - <<'PY'
import json
from pathlib import Path
path = Path.home() / '.pi/agent/settings.json'
packages = json.loads(path.read_text())['packages']
for entry in packages:
    source = entry if isinstance(entry, str) else entry.get('source', '')
    if isinstance(source, str) and 'pi-harness' in source:
        print(json.dumps(entry, ensure_ascii=False))
PY
```

`09a-settings.log`：唯一匹配条目是 `"../../software/pi-harness"`。`ls ~/software/pi-harness/extensions/*.ts | wc -l` → `12`（`09b-extension-count.log`）。转发桩只读解析 `source scripts/harness/lib/pkg.sh; pi_harness_pkg` → `/home/zanebono/software/pi-harness`，退出 0（`00-package-resolver.log`）。
