/**
 * spec-gate.ts — pi extension：openspec archive 归档硬门禁
 *
 * 设计决策（见 docs/reference/开发执行规范.md §11 归档门禁、§4.1 门禁分层表）：
 * 1. 挂 tool_call，仅 bash 命令命中 `openspec archive` 时介入；其余工具调用零开销直接放行
 * 2. 八项 block 级检查（各自独立判定、不强制顺序，任一失败即 block）+ 检查⑤措辞（warn）
 *    + ⑥' UI 验收 + ⑦' 约束读取对账（④ 场景映射对账已退役，见第 6 条）。
 *    脚本路径一律经 lib/hook-scripts 解析（externalize-harness-hooks：`harness.scripts` 配置，缺省
 *    `<harness.scripts.root>` = scripts/harness，与外置前逐字节等价），执行显式传 cwd = 仓库根：
 *    ① `bash <harness.scripts.root>/doc-impact.sh verify openspec/changes/<name>` 退出码 0
 *    ② `bash <harness.scripts.root>/check-standards.sh --change <name>` 退出码 0（F 段只对账归档目标）
 *    ③ `bash <harness.scripts.root>/check-tasks-tail.sh <changeDir>` 退出码 0（tasks.md 尾三节
 *       「## N. 测试」「## N. 文档」「## N. 验证」各自独立命中一次 + `<!-- doc-impact:` 声明标记；
 *       判定已抽出为独立脚本，与 archive-readiness.sh 自查共用同一事实源，harden-archive-readiness）
 *    ⑤ `bash <harness.scripts.root>/review-trace.sh <changeDir>` 退出码 0（review 痕迹对账，
 *       add-review-trace-gate 引入：review.md 建账或 proposal 头部 <!-- review: waived -->
 *       显式豁免，两者皆无则 block；格式约定见 openspec/specs/review-trace-gate）
 *    ⑤' `bash <harness.scripts.root>/concurrency-status.sh --check <name>` 退出码 2 → warn 级提醒
 *       （coordinate-concurrent-changes：树上存在归属其他 active change 的未 commit 文件；
 *       exit 3 冷启动/库不可用零输出，绝不 block——归属是启发式，误 block 会卡死正常归档）
 *    ⑥' UI 验收证据检查（make-ui-design-first-class + add-ui-verification-trace-gate）：
 *       使用项目 UI 工作流 schema 的 change 归档时分两层——① 规划制品完整性（lib 快照检查：
 *       major approval=approved+原型存在 / none N/A 一致性）；② 验收实物对账 spawn
 *       `bash <harness.scripts.root>/ui-verification-trace.sh <changeDir>` 取退出码（判定单一事实源
 *       在脚本：major 建 report.md+截图实物 / minor 指名道姓映射 / none N/A 节 / 旧 schema
 *       fail-open），exit 1 记 policy=ui-design-gate block ui-verification-missing；
 *       spawn 失败沿既有 fail-open 语义 warn 不阻断；此前有未解除的 ui-verification-missing
 *       block 而本次证据齐备 → 放行时刻记 action=pass（ui-design-satisfied，
 *       add-change-lifecycle-retro design D2）
 *    ⑦' `bash <harness.scripts.root>/constraint-read-trace.sh <changeDir>` 退出码 0（约束文档读取
 *       对账，stage-driven-constraint-injection D6：change 声明的每个业务域，其 flow 文档
 *       MUST 在该 change 生命周期窗内被 read 过；未读 → block，reason 含未读域清单与取数
 *       指引 `bash <harness.scripts.root>/constraint-digest.sh --brief --domains <域>`；legacy change
 *       （无 stage.md）豁免；预检通过后 spawn 失败仍只 warn，脚本缺失则阻断）
 * 3. 失败 → { block: true, reason }：reason 中文，列失败项 + 每项尾部输出（tail 20 行；
 *    约束读取对账项用完整 stdout，保证未读域清单不被截断）+
 *    修复指引（含 doc-impact-excuse 豁免机制与 --force / SPEC_GATE_BYPASS=1 逃生口）
 * 4. 豁免：命令带 --force 或环境变量 SPEC_GATE_BYPASS=1 → 放行，但 custom_message 记
 *    warning 留痕（复用 quality-gate 的 sendMessage customType 模式，不静默）
 * 5. 扩展自身异常 fail-open（console.warn + warning 留痕），不把 agent 卡死在门禁上；
 *    提取不到合法 change 名（交互式归档等）同样 fail-open 留痕。
 *    **脚本解析失败例外 = fail-CLOSED**（externalize-harness-hooks design D3）：`harness.scripts`
 *    配错 / 脚本缺失时九项脚本检查各自判失败（reason 点名脚本与出错路径，指向 harness.scripts 配置），
 *    不以 exit 127 的模糊形态出现、也不因「提示已发」而静默放行；附加的 steer 提示会话内同指纹只发一次。
 * 6. 检查⑤为 warn 级措辞扫描（⑤b 纯函数×SQLite 分层错配）：命中仅走 spec-gate-warning
 *    留痕，绝不进 block 判定；自身异常同样 fail-open。复杂档白盒缺件提醒（⑤a）与
 *    Scenario→测试映射对账（④）已随 streamline-business-test-verification 退役：白盒探针
 *    用完即弃、归档不再逐 Scenario 对账（历史脚本 scenario-trace.sh 保留供历史检索）
 * 7. 检查⑤/⑤' 的 warn 投递为边沿触发（edge-trigger-archive-gate-warns）：per-sessionId
 *    指纹态（会话内存、LRU 有界、不跨会话不落盘）——同会话同指纹（warn 内容未变）静默零记账；
 *    首见/指纹变化/session_compact 后重发；上次 warn 过本次转绿发一行收尾并清条目。记账与
 *    展示同边沿；bypass / fail-open / 无名 fail-open 的 warning 不进指纹表（审计留痕）
 *
 * 配置：SPEC_GATE_ENABLE（默认开，"0"/"false"/"off" 关闭）、SPEC_GATE_BYPASS=1（豁免）、
 * SPEC_GATE_TIMEOUT_MS（默认 60000，①②两项脚本检查共用预算）。
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { IntentPhase, IntentReasonCode } from "./lib/intent";
import { logPolicyDecision, type PolicyDecisionInput } from "./lib/policy-decision";
import { getProjectProfile, PROJECT_PROFILE_DEFAULTS, resolveIntentGateDates, resolveRepoRoot, type ProjectProfile } from "./lib/project-profile";
import { describeHookScriptError, renderCommand, resolveHookScript, type HookScriptErr } from "./lib/hook-scripts";
import {
	missingArchiveUiEvidence,
	resolveWorkflowSchema,
} from "./lib/ui-design-gate";
import { queryByChange } from "./lib/harness-log";

// ---------- 配置常量（环境变量可覆盖） ----------

/** 归档门禁总开关，默认开 */
const ENABLED = !["0", "false", "off"].includes(
	(process.env.SPEC_GATE_ENABLE ?? "").toLowerCase(),
);
/** 两项脚本检查（doc-impact verify / check-standards --change）共用的超时预算（毫秒） */
const TIMEOUT_MS = envNum("SPEC_GATE_TIMEOUT_MS", 60_000);
const INTENT_SCRIPT = "intent-check.sh";
const INTENT_REASONS = new Set<string>([
	"intent-missing", "intent-marker-missing", "intent-quote-missing", "intent-goal-missing",
	"intent-goal-unanchored", "intent-verify-not-user-side", "intent-orphan-task", "intent-chain-unlinked",
	"intent-unmet", "intent-legacy",
] satisfies IntentReasonCode[]);

