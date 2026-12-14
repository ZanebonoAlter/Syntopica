#!/usr/bin/env bash
# sd-card-io-guard.sh — SD 卡 IO、空间、测试容器和系统日志巡检。
# 与业务 scheduler / quality-gate 分工：它们管应用任务和代码门禁；本脚本是宿主机
# 短时巡检，不依赖常驻采集器。数据库只读，系统配置只查不改。
#
# D1/D2：3 秒内按已完成读写计算每次 IO 服务时间，同时给 IOPS。低吞吐不代表卡健康。
#         有完成样本时按服务时间判定：40ms 告警，100ms 阻断并落现场；无完成但有在途时报停滞。
#         IOPS 与延迟并列输出仅供参考，单看 IOPS 会误判，故不参与判定也不写进结论句。
#         表卫生只看大小和死元组估计；活元组统计为 0 时占比不可信，跳过不告警，不自动维护。
# D7/D8：仅回收带 testcontainers=true 标签且退出、未启动或运行超龄的容器。
#         超龄按本次启动时间算；运行中默认只报告，删前复核身份、状态和启动时间。
# D9：只认合并配置 [Journal] 段的 Storage，并用本地基线核对上一轮观察到的 boot ID。
#
# 装：     bash scripts/harness/sd-card-io-guard.sh --install（timer 含 --apply）
# 调周期： 改 ~/.config/systemd/user/ 下 .timer 的 OnCalendar，再 daemon-reload 并重启 timer
# 查日志： journalctl --user -u syntopica-sd-card-io-guard.service -n 50
# 卸：     bash scripts/harness/sd-card-io-guard.sh --uninstall
# 退出码：0 正常、WARN 或跳过；1 阻断或快照不完整；2 参数或安装操作错误。
set -uo pipefail
export LC_ALL=C
PG_CONTAINER=${SDG_PG_CONTAINER:-syntopica-postgres}

usage() {
    printf '%s\n' \
        '用法: sd-card-io-guard.sh [--apply|--dry-run] [--snapshot] [--quiet] [--json]' \
        '                         [--force-running] [--max-running-age SECONDS] [--install|--uninstall] [--help]' \
        '默认 dry-run；只有 --apply --force-running 同用才可能移除超龄运行中容器。' \
        '  --quiet 省略正常/跳过明细，末尾汇总；--snapshot 写入 ~/.syntopica/logs/。' \
        '每轮（含 dry-run）追加 PG 取证日志到 ~/.syntopica/logs/；SDG_PG_CONTAINER 指定 PG 容器。' \
        '阈值环境变量（默认）: SDG_IO_WARN_MS=40 SDG_IO_CRIT_MS=100 SDG_DEAD_TUP_PCT=30' \
        '  SDG_DISK_MIN_FREE=10%,5000000000（百分比、字节可单填或逗号并列；任一越线即阻断）' \
        '  SDG_WAL_MAX=2000000000（字节）；--max-running-age 默认 7200 秒。' \
        '判读: 无完成 IO 不判延迟；有完成 IO 时以服务时间（ms/op）为准，IOPS 仅供参考。'
}

die() { printf 'sd-card-io-guard: %s\n' "$*" >&2; exit 2; }
uint() { [[ $1 =~ ^(0|[1-9][0-9]{0,17})$ ]]; }
number() { [[ $1 =~ ^[0-9]{1,18}(\.[0-9]{1,6})?$ ]]; }

parse_args() {
    local arg_count=$#
    apply=0; force_running=0; snapshot=0; quiet=0; json=0; mode=check; max_age=7200
    while (($#)); do
        case $1 in
            --apply) apply=1 ;;
            --dry-run) apply=0 ;;
            --force-running) force_running=1 ;;
            --snapshot) snapshot=1 ;;
            --quiet) quiet=1 ;;
            --json) json=1 ;;
            --install|--uninstall)
                [[ $mode == check && $# == 1 && $arg_count == 1 ]] || die '安装/卸载参数须单独使用'
                mode=${1#--} ;;
            --max-running-age)
                shift
                uint "${1:-}" || die '--max-running-age 需要非负整数秒'
                max_age=$1 ;;
            --help|-h) usage; exit 0 ;;
            *) die "未知参数: $1（用 --help 查看用法）" ;;
        esac
        shift
    done
}

