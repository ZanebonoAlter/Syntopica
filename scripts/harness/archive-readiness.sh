#!/usr/bin/env bash
# archive-readiness.sh — 归档就绪聚合自查（harden-archive-readiness 引入）
#
# 用法：bash scripts/harness/archive-readiness.sh <change>
#   <change> 为 change 名（kebab-case）；容忍 openspec/changes/<name> 前缀路径（剥离）
#   --script <name.sh> <已解析路径> 可重复，优先于 --scripts-dir <dir> 和配置缺省。
#   --schema <name> 透传给三个 UI 脚本；缺省从 openspec/config.yaml 推导。
# 缺省脚本目录 = lib/config.sh 读取 harness.scripts.root，读不到时回落 scripts/harness。
# 本脚本不重复规范化/包根逃逸判断；扩展应先传 --script。
#
# 与 spec-gate 归档门禁同口径的聚合自查——硬检查各自调用门禁同一批
# 脚本（单一事实源，不另立判定）：
#   ① doc-impact verify   ② check-standards   ③ check-tasks-tail
#   ④ review-trace（add-review-trace-gate：review.md 建账或 proposal 头部 waived 声明）
#   ⑤ UI 验收痕迹对账（add-ui-verification-trace-gate：ui-verification/ 实物对账，
#      判定单一事实源 ui-verification-trace.sh，与门禁检查⑥' 同源）
#   ⑧ diagrams marker 与图/理由一致性（change-diagram-convention：二值 marker + 两档都需理由
#      + full 需 design-diagram.md 且含 mermaid 块；不判图类型/语法/理由成立性；legacy 不追溯）
#   ⑥ 约束文档读取对账（stage-driven-constraint-injection D6：声明域的 flow 文档是否在
#      实现期内被 read 过，判定单一事实源 constraint-read-trace.sh，与门禁检查⑦' 同源）
#   ⑩ 目标对账（intent-check.sh 的 propose 与 archive；legacy 只提醒）
# 逐项输出 ✓/✗，旧检查红项透传输出尾部 20 行；目标对账保留两个 phase 的诊断与修法。
# 另顺带 ⑦ human-feedback 处置对账（add-change-lifecycle-retro 8.4）：调用
# feedback.sh verify 透传结果语义——未处置/状态不明反馈条目 → ⚠ 提醒行，
# 不计入 fails、不影响退出码（提醒层，不进 spec-gate 硬门禁）。
# 只读判定：不修改仓库文件、不执行测试。
#
# 退出码：0 无红项；1 存在红项（含⑩脚本不可用或无法判定）；2 用法错误、change 目录或 schema 不可用。
# ⑦反馈提醒与⑩的 legacy 提醒均不计入红项。
# 测试缝：ARCHIVE_READINESS_BIN_DIR 指向含同名脚本的目录时从该目录解析
# （仅 smoke 注入用，判定逻辑与真实脚本零差异）；ARCHIVE_READINESS_CHANGES_DIR
# 替换 changes 目录位置（smoke fixture 注入用，缺省 openspec/changes）。
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
source "$SCRIPT_DIR/lib/config.sh"
REPO_ROOT="$(cfg_repo_root)"
cd "$REPO_ROOT" || exit 2
DEFAULT_SCRIPTS_DIR="$(cfg_repo_dir "$(cfg_value .pi/project.json harness.scripts.root scripts/harness)" || printf '%s' scripts/harness)"
BIN_DIR="${ARCHIVE_READINESS_BIN_DIR:-}"
SCHEMA=""
name=""
declare -A script_argv=()
while [ "$#" -gt 0 ]; do
	case "$1" in
	--script)
		if [ "$#" -lt 3 ] || ! [[ "$2" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*\.sh$ ]] || [ -z "$3" ]; then
			echo '用法: --script <name.sh> <已解析路径>' >&2
			exit 2
		fi
		script_argv["$2"]="$3"
		shift 3 ;;
	--scripts-dir)
		[ "$#" -ge 2 ] && [ -n "$2" ] || { echo "$1 需要一个目录参数" >&2; exit 2; }
		BIN_DIR="$2"
		shift 2 ;;
	--schema)
		[ "$#" -ge 2 ] && [ -n "$2" ] || { echo "$1 需要一个 schema 参数" >&2; exit 2; }
		SCHEMA="$2"
		shift 2 ;;
	*)
		if [ -n "$name" ] || [[ "$1" = --* ]]; then echo "未知参数: $1" >&2; exit 2; fi
		name="$1"
		shift ;;
	esac