/** 本扩展只用到的 ExtensionContext 子集（结构兼容，便于独立类型检查，见 quota-gate GateCtx） */
type GateCtx = {
	cwd?: string;
	sessionManager?: { getSessionId?(): string | undefined } | undefined;
};

// ---------- warn 边沿触发状态模块（edge-trigger-archive-gate-warns D1：per-sessionId 二级 Map + LRU 有界 + 兜底槽） ----------

/** 无 sessionId（烟测 stub / 非真实会话语境）时的兜底槽键；行为与隔离前等价（进程内首个 warn 视为首见） */
const FALLBACK_SESSION_KEY = "__no-session__";
/** 会话条目上限（超限淘汰最久未写会话；对齐 constraint-injection sessionStateLimit 先例；触发频率低，不设环境变量） */
const WARN_STATE_LIMIT = 32;
/** 单会话 warn 指纹条目：cacheKey（`<change名>:<kind>`，kind ∈ "wording"|"concurrent"）→ 指纹 */
type WarnEntry = { at: number; items: Map<string, string>; hookIssues: Set<string>; intentIssues: Set<string> };
/** per-sessionId 指纹态（会话内存态：会话边界由键隔离、进程重启全清，不跨会话不落盘） */
const warnStates = new Map<string, WarnEntry>();

/** 会话键：无 sessionId 落兜底槽（同 constraint-injection sessionKey 先例） */
function warnSessionKey(ctx: GateCtx | undefined): string {
	return ctx?.sessionManager?.getSessionId?.() || FALLBACK_SESSION_KEY;
}

/** 会话状态唯一读写入口：缺失即建 + 刷新 LRU 时间戳；超上限淘汰最久未写会话（无额外副作用） */
function warnStateFor(sKey: string): WarnEntry {
	let entry = warnStates.get(sKey);
	if (!entry) {
		entry = { at: 0, items: new Map(), hookIssues: new Set(), intentIssues: new Set() };
		warnStates.set(sKey, entry);
		while (warnStates.size > WARN_STATE_LIMIT) {
			let oldestKey: string | null = null;
			let oldestAt = Number.POSITIVE_INFINITY;
			for (const [k, v] of warnStates) {
				if (v.at < oldestAt) {
					oldestAt = v.at;
					oldestKey = k;
				}
			}
			if (oldestKey === null) break;
			warnStates.delete(oldestKey);
		}
	}
	entry.at = Date.now();
	return entry;
}

// ---------- 指纹取值（D2：内容先规范化再 sha256，只存 16 字节 hex 前缀，不存原文） ----------

/** sha256 前 16 字节（32 hex 字符） */
function fingerprint(s: string): string {
	return createHash("sha256").update(s).digest("hex").slice(0, 32);
}

/** ⑤' 指纹：检查脚本 stdout 按行拆 → trim → 滤空行 → 排序去重 → join（消除输出顺序抖动的假 diff） */
export function concurrencyFingerprint(stdout: string): string {
	const lines = [...new Set(stdout.split("\n").map((l) => l.trim()).filter(Boolean))].sort();
	return fingerprint(lines.join("\n"));
}

/** ⑤ 指纹：违例文案列表 join（扫描顺序已由常量词表序决定，不排序——保留「新增关键词排前」语义差异进指纹） */
export function wordingFingerprint(warnings: string[]): string {
	return fingerprint(warnings.join("\n"));
}

// ---------- 投递边沿判定（D3：三态纯函数，与 quality-gate 失败指纹状态机家族对齐） ----------

export type WarnEdgeAction = "deliver" | "silent" | "close";

/** 边沿判定：输入上次指纹与本次指纹（null = 干净/零违例），输出动作。
 *  首见（无条目）→ deliver；同指纹 → silent；指纹变化 → deliver（视同首见）；
 *  上次有条目本次干净 → close（收尾）；无条目且干净 → silent（不冒空收尾）。
 *  「转净后再犯」自然覆盖：close 已删条目 → prev 回到 null → 首见。
 *  纯函数：不 I/O、不抛异常（供冒烟直测，⑤ 措辞红线：纯函数判定不涉 DB）。 */
export function decideWarnEdge(
	prevFp: string | null | undefined,
	currFp: string | null | undefined,
): WarnEdgeAction {
	if (!currFp) return prevFp ? "close" : "silent";
	return prevFp === currFp ? "silent" : "deliver";
}

// ---------- 主入口 ----------

export default function (pi: ExtensionAPI) {
	const pendingIntent = new Map<string, { change: string; phase: IntentPhase }>();
	pi.on("tool_call", async (event, ctx) => {
		if (!ENABLED || event.toolName !== "bash") return;
		const input = (event.input ?? {}) as Record<string, unknown>;
		const command = typeof input.command === "string" ? input.command : "";
		if (/openspec\s+archive/.test(command)) {
			try {
				return await gateArchive(pi, command, ctx);
			} catch (err) {
				console.warn(`[spec-gate] 未预期异常，放行：${String(err)}`);
				warn(pi, `⚠️ [spec-gate] 归档门禁内部异常，本次放行（fail-open）：${String(err)}`);
				return;
			}
		}

		const apply = /^\s*openspec[ \t]+instructions[ \t]+apply[ \t]+[^\n]*?--change[ \t]+(?:"([\w.-]+)"|'([\w.-]+)'|([\w.-]+))(?=[ \t;\n]|$)/.exec(command);
		const change = apply?.[1] ?? apply?.[2] ?? apply?.[3];
		if (change && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(change)) {
			const hook = getHookContext(ctx, change);
			if (!intentGateEnabled(hook)) return;
			const failures = await runIntentChecks(pi, ctx, hook, ["propose", "chain", "apply"]);
			if (failures.length) return { block: true, reason: failures.join("\n") };
			return;
		}

		// Skill 独立调用的 phase 走真实回执；--strict 与 archive-readiness 自查不入账。
		const receipt = formalIntentCall(command, ctx);
		if (!receipt) return;
		const { hook, phase } = receipt;
		if (phase === "chain") {
			const failures = await runIntentChecks(pi, ctx, hook, ["propose"]);
			if (failures.length) return { block: true, reason: failures.join("\n") };
		}
		pendingIntent.set(event.toolCallId, { change: hook.change, phase });
	});

	pi.on("tool_result", async (event, ctx) => {
		const pending = pendingIntent.get(event.toolCallId);
		if (!pending || event.toolName !== "bash") return;
		pendingIntent.delete(event.toolCallId);
		const receipt = event.structuredContent as { exit_code?: number; output?: string } | undefined;
		const output = receipt?.output ?? event.content.flatMap((part) => part.type === "text" ? [part.text] : []).join("\n");
		const footer = /\n?Command exited with code (\d+)\s*$/.exec(output);
		const code = receipt?.exit_code ?? (event.isError ? (footer ? Number(footer[1]) : -1) : 0);
		consumeIntentResult(pi, ctx, pending.change, pending.phase, code, output);
	});

	// session_compact（D4/D7）：清本会话指纹条目 → 下一次归档尝试 warn 重发一次（compact 会把
	// 早先 warning 摘要掉，重发是正确性要求；只清本会话，异常 fail-open 不阻断）
	pi.on("session_compact", async (_event, ctx) => {
		try {
			warnStates.get(warnSessionKey(ctx))?.items.clear();
		} catch (err) {
			console.warn(`[spec-gate] session_compact 清指纹条目异常（忽略）：${String(err)}`);
		}
	});
}

