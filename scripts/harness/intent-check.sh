#!/usr/bin/env bash
# intent-check.sh — 用户意图四相位只读检查（add-intent-pin-checkpoints 3.1，design D5/D6）
# 规则唯一实现是 .pi/extensions/lib/intent.ts；本入口只校验参数、惰性 bundle 并转译结果。
# 用法：bash scripts/harness/intent-check.sh <changeDir> --phase propose|apply|chain|archive [--strict]
# 退出：0 通过（含 legacy 提醒）；1 拦截；2 无法判定（参数 / 目录 / 日期 / bundle 故障）。
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

usage() {
	cat <<'EOF'
用法：bash scripts/harness/intent-check.sh <changeDir> --phase propose|apply|chain|archive [--strict]
  changeDir  已建成的 change 目录（相对路径按调用方当前目录解释）
  --phase    propose | apply | chain | archive
  --strict   忽略 legacy 降级
退出码：0 通过（含 legacy 提醒）；1 拦截；2 无法判定
EOF
}

fail() {
	echo "无法判定：$1" >&2
	echo "修法：$2" >&2
	exit 2
}

change_dir=""
phase=""
strict=0
while [ "$#" -gt 0 ]; do
	case "$1" in
		--phase)
			[ "$#" -ge 2 ] || fail "--phase 缺少取值" "把 --phase 改成 propose | apply | chain | archive"
			[ -z "$phase" ] || fail "--phase 重复" "只传一次 --phase"
			phase="$2"
			shift 2
			;;
		--strict)
			[ "$strict" -eq 0 ] || fail "--strict 重复" "只传一次 --strict"
			strict=1
			shift
			;;
		--help|-h)
			usage
			exit 0
			;;
		-*)
			fail "未知参数：$1" "按用法传入 <changeDir> --phase <相位> [--strict]"
			;;
		*)
			[ -z "$change_dir" ] || fail "changeDir 重复：$1" "只传一个 change 目录"
			change_dir="$1"
			shift
			;;
	esac
done
case "$phase" in
	propose|apply|chain|archive) ;;
	"") fail "缺少 --phase" "补上 --phase propose | apply | chain | archive" ;;
	*) fail "未知 phase：$phase" "把 --phase 改成 propose | apply | chain | archive" ;;
esac
[ -n "$change_dir" ] || fail "缺少 changeDir" "传入已建成的 openspec/changes/<name> 目录"
[ -d "$change_dir" ] || fail "目录不可用：$change_dir" "指向已建成的 openspec/changes/<name> 目录"
change_dir="$(cd "$change_dir" && pwd)" || fail "目录不可读取：$change_dir" "修正目录权限或改用可读目录"

TMP="$(mktemp -d)" || fail "无法创建临时目录" "检查 TMPDIR 权限与磁盘空间"
trap 'rm -rf "$TMP"' EXIT

# 与 constraint-digest.sh 同手法：离线优先解析 esbuild，临时目录惰性 bundle，失败非零退出。
ESBUILD_ARGS=()
resolve_esbuild() {
	if [ "${#ESBUILD_ARGS[@]}" -gt 0 ]; then return 0; fi
	if command -v esbuild >/dev/null 2>&1; then ESBUILD_ARGS=(esbuild); return 0; fi
	if [ -x "$REPO_ROOT/node_modules/.bin/esbuild" ]; then
		ESBUILD_ARGS=("$REPO_ROOT/node_modules/.bin/esbuild")
		return 0
	fi
	if npx --no-install esbuild --version >/dev/null 2>&1; then ESBUILD_ARGS=(npx --no-install esbuild); return 0; fi
	ESBUILD_ARGS=(npx -y esbuild)
}
resolve_esbuild
if ! "${ESBUILD_ARGS[@]}" "$REPO_ROOT/.pi/extensions/lib/intent.ts" "$REPO_ROOT/.pi/extensions/lib/project-profile.ts" \
	--bundle --platform=node --format=cjs --outdir="$TMP/bundle" --outbase="$REPO_ROOT/.pi/extensions/lib" \
	>"$TMP/esbuild.log" 2>&1; then
	echo "无法判定：esbuild bundle 失败（$(head -n 1 "$TMP/esbuild.log" 2>/dev/null)）" >&2
	echo "修法：修复 lib/intent.ts / lib/project-profile.ts 或本机 esbuild；禁止回退脚本自带正则。" >&2
	exit 2
fi

node -e '
const { checkIntent } = require(process.argv[1]);
const { resolveIntentGateDates } = require(process.argv[2]);
const [changeDir, phase, strictArg] = process.argv.slice(3);
try {
	const dates = resolveIntentGateDates(changeDir);
	if (dates.invalidIntentGate) {
		console.error("无法判定：.pi/project.json 的 intentGate 或 intentGate.cutoverDate 形状非法");
		console.error("修法：把 intentGate.cutoverDate 写成 YYYY-MM-DD，或删除该节停用意图门禁");
		process.exit(2);
	}
	const result = checkIntent({
		changeDir, phase, strict: strictArg === "1",
		...(dates.cutoverDate === null ? {} : { cutoverDate: dates.cutoverDate, createdDate: dates.createdDate ?? undefined }),
	});
	if (result.code === 2) {
		for (const r of result.results) {
			console.error(`[${r.phase}] ${r.code}：${r.detail}`);
			console.error(`  修法：${r.fix}`);
		}
		process.exit(2);
	}
	if (result.results.length === 0) console.log(`✓ ${phase} 通过（0 项检查）`);
	for (const r of result.results) {
		console.log(`[${r.phase}] ${r.code}：${r.detail}`);
		console.log(`  修法：${r.fix}`);
	}
	process.exit(result.code);
} catch (error) {
	console.error(`无法判定：${error.message}`);
	console.error("  修法：检查 change 目录、项目配置与日期解析依赖");
	process.exit(2);
}
' "$TMP/bundle/intent.js" "$TMP/bundle/project-profile.js" "$change_dir" "$phase" "$strict"
