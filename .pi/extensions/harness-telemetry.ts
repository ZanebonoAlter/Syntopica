/**
 * harness-telemetry — harness 事实库采集扩展 @harness
 *
 * 迁移自源项目（快照 docs/research/harness-telemetry.ts），change: harness-facts-tier-a。
 * 设计文档：openspec/changes/harness-facts-tier-a/design.md（D1/D4）。
 *
 * 职责：挂 pi 事件钩子，把 harness 层事实写入事实库（模型零参与）：
 *   session_start              → session.start（会话锚点：reason/cwd）+ prev 回填
 *                               session.rollup 终值（task-cost-metrics D3：自扫 sessions 目录定位
 *                               prev——mtime 最新且非本会话的 jsonl；pi 事件从不携带
 *                               previousSessionFile，旧依赖机制事实死亡）
 *   turn_end                    → session.rollup 节流快照（每 20 turn 或 token 增量>50%；
 *                               轮次/步数/工具调用/token 五值/成本/时长/模型/逐模型 models
 *                               map/子会话 parentSessionId，final=false，
 *                               同 session 取最新一条即终值——查询语义对齐 edit.map）
 *   tool_call(Agent) 暂存起点
 *   tool_call(bash) 暂存 openspec archive 命令（task-cost-metrics D4，配对 tool_result 记 change.archive）
 *                            与 openspec new change 命令（add-intent-pin-checkpoints 1.2，配对 tool_result 写 intent.md 模板）
 *   tool_result(bash)         → change.archive（归档成功锚点：命令命中且非错误 → 记
 *                               change 名（正则语义同 spec-gate）；失败/提取不到零记录 fail-open）
 *                            → intent.md 模板（建档成功且目录已建成且文件不存在 → 独占创建；
 *                               读当前会话 jsonl，会话头带父会话时改读同目录定位到的父会话；
 *                               只摘最后一次成功归档之后最近 20 条用户文本，每条截前 300 字带时间）
 *   tool_result(Agent)         → subagent.dispatch（类型/模型/摘要/耗时/token/change 归属；
 *                               失败附白名单 failure；add-review-trace-gate D2：change 列与
 *                               session.rollup 同源 detectActiveChange，历史无归属行不回填；
 *                               add-dispatch-constraint-digest D5：append-only 追加
 *                               constraintDigest/constraintDomains（派发文本约束段派生值，
 *                               只落派生值不落任务正文）
 *
 * 其余采集点在各自扩展内自报（logEvent 是共享唯一写入方）：
 *   constraint.inject / pin.write / pin.read → constraint-injection.ts
 *   gate.check                                 → quality-gate.ts
 *
 * 边界：
 *   - 只记 harness 层语义，pi session JSONL 已有的消息/参数明细不重复记
 *   - fail-loud：写入失败一次性 notify，不静默丢账
 *   - 子线程内部事件已实测不冒泡，dispatch 摘要覆盖父会话核心诉求
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { logEvent, queryBySession } from "./lib/harness-log";
import {
	decideArchiveEvent,
	isArchiveCommand,
} from "./lib/archive-accounting";
import { classifyFailure, type FailureFact } from "./lib/failure-classify";
import { detectActiveChange } from "./lib/active-change";
import { CONSTRAINT_CONFIG_PATH, DEFAULT_DOMAIN_DIR, resolveConstraintDomainDir } from "./lib/stage";
import {
	decideNewChangeEvent,
	extractUserQuotesFromSession,
	INTENT_FILE,
	isNewChangeCommand,
	parentSessionIdOfHead,
	renderIntentTemplate,
	type SessionQuote,
} from "./lib/intent";
import {
	accumulateFromFile,
	findPrevSessionFile,
	newAccumulator,
	parseSessionText,
	readParentSessionId,
	sessionFileIdOf,
	shouldBackfillPrev,
	shouldWriteSnapshot,
	type RollupAccumulator,
} from "./lib/session-rollup";
import * as fs from "node:fs";
import * as path from "node:path";

/* 会话内状态（session_start 重置） */
let logFailNotified = false;
// Agent 派发起点暂存（toolCallId → 起始时间戳），tool_result 配对消费
const agentStarts = new Map<string, number>();
// 归档命令暂存（toolCallId → command，task-cost-metrics D4）：tool_result 配对后记 change.archive
const archiveCalls = new Map<string, string>();
// 建档命令暂存（toolCallId → command，add-intent-pin-checkpoints 1.2）：tool_result 配对且成功时写 intent.md 模板
const newChangeCalls = new Map<string, string>();

