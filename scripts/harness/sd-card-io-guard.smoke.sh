#!/usr/bin/env bash
# Docker、df、journald 均用 fixture；不装 unit、不调用删除、不读真实数据库。
set -euo pipefail
src=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
SDG_FIXTURE=$(mktemp -d "${TMPDIR:-/tmp}/syntopica-guard-sd-card-io-pressure-smoke.XXXXXX")
trap 'rm -rf -- "$SDG_FIXTURE"' EXIT
export SDG_FIXTURE HOME="$SDG_FIXTURE/home"
export BOOT_CURRENT=cccccccc-cccc-cccc-cccc-cccccccccccc BOOT_PREVIOUS=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
mkdir -p "$HOME" "$SDG_FIXTURE/bin"
export PATH="$SDG_FIXTURE/bin:$PATH"
unset SDG_IO_WARN_MS SDG_IO_CRIT_MS SDG_DISK_MIN_FREE SDG_WAL_MAX SDG_DEAD_TUP_PCT SDG_PG_CONTAINER

cat > "$SDG_FIXTURE/bin/docker" <<'STUB'
#!/usr/bin/env bash
set -eu
cd "$SDG_FIXTURE"
case $1 in
    exec)
        [[ $2 == -e && $3 == *default_transaction_read_only=on* && $4 == "${EXPECT_PG_CONTAINER:-syntopica-postgres}" && $5 == psql ]]
        [[ ${PG_UNREACHABLE:-0} != 1 ]] || exit 1
        sql=${!#}
        case $sql in
            'SELECT wal_bytes,'*)
                if [[ -f advanced ]]; then
                    [[ ${WAL_TIMEOUT:-0} != 1 ]] || exit 124
                    echo '1300|10|103'
                else echo '1000|10|100'; fi ;;
            'SELECT coalesce(sum(size),0) FROM pg_ls_waldir()') printf '%s\n' "${WAL_BYTES:-1000}" ;;
            'SELECT relname, pg_relation_size(relid),'*)
                [[ $sql == *'pg_table_size(relid) - pg_relation_size(relid)'* && $sql == *pg_indexes_size* && $sql == *pg_total_relation_size* ]]
                printf '%s\n' \
                    "otel_spans|512|256|256|1024|${LIVE_COUNT:-60}|${DEAD_COUNT:-2}" \
                    "semantic_labels|1024|512|512|2048|${SEM_LIVE:-100}|${SEM_DEAD:-0}" \
                    'topic_tag_embeddings|4096|1800000000|512|1800004608|80|0' ;;
            'SELECT coalesce(state,'*)
                [[ $sql != *query* && $sql == *"coalesce(wait_event,'-')"* && $sql == *'GROUP BY 1,2,3'* ]]
                printf '%s\n' 'active|IO|DataFileRead|1' 'active|IO|WALSync|1' ;;
            'SELECT row_to_json(s) FROM pg_stat_checkpointer s') echo '{"num_timed":2}' ;;
            'SELECT pid,relid,phase,'*) : ;;
            *) printf '%s\n' "$sql" >> unexpected; exit 1 ;;
        esac ;;
    logs)
        [[ $* == "logs --timestamps --since ${SDG_FORENSICS_SINCE:-48h} --tail ${SDG_FORENSICS_TAIL:-20000} -- ${EXPECT_PG_CONTAINER:-syntopica-postgres}" ]]
        touch logs_called
        if [[ -f pg-logs ]]; then cat pg-logs >&2; fi
        [[ ${LOGS_FAIL:-0} != 1 ]] ;;
    ps)
        [[ $* == *'--filter label=org.testcontainers=true'* ]]
        cat ids ;;
    container)
        [[ $2 == inspect && $3 == --format && $4 == '{{json .}}' ]]
        id=${!#}; index=$((10#${id: -2}))
        created=$(date -u -d '3 hours ago' +%FT%TZ)
        started=$created; state=exited; image=postgres:18
        labels='"org.testcontainers":"true"'; mounts=',"Mounts":[{"Type":"volume"}]'
        case $index in
            1) name=Syntopica-Postgres ;;
            2) name=test-old; state=running ;;
            3) name=test-restarted; state=running; started=$(date -u -d '2 minutes ago' +%FT%TZ) ;;
            4) name=test-exited ;;
            5) name=test-created; state=created; started=0001-01-01T00:00:00Z ;;
            6) name=manual-untagged; labels='' ;;
            7) name=compose-renamed; labels+=',"com.docker.compose.project":"production"' ;;
            8) name=bind-renamed; mounts=',"Mounts":[{"Type":"bind"}]' ;;
            9) name=reaper-renamed; labels+=',"org.testcontainers.reaper":"true"' ;;
            10) name=janitor-renamed; labels+=',"org.testcontainers.ryuk":"true"' ;;
            11) name=image-renamed; image=testcontainers/ryuk:latest ;;
            12) name=unknown-mounts; mounts='' ;;
            13) exit 1 ;;
            14) name=test-recheck; state=running; started=2020-01-01T00:00:00
                if [[ -f inspected ]]; then started+=.000000002Z; else touch inspected; started+=.000000001Z; fi ;;
            *) exit 1 ;;
        esac
        printf '{"Id":"%s","Name":"/%s","Created":"%s","Config":{"Image":"%s","Labels":{%s}},"State":{"Status":"%s","StartedAt":"%s"}%s}\n' \
            "$id" "$name" "$created" "$image" "$labels" "$state" "$started" "$mounts" ;;
    *) touch forbidden_docker; exit 99 ;;
