#!/usr/bin/env bash
# 转发桩（consume-harness-package）：实现由 pi-harness 包提供，repo 内不再持有。
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "$DIR/lib/pkg.sh"
PKG_ROOT="$(pi_harness_pkg)" || exit $?
exec bash "$PKG_ROOT/scripts/harness/ui-verification-trace.sh" "$@"