// rollup 增量状态（session_start 重置）：jsonl 偏移 + 上次快照 token 基线 + turn 计数
let rollupAcc: RollupAccumulator = newAccumulator();
let rollupTurnCount = 0;
let rollupLastTokens: number | null = null;
// 当前会话 parentSessionId（task-cost-metrics D2）：undefined=未解析，null=主会话/提取失败（省略键）
let cachedParentSessionId: string | null | undefined;

/** 从 session jsonl 文件名提取 session UUID——复用 lib/session-rollup 的
 *  sessionFileIdOf（task-cost-metrics 后同源唯一实现；re-export 保住既有 smoke 入口）。 */
export { sessionFileIdOf as sessionIdFromSessionFile } from "./lib/session-rollup";

function truncate(s: unknown, max: number): string {
	const t = typeof s === "string" ? s : "";
	return t.length > max ? `${t.slice(0, max)}…` : t;
}

/** Agent 工具 details.tokens 实测为 "37.4k"；规范化为整数，无法解析返回 null。 */
function parseTokenCount(value: unknown): number | null {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value !== "string") return null;
	const m = value.trim().toLowerCase().replace(/,/g, "").match(/^([\d.]+)\s*([km])?/);
	if (!m) return null;
	const n = Number(m[1]);
	if (!Number.isFinite(n)) return null;
	const factor = m[2] === "m" ? 1_000_000 : m[2] === "k" ? 1_000 : 1;
	return Math.round(n * factor);
}

/** tool_result.content 的 text 部分拼接（A4 失败分类的原始信号；非文本内容丢弃） */
function errorTextOf(content: unknown): string {
	if (!Array.isArray(content)) return "";
	return content
		.filter((c): c is { type: "text"; text: string } => {
			const t = c as { type?: string } | null;
			return t?.type === "text";
		})
		.map((c) => c.text)
		.join("\n");
}

/** 派发任务文本的约束段解析结果（add-dispatch-constraint-digest D5）。
 *  digest=present：文本里有 `## 约束` 段（段内收不到域名也算 present）；
 *  digest=absent：没有该段（输入为空/非字符串同样落到 absent）。 */
export interface ConstraintBrief {
	digest: "present" | "absent";
	domains: string[];
}

function readConstraintDomainDir(cwd: string): string {
	try {
		const raw = JSON.parse(fs.readFileSync(path.join(cwd, CONSTRAINT_CONFIG_PATH), "utf8"));
		return resolveConstraintDomainDir(raw?.domainDir);
	} catch {
		return DEFAULT_DOMAIN_DIR;
	}
}

/** 只从 `## 约束` 段（含标题行）收集带有效 `domainDir` 前缀的域名，去重并排序。
 *  段存在但没有匹配路径时保留 present + []，不猜域。 */
export function parseConstraintBrief(
	prompt: string,
	domainDir: string = DEFAULT_DOMAIN_DIR,
): ConstraintBrief {
	if (typeof prompt !== "string" || prompt.length === 0) {
		return { digest: "absent", domains: [] };
	}
	const heading = /^##[ \t]*约束[^\n]*$/m.exec(prompt);
	if (!heading) return { digest: "absent", domains: [] };
	const tail = prompt.slice(heading.index);
	const rest = tail.slice(heading[0].length);
	const nextHeading = /^##[ \t]+/m.exec(rest);
	const section = nextHeading
		? tail.slice(0, heading[0].length + nextHeading.index)
		: tail;
	const prefix = domainDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	if (!domainDir) return { digest: "present", domains: [] };
	const source = new RegExp(String.raw`(?<![\p{L}\p{N}._/\\-])(?:\./)?${prefix}/([a-z0-9-]+)\.md`, "gu");
	const domains = [...new Set([...section.matchAll(source)].map((m) => m[1]))].sort();
	return { digest: "present", domains };
}

