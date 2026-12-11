#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
mkdir -p .pi docs/reference/flow handbook/flows env/flows cli/flows openspec/changes/trace
change=openspec/changes/trace
printf 'created: 2000-01-01\n' > "$change/.openspec.yaml"
printf '<!-- stage: implement -->\n' > "$change/stage.md"
printf '<!-- constraint-domains: reading -->\n' > "$change/proposal.md"
for dir in docs/reference/flow handbook/flows env/flows cli/flows; do : > "$dir/reading.md"; done
export CONSTRAINT_READ_TRACE_DB="$tmp/events.db"
unset CONSTRAINT_READ_TRACE_FLOW_DIR
sqlite3 "$CONSTRAINT_READ_TRACE_DB" 'CREATE TABLE events (ts TEXT, kind TEXT, change TEXT, payload TEXT);'
seed() {
	sqlite3 "$CONSTRAINT_READ_TRACE_DB" "DELETE FROM events; INSERT INTO events VALUES('2001-01-01T00:00:00.000Z','constraint.read','trace','{\"path\":\"$1/reading.md\"}');"
}
trace() { bash "$here/constraint-read-trace.sh" "$@" "$change"; }
pass=0
ok() { printf '✓ %s\n' "$1"; pass=$((pass + 1)); }
seed docs/reference/flow
if out="$(trace 2>&1)"; then printf '%s\n' "$out" >&2; exit 1; else [ "$?" -eq 1 ]; fi
[[ "$out" == *'请配置 .pi/project.json'* ]]
ok '未配置时报错，不采认旧路径读账'
printf '%s\n' '{"harness":{"docs":{"root":"docs/reference/flow"}}}' > .pi/project.json
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* ]]
ok '域根明确配置后接受匹配的读账'

printf '%s\n' '{"domainDir":"handbook/flows"}' > .pi/constraint-injection.json
if out="$(trace)"; then printf '%s\n' "$out" >&2; exit 1; else [ "$?" -eq 1 ]; fi
[[ "$out" == *'未读到 handbook/flows/reading.md'* ]]
ok '已迁移域目录时旧路径不能充当读取证据'
seed handbook/flows
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* ]]
ok '配置根驱动声明域扫描和账本路径'
seed cli/flows
out="$(trace --flow-dir cli/flows)"
[[ "$out" == *'✓ 通过：1 个声明域'* ]]
ok 'argv 覆盖配置'
seed env/flows
out="$(CONSTRAINT_READ_TRACE_FLOW_DIR="$tmp/env/flows" trace --flow-dir cli/flows)"
[[ "$out" == *'✓ 通过：1 个声明域'* ]]
ok 'env 根优先于 argv，绝对仓库内路径转为相对账本键'

# ---- fix-constraint-read-gate-deadlock：窗口起点回退 + 未读诊断 + 补记后转绿 ----
# 多行夹具（ts 升序）：验证脚本按「实现期窗」而非「有没有读过」判定；
# 收窄判据与写侧 harness-log.queryImplWindowStart 同口径（有 implement 档才收窄）
seed_rows() {
	sqlite3 "$CONSTRAINT_READ_TRACE_DB" "DELETE FROM events; $1"
}
# 本块自带域配置：清掉前面用例残留的 domainDir 覆盖，回到 project.json 的 docs/reference/flow
rm -f .pi/constraint-injection.json
# ① 只有 verify 档 stage.set（归档前才翻 verify 的 change）：起点不收窄到 verify 标记，
#    保持创建时刻（2000-01-01）→ 2001 年的读取在窗内；输出明示起点为 change 创建时刻
printf '<!-- stage: verify -->\n' > "$change/stage.md"
seed_rows "INSERT INTO events VALUES('2001-01-01T00:00:00.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}'),('2020-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"verify\"}');"
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* && "$out" == *'2000-01-01T00:00:00.000Z ~ '* && "$out" == *'起点=change 创建时刻'* ]]
ok '只有 verify 档标记时窗口起点回退到创建时刻（不再收窄到归档前的 verify 标记）'
# ② 有 implement 档标记（2020-01-01）：2001 年的旧行落窗外 → 红；输出带该行路径 + ts、
#    实现期窗与补记指引，且不含与记账语义矛盾的「重读无效」类文案
seed_rows "INSERT INTO events VALUES('2001-01-01T00:00:00.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}'),('2020-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}'),('2020-01-02T00:00:00.000Z','stage.set','trace','{\"stage\":\"verify\"}');"
if out="$(trace 2>&1)"; then printf '%s\n' "$out" >&2; exit 1; else [ "$?" -eq 1 ]; fi
[[ "$out" == *'窗外既有记账行：docs/reference/flow/reading.md ts=2001-01-01T00:00:00.000Z'* ]]
[[ "$out" == *'补记'* && "$out" == *'不作数'* ]]
[[ "$out" == *'实现期窗：2020-01-01T00:00:00.000Z ~ '* ]]
[[ "$out" != *'重读无效'* && "$out" != *'不会新增'* && "$out" != *'重读也不会'* ]]
ok '未读输出带窗外既有记账行（路径 + ts）、实现期窗与补记指引，无「重读无效」类矛盾文案'
# ③ 同一夹具按写侧口径补记（追加一行、旧行不动）→ 脚本转绿：
#    边界行 ts 恰等于起点也算窗内（ts >= 起点，与写侧 row.ts >= implStart 同判据）；
#    同一秒内带毫秒的新行不算「晚于终点」（终点按秒比较）
seed_rows "INSERT INTO events VALUES('2001-01-01T00:00:00.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}'),('2020-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}'),('2020-01-01T00:00:00.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}');"
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* ]]
ok '补记新行（ts 恰等于起点）后对账转绿，与写侧判据同口径'
seed_rows "INSERT INTO events VALUES('2001-01-01T00:00:00.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}'),('2020-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}'),(strftime('%Y-%m-%dT%H:%M:%fZ','now'),'constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}');"
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* ]]
ok '同一秒内带毫秒的补记行不被终点截断误判（重读后立刻重跑即转绿）'

