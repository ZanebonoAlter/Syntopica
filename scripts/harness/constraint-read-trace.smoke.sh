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
printf 'constraint-read-trace smoke：%s 通过\n' "$pass"