/* ---- task-cost-metrics D4：归档成功记账纯函数（正则语义同 spec-gate extractChangeName，
 *  实现抽至 lib/archive-accounting 保持可重入直测；re-export 供 smoke 入口） ---- */
export {
	isArchiveCommand,
	extractArchiveChangeName,
	decideArchiveEvent,
} from "./lib/archive-accounting";

/** 建档摘抄只用到 ctx 的这两项（便于 smoke 用最小桩回放） */
interface IntentCtx {
	cwd: string;
	sessionManager?: { getSessionFile?: () => string | undefined } | undefined;
}

/** 建档摘抄的会话读取结果：text 为选中的会话 jsonl（本会话或父会话）；两者皆空时 reason 说明落空原因 */
interface PickedSession {
	text: string | null;
	origin: "session" | "parent" | null;
	reason: string | null;
}

function readTextOrNull(file: string): string | null {
	try {
		return fs.readFileSync(file, "utf8");
	} catch {
		return null;
	}
}

/** 同目录按 id 自扫定位会话文件（与 session.rollup 回填 prev 同手法；多个命中取 mtime 最新者） */
function locateSessionFileById(dir: string, id: string): string | null {
	let best: { file: string; mtimeMs: number } | null = null;
	try {
		for (const f of fs.readdirSync(dir)) {
			if (!f.endsWith(".jsonl")) continue;
			const p = path.join(dir, f);
			if (sessionFileIdOf(p) !== id) continue;
			const mtimeMs = fs.statSync(p).mtimeMs;
			if (!best || mtimeMs > best.mtimeMs) best = { file: p, mtimeMs };
		}
	} catch {
		return null;
	}
	return best?.file ?? null;
}

/** 读当前会话 jsonl；会话头带父会话 id 时改读同目录定位到的父会话文件；定位不到或不可读 → 落空并注明原因 */
function pickSessionForIntent(ctx: IntentCtx): PickedSession {
	const file = ctx.sessionManager?.getSessionFile?.();
	if (!file) {
		return { text: null, origin: null, reason: "ctx.sessionManager.getSessionFile() 为空，当前会话文件不可得" };
	}
	let text = readTextOrNull(file);
	if (text === null) {
		return { text: null, origin: null, reason: `当前会话文件不可读（${path.basename(file)}）` };
	}
	const parentId = parentSessionIdOfHead(text);
	if (!parentId) return { text, origin: "session", reason: null };
	const parentFile = locateSessionFileById(path.dirname(file), parentId);
	if (!parentFile) {
		return { text: null, origin: null, reason: `会话头带父会话 ${parentId}，同目录定位不到父会话文件` };
	}
	const parentText = readTextOrNull(parentFile);
	if (parentText === null) {
		return { text: null, origin: null, reason: `父会话文件不可读（${path.basename(parentFile)}）` };
	}
	return { text: parentText, origin: "parent", reason: null };
}

/** 建档成功后为命令指名的 change 独占创建 intent.md 模板（已存在不覆盖；目录未建成不写；
 *  任何失败只旁路告警，不影响建档本身） */