function getHookContext(ctx: GateCtx, change: string): HookContext {
	const repoRoot = resolveRepoRoot(ctx.cwd ?? process.cwd());
	return { repoRoot, profile: getProjectProfile(repoRoot), change };
}

function intentGateEnabled(hook: HookContext): boolean {
	const { cutoverDate, invalidIntentGate } = resolveIntentGateDates(join(hook.repoRoot, "openspec/changes", hook.change));
	return cutoverDate !== null || invalidIntentGate;
}

function formalIntentCall(command: string, ctx: GateCtx): { hook: HookContext; phase: IntentPhase } | null {
	const match = /^[ \t]*bash[ \t]+("[^"\r\n]+"|'[^'\r\n]+'|[\w./-]+)[ \t]+("[^"\r\n]+"|'[^'\r\n]+'|[\w./-]+)[ \t]+--phase[ \t]+(propose|chain|apply)[ \t]*$/.exec(command.trim());
	if (!match) return null;
	const cwd = ctx.cwd ?? process.cwd();
	const unquote = (token: string) => /^['"]/.test(token) ? token.slice(1, -1) : token;
	const changeDir = resolve(cwd, unquote(match[2]));
	const change = basename(changeDir);
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(change)) return null;
	const hook = getHookContext(ctx, change);
	if (dirname(changeDir) !== join(hook.repoRoot, "openspec/changes") || !intentGateEnabled(hook)) return null;
	const script = resolveHookScript(INTENT_SCRIPT, hook);
	if (resolve(cwd, unquote(match[1])) !== script.path) return null;
	return { hook, phase: match[3] as IntentPhase };
}

async function runIntentChecks(
	pi: ExtensionAPI, ctx: GateCtx, hook: HookContext, phases: readonly IntentPhase[],
): Promise<string[]> {
	const failures: string[] = [];
	for (const phase of phases) {
		const result = await runScript(pi, ctx, hook, INTENT_SCRIPT, [`openspec/changes/${hook.change}`, "--phase", phase]);
		const detail = consumeIntentResult(pi, ctx, hook.change, phase, result.code, result.output, result.detail);
		if (detail) failures.push(detail);
		if (intentUnavailable(result.code)) break;
	}
	return failures;
}

function intentUnavailable(code: number): boolean {
	return code === CODE_UNRESOLVED || code === -1 || code === 126 || code === 127;
}

function consumeIntentResult(
	pi: ExtensionAPI, ctx: GateCtx, change: string, phase: IntentPhase, code: number, output: string, detail?: string,
): string | null {
	const body = output.trim() || detail || `exit ${code}（无输出）`;
	const label = `[目标对账 ${phase}]`;
	const byCode = new Map<string, string>();
	for (const line of output.split("\n")) {
		const diag = /^\[(\w+)\] (intent-[a-z-]+)[:：]/.exec(line);
		if (diag?.[1] === phase && INTENT_REASONS.has(diag[2]) && !byCode.has(diag[2])) byCode.set(diag[2], line);
	}
	for (const reason of byCode.keys()) {
		if ((code === 0 && reason === "intent-legacy") || (code === 1 && reason !== "intent-legacy")) {
			const message = code === 0 ? body : byCode.get(reason);
			recordIntentDecision(pi, ctx, change, phase, code === 0 ? "warn" : "block", reason, `${label} ${message}`);
		}
	}
	if (code === 0) return null;
	if (code === 1 && [...byCode.keys()].some((reason) => reason !== "intent-legacy")) return `${label} ${body}`;

	const fault = intentUnavailable(code) ? "intent 脚本不可用" : `意图检查无法判定（exit ${code}）`;
	const message = `${label} ${fault}：${body}`;
	recordIntentDecision(pi, ctx, change, phase, "block", "check-error", message);
	return message;
}

function recordIntentDecision(
	pi: ExtensionAPI, ctx: GateCtx, change: string, phase: IntentPhase,
	action: "block" | "warn", reasonCode: string, message: string,
): void {
	const { intentIssues } = warnStateFor(warnSessionKey(ctx));
	const key = `${change}:${reasonCode}`;
	if (intentIssues.has(key)) return;
	intentIssues.add(key);
	auditPolicy(ctx, change, { policy: "intent-gate", action, reasonCode, target: phase });
	warn(pi, `⚠️ [intent-gate] ${change}：${message}`);
}

// ---------- 归档检查 ----------

/** 对一次 openspec archive 执行八项归档检查（block 级）+ 检查⑤措辞扫描（warn 级不 block）
 *  + 检查⑥' UI 验收、⑦' 约束读取对账（block 级）；失败返回 { block: true, reason }，
 *  通过/豁免返回 undefined */
