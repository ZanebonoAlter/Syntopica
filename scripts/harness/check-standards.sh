#!/usr/bin/env bash
# check-standards.sh — L1 代码规范结构验收（归档前运行）
#
# 纯静态校验，不触发编译。POSIX bash（Linux / macOS / WSL）可跑。检查维度：
#   A. 文档完整性（standard/ flow/ architecture/map.md 关键文件存在）
#   B. 后端结构（golangci 配置、domain 白名单、三层包结构）
#   C. 前端结构（ESLint 配置、Token 三层、双主题）
#   D. 防孤立引用（每个 standard/*.md 被至少一处 AGENTS.md / README 引用）
#   E. flow 变更溯源链接（archive change 被某 flow 文档「变更溯源」表引用，归档后校验）
#   H. model tag 守门（对配置的文件检查 GORM tag 中的 not null）
#   I. 主 spec 结构校验（openspec validate --specs 全量零失败）
#   J. spec 域声明检查（main spec 缺 <!-- domain: ... --> 时 WARN，不阻断归档）
#
# 用法： bash scripts/harness/check-standards.sh [--change <changeName>]
# 退出码：0 全过；1 有失败或参数非法。
# 文档目录、代码根目录与检查清单均来自消费方配置；未配置的检查段明确跳过。

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/lib/config.sh" || exit $?
REPO_ROOT="$(cfg_repo_root)"
cd "$REPO_ROOT" || exit 1

# --change 仅收窄 F 段（active change 的 doc-impact 对账）；其余 A-E/G-H 仍全仓运行。
# 无参保留人工全仓巡检语义。拒绝路径、未知参数及缺参，不能静默退回全仓。
CHANGE_NAME=""
if [ "$#" -eq 0 ]; then
	:
elif [ "$#" -eq 2 ] && [ "$1" = "--change" ]; then
	CHANGE_NAME="$2"
	if [ -z "$CHANGE_NAME" ]; then
		echo "错误：--change 缺少 change 名称。用法：bash scripts/harness/check-standards.sh [--change <changeName>]" >&2
		exit 1
	fi
	case "$CHANGE_NAME" in
	*/* | *\\*)
		echo "错误：--change 只接受 change 目录名，不能包含路径分隔符。" >&2
		exit 1
		;;
	esac
	if [[ ! "$CHANGE_NAME" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
		echo "错误：--change 的 change 名称非法。" >&2
		exit 1
	fi
	if [ ! -d "openspec/changes/$CHANGE_NAME" ]; then
		echo "错误：目标 change 不存在：$CHANGE_NAME" >&2
		exit 1
	fi
else
	if [ "${1:-}" = "--change" ]; then
		echo "错误：--change 必须且只能携带一个 change 名称。用法：bash scripts/harness/check-standards.sh [--change <changeName>]" >&2
	else
		echo "错误：未知参数：${1:-}。用法：bash scripts/harness/check-standards.sh [--change <changeName>]" >&2
	fi
	exit 1
fi

PASS=0
FAIL=0
WARN=0

ok() {
	echo "  [OK]   $1"
	PASS=$((PASS + 1))
}
fail() {
	echo "  [FAIL] $1"
	FAIL=$((FAIL + 1))
}
warn() {
	echo "  [WARN] $1"
	WARN=$((WARN + 1))
}

check_file() { [ -f "$1" ] && ok "存在 $1" || fail "缺失 $1"; }

DOMAIN_DIR="$(cfg_domain_dir . || :)"
BACKEND_ROOT="$(cfg_repo_dir "$(cfg_value .pi/project.json stack.backend.root '')" stack || :)"
FRONTEND_ROOT="$(cfg_repo_dir "$(cfg_value .pi/project.json stack.frontend.root '')" stack || :)"
STANDARD_DIR="$(cfg_repo_dir "$(cfg_value .pi/project.json harness.docs.standardDir '')" || :)"
BACKEND_LINT_FILE="$(cfg_repo_dir "$(cfg_value .pi/project.json harness.checks.backendLintFile '')" || :)"
FRONTEND_LINT_FILE="$(cfg_repo_dir "$(cfg_value .pi/project.json harness.checks.frontendLintFile '')" || :)"
FRONTEND_THEMES="$(cfg_path_array .pi/project.json harness.checks.frontendThemes || :)"
STANDARD_DOCS="$(cfg_path_array .pi/project.json harness.checks.standardDocs 2>/dev/null || :)"
STANDARD_REF_FILES="$(cfg_path_array .pi/project.json harness.checks.standardReferenceFiles 2>/dev/null || :)"
FRONTEND_STYLE_FILES="$(cfg_path_array .pi/project.json harness.checks.frontendStyleFiles 2>/dev/null || :)"
NAV_FILES="$(cfg_path_array .pi/project.json harness.checks.navigationFiles 2>/dev/null || :)"
MODEL_TAG_FILES="$(cfg_path_array .pi/project.json harness.checks.modelTagFiles 2>/dev/null || :)"
FLOW_TRACE_CUTOFF="$(cfg_value .pi/project.json harness.checks.flowTraceCutoff '')"
GRACE_DAYS="$(cfg_value .pi/project.json harness.checks.flowTraceGraceDays '')"
FLOW_SKIP=""
if [ -z "$DOMAIN_DIR" ]; then
	FLOW_SKIP='未配置 domainDir 或 harness.docs.root'
elif ! FLOW_DOCS="$(cfg_flow_docs "$DOMAIN_DIR")"; then
	FLOW_SKIP="flow 目录不可用、无域文档或文档不可读：$DOMAIN_DIR"
fi

echo "== A. 文档完整性 =="
if [ -z "$STANDARD_DOCS" ]; then
	echo '  [跳过] 未配置 harness.checks.standardDocs，跳过文档存在性清单（见 .pi/project.json）。' >&2
else
	while IFS= read -r f; do
		[ -n "$f" ] && check_file "$f"
	done <<<"$STANDARD_DOCS"
fi

# flow 文档五段式结构校验
if [ -n "$FLOW_SKIP" ]; then
	echo "[跳过] $FLOW_SKIP；跳过 flow 文档结构检查。" >&2
else
	while IFS= read -r f; do
		missing=""
		for sec in 需求说明 链路设计 业务约束与不变量 代码入口 变更溯源; do
			grep -q "^## $sec" "$f" || missing="$missing $sec"
		done
		if [ -z "$missing" ]; then
			ok "$(basename "$f") 五段式齐全"
		else
			fail "$(basename "$f") 缺五段式:$missing"
		fi
	done <<<"$FLOW_DOCS"
fi

echo ""
echo "== B. 后端结构 =="
if [ -z "$BACKEND_ROOT" ]; then
	echo '[跳过] 未配置 stack.backend.root，跳过后端结构检查。' >&2
else
	if [ -n "$BACKEND_LINT_FILE" ]; then
		check_file "$BACKEND_LINT_FILE"
	else
		echo '[跳过] 未配置 harness.checks.backendLintFile，跳过后端 lint 配置文件存在性检查。' >&2
	fi
	# THREE_TIER_EXEMPT：存量三层缺失登记（只降不升：在列表内缺子包只 WARN，不在列表内 fail）
	# admin — change backend-architecture-gates；缺 service/；解除条件=后续 B 档收口把 admin 业务逻辑下沉到 service/
	# discovery — change backend-architecture-gates；缺 repository/；解除条件=后续 change 把 discovery 数据访问抽到 repository/
	# datasources — change backend-architecture-gates；三层均无（平铺 sources+wiring）；解除条件=后续 change 按三层重构 datasources
	THREE_TIER_EXEMPT="admin discovery datasources"
	EXCLUDES_JSON="$(cfg_value .pi/project.json harness.checks.flowPackageExcludes '')"
	if [ -n "$FLOW_SKIP" ]; then
		echo "[跳过] $FLOW_SKIP；跳过 domain 白名单检查。" >&2
	elif ! EXCLUDES="$(cfg_flow_package_excludes "${EXCLUDES_JSON:-[]}")"; then
		echo '[跳过] harness.checks.flowPackageExcludes 无效，跳过 domain 白名单检查。' >&2
	elif ! WHITELIST="$(cfg_flow_packages "$DOMAIN_DIR" "$BACKEND_ROOT" "$EXCLUDES")" || [ -z "$WHITELIST" ]; then
		echo "[跳过] $DOMAIN_DIR 中没有可用的 $BACKEND_ROOT/internal 包映射；检查 doc-impact-applies 和 harness.checks.flowPackageExcludes。" >&2
	else
		# 1) 每个"业务 domain 签名"（同时有 routes.go + handler/）必须在白名单内
		for d in "$BACKEND_ROOT"/internal/*/; do
			[ -d "$d" ] || continue
			name="$(basename "$d")"
			case " $EXCLUDES " in *" $name "*) continue ;; esac
			if [ -f "$d/routes.go" ] && [ -d "$d/handler" ]; then
				case " $WHITELIST " in
				*" $name "*) ok "domain $name 在白名单内且有三层结构" ;;
				*) fail "domain $name 有 routes.go+handler/ 但不在白名单（请检查域文档的 doc-impact-applies）" ;;
				esac
			fi
		done

		# 2) 白名单内每个 domain 都真实存在且有 handler/
		for name in $WHITELIST; do
			d="$BACKEND_ROOT/internal/$name"
			if [ ! -d "$d" ]; then
				fail "白名单 domain $name 目录不存在"
				continue
			fi
			if [ -d "$d/handler" ]; then
				ok "$name/handler/ 存在"
			elif [ -z "$EXCLUDES_JSON" ] && [ ! -f "$d/routes.go" ] && [ ! -d "$d/service" ] && [ ! -d "$d/repository" ]; then
				# A flow mapping can refer to infrastructure, not just three-layer packages.
				echo "[跳过] $name 无三层结构签名且未配置 harness.checks.flowPackageExcludes；无法判定是否要求 handler/。" >&2
			else
				fail "$name 缺 handler/ 子包"
			fi
		done

		# 3) 白名单域 + THREE_TIER_EXEMPT 登记域检查三层齐备（handler/service/repository）
		THREE_TIER_CHECK="$WHITELIST"
		for name in $THREE_TIER_EXEMPT; do
			case " $THREE_TIER_CHECK " in
			*" $name "*) ;;
			*) THREE_TIER_CHECK="$THREE_TIER_CHECK $name" ;;
			esac
		done
		for name in $THREE_TIER_CHECK; do
			d="$BACKEND_ROOT/internal/$name"
			[ -d "$d" ] || continue
			missing=""
			for sub in handler service repository; do
				[ -d "$d/$sub" ] || missing="${missing:+$missing, }$sub/"
			done
			if [ -z "$missing" ]; then
				ok "$name 三层齐全（handler/service/repository）"
			else
				case " $THREE_TIER_EXEMPT " in
				*" $name "*)
					warn "$name 缺 $missing（change backend-architecture-gates 登记于 THREE_TIER_EXEMPT，只降不升）"
					;;
				*)
					fail "$name 缺 $missing（不在 THREE_TIER_EXEMPT 豁免列表内）"
					;;
				esac
			fi
		done
	fi
