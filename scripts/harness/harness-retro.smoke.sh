#!/usr/bin/env bash
# harness-retro.smoke.sh — harness-retro.sh 的 fixture 冒烟自测（change: harness-retro-loop 5.1）
#
# 在临时目录拼装同构账本（application_id 魔数 + events 表 + 三条索引），旁置真实被测脚本
# 逐 case 断言退出码与关键输出。账本一律用 --db 指向临时库，绝不触碰真实 .pi/harness/events.db。
#
# case 清单（与 harness-retro-loop spec 的 Scenario 对应）：
#   A1 六段齐备且各带指标 / A2 分母加权还原 / A3 基线生成与差值 / A4 change 归属限定 / A5 失败特征归并
#   B1 fail-open 单列不计入 agent 失败 / B2 block 与 bypass 不入故障段 / B3 超阈值提醒入段 / B4 低于阈值不产生噪声
#   C1 只读打开零写入 / C2 超期窗口提示 / C3 常规窗口无提示（含 30 天边界）/ C4 库不存在 fail-loud
#   C5 拒绝非本应用库 / C6 空库不产出伪指标 / C7 有失败仍 exit 0 / C8 运行后账本零新增
#   C9 不触碰注入配置 / C10 基线损坏降级
#   D1 采样缺 n 回退缺省权重 / D2 非法 n 保守计 1 且告警 / D3 不可解析行跳过且告警
#   D4 重复失败热点入段（累计连续重复 ≥ 阈值）/ D5 --json 可解析 / D6 参数非法拒绝 / D7 --change 注入安全
#   H1 巡检段数字正确 / H2 JSON effectiveness.patrol 键 / H3 无表无巡检事件降级 / H4 有台账零巡检事件降级
#   I1 截断域名修复后 join 命中（substr 差一回归，harness-retro-sql-fixes）/ I2 jit-path 通道计入命中率 / I3 未识别通道显式计数且非 flow-doc 合法通道不误标 / I4 命中率=fixture 复算值（2/3=67%）
#   J1 diag 含 command not found 归环境族（先于 %lint% 关键词族）/ J2 真实 lint 失败仍归 lint 族（两族并存各归各族）
#   P1 派发带域比例：全 present / 全 absent / 混合历史（未知剔除分母）/ 无派发不除零 + JSON 键值
#     （add-dispatch-constraint-digest 5.2）
#   R1 干净增量按闭合快照归因（A→B→A）/ R2 Δturns=21 判重读 / R3 Δturns=20 过 + 累计回落判重置 / R4 窗口前基线不套 --change
#   R5 窗口内诞生会话首条整个算入 / R6 tokens 三分键可复算 / R7 --lifecycle 成本卡按干净增量归因 / R8 首条快照 turns>20 判重读（重启换 id 重读历史）/ R8b 首条 turns=20 过 / R9 --change 下交织会话不串账（review R-1）（fix-retro-cost-window）
#
# 用法：bash scripts/harness/harness-retro.smoke.sh   退出码：0 全过；1 有失败
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
# 从临时消费仓调用包内脚本。
REPO_ROOT="$TMP/repo"
RETRO="$SCRIPT_DIR/harness-retro.sh"
bash "$SCRIPT_DIR/../../.pi/extensions/tests/fixtures/harness-script-repo.sh" "$REPO_ROOT"
# N 段要验证仓内文件和符号落点；这份副本不执行。
mkdir -p "$REPO_ROOT/scripts/harness"
cp "$RETRO" "$REPO_ROOT/scripts/harness/"
cd "$REPO_ROOT" || exit 1

# 归档目录锚点隔离：缺省指向空 fixture 目录，防止 B' 段误读真实 openspec/changes/archive
# （K 段用带内容的 $TMP/arch，K6 用不存在路径验证兑底）
export HARNESS_RETRO_ARCHIVE_DIR="$TMP/arch-empty"
mkdir -p "$HARNESS_RETRO_ARCHIVE_DIR"
# E 生命周期面隔离：缺省指向空 fixture 目录，防止 E 段误读真实 openspec/changes（M 段注入带内容 fixture）
export HARNESS_RETRO_CHANGES_DIR="$TMP/chg-empty"
mkdir -p "$HARNESS_RETRO_CHANGES_DIR"

pass=0
failn=0

out=""
rc=0

run_retro() { # $@ = 传给被测脚本的参数
	out="$("$RETRO" "$@" 2>&1)"
	rc=$?
}

check() { # $1=期望退出码 $2=case 名，其后：应包含关键字（可多个）
	local want_rc="$1" name="$2"
	shift 2
	if [ "$rc" != "$want_rc" ]; then
		echo "  ✗ $name（期望 rc=$want_rc 实际 rc=$rc）"
		echo "    输出: $(printf '%s' "$out" | head -6)"
		failn=$((failn + 1))
		return
	fi
	local kw
	for kw in "$@"; do
		if ! printf '%s' "$out" | grep -qF -- "$kw"; then
			echo "  ✗ $name（rc 正确，但输出未包含: $kw）"
			echo "    输出: $(printf '%s' "$out" | head -20)"
			failn=$((failn + 1))
			return
		fi
	done
	echo "  ✓ $name"
	pass=$((pass + 1))
}

check_absent() { # $1=case 名，其后：不应出现的关键字（可多个）
	local name="$1"
	shift
	local kw
	for kw in "$@"; do
		if printf '%s' "$out" | grep -qF -- "$kw"; then
			echo "  ✗ $name（输出不应包含: $kw）"
			echo "    输出: $(printf '%s' "$out" | head -20)"
			failn=$((failn + 1))
			return
		fi
	done
	echo "  ✓ $name"
	pass=$((pass + 1))
}

# ---------- fixture 构造 ----------

esc() { printf '%s' "$1" | sed "s/'/''/g"; }

mk_db() { # $1 = 库路径；$2 = application_id（缺省魔数）
	local db="$1" appid="${2:-1398361684}"
	sqlite3 "$db" "
PRAGMA application_id = $appid;
CREATE TABLE events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ts         TEXT NOT NULL,
  session_id TEXT NOT NULL,
  kind       TEXT NOT NULL,
  change     TEXT,
  payload    TEXT NOT NULL
);
CREATE INDEX idx_ev_session ON events(session_id, id);
CREATE INDEX idx_ev_change  ON events(change, id);
CREATE INDEX idx_ev_kind_ts ON events(kind, ts);
"
}

ins() { # $1=db $2=kind $3=change $4=payload [5=session 6=ts]
	local db="$1" kind="$2" chg="$3" pay="$4" sess="${5:-s1}" ts="${6:-}"
	local tsql
	if [ -n "$ts" ]; then
		tsql="'$(esc "$ts")'"
	else
		tsql="strftime('%Y-%m-%dT%H:%M:%fZ','now')"
	fi
	sqlite3 "$db" "INSERT INTO events(ts, session_id, kind, change, payload)
		VALUES ($tsql, '$(esc "$sess")', '$(esc "$kind")', '$(esc "$chg")', '$(esc "$pay")');"
}

count_rows() { sqlite3 "$1" "SELECT COUNT(*) FROM events;"; }

hash_of() { sha256sum "$1" | awk '{print $1}'; }

echo "== harness-retro.smoke =="

# ---------- fixture A：分母还原（spec Scenario 精确数字） ----------
FA="$TMP/a.db"
mk_db "$FA"
for i in 1 2 3 4 5 6; do
	ins "$FA" gate.check cA "{\"cmd\":\"go test -short ./internal/foo/...\",\"phase\":\"turn_end\",\"ok\":false,\"ms\":10,\"diag\":\"FAIL fixture-backend/internal/foo [build failed]\"}"
done
ins "$FA" gate.check cA '{"cmd":"go test -short ./internal/foo/...","phase":"turn_end","ok":true,"flip":true}'
ins "$FA" gate.check cA '{"cmd":"go test -short ./internal/foo/...","phase":"turn_end","ok":true,"sampled":true,"n":5}'
ins "$FA" gate.check cA '{"cmd":"go test -short ./internal/foo/...","phase":"turn_end","ok":true,"sampled":true,"n":5}'

# ---------- fixture B：综合（分段 / 故障分离 / 软提醒 / 归属 / 注入面） ----------
FB="$TMP/b.db"
mk_db "$FB"
ins "$FB" gate.check probe-A '{"cmd":"golangci-lint","phase":"turn_end","ok":false,"ms":900,"diag":"internal/x.go:3:1: commentFormatting: put a space between `//` and comment text"}'
ins "$FB" gate.check probe-A '{"cmd":"go vet","phase":"turn_end","ok":false,"ms":120,"diag":"internal/admin/service/a.go:323:33: missing '','' in composite literal"}'
ins "$FB" gate.check probe-A '{"cmd":"go vet","phase":"turn_end","ok":true,"flip":true}'
ins "$FB" gate.check probe-A '{"cmd":"go vet","phase":"turn_end","ok":false,"ms":130,"diag":"# fixture-backend/internal/admin/service"}'
ins "$FB" gate.check probe-B '{"cmd":"go test -short ./internal/admin/...","phase":"turn_end","ok":false,"ms":300,"diag":"FAIL fixture-backend/internal/admin/service [setup failed]"}'
for i in 1 2 3; do
	ins "$FB" policy.decision probe-A '{"policy":"quality-gate","action":"fail-open","reasonCode":"interop-down","durationMs":6}'
done
ins "$FB" policy.decision probe-A '{"policy":"spec-gate","action":"block","reasonCode":"archive-check-failed","target":"archive"}'
ins "$FB" policy.decision probe-A '{"policy":"spec-gate","action":"bypass","reasonCode":"explicit-bypass","target":"archive"}'
for i in 1 2 3 4 5; do
	ins "$FB" policy.decision probe-A '{"policy":"test-scope-guard","action":"warn","reasonCode":"full-go-test"}'
done
for i in 1 2 3 4; do
	ins "$FB" policy.decision probe-A '{"policy":"ui-design-gate","action":"warn","reasonCode":"ui-impact-mismatch"}'
done
ins "$FB" constraint.inject probe-A '{"path":"docs/reference/flow/daily-report.md","mode":"section","reason":"keyword","bytes":1000}'
ins "$FB" constraint.inject probe-A '{"path":"docs/reference/flow/daily-report.md","mode":"section","reason":"keyword","bytes":1000}'

# ---------- fixture C：口径异常（缺 n / 非法 n / 不可解析行 / 缺 ok 字段） ----------
FC="$TMP/c.db"
mk_db "$FC"
ins "$FC" gate.check cC '{"cmd":"c1","phase":"turn_end","ok":true,"sampled":true}'
ins "$FC" gate.check cC '{"cmd":"c1","phase":"turn_end","ok":true,"sampled":true,"n":0}'
ins "$FC" gate.check cC '{not json at all'
ins "$FC" gate.check cC '{"cmd":"c1","phase":"turn_end"}'
ins "$FC" gate.check cC '{"cmd":"c1","phase":"turn_end","ok":false,"diag":"boom"}'

# ---------- fixture D：空账本 ----------
FD="$TMP/d.db"
mk_db "$FD"

# ---------- fixture E：非本应用库 ----------
FE="$TMP/e.db"
mk_db "$FE" 0

# ---------- fixture F：重复失败热点（归一化 diag 连续重复 6 次） ----------
FF="$TMP/f.db"
mk_db "$FF"
for i in 1 2 3 4 5 6; do
	ins "$FF" gate.check cF "{\"cmd\":\"golangci-lint\",\"phase\":\"turn_end\",\"ok\":false,\"diag\":\"internal/y.go:$i:1: File is not properly formatted (gofmt)\"}" sF
done

# ---------- fixture G：⑦效能看板（rollup 终值/覆盖率/跨域命中/催修时距/波次） ----------
FG="$TMP/g.db"
mk_db "$FG"
# s-roll：两条中间快照 + 一条 final（终值只取最新：tok=5000，不累加 1000+2000+5000）
ins "$FG" session.rollup chg-eff '{"turns":2,"steps":5,"toolCalls":8,"tokens":{"input":50,"output":20,"cacheRead":900,"cacheWrite":0,"total":1000},"cost":0.1,"durationSec":60,"model":"glm-5.3","final":false}' s-roll
ins "$FG" session.rollup chg-eff '{"turns":4,"steps":10,"toolCalls":16,"tokens":{"input":100,"output":30,"cacheRead":1500,"cacheWrite":0,"total":2000},"cost":0.2,"durationSec":200,"model":"glm-5.3","final":false}' s-roll
ins "$FG" session.rollup chg-eff '{"turns":7,"steps":20,"toolCalls":30,"tokens":{"input":200,"output":80,"cacheRead":4500,"cacheWrite":0,"total":5000},"cost":0.5,"durationSec":600,"model":"glm-5.3","final":true}' s-roll
# s-n1/s-n2：无 rollup（覆盖率 1/3）；催修时距：同 (s-n1,lint) 红→绿相隔 40 分钟
ins "$FG" gate.check chg-eff '{"cmd":"lint","ok":false,"diag":"oops"}' s-n1 "$(date -u -d '-50 min' +%Y-%m-%dT%H:%M:%S.000Z)"
ins "$FG" gate.check chg-eff '{"cmd":"lint","ok":true,"flip":1}' s-n1 "$(date -u -d '-10 min' +%Y-%m-%dT%H:%M:%S.000Z)"
# 跨域注入：chg-x 注入 ai-summary 域（airouter 前缀，与编辑路径不相交，真跨域）→ 命中率 0。
# 注：旧版此处注入 semantic-board，但其 doc-impact-applies 本就含 topicgraph 前缀，与编辑相交；
# substr 差一 bug 修复后会命中 1/6，不再构成跨域 0 场景（harness-retro-sql-fixes 同步修正）。
ins "$FG" constraint.inject chg-x '{"path":"docs/reference/flow/ai-summary.md","mode":"section","reason":"declaration","bytes":800}' s-n1
ins "$FG" edit.map chg-x '{"paths":["backend-go/internal/topicgraph/model.go"],"n":1}' s-n1
# 波次：同 change 同文件在 3 个 session 的快照 → ≥3 session
ins "$FG" edit.map chg-w '{"paths":["backend-go/internal/topicgraph/model.go"],"n":1}' s-roll
ins "$FG" edit.map chg-w '{"paths":["backend-go/internal/topicgraph/model.go"],"n":1}' s-n1
ins "$FG" edit.map chg-w '{"paths":["backend-go/internal/topicgraph/model.go"],"n":1}' s-n2