async function gateArchive(
	pi: ExtensionAPI,
	command: string,
	ctx: GateCtx,
): Promise<{ block: true; reason: string } | undefined> {
	// 0. 豁免：--force / SPEC_GATE_BYPASS=1 → 放行 + warning 留痕（不静默）
	const hasForce = /(^|\s)--force(\s|$)/.test(command);
	const hasEnvBypass = process.env.SPEC_GATE_BYPASS === "1";
	if (hasForce || hasEnvBypass) {
		const why = hasForce ? "命令带 --force" : "环境变量 SPEC_GATE_BYPASS=1";
		console.warn(`[spec-gate] ${why}，豁免放行（归档检查与⑤措辞扫描均未执行）`);
		warn(
			pi,
			`⚠️ [spec-gate] ${why}，openspec archive 已豁免放行；归档检查（含 UI 验收对账、适用的目标对账）与检查⑤（措辞扫描）均未执行，留痕备查。`,
		);
		const name = extractChangeName(command);
		auditPolicy(ctx, name || undefined, { policy: "spec-gate", action: "bypass", reasonCode: "explicit-bypass" });
		if (name && intentGateEnabled(getHookContext(ctx, name))) {
			auditPolicy(ctx, name, { policy: "intent-gate", action: "bypass", reasonCode: "explicit-bypass", target: "archive" });
		}
		return;
	}

	// 1. 提取 change 名；提取不到（交互式归档/异常写法）→ fail-open 留痕
	const name = extractChangeName(command);
	if (!name) {
		console.warn(`[spec-gate] 无法从命令提取 change 名，放行：${command}`);
		warn(
			pi,
			`⚠️ [spec-gate] 无法从命令提取 change 名，归档检查无法执行，本次放行：\n${command}`,
		);
		return;
	}
	const changeDir = `openspec/changes/${name}`;

	// 钩子脚本解析上下文（externalize-harness-hooks D2）：仓库根 = 执行 cwd（显式传，不依赖 process cwd）；
	// profile 提供 harness.scripts / harness.commands。不带 sessionId：归档门禁只取配置值，配置提示由常驻消费者
	// （before_agent_start 的 constraint-injection / turn_end 的 quality-gate）在会话内落账一次，归档路径不重复落账
	const hook = getHookContext(ctx, name);
	const { repoRoot } = hook;

	// 2. 归档检查（各自独立，不强制顺序）；failedChecks 只收检查名（短摘要入 policy.decision.target，不携输出正文）
	const failures: string[] = [];
	const failedChecks: string[] = [];

	const verify = await runScript(pi, ctx, hook, "doc-impact.sh", ["verify", changeDir]);
	if (!verify.ok) {
		failures.push(`[doc-impact verify ${changeDir}] ${verify.detail}`);
		failedChecks.push("doc-impact");
	}

	const standards = await runScript(pi, ctx, hook, "check-standards.sh", ["--change", name]);
	if (!standards.ok) {
		failures.push(`[check-standards] ${standards.detail}`);
		failedChecks.push("standards");
	}

	const workflowSchema = resolveWorkflowSchema(repoRoot, ctx.sessionManager?.getSessionId?.());
	// 未配置工作流时显式传空值；脚本直调不带 --schema 时才自行读取配置。
	const schemaArgs = [changeDir, "--schema", workflowSchema ?? ""];
	const tasks = await runScript(pi, ctx, hook, "check-tasks-tail.sh", schemaArgs);
	if (!tasks.ok) {
		failures.push(`[tasks.md 尾三节] ${tasks.detail}`);
		failedChecks.push("tasks");
	}

	// 检查⑤：review 痕迹对账（add-review-trace-gate）——review.md 建账或 proposal 头部
	// <!-- review: waived --> 显式豁免；两者皆无/空壳 → block（存量 in-flight change 不豁免：
	// 归档前补一行业无发现声明即可）
	const reviewTrace = await runScript(pi, ctx, hook, "review-trace.sh", [changeDir]);
	if (!reviewTrace.ok) {
		failures.push(`[review-trace] ${reviewTrace.detail}`);
		failedChecks.push("review");
	}

	// 2.5 检查⑥'：UI 验收（规划制品 lib 检查 + 验收实物脚本对账，单一事实源；缺项记 ui-design-gate block 事件）
	const uiEvidence = await checkUiEvidence(pi, ctx, hook, changeDir, workflowSchema, schemaArgs);
	if (uiEvidence.missing.length > 0 || uiEvidence.unresolved !== null) {
		const details = uiEvidence.unresolved === null ? uiEvidence.missing : [...uiEvidence.missing, uiEvidence.unresolved];
		failures.push(`[UI 验收证据] ${details.join("；")}`);
		failedChecks.push("ui-evidence");
	}
	if (uiEvidence.missing.length > 0) {
		auditPolicy(ctx, name, {
			policy: "ui-design-gate",
			action: "block",
			reasonCode: "ui-verification-missing",
			target: "archive",
		});
	}

	// 2.7 检查⑦'：约束文档读取对账（stage-driven-constraint-injection D6）——声明域的 flow
	//     文档是否在该 change 生命周期窗内被 read 过；未读 → block，reason 含未读域清单与
	//     取数指引。脚本解析失败 / 缺失 = fail-CLOSED（externalize-harness-hooks D3，runScript 内处置）；
	//     预检通过后 bash 仍以 -1/126/127 退出（超时 / 不可执行）沿既有 fail-open 语义：console.warn 留痕、不阻断
	let unreadDomains: string[] = [];
	const constraintRead = await runScript(pi, ctx, hook, "constraint-read-trace.sh", [changeDir]);
	if (constraintRead.code === -1 || constraintRead.code === 126 || constraintRead.code === 127) {
		console.warn(
			`[spec-gate] 检查⑦' 约束读取对账脚本执行失败（exit ${constraintRead.code}），fail-open 放行该项（不阻断）：${constraintRead.detail}`,
		);
	} else if (!constraintRead.ok) {
		// 缺省仍透传完整 stdout；自定义命令时只透传诊断，取数指引按未读域重新渲染。
		let body = constraintRead.stdout.trim() || constraintRead.detail;
		const vars = { domain: "<域>" };
		if (renderCommand(hook.profile, "constraint-digest", vars) !== renderCommand(PROJECT_PROFILE_DEFAULTS, "constraint-digest", vars)) {
			const list = /^[ \t]*未读域清单：(.+)$/m.exec(body)?.[1] ?? "";
			unreadDomains = [...new Set(list.split(",").map((d) => d.trim()).filter((d) => /^[A-Za-z0-9._-]+$/.test(d) && !d.includes("..")))];
			if (unreadDomains.length > 0) {
				body = body.split("\n").filter((line) => !line.trimStart().startsWith("取数指引：")).join("\n");
			}
		}
		failures.push(`[constraint-read-trace] ${body}`);
		failedChecks.push("constraint-read");
	}

	// 2.8 检查⑧：diagrams marker 与图/理由一致性（change-diagram-convention）——二值
	//     marker 存在 + none 档理由非空 + full 档 design-diagram.md 含 mermaid 块。
	//     只查形式，不查图类型/语法/理由成立性；无 .openspec.yaml 或已归档补档走 legacy
	//     豁免（脚本内部判定，直接 exit 0）。脚本解析失败 fail-CLOSED；spawn 失败沿既有 fail-open 语义。
	const diagramsCheck = await runScript(pi, ctx, hook, "diagrams-trace.sh", [changeDir]);
	if (
		diagramsCheck.code === -1 ||
		diagramsCheck.code === 126 ||
		diagramsCheck.code === 127
	) {
		console.warn(
			`[spec-gate] 检查⑧ diagrams 对账脚本执行失败（exit ${diagramsCheck.code}），fail-open 放行该项（不阻断）：${diagramsCheck.detail}`,
		);
	} else if (!diagramsCheck.ok) {
		const body = diagramsCheck.stdout.trim() || diagramsCheck.detail;
		failures.push(`[diagrams-trace] ${body}`);
		failedChecks.push("diagrams");
	}

	// 2.9 检查⑨：原型可操作性下限（ui-prototype-mechanics）——四项机械检查
	//     EC-1 热区声明 ≥24px / EC-2 :focus / EC-3 :hover / EC-4 危险操作确认。
	//     判定逻辑单一事实源在 <harness.scripts.root>/ui-prototype-check.sh（含 legacy 豁免、
	//     ui-impact 档位、data-ui-mechanics-skip 显式豁免）；扩展内不二次实现。
	//     只查 major + 有原型目录的 change，其余脚本内 exit 0；spawn 失败沿 fail-open。
	const mechanicsCheck = await runScript(pi, ctx, hook, "ui-prototype-check.sh", schemaArgs);
	if (
		mechanicsCheck.code === -1 ||
		mechanicsCheck.code === 126 ||
		mechanicsCheck.code === 127
	) {
		console.warn(
			`[spec-gate] 检查⑨ 原型机械项脚本执行失败（exit ${mechanicsCheck.code}），fail-open 放行该项（不阻断）：${mechanicsCheck.detail}`,
		);
	} else if (!mechanicsCheck.ok) {
		const body = mechanicsCheck.stdout.trim() || mechanicsCheck.detail;
		failures.push(`[ui-prototype-mechanics] ${body}`);
		failedChecks.push("ui-prototype-mechanics");
	}

	const checkIntent = intentGateEnabled(hook);
	if (checkIntent) {
		failures.push(...await runIntentChecks(pi, ctx, hook, ["propose", "archive"]));
	}

	// 3. 检查⑤：验收措辞扫描（warn 级——仅留痕，不进 failures、不改下方裁决；
	//    豁免/无名 fail-open 已在上文 return 短路，天然不跑）
	await warnAcceptanceWording(pi, ctx, changeDir, repoRoot);

	// 3.5 检查⑤'：归档并发（coordinate-concurrent-changes，warn 级绝不 block）——树上
	//     存在归属其他 active change 的未 commit 文件时 steer 提醒（先拆 commit 或与对方
	//     协调收口）；exit 0 干净 / 3 冷启动跳过零输出；脚本异常 fail-open 零干预。
	//     投递为边沿触发（edge-trigger-archive-gate-warns）：首见/清单变化全量投递 + 记账，
	//     同清单（指纹同）静默零记账；上次 warn 过本次 exit 0 发一行「已转净」收尾并清条目；
	//     exit 3 冷启动不产生 warn 也不产生收尾（不触碰指纹态，维持零输出）；指纹态异常
	//     fail-open 全量投递（D7，绝不阻断归档）。脚本解析失败 / 缺失例外 = fail-CLOSED（externalize-harness-hooks D3）。
	const conc = await runScript(pi, ctx, hook, "concurrency-status.sh", ["--check", name]);
	const concKey = `${name}:concurrent`;
	if (conc.unresolved) {
		failures.push(`[concurrency-status] ${conc.detail}`);
		failedChecks.push("concurrency-status");
	} else if (conc.code === 2) {
		let deliver = true;
		try {
			const fp = concurrencyFingerprint(conc.stdout);
			const st = warnStateFor(warnSessionKey(ctx));
			if (decideWarnEdge(st.items.get(concKey) ?? null, fp) === "silent") {
				deliver = false;
				console.log(`[spec-gate] ${name} 检查⑤' 同指纹静默（上次 warn 未变，会话内不重发）`);
			} else {
				st.items.set(concKey, fp);
			}
		} catch (err) {
			console.warn(`[spec-gate] 检查⑤' 指纹态异常，按无状态全量投递（fail-open）：${String(err)}`);
		}
		if (deliver) {
			console.warn(`[spec-gate] ${name} 归档时树上存在归属其他 active change 的未 commit 文件（warn 不 block）`);
			warn(
				pi,
				`⚠️ [spec-gate] 检查⑤'（warn 级，不影响归档裁决）：树上存在归属其他 active change 的未 commit 文件：\n${conc.detail}\n建议：按归属地图先拆主体 commit（${renderCommand(hook.profile, "concurrency-status", { change: "<change>" })} 看人读态势），或与对方 change 协调收口时序`,
			);
			auditPolicy(ctx, name, {
				policy: "spec-gate",
				action: "warn",
				reasonCode: "concurrent-dirty-tree",
				target: "archive",
			});
		}
	} else if (conc.code === 0) {
		// 转净收尾：仅当该 change 有 warn 指纹条目才发一行 ✓ 并删条目（无条目零输出，不冒空收尾）
		try {
			if (warnStates.get(warnSessionKey(ctx))?.items.delete(concKey)) {
				warn(pi, `✓ [spec-gate] 检查⑤' 已转净（${name}：树上归属他 change 的未 commit 文件已清，本次起恢复首见提醒语义）`);
			}
		} catch (err) {
			console.warn(`[spec-gate] 检查⑤' 转净收尾异常（忽略，不影响裁决）：${String(err)}`);
		}
	}
	// exit 3（冷启动）与其他退出码：零输出零收尾，不触碰指纹态

	if (failures.length === 0) {
		console.log(`[spec-gate] ${name} 归档检查通过，放行`);
		// 放行侧锚点（add-change-lifecycle-retro D2）：检查⑥'曾以 ui-verification-missing
		// block 过本 change（账本上未解除）而本次证据齐备 → 放行时刻记 action=pass；
		// 首次归档（无 block 在案）零记录。旁路化：异常不影响放行。
		recordUiEvidenceRelease(ctx, name);
		return; // 正常放行：其余零 policy.decision（低噪声约束）
	}
	console.warn(`[spec-gate] ${name} 归档检查未通过（${failures.length} 项失败），已阻断`);
	if (failedChecks.length) {
		auditPolicy(ctx, name, {
			policy: "spec-gate",
			action: "block",
			reasonCode: "archive-check-failed",
			target: failedChecks.join(","),
		});
	}
	return { block: true, reason: buildBlockReason(hook, failures, unreadDomains, checkIntent) };
}