thresholds() {
    io_warn=${SDG_IO_WARN_MS:-40}; io_crit=${SDG_IO_CRIT_MS:-100}
    wal_max=${SDG_WAL_MAX:-2000000000}; dead_pct=${SDG_DEAD_TUP_PCT:-30}
    local disk=${SDG_DISK_MIN_FREE:-10%,5000000000}
    disk_pct=0; disk_bytes=0
    if [[ $disk == *,* ]]; then
        [[ ${disk%,*} == *% ]] || die 'SDG_DISK_MIN_FREE 应为 百分比%,字节'
        disk_pct=${disk%,*}; disk_pct=${disk_pct%\%}; disk_bytes=${disk#*,}
    elif [[ $disk == *% ]]; then
        disk_pct=${disk%%%}
    else
        disk_bytes=$disk
    fi
    number "$disk_pct" && uint "$disk_bytes" || die 'SDG_DISK_MIN_FREE 无效'
    number "$io_warn" && number "$io_crit" && number "$dead_pct" && uint "$wal_max" || die '阈值须为非负数（字节须为整数）'
    awk -v w="$io_warn" -v c="$io_crit" -v d="$dead_pct" -v p="$disk_pct" \
        'BEGIN { exit !(w > 0 && c > w && d <= 100 && p <= 100) }' || die 'IO 阈值须满足 0 < WARN < CRIT；百分比须在 0 到 100'
    if ((json)); then command -v python3 >/dev/null || die '--json 需要 python3'; fi
}

unit_action() {
    local stem=syntopica-sd-card-io-guard dst="$HOME/.config/systemd/user" src
    src=$(dirname -- "${BASH_SOURCE[0]}")/systemd
    systemctl --user show-environment >/dev/null || die '用户级 systemd 不可用'
    if [[ $mode == install ]]; then
        mkdir -p -- "$dst" && cp -- "$src/$stem.service" "$src/$stem.timer" "$dst/" &&
            systemctl --user daemon-reload && systemctl --user enable --now "$stem.timer" || die '安装失败'
        printf '已安装 %s.timer；查日志: journalctl --user -u %s.service -n 50\n' "$stem" "$stem"
    else
        if [[ -f $dst/$stem.timer ]]; then
            systemctl --user disable --now "$stem.timer" || die '停用 timer 失败'
        fi
        if [[ -f $dst/$stem.service ]]; then
            systemctl --user stop "$stem.service" || die '停止 service 失败'
        fi
        rm -f -- "$dst/$stem.service" "$dst/$stem.timer" && systemctl --user daemon-reload || die '卸载失败'
        printf '已卸载 %s.timer 和 .service\n' "$stem"
    fi
}

report() {
    local level=$1 check=$2 message=$3
    if [[ $level == CRIT ]]; then rc=1; fi
    if ((quiet)); then
        case $level in
            WARN|CRIT) check_levels[$check]=over ;;
            OK) : "${check_levels[$check]:=OK}" ;;
            skipped)
                if [[ ${check_levels[$check]:-} != over ]]; then check_levels[$check]=skipped; fi
                skipped_details+=("$check") ;;
        esac
        if [[ $level == OK || $level == skipped ]] && [[ $json != 1 || $check != forensics ]]; then return 0; fi
    fi
    if ((json)); then
        findings+=("$level" "$check" "$message")
    else
        printf '[%s] %s: %s\n' "$level" "$check" "$message"
    fi
}