# ---------- fixture S：子线程 token 占比（子会话 session.rollup parentSessionId 归父） ----------
FS="$TMP/s.db"
mk_db "$FS"
# 主会话 rollup：tokens.total=4000 无 parentSessionId；子会话 rollup：tokens.total=1000 归父（s-main-sub）
ins "$FS" session.rollup chg-sub '{"turns":4,"tokens":{"total":4000},"cost":0.4,"durationSec":400,"final":true}' s-main-sub
ins "$FS" session.rollup '' '{"turns":1,"tokens":{"total":1000},"cost":0.1,"durationSec":100,"parentSessionId":"s-main-sub","final":true}' s-child-sub
# 后台派发行存在但无任何 complete 事件（D4：占比改由子会话 rollup 归父，不再 join subagent.complete）
ins "$FS" subagent.dispatch chg-sub '{"type":"general-purpose","background":true,"status":"running","agentId":"aaa-bbb-ccc","tokens":999}' s-main-sub

# ---------- fixture H：测试欠账巡检（test-debt-patrol：patrol.check 流水 + test_debt 台账） ----------
FH="$TMP/h.db"
mk_db "$FH"
sqlite3 "$FH" "
CREATE TABLE test_debt (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  test_id       TEXT UNIQUE NOT NULL,
  domain        TEXT,
  first_seen    TEXT NOT NULL,
  last_seen     TEXT NOT NULL,
  context       TEXT,
  status        TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','fixed','waived')),
  fixed_by      TEXT,
  waived_reason TEXT,
  waived_at     TEXT,
  note          TEXT
);
INSERT INTO test_debt(test_id, domain, first_seen, last_seen, status) VALUES
  ('internal/foo::TestOld',   'foo', datetime('now','-10 day'), datetime('now','-1 day'),  'open'),
  ('internal/bar::TestNew',   'bar', datetime('now','-2 day'),  datetime('now','-2 day'),  'open'),
  ('internal/baz::TestFix',   'baz', datetime('now','-40 day'), datetime('now','-1 day'),  'fixed'),
  ('internal/qux::TestWaive', 'qux', datetime('now','-40 day'), datetime('now','-30 day'), 'waived');
"
ins "$FH" gate.check chg-p '{"cmd":"go test -short ./internal/foo/...","phase":"turn_end","ok":false,"ms":10,"diag":"FAIL internal/foo"}'
ins "$FH" patrol.check '' '{"shard":"be-foo","ok":false,"ms":1200,"fails":["internal/foo::TestA"]}' s-patrol
ins "$FH" patrol.check '' '{"shard":"fe-core","ok":true,"ms":900,"fails":[]}' s-patrol
ins "$FH" patrol.check '' '{"shard":"fe-core","ok":true,"ms":800,"fails":[]}' s-patrol

# ---------- fixture I：注入命中率口径回归（harness-retro-sql-fixes 1.1/1.2/1.3） ----------
# 域映射取自仓库真实 flow 文档头 doc-impact-applies：reading.md → backend-go/internal/reader/、
# ai-summary.md → backend-go/internal/platform/airouter/（仓内固定前缀，join 可精确复算）。
FI="$TMP/i.db"
mk_db "$FI"
# I1 截断域名 join 场景：旧 substr(-5-3) 会把 domain 截成 readin（与 dom_map 永不相等），修后命中
ins "$FI" constraint.inject chg-fix '{"path":"docs/reference/flow/reading.md","mode":"section","reason":"declaration","bytes":900}' s-i1
ins "$FI" edit.map chg-fix '{"paths":["backend-go/internal/reader/model.go"],"n":1}' s-i1
# I2 jit-path 通道注入：旧枚举（declaration/keyword/edit）不认，修后计入分子/分母
ins "$FI" constraint.inject chg-fix '{"path":"docs/reference/flow/ai-summary.md","mode":"section","reason":"jit-path","bytes":700}' s-i1
ins "$FI" edit.map chg-fix '{"paths":["backend-go/internal/platform/airouter/client.go"],"n":1}' s-i1
# I3 未识别通道：flow 文档注入用枚举外 reason（future-chan）→ 显式计数且不静默；同域编辑不贡献 hit
ins "$FI" constraint.inject chg-unk '{"path":"docs/reference/flow/reading.md","mode":"section","reason":"future-chan","bytes":500}' s-i2
ins "$FI" edit.map chg-unk '{"paths":["backend-go/internal/reader/model.go"],"n":1}' s-i2
# I3 反向：非 flow 文档的合法通道（mode-base）不进未识别计数
ins "$FI" constraint.inject chg-unk '{"path":"docs/reference/standard/backend/testing.md","mode":"section","reason":"mode-base","bytes":600}' s-i2

# ---------- fixture J：家族分类前置回归（harness-retro-sql-fixes 1.4） ----------
FJ="$TMP/j.db"
mk_db "$FJ"
# 环境风暴型：diag 含 command not found（旧分类被 %lint% 兑底模式误吸进 lint 规则族）
ins "$FJ" gate.check cJ '{"cmd":"golangci-lint run ./...","phase":"turn_end","ok":false,"ms":40,"diag":"golangci-lint: command not found"}'
# 真实 lint 失败：须仍归 lint 规则族
ins "$FJ" gate.check cJ '{"cmd":"golangci-lint run ./...","phase":"turn_end","ok":false,"ms":900,"diag":"internal/x.go:3:1: File is not properly formatted (gofmt)"}'

# ---------- fixture K：B' 每任务成本四场景（task-cost-metrics 3.3） ----------
# 归因链：chg-x 主 1.2 + 子 0.3（parentSessionId 归父）= 1.5；模型分桶缺失降级：chg-y 无 models；
# 双锚点：chg-y 仅事件侧 / chg-z 仅目录侧；不可归因：s-orphan 无 change 无父链 0.4；
# 幸存者偏差对照：chg-w 有归因 0.2 但未归档（活跃未归档 1）。
FK="$TMP/k.db"
mk_db "$FK"
ins "$FK" session.start '' '{"reason":"new","cwd":"/x"}' s-any
# chg-x：主会话（change 直归，models glm-5.3）+ 子会话（parentSessionId 归父）
ins "$FK" session.rollup chg-x '{"turns":5,"tokens":{"total":9000},"cost":1.2,"durationSec":600,"model":"glm-5.3","models":{"glm-5.3":{"tokens":{"input":1,"output":2,"cacheRead":3,"cacheWrite":0,"total":9000},"cost":1.2}},"final":true}' s-main-x
ins "$FK" session.rollup '' '{"turns":2,"tokens":{"total":2000},"cost":0.3,"durationSec":120,"model":"glm-5.3","models":{"glm-5.3":{"tokens":{"input":1,"output":2,"cacheRead":3,"cacheWrite":0,"total":2000},"cost":0.3}},"parentSessionId":"s-main-x","final":true}' s-child-x
# chg-y：无 models（存量降级 → 未分模型桶），仅事件锚点
ins "$FK" session.rollup chg-y '{"turns":3,"tokens":{"total":5000},"cost":0.5,"durationSec":300,"model":"glm-5.3","final":true}' s-main-y
ins "$FK" change.archive chg-y '{"name":"chg-y"}' s-main-y
# chg-x：双锚点齐备（事件 + 目录）
ins "$FK" change.archive chg-x '{"name":"chg-x"}' s-main-x
# chg-z：仅目录锚点（无事件）
ins "$FK" session.rollup chg-z '{"turns":4,"tokens":{"total":7000},"cost":0.7,"durationSec":400,"model":"kimi-k2","models":{"kimi-k2":{"tokens":{"input":1,"output":2,"cacheRead":3,"cacheWrite":0,"total":7000},"cost":0.7}},"final":true}' s-main-z
# chg-w：有归因但未归档（活跃未归档）
ins "$FK" session.rollup chg-w '{"turns":1,"tokens":{"total":2000},"cost":0.2,"durationSec":100,"model":"glm-5.3","final":true}' s-main-w
# s-orphan：change 列空且无 parentSessionId → 不可归因
ins "$FK" session.rollup '' '{"turns":1,"tokens":{"total":1000},"cost":0.4,"durationSec":50,"model":"glm-5.3","final":true}' s-orphan
# 归档目录 fixture（HARNESS_RETRO_ARCHIVE_DIR 注入；日期前缀窗口内——动态取 2 天前，防 --days 7 窗口滑出后时间腐烂）
ARCH_D="$(date -u -d '2 days ago' +%F)"
mkdir -p "$TMP/arch/$ARCH_D-chg-x" "$TMP/arch/$ARCH_D-chg-z"
printf '<!-- complexity: simple -->\n\n## Why\ntest\n' >"$TMP/arch/$ARCH_D-chg-x/proposal.md"
printf '# no complexity marker\n' >"$TMP/arch/$ARCH_D-chg-z/proposal.md"

# ---------- fixture L：混合情报型+纠正型 warn 分开统计（split-retro-warn-classes） ----------
FL="$TMP/l.db"
mk_db "$FL"
for i in 1 2 3 4 5 6; do
	ins "$FL" policy.decision probe-L '{"policy":"quality-gate","action":"warn","reasonCode":"concurrent-mixed"}'
done
# attribution-degraded（add-foreign-gate-steer-attribution）：5 条 = 恰在失效阈值上，
# 验证情报型登记后不吸入④段失效名单（新词汇不漂移进纠正型）
for i in 1 2 3 4 5; do
	ins "$FL" policy.decision probe-L '{"policy":"quality-gate","action":"warn","reasonCode":"attribution-degraded"}'
done
for i in 1 2 3 4 5 6; do
	ins "$FL" policy.decision probe-L '{"policy":"test-scope-guard","action":"warn","reasonCode":"full-go-test"}'
done
for i in 1 2 3 4 5 6 7; do
	ins "$FL" policy.decision "probe-L-context-$i" '{"policy":"subagent-context-guard","action":"warn","reasonCode":"context-high"}'
done

# ---------- fixture P：派发约束摘要三态（add-dispatch-constraint-digest 5.2） ----------
# P1 全 present / P2 全 absent / P3 混合历史（含改造前无键记录 + 非法 payload）/ P4 窗口内无派发
FP1="$TMP/p1.db"
mk_db "$FP1"
for i in 1 2 3; do
	ins "$FP1" subagent.dispatch cP '{"desc":"d","promptChars":120,"constraintDigest":"present","constraintDomains":["daily-report"]}' sP
done

FP2="$TMP/p2.db"
mk_db "$FP2"
for i in 1 2; do
	ins "$FP2" subagent.dispatch cP '{"desc":"d","promptChars":120,"constraintDigest":"absent","constraintDomains":[]}' sP
done

FP3="$TMP/p3.db"
mk_db "$FP3"
ins "$FP3" subagent.dispatch cP '{"desc":"d","promptChars":120,"constraintDigest":"present","constraintDomains":["daily-report"]}' sP
ins "$FP3" subagent.dispatch cP '{"desc":"d","promptChars":120,"constraintDigest":"present","constraintDomains":["ai-summary"]}' sP
ins "$FP3" subagent.dispatch cP '{"desc":"d","promptChars":120,"constraintDigest":"absent","constraintDomains":[]}' sP
# 改造前历史：无 constraintDigest 键 → 未知（不计 absent，不入分母）
ins "$FP3" subagent.dispatch cP '{"desc":"d","promptChars":120}' sP
# payload 非法 → 未知（同上，抽取失败不得回退成 absent）
ins "$FP3" subagent.dispatch cP '{not json' sP

FP4="$TMP/p4.db"
mk_db "$FP4"
ins "$FP4" gate.check cP '{"cmd":"go test","ok":true}'

# ---------- K. B' 每任务成本四场景（task-cost-metrics） ----------
HARNESS_RETRO_ARCHIVE_DIR="$TMP/arch" run_retro --db "$FK" --days 7
check 0 "K1 B' 小节渲染 + 分布（[0.5,0.7,1.5] → P50 ¥0.70 / P75 ¥1.50 / 均值 ¥0.90）+ 子会话归因合计" \
	"B' 每任务成本" "P50 ¥0.70 / P75 ¥1.50 / 均值 ¥0.90（3 个归档任务）" "chg-x" "¥1.50"
check 0 "K2 模型分桶缺失降级（chg-y 无 models → 未分模型桶单列）" "未分模型" "glm-5.3" "kimi-k2"
check 0 "K3 双锚点单侧缺失对账（chg-y 仅事件 / chg-z 仅目录，均进统计 + 不对称提示）" \
	"锚点不对称提示    : 仅事件侧 1 个（目录被移/重命名）、仅目录侧 1 个（事件缺记或保留期已过，已目录兑底）"
check 0 "K4 不可归因成本披露 + 活跃未归档对照（¥0.40 不入均值；chg-w 未归档）" \
	"不可归因成本      : ¥0.40" "活跃未归档 change : 1 个"
