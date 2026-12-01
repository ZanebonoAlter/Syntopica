#!/usr/bin/env bash

# 通用实现只有包内一份；repo 这份只补 Syntopica 专有函数。
# shellcheck source=/dev/null
source "$(dirname "${BASH_SOURCE[0]}")/pkg.sh" || return $?
_harness_config_pkg="$(pi_harness_pkg)" || return $?
# shellcheck source=/dev/null
source "$_harness_config_pkg/scripts/harness/lib/config.sh" || return $?
unset _harness_config_pkg

# The two repo checks validate Go package names, not documentation slugs.
# Project docs already map between them with doc-impact-applies; don't use the
# package tree for this lookup (deleting a required package must still fail B).
cfg_flow_packages() {
	local dir="$1" backend="$2" domains d
	if ! domains="$(cfg_domains "$dir")"; then
		printf '%s\n' 'admin dataenrichment discovery reader tagmanagement topicgraph'
		return
	fi
	while IFS= read -r d; do
		[ -n "$d" ] || continue
		awk -v slug="$d" -v prefix="$backend/internal/" '
			NR > 15 { exit }
			/^[[:space:]]*(<!--[[:space:]]*)?doc-impact-applies:/ {
				mapped=1
				sub(/^[[:space:]]*(<!--[[:space:]]*)?doc-impact-applies:[[:space:]]*/, "")
				sub(/[[:space:]]*(\||-->).*/, "")
				n=split($0, paths, /,[[:space:]]*/)
				for (i=1; i<=n; i++) {
					if (index(paths[i], prefix) != 1) continue
					pkg=substr(paths[i], length(prefix)+1)
					sub(/\/.*/, "", pkg)
					print pkg
				}
				exit
			}
			END { if (!mapped) print slug }
		' "$dir/$d.md"
	done <<<"$domains" | grep -E '^[a-zA-Z0-9_-]+$' | grep -vxE 'app|models|platform|datasources' | LC_ALL=C sort -u | paste -sd ' ' -
}
