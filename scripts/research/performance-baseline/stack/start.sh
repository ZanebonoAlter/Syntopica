#!/usr/bin/env bash
# 启动 I0 隔离测量栈（方案 A：工作树 go build 二进制 + 只读 frontend 符号链接 + 独立 PG 容器）。
#
# 顺序：
#   1. preflight.sh --static（任何冲突立即停，不碰日常实例）
#   2. 准备仓库外数据目录、配置副本与只读 frontend 符号链接，编译独立二进制并落 BUILD_ID
#   3. 生成确定性 RSS 构造样本到仓库外 seed/
#   4. docker compose -p syntopica-i0 up -d --wait（独立 PG，命名卷，internal 网络）
#   4b. systemd-run --user 起 syntopica-i0-pgproxy（宿主回环 127.0.0.1:5433 → 容器 IP:5432）
#   5. systemd-run --user 起 syntopica-i0-fixture（127.0.0.1:5181）与 syntopica-i0-app（0.0.0.0:5180）
#   6. 等待 /health ready → 锁定 analysis_paused / rsshub_base_url / proxy（零外网）
#   7. preflight.sh --live（任一项失败退出码 2 并提示禁止回放）
#
# 可选参数：
#   --with-seed  起栈并通过 --live 后继续跑 seed/seed.mjs 灌库，再复跑一次 --live

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

WITH_SEED=0
for arg in "$@"; do
  case "$arg" in
    --with-seed) WITH_SEED=1 ;;
    *) die "未知参数：$arg（仅支持 --with-seed）" ;;
  esac
done

need_cmd docker; need_cmd go; need_cmd node; need_cmd curl; need_cmd systemctl; need_cmd sha256sum; need_cmd ss

# 1. 静态预检（失败则停止，不启动任何容器或单元）
bash "$STACK_DIR/preflight.sh" --static

# 2. 准备仓库外运行目录与脱敏配置（绝不写仓库内 configs/logs/frontend）
ensure_data_dir
sed "s|@I0_DATA_DIR@|$I0_DATA_DIR|g" "$STACK_DIR/app/config.yaml" >"$I0_DATA_DIR/configs/config.yaml"
ln -sfn "$REPO_ROOT/backend-go/frontend" "$I0_DATA_DIR/frontend"

log "编译 I0 专用后端二进制 -> $I0_BIN"
(cd "$REPO_ROOT/backend-go" && go build -o "$I0_BIN" ./cmd/server/main.go)

FRONTEND_ENTRY="$(grep -oE '/_nuxt/[A-Za-z0-9_-]+\.js' "$REPO_ROOT/backend-go/frontend/index.html" | head -1 || true)"
cat >"$I0_DATA_DIR/BUILD_ID" <<EOF
git_head=$(git -C "$REPO_ROOT" rev-parse HEAD)
git_short=$(git -C "$REPO_ROOT" rev-parse --short HEAD)
built_at=$(date -u +%FT%TZ)
bin_sha256=$(sha256sum "$I0_BIN" | awk '{print $1}')
frontend_entry=$FRONTEND_ENTRY
app_port=$APP_PORT
pg_port=$PG_PORT
fixture_port=$FIXTURE_PORT
EOF
log "已写入构建标识 $I0_DATA_DIR/BUILD_ID"

# 3. 准备确定性 RSS 样本文件（未生成过则生成）
if [ ! -f "$I0_DATA_DIR/seed/manifest.json" ]; then
  node "$STACK_DIR/seed/generate.mjs" --out "$I0_DATA_DIR/seed" --fixture-base "http://127.0.0.1:$FIXTURE_PORT"
fi

# 4. 启动独立 PG（仅启动 postgres 服务；等待 healthcheck 通过）
log "启动独立 PostgreSQL（项目 $PROJECT，命名卷 $VOLUME，端口 127.0.0.1:$PG_PORT）"
docker compose -p "$PROJECT" -f "$COMPOSE_FILE" up -d --wait

# 4b. 宿主回环转发 127.0.0.1:5433 → 容器 IP:5432
#     Docker 不为只接入 internal:true 网络的容器发布端口（compose ports 会落成
#     NetworkSettings.Ports=null / docker port 为空），为保持出站隔离不降级，改由宿主回环转发单元接盘。
NODE_BIN="$(command -v node)"
log "启动宿主回环转发单元 $PGPROXY_UNIT（127.0.0.1:$PG_PORT → $PROJECT-postgres-1:5432）"
systemd-run --user --unit="$PGPROXY_UNIT" \
  --description="Syntopica I0 PG loopback forwarder (127.0.0.1:$PG_PORT)" \
  --working-directory="$I0_DATA_DIR" \
  --property="StandardOutput=append:$I0_DATA_DIR/logs/pgproxy.log" \
  --property="StandardError=append:$I0_DATA_DIR/logs/pgproxy.log" \
  "$NODE_BIN" "$STACK_DIR/pg-proxy.mjs" --listen "127.0.0.1:$PG_PORT" \
  --container "$PROJECT-postgres-1" --container-port 5432 --docker "$(command -v docker)"