fi

echo ""
echo "== C. 前端结构 =="
if [ -z "$FRONTEND_ROOT" ]; then
	echo '[跳过] 未配置 stack.frontend.root，跳过前端结构检查。' >&2
else
	if [ -n "$FRONTEND_LINT_FILE" ]; then
		check_file "$FRONTEND_LINT_FILE"
	else
		echo '[跳过] 未配置 harness.checks.frontendLintFile，跳过前端 lint 配置文件存在性检查。' >&2
	fi
	if [ -z "$FRONTEND_STYLE_FILES" ]; then
		echo '[跳过] 未配置 harness.checks.frontendStyleFiles，跳过 Token/主题检查。' >&2
	else
		while IFS= read -r CSS; do
			[ -n "$CSS" ] || continue
			check_file "$CSS"
			[ -f "$CSS" ] || continue
			grep -q -- "--raw-" "$CSS" && ok "Token Layer1 (Primitive --raw-*)" || fail "缺 Primitive token (--raw-*)"
			grep -q -- "--color-" "$CSS" && ok "Token Layer2 (Semantic --color-*)" || fail "缺 Semantic token (--color-*)"
			grep -q "data-theme" "$CSS" && ok "主题切换机制 (data-theme)" || fail "缺 data-theme 主题切换"
			if [ -z "$FRONTEND_THEMES" ]; then
				echo '[跳过] 未配置 harness.checks.frontendThemes，跳过主题名称检查。' >&2
			else
				themes_label="" missing_themes=0
				while IFS= read -r theme; do
					themes_label="${themes_label:+$themes_label + }$theme"
					grep -qF -- "$theme" "$CSS" || missing_themes=1
				done <<<"$FRONTEND_THEMES"
				if [ "$missing_themes" -eq 0 ]; then
					ok "双主题定义 ($themes_label)"
				else
					fail "缺双主题 ($themes_label)"
				fi
			fi
		done <<<"$FRONTEND_STYLE_FILES"
	fi
