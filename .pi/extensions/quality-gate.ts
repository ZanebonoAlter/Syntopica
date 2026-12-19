/**
 * quality-gate.ts — pi extension：turn_end 增量门禁（软提示）
 *
 * 设计决策（见 docs/reference/开发执行规范.md §4.1 门禁分层表）：
 * 1. 监听 turn_end 而非 tool_result：每回合跑一次，避免 agent 批量 edit 触发 N 次门禁
 * 2. 不跑 go test：影响包无法自动判定（codegraph affected 实测误报），全量 go test ./... 100s+Docker+flaky；
 *    测试靠 agent 按 AGENTS.md 手动跑 + §11 归档门禁兜底
 * 3. 前端只跑 pnpm lint：门禁分层设计——typecheck/test:unit/build 留给 agent 手动执行与归档门禁
 *    兜底，与执行平台无关（linux-native-dev-environment 明确：MUST NOT 因平台能力变化扩大门禁范围）
 * 4. 软提示不硬阻断：deliverAs:"steer" 把失败喂回 agent 上下文，让它自己修；不 return block/isError，避免长任务卡死
 * 5. 纯文档/纯对话回合零成本放行（git diff 无 .go/.ts 改动即跳过）
 *
 * 增量路由（harness-observability-fixes design D1，2026-08）：
 * 6. 触发范围 = 本回合相对快照的新增/变化路径，非 git 累积 diff——修复循环里混合改动
 *    每轮全量 7 条命令（pnpm lint 平均 22.3s 黑洞）的根因是后者。会话边界
 *    （session_start 非 startup）以当时 git 状态初始化基线，会话前残留脏文件进基线不触发。
 * 7. 失败粘性：上回合失败未转绿的命令本回合必重跑（即使触发集空/纯对话），防止
 *    「agent 口头说修了但没改文件」时门禁沉默；转绿或会话边界移除。
 *
 * 采样/短路/分级（harness-quick-wins，2026-09，实测依据见该 change explore-findings）：
 * 8. 成功采样记账：ok=false 全量 + ok=true 锚点/每 5 连续成功采样（状态机 lib/gate-sample.ts），
 *    分母按锚点计 1、采样条 ×N 还原（spec：harness-fact-log「门禁记账」）。
 * 9. 同根因短路（现为 lint 命令的 shortCircuit 配置，design D2）：lint 输出含 typechecking error 即编译失败，
 *    vet/build/test 必红，同侧其后命令跳过执行（未执行零记账）；命令顺序即执行顺序（串行）。
 * 10. steer 分级：[回归]（曾绿变红，必须修）/ [中间态]（从未绿，轻提示；若正在推进可继续），
 *     归档前全绿硬要求不变（§11 spec-gate 不受分级影响）。
 * 11. 命令集全部来自 .pi/project.json 的 qualityGate（migrate-gate-to-config D1：
 *     内置命令集已删）；节缺失 / 整节非法 → 空命令集 = 无自动门禁（零命令零探测零记账零锁，
 *     loader 提示一次 missing-quality-gate / invalid-quality-gate）。eslint 的 --cache 参数与
 *     编译失败短路（lint 的 shortCircuit）都是配置事实，引擎不内置。
 * 12. interop 环境故障识别（harden-gate-interop-health，2026-09）：WSL 下 cmd.exe 链路
 *     通道级故障（UtilAcceptVsock ETIMEDOUT，实测 8/28、9/3、9/5 三次故障期单次持续
 *     40+ 分钟）会连环打红全部命令且被粘性放大成假 [回归]。不做每回合预探（spec：MUST NOT
 *     做每回合链路预探）；diag 特征命中（UtilAcceptVsock / <N>WSL ERROR 前缀）的失败
 *     gate.check 照记但不进粘性、归因环境；cmd 链路命令失败提示标（wsl环境）。
 * 13. 执行链路平台判定（linux-native-dev-environment，2026-09）：win32 → windows；
 *     非 win32 且 `cmdExeReachable()` → WSL interop（cmd.exe 链路）；否则 native（本机
 *     工具链直接参数执行）。平台身份会话内缓存（session_start 重置），不逐回合重判。
 * 14. 工具链探测短路（harden-gate-native-toolchain，2026-09）：pi 启动环境 PATH 缺
 *     go/golangci-lint/pnpm 时命令秒败并经粘性放大成连环假失败（2026-09-17 实测两会话
 *     945 条，占 7 天窗口失败 56%）。按侧 requires 探测（PATH 文件可达性扫描，非 exec——
 *     spawn ENOENT 与真实失败不可区分）：某侧不可达即整体跳过该侧（fail-open）+ 边沿记账
 *     policy.decision(toolchain-down)（进入短路态首个回合记一条，探测会话缓存后结果恒定，
 *     每回合重记违反低噪声约束）+ steer 提示修启动环境 PATH；事后 isToolNotFound 特征
 *     兜底（探测后 PATH 内文件被删的窗口期），不进粘性不分级。
 * 15. 子线程降载（harden-subagent-constraint-channel D4，2026-09）：带扩展子线程（pi-web
 *     implementer 档（已并入 general-purpose，2026-11-03）/ pi-subagents 后台）的 turn_end 会在共享工作树上与主会话叠加跑全量
 *     门禁——N 子线程并发即 N 倍重命令（4 核树莓派红线）。turn_end 入口先做子线程判定
 *     （lib/child-session isChildSession，与 constraint-injection 继承同源证据）：父子可证
 *     → 本回合整体短路（git 快照/interop 探测/门禁命令一个不跑，gate.check 零记账），
 *     显式记账 policy.decision(bypass, child-session) 一条（MUST NOT 静默），回合正常放行。
 *     正确性：共享树的增量门禁由主会话 turn_end 承担，子线程欠账晚一轮暴露不消失；
 *     主会话（判定为假）落到下方既有路径，逐行为不变。
 * 15. 子线程降载（harden-subagent-constraint-channel D4，2026-09）：…（下略）
 * 16. 并发互斥 / 三态归因（tune-quality-gate-concurrency，2026-09）：多会话共享工作树上
 *     turn_end 门禁命令全仓库级叠加（lint ./... 等 4 核重活，7 天 341 个冲突分钟窗口）是
 *     load 事故结构性来源，另有混合归属失败被 [回归] 催修的串扰。两招：
 *     ①门禁命令执行前原子抢占 .pi/harness/gate.lock（O_EXCL + mtime TTL 180s +
 *     finally 释放；抢不到 → 本轮整体跳过 fail-open + 记 gate-lock-held，粘性集合
 *     保留下回合重跑；短路轮不抢锁）；②失败归属三态化：混合（P∩mine≠∅ ∧ P∩foreign≠∅）
 *     降级 [并发]（进粘性不取催修分级，双方路径分列，记 concurrent-mixed），纯外部 /
 *     纯本会话两极语义不变。（原「限核 + vet/build 串行」随内置命令集退役，由配置表达。）
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
	statSync,
	openSync,
	closeSync,
	writeSync,
	writeFileSync,
	readFileSync,
	unlinkSync,
	mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { logEvent, queryBySession } from "./lib/harness-log";
import { detectActiveChange } from "./lib/active-change";
import {
	syncEditMap,
	resetEditMapState,
	latestBoundChange,
	latestEditMapByChange,
} from "./lib/edit-map";
import {
	truncateDiagGate,
	isInteropFailure,
	isToolNotFound,
	extractFailurePaths,
	classifyFailureOwnership,
	partitionFailurePaths,
	formatMixedFailure,
	normalizeDiagFingerprint,
} from "./lib/failure-classify";
import { logPolicyDecision } from "./lib/policy-decision";
import { isChildSession } from "./lib/child-session";
import { getProjectProfile, warnGateOnce, warnProjectProfileOnce } from "./lib/project-profile";
import type {
	GateCommandSet,
	GateParserKind,
	GateSide,
	GateWarnReasonCode,
	ProjectProfile,
} from "./lib/project-profile";
import {
	buildSelectorSpawn,
	buildSpawn,
	buildTargetSpawn,
	checkRequires,
	cmdExeReachable,
	compileTrigger,
	parseSelectorTargets,
	shouldShortCircuit,
	withinBudget,
	type CheckRequiresResult,
	type GateCommandResult,
	type SelectorTarget,
	type SpawnRejection,
	type SpawnSpec,
} from "./lib/gate-commands";
import { computeTriggerSet, type FileStat } from "./lib/trigger-set";
import { initGateOkState, stepGateOk, type GateOkState } from "./lib/gate-sample";

const CODE_TOOLS = new Set(["edit", "write", "bash", "apply_patch"]);
// edit.map 记账门控（fix-doc-impact-misattribution）：仅纯编辑工具回合记账。
// bash 回合（含只读命令/git 操作/构建）的快照 diff 会检出其他并行会话同期的
// 文件变化，记账会把他人改动误归到本会话绑定的 change 头上（会话间 mtime
// 串扰，第五误归因通道）；纯编辑工具的快照变化与本次调用强相关。
const EDIT_TOOLS = new Set(["edit", "write", "apply_patch"]);

// 执行链路平台（linux-native-dev-environment D3；migrate-gate-to-config D4 保留判定、删预探）：
// null = 本会话未判定。win32 → windows；非 win32 且 cmd.exe 可达 → windows（WSL interop，cmd.exe 链路）；
// 否则 native（本机工具链直接参数）。判定结果会话内稳定复用——平台不会逐回合变；两种模式都不做每回合预探，
// interop 故障靠执行输出的环境特征识别（gateLog isInteropFailure 分支）。修正条件化：只在 null 时判定。
let execPlatform: "native" | "windows" | null = null;
// requires 探测结果（harden-gate-native-toolchain D2/D3，externalize-toolchain-commands D4）：按侧缓存，null = 未探测；
// 探测结果会话内稳定（PATH 是进程属性不会中途变），session_start/shutdown 重置。任一 requires 不可达整侧短路。
let nativeToolchain: { backend: boolean | null; frontend: boolean | null } = {
	backend: null,
	frontend: null,
};
// 短路边沿记账/提示状态（D5）：进入短路态的首个回合记一条 toolchain-down + 发一条
// steer，后续回合短路不重复（探测缓存后结果恒定，重记无信息增量，违反低噪声约束）。
let toolchainDownNotified: { backend: boolean; frontend: boolean } = {
	backend: false,
	frontend: false,
};

/* ---------- 配置化门禁命令集（externalize-toolchain-commands design D1 / D2 / D4 / D9） ----------
 * 命令集 / 触发 / 工具链探测 / 执行形态全部按 .pi/project.json 的 qualityGate（内置命令集已删，
 * migrate-gate-to-config D1）；两侧 commands 皆空 = 无自动门禁（节缺失 / 整节非法），turn_end 早期返回。 */