HARNESS_RETRO_ARCHIVE_DIR="$TMP/arch" "$RETRO" --db "$FK" --days 7 --json >"$TMP/fk.json" 2>/dev/null
if python3 - "$TMP/fk.json" <<'FKPY'
import json, sys
d = json.load(open(sys.argv[1]))
m = d['metrics']
tc = d['effectiveness']['task_cost']
assert m['m7.task_cost_count'] == 3, m['m7.task_cost_count']
assert abs(m['m7.task_cost_p50'] - 0.7) < 1e-6, m['m7.task_cost_p50']
assert abs(m['m7.task_cost_p75'] - 1.5) < 1e-6, m['m7.task_cost_p75']
assert abs(m['m7.task_cost_avg'] - 0.9) < 1e-6, m['m7.task_cost_avg']
# 每任务成本含子会话可复算：chg-x = 主 1.2 + 子 0.3 = 1.5（top_tasks 内直查）
top = {t['change']: t['cost'] for t in tc['top_tasks']}
assert abs(top.get('chg-x', 0) - 1.5) < 1e-6, top
# 模型分桶：glm-5.3 = 1.2+0.3 = 1.5；kimi-k2 = 0.7；(未分模型) = 0.5
bm = m['m7.task_cost_by_model']
assert abs(bm.get('glm-5.3', 0) - 1.5) < 1e-6, bm
assert abs(bm.get('kimi-k2', 0) - 0.7) < 1e-6, bm
assert abs(bm.get('(未分模型)', 0) - 0.5) < 1e-6, bm
assert abs(tc['unmodel_cost'] - 0.5) < 1e-6, tc['unmodel_cost']
# complexity 分桶：chg-x=simple（1.5）；chg-y/chg-z 无声明（0.5+0.7=1.2）
bcx = {it['complexity']: it for it in tc['by_complexity']}
assert bcx['simple']['n'] == 1 and abs(bcx['simple']['cost'] - 1.5) < 1e-6, bcx
assert bcx['(未声明)']['n'] == 2 and abs(bcx['(未声明)']['cost'] - 1.2) < 1e-6, bcx
# 不可归因：0.4 / 3.3 = 12%；活跃未归档 1；锚点不对称 1/1
assert abs(tc['unattributed_cost'] - 0.4) < 1e-6, tc['unattributed_cost']
assert abs(tc['total_cost'] - 3.3) < 1e-6, tc['total_cost']
assert m['m7.task_unattributed_cost_pct'] == 12, m['m7.task_unattributed_cost_pct']
assert m['m7.task_active_unarchived'] == 1, m['m7.task_active_unarchived']
assert tc['anchor_event_only'] == 1 and tc['anchor_dir_only'] == 1, tc
FKPY
then
	echo "  ✓ K5 JSON B' 指标=fixture 复算值（1.5/0.7/0.5 分桶、12% 不可归因、锚点 1/1）"
	pass=$((pass + 1))
else
	echo "  ✗ K5 JSON B' 指标断言失败"
	failn=$((failn + 1))
fi
# K6 无归档目录（环境变量指向不存在路径）→ 目录锚点空，仅事件侧 chg-x/chg-y 统计、无崩溃
HARNESS_RETRO_ARCHIVE_DIR="$TMP/nope-arch" run_retro --db "$FK" --days 7
check 0 "K6 目录锚点缺失兑底（仅事件侧 chg-x/chg-y 仍统计，退出码 0）" "B' 每任务成本" "仅事件侧 2 个"

# ================= A. 主链路 =================

run_retro --db "$FB" --days 7
check 0 "A1 六段齐备且各带指标" "① 门禁失败聚类" "② 回归翻转" "③ harness 自身故障" "④ 软提醒失效（纠正型" "⑤ 重复失败热点" "⑥ 注入面健康" "失败条数            : 4" "注入条数 / 字节" "docs/reference/flow/daily-report.md"

# ---------- G. ⑦效能看板 ----------
run_retro --db "$FG" --days 7
check 0 "G1 七段齐备：⑦段与覆盖率降级标注" "⑦ 效能看板" "rollup 覆盖率        : 1 / 3 session（33%）⚠ 数据积累中"
check 0 "G2 rollup 终值取最新快照不累加（tok=5000 非 8000）" "tokens 中位 5000 / P75 5000"
check 0 "G3 跨域注入命中率=0（注入 ai-summary、编辑落 topicgraph 域，两域不相交）" "注入命中率        : 编辑域命中注入域 0 / 6（0%；"
check 0 "G4 催修时距 40 分钟计入中位（分派口径：quality-gate=转绿）" "门禁催修时距      : 中位 40.0 min（n=1；分派：quality-gate=转绿 / ui-design-gate=pass 放行 / quota-gate=成功派发 / spec-gate=归档）"
check 0 "G5 返工波次清单（3 session 文件）" "跨 session 编辑波次: 1 个文件 ≥3 session" "backend-go/internal/topicgraph/model.go" "×3 session"
check 0 "G6 pin 复用零值形态" "pin 复用          : write 0 条 / read 0 条（比值 —）"
"$RETRO" --db "$FG" --days 7 --json >"$TMP/fg.json" 2>/dev/null
if python3 - "$TMP/fg.json" <<'FGPY'
import json, sys
d = json.load(open(sys.argv[1]))
m = d['metrics']
assert m['m7.rollup_coverage_pct'] == 33, m['m7.rollup_coverage_pct']
assert m['m7.sess_tok_p50'] == 5000, m['m7.sess_tok_p50']
assert m['m7.domain_hit_pct'] == 0, m['m7.domain_hit_pct']
assert m['m7.repair_med_sec'] is not None and 2390 <= m['m7.repair_med_sec'] <= 2410, m['m7.repair_med_sec']
assert m['m7.wave_files'] == 1, m['m7.wave_files']
assert d['effectiveness']['coverage']['rollup_sessions'] == 1
assert not any('score' in k or 'total_score' in k for k in m), '发现综合分键'
FGPY
then
	echo "  ✓ G7 JSON m7.* 键数值可独立复算且无综合分键"
	pass=$((pass + 1))
else
	echo "  ✗ G7 JSON m7.* 键断言失败"
	failn=$((failn + 1))
fi
check_absent "G8 无综合分措辞" "综合分" "综合评分"

# ---------- S. 子线程 token 占比（子会话 session.rollup parentSessionId 归父） ----------
run_retro --db "$FS" --days 7
check 0 "S1 子线程 token 占比 20%（分子=子会话 rollup 1000，分母=全部 rollup 5000）" \
	"子线程 token 占比 : 20%（子线程 1000 / 合计 5000；非空样本 1 条"
"$RETRO" --db "$FS" --days 7 --json >"$TMP/fs.json" 2>/dev/null
if python3 - "$TMP/fs.json" <<'FSPY'
import json, sys
d = json.load(open(sys.argv[1]))
sub = d['effectiveness']['subagent']
assert sub['tokens'] == 1000, sub
assert sub['samples'] == 1, sub
assert sub['rollup_tokens'] == 5000, sub
m = d['metrics']
assert m['m7.sub_samples'] == 1, m.get('m7.sub_samples')
assert m['m7.sub_tokens'] == 1000, m.get('m7.sub_tokens')
FSPY
then
	echo "  ✓ S2 JSON effectiveness.subagent 与 m7.sub_samples/m7.sub_tokens 可复算"
	pass=$((pass + 1))
else
	echo "  ✗ S2 JSON effectiveness.subagent 断言失败"
	failn=$((failn + 1))
fi

# ---------- H. 测试欠账巡检（test-debt-patrol：patrol.check 流水 + test_debt 台账） ----------
run_retro --db "$FH" --days 7
check 0 "H1 巡检段出现且数字正确（3 次巡检 ok 2；台账 open 2/fixed 1/waived 1；窗内新增 1 修复 1）" \
	"D 测试欠账巡检" "3 次（ok 2 / 失败 1，67% ok）" "（最近分片 fe-core）" \
	"open 2 / fixed 1 / waived 1；窗口内新增 1、修复 1"
"$RETRO" --db "$FH" --days 7 --json >"$TMP/fh.json" 2>/dev/null
if python3 - "$TMP/fh.json" <<'FHPY'
import json, sys
d = json.load(open(sys.argv[1]))
p = d['effectiveness']['patrol']
assert p['checks'] == 3 and p['ok'] == 2 and p['failed'] == 1, p
assert p['last_shard'] == 'fe-core', p
assert p['debt']['open'] == 2 and p['debt']['fixed'] == 1 and p['debt']['waived'] == 1, p['debt']
assert p['debt']['new_in_window'] == 1 and p['debt']['fixed_in_window'] == 1, p['debt']
FHPY
then
	echo "  ✓ H2 JSON effectiveness.patrol 键数值可独立复算"
	pass=$((pass + 1))
else
	echo "  ✗ H2 JSON effectiveness.patrol 断言失败"
	failn=$((failn + 1))
fi
run_retro --db "$FB" --days 7
check 0 "H3 无 test_debt 表 + 无 patrol.check 时降级（仍 exit 0）" "D 测试欠账巡检" \
	"无巡检数据（窗口内无 patrol.check 事件）" "test_debt 表不存在"
sqlite3 "$FH" "DELETE FROM events WHERE kind='patrol.check';"
run_retro --db "$FH" --days 7
check 0 "H4 有台账但零巡检事件（降级不报错）" "无巡检数据（窗口内无 patrol.check 事件）" "open 2 / fixed 1 / waived 1"

# ---------- I. 注入命中率口径回归（harness-retro-sql-fixes） ----------
run_retro --db "$FI" --days 7
check 0 "I1 截断域名修复后 join 命中（旧 substr 差一产出 readin 等永不命中：0/5）" "注入命中率        : 编辑域命中注入域 2 / 5（40%；"
check 0 "I2 jit-path 通道计入（旧枚举不认该通道）" "域映射=flow 头 doc-impact-applies"
check 0 "I3a 未识别通道显式计数（future-chan 1 条，漂移可见非静默归零）" "未识别通道        : 1 条" "⚠ 注入通道枚举已漂移"
check_absent "I3b 非 flow-doc 合法通道（mode-base）不进未识别计数" "未识别通道        : 2 条"
"$RETRO" --db "$FI" --days 7 --json >"$TMP/fi.json" 2>/dev/null
if python3 - "$TMP/fi.json" <<'FIPY'
import json, sys
d = json.load(open(sys.argv[1]))
m = d['metrics']
assert m['m7.domain_hit_pct'] == 40, m['m7.domain_hit_pct']  # hit=2(chg-fix reading+ai-summary)/edited=5(reader 前缀由 reading+content-enrichment 两域共亨：chg-fix 3 域+chg-unk 2 域；旧 substr 下为 0/5)
dh = d['effectiveness']['domain_hit']
assert dh['hit'] == 2 and dh['edited'] == 5, dh
assert dh['unrecognized_reason_rows'] == 1, dh  # 仅 future-chan；mode-base(非 flow-doc) 不计
FIPY
then
	echo "  ✓ I4 JSON 命中率/未识别计数=fixture 复算值（2/5=40%，未知通道 1）"
	pass=$((pass + 1))
else
	echo "  ✗ I4 JSON 口径断言失败"
	failn=$((failn + 1))
fi
run_retro --db "$FG" --days 7
check 0 "I5 零未识别通道时无漂移警告（fixture G 无未知通道）" "未识别通道        : 0 条"
check_absent "I5b 零未识别时不报漂移" "⚠ 注入通道枚举已漂移"

# ---------- J. 家族分类前置回归（harness-retro-sql-fixes） ----------
run_retro --db "$FJ" --days 7
check 0 "J1 command not found 归并发/环境冲突族（先于 %lint% 关键词）" "并发/环境冲突（疑非代码问题） 1"
check_absent "J2 真实 lint 失败不被环境风暴吞掉（仍归 lint 规则族）" "其它/未归类"
"$RETRO" --db "$FJ" --days 7 --json >"$TMP/fj.json" 2>/dev/null
if python3 - "$TMP/fj.json" <<'FJPY'
import json, sys
d = json.load(open(sys.argv[1]))
fams = {f['family']: f['n'] for f in d['gate']['families']}
assert fams.get('并发/环境冲突（疑非代码问题）') == 1, fams  # command not found → 环境族
assert fams.get('lint 规则') == 1, fams                      # 真实 lint 失败 → lint 族
assert fams.get('其它/未归类', 0) == 0, fams
FJPY
then
	echo "  ✓ J3 两类并存各归各族（环境族 1 + lint 族 1，零误归）"
	pass=$((pass + 1))
else
	echo "  ✗ J3 家族分类断言失败"
	failn=$((failn + 1))
fi

run_retro --db "$FA" --days 7
check 0 "A2 分母按锚点与采样权重还原（6 失败 + 1 锚点 + 2×n=5 → 17）" "失败条数            : 6" "还原执行次数（分母）: 17" "失败率              : 35%" "口径                : 失败条计 1"

run_retro --db "$FB" --days 7
check 0 "A5 失败特征归并 + 按 domain 包聚类" "按失败特征归并" "lint 规则" "编译/类型/vet 语法" "测试环境未就绪（setup failed）" "按 domain 包（Top）" "admin"

# ---------- A3 基线生成与差值 ----------
BASE="$TMP/base.json"
run_retro --db "$FA" --days 7 --save-baseline "$BASE"
check 0 "A3a 落基线快照" "基线已写入 $BASE"
if [ -f "$BASE" ] && python3 -c 'import json,sys; json.load(open(sys.argv[1]))' "$BASE" 2>/dev/null; then
	echo "  ✓ A3b 基线文件可解析为 JSON"
	pass=$((pass + 1))
else
	echo "  ✗ A3b 基线文件不存在或不可解析"
	failn=$((failn + 1))
fi
base_sha="$(hash_of "$BASE")"
run_retro --db "$FA" --days 7 --baseline "$BASE"
check 0 "A3c 与基线比对（无变化差值为 0）" "较基线变化（基线" "gate.failures            +0"
if [ "$(hash_of "$BASE")" = "$base_sha" ]; then
	echo "  ✓ A3d 比对不改写基线文件"
	pass=$((pass + 1))
else
	echo "  ✗ A3d 比对改写了基线文件"
	failn=$((failn + 1))
fi

