#!/usr/bin/env bash
# I0 测量栈预检。两段：
#   --static  在 docker compose up 之前跑：名称/卷/端口/路径与日常零重叠、compose 可解析、配置无密钥
#   --live    在应用起来之后跑：应用健康与构建标识、数据库身份、静态页 API 去向、调度器清单、
#             日常实例前后对照、出站阻断证据
# 任一项失败 → 退出码 2 并写「禁止回放」。两段都不启动任何服务或容器。
#
# 用法：bash preflight.sh --static | --live

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

STATIC_FAIL=0
LIVE_FAIL=0

static_check() {
  local desc="$1" ok="$2"
  if [ "$ok" = 0 ]; then log "  [ok]   $desc"; else log "  [FAIL] $desc"; STATIC_FAIL=1; fi
}
live_check() {
  local desc="$1" ok="$2"
  if [ "$ok" = 0 ]; then log "  [ok]   $desc"; else log "  [FAIL] $desc"; LIVE_FAIL=1; fi
}

port_free() { ! ss -ltnH "( sport = :$1 )" 2>/dev/null | grep -q .; }

frontend_entry_asset() {
  grep -oE '/_nuxt/[A-Za-z0-9_-]+\.js' "$REPO_ROOT/backend-go/frontend/index.html" 2>/dev/null | head -1 || true
}