const GATE_SIDES_ORDER: readonly GateSide[] = ["backend", "frontend"];
// 命令集身份（D9）：各侧生效配置的稳定序列化（sideConfigIdentity）；null = 本会话尚未观测。
// 变化即清空对应状态 + 提示 quality-gate-reloaded。按侧跟踪：禁用前端只清前端侧，后端粘性保留
// （spec「禁用前端清掉该侧全部粘性」）。
let gateIdentity: { backend: string | null; frontend: string | null } | null = null;
// 配置化模式的 label → 侧登记表（D2）：静态命令来自 loader（labelSide），selector target 执行时登记；
// 粘性侧路由的唯一依据，未知 label 丢弃。每次 getProjectProfile 返回的是副本，故在会话级维护一份。
let gateLabelSide = new Map<string, GateSide>();
let gateRuntimeLabels = new Map<string, GateSide>();
// requires 探测缓存（会话内稳定；执行复用同一解析结果，D4「探测与执行解析一致」）
let configuredToolchain: Record<GateSide, CheckRequiresResult | null> = { backend: null, frontend: null };
// toolchain-down steer 的缺失项文案：由 probeConfiguredRequires 按 requires 实际缺失填入（使用前必已经探测）
let toolchainMissingText: Record<GateSide, string> = { backend: "", frontend: "" };
// 一次性提示的去重键（被拒绝执行的命令 / 未知 label）：会话内每键至多一条 steer
let gateConfigNotified = new Set<string>();

function resetGateCommandState(): void {
	gateIdentity = null;
	gateLabelSide = new Map();
	gateRuntimeLabels = new Map();
	configuredToolchain = { backend: null, frontend: null };
	toolchainMissingText = { backend: "", frontend: "" };
	gateConfigNotified = new Set();
}

/**
 * label → 侧（design D2 侧路由）：查登记表，未知 label 归入 unknown（调用方丢弃 + 提示一次，不唤醒任何侧）。
 * 纯函数，smoke 可直测。
 */
export function routeStickySides(
	sticky: Iterable<string>,
	labelSide: ReadonlyMap<string, GateSide>,
): { backend: boolean; frontend: boolean; unknown: string[] } {
	const out = { backend: false, frontend: false, unknown: [] as string[] };
	for (const key of sticky) {
		const side = labelSide.get(key) ?? null;
		if (side === "backend") out.backend = true;
		else if (side === "frontend") out.frontend = true;
		else out.unknown.push(key);
	}
	return out;
}

/** 稳定序列化：对象键排序（嵌套同），数组保序——同一份配置恒得同一串，键序不同的等价写法也同串 */
function canonicalJson(v: unknown): string {
	if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
	if (v !== null && typeof v === "object") {
		const o = v as Record<string, unknown>;
		return `{${Object.keys(o)
			.sort()
			.map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
			.join(",")}}`;
	}
	return JSON.stringify(v) ?? "null";
}

/**
 * 某侧生效配置的身份（design D9 / review R-2）：静态 label 集 + requires + env + parser + trigger + 每条命令的
 * id / kind / label / cwd / timeoutMs / argv|selector / shortCircuit 的稳定序列化。只比 label 集会漏掉「只改 requires」
 * ——那时 configuredToolchain 缓存陈旧，新加的不可达项不触发 toolchain-down；漏掉 shortCircuit 则改短路模式不清该侧状态。
 */
function sideConfigIdentity(gate: GateCommandSet, side: GateSide): string {
	const spec = gate.sides[side];
	const labels = [...gate.labelSide]
		.filter(([, s]) => s === side)
		.map(([k]) => k)
		.sort();
	return canonicalJson({
		labels,
		root: spec.root,
		trigger: spec.trigger,
		requires: spec.requires,
		env: spec.env,
		parser: spec.parser,
		commands: spec.commands.map((c) => ({
			id: c.id,
			kind: c.kind,
			label: c.label,
			cwd: c.cwd,
			timeoutMs: c.timeoutMs,
			argv: c.argv,
			selector: c.selector,
			shortCircuit: c.shortCircuit,
		})),
	});
}

function rebuildGateLabelSide(gate: GateCommandSet): void {
	gateLabelSide = new Map([...gate.labelSide, ...gateRuntimeLabels]);
}

/** 清空某侧的粘性 / 报告 / 采样 / 工具链缓存（该侧生效配置变化时按 label 登记表分侧） */
function clearGateSideState(side: GateSide): void {
	const keep = (label: string): boolean => gateLabelSide.get(label) !== side;
	stickyFailures = new Set([...stickyFailures].filter(keep));
	failureReports = new Map([...failureReports].filter(([k]) => keep(k)));
	gateOkStates = new Map([...gateOkStates].filter(([k]) => keep(k)));
	gateRuntimeLabels = new Map([...gateRuntimeLabels].filter(([, s]) => s !== side));
	nativeToolchain[side] = null;
	toolchainDownNotified[side] = false;
	configuredToolchain[side] = null;
	toolchainMissingText[side] = "";
	gateConfigNotified = new Set();
}

/**
 * 命令集身份同步（design D9，tasks 2.4）：某侧生效配置（label 集 / requires / env / parser / 命令内容 / shortCircuit）
 * 任一变化 → 只清该侧（粘性 / 报告 / 采样 / 工具链缓存）并提示一次 quality-gate-reloaded。
 */
function syncGateIdentity(profile: ProjectProfile, repoRoot: string, sessionId: string | undefined): void {
	const gate = profile.qualityGate;
	const next = { backend: sideConfigIdentity(gate, "backend"), frontend: sideConfigIdentity(gate, "frontend") };
	const prev = gateIdentity;
	gateIdentity = next;
	if (prev === null) {
		// 首次观测（会话首回合）：只登记，没有可比的前身份
		rebuildGateLabelSide(gate);
		return;
	}
	const changedSides = GATE_SIDES_ORDER.filter((s) => prev[s] !== next[s]);
	if (changedSides.length === 0) return;
	for (const s of changedSides) clearGateSideState(s);
	rebuildGateLabelSide(gate);
	warnProjectProfileOnce(repoRoot, sessionId, "quality-gate-reloaded", changedSides.join(","));
}

/** 两侧 commands 皆空 = 无自动门禁（节缺失 / 整节非法 / 配置为空；design D1） */
function gateIsEmpty(gate: GateCommandSet): boolean {
	return gate.sides.backend.commands.length === 0 && gate.sides.frontend.commands.length === 0;
}

/**
 * requires 探测（design D4）：按侧缓存，会话内稳定；win32 / WSL interop 同样探测（配置化没有机器专属绝对路径可依赖）。
 * 结果写进 nativeToolchain，让 turn_end 既有短路块的边沿记账（toolchain-down，target 为侧名）与 steer 走同一落点，
 * 不新增 logPolicyDecision 调用点。
 */
function probeConfiguredRequires(gate: GateCommandSet, side: GateSide, interop: boolean): void {
	if (configuredToolchain[side] !== null) return;
	const r = checkRequires(gate.sides[side].requires, { platform: process.platform, interop });
	configuredToolchain[side] = r;
	nativeToolchain[side] = r.missing.length === 0;
	toolchainMissingText[side] = r.missing.join(" / ");
}

/** 配置化触发（design D3）：trigger 作用于侧相对路径；侧根为仓库根（""）时全路径都是侧相对。commands 为空的侧恒不触发 */
function configuredTriggerHit(gate: GateCommandSet, side: GateSide, trigger: ReadonlySet<string>): boolean {
	const spec = gate.sides[side];
	if (spec.commands.length === 0 || spec.root === null) return false;
	const root = spec.root;
	const match = compileTrigger(spec.trigger);
	for (const p of trigger) {
		const rel = root === "" ? p : p.startsWith(`${root}/`) ? p.slice(root.length + 1) : null;
		if (rel !== null && match(rel)) return true;
	}
	return false;
}

/**
 * 纯 `_test.go` 改动判定（backend-architecture-gates A3 耗时缓解）：触发集里的 Go 文件非空且
 * 全部是 `_test.go`。此时后端 lint 追加 `--fast-only`（只跑 fast linters），因为 `run.tests: true`
 * 后全量 lint 热跑约 3 倍（3.5s→10.3s）；非纯测试改动仍走完整 lint，粘性重跑（trigger 空）也不走捷径。
 */
export function isTestOnlyGoChange(trigger: ReadonlySet<string>): boolean {
	const goFiles = [...trigger].filter((p) => p.endsWith(".go"));
	return goFiles.length > 0 && goFiles.every((p) => p.endsWith("_test.go"));
}

/** 给 golangci-lint 的 argv 追加 `--fast-only`（已有则原样返回；不改原数组） */
export function withFastOnlyLintArgv(argv: readonly string[]): string[] {
	const bin = (argv[0] ?? "").split(/[\\/]/).pop();
	if (bin !== "golangci-lint" || argv.includes("--fast-only")) return [...argv];
	return [...argv, "--fast-only"];
}