# ---- review 修复轮（R-1 / R-2 / R-4）：实例边界 + 精确阶段枚举 + 秒粒度终点 + 诊断分流 ----
# 夹具约定：按用例改写 created:（生命周期起点 = created 零点 vs 目录 mtime 取更早者；目录 mtime 为
# 「现在」，故 created 总是更早者）；stage.md 的 marker 不影响窗口（窗口只看事实库 stage.set）
# ④ 跨日复用：旧实例 implement=01-01、旧读账=01-02、归档=01-03；本实例 created=01-04、无 implement 档。
#    旧实例的 implement 标记 MUST NOT 把本实例窗口收窄到 01-01（R-1：写侧曾据它去重）→ 起点 = 生命周期起点
printf 'created: 2020-01-04\n' > "$change/.openspec.yaml"
seed_rows "INSERT INTO events VALUES('2020-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}'),('2020-01-02T00:00:00.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}'),('2020-01-03T00:00:00.000Z','change.archive','trace','{\"name\":\"trace\"}');"
if out="$(trace 2>&1)"; then printf '%s\n' "$out" >&2; exit 1; else [ "$?" -eq 1 ]; fi
[[ "$out" == *'实现期窗：2020-01-04T00:00:00.000Z ~ '* && "$out" == *'起点=change 创建时刻'* ]]
[[ "$out" == *'实例边界：2020-01-03T00:00:00.000Z'* ]]
[[ "$out" == *'ts=2020-01-02T00:00:00.000Z——早于实现期窗起点'* && "$out" == *'开新会话'* && "$out" != *'会补记一条新行'* ]]
ok '跨日复用：旧实例的 implement 标记不收窄本实例窗口（起点=生命周期起点），旧读账按早于起点分流且不承诺补记（无 implement 档）'
seed_rows "INSERT INTO events VALUES('2020-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}'),('2020-01-03T00:00:00.000Z','change.archive','trace','{\"name\":\"trace\"}'),('2020-01-05T00:00:00.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}');"
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* && "$out" == *'实现期窗：2020-01-04T00:00:00.000Z ~ '* ]]
ok '跨日复用：本实例（归档后）的读账在窗内即通过'
# ⑤ 同日复用（created 同日，change.archive 是唯一可辨边界）：旧实例 implement=00:00:00、旧读账=00:00:05、
#    归档=00:00:10；本实例 verify=00:00:15、implement=00:00:20（乱序：verify 早于 implement）。
#    起点 = 本实例 implementation 族最早 = 00:00:15（不是旧实例的 00:00:00）；旧读账不作证据 → 红且承诺同会话补记
printf 'created: 2020-06-01\n' > "$change/.openspec.yaml"
INS5="INSERT INTO events VALUES('2020-06-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}'),('2020-06-01T00:00:05.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}'),('2020-06-01T00:00:10.000Z','change.archive','trace','{\"name\":\"trace\"}'),('2020-06-01T00:00:15.000Z','stage.set','trace','{\"stage\":\"verify\"}'),('2020-06-01T00:00:20.000Z','stage.set','trace','{\"stage\":\"implement\"}')"
seed_rows "$INS5;"
if out="$(trace 2>&1)"; then printf '%s\n' "$out" >&2; exit 1; else [ "$?" -eq 1 ]; fi
[[ "$out" == *'实现期窗：2020-06-01T00:00:15.000Z ~ '* && "$out" == *'已收窄'* ]]
[[ "$out" == *'实例边界：2020-06-01T00:00:10.000Z'* ]]
[[ "$out" == *'ts=2020-06-01T00:00:05.000Z——早于实现期窗起点'* && "$out" == *'会补记一条新行、旧行不作数'* ]]
ok '同日复用：起点取本实例 implementation 族最早（含乱序 verify），旧实例的 implement 与读账不参与'
seed_rows "$INS5,('2020-06-01T00:00:25.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}');"
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* && "$out" == *'实现期窗：2020-06-01T00:00:15.000Z ~ '* ]]
ok '同日复用：补记（本实例窗内新行）后转绿'
# ⑥ 同日复用且本实例无 implement 档：旧读账（00:00:05）晚于生命周期起点（同日零点）但早于实例边界，
#    MUST NOT 冒充本实例证据（R-1 实测的假绿）；按「属旧实例」分流，指引开新会话
seed_rows "INSERT INTO events VALUES('2020-06-01T00:00:05.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}'),('2020-06-01T00:00:10.000Z','change.archive','trace','{\"name\":\"trace\"}'),('2020-06-01T00:00:12.000Z','stage.set','trace','{\"stage\":\"verify\"}');"
if out="$(trace 2>&1)"; then printf '%s\n' "$out" >&2; exit 1; else [ "$?" -eq 1 ]; fi
[[ "$out" == *'起点=change 创建时刻'* ]]
[[ "$out" == *'ts=2020-06-01T00:00:05.000Z——早于实例边界，属归档前的旧实例'* && "$out" == *'开新会话'* && "$out" != *'会补记一条新行'* ]]
ok '同日复用且无 implement 档：边界前的旧读账不冒充本实例证据（假绿修复），按属旧实例分流'
seed_rows "INSERT INTO events VALUES('2020-06-01T00:00:05.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}'),('2020-06-01T00:00:10.000Z','change.archive','trace','{\"name\":\"trace\"}'),('2020-06-01T00:00:12.000Z','stage.set','trace','{\"stage\":\"verify\"}'),('2020-06-01T00:00:14.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}');"
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* && "$out" == *'起点=change 创建时刻'* ]]
ok '同日复用且无 implement 档：边界后（新会话）补读后转绿'
# ⑦ 非法阶段值（带空白 / 非字符串）MUST NOT 计入：只有 ` verify `、`implement `、123、精确 archive 而无精确
#    implement → 不收窄，起点 = 生命周期起点（2000-01-01）
printf 'created: 2000-01-01\n' > "$change/.openspec.yaml"
seed_rows "INSERT INTO events VALUES('2019-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\" verify \"}'),('2019-02-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement \"}'),('2019-03-01T00:00:00.000Z','stage.set','trace','{\"stage\":123}'),('2019-04-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"archive\"}'),('2001-01-01T00:00:00.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}');"
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* && "$out" == *'实现期窗：2000-01-01T00:00:00.000Z ~ '* && "$out" == *'未收窄'* ]]
ok '非法阶段值（带空白 / 非字符串）不计入、不触发收窄'
#    精确 implement 存在时：带空白的 ` verify ` 行也不参与「族内最早」取值
seed_rows "INSERT INTO events VALUES('2019-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\" verify \"}'),('2020-01-02T00:00:00.000Z','stage.set','trace','{\"stage\":\"verify\"}'),('2020-01-03T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}'),('2020-01-04T00:00:00.000Z','constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}');"
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* && "$out" == *'实现期窗：2020-01-02T00:00:00.000Z ~ '* ]]
ok '精确 implement 存在时带空白阶段行不参与族内最早取值（起点=精确 verify 行 2020-01-02）'
# ⑧ 终点按秒比较（D10）：当前秒内的行（带毫秒 .999）算窗内；晚于当前秒的行（+3s）不算证据，
#    且按「晚于终点」分流：不承诺补记、提示检查系统时间
seed_rows "INSERT INTO events VALUES('2020-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}'),((strftime('%Y-%m-%dT%H:%M:%S','now') || '.999Z'),'constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}');"
out="$(trace)"
[[ "$out" == *'✓ 通过：1 个声明域'* ]]
ok '同一秒内记的行（带毫秒）算窗内'
seed_rows "INSERT INTO events VALUES('2020-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}'),((strftime('%Y-%m-%dT%H:%M:%S','now','+3 seconds') || '.000Z'),'constraint.read','trace','{\"path\":\"docs/reference/flow/reading.md\"}');"
if out="$(trace 2>&1)"; then printf '%s\n' "$out" >&2; exit 1; else [ "$?" -eq 1 ]; fi
[[ "$out" == *'——晚于当前时刻（终点），不作数也不补记'* && "$out" == *'请检查系统时间'* ]]
[[ "$out" != *'会补记一条新行'* && "$out" != *'重读无效'* && "$out" != *'不会新增'* ]]
ok '晚于当前秒的行不算证据，诊断按晚于终点分流（不承诺补记、提示检查系统时间）'
# ⑨ 无既有记账行 → 常规补救 + 取数指引（不出现窗外行诊断）
seed_rows "INSERT INTO events VALUES('2020-01-01T00:00:00.000Z','stage.set','trace','{\"stage\":\"implement\"}');"
if out="$(trace 2>&1)"; then printf '%s\n' "$out" >&2; exit 1; else [ "$?" -eq 1 ]; fi
[[ "$out" == *'补救：read 该文档后重跑本脚本'* && "$out" == *'取数指引：bash scripts/harness/constraint-digest.sh --brief --domains reading'* && "$out" != *'窗外既有记账行'* ]]
ok '无既有记账行时给常规补救与取数指引'
printf 'constraint-read-trace smoke：%s 通过\n' "$pass"
