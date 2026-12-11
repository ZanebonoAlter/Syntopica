#!/usr/bin/env bash
# 脚本 smoke 的消费方形状夹具数据；不属于包运行时代码。
set -euo pipefail
root="${1:?usage: harness-script-repo.sh <repo-root>}"
mkdir -p "$root/.pi" "$root/openspec" "$root/docs/reference/flow" "$root/docs/reference/standard/frontend"
printf '%s\n' '{"stack":{"backend":{"root":"backend-go"},"frontend":{"root":"front"}},"harness":{"docs":{"standardDir":"docs/reference/standard"}},"qualityGate":{"sides":{}}}' > "$root/.pi/project.json"
printf '%s\n' '{"domainDir":"docs/reference/flow","indexDoc":"docs/reference/constraints-index.md"}' > "$root/.pi/constraint-injection.json"
printf 'schema: fixture-ui\n' > "$root/openspec/config.yaml"
printf '# Constraints index\n' > "$root/docs/reference/constraints-index.md"
while IFS='|' read -r domain signals; do
	printf '%s\n' "<!-- doc-impact-applies: $signals | section=业务约束与不变量 -->" '## 业务约束与不变量' > "$root/docs/reference/flow/$domain.md"
	for i in 1 2 3 4 5 6 7 8 9 10; do printf '%s. **%s 第%s条红线：边界与例外必须同时满足。**\n' "$i" "$domain" "$i"; done >> "$root/docs/reference/flow/$domain.md"
done <<'DOMAINS'
daily-report|backend-go/internal/admin/scheduler/, backend-go/internal/topicgraph/
semantic-board|backend-go/internal/tagmanagement/, backend-go/internal/topicgraph/, front/app/pages/tags/, front/app/features/tags/
topic-graph|backend-go/internal/topicgraph/
content-enrichment|backend-go/internal/covmod/, backend-go/internal/reader/
data-enrichment|backend-go/internal/dataenrichment/
ai-summary|backend-go/internal/platform/airouter/
discovery|backend-go/internal/discovery/, front/app/features/discovery/
reading|backend-go/internal/reader/, front/app/features/articles/
scheduler|backend-go/internal/scheduler/, backend-go/internal/admin/scheduler/
research-data-sources|backend-go/internal/datasources/
DOMAINS
printf '%s\n' '<!-- doc-impact-applies: front/app/app.vue | section=Requirements -->' > "$root/docs/reference/standard/frontend/loading-experience.md"
: > "$root/Dockerfile"
printf '%s\n' '# 开发执行规范' > "$root/docs/reference/开发执行规范.md"