/** selector target 的 label 登记（D2：label = cmd 原文，所属侧 = 声明它的命令的侧）；跨侧冲突 → 丢弃（后声明者让位） */
function registerTargetLabel(label: string, side: GateSide): boolean {
	const known = gateLabelSide.get(label);
	if (known !== undefined && known !== side) return false;
	if (known === undefined) {
		gateRuntimeLabels.set(label, side);
		gateLabelSide.set(label, side);
	}
	return true;
}

/**
 * 配置化路径一次性提示（每键会话内一条 steer + 同一边沿一条 gate-command-config 账本行，review R-3）：
 * 被拒绝执行的命令 / argv[0] 解析不到 / 未知 label / target 撞名——都是 fail-open 裁决，harness-retro 要能回溯；
 * 非代码问题，不计粘性。账本去重按 (reasonCode, target)，steer 去重按 key（身份变化时重置，账本不重置）。
 */
function noticeGateConfigOnce(
	d: { pi: ExtensionAPI; repoRoot: string; sessionId: string | undefined },
	key: string,
	content: string,
	reasonCode: GateWarnReasonCode,
	target: string,
): void {
	if (gateConfigNotified.has(key)) return;
	gateConfigNotified.add(key);
	warnGateOnce(d.repoRoot, d.sessionId, reasonCode, target);
	d.pi.sendMessage({ customType: "quality-gate-config-notice", content }, { deliverAs: "steer", triggerTurn: true });
}

function describeRejection(r: SpawnRejection): string {
	switch (r.rejected) {
		case "not-found":
			return "argv[0] 在 PATH 上解析不到（声明 requires 可让该侧提前整体短路，而不是逐条拒绝）";
		case "cmd-metachar":
			return `项 ${JSON.stringify(r.arg)} 含 cmd 元字符（\" ^ & | < > % ! ( ) 或换行），cmd.exe 链路拒绝执行`;
		case "interop-path":
			return `WSL interop 下路径不在 /mnt/<盘符>/ 下：${r.path}`;
	}
}

interface ConfiguredGateDeps {
	pi: ExtensionAPI;
	signal: AbortSignal | undefined;
	repoRoot: string;
	sessionId: string | undefined;
	gate: GateCommandSet;
	/** 门禁锁的持有者标识（touchGateLockCmd 用） */
	lockSessionId: string;
	/** 入选且工具链可达的侧，先 backend 后 frontend */
	sides: readonly GateSide[];
	/** 本回合触发集是否纯 `_test.go` 改动（A3 耗时缓解）：为 true 时后端 lint 追加 `--fast-only` */
	testOnlyGoChange: boolean;
	gateLog: (cmd: string, code: number, ms: number, output: string, route: SpawnSpec["route"], parser: GateParserKind) => void;
	failures: string[];
}

/**
 * 配置化门禁执行（tasks 2.1 / 2.3；design D4 / D5）：逐侧逐命令 buildSpawn → pi.exec → gateLog。
 * selector 命令：先跑协议脚本（bash <repoRoot>/<script>），按 tier 过滤后 target 逐条 `bash -c`（继承侧 env），
 * 每条开始前比较 budgetMs；脚本非零 / JSON 非法 → selector-failed 提示一次、跳过；脚本超时 / 中止 → 静默跳过。
 * target 超时仅提示补跑，用户中止静默跳过；两者都不走 gateLog。target 的 cmd 撞静态或另一侧的 label 时拒绝执行。
 * buildSpawn 的 rejected：not-found（argv[0] 执行前解析不到）= 环境故障，exe-unresolved 落账；其余（元字符 /
 * interop 路径）= 配置拒绝，spawn-rejected 落账。两者都：提示一次、跳过该命令、不计粘性，同侧其余照常。
 * shortCircuit（migrate-gate-to-config design D2）：声明了 shortCircuit 的 argv 命令非零退出且输出命中 →
 * 同侧其后命令（含 selector 及其全部 target）本回合跳过——不执行、不落 gate.check、不提示；另一侧不受影响，
 * 下回合该侧入选时照常从第一条开始。selector 的 target 不继承 shortCircuit（它属于声明它的命令，target 失败不短路
 * 其它 target）；selector 脚本自身失败仍走 selector-failed 既有口径。
 */
async function runConfiguredGate(d: ConfiguredGateDeps): Promise<void> {
	const platform = process.platform;
	const interop = execPlatform === "windows";
	const exec = (s: SpawnSpec) => d.pi.exec(s.file, s.args, { cwd: s.cwd, signal: d.signal, timeout: s.timeoutMs });
	const run = async (label: string, s: SpawnSpec, parser: GateParserKind, isTarget = false): Promise<GateCommandResult> => {
		touchGateLockCmd(d.repoRoot, d.lockSessionId, label.slice(0, 60));
		const t0 = Date.now();
		const r = await exec(s);
		if (isTarget && r.killed === true) {
			if (!d.signal?.aborted) d.failures.push(`[${label}] 超时未完成（约 ${s.timeoutMs / 1000}s），请手动补跑`);
		} else {
			d.gateLog(label, r.code, Date.now() - t0, `${r.stdout}\n${r.stderr}`, s.route, parser);
		}
		return r;
	};
	for (const side of d.sides) {
		const spec = d.gate.sides[side];
		if (spec.commands.length === 0 || spec.root === null) continue;
		const spawnOpts = {
			repoRoot: d.repoRoot,
			sideRoot: spec.root,
			env: spec.env,
			platform,
			interop,
			resolved: configuredToolchain[side]?.resolved,
		};
		for (const cmd of spec.commands) {
			if (cmd.selector) {
				let targets: SelectorTarget[] | null = null;
				let aborted = false;
				try {
					const r = await exec(buildSelectorSpawn(cmd.selector, spawnOpts));
					// 超时 / 中止由 killed 标识；命令自行退出 143 仍是脚本失败。
					if (r.killed === true) aborted = true;
					else targets = r.code === 0 ? (parseSelectorTargets(r.stdout, cmd.selector.tier)?.targets ?? null) : null;
				} catch {
					targets = null; // 异常同按脚本失败处理
				}
				if (aborted) continue;
				if (targets === null) {
					warnProjectProfileOnce(d.repoRoot, d.sessionId, "selector-failed", cmd.label);
					continue;
				}
				const { budgetMs } = cmd.selector;
				const deadline = Date.now() + budgetMs;
				for (const [index, t] of targets.entries()) {
					if (!withinBudget(deadline, Date.now())) {
						const budget = budgetMs % 60_000 === 0 ? `${budgetMs / 60_000}min` : `${budgetMs}ms`;
						for (const skipped of targets.slice(index)) {
							d.failures.push(`[${skipped.cmd}] 跳过：selector 预算已耗尽（${budget}），请手动补跑`);
						}
						break;
					}
					// 撞名（review R-9）：sticky / reports / gateOkStates 以 label 为键，target 与任一侧静态 label 同名会互相消解状态 → 拒绝
					if (d.gate.labelSide.has(t.cmd)) {
						noticeGateConfigOnce(
							d,
							`collision:${t.cmd}`,
							`⚠️ 门禁 selector target 「${t.cmd}」与静态命令的 label 重名，已拒绝执行该 target（design D2：label 唯一，粘性 / 报告 / 采样都以 label 为键），请调整脚本输出；其余 target 照常`,
							"gate-label-collision",
							t.cmd,
						);
						continue;
					}
					if (!registerTargetLabel(t.cmd, side)) {
						noticeGateConfigOnce(
							d,
							`conflict:${t.cmd}`,
							`⚠️ 门禁 selector target 「${t.cmd}」与另一侧的 label 重名，已丢弃（design D2：跨侧 label 唯一），请调整脚本输出`,
							"gate-label-collision",
							t.cmd,
						);
						continue;
					}
					await run(t.cmd, buildTargetSpawn(t, cmd.timeoutMs, spawnOpts), spec.parser, true);
				}
				continue;
			}
			const argv =
				d.testOnlyGoChange && side === "backend" && cmd.kind === "lint"
					? withFastOnlyLintArgv(cmd.argv)
					: cmd.argv;
			const s = buildSpawn({ argv, cwd: cmd.cwd, timeoutMs: cmd.timeoutMs }, spawnOpts);
			if ("rejected" in s) {
				if (s.rejected === "not-found") {
					// 执行前解析不到 argv[0] = 环境故障（spec「可执行文件解析失败按环境故障」）：不执行、不落 gate.check、不计粘性
					noticeGateConfigOnce(
						d,
						`exe-unresolved:${cmd.label}`,
						`⚠️ 门禁命令 [${cmd.label}] 本轮未执行：argv[0] 解析不到（PATH 上无可执行文件，或相对路径的文件不存在 / 不可执行）——环境问题，非代码问题，不计粘性；同侧其余命令照常。建议：安装或修正 pi 启动环境 PATH，或在 .pi/project.json 的 qualityGate 里为该侧声明 requires（缺工具时整侧提前短路）`,
						"exe-unresolved",
						cmd.label,
					);
				} else {
					noticeGateConfigOnce(
						d,
						`rejected:${cmd.label}`,
						`⚠️ 门禁命令 [${cmd.label}] 本轮被拒绝执行（配置 / 环境问题，非代码问题，不计粘性；同侧其余命令照常）：${describeRejection(s)}。建议：修改 .pi/project.json 的 qualityGate 声明后继续`,
						"spawn-rejected",
						cmd.label,
					);
				}
				continue;
			}
			const r = await run(cmd.label, s, spec.parser);
			// D2：命中短路 → 跳出本侧命令循环（其后命令与 selector 不执行、不落账、不提示；下回合照常从第一条开始）
			if (shouldShortCircuit(r, cmd.shortCircuit)) break;
		}
	}
}