/** 从命令行提取 change 名：`openspec archive [-flag...] <name>`（同一行内首个非 flag 词）；非法字符集（防路径逃逸）返回空串 */
function extractChangeName(command: string): string {
	const m = command.match(/openspec\s+archive\s+([^\n]+)/);
	if (!m) return "";
	const name = m[1].trim().split(/\s+/).find((tok) => !tok.startsWith("-")) ?? "";
	return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) ? name : "";
}

/**
 * 归档侧 UI 证据解除记账（add-change-lifecycle-retro design D2）：查账本中该 change
 * 名下 policy=ui-design-gate 的 block/pass 序列，最近一条未解除的 block 是
 * ui-verification-missing（本检查⑥'曾拦下）→ 记 action=pass（ui-design-satisfied）。
 * 工具侧四码的解除由 ui-design-gate 扩展的 tool_call 路径记（职责分列不双写）；
 * 无 block 在案 / 已解除 / 非本检查码 → 零记录。纯旁路：异常仅告警不影响放行。
 */
function recordUiEvidenceRelease(ctx: GateCtx, name: string): void {
	try {
		const sessionId = ctx.sessionManager?.getSessionId?.();
		if (!ctx.cwd || !sessionId) return;
		const rows = queryByChange(resolveRepoRoot(ctx.cwd), name, ["policy.decision"]);
		let lastBlockReason: string | null = null;
		let released = false;
		for (const r of rows) {
			let p: { policy?: unknown; action?: unknown; reasonCode?: unknown };
			try {
				p = JSON.parse(r.payload) as typeof p;
			} catch {
				continue;
			}
			if (p.policy !== "ui-design-gate") continue;
			if (p.action === "block") {
				lastBlockReason =
					typeof p.reasonCode === "string" ? p.reasonCode : null;
				released = false;
			} else if (p.action === "pass") {
				released = true;
			}
		}
		if (lastBlockReason !== "ui-verification-missing" || released) return;
		auditPolicy(ctx, name, {
			policy: "ui-design-gate",
			action: "pass",
			reasonCode: "ui-design-satisfied",
			target: "archive",
		});
	} catch (err) {
		console.warn(`[spec-gate] UI 证据解除记账异常（旁路忽略）：${String(err)}`);
	}
}

