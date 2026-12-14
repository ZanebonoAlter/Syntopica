#!/usr/bin/env bash
# 清理 I0 测量栈自建资源（必须显式传 --yes-i0 才执行删除；默认只打印清单与计数）。
#
# 安全红线（design.md Migration Plan / tasks 1.2）：
#   - 逐项核对资源名必须带 syntopica-i0 前缀
#   - 删除前先打印 count / 清单留底（运行中则记录 i0 库 feeds/articles 行数）
#   - 禁止默认 Compose 项目名、禁止通配符、禁止 docker system prune
#   - 绝不删除日常实例资源、其他 pgvector 容器、仓库文件或 docs/srs/architecture-evolution/i0-evidence/

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

CONFIRM=0
for arg in "$@"; do
  case "$arg" in
    --yes-i0) CONFIRM=1 ;;
    *) die "未知参数：$arg（真正删除必须显式传 --yes-i0）" ;;
  esac
done

need_cmd docker; need_cmd systemctl

assert_i0_prefix() {
  local name="$1" kind="$2"
  case "$name" in
    syntopica-i0|syntopica-i0-*|*/syntopica-i0) return 0 ;;
    *) die "拒绝操作非 syntopica-i0 前缀资源（$kind=$name）" ;;
  esac
}

# 1. 盘点清单（严格按精确名称或 syntopica-i0- 前缀）
mapfile -t UNITS < <(systemctl --user list-units --all --no-legend --plain 'syntopica-i0-*' 2>/dev/null | awk '{print $1}')
mapfile -t CONTAINERS < <(docker ps -a --format '{{.Names}}' | grep -E '^syntopica-i0(-|$)' || true)
HAS_VOL=0; docker volume ls --format '{{.Name}}' | grep -qx "$VOLUME" && HAS_VOL=1
HAS_NET=0; docker network ls --format '{{.Name}}' | grep -qx "$NETWORK" && HAS_NET=1
HAS_DIR=0; [ -d "$I0_DATA_DIR" ] && HAS_DIR=1

# 2. 若 i0 Postgres 容器正在运行，先查库行数留底（纯 SELECT，不碰日常库）
DB_COUNTS="(PG 容器未运行，跳过行数统计)"
if docker ps --format '{{.Names}}' | grep -qE '^syntopica-i0-postgres'; then
  DB_COUNTS="$(i0_sql "SELECT 'db='||current_database()||' feeds='||(SELECT count(*) FROM feeds)||' articles='||(SELECT count(*) FROM articles)" 2>/dev/null || echo '(表尚未初始化)')"
fi

log "=== 待清理 I0 自建资源清单（只含 syntopica-i0*） ==="
log "  systemd 单元 (${#UNITS[@]})   : ${UNITS[*]:-无}"
log "  Docker 容器 (${#CONTAINERS[@]})  : ${CONTAINERS[*]:-无}"
log "  Docker 命名卷 (count=$HAS_VOL) : $([ "$HAS_VOL" = 1 ] && echo "$VOLUME" || echo '无')"
log "  Docker 网络   (count=$HAS_NET) : $([ "$HAS_NET" = 1 ] && echo "$NETWORK" || echo '无')"
log "  仓库外数据目录 (count=$HAS_DIR) : $([ "$HAS_DIR" = 1 ] && echo "$I0_DATA_DIR" || echo '无')"
log "  i0 库行数留底            : $DB_COUNTS"
log "  保留不删（证据落点）     : $REPO_ROOT/docs/srs/architecture-evolution/i0-evidence/"

if [ "$CONFIRM" != 1 ]; then
  log "当前为干跑预览，未执行任何删除。确认清理请执行："
  log "  bash $STACK_DIR/cleanup.sh --yes-i0"
  exit 0
fi

# 3. 逐项校验前缀后再删（绝不用通配符或 prune）
DAILY_BEFORE="$(daily_health)"

for u in "${UNITS[@]}"; do
  assert_i0_prefix "$u" "systemd-unit"
  log "停止并重置单元：$u"
  systemctl --user stop "$u" 2>/dev/null || true
  systemctl --user reset-failed "$u" 2>/dev/null || true
done

if [ "${#CONTAINERS[@]}" -gt 0 ]; then
  for c in "${CONTAINERS[@]}"; do
    assert_i0_prefix "$c" "docker-container"
  done
  log "按固定项目名 $PROJECT 执行 compose down（不带 -v）"
  docker compose -p "$PROJECT" -f "$COMPOSE_FILE" down --remove-orphans
fi

if [ "$HAS_VOL" = 1 ]; then
  assert_i0_prefix "$VOLUME" "docker-volume"
  log "删除命名卷：$VOLUME"
  docker volume rm "$VOLUME"
fi

if [ "$HAS_NET" = 1 ]; then
  assert_i0_prefix "$NETWORK" "docker-network"
  if docker network ls --format '{{.Name}}' | grep -qx "$NETWORK"; then
    log "删除独立网络：$NETWORK"
    docker network rm "$NETWORK"
  fi
fi

if [ "$HAS_DIR" = 1 ]; then
  assert_i0_prefix "$I0_DATA_DIR" "data-dir"
  case "$I0_DATA_DIR" in
    "$REPO_ROOT"|"$REPO_ROOT"/*|"/"|"$HOME") die "拒绝删除危险路径：$I0_DATA_DIR" ;;
  esac
  # 先解绑指向仓库 backend-go/frontend 的符号链接，绝不跟随删仓库文件
  if [ -L "$I0_DATA_DIR/frontend" ]; then
    rm -f "$I0_DATA_DIR/frontend"
  fi
  log "删除仓库外数据目录：$I0_DATA_DIR"
  rm -rf "$I0_DATA_DIR"
fi

DAILY_AFTER="$(daily_health)"
log "清理完成。日常实例 /health：前=HTTP $DAILY_BEFORE 后=HTTP $DAILY_AFTER"