# ---------- A4 change 归属限定 ----------
run_retro --db "$FB" --days 7 --change probe-A
check 0 "A4a --change 限定（probe-A 失败 3 条）" "归属      : change = probe-A" "失败条数            : 3"
check_absent "A4b --change 限定不纳入他 change 的失败族" "测试环境未就绪（setup failed）"

# ================= B. 故障分离与软提醒 =================

run_retro --db "$FB" --days 7
check 0 "B1 fail-open 单列且不计入 agent 失败" "③ harness 自身故障" "故障条数            : 3" "quality-gate / interop-down : 3"
check_absent "B2 block 与 bypass 不入故障段" "archive-check-failed" "explicit-bypass"
check 0 "B3 超阈值 warn 入段（=5 命中）" "test-scope-guard / full-go-test : 5 次"
check_absent "B4 低于阈值 warn 不产生噪声" "ui-impact-mismatch"

# ---------- L. 情报型/纠正型分开统计（split-retro-warn-classes） ----------

run_retro --db "$FL" --days 7
check 0 "L1 失效名单只含纠正型，情报型单列计数含 context-high" \
	"④ 软提醒失效（纠正型；同 policy+reasonCode 的 warn 计数 ≥ 5）" \
	"test-scope-guard / full-go-test : 6 次" \
	"情报型 warn（归属/状态告知，不计失效）: 18 条（subagent-context-guard/context-high 7 / quality-gate/concurrent-mixed 6 / quality-gate/attribution-degraded 5）"
check_absent "L2 情报型不进失效名单（失效行格式不含 concurrent-mixed）" "quality-gate / concurrent-mixed"
check_absent "L2b attribution-degraded 情报型登记不吸入失效名单（恰在阈值 5 上仍单列）" "quality-gate / attribution-degraded : 5 次"
check_absent "L2c context-high 不进失效名单" "subagent-context-guard / context-high"
"$RETRO" --db "$FL" --days 7 --json >"$TMP/fl.json" 2>/dev/null
if python3 - "$TMP/fl.json" <<'FLPY'
import json, sys
d = json.load(open(sys.argv[1]))
m = d['metrics']
s = d['soft']
assert m['soft.warn_total'] == 24, m['soft.warn_total']
assert m['soft.warn_total_corrective'] == 6, m['soft.warn_total_corrective']
assert m['soft.warn_total_informative'] == 18, m['soft.warn_total_informative']
assert m['soft.informative_groups'] == 3, m['soft.informative_groups']
assert m['soft.stale_groups'] == 1, m['soft.stale_groups']
assert [it['reason'] for it in s['items']] == ['full-go-test'], s['items']
assert [(it['policy'], it['reason'], it['n']) for it in s['informative']] == [
    ('subagent-context-guard', 'context-high', 7),
    ('quality-gate', 'concurrent-mixed', 6),
    ('quality-gate', 'attribution-degraded', 5),
], s['informative']
FLPY
then
	echo "  ✓ L3 JSON soft 键=fixture 复算值（24=6+18、stale 1、informative 3 组）"
	pass=$((pass + 1))
else
	echo "  ✗ L3 JSON soft 键断言失败"
	failn=$((failn + 1))
fi

# ================= C. 库异常、窗口与只读 =================

sha_before="$(hash_of "$FB")"
rows_before="$(count_rows "$FB")"
git_before="$(cd "$REPO_ROOT" && git status --porcelain .pi/ 2>/dev/null | sort)"

run_retro --db "$FB" --days 7
check 0 "C7 有失败但退出码为 0" "失败条数            : 4"

run_retro --db "$FB" --days 45
check 0 "C2 超期窗口给出提示（45 > 30）" "TTL 清扫"
run_retro --db "$FB" --days 7
check_absent "C3a 常规窗口无提示" "TTL 清扫"
run_retro --db "$FB" --days 30
check_absent "C3b 窗口等于保留期（30）不提示" "TTL 清扫"
run_retro --db "$FB" --days 31
check 0 "C3c 窗口 31 天（> 保留期）提示" "TTL 清扫"

run_retro --db "$TMP/nonexistent.db" --days 7
check 1 "C4 库不存在时 fail-loud" "账本不存在"
check_absent "C4b 缺库不输出伪造报告" "① 门禁失败聚类"

run_retro --db "$FE" --days 7
check 1 "C5 拒绝非本应用库" "拒绝读取"

run_retro --db "$FD" --days 7
check 0 "C6 空库不产出伪指标" "窗口内无数据"
check_absent "C6b 空库不出现失败率" "失败率"

run_retro --db "$FB" --days 7 --save-baseline "$TMP/b2.json"
if [ "$(hash_of "$FB")" = "$sha_before" ] && [ "$(count_rows "$FB")" = "$rows_before" ]; then
	echo "  ✓ C1/C8 只读打开零写入（库哈希与行数不变）"
	pass=$((pass + 1))
else
	echo "  ✗ C1/C8 账本被改写（sha 或行数变化）"
	failn=$((failn + 1))
fi
git_after="$(cd "$REPO_ROOT" && git status --porcelain .pi/ 2>/dev/null | sort)"
if [ "$git_before" = "$git_after" ]; then
	echo "  ✓ C9 未触碰注入配置与扩展（.pi/ 工作树无变化）"
	pass=$((pass + 1))
else
	echo "  ✗ C9 .pi/ 工作树发生变化"
	echo "    before: $git_before"
	echo "    after : $git_after"
	failn=$((failn + 1))
fi

# ---------- C10 基线损坏降级 ----------
printf 'not json at all' >"$TMP/broken.json"
run_retro --db "$FA" --days 7 --baseline "$TMP/broken.json"
check 0 "C10 基线损坏降级（仍出报告 + 提示）" "基线不可用、已跳过比对" "① 门禁失败聚类"

# ================= D. 口径分支、热点、参数与注入安全 =================

run_retro --db "$FC" --days 7
check 0 "D1/D2/D3 缺 n 回退 5、非法 n 计 1、不可解析行跳过" \
	"失败条数            : 1" "还原执行次数（分母）: 7" \
	"已保守按 1 计入执行次数" "不可解析或缺判定字段"

run_retro --db "$FF" --days 7
check 0 "D4 重复失败热点入段（归一化后连续 6 次）" "⑤ 重复失败热点" "×6"

run_retro --db "$FB" --days 7 --json
if printf '%s' "$out" | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["metrics"]["gate.failures"]==4, d["metrics"]; assert "gate" in d and "inject" in d' 2>/dev/null; then
	echo "  ✓ D5 --json 可解析且指标齐全"
	pass=$((pass + 1))
else
	echo "  ✗ D5 --json 输出不可解析或缺指标"
	echo "    输出: $(printf '%s' "$out" | head -5)"
	failn=$((failn + 1))
fi

run_retro --db "$FB" --days abc
check 1 "D6a --days 非数字拒绝" "--days 参数非法"
run_retro --db "$FB" --days 0
check 1 "D6b --days 0 拒绝" "--days 参数非法"
run_retro --db "$FB" --warn-threshold 0
check 1 "D6c --warn-threshold 0 拒绝（不退化为全部命中）" "--warn-threshold 参数非法"
run_retro --db "$FB" --nope
check 1 "D6d 未知参数拒绝并打印用法" "未知参数"

rows_before="$(count_rows "$FB")"
run_retro --db "$FB" --change "probe-A' OR '1'='1" --days 7
check 0 "D7a --change 含 SQL 元字符仍正常出报告（按字面处理，不匹配任何行）" "窗口内无数据"
if [ "$(count_rows "$FB")" = "$rows_before" ]; then
	echo "  ✓ D7b SQL 注入无效（行数不变）"
	pass=$((pass + 1))
else
	echo "  ✗ D7b 注入生效（行数变化）"
	failn=$((failn + 1))
fi

# ================= M. lifecycle 体检卡 + 催修时距分派 + abandon 终态（add-change-lifecycle-retro） =================

# 时间戳助手（相对 now，保证 id 序与 ts 序一致）
MT() { date -u -d "$1" +%Y-%m-%dT%H:%M:%S.000Z; }

FM="$TMP/m.db"
mk_db "$FM"
# life-ui（已归档、事件完整）：双锚点（事件+目录）、成本主 1.0+子 0.5、ui 卡点×2→pass、
# spec-gate 归档重试 30min、lint 红→绿 40min（quality-gate 口径）
	ins "$FM" stage.set life-ui '{"stage":"implement","stageFamily":"implementation","boundChange":"life-ui","source":"command"}' s-m1 "$(MT '-200 min')"
	ins "$FM" stage.set life-ui '{"stage":"implement","stageFamily":"implementation","boundChange":"life-ui","source":"recover"}' s-m2 "$(MT '-30 min')"
	# 历史 mode.set 行 → 计「未知」并从分母剔除（写侧已停写，30 天保留期自然消退）
	ins "$FM" mode.set life-ui '{"mode":"implementation","boundChange":"life-ui","source":"recover"}' s-m2 "$(MT '-25 min')"
ins "$FM" constraint.inject life-ui '{"path":"docs/reference/flow/daily-report.md","mode":"section","reason":"declaration","bytes":800}' s-m1 "$(MT '-190 min')"
ins "$FM" constraint.inject life-ui '{"path":"docs/reference/flow/reading.md","mode":"section","reason":"keyword","bytes":900}' s-m2 "$(MT '-29 min')"
ins "$FM" pin.write life-ui '{"title":"t","file":"x.md"}' s-m1 "$(MT '-180 min')"
for i in 1 2 3; do ins "$FM" pin.read life-ui '{"file":"x.md"}' s-m1 "$(MT '-170 min')"; done
ins "$FM" edit.map life-ui '{"paths":["backend-go/a.go","front/app/b.vue"],"n":2}' s-m1 "$(MT '-100 min')"
ins "$FM" edit.map life-ui '{"paths":["backend-go/a.go","backend-go/c.go"],"n":2}' s-m2 "$(MT '-20 min')"
ins "$FM" gate.check life-ui '{"cmd":"lint","ok":false,"diag":"oops"}' s-m1 "$(MT '-80 min')"
ins "$FM" gate.check life-ui '{"cmd":"lint","ok":true,"flip":1}' s-m1 "$(MT '-40 min')"
ins "$FM" policy.decision life-ui '{"policy":"ui-design-gate","action":"block","reasonCode":"ui-prototype-missing"}' s-m1 "$(MT '-92 min')"
ins "$FM" policy.decision life-ui '{"policy":"ui-design-gate","action":"block","reasonCode":"ui-prototype-missing"}' s-m1 "$(MT '-91 min')"
ins "$FM" policy.decision life-ui '{"policy":"ui-design-gate","action":"pass","reasonCode":"ui-design-satisfied"}' s-m1 "$(MT '-90 min')"
ins "$FM" policy.decision life-ui '{"policy":"spec-gate","action":"block","reasonCode":"archive-check-failed","target":"doc-impact"}' s-m1 "$(MT '-35 min')"
ins "$FM" policy.decision life-ui '{"policy":"quality-gate","action":"fail-open","reasonCode":"interop-down"}' s-m1 "$(MT '-60 min')"
ins "$FM" subagent.dispatch life-ui '{"type":"explore","model":"glm-5.3","ms":100,"status":"completed","isError":false}' s-m1 "$(MT '-10 min')"
# review 覆盖段 fixture（add-review-trace-gate；split-review-tiers 补新档名）：带归属 dispatch
# 七条——explore(other) / change-review-glm + change-review（历史档名）/ code-review + ui-review
# （新档名，type 含 review 即归 review 类）/ desc 含「修复」(repair 类优先，desc 含 review 不误计) /
# impl-light + desc「截图」(type 不含 review、desc 不含 review/审查，不得误计 review)
ins "$FM" subagent.dispatch life-ui '{"type":"change-review-glm","model":"zai-coding-cn/glm-5.3","desc":"change-review-glm 审查","ms":5000,"status":"completed","isError":false}' s-m1 "$(MT '-9 min')"
ins "$FM" subagent.dispatch life-ui '{"type":"change-review","model":"minimax-cn/MiniMax-M3.1-Flash","desc":"change-review 审查","ms":4000,"status":"completed","isError":false}' s-m1 "$(MT '-9 min')"
ins "$FM" subagent.dispatch life-ui '{"type":"code-review","model":"zai-coding-cn/glm-5.4","desc":"代码审查","ms":5000,"status":"completed","isError":false}' s-m1 "$(MT '-9 min')"
ins "$FM" subagent.dispatch life-ui '{"type":"ui-review","model":"zai-coding-cn/glm-5.4","desc":"UI 验收","ms":4000,"status":"completed","isError":false}' s-m1 "$(MT '-9 min')"
ins "$FM" subagent.dispatch life-ui '{"type":"impl-light","desc":"截图取证","ms":2000,"status":"completed","isError":false}' s-m1 "$(MT '-9 min')"
ins "$FM" subagent.dispatch life-ui '{"type":"general-purpose","desc":"修复 review R-1 并归档","ms":3000,"status":"completed","isError":false}' s-m1 "$(MT '-8 min')"
ins "$FM" session.rollup life-ui '{"turns":8,"toolCalls":30,"cost":1.0,"durationSec":600,"models":{"glm-5.3":{"tokens":{"total":8000},"cost":1.0}},"final":true}' s-m1 "$(MT '-6 min')"
ins "$FM" session.rollup '' '{"turns":3,"toolCalls":10,"cost":0.5,"durationSec":200,"models":{"glm-5.3":{"tokens":{"total":3000},"cost":0.5}},"parentSessionId":"s-m1","final":true}' s-c1 "$(MT '-5 min')"
ins "$FM" change.archive life-ui '{"name":"life-ui"}' s-m1 "$(MT '-5 min')"
# c-q（未归档）：quota block 后无成功派发（89 分钟假慢反例：同 session lint 红→绿 89min
# 不得归到 quota 头上——quota 样本剔除，89min 样本属 quality-gate 口径）
ins "$FM" policy.decision c-q '{"policy":"quota-gate","action":"block","reasonCode":"quota-low","target":"zai-coding-cn/glm-5.3"}' s-q "$(MT '-95 min')"
ins "$FM" gate.check c-q '{"cmd":"lint","ok":false,"diag":"oops-q"}' s-q "$(MT '-94 min')"
ins "$FM" gate.check c-q '{"cmd":"lint","ok":true,"flip":1}' s-q "$(MT '-5 min')"
# life-old（未归档、引入前历史）：仅 block 无 pass → 放行态推断口径
ins "$FM" policy.decision life-old '{"policy":"ui-design-gate","action":"block","reasonCode":"ui-design-missing"}' s-o "$(MT '-1200 min')"
# life-zombie（已放弃）：有成本归因 + abandon、无归档 → B' 已放弃桶
ins "$FM" session.rollup life-zombie '{"turns":2,"toolCalls":5,"cost":0.3,"durationSec":100,"final":true}' s-z "$(MT '-300 min')"
ins "$FM" change.abandon life-zombie '{"name":"life-zombie"}' s-z "$(MT '-280 min')"
# life-conflict：archive 与 abandon 并存 → 以归档为准 + 冲突提示
ins "$FM" session.rollup life-conflict '{"turns":2,"toolCalls":5,"cost":0.7,"durationSec":100,"final":true}' s-x "$(MT '-400 min')"
ins "$FM" change.abandon life-conflict '{"name":"life-conflict"}' s-x "$(MT '-390 min')"
ins "$FM" change.archive life-conflict '{"name":"life-conflict"}' s-x "$(MT '-50 min')"
# ④段 fixture：5× 纠正型 warn（pass 词汇不得吸入任何分桶）
for i in 1 2 3 4 5; do
	ins "$FM" policy.decision life-ui '{"policy":"test-scope-guard","action":"warn","reasonCode":"full-go-test"}' s-m2 "$(MT '-15 min')"
