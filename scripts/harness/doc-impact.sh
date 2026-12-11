#!/usr/bin/env bash
# doc-impact.sh — 选项式文档影响门禁
#
# 把「文档要更新哪些」从回忆题变成选择题。四个子命令：
#   menu                      打印 8 个固定文档域选项菜单
#   suggest [--base <ref>] [--change <name>]
#                             归属优先预勾选：change 名三源
#     解析（--change → PI_SESSION_ID 查事实库最新 stage.set 的 boundChange → 空）；归属轨
#     预勾选只吃本 change 的 edit.map 归属集合，输出标注轨别；解析不到/集合空/库不可用
#     → 回退全树 diff 并显式标注。脏文件三桶分列（本 change/其他 active change/无归属）
#     不静默过滤，预勾选只吃「本 change」桶。只读，退出码恒 0。
#   verify <change-dir> [--base <ref>]  归档前对账（声明↔git diff + 反向启发式 + 文件存在性）
#     反向启发式（疑似遗漏/声明 none 但命中）双轨输入：
#     事实库存在该 change 的 edit.map 归属集合且非空 → 只扫归属集合（其他 active
#     change 的脏文件不再干扰）；无记录/空/库不可用 → 回退全树 git diff（现状行为）。
#     「声明了未更新」对账始终用全树（文档文件以 git 为准）。
#     doc-impact-excuse 已退役（输入收窄后跨 change 误报源消失）；既有注释保留解析兼容不判 FAIL
#
# POSIX bash（Linux / macOS / WSL）可跑。退出码：0 过；1 有失败（仅 verify 会非零）。
# 文档目录、代码根目录与忽略前缀均来自消费方配置；未配置的检查项明确跳过。
# 可在子命令前传 --ignore-paths '<JSON 数组>' 覆盖 .pi/project.json 的 harness.checks.ignorePaths。

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/lib/config.sh" || exit $?
REPO_ROOT="$(cfg_repo_root)"
cd "$REPO_ROOT" || exit 1