done
if [ -z "$name" ]; then
	echo "用法: bash scripts/harness/archive-readiness.sh <change>  （如 my-change）"
	echo "在 openspec archive 之前先跑本脚本自查，全绿（退出码 0）再归档。"
	exit 2
fi
name="${name#openspec/changes/}"
if ! [[ "$name" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
	echo "✗ 非法 change 名: $name（须为 kebab-case 形态）"
	exit 2
fi
CHANGE_DIR="${ARCHIVE_READINESS_CHANGES_DIR:-openspec/changes}/$name"
# 测试缝注入绝对路径时不与 REPO_ROOT 拼接（否则 /repo/tmp/... 双重前缀恒不存在）
if [[ "$CHANGE_DIR" = /* ]]; then
	CHANGE_ABS="$CHANGE_DIR"
else
	CHANGE_ABS="$REPO_ROOT/$CHANGE_DIR"
fi
if [ ! -d "$CHANGE_ABS" ]; then
	echo "✗ change 目录不存在: $CHANGE_DIR"
	exit 2
fi

if [ -z "$SCHEMA" ]; then
	SCHEMA="$(cfg_workflow_schema openspec/config.yaml)"
fi
if [ -z "$SCHEMA" ]; then
	printf '✗ 无法从 openspec/config.yaml 读取 schema；请显式传 --schema <name>。\n' >&2
	exit 2
fi

resolve_script() {
	local script="$1" path
	if [ -n "${script_argv[$script]:-}" ]; then
		path="${script_argv[$script]}"
	elif [ -n "$BIN_DIR" ]; then
		path="$BIN_DIR/$script"
	else
		path="$DEFAULT_SCRIPTS_DIR/$script"
	fi
	[[ "$path" = /* ]] || path="$REPO_ROOT/$path"
	if [ ! -f "$path" ] || [ ! -r "$path" ]; then
		printf '脚本缺失或不可读：%s\n' "$path"
		return 1
	fi
	printf '%s\n' "$path"
}

# ---------- 七项聚合（标题|脚本|参数…）。编号映射：本脚本 ⑤ = spec-gate 归档门禁检查⑥'
# ⑥ = 门禁检查⑦'（两套编号并存：本脚本 ⑦ 留给 human-feedback 提醒项并最后输出，
# UI 项与约束读取对账项依次为 ⑤⑥；spec-gate 侧 ⑥' 为 UI 验收 block 检查、⑦' 为
# 约束读取对账，⑤/⑤' 为 warn 级）----------

run_item() { # $1=检查名 $2=脚本名；余下为调用参数
	local label="$1" script="$2" path out rc
	shift 2
	if ! path="$(resolve_script "$script")"; then
		echo "✗ ${label}（$script）"
		echo "    $path；请检查 harness.scripts 配置或脚本是否缺失"
		item_rc=1
		return
	fi
	out="$(bash "$path" "$@" 2>&1)"
	rc=$?
	item_rc=$rc
	if [ "$rc" -eq 0 ]; then
		echo "✓ ${label}"
	else
		echo "✗ ${label}（exit ${rc}）"
		if [ -n "$out" ]; then
			printf '%s\n' "$out" | tail -n 20 | sed 's/^/    /'
		fi
	fi
}

fails=0

echo "归档就绪自查：$CHANGE_DIR（与 spec-gate 归档门禁同口径）"
echo ""

run_item "① doc-impact verify" doc-impact.sh verify "$CHANGE_DIR"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

run_item "② check-standards" check-standards.sh --change "$name"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

run_item "③ tasks.md 尾三节 + doc-impact 声明" check-tasks-tail.sh "$CHANGE_DIR" --schema "$SCHEMA"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

run_item "④ review-trace 痕迹对账" review-trace.sh "$CHANGE_DIR"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

run_item "⑤ UI 验收痕迹对账" ui-verification-trace.sh "$CHANGE_DIR" --schema "$SCHEMA"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

run_item "⑥ 约束文档读取对账" constraint-read-trace.sh "$CHANGE_DIR"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

# ---------- ⑦ human-feedback 处置对账（add-change-lifecycle-retro 8.4：提醒不阻断） ----------
# 顺带调用 feedback.sh verify 透传结果语义：未处置（待处理/处理中/状态不明）条目 →
# ⚠ 提醒 + 透传输出尾部 10 行；不计入 fails、不影响退出码（轻量对账，与 test-patrol
# 登记、doc-impact verify 同层的脚本级对账，不进 spec-gate 硬门禁）。
fb_remind=0
fb_skipped=0
if fb_path="$(resolve_script feedback.sh)"; then
	fb_out="$(bash "$fb_path" verify "$CHANGE_DIR" 2>&1)"
	fb_rc=$?
	if [ "$fb_rc" -eq 0 ]; then
		echo "✓ ⑦ human-feedback 处置对账"
	else
		fb_remind=1
		echo "⚠ ⑦ human-feedback 处置对账：存在未处置/状态不明反馈条目（提醒不阻断，不进 spec-gate 硬门禁）"
		if [ -n "$fb_out" ]; then
			printf '%s\n' "$fb_out" | tail -n 10 | sed 's/^/    /'
		fi
	fi
else
	fb_skipped=1
	echo "— ⑦ human-feedback 处置对账跳过（feedback.sh 未就绪：$fb_path；请检查 harness.scripts）"
fi

#   ⑨ 原型可操作性下限（ui-prototype-mechanics：EC-1–EC-4，major 档 + 有原型才查）
# ---------- ⑧ diagrams marker 与图/理由一致性（change-diagram-convention） ----------
# 编号 ⑧ 但放在 ⑦ 之后输出，保证终端顺序为 ①②③④⑤⑥⑦⑧ 连续；本项是 block 级。
run_item "⑧ diagrams marker 与图/理由一致性" diagrams-trace.sh "$CHANGE_DIR"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

# ---------- ⑨ 原型可操作性下限（ui-prototype-mechanics） ----------
# 只对 major 档 + 有 ui-prototype/ + 新 schema 的 change 生效；判定逻辑在脚本里，
# 与 spec-gate 检查⑨ 共用同一份（ISS-01 教训：判定分散必然漂）。
run_item "⑨ 原型危险操作二次确认" ui-prototype-check.sh "$CHANGE_DIR" --schema "$SCHEMA"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

# 有调用方传入的绝对路径时沿用 resolve_script；直接自查时由同一 hook resolver 读取仓库配置。
resolve_intent_hook() {
	[ -f "$REPO_ROOT/.pi/project.json" ] || return 3
	node --experimental-strip-types --disable-warning=ExperimentalWarning --input-type=module -e '
		import { readFileSync } from "node:fs";
		import { pathToFileURL } from "node:url";
		import { resolve } from "node:path";
		const [scriptDir, repoRoot, supplied] = process.argv.slice(1);
		let config;
		try { config = JSON.parse(readFileSync(resolve(repoRoot, ".pi/project.json"), "utf8")); }
		catch { console.error("无法读取 .pi/project.json"); process.exit(2); }
		if (config && typeof config === "object" && !Object.hasOwn(config, "intentGate")) process.exit(3);
		if (config?.intentGate && typeof config.intentGate === "object" && !Array.isArray(config.intentGate)
			&& !Object.hasOwn(config.intentGate, "cutoverDate")) process.exit(3);
		if (supplied) process.exit(0);
		const lib = (name) => pathToFileURL(resolve(scriptDir, "../../.pi/extensions/lib", name));
		const { getProjectProfile } = await import(lib("project-profile.ts"));
		const { resolveHookScript, describeHookScriptError } = await import(lib("hook-scripts.ts"));
		const result = resolveHookScript("intent-check.sh", { repoRoot, profile: getProjectProfile(repoRoot) });
		if (!result.ok) {
			console.error(describeHookScriptError(result));
			process.exit(1);
		}
		console.log(result.path);
	' -- "$SCRIPT_DIR" "$REPO_ROOT" "${script_argv[intent-check.sh]:-$BIN_DIR}" 2>&1
}

run_intent_item() {
	local label="⑩ 目标对账" hook rc phase out red=0 reminder=0
	local -a details=()
	hook="$(resolve_intent_hook)"
	rc=$?
	if [ "$rc" -eq 3 ]; then
		echo "— $label（未启用：未配置 intentGate.cutoverDate）"
		return 0
	fi
	intent_enabled=1
	if [ "$rc" -eq 0 ] && [ -z "$hook" ]; then
		hook="$(resolve_script intent-check.sh)"
		rc=$?
	fi
	if [ "$rc" -ne 0 ]; then
		if [ "$rc" -eq 2 ]; then
			echo "✗ $label：意图检查无法判定"
		else
			echo "✗ $label：intent 脚本不可用（intent-check.sh）"
		fi
		printf '%s\n' "$hook" | sed 's/^/    /'
		return 1
	fi

	for phase in propose archive; do
		out="$(bash "$hook" "$CHANGE_DIR" --phase "$phase" 2>&1)"
		rc=$?
		case "$rc" in
		0)
			if printf '%s\n' "$out" | grep -Eq "^\[$phase\] intent-legacy[:：]"; then
				reminder=1
				details+=("$out")
			fi ;;
		1) red=1; details+=("[$phase] 拦截（exit 1）" "$out") ;;
		126|127) red=1; details+=("[$phase] intent 脚本不可用（exit $rc）" "$out") ;;
		*) red=1; details+=("[$phase] 意图检查无法判定（exit $rc）" "$out") ;;
		esac
	done
	if [ "$red" -eq 1 ]; then
		echo "✗ $label"
	elif [ "$reminder" -eq 1 ]; then
		echo "⚠ $label：legacy 提醒（不阻断）"
	else
		echo "✓ $label"
	fi
	if [ "${#details[@]}" -gt 0 ]; then
		printf '%s\n' "${details[@]}" | sed 's/^/    /'
	fi
	return "$red"
}

intent_enabled=0
run_intent_item || fails=$((fails + 1))

echo ""
if [ "$fails" -eq 0 ]; then
	if [ "$intent_enabled" -eq 1 ]; then
		if [ "$fb_skipped" -eq 1 ]; then
			echo "✓ 无红项，⑦ 未对账；可以 openspec archive $name"
		else
			echo "✓ 无红项，可以 openspec archive $name（树上并发脏文件时门禁还会 warn 提醒，不阻断）"
		fi
	elif [ "$fb_skipped" -eq 1 ]; then
		echo "✓ 八项硬检查全绿，⑦ 未对账；可以 openspec archive $name"
	else
		echo "✓ 九项全绿，可以 openspec archive $name（树上并发脏文件时门禁还会 warn 提醒，不阻断）"
	fi
	if [ "$fb_remind" -eq 1 ]; then
		echo "⚠ 反馈对账提醒见上——转新 change 或更新条目状态后再归档更干净（不阻断）"
	fi
	exit 0
fi
echo "✗ ${fails} 项红——按上方各红项输出补齐后重跑本脚本，全绿再归档（勿补一项就试一次归档）"
exit 1