function writeIntentTemplate(ctx: IntentCtx, name: string): void {
	const changeDir = path.join(ctx.cwd, "openspec", "changes", name);
	if (!fs.existsSync(changeDir) || !fs.statSync(changeDir).isDirectory()) {
		console.error(`[harness-telemetry] intent template skipped: change 目录未建成 ${changeDir}`);
		return;
	}
	const target = path.join(changeDir, INTENT_FILE);
	if (fs.existsSync(target)) return;
	const picked = pickSessionForIntent(ctx);
	let quotes: SessionQuote[] = [];
	let reason = picked.reason;
	if (picked.text !== null) {
		quotes = extractUserQuotesFromSession(picked.text);
		if (quotes.length === 0) {
			reason = `${picked.origin === "parent" ? "父会话" : "本会话"}记录里，最后一次成功归档之后没有用户文本消息（没有成功归档则取最近 20 条）`;
		}
	}
	const content = renderIntentTemplate({
		changeName: name,
		quotes,
		origin: quotes.length > 0 ? picked.origin : null,
		reason,
		generatedAt: new Date().toISOString(),
	});
	try {
		fs.writeFileSync(target, content, { flag: "wx" });
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code === "EEXIST") return;
		console.error(`[harness-telemetry] intent template write failed: ${(e as Error).message}`);
	}
}

/* fail-loud 一次性提示 */
function guardedLog(
	cwd: string,
	ctx: { hasUI?: boolean; ui?: { notify?: (m: string, k: string) => void } },
	ev: Parameters<typeof logEvent>[1],
): void {
	if (!logEvent(cwd, ev) && ctx.hasUI && !logFailNotified) {
		logFailNotified = true;
		ctx.ui?.notify?.(
			"⚠️ harness 事实库写入失败（事件丢失，详见日志）",
			"error",
		);
	}
}