load_scan_config() {
	local domain_dir excludes
	domain_dir="$(cfg_domain_dir . || :)"
	BACKEND_ROOT="$(cfg_repo_dir "$(cfg_value .pi/project.json stack.backend.root '')" stack || :)"
	FRONTEND_ROOT="$(cfg_repo_dir "$(cfg_value .pi/project.json stack.frontend.root '')" stack || :)"
	FRONTEND_FLOW_DIR="$(cfg_repo_dir "$(cfg_value .pi/project.json harness.checks.frontendFlowDir '')" || :)"
	STANDARD_DIR="$(cfg_repo_dir "$(cfg_value .pi/project.json harness.docs.standardDir '')" || :)"
	CONSTRAINT_INDEX="$(cfg_repo_dir "$(cfg_value .pi/constraint-injection.json indexDoc '')" || :)"
	DOMAIN_WHITELIST=""
	if [ -z "$domain_dir" ]; then
		echo '[跳过] 未配置 domainDir 或 harness.docs.root，跳过后端 flow 包映射。' >&2
	elif [ -z "$BACKEND_ROOT" ]; then
		echo '[跳过] 未配置 stack.backend.root，跳过后端路径启发式。' >&2
	elif ! excludes="$(cfg_flow_package_excludes "$(cfg_value .pi/project.json harness.checks.flowPackageExcludes '[]')")"; then
		echo '[跳过] harness.checks.flowPackageExcludes 无效，跳过后端 flow 包映射。' >&2
	elif ! DOMAIN_WHITELIST="$(cfg_flow_packages "$domain_dir" "$BACKEND_ROOT" "$excludes")" || [ -z "$DOMAIN_WHITELIST" ]; then
		echo "[跳过] $domain_dir 无法读取或没有可用的 $BACKEND_ROOT/internal 包映射；检查 flow 文档及 doc-impact-applies。" >&2
	fi
	if [ -z "$FRONTEND_ROOT" ]; then
		echo '[跳过] 未配置 stack.frontend.root，跳过前端路径启发式。' >&2
	elif [ -z "$FRONTEND_FLOW_DIR" ]; then
		echo '[跳过] 未配置 harness.checks.frontendFlowDir，跳过前端 flow 路径启发式。' >&2
	fi
	[ -n "$STANDARD_DIR" ] || echo '[跳过] 未配置 harness.docs.standardDir，跳过规约目录启发式。' >&2
	[ -n "$CONSTRAINT_INDEX" ] || echo '[跳过] 未配置 indexDoc，跳过约束索引过滤。' >&2

	BACKEND_PATTERN="$(cfg_regex_literal "$BACKEND_ROOT")"
	declare -gA IMPACT_PATHS=()
	local domain key
	for domain in api database architecture configuration; do
		key="harness.checks.docImpactPaths.$domain"
		if ! IMPACT_PATHS[$domain]="$(cfg_path_array .pi/project.json "$key")"; then
			echo "[跳过] 未配置 $key 或清单无效，跳过该域的附加路径启发式。" >&2
		fi
	done
	IGNORE_PATHS=()
	local prefixes
	if prefixes="$(node -p '
		const paths = JSON.parse(process.argv[1]);
		if (!Array.isArray(paths)) throw new Error("expected ignorePaths array");
		paths.flatMap(item => {
			if (typeof item !== "string") return [];
			const raw = item.trim();
			const parts = raw.split("/");
			if (/^(\/|[a-z]:)|[\\\x00\n\r]/i.test(raw) || parts.includes("..")) return [];
			const path = parts.filter(s => s && s !== ".").join("/");
			return path ? path + (raw.endsWith("/") ? "/" : "") : [];
		}).join("\n");
	' -- "$ignore_json" 2>/dev/null)"; then
		[ -z "$prefixes" ] || mapfile -t IGNORE_PATHS <<<"$prefixes"
	else
		echo '[提示] 未配置 ignorePaths 或清单无效，仍尊重 gitignore；未忽略的构建产物可能计入启发式扫描。' >&2
	fi
}

if [ "${1:-}" = --ignore-paths ]; then
	ignore_json="${2:?--ignore-paths 需要 JSON 数组}"
	shift 2
else
	ignore_json="$(cfg_value .pi/project.json harness.checks.ignorePaths '')"
	[ -n "$ignore_json" ] || ignore_json="$(cfg_value .pi/project.json ignorePaths '')"
fi

# ---------------------------------------------------------------------------
# 公共：取本 change 的改动文件集合（已跟踪改动 + 未跟踪新文件）
#   $1 = base ref（默认 HEAD）。工作区/暂存/未跟踪都算「本次改动」。
# ---------------------------------------------------------------------------
changed_files() {
	local base="${1:-HEAD}"
	# 已跟踪：git diff（含未 stage 的工作区改动 + 已 stage）
	# core.quotepath=false 让中文路径原样输出（否则 git 八进制转义，verify 比对失败）
	# core.checkStat=minimal：在慢速网络挂载（WSL DrvFS /mnt/*）上完整 stat 极慢（29s→2s），
	# 对启发式门禁而言 mtime+size 粒度足够
	git -c core.checkStat=minimal -c core.quotepath=false diff --name-only "$base" 2>/dev/null
	git -c core.quotepath=false diff --cached --name-only 2>/dev/null
	# 未跟踪新文件
	git -c core.quotepath=false ls-files --others --exclude-standard 2>/dev/null
}