/* ---------- 门禁互斥锁（tune-quality-gate-concurrency design D1） ----------
 * 多会话共享工作树上 turn_end 门禁命令是全仓库级重活（golangci-lint ./... 均值 2.1s /
 * 最大 28.2s，vet/build 并行且每个 go 进程默认吃满全部核心），叠加时拖垮其他会话的
 * build/test/浏览器自动化（2026-09-17 load 106 事故日门禁命令累计 1751s CPU）。同一
 * 仓库同一时刻至多一个会话执行门禁命令：O_EXCL 原子创建 + mtime TTL + finally unlink
 * 三层兑底（非 flock：pi 扩展异常路径多，fd 关闭时机不可控，进程存活期间 flock 不掉）；
 * 锁文件内容单行 JSON {sessionId, ts, cmd} 供人工/账本排查「谁在跑」。抢不到 → 本轮
 * 门禁整体跳过（fail-open）：零命令零 gate.check 零 steer，
 * 粘性失败集合原样保留（下回合锁空闲自然重跑催修）。 */

/** 锁 TTL：须大于单条门禁命令超时上限（120s），取「大概率持有方已死」的保守阈值。 */
export const GATE_LOCK_TTL_MS = 180_000;

const gateLockPath = (repoRoot: string): string =>
	join(repoRoot, ".pi", "harness", "gate.lock");

/**
 * 原子抢占门禁锁：O_EXCL 创建成功 → acquired（内容 {sessionId, ts, cmd} 单行 JSON）；
 * 已存在且 mtime 距今 < TTL → held（活性锁，不覆盖）；mtime 超 TTL → acquired（持有
 * 方崩溃残留，覆盖写自愈——覆盖同时刷新 mtime）。任何非 EEXIST 异常（权限/磁盘等）
 * → held 保守跳过（fail-open：锁不可用时宁可本轮不跑，不让命令在无互斥下叠加）。
 */
export function acquireGateLock(
	repoRoot: string,
	sessionId: string,
	cmd: string,
): "acquired" | "held" {
	const lockPath = gateLockPath(repoRoot);
	const content = `${JSON.stringify({ sessionId, ts: Date.now(), cmd })}\n`;
	try {
		mkdirSync(join(repoRoot, ".pi", "harness"), { recursive: true });
	} catch {
		/* 目录建不了（权限等）：下面 openSync 失败自然走 held */
	}
	const tryCreate = (): "acquired" | "held" => {
		try {
			const fd = openSync(lockPath, "wx");
			try {
				writeSync(fd, content);
			} finally {
				closeSync(fd);
			}
			return "acquired";
		} catch {
			return "held"; // EEXIST（被持有）或其他异常：统一 held，由主流程细分
		}
	};
	const first = tryCreate();
	if (first === "acquired") return "acquired";
	// 已存在（EEXIST）或其他异常：TTL 判定（mtime 超时 = 崩溃残留 → 覆盖；活性 → held）
	try {
		const st = statSync(lockPath);
		if (Date.now() - st.mtimeMs > GATE_LOCK_TTL_MS) {
			writeFileSync(lockPath, content); // stale 覆盖（同时刷新 mtime，重新起算 TTL）
			return "acquired";
		}
	} catch {
		// stat 失败（恰被释放的窗口）：重试一次原子创建
		return tryCreate();
	}
	return "held";
}

/**
 * 释放门禁锁：读锁内容比对 sessionId，非本会话（已被 stale 覆盖）则不删——防误删
 * 他方锁；内容损坏解析失败也不删（残留靠 TTL 自愈）；任何异常（含 ENOENT）吞掉，
 * 不因释放路径打断回合收尾。
 */
export function releaseGateLock(repoRoot: string, sessionId: string): void {
	try {
		const raw = readFileSync(gateLockPath(repoRoot), "utf8");
		const parsed = JSON.parse(raw) as { sessionId?: unknown };
		if (parsed?.sessionId !== sessionId) return; // 他方锁 / 损坏：不删（TTL 自愈）
		unlinkSync(gateLockPath(repoRoot));
	} catch {
		/* ENOENT / 解析失败：吞（B1-7） */
	}
}

/** 持锁期间更新锁内容 cmd 字段（design D1「释放前更新为最后执行的命令」，供排查
 *  「谁在跑什么」）；sessionId 不匹配不动他方锁，任何异常吞掉（辅助字段无碍门禁）。 */
function touchGateLockCmd(repoRoot: string, sessionId: string, cmd: string): void {
	try {
		const raw = readFileSync(gateLockPath(repoRoot), "utf8");
		const parsed = JSON.parse(raw) as { sessionId?: unknown; ts?: unknown };
		if (parsed?.sessionId !== sessionId) return;
		writeFileSync(
			gateLockPath(repoRoot),
			`${JSON.stringify({ ...parsed, ts: Date.now(), cmd })}\n`,
		);
	} catch {
		/* 排查辅助：任何异常无碍门禁 */
	}
}

/* 模块级会话状态（session_start 重置；ESM 模块缓存可能跨会话残留，显式清零） */
// git 脏文件快照（tracked diff + untracked 的 {mtime,size}）；null = 待初始化
let snapshot: Map<string, FileStat> | null = null;
// 上回合失败未转绿的命令标识（配置 label 或 selector target 的 cmd 原文）
let stickyFailures = new Set<string>();
// 成功采样记账状态机 per (session, cmd)（harness-quick-wins D3/D4：锚点/采样/everGreen）
let gateOkStates = new Map<string, GateOkState>();
// 状态归属会话（防子线程 session 事件误清主会话状态；pi-subagents 共用模块实例）
let ownerSessionId: string | null = null;
// 会话启动基线路径集（attribute-concurrent-gate-noise D5）：session_start 以当时 git 脏
// 文件集初始化一次，turn_end 不覆盖（现有 snapshot 仍按原语义每回合更新）——并发外部
// 归因的 foreign 侧信号。session_start git 失败时保持空集（信号缺席 → 判定保守回现状）。
let baselinePaths = new Set<string>();
// 本会话累计触发路径集（D5 + 评审补丁 P1-1）：每个跑门禁的回合并入当回合 trigger，
// 只增不减——bash 编辑（sed -i/gofmt -w/代码生成）不进 edit.map 只进当回合 trigger，
// mine 依赖本集合，防止这类文件从下回合起掉出 mine 被误判 [外部]。
let accumulatedTriggerPaths = new Set<string>();
// 失败指纹状态机（D3/D4 + add-foreign-gate-steer-attribution D1）：cmd → { fp, rounds,
// foreign }。fp 取 truncateDiagGate 后再经 normalizeDiagFingerprint 归一化（剥日志时间戳/
// IP:port/耗时毫秒/数字序列/仓库根前缀等运行期动态值）——运行期输出逐轮变化不再击穿
// 同指纹静默（2026-09-28 实测 23 轮近乎逐字重复注入的根因）；完整块展示与 gate.check
// 记账 diag 保留原文。foreign 标记失败段当前判性（外部/本会话），判性翻转视同新指纹
// 重新完整报告。会话边界与 stickyFailures 同点位清零，不落库——重复抑制是会话内报告
// 策略，历史事实由 gate.check 全量记账承载。
let failureReports = new Map<
	string,
	{ fp: string; rounds: number; foreign: boolean; mixed?: boolean }
>();
// 归因降级记账状态（add-foreign-gate-steer-attribution D3）：判定过程异常/解析不出按
// (cmd, fp) 边沿去重；基线信号缺席的会话级单发标记。随会话边界与 failureReports
// 同点位清零。
let degradedEdges = new Set<string>();
let baselineDegradedNoted = false;
// 启动基线信号是否缺席（D3）：session_start git 快照失败/未初始化 → true。区别于
// 「干净仓库基线为空」的合法空集——空集是已证实的无外部脏文件，缺席是快照没拍成
// （「本可判外部的路径无法判」）。lazy 兜底路径不回填基线，维持缺席语义。
let baselineAbsent = true;
// 子线程降载记账的进程内快路径（slim-harness-ledger D1/R-8）：已确认记过账的会话 ID。
// 只是快路径，库才是判据——`/reload`/进程重启后 Set 重建、命中不了就回落 queryBySession
// 查库判重（因此不会重复写）；命中时省掉每回合一次库查询。会话边界随其他会话状态清零，
// 避免无界增长。
let childDecisionRecorded = new Set<string>();

/** gate.check ok=false 的归属四态（design D2）：mine/foreign/mixed 透传
 *  classifyFailureOwnership 结果；attribution-degraded = 归因信号缺席/判定异常的
 *  保守回退标记。ok=true 与环境故障（interop/toolchain）失败无归属语义，不带该键。 */
type GateOwnership = "mine" | "foreign" | "mixed" | "attribution-degraded";

/** git 脏文件集（tracked diff + untracked）→ {mtime,size} 快照；消失文件跳过。 */
function statGitFiles(repoRoot: string, files: string): Map<string, FileStat> {
	const out = new Map<string, FileStat>();
	for (const rel of files
		.split("\n")
		.map((s) => s.trim())
		.filter(Boolean)) {
		try {
			const st = statSync(join(repoRoot, rel));
			// mtime 取整毫秒：drvfs 的 mtimeMs 有亚毫秒抖动，同文件未动时两次读数需稳定
			out.set(rel, { mtimeMs: Math.round(st.mtimeMs), size: st.size });
		} catch {
			/* rename 中间态等消失文件：跳过（下回合重新出现按新增触发） */
		}
	}
	return out;
}