fi

echo ""
echo "== D. 防孤立引用 =="
if [ -z "$STANDARD_DIR" ] || [ -z "$STANDARD_REF_FILES" ]; then
	echo '[跳过] 未完整配置 harness.docs.standardDir / harness.checks.standardReferenceFiles，跳过防孤立引用检查。' >&2
elif [ ! -d "$STANDARD_DIR" ]; then
	fail "规约目录不存在：$STANDARD_DIR"
else
	while IFS= read -r -d '' f; do
		base="${f##*/}"
		[ "$base" = README.md ] && continue
		found=0
		while IFS= read -r ref; do
			if grep -qF -- "$base" "$ref" 2>/dev/null; then found=1; break; fi
		done <<<"$STANDARD_REF_FILES"
		if [ "$found" -eq 1 ]; then
			ok "被引用 $base"
		else
			fail "孤立文档 $base 未被任何配置的引用文件引用"
		fi
	done < <(find "./$STANDARD_DIR" -type f -name '*.md' -print0)
fi

echo ""
echo "== E. flow 变更溯源链接（归档后校验）=="
FLOW_DIR="$DOMAIN_DIR"
if [ -n "$FLOW_SKIP" ]; then
	echo "[跳过] $FLOW_SKIP；跳过 flow 变更溯源检查。" >&2
elif [ -z "$FLOW_TRACE_CUTOFF" ]; then
	echo '[跳过] 未配置 harness.checks.flowTraceCutoff，跳过 flow 变更溯源检查。' >&2