# ---------------------------------------------------------------------------
# 归属轨取数：事实库该 change 最新一条 edit.map
#   的 paths（一行一路径）。只读连接（mode=ro）；sqlite3 缺失/库不存在/查询失败/
#   无记录 → 空串（调用方回退全树，fail-open 语义）。
#   注：只认最新一条快照（quality-gate 落库侧并集，取最新 = 完整集合）。
# ---------------------------------------------------------------------------
ownership_paths() {
	local change_name="$1" root db
	root="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
	db="$root/.pi/harness/events.db"
	command -v sqlite3 >/dev/null 2>&1 || return 0
	[ -f "$db" ] || return 0
	sqlite3 "$db" -readonly "SELECT DISTINCT json_each.value
		FROM events AS e, json_each(e.payload, '$.paths')
		WHERE e.kind = 'edit.map' AND e.change = '${change_name//\'/\'\'}'
		  AND e.id = (SELECT MAX(id) FROM events
		              WHERE kind = 'edit.map' AND change = '${change_name//\'/\'\'}')" 2>/dev/null | head -2000 || true
}

# ---------------------------------------------------------------------------
# change 名三源解析：显式 --change 参数 →
#   PI_SESSION_ID 查事实库该会话最新一条 stage.set 的 $.boundChange → 空。
#   **双读**（stage-driven-constraint-injection D7 过渡期）：先查 stage.set；无该类行
#   时回退 legacy mode.set（既有行不改写，30 天保留期自然消退）——改造期不失效。
#   不用目录 mtime 启发式（detectActiveChange 曾把事件挂到无关 change 名下）。
#   守卫同 ownership_paths（sqlite3 缺失/库不存在/查询失败 → 空，fail-open）；
#   三源全空由调用方回退全树。
# ---------------------------------------------------------------------------
resolve_change_name() {
	local explicit="$1" root db v
	[ -n "$explicit" ] && { echo "$explicit"; return 0; }
	command -v sqlite3 >/dev/null 2>&1 || return 0
	[ -n "${PI_SESSION_ID:-}" ] || return 0
	root="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
	db="$root/.pi/harness/events.db"
	[ -f "$db" ] || return 0
	v="$(sqlite3 "$db" -readonly "SELECT json_extract(payload, '$.boundChange')
		FROM events
		WHERE kind = 'stage.set' AND session_id = '${PI_SESSION_ID//\'/\'\'}'
		ORDER BY id DESC LIMIT 1" 2>/dev/null | head -1)"
	if [ -n "$v" ]; then
		echo "$v"
		return 0
	fi
	# 回退：legacy mode.set（改造前既有行；写侧已停写）
	sqlite3 "$db" -readonly "SELECT json_extract(payload, '$.boundChange')
		FROM events
		WHERE kind = 'mode.set' AND session_id = '${PI_SESSION_ID//\'/\'\'}'
		ORDER BY id DESC LIMIT 1" 2>/dev/null | head -1 || true
}

# ---------------------------------------------------------------------------
# 全部 change 的最新归属集合：每 change 取最新
#   一条 edit.map（id IN max(id) GROUP BY change），展开 paths，输出
#   「change<TAB>path」。用于 suggest 把脏文件分三桶（本 change/其他/无归属）。
#   守卫同 ownership_paths（fail-open 返回空）；boundChange 侧不用此函数。
# ---------------------------------------------------------------------------
all_ownership() {
	local root db
	root="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
	db="$root/.pi/harness/events.db"
	command -v sqlite3 >/dev/null 2>&1 || return 0
	[ -f "$db" ] || return 0
	sqlite3 "$db" -readonly -separator "$(printf '\t')" "SELECT e.change, json_each.value
		FROM events AS e, json_each(e.payload, '$.paths')
		WHERE e.kind = 'edit.map'
		  AND e.id IN (SELECT MAX(id) FROM events WHERE kind = 'edit.map' GROUP BY change)" 2>/dev/null || true
}