/**
 * 归属比对集合的侧相对形态展开（attribute-concurrent-gate-noise D6 落地配套）：
 * golangci-lint / go vet 以 <backendRoot>/ 为 cwd 报侧相对路径（events.db 实测
 * internal/tagmanagement/... 形态），eslint 在 <frontendRoot>/ 下报 front 相对路径——mine 与
 * foreign 同等注册「repo 根相对 + 侧相对」两种形态，文件锚点才能精确命中；两侧对称
 * 展开不改保守方向（mine 命中优先于 foreign，混合一律回现状本会话失败）。
 * 侧根读项目布局（externalize-project-profile D3 / externalize-harness-hooks D7）：任一側为 null → 该分支整体跳过。
 */
function expandSideForms(
	paths: ReadonlySet<string>,
	backendRoot: string | null,
	frontendRoot: string | null,
): Set<string> {
	const out = new Set(paths);
	const backendPrefix = backendRoot === null ? null : `${backendRoot}/`;
	const frontendPrefix = frontendRoot === null ? null : `${frontendRoot}/`;
	for (const p of paths) {
		if (backendPrefix !== null && p.startsWith(backendPrefix)) out.add(p.slice(backendPrefix.length));
		else if (frontendPrefix !== null && p.startsWith(frontendPrefix)) {
			out.add(p.slice(frontendPrefix.length));
		}
	}
	return out;
}

/**
 * 包锚点目录 → 实际文件路径展开（aggregate-concurrent-gate-warns design D3）：
 * extractFailurePaths 对 `# <pkg>` / `FAIL <pkg> [build failed]` 产出的尾部 `/` 目录
 * 前缀，在归属判定前机械映射为「该目录 ∩（git 脏文件 ∪ 各 edit.map 归属集）」的实际
 * 文件路径并入 P——目录前缀精确匹配（startsWith，不上溯不递归不模糊）；空交不虚构
 * 路径（该锚点对 P 零贡献 → 分类函数保守回退 mine）。两侧判定集合（mine∪foreign）
 * = 累计触发 ∪ 会话启动基线（即各回合 git 脏文件并集）∪ 双侧 edit.map 归属，直接对
 * 其求交；含已不在当前脏集的历史触发路径属于保守方向（多归 mine，宁可多报不误降级）。
 */
function expandPkgAnchorDirs(
	paths: readonly string[],
	...sides: ReadonlySet<string>[]
): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	const push = (p: string): void => {
		if (seen.has(p)) return;
		seen.add(p);
		out.push(p);
	};
	for (const p of paths) {
		if (!p.endsWith("/")) {
			push(p);
			continue;
		}
		for (const s of sides) {
			for (const x of s) if (x.startsWith(p)) push(x);
		}
	}
	return out;
}

/**
 * 子线程降载记账判重（slim-harness-ledger D1）：该会话是否已有 child-session 记账行。
 * 判据落在事实库（跨 `/reload`、pi 重启有效）——调用方另有一个进程内 Set 只做快路径，
 * Set 未命中时回到本函数查库，因此库始终是判据、Set 只是省一次查询。
 * 单行 payload 损坏只跳过该行（不得因一行坏数据把整会话判成未记账 → 重复写）。
 * 查询异常向上抛，由调用方 fail-open。
 */
function hasChildSessionDecision(cwd: string, sessionId: string): boolean {
	for (const row of queryBySession(cwd, sessionId, ["policy.decision"])) {
		if (typeof row.payload !== "string") continue;
		try {
			const p = JSON.parse(row.payload) as {
				policy?: unknown;
				reasonCode?: unknown;
			};
			if (p.policy === "quality-gate" && p.reasonCode === "child-session") {
				return true;
			}
		} catch {
			/* payload 损坏：跳过该行继续判重 */
		}
	}
	return false;
}

