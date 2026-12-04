#!/usr/bin/env bash
# constraint-read-trace.sh — 约束文档读取记账的归档对账门禁
# （openspec change stage-driven-constraint-injection D6；spec「约束文档读取记账与归档对账」）
#
# 用法：bash scripts/harness/constraint-read-trace.sh <change-dir>
#   <change-dir> 形如 openspec/changes/<name>（仓库根相对或绝对路径均可）
#
# 判定（只判不跑——不执行任何测试/编译命令、不修改仓库文件、事实库只读打开）：
#   ① legacy 豁免：change 目录无 stage.md（或 stage.md 无合法 stage marker）→ 退出码 0，
#      输出明示豁免（与扩展三态一致：missing/invalid 均按 legacy 降级，MUST NOT 阻断归档）
#   ② 域集合 = proposal.md 头部 `<!-- constraint-domains: ... -->` 与 stage.md 头部的同名
#      marker 的**并集**（解析语义与扩展一致：可多行合并、多个块合并、按 , 与换行切分、
#      首次出现去重；未知域名宽容忽略——合法域名 = docs/reference/flow/*.md basename）
#   ③ 无有效域声明 → 退出码 0（无声明即无义务，明示输出）
#   ④ 逐域核对事实库 .pi/harness/events.db 的 constraint.read 事件：按**路径 + 归属**
#      判定（json_extract(payload,'$.path') = docs/reference/flow/<域>.md 且 change 列 =
#      本 change——他会话/未绑定会话的读取不算本 change 证据，review R-2）；读取时间须
#      落在该 change 的**实现期窗**内（终点 = 当前时刻，按**秒**比较：同一秒内记的行算窗内，晚于当前秒的
#      行不算证据；起点按「实例边界 + 精确阶段枚举 + implement 档收窄」三步算——实例边界 = 该 change 名
#      最近一次 change.archive 的 ts，边界前的阶段行与读账属旧实例不参与；本实例内存在 stage 值精确等于
#      `implement` 的 stage.set 时，起点 = 本实例内 implementation 族（implement/verify/archive）最早一条的
#      ts；无 implement 档时**不收窄**，起点 = 生命周期起点（created: 日期 UTC 零点 vs 目录 mtime 取更早者），
#      避免归档前才翻 verify 的 change 窗口只剩几十秒（fix-constraint-read-gate-deadlock D3/D4/D8/D9/D10）。
#      起点规则与写侧 harness-log.queryImplWindowStart 逐字等价（两处同改））。写入侧保证只有成功 read
#      （tool_execution_end 且非 error）才记账，失败/局部读取语义见扩展（review R-4）
#   ⑤ 全部读过 → 退出码 0（一行绿 + 时间窗与起点来源）；任一未读 → 退出码 1，逐条列出
#      「域名 + 文档路径 + 窗外既有记账行（若有，按早于起点 / 晚于终点 / 属旧实例分流）+ 取数指引 + 补救指引」，
#      末尾给时间窗（起点 ~ 终点）、实例边界（若有）与未读域清单
#
# 退出码：0 通过 / 豁免；1 有未读域（或事实库不可用无法取证）；2 用法错误 / change 目录不存在。
# POSIX bash（Linux / macOS / WSL）可跑。
#
# 测试缝（仅 smoke 用，判定逻辑与真实运行零差异）：
#   CONSTRAINT_READ_TRACE_DB       事实库路径（缺省 <repo>/.pi/harness/events.db）
#   CONSTRAINT_READ_TRACE_FLOW_DIR 业务域目录（优先于 --flow-dir <dir> 和配置）
# 域文档目录由消费方指定；账本默认 <repo>/.pi/harness/events.db。
set -u

