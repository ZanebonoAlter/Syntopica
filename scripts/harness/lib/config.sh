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

# openspec/config.yaml 顶层 schema 标量；读取/解析失败时输出空串。
cfg_workflow_schema() {
	node -e '
		const fs = require("node:fs");
		try {
			const value = /^schema:[ \t]*([^\r\n]*)/m.exec(fs.readFileSync(process.argv[1], "utf8"))?.[1].trim();
			if (!value || value.startsWith("#")) process.exit(0);
			if (value.startsWith("\"")) {
				const quoted = /^("(?:[^"\\]|\\.)*")[ \t]*(?:#.*)?$/.exec(value);
				if (quoted) console.log(JSON.parse(quoted[1]).trim());
			} else if (value.charCodeAt(0) === 39) {
				const quoted = /^\x27((?:[^\x27]|\x27\x27)*)\x27[ \t]*(?:#.*)?$/.exec(value);
				if (quoted) console.log(quoted[1].replace(/\x27\x27/g, String.fromCharCode(39)).trim());
			} else {
				console.log(value.split(/[ \t]+#/, 1)[0].trim());
			}
		} catch {}
	' -- "$1" 2>/dev/null
}

cfg_regex_literal() {
	printf '%s\n' "$1" | sed 's/[][\\.^$*+?{}|()]/\\&/g'
}

# Configured repository-relative file paths; missing or malformed lists return 1.
cfg_path_array() {
	node -e '
		const fs = require("node:fs");
		try {
			const [file, path] = process.argv.slice(1);
			const data = JSON.parse(fs.readFileSync(file, "utf8"));
			const value = path.replace(/^\$\.?/, "").replace(/\[(\d+)\]/g, ".$1").split(".")
				.reduce((v, k) => v != null && Object.hasOwn(v, k) ? v[k] : undefined, data);
			if (!Array.isArray(value) || value.some((v) => typeof v !== "string" || !v || /^(\/|[a-z]:)|[\\\x00\n\r]/i.test(v) || v.split("/").includes(".."))) process.exit(1);
			const paths = value.map((v) => v.split("/").filter((p) => p && p !== ".").join("/"));
			if (paths.some((v) => !v)) process.exit(1);
			paths.forEach((v) => console.log(v));
		} catch { process.exit(1); }
	' -- "$1" "$2"
}

# Resolve the target repo from the caller, not the script location.
cfg_repo_root() {
	printf '%s\n' "${HARNESS_REPO_ROOT:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"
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

cfg_domain_dir() {
	local root="$1" dir
	dir="$(cfg_value "$root/.pi/constraint-injection.json" domainDir '')"
	dir="${dir:-$(cfg_value "$root/.pi/project.json" harness.docs.root '')}"
	cfg_repo_dir "$dir"
}

# Optional domain allowlist still requires on-disk documentation.
cfg_consumer_domains() {
	local docs declared
	docs="$(cfg_domains "$1")" || return 1
	declared="$(cfg_value "$2/.pi/project.json" domains '[]')"
	node -e '
		try {
			const names = JSON.parse(process.argv[1]);
			if (!Array.isArray(names) || names.some((n) => typeof n !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(n))) process.exit(1);
			const allowed = new Set(names);
			for (const d of process.argv[2].split("\n")) if (d && (!allowed.size || allowed.has(d))) console.log(d);
		} catch { process.exit(1); }
	' -- "$declared" "$docs"
}

cfg_flow_docs() {
	local dir="$1" f found=1
	[ -d "$dir" ] && [ -r "$dir" ] && [ -x "$dir" ] || return 1
	for f in "$dir"/*.md; do
		[ -f "$f" ] && [ "${f##*/}" != README.md ] || continue
		[ -r "$f" ] || return 1
		printf '%s\n' "$f"
		found=0
	done
	return "$found"
}

cfg_flow_package_excludes() {
	node -e '
		try {
			const names = JSON.parse(process.argv[1]);
			if (!Array.isArray(names) || names.some((n) => typeof n !== "string" || !/^[a-zA-Z0-9_-]+$/.test(n))) process.exit(1);
			console.log(names.join(" "));
		} catch { process.exit(1); }
	' -- "$1"
}

# Derive package names from the mappings even if the package was deleted.
cfg_configured_flow_packages() {
	local dir="$1" backend="$2" excludes="$3" docs f d packages
	docs="$(cfg_flow_docs "$dir")" || return 1
	packages="$(
		while IFS= read -r f; do
			awk -v prefix="$backend/internal/" '
				NR > 15 { exit }
				/^[[:space:]]*(<!--[[:space:]]*)?doc-impact-applies:/ {
					sub(/^[[:space:]]*(<!--[[:space:]]*)?doc-impact-applies:[[:space:]]*/, "")
					sub(/[[:space:]]*([|]|-->).*/, "")
					n=split($0, paths, /,[[:space:]]*/)
					for (i=1; i<=n; i++) {
						if (index(paths[i], prefix) != 1) continue
						pkg=substr(paths[i], length(prefix)+1)
						sub(/\/.*/, "", pkg)
						if (pkg ~ /^[a-zA-Z0-9_-]+$/) print pkg
					}
					exit
				}
			' "$f" || exit 1
		done <<<"$docs"
	)" || return 1
	while IFS= read -r d; do
		[ -n "$d" ] || continue
		case " $excludes " in *" $d "*) continue ;; esac
		printf '%s\n' "$d"
	done <<<"$packages" | LC_ALL=C sort -u | paste -sd ' ' -
}

# The two repo checks validate Go package names, not documentation slugs.
# Project docs already map between them with doc-impact-applies; don't use the
# package tree for this lookup (deleting a required package must still fail B).
cfg_flow_packages() {
	if [ "$#" -ge 3 ]; then
		cfg_configured_flow_packages "$@"
		return $?
	fi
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