export default function (pi: ExtensionAPI) {
	pi.on("session_start", async (event, ctx) => {
		// ⚠ reason "startup" 跳过（与 constraint-injection 同款防御）：pi-subagents 派发
		// 子线程时向同一共享模块实例发 session_start{startup}——清掉会把主会话
		// 快照/粘性清零（实测教训见 constraint-injection.ts 注释）。
		if (event.reason === "startup") return;
		ownerSessionId = ctx.sessionManager?.getSessionId?.() ?? null;
		snapshot = null;
		stickyFailures = new Set();
		gateOkStates = new Map();
		baselinePaths = new Set(); // 启动基线随会话边界重建（D5）
		accumulatedTriggerPaths = new Set(); // 累计触发集随会话边界清零（D5）
		failureReports = new Map(); // 失败指纹随会话边界清零（D3：不跨会话复用）
		degradedEdges = new Set(); // 归因降级 (cmd,fp) 边沿随会话边界清零（attribution D3）
		baselineDegradedNoted = false; // 基线缺席会话级降级随会话边界清零（attribution D3）
		baselineAbsent = true; // 基线信号缺席待快照证伪（快照成功即 false；空集=干净≠缺席）
		childDecisionRecorded = new Set(); // 子线程记账快路径随会话边界清零（库仍为准）
		execPlatform = null; // 平台判定随会话边界重判（spec：判定在会话内稳定）
		nativeToolchain = { backend: null, frontend: null }; // 工具链探测随会话边界重探（D3）
		toolchainDownNotified = { backend: false, frontend: false }; // 短路边沿状态随会话边界清零（D5）
		resetGateCommandState(); // 配置化命令集身份 / 登记表 / 探测缓存随会话边界清零（externalize-toolchain-commands D9）
		resetEditMapState(); // edit.map 归属累计随会话边界清零（跨 session 并集由库内 base 续接）
		// 基线初始化：会话开始时的 git 脏文件（含上个会话残留）全部进基线不触发
		try {
			const changed = await pi.exec("git", ["diff", "--name-only", "HEAD"], {
				timeout: 10_000,
			});
			const untracked = await pi.exec(
				"git",
				["ls-files", "--others", "--exclude-standard"],
				{ timeout: 10_000 },
			);
			const toplevel = await pi.exec("git", ["rev-parse", "--show-toplevel"], {
				timeout: 10_000,
			});
			const root = toplevel.stdout.trim();
			if (root) {
				snapshot = statGitFiles(
					root,
					`${changed.stdout}\n${untracked.stdout}`,
				);
			}
		} catch {
			/* 非 git 仓库/异常：保持 null，turn_end 时 lazy 兜底 */
		}
		// 启动基线一次性快照（D5）：此后 turn_end 不再覆盖；lazy 兜底路径不回填——
		// 中途文件进「基线」会扩大外部面（信号缺席宁可保守回现状，不误判外部）。
		baselinePaths = snapshot ? new Set(snapshot.keys()) : new Set();
		// 基线信号缺席标记（attribution D3）：快照失败/未初始化 → true（空 Map=干净仓库
		// =不缺席）；供归因降级判定与降级记账（基线缺席时本可判外部的失败被保守判 mine）。
		baselineAbsent = snapshot === null;
	});

	pi.on("session_shutdown", async (_event, ctx) => {
		// 仅归属会话自身的 shutdown 清理（子线程结束的 shutdown 不动主会话状态）
		const sid = ctx.sessionManager?.getSessionId?.() ?? null;
		if (ownerSessionId && sid && sid !== ownerSessionId) return;
		snapshot = null;
		stickyFailures = new Set();
		gateOkStates = new Map();
		baselinePaths = new Set();
		accumulatedTriggerPaths = new Set();
		failureReports = new Map();
		degradedEdges = new Set();
		baselineDegradedNoted = false;
		baselineAbsent = true;
		execPlatform = null;
		nativeToolchain = { backend: null, frontend: null };
		toolchainDownNotified = { backend: false, frontend: false };
		resetGateCommandState();
		ownerSessionId = null;
		childDecisionRecorded = new Set(); // 子线程记账快路径随会话边界清零（库仍为准）
		resetEditMapState();
	});

	pi.on("turn_end", async (event, ctx) => {
		// 0. 子线程降载短路（harden-subagent-constraint-channel D4）：判定与 constraint-injection
		//    继承同源（lib/child-session，header parentSession / fork 路径）。命中即本回合整体
		//    放行——git 快照、interop/工具链探测、lint/vet/test/eslint 一个不跑，零 gate.check
		//    （没跑命令，与同根因短路未执行零记账同口径）；显式记一条 bypass（MUST NOT 静默），
		//    无 sessionId 的 stub 语境跳过记账但照常放行（与既有记账门控一致）。置顶于 touchedCode
		//    早退之前：spec 场景对子线程每个 turn_end 无条件要求降载。主会话判定为假，
		//    落到下方既有路径逐行为不变。
		//    记账粒度 = 每会话至多一条（slim-harness-ledger D1）：child-session 曾占
		//    policy.decision 的 96.6%（48,527/50,244），每回合一条把这本账变成噪声背景，
		//    剩下的真实决策无法一眼捞出。判重以事实库既有记录为准（queryBySession），因此
		//    `/reload`/进程重启后仍不重复记；进程内 Set 只做快路径（命中即跳过查询，未命中
		//    或重建后回落查库）——库始终是判据。查询或记账异常一律 fail-open，不阻断降载放行。
		if (isChildSession(ctx)) {
			try {
				const childSessionId = ctx.sessionManager?.getSessionId?.();
				if (childSessionId && !childDecisionRecorded.has(childSessionId)) {
					if (hasChildSessionDecision(ctx.cwd, childSessionId)) {
						childDecisionRecorded.add(childSessionId); // 库里已有：后续回合免查
					} else if (
						logPolicyDecision(ctx.cwd, {
							sessionId: childSessionId,
							policy: "quality-gate",
							action: "bypass",
							reasonCode: "child-session",
						})
					) {
						// 写账成功才进快路径：写失败（返回 false）不进 Set，下回合重试而非静默丢账
						childDecisionRecorded.add(childSessionId);
					}
				}
			} catch {
				/* fail-open：判重/记账失败不影响降载与放行 */
			}
			return;
		}

		// 1. 本回合有代码类工具调用才触发；纯对话回合零成本跳过。
		//    粘性失败非空时例外：即使纯对话也重跑失败命令（design D1 失败粘性）。
		const touchedCode = (event.toolResults ?? []).some((r) =>
			CODE_TOOLS.has(r.toolName),
		);
		if (!touchedCode && stickyFailures.size === 0) return;

		// 2. git 脏文件集（已跟踪 + 未跟踪新文件，Write 产生的也算）
		let files = "";
		let repoRoot = "";
		try {
			const changed = await pi.exec("git", ["diff", "--name-only", "HEAD"], {
				signal: ctx.signal,
				timeout: 10_000,
			});
			const untracked = await pi.exec(
				"git",
				["ls-files", "--others", "--exclude-standard"],
				{ signal: ctx.signal, timeout: 10_000 },
			);
			files = `${changed.stdout}\n${untracked.stdout}`;
			// 用 git 仓库根而非 process.cwd()：扩展进程的 cwd 可能不在仓库树下（如 /root/...），
			// 命令 cwd / selector 脚本路径 / 锁文件都以它为基准落在仓库内。
			const toplevel = await pi.exec("git", ["rev-parse", "--show-toplevel"], {
				signal: ctx.signal,
				timeout: 10_000,
			});
			repoRoot = toplevel.stdout.trim();
		} catch {
			return; // git 不可用（非 git 仓库/异常），静默放行，不阻塞 agent
		}
		const curr = statGitFiles(repoRoot, files);
		// 项目布局（externalize-project-profile D3/D4）：侧根前缀、后端 cwd、前端触发判定的
		// 唯一来源。repoRoot 刚解析完即可读；loader 自带 mtime 缓存，不用在这里再缓存一层。
		// sessionId 在此取一次（下方开户与 profile 一次性提示共用）：纯 getter，提前无副作用。
		const sessionId = ctx.sessionManager?.getSessionId?.();
		const profile = getProjectProfile(repoRoot, sessionId);
		// 命令集身份同步（externalize-toolchain-commands D9）：某侧生效配置（含只改 requires / shortCircuit）变化
		// 清空对应粘性 / 报告 / 采样 / 工具链缓存并提示一次（在禁用前端清理与早退判定之前，清空的粘性要立即生效）
		syncGateIdentity(profile, repoRoot, sessionId);
		const gateSet = profile.qualityGate;
		// 前端禁用清理：清掉前端侧全部 label 的粘性 / 报告（配置里的前端命令因无侧根已被 loader 丢弃，这里兜底清旧粘性）
		if (profile.frontendRoot === null) {
			for (const key of new Set([...stickyFailures, ...failureReports.keys()])) {
				if (routeStickySides([key], gateLabelSide).frontend) {
					stickyFailures.delete(key);
					failureReports.delete(key);
				}
			}
		}
		if (snapshot === null) snapshot = curr; // lazy 兜底：session_start 未初始化时以当前状态为基线
		const trigger = computeTriggerSet(snapshot, curr);
		const testOnlyGoChange = isTestOnlyGoChange(trigger);
		snapshot = curr; // 判定后更新快照（无论本回合是否跑门禁）
		if (!touchedCode && stickyFailures.size === 0) return;

		// 2.5 edit.map 归属聚合（coordinate-concurrent-changes；门控收紧见
		//     fix-doc-impact-misattribution）：仅本回合有纯编辑工具（edit/write/apply_patch）
		//     调用时记账——bash 回合快照 diff 检出的其他会话文件变化不串扰进归属集合
		//     （会话间 mtime 串扰，第五误归因通道）；工具自管路径黑名单在 syncEditMap
		//     内部兑底。文档编辑也进归属地图；纯对话回合已在 step 1 早退（syncEditMap
		//     内吞异常，不影响门禁）。
		if (
			trigger.size > 0 &&
			(event.toolResults ?? []).some((r) => EDIT_TOOLS.has(r.toolName))
		) {
			if (sessionId) syncEditMap(repoRoot, sessionId, trigger);
		}
		// 空命令集只关闭自动门禁：不探测、不抢锁、不写 gate.check，edit.map 照记。
		if (gateIsEmpty(gateSet)) return;

		// 3. 增量路由两侧：触发集命中，或该侧存在粘性失败命令（重跑催修）。触发按各侧 trigger 配置匹配
		// 侧相对路径（design D3）；commands 为空的侧恒不触发；前端为空 → 前端侧恒不触发，旧粘性失败已清除。
		const trigBackend = configuredTriggerHit(gateSet, "backend", trigger);
		const trigFrontend = configuredTriggerHit(gateSet, "frontend", trigger);
		// 粘性命令的侧（design D2 routeStickySides）：查 label 登记表，未知 label 丢弃（不唤醒任何侧）+ 提示一次
		const stickySide = routeStickySides(stickyFailures, gateLabelSide);
		for (const key of stickySide.unknown) {
			stickyFailures.delete(key);
			failureReports.delete(key);
			noticeGateConfigOnce(
				{ pi, repoRoot, sessionId },
				`unknown:${key}`,
				`⚠️ 粘性失败键「${key}」不在当前命令集登记表里（配置变更后的残留），已丢弃、不唤醒任何侧`,
				"unknown-gate-label",
				key,
			);
		}
		// 短路（step 3.6）可中途置 false，故用 let
		let isBackend = trigBackend || stickySide.backend;
		let isFrontend = trigFrontend || stickySide.frontend;
		if (!isBackend && !isFrontend) return; // 纯文档改动/无变化放行（跳过侧零记账）

		// 3.5 执行链路判定（harden-gate-interop-health / linux-native-dev-environment 的三态收敛为两态，
		//     migrate-gate-to-config D4）：native —— cmd.exe 不可达 → 本机工具链直接参数执行；
		//     windows —— win32 或 cmd.exe 可达 → 允许解析 Windows 工具，不代表每条命令都会经 cmd.exe。平台判定只做一次
		//     （会话内稳定）。不做每回合 cmd.exe 链路预探（spec：MUST NOT）：interop 故障靠执行输出的
		//     环境特征识别（gateLog isInteropFailure 分支，不进粘性）。edit.map（step 2.5）已在判定前记账。
		if (execPlatform === null) {
			execPlatform = cmdExeReachable() ? "windows" : "native";
		}

		// 3.6 工具链可达性短路（harden-gate-native-toolchain D1/D2/D3/D5 + externalize-toolchain-commands D4）：
		//     按侧 requires 探测（文件可达性，非 exec——spawn ENOENT 与真实失败不可区分；探测与执行共用同一解析结果）；
		//     任一不可达整侧跳过（fail-open），另一侧照常；按侧缓存会话内稳定；进入短路态的首个回合记一条
		//     toolchain-down + 发一条 steer（边沿触发，探测缓存后结果恒定，每回合重记违反低噪声约束）。
		//     结果先写进 nativeToolchain / toolchainMissingText，再走同一短路块——边沿记账（toolchain-down，target 侧名）
		//     与 steer 不新增 logPolicyDecision 调用点；win32 / WSL interop 同样探测（配置化没有机器专属绝对路径可依赖）。
		if (isBackend) probeConfiguredRequires(gateSet, "backend", execPlatform === "windows");
		if (isFrontend) probeConfiguredRequires(gateSet, "frontend", execPlatform === "windows");
		if (isBackend && nativeToolchain.backend === false) {
			if (!toolchainDownNotified.backend) {
				toolchainDownNotified.backend = true;
				if (sessionId) {
					logPolicyDecision(repoRoot, {
						sessionId,
						policy: "quality-gate",
						action: "fail-open",
						reasonCode: "toolchain-down",
						target: "backend",
					});
				}
				pi.sendMessage(
					{
						customType: "quality-gate-toolchain-down",
						content:
							`⚠️ 质量门禁本轮跳过（后端）：本机 PATH 缺 ${toolchainMissingText.backend}（非代码问题，本机链路）。请检查 pi 启动环境 PATH（工具链安装位置或启动方式，如经 systemd/桌面自启时未走 login profile），修复后重启会话恢复门禁覆盖`,
					},
					{ deliverAs: "steer", triggerTurn: true },
				);
			}
			isBackend = false;
		}
		if (isFrontend && nativeToolchain.frontend === false) {
			if (!toolchainDownNotified.frontend) {
				toolchainDownNotified.frontend = true;
				if (sessionId) {
					logPolicyDecision(repoRoot, {
							sessionId,
							policy: "quality-gate",
							action: "fail-open",
							reasonCode: "toolchain-down",
							target: "frontend",
						});
				}
				pi.sendMessage(
					{
						customType: "quality-gate-toolchain-down",
						content:
							`⚠️ 质量门禁本轮跳过（前端）：本机 PATH 缺 ${toolchainMissingText.frontend}（非代码问题，本机链路）。请检查 pi 启动环境 PATH（工具链安装位置或启动方式，如经 systemd/桌面自启时未走 login profile），修复后重启会话恢复门禁覆盖`,
					},
					{ deliverAs: "steer", triggerTurn: true },
				);
			}
			isFrontend = false;
		}
		if (!isBackend && !isFrontend) return; // 两侧均被短路：本轮零命令零记账（零 gate.check 假失败）

		// 3.65 门禁互斥锁（tune-quality-gate-concurrency D1）：门禁命令执行前原子抢占
		//      仓库级 gate.lock——多会话共享树上命令级叠加（lint ./... 等 4 核重活）是
		//      load 事故结构性来源；同一仓库同一时刻至多一个会话执行门禁。抢不到（活性
		//      锁）→ 本轮整体跳过（fail-open）：零命令零 gate.check 零 steer，记一条
		//      gate-lock-held 策略跳过账（MUST NOT 静默），粘性失败集合原样保留（下回合
		//      锁空闲自然重跑催修）。位置在探测/工具链短路之后（短路轮不跑命令不该挡
		//      他人）、归因预取之前（SQLite 读可接受，换取 mine/foreign 快照贴近命令执行
		//      时刻）；命令执行与 steer 段整体 try/finally 释放（异常路径也不残留锁）。
		const lockSessionId = sessionId ?? `nosid-${process.pid}`;
		const lockCmd =
			isBackend && isFrontend
				? "gate:backend+frontend"
				: isBackend
					? "gate:backend"
					: "gate:frontend";
		if (acquireGateLock(repoRoot, lockSessionId, lockCmd) !== "acquired") {
			if (sessionId) {
				logPolicyDecision(repoRoot, {
					sessionId,
					policy: "quality-gate",
					action: "fail-open",
					reasonCode: "gate-lock-held",
					target: "gate",
				});
			}
			return;
		}
		try {

		// 3.7 并发外部归因预取（attribute-concurrent-gate-noise D5/D7 +
		//     add-foreign-gate-steer-attribution D4 修复）：mine = 本会话累计触发集 ∪
		//     本 change（stage.set boundChange）归属；foreign = 会话启动基线 ∪ 其他 change
		//     归属。gateLog 是同步回调，判定集合必须在此（门禁命令执行前）预取完成，
		//     不得在回调内发起查询。库不可用 → 归属信号缺席，判定退化为触发集/基线
		//     （保守方向）；任何异常吞掉（fail-open），不影响门禁既有流程。
		//     2026-09-28 复盘双修（23 轮全判 mine 的断点）：
		//     ①Fix C：其他 change 的 edit.map 归属不再以本会话有绑定 change 为前提——
		//       spec foreign 侧 = 基线 ∪ 其他 active change 归属，与本会话是否绑定无关；
		//       旧 `if (bound)` 门控让无绑定会话（探索/requirements）的 foreign 信号
		//       退化为纯基线，物主明明登记了归属却判不进外部。
		//     ②Fix A：累计触发集排除已归属其他 change 的路径——跨会话 diff 噪声（他会话
		//       在本会话两回合之间的编辑）会经 trigger 误进 mine，零编辑会话的
		//       accumulatedTriggerPaths 全是物主中间态文件；edit.map 归属是精确信号，
		//       排除不违反「不扩大外部面」。未登记路径维持原语义进 mine（本会话 bash
		//       编辑兜底，宁可多报）。
		let boundChangeName: string | null = null;
		const otherChangePaths = new Set<string>();
		const boundChangePaths = new Set<string>();
		try {
			// 绑定取数：stage.set（**双读**：无该类行时回退 legacy mode.set——D7 过渡期）
			boundChangeName = sessionId ? latestBoundChange(repoRoot, sessionId) : null;
			for (const [change, paths] of latestEditMapByChange(repoRoot, sessionId)) {
				const target =
					change === boundChangeName ? boundChangePaths : otherChangePaths;
				for (const p of paths) target.add(p);
			}
		} catch {
			/* 归属信号缺席：mine/foreign 保持触发集/基线（保守方向） */
		}
		for (const p of trigger) {
			if (!otherChangePaths.has(p)) accumulatedTriggerPaths.add(p);
		}
		const minePaths = new Set(accumulatedTriggerPaths);
		for (const p of boundChangePaths) minePaths.add(p);
		const foreignPaths = new Set(baselinePaths);
		for (const p of otherChangePaths) foreignPaths.add(p);
		const mineJudge = expandSideForms(
			minePaths,
			profile.backendRoot,
			profile.frontendRoot,
		);
		const foreignJudge = expandSideForms(
			foreignPaths,
			profile.backendRoot,
			profile.frontendRoot,
		);

		// 4. 跑快门禁（单条命令量级秒级；命令集与执行平台正交，仅链路不同）
		const failures: string[] = [];
		let hasCodeFailure = false;
		// 转绿收尾行 / 外部失败行（attribute-concurrent-gate-noise D4/D7）：各自独立成段，
		// 不与 [回归]/[中间态] 失败块混排（外部行无催修义务，转绿行是失败段闭环信号）。
		const greenLines: string[] = [];
		const foreignLines: string[] = [];
		// 环境故障不混入代码失败；只有跨 WSL 的 cmd.exe 路由才可发 WSL 恢复建议。
		const envFailures: { kind: "interop" | "toolchain"; text: string }[] = [];
		// gate.check 记账（harness-quick-wins D3/D4）：ok=false 全量记 + 分级前缀；
		// ok=true 采样记（锚点 flip / 每 N 连续成功 sampled，状态机 lib/gate-sample.ts）。
		// change 绑定与 constraint-injection 共享 detectActiveChange（同源，lazy 一次）；
		// 无 sessionId 时跳过记账，sticky/采样状态照走（与既有语义一致；
		// sessionId 已在 step 3.5 探测前取得）。
		let boundChange: string | null | undefined;
		const gateLog = (
			cmd: string,
			code: number,
			ms: number,
			output: string,
			route: SpawnSpec["route"],
			parser: GateParserKind,
		) => {
			const usesInterop = route.kind === "cmd" && route.host === "interop";
			const linkTag = usesInterop ? "（wsl环境）" : "（本机）";
			const ok = code === 0;
			const d = stepGateOk(gateOkStates.get(cmd) ?? initGateOkState(), ok);
			gateOkStates.set(cmd, d.next);
			// 归属判定结果（add-foreign-gate-steer-attribution D2）：仅下方分类路径赋值；
			// ok=true 无归属语义、环境故障（interop/toolchain）无归属判定——均不带该键
			//（消费侧对无键事件判空回退，与存量无键事件同语义）。
			let ownership: GateOwnership | undefined;
			if (ok) {
				stickyFailures.delete(cmd);
				// 转绿收尾（D4）：仅当该命令处于失败段（指纹条目存在）才发一行 ✓，随后清条目
				//（每失败段至多一次；会话内首次跑就绿不产生空的「已转绿」，A7/A8）。
				const rep = failureReports.get(cmd);
				if (rep) {
					failureReports.delete(cmd);
					greenLines.push(`✓ [${cmd}${linkTag}] 已转绿`);
				}
			} else if (usesInterop && isInteropFailure(output)) {
				// interop 故障照记 gate.check，但不归属、不分级、不进粘性。
				envFailures.push({
					kind: "interop",
					text: `[${cmd}${linkTag}] exit ${code}：输出含 WSL interop 故障特征（UtilAcceptVsock），判定为环境故障而非代码问题；不计入粘性重跑，恢复后自动续跑`,
				});
			} else if (isToolNotFound(output)) {
				// 工具可能在探测后消失；任何路由的启动失败都不做代码归属。
				envFailures.push({
					kind: "toolchain",
					text: `[${cmd}${linkTag}] exit ${code}：输出含工具缺失特征，判定为本机工具链环境问题而非代码问题；不计入粘性重跑，修复 pi 启动环境 PATH 后重启会话恢复`,
				});
			} else {
				// 失败指纹与归属判定（D3/D4/D7 + tune-quality-gate-concurrency D3 三态 +
				// add-foreign-gate-steer-attribution D1/D2/D3）：diag 与 gate.check 记账同源
				//（truncateDiagGate，原文保留）；同指纹比较改用归一化指纹 normalizeDiagFingerprint
				//（剥日志时间戳/IP:port/耗时毫秒/数字序列/仓库根前缀——运行期动态值不构成
				// 新指纹，2026-09-28 实测 23 轮逐字重复注入的击穿点）。归属三态
				// classifyFailureOwnership：纯外部（P∩mine=∅ ∧ P⊆foreign）→ [外部]；混合
				//（P∩mine≠∅ ∧ P∩foreign≠∅）→ [并发] 降级；任何异常/解析不出回退 mine
				//（保守，宁可多报不误判外部/漏催修）。归因降级（判定异常/解析不出/基线信号
				// 缺席）显式记账不静默，判定结果与门禁行为不变。
				const diag = truncateDiagGate(output);
				const fp = normalizeDiagFingerprint(diag, repoRoot);
				const prev = failureReports.get(cmd);
				ownership = "mine";
				let hitPaths: string[] = [];
				let judged = false;
				try {
					// 包锚点（# pkg / FAIL pkg / vet: file:line）→ 目录∩已知归属集展开（D3）。
					// Fix B（attribution D4）：先剥仓库根绝对前缀——测试日志行常打绝对路径
					//（2026-09-28 实账：`/home/…/本仓/backend-go/…/store_vendor.go:260`），
					// 绝对形态与 repo 相对判定集永不精确命中 → P⊆foreign 恒假。
					const stripRepoRoot = (p: string): string =>
						p.startsWith(`${repoRoot}/`) ? p.slice(repoRoot.length + 1) : p;
					hitPaths = expandPkgAnchorDirs(
						extractFailurePaths(
							output,
							{ repoRoot, sessionId, parser },
						).map(stripRepoRoot),
						mineJudge,
						foreignJudge,
					);
					ownership = classifyFailureOwnership({
						paths: hitPaths,
						mine: mineJudge,
						foreign: foreignJudge,
					});
					judged = true;
				} catch {
					ownership = "attribution-degraded"; // 判定过程异常：保守视同本会话 + 显式降级记账
				}
				// 归因降级记账（design D3，spec：MUST NOT 静默；与 gate.check 失败事实不双写
				// ——gate.check 记失败本身与 ownership，policy.decision 只记降级原因）：
				// ①判定过程异常（catch）②解析不出（P=∅，spec scenario「路径不可解析」）→
				// 同 (cmd, fp) 会话内至多一条；③基线信号缺席（session_start 快照失败）且失败
				// 无 mine 命中（本可判外部）→ 会话级一条 + ownership 覆写降级态（spec scenario
				// 「归属降级显式标注」）。至多记一条，判定与门禁行为不变。
				if (!judged || hitPaths.length === 0) {
					const dkey = `${cmd}\u0000${fp}`;
					if (!degradedEdges.has(dkey) && sessionId) {
						degradedEdges.add(dkey);
						logPolicyDecision(repoRoot, {
							sessionId,
							policy: "quality-gate",
							action: "warn",
							reasonCode: "attribution-degraded",
							target: cmd,
						});
					}
				} else if (
					ownership === "mine" &&
					baselineAbsent &&
					partitionFailurePaths({
						paths: hitPaths,
						mine: mineJudge,
						foreign: foreignJudge,
					}).mine.length === 0
				) {
					// 基线缺席 + 无 mine 命中：本可判外部的失败被保守判 mine——会话级单发
					// （基线缺席是会话级四因，避免逐命令重复），ownership 覆写降级态可考古。
					ownership = "attribution-degraded";
					if (!baselineDegradedNoted && sessionId) {
						baselineDegradedNoted = true;
						logPolicyDecision(repoRoot, {
							sessionId,
							policy: "quality-gate",
							action: "warn",
							reasonCode: "attribution-degraded",
							target: cmd,
						});
					}
				}
				if (ownership === "foreign") {
					// [外部]（D7）：不进粘性、不打分级；同指纹（diag+判性均未变）会话内至多一行，
					// 后续回合静默、指纹变化重新输出（C11，与内部块共用指纹状态机）；每命中回合
					// 追加一条 foreign-breakage 归因记账（gate.check 照记在下方，均不受抑制影响）。
					if (sessionId) {
						logPolicyDecision(repoRoot, {
							sessionId,
							policy: "quality-gate",
							action: "warn",
							reasonCode: "foreign-breakage",
							target: cmd,
						});
					}
					if (prev && prev.foreign && prev.fp === fp) {
						prev.rounds += 1; // 同指纹（归一化）：静默（账本照记；无催修义务不重提）
					} else {
						failureReports.set(cmd, { fp, rounds: 1, foreign: true });
						const shown = hitPaths.slice(0, 3).join(", ");
						const more = hitPaths.length > 3 ? ` 等 ${hitPaths.length} 个路径` : "";
						foreignLines.push(
							`[外部] [${cmd}${linkTag}] 失败归属其他会话/本会话启动前既有改动（${shown}${more}），非本会话所致，不计入粘性重跑`,
						);
					}
				} else if (ownership === "mixed") {
					// 混合归属降级（tune-quality-gate-concurrency D3 + aggregate-concurrent-gate-warns
					// D1/D2）：进粘性（本会话部分确要修、回合末复检不断）但不取 [回归]/[中间态] 分级，
					// 改 [并发] 前缀 + 双方路径分列。边沿触发：仅新指纹（首现/指纹变化/失败段重建）
					// 输出完整块并记一条 concurrent-mixed（D2：记账与注入同一边沿，同指纹会话内至多
					// 一条）；同指纹持续回合零注入零记账（粘性照加，重跑不减）。判性翻转（mixed→mine）
					// 走下方 mine 分支视同新指纹恢复完整块与正常分级。
					if (prev && prev.mixed && prev.fp === fp) {
						prev.rounds += 1;
						stickyFailures.add(cmd);
						// 状态未变零注入（spec：同指纹持续 MUST NOT 注入任何 steer）
					} else {
						if (sessionId) {
							logPolicyDecision(repoRoot, {
								sessionId,
								policy: "quality-gate",
								action: "warn",
								reasonCode: "concurrent-mixed",
								target: cmd,
							});
						}
						const split = partitionFailurePaths({
							paths: hitPaths,
							mine: mineJudge,
							foreign: foreignJudge,
						});
						failureReports.set(cmd, { fp, rounds: 1, foreign: false, mixed: true });
						stickyFailures.add(cmd);
						hasCodeFailure = true;
						failures.push(
							formatMixedFailure(`${cmd}${linkTag}`, split.mine, split.foreign, diag),
						);
					}
				} else if (prev && !prev.foreign && !prev.mixed && prev.fp === fp) {
					// 同指纹持续（边沿触发注入，aggregate-concurrent-gate-warns D1）：状态未变零注入
					// ——单行摘要与「≥3 回合未修」标记一并退役；红态知情 = 会话内首次全文 +
					// gate-status.sh 查询 + 归档前全绿硬门禁（D5 三路兑底）。rounds 照增（仅内部
					// 计数），粘性照加（重跑不减，命令执行次数不随注入收敛下降）。
					prev.rounds += 1;
					stickyFailures.add(cmd);
				} else {
					// 首次/指纹变化/判性翻转（外部→本会话、mixed→本会话）：完整块视同首次（分级前缀 + tail 30）
					failureReports.set(cmd, { fp, rounds: 1, foreign: false });
					stickyFailures.add(cmd);
					hasCodeFailure = true;
					failures.push(
						`${d.failPrefix}[${cmd}${linkTag}] exit ${code}\n${tail(output, 30)}`,
					);
				}
			}
			if (!sessionId || !d.log) return;
			if (boundChange === undefined) {
				boundChange = detectActiveChange(repoRoot)?.name ?? null;
			}
			logEvent(repoRoot, {
				kind: "gate.check",
				sessionId,
				change: boundChange,
				payload: {
					cmd,
					phase: "turn_end",
					ok,
					ms,
					diag: ok ? null : truncateDiagGate(output),
					// 归属四态（attribution D2）：仅分类路径携带（ok=true 无归属语义；interop/
					// toolchain 环境故障无归属判定——均不带该键，消费侧判空回退=存量无键语义）。
					...(ok || ownership === undefined ? {} : { ownership }),
					...(d.flip ? { flip: true } : {}),
					...(d.sampled ? { sampled: true, n: d.n } : {}),
				},
			});
		};

		// 配置化执行（externalize-toolchain-commands tasks 2.1 / 2.3；design D4 / D5）：入选且工具链可达的侧
		// 先 backend 后 frontend。
		await runConfiguredGate({
				pi,
				signal: ctx.signal,
				repoRoot,
				sessionId,
				gate: gateSet,
				lockSessionId,
				sides: GATE_SIDES_ORDER.filter((s) => (s === "backend" ? isBackend : isFrontend)),
				testOnlyGoChange,
				gateLog,
			failures,
		});

		// 5. 失败 → 软提示（steer：本回合工具跑完后、下次 LLM 调用前注入）。
		//    边沿触发注入（aggregate-concurrent-gate-warns D1）：首次/指纹变化完整块、
		//    同指纹持续零注入（failures 剔空则本段不发）、转绿 ✓ 收尾——失败块与转绿行
		//    同消息（混合回合），仅转绿时独立小消息。
		if (failures.length > 0) {
			const green = greenLines.length > 0 ? `\n\n${greenLines.join("\n")}` : "";
			const title = hasCodeFailure
				? "增量门禁未通过（[回归]=上回合尚绿必须修复；[中间态]=新代码中间态，若正在推进可继续，回合末复检；归档前全绿硬要求不变）"
				: "增量门禁未完成（请手动补跑）";
			pi.sendMessage(
				{
					customType: "quality-gate-failure",
					content: `⚠️ ${title}：\n\n${failures.join("\n\n")}${green}`,
				},
				{ deliverAs: "steer", triggerTurn: true },
			);
		} else if (greenLines.length > 0) {
			pi.sendMessage(
				{
					customType: "quality-gate-green",
					content: greenLines.join("\n"),
				},
				{ deliverAs: "steer", triggerTurn: true },
			);
		}
		// 5.2 外部失败行（D7）：独立成段——无催修义务，不与 [回归]/[中间态] 混排误导。
		if (foreignLines.length > 0) {
			pi.sendMessage(
				{
					customType: "quality-gate-foreign",
					content: `ℹ️ 门禁失败归属外部改动（非本会话所致，不计粘性，不因它重跑）：\n\n${foreignLines.join("\n\n")}`,
				},
				{ deliverAs: "steer", triggerTurn: true },
			);
		}
		// 5.5 环境故障 → 按特征分流软提示（不与门禁失败混排；agent 不应据此修代码）。
		// 恢复建议按故障类型分流；直接执行和 win32 原生不发 WSL 恢复建议。
		if (envFailures.length > 0) {
			const interopItems = envFailures.filter((e) => e.kind === "interop");
			const toolchainItems = envFailures.filter((e) => e.kind === "toolchain");
			const parts: string[] = [];
			if (interopItems.length > 0) {
				parts.push(
					`⚠️ 门禁遭遇 WSL interop 环境故障（非代码问题，不计粘性）：\n\n${interopItems.map((e) => e.text).join("\n\n")}\n\n建议：wsl --shutdown 重启 WSL 后继续；恢复后下回合门禁自动续跑`,
				);
			}
			if (toolchainItems.length > 0) {
				parts.push(
					`⚠️ 门禁遭遇本机工具链环境问题（非代码问题，不计粘性）：\n\n${toolchainItems.map((e) => e.text).join("\n\n")}\n\n建议：检查 pi 启动环境 PATH（go/golangci-lint/pnpm 安装位置或启动方式），修复后重启会话恢复门禁覆盖`,
				);
			}
				pi.sendMessage(
				{
					customType: "quality-gate-env-failure",
					content: parts.join("\n\n"),
				},
				{ deliverAs: "steer", triggerTurn: true },
			);
		}
		// 3.65 锁释放（finally 语义）：无论命令正常结束、异常冒泡还是提前 return 后的
		// 唯一出口，门禁锁必释放；释放比对 sessionId，不误删他方锁（B1-6/B1-7）。
		} finally {
			releaseGateLock(repoRoot, lockSessionId);
		}
	});
}

/** 取字符串尾部 n 行，避免 payload 过大 */
function tail(s: string, n: number): string {
	const lines = s.split("\n");
	return lines.slice(Math.max(0, lines.length - n)).join("\n");
}