/** 钩子脚本解析上下文（externalize-harness-hooks D2）：仓库根 = 执行 cwd；profile = harness.scripts / harness.commands 来源；change 供告警记账归因 */
interface HookContext {
	repoRoot: string;
	profile: ProjectProfile;
	change: string;
}

/** runScript 返回形态。`unresolved` = 脚本解析 / 预检失败（未启动进程，code 恒为 CODE_UNRESOLVED） */
interface ScriptResult {
	ok: boolean;
	code: number;
	stdout: string;
	output: string;
	/** exit 码 + 输出尾部 20 行，或解析失败的修复指引 */
	detail: string;
	unresolved: boolean;
}

/** 解析失败的 code 哨兵：与真实退出码（-1 执行异常 / 126 / 127）区分，让 ⑦'⑧⑨ 的 fail-open 分支不会吞掉它 */
const CODE_UNRESOLVED = -2;

/**
 * 跑一个门禁脚本（externalize-harness-hooks D2 / D3）：
 *   - 路径经 lib/hook-scripts 解析（`harness.scripts` 配置 → 绝对路径）并预检存在；执行显式传 cwd = 仓库根，不依赖 process cwd
 *   - 解析 / 预检失败 → **fail-CLOSED**：返回 unresolved（ok=false），该项检查判失败；detail 点名脚本与出错路径并指向
 *     `harness.scripts` 配置，不以 exit 127 的模糊形态出现；附加 steer 提示会话内同指纹只发一次（noticeHookUnresolved）
 *   - 正常执行：code 为真实退出码（异常 -1）；ok = code===0；detail 含退出码 + 输出尾部 20 行；
 *     检查⑤'复用 code 字段区分 exit 2（warn）/ 3（冷启动跳过）
 *   - 不继承外层 tool_call 的 AbortSignal：pi-web 父子会话嵌套执行时父信号可能已失效，
 *     会把只读检查误杀成 exit 143；归档完整性由各检查退出码与 TIMEOUT_MS 兜底。
 */
async function runScript(
	pi: ExtensionAPI,
	ctx: GateCtx,
	hook: HookContext,
	name: string,
	args: string[],
): Promise<ScriptResult> {
	const resolved = resolveHookScript(name, { repoRoot: hook.repoRoot, profile: hook.profile });
	if (!resolved.ok) {
		if (name !== INTENT_SCRIPT) noticeHookUnresolved(pi, ctx, hook.change, name, resolved);
		return {
			ok: false,
			code: CODE_UNRESOLVED,
			stdout: "",
			output: "",
			unresolved: true,
			detail: `脚本解析失败：${describeHookScriptError(resolved)}——检查 .pi/project.json 的 harness.scripts 配置，或脚本是否缺失`,
		};
	}
	try {
		const r = await pi.exec("bash", [resolved.path, ...args], { timeout: TIMEOUT_MS, cwd: resolved.cwd });
		const out = [r.stdout, r.stderr].filter(Boolean).join("\n");
		return {
			ok: r.code === 0,
			code: r.code,
			stdout: typeof r.stdout === "string" ? r.stdout : "",
			output: out,
			unresolved: false,
			detail: `exit ${r.code}${out.trim() ? `\n${tail(out, 20)}` : "（无输出）"}`,
		};
	} catch (err) {
		// 超时/无法启动等异常按该项检查失败处理（扩展自身 bug 才走上层 fail-open）；
		// 检查⑤'消费方凭 code=-1 fail-open 零干预
		return { ok: false, code: -1, stdout: "", output: "", unresolved: false, detail: `执行异常（超时或无法启动）：${String(err)}` };
	}
}

/**
 * 脚本解析失败的 fail-CLOSED 附加提示（design D3）：该项检查已判失败（每次归档都在 block reason 里点名），
 * 这里只负责一条可读 steer：同一会话同脚本同错误（指纹 = code + 路径）只发一次，错误变了重发；
 * 旁路记一条 spec-gate/hook-script-unresolved；compact 不会清掉本类提示的去重记录。
 */
function noticeHookUnresolved(
	pi: ExtensionAPI,
	ctx: GateCtx,
	change: string,
	name: string,
	err: HookScriptErr,
): void {
	try {
		const fp = fingerprint(`${name}:${err.code}:${err.path ?? err.script}`);
		const { hookIssues } = warnStateFor(warnSessionKey(ctx));
		if (hookIssues.has(fp)) return;
		hookIssues.add(fp);
		console.warn(`[spec-gate] ${name} 解析失败（${err.code}），该项检查判失败：${err.path ?? err.script}`);
		warn(
			pi,
			`⚠️ [spec-gate] 归档门禁脚本解析失败：${name}（${describeHookScriptError(err)}）——检查 \`.pi/project.json\` 的 \`harness.scripts\` 配置，或脚本是否缺失（\`${err.path ?? err.script}\`）。该项检查已判失败（fail-closed，归档被拦），修复后重试归档。`,
		);
		auditPolicy(ctx, change, { policy: "spec-gate", action: "warn", reasonCode: "hook-script-unresolved", target: name });
	} catch (e) {
		console.warn(`[spec-gate] 脚本解析失败提示异常（不影响 fail-closed 判定）：${String(e)}`);
	}
}

