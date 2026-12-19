#!/usr/bin/env bash
# 停止 I0 测量栈（不删命名卷，不删证据，不触碰日常实例）。
#
# 只停止：
#   - systemd --user 单元 syntopica-i0-app、syntopica-i0-fixture、syntopica-i0-pgproxy
#   - docker compose -p syntopica-i0 down（不带 -v，保留命名卷 syntopica-i0-pgdata）

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

need_cmd docker; need_cmd systemctl; need_cmd curl

DAILY_BEFORE="$(daily_health)"
log "停栈前日常实例 /health = HTTP $DAILY_BEFORE"

for u in "$UNIT" "$FIXTURE_UNIT" "$PGPROXY_UNIT"; do
  if systemctl --user list-units --all --no-legend "$u.service" 2>/dev/null | grep -q .; then
    log "停止 systemd --user 单元 $u"
    systemctl --user stop "$u" 2>/dev/null || true
    systemctl --user reset-failed "$u" 2>/dev/null || true
  else
    log "单元 $u 未运行（跳过）"
  fi
done

log "停止 Compose 项目 $PROJECT（不带 -v，保留卷 $VOLUME）"
docker compose -p "$PROJECT" -f "$COMPOSE_FILE" down --remove-orphans

DAILY_AFTER="$(daily_health)"
log "停栈后日常实例 /health = HTTP $DAILY_AFTER"
[ "$DAILY_AFTER" = "$DAILY_BEFORE" ] || log "注意：日常实例状态变化（前=$DAILY_BEFORE 后=$DAILY_AFTER），请检查"
log "已停止 I0 测量栈。如需彻底清除卷与运行目录，请显式运行：bash $STACK_DIR/cleanup.sh --yes-i0"
