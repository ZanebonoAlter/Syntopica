#!/usr/bin/env bash
# check-standards.sh 参数范围冒烟：以独立最小 fixture 覆盖 F 段，绝不读取主工作区 active changes。
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SOURCE="$REPO_ROOT/scripts/harness/check-standards.sh"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/check-standards-smoke.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

pass=0
fail=0
ok() { printf '  [OK] %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf '  [FAIL] %s\n' "$1" >&2; fail=$((fail + 1)); }
run_capture() {
	local label="$1" expected="$2"
	shift 2
	local output rc
	set +e
	output="$(cd "$TMP" && "$@" 2>&1)"
	rc=$?
	set -e
	if [ "$expected" = "zero" ] && [ "$rc" -eq 0 ]; then
		ok "$label"
	elif [ "$expected" = "nonzero" ] && [ "$rc" -ne 0 ]; then
		ok "$label"
	else
		bad "$label（exit $rc，输出：$output）"
	fi
	RUN_OUTPUT="$output"
}

mkdir -p "$TMP/scripts/harness" "$TMP/openspec/changes" \
	"$TMP/docs/reference/standard/frontend" \
	"$TMP/docs/reference/standard/backend" \
	"$TMP/docs/reference/standard/shared" \
	"$TMP/docs/reference/flow" "$TMP/docs/reference/architecture" \
	"$TMP/backend-go/internal/models" "$TMP/front/app/assets/css"
cp "$SOURCE" "$TMP/scripts/harness/check-standards.sh"
mkdir -p "$TMP/scripts/harness/lib"
cp "$REPO_ROOT/scripts/harness/lib/config.sh" "$TMP/scripts/harness/lib/"
chmod +x "$TMP/scripts/harness/check-standards.sh"

# A/D/G 所需最小文档结构；AGENTS.md 聚合文件名，避免 fixture 受真实仓库状态影响。
for f in \
	docs/reference/standard/README.md \
	docs/reference/standard/frontend/theming.md \
	docs/reference/standard/frontend/code-style.md \
	docs/reference/standard/frontend/lint.md \
	docs/reference/standard/frontend/testing.md \
	docs/reference/standard/backend/package-layout.md \
	docs/reference/standard/backend/code-style.md \
	docs/reference/standard/backend/lint.md \
	docs/reference/standard/backend/testing.md \
	docs/reference/standard/shared/commit-pr.md \
	docs/reference/flow/README.md \
	docs/reference/flow/reading.md \
	docs/reference/flow/content-enrichment.md \
	docs/reference/flow/ai-summary.md \
	docs/reference/flow/daily-report.md \
	docs/reference/flow/topic-graph.md \
	docs/reference/flow/semantic-board.md \
	docs/reference/flow/scheduler.md \
	docs/reference/flow/data-enrichment.md \
	docs/reference/architecture/map.md \
	front/eslint.config.js backend-go/.golangci.yml; do
	mkdir -p "$TMP/$(dirname "$f")"
	: >"$TMP/$f"
done
for flow in "$TMP"/docs/reference/flow/*.md; do
	[ "$(basename "$flow")" = "README.md" ] && continue
	printf '%s\n' \
		'## 需求说明' '## 链路设计' '## 业务约束与不变量' '## 代码入口' '## 变更溯源' \
		>"$flow"
done
printf '%s\n' \
	'--raw-fixture: 0;' '--color-fixture: 0;' '[data-theme="editorial"] {}' '[data-theme="dark"] {}' \
	>"$TMP/front/app/assets/css/main.css"
printf '%s\n' 'theming.md code-style.md lint.md testing.md package-layout.md commit-pr.md' >"$TMP/AGENTS.md"
for domain in admin dataenrichment reader tagmanagement topicgraph discovery; do
	mkdir -p "$TMP/backend-go/internal/$domain/handler"
done
# Flow slugs differ from Go package names; keep the mapping explicit in fixture docs.
for mapping in ai-summary:admin data-enrichment:dataenrichment reading:reader semantic-board:tagmanagement topic-graph:topicgraph; do
	printf '<!-- doc-impact-applies: backend-go/internal/%s/ -->\n' "${mapping#*:}" >>"$TMP/docs/reference/flow/${mapping%%:*}.md"
done
printf '<!-- doc-impact-applies: backend-go/internal/discovery/ -->\n' >"$TMP/docs/reference/flow/discovery.md"
for d in "$TMP/docs/reference/flow"/{content-enrichment,daily-report,scheduler}.md; do
	printf '%s\n' '<!-- doc-impact-applies: backend-go/internal/admin/ -->' >>"$d"
done
printf '%s\n' '## 需求说明' '## 链路设计' '## 业务约束与不变量' '## 代码入口' '## 变更溯源' >>"$TMP/docs/reference/flow/discovery.md"
for model in ai_models.go topic_graph.go semantic_label.go; do
	: >"$TMP/backend-go/internal/models/$model"
done

# I 段专用最小主 spec fixture：openspec validate --specs 需「≥1 项且零失败」才判通过
# （0 项 = 没校验到任何东西 = FAIL，防假绿）。fixture 早先只有 openspec/changes，
# 故 I 段引入后本 smoke 必失败——非被测逻辑问题，是 fixture 缺位。
mkdir -p "$TMP/openspec/specs/fixture-cap"
cat >"$TMP/openspec/specs/fixture-cap/spec.md" <<'SPEC'
# fixture-cap Specification

## Purpose

Fixture capability exercising check-standards I section inside this smoke.

## Requirements

### Requirement: fixture requirement

The fixture SHALL validate with zero failures.

#### Scenario: fixture scenario

- **WHEN** the smoke runs
- **THEN** this spec validates
SPEC

# F 段专用可控替身：以 change basename 决定 verify 成败。
cat >"$TMP/scripts/harness/doc-impact.sh" <<'EOF'
#!/usr/bin/env bash
set -eu
[ "${1:-}" = "verify" ] || exit 2
case "$(basename "${2:-}")" in
  *-fail) echo "fixture doc-impact failure: $(basename "$2")" >&2; exit 1 ;;
  *) exit 0 ;;
esac
EOF
chmod +x "$TMP/scripts/harness/doc-impact.sh"
for name in target-pass unrelated-fail target-fail; do
	mkdir -p "$TMP/openspec/changes/$name"
	printf '%s\n' '<!-- doc-impact: none(fixture) -->' >"$TMP/openspec/changes/$name/tasks.md"
done

# 无参必须仍遍历全部 active change，因此 unrelated-fail 令 F 段失败。
run_capture '无参：全仓 F 段仍会报告无关 change 失败' nonzero bash scripts/harness/check-standards.sh
[[ "$RUN_OUTPUT" == *'doc-impact 失败 unrelated-fail'* ]] || bad '无参输出包含 unrelated-fail 的 F 段失败'

# 带参数只选目标 F 段，不应被 unrelated-fail 阻断。
run_capture '--change：目标通过时忽略无关 change F 段失败' zero bash scripts/harness/check-standards.sh --change target-pass
[[ "$RUN_OUTPUT" == *'doc-impact 通过 target-pass'* && "$RUN_OUTPUT" != *unrelated-fail* ]] \
	&& ok '--change 输出仅包含目标 F 段结果' \
	|| bad '--change F 段未严格限定到目标'

run_capture '--change：目标自身 doc-impact 失败仍失败' nonzero bash scripts/harness/check-standards.sh --change target-fail
[[ "$RUN_OUTPUT" == *'doc-impact 失败 target-fail'* ]] \
	&& ok '目标自身失败原因可见' \
	|| bad '目标自身失败原因缺失'

for invocation in \
	'--change not-exist' \
	'--change' \
	'--unknown' \
	'--change nested/name'; do
	# shellcheck disable=SC2086 # fixture invocation 固定，故意覆盖缺参/非法参。
	run_capture "非法参数：$invocation 明确失败" nonzero bash scripts/harness/check-standards.sh $invocation
	[[ "$RUN_OUTPUT" == *'错误'* || "$RUN_OUTPUT" == *'不存在'* ]] \
		&& ok "非法参数：$invocation 输出中文错误" \
		|| bad "非法参数：$invocation 未输出中文错误"
done

# E 段宽限期用例（fix-doc-impact-misattribution D5）：构造 archive fixture，
# --change target-pass 隔离 F 段，单独观察 E 段溯源判定。
ARCHIVE="$TMP/openspec/changes/archive"
mkdir -p "$ARCHIVE"
within=$(date -d '-1 day' +%F)
overdue=$(date -d '-10 day' +%F)
mkdir -p "$ARCHIVE/${within}-grace-legacy" \
	"$ARCHIVE/${overdue}-traced-legacy" "$ARCHIVE/${overdue}-exempt-legacy"
: >"$ARCHIVE/${within}-grace-legacy/tasks.md"
: >"$ARCHIVE/${overdue}-traced-legacy/tasks.md"
printf '%s\n' '无 flow 影响' >"$ARCHIVE/${overdue}-exempt-legacy/tasks.md"
# traced：被 flow 文档变更溯源表引用（fixture flow 文档已含「## 变更溯源」节）
printf '%s\n' "- [${overdue}-traced-legacy](../openspec/changes/archive/${overdue}-traced-legacy/)" \
	>>"$TMP/docs/reference/flow/reading.md"

# 阶段 1：只放不该 FAIL 的三个（宽限内/已溯源/无 flow 豁免）→ 整体应 zero
run_capture 'E 段宽限：宽限期内未溯源不 FAIL' zero bash scripts/harness/check-standards.sh --change target-pass
[[ "$RUN_OUTPUT" != *"未溯源 ${within}-grace-legacy"* ]] \
	&& ok 'E 段宽限期内 change 不输出未溯源' \
	|| bad 'E 段宽限期内 change 被误报未溯源'
[[ "$RUN_OUTPUT" != *"未溯源 ${overdue}-traced-legacy"* ]] \
	&& ok 'E 段已溯源 change 不误报' \
	|| bad 'E 段已溯源 change 被误报'
[[ "$RUN_OUTPUT" == *'豁免溯源'*"$overdue-exempt"* ]] \
	&& ok 'E 段无 flow 影响豁免语义保持' \
	|| bad 'E 段无 flow 影响豁免失效'

# 阶段 2：加入超期未溯源 change → 整体 nonzero 且指向该 change
mkdir -p "$ARCHIVE/${overdue}-overdue-legacy"
: >"$ARCHIVE/${overdue}-overdue-legacy/tasks.md"
run_capture 'E 段宽限：超期未溯源仍 FAIL' nonzero bash scripts/harness/check-standards.sh --change target-pass
[[ "$RUN_OUTPUT" == *"未溯源 ${overdue}-overdue-legacy"* ]] \
	&& ok 'E 段超期未溯源输出包含该 change 名' \
	|| bad 'E 段超期未溯源 FAIL 缺失该 change 名'

rm -rf "$ARCHIVE/${overdue}-overdue-legacy"
git -C "$TMP" init -q
mkdir -p "$TMP/.pi" "$TMP/handbook/flow" "$TMP/backend-go/internal/novel/handler"
printf '%s\n' '{"domainDir":"handbook/flow"}' >"$TMP/.pi/constraint-injection.json"
printf '<!-- doc-impact-applies: backend-go/internal/discovery/, backend-go/internal/novel/ -->\n' >"$TMP/handbook/flow/business-slug.md"
: >"$TMP/handbook/flow/README.md"
run_capture 'B 段使用配置目录和文档映射' zero bash scripts/harness/check-standards.sh --change target-pass
standards_pkgs="$(printf '%s\n' "$RUN_OUTPUT" | sed -nE 's/.*\[OK\] +([^/]+)\/handler\/ 存在$/\1/p' | sort)"
impact_pkgs="$(
	cd "$TMP"
	for pkg in discovery novel reader; do
		mkdir -p "backend-go/internal/$pkg/service"
		file="backend-go/internal/$pkg/service/x.go"
		: >"$file"
		impact_out="$(bash "$REPO_ROOT/scripts/harness/doc-impact.sh" suggest --change target-pass)"
		if [[ "$impact_out" == *'[x] flow'*"$file"* ]]; then printf '%s\n' "$pkg"; fi
		rm "$file"
	done
)"
[ "$standards_pkgs" = $'discovery\nnovel' ] && [ "$impact_pkgs" = "$standards_pkgs" ] \
	&& ok '同仓 check-standards 和 doc-impact 命中同一 Go 域集合' \
	|| bad "域列表不一致：B=[$standards_pkgs] flow=[$impact_pkgs]"
rm -r "$TMP/backend-go/internal/novel"
run_capture '文档仍登记 novel 时删除 Go 包仍失败' nonzero bash scripts/harness/check-standards.sh --change target-pass
[[ "$RUN_OUTPUT" == *'白名单 domain novel 目录不存在'* ]] || bad 'B 段漏报已删除的文档注册包'

printf '\ncheck-standards smoke：通过 %d / 失败 %d\n' "$pass" "$fail"
[ "$fail" -eq 0 ] && printf 'SMOKE OK\n'
[ "$fail" -eq 0 ]