export default function (pi: ExtensionAPI) {
	pi.on("session_start", async (event, ctx) => {
		logFailNotified = false;
		agentStarts.clear();
		archiveCalls.clear();
		newChangeCalls.clear();
		// rollup 状态重置：resume/重启后 offset 从 0 重读全量（rollup 是全会话累计口径，
		// 快照覆盖取最新一条即终值，重读只浪费一次 IO 不影响正确性）
		rollupAcc = newAccumulator();
		rollupTurnCount = 0;
		rollupLastTokens = null;
		cachedParentSessionId = undefined; // task-cost-metrics D2：session 头解析缓存随会话重置
		const sessionId = ctx.sessionManager?.getSessionId?.();
		if (!sessionId) return;
		guardedLog(ctx.cwd, ctx, {
			kind: "session.start",
			sessionId,
			payload: {
				reason: event.reason,
				cwd: ctx.cwd,
				prev: event.previousSessionFile ?? null,
			},
		});

		// prev 回填（task-cost-metrics D3：自扫 sessions 目录定位 prev——当前会话文件所在
		// 目录下 mtime 最新且非本会话的 jsonl；pi 事件从不携带 previousSessionFile，不再依赖）。
		// prev jsonl 仍存在且账本中该 session 无 final=true 快照时，全量解析补写终值。
		// fail-open：任何失败仅旁路告警。
		const curFile = ctx.sessionManager?.getSessionFile?.();
		let prevFile: string | null = null;
		if (curFile) {
			try {
				const dir = path.dirname(curFile);
				const entries = fs
					.readdirSync(dir)
					.filter((f) => f.endsWith(".jsonl"))
					.map((f) => {
						const p = path.join(dir, f);
						return { file: p, mtimeMs: fs.statSync(p).mtimeMs };
					});
				prevFile = findPrevSessionFile(entries, sessionId);
			} catch (e) {
				console.error(`[harness-telemetry] self-scan prev session failed: ${(e as Error).message}`);
			}
		}
		if (prevFile && ctx?.cwd) {
			try {
				const prevId = sessionFileIdOf(prevFile);
				if (prevId) {
					const rows = queryBySession(ctx.cwd, prevId, ["session.rollup"]);
					const hasFinal = rows.some((r) => {
						try {
							return JSON.parse(r.payload).final === true;
						} catch {
							return false;
						}
					});
					let text: string;
					try {
						text = fs.readFileSync(prevFile, "utf8");
					} catch {
						text = ""; // jsonl 缺失 → 零写入（spec「session_start 回填 prev 终值」）
					}
					if (text) {
						const summary = parseSessionText(text);
						if (shouldBackfillPrev(prevFile, summary, hasFinal)) {
							const parentId = readParentSessionId(prevFile);
							guardedLog(ctx.cwd, ctx, {
								kind: "session.rollup",
								sessionId: prevId,
								payload: {
									...summary,
									...(parentId ? { parentSessionId: parentId } : {}),
									final: true,
								},
							});
						}
					}
				}
			} catch (e) {
				console.error(`[harness-telemetry] prev rollup backfill failed: ${(e as Error).message}`);
			}
		}
	});

	// session.rollup 节流快照（harness-effectiveness-metrics design D1①；task-cost-metrics
	// D1/D2 扩展 models 逐模型聚合 + parentSessionId）：每 turn 增量读当前会话 jsonl
	// （offset 推进，残行重读），节流命中才落库。时序容忍：当前 turn 的 assistant
	// 消息可能尚未 flush——数值滞后一回合自然补齐，单调不减。
	pi.on("turn_end", async (_event, ctx) => {
		const sessionId = ctx.sessionManager?.getSessionId?.();
		if (!sessionId || !ctx?.cwd) return;
		const file = ctx.sessionManager?.getSessionFile?.();
		if (!file) return; // 路径不可得：跳过（design 风险清单）
		rollupTurnCount += 1;
		const acc = accumulateFromFile(rollupAcc, file);
		if (!acc) return; // 文件读失败：零写入 fail-open
		const total = acc.summary.tokens.total;
		if (!shouldWriteSnapshot(rollupTurnCount, rollupLastTokens, total)) return;
		rollupLastTokens = total;
		// parentSessionId 进程内缓存（task-cost-metrics D2：session 头不变，解析一次）
		if (cachedParentSessionId === undefined) {
			cachedParentSessionId = readParentSessionId(file);
		}
		const s = acc.summary;
		guardedLog(ctx.cwd, ctx, {
			kind: "session.rollup",
			sessionId,
			change: detectActiveChange(ctx.cwd)?.name ?? null,
			payload: {
				turns: s.turns,
				steps: s.steps,
				toolCalls: s.toolCalls,
				tokens: s.tokens,
				cost: s.cost,
				durationSec: s.durationSec,
				model: s.model,
				models: s.models,
				...(cachedParentSessionId ? { parentSessionId: cachedParentSessionId } : {}),
				final: false,
				...(s.skippedLines > 0 ? { skippedLines: s.skippedLines } : {}),
			},
		});
	});

	pi.on("tool_call", async (event, ctx) => {
		const sessionId = ctx.sessionManager?.getSessionId?.();
		if (!sessionId) return;

		// Agent 派发暂存起点，tool_result 配对后落 subagent.dispatch
		if (event.toolName === "Agent") {
			agentStarts.set(event.toolCallId, Date.now());
			return;
		}
		// 归档命令暂存（task-cost-metrics D4）：tool_result 配对且成功时记 change.archive
		if (event.toolName === "bash") {
			const bashInput = (event.input ?? {}) as { command?: unknown };
			const command =
				typeof bashInput.command === "string" ? bashInput.command : "";
			if (command && isArchiveCommand(command)) {
				archiveCalls.set(event.toolCallId, command);
			}
			if (command && isNewChangeCommand(command)) {
				newChangeCalls.set(event.toolCallId, command);
			}
		}
	});

	pi.on("tool_result", async (event, ctx) => {
		// 归档成功记账（task-cost-metrics D4）：tool_call 已暂存命令 → 配对且非错误 →
		// 提取合法 change 名 → change.archive（append-only，重跑命令重复记不碍消费侧按名聚合）。
		// isError / 提取不到 / 未配对 → 零记录 fail-open，不阻断归档本身。
		if (event.toolName === "bash" && archiveCalls.has(event.toolCallId)) {
			const command = archiveCalls.get(event.toolCallId);
			archiveCalls.delete(event.toolCallId);
			const name = decideArchiveEvent(command, event.isError === true);
			if (name) {
				const sessionId = ctx.sessionManager?.getSessionId?.();
				if (sessionId) {
					guardedLog(ctx.cwd, ctx, {
						kind: "change.archive",
						sessionId,
						change: name,
						payload: { name },
					});
				}
			}
			return;
		}
		// 建档成功摘抄（add-intent-pin-checkpoints 1.2）：tool_call 已暂存建档命令 → 配对且非错误 →
		// 提取合法 change 名 → 写 intent.md 模板（已存在不覆盖）。失败 / 提取不到 / 未配对 → 不写盘。
		if (event.toolName === "bash" && newChangeCalls.has(event.toolCallId)) {
			const command = newChangeCalls.get(event.toolCallId);
			newChangeCalls.delete(event.toolCallId);
			const name = decideNewChangeEvent(command, event.isError === true);
			if (name) writeIntentTemplate(ctx, name);
			return;
		}
		if (event.toolName !== "Agent") return;
		const sessionId = ctx.sessionManager?.getSessionId?.();
		if (!sessionId) return;
		const started = agentStarts.get(event.toolCallId);
		agentStarts.delete(event.toolCallId);

		const input = event.input as {
			subagent_type?: string;
			description?: string;
			model?: string;
			prompt?: string;
			run_in_background?: boolean;
		};
		// pi 的通用 ToolResultMessage 支持 usage；当前 Agent 工具实测 usage=null，
		// token/耗时放在 details.tokens（如 "37.4k"）/details.durationMs，故两路兼容。
		const usage = event.usage as
			| { totalTokens?: number; cost?: { total?: number } }
			| undefined;
		const details = event.details as
			| {
					tokens?: string | number;
					durationMs?: number;
					status?: string;
					agentId?: string;
					toolUses?: number;
					turnCount?: number;
			  }
			| undefined;
		const tokenLabel = details?.tokens ?? null;
		const tokens = usage?.totalTokens ?? parseTokenCount(tokenLabel);

		// dispatch 落账补 change 归属（add-review-trace-gate design D2）：与 session.rollup
		// 快照同源 detectActiveChange，取派发落账时刻的活跃 change；既有无归属历史行不改写
		// （追加不改写）。
		const dispatchChange = detectActiveChange(ctx.cwd)?.name ?? null;

		// A4 失败白名单：仅失败产出 failure（成功/取消不产出）；diag≤512B，原文不透传
		let failure: FailureFact | undefined;
		if (event.isError === true) {
			failure = classifyFailure({
				errorText: errorTextOf(event.content),
				details,
				started,
			});
		}

		// 派发文本里的约束段解析（add-dispatch-constraint-digest D5）：append-only 追加两字段，
		// 只落派生值（present/absent + 域名数组）不落任务正文；解析异常一律降级 absent，
		// 绝不影响派发本身落账。
		let brief: ConstraintBrief = { digest: "absent", domains: [] };
		try {
			brief = parseConstraintBrief(input.prompt ?? "", readConstraintDomainDir(ctx.cwd));
		} catch (e) {
			console.error(
				`[harness-telemetry] constraint brief parse failed: ${(e as Error).message}`,
			);
		}

		guardedLog(ctx.cwd, ctx, {
			kind: "subagent.dispatch",
			sessionId,
			change: dispatchChange, // 派发落账时刻的活跃 change（解析不到 null）
			payload: {
				parent_session_id: sessionId,
				type: input.subagent_type ?? null,
				model: input.model ?? null,
				desc: truncate(input.description, 160),
				promptChars: input.prompt?.length ?? 0,
				background: input.run_in_background === true,
				ms: details?.durationMs ?? (started ? Date.now() - started : null),
				tokens,
				tokenLabel,
				cost: usage?.cost?.total ?? null,
				status: details?.status ?? null,
				agentId: details?.agentId ?? null,
				toolUses: details?.toolUses ?? null,
				turnCount: details?.turnCount ?? null,
				isError: event.isError === true,
				...(failure ? { failure } : {}),
				constraintDigest: brief.digest,
				constraintDomains: brief.domains,
			},
		});
	});
}