esac
STUB
cat > "$SDG_FIXTURE/bin/df" <<'STUB'
#!/usr/bin/env bash
case "$*" in
    '--output=source /') printf 'Filesystem\n/dev/mmcblk93p2\n' ;;
    '-B1 --output=size,avail /') printf '1B-blocks Avail\n100000000000 %s\n' "${FREE_BYTES:-45000000000}" ;;
    *) exit 1 ;;
esac
STUB
cat > "$SDG_FIXTURE/bin/readlink" <<'STUB'
#!/usr/bin/env bash
[[ ${!#} == /dev/mmcblk93p2 ]] && echo '/dev/mmcblk93p2'
STUB
cat > "$SDG_FIXTURE/bin/systemd-analyze" <<'STUB'
#!/usr/bin/env bash
if [[ ${STORAGE:-persistent} == unavailable ]]; then exit 127; fi
printf '# /etc/systemd/journald.conf\n[Journal]\nStorage=persistent\n\n# /usr/lib/systemd/journald.conf.d/40-rpi-volatile-storage.conf\n[Journal]\n  Storage=%s  \n[Other]\nStorage=persistent\n' "${STORAGE:-persistent}"
STUB
cat > "$SDG_FIXTURE/bin/journalctl" <<'STUB'
#!/usr/bin/env bash
printf 'IDX BOOT ID FIRST ENTRY LAST ENTRY\n'
if [[ ${DROP_BOOT:-0} == 1 ]]; then
    echo '-1 aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa older-boot'
else
    printf -- '-1 %s previous-boot\n' "$BOOT_PREVIOUS"
fi
printf '0 %s current-boot\n' "${BOOT_CURRENT//-/}"
STUB
cat > "$SDG_FIXTURE/bin/ps" <<'STUB'
#!/usr/bin/env bash
[[ $* == '-eo stat=,pid=,comm=' ]]
printf 'D 123 io-worker\nS 124 not-blocked\n'
STUB
cat > "$SDG_FIXTURE/runner" <<'STUB'
#!/usr/bin/env bash
source "$1"
shift
boot_id() { printf '%s\n' "$BOOT_CURRENT"; }
disk_counters() {
    [[ ${MISSING_IO:-0} != 1 ]] || return 1
    if [[ -f $SDG_FIXTURE/advanced ]]; then
        read_diskstats "$1" "$SDG_FIXTURE/diskstats.after"
    else
        read_diskstats "$1" "$SDG_FIXTURE/diskstats.before"
    fi
}
uptime_seconds() { if [[ -f $SDG_FIXTURE/advanced ]]; then echo 103; else echo 100; fi; }
sleep() { [[ $* == 3 ]] && touch "$SDG_FIXTURE/advanced"; }
if [[ ${VERIFY_RECHECK:-0} == 1 ]]; then
    parse_args --force-running
    container_candidate "$1" && { printf '\n'; container_candidate "$1"; }
else
    main "$@"
fi
STUB
chmod +x "$SDG_FIXTURE/bin/"*
# 附加分区行，确保以整块设备采样。
printf '179 0 mmcblk93 100 0 200 1000 200 0 300 2000 0 500 300 0 0\n179 1 mmcblk93p2 7 0 8 9 0 0 0 0 0 0 0\n' > "$SDG_FIXTURE/diskstats.before"
set_io() {
    local sum_ms=$1 ops=${2:-10} inflight=${3:-0} weighted=${4:-600}
    printf '179 0 mmcblk93 %s 0 203 %s 200 0 305 2000 %s 620 %s 0 0\n' \
        "$((100 + ops))" "$((1000 + sum_ms))" "$inflight" "$weighted" > "$SDG_FIXTURE/diskstats.after"
}

fail() { printf 'FAIL: %s\n%s\n' "$*" "${out:-}" >&2; exit 1; }
ok() { printf 'ok - %s\n' "$*"; }
contains() { [[ $out == *"$1"* ]] || fail "缺少: $1"; }
excludes() { [[ $out != *"$1"* ]] || fail "不应出现: $1"; }
id_for() { printf '%064d\n' "$1"; }
boot_file="$HOME/.syntopica/logs/.journald-boot-id"
run() {
    local expect=$1 status=0
    shift
    rm -f -- "$SDG_FIXTURE/advanced" "$SDG_FIXTURE/inspected"
    if [[ ${FIRST_BOOT:-0} == 1 ]]; then
        rm -f -- "$boot_file"
    else
        mkdir -p "${boot_file%/*}"
        printf '%s\n' "$BOOT_PREVIOUS" > "$boot_file"
    fi
    out=$(bash "$SDG_FIXTURE/runner" "$src/sd-card-io-guard.sh" "$@") || status=$?
    [[ $status == "$expect" ]] || fail "退出码: 期望 $expect，实际 $status"
    [[ ! -e $SDG_FIXTURE/forbidden_docker ]] || fail 'fixture 验收出现未允许的 Docker 命令'
}

set_io 44
for n in {1..13}; do id_for "$n"; done > "$SDG_FIXTURE/ids"
run 0 --max-running-age 3600
for name in Syntopica-Postgres manual-untagged compose-renamed bind-renamed reaper-renamed janitor-renamed image-renamed; do
    excludes "$name"
done
contains "身份不明，保留 id=$(id_for 12)"
contains "身份不明，保留 id=$(id_for 13)"
excludes '候选 unknown-mounts'
ok 'R-5：Compose、bind、回收器标签/镜像、生产库名排除；字段缺失和 inspect 失败仅报告'
contains 'test-old (running) 已超龄，疑似无主，仅报告'
contains 'test-restarted (running) 未超龄，仅报告'
excludes '候选 test-old'; excludes '候选 test-restarted'
contains '候选 test-exited (exited)'; contains '候选 test-created (created)'
run 0 --force-running
contains '候选 test-old (running)'; excludes '候选 test-restarted'
VERIFY_RECHECK=1 run 0 "$(id_for 14)"
contains 'StartedAt=2020-01-01T00:00:00.000000001Z'; contains 'StartedAt=2020-01-01T00:00:00.000000002Z'
ok 'R-6：旧创建但刚重启、超龄 running 默认只报告；exited/created 可候选；强制候选包含完整启动时间供复核'
: > "$SDG_FIXTURE/ids"

FREE_BYTES=6000000000 run 1
contains '[CRIT] disk:'; contains '6000000000B (6.00%)'
SDG_DISK_MIN_FREE='0%,5000000000' FREE_BYTES=4000000000 run 1
contains '[CRIT] disk:'; contains '4000000000B'
ok '磁盘百分比或字节任一越线都告警并返回 1'
WAL_BYTES=2100000000 run 0 --quiet
contains '[WARN] wal: WAL 目录 2100000000B'
ok 'WAL 目录越线只 WARN，退出码为 0'

SEM_LIVE=0 SEM_DEAD=213 run 0
contains '[skipped] tables: semantic_labels heap=1024B toast≈512B（含 FSM/VM） index=512B 总=2048B；死元组占比不判定（活元组=0'
excludes '死元组占比=100.00%'
printf '%s\n' "$(grep 'semantic_labels' <<< "$out")"
LIVE_COUNT=1000 DEAD_COUNT=500 run 0 --quiet
contains '[WARN] tables: otel_spans heap=512B toast≈256B（含 FSM/VM） index=256B 总=1024B；死元组占比=33.33%（代理指标，非膨胀率'
ok 'R-8：活元组为 0 时只报分项体积；有活元组且死元组越线时明示是代理指标'

STORAGE=volatile run 1
contains 'Storage=volatile'; contains '# /usr/lib/systemd/journald.conf.d/40-rpi-volatile-storage.conf'
ok 'R-10：段外的 Storage=persistent 覆盖不了 [Journal] 段内 volatile'
DROP_BOOT=1 run 1
contains "上一轮 boot 已被丢弃：id=$BOOT_PREVIOUS"
[[ $(<"$boot_file") == "${BOOT_CURRENT//-/}" ]] || fail '应记录当前 boot ID'
FIRST_BOOT=1 run 0
contains '[skipped] journald: 已记录基线，待下次重启验证'; excludes '[OK] journald'
[[ $(<"$boot_file") == "${BOOT_CURRENT//-/}" ]] || fail '应建立 boot ID 基线'
ok 'R-10：有更早历史却缺上一轮 ID 报 CRIT；首次记录基线只报 skipped'
run 0 --quiet
contains '[INFO] sd-card-io-guard: 检查 7 项，正常 7，跳过 0，越线 0；PG 取证追加 0 行'
[[ $out != *$'\n'* ]] || fail '全正常 quiet 应只有一行摘要'
STORAGE=unavailable run 0 --quiet
contains '跳过 1（跳过：journald）'
printf '%s\n' "$out"
ok 'R-11：全正常 quiet 有一行摘要；关键项跳过点名并给原因'

set_io 0 0 2
run 0
contains '[WARN] io: mmcblk93 IO 停滞：本窗口无完成请求，但在途/队列未降'; excludes '[OK] io:'; excludes '0.00ms'
set_io 0 0 0
run 0; contains '[WARN] io: mmcblk93 IO 停滞'; excludes '[OK] io:'
cp "$SDG_FIXTURE/diskstats.before" "$SDG_FIXTURE/diskstats.after"
run 0
contains '[skipped] io: mmcblk93 无 IO 样本，本窗口不判定'; excludes '[OK] io:'; excludes '0.00ms'
ok 'R-7：零完成且仍有在途或队列增长时 WARN，完全空闲时 skipped，均无 0ms 健康结论'

set_io 44
run 0; contains '[OK] io: mmcblk93 每次 IO 服务时间=4.40ms IOPS=3.33'
printf '%s\n' "${out%%$'\n'*}"
set_io 360
run 0; contains '[OK] io: mmcblk93 每次 IO 服务时间=36.00ms IOPS=3.33'
printf '%s\n' "${out%%$'\n'*}（默认告警线 40ms）"
SDG_IO_WARN_MS=35 run 0; contains '[WARN] io: mmcblk93 每次 IO 服务时间=36.00ms IOPS=3.33'
printf '%s\n' "${out%%$'\n'*}（测试覆盖告警线 35ms）"
set_io 440 100
run 0; contains '[OK] io: mmcblk93 每次 IO 服务时间=4.40ms IOPS=33.33'
ok '高 IOPS 但延迟 4.4ms 不报越线'
set_io 1430
run 1
contains '[CRIT] io: mmcblk93 每次 IO 服务时间=143.00ms IOPS=3.33'
contains '请求量未增加，是每次 IO 变慢'; contains '[INFO] snapshot: 已保存'
printf '%s\n' "${out%%$'\n'*}"
shopt -s nullglob
files=("$HOME/.syntopica/logs/"io-snapshot-*.txt)
[[ ${#files[@]} == 1 ]] || fail '阻断应写一份快照'
snapshot_file=${files[0]}
out=$(<"$snapshot_file")
contains '[load / 运行队列]'; contains 'SwapTotal:'; contains '平均队列深度=0.10'
contains 'D 123 io-worker'; excludes not-blocked
contains 'WAL 增量=300B 窗口=3.00s WAL 速率=100B/s'
contains 'active|IO|DataFileRead|1'; contains 'active|IO|WALSync|1'; excludes INCOMPLETE
contains 'checkpoint 累计统计'; contains '非当前进度'; contains '{"num_timed":2}'; contains 'pg_stat_progress_vacuum:'
[[ ${out##*$'\n'} == 无 ]] || fail '无 autovacuum 时写无'
[[ ! -e $SDG_FIXTURE/unexpected ]] || fail '出现未预期 SQL'
ok 'R-9：阻断快照含具体等待事件、不含 SQL 文本；区分 checkpoint 累计与 vacuum 当前进度'

set_io 44
run 0 --snapshot --json
printf '%s' "$out" | python3 -c 'import json, sys; d=json.load(sys.stdin); assert d["exit_code"] == 0; assert any(f["check"] == "snapshot" for f in d["findings"])'
files=("$HOME/.syntopica/logs/"io-snapshot-*.txt)
[[ ${#files[@]} == 2 ]] || fail '手动快照应另外写一份'
ok '显式 --snapshot 在正常态也留档；--json 可解析'
WAL_TIMEOUT=1 run 1 --snapshot
contains '[WARN] snapshot: 快照采集不完整：'; excludes '[INFO] snapshot: 已保存'
snapshot_line=$(grep -F '[WARN] snapshot: ' <<< "$out")
out=$(<"${snapshot_line##*快照采集不完整：}")
contains 'INCOMPLETE: WAL 增量缺失（末样采样超时）'; contains 'active|IO|WALSync|1'
ok 'R-9：WAL 末样超时保留部分快照，标 INCOMPLETE 并返回 1'
MISSING_IO=1 run 1 --snapshot
contains '[WARN] snapshot: 快照采集不完整：'
snapshot_line=$(grep -F '[WARN] snapshot: ' <<< "$out")
out=$(<"${snapshot_line##*快照采集不完整：}")
contains 'INCOMPLETE: IO 采样缺失'
ok 'R-9：IO 采样缺失同样标 INCOMPLETE 并返回 1'
archive="$HOME/.syntopica/logs/pg-forensics-$(date +%Y%m).log"
previous_archive="$HOME/.syntopica/logs/pg-forensics-$(date -d "$(date +%Y-%m-01) -1 day" +%Y%m).log"
state="$HOME/.syntopica/logs/.pg-forensics-state"
pg_line='2026-12-10T07:00:00.123456789Z 2026-12-10 07:00:00.123 UTC [42] LOG:  '
for n in {1..205}; do printf '%scheckpoint starting: fixture %s\n' "$pg_line" "$n"; done > "$SDG_FIXTURE/pg-logs"
cp "$SDG_FIXTURE/pg-logs" "$SDG_FIXTURE/expected-archive"
run 0
contains '[OK] forensics: PG 取证日志本轮追加 205 行'
cmp -s "$archive" "$SDG_FIXTURE/expected-archive" || fail '第一批归档内容有误'
[[ $(wc -l < "$state") == 200 ]] || fail '指纹缓存应保留 200 条'
# 上月已归档但不在指纹缓存里的行不应写入本月。
vacuum="${pg_line}automatic vacuum of table fixture"
printf '%s\n' "${pg_line}checkpoint complete: previous month" > "$previous_archive"
printf '%s\n' "$vacuum" >> "$SDG_FIXTURE/expected-archive"
{
    printf '%s\n' "$vacuum"
    cat "$archive" "$previous_archive"
    printf '%s\n' "$vacuum" "${pg_line/LOG:/STATEMENT:}SELECT 'automatic vacuum'"
} > "$SDG_FIXTURE/pg-logs"
SDG_PG_CONTAINER=fixture-pg EXPECT_PG_CONTAINER=fixture-pg run 0 --quiet --json
python3 -c 'import json, sys; f=[x for x in json.load(sys.stdin)["findings"] if x["check"] == "forensics"]; assert len(f)==1 and "追加 1 行" in f[0]["message"]' <<< "$out"
run 0 --quiet
contains 'PG 取证追加 0 行'
[[ $out != *$'\n'* ]] || fail '归档成功不应增加 quiet 输出行'
cmp -s "$archive" "$SDG_FIXTURE/expected-archive" || fail '第二批应只追加一条新日志'
[[ $(<"$previous_archive") == "${pg_line}checkpoint complete: previous month" ]] || fail '不应修改旧月份归档'
ok '3.8：两批重叠超过 200 行（含上月重复及同时间戳新行），只追加新行，重跑追加 0 行'

# R-23/R-24：窗口必须比巡检周期宽（否则每轮晚点就永久缺一段），
# 且 vacuum 的续行（I/O timings / WAL usage）必须一起归档——那才是“多贵”的证据。
grep -q 'SDG_FORENSICS_SINCE:-48h' "$(dirname "$0")/sd-card-io-guard.sh" || fail 'R-23：归档窗口默认应为 48h（需宽于 24h 巡检周期）'
vac_header="${pg_line}automatic vacuum of table fixture: index scans: 1"
{
    printf '%s\n' "$vac_header"
    printf '2026-12-10T07:00:01.000000001Z \tpages: 0 removed, 10 remain\n'
    printf '2026-12-10T07:00:01.000000002Z \tI/O timings: read: 1234.567 ms, write: 8.000 ms\n'
    printf '2026-12-10T07:00:01.000000003Z \tWAL usage: 3 records, 1 full page images, 4096 bytes\n'
    # 紧随其后的“别条”多行消息不能被当成续行吞进来
    printf '%s\n' "${pg_line}recovery finished"
    printf '2026-12-10T07:00:02.000000001Z \tshould-not-be-archived\n'
} > "$SDG_FIXTURE/pg-logs"
rm -f "$SDG_FIXTURE/logs_called"
run 0
# 续行进的是归档文件，不是 stdout——要核对文件本身。
grep -q 'I/O timings: read: 1234.567 ms' "$archive" || fail 'R-24：vacuum 续行 I/O timings 未归档'
grep -q 'WAL usage: 3 records' "$archive" || fail 'R-24：vacuum 续行 WAL usage 未归档'
if grep -q 'should-not-be-archived' "$archive"; then fail 'R-24：别条消息的续行被误收'; fi
# 后面「读取失败不应归档部分日志」以 expected-archive 为基线，这里同步重设基线。
cp -- "$archive" "$SDG_FIXTURE/expected-archive"
ok 'R-23/R-24：归档窗口宽于巡检周期；vacuum 续行（I/O timings、WAL usage）随表头归档，别条续行不误收'

printf '%s\n' "${pg_line}checkpoint complete: failed stream" > "$SDG_FIXTURE/pg-logs"
LOGS_FAIL=1 run 0
contains '[WARN] forensics:'
cmp -s "$archive" "$SDG_FIXTURE/expected-archive" || fail 'Docker 读取失败不应归档部分日志'
rm -f -- "$SDG_FIXTURE/logs_called"
PG_UNREACHABLE=1 run 0
contains '[skipped] forensics: PG 不可达'
[[ ! -e $SDG_FIXTURE/logs_called ]] || fail 'PG 不可达时不应读取 Docker 日志'
ok '3.8：Docker 读取失败只 WARN，PG 不可达时跳过归档'
printf 'PASS: sd-card-io-guard smoke\n'
