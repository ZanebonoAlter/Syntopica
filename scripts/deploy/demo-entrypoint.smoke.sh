#!/usr/bin/env bash
# demo entrypoint 清场名单 冒烟：必须与 dump-sanitizer 导出白名单是同一组表。
# 漏表 → postgres 未重启时残留旧行，seed 导入主键冲突 → 容器重启循环（2026-12-13 事故）。
# 纯文本比对，不碰任何数据库。
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TABLES_GO="$REPO_ROOT/backend-go/cmd/dump-sanitizer/tables.go"
ENTRYPOINT="$REPO_ROOT/demo/entrypoint.sh"

exported="$(grep -o -E 'Table:[[:space:]]*"[a-z_]+"' "$TABLES_GO" | sed -E 's/.*"(.*)"/\1/' | sort -u)"
cleared="$(grep -o -E "^    '[a-z_]+'" "$ENTRYPOINT" | tr -d " '" | sort -u)"

fail=0
only_exported="$(comm -23 <(echo "$exported") <(echo "$cleared") | tr '\n' ' ')"
only_cleared="$(comm -13 <(echo "$exported") <(echo "$cleared") | tr '\n' ' ')"

[ -z "$only_exported" ] || { echo "  [FAIL] 导出但未清场（会主键冲突）: $only_exported" >&2; fail=1; }
[ -z "$only_cleared" ] || { echo "  [FAIL] 清场但未导出（名单腐化）: $only_cleared" >&2; fail=1; }
sh -n "$ENTRYPOINT" || { echo "  [FAIL] sh -n $ENTRYPOINT" >&2; fail=1; }

[ "$fail" -eq 0 ] && printf '  [OK] 清场名单与导出白名单一致（%s 张表）\n' "$(echo "$exported" | wc -l)"
exit "$fail"
