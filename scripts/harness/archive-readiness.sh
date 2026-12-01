#!/usr/bin/env bash
# archive-readiness.sh — 归档就绪聚合自查（harden-archive-readiness 引入）
#
# 用法：bash scripts/harness/archive-readiness.sh <change>
#   <change> 为 change 名（kebab-case）；容忍 openspec/changes/<name> 前缀路径（剥离）
#   --script <name.sh> <已解析路径> 可重复，优先于 --scripts-dir <dir> 和 harness.scripts。
#   --package-root <dir> 指定包根（入口在 repo 而其他钩子来自包时使用）。
# 缺省 = 外置前的字面量 scripts/harness，来源 repo。
#
# 与 spec-gate 归档门禁同口径的七项 block 检查聚合自查——七项各自调用门禁同一批
# 脚本（单一事实源，不另立判定）：
#   ① doc-impact verify   ② check-standards   ③ check-tasks-tail
#   ④ review-trace（add-review-trace-gate：review.md 建账或 proposal 头部 waived 声明）
#   ⑤ UI 验收痕迹对账（add-ui-verification-trace-gate：ui-verification/ 实物对账，
#      判定单一事实源 ui-verification-trace.sh，与门禁检查⑥' 同源）
#   ⑧ diagrams marker 与图/理由一致性（change-diagram-convention：二值 marker + 两档都需理由
#      + full 需 design-diagram.md 且含 mermaid 块；不判图类型/语法/理由成立性；legacy 不追溯）
#   ⑥ 约束文档读取对账（stage-driven-constraint-injection D6：声明域的 flow 文档是否在
#      实现期内被 read 过，判定单一事实源 constraint-read-trace.sh，与门禁检查⑦' 同源）
# 逐项输出 ✓/✗，红项透传该脚本输出尾部 20 行（与门禁 runScript 的 tail 口径一致）。
# 另顺带 ⑦ human-feedback 处置对账（add-change-lifecycle-retro 8.4）：调用
# feedback.sh verify 透传结果语义——未处置/状态不明反馈条目 → ⚠ 提醒行，
# 不计入 fails、不影响退出码（提醒层，区别于七项硬检查，不进 spec-gate 硬门禁）。
# 只读判定：不修改仓库文件、不执行测试或编译命令。
#
# 退出码：0 九项全绿；1 存在红项；2 用法错误或 change 目录不存在（⑦ 恒不影响）。
# 测试缝：ARCHIVE_READINESS_BIN_DIR 指向含同名脚本的目录时从该目录解析（七项硬检查 + feedback.sh）
# （仅 smoke 注入用，判定逻辑与真实脚本零差异）；ARCHIVE_READINESS_CHANGES_DIR
# 替换 changes 目录位置（smoke fixture 注入用，缺省 openspec/changes）。
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
source "$SCRIPT_DIR/lib/config.sh"
REPO_ROOT="$(cfg_repo_root "$SCRIPT_DIR")"
cd "$REPO_ROOT" || exit 2
SELF="$SCRIPT_DIR/${BASH_SOURCE[0]##*/}"
DEFAULT_SCRIPTS_DIR=scripts/harness
BIN_DIR="${ARCHIVE_READINESS_BIN_DIR:-}"
PACKAGE_ROOT=""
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
	--scripts-dir | --package-root)
		[ "$#" -ge 2 ] && [ -n "$2" ] || { echo "$1 需要一个目录参数" >&2; exit 2; }
		if [ "$1" = --scripts-dir ]; then BIN_DIR="$2"; else PACKAGE_ROOT="$2"; fi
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

SCRIPTS_CONFIG="$(cfg_value .pi/project.json harness.scripts '{}')"

resolve_script() {
	local script="$1" path
	if [ -n "${script_argv[$script]:-}" ]; then
		path="${script_argv[$script]}"
	elif [ -n "$BIN_DIR" ]; then
		path="$BIN_DIR/$script"
	elif [ "$SCRIPTS_CONFIG" = '{}' ]; then
		path="$DEFAULT_SCRIPTS_DIR/$script"
	else
		path="$(node -e '
			const [name, raw, repo, self, explicitPackage, defaultRoot] = process.argv.slice(1);
			const fs = require("node:fs"), p = require("node:path");
			const obj = v => v != null && typeof v === "object" && !Array.isArray(v);
			const fail = message => { console.log(message); process.exit(1); };
			const config = JSON.parse(raw);
			function rel(v) {
				if (typeof v !== "string" || !v || /[^\p{L}\p{M}\p{N}_.\/-]/u.test(v) ||
					v.startsWith("/") || v.split("/").includes("..")) return null;
				return v.split("/").filter(s => s && s !== ".").join("/");
			}
			function entry(hook) {
				if (!obj(config) || (config.overrides !== undefined && !obj(config.overrides))) return null;
				if (config.overrides && Object.hasOwn(config.overrides, hook)) {
					const v = config.overrides[hook];
					return obj(v) ? { from: v.from, path: rel(v.script) } : null;
				}
				const root = rel(Object.hasOwn(config, "root") ? config.root : defaultRoot);
				return { from: Object.hasOwn(config, "from") ? config.from : "repo",
					path: root === null ? null : p.join(root, hook) };
			}
			const e = entry(name);
			if (!e?.path || !["repo", "package"].includes(e.from)) fail(`脚本路径非法：${name}`);
			if (e.from === "repo") { console.log(p.join(repo, e.path)); process.exit(0); }
			const own = entry("archive-readiness.sh");
			const suffix = `/${own?.path}`;
			const inferred = own?.from === "package" && self.endsWith(suffix) ? self.slice(0, -suffix.length) : "";
			const pkg = explicitPackage ? p.resolve(repo, explicitPackage) : inferred !== repo ? inferred : "";
			if (!pkg) fail(`无法确定扩展包根：${name}（可传 --package-root 或 --script）`);
			const candidate = p.join(pkg, e.path);
			let real, base;
			try { base = fs.realpathSync(pkg); real = fs.realpathSync(candidate); }
			catch { fail(`脚本缺失：${candidate}`); }
			const r = p.relative(base, real);
			if (!r || p.isAbsolute(r) || r === ".." || r.startsWith(`..${p.sep}`)) fail(`脚本逃出扩展包根：${candidate}`);
			console.log(real);
		' -- "$script" "$SCRIPTS_CONFIG" "$REPO_ROOT" "$SELF" "$PACKAGE_ROOT" "$DEFAULT_SCRIPTS_DIR" 2>/dev/null)" || {
			printf '%s\n' "${path:-脚本路径非法：$script}"
			return 1
		}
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

echo "归档就绪自查：$CHANGE_DIR（与 spec-gate 归档门禁同口径九项）"
echo ""

run_item "① doc-impact verify" doc-impact.sh verify "$CHANGE_DIR"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

run_item "② check-standards" check-standards.sh --change "$name"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

run_item "③ tasks.md 尾三节 + doc-impact 声明" check-tasks-tail.sh "$CHANGE_DIR"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

run_item "④ review-trace 痕迹对账" review-trace.sh "$CHANGE_DIR"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

run_item "⑤ UI 验收痕迹对账" ui-verification-trace.sh "$CHANGE_DIR"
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
run_item "⑨ 原型危险操作二次确认" ui-prototype-check.sh "$CHANGE_DIR"
[ "$item_rc" -ne 0 ] && fails=$((fails + 1))

echo ""
if [ "$fails" -eq 0 ]; then
	if [ "$fb_skipped" -eq 1 ]; then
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