done

# 元数据 fixture：changes/（未归档）与 archive/（已归档）两棵树
MCH="$TMP/mchanges"
mkdir -p "$MCH/c-q" "$MCH/life-old"
printf '<!-- ui-impact: minor -->\n<!-- review: waived -->\n\n## Why\nx\n' >"$MCH/c-q/proposal.md"
printf '<!-- ui-impact: major -->\n<!-- complexity: simple -->\n\n## Why\nx\n' >"$MCH/life-old/proposal.md"
MARCH="$TMP/march"
ARCH_DM="$(date -u -d '2 days ago' +%F)"
mkdir -p "$MARCH/$ARCH_DM-life-ui" "$MARCH/$ARCH_DM-life-conflict"
printf '<!-- complexity: moderate -->\n<!-- ui-impact: major -->\n<!-- constraint-domains: daily-report, reading -->\n\n## Why\nx\n' >"$MARCH/$ARCH_DM-life-ui/proposal.md"
printf '# no markers\n' >"$MARCH/$ARCH_DM-life-conflict/proposal.md"
# 人类反馈段 fixture（design D7/D8）：life-ui（archive 树，归档路径解析 + 真数据：
# 产品 2 / 流程 1，frontend×2 / process×1，未处置 1）；c-q（changes 树，格式异常 2 条：
# 词表外归因 + 缺状态行，可解析 1 条 backend）；life-old 无文件（降级标注）
cat >"$MARCH/$ARCH_DM-life-ui/human-feedback.md" <<'MFBAEOF'
# Human Feedback — life-ui

## 反馈清单

### FB-1 2026-09-20【产品|frontend】原型布局返工

- **状态**：已消化（原型当日修）

### FB-2 2026-09-21【产品|frontend】暗色对比度不足

- **状态**：待处理

### FB-3 2026-09-22【流程|process】审批流程太绕

- **状态**：已转挂 → add-change-lifecycle-retro
MFBAEOF
cat >"$MCH/c-q/human-feedback.md" <<'MFBCEOF'
# Human Feedback — c-q

## 反馈清单

### FB-1 2026-09-20【产品|backend】超时默认值太短

- **状态**：已消化（当日修复）

### FB-2 2026-09-21【产品|ui】词表外归因条目

- **状态**：已消化

### FB-3 2026-09-22【产品|frontend】缺状态行条目

（正文没有任何状态行）
MFBCEOF
# review 建账 fixture（add-review-trace-gate）：life-ui（archive 树，2 条合法 + 1 条
# 词表外不计入）；c-q 走 waived；life-old / life-conflict 皆无（未归档/已归档两态）
cat >"$MARCH/$ARCH_DM-life-ui/review.md" <<'MRVEOF'
# Review — life-ui

## 意见清单

### R-1 2026-10-12【High】成本卡归因子会话错记

- **状态**：已修复

### R-2 2026-10-12【Medium】放行态文案与门禁枚举不一致

- **状态**：已采纳

### R-3 2026-10-12【Critical】词表外等级不计入

- **状态**：已修复
MRVEOF

Menv() { HARNESS_RETRO_CHANGES_DIR="$MCH" HARNESS_RETRO_ARCHIVE_DIR="$MARCH" run_retro --db "$FM" "$@"; }

# ---------- L1-L4：体检卡四段与三态 ----------
Menv --lifecycle life-ui
check 0 "L1 已归档 change 四段齐备 + 归档目录声明元数据（日期前缀剥离后拼路径）" \
	"一、流程规范段" "二、UI 工作流段" "三、成本卡" "四、健康度段" \
	"声明元数据: ui-impact=major / complexity=moderate / constraint-domains=daily-report, reading" \
	"终态      : 已归档"
check 0 "L1b 流程规范段指标（档位/注入/pin/编辑/门禁）" \
	"阶段绑定        : 2 次 stage.set（另有 1 次历史 mode.set 计「未知」，不计分母）" "约束注入        : 2 条 / 1700 B" "declaration×1" "keyword×1" \
	"pin 接力        : write 1 条 / read 3 条" "编辑归属        : 2 个路径（edit.map 快照 2 次" "门禁执行        : 1 次执行 / 1 次失败（还原口径；Top：lint 1/1）"
check 0 "L1c UI 工作流：卡点链 + pass 直读口径" \
	"卡点链          : ui-prototype-missing ×2" "放行态          : 已放行（pass ui-design-satisfied"
check 0 "L1d 成本卡：主+子归因合计 + 模型分桶" \
	"归因会话        : 2 个干净增量会话" "合计            : cost ¥1.50 / turns 11 / toolCalls 40" "按模型分桶      : glm-5.3" "¥1.50"
check 0 "L1e 健康度：催修时距中位 2min（lifecycle 限定本 change：[1,2,30,40] rn=2）+ 回归/波次" \
	"催修时距        : 中位 2.0 min（n=4" "回归翻转        : 0 次" "返工波次        : 1 个文件 ≥2 session" "backend-go/a.go" "×2 session"

Menv --lifecycle c-q
check 0 "L2 未归档不假定终态（最后活动时间，不猜活跃/放弃）" "终态      : 未归档（最后活动" "不假定终态" "声明元数据: ui-impact=minor"

Menv --lifecycle never-started
check 0 "L3 无事件 change：降级标注而非静默省略，exit 0" "声明元数据: 声明缺席" "无任何事件"

m_rows_before="$(count_rows "$FM")"
Menv --lifecycle life-ui >/dev/null 2>&1
if [ "$(count_rows "$FM")" = "$m_rows_before" ]; then
	echo "  ✓ L4 --lifecycle 只读零写入（行数不变）"
	pass=$((pass + 1))
else
	echo "  ✗ L4 --lifecycle 写了账本"
	failn=$((failn + 1))
fi

Menv --lifecycle life-old
check 0 "L5 放行态双口径：无 pass 历史按末 block 推断并标注" "放行态          : 推断（无放行事件）" "ui-design-missing"

Menv --lifecycle life-conflict
check 0 "L6 abandon×archive 并存以归档为准 + 冲突提示行" "终态      : 已归档" "冲突提示  : 同名 change.archive 与 change.abandon 并存" "以归档为准"

Menv --lifecycle life-zombie
check 0 "L7 已放弃终态区分（不再算活跃）" "终态      : 已放弃（change.abandon" "声明元数据: 声明缺席"

run_retro --db "$FM" --lifecycle life-ui --change life-ui 2>/dev/null
check 1 "L8 --lifecycle 与 --change 互斥拒绝" "互斥"

# ---------- L9：lifecycle --json 可解析 ----------
HARNESS_RETRO_CHANGES_DIR="$MCH" HARNESS_RETRO_ARCHIVE_DIR="$MARCH" "$RETRO" --db "$FM" --lifecycle life-ui --json >"$TMP/fm-life.json" 2>/dev/null
if python3 - "$TMP/fm-life.json" <<'FMLPY'
import json, sys
d = json.load(open(sys.argv[1]))
assert d['terminal']['state'] == 'archived', d['terminal']
assert d['meta']['declaration']['ui_impact'] == 'major', d['meta']
assert d['meta']['declaration']['complexity'] == 'moderate', d['meta']
assert abs(d['cost']['cost'] - 1.5) < 1e-6, d['cost']
assert d['cost']['sessions'] == 2, d['cost']
assert d['ui']['passes'] and d['ui']['passes'][0]['reason'] == 'ui-design-satisfied', d['ui']
assert d['health']['repair']['median_sec'] is not None and abs(d['health']['repair']['median_sec'] - 120) < 60, d['health']
hf = d['human_feedback']
assert hf['present'] is True, hf
assert hf['total'] == 3 and hf['types'] == {'产品': 2, '流程': 1}, hf
assert hf['layers'] == {'frontend': 2, 'process': 1}, hf
assert hf['open'] == 1 and hf['open_ids'] == ['FB-2'], hf
assert hf['bad'] == 0, hf
rv = d['review']
assert rv['state'] == 'review_md' and rv['entries'] == 2, rv
assert rv['waived'] is False and rv['no_finding'] is False, rv
assert rv['dispatch']['dispatch_total'] == 7, rv
assert rv['dispatch']['review_disp'] == 4 and rv['dispatch']['repair_disp'] == 1, rv
FMLPY
then
	echo "  ✓ L9 lifecycle --json 结构与数值可复算（terminal/cost 1.5/repair 30min/反馈 3 条）"
	pass=$((pass + 1))
else
	echo "  ✗ L9 lifecycle --json 断言失败"
	failn=$((failn + 1))
fi

# ---------- L12-L14：第五段人类反馈段（design D7/D8，task 8.3） ----------
Menv --lifecycle life-ui
check 0 "L12 人类反馈段真数据（archive 路径解析 + 条数/归因分布/未处置）" \
	"五、人类反馈段" "条目            : 产品 2 / 流程 1（可解析 3/3 条）" \
	"归因分布        : frontend×2 / process×1" "未处置          : 1 条（待处理/处理中：FB-2）"

Menv --lifecycle c-q
check 0 "L13 格式异常单列披露不炸段（词表外归因/缺状态行；可解析条目照常统计）" \
	"五、人类反馈段" "条目            : 产品 1（可解析 1/3 条）" "backend×1" \
	"格式异常        : 2 条（FB-2、FB-3）——词表外归因/缺状态行，单列披露不炸段"

Menv --lifecycle life-old
check 0 "L13b 无反馈文件 → 降级标注不静默省略（其余四段不受影响）" \
	"五、人类反馈段" "反馈记录        : 无反馈记录（或未启用）" "一、流程规范段"

_fbmd5_before="$(md5sum "$MARCH/$ARCH_DM-life-ui/human-feedback.md" | cut -d' ' -f1)"
Menv --lifecycle life-ui >/dev/null 2>&1
if [ "$(md5sum "$MARCH/$ARCH_DM-life-ui/human-feedback.md" | cut -d' ' -f1)" = "$_fbmd5_before" ]; then
	echo "  ✓ L14 反馈文件只读（md5 不变；与 L4 账本只读互补）"
	pass=$((pass + 1))
else
	echo "  ✗ L14 反馈文件被修改"
	failn=$((failn + 1))
fi

# ---------- L15-L18：第六段 review 覆盖段（add-review-trace-gate 1.4） ----------
Menv --lifecycle life-ui
check 0 "L15 建账 change 覆盖段展示（archive 路径 + 条目计数 + 派发分类参考口径）" \
	"六、review 覆盖段" "痕迹形态        : review.md 建账（2 条）" \
	"review 类派发   : 4 次（参考口径" "修复类派发      : 1 次（参考口径"

Menv --lifecycle c-q
check 0 "L16 waived 形态 + 无带归属派发 → 归属改造前无数据（不输出误导性 0）" \
	"痕迹形态        : waived 显式豁免" "归属改造前无数据"

Menv --lifecycle life-old
check 0 "L17 皆无未归档 → 归档门禁将对账提示（不记缺口）" \
	"痕迹形态        : 皆无（未归档"

Menv --lifecycle life-conflict
check 0 "L18 皆无已归档 → 记缺口（归档前未做 review 也未显式豁免）" \
	"痕迹形态        : 皆无（已归档——缺口"

# ---------- L10：催修时距分派（design D3，89 分钟假慢反例） ----------
"$RETRO" --db "$FM" --days 7 --json >"$TMP/fm7.json" 2>/dev/null
run_retro --db "$FM" --days 7
check 0 "L10a 分派后中位 30.0 min（样本 n=5）+ 剔除披露（quota 无派发 + life-old 无 pass）" \
	"门禁催修时距      : 中位 30.0 min（n=5；分派：quality-gate=转绿 / ui-design-gate=pass 放行 / quota-gate=成功派发 / spec-gate=归档；剔除无解除信号 2 条）"