# 解析脚本的符号链接，只用于定位包内 lib/config.sh。
SELF="${BASH_SOURCE[0]}"
while [ -L "$SELF" ]; do
	link="$(readlink "$SELF")"
	case "$link" in
		/*) SELF="$link" ;;
		*) SELF="$(dirname "$SELF")/$link" ;;
	esac
done
SCRIPT_DIR="$(cd "$(dirname "$SELF")" && pwd)"
source "$SCRIPT_DIR/lib/config.sh"
REPO_ROOT="$(cfg_repo_root)"
cd "$REPO_ROOT" || exit 1

if [ "${1:-}" = --flow-dir ]; then
	[ "$#" -ge 2 ] && [ -n "$2" ] || { echo "$1 需要一个目录参数" >&2; exit 2; }
	flow_arg="$2"
	shift 2
fi
DB_PATH="${CONSTRAINT_READ_TRACE_DB:-$REPO_ROOT/.pi/harness/events.db}"

CHANGE_DIR="${1:-}"
if [ -z "$CHANGE_DIR" ]; then
	echo "用法: bash scripts/harness/constraint-read-trace.sh <change-dir>  （如 openspec/changes/<name>）"
	exit 2
fi
if [ ! -d "$CHANGE_DIR" ]; then
	echo "✗ change 目录不存在: $CHANGE_DIR"
	exit 2
fi

STAGE_MD="$CHANGE_DIR/stage.md"
PROPOSAL_MD="$CHANGE_DIR/proposal.md"
CHANGE_NAME="$(basename "${CHANGE_DIR%/}")"

# ---------- 小工具 ----------

# 空格分隔的列表 → 逗号分隔（展示用）
join_commas() {
	local v out=""
	for v in $1; do
		if [ -z "$out" ]; then out="$v"; else out="$out, $v"; fi
	done
	printf '%s' "$out"
}

trim() {
	local s="$1"
	s="${s#"${s%%[![:space:]]*}"}"
	s="${s%"${s##*[![:space:]]}"}"
	printf '%s' "$s"
}

# 文件 mtime → epoch 秒（GNU stat 优先，BSD stat 回退；非数字输出视为取不到）
mtime_of() {
	local p="$1" m=""
	m="$(stat -c %Y "$p" 2>/dev/null)" || m=""
	case "$m" in '' | *[!0-9]*) m="" ;; esac
	if [ -z "$m" ]; then
		m="$(stat -f %m "$p" 2>/dev/null)" || m=""
		case "$m" in '' | *[!0-9]*) m="" ;; esac
	fi
	[ -n "$m" ] || return 1
	printf '%s' "$m"
}

# epoch 秒 → ISO 8601 UTC（毫秒位补 .000，与事实库 ts 同形，便于字典序比较）
iso_of_epoch() {
	local e="$1"
	date -u -d "@$e" +%Y-%m-%dT%H:%M:%S.000Z 2>/dev/null ||
		date -u -r "$e" +%Y-%m-%dT%H:%M:%S.000Z 2>/dev/null
}

# ---------- ① legacy 判定（扩展三态一致：missing / invalid → legacy → 豁免） ----------

STAGE_RE='<!--[[:space:]]*stage[[:space:]]*:[[:space:]]*([^>]*)-->'
stage_value=""
legacy_reason=""
if [ ! -f "$STAGE_MD" ]; then
	legacy_reason="无 stage.md"
else
	stage_text="$(tr '\n' ' ' <"$STAGE_MD")"
	stage_count=0
	stage_raw=""
	rest="$stage_text"
	while [[ "$rest" =~ $STAGE_RE ]]; do
		stage_count=$((stage_count + 1))
		stage_raw="${BASH_REMATCH[1]}"
		rest="${rest#*"${BASH_REMATCH[0]}"}"
	done
	stage_raw="$(trim "$stage_raw")"
	if [ "$stage_count" -eq 0 ]; then
		legacy_reason="stage.md 无 stage marker"
	elif [ "$stage_count" -gt 1 ]; then
		legacy_reason="stage.md 的 stage marker 重复（${stage_count} 条）"
	else
		case "$stage_raw" in
			explore | propose | design | implement | verify | archive) stage_value="$stage_raw" ;;
			*) legacy_reason="stage.md 的 stage 值非法（${stage_raw}）" ;;
		esac
	fi
fi

if [ -n "$legacy_reason" ]; then
	echo "✓ 豁免：legacy change（$legacy_reason）——约束文档读取对账不适用（不阻断归档）"
	exit 0
fi

# ---------- ② 域声明解析（proposal.md ∪ stage.md，语义与扩展一致） ----------

# 从文件里抽 `<!-- constraint-domains: ... -->` 的域名（逐行输出，未校验白名单）：
# 与扩展的 /<!--[\s]*constraint-domains:([\s\S]*?)-->/ 同语义——「<!--」与关键字之间只允许
# 空白、内容取到最近的「-->」、内容按 , 与换行切分。
extract_domains() {
	[ -f "$1" ] || return 0
	awk '
		function isws(ch) { return (ch == " " || ch == "\t" || ch == "\n" || ch == "\r") }
		{ buf = buf $0 "\n" }
		END {
			n = length(buf); i = 1
			while (i <= n) {
				p = index(substr(buf, i), "constraint-domains:")
				if (p == 0) break
				c = i + p - 1                      # 「constraint-domains:」起始位置
				j = c - 1
				while (j >= 1 && isws(substr(buf, j, 1))) j--
				if (j >= 4 && substr(buf, j - 3, 4) == "<!--") {
					s = c + length("constraint-domains:")
					tail = substr(buf, s)
					e = index(tail, "-->")
					if (e > 0) {
						content = substr(tail, 1, e - 1)
						gsub(/,/, "\n", content)
						m = split(content, arr, "\n")
						for (k = 1; k <= m; k++) {
							t = arr[k]
							while (length(t) > 0 && isws(substr(t, 1, 1))) t = substr(t, 2)
							while (length(t) > 0 && isws(substr(t, length(t), 1))) t = substr(t, 1, length(t) - 1)
							if (t != "") print t
						}
						i = s + e - 1 + 3
						continue
					}
				}
				i = c + 1
			}
		}
	' "$1"
}

declared="$(extract_domains "$PROPOSAL_MD"; extract_domains "$STAGE_MD")"
if [ -z "$declared" ]; then
	echo "✓ 通过：无业务域声明（proposal.md / stage.md 均无有效 constraint-domains）——无对账义务"
	exit 0
fi

# 账本使用仓库相对路径；仓外夹具只替换扫描目录，账本路径仍取项目配置。
FLOW_REL="$(cfg_domain_dir "$REPO_ROOT")"
FLOW_DIR="${CONSTRAINT_READ_TRACE_FLOW_DIR:-${flow_arg:-${FLOW_REL:+$REPO_ROOT/$FLOW_REL}}}"
case "$FLOW_DIR" in
"$REPO_ROOT"/*) FLOW_REL="${FLOW_DIR#"$REPO_ROOT"/}" ;;
/*) ;;
*) FLOW_REL="$FLOW_DIR" ;;
esac
if ! FLOW_REL="$(cfg_repo_dir "$FLOW_REL")" || ! domains="$(cfg_consumer_domains "$FLOW_DIR" "$REPO_ROOT")"; then
	echo '✗ 无法读取业务域文档；请配置 .pi/project.json 的 harness.docs.root 或指定 --flow-dir <dir>。' >&2
	exit 1
fi
VALID_DOMAINS=" ${domains//$'\n'/ } "

DOMAINS=""
UNKNOWN_DOMAINS=""
SEEN_DOMAINS=" "
while IFS= read -r d; do
	[ -n "$d" ] || continue
	case "$SEEN_DOMAINS" in *" $d "*) continue ;; esac
	SEEN_DOMAINS="$SEEN_DOMAINS$d "
	case "$VALID_DOMAINS" in
		*" $d "*) DOMAINS="$DOMAINS $d" ;;
		*) UNKNOWN_DOMAINS="$UNKNOWN_DOMAINS $d" ;;
	esac
done <<< "$declared"

DOMAIN_LIST="$(trim "$DOMAINS")"
UNKNOWN_LIST="$(trim "$UNKNOWN_DOMAINS")"
UNKNOWN_NOTE=""
if [ -n "$UNKNOWN_LIST" ]; then
	UNKNOWN_NOTE="（宽容忽略未知域名：$UNKNOWN_LIST）"
fi

# ---------- ③ 无域声明 → 无义务 ----------

if [ -z "$DOMAIN_LIST" ]; then
	echo "✓ 通过：无业务域声明（proposal.md / stage.md 均无有效 constraint-domains）——无对账义务${UNKNOWN_NOTE}"
	exit 0
fi

# ---------- ④ 生命周期基准窗（⑤a 会再收敛到实现期起点） ----------

# 终点 = 当前时刻，按**秒**粒度比较（D10）：证据判据用 substr(ts,1,19) <= END_SEC——事实库 ts 带毫秒，
# 同一秒内刚记的行算窗内（「重读后立刻重跑」不会被 .000 截断误判成窗外）；晚于当前秒的行（时钟偏移）
# 不算证据。不再进位一秒（进位会接受近一秒的未来读账，且未进契约）。
END_SEC="$(date -u +%Y-%m-%dT%H:%M:%S)"
END_ISO="${END_SEC}Z"
START_ISO=""

created_raw=""
if [ -f "$CHANGE_DIR/.openspec.yaml" ]; then
	created_raw="$(awk '
		/^[[:space:]]*created[[:space:]]*:/ {
			line = $0
			sub(/^[^:]*:[[:space:]]*/, "", line)
			gsub(/["'\'']/, "", line)
			print line
			exit
		}
	' "$CHANGE_DIR/.openspec.yaml" 2>/dev/null)"
fi
if [[ "$created_raw" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
	START_ISO="${created_raw}T00:00:00.000Z"
fi
mtime_iso=""
mtime_epoch="$(mtime_of "$CHANGE_DIR" 2>/dev/null)" || mtime_epoch=""
if [ -n "$mtime_epoch" ]; then
	mtime_iso="$(iso_of_epoch "$mtime_epoch")"
	# 起点取更早者（宽松窗口，避免误红）：created: 早于目录 mtime 时以 created 为准
	if [ -z "$START_ISO" ] || [[ "$mtime_iso" < "$START_ISO" ]]; then
		START_ISO="$mtime_iso"
	fi
fi
if [ -z "$START_ISO" ]; then
	START_ISO="1970-01-01T00:00:00.000Z"
fi

# ---------- ⑤ 读取证据（事实库只读；归属 + 实现期窗） ----------

if ! command -v sqlite3 >/dev/null 2>&1; then
	echo "✗ 未通过：sqlite3 不可用——无法查询事实库取证（$DB_PATH）"
	exit 1
fi
if [ ! -f "$DB_PATH" ]; then
	echo "✗ 未通过：事实库不存在——无法取证（$DB_PATH）"
	exit 1
fi

# ⑤a 实现期起点（fix-constraint-read-gate-deadlock D3/D4/D8/D9）。与写侧 .pi/extensions/lib/harness-log.ts
# :queryImplWindowStart **逐字等价**（两处同改，否则会出「补记了但脚本仍判窗外」的二次死锁）：
#   ① 实例边界 = 该 change 名最近一次 change.archive 的 ts（同名复用隔离；无归档记录则无边界）；
#   ② 只取边界之后（严格大于）的 stage.set 行——旧实例的阶段行不参与；
#   ③ 阶段值精确匹配：json_extract 原值 IN ('implement','verify','archive')，` verify ` 等带空白 / 非法值不计入；
#   ④ 本实例内存在精确 `implement` 档记录才收窄：起点 = 本实例内 implementation 族最早一条的 ts；
#      无 implement 档 → 不收窄，起点保持生命周期起点（归档前才翻 verify 的 change 不再把窗口收成几十秒）。
# 一条 SQL 同时取回「实例边界|收窄起点」（空则各为空串），查询失败按 fail-CLOSED 处理（起点不明不取证）。
START_KIND="change 创建时刻（生命周期起点：created: 零点 / 目录 mtime 取更早者；本实例无 implement 档标记，未收窄）"
NARROWED=0
BOUNDARY=""
IMPL_SQL="WITH b AS (SELECT MAX(ts) AS ts FROM events WHERE kind='change.archive' AND change='$CHANGE_NAME'), s AS (SELECT ts, json_extract(payload, '\$.stage') AS st FROM events WHERE kind='stage.set' AND change='$CHANGE_NAME' AND ((SELECT ts FROM b) IS NULL OR ts > (SELECT ts FROM b))) SELECT COALESCE((SELECT ts FROM b), '') || '|' || COALESCE(MIN(ts), '') FROM s WHERE st IN ('implement','verify','archive') AND EXISTS (SELECT 1 FROM s WHERE st = 'implement');"
impl_out="$(sqlite3 "file:$DB_PATH?mode=ro" "$IMPL_SQL" 2>&1)"
impl_rc=$?
if [ "$impl_rc" -ne 0 ]; then
	echo "✗ 未通过：事实库查询失败（exit $impl_rc）——无法确定实现期窗起点，不取证（$DB_PATH）"
	printf '%s\n' "$impl_out" | head -n 3 | sed 's/^/  /'
	exit 1
fi
BOUNDARY="$(trim "${impl_out%%|*}")"
IMPL_START="$(trim "${impl_out#*|}")"
if [ -n "$IMPL_START" ]; then
	START_ISO="$IMPL_START"
	START_KIND="本实例内首条 implementation 族 stage.set（存在精确 implement 档标记，已收窄）"
	NARROWED=1
fi
# 旧实例隔离过滤（证据 / 诊断两条 SQL 共用）：有边界时边界之前（含）的读账属旧实例，不参与本实例证据判定
INSTANCE_FILTER=""
if [ -n "$BOUNDARY" ]; then
	INSTANCE_FILTER=" AND ts > '$BOUNDARY'"
fi

# 实现期窗回显（通过 / 未通过两条路径共用）
print_window() {
	echo "  实现期窗：$START_ISO ~ $END_ISO（终点按秒比较；起点=$START_KIND）"
	if [ -n "$BOUNDARY" ]; then
		echo "  实例边界：$BOUNDARY（最近一次 change.archive；边界前的阶段行属旧实例，不参与起点计算）"
	fi
}

# ⑤b 证据只认归属本 change 的成功读取（review R-2/R-4）：change 列 = 本 change；落在实现期窗内
# （ts >= 起点，且按秒不晚于终点）；有实例边界时边界之前（含）的读账属旧实例，不参与。
# 失败/局部读取语义由写入侧保证（只在 tool_execution_end 且非 error 时记账）。
SQL="SELECT json_extract(payload, '\$.path') FROM events WHERE kind='constraint.read' AND change='$CHANGE_NAME'$INSTANCE_FILTER AND ts >= '$START_ISO' AND substr(ts,1,19) <= '$END_SEC';"
read_out="$(sqlite3 "file:$DB_PATH?mode=ro" "$SQL" 2>&1)"
read_rc=$?
if [ "$read_rc" -ne 0 ]; then
	echo "✗ 未通过：事实库查询失败（exit $read_rc）——无法取证（$DB_PATH）"
	printf '%s\n' "$read_out" | head -n 3 | sed 's/^/  /'
	exit 1
fi

READ_PATHS="|"
while IFS= read -r p; do
	[ -n "$p" ] || continue
	READ_PATHS="$READ_PATHS$p|"
done <<<"$read_out"

# ⑤c 窗外既有记账行（诊断用，D5）：归属本 change 但不作证据的 constraint.read，按时间方向打标输出
# 「路径|ts|方向」供未读分支逐域对照：before = 早于起点；after = 晚于当前秒（终点）；old = 仅因落在
# 实例边界之前（含）而被排除（只在没有 implement 档、窗口未收窄时才可能出现）。排除条件必须整体加括号
# （AND 优先级高于 OR，否则实例过滤只会粘在「早于起点」一支上）。
# 只作诊断——查询失败不改变红绿（fail-CLOSED 由 ⑤b 负责）。
STALE_INSTANCE=""
[ -n "$BOUNDARY" ] && STALE_INSTANCE=" OR ts <= '$BOUNDARY'"
stale_out="$(sqlite3 "file:$DB_PATH?mode=ro" "SELECT json_extract(payload, '\$.path') || '|' || ts || '|' || CASE WHEN substr(ts,1,19) > '$END_SEC' THEN 'after' WHEN ts < '$START_ISO' THEN 'before' ELSE 'old' END FROM events WHERE kind='constraint.read' AND change='$CHANGE_NAME' AND (substr(ts,1,19) > '$END_SEC' OR ts < '$START_ISO'$STALE_INSTANCE) ORDER BY ts;" 2>/dev/null)" || stale_out=""

# ---------- ⑥ 逐域判定 ----------

unread=""
unread_count=0
total_count=0
for d in $DOMAIN_LIST; do
	total_count=$((total_count + 1))
	doc="$FLOW_REL/$d.md"
	case "$READ_PATHS" in
		*"|$doc|"*) : ;; # 读过
		*)
			unread_count=$((unread_count + 1))
			unread="$unread$d "
			;;
	esac
done

if [ "$unread_count" -eq 0 ]; then
	echo "✓ 通过：$total_count 个声明域的约束文档均在该 change（stage=$stage_value）的实现期窗内被读过（$(join_commas "$DOMAIN_LIST")）${UNKNOWN_NOTE}"
	print_window
	exit 0
fi

echo "✗ 未通过：$unread_count/$total_count 个声明域的约束文档未在该 change（stage=$stage_value）的实现期窗内被读过："
for d in $unread; do
	doc="$FLOW_REL/$d.md"
	echo "  - 域 $d：未读到 $doc（归属本 change 的成功 read）"
	# 该文档不作证据的既有记账行（路径 + ts + 方向）：说明「为什么算未读」——不是没读过，是读早了 /
	# 读在未来 / 属于旧实例；补救指引按方向分流，且必须与写侧记账语义一致（D5 / R-2）
	stale_before=""
	stale_after=""
	stale_old=""
	while IFS= read -r line; do
		[ -n "$line" ] || continue
		case "$line" in
		"$doc|"*)
			ts_dir="${line#"$doc|"}"
			case "$ts_dir" in
				*'|before') stale_before="$stale_before ${ts_dir%|before}" ;;
				*'|after') stale_after="$stale_after ${ts_dir%|after}" ;;
				*'|old') stale_old="$stale_old ${ts_dir%|old}" ;;
			esac ;;
		esac
	done <<<"$stale_out"
	if [ -n "$stale_after" ]; then
		# 晚于当前秒：时钟偏移。写侧对既有行按幂等去重（ts >= 起点），重读不会产生新行 → 不承诺补记
		echo "    窗外既有记账行：$doc ts=${stale_after# }——晚于当前时刻（终点），不作数也不补记（既有行不会被改写或删除）"
		echo "    补救：请检查系统时间；校正后开新会话 read 该文档并重跑本脚本"
	elif [ -n "$stale_before" ]; then
		echo "    窗外既有记账行：$doc ts=${stale_before# }——早于实现期窗起点，不作数（既有行不会被改写或删除）"
		if [ "$NARROWED" -eq 1 ]; then
			# 已收窄（本实例有 implement 档）：写侧对早于起点的既有行会追加新行 → 同会话重读即生效
			echo "    补救：同一会话重新 read 该文档会补记一条新行、旧行不作数；read 后重跑本脚本"
		else
			# 未收窄：写侧无窗口概念，同会话重读按幂等去重 → 只能开新会话
			echo "    补救：开新会话 read 该文档后重跑本脚本（本 change 无 implement 档标记、窗口未收窄：同会话重读按幂等去重，不追加新行）"
		fi
	elif [ -n "$stale_old" ]; then
		echo "    窗外既有记账行：$doc ts=${stale_old# }——早于实例边界，属归档前的旧实例，不参与本实例判定（既有行不会被改写或删除）"
		echo "    补救：开新会话 read 该文档后重跑本脚本（本 change 无 implement 档标记、窗口未收窄：同会话重读按幂等去重，不追加新行）"
	else
		echo "    补救：read 该文档后重跑本脚本（成功整档/局部 read 均算读，记入实现期窗）"
	fi
	echo "    取数指引：bash scripts/harness/constraint-digest.sh --brief --domains $d"
done
print_window
echo "  事实库 $DB_PATH，kind=constraint.read，归属 change=$CHANGE_NAME"
echo "  未读域清单：$(join_commas "$(trim "$unread")")"
exit 1