for _ in $(seq 1 20); do
  if ss -ltnH "( sport = :$PG_PORT )" 2>/dev/null | grep -q "127.0.0.1:$PG_PORT"; then
    break
  fi
  sleep 0.5
done
ss -ltnH "( sport = :$PG_PORT )" 2>/dev/null | grep -q "127.0.0.1:$PG_PORT" \
  || die "宿主回环转发 127.0.0.1:$PG_PORT 未就绪，查看 $I0_DATA_DIR/logs/pgproxy.log"

# 5. 启动本地 fixture 服务（只绑回环 127.0.0.1:5181，跨会话存活）
log "启动本地 RSS fixture 单元 $FIXTURE_UNIT（127.0.0.1:$FIXTURE_PORT）"
systemd-run --user --unit="$FIXTURE_UNIT" \
  --description="Syntopica I0 local RSS fixture server (127.0.0.1:$FIXTURE_PORT)" \
  --working-directory="$I0_DATA_DIR" \
  --property="StandardOutput=append:$I0_DATA_DIR/logs/fixture.log" \
  --property="StandardError=append:$I0_DATA_DIR/logs/fixture.log" \
  /usr/bin/env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY -u http_proxy -u https_proxy -u all_proxy \
  "$NODE_BIN" "$STACK_DIR/seed/fixture-server.mjs" --seed-dir "$I0_DATA_DIR/seed" --port "$FIXTURE_PORT"

for _ in $(seq 1 30); do
  if curl --noproxy '*' -s -m 2 "http://127.0.0.1:$FIXTURE_PORT/health" | grep -q '"ok":true'; then
    break
  fi
  sleep 0.5
done
curl --noproxy '*' -s -m 2 "http://127.0.0.1:$FIXTURE_PORT/health" | grep -q '"ok":true' \
  || die "fixture 服务未就绪，查看 $I0_DATA_DIR/logs/fixture.log"

# 6. 启动隔离应用单元（通过 env -u 彻底清除代理和父进程监听变量；DSN 仅经环境变量注入）
I0_DSN="host=127.0.0.1 user=syntopica_i0 password=syntopica_i0 dbname=syntopica_i0 port=${PG_PORT} sslmode=disable TimeZone=Asia/Shanghai"
log "启动隔离应用单元 $UNIT（0.0.0.0:$APP_PORT，cwd=$I0_DATA_DIR）"
systemd-run --user --unit="$UNIT" \
  --description="Syntopica I0 isolated benchmark app (port $APP_PORT)" \
  --working-directory="$I0_DATA_DIR" \
  --property="StandardOutput=append:$I0_DATA_DIR/logs/stdout.log" \
  --property="StandardError=append:$I0_DATA_DIR/logs/stdout.log" \
  --setenv="SERVER_LISTEN_ADDR=0.0.0.0:$APP_PORT" \
  --setenv="SERVER_MODE=release" \
  --setenv="DATABASE_MODE=external" \
  --setenv="DATABASE_DRIVER=postgres" \
  --setenv="DATABASE_DSN=$I0_DSN" \
  --setenv="STORAGE_ICON_DIR=$I0_DATA_DIR/data/icons" \
  --setenv="TRACE_SAMPLE_RATIO=0" \
  /usr/bin/env -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY -u http_proxy -u https_proxy -u all_proxy -u SYNTOPICA_PARENT_PID \
  "$I0_BIN"

log "等待应用 /health 就绪..."
READY=0
for _ in $(seq 1 60); do
  if i0_health | grep -q '"status":"ready"'; then
    READY=1
    break
  fi
  sleep 1
done
[ "$READY" = 1 ] || die "I0 应用 60s 内未 ready，查看 $I0_DATA_DIR/logs/stdout.log 与 app.log"

# 7. 起库即锁定无分析 / 无公网配置（与 seed.mjs 一致，确保 preflight --live 即刻可过）
curl --noproxy '*' -sf -X POST "http://127.0.0.1:$APP_PORT/api/analysis/pause" \
  -H 'Content-Type: application/json' -d '{"paused":true}' >/dev/null
curl --noproxy '*' -sf -X POST "http://127.0.0.1:$APP_PORT/api/settings/rsshub" \
  -H 'Content-Type: application/json' -d "{\"rsshub_base_url\":\"http://127.0.0.1:${FIXTURE_PORT}/disabled-rsshub\"}" >/dev/null
curl --noproxy '*' -sf -X POST "http://127.0.0.1:$APP_PORT/api/settings/proxy" \
  -H 'Content-Type: application/json' -d '{"http_proxy_url":""}' >/dev/null

# 8. 运行态预检（失败退出码 2 并落「禁止回放」）
bash "$STACK_DIR/preflight.sh" --live

if [ "$WITH_SEED" = 1 ]; then
  log "执行构造样本灌入..."
  node "$STACK_DIR/seed/seed.mjs" --out "$I0_DATA_DIR/seed" \
    --app "http://127.0.0.1:$APP_PORT" --fixture "http://127.0.0.1:$FIXTURE_PORT"
  bash "$STACK_DIR/preflight.sh" --live
else
  log "起栈完成。下一步灌入构造样本并复核："
  log "  node $STACK_DIR/seed/seed.mjs && bash $STACK_DIR/preflight.sh --live"
fi
