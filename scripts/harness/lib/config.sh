#!/usr/bin/env bash

# Dot paths (optionally $. prefixed, with [n] for arrays); structured values are compact JSON.
cfg_value() {
	local value
	if [ -r "$1" ] && value="$(node -p '
		const [file, path] = process.argv.slice(1);
		const data = JSON.parse(require("node:fs").readFileSync(file, "utf8"));
		const value = path.replace(/^\$\.?/, "").replace(/\[(\d+)\]/g, ".$1").split(".")
			.reduce((v, k) => v != null && Object.hasOwn(v, k) ? v[k] : undefined, data);
		if (value == null) throw new Error("missing configuration value");
		typeof value === "string" ? value : JSON.stringify(value);
	' -- "$1" "$2" 2>/dev/null)"; then
		printf '%s\n' "$value"
	else
		printf '%s\n' "$3"
	fi
}

cfg_repo_root() {
	git rev-parse --show-toplevel 2>/dev/null || (cd "$1/../.." && pwd)
}

cfg_repo_dir() {
	local raw="$1" part dir=""
	local -a parts
	case "$raw" in /* | [a-zA-Z]:* | *\\* | *$'\n'* | *$'\r'*) return 1 ;; esac
	if [ "${2:-}" = stack ]; then
		case "$raw" in *[![:alnum:]_./-]*) return 1 ;; esac
	fi
	IFS=/ read -r -a parts <<<"$raw"
	for part in "${parts[@]}"; do
		case "$part" in
		'' | .) continue ;;
		..) return 1 ;;
		esac
		dir="${dir:+$dir/}$part"
	done
	[ -n "$dir" ] && printf '%s\n' "$dir"
}

cfg_domains() {
	local f
	[ -d "$1" ] && [ -r "$1" ] && [ -x "$1" ] || return 1
	for f in "$1"/*.md; do
		[ -f "$f" ] && [ "${f##*/}" != README.md ] || continue
		f="${f##*/}"
		printf '%s\n' "${f%.md}"
	done | LC_ALL=C sort
}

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
