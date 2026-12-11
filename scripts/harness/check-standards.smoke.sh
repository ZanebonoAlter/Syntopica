#!/usr/bin/env bash
# check-standards.sh 参数范围冒烟：以独立最小 fixture 覆盖 F 段，绝不读取主工作区 active changes。
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SOURCE="$REPO_ROOT/scripts/harness/check-standards.sh"
unset HARNESS_REPO_ROOT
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

mkdir -p "$TMP/.pi" "$TMP/scripts/harness" "$TMP/openspec/changes" \
	"$TMP/guide/standard/frontend" \
	"$TMP/guide/standard/backend" \
	"$TMP/guide/standard/shared" \
	"$TMP/guide/flow" "$TMP/guide/architecture" \
	"$TMP/svc/internal/models" "$TMP/web/app/assets/css"
cp "$SOURCE" "$TMP/scripts/harness/check-standards.sh"
mkdir -p "$TMP/scripts/harness/lib"
cp "$REPO_ROOT/scripts/harness/lib/config.sh" "$TMP/scripts/harness/lib/"
chmod +x "$TMP/scripts/harness/check-standards.sh"

# A/D/G 所需最小文档结构；AGENTS.md 聚合文件名，避免 fixture 受真实仓库状态影响。
for f in \
	guide/standard/README.md \
	guide/standard/frontend/theming.md \
	guide/standard/frontend/code-style.md \
	guide/standard/frontend/lint.md \
	guide/standard/frontend/testing.md \
	guide/standard/backend/package-layout.md \
	guide/standard/backend/code-style.md \
	guide/standard/backend/lint.md \
	guide/standard/backend/testing.md \
	guide/standard/shared/commit-pr.md \
	guide/flow/README.md \
	guide/flow/catalog.md \
	guide/flow/enrichment.md \
	guide/flow/summary.md \
	guide/flow/daily.md \
	guide/flow/graph.md \
	guide/flow/board.md \
	guide/flow/scheduler.md \
	guide/flow/delta.md \
	guide/architecture/map.md \
	web/eslint.config.js svc/.golangci.yml; do
	mkdir -p "$TMP/$(dirname "$f")"
	: >"$TMP/$f"
