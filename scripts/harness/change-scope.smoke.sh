#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q
mkdir -p .pi backend-go/internal/reader front
: > backend-go/internal/reader/read.go
: > front/Foo.vue
scope() { bash "$here/change-scope.sh" "$@"; }
pass=0
ok() { printf '✓ %s\n' "$1"; pass=$((pass + 1)); }

printf '%s\n' '{"stack":{"backend":{"root":"backend-go"},"frontend":{"root":"front"}}}' > .pi/project.json
expected='{"base":"HEAD","paths":[".pi/project.json","backend-go/internal/reader/read.go","front/Foo.vue"],"targets":[{"cmd":"go test -short ./internal/reader/...","tier":"domain","cwd":"backend-go"},{"cmd":"pnpm lint","tier":"frontend","cwd":"front"}],"notices":["前端 typecheck/test:unit/build 不属本条门禁范围，留给人工与归档门禁"]}'
diff -u <(printf '%s\n' "$expected") <(scope --json)
ok '旧布局的 JSON 字节与外置前一致'
diff -u <(printf '%s\n' '改动范围（base=HEAD，3 个文件）：' '  .pi/project.json' '  backend-go/internal/reader/read.go' '  front/Foo.vue' '' '建议验证命令：' '  [domain  ] cd backend-go && go test -short ./internal/reader/...' '  [frontend] cd front && pnpm lint' '' '提示：' '  - 前端 typecheck/test:unit/build 不属本条门禁范围，留给人工与归档门禁') <(scope)
ok '旧布局的人读输出字节与外置前一致'

rm -r backend-go front
mkdir -p services/api/internal/{newdomain,platform/log,app,models} web/ui services/api-extra
for f in services/api/internal/{newdomain/x.go,platform/log/p.go,app/a.go,models/m.go} services/api/{go.mod,go.sum} web/ui/Widget.vue services/api-extra/ref.go; do : > "$f"; done
printf '%s\n' '{"stack":{"backend":{"root":"./services/api/"},"frontend":{"root":"web/ui"}},"qualityGate":{"sides":{"frontend":{"commands":[{"kind":"test","label":"not lint"},{"kind":"lint","label":"bun lint"}]}}}}' >.pi/project.json
scope --json | python3 -c 'import json,sys
x=json.load(sys.stdin)
assert [(t["cmd"],t["tier"],t["cwd"]) for t in x["targets"]] == [("go test -short ./internal/newdomain/...","domain","services/api"),("go vet ./...","platform","services/api"),("go build ./...","skeleton","services/api"),("bun lint","frontend","web/ui")],x
assert len(x["notices"])==3 and sum("go.mod/go.sum" in n for n in x["notices"])==1 and any("未知路径" in n and "api-extra" in n for n in x["notices"]),x'
ok '自定义嵌套根、路径边界、依赖提示与 lint label'

rm -r services web
mkdir -p backend-go/internal/example front
: > backend-go/internal/example/x.go
: > front/only.md
for missing in null '""'; do
	printf '{"stack":{"backend":{"root":%s},"frontend":{"root":"front"}}}\n' "$missing" >.pi/project.json
	scope --json | python3 -c 'import json,sys; x=json.load(sys.stdin); assert x["targets"]==[] and x["notices"]==["未配置 stack.backend.root，跳过该侧"],x'
	ok "backend $missing：零目标且只报一次缺侧"
done
printf '%s\n' '{}' >.pi/project.json
: > front/Foo.vue
scope --json | python3 -c 'import json,sys; x=json.load(sys.stdin); assert x["targets"]==[] and len(x["notices"])==2 and all("未配置 stack." in n for n in x["notices"]),x'
ok 'stack 缺失：两侧都不猜旧布局'
scope --json --backend-root backend-go --frontend-root '' | python3 -c 'import json,sys; x=json.load(sys.stdin); assert [t["cwd"] for t in x["targets"]]==["backend-go"] and x["notices"]==["未配置 stack.frontend.root，跳过该侧"],x'
ok 'argv 根覆盖配置，空 frontend 不影响后端'
printf 'change-scope smoke：%s 通过\n' "$pass"
