#!/usr/bin/env bash
# change-scope.sh — 改动范围→最小验证命令判定（add-change-scope 引入，思路源自 deepseek-harness）
#
# 回答「这次改动该跑哪些测试」：收集改动文件（committed/staged/unstaged/untracked），
# 按目录自动发现的三档映射输出建议命令。只输出命令文本，不代替执行。
#
# 用法：
#   bash scripts/harness/change-scope.sh [--base <ref>] [--json] [--backend-root <dir>] [--frontend-root <dir>]
#   缺省 = 外置前的字面量 pnpm lint；stack 缺侧不猜项目旧根。
#     --base   base ref，默认 HEAD（工作区视角，匹配 turn_end「本轮编辑未提交」场景）
#     --json   机器可读输出 {base, paths[], targets[{cmd,tier,cwd}], notices[]}（配置化 quality-gate 消费；
#              targets 每项带显式 cwd，引擎不再依赖「声明 selector 的侧根恰等于目标 cwd」）
#
# 映射档位（design.md §决策3；domain 目录运行时发现，零白名单维护）：
#   domain    backend-go/internal/<domain>/**（internal/ 下除 app/models/platform 的目录）
#             → go test -short ./internal/<domain>/...（递归；-short 下 DB 集成测试自动
#               t.Skip，无需 Docker——摸底结论 2026-08-21 见 change tasks.md 1.1 备注）
#   platform  backend-go/internal/platform/<pkg>/**
#             → go vet ./...（测试面广，不自动 test；被谁 import 不可知，升级为全量 vet）
#   skeleton  backend-go/internal/{app,models}/** 或 backend-go/cmd/**
#             → go build ./... + go vet ./...（不自动 test）
#   依赖       backend-go/go.mod|go.sum → 提示全量 go test ./...（不自动执行）
#   frontend  front/**（非 .md）→ pnpm lint；typecheck/test:unit/build 不自动执行
#   非代码    docs/ *.md scripts/ .pi/ openspec/ → 无测试命令
#   未命中    其他路径 → 「无法判定，请手动选择」，绝不猜测（codegraph affected 误报教训）
#
# 与 doc-impact.sh 的关系：文件收集逻辑复制不共享（各自独立演进，~15 行重叠不值当抽库）。
# POSIX bash（Linux / macOS / WSL）可跑。退出码恒 0（判定器不评判改动好坏）。

set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/lib/config.sh"
REPO_ROOT="$(cfg_repo_root "$SCRIPT_DIR")"
cd "$REPO_ROOT" || exit 1
PROJECT_FILE=.pi/project.json

# ---------------------------------------------------------------------------
# 参数解析
# ---------------------------------------------------------------------------
BASE="HEAD"
JSON_MODE=0
while [ $# -gt 0 ]; do
	case "$1" in
	--base)
		BASE="${2:?--base 需要一个 ref 参数}"
		shift 2
		;;
	--json)
		JSON_MODE=1
		shift
		;;
	--backend-root | --frontend-root)
		[ "$#" -ge 2 ] || { echo "$1 需要一个根目录参数" >&2; exit 1; }
		if [ "$1" = --backend-root ]; then backend_arg="$2"; else frontend_arg="$2"; fi
		shift 2
		;;
	*)
		echo "未知参数: $1（支持 --base <ref> / --json）" >&2
		exit 1
		;;
	esac
done
BACKEND_ROOT="$(cfg_repo_dir "${backend_arg-$(cfg_value "$PROJECT_FILE" stack.backend.root '')}" stack || :)"
FRONTEND_ROOT="$(cfg_repo_dir "${frontend_arg-$(cfg_value "$PROJECT_FILE" stack.frontend.root '')}" stack || :)"

# ---------------------------------------------------------------------------
# 改动文件集合（复制自 doc-impact.sh changed_files，DrvFS/quotepath 处理同源）
#   core.checkStat=minimal：在慢速网络挂载（WSL DrvFS /mnt/*）上完整 stat 极慢（29s→2s）
#   core.quotepath=false：中文路径原样输出
# ---------------------------------------------------------------------------
collect_changed_files() {
	git -c core.checkStat=minimal -c core.quotepath=false diff --name-only "$BASE" 2>/dev/null
	git -c core.quotepath=false diff --cached --name-only 2>/dev/null
	git -c core.quotepath=false ls-files --others --exclude-standard 2>/dev/null
}