// ---------- 检查⑥'：UI 验收（规划制品快照检查 + 验收实物脚本对账，add-ui-verification-trace-gate） ----------

/** ⑥' UI 验收检查：① 规划制品完整性（lib/ui-design-gate 纯函数：major approval+原型 / none N/A
 *  一致性，make-ui-design-first-class 保留项，快照读取异常 fail-open）+ ② 验收实物对账——
 *  spawn `bash <harness.scripts.root>/ui-verification-trace.sh <changeDir>` 取退出码（判定单一事实源
 *  在脚本：major report.md 建账+截图实物 / minor 指名道姓 / none N/A 节 / 旧 schema fail-open）。
 *  脚本 exit 1 → 返回失败文案（上层 block，reasonCode 沿用 ui-verification-missing）；
 *  spawn 失败（code -1）沿既有 fail-open 语义：console.warn 不阻断（沙箱不可用不误伤）；
 *  脚本解析 / 预检失败 = fail-CLOSED（runScript 内处置，externalize-harness-hooks D3）。
 *  规划快照和脚本共用从 openspec/config.yaml 推导的 schema；推导源缺失时均不判 UI。 */
async function checkUiEvidence(
	pi: ExtensionAPI,
	ctx: GateCtx,
	hook: HookContext,
	changeDir: string,
	workflowSchema: string | null,
	schemaArgs: string[],
): Promise<{ missing: string[]; unresolved: string | null }> {
	const missing: string[] = [];
	try {
		const absDir = join(hook.repoRoot, changeDir);
		missing.push(
			...missingArchiveUiEvidence({
				schema: readSchemaLine(safeRead(join(absDir, ".openspec.yaml"))),
				workflowSchema,
				proposalText: safeRead(join(absDir, "proposal.md")),
				uiDesignText: safeRead(join(absDir, "ui-design.md")),
				changeDirFiles: listRegularFiles(absDir),
			}),
		);
	} catch {
		// 快照读取异常：规划制品检查 fail-open（脚本对账照跑）
	}
	const trace = await runScript(pi, ctx, hook, "ui-verification-trace.sh", schemaArgs);
	if (trace.unresolved) return { missing, unresolved: trace.detail };
	if (trace.code === -1) {
		console.warn(`[spec-gate] 检查⑥' UI 验收对账脚本执行失败，fail-open 放行该项（不阻断）：${trace.detail}`);
	} else if (!trace.ok) {
		missing.push(`验收实物对账脚本未通过（ui-verification-trace.sh）：${trace.detail}`);
	}
	return { missing, unresolved: null };
}

/** 从 .openspec.yaml 文本提取 `schema:` 行；提取不到 → null（legacy 兼容） */
function readSchemaLine(text: string | null): string | null {
	if (text === null) return null;
	const m = /^schema:\s*(\S+)\s*$/m.exec(text);
	return m ? m[1] : null;
}

/** 读文本；读不到 → null */
function safeRead(path: string): string | null {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return null;
	}
}

/** change 目录递归普通文件清单（相对 change 根，正斜杠；symlink/目录不入列） */
function listRegularFiles(changeDir: string): string[] {
	const out: string[] = [];
	const walk = (dir: string, prefix: string): void => {
		let entries;
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			const rel = prefix ? `${prefix}/${e.name}` : e.name;
			if (e.isDirectory()) walk(join(dir, e.name), rel);
			else if (e.isFile()) out.push(rel);
		}
	};
	walk(changeDir, "");
	return out;
}

// ---------- 检查⑤：验收措辞扫描（warn 级，绝不 block） ----------

/** 检查⑤：读 tasks.md，违例逐条走 spec-gate-warning 留痕（display: true）；
 *  自身异常 fail-open（console.warn + 留痕），绝不影响其它归档检查的 block 裁决。
 *  与 runScript 同口径：只读检查不继承外层 tool_call signal，避免嵌套执行被误杀。
 *  投递为边沿触发（edge-trigger-archive-gate-warns）：同违例集合（指纹同）会话内至多一轮——
 *  首见/违例集合变化全量投递 + 记账；同指纹重试静默（console 一行留痕）；上次 warn 过本次
 *  零违例发一行「已清零」收尾并清条目。指纹态异常 fail-open 全量投递（D7）。 */
async function warnAcceptanceWording(
	pi: ExtensionAPI,
	ctx: GateCtx,
	changeDir: string,
	repoRoot: string,
): Promise<void> {
	const changeName = changeDir.split("/").pop() ?? null;
	const wordingKey = `${changeName ?? ""}:wording`;
	try {
		const r = await pi.exec("cat", [`${changeDir}/tasks.md`], {
			timeout: 5_000,
			cwd: repoRoot,
		});
		if (r.code !== 0) return; // tasks.md 读不到：检查③已按缺文件阻断并给出指引，⑤静默跳过
		const warnings = scanAcceptanceWording(r.stdout);
		let deliver = warnings.length > 0;
		if (warnings.length > 0) {
			try {
				const fp = wordingFingerprint(warnings);
				const st = warnStateFor(warnSessionKey(ctx));
				if (decideWarnEdge(st.items.get(wordingKey) ?? null, fp) === "silent") {
					deliver = false;
					console.log(`[spec-gate] ${changeName ?? changeDir} 检查⑤ 同指纹静默（上次违例集合未变，会话内不重发）`);
				} else {
					st.items.set(wordingKey, fp);
				}
			} catch (err) {
				console.warn(`[spec-gate] 检查⑤ 指纹态异常，按无状态全量投递（fail-open）：${String(err)}`);
			}
			if (deliver) {
				for (const w of warnings) {
					warn(pi, `⚠️ [spec-gate] 检查⑤（warn 级，不影响归档裁决）：${w}`);
					auditPolicy(ctx, changeName, {
						policy: "spec-gate",
						action: "warn",
						reasonCode: "acceptance-wording",
					});
				}
			}
		} else {
			// 违例清零收尾：仅当该 change 有 warn 指纹条目才发一行 ✓ 并删条目（无条目零输出）
			try {
				if (warnStates.get(warnSessionKey(ctx))?.items.delete(wordingKey)) {
					warn(pi, `✓ [spec-gate] 检查⑤ 已清零（${changeName ?? changeDir}：验收措辞违例已清，本次起恢复首见提醒语义）`);
				}
			} catch (err) {
				console.warn(`[spec-gate] 检查⑤ 清零收尾异常（忽略，不影响裁决）：${String(err)}`);
			}
		}
	} catch (err) {
		console.warn(`[spec-gate] 检查⑤（措辞扫描）异常，跳过：${String(err)}`);
		warn(
			pi,
			`⚠️ [spec-gate] 检查⑤（措辞扫描）执行异常，已跳过（fail-open，不影响归档裁决）：${String(err)}`,
		);
	}
}