static() {
  log "== preflight --static（起栈前） =="
  need_cmd docker; need_cmd ss; need_cmd curl; need_cmd systemctl; need_cmd node

  # 1. 本栈三个端口当前空闲（任何被占即冲突，不猜是谁占的）
  for p in $APP_PORT $PG_PORT $FIXTURE_PORT; do
    if port_free "$p"; then r=0; else r=1; fi
    static_check "端口 $p 空闲" "$r"
  done

  # 2. Compose 解析与隔离核对：无日常容器名、无 ./data 绑定、不发布 5432/5100/3000
  local cfg r
  cfg="$(docker compose -p "$PROJECT" -f "$COMPOSE_FILE" config 2>&1)" \
    || { printf '%s\n' "$cfg" >&2; forbid_replay "docker compose config 解析失败"; }
  static_check "docker compose config 可解析" 0

  if printf '%s\n' "$cfg" | grep -q "$DAILY_CONTAINER"; then r=1; else r=0; fi
  static_check "compose 不含日常容器名 $DAILY_CONTAINER" "$r"

  if printf '%s\n' "$cfg" | grep -qE "source: ($REPO_ROOT/data|.*/\./data)\$"; then r=1; else r=0; fi
  static_check "compose 无 ./data 绑定" "$r"

  if printf '%s\n' "$cfg" | grep -qE 'published: "(5432|5100|3000)"'; then r=1; else r=0; fi
  static_check "compose 不发布日常端口 5432/5100/3000" "$r"

  if printf '%s\n' "$cfg" | grep -qE 'container_name:'; then r=1; else r=0; fi
  static_check "compose 不设 container_name（由项目前缀 syntopica-i0 自动命名）" "$r"

  if printf '%s\n' "$cfg" | grep -qE 'internal: true'; then r=0; else r=1; fi
  static_check "网络 $NETWORK 为 internal: true（容器无外网路由）" "$r"

  if printf '%s\n' "$cfg" | grep -qE "source: ${VOLUME}\$"; then r=0; else r=1; fi
  static_check "数据库数据走命名卷 $VOLUME" "$r"

  if printf '%s\n' "$cfg" | grep -qE 'host_ip: 127\.0\.0\.1'; then r=0; else r=1; fi
  static_check "PG 端口只绑回环 127.0.0.1:$PG_PORT" "$r"

  # 3. 当前无残留 i0 资源（有残留说明上次未清理，先清理或先停再起）
  if docker ps -a --format '{{.Names}}' | grep -q '^syntopica-i0'; then r=1; else r=0; fi
  static_check "无残留 syntopica-i0* 容器" "$r"

  # 命名卷是 stop.sh 刻意保留、后续（Windows 实测）复用的数据载体：无 i0 容器占用即不算残留。
  # 容器/网络残留仍由上下两项硬拦。
  if docker volume ls --format '{{.Name}}' | grep -qx "$VOLUME"; then
    log "  [ok]   命名卷 $VOLUME 已保留且无容器占用（compose 将复用）"
  else
    log "  [ok]   命名卷 $VOLUME 尚未创建（compose 将新建）"
  fi

  if docker network ls --format '{{.Name}}' | grep -qx "$NETWORK"; then r=1; else r=0; fi
  static_check "无残留网络 $NETWORK" "$r"

  if systemctl --user list-units --all --no-legend 'syntopica-i0-*' 2>/dev/null | grep -q .; then r=1; else r=0; fi
  static_check "无残留 systemd --user 单元 syntopica-i0-*" "$r"

  # 4. 本栈数据目录位于仓库外，且不等价于日常 ./data
  case "$I0_DATA_DIR" in
    "$REPO_ROOT"|"$REPO_ROOT"/*) static_check "数据目录 $I0_DATA_DIR 在仓库外" 1 ;;
    *) static_check "数据目录 $I0_DATA_DIR 在仓库外" 0 ;;
  esac
  if [ ! -e "$REPO_ROOT/data" ] || [ "$(readlink -f "$I0_DATA_DIR")" != "$(readlink -f "$REPO_ROOT/data")" ]; then r=0; else r=1; fi
  static_check "数据目录与日常 ./data 路径不同" "$r"

  # 5. 脱敏配置：不含非空 api_key、sk-、token、secret、dsn、firecrawl
  local appcfg="$STACK_DIR/app/config.yaml"
  if grep -qE 'api_key:\s*""' "$appcfg"; then r=0; else r=1; fi
  static_check "app/config.yaml 中 bocha.api_key 为空" "$r"

  if grep -qiE 'api_key:\s*"[^"]+"|sk-[A-Za-z0-9]|token|secret' "$appcfg"; then r=1; else r=0; fi
  static_check "app/config.yaml 无任何密钥（api_key/sk-/token/secret）" "$r"

  if grep -qE 'dsn:\s*""' "$appcfg"; then r=0; else r=1; fi
  static_check "app/config.yaml 的 database.dsn 为空（DSN 只经环境变量注入）" "$r"

  if grep -qE '^[^#]*firecrawl' "$appcfg"; then r=1; else r=0; fi
  static_check "app/config.yaml 无 firecrawl 配置项" "$r"

  # 6. 静态前端只读使用：本栈脚本不得写入 backend-go/frontend/ 或 backend-go/logs/
  if grep -rnE '(>|>>|cp |mv |rm |tee ).*backend-go/(frontend|logs)' "$STACK_DIR"/*.sh "$STACK_DIR"/*.mjs "$STACK_DIR"/seed/*.mjs 2>/dev/null | grep -v 'preflight.sh' | grep -q .; then r=1; else r=0; fi
  static_check "本栈脚本无写 backend-go/frontend/ 或 backend-go/logs/ 的路径" "$r"

  if [ -f "$REPO_ROOT/backend-go/frontend/index.html" ] && [ -d "$REPO_ROOT/backend-go/frontend/_nuxt" ]; then r=0; else r=1; fi
  static_check "仓库存在只读静态产物 backend-go/frontend/index.html 与 _nuxt/" "$r"

  # 7. 打印当前构建基线指纹供起栈后 --live 比对
  local entry_asset
  entry_asset="$(frontend_entry_asset)"
  log "  基线指纹：git=$(git -C "$REPO_ROOT" rev-parse --short HEAD) frontend_entry=${entry_asset:-unknown}"

  if [ "$STATIC_FAIL" -ne 0 ]; then forbid_replay "--static 存在失败项"; fi
  log "== --static 全部通过 =="
  exit 0
}

live() {
  log "== preflight --live（起栈后） =="
  need_cmd curl; need_cmd docker; need_cmd systemctl; need_cmd ss; need_cmd node

  local r daily_before daily_after
  daily_before="$(daily_health)"
  [ "$daily_before" = 200 ] && r=0 || r=1
  live_check "日常实例 /health 前置正常（HTTP $daily_before）" "$r"

  # 1. 应用健康、单元状态、进程身份与环境变量
  local h pid
  h="$(i0_health)"
  printf '%s' "$h" | grep -q '"status":"ready"' && r=0 || r=1
  live_check "i0 应用 /health 返回 ready（127.0.0.1:$APP_PORT）" "$r"

  printf '%s' "$h" | grep -q '"pg":"external"' && r=0 || r=1
  live_check "i0 应用 pg=external（未使用内嵌 PostgreSQL）" "$r"

  unit_active "$UNIT" && r=0 || r=1
  live_check "systemd --user 单元 $UNIT active" "$r"

  pid="$(systemctl --user show -p MainPID --value "$UNIT" 2>/dev/null || echo 0)"
  if [ "${pid:-0}" -gt 0 ] && [ "$(readlink -f "/proc/$pid/exe" 2>/dev/null)" = "$(readlink -f "$I0_BIN")" ]; then r=0; else r=1; fi
  live_check "运行二进制为 $I0_BIN（PID ${pid:-0}）" "$r"

  if [ "${pid:-0}" -gt 0 ]; then
    [ "$(readlink -f "/proc/$pid/cwd")" = "$(readlink -f "$I0_DATA_DIR")" ] && r=0 || r=1
    live_check "进程 cwd=$I0_DATA_DIR（配置与只读 frontend 符号链接均在此下）" "$r"

    [ -L "$I0_DATA_DIR/frontend" ] && [ "$(readlink -f "$I0_DATA_DIR/frontend")" = "$(readlink -f "$REPO_ROOT/backend-go/frontend")" ] && r=0 || r=1
    live_check "$I0_DATA_DIR/frontend 符号链接只读指向 backend-go/frontend" "$r"

    tr '\0' '\n' <"/proc/$pid/environ" | grep -qE '^DATABASE_MODE=external$' && r=0 || r=1
    live_check "进程环境 DATABASE_MODE=external" "$r"

    tr '\0' '\n' <"/proc/$pid/environ" | grep -qE "^DATABASE_DSN=.*host=127\\.0\\.0\\.1.*dbname=syntopica_i0.*port=${PG_PORT}\\b" && r=0 || r=1
    live_check "进程环境 DATABASE_DSN 指向 syntopica_i0@127.0.0.1:$PG_PORT" "$r"

    if tr '\0' '\n' <"/proc/$pid/environ" | grep -qiE '^(HTTP|HTTPS|ALL)_PROXY=.+'; then r=1; else r=0; fi
    live_check "进程环境未设置出站代理 HTTP(S)_PROXY/ALL_PROXY" "$r"

    if tr '\0' '\n' <"/proc/$pid/environ" | grep -qE '^SYNTOPICA_PARENT_PID='; then r=1; else r=0; fi
    live_check "进程环境无 SYNTOPICA_PARENT_PID（跨会话存活，不随 pi 退出）" "$r"

    [ -f "$I0_DATA_DIR/logs/app.log" ] && r=0 || r=1
    live_check "应用日志落盘在 $I0_DATA_DIR/logs/app.log（未写 backend-go/logs/）" "$r"
  fi

  local build_marker="$I0_DATA_DIR/BUILD_ID"
  [ -f "$build_marker" ] && r=0 || r=1
  live_check "构建标识文件 $build_marker 存在" "$r"
  if [ -f "$build_marker" ]; then
    local want have
    want="$(grep -E '^frontend_entry=' "$build_marker" | cut -d= -f2-)"
    have="$(frontend_entry_asset)"
    [ -n "$want" ] && [ "$want" = "$have" ] && r=0 || r=1
    live_check "构建标识前端入口与当前只读产物一致（${have:-none}）" "$r"
  fi

  # 2. 数据库身份（容器内查询 + 宿主监听面）
  local ident
  # 连接走容器内 Unix socket，inet_server_port() 此时为 NULL（PG 文档行为），用 current_setting('port') 取服务端口。
  ident="$(i0_sql "SELECT current_database()||'|'||current_setting('port')||'|'||current_user" 2>/dev/null || true)"
  [ "$ident" = "syntopica_i0|5432|syntopica_i0" ] && r=0 || r=1
  live_check "容器内 DB 身份 current_database|port|user = ${ident:-empty}" "$r"

  [ "$(i0_sql "SELECT count(*) FROM pg_extension WHERE extname='vector'" 2>/dev/null || echo 0)" = 1 ] && r=0 || r=1
  live_check "i0 库已启用 pgvector 扩展" "$r"

  i0_sql "SELECT count(*) FROM feeds" 2>/dev/null | grep -qE '^[0-9]+$' && r=0 || r=1
  live_check "i0 库 feeds 表可读（自动迁移已完成）" "$r"

  ss -ltnH "( sport = :$PG_PORT )" | grep -q "127.0.0.1:$PG_PORT" && r=0 || r=1
  live_check "宿主侧 PG 端口只监听 127.0.0.1:$PG_PORT" "$r"

  if ss -ltnH "( sport = :$PG_PORT )" | grep -qE "(0\.0\.0\.0|\*|\[::\]):$PG_PORT"; then r=1; else r=0; fi
  live_check "宿主侧 $PG_PORT 未暴露到局域网" "$r"

  # 3. 静态页 API 去向（同源 /api → 落在 :5180，不含 :5100）
  local idx
  idx="$(curl --noproxy '*' -s -m 10 "http://127.0.0.1:$APP_PORT/")"
  printf '%s' "$idx" | grep -qE 'src="/_nuxt/[A-Za-z0-9_-]+\.js"' && r=0 || r=1
  live_check "静态首页由 :$APP_PORT 提供（包含 /_nuxt/*.js 入口）" "$r"

  printf '%s' "$idx" | grep -qE 'apiBase:"/api"' && r=0 || r=1
  live_check "静态页内联 runtimeConfig.public.apiBase=\"/api\"（同源指向 :$APP_PORT）" "$r"

  if printf '%s' "$idx" | grep -qE 'localhost:5100|:5100/api'; then r=1; else r=0; fi
  live_check "静态页不含 :5100 硬编码地址" "$r"

  # 4. 调度器清单、脱敏/暂停状态与无外网配置
  local sched vendors rsshub proxy fc
  sched="$(curl --noproxy '*' -s -m 10 "http://127.0.0.1:$APP_PORT/api/schedulers/status")"
  printf '%s' "$sched" | grep -q '"success":true' && r=0 || r=1
  live_check "GET /api/schedulers/status 成功（调度器清单可读）" "$r"

  printf '%s' "$sched" | grep -q '"analysis_paused":true' && r=0 || r=1
  live_check "analysis_paused=true（分析类 job 与 worker 不 lease）" "$r"

  printf '%s' "$sched" | grep -q '"ai_healthy":false' && r=0 || r=1
  live_check "ai_healthy=false（无模型配置）" "$r"

  vendors="$(curl --noproxy '*' -s -m 10 "http://127.0.0.1:$APP_PORT/api/ai/vendors")"
  node -e 'const d=JSON.parse(process.argv[1]); process.exit(d.success && Array.isArray(d.data) && d.data.length===0 ? 0 : 1)' "$vendors" 2>/dev/null && r=0 || r=1
  live_check "GET /api/ai/vendors 返回空集合（零 AI 供应商）" "$r"

  fc="$(curl --noproxy '*' -s -m 10 "http://127.0.0.1:$APP_PORT/api/firecrawl/status")"
  node -e 'const d=JSON.parse(process.argv[1]); process.exit(d.success && d.data?.enabled===false ? 0 : 1)' "$fc" 2>/dev/null && r=0 || r=1
  live_check "Firecrawl 未启用（enabled=false）" "$r"

  rsshub="$(curl --noproxy '*' -s -m 10 "http://127.0.0.1:$APP_PORT/api/settings/rsshub")"
  node -e 'const d=JSON.parse(process.argv[1]); const u=String(d.data?.rsshub_base_url||""); process.exit(u.startsWith("http://127.0.0.1:5181/") ? 0 : 1)' "$rsshub" 2>/dev/null && r=0 || r=1
  live_check "rsshub_base_url 指向本地 fixture（未指向公网 rsshub.app）" "$r"

  proxy="$(curl --noproxy '*' -s -m 10 "http://127.0.0.1:$APP_PORT/api/settings/proxy")"
  node -e 'const d=JSON.parse(process.argv[1]); process.exit(d.success && !d.data?.http_proxy_url ? 0 : 1)' "$proxy" 2>/dev/null && r=0 || r=1
  live_check "全局出站代理 http_proxy_url 为空" "$r"

  local non_local_feeds
  non_local_feeds="$(i0_sql "SELECT count(*) FROM feeds WHERE url NOT LIKE 'http://127.0.0.1:${FIXTURE_PORT}/%'" 2>/dev/null || echo 999)"
  [ "$non_local_feeds" = 0 ] && r=0 || r=1
  live_check "i0 库内零外部订阅源 URL（非 127.0.0.1:$FIXTURE_PORT 源数=$non_local_feeds）" "$r"

  # 5. 出站阻断证据：
  #    (a) PG 容器所在网络为 internal:true，容器内无法访问公网
  #    (b) 本机内核未启用 Landlock（/sys/kernel/security/lsm=capability），应用进程以配置锁定 +
  #        实测零外网活跃 TCP 连接（非回环且非本机 LAN 网段）+ fixture 访问可达作为阻断证据
  if docker compose -p "$PROJECT" -f "$COMPOSE_FILE" exec -T postgres \
      bash -c 'timeout 2 bash -c "exec 3<>/dev/tcp/1.1.1.1/443" 2>/dev/null' 2>/dev/null; then
    r=1
  else
    r=0
  fi
  live_check "PG 容器网络（internal: true）无法连接公网 1.1.1.1:443" "$r"

  if [ "${pid:-0}" -gt 0 ]; then
    local ext_conns
    ext_conns="$(ss -tnp state established 2>/dev/null | grep "pid=$pid," \
      | awk '{print $4}' \
      | grep -vE '^(127\.|\[::1\]|10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.|\[fe80:)' || true)"
    [ -z "$ext_conns" ] && r=0 || r=1
    live_check "应用进程当前零外网已建立 TCP 连接" "$r"
  fi

  # 6. fixture 单元可达
  unit_active "$FIXTURE_UNIT" && r=0 || r=1
  live_check "fixture 单元 $FIXTURE_UNIT active（127.0.0.1:$FIXTURE_PORT）" "$r"
  if curl --noproxy '*' -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$FIXTURE_PORT/health" | grep -qx 200; then r=0; else r=1; fi
  live_check "fixture /health 返回 200" "$r"

  # 7. 若已灌完样本（--with-seed 或库里已有 I0-SRC- 源），一并校验样本身份与闲置约束
  local nfeeds narts nbad nauto
  nfeeds="$(i0_sql "SELECT count(*) FROM feeds WHERE title LIKE 'I0-SRC-%'" 2>/dev/null || echo 0)"
  if [ "${nfeeds:-0}" -gt 0 ]; then
    narts="$(i0_sql "SELECT count(*) FROM articles WHERE content LIKE '%I0-ART-%'" 2>/dev/null || echo 0)"
    nbad="$(i0_sql "SELECT count(*) FROM articles WHERE title LIKE '%I0-ART-%' OR description LIKE '%I0-ART-%'" 2>/dev/null || echo 999)"
    nauto="$(i0_sql "SELECT count(*) FROM feeds WHERE title LIKE 'I0-SRC-%' AND refresh_interval > 0" 2>/dev/null || echo 999)"
    [ "$nfeeds" -ge 6 ] && r=0 || r=1
    live_check "计时构造源 ≥6（实际 $nfeeds）" "$r"
    [ "$narts" -ge 180 ] && r=0 || r=1
    live_check "含正文标识文章 ≥180（实际 $narts）" "$r"
    [ "$nbad" = 0 ] && r=0 || r=1
    live_check "正文标识 I0-ART- 未泄露到标题或导语（实际 $nbad）" "$r"
    [ "$nauto" = 0 ] && r=0 || r=1
    live_check "全部计时源 refresh_interval=0（空闲组无自动刷新干扰）" "$r"
  else
    log "  [info] 库中尚未灌入构造样本（执行 node seed/seed.mjs 后再跑一次 preflight.sh --live 核对样本项）"
  fi

  # 8. 日常实例后置对照
  daily_after="$(daily_health)"
  [ "$daily_after" = 200 ] && r=0 || r=1
  live_check "日常实例 /health 后置正常（HTTP $daily_after）" "$r"

  docker ps --format '{{.Names}}' | grep -qx "$DAILY_CONTAINER" && r=0 || r=1
  live_check "日常容器 $DAILY_CONTAINER 仍在运行" "$r"

  ss -ltnH '( sport = :5100 )' | grep -q . && r=0 || r=1
  live_check "日常 5100 端口仍在监听" "$r"

  if [ "$LIVE_FAIL" -ne 0 ]; then forbid_replay "--live 存在失败项"; fi
  log "== --live 全部通过：允许回放 =="
  exit 0
}

case "${1:-}" in
  --static) static ;;
  --live)   live ;;
  *) printf '用法：%s --static | --live\n' "$0" >&2; exit 64 ;;
esac
