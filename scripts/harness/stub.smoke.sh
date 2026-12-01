#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export HOME="$tmp/home"
unset PI_HARNESS_PKG
fallback="$HOME/software/pi-harness"
chosen="$tmp/explicit package with spaces"
settings_pkg="$HOME/.pi/agent/packages/renamed harness"
settings="$HOME/.pi/agent/settings.json"
mkdir -p "$chosen/scripts/harness" "$settings_pkg" "$fallback" "$tmp/caller"
printf '%s\n' '{"name":"pi-harness"}' >"$settings_pkg/package.json"
printf '%s\n' '{"packages":[{"source":"packages/renamed harness"}]}' >"$settings"
cd "$tmp/caller"

# shellcheck source=/dev/null
source "$DIR/lib/pkg.sh"

passes=0
failures=0
check() {
	local label="$1"
	shift
	if "$@"; then
		printf '[OK] %s\n' "$label"
		passes=$((passes + 1))
	else
		printf '[FAIL] %s\n' "$label" >&2
		failures=$((failures + 1))
	fi
}

run() {
	rc=0
	"$@" >"$tmp/stdout" 2>"$tmp/stderr" || rc=$?
}

has_recovery_hint() {
	grep -Fq 'PI_HARNESS_PKG' "$tmp/stderr" && grep -Fq 'pi install <包目录>' "$tmp/stderr"
}

for name in gate-status change-scope archive-readiness; do
	fixture="$chosen/scripts/harness/$name.sh"
	printf '%s\n' '#!/usr/bin/env bash' \
		'printf "%s\0" "${0##*/}" "$PWD" "$@"' \
		'printf "%s\n" "fixture stderr" >&2' \
		'exit 37' >"$fixture"
	args=('two words' '' '--' '-x' $'two\nlines')
	printf '%s\0' "$name.sh" "$PWD" "${args[@]}" >"$tmp/expected.stdout"
	printf '%s\n' 'fixture stderr' >"$tmp/expected.stderr"
	run env PI_HARNESS_PKG="$chosen" bash "$DIR/$name.sh" "${args[@]}"
	check "$name: 脚本名、cwd 和所有参数原样透传" cmp -s "$tmp/expected.stdout" "$tmp/stdout"
	check "$name: stderr 独立且无额外输出" cmp -s "$tmp/expected.stderr" "$tmp/stderr"
	check "$name: 退出码原样透传" test "$rc" -eq 37
done

run pi_harness_pkg
check 'settings 本地目录优先于兜底（相对路径、包改名）' test "$rc:$(<"$tmp/stdout")" = "0:$settings_pkg"
check 'settings 本地目录命中不告警' test ! -s "$tmp/stderr"

for source in 'git:github.com/example/pi-harness@v0.1.0' 'npm:pi-harness@0.1.0'; do
	printf '{"packages":["%s"]}\n' "$source" >"$settings"
	run pi_harness_pkg
	check "$source: stdout 只含兜底路径" test "$rc:$(<"$tmp/stdout")" = "0:$fallback"
	check "$source: stderr 恰有一行" test "$(wc -l <"$tmp/stderr")" -eq 1
	check "$source: 告警指出设置源与兜底目录" grep -Fq "\"$source\"，转发桩无法定位安装目录；将改用 $fallback" "$tmp/stderr"
	check "$source: 告警提示版本不一致的修复方法" grep -Fq '版本不一致请设置 PI_HARNESS_PKG' "$tmp/stderr"
done

rm "$settings"
run pi_harness_pkg
check '未安装本地源时仍保留兜底' test "$rc:$(<"$tmp/stdout")" = "0:$fallback"
check '没有 git/npm 源时兜底不告警' test ! -s "$tmp/stderr"

for invalid in "$tmp/not-a-directory" "$tmp/missing" ''; do
	: >"$tmp/not-a-directory"
	run env PI_HARNESS_PKG="$invalid" bash "$DIR/change-scope.sh"
	check "无效覆盖（${invalid:-空}）不继续解析" test "$rc" -eq 1
	check '无效覆盖报错且给出修复提示' has_recovery_hint
done

rmdir "$fallback"
run bash "$DIR/archive-readiness.sh"
check '包不存在：桩失败，不启动 bash 读取不存在的脚本' test "$rc" -eq 1
check '包不存在：stdout 为空' test ! -s "$tmp/stdout"
check '包不存在：stderr 指明兜底目录及两个修复入口' has_recovery_hint
check '包不存在：不泄漏 bash 的路径错误' grep -Fq "兜底目录不存在：$fallback" "$tmp/stderr"

printf '\n通过 %s / 失败 %s\n' "$passes" "$failures"
[ "$failures" -eq 0 ]