done
for flow in "$TMP"/guide/flow/*.md; do
	[ "$(basename "$flow")" = "README.md" ] && continue
	printf '%s\n' \
		'## 需求说明' '## 链路设计' '## 业务约束与不变量' '## 代码入口' '## 变更溯源' \
		>"$flow"
done
printf '%s\n' \
	'--raw-fixture: 0;' '--color-fixture: 0;' '[data-theme="paper"] {}' '[data-theme="night"] {}' \
	>"$TMP/web/app/assets/css/main.css"
printf '%s\n' 'theming.md code-style.md lint.md testing.md package-layout.md commit-pr.md' >"$TMP/AGENTS.md"
for domain in core delta catalog graph alpha; do
	mkdir -p "$TMP/svc/internal/$domain/handler"
done
# Flow slugs differ from Go package names; keep the mapping explicit in fixture docs.
for mapping in summary:core delta:delta catalog:catalog board:catalog graph:graph; do
	printf '<!-- doc-impact-applies: svc/internal/%s/ -->\n' "${mapping#*:}" >>"$TMP/guide/flow/${mapping%%:*}.md"
done
printf '<!-- doc-impact-applies: svc/internal/alpha/ -->\n' >"$TMP/guide/flow/alpha.md"
for d in "$TMP/guide/flow"/{enrichment,daily,scheduler}.md; do
	printf '%s\n' '<!-- doc-impact-applies: svc/internal/core/ -->' >>"$d"
done
printf '%s\n' '## 需求说明' '## 链路设计' '## 业务约束与不变量' '## 代码入口' '## 变更溯源' >>"$TMP/guide/flow/alpha.md"
for model in records.go tags.go labels.go; do
	: >"$TMP/svc/internal/models/$model"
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

cat >"$TMP/.pi/project.json" <<'JSON'
{
  "stack": { "backend": { "root": "svc" }, "frontend": { "root": "web" } },
  "harness": {
    "scripts": { "root": "scripts/harness" },
    "docs": { "standardDir": "guide/standard" },
    "checks": {
      "standardDocs": [
        "guide/standard/README.md", "guide/standard/frontend/theming.md",
        "guide/standard/frontend/code-style.md", "guide/standard/frontend/lint.md",
        "guide/standard/frontend/testing.md", "guide/standard/backend/package-layout.md",
        "guide/standard/backend/code-style.md", "guide/standard/backend/lint.md",
        "guide/standard/backend/testing.md", "guide/standard/shared/commit-pr.md",
        "guide/flow/README.md", "guide/flow/catalog.md", "guide/flow/enrichment.md",
        "guide/flow/summary.md", "guide/flow/daily.md", "guide/flow/graph.md",
        "guide/flow/board.md", "guide/flow/scheduler.md", "guide/flow/delta.md",
        "guide/architecture/map.md"
      ],
      "standardReferenceFiles": ["AGENTS.md"],
      "backendLintFile": "svc/.golangci.yml",
      "frontendLintFile": "web/eslint.config.js",
      "frontendStyleFiles": ["web/app/assets/css/main.css"],
      "frontendThemes": ["paper", "night"],
      "navigationFiles": ["guide/README.md", "guide/flow/README.md", "guide/architecture/map.md"],
      "modelTagFiles": ["svc/internal/models/records.go", "svc/internal/models/tags.go", "svc/internal/models/labels.go"],
      "flowTraceCutoff": "2020-01-01",
      "flowTraceGraceDays": 3
    }
  }
}
JSON
: >"$TMP/guide/README.md"
printf '%s\n' '{"domainDir":"guide/flow"}' >"$TMP/.pi/constraint-injection.json"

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
	>>"$TMP/guide/flow/catalog.md"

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
mkdir -p "$TMP/.pi" "$TMP/handbook/flow" "$TMP/svc/internal/novel/handler"
printf '%s\n' '{"domainDir":"handbook/flow"}' >"$TMP/.pi/constraint-injection.json"
{
	printf '<!-- doc-impact-applies: svc/internal/alpha/, svc/internal/novel/ -->\n'
	printf '%s\n' '## 需求说明' '## 链路设计' '## 业务约束与不变量' '## 代码入口' '## 变更溯源'
	printf '%s\n' "$overdue-traced-legacy"
} >"$TMP/handbook/flow/business-slug.md"
: >"$TMP/handbook/flow/README.md"
run_capture 'B 段使用配置目录和文档映射' zero bash scripts/harness/check-standards.sh --change target-pass
standards_pkgs="$(printf '%s\n' "$RUN_OUTPUT" | sed -nE 's/.*\[OK\] +([^/]+)\/handler\/ 存在$/\1/p' | sort)"
impact_pkgs="$(
	cd "$TMP"
	for pkg in alpha novel catalog; do
		mkdir -p "svc/internal/$pkg/service"
		file="svc/internal/$pkg/service/x.go"
		: >"$file"
		impact_out="$(bash "$REPO_ROOT/scripts/harness/doc-impact.sh" suggest --change target-pass)"
		if [[ "$impact_out" == *'[x] flow'*"$file"* ]]; then printf '%s\n' "$pkg"; fi
		rm "$file"
	done
)"
[ "$standards_pkgs" = $'alpha\nnovel' ] && [ "$impact_pkgs" = "$standards_pkgs" ] \
	&& ok '同仓 check-standards 和 doc-impact 命中同一 Go 域集合' \
	|| bad "域列表不一致：B=[$standards_pkgs] flow=[$impact_pkgs]"
rm -r "$TMP/svc/internal/novel"
run_capture '文档仍登记 novel 时删除 Go 包仍失败' nonzero bash scripts/harness/check-standards.sh --change target-pass
[[ "$RUN_OUTPUT" == *'白名单 domain novel 目录不存在'* ]] || bad 'B 段漏报已删除的文档注册包'

mkdir -p "$TMP/svc/internal/novel" "$TMP/svc/internal/utility"
printf '<!-- doc-impact-applies: svc/internal/utility/ -->\n' >"$TMP/handbook/flow/helpers.md"
printf '%s\n' '## 需求说明' '## 链路设计' '## 业务约束与不变量' '## 代码入口' '## 变更溯源' >>"$TMP/handbook/flow/helpers.md"
node -e '
	const fs = require("node:fs"), file = process.argv[1], data = require(file);
	delete data.harness.checks.standardDocs;
	fs.writeFileSync(file, JSON.stringify(data));
' -- "$TMP/.pi/project.json"
run_capture '缺 standardDocs 不跳过其它检查；缺排除表不误判辅助包' zero bash scripts/harness/check-standards.sh --change target-pass
[[ "$RUN_OUTPUT" == *'[跳过] 未配置 harness.checks.standardDocs'* &&
	"$RUN_OUTPUT" == *'business-slug.md 五段式齐全'* && "$RUN_OUTPUT" == *'alpha/handler/ 存在'* &&
	"$RUN_OUTPUT" == *'双主题定义 (paper + night)'* && "$RUN_OUTPUT" == *'已溯源'* &&
	"$RUN_OUTPUT" == *'labels.go 无 not null'* && "$RUN_OUTPUT" == *'[跳过] utility 无三层结构签名'* ]] \
	&& ok '缺清单时其它已配置项仍输出检查结果' || bad '缺清单时漏跑其它已配置项'
: >"$TMP/svc/internal/novel/routes.go"
run_capture '有业务结构证据的包缺 handler 仍失败' nonzero bash scripts/harness/check-standards.sh --change target-pass
[[ "$RUN_OUTPUT" == *'[FAIL] novel 缺 handler/ 子包'* ]] || bad 'B 段漏报已登记业务包缺 handler'

printf '%s\n' '{"domainDir":"missing-flow"}' >"$TMP/.pi/constraint-injection.json"
run_capture 'domainDir 路径不存在时，依赖项明确跳过' zero bash scripts/harness/check-standards.sh --change target-pass
[[ "$RUN_OUTPUT" == *'missing-flow；跳过 flow 文档结构检查'* && "$RUN_OUTPUT" == *'missing-flow；跳过 domain 白名单检查'* &&
	"$RUN_OUTPUT" == *'missing-flow；跳过 flow 变更溯源检查'* && "$RUN_OUTPUT" == *'missing-flow；跳过 spec 域声明检查'* ]] \
	&& ok '各依赖项分别说明缺少 flow 文档' || bad 'flow 文档缺失时未说明全部跳过项'

printf '\ncheck-standards smoke：通过 %d / 失败 %d\n' "$pass" "$fail"
[ "$fail" -eq 0 ] && printf 'SMOKE OK\n'
[ "$fail" -eq 0 ]