if python3 - "$TMP/fm7.json" <<'FM7PY'
import json, sys
d = json.load(open(sys.argv[1]))
m = d['metrics']
assert m['m7.repair_samples'] == 5, m['m7.repair_samples']
assert m['m7.repair_med_sec'] is not None and abs(m['m7.repair_med_sec'] - 1800) < 60, m['m7.repair_med_sec']
assert m['m7.repair_excluded'] == 2, m['m7.repair_excluded']  # quota 无成功派发 + life-old 无 pass → 均剔除
bp = {it['policy']: it for it in d['effectiveness']['repair']['by_policy']}
assert bp['quota-gate']['n'] == 0 and bp['quota-gate']['excluded'] == 1, bp  # 89min 假慢不归 quota（c-q 的 lint 红→绿 89min 属 quality-gate 口径）
assert bp['quality-gate']['n'] == 2, bp  # 40min(life-ui lint) + 89min(c-q lint) 同键红→绿
assert bp['ui-design-gate']['n'] == 2 and bp['ui-design-gate']['excluded'] == 1, bp  # 两 block 各以 pass 计（2min/1min）；life-old 无 pass 剔除
assert bp['spec-gate']['n'] == 1, bp      # archive-check-failed → change.archive 30min
# B' 已放弃区分 + 冲突
assert m['m7.task_abandoned'] == 1, m['m7.task_abandoned']
assert m['m7.task_abandon_conflict'] == 1, m['m7.task_abandon_conflict']
assert m['m7.task_active_unarchived'] == 0, m['m7.task_active_unarchived']  # life-zombie 已放弃不占活跃
FM7PY
then
	echo "  ✓ L10b 分派口径/剔除数/B' 已放弃=fixture 复算值（quota 89min 不入、abandon 1、冲突 1）"
	pass=$((pass + 1))
else
	echo "  ✗ L10b JSON 分派断言失败"
	failn=$((failn + 1))
fi
run_retro --db "$FM" --days 7
check 0 "L10c B' 文本：已放弃单列 + 终态冲突提示" "已放弃 change     : 1 个" "终态冲突        : 1 个"

# ---------- L11：pass 不入 ③ fail-open 分桶 / ④ 失效 warn 聚类（task 1.2） ----------
run_retro --db "$FM" --days 7
check 0 "L11a ③段只计 fail-open（pass 事件不吸入故障分桶）" "故障条数            : 1"
check_absent "L11b pass reasonCode 不进 ④失效名单" "ui-design-gate / ui-design-satisfied" "ui-design-gate / ui-approval-approved"
if python3 - "$TMP/fm7.json" <<'FM7BPY'
import json, sys
d = json.load(open(sys.argv[1]))
s = d['soft']
assert s['groups_total'] == 1 and s['warn_total'] == 5, s  # 仅 full-go-test warn；pass 零吸入
assert d['faults']['fail_open'] == 1, d['faults']
FM7BPY
then
	echo "  ✓ L11c ④段 warn 聚类不含 pass（groups=1/warn=5、fail_open=1）"
	pass=$((pass + 1))
else
	echo "  ✗ L11c ③④分桶断言失败"
	failn=$((failn + 1))
fi

# ---------- M：E 生命周期面（add-retro-lifecycle-rollup：反馈覆盖/归因聚合/漏采信号） ----------
# 隔离：缺省指向空目录（顶部已 export HARNESS_RETRO_CHANGES_DIR=chg-empty；此处用带内容 fixture 注入）
MCH="$TMP/m-chg"
mkdir -p "$MCH/chgA" "$MCH/chgB" "$MCH/chgC"
MARCH="$TMP/m-arch"
D_IN="$(date -u -d '-2 day' +%Y-%m-%d)"
D_OUT="$(date -u -d '-9 day' +%Y-%m-%d)"
mkdir -p "$MARCH/${D_IN}-chgD" "$MARCH/${D_OUT}-chgE"
cat >"$MCH/chgA/human-feedback.md" <<'MFB'
# human-feedback

### FB-1 2026-10-10【产品|backend】接口返回不一致
- **状态**：已消化

### FB-2 2026-10-11【流程|test-gap】变体盲区漏测
- **状态**：待处理
MFB
cat >"$MCH/chgC/human-feedback.md" <<'MFB'
# human-feedback

### FB-1 2026-10-10【产品|frontend-typo】坏归因
- **状态**：已消化
MFB
cat >"$MARCH/${D_IN}-chgD/human-feedback.md" <<'MFB'
# human-feedback

### FB-1 2026-10-09【产品|frontend】样式错位
- **状态**：已消化
MFB
cat >"$MARCH/${D_OUT}-chgE/human-feedback.md" <<'MFB'
# human-feedback

### FB-1 2026-09-30【产品|backend】窗口外条目
- **状态**：已消化
MFB
FM2="$TMP/fm2.db"
mk_db "$FM2"
ins "$FM2" edit.map chgA '{"paths":["a/x.go"]}' s-a1
ins "$FM2" edit.map chgA '{"paths":["a/x.go"]}' s-a2
ins "$FM2" edit.map chgB '{"paths":["b/y.go"]}' s-b1
ins "$FM2" edit.map chgB '{"paths":["b/y.go"]}' s-b2
ins "$FM2" edit.map chgB '{"paths":["b/y.go"]}' s-b3
ins "$FM2" edit.map chgB '{"paths":["b/y.go"]}' s-b4
ins "$FM2" edit.map chgD '{"paths":["d/z.go"]}' s-d1
ins "$FM2" edit.map chgD '{"paths":["d/z.go"]}' s-d2
ins "$FM2" edit.map chgD '{"paths":["d/z.go"]}' s-d3
ins "$FM2" edit.map chgF '{"paths":["f/w.go"]}' s-f1
ins "$FM2" edit.map chgF '{"paths":["f/w.go"]}' s-f2
ins "$FM2" edit.map chgF '{"paths":["f/w.go"]}' s-f3
ins "$FM2" edit.map chgF '{"paths":["f/w.go"]}' s-f4
ins "$FM2" edit.map chgF '{"paths":["f/w.go"]}' s-f5

HARNESS_RETRO_CHANGES_DIR="$MCH" HARNESS_RETRO_ARCHIVE_DIR="$MARCH" run_retro --db "$FM2" --days 7
check 0 "M1 反馈覆盖计数（有账3/无账1，活跃3+归档1，未处置1）" \
	"有账 3 / 无账 1（窗口 change 4 个：活跃 3 + 窗口内归档 1）；未处置 1 条"
check 0 "M2 归因分布聚合（backend×1/test-gap×1/frontend×1；坏条目不计入）" \
	"backend×1 / test-gap×1 / frontend×1"
check 0 "M3 漏采信号（chgB 4 波次零反馈进名单）" \
	"1 个 change 波次 ≥3 session 且零反馈" "chgB" "（active，4 session 波次）"
check 0 "M4 格式异常单列（chgC 词表外归因 1 条）" "格式异常          : 1 条"
check_absent "M5 窗口外归档排除（chgE 不入清单）与高波次有账不入名单（chgD/chgF）" \
	"chgE" "chgD（" "chgF（"

HARNESS_RETRO_CHANGES_DIR="$MCH" HARNESS_RETRO_ARCHIVE_DIR="$MARCH" "$RETRO" --db "$FM2" --days 7 --json >"$TMP/m6.json" 2>/dev/null
if python3 - "$TMP/m6.json" <<'M6PY'
import json, sys
d = json.load(open(sys.argv[1]))
m = d.get('metrics') or d
for k in ('m7.lifecycle_changes', 'm7.lifecycle_fb', 'm7.lifecycle_fb_open', 'm7.lifecycle_miss_signals'):
    assert m.get(k) is not None, ('missing ' + k)
assert m['m7.lifecycle_changes'] == 4, m['m7.lifecycle_changes']
assert m['m7.lifecycle_fb'] == 3, m['m7.lifecycle_fb']
assert m['m7.lifecycle_fb_open'] == 1, m['m7.lifecycle_fb_open']
assert m['m7.lifecycle_miss_signals'] == 1, m['m7.lifecycle_miss_signals']
M6PY
then
	echo "  ✓ M6 JSON m7.lifecycle_* 键值（4/3/1/1）"
	pass=$((pass + 1))
else
	echo "  ✗ M6 JSON lifecycle 键断言失败"
	failn=$((failn + 1))
fi

HARNESS_RETRO_CHANGES_DIR="$MCH" HARNESS_RETRO_ARCHIVE_DIR="$MARCH" "$RETRO" --db "$FM2" --days 7 >"$TMP/m7a.txt" 2>&1
HARNESS_RETRO_CHANGES_DIR="$MCH" HARNESS_RETRO_ARCHIVE_DIR="$MARCH" "$RETRO" --db "$FM2" --days 7 >"$TMP/m7b.txt" 2>&1
if diff -q <(grep -v '^窗口' "$TMP/m7a.txt") <(grep -v '^窗口' "$TMP/m7b.txt") >/dev/null; then
	echo "  ✓ M7 幂等（连跑两次除窗口时间戳外输出一致，全程零写入）"
	pass=$((pass + 1))
else
	echo "  ✗ M7 幂等断言失败（两次输出 diff 非空）"
	failn=$((failn + 1))
fi

HARNESS_RETRO_CHANGES_DIR="$TMP/chg-empty" run_retro --db "$FM2" --days 7
check 0 "M8 零反馈数据降级（空 changes 目录不静默省略）" \
	"E 生命周期面" "有账 0 / 无账 0" "无反馈记录（窗口内无 human-feedback.md 条目）"

# ================= N. design 决策落点指标（design-anchor-tax 4.2） =================
# 三态 fixture：空 design（0 decisions）/ 有落点（文件+任务+Scenario+无代码）/ 空泛落点（不计）。
NDES="$TMP/design"
NCH="$NDES/chg"; NARCH="$NDES/arch"; NCH_E="$NDES/chg-empty"
mkdir -p "$NCH/n-empty" "$NCH/n-mixed/specs/design-decision-landing" "$NCH/n-vague" "$NARCH" "$NCH_E/n-empty"

cat >"$NCH/n-empty/design.md" <<'EOF'
# Design: n-empty

## Decisions

（无决策）
EOF

cat >"$NCH/n-mixed/design.md" <<'EOF'
# Design: n-mixed

## Decisions

### D1. 落点指向真实文件

- **结论**：选 X
- **落点**：`scripts/harness/harness-retro.sh:resolve_file`
- **取舍**：方案 Y 更贵 → 选 X

### D2. 落点指向任务

- **结论**：选 X
- **落点**：任务 1.1
- **取舍**：无备选：只能这样

### D3. 落点指向 Scenario

- **结论**：选 X
- **落点**：Scenario「空泛落点不算」
- **取舍**：方案 Y 有歧义 → 选 X

### D4. 无代码落点

- **结论**：选 X
- **落点**：无代码落点：docs/reference/开发执行规范.md，因为流程规则
- **取舍**：方案 Y 太贵 → 选 X

### D5. 空泛落点

- **结论**：选 X
- **落点**：见 tasks

### D6. 旧格式正文含路径（无落点行，走正文兜底）

- **结论**：选 X
- 参考 `docs/reference/开发执行规范.md`；**替代方案否决**：Y 更贵。

### D7. 无扩展名的唯一 basename

- **结论**：选 X
- **落点**：Dockerfile
EOF

cat >"$NCH/n-mixed/tasks.md" <<'EOF'
# Tasks: n-mixed

- [ ] 1.1 示例任务
EOF

cat >"$NCH/n-mixed/specs/design-decision-landing/spec.md" <<'EOF'
## ADDED Requirements

### Requirement: 示例

#### Scenario: 空泛落点不算

- **WHEN** 落点为「见 tasks」
- **THEN** 视为缺失
EOF

cat >"$NCH/n-vague/design.md" <<'EOF'
# Design: n-vague

## Decisions

### D1. 空泛一

- **结论**：选 X
- **落点**：见 tasks

### D2. 空泛二

- **结论**：选 X
- **落点**：待定

### D3. 同名歧义（design.md 在仓库内不唯一）

- **结论**：选 X
- **落点**：design.md

### D4. 只有「无代码落点」没有承接理由

- **结论**：选 X
- **落点**：无代码落点

### D5. 符号在文件中找不到

- **结论**：选 X
- **落点**：scripts/harness/harness-retro.sh:NoSuchSymbolXYZ

### D6. 仓库外绝对路径（不算仓库内落点）

- **结论**：选 X
- **落点**：__OUTSIDE__
EOF

: >"$NDES/outside.md"
sed -i "s|__OUTSIDE__|$NDES/outside.md|" "$NCH/n-vague/design.md"

cp "$NCH/n-empty/design.md" "$NCH_E/n-empty/design.md"

FN="$TMP/fn.db"
mk_db "$FN"
ins "$FN" gate.check chgA '{"cmd":"go test","ok":true,"domain":"x"}'

Nenv() { HARNESS_RETRO_CHANGES_DIR="$NCH" HARNESS_RETRO_ARCHIVE_DIR="$NARCH" run_retro --db "$FN" "$@"; }

Nenv --days 7
check 0 "N1 design 三态聚合（3 份 design / 13 条 Decision / 落点率 46% / 取舍率 38%）" \
	"样本              : 3 份 design / 13 条 Decision" \
	"落点率            : 46%（可解析 6 / 13" \
	"取舍率            : 38%（显式取舍行或正文替代方案表述 5 / 13"

HARNESS_RETRO_CHANGES_DIR="$NCH" HARNESS_RETRO_ARCHIVE_DIR="$NARCH" "$RETRO" --db "$FN" --days 7 --json >"$TMP/n2.json" 2>/dev/null
if python3 - "$TMP/n2.json" <<'N2PY'
import json, sys
d = json.load(open(sys.argv[1]))
m = d['metrics']
ds = d['effectiveness']['design']
assert ds['designs'] == 3, ds
assert ds['decisions'] == 13, ds
assert ds['landed'] == 6, ds
assert ds['alt'] == 5, ds
assert m['m7.design_decisions'] == 13, m.get('m7.design_decisions')
assert m['m7.design_landing_rate'] == 46, m.get('m7.design_landing_rate')
assert m['m7.design_alt_rate'] == 38, m.get('m7.design_alt_rate')
assert isinstance(m['m7.design_words_per_decision'], int) and m['m7.design_words_per_decision'] > 0, m.get('m7.design_words_per_decision')
assert m['m7.design_words_per_decision'] == ds['words_p50']
N2PY
then
	echo "  ✓ N2 JSON m7.design_* 键值（13 / 46% / 38% / words>0；空泛、歧义、坏符号、仓外路径与空壳无代码落点不计）"
	pass=$((pass + 1))