# 去重保序
mapfile -t PATHS < <(collect_changed_files | awk '!seen[$0]++')

# ---------------------------------------------------------------------------
# domain 目录自动发现：internal/ 下除 app/models/platform 外的目录
# （新增 domain 零维护；与 check-standards.sh B 段 DOMAIN_WHITELIST 结构约束互为兜底）
# ---------------------------------------------------------------------------
declare -a DOMAIN_DIRS=()
while IFS= read -r d; do
	DOMAIN_DIRS+=("$d")
done < <(if [ -n "$BACKEND_ROOT" ]; then ls "$BACKEND_ROOT/internal" 2>/dev/null | grep -vE '^(app|models|platform)$'; fi)

# ---------------------------------------------------------------------------
# 逐文件分类 → 聚合 targets / notices
# ---------------------------------------------------------------------------
declare -a TG_CMDS=() TG_TIERS=() NOTICES=()
SEEN_PLATFORM=0
SEEN_SKELETON=0
SEEN_FRONTEND=0
SEEN_DEPMOD=0

# tier → 仓库相对 cwd：JSON 的 targets[].cwd 与人类模式的 `cd <cwd>` 同源（migrate-syntopica-gate-to-config
# design D5：引擎按 target 显式 cwd 执行，不再依赖「声明 selector 的侧根恰等于目标 cwd」）
tier_cwd() {
	case "$1" in
	domain | platform | skeleton) printf '%s\n' "$BACKEND_ROOT" ;;
	frontend) printf '%s\n' "$FRONTEND_ROOT" ;;
	*) echo "" ;;
	esac
}

add_target() { # $1=cmd $2=tier（同 cmd 去重）
	local i
	for i in "${!TG_CMDS[@]}"; do
		[ "${TG_CMDS[$i]}" = "$1" ] && return
	done
	TG_CMDS+=("$1")
	TG_TIERS+=("$2")
}

add_notice() {
	local n
	for n in "${NOTICES[@]}"; do [ "$n" = "$1" ] && return; done
	NOTICES+=("$1")
}

[ -n "$BACKEND_ROOT" ] || add_notice '未配置 stack.backend.root，跳过该侧'
[ -n "$FRONTEND_ROOT" ] || add_notice '未配置 stack.frontend.root，跳过该侧'

