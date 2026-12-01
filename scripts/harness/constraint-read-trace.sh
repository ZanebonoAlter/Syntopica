#!/usr/bin/env bash
# 转发桩（consume-harness-package）：实现由 pi-harness 包提供，repo 内不再持有。
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "$DIR/lib/pkg.sh"
exec bash "$(pi_harness_pkg)/scripts/harness/constraint-read-trace.sh" "$@"