else
	echo "  ✗ N2 JSON design 指标断言失败"
	failn=$((failn + 1))
fi

HARNESS_RETRO_CHANGES_DIR="$NCH_E" HARNESS_RETRO_ARCHIVE_DIR="$NARCH" run_retro --db "$FN" --days 7
check 0 "N3 空 design 降级（0 decisions 不产出落点率/字数伪值）" \
	"样本              : 1 份 design / 0 条 Decision" \
	"落点率 / 字数     : —（窗口内无 Decision，不用 0% 冒充）"

HARNESS_RETRO_CHANGES_DIR="$NCH_E" HARNESS_RETRO_ARCHIVE_DIR="$NARCH" "$RETRO" --db "$FN" --days 7 --json >"$TMP/n3.json" 2>/dev/null
if python3 - "$TMP/n3.json" <<'N3PY'
import json, sys
m = json.load(open(sys.argv[1]))['metrics']
assert m['m7.design_decisions'] == 0, m.get('m7.design_decisions')
assert m['m7.design_landing_rate'] is None, m.get('m7.design_landing_rate')
assert m['m7.design_words_per_decision'] is None, m.get('m7.design_words_per_decision')
assert m['m7.design_alt_rate'] is None, m.get('m7.design_alt_rate')
N3PY
then
	echo "  ✓ N4 空 design JSON 分母为 0 时不伪造 0%"
	pass=$((pass + 1))
else
	echo "  ✗ N4 空 design JSON 断言失败"
	failn=$((failn + 1))
fi

# ================= P. 派发带域比例（add-dispatch-constraint-digest 5.2） =================
# 口径：比例 = present/(present+absent)；改造前无 constraintDigest 键的记录计「未知」并剔除分母
run_retro --db "$FP1" --days 7
check 0 "P1 全 present：比例 100%、未知 0 条（分母=3）" \
	"G 派发带域比例" "派发带域比例        : 100%（present 3 / 可判定 3，未知 0 条）"

run_retro --db "$FP2" --days 7
check 0 "P2 全 absent：比例 0%、未知 0 条（分母=2，全是 absent）" \
	"派发带域比例        : 0%（present 0 / 可判定 2，未知 0 条）"

run_retro --db "$FP3" --days 7
check 0 "P3 混合历史：未知剔除分母（present 2 / 可判定 3 → 67%），未知 2 条显式标注" \
	"派发带域比例        : 67%（present 2 / 可判定 3，未知 2 条）" "未知 2 条"

run_retro --db "$FP4" --days 7
check 0 "P4 窗口内无派发：不除零，显式「无可判定派发」" \
	"派发带域比例        : 无可判定派发（present 0 / 可判定 0，未知 0 条）"

"$RETRO" --db "$FP3" --days 7 --json >"$TMP/fp3.json" 2>/dev/null
if python3 - "$TMP/fp3.json" <<'FPPY'
import json, sys
d = json.load(open(sys.argv[1]))
m = d['metrics']
dd = d['effectiveness']['dispatch_digest']
# 三态：present 2 / absent 1 / unknown 2（无键 + 非法 payload 各 1）
assert dd['present'] == 2 and dd['absent'] == 1 and dd['unknown'] == 2, dd
assert dd['decidable'] == 3, dd
# ratio=2/3=67%：若把 unknown 当 absent 计入分母会算成 2/5=40% → 67% 即证明未知被剔除
assert dd['ratio'] == 67, dd
assert m['m7.dispatch_digest']['present'] == 2, m.get('m7.dispatch_digest')
assert m['m7.dispatch_digest']['unknown'] == 2, m.get('m7.dispatch_digest')
assert m['m7.dispatch_digest_present'] == 2, m.get('m7.dispatch_digest_present')
assert m['m7.dispatch_digest_absent'] == 1, m.get('m7.dispatch_digest_absent')
assert m['m7.dispatch_digest_unknown'] == 2, m.get('m7.dispatch_digest_unknown')
assert m['m7.dispatch_digest_decidable'] == 3, m.get('m7.dispatch_digest_decidable')
assert m['m7.dispatch_digest_ratio'] == 67, m.get('m7.dispatch_digest_ratio')
FPPY
then
	echo "  ✓ P5 JSON m7.dispatch_digest 键值（2/1/2/可判定 3/ratio 67%——未知剔除分母）"
	pass=$((pass + 1))
else
	echo "  ✗ P5 JSON 派发带域断言失败"
	failn=$((failn + 1))
fi

"$RETRO" --db "$FP4" --days 7 --json >"$TMP/fp4.json" 2>/dev/null
if python3 - "$TMP/fp4.json" <<'FP4PY'
import json, sys
m = json.load(open(sys.argv[1]))['metrics']
assert m['m7.dispatch_digest_ratio'] is None, m.get('m7.dispatch_digest_ratio')
assert m['m7.dispatch_digest_decidable'] == 0, m.get('m7.dispatch_digest_decidable')
FP4PY
then
	echo "  ✓ P6 JSON 无可判定派发时 ratio=null（不伪造 0%）"
	pass=$((pass + 1))
else
	echo "  ✗ P6 JSON 无可判定派发断言失败"
	failn=$((failn + 1))
fi

# ================= R. 成本口径：窗口内干净增量（fix-retro-cost-window design D1–D4） =================
# 窗口内行用默认 now；窗口前基线用 -10 day（--days 7 之外）。多快照会话一律带 steps（干净判据含 Δsteps ≥ 0）。

# ---------- R1/R5：A→B→A 交织会话按闭合快照归因 + 窗口内诞生会话首条整个算入 ----------
FR="$TMP/r.db"
mk_db "$FR"
# s-r1：A(0.5) → B(1.0) → A(1.5)：三条干净增量各 0.5，归到闭合它的快照 → rA=1.0、rB=0.5（终值口径会把 rA 记成 1.5）
ins "$FR" session.rollup rA '{"turns":1,"steps":2,"tokens":{"input":100,"output":10,"cacheRead":400,"total":510},"cost":0.5,"durationSec":60}' s-r1
ins "$FR" session.rollup rB '{"turns":2,"steps":4,"tokens":{"input":150,"output":20,"cacheRead":600,"total":770},"cost":1.0,"durationSec":120}' s-r1
ins "$FR" session.rollup rA '{"turns":3,"steps":6,"tokens":{"input":200,"output":30,"cacheRead":800,"total":1030},"cost":1.5,"durationSec":180}' s-r1
# s-r5：窗口内诞生（无窗口前快照），首条整个算作干净增量 → rC=0.7
ins "$FR" session.rollup rC '{"turns":3,"steps":3,"tokens":{"input":300,"output":30,"cacheRead":1000,"total":1330},"cost":0.7,"durationSec":90}' s-r5
run_retro --db "$FR" --days 7
check 0 "R1 干净增量按闭合快照归因（A→B→A：rA=¥1.00 / rB=¥0.50，终值口径会把 rA 记成 1.5）+ R5 窗口内诞生会话首条整个算入（rC=¥0.70）" \
	"快照重置          : 0 次，跳变 ¥0.00 未归因" "无窗口前基线会话 2 个（首条快照整个算入）" \
	"cost ¥1.00" "cost ¥0.50" "cost ¥0.70"
"$RETRO" --db "$FR" --days 7 --json >"$TMP/fr.json" 2>/dev/null
if python3 - "$TMP/fr.json" <<'FRPY'
import json, sys
d = json.load(open(sys.argv[1]))
e = d['effectiveness']
tc = {c['change']: c['cost'] for c in e['top_changes']}
assert abs(tc.get('rA', 0) - 1.0) < 1e-6, tc
assert abs(tc.get('rB', 0) - 0.5) < 1e-6, tc
assert abs(tc.get('rC', 0) - 0.7) < 1e-6, tc
tok = {c['change']: c['tokens'] for c in e['top_changes']}
assert tok == {'rA': 770, 'rB': 260, 'rC': 1330}, tok  # rA=510+(1030-770)；rB=770-510
assert e['rebase']['n'] == 0 and e['rebase']['cost'] == 0, e['rebase']
assert e['rebase']['nobase_sessions'] == 2 and e['rebase']['nobase_suspect_n'] == 0, e['rebase']
assert d['metrics']['m7.rebase_n'] == 0 and d['metrics']['m7.rebase_cost'] == 0
assert e['sess_dist']['n'] == 2 and e['sess_dist']['tok_p50'] == 1030, e['sess_dist']  # per-session = 全部干净增量之和（510+260+260），per-change 才按闭合快照拆
FRPY
then
	echo "  ✓ R1b/R5b JSON top_changes 增量可复算（rA 1.0 / rB 0.5 / rC 0.7；rebase 全 0；无基线会话 2）"
	pass=$((pass + 1))
else
	echo "  ✗ R1b/R5b JSON 增量归因断言失败"
	failn=$((failn + 1))
fi

# ---------- R2：Δturns=21 判重读（超过 telemetry turn%20 必写节流上界） ----------
FR2="$TMP/r2.db"
mk_db "$FR2"
ins "$FR2" session.rollup rA '{"turns":1,"steps":2,"tokens":{"input":100,"output":10,"cacheRead":400,"total":510},"cost":0.2,"durationSec":60}' s-r2
ins "$FR2" session.rollup rA '{"turns":22,"steps":44,"tokens":{"input":1000,"output":100,"cacheRead":9000,"total":10100},"cost":5.2,"durationSec":600}' s-r2
run_retro --db "$FR2" --days 7
check 0 "R2 Δturns=21 判重读：不归因，rebase.n=1、rebase.cost=跳变 ¥5.00（rA 只剩首条 ¥0.20）" \
	"快照重置          : 1 次，跳变 ¥5.00 未归因" "cost ¥0.20"
check_absent "R2b 跳变量不进任何 change（不出现 ¥5.20）" "¥5.20"
"$RETRO" --db "$FR2" --days 7 --json >"$TMP/fr2.json" 2>/dev/null
if python3 - "$TMP/fr2.json" <<'FR2PY'
import json, sys
d = json.load(open(sys.argv[1]))
e = d['effectiveness']
tc = {c['change']: c['cost'] for c in e['top_changes']}
assert abs(tc.get('rA', 0) - 0.2) < 1e-6, tc
assert tc.get('rA') is not None and {c['change']: c['tokens'] for c in e['top_changes']}['rA'] == 510, e['top_changes']
assert e['rebase']['n'] == 1 and abs(e['rebase']['cost'] - 5.0) < 1e-6, e['rebase']
assert e['sess_dist']['n'] == 1 and e['sess_dist']['tok_p50'] == 510, e['sess_dist']
assert d['metrics']['m7.rebase_n'] == 1 and abs(d['metrics']['m7.rebase_cost'] - 5.0) < 1e-6
FR2PY
then
	echo "  ✓ R2c JSON rebase.n=1 / rebase.cost=5.0，tokens 也只计首条 510"
	pass=$((pass + 1))
else
	echo "  ✗ R2c JSON 重读断言失败"
	failn=$((failn + 1))
fi

# ---------- R3：Δturns=20 过（上界含 20）；累计回落（cost / steps）判重置 ----------
FR3="$TMP/r3.db"
mk_db "$FR3"
ins "$FR3" session.rollup rA '{"turns":1,"steps":5,"tokens":{"total":100},"cost":0.3,"durationSec":60}' s-r3a
ins "$FR3" session.rollup rA '{"turns":21,"steps":105,"tokens":{"total":2100},"cost":1.3,"durationSec":600}' s-r3a  # Δturns=20 → 干净 +1.0
ins "$FR3" session.rollup rA '{"turns":22,"steps":110,"tokens":{"total":2200},"cost":0.9,"durationSec":660}' s-r3a   # Δcost=-0.4 → 重置（跳变计 0）
ins "$FR3" session.rollup rA '{"turns":23,"steps":115,"tokens":{"total":2300},"cost":1.1,"durationSec":720}' s-r3a   # 从 0.9 起算 +0.2 → 干净
ins "$FR3" session.rollup rB '{"turns":1,"steps":5,"tokens":{"total":100},"cost":0.1,"durationSec":60}' s-r3b
ins "$FR3" session.rollup rB '{"turns":2,"steps":3,"tokens":{"total":200},"cost":0.3,"durationSec":120}' s-r3b    # Δsteps=-2 → 重置（跳变 0.2）
run_retro --db "$FR3" --days 7
check 0 "R3 Δturns=20 过 / 累计回落判重置：rA=¥1.50（0.3+1.0+0.2）、rB=¥0.10；重置 2 次 ¥0.20" \
	"快照重置          : 2 次，跳变 ¥0.20 未归因" "cost ¥1.50" "cost ¥0.10"
"$RETRO" --db "$FR3" --days 7 --json >"$TMP/fr3.json" 2>/dev/null
if python3 - "$TMP/fr3.json" <<'FR3PY'
import json, sys
d = json.load(open(sys.argv[1]))
e = d['effectiveness']
tc = {c['change']: c['cost'] for c in e['top_changes']}
assert abs(tc.get('rA', 0) - 1.5) < 1e-6 and abs(tc.get('rB', 0) - 0.1) < 1e-6, tc
assert e['rebase']['n'] == 2 and abs(e['rebase']['cost'] - 0.2) < 1e-6, e['rebase']
# per-session：s-r3a turns=1+20+1=22、tok=100+2000+100=2200、cost=1.5；s-r3b turns=1、cost=0.1
sd = e['sess_dist']
assert sd['n'] == 2 and sd['turns_p50'] == 1 and sd['tok_p50'] == 100 and abs(sd['cost_p50'] - 0.1) < 1e-6, sd
FR3PY
then
	echo "  ✓ R3b JSON 上界 20 通过、回落两次各计跳变（0 + 0.2）"
	pass=$((pass + 1))