/**
 * 检查⑤纯函数：扫描 tasks.md 任务行（`- [ ]`/`- [x]` 起到行尾）的验收措辞违例，
 * 返回警告文案数组（空数组=无违例）。
 * ⑤b：同一任务行含「纯函数」且含「SQLite」→ 每行一条（分层错配软提示）。
 * ⑤a（复杂档白盒缺件提醒）已随 streamline-business-test-verification 退役——归档不再
 *     因复杂度或任务关键词催补白盒文档；白盒探针按 test-design.md 用完即弃。
 * 纯函数：不 import fs、不触网、不抛异常（空串/超长行/畸形输入返回合理结果）。
 */
export function scanAcceptanceWording(tasksMd: string): string[] {
	const warnings: string[] = [];
	if (typeof tasksMd !== "string" || tasksMd.length === 0) return warnings;
	for (const raw of tasksMd.split("\n")) {
		// 任务行锚定：行首（允许缩进的子任务）`- [ ]` / `- [x]` 起，取到行尾
		if (!/^\s*-\s\[[ x]\]/.test(raw)) continue;
		const text = raw.replace(/^\s*-\s\[[ x]\]\s*/, "");
		if (text.includes("纯函数") && text.includes("SQLite")) {
			warnings.push(
				`⑤b 分层错配（任务行「${clip(text)}」）：纯函数用例按 testing.md 分层应落 *_unit_test.go 无 DB；若任务确需 DB 请修正任务描述`,
			);
		}
	}
	return warnings;
}

/** 截断过长任务行文本，避免 warning 文案膨胀 */
function clip(s: string, n = 60): string {
	return s.length <= n ? s : `${s.slice(0, n)}…`;
}

// ---------- 阻断 reason（中文，风格对齐 quota-gate buildBlockReason） ----------

function buildBlockReason(hook: HookContext, failures: string[], unreadDomains: string[], checkIntent: boolean): string {
	const { change: name, profile, repoRoot } = hook;
	let readiness = renderCommand(profile, "archive-readiness", { change: "<name>" });
	if (checkIntent) {
		const intent = resolveHookScript(INTENT_SCRIPT, { repoRoot, profile });
		if (intent.ok) readiness += ` --script ${INTENT_SCRIPT} '${intent.path.replace(/'/g, "'\\''")}'`;
	}
	const domains = unreadDomains.length > 0 ? unreadDomains : ["<域>"];
	const digestCommands = domains.map((domain) => `\`${renderCommand(profile, "constraint-digest", { domain })}\``).join("、");
	return [
		`openspec archive 归档门禁未通过（change: ${name}），本次命令已阻断。`,
		"失败项（各自独立判定）：",
		...failures.map((f, i) => `${i + 1}. ${f}`),
		"",
		"修复指引：",
		`- 先跑 \`${readiness}\` 自查全绿再重试归档（一次看清全部缺口，勿补一项就试一次归档）`,
		"- doc-impact verify：按输出在 tasks.md 补 <!-- doc-impact: domain=理由; ... --> 声明；确属误报的域可加 <!-- doc-impact-excuse: domain=理由 --> 豁免",
		"- check-standards：按输出逐项修复项目规范文档结构约束",
		"- tasks.md 尾三节：补齐「## N. 测试」「## N. 文档」「## N. 验证」三节 + doc-impact 声明标记后重试",
		"- review-trace：review 做了留痕——change 目录建 review.md（### R-1 <日期>【High|Medium|Low】<标题> + 状态行；零发现写「- 审毕无发现（审查范围：…）」）；不做显式豁免——proposal.md 头部声明 <!-- review: waived -->（add-review-trace-gate）",
		`- 归档撞见非本 change 的红测试：用 \`${renderCommand(profile, "test-patrol-register", { test_id: "<test_id>", change: "<本change名>" })}\` 登记台账（或用 --report 确认已在账），在验证节记一句「已记账」后可继续——本 change 影响包内的红不适用该通道，必须修复（test-debt-patrol）`,
		"- UI 验收：按 ui-verification-trace.sh 对账结论补实物——major 需 ui-verification/report.md 建账（### A-N <场景>【pass|fail|未覆盖】+依据行，未覆盖写原因）且点名截图在盘；minor 验收映射须指名道姓（真实测试文件路径或 report.md 建账）；none 需 N/A 一致；规划制品（major approved+原型在）仍由门禁校验（add-ui-verification-trace-gate）",
		`- 约束文档读取对账：按输出逐域 read 对应域文档（整文档读即算读），或先取红线 ${digestCommands}；读过后重试归档（legacy change 无 stage.md 自动豁免）`,
		"- 确认要跳过检查：命令加 --force 或设 SPEC_GATE_BYPASS=1（豁免会记 warning 留痕）",
	].join("\n");
}

// ---------- 小工具 ----------

/** policy.decision 旁路记账（change: harden-harness-policy-and-spill D2/D3）：
 *  无 cwd/sessionId 上下文（独立运行/桩缺省）不记；记账异常忽略，绝不影响裁决 */
function auditPolicy(
	ctx: GateCtx,
	change: string | null | undefined,
	decision: PolicyDecisionInput,
): void {
	try {
		const sessionId = ctx.sessionManager?.getSessionId?.();
		if (!ctx.cwd || !sessionId) return;
		logPolicyDecision(resolveRepoRoot(ctx.cwd), { sessionId, change, ...decision });
	} catch (err) {
		console.warn(`[spec-gate] policy.decision 记账异常（旁路忽略）：${String(err)}`);
	}
}

/** 落 custom_message 留痕（steer：不打断当前回合，下次 LLM 调用前送达；复用 quality-gate 的 customType 模式） */
function warn(pi: ExtensionAPI, content: string): void {
	try {
		pi.sendMessage(
			{ customType: "spec-gate-warning", content, display: true },
			{ deliverAs: "steer" },
		);
	} catch (err) {
		console.warn(`[spec-gate] custom_message 落盘失败：${String(err)}`);
	}
}

/** 取字符串尾部 n 行，避免 payload 过大（同 quality-gate） */
function tail(s: string, n: number): string {
	const lines = s.split("\n");
	return lines.slice(Math.max(0, lines.length - n)).join("\n");
}

/** 环境变量数值解析：非法值回退默认（同 quota-gate） */
function envNum(name: string, def: number): number {
	const v = Number(process.env[name]);
	return Number.isFinite(v) && v > 0 ? v : def;
}