# ---------------------------------------------------------------------------
# 黑名单：工具自管文件 + 仓库级共享文档。
# 启发式输入（verify 两轨 / suggest 全树）统一过滤——被剔除路径不触发“疑似遗漏”
# 与“声明 none 但命中”；checkbox 显式声明的对账不受影响（以 git 全树为准）。
# 与 lib/edit-map.ts 采集侧 isToolManagedPath 镜像（共享文档仅在消费侧剔除，
# 保留在归属地图供并发冲突感知），smoke 同 fixture 断言两侧一致（防漂移）。
# ---------------------------------------------------------------------------
filter_blacklist() {
	local files path prefix ignored rc=0
	files="$(grep -vE '^openspec/changes/archive/|^openspec/changes/[^/]+/\.openspec\.yaml$|^-' || :)"
	[ -n "$files" ] || return 0
	# --no-index also checks tracked paths. A stale path under a symlink or submodule
	# can abort the batch; in that case check the remaining candidates individually.
	ignored="$(git -c core.quotepath=false check-ignore --no-index --stdin 2>/dev/null <<<"$files")" || rc=$?
	while IFS= read -r path; do
		case "$path" in
		'' | AGENTS.md | "${FRONTEND_ROOT:+$FRONTEND_ROOT/}"AGENTS.md | "${BACKEND_ROOT:+$BACKEND_ROOT/}"AGENTS.md) continue ;;
		esac
		[[ "$path" == "$CONSTRAINT_INDEX" ]] && continue
		[[ $'\n'"$ignored"$'\n' == *$'\n'"$path"$'\n'* ]] && continue
		for prefix in "${IGNORE_PATHS[@]}"; do
			[[ "$path" == "$prefix"* ]] && continue 2
		done
		if [ "$rc" -gt 1 ] && git check-ignore -q --no-index -- "$path" 2>/dev/null; then continue; fi
		printf '%s\n' "$path"
	done <<<"$files"
}

# ---------------------------------------------------------------------------
# 启发式：某文档域是否被改动文件集合命中
#   $1 = 域 key；$2 = 预先算好的改动文件列表（换行分隔）。命中则 echo 命中的
#   文件路径（可能多个），否则空。
#   ⚠ 调用方必须预计算文件列表传入——曾在函数内每次重跑 changed_files，
#   verify/suggest 的 7 域循环导致 7+ 次全量 git 扫描（慢速挂载上每次 ~30s）。
# ---------------------------------------------------------------------------
path_hits() {
	local files="$1" prefixes="$2" file prefix
	[ -n "$prefixes" ] || return 1
	while IFS= read -r file; do
		[ -n "$file" ] || continue
		while IFS= read -r prefix; do
			if [[ "$file" == "$prefix" || "$file" == "$prefix/"* ]]; then
				printf '%s\n' "$file"
				break
			fi
		done <<<"$prefixes"
	done <<<"$files"
}

heuristic_hit() {
	local domain="$1" files="$2" hit file
	case "$domain" in
	flow)
		{ [ -n "$BACKEND_ROOT" ] && [ -n "$DOMAIN_WHITELIST" ] &&
			printf '%s\n' "$files" | grep -E "^$BACKEND_PATTERN/internal/(${DOMAIN_WHITELIST// /|})/service/"; } ||
			{ [ -n "$FRONTEND_ROOT" ] && [ -n "$FRONTEND_FLOW_DIR" ] &&
				path_hits "$files" "$FRONTEND_ROOT/$FRONTEND_FLOW_DIR"; }
		;;
	api)
		{ [ -n "$BACKEND_ROOT" ] && printf '%s\n' "$files" | grep -E "^$BACKEND_PATTERN/internal/[^/]+/handler/"; } ||
			path_hits "$files" "${IMPACT_PATHS[api]}"
		;;
	database)
		hit="$(path_hits "$files" "${IMPACT_PATHS[database]}")"
		if [ -n "$hit" ]; then
			printf '%s\n' "$hit"
		elif [ -n "$BACKEND_ROOT" ]; then
			while IFS= read -r file; do
				[[ "$file" == "$BACKEND_ROOT/"*.go && -f "$file" ]] || continue
				if grep -qE 'AutoMigrate|CREATE TABLE|ALTER TABLE' -- "$file"; then printf '%s\n' "$file"; fi
			done <<<"$files"
		fi
		;;
	architecture) path_hits "$files" "${IMPACT_PATHS[architecture]}" ;;
	standard)
		printf '%s\n' "$files" | grep -E '(^|/)(\.golangci\.yml|eslint\.config\.js)$' || path_hits "$files" "$STANDARD_DIR"
		;;
	configuration)
		printf '%s\n' "$files" | grep -vE '^openspec/' | grep -E 'config.*\.ya?ml' ||
			path_hits "$files" "${IMPACT_PATHS[configuration]}"
		;;
	deployment)
		printf '%s\n' "$files" | grep -E 'Dockerfile|docker-compose' ||
			printf '%s\n' "$files" | grep -E '(^|/)(init\.ps1|init\.sh)$'
		;;
	none) ;;
	esac
}

