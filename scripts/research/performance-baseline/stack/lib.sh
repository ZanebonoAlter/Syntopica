#!/usr/bin/env bash
# I0 测量栈共用常量与函数。所有脚本 source 本文件；不单独执行。
#
# 命名约定：本栈自建的一切资源都带 syntopica-i0 前缀，cleanup.sh 只认这个前缀。

set -euo pipefail

STACK_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$STACK_DIR/../../../.." && pwd)"
COMPOSE_FILE="$STACK_DIR/docker-compose.i0.yml"

PROJECT="syntopica-i0"
VOLUME="syntopica-i0-pgdata"
NETWORK="syntopica-i0"
UNIT="syntopica-i0-app"
FIXTURE_UNIT="syntopica-i0-fixture"
# Docker 不给 internal:true 网络容器发布端口，宿主 127.0.0.1:5433 由该转发单元转进容器 IP。
PGPROXY_UNIT="syntopica-i0-pgproxy"

APP_PORT=5180
PG_PORT=5433
FIXTURE_PORT=5181

# 应用数据目录放仓库外（/tmp 是内存盘，不放这里）。日志、图标、配置副本、二进制都落这里。
I0_DATA_DIR="${I0_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/syntopica-i0}"
I0_BIN="$I0_DATA_DIR/syntopica-i0-app"

# 日常实例的保留面：任何一项被本栈占用即为冲突（preflight --static 检查）。
DAILY_PORTS="5100 3000 5432"
DAILY_CONTAINER="syntopica-postgres"
DAILY_HOSTS="127.0.0.1:5100"

log()  { printf '[i0] %s\n' "$*"; }
die()  { printf '[i0] 错误：%s\n' "$*" >&2; exit 1; }

# 禁止回放：任一预检失败时统一写这句并非零退出（task 1.1「误指日常实例必须在写入前停止」）。
forbid_replay() {
  local reason="$1"
  printf '[i0] 禁止回放：%s\n' "$reason" >&2
  mkdir -p "$I0_DATA_DIR" 2>/dev/null || true
  printf 'FORBID_REPLAY %s %s\n' "$(date -u +%FT%TZ)" "$reason" >>"$I0_DATA_DIR/preflight.log" 2>/dev/null || true
  exit 2
}

need_cmd() { command -v "$1" >/dev/null 2>&1 || die "缺少命令 $1"; }

# 用日常 API 做对照：前后都正常才算本栈没碰日常实例。
daily_health() { curl --noproxy '*' -s -m 5 -o /dev/null -w '%{http_code}' "http://$DAILY_HOSTS/health" 2>/dev/null || printf '000'; }
i0_health()   { curl --noproxy '*' -s -m 5 "http://127.0.0.1:$APP_PORT/health" 2>/dev/null || true; }

# 在 i0 库里跑只读 SQL。只允许 SELECT；调用方不得传写语句（本栈不跑任何含副作用的 SQL）。
i0_sql() {
  local sql="$1"
  docker compose -p "$PROJECT" -f "$COMPOSE_FILE" exec -T postgres \
    psql -U syntopica_i0 -d syntopica_i0 -Atqc "$sql"
}

unit_active() { systemctl --user is-active "$1" >/dev/null 2>&1; }

ensure_data_dir() {
  mkdir -p "$I0_DATA_DIR/configs" "$I0_DATA_DIR/logs" "$I0_DATA_DIR/data/icons" "$I0_DATA_DIR/seed" "$I0_DATA_DIR/evidence"
  chmod 700 "$I0_DATA_DIR"
}