quiet_summary() {
    local check normal=0 skipped=0 over=0 details=
    for check in io disk wal tables forensics containers journald; do
        case ${check_levels[$check]:-} in
            OK) ((normal+=1)) ;;
            skipped) ((skipped+=1)) ;;
            over) ((over+=1)) ;;
        esac
    done
    if ((${#skipped_details[@]})); then
        # 去重后只留「哪项跳过」——同一检查可能报多条 skipped，摘要只该出现一次。
        local uniq=() seen
        for seen in "${skipped_details[@]}"; do
            [[ " ${uniq[*]-} " == *" $seen "* ]] || uniq+=("$seen")
        done
        printf -v details '%s、' "${uniq[@]}"
        details="（跳过：${details%、}）"
    fi
    local forensics=
    if [[ -n $pg_forensics_count ]]; then forensics="；PG 取证追加 $pg_forensics_count 行"; fi
    report INFO sd-card-io-guard "检查 7 项，正常 $normal，跳过 $skipped$details，越线 $over$forensics"
}

emit_json() {
    printf '%s\0' "${findings[@]}" | python3 -c '
import json, sys
fields = sys.stdin.buffer.read().decode("utf-8", "replace").split("\0")[:-1]
print(json.dumps({"exit_code": int(sys.argv[1]), "findings": [
    dict(level=level, check=check, message=message)
    for level, check, message in zip(fields[::3], fields[1::3], fields[2::3])
]}, ensure_ascii=False))' "$rc"
}

root_device() {
    local source node
    source=$(df --output=source / 2>/dev/null | awk 'NR == 2 {print $1}') || return 1
    [[ $source == /dev/* ]] || return 1
    node=$(readlink -f -- "$source") || return 1
    node=${node##*/}
    if [[ -f /sys/class/block/$node/partition ]]; then
        node=$(readlink -f -- "/sys/class/block/$node") || return 1
        node=${node%/*}; node=${node##*/}
    else
        case $node in mmcblk[0-9]*p[0-9]*|nvme[0-9]*n[0-9]*p[0-9]*) node=${node%p*} ;; esac
    fi
    printf '%s\n' "$node"
}

read_diskstats() {
    awk -v dev="$1" '$3 == dev && NF >= 14 {print $4,$6,$7,$8,$10,$11,$13,$14,$12; found=1; exit}
        END {if (!found) exit 1}' "$2"
}

disk_counters() { read_diskstats "$1" /proc/diskstats; }

uptime_seconds() { awk '{print $1}' /proc/uptime; }

io_delta() {
    local before=$1 after=$2 elapsed=$3
    printf '%s\n%s\n' "$before" "$after" | awk -v seconds="$elapsed" -v warn="$io_warn" -v crit="$io_crit" '
        NF != 9 {exit 1}
        {for(i=1;i<=9;i++) if ($i !~ /^[0-9]+$/) exit 1}
        NR == 1 {for(i=1;i<=8;i++) first[i]=$i; next}
        NR == 2 {
            if (seconds <= 0) exit 1
            for(i=1;i<=8;i++) {d[i]=$i-first[i]; if (d[i] < 0) exit 1}
            ops=d[1]+d[4]
            if (ops == 0) {
                printf "%s - 0 %.1f 0 0 %.2f %s\n", ($9>0 || d[8]>0 ? "stalled" : "skipped"),d[7]/(seconds*10),d[8]/(seconds*1000),$9
                next
            }
            ms=(d[3]+d[6])/ops
            level=ms>=crit ? "CRIT" : (ms>=warn ? "WARN" : "OK")
            # diskstats 的扇区固定按 512 字节换算；加权 IO 毫秒可估平均队列深度。
            printf "%s %.2f %.2f %.1f %.0f %.0f %.2f\n", level,ms,ops/seconds,d[7]/(seconds*10),d[2]*512/seconds,d[5]*512/seconds,d[8]/(seconds*1000)
        }'
}

pg() {
    timeout -k 1s 2s docker exec -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=1500' \
        "$PG_CONTAINER" psql -X -U postgres -d syntopica -tAc "$1" 2>/dev/null
}

wal_sample() {
    pg "SELECT wal_bytes, coalesce(extract(epoch FROM stats_reset),0), extract(epoch FROM clock_timestamp()) FROM pg_stat_wal"
}

check_io() {
    local before= after= start= end= elapsed delta level ms iops util rbps wbps queue inflight note
    IO_SAMPLED=0
    DEVICE=$(root_device) || DEVICE=
    # 必须提前取 WAL 基线，才能在发现阻断后回看同一轮，而不额外等一轮。
    WAL_BEFORE_STATUS=0
    WAL_BEFORE=$(wal_sample) || WAL_BEFORE_STATUS=$?
    IO_LINE='skipped：找不到根分区对应的磁盘计数器'
    if [[ -n $DEVICE ]] && before=$(disk_counters "$DEVICE") && start=$(uptime_seconds); then
        sleep 3
        end=$(uptime_seconds) || end=
        after=$(disk_counters "$DEVICE") || after=
        elapsed=$(awk -v a="$start" -v b="$end" 'BEGIN {print b-a}')
        IO_LINE='skipped：磁盘计数器缺失或重置'
        if delta=$(io_delta "$before" "$after" "$elapsed"); then
            IO_SAMPLED=1
            read -r level ms iops util rbps wbps queue inflight <<< "$delta"
            case $level in
                stalled)
                    IO_LINE="$DEVICE IO 停滞：本窗口无完成请求，但在途/队列未降（在途=$inflight，平均队列深度=$queue）"
                    report WARN io "$IO_LINE"; return ;;
                skipped)
                    IO_LINE="$DEVICE 无 IO 样本，本窗口不判定"
                    report skipped io "$IO_LINE"; return ;;
            esac
            note='延迟未越线'
            if [[ $level != OK ]]; then
                note='每次 IO 变慢，不能仅凭请求量或繁忙度判正常'
                if awk -v i="$iops" 'BEGIN {exit !(i < 10)}'; then
                    note='请求量未增加，是每次 IO 变慢（本窗口 IOPS 为个位数）'
                fi
            fi
            IO_LINE="$DEVICE 每次 IO 服务时间=${ms}ms IOPS=$iops 繁忙度=${util}% 读=${rbps}B/s 写=${wbps}B/s 平均队列深度=$queue；$note"
            report "$level" io "$IO_LINE"
            if [[ $level == CRIT ]]; then snapshot=1; fi
            return
        fi
    fi
    report skipped io "${IO_LINE#skipped：}"
}