elif ! [[ "$FLOW_TRACE_CUTOFF" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
	fail "harness.checks.flowTraceCutoff 须为 YYYY-MM-DD（见 .pi/project.json）"
elif [ ! -d openspec/changes/archive ]; then
	echo '[跳过] 无 openspec/changes/archive，跳过 flow 变更溯源检查。' >&2
else
	GRACE_CUTOFF=""
	if [[ "$GRACE_DAYS" =~ ^[0-9]+$ ]]; then
		GRACE_CUTOFF="$(date -d "-${GRACE_DAYS} days" +%F 2>/dev/null || true)"
		[ -n "$GRACE_CUTOFF" ] || echo '[跳过] date 不支持 GNU -d，跳过溯源宽限期。' >&2
	else
		echo '[跳过] 未配置 harness.checks.flowTraceGraceDays 或值无效，跳过溯源宽限期。' >&2
	fi
	for d in openspec/changes/archive/*/; do
		[ -d "$d" ] || continue
		name="$(basename "$d")"
		arch_date="${name:0:10}"
		# 只校验生效日及之后的 archive（YYYY-MM-DD 字典序比较 = 日期比较）
		if [[ "$arch_date" < "$FLOW_TRACE_CUTOFF" ]]; then
			continue
		fi
		# 无 flow 影响可通过文案或 doc-impact marker 声明。
		# 豁免：显式「无 flow 影响」/ doc-impact: none / 有 doc-impact 声明但**不含 flow 域**
		# （后者修的是一个自相矛盾的缺口：change 已声明 doc-impact: standard 或 api，
		#  说明它压根不改 flow，却仍被要求去 flow 文档补溯源行 —— 2026-12-04 归档
		#  key-event-group-degrade 时撞上三条 12-02 的历史欠账，全是这个形态。）
		if [ -f "$d/tasks.md" ] && { grep -q "无 flow 影响" "$d/tasks.md" 2>/dev/null || grep -qE '<!--[[:space:]]*doc-impact:[[:space:]]*none' "$d/tasks.md" 2>/dev/null || { grep -qE '<!--[[:space:]]*doc-impact:' "$d/tasks.md" 2>/dev/null && ! grep -qE '<!--[[:space:]]*doc-impact:[^>]*flow' "$d/tasks.md" 2>/dev/null; }; }; then
			ok "豁免溯源 $name（tasks.md 声明无 flow 影响）"
			continue
		fi
		# 溯源宽限期：归档日期在 GRACE_DAYS 天内的免检（字典序比较，同 CUTOFF 手法）
		if [ -n "$GRACE_CUTOFF" ] && [[ "$arch_date" > "$GRACE_CUTOFF" ]]; then
			ok "宽限期内免检 $name（归档未满 ${GRACE_DAYS} 天，请在归档后补溯源）"
			continue
		fi
		if grep -rq "$name" "$FLOW_DIR"/*.md 2>/dev/null; then
			ok "已溯源 $name"
		else
			fail "未溯源 $name（在 $FLOW_DIR/*.md 变更溯源表补一行链接回该 archive）"
		fi
	done
fi

echo ""
echo "== F. doc-impact 声明对账 =="
resolve_doc_impact() {
	local path from root override
	# cfg_value uses dots as separators, so read overrides as an object.
	override="$(cfg_value .pi/project.json harness.scripts.overrides '{}')"
	path="$(node -e '
		try {
			const item = JSON.parse(process.argv[1])["doc-impact.sh"];
			if (!item) process.exit(2);
			if (typeof item.script !== "string" || !["repo", "package"].includes(item.from)) process.exit(1);
			console.log(item.from + " " + item.script);
		} catch { process.exit(1); }
	' -- "$override")"
	case "$?" in
	0) from="${path%% *}"; path="${path#* }" ;;
	2)
		root="$(cfg_value .pi/project.json harness.scripts.root '')"
		[ -n "$root" ] || return 2
		from="$(cfg_value .pi/project.json harness.scripts.from repo)"
		case "$root" in . | ./) path=doc-impact.sh ;; *) path="$root/doc-impact.sh" ;; esac
		;;
	*) return 1 ;;
	esac
	path="$(cfg_repo_dir "$path")" || return 1
	case "$from" in
	repo | package) printf '%s\n' "$path" ;;
	*) return 1 ;;
	esac
}
DOC_IMPACT_RC=0
DOC_IMPACT="$(resolve_doc_impact)" || DOC_IMPACT_RC=$?
if [ "$DOC_IMPACT_RC" -eq 2 ]; then
	echo '[跳过] 未配置 harness.scripts.root，跳过 doc-impact 声明对账。' >&2
elif [ -z "$DOC_IMPACT" ]; then
	fail "harness.scripts 配置无效（见 .pi/project.json），F 段无法运行"
elif [ ! -f "$DOC_IMPACT" ]; then
	fail "$DOC_IMPACT 不存在，F 段无法运行"
else
	if [ -n "$CHANGE_NAME" ]; then
		change_dirs=("openspec/changes/$CHANGE_NAME/")
	else
		change_dirs=(openspec/changes/*/)
	fi
	for d in "${change_dirs[@]}"; do
		[ -d "$d" ] || continue
		name="$(basename "$d")"
		[ "$name" = "archive" ] && continue
		# 过渡期：未声明 doc-impact 的旧 change 跳过
		if [ -f "$d/tasks.md" ] && grep -q '<!-- doc-impact:' "$d/tasks.md" 2>/dev/null; then
			if bash "$DOC_IMPACT" verify "$d" >/dev/null; then
				ok "doc-impact 通过 $name"
			else
				fail "doc-impact 失败 $name（跑 bash doc-impact.sh verify $d 看详情）"
			fi
		else
			ok "跳过 $name（未声明 doc-impact）"
		fi
	done
fi

echo ""
echo "== G. 导航层文档死链检查 =="
# 只查配置的导航层文件。
check_md_links() {
	local file="$1" dir link target
	dir="$(dirname "$file")"
	while IFS= read -r link; do
		case "$link" in http* | mailto* | \#*) continue ;; esac
		target="${link%%#*}"
		[ -e "$dir/$target" ] || fail "死链 $file → $link"
	done < <(grep -oE '\]\([^)]+\.md\)' "$file" 2>/dev/null | sed -E 's/^\]\(//; s/\)$//')
}
if [ -z "$NAV_FILES" ]; then
	echo '[跳过] 未配置 harness.checks.navigationFiles，跳过导航层死链检查。' >&2
else
	while IFS= read -r f; do
		if [ -f "$f" ]; then check_md_links "$f"; else fail "缺失 $f（G 段无法扫描）"; fi
	done <<<"$NAV_FILES"
fi

echo ""
echo "== H. model tag 守门（所选文件禁止 not null）=="
if [ -z "$MODEL_TAG_FILES" ]; then
	echo '[跳过] 未配置 harness.checks.modelTagFiles，跳过 model tag 守门。' >&2
else
	while IFS= read -r f; do
		[ -n "$f" ] || continue
		if [ ! -f "$f" ]; then
			fail "缺失 $f（H 段无法扫描）"
			continue
		fi
		# 只匹配 GORM tag 中的 not null。
		if grep -qE 'gorm:"[^"]*\bnot null\b' "$f"; then
			count=$(grep -cE 'gorm:"[^"]*\bnot null\b' "$f")
			fail "$(basename "$f") 仍有 $count 处 not null（tag 里禁止）"
		else
			ok "$(basename "$f") 无 not null（约束已收敛到显式迁移）"
		fi
	done <<<"$MODEL_TAG_FILES"
fi

echo ""
echo "== I. 主 spec 结构校验（openspec validate --specs）=="
# 有主 spec 时，CLI 不可用不应被当成验证通过。
if [ ! -d openspec/specs ]; then
	echo '[跳过] 未设置 openspec/specs，跳过主 spec 结构校验。' >&2
elif ! command -v openspec >/dev/null 2>&1; then
	fail "openspec CLI 不可用（I 段无法校验）"
else
	spec_rc=0
	spec_result="$(openspec validate --specs 2>/dev/null)" || spec_rc=$?
	spec_fail_items="$(grep -c "^✗" <<<"$spec_result" || true)"
	spec_total="$(grep -cE "^(✓|✗)" <<<"$spec_result" || true)"
	if [ "$spec_rc" -eq 0 ] && [ "$spec_fail_items" -eq 0 ] && [ "$spec_total" -gt 0 ]; then
		ok "openspec/specs 全部 ${spec_total} 个 capability validate 通过"
	else
		fail "openspec validate --specs 有 ${spec_fail_items} 个失败（共 ${spec_total} 项；逐个 openspec validate <cap> --type spec 定位）"
	fi
fi

# ── J. spec 域声明（domain-history 可查性，warn 不阻断）──────
# 契约：openspec/specs/spec-domain-index；marker 语法见 standard/shared/doc-authoring.md
echo "== J. spec 域声明检查（warn，不阻断归档）=="
check_spec_domains() {
	if [ -n "$FLOW_SKIP" ]; then
		echo "[跳过] $FLOW_SKIP；跳过 spec 域声明检查。" >&2
		return
	fi
	local BUSINESS_DOMAINS DOMAIN_WORDS
	if ! BUSINESS_DOMAINS="$(cfg_consumer_domains "$DOMAIN_DIR" .)" || [ -z "$BUSINESS_DOMAINS" ]; then
		echo "[跳过] 无法从 $DOMAIN_DIR 取得域词表；请检查 .pi/project.json 的 domains。" >&2
		return
	fi
	DOMAIN_WORDS="${BUSINESS_DOMAINS//$'\n'/ } harness ui dev api db"
	has_marker() {
		sed -n '1,8{/<!--[[:space:]]*domain:/{p;q}}' "$1" 2>/dev/null | grep -q .
	}
	marker_value() {
		sed -n '1,8{/<!--[[:space:]]*domain:/{s/.*domain:[[:space:]]*//;s/-->.*//;s/[[:space:]]*$//;p;q}}' "$1" 2>/dev/null
	}
	# 值校验（R-4）：返回第一个错误描述，合法时无输出
	marker_error() {
		local raw="$1" n=0 d bad=""
		[ -z "$raw" ] && { echo "空值（domain: 后无内容）"; return; }
		local oldifs="$IFS"; IFS=','
		for d in $raw; do
			d="$(echo "$d" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
			[ -z "$d" ] && continue
			n=$((n + 1))
			case " $DOMAIN_WORDS " in *" $d "*) ;; *) bad="$bad $d" ;; esac
		done
		IFS="$oldifs"
		if [ -n "$bad" ]; then
			echo "词表外域名:$bad（合法值见 domain-history.sh --list）"
		elif [ "$n" -eq 0 ]; then
			echo "空值（只有逗号或空白）"
		elif [ "$n" -gt 3 ]; then
			echo "超过 3 个域（实际 $n 个）"
		fi
	}
	if [ -n "$CHANGE_NAME" ]; then
		checked_domains=0
		missing_domains=0
		for d in "openspec/changes/$CHANGE_NAME"/specs/*/; do
			[ -d "$d" ] || continue
			cap="${d%/}"; cap="${cap##*/}"
			checked_domains=$((checked_domains + 1))
			spec="openspec/specs/$cap/spec.md"
			if [ ! -f "$spec" ]; then
				warn "capability '$cap' 尚无 main spec（归档合并后请补 <!-- domain: ... -->）"
				missing_domains=$((missing_domains + 1))
			elif ! has_marker "$spec"; then
				warn "capability '$cap' 的 main spec 缺 domain marker（domain-history 查不到本域历史）"
				missing_domains=$((missing_domains + 1))
			else
				err="$(marker_error "$(marker_value "$spec")")"
				if [ -n "$err" ]; then
					warn "capability '$cap' 的 domain marker 非法：$err"
					missing_domains=$((missing_domains + 1))
				fi
			fi
		done
		if [ "$checked_domains" -eq 0 ]; then
			echo "  [INFO] 本 change 无 delta spec，跳过 J 段（不计分）"
		elif [ "$missing_domains" -eq 0 ]; then
			ok "本 change 触及的 $checked_domains 个 capability 均已正确声明 domain"
		fi
	else
		total_spec=0
		missing_spec=0
		bad_spec=0
		for f in openspec/specs/*/spec.md; do
			[ -r "$f" ] || continue
			total_spec=$((total_spec + 1))
			if ! has_marker "$f"; then
				missing_spec=$((missing_spec + 1))
			elif [ -n "$(marker_error "$(marker_value "$f")")" ]; then
				bad_spec=$((bad_spec + 1))
			fi
		done
		[ "$missing_spec" -eq 0 ] && [ "$bad_spec" -eq 0 ] && ok "全仓 $total_spec 个 main spec 的 domain marker 均合法"
		[ "$missing_spec" -gt 0 ] && warn "全仓 $total_spec 个 main spec 中 $missing_spec 个缺 domain marker（domain-history 会漏查）"
		[ "$bad_spec" -gt 0 ] && warn "全仓 $total_spec 个 main spec 中 $bad_spec 个 domain marker 非法（词表外/空值/超 3 域）"
	fi
}
check_spec_domains

echo ""
echo "=============================="
echo "  通过 $PASS / 失败 $FAIL / 警告 $WARN"
echo "=============================="
[ "$FAIL" -eq 0 ] && exit 0 || exit 1