# ---------------------------------------------------------------------------
# menu：打印 8 域选项
# ---------------------------------------------------------------------------
cmd_menu() {
	cat <<'EOF'
文档影响域（固定 8 选项，apply 启动时按 git diff 启发式预勾选）：
  flow          业务链路文档（domainDir）
  api           API 参考
  database      数据库文档
  architecture  架构文档
  standard      代码规约（harness.docs.standardDir）
  configuration 配置文档
  deployment    部署文档
  none          纯内部重构（声明须附理由）
EOF
}

# ---------------------------------------------------------------------------
# suggest：预勾选 + 命中理由 + 声明模板（归属优先 + 三桶分列）
#   并发共享工作树下全树预勾选会把他人改动算进本 change 的文档域。改三源解析 change 名 → 归属轨（edit.map）预勾选；解析
#   不到/集合空/库不可用回退全树并显式标注（不静默）。脏文件按归属分三桶列出
#   供自行认领——归属轨只会少记，静默过滤会漏声明（三桶合并过滤的备选已否决）。
#   只读（不写事实库不写 git），退出码恒 0（预勾选是建议不是门禁）。
# ---------------------------------------------------------------------------
cmd_suggest() {
	local base="HEAD" change_arg=""
	while [ $# -gt 0 ]; do
		case "$1" in
		--base)
			base="$2"
			shift 2
			;;
		--change)
			change_arg="${2:-}"
			shift 2
			;;
		*) shift ;;
		esac
	done
	echo "文档域预勾选（--base $base）："

	local change_name own_set="" all_files files
	change_name="$(resolve_change_name "$change_arg")"
	if [ -n "$change_name" ]; then
		own_set="$(ownership_paths "$change_name" | filter_blacklist)"
	fi
	all_files="$(changed_files "$base" | sort -u | filter_blacklist)"
	files="$all_files" # 默认回退轨：全树 diff
	if [ -n "$(printf '%s' "$own_set" | grep .)" ]; then
		files="$own_set" # 归属轨：预勾选只吃本 change 归属集合（经黑名单过滤）
		echo "输入轨：归属轨（change=$change_name）"
	else
		echo '输入轨：回退轨：全树 diff，可能含其他会话/其他 change 的改动'
	fi

	local declared=""
	for domain in flow api database architecture standard configuration deployment; do
		local hit
		hit="$(heuristic_hit "$domain" "$files")"
		if [ -n "$hit" ]; then
			local first
			first="$(echo "$hit" | head -1)"
			printf '  [x] %-14s — 命中: %s\n' "$domain" "$first"
			declared="$declared $domain"
		else
			printf '  [ ] %-14s\n' "$domain"
		fi
	done

	# --- 三桶分列（只读展示，不影响预勾选；sqlite3/库不可用时无归属数据，跳过） ---
	local root="" db
	root="$(git rev-parse --show-toplevel 2>/dev/null)" || root=""
	db="$root/.pi/harness/events.db"
	if [ -n "$root" ] && command -v sqlite3 >/dev/null 2>&1 && [ -f "$db" ]; then
		# 桶输出：上限 20 行 + 「另有 N 个」（可读性上限，不改变桶语义）
		print_bucket() {
			local title="$1" items="$2" total
			[ -n "$items" ] || return 0
			total="$(printf '%s\n' "$items" | grep -c .)" || total=0
			[ "$total" -gt 0 ] || return 0
			echo "  $title"
			printf '%s\n' "$items" | grep . | head -20 | sed 's/^/    /'
			if [ "$total" -gt 20 ]; then
				echo "    （另有 $((total - 20)) 个）"
			fi
		}
		local all_rows all_owned other_owned b_mine="" b_other="" b_orphan
		all_rows="$(all_ownership)"
		all_owned="$(printf '%s\n' "$all_rows" | awk -F'\t' '{print $2}' | sort -u)"
		other_owned="$(printf '%s\n' "$all_rows" | awk -F'\t' -v cn="$change_name" '$1 != cn {print $2}' | sort -u)"
		# grep -F 的空模式匹配任意行：模式集合为空时跳过/差集退化为全量（防呆）
		if [ -n "$own_set" ]; then
			b_mine="$(printf '%s\n' "$all_files" | grep -Fxf <(printf '%s\n' "$own_set") || true)"
		fi
		if [ -n "$other_owned" ]; then
			b_other="$(printf '%s\n' "$all_files" | grep -Fxf <(printf '%s\n' "$other_owned") || true)"
		fi
		if [ -n "$all_owned" ]; then
			b_orphan="$(printf '%s\n' "$all_files" | grep -Fvx -f <(printf '%s\n' "$all_owned") || true)"
		else
			b_orphan="$all_files" # 库中无任何归属记录 → 全部视作无归属
		fi
		echo
		echo '脏文件分桶（预勾选只吃「本 change 归属」桶；另两桶列出供自行认领，不静默过滤）：'
		if [ -n "$change_name" ]; then
			print_bucket "本 change 归属（$change_name）:" "$b_mine"
		fi
		print_bucket '归属其他 active change:' "$b_other"
		print_bucket '无归属:' "$b_orphan"
	fi

	if [ -z "${declared// /}" ]; then
		echo '  [x] none         — 未命中任何启发式（若是纯内部重构，声明 none 并附理由）'
		echo
		echo '请确认后写入 <change>/tasks.md「文档」节第一行：'
		echo '  <!-- doc-impact: none(纯内部重构，无对外行为变化) -->'
	else
		echo
		echo '请确认后写入 <change>/tasks.md「文档」节第一行：'
		echo "  <!-- doc-impact:${declared} -->"
	fi
}