for p in "${PATHS[@]}"; do
	# --- 非代码：产物目录、二进制/日志后缀，不产生测试命令也不告警 ---
	# （「无法判定」是防代码路径漏判的，不拿给二进制产物刷屏）
	case "$p" in
	*.md | docs/* | scripts/* | .pi/* | openspec/* | .agents/* | .gitignore | LICENSE) continue ;;
	artifacts/* | tests/* | data/*) continue ;;	esac
	case "$p" in
	*.wav | *.mp3 | *.mp4 | *.png | *.jpg | *.gif | *.webp | *.ttf | *.otf | *.woff2? | *.log | *.zip | *.srt | *.ass) continue ;;
	esac

	# --- 后端 ---
	if [[ "$p" == "$BACKEND_ROOT"/go.mod || "$p" == "$BACKEND_ROOT"/go.sum ]]; then
		SEEN_DEPMOD=1
		continue
	fi
	matched=0
	for d in "${DOMAIN_DIRS[@]}"; do
		if [[ "$p" == "$BACKEND_ROOT/internal/$d/"* ]]; then
			add_target "go test -short ./internal/$d/..." "domain"
			matched=1
			break
		fi
	done
	[ "$matched" = 1 ] && continue
	case "$p" in
	"$BACKEND_ROOT"/internal/platform/*)
		SEEN_PLATFORM=1
		;;
	"$BACKEND_ROOT"/internal/app/* | "$BACKEND_ROOT"/internal/models/* | "$BACKEND_ROOT"/cmd/*)
		SEEN_SKELETON=1
		;;
	"$BACKEND_ROOT"/*)
		# internal/ 下已删除、不再能自动发现的目录仍按 domain 档处理。
		if [[ "$p" == "$BACKEND_ROOT"/internal/*/* ]]; then
			d="${p#"$BACKEND_ROOT"/internal/}"
			add_target "go test -short ./internal/${d%%/*}/..." "domain"
		else
			add_notice "无法判定（后端非映射路径）: $p — 请手动选择验证命令"
		fi
		;;
	# --- 前端 ---
	"$FRONTEND_ROOT"/*)
		if [[ "$p" != *.md ]]; then SEEN_FRONTEND=1; fi
		;;
	*)
		# 布局不全时无法区分未知路径与未配置一侧；用缺侧说明代替逐路径告警。
		if [ -n "$BACKEND_ROOT" ] && [ -n "$FRONTEND_ROOT" ]; then
			add_notice "无法判定（未知路径）: $p — 请手动选择验证命令"
		fi
		;;
	esac
done

# 档位聚合命令
[ "$SEEN_PLATFORM" = 1 ] && add_target "go vet ./..." "platform"
[ "$SEEN_SKELETON" = 1 ] && {
	add_target "go build ./..." "skeleton"
	add_target "go vet ./..." "skeleton"
}
if [ "$SEEN_FRONTEND" = 1 ]; then
	commands="$(cfg_value "$PROJECT_FILE" qualityGate.sides.frontend.commands '[]')"
	label="$(node -p '
		const commands = JSON.parse(process.argv[1]);
		commands.find(c => c?.kind === "lint" && typeof c.label === "string" &&
			c.label && !/[\u0000-\u001f]/.test(c.label))?.label ?? "";
	' -- "$commands" 2>/dev/null)" || label=""
	add_target "${label:-pnpm lint}" "frontend"
fi
[ "$SEEN_DEPMOD" = 1 ] && add_notice "依赖变更（go.mod/go.sum）：建议全量 go test ./...（不自动执行）"
[ "$SEEN_FRONTEND" = 1 ] && add_notice "前端 typecheck/test:unit/build 不属本条门禁范围，留给人工与归档门禁"

# ---------------------------------------------------------------------------
# 输出
# ---------------------------------------------------------------------------
json_escape() { # 简单转义 \ 与 "
	sed 's/\\/\\\\/g; s/"/\\"/g' <<<"$1"
}

if [ "$JSON_MODE" = 1 ]; then
	# targets 数组：每个 target 带显式 cwd（配置化引擎 parseSelectorTargets 只认 targets 键）
	TARGETS_JSON=""
	for i in "${!TG_CMDS[@]}"; do
		[ "$i" -gt 0 ] && TARGETS_JSON+=","
		TARGETS_JSON+=$(printf '{"cmd":"%s","tier":"%s","cwd":"%s"}' \
			"$(json_escape "${TG_CMDS[$i]}")" "${TG_TIERS[$i]}" "$(tier_cwd "${TG_TIERS[$i]}")")
	done
	{
		printf '{"base":"%s","paths":[' "$(json_escape "$BASE")"
		for i in "${!PATHS[@]}"; do
			[ "$i" -gt 0 ] && printf ','
			printf '"%s"' "$(json_escape "${PATHS[$i]}")"
		done
		printf '],"targets":[%s],"notices":[' "$TARGETS_JSON"
		for i in "${!NOTICES[@]}"; do
			[ "$i" -gt 0 ] && printf ','
			printf '"%s"' "$(json_escape "${NOTICES[$i]}")"
		done
		printf ']}\n'
	} | tr -d '\n' # 单行输出，消费方 JSON.parse 友好
	echo
	exit 0
fi

# 人类可读输出
echo "改动范围（base=${BASE}，${#PATHS[@]} 个文件）："
if [ "${#PATHS[@]}" -eq 0 ]; then
	echo "  （无改动）"
fi
for p in "${PATHS[@]}"; do echo "  $p"; done
echo
echo "建议验证命令："
if [ "${#TG_CMDS[@]}" -eq 0 ]; then
	echo "  （无代码改动，无需测试命令）"
fi
for i in "${!TG_CMDS[@]}"; do
	printf '  [%-8s] cd %s && %s\n' "${TG_TIERS[$i]}" "$(tier_cwd "${TG_TIERS[$i]}")" "${TG_CMDS[$i]}"
done
if [ "${#NOTICES[@]}" -gt 0 ]; then
	echo
	echo "提示："
	for n in "${NOTICES[@]}"; do echo "  - $n"; done
fi