else
	echo "  ✗ R3b JSON 回落断言失败"
	failn=$((failn + 1))
fi

# ---------- R4：窗口前基线直读 events、不套 CHANGE_PRED（基线 change=rZ ≠ 过滤 change） ----------
FR4="$TMP/r4.db"
mk_db "$FR4"
ins "$FR4" session.rollup rZ '{"turns":5,"steps":50,"tokens":{"input":1000,"output":100,"cacheRead":9000,"total":10100},"cost":10.0,"durationSec":600}' s-r4 "$(date -u -d '-10 day' +%Y-%m-%dT%H:%M:%S.000Z)"
ins "$FR4" session.rollup rA '{"turns":6,"steps":55,"tokens":{"input":1100,"output":110,"cacheRead":9900,"total":11110},"cost":10.3,"durationSec":660}' s-r4
run_retro --db "$FR4" --days 7 --change rA
check 0 "R4 窗口前基线：窗口前 10.0 → 窗口内 10.3 只计 ¥0.30（基线 change=rZ，--change rA 过滤不作用于基线）" \
	"cost ¥0.30" "无窗口前基线会话 0 个" "快照重置          : 0 次"
"$RETRO" --db "$FR4" --days 7 --json >"$TMP/fr4.json" 2>/dev/null
if python3 - "$TMP/fr4.json" <<'FR4PY'
import json, sys
d = json.load(open(sys.argv[1]))
e = d['effectiveness']
tc = {c['change']: (c['cost'], c['tokens']) for c in e['top_changes']}
assert abs(tc['rA'][0] - 0.3) < 1e-6 and tc['rA'][1] == 1010, tc  # tokens 11110-10100
sd = e['sess_dist']
assert sd['tok_p50'] == 1010 and sd['tok_in_p50'] == 100 and sd['tok_cache_p50'] == 900 and sd['turns_p50'] == 1, sd
assert e['rebase']['nobase_sessions'] == 0, e['rebase']
FR4PY
then
	echo "  ✓ R4b JSON 增量 tokens 三分（100/10/900）均为窗口内差值而非终值"
	pass=$((pass + 1))
else
	echo "  ✗ R4b JSON 基线断言失败"
	failn=$((failn + 1))
fi

# ---------- R9：--change 过滤下交织会话不把别 change 的花销记到目标 change（review R-1 回归） ----------
# s-r9：A(0.5) → B(1.5) → A(1.7)，--change rA：B 行被 win 过滤，但序列（ru_all 直读 events）仍含 B
#   → A→B 不产增量（cur=B 不在窗口过滤集）；B→A 产 0.2 归 rA；首条 0.5 归 rA ⇒ rA=0.7（旧实现 1.2）
FR9="$TMP/r9.db"
mk_db "$FR9"
ins "$FR9" session.rollup rA '{"turns":1,"steps":2,"cost":0.5,"durationSec":10}' s-r9
ins "$FR9" session.rollup rB '{"turns":2,"steps":4,"cost":1.5,"durationSec":20}' s-r9
ins "$FR9" session.rollup rA '{"turns":3,"steps":6,"cost":1.7,"durationSec":30}' s-r9
run_retro --db "$FR9" --days 7 --change rA
check 0 "R9 --change 下交织会话：rA=¥0.70（首条 0.5 + 切回后 0.2），B 的 1.0 不记到 rA；无假重置" \
	"cost ¥0.70" "快照重置          : 0 次"
if printf '%s' "$out" | grep -qF -- "cost ¥1.20"; then
	echo "  ✗ R9b --change 把 B 的花销记到了 rA（¥1.20）"
	failn=$((failn + 1))
else
	echo "  ✓ R9b ¥1.20 未出现"
	pass=$((pass + 1))
fi
"$RETRO" --db "$FR9" --days 7 --json >"$TMP/fr9.json" 2>/dev/null
if python3 - "$TMP/fr9.json" <<'FR9PY'
import json, sys
e = json.load(open(sys.argv[1]))['effectiveness']
assert abs(e['sess_dist']['total_cost'] - 1.7) < 1e-6, e['sess_dist']  # 无过滤：0.5 + 1.0 + 0.2 = 1.7
tc = {c['change']: c['cost'] for c in e['top_changes']}
assert abs(tc['rA'] - 0.7) < 1e-6 and abs(tc['rB'] - 1.0) < 1e-6, tc
FR9PY
then
	echo "  ✓ R9c JSON 无过滤口径 rA 0.7 / rB 1.0 与 --change 一致"
	pass=$((pass + 1))
else
	echo "  ✗ R9c JSON 断言失败"
	failn=$((failn + 1))
fi

# ---------- R6：tokens 三分 JSON 键存在且可复算（缓存读占大头；有基线，证明是增量不是终值） ----------
FR6="$TMP/r6.db"
mk_db "$FR6"
ins "$FR6" session.rollup rD '{"turns":5,"steps":50,"tokens":{"input":1000,"output":100,"cacheRead":9000,"cacheWrite":50,"total":10100},"cost":10.0,"durationSec":600}' s-r6 "$(date -u -d '-10 day' +%Y-%m-%dT%H:%M:%S.000Z)"
ins "$FR6" session.rollup rD '{"turns":6,"steps":55,"tokens":{"input":1250,"output":130,"cacheRead":11000,"cacheWrite":60,"total":12380},"cost":10.3,"durationSec":660}' s-r6
run_retro --db "$FR6" --days 7
check 0 "R6 tokens 三分渲染（真输入 250 / 输出 30 / 缓存读 2000 = 相邻快照差值，终值 1250/130/11000 不出现）" \
	"tokens 中位 2280 / P75 2280（真输入 250 / 输出 30 / 缓存读 2000）"
"$RETRO" --db "$FR6" --days 7 --json >"$TMP/fr6.json" 2>/dev/null
if python3 - "$TMP/fr6.json" <<'FR6PY'
import json, sys
d = json.load(open(sys.argv[1]))
e = d['effectiveness']
for sec in ('sess_dist', 'chg_dist'):
	x = e[sec]
	assert x['tok_in_p50'] == 250 and x['tok_out_p50'] == 30 and x['tok_cache_p50'] == 2000 and x['tok_p50'] == 2280, (sec, x)
	assert x['tok_cache_p50'] > x['tok_in_p50'] * 5, (sec, '缓存读应占大头')
assert e['subagent']['rollup_tokens'] == 2280 and e['subagent']['rollup_cache_tokens'] == 2000, e['subagent']
assert d['metrics']['m7.tok_cache_pct'] == 88, d['metrics']['m7.tok_cache_pct']  # 2000/2280 半进位
FR6PY
then
	echo "  ✓ R6b JSON sess_dist/chg_dist 三分键 + m7.tok_cache_pct=88 可复算"
	pass=$((pass + 1))
else
	echo "  ✗ R6b JSON 三分断言失败"
	failn=$((failn + 1))
fi

# ---------- R7：--lifecycle 成本卡按干净增量归因（切走再切回不把中间花销记回；重读跳变单列） ----------
FR7="$TMP/r7.db"
mk_db "$FR7"
ins "$FR7" session.rollup life-r7 '{"turns":1,"steps":2,"toolCalls":5,"cost":0.5,"durationSec":60}' s-r7 "$(date -u -d '-2 day' +%Y-%m-%dT%H:%M:%S.000Z)"
ins "$FR7" session.rollup life-r7 '{"turns":2,"steps":4,"toolCalls":10,"cost":1.0,"durationSec":120}' s-r7
ins "$FR7" session.rollup other-r7 '{"turns":3,"steps":6,"toolCalls":15,"cost":1.2,"durationSec":180}' s-r7  # 中间切走：0.2 归 other-r7
ins "$FR7" session.rollup life-r7 '{"turns":4,"steps":8,"toolCalls":20,"cost":1.7,"durationSec":240,"models":{"m":{"cost":1.7}}}' s-r7
# 子会话（change 列空）归父：父会话干净增量里 Δcost 最大的 change = life-r7（三条 0.5，取最新）
ins "$FR7" session.rollup '' '{"turns":1,"steps":1,"toolCalls":2,"cost":0.3,"durationSec":30,"parentSessionId":"s-r7","models":{"m":{"cost":0.3}}}' s-r7c
# 同 change 另一会话：首条 0.1 干净；第二条 Δturns=24 重读跳变 ¥4.0 → 不计入合计、单列披露
ins "$FR7" session.rollup life-r7 '{"turns":1,"steps":1,"toolCalls":1,"cost":0.1,"durationSec":10}' s-r7d
ins "$FR7" session.rollup life-r7 '{"turns":25,"steps":25,"toolCalls":25,"cost":4.1,"durationSec":250}' s-r7d
run_retro --db "$FR7" --lifecycle life-r7
check 0 "R7 lifecycle 成本卡按干净增量归因：life-r7 = 主 1.5 + 子 0.3 + 另会话 0.1 = ¥1.90（终值口径会把 other-r7 段记回）；重读跳变单列" \
	"合计            : cost ¥1.90 / turns 5 / toolCalls 18 / 时长 0.1 h" \
	"快照重置        : 1 次，跳变 ¥4.00 未归因" \
	"¥2.00；(未分模型) ¥1.10"
HARNESS_RETRO_CHANGES_DIR="$TMP/chg-empty" "$RETRO" --db "$FR7" --lifecycle life-r7 --json >"$TMP/fr7.json" 2>/dev/null
HARNESS_RETRO_CHANGES_DIR="$TMP/chg-empty" "$RETRO" --db "$FR7" --lifecycle other-r7 --json >"$TMP/fr7b.json" 2>/dev/null
if python3 - "$TMP/fr7.json" "$TMP/fr7b.json" <<'FR7PY'
import json, sys
c = json.load(open(sys.argv[1]))['cost']
assert c['sessions'] == 3, c  # s-r7 + s-r7c + s-r7d（s-r7d 首条干净增量也归 life-r7）
assert abs(c['cost'] - 1.9) < 1e-6 and c['turns'] == 5 and c['toolCalls'] == 18 and c['durationSec'] == 220, c
assert c['rebase_n'] == 1 and abs(c['rebase_cost'] - 4.0) < 1e-6, c
assert [(m['model'], m['cost']) for m in c['by_model']] == [('m', 2.0)], c['by_model']  # 终值 models：1.7 + 0.3
assert c['by_model_scope'] == 'clean_delta', c  # R-3：逐模型也走增量
assert abs(c['unmodel_cost'] - 1.1) < 1e-6, c  # 无 models 的干净增量：t1 0.5 + t2 0.5 + s-r7d 首条 0.1（窗口内增量口径）
ob = json.load(open(sys.argv[2]))['cost']
assert ob['sessions'] == 1 and abs(ob['cost'] - 0.2) < 1e-6 and ob['turns'] == 1, ob
FR7PY
then
	echo "  ✓ R7b lifecycle --json：life-r7 1.9（3 会话）/ other-r7 0.2 / rebase 1 次 ¥4.0 / by_model 终值 2.0"
	pass=$((pass + 1))
else
	echo "  ✗ R7b lifecycle JSON 断言失败"
	failn=$((failn + 1))
fi

# ---------- R8：无前驱的首条 turns>20 = 重启换 session_id 后从 jsonl 头重读 → 判重读（实现期发现，design D1 补丁） ----------
# s-r8a：新 id 首条就 turns=64 / ¥44（真实账本 01a21e0f 等的形态）→ 不归因、rebase.n=1、cost=44
# s-r8b：新 id 首条 turns=20 / ¥0.5（上界）→ 干净，整条算入 rB
FR8="$TMP/r8.db"
mk_db "$FR8"
ins "$FR8" session.rollup rA '{"turns":64,"steps":977,"tokens":{"input":1000,"output":100,"cacheRead":5000,"total":6100},"cost":44.0,"durationSec":600}' s-r8a
ins "$FR8" session.rollup rB '{"turns":20,"steps":100,"tokens":{"input":500,"output":50,"cacheRead":2000,"total":2550},"cost":0.5,"durationSec":300}' s-r8b
run_retro --db "$FR8" --days 7
check 0 "R8 首条快照 turns>20 判重读：rA 不归因（¥44 剔除），rB=¥0.50（turns=20 上界过）；重置 1 次 ¥44.00" \
	"快照重置          : 1 次，跳变 ¥44.00 未归因" "无窗口前基线会话 1 个（首条快照整个算入）；其中 1 个首条快照 turns>20" "cost ¥0.50"
if printf '%s' "$out" | grep -qF -- "cost ¥44.00"; then
	echo "  ✗ R8b ¥44 被归因到某 change（应被剔除）"
	failn=$((failn + 1))
else
	echo "  ✓ R8b ¥44 未出现在任何 change 成本行"
	pass=$((pass + 1))
fi
"$RETRO" --db "$FR8" --days 7 --json >"$TMP/fr8.json" 2>/dev/null
if python3 - "$TMP/fr8.json" <<'FR8PY'
import json, sys
e = json.load(open(sys.argv[1]))['effectiveness']
assert [c['change'] for c in e['top_changes']] == ['rB'], e['top_changes']
assert e['rebase']['n'] == 1 and abs(e['rebase']['cost'] - 44.0) < 1e-6, e['rebase']
assert e['rebase']['nobase_sessions'] == 1 and e['rebase']['nobase_suspect_n'] == 1, e['rebase']
FR8PY
then
	echo "  ✓ R8c JSON 首条 turns>20 的会话进了 rebase 而非 top_changes"
	pass=$((pass + 1))
else
	echo "  ✗ R8c JSON 断言失败"
	failn=$((failn + 1))
fi

# ================= 汇总 =================
echo
echo "== 通过 $pass / 失败 $failn =="
[ "$failn" -eq 0 ] || exit 1