# ---------------------------------------------------------------------------
# verify：归档前对账（5 规则，任一 FAIL 则退出码 1）
#   两层解析：(a) 域注释 <!-- doc-impact: ... -->；(b) 文档节 checkbox 文件路径
# ---------------------------------------------------------------------------
cmd_verify() {
	local change_dir="${1:-}"
	local base="HEAD"
	shift || true
	while [ $# -gt 0 ]; do
		case "$1" in
		--base)
			base="$2"
			shift 2
			;;
		*) shift ;;
		esac
	done

	if [ -z "$change_dir" ] || [ ! -f "$change_dir/tasks.md" ]; then
		echo "用法: doc-impact.sh verify <change-dir> [--base <ref>]" >&2
		echo "FAIL: change 目录无效或无 tasks.md" >&2
		exit 1
	fi

	local tasks="$change_dir/tasks.md"
	local v_fail=0
	local fails=""

	add_fail() {
		fails="${fails}  - $1\n"
		v_fail=$((v_fail + 1))
	}

	# --- 解析 (a) 域注释 ---
	local decl_line
	decl_line="$(grep -m1 '<!-- doc-impact:' "$tasks" 2>/dev/null || true)"
	if [ -z "$decl_line" ]; then
		add_fail "未声明 doc-impact（apply 启动时跑 suggest 补声明）"
		# 无声明则后续规则无意义，直接出结果
		printf '%b' "$fails" >&2
		echo "verify: $change_dir — $v_fail FAIL" >&2
		exit 1
	fi
	# 提取域列表（去掉 none(理由) 的括号内容）
	local decl_raw
	decl_raw="$(echo "$decl_line" | sed -E 's/.*<!-- doc-impact: *//; s/ *-->.*//; s/none\([^)]*\)/none/')"
	local declared_domains=" $decl_raw "

	# --- 解析豁免声明 <!-- doc-impact-excuse: domain=理由; ... --> ---
	# 豁免的域不触发"疑似遗漏"（巬发式过严/多 change 脏工作树的误报兑底）
	local excuse_line excused_domains
	excuse_line="$(grep -m1 '<!-- doc-impact-excuse:' "$tasks" 2>/dev/null || true)"
	excused_domains="$(echo "$excuse_line" | sed -E 's/.*<!-- doc-impact-excuse: *//; s/ *-->.*//' | tr ';' '\n' | sed -E 's/=.*//' | tr -d ' ' | tr '\n' ' ')"
	excused_domains=" $excused_domains "

	# --- 解析 (b) 文档节 checkbox 文件路径 ---
	# 取「## N. 文档」节内 - [ ] 后的路径
	local declared_files document_roots document_roots_json
	declared_files="$(awk '
	/^## [0-9]+\. 文档/ { f=1; next }
	/^## [0-9]+\./ { f=0 }
	f && /^[[:space:]]*- \[[ x]\]/ {
		rest=$0
		while (match(rest, /[^[:space:]()"\140]+\.md/)) {
			print substr(rest, RSTART, RLENGTH)
			rest=substr(rest, RSTART+RLENGTH)
		}
	}
' "$tasks" | sort -u)"

	document_roots_json="$(cfg_value .pi/project.json harness.checks.docImpactDocumentRoots '')"
	if [ -z "$document_roots_json" ]; then
		echo '[提示] 未配置 harness.checks.docImpactDocumentRoots，文档 checkbox 可能计入非消费方根目录文件。' >&2
		document_roots=''
	elif ! document_roots="$(cfg_path_array .pi/project.json harness.checks.docImpactDocumentRoots)"; then
		echo '[提示] harness.checks.docImpactDocumentRoots 无效，文档 checkbox 可能计入非消费方根目录文件。' >&2
		document_roots=''
	fi
	if [ -n "$document_roots" ]; then
		declared_files="$(path_hits "$declared_files" "$document_roots")"
	fi

	local changed
	changed="$(changed_files "$base" | sort -u)"

	# 反向启发式优先用 edit.map 归属集合。
	# 归属轨：事实库该 change 最新一条 edit.map 的 paths（一行一路径）；无记录/空集合/
	# sqlite3 或库不可用 → 回退全树 $changed（冷启动兼容，现状行为）。规则 2/5（声明了
	# 未更新/路径不存在）始终用全树 $changed（文档对账以 git 为准）。
	local heuristic_input heuristic_track="fallback"
	heuristic_input="$(ownership_paths "$(basename "$change_dir")")"
	if [ -n "$(printf '%s' "$heuristic_input" | grep .)" ]; then
		heuristic_track="ownership"
	else
		heuristic_input="$changed"
	fi
	# 两轨使用同一黑名单：工具自管文件与仓库级
	# 共享文档不参与域启发式（归属轨集合可能含存量污染条目，消费侧同步兑底）。
	heuristic_input="$(printf '%s\n' "$heuristic_input" | filter_blacklist)"

	# 启发式命中按轨道分级：归属轨=会话真实编辑
	# （证据强）→ FAIL；回退轨=无法归属的全树视角（证据弱，他人脏文件可能误入）→
	# 仅 stderr 提示，不判 FAIL 不改退出码。规则 1/2/5 的 FAIL 语义不变。
	report_heuristic_hit() {
		# $1=domain $2=失败文案
		if [ "$heuristic_track" = "ownership" ]; then
			add_fail "$2"
		else
			echo "[提示] 无法归属: $1（全树回退仅提示，归属轨无记录）" >&2
		fi
	}

	# --- 规则 4：声明 none 但启发式命中（同样吃豁免） ---
	if echo "$declared_domains" | grep -qw none; then
		for domain in flow api database architecture standard configuration deployment; do
			if [ -n "$(heuristic_hit "$domain" "$heuristic_input")" ] && ! echo "$excused_domains" | grep -qw "$domain"; then
				report_heuristic_hit "$domain" "声明 none 但启发式命中 $domain"
			fi
		done
	else
		# --- 规则 3：反向启发式命中未声明域 ---
		for domain in flow api database architecture standard configuration deployment; do
			if [ -n "$(heuristic_hit "$domain" "$heuristic_input")" ] && ! echo "$declared_domains" | grep -qw "$domain" && ! echo "$excused_domains" | grep -qw "$domain"; then
				report_heuristic_hit "$domain" "疑似遗漏: 改了 ${domain} 相关代码未声明 $domain"
			fi
		done
	fi

	# --- 规则 2 & 5：checkbox 声明的文件 ---
	if [ -n "$declared_files" ]; then
		while IFS= read -r f; do
			[ -z "$f" ] && continue
			# 规则 5：路径不存在
			if [ ! -e "$f" ]; then
				add_fail "声明的文档不存在: $f"
				continue
			fi
			# 规则 2：不在 changed 集合，且未在 git 历史提交
			# （事后补归档场景：change 改动已 commit 进主线，工作树 diff 为空；
			#   只要文件曾被提交即视为「已更新」，避免 base=HEAD 对已提交改动的误报。
			#   gitignored 文档（如 docs/research/）双重兑底全 miss：不在 git status 也无 git 历史
			#   → 只要工作树存在即视为已更新，否则永远误报「声明了未更新」）
			if ! echo "$changed" | grep -qxF "$f"; then
				if ! git check-ignore -q "$f" 2>/dev/null && \
					! git log --oneline -- "$f" 2>/dev/null | grep -q .; then
					add_fail "声明了未更新: $f"
				fi
			fi
		done <<<"$declared_files"
	fi

	# --- 输出 ---
	if [ "$v_fail" -gt 0 ]; then
		printf '%b' "$fails" >&2
		echo "verify: $change_dir — $v_fail FAIL" >&2
		exit 1
	fi
	echo "verify: $change_dir — 通过（声明:${declared_domains} 文件:$(printf '%s\n' "$declared_files" | grep -c .) 个 启发式:${heuristic_track}）"
	exit 0
}

# ---------------------------------------------------------------------------
# 入口
# ---------------------------------------------------------------------------
sub="${1:-}"
case "$sub" in
menu)
	shift
	cmd_menu "$@"
	;;
suggest)
	shift
	load_scan_config
	cmd_suggest "$@"
	;;
context)
	echo "已退役：context 子命令已由 constraint-injection extension 取代（harness 层每 turn 自动注入 system prompt）。"
	echo "suggest（文档域预勾选）与 verify（归档对账）不受影响。"
	exit 1
	;;
verify)
	shift
	load_scan_config
	cmd_verify "$@"
	;;
"" | -h | --help | help)
	sed -n '2,17p' "$0"
	echo
	echo "用法: bash scripts/harness/doc-impact.sh <menu|suggest|verify> [...]（context 已由 constraint-injection extension 取代）"
	;;
*)
	echo "未知子命令: $sub" >&2
	exit 2
	;;
esac