check_disk() {
    local data total available pct level
    data=$(df -B1 --output=size,avail / 2>/dev/null | awk 'NR == 2 && $1 > 0 && $2 >= 0 {print $1, $2}') || data=
    if [[ -z $data ]]; then report skipped disk '无法读取根分区水位'; return; fi
    read -r total available <<< "$data"
    read -r level pct < <(awk -v t="$total" -v a="$available" -v p="$disk_pct" -v b="$disk_bytes" \
        'BEGIN { free=100*a/t; printf "%s %.2f\n", (free<p || a<b ? "CRIT" : "OK"),free }')
    report "$level" disk "根分区可用 ${available}B (${pct}%)；告警下限 ${disk_bytes}B 或 ${disk_pct}%（任一越线）"
}

check_pg() {
    local data name heap toast indexes total live dead pct level seen='|' table sizes note
    # 仅查询元数据和估计计数，不扫描表或 TOAST。
    if data=$(pg "SELECT coalesce(sum(size),0) FROM pg_ls_waldir()") && uint "$data"; then
        pg_reachable=1
        level=OK; if ((data > wal_max)); then level=WARN; fi
        report "$level" wal "WAL 目录 ${data}B；告警上限 ${wal_max}B"
    else
        report skipped wal '无法读取 pg_ls_waldir()（PG 不可达、超时或权限不足）'
    fi
    if ! data=$(pg "SELECT relname, pg_relation_size(relid), pg_table_size(relid) - pg_relation_size(relid),
        pg_indexes_size(relid), pg_total_relation_size(relid), n_live_tup, n_dead_tup
        FROM pg_stat_user_tables WHERE schemaname='public'
        AND relname IN ('otel_spans','topic_tag_embeddings','semantic_labels') ORDER BY relname"); then
        report skipped tables '无法读取表统计（PG 不可达、超时或权限不足）'; return
    fi
    pg_reachable=1
    while IFS='|' read -r name heap toast indexes total live dead; do
        [[ -n $name ]] || continue
        seen+="$name|"
        sizes="$name heap=${heap}B toast≈${toast}B（含 FSM/VM） index=${indexes}B 总=${total}B"
        if ! uint "$live" || ! uint "$dead" || [[ $live == 0 ]]; then
            report skipped tables "$sizes；死元组占比不判定（活元组=${live:-未知}，死元组=${dead:-未知}）"
            continue
        fi
        read -r level pct < <(awk -v l="$live" -v d="$dead" -v max="$dead_pct" \
            'BEGIN {p=100*d/(l+d); printf "%s %.2f\n", (p>max ? "WARN" : "OK"),p}')
        note=''
        if [[ $level == WARN ]]; then note='；建议人工核查 vacuum 是否跟上'; fi
        report "$level" tables "$sizes；死元组占比=${pct}%（代理指标，非膨胀率；上限 ${dead_pct}%；精确膨胀需 pgstattuple）$note"
    done <<< "$data"
    for table in otel_spans topic_tag_embeddings semantic_labels; do
        if [[ $seen != *"|$table|"* ]]; then report skipped tables "$table 无表统计"; fi
    done
}

archive_pg_forensics() (
    local dir="$HOME/.syntopica/logs" batch
    umask 077
    mkdir -p -- "$dir" && exec 9<"$dir" && flock -n 9 || return 1
    # 窗口必须比巡检周期（24h）宽：两者相等时零重叠，每轮晚启动几十秒、
    # 或某一轮失败/机器停机，那一段日志就永远进不了归档（容器一重建就没了）。
    # 去重是按内容做的，窗口宽一点没有副作用。
    # 不归档 Docker 诊断与 SQL 语句，但**保留 vacuum 条目的续行**——
    # `I/O timings` / `WAL usage` / `system usage` 都在续行里，
    # 丢了它们等于把“这次真空到底多贵”这个唯一线索扔了。
    batch=$(timeout -k 1s 2s docker logs --timestamps --since "${SDG_FORENSICS_SINCE:-48h}" --tail "${SDG_FORENSICS_TAIL:-20000}" -- "$PG_CONTAINER" 2>&1 |
        awk '
            # 注意：--timestamps 给**每一行**都加时间戳（含续行），所以不能靠
            # “有无时间戳”判续行。真正的标志是： vacuum 条目的续行以 TAB 开头。
            $1 ~ /^[0-9][0-9][0-9][0-9]-[^ ]+Z$/ {
                msg = substr($0, length($1) + 2)
                sub(/^[0-9].* \[[0-9]+\] (LOG|WARNING|ERROR):[[:space:]]+/, "", msg)
                if (msg ~ /^(checkpoint (starting|complete)|automatic vacuum)([ :]|$)/) {
                    keep = 1
                    print
                    next
                }
                if (msg ~ /^\t/) { if (keep) print; next }   # 续行：只跟当前匹配条目
                keep = 0
            }
        ') || return 1
    if [[ -z $batch ]]; then printf '0\n'; return; fi
    python3 -c '
from datetime import date, timedelta
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
import sys

root = Path(sys.argv[1])
today = date.today()
archive = root / f"{today:pg-forensics-%Y%m.log}"
previous = root / f"{today.replace(day=1) - timedelta(days=1):pg-forensics-%Y%m.log}"
state = root / ".pg-forensics-state"
try:
    recent = state.read_text(encoding="ascii").splitlines()[-200:]
except FileNotFoundError:
    recent = []
seen = set(recent)
pending = {}
for line in sys.stdin.buffer:
    digest = sha256(line).hexdigest()
    if digest not in seen:
        pending[line] = digest

# 指纹缓存不是游标：窗口重叠超过 200 行、月底或上轮写完日志但没更新状态时，
# 仍以已归档原文为准。不按时间戳截断本轮输入，因此同一时间戳的不同原文不会丢。
for path in (archive, previous):
    if not pending:
        break
    try:
        with path.open("rb") as history:
            for line in history:
                pending.pop(line, None)
                if not pending:
                    break
    except FileNotFoundError:
        pass
if pending:
    with archive.open("ab") as output:
        output.writelines(pending)
    with NamedTemporaryFile(mode="w", encoding="ascii", dir=root, delete=False) as output:
        temp = Path(output.name)
        try:
            output.write("\n".join((recent + list(pending.values()))[-200:]) + "\n")
            output.close()
            temp.replace(state)
        finally:
            temp.unlink(missing_ok=True)
print(len(pending))' "$dir" <<< "$batch"
)

check_pg_forensics() {
    if ((!pg_reachable)); then
        report skipped forensics 'PG 不可达或只读检查无结果，跳过取证归档'
    elif pg_forensics_count=$(archive_pg_forensics 2>/dev/null); then
        report OK forensics "PG 取证日志本轮追加 $pg_forensics_count 行"
    else
        report WARN forensics 'PG 取证日志归档失败（日志读取、目录锁或文件写入），不影响巡检判定'
    fi
}

# 1: 受保护或不符合条件；2: 身份不明；3: 在运行、只报告。
container_candidate() {
    local id=$1 data row name status started epoch now
    [[ $id =~ ^[a-f0-9]{64}$ ]] || return 2
    data=$(timeout -k 1s 2s docker container inspect --format '{{json .}}' "$id" 2>/dev/null) || return 2
    row=$(python3 -c '
import json, re, sys
try:
    obj = json.load(sys.stdin)
    config, state = obj["Config"], obj["State"]
    name, image, labels, mounts = obj["Name"], config["Image"], config["Labels"], obj["Mounts"]
    status, started = state["Status"], state["StartedAt"]
    if (obj["Id"] != sys.argv[1] or not re.fullmatch(r"/[a-zA-Z0-9][a-zA-Z0-9_.-]*", name)
        or not isinstance(image, str) or not image or not isinstance(labels, dict)
        or not isinstance(mounts, list) or not all(isinstance(m["Type"], str) and m["Type"] for m in mounts)
        or not isinstance(status, str) or not status
        or not re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z", started)):
        sys.exit(2)
    if labels.get("org.testcontainers") != "true":
        sys.exit(1)
    if any(key.startswith("com.docker.compose.") for key in labels):
        sys.exit(1)
    if any(mount["Type"] == "bind" for mount in mounts):
        sys.exit(1)
    if (any(labels.get("org.testcontainers." + role) == "true" for role in ("reaper", "ryuk"))
        or "ryuk" in image.lower()):
        sys.exit(1)
    name = name[1:]
    configured_pg = sys.argv[2].lstrip("/").lower()
    if name.lower() in ("syntopica-postgres", configured_pg) or obj["Id"].startswith(configured_pg):
        sys.exit(1)
    if name.lower().startswith("reaper_") or "ryuk" in name.lower():
        sys.exit(1)
    if status in ("paused", "restarting", "removing", "dead"):
        sys.exit(1)
    if status not in ("exited", "created", "running"):
        sys.exit(2)
    print(name, status, started, sep="|")
except (KeyError, TypeError, ValueError):
    sys.exit(2)
' "$id" "$PG_CONTAINER" <<< "$data") || return "$?"
    IFS='|' read -r name status started <<< "$row"
    if [[ $status == running ]]; then
        epoch=$(date -d "$started" +%s 2>/dev/null) && now=$(date +%s) || return 2
        if ((epoch <= 0 || epoch > now)); then return 2; fi
        if ((now - epoch <= max_age)); then
            printf '%s (running) 未超龄，仅报告' "$name"; return 3
        fi
        if ((!force_running)); then
            printf '%s (running) 已超龄，疑似无主，仅报告（未指定 --force-running）' "$name"; return 3
        fi
    fi
    # 带上原始 StartedAt；即使秒内重启且复检时仍是 running，也不会用旧候选删除。
    printf '%s (%s) StartedAt=%s' "$name" "$status" "$started"
}

check_containers() {
    local ids id target current result reported=0
    local -a rm_flags
    if ! ids=$(timeout -k 1s 2s docker ps -a --no-trunc --filter label=org.testcontainers=true --format '{{.ID}}' 2>/dev/null); then
        report skipped containers 'Docker 不可达'; return
    fi
    if [[ -n $ids ]] && ! command -v python3 >/dev/null; then
        report skipped containers '缺少 python3，无法验证容器身份'; return
    fi
    while IFS= read -r id; do
        [[ -n $id ]] || continue
        if target=$(container_candidate "$id"); then
            report WARN containers "候选 $target id=$id"
        else
            result=$?
            case $result in
                1) continue ;;
                3)
                    if [[ $target == *'已超龄，'* ]]; then
                        report WARN containers "$target id=$id"; reported=1
                    elif ((!quiet)); then
                        report INFO containers "$target id=$id"
                    fi
                    continue ;;
                *) report skipped containers "身份不明，保留 id=$id（inspect 失败或字段不完整）"; reported=1; continue ;;
            esac
        fi
        reported=1
        if ((apply)); then
            rm_flags=(-v)
            if [[ $target == *' (running) StartedAt='* ]]; then rm_flags+=(-f); fi
            # 不强删非运行候选：若 Docker 在复核后发现容器已启动，普通 rm 会拒绝。
            if ! current=$(container_candidate "$id") || [[ $current != "$target" ]]; then
                report WARN containers "复核已变化，保留 id=$id"
            elif timeout -k 1s 5s docker rm "${rm_flags[@]}" "$id" >/dev/null 2>&1; then
                report INFO containers "已回收 $target id=$id"
            else
                report WARN containers "回收失败 id=$id"
            fi
        fi
    done <<< "$ids"
    if ((!reported)); then report OK containers '未发现回收候选或超龄运行中容器'; fi
}

boot_id() { cat /proc/sys/kernel/random/boot_id; }

save_boot_id() {
    local file=$1 id=$2 tmp
    mkdir -p -- "${file%/*}" && tmp=$(mktemp "$file.XXXXXX") || return 1
    if printf '%s\n' "$id" > "$tmp" && mv -fT -- "$tmp" "$file"; then return 0; fi
    rm -f -- "$tmp"
    return 1
}

check_journal() {
    local config setting value= source current previous= boots file="$HOME/.syntopica/logs/.journald-boot-id"
    if config=$(timeout -k 1s 2s systemd-analyze cat-config systemd/journald.conf 2>/dev/null); then
        setting=$(awk '/^# \/[^ ]/ { file=substr($0,3); journal=0 }
            /^[[:space:]]*\[/ {journal=($0 ~ /^[[:space:]]*\[Journal\][[:space:]]*$/)}
            journal && /^[[:space:]]*Storage[[:space:]]*=/ {
                sub(/^[^=]*=[[:space:]]*/, ""); sub(/[[:space:]]+$/, ""); value=$0; source=file
            }
            END {print value "|" source}' <<< "$config")
        IFS='|' read -r value source <<< "$setting"
        if [[ $value != persistent ]]; then
            report CRIT journald "持久化被覆盖或未配置：Storage=${value:-auto（缺省）}；来源：# ${source:-无显式设置}"
        fi
    else
        report skipped journald '无法读取合并配置（systemd-analyze 不可用或执行失败）'
    fi
    if ! current=$(boot_id 2>/dev/null) || [[ ! $current =~ ^[a-f0-9-]+$ ]]; then
        report skipped journald '无法读取当前 boot ID'; return
    fi
    current=${current//-/}
    if [[ ! $current =~ ^[a-f0-9]{32}$ ]]; then
        report skipped journald '当前 boot ID 格式无效'; return
    fi
    if [[ -e $file ]]; then
        if ! read -r previous < "$file" || [[ ! $previous =~ ^[a-f0-9]{32}$ ]]; then
            report skipped journald '无法读取上一轮 boot ID 基线或格式有误'; return
        fi
    else
        if save_boot_id "$file" "$current"; then
            report skipped journald '已记录基线，待下次重启验证'
        else
            report skipped journald '无法保存 boot ID 基线'
        fi
        return
    fi
    if ! boots=$(timeout -k 1s 2s journalctl --list-boots --no-pager 2>/dev/null) ||
        ! awk -v id="$current" '"id:" $2 == "id:" id {found=1} END {exit !found}' <<< "$boots"; then
        # 无法确认列表可信时保留旧基线，留给下次可读时复核。
        report skipped journald '无法读取包含当前 boot 的系统日志列表；请确认日志访问权限'; return
    fi
    if ! awk -v id="$previous" '"id:" $2 == "id:" id {found=1} END {exit !found}' <<< "$boots"; then
        report CRIT journald "上一轮 boot 已被丢弃：id=$previous"
    elif [[ $value == persistent ]]; then
        if [[ $previous == "$current" ]]; then
            report skipped journald 'Storage=persistent；boot 未变化，待下次重启验证'
        else
            report OK journald "Storage=persistent；已核对上一轮 boot ID=$previous"
        fi
    fi
    if [[ $previous != "$current" ]] && ! save_boot_id "$file" "$current"; then
        report skipped journald '无法更新 boot ID 基线'
    fi
}

wal_delta() {
    printf '%s\n%s\n' "$WAL_BEFORE" "$1" | awk -F '|' -v before_status="$WAL_BEFORE_STATUS" -v after_status="$2" '
        function valid() { return NF==3 && $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+(\.[0-9]+)?$/ && $3 ~ /^[0-9]+(\.[0-9]+)?$/ }
        function failure(code) { return code==124 || code==137 ? "采样超时" : "无法读取或采样无效，退出码=" code }
        NR==1 {bytes=$1+0; reset=$2; ts=$3+0; baseline=valid(); next}
        NR==2 && valid() && !after_status {
            printf "累计 WAL bytes=%s\n", $1
            if (!before_status && baseline && reset==$2 && $1>=bytes && $3>ts) {
                dt=$3-ts; printf "WAL 增量=%.0fB 窗口=%.2fs WAL 速率=%.0fB/s\n", $1-bytes,dt,($1-bytes)/dt
                complete=1
            }
        }
        END {
            if (complete && NR==2) exit 0
            reason=after_status ? "末样" failure(after_status) : (before_status ? "基线" failure(before_status) : "样本缺失、无效或计数器重置")
            print "INCOMPLETE: WAL 增量缺失（" reason "）"
            exit 1
        }'
}

snapshot_sql() {
    local title=$1 data
    printf '\n[%s]\n' "$title"
    if data=$(pg "$2") || { [[ $# == 3 ]] && data=$(pg "$3"); }; then
        printf '%s\n' "${data:-无}"
    else
        printf '不可用\n'
    fi
}

snapshot_content() {
    local after after_status=0 incomplete=0
    printf '[load / 运行队列]\n'; awk '1' /proc/loadavg
    printf '\n[内存 / swap]\n'; awk '/^(MemAvailable|SwapTotal|SwapFree):/' /proc/meminfo
    printf '\n[diskstats 增量]\n%s\n' "$IO_LINE"
    if ((!IO_SAMPLED)); then printf 'INCOMPLETE: IO 采样缺失（%s）\n' "${IO_LINE#skipped：}"; incomplete=1; fi
    printf '\n[D 状态进程：stat pid comm]\n'
    ps -eo stat=,pid=,comm= | awk '$1 ~ /^D/ {print; found=1} END {if (!found) print "无"}'
    printf '\n[pg_stat_wal]\n'; after=$(wal_sample) || after_status=$?
    wal_delta "$after" "$after_status" || incomplete=1
    snapshot_sql 'pg_stat_activity: state|wait_event_type|wait_event|count' \
        "SELECT coalesce(state,'-'),coalesce(wait_event_type,'-'),coalesce(wait_event,'-'),count(*) FROM pg_stat_activity GROUP BY 1,2,3 ORDER BY 1,2,3"
    snapshot_sql 'checkpoint 累计统计（pg_stat_checkpointer / pg_stat_bgwriter），非当前进度' \
        'SELECT row_to_json(s) FROM pg_stat_checkpointer s' 'SELECT row_to_json(s) FROM pg_stat_bgwriter s'
    snapshot_sql 'pg_stat_progress_vacuum: vacuum 当前进度（含 autovacuum，视图可读时） pid|relid|phase|heap_blks_total|heap_blks_scanned|heap_blks_vacuumed' \
        'SELECT pid,relid,phase,heap_blks_total,heap_blks_scanned,heap_blks_vacuumed FROM pg_stat_progress_vacuum ORDER BY pid'
    return "$incomplete"
}

write_snapshot() {
    local dir="$HOME/.syntopica/logs" file stamp
    stamp=$(date +%Y%m%dT%H%M.%S)
    if ! mkdir -p -- "$dir" || ! file=$(mktemp --suffix=.txt "$dir/io-snapshot-$stamp.XXXXXX"); then
        rc=1; report WARN snapshot '无法创建快照文件'; return
    fi
    if snapshot_content > "$file"; then
        report INFO snapshot "已保存 $file"
    else
        rc=1; report WARN snapshot "快照采集不完整：$file"
    fi
}

main() {
    parse_args "$@"
    if [[ $mode != check ]]; then unit_action; return; fi
    thresholds
    local -A check_levels=()
    local -a skipped_details=()
    local pg_reachable=0 pg_forensics_count=
    rc=0; findings=()
    check_io
    if ((snapshot)); then write_snapshot; fi
    check_disk
    check_pg
    check_pg_forensics
    check_containers
    check_journal
    if ((quiet)); then quiet_summary; fi
    if ((json)); then emit_json || die 'JSON 输出失败'; fi
    return "$rc"
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then main "$@"; fi
